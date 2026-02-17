/**
 * AURA Platform - Admin Routes
 * Platform administration and control
 * @module routes/admin
 */

const express = require('express');
const { body } = require('express-validator');

const db = require('../config/database');
const logger = require('../config/logger');
const { authenticate, requireRole } = require('../middleware/auth');
const { sensitiveOperationLimiter } = require('../middleware/security');

const router = express.Router();

router.use(authenticate);
router.use(requireRole('admin'));

// =============================================================================
// DASHBOARD
// =============================================================================

router.get('/dashboard', async (req, res) => {
  try {
    // User stats
    const [userStats] = await db.query(
      `SELECT 
        COUNT(*) as total_users,
        SUM(CASE WHEN role_id = 1 THEN 1 ELSE 0 END) as customers,
        SUM(CASE WHEN role_id = 2 THEN 1 ELSE 0 END) as vendors,
        SUM(CASE WHEN role_id = 3 THEN 1 ELSE 0 END) as delivery_partners,
        SUM(CASE WHEN DATE(created_at) = CURDATE() THEN 1 ELSE 0 END) as new_today
       FROM users`
    );
    
    // Order stats
    const [orderStats] = await db.query(
      `SELECT 
        COUNT(*) as total_orders,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_orders,
        SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered_orders,
        SUM(CASE WHEN DATE(created_at) = CURDATE() THEN 1 ELSE 0 END) as orders_today,
        SUM(total_amount) as total_revenue
       FROM orders
       WHERE status NOT IN ('cancelled', 'refunded')`
    );
    
    // Today's revenue
    const [todayRevenue] = await db.query(
      `SELECT COALESCE(SUM(total_amount), 0) as revenue
       FROM orders
       WHERE DATE(created_at) = CURDATE()
         AND status NOT IN ('cancelled', 'refunded')`
    );
    
    // Pending vendor approvals
    const [pendingVendors] = await db.query(
      `SELECT COUNT(*) as count FROM vendors WHERE status = 'pending'`
    );
    
    // Low stock alerts
    const [lowStockCount] = await db.query(
      `SELECT COUNT(*) as count FROM products WHERE quantity_in_stock <= low_stock_threshold`
    );
    
    // Recent activity
    const recentOrders = await db.query(
      `SELECT o.order_number, o.total_amount, o.status, o.created_at, u.email as customer_email
       FROM orders o
       JOIN users u ON o.customer_id = u.id
       ORDER BY o.created_at DESC
       LIMIT 10`
    );
    
    res.json({
      success: true,
      data: {
        users: userStats,
        orders: {
          ...orderStats,
          todayRevenue: todayRevenue.revenue
        },
        alerts: {
          pendingVendors: pendingVendors.count,
          lowStockProducts: lowStockCount.count
        },
        recentOrders
      }
    });
  } catch (error) {
    logger.error('Admin dashboard error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to load dashboard'
    });
  }
});

// =============================================================================
// VENDOR MANAGEMENT
// =============================================================================

router.get('/vendors/pending', async (req, res) => {
  try {
    const vendors = await db.query(
      `SELECT v.*, u.email, u.created_at as registered_at
       FROM vendors v
       JOIN users u ON v.user_id = u.id
       WHERE v.status = 'pending'
       ORDER BY v.created_at DESC`
    );
    
    res.json({
      success: true,
      data: { vendors }
    });
  } catch (error) {
    logger.error('Get pending vendors error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch vendors'
    });
  }
});

router.post('/vendors/:vendorId/approve', sensitiveOperationLimiter, async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { commissionRate = 10 } = req.body;
    
    await db.query(
      `UPDATE vendors 
       SET status = 'approved', is_approved = TRUE, approved_at = NOW(), 
           approved_by = ?, commission_rate = ?
       WHERE id = ?`,
      [req.user.id, commissionRate, vendorId]
    );
    
    logger.audit('VENDOR_APPROVED', 'vendor', {
      vendorId,
      approvedBy: req.user.id,
      commissionRate
    });
    
    res.json({
      success: true,
      message: 'Vendor approved successfully'
    });
  } catch (error) {
    logger.error('Approve vendor error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to approve vendor'
    });
  }
});

router.post('/vendors/:vendorId/reject', sensitiveOperationLimiter, async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { reason } = req.body;
    
    await db.query(
      `UPDATE vendors SET status = 'suspended' WHERE id = ?`,
      [vendorId]
    );
    
    logger.audit('VENDOR_REJECTED', 'vendor', {
      vendorId,
      rejectedBy: req.user.id,
      reason
    });
    
    res.json({
      success: true,
      message: 'Vendor rejected'
    });
  } catch (error) {
    logger.error('Reject vendor error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to reject vendor'
    });
  }
});

// =============================================================================
// USER MANAGEMENT
// =============================================================================

router.get('/users', async (req, res) => {
  try {
    const { page = 1, limit = 20, role, search } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    
    let whereClause = 'WHERE 1=1';
    const params = [];
    
    if (role) {
      whereClause += ' AND r.name = ?';
      params.push(role);
    }
    
    if (search) {
      whereClause += ' AND (u.email LIKE ? OR u.email_hash = ?)';
      params.push(`%${search}%`, search);
    }
    
    const users = await db.query(
      `SELECT u.id, u.email, u.is_active, u.is_verified, u.last_login_at,
              u.created_at, r.name as role
       FROM users u
       JOIN roles r ON u.role_id = r.id
       ${whereClause}
       ORDER BY u.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit, 10), offset]
    );
    
    const [countResult] = await db.query(
      `SELECT COUNT(*) as total FROM users u
       JOIN roles r ON u.role_id = r.id
       ${whereClause}`,
      params
    );
    
    res.json({
      success: true,
      data: {
        users,
        pagination: {
          currentPage: parseInt(page, 10),
          totalPages: Math.ceil(countResult.total / parseInt(limit, 10)),
          totalItems: countResult.total
        }
      }
    });
  } catch (error) {
    logger.error('Get users error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch users'
    });
  }
});

router.patch('/users/:userId/status', sensitiveOperationLimiter, async (req, res) => {
  try {
    const { userId } = req.params;
    const { isActive, reason } = req.body;
    
    await db.query(
      'UPDATE users SET is_active = ? WHERE id = ?',
      [isActive, userId]
    );
    
    logger.audit('USER_STATUS_CHANGED', 'user', {
      userId,
      isActive,
      changedBy: req.user.id,
      reason
    });
    
    res.json({
      success: true,
      message: `User ${isActive ? 'activated' : 'deactivated'} successfully`
    });
  } catch (error) {
    logger.error('Update user status error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update user status'
    });
  }
});

// =============================================================================
// AUDIT LOGS
// =============================================================================

router.get('/audit-logs', async (req, res) => {
  try {
    const { page = 1, limit = 50, action, userId, startDate, endDate } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    
    let whereClause = 'WHERE 1=1';
    const params = [];
    
    if (action) {
      whereClause += ' AND action = ?';
      params.push(action);
    }
    
    if (userId) {
      whereClause += ' AND user_id = ?';
      params.push(userId);
    }
    
    if (startDate) {
      whereClause += ' AND created_at >= ?';
      params.push(startDate);
    }
    
    if (endDate) {
      whereClause += ' AND created_at <= ?';
      params.push(endDate);
    }
    
    const logs = await db.query(
      `SELECT al.*, u.email as user_email
       FROM audit_logs al
       LEFT JOIN users u ON al.user_id = u.id
       ${whereClause}
       ORDER BY al.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit, 10), offset]
    );
    
    res.json({
      success: true,
      data: { logs }
    });
  } catch (error) {
    logger.error('Get audit logs error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch audit logs'
    });
  }
});

// =============================================================================
// PLATFORM SETTINGS
// =============================================================================

router.get('/settings', async (req, res) => {
  try {
    // Return current platform settings
    res.json({
      success: true,
      data: {
        features: {
          twoFA: process.env.FEATURE_2FA_ENABLED === 'true',
          vendorApproval: process.env.FEATURE_VENDOR_APPROVAL_REQUIRED === 'true',
          emailVerification: process.env.FEATURE_EMAIL_VERIFICATION_REQUIRED === 'true',
          rateLimiting: process.env.FEATURE_RATE_LIMITING_ENABLED === 'true',
          auditLogging: process.env.FEATURE_AUDIT_LOGGING_ENABLED === 'true'
        },
        commission: {
          defaultRate: 10,
          minimumPayout: 50
        },
        shipping: {
          freeThreshold: 50,
          defaultRate: 5.99
        }
      }
    });
  } catch (error) {
    logger.error('Get settings error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch settings'
    });
  }
});

module.exports = router;
