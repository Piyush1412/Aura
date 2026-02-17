/**
 * AURA Platform - Payment Routes
 * Google Pay and Stripe integration
 * @module routes/payments
 */

const express = require('express');
const { body } = require('express-validator');
const Stripe = require('stripe');

const db = require('../config/database');
const logger = require('../config/logger');
const { authenticate } = require('../middleware/auth');
const { sensitiveOperationLimiter } = require('../middleware/security');

const router = express.Router();

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

// =============================================================================
// GOOGLE PAY CONFIGURATION
// =============================================================================

router.get('/google-pay-config', (req, res) => {
  res.json({
    success: true,
    data: {
      environment: process.env.GOOGLE_PAY_ENVIRONMENT || 'TEST',
      merchantId: process.env.GOOGLE_PAY_MERCHANT_ID,
      merchantName: process.env.GOOGLE_PAY_MERCHANT_NAME || 'AURA Marketplace',
      gateway: process.env.GOOGLE_PAY_GATEWAY || 'stripe',
      gatewayMerchantId: process.env.GOOGLE_PAY_GATEWAY_MERCHANT_ID,
      allowedCardNetworks: ['AMEX', 'DISCOVER', 'JCB', 'MASTERCARD', 'VISA'],
      allowedCardAuthMethods: ['PAN_ONLY', 'CRYPTOGRAM_3DS']
    }
  });
});

// =============================================================================
// PAYMENT PROCESSING
// =============================================================================

router.post('/process', authenticate, sensitiveOperationLimiter, [
  body('orderId').isInt(),
  body('paymentMethod').isIn(['google_pay', 'stripe', 'card']),
  body('paymentToken').isObject()
], async (req, res) => {
  try {
    const { orderId, paymentMethod, paymentToken } = req.body;
    
    // Get order details
    const [order] = await db.query(
      `SELECT o.*, oi.vendor_id, SUM(oi.vendor_commission) as total_commission
       FROM orders o
       JOIN order_items oi ON o.id = oi.order_id
       WHERE o.id = ? AND o.customer_id = ? AND o.status = 'pending'
       GROUP BY o.id`,
      [orderId, req.user.id]
    );
    
    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found or already processed'
      });
    }
    
    let paymentResult;
    
    if (paymentMethod === 'google_pay') {
      paymentResult = await processGooglePay(order, paymentToken);
    } else if (paymentMethod === 'stripe' || paymentMethod === 'card') {
      paymentResult = await processStripe(order, paymentToken);
    } else {
      return res.status(400).json({
        success: false,
        error: 'Unsupported payment method'
      });
    }
    
    if (paymentResult.success) {
      // Update order
      await db.query(
        `UPDATE orders 
         SET payment_status = 'captured', 
             payment_transaction_id = ?,
             status = 'confirmed',
             confirmed_at = NOW()
         WHERE id = ?`,
        [paymentResult.transactionId, orderId]
      );
      
      // Record transaction
      await db.query(
        `INSERT INTO payment_transactions (
          order_id, transaction_type, amount, currency,
          payment_method, payment_provider, provider_transaction_id,
          provider_response, status
        ) VALUES (?, 'capture', ?, ?, ?, ?, ?, ?, 'success')`,
        [
          orderId, order.total_amount, order.currency || 'USD',
          paymentMethod, paymentResult.provider, paymentResult.transactionId,
          JSON.stringify(paymentResult.details)
        ]
      );
      
      // Create delivery record
      await createDeliveryRecord(orderId, order);
      
      logger.audit('PAYMENT_SUCCESS', 'payment', {
        orderId,
        transactionId: paymentResult.transactionId,
        amount: order.total_amount,
        method: paymentMethod
      });
      
      res.json({
        success: true,
        message: 'Payment processed successfully',
        data: {
          orderId,
          transactionId: paymentResult.transactionId,
          status: 'confirmed'
        }
      });
    } else {
      // Record failed transaction
      await db.query(
        `INSERT INTO payment_transactions (
          order_id, transaction_type, amount, currency,
          payment_method, payment_provider, provider_response, status, failure_reason
        ) VALUES (?, 'capture', ?, ?, ?, ?, ?, 'failed', ?)`,
        [
          orderId, order.total_amount, order.currency || 'USD',
          paymentMethod, paymentResult.provider,
          JSON.stringify(paymentResult.details),
          paymentResult.error
        ]
      );
      
      logger.audit('PAYMENT_FAILED', 'payment', {
        orderId,
        amount: order.total_amount,
        method: paymentMethod,
        error: paymentResult.error
      });
      
      res.status(400).json({
        success: false,
        error: paymentResult.error || 'Payment failed'
      });
    }
  } catch (error) {
    logger.error('Process payment error:', error);
    res.status(500).json({
      success: false,
      error: 'Payment processing failed'
    });
  }
});

/**
 * Process Google Pay payment
 */
async function processGooglePay(order, paymentToken) {
  try {
    // Google Pay token contains encrypted payment credentials
    // Decrypt and process through Stripe
    const { id: paymentMethodId } = await stripe.paymentMethods.create({
      type: 'card',
      card: {
        token: paymentToken.paymentMethodData.tokenizationData.token
      }
    });
    
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(order.total_amount * 100), // Convert to cents
      currency: order.currency || 'usd',
      payment_method: paymentMethodId,
      confirm: true,
      automatic_payment_methods: {
        enabled: true,
        allow_redirects: 'never'
      },
      metadata: {
        order_id: order.id,
        order_number: order.order_number
      }
    });
    
    if (paymentIntent.status === 'succeeded') {
      return {
        success: true,
        transactionId: paymentIntent.id,
        provider: 'stripe',
        details: paymentIntent
      };
    } else {
      return {
        success: false,
        provider: 'stripe',
        error: `Payment status: ${paymentIntent.status}`,
        details: paymentIntent
      };
    }
  } catch (error) {
    return {
      success: false,
      provider: 'stripe',
      error: error.message,
      details: error
    };
  }
}

/**
 * Process Stripe payment
 */
async function processStripe(order, paymentToken) {
  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(order.total_amount * 100),
      currency: order.currency || 'usd',
      payment_method: paymentToken.paymentMethodId,
      confirm: true,
      automatic_payment_methods: {
        enabled: true,
        allow_redirects: 'never'
      },
      metadata: {
        order_id: order.id,
        order_number: order.order_number
      }
    });
    
    if (paymentIntent.status === 'succeeded') {
      return {
        success: true,
        transactionId: paymentIntent.id,
        provider: 'stripe',
        details: paymentIntent
      };
    } else {
      return {
        success: false,
        provider: 'stripe',
        error: `Payment status: ${paymentIntent.status}`,
        details: paymentIntent
      };
    }
  } catch (error) {
    return {
      success: false,
      provider: 'stripe',
      error: error.message,
      details: error
    };
  }
}

/**
 * Create delivery record after successful payment
 */
async function createDeliveryRecord(orderId, order) {
  try {
    // Get shipping address
    const shippingAddress = JSON.parse(
      require('../utils/encryption').decrypt(order.shipping_address_encrypted) || '{}'
    );
    
    // Get vendor pickup location (simplified - in real app, get from vendor profile)
    const [vendorItem] = await db.query(
      `SELECT v.id, v.business_address_encrypted
       FROM order_items oi
       JOIN vendors v ON oi.vendor_id = v.id
       WHERE oi.order_id = ?
       LIMIT 1`,
      [orderId]
    );
    
    // For demo, use default coordinates
    // In production, geocode addresses
    await db.query(
      `INSERT INTO deliveries (
        order_id, status, pickup_address_encrypted, delivery_address_encrypted,
        pickup_latitude, pickup_longitude, delivery_latitude, delivery_longitude,
        delivery_fee
      ) VALUES (?, 'pending_assignment', ?, ?, 40.7128, -74.0060, ?, ?, 5.99)`,
      [
        orderId,
        vendorItem?.business_address_encrypted || order.shipping_address_encrypted,
        order.shipping_address_encrypted,
        shippingAddress.lat || 40.7589,
        shippingAddress.lng || -73.9851
      ]
    );
  } catch (error) {
    logger.error('Create delivery record error:', error);
  }
}

// =============================================================================
// WEBHOOKS
// =============================================================================

router.post('/webhooks/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const sig = req.headers['stripe-signature'];
    const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
    
    let event;
    
    try {
      event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
    } catch (err) {
      logger.error('Stripe webhook signature verification failed:', err.message);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }
    
    logger.info('Stripe webhook received:', { type: event.type });
    
    switch (event.type) {
      case 'payment_intent.succeeded':
        const paymentIntent = event.data.object;
        logger.info('Payment succeeded:', { id: paymentIntent.id });
        break;
        
      case 'payment_intent.payment_failed':
        const failedPayment = event.data.object;
        logger.warn('Payment failed:', { id: failedPayment.id });
        break;
        
      case 'charge.refunded':
        const refund = event.data.object;
        await handleRefund(refund);
        break;
        
      default:
        logger.info(`Unhandled webhook type: ${event.type}`);
    }
    
    res.json({ received: true });
  } catch (error) {
    logger.error('Webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

async function handleRefund(charge) {
  try {
    const [order] = await db.query(
      'SELECT id FROM orders WHERE payment_transaction_id = ?',
      [charge.payment_intent]
    );
    
    if (order) {
      await db.query(
        `UPDATE orders SET payment_status = 'refunded', status = 'refunded' WHERE id = ?`,
        [order.id]
      );
      
      logger.audit('ORDER_REFUNDED', 'order', {
        orderId: order.id,
        chargeId: charge.id,
        amount: charge.amount_refunded
      });
    }
  } catch (error) {
    logger.error('Handle refund error:', error);
  }
}

// =============================================================================
// REFUNDS
// =============================================================================

router.post('/refund', authenticate, sensitiveOperationLimiter, [
  body('orderId').isInt(),
  body('amount').optional().isFloat({ min: 0 }),
  body('reason').isString()
], async (req, res) => {
  try {
    const { orderId, amount, reason } = req.body;
    
    const [order] = await db.query(
      'SELECT * FROM orders WHERE id = ? AND payment_status = "captured"',
      [orderId]
    );
    
    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found or not eligible for refund'
      });
    }
    
    // Check permissions
    if (req.user.role === 'customer' && order.customer_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        error: 'Access denied'
      });
    }
    
    const refundAmount = amount ? Math.round(amount * 100) : undefined;
    
    const refund = await stripe.refunds.create({
      payment_intent: order.payment_transaction_id,
      amount: refundAmount,
      reason: 'requested_by_customer',
      metadata: {
        order_id: orderId,
        requested_by: req.user.id,
        reason
      }
    });
    
    await db.query(
      `INSERT INTO payment_transactions (
        order_id, transaction_type, amount, currency,
        payment_method, payment_provider, provider_transaction_id,
        provider_response, status
      ) VALUES (?, 'refund', ?, ?, ?, 'stripe', ?, ?, 'success')`,
      [
        orderId, (refundAmount || order.total_amount * 100) / 100, order.currency,
        order.payment_method, refund.id, JSON.stringify(refund)
      ]
    );
    
    logger.audit('REFUND_PROCESSED', 'payment', {
      orderId,
      refundId: refund.id,
      amount: refundAmount ? refundAmount / 100 : order.total_amount,
      processedBy: req.user.id
    });
    
    res.json({
      success: true,
      message: 'Refund processed successfully',
      data: { refundId: refund.id }
    });
  } catch (error) {
    logger.error('Refund error:', error);
    res.status(500).json({
      success: false,
      error: 'Refund processing failed'
    });
  }
});

module.exports = router;
