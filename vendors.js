/**
 * AURA Platform - Vendor Routes
 * Vendor dashboard, inventory, and analytics
 * @module routes/vendors
 */

const express = require('express');
const { body, query } = require('express-validator');

const db = require('../config/database');
const logger = require('../config/logger');
const { authenticate, requireRole, requireVendorApproval } = require('../middleware/auth');

const router = express.Router();

// Apply authentication to all routes
router.use(authenticate);
router.use(requireRole('vendor', 'admin'));

// =============================================================================
// DASHBOARD
// =============================================================================

router.get('/dashboard', requireVendorApproval, async (req, res) => {
  try {
    const [vendor] = await db.query(
      'SELECT * FROM vendors WHERE user_id = ?',
      [req.user.id]
    );
    
    if (!vendor) {
      return res.status(404).json({
        success: false,
        error: 'Vendor profile not found'
      });
    }
    
    // Get sales stats
    const [salesStats] = await db.query(
      `SELECT 
        COUNT(DISTINCT o.id) as total_orders,
        SUM(oi.total_price) as total_revenue,
        SUM(oi.vendor_commission) as total_commission,
        SUM(oi.total_price - oi.vendor_commission) as net_earnings
       FROM orders o
       JOIN order_items oi ON o.id = oi.order_id
       WHERE oi.vendor_id = ? AND o.status NOT IN ('cancelled', 'refunded')`,
      [vendor.id]
    );
    
    // Get today's sales
    const [todayStats] = await db.query(
      `SELECT 
        COUNT(DISTINCT o.id) as today_orders,
        COALESCE(SUM(oi.total_price - oi.vendor_commission), 0) as today_earnings
       FROM orders o
       JOIN order_items oi ON o.id = oi.order_id
       WHERE oi.vendor_id = ? 
         AND DATE(o.created_at) = CURDATE()
         AND o.status NOT IN ('cancelled', 'refunded')`,
      [vendor.id]
    );
    
    // Get product stats
    const [productStats] = await db.query(
      `SELECT 
        COUNT(*) as total_products,
        SUM(CASE WHEN is_active = TRUE THEN 1 ELSE 0 END) as active_products,
        SUM(CASE WHEN quantity_in_stock <= low_stock_threshold THEN 1 ELSE 0 END) as low_stock_count,
        SUM(CASE WHEN quantity_in_stock = 0 THEN 1 ELSE 0 END) as out_of_stock_count
       FROM products
       WHERE vendor_id = ?`,
      [vendor.id]
    );
    
    // Get pending orders
    const [pendingOrders] = await db.query(
      `SELECT COUNT(DISTINCT o.id) as count
       FROM orders o
       JOIN order_items oi ON o.id = oi.order_id
       WHERE oi.vendor_id = ? AND o.status IN ('pending', 'confirmed', 'processing')`,
      [vendor.id]
    );
    
    // Get recent orders
    const recentOrders = await db.query(
      `SELECT DISTINCT o.id, o.order_number, o.status, o.total_amount, o.created_at
       FROM orders o
       JOIN order_items oi ON o.id = oi.order_id
       WHERE oi.vendor_id = ?
       ORDER BY o.created_at DESC
       LIMIT 5`,
      [vendor.id]
    );
    
    // Get low stock alerts
    const lowStockAlerts = await db.query(
      `SELECT id, name, sku, quantity_in_stock, low_stock_threshold
       FROM products
       WHERE vendor_id = ? AND quantity_in_stock <= low_stock_threshold
       ORDER BY quantity_in_stock ASC
       LIMIT 5`,
      [vendor.id]
    );
    
    res.json({
      success: true,
      data: {
        vendor: {
          id: vendor.id,
          businessName: vendor.business_name,
          rating: vendor.rating,
          totalSales: vendor.total_sales,
          isApproved: vendor.is_approved,
          status: vendor.status
        },
        stats: {
          totalOrders: parseInt(salesStats.total_orders) || 0,
          totalRevenue: parseFloat(salesStats.total_revenue) || 0,
          totalCommission: parseFloat(salesStats.total_commission) || 0,
          netEarnings: parseFloat(salesStats.net_earnings) || 0,
          todayOrders: parseInt(todayStats.today_orders) || 0,
          todayEarnings: parseFloat(todayStats.today_earnings) || 0,
          pendingOrders: parseInt(pendingOrders.count) || 0
        },
        products: {
          total: productStats.total_products,
          active: productStats.active_products,
          lowStock: productStats.low_stock_count,
          outOfStock: productStats.out_of_stock_count
        },
        recentOrders,
        lowStockAlerts
      }
    });
  } catch (error) {
    logger.error('Vendor dashboard error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to load dashboard'
    });
  }
});

// =============================================================================
// INVENTORY MANAGEMENT
// =============================================================================

router.get('/inventory', requireVendorApproval, [
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('alertOnly').optional().isBoolean()
], async (req, res) => {
  try {
    const { page = 1, limit = 20, alertOnly = false } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    
    const [vendor] = await db.query(
      'SELECT id FROM vendors WHERE user_id = ?',
      [req.user.id]
    );
    
    let whereClause = 'WHERE p.vendor_id = ?';
    const params = [vendor.id];
    
    if (alertOnly === 'true') {
      whereClause += ' AND p.quantity_in_stock <= p.low_stock_threshold';
    }
    
    const products = await db.query(
      `SELECT p.id, p.sku, p.name, p.quantity_in_stock, 
              p.low_stock_threshold, p.is_active, p.created_at,
              c.name as category_name
       FROM products p
       JOIN categories c ON p.category_id = c.id
       ${whereClause}
       ORDER BY 
         CASE WHEN p.quantity_in_stock <= p.low_stock_threshold THEN 0 ELSE 1 END,
         p.quantity_in_stock ASC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit, 10), offset]
    );
    
    res.json({
      success: true,
      data: { products }
    });
  } catch (error) {
    logger.error('Get inventory error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch inventory'
    });
  }
});

router.post('/inventory/update', requireVendorApproval, async (req, res) => {
  try {
    const { productId, newQuantity, reason } = req.body;
    
    const [vendor] = await db.query(
      'SELECT id FROM vendors WHERE user_id = ?',
      [req.user.id]
    );
    
    const [product] = await db.query(
      'SELECT * FROM products WHERE id = ? AND vendor_id = ?',
      [productId, vendor.id]
    );
    
    if (!product) {
      return res.status(404).json({
        success: false,
        error: 'Product not found'
      });
    }
    
    await db.query(
      `INSERT INTO inventory_logs (
        product_id, vendor_id, previous_quantity, new_quantity,
        adjustment, reason, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, 'adjustment', ?, ?)`,
      [
        productId, vendor.id, product.quantity_in_stock,
        newQuantity, newQuantity - product.quantity_in_stock,
        reason, req.user.id
      ]
    );
    
    await db.query(
      'UPDATE products SET quantity_in_stock = ? WHERE id = ?',
      [newQuantity, productId]
    );
    
    logger.audit('INVENTORY_UPDATED', 'inventory', {
      productId,
      vendorId: vendor.id,
      previousQuantity: product.quantity_in_stock,
      newQuantity,
      updatedBy: req.user.id
    });
    
    res.json({
      success: true,
      message: 'Inventory updated successfully'
    });
  } catch (error) {
    logger.error('Update inventory error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update inventory'
    });
  }
});

// =============================================================================
// ANALYTICS
// =============================================================================

router.get('/analytics/sales', requireVendorApproval, async (req, res) => {
  try {
    const { period = '30d' } = req.query;
    
    const [vendor] = await db.query(
      'SELECT id FROM vendors WHERE user_id = ?',
      [req.user.id]
    );
    
    let dateFilter;
    switch (period) {
      case '7d':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 7 DAY)';
        break;
      case '30d':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 30 DAY)';
        break;
      case '90d':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 90 DAY)';
        break;
      case '1y':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 1 YEAR)';
        break;
      default:
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 30 DAY)';
    }
    
    // Daily sales data
    const dailySales = await db.query(
      `SELECT 
        DATE(o.created_at) as date,
        COUNT(DISTINCT o.id) as orders,
        SUM(oi.total_price) as revenue,
        SUM(oi.total_price - oi.vendor_commission) as earnings
       FROM orders o
       JOIN order_items oi ON o.id = oi.order_id
       WHERE oi.vendor_id = ? 
         AND o.created_at >= ${dateFilter}
         AND o.status NOT IN ('cancelled', 'refunded')
       GROUP BY DATE(o.created_at)
       ORDER BY date ASC`,
      [vendor.id]
    );
    
    // Top products
    const topProducts = await db.query(
      `SELECT 
        p.id, p.name, p.sku,
        SUM(oi.quantity) as units_sold,
        SUM(oi.total_price - oi.vendor_commission) as earnings
       FROM order_items oi
       JOIN products p ON oi.product_id = p.id
       JOIN orders o ON oi.order_id = o.id
       WHERE oi.vendor_id = ?
         AND o.created_at >= ${dateFilter}
         AND o.status NOT IN ('cancelled', 'refunded')
       GROUP BY p.id
       ORDER BY earnings DESC
       LIMIT 10`,
      [vendor.id]
    );
    
    res.json({
      success: true,
      data: {
        dailySales,
        topProducts
      }
    });
  } catch (error) {
    logger.error('Get sales analytics error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch analytics'
    });
  }
});

// =============================================================================
// PROFILE MANAGEMENT
// =============================================================================

router.get('/profile', async (req, res) => {
  try {
    const [vendor] = await db.query(
      `SELECT v.*, u.email, u.created_at as member_since
       FROM vendors v
       JOIN users u ON v.user_id = u.id
       WHERE v.user_id = ?`,
      [req.user.id]
    );
    
    if (!vendor) {
      return res.status(404).json({
        success: false,
        error: 'Vendor profile not found'
      });
    }
    
    res.json({
      success: true,
      data: { vendor }
    });
  } catch (error) {
    logger.error('Get vendor profile error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch profile'
    });
  }
});

router.patch('/profile', requireVendorApproval, async (req, res) => {
  try {
    const allowedFields = [
      'business_name', 'description', 'logo_url', 'banner_url',
      'business_phone_encrypted', 'business_address_encrypted'
    ];
    
    const updates = [];
    const params = [];
    
    allowedFields.forEach(field => {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = ?`);
        params.push(req.body[field]);
      }
    });
    
    if (updates.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No fields to update'
      });
    }
    
    params.push(req.user.id);
    
    await db.query(
      `UPDATE vendors SET ${updates.join(', ')}, updated_at = NOW() WHERE user_id = ?`,
      params
    );
    
    res.json({
      success: true,
      message: 'Profile updated successfully'
    });
  } catch (error) {
    logger.error('Update vendor profile error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update profile'
    });
  }
});

module.exports = router;
