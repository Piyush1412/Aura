/**
 * AURA Platform - Order Routes
 * Order creation, management, and tracking
 * @module routes/orders
 */

const express = require('express');
const { body, validationResult } = require('express-validator');

const db = require('../config/database');
const logger = require('../config/logger');
const encryption = require('../utils/encryption');
const { authenticate, requireRole, requireOwnership } = require('../middleware/auth');
const { sensitiveOperationLimiter } = require('../middleware/security');

const router = express.Router();

// =============================================================================
// CUSTOMER ROUTES
// =============================================================================

// Create order
router.post('/',
  authenticate,
  requireRole('customer'),
  sensitiveOperationLimiter,
  [
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt(),
    body('items.*.quantity').isInt({ min: 1 }),
    body('shippingAddress').isObject(),
    body('paymentMethod').isIn(['google_pay', 'stripe', 'cod'])
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array()
        });
      }
      
      const { items, shippingAddress, billingAddress, paymentMethod, notes } = req.body;
      
      // Validate and process items
      const processedItems = [];
      let subtotal = 0;
      
      for (const item of items) {
        // Get product details
        const [product] = await db.query(
          `SELECT p.*, v.id as vendor_id, v.commission_rate
           FROM products p
           JOIN vendors v ON p.vendor_id = v.id
           WHERE p.id = ? AND p.is_active = TRUE`,
          [item.productId]
        );
        
        if (!product) {
          return res.status(400).json({
            success: false,
            error: `Product ${item.productId} not found`
          });
        }
        
        // Check stock
        let variantPriceAdjustment = 0;
        if (item.variantId) {
          const [variant] = await db.query(
            'SELECT * FROM product_variants WHERE id = ? AND product_id = ?',
            [item.variantId, item.productId]
          );
          
          if (!variant) {
            return res.status(400).json({
              success: false,
              error: `Variant ${item.variantId} not found`
            });
          }
          
          if (variant.quantity_in_stock < item.quantity) {
            return res.status(400).json({
              success: false,
              error: `Insufficient stock for ${product.name} - ${variant.variant_name}`
            });
          }
          
          variantPriceAdjustment = variant.price_adjustment;
        } else {
          if (product.quantity_in_stock < item.quantity) {
            return res.status(400).json({
              success: false,
              error: `Insufficient stock for ${product.name}`
            });
          }
        }
        
        const unitPrice = product.base_price + variantPriceAdjustment;
        const totalPrice = unitPrice * item.quantity;
        const commission = totalPrice * (product.commission_rate / 100);
        
        processedItems.push({
          productId: item.productId,
          variantId: item.variantId || null,
          vendorId: product.vendor_id,
          productName: product.name,
          sku: product.sku,
          quantity: item.quantity,
          unitPrice,
          totalPrice,
          commission
        });
        
        subtotal += totalPrice;
      }
      
      // Calculate totals
      const taxRate = 0.08; // 8% tax - configurable
      const taxAmount = subtotal * taxRate;
      const shippingAmount = subtotal > 50 ? 0 : 5.99; // Free shipping over $50
      const totalAmount = subtotal + taxAmount + shippingAmount;
      
      // Encrypt addresses
      const shippingEncrypted = encryption.encrypt(JSON.stringify(shippingAddress));
      const billingEncrypted = billingAddress ? encryption.encrypt(JSON.stringify(billingAddress)) : shippingEncrypted;
      
      // Generate order number
      const orderNumber = `AURA-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
      
      // Create order in transaction
      const result = await db.transaction(async (connection) => {
        // Create order
        const [orderResult] = await connection.execute(
          `INSERT INTO orders (
            order_number, customer_id, status, payment_status, payment_method,
            subtotal, tax_amount, shipping_amount, total_amount,
            shipping_address_encrypted, billing_address_encrypted, notes,
            ip_address, user_agent
          ) VALUES (?, ?, 'pending', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            orderNumber, req.user.id, paymentMethod,
            subtotal, taxAmount, shippingAmount, totalAmount,
            shippingEncrypted, billingEncrypted, notes,
            req.ip, req.headers['user-agent']
          ]
        );
        
        const orderId = orderResult.insertId;
        
        // Create order items and decrement inventory
        for (const item of processedItems) {
          await connection.execute(
            `INSERT INTO order_items (
              order_id, product_id, variant_id, vendor_id, product_name,
              sku, quantity, unit_price, total_price, vendor_commission
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              orderId, item.productId, item.variantId, item.vendorId,
              item.productName, item.sku, item.quantity,
              item.unitPrice, item.totalPrice, item.commission
            ]
          );
          
          // Decrement inventory
          if (item.variantId) {
            await connection.execute(
              'UPDATE product_variants SET quantity_in_stock = quantity_in_stock - ? WHERE id = ?',
              [item.quantity, item.variantId]
            );
          } else {
            await connection.execute(
              'UPDATE products SET quantity_in_stock = quantity_in_stock - ? WHERE id = ?',
              [item.quantity, item.productId]
            );
          }
          
          // Log inventory change
          await connection.execute(
            `INSERT INTO inventory_logs (
              product_id, variant_id, vendor_id, previous_quantity,
              new_quantity, adjustment, reason, reference_id, reference_type
            ) VALUES (?, ?, ?, ?, ?, ?, 'sale', ?, 'order')`,
            [
              item.productId, item.variantId, item.vendorId,
              0, // Will be updated by trigger
              -item.quantity,
              orderId
            ]
          );
        }
        
        // Create status history
        await connection.execute(
          `INSERT INTO order_status_history (order_id, status, notes, created_by)
           VALUES (?, 'pending', 'Order created', ?)`,
          [orderId, req.user.id]
        );
        
        return orderId;
      });
      
      logger.audit('ORDER_CREATED', 'order', {
        orderId: result,
        orderNumber,
        customerId: req.user.id,
        totalAmount
      });
      
      res.status(201).json({
        success: true,
        message: 'Order created successfully',
        data: {
          orderId: result,
          orderNumber,
          totalAmount,
          paymentMethod,
          requiresPayment: paymentMethod !== 'cod'
        }
      });
    } catch (error) {
      logger.error('Create order error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create order'
      });
    }
  }
);

// Get customer orders
router.get('/my-orders', authenticate, requireRole('customer'), async (req, res) => {
  try {
    const { page = 1, limit = 10, status } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    
    let whereClause = 'WHERE o.customer_id = ?';
    const params = [req.user.id];
    
    if (status) {
      whereClause += ' AND o.status = ?';
      params.push(status);
    }
    
    const orders = await db.query(
      `SELECT o.*, 
              COUNT(oi.id) as item_count,
              SUM(oi.quantity) as total_items
       FROM orders o
       LEFT JOIN order_items oi ON o.id = oi.order_id
       ${whereClause}
       GROUP BY o.id
       ORDER BY o.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit, 10), offset]
    );
    
    const [countResult] = await db.query(
      `SELECT COUNT(*) as total FROM orders o ${whereClause}`,
      params
    );
    
    res.json({
      success: true,
      data: {
        orders: orders.map(o => ({
          ...o,
          shippingAddress: encryption.decrypt(o.shipping_address_encrypted)
        })),
        pagination: {
          currentPage: parseInt(page, 10),
          totalPages: Math.ceil(countResult.total / parseInt(limit, 10)),
          totalItems: countResult.total
        }
      }
    });
  } catch (error) {
    logger.error('Get orders error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch orders'
    });
  }
});

// Get order details
router.get('/:orderNumber', authenticate, async (req, res) => {
  try {
    const { orderNumber } = req.params;
    
    const [order] = await db.query(
      `SELECT o.*, 
              u.email as customer_email
       FROM orders o
       JOIN users u ON o.customer_id = u.id
       WHERE o.order_number = ?`,
      [orderNumber]
    );
    
    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found'
      });
    }
    
    // Check access
    if (req.user.role === 'customer' && order.customer_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        error: 'Access denied'
      });
    }
    
    // Get items
    const items = await db.query(
      `SELECT oi.*, p.images
       FROM order_items oi
       LEFT JOIN products p ON oi.product_id = p.id
       WHERE oi.order_id = ?`,
      [order.id]
    );
    
    // Get status history
    const statusHistory = await db.query(
      `SELECT osh.*, u.email as updated_by_email
       FROM order_status_history osh
       LEFT JOIN users u ON osh.created_by = u.id
       WHERE osh.order_id = ?
       ORDER BY osh.created_at ASC`,
      [order.id]
    );
    
    // Get delivery info
    const [delivery] = await db.query(
      `SELECT d.*, dp.user_id as partner_user_id
       FROM deliveries d
       LEFT JOIN delivery_partners dp ON d.delivery_partner_id = dp.id
       WHERE d.order_id = ?`,
      [order.id]
    );
    
    res.json({
      success: true,
      data: {
        ...order,
        shippingAddress: encryption.decrypt(order.shipping_address_encrypted),
        billingAddress: encryption.decrypt(order.billing_address_encrypted),
        items: items.map(i => ({
          ...i,
          images: JSON.parse(i.images || '[]')
        })),
        statusHistory,
        delivery
      }
    });
  } catch (error) {
    logger.error('Get order error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch order'
    });
  }
});

// Cancel order
router.post('/:orderNumber/cancel', authenticate, async (req, res) => {
  try {
    const { orderNumber } = req.params;
    const { reason } = req.body;
    
    const [order] = await db.query(
      'SELECT * FROM orders WHERE order_number = ?',
      [orderNumber]
    );
    
    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found'
      });
    }
    
    // Check ownership
    if (req.user.role === 'customer' && order.customer_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        error: 'Access denied'
      });
    }
    
    // Check if can be cancelled
    if (!['pending', 'confirmed'].includes(order.status)) {
      return res.status(400).json({
        success: false,
        error: 'Order cannot be cancelled at this stage'
      });
    }
    
    await db.transaction(async (connection) => {
      // Update order status
      await connection.execute(
        `UPDATE orders SET status = 'cancelled', cancelled_at = NOW() WHERE id = ?`,
        [order.id]
      );
      
      // Add status history
      await connection.execute(
        `INSERT INTO order_status_history (order_id, status, previous_status, notes, created_by)
         VALUES (?, 'cancelled', ?, ?, ?)`,
        [order.id, order.status, reason || 'Cancelled by user', req.user.id]
      );
      
      // Restore inventory
      const items = await connection.execute(
        'SELECT * FROM order_items WHERE order_id = ?',
        [order.id]
      );
      
      for (const item of items[0]) {
        if (item.variant_id) {
          await connection.execute(
            'UPDATE product_variants SET quantity_in_stock = quantity_in_stock + ? WHERE id = ?',
            [item.quantity, item.variant_id]
          );
        } else {
          await connection.execute(
            'UPDATE products SET quantity_in_stock = quantity_in_stock + ? WHERE id = ?',
            [item.quantity, item.product_id]
          );
        }
      }
    });
    
    logger.audit('ORDER_CANCELLED', 'order', {
      orderId: order.id,
      orderNumber,
      cancelledBy: req.user.id,
      reason
    });
    
    res.json({
      success: true,
      message: 'Order cancelled successfully'
    });
  } catch (error) {
    logger.error('Cancel order error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to cancel order'
    });
  }
});

// =============================================================================
// VENDOR ROUTES
// =============================================================================

// Get vendor orders
router.get('/vendor/orders',
  authenticate,
  requireRole('vendor'),
  async (req, res) => {
    try {
      const { page = 1, limit = 20, status } = req.query;
      const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
      
      // Get vendor ID
      const [vendor] = await db.query(
        'SELECT id FROM vendors WHERE user_id = ?',
        [req.user.id]
      );
      
      if (!vendor) {
        return res.status(403).json({
          success: false,
          error: 'Vendor profile not found'
        });
      }
      
      let whereClause = 'WHERE oi.vendor_id = ?';
      const params = [vendor.id];
      
      if (status) {
        whereClause += ' AND o.status = ?';
        params.push(status);
      }
      
      const orders = await db.query(
        `SELECT DISTINCT o.*, 
                SUM(oi.total_price) as vendor_total,
                SUM(oi.vendor_commission) as commission
         FROM orders o
         JOIN order_items oi ON o.id = oi.order_id
         ${whereClause}
         GROUP BY o.id
         ORDER BY o.created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, parseInt(limit, 10), offset]
      );
      
      res.json({
        success: true,
        data: { orders }
      });
    } catch (error) {
      logger.error('Get vendor orders error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch orders'
      });
    }
  }
);

// Update order status (vendor)
router.patch('/:orderNumber/status',
  authenticate,
  requireRole('vendor', 'admin', 'delivery_partner'),
  async (req, res) => {
    try {
      const { orderNumber } = req.params;
      const { status, notes } = req.body;
      
      const validStatuses = ['confirmed', 'processing', 'shipped', 'delivered'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid status'
        });
      }
      
      const [order] = await db.query(
        'SELECT * FROM orders WHERE order_number = ?',
        [orderNumber]
      );
      
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Order not found'
        });
      }
      
      await db.query(
        `UPDATE orders SET status = ?, 
                           ${status === 'shipped' ? 'shipped_at = NOW(),' : ''}
                           ${status === 'delivered' ? 'delivered_at = NOW(),' : ''}
                           updated_at = NOW()
         WHERE id = ?`,
        [status, order.id]
      );
      
      await db.query(
        `INSERT INTO order_status_history (order_id, status, previous_status, notes, created_by)
         VALUES (?, ?, ?, ?, ?)`,
        [order.id, status, order.status, notes, req.user.id]
      );
      
      logger.audit('ORDER_STATUS_UPDATED', 'order', {
        orderId: order.id,
        previousStatus: order.status,
        newStatus: status,
        updatedBy: req.user.id
      });
      
      res.json({
        success: true,
        message: 'Order status updated'
      });
    } catch (error) {
      logger.error('Update order status error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update status'
      });
    }
  }
);

module.exports = router;
