/**
 * AURA Platform - Delivery Routes
 * Delivery partner order management and tracking
 * @module routes/deliveries
 */

const express = require('express');
const { body } = require('express-validator');

const db = require('../config/database');
const logger = require('../config/logger');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

// =============================================================================
// DELIVERY PARTNER ROUTES
// =============================================================================

router.get('/available', requireRole('delivery_partner'), async (req, res) => {
  try {
    // Update partner location if provided
    if (req.query.lat && req.query.lng) {
      await db.query(
        `UPDATE delivery_partners 
         SET current_latitude = ?, current_longitude = ?, 
             location_updated_at = NOW(), is_available = TRUE
         WHERE user_id = ?`,
        [req.query.lat, req.query.lng, req.user.id]
      );
    }
    
    // Get available deliveries (pending assignment, near partner)
    const [partner] = await db.query(
      'SELECT current_latitude, current_longitude FROM delivery_partners WHERE user_id = ?',
      [req.user.id]
    );
    
    let deliveries;
    
    if (partner && partner.current_latitude) {
      // Get deliveries sorted by distance
      deliveries = await db.query(
        `SELECT d.*, o.order_number, o.total_amount,
                (6371 * acos(
                  cos(radians(?)) * cos(radians(d.pickup_latitude)) *
                  cos(radians(d.pickup_longitude) - radians(?)) +
                  sin(radians(?)) * sin(radians(d.pickup_latitude))
                )) as distance_km
         FROM deliveries d
         JOIN orders o ON d.order_id = o.id
         WHERE d.status = 'pending_assignment'
           AND d.pickup_latitude IS NOT NULL
         HAVING distance_km < 50
         ORDER BY distance_km ASC
         LIMIT 20`,
        [partner.current_latitude, partner.current_longitude, partner.current_latitude]
      );
    } else {
      // Get all pending deliveries
      deliveries = await db.query(
        `SELECT d.*, o.order_number, o.total_amount
         FROM deliveries d
         JOIN orders o ON d.order_id = o.id
         WHERE d.status = 'pending_assignment'
         ORDER BY d.created_at DESC
         LIMIT 20`
      );
    }
    
    res.json({
      success: true,
      data: { deliveries }
    });
  } catch (error) {
    logger.error('Get available deliveries error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch deliveries'
    });
  }
});

router.get('/my-deliveries', requireRole('delivery_partner'), async (req, res) => {
  try {
    const { status } = req.query;
    
    const [partner] = await db.query(
      'SELECT id FROM delivery_partners WHERE user_id = ?',
      [req.user.id]
    );
    
    if (!partner) {
      return res.status(404).json({
        success: false,
        error: 'Delivery partner profile not found'
      });
    }
    
    let whereClause = 'WHERE d.delivery_partner_id = ?';
    const params = [partner.id];
    
    if (status) {
      whereClause += ' AND d.status = ?';
      params.push(status);
    } else {
      whereClause += ` AND d.status IN ('assigned', 'picked_up', 'in_transit', 'out_for_delivery')`;
    }
    
    const deliveries = await db.query(
      `SELECT d.*, o.order_number, o.total_amount, o.customer_notes
       FROM deliveries d
       JOIN orders o ON d.order_id = o.id
       ${whereClause}
       ORDER BY d.assigned_at DESC`,
      params
    );
    
    res.json({
      success: true,
      data: { deliveries }
    });
  } catch (error) {
    logger.error('Get my deliveries error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch deliveries'
    });
  }
});

router.post('/:deliveryId/accept', requireRole('delivery_partner'), async (req, res) => {
  try {
    const { deliveryId } = req.params;
    
    const [partner] = await db.query(
      'SELECT id, is_available FROM delivery_partners WHERE user_id = ?',
      [req.user.id]
    );
    
    if (!partner) {
      return res.status(404).json({
        success: false,
        error: 'Delivery partner profile not found'
      });
    }
    
    if (!partner.is_available) {
      return res.status(400).json({
        success: false,
        error: 'You are currently unavailable for deliveries'
      });
    }
    
    const [delivery] = await db.query(
      'SELECT * FROM deliveries WHERE id = ? AND status = "pending_assignment"',
      [deliveryId]
    );
    
    if (!delivery) {
      return res.status(404).json({
        success: false,
        error: 'Delivery not available'
      });
    }
    
    await db.transaction(async (connection) => {
      // Assign delivery
      await connection.execute(
        `UPDATE deliveries 
         SET delivery_partner_id = ?, status = 'assigned', assigned_at = NOW()
         WHERE id = ?`,
        [partner.id, deliveryId]
      );
      
      // Update order status
      await connection.execute(
        `UPDATE orders SET status = 'processing' WHERE id = ?`,
        [delivery.order_id]
      );
      
      // Add status history
      await connection.execute(
        `INSERT INTO order_status_history (order_id, status, previous_status, notes)
         VALUES (?, 'processing', 'confirmed', 'Delivery partner assigned')`,
        [delivery.order_id]
      );
    });
    
    logger.audit('DELIVERY_ACCEPTED', 'delivery', {
      deliveryId,
      partnerId: partner.id,
      userId: req.user.id
    });
    
    res.json({
      success: true,
      message: 'Delivery accepted successfully'
    });
  } catch (error) {
    logger.error('Accept delivery error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to accept delivery'
    });
  }
});

router.post('/:deliveryId/update-status', requireRole('delivery_partner'), [
  body('status').isIn(['picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'failed'])
], async (req, res) => {
  try {
    const { deliveryId } = req.params;
    const { status, location, notes, recipientName } = req.body;
    
    const [partner] = await db.query(
      'SELECT id FROM delivery_partners WHERE user_id = ?',
      [req.user.id]
    );
    
    const [delivery] = await db.query(
      'SELECT * FROM deliveries WHERE id = ? AND delivery_partner_id = ?',
      [deliveryId, partner.id]
    );
    
    if (!delivery) {
      return res.status(404).json({
        success: false,
        error: 'Delivery not found or not assigned to you'
      });
    }
    
    const updateFields = ['status = ?'];
    const params = [status];
    
    if (status === 'picked_up') {
      updateFields.push('picked_up_at = NOW()');
    } else if (status === 'delivered') {
      updateFields.push('delivered_at = NOW()');
      if (recipientName) {
        updateFields.push('recipient_name = ?');
        params.push(recipientName);
      }
    }
    
    params.push(deliveryId);
    
    await db.query(
      `UPDATE deliveries SET ${updateFields.join(', ')}, updated_at = NOW() WHERE id = ?`,
      params
    );
    
    // Update order status
    const orderStatusMap = {
      'picked_up': 'shipped',
      'in_transit': 'shipped',
      'out_for_delivery': 'out_for_delivery',
      'delivered': 'delivered'
    };
    
    if (orderStatusMap[status]) {
      await db.query(
        'UPDATE orders SET status = ? WHERE id = ?',
        [orderStatusMap[status], delivery.order_id]
      );
      
      await db.query(
        `INSERT INTO order_status_history (order_id, status, previous_status, notes)
         VALUES (?, ?, ?, ?)`,
        [delivery.order_id, orderStatusMap[status], delivery.status, notes || `Delivery: ${status}`]
      );
    }
    
    // Track location
    if (location && location.lat && location.lng) {
      await db.query(
        `INSERT INTO delivery_tracking (delivery_id, latitude, longitude, accuracy_meters, speed_kmh, heading)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [deliveryId, location.lat, location.lng, location.accuracy, location.speed, location.heading]
      );
    }
    
    logger.audit('DELIVERY_STATUS_UPDATED', 'delivery', {
      deliveryId,
      previousStatus: delivery.status,
      newStatus: status,
      partnerId: partner.id
    });
    
    res.json({
      success: true,
      message: 'Status updated successfully'
    });
  } catch (error) {
    logger.error('Update delivery status error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update status'
    });
  }
});

router.post('/update-location', requireRole('delivery_partner'), async (req, res) => {
  try {
    const { latitude, longitude, accuracy, speed, heading } = req.body;
    
    await db.query(
      `UPDATE delivery_partners 
       SET current_latitude = ?, current_longitude = ?, location_updated_at = NOW()
       WHERE user_id = ?`,
      [latitude, longitude, req.user.id]
    );
    
    // Also update any active deliveries
    const [partner] = await db.query(
      'SELECT id FROM delivery_partners WHERE user_id = ?',
      [req.user.id]
    );
    
    const activeDeliveries = await db.query(
      `SELECT id FROM deliveries 
       WHERE delivery_partner_id = ? 
         AND status IN ('assigned', 'picked_up', 'in_transit', 'out_for_delivery')`,
      [partner.id]
    );
    
    for (const delivery of activeDeliveries) {
      await db.query(
        `INSERT INTO delivery_tracking (delivery_id, latitude, longitude, accuracy_meters, speed_kmh, heading)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [delivery.id, latitude, longitude, accuracy, speed, heading]
      );
    }
    
    res.json({
      success: true,
      message: 'Location updated'
    });
  } catch (error) {
    logger.error('Update location error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update location'
    });
  }
});

router.get('/:deliveryId/tracking', authenticate, async (req, res) => {
  try {
    const { deliveryId } = req.params;
    
    // Verify access
    const [delivery] = await db.query(
      `SELECT d.*, o.customer_id
       FROM deliveries d
       JOIN orders o ON d.order_id = o.id
       WHERE d.id = ?`,
      [deliveryId]
    );
    
    if (!delivery) {
      return res.status(404).json({
        success: false,
        error: 'Delivery not found'
      });
    }
    
    // Check permissions
    if (req.user.role === 'customer' && delivery.customer_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        error: 'Access denied'
      });
    }
    
    const tracking = await db.query(
      `SELECT latitude, longitude, accuracy_meters, speed_kmh, heading, recorded_at
       FROM delivery_tracking
       WHERE delivery_id = ?
       ORDER BY recorded_at DESC
       LIMIT 100`,
      [deliveryId]
    );
    
    res.json({
      success: true,
      data: {
        delivery: {
          id: delivery.id,
          status: delivery.status,
          pickupLatitude: delivery.pickup_latitude,
          pickupLongitude: delivery.pickup_longitude,
          deliveryLatitude: delivery.delivery_latitude,
          deliveryLongitude: delivery.delivery_longitude
        },
        tracking: tracking.reverse() // Oldest first
      }
    });
  } catch (error) {
    logger.error('Get tracking error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch tracking'
    });
  }
});

// =============================================================================
// CUSTOMER TRACKING
// =============================================================================

router.get('/track/:orderNumber', authenticate, async (req, res) => {
  try {
    const { orderNumber } = req.params;
    
    const [order] = await db.query(
      `SELECT o.id, o.customer_id, o.status, 
              d.id as delivery_id, d.status as delivery_status,
              d.pickup_latitude, d.pickup_longitude,
              d.delivery_latitude, d.delivery_longitude,
              d.estimated_distance_km, d.estimated_duration_min,
              dp.current_latitude as driver_lat, dp.current_longitude as driver_lng,
              dp.location_updated_at
       FROM orders o
       LEFT JOIN deliveries d ON o.id = d.order_id
       LEFT JOIN delivery_partners dp ON d.delivery_partner_id = dp.id
       WHERE o.order_number = ?`,
      [orderNumber]
    );
    
    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found'
      });
    }
    
    if (req.user.role === 'customer' && order.customer_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        error: 'Access denied'
      });
    }
    
    res.json({
      success: true,
      data: {
        orderStatus: order.status,
        deliveryStatus: order.delivery_status,
        estimatedDistance: order.estimated_distance_km,
        estimatedDuration: order.estimated_duration_min,
        pickupLocation: order.pickup_latitude ? {
          lat: order.pickup_latitude,
          lng: order.pickup_longitude
        } : null,
        deliveryLocation: order.delivery_latitude ? {
          lat: order.delivery_latitude,
          lng: order.delivery_longitude
        } : null,
        driverLocation: order.driver_lat ? {
          lat: order.driver_lat,
          lng: order.driver_lng,
          updatedAt: order.location_updated_at
        } : null
      }
    });
  } catch (error) {
    logger.error('Track order error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to track order'
    });
  }
});

module.exports = router;
