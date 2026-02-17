/**
 * AURA Platform - User Routes
 * User profile and address management
 * @module routes/users
 */

const express = require('express');
const { body } = require('express-validator');

const db = require('../config/database');
const logger = require('../config/logger');
const encryption = require('../utils/encryption');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

// =============================================================================
// PROFILE
// =============================================================================

router.get('/profile', async (req, res) => {
  try {
    const [user] = await db.query(
      `SELECT u.id, u.email, u.is_verified, u.avatar_url, u.created_at,
              r.name as role,
              ${req.user.role === 'customer' ? 'c.loyalty_points, c.total_orders, c.total_spent,' : ''}
              ${req.user.role === 'vendor' ? 'v.business_name, v.rating as vendor_rating, v.status as vendor_status,' : ''}
              ${req.user.role === 'delivery_partner' ? 'dp.vehicle_type, dp.rating as delivery_rating, dp.total_deliveries,' : ''}
              u.first_name_encrypted, u.last_name_encrypted, u.phone_encrypted
       FROM users u
       JOIN roles r ON u.role_id = r.id
       ${req.user.role === 'customer' ? 'LEFT JOIN customers c ON u.id = c.user_id' : ''}
       ${req.user.role === 'vendor' ? 'LEFT JOIN vendors v ON u.id = v.user_id' : ''}
       ${req.user.role === 'delivery_partner' ? 'LEFT JOIN delivery_partners dp ON u.id = dp.user_id' : ''}
       WHERE u.id = ?`,
      [req.user.id]
    );
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    
    // Decrypt PII
    const profile = {
      ...user,
      firstName: encryption.decrypt(user.first_name_encrypted),
      lastName: encryption.decrypt(user.last_name_encrypted),
      phone: encryption.decrypt(user.phone_encrypted)
    };
    
    delete profile.first_name_encrypted;
    delete profile.last_name_encrypted;
    delete profile.phone_encrypted;
    
    res.json({
      success: true,
      data: { profile }
    });
  } catch (error) {
    logger.error('Get profile error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch profile'
    });
  }
});

router.patch('/profile', [
  body('firstName').optional().trim().isLength({ min: 2 }),
  body('lastName').optional().trim().isLength({ min: 2 }),
  body('phone').optional().trim()
], async (req, res) => {
  try {
    const { firstName, lastName, phone, avatarUrl } = req.body;
    
    const updates = [];
    const params = [];
    
    if (firstName) {
      updates.push('first_name_encrypted = ?');
      params.push(encryption.encrypt(firstName));
    }
    
    if (lastName) {
      updates.push('last_name_encrypted = ?');
      params.push(encryption.encrypt(lastName));
    }
    
    if (phone) {
      updates.push('phone_encrypted = ?');
      params.push(encryption.encrypt(phone));
    }
    
    if (avatarUrl) {
      updates.push('avatar_url = ?');
      params.push(avatarUrl);
    }
    
    if (updates.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No fields to update'
      });
    }
    
    params.push(req.user.id);
    
    await db.query(
      `UPDATE users SET ${updates.join(', ')}, updated_at = NOW() WHERE id = ?`,
      params
    );
    
    logger.audit('PROFILE_UPDATED', 'user', {
      userId: req.user.id,
      fields: Object.keys(req.body)
    });
    
    res.json({
      success: true,
      message: 'Profile updated successfully'
    });
  } catch (error) {
    logger.error('Update profile error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update profile'
    });
  }
});

// =============================================================================
// ADDRESSES
// =============================================================================

router.get('/addresses', async (req, res) => {
  try {
    const addresses = await db.query(
      `SELECT id, label, is_default, created_at,
              address_data_encrypted
       FROM user_addresses
       WHERE user_id = ?
       ORDER BY is_default DESC, created_at DESC`,
      [req.user.id]
    );
    
    res.json({
      success: true,
      data: {
        addresses: addresses.map(a => ({
          ...a,
          address: JSON.parse(encryption.decrypt(a.address_data_encrypted) || '{}')
        }))
      }
    });
  } catch (error) {
    logger.error('Get addresses error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch addresses'
    });
  }
});

router.post('/addresses', [
  body('label').isIn(['home', 'work', 'other']),
  body('address').isObject(),
  body('address.street').isString(),
  body('address.city').isString(),
  body('address.state').isString(),
  body('address.zipCode').isString(),
  body('address.country').isString(),
  body('isDefault').optional().isBoolean()
], async (req, res) => {
  try {
    const { label, address, isDefault = false } = req.body;
    
    const encryptedAddress = encryption.encrypt(JSON.stringify(address));
    
    await db.transaction(async (connection) => {
      if (isDefault) {
        await connection.execute(
          'UPDATE user_addresses SET is_default = FALSE WHERE user_id = ?',
          [req.user.id]
        );
      }
      
      const [result] = await connection.execute(
        `INSERT INTO user_addresses (user_id, label, address_data_encrypted, is_default)
         VALUES (?, ?, ?, ?)`,
        [req.user.id, label, encryptedAddress, isDefault]
      );
      
      return result.insertId;
    });
    
    res.status(201).json({
      success: true,
      message: 'Address added successfully'
    });
  } catch (error) {
    logger.error('Add address error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to add address'
    });
  }
});

// =============================================================================
// NOTIFICATIONS
// =============================================================================

router.get('/notifications', async (req, res) => {
  try {
    const { page = 1, limit = 20, unreadOnly = false } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    
    let whereClause = 'WHERE user_id = ?';
    const params = [req.user.id];
    
    if (unreadOnly === 'true') {
      whereClause += ' AND is_read = FALSE';
    }
    
    const notifications = await db.query(
      `SELECT id, type, title, content, data, is_read, created_at
       FROM notifications
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit, 10), offset]
    );
    
    const [unreadCount] = await db.query(
      `SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = FALSE`,
      [req.user.id]
    );
    
    res.json({
      success: true,
      data: {
        notifications: notifications.map(n => ({
          ...n,
          data: JSON.parse(n.data || '{}')
        })),
        unreadCount: unreadCount.count
      }
    });
  } catch (error) {
    logger.error('Get notifications error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch notifications'
    });
  }
});

router.patch('/notifications/:id/read', async (req, res) => {
  try {
    const { id } = req.params;
    
    await db.query(
      'UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    
    res.json({
      success: true,
      message: 'Notification marked as read'
    });
  } catch (error) {
    logger.error('Mark notification read error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update notification'
    });
  }
});

module.exports = router;
