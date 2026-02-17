/**
 * AURA Platform - Product Routes
 * Product catalog, search, and management
 * @module routes/products
 */

const express = require('express');
const { body, query, validationResult } = require('express-validator');

const db = require('../config/database');
const logger = require('../config/logger');
const { authenticate, optionalAuth, requireRole, requireVendorApproval } = require('../middleware/auth');
const { sensitiveOperationLimiter } = require('../middleware/security');

const router = express.Router();

// =============================================================================
// PUBLIC ROUTES
// =============================================================================

// Get all products with filtering
router.get('/', [
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('category').optional().isString(),
  query('minPrice').optional().isFloat({ min: 0 }),
  query('maxPrice').optional().isFloat({ min: 0 }),
  query('sort').optional().isIn(['price_asc', 'price_desc', 'newest', 'popular', 'rating']),
  query('search').optional().isString().trim()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: 'Invalid query parameters',
        details: errors.array()
      });
    }
    
    const {
      page = 1,
      limit = 20,
      category,
      minPrice,
      maxPrice,
      sort = 'newest',
      search,
      vendor,
      featured
    } = req.query;
    
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    
    // Build query dynamically
    let whereConditions = ['p.is_active = TRUE'];
    const params = [];
    
    if (category) {
      whereConditions.push('(c.slug = ? OR c.id = ?)');
      params.push(category, category);
    }
    
    if (minPrice) {
      whereConditions.push('p.base_price >= ?');
      params.push(minPrice);
    }
    
    if (maxPrice) {
      whereConditions.push('p.base_price <= ?');
      params.push(maxPrice);
    }
    
    if (vendor) {
      whereConditions.push('v.slug = ?');
      params.push(vendor);
    }
    
    if (featured === 'true') {
      whereConditions.push('p.is_featured = TRUE');
    }
    
    if (search) {
      whereConditions.push('(MATCH(p.name, p.description) AGAINST(? IN BOOLEAN MODE) OR p.name LIKE ?)');
      params.push(search, `%${search}%`);
    }
    
    const whereClause = whereConditions.join(' AND ');
    
    // Sort mapping
    const sortMap = {
      price_asc: 'p.base_price ASC',
      price_desc: 'p.base_price DESC',
      newest: 'p.created_at DESC',
      popular: 'p.total_sales DESC',
      rating: 'p.rating DESC'
    };
    const orderBy = sortMap[sort] || sortMap.newest;
    
    // Get products
    const products = await db.query(
      `SELECT p.id, p.sku, p.name, p.slug, p.short_description, 
              p.base_price, p.sale_price, p.quantity_in_stock,
              p.rating, p.review_count, p.images, p.is_featured,
              p.created_at,
              v.id as vendor_id, v.business_name, v.slug as vendor_slug, v.rating as vendor_rating,
              c.name as category_name, c.slug as category_slug
       FROM products p
       JOIN vendors v ON p.vendor_id = v.id
       JOIN categories c ON p.category_id = c.id
       WHERE ${whereClause}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit, 10), offset]
    );
    
    // Get total count for pagination
    const [countResult] = await db.query(
      `SELECT COUNT(*) as total FROM products p
       JOIN vendors v ON p.vendor_id = v.id
       JOIN categories c ON p.category_id = c.id
       WHERE ${whereClause}`,
      params
    );
    
    const total = countResult.total;
    const totalPages = Math.ceil(total / parseInt(limit, 10));
    
    res.json({
      success: true,
      data: {
        products: products.map(p => ({
          ...p,
          images: JSON.parse(p.images || '[]')
        })),
        pagination: {
          currentPage: parseInt(page, 10),
          totalPages,
          totalItems: total,
          itemsPerPage: parseInt(limit, 10),
          hasNextPage: parseInt(page, 10) < totalPages,
          hasPrevPage: parseInt(page, 10) > 1
        }
      }
    });
  } catch (error) {
    logger.error('Get products error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch products'
    });
  }
});

// Get single product
router.get('/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    
    const [product] = await db.query(
      `SELECT p.*, 
              v.id as vendor_id, v.business_name, v.slug as vendor_slug, 
              v.rating as vendor_rating, v.total_sales as vendor_sales,
              c.name as category_name, c.slug as category_slug
       FROM products p
       JOIN vendors v ON p.vendor_id = v.id
       JOIN categories c ON p.category_id = c.id
       WHERE p.slug = ? AND p.is_active = TRUE`,
      [slug]
    );
    
    if (!product) {
      return res.status(404).json({
        success: false,
        error: 'Product not found'
      });
    }
    
    // Increment view count
    await db.query(
      'UPDATE products SET views_count = views_count + 1 WHERE id = ?',
      [product.id]
    );
    
    // Get variants
    const variants = await db.query(
      `SELECT id, variant_name, attributes, price_adjustment, 
              quantity_in_stock, image_url, is_active
       FROM product_variants
       WHERE product_id = ? AND is_active = TRUE`,
      [product.id]
    );
    
    // Get reviews
    const reviews = await db.query(
      `SELECT pr.*, u.email as customer_email
       FROM product_reviews pr
       JOIN users u ON pr.customer_id = u.id
       WHERE pr.product_id = ? AND pr.is_approved = TRUE
       ORDER BY pr.created_at DESC
       LIMIT 10`,
      [product.id]
    );
    
    res.json({
      success: true,
      data: {
        ...product,
        images: JSON.parse(product.images || '[]'),
        attributes: JSON.parse(product.attributes || '{}'),
        dimensions: JSON.parse(product.dimensions || '{}'),
        variants: variants.map(v => ({
          ...v,
          attributes: JSON.parse(v.attributes || '{}')
        })),
        reviews
      }
    });
  } catch (error) {
    logger.error('Get product error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch product'
    });
  }
});

// Get categories
router.get('/categories/all', async (req, res) => {
  try {
    const categories = await db.query(
      `SELECT id, name, slug, description, image_url, parent_id, depth
       FROM categories
       WHERE is_active = TRUE
       ORDER BY lft ASC`
    );
    
    res.json({
      success: true,
      data: { categories }
    });
  } catch (error) {
    logger.error('Get categories error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch categories'
    });
  }
});

// =============================================================================
// VENDOR ROUTES (Protected)
// =============================================================================

// Create product
router.post('/', 
  authenticate, 
  requireRole('vendor', 'admin'),
  requireVendorApproval,
  sensitiveOperationLimiter,
  [
    body('name').trim().isLength({ min: 3, max: 500 }),
    body('description').trim().isLength({ min: 10 }),
    body('basePrice').isFloat({ min: 0 }),
    body('categoryId').isInt(),
    body('sku').optional().isString(),
    body('quantityInStock').optional().isInt({ min: 0 }),
    body('images').isArray({ min: 1 })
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
      
      const {
        name,
        description,
        shortDescription,
        basePrice,
        salePrice,
        categoryId,
        sku,
        quantityInStock = 0,
        lowStockThreshold = 10,
        weightKg,
        dimensions,
        attributes,
        images,
        seoTitle,
        seoDescription,
        seoKeywords,
        isDigital = false
      } = req.body;
      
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
      
      // Generate SKU if not provided
      const productSku = sku || `AURA-${vendor.id}-${Date.now()}`;
      const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').substring(0, 100)}-${Date.now()}`;
      
      const [result] = await db.query(
        `INSERT INTO products (
          vendor_id, category_id, sku, name, slug, description, short_description,
          base_price, sale_price, quantity_in_stock, low_stock_threshold,
          weight_kg, dimensions, attributes, images,
          seo_title, seo_description, seo_keywords, is_digital
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          vendor.id, categoryId, productSku, name, slug, description, shortDescription,
          basePrice, salePrice, quantityInStock, lowStockThreshold,
          weightKg, JSON.stringify(dimensions || {}), JSON.stringify(attributes || {}), JSON.stringify(images),
          seoTitle, seoDescription, seoKeywords, isDigital
        ]
      );
      
      // Log inventory
      await db.query(
        `INSERT INTO inventory_logs (product_id, vendor_id, previous_quantity, 
                                     new_quantity, adjustment, reason, created_by)
         VALUES (?, ?, 0, ?, ?, 'initial', ?)`,
        [result.insertId, vendor.id, quantityInStock, quantityInStock, req.user.id]
      );
      
      logger.audit('PRODUCT_CREATED', 'product', {
        productId: result.insertId,
        vendorId: vendor.id,
        userId: req.user.id
      });
      
      res.status(201).json({
        success: true,
        message: 'Product created successfully',
        data: {
          productId: result.insertId,
          slug
        }
      });
    } catch (error) {
      logger.error('Create product error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create product'
      });
    }
  }
);

// Update product
router.put('/:id',
  authenticate,
  requireRole('vendor', 'admin'),
  requireVendorApproval,
  sensitiveOperationLimiter,
  async (req, res) => {
    try {
      const { id } = req.params;
      
      // Verify ownership
      const [product] = await db.query(
        `SELECT p.*, v.user_id as vendor_user_id
         FROM products p
         JOIN vendors v ON p.vendor_id = v.id
         WHERE p.id = ?`,
        [id]
      );
      
      if (!product) {
        return res.status(404).json({
          success: false,
          error: 'Product not found'
        });
      }
      
      // Check ownership or admin
      if (req.user.role !== 'admin' && product.vendor_user_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }
      
      const updateFields = [];
      const params = [];
      
      const allowedFields = [
        'name', 'description', 'short_description', 'base_price', 'sale_price',
        'category_id', 'quantity_in_stock', 'low_stock_threshold', 'weight_kg',
        'seo_title', 'seo_description', 'seo_keywords', 'is_active', 'is_featured'
      ];
      
      allowedFields.forEach(field => {
        if (req.body[field] !== undefined) {
          updateFields.push(`${field} = ?`);
          params.push(req.body[field]);
        }
      });
      
      // Handle JSON fields
      if (req.body.dimensions) {
        updateFields.push('dimensions = ?');
        params.push(JSON.stringify(req.body.dimensions));
      }
      
      if (req.body.attributes) {
        updateFields.push('attributes = ?');
        params.push(JSON.stringify(req.body.attributes));
      }
      
      if (req.body.images) {
        updateFields.push('images = ?');
        params.push(JSON.stringify(req.body.images));
      }
      
      if (updateFields.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No fields to update'
        });
      }
      
      params.push(id);
      
      await db.query(
        `UPDATE products SET ${updateFields.join(', ')}, updated_at = NOW() WHERE id = ?`,
        params
      );
      
      // Log inventory change if stock updated
      if (req.body.quantity_in_stock !== undefined && 
          req.body.quantity_in_stock !== product.quantity_in_stock) {
        await db.query(
          `INSERT INTO inventory_logs (product_id, vendor_id, previous_quantity, 
                                       new_quantity, adjustment, reason, created_by)
           VALUES (?, ?, ?, ?, ?, 'adjustment', ?)`,
          [
            id, 
            product.vendor_id, 
            product.quantity_in_stock,
            req.body.quantity_in_stock,
            req.body.quantity_in_stock - product.quantity_in_stock,
            req.user.id
          ]
        );
      }
      
      logger.audit('PRODUCT_UPDATED', 'product', {
        productId: id,
        userId: req.user.id,
        fields: Object.keys(req.body)
      });
      
      res.json({
        success: true,
        message: 'Product updated successfully'
      });
    } catch (error) {
      logger.error('Update product error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update product'
      });
    }
  }
);

// Delete product (soft delete)
router.delete('/:id',
  authenticate,
  requireRole('vendor', 'admin'),
  requireVendorApproval,
  async (req, res) => {
    try {
      const { id } = req.params;
      
      const [product] = await db.query(
        `SELECT p.*, v.user_id as vendor_user_id
         FROM products p
         JOIN vendors v ON p.vendor_id = v.id
         WHERE p.id = ?`,
        [id]
      );
      
      if (!product) {
        return res.status(404).json({
          success: false,
          error: 'Product not found'
        });
      }
      
      if (req.user.role !== 'admin' && product.vendor_user_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }
      
      await db.query(
        'UPDATE products SET is_active = FALSE, updated_at = NOW() WHERE id = ?',
        [id]
      );
      
      logger.audit('PRODUCT_DEACTIVATED', 'product', {
        productId: id,
        userId: req.user.id
      });
      
      res.json({
        success: true,
        message: 'Product deactivated successfully'
      });
    } catch (error) {
      logger.error('Delete product error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to deactivate product'
      });
    }
  }
);

module.exports = router;
