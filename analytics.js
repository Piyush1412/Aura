/**
 * AURA Platform - Analytics Routes
 * Platform-wide analytics and reporting
 * @module routes/analytics
 */

const express = require('express');
const db = require('../config/database');
const logger = require('../config/logger');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

// =============================================================================
// PLATFORM ANALYTICS (Admin)
// =============================================================================

router.get('/platform', requireRole('admin'), async (req, res) => {
  try {
    const { period = '30d' } = req.query;
    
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
    
    // Revenue over time
    const revenueData = await db.query(
      `SELECT 
        DATE(created_at) as date,
        COUNT(*) as orders,
        SUM(total_amount) as revenue,
        SUM(subtotal) as subtotal,
        SUM(tax_amount) as tax,
        SUM(shipping_amount) as shipping
       FROM orders
       WHERE created_at >= ${dateFilter}
         AND status NOT IN ('cancelled', 'refunded')
       GROUP BY DATE(created_at)
       ORDER BY date ASC`
    );
    
    // User growth
    const userGrowth = await db.query(
      `SELECT 
        DATE(created_at) as date,
        COUNT(*) as new_users,
        SUM(CASE WHEN role_id = 1 THEN 1 ELSE 0 END) as new_customers,
        SUM(CASE WHEN role_id = 2 THEN 1 ELSE 0 END) as new_vendors
       FROM users
       WHERE created_at >= ${dateFilter}
       GROUP BY DATE(created_at)
       ORDER BY date ASC`
    );
    
    // Top categories
    const topCategories = await db.query(
      `SELECT 
        c.name,
        COUNT(DISTINCT o.id) as orders,
        SUM(oi.total_price) as revenue
       FROM order_items oi
       JOIN products p ON oi.product_id = p.id
       JOIN categories c ON p.category_id = c.id
       JOIN orders o ON oi.order_id = o.id
       WHERE o.created_at >= ${dateFilter}
         AND o.status NOT IN ('cancelled', 'refunded')
       GROUP BY c.id
       ORDER BY revenue DESC
       LIMIT 10`
    );
    
    // Top vendors
    const topVendors = await db.query(
      `SELECT 
        v.business_name,
        COUNT(DISTINCT o.id) as orders,
        SUM(oi.total_price) as revenue,
        AVG(pr.rating) as rating
       FROM order_items oi
       JOIN vendors v ON oi.vendor_id = v.id
       JOIN orders o ON oi.order_id = o.id
       LEFT JOIN product_reviews pr ON oi.product_id = pr.product_id
       WHERE o.created_at >= ${dateFilter}
         AND o.status NOT IN ('cancelled', 'refunded')
       GROUP BY v.id
       ORDER BY revenue DESC
       LIMIT 10`
    );
    
    // Summary stats
    const [summary] = await db.query(
      `SELECT 
        COUNT(DISTINCT o.id) as total_orders,
        SUM(o.total_amount) as total_revenue,
        COUNT(DISTINCT o.customer_id) as unique_customers,
        AVG(o.total_amount) as avg_order_value
       FROM orders o
       WHERE o.created_at >= ${dateFilter}
         AND o.status NOT IN ('cancelled', 'refunded')`
    );
    
    res.json({
      success: true,
      data: {
        summary,
        revenueData,
        userGrowth,
        topCategories,
        topVendors
      }
    });
  } catch (error) {
    logger.error('Platform analytics error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch analytics'
    });
  }
});

// =============================================================================
// VENDOR ANALYTICS
// =============================================================================

router.get('/vendor', requireRole('vendor', 'admin'), async (req, res) => {
  try {
    const { period = '30d' } = req.query;
    
    const [vendor] = await db.query(
      'SELECT id FROM vendors WHERE user_id = ?',
      [req.user.id]
    );
    
    if (!vendor) {
      return res.status(404).json({
        success: false,
        error: 'Vendor profile not found'
      });
    }
    
    let dateFilter;
    switch (period) {
      case '7d':
        dateFilter = 'INTERVAL 7 DAY';
        break;
      case '30d':
        dateFilter = 'INTERVAL 30 DAY';
        break;
      case '90d':
        dateFilter = 'INTERVAL 90 DAY';
        break;
      default:
        dateFilter = 'INTERVAL 30 DAY';
    }
    
    // Sales trend
    const salesTrend = await db.query(
      `SELECT 
        DATE(o.created_at) as date,
        COUNT(DISTINCT o.id) as orders,
        SUM(oi.quantity) as units_sold,
        SUM(oi.total_price) as revenue,
        SUM(oi.total_price - oi.vendor_commission) as earnings
       FROM order_items oi
       JOIN orders o ON oi.order_id = o.id
       WHERE oi.vendor_id = ?
         AND o.created_at >= DATE_SUB(CURDATE(), ${dateFilter})
         AND o.status NOT IN ('cancelled', 'refunded')
       GROUP BY DATE(o.created_at)
       ORDER BY date ASC`,
      [vendor.id]
    );
    
    // Product performance
    const productPerformance = await db.query(
      `SELECT 
        p.id, p.name, p.sku,
        SUM(oi.quantity) as units_sold,
        SUM(oi.total_price) as revenue,
        AVG(pr.rating) as avg_rating,
        COUNT(pr.id) as review_count
       FROM products p
       LEFT JOIN order_items oi ON p.id = oi.product_id
       LEFT JOIN orders o ON oi.order_id = o.id 
         AND o.created_at >= DATE_SUB(CURDATE(), ${dateFilter})
         AND o.status NOT IN ('cancelled', 'refunded')
       LEFT JOIN product_reviews pr ON p.id = pr.product_id
       WHERE p.vendor_id = ?
       GROUP BY p.id
       ORDER BY revenue DESC
       LIMIT 20`,
      [vendor.id]
    );
    
    // Customer insights
    const customerInsights = await db.query(
      `SELECT 
        COUNT(DISTINCT o.customer_id) as total_customers,
        COUNT(DISTINCT CASE WHEN o2.customer_id IS NULL THEN o.customer_id END) as new_customers,
        COUNT(DISTINCT CASE WHEN o2.customer_id IS NOT NULL THEN o.customer_id END) as returning_customers
       FROM orders o
       JOIN order_items oi ON o.id = oi.order_id
       LEFT JOIN (
         SELECT DISTINCT customer_id 
         FROM orders 
         WHERE created_at < DATE_SUB(CURDATE(), ${dateFilter})
       ) o2 ON o.customer_id = o2.customer_id
       WHERE oi.vendor_id = ?
         AND o.created_at >= DATE_SUB(CURDATE(), ${dateFilter})
         AND o.status NOT IN ('cancelled', 'refunded')`,
      [vendor.id]
    );
    
    res.json({
      success: true,
      data: {
        salesTrend,
        productPerformance,
        customerInsights: customerInsights[0]
      }
    });
  } catch (error) {
    logger.error('Vendor analytics error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch analytics'
    });
  }
});

// =============================================================================
// REAL-TIME METRICS
// =============================================================================

router.get('/realtime', requireRole('admin'), async (req, res) => {
  try {
    // Current active users (last 15 minutes)
    const [activeUsers] = await db.query(
      `SELECT COUNT(DISTINCT id) as count
       FROM users
       WHERE last_login_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)`
    );
    
    // Orders in last hour
    const [recentOrders] = await db.query(
      `SELECT COUNT(*) as count, SUM(total_amount) as revenue
       FROM orders
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)
         AND status NOT IN ('cancelled', 'refunded')`
    );
    
    // Active deliveries
    const [activeDeliveries] = await db.query(
      `SELECT COUNT(*) as count,
              SUM(CASE WHEN status = 'in_transit' THEN 1 ELSE 0 END) as in_transit,
              SUM(CASE WHEN status = 'out_for_delivery' THEN 1 ELSE 0 END) as out_for_delivery
       FROM deliveries
       WHERE status IN ('assigned', 'picked_up', 'in_transit', 'out_for_delivery')`
    );
    
    // Low stock alerts
    const [lowStock] = await db.query(
      `SELECT COUNT(*) as count
       FROM products
       WHERE quantity_in_stock <= low_stock_threshold`
    );
    
    res.json({
      success: true,
      data: {
        activeUsers: activeUsers.count,
        recentOrders: {
          count: recentOrders.count,
          revenue: recentOrders.revenue || 0
        },
        activeDeliveries: {
          total: activeDeliveries.count,
          inTransit: activeDeliveries.in_transit,
          outForDelivery: activeDeliveries.out_for_delivery
        },
        alerts: {
          lowStock: lowStock.count
        }
      }
    });
  } catch (error) {
    logger.error('Realtime metrics error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch metrics'
    });
  }
});

module.exports = router;
