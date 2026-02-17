-- =============================================================================
-- AURA MULTI-VENDOR E-COMMERCE PLATFORM
-- PRODUCTION-READY DATABASE SCHEMA
-- Version: 1.0.0
-- Description: MySQL schema with RBAC, encryption support, and audit logging
-- =============================================================================

-- Enable strict mode and UTF-8
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- =============================================================================
-- CORE TABLES
-- =============================================================================

-- Roles table for RBAC
CREATE TABLE IF NOT EXISTS `roles` (
    `id` TINYINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `name` VARCHAR(50) NOT NULL UNIQUE,
    `description` VARCHAR(255),
    `permissions` JSON NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_role_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Insert core roles
INSERT INTO `roles` (`name`, `description`, `permissions`) VALUES
('customer', 'Standard platform customer', '{"browse": true, "purchase": true, "review": true}'),
('vendor', 'Product seller and inventory manager', '{"manage_inventory": true, "view_analytics": true, "process_orders": true}'),
('delivery_partner', 'Order fulfillment and delivery', '{"accept_deliveries": true, "update_status": true, "navigate": true}'),
('admin', 'Platform administrator with full access', '{"all": true}');

-- Users table with encrypted PII fields
CREATE TABLE IF NOT EXISTS `users` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `role_id` TINYINT UNSIGNED NOT NULL,
    `email` VARCHAR(255) NOT NULL UNIQUE,
    `email_hash` VARCHAR(64) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `first_name_encrypted` TEXT NOT NULL,
    `last_name_encrypted` TEXT NOT NULL,
    `phone_encrypted` TEXT,
    `date_of_birth_encrypted` TEXT,
    `avatar_url` VARCHAR(500),
    `is_active` BOOLEAN DEFAULT TRUE,
    `is_verified` BOOLEAN DEFAULT FALSE,
    `email_verified_at` TIMESTAMP NULL,
    `last_login_at` TIMESTAMP NULL,
    `failed_login_attempts` TINYINT UNSIGNED DEFAULT 0,
    `locked_until` TIMESTAMP NULL,
    `two_factor_secret` VARCHAR(255),
    `two_factor_enabled` BOOLEAN DEFAULT FALSE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE RESTRICT,
    INDEX `idx_users_email_hash` (`email_hash`),
    INDEX `idx_users_role` (`role_id`),
    INDEX `idx_users_active` (`is_active`),
    INDEX `idx_users_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Vendor profiles (extends users)
CREATE TABLE IF NOT EXISTS `vendors` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `user_id` BIGINT UNSIGNED NOT NULL UNIQUE,
    `business_name` VARCHAR(255) NOT NULL,
    `business_name_normalized` VARCHAR(255) NOT NULL,
    `slug` VARCHAR(255) NOT NULL UNIQUE,
    `description` TEXT,
    `logo_url` VARCHAR(500),
    `banner_url` VARCHAR(500),
    `business_email_encrypted` TEXT NOT NULL,
    `business_phone_encrypted` TEXT,
    `tax_id_encrypted` TEXT,
    `business_address_encrypted` TEXT,
    `commission_rate` DECIMAL(5,2) DEFAULT 10.00,
    `rating` DECIMAL(2,1) DEFAULT 5.0,
    `total_sales` BIGINT UNSIGNED DEFAULT 0,
    `is_approved` BOOLEAN DEFAULT FALSE,
    `approved_at` TIMESTAMP NULL,
    `approved_by` BIGINT UNSIGNED NULL,
    `status` ENUM('pending', 'approved', 'suspended', 'banned') DEFAULT 'pending',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
    FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE SET NULL,
    INDEX `idx_vendors_slug` (`slug`),
    INDEX `idx_vendors_status` (`status`),
    INDEX `idx_vendors_rating` (`rating`),
    INDEX `idx_vendors_approved` (`is_approved`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Delivery partner profiles (extends users)
CREATE TABLE IF NOT EXISTS `delivery_partners` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `user_id` BIGINT UNSIGNED NOT NULL UNIQUE,
    `vehicle_type` ENUM('bicycle', 'motorcycle', 'car', 'van', 'truck') NOT NULL,
    `vehicle_plate_encrypted` TEXT,
    `license_number_encrypted` TEXT,
    `current_latitude` DECIMAL(10, 8),
    `current_longitude` DECIMAL(11, 8),
    `location_updated_at` TIMESTAMP NULL,
    `is_available` BOOLEAN DEFAULT TRUE,
    `rating` DECIMAL(2,1) DEFAULT 5.0,
    `total_deliveries` INT UNSIGNED DEFAULT 0,
    `earnings_balance` DECIMAL(15,2) DEFAULT 0.00,
    `status` ENUM('pending', 'active', 'suspended', 'inactive') DEFAULT 'pending',
    `background_check_passed` BOOLEAN DEFAULT FALSE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
    INDEX `idx_delivery_available` (`is_available`),
    INDEX `idx_delivery_status` (`status`),
    INDEX `idx_delivery_location` (`current_latitude`, `current_longitude`),
    INDEX `idx_delivery_rating` (`rating`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Customer profiles (extends users)
CREATE TABLE IF NOT EXISTS `customers` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `user_id` BIGINT UNSIGNED NOT NULL UNIQUE,
    `default_shipping_address_id` BIGINT UNSIGNED NULL,
    `default_billing_address_id` BIGINT UNSIGNED NULL,
    `loyalty_points` INT UNSIGNED DEFAULT 0,
    `total_orders` INT UNSIGNED DEFAULT 0,
    `total_spent` DECIMAL(15,2) DEFAULT 0.00,
    `preferences` JSON,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- PRODUCT CATALOG
-- =============================================================================

-- Categories (nested set model for hierarchy)
CREATE TABLE IF NOT EXISTS `categories` (
    `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `parent_id` INT UNSIGNED NULL,
    `name` VARCHAR(255) NOT NULL,
    `slug` VARCHAR(255) NOT NULL UNIQUE,
    `description` TEXT,
    `image_url` VARCHAR(500),
    `lft` INT UNSIGNED NOT NULL,
    `rgt` INT UNSIGNED NOT NULL,
    `depth` TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `is_active` BOOLEAN DEFAULT TRUE,
    `sort_order` INT UNSIGNED DEFAULT 0,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON DELETE CASCADE,
    INDEX `idx_categories_slug` (`slug`),
    INDEX `idx_categories_nested` (`lft`, `rgt`),
    INDEX `idx_categories_parent` (`parent_id`),
    INDEX `idx_categories_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Products
CREATE TABLE IF NOT EXISTS `products` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `vendor_id` BIGINT UNSIGNED NOT NULL,
    `category_id` INT UNSIGNED NOT NULL,
    `sku` VARCHAR(100) NOT NULL UNIQUE,
    `name` VARCHAR(500) NOT NULL,
    `slug` VARCHAR(500) NOT NULL UNIQUE,
    `description` LONGTEXT,
    `short_description` TEXT,
    `base_price` DECIMAL(15,2) NOT NULL,
    `sale_price` DECIMAL(15,2),
    `cost_price` DECIMAL(15,2),
    `quantity_in_stock` INT UNSIGNED DEFAULT 0,
    `low_stock_threshold` INT UNSIGNED DEFAULT 10,
    `weight_kg` DECIMAL(8,3),
    `dimensions` JSON,
    `attributes` JSON,
    `images` JSON NOT NULL,
    `seo_title` VARCHAR(255),
    `seo_description` TEXT,
    `seo_keywords` TEXT,
    `is_active` BOOLEAN DEFAULT TRUE,
    `is_featured` BOOLEAN DEFAULT FALSE,
    `is_digital` BOOLEAN DEFAULT FALSE,
    `rating` DECIMAL(2,1) DEFAULT 0.0,
    `review_count` INT UNSIGNED DEFAULT 0,
    `total_sales` INT UNSIGNED DEFAULT 0,
    `views_count` INT UNSIGNED DEFAULT 0,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE CASCADE,
    FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE RESTRICT,
    INDEX `idx_products_vendor` (`vendor_id`),
    INDEX `idx_products_category` (`category_id`),
    INDEX `idx_products_slug` (`slug`),
    INDEX `idx_products_sku` (`sku`),
    INDEX `idx_products_price` (`base_price`),
    INDEX `idx_products_active` (`is_active`),
    INDEX `idx_products_featured` (`is_featured`),
    INDEX `idx_products_stock` (`quantity_in_stock`),
    INDEX `idx_products_low_stock` (`quantity_in_stock`, `low_stock_threshold`),
    INDEX `idx_products_rating` (`rating`),
    FULLTEXT INDEX `idx_products_search` (`name`, `description`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Product variants (for size, color, etc.)
CREATE TABLE IF NOT EXISTS `product_variants` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `sku` VARCHAR(100) NOT NULL UNIQUE,
    `variant_name` VARCHAR(255) NOT NULL,
    `attributes` JSON NOT NULL,
    `price_adjustment` DECIMAL(10,2) DEFAULT 0.00,
    `quantity_in_stock` INT UNSIGNED DEFAULT 0,
    `low_stock_threshold` INT UNSIGNED DEFAULT 10,
    `image_url` VARCHAR(500),
    `is_active` BOOLEAN DEFAULT TRUE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE,
    INDEX `idx_variants_product` (`product_id`),
    INDEX `idx_variants_sku` (`sku`),
    INDEX `idx_variants_stock` (`quantity_in_stock`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Inventory logs for audit trail
CREATE TABLE IF NOT EXISTS `inventory_logs` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `variant_id` BIGINT UNSIGNED NULL,
    `vendor_id` BIGINT UNSIGNED NOT NULL,
    `previous_quantity` INT UNSIGNED NOT NULL,
    `new_quantity` INT UNSIGNED NOT NULL,
    `adjustment` INT NOT NULL,
    `reason` ENUM('sale', 'restock', 'return', 'damage', 'adjustment', 'initial') NOT NULL,
    `reference_id` BIGINT UNSIGNED,
    `reference_type` VARCHAR(50),
    `notes` TEXT,
    `created_by` BIGINT UNSIGNED,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE,
    FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE CASCADE,
    FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE CASCADE,
    INDEX `idx_inventory_product` (`product_id`),
    INDEX `idx_inventory_vendor` (`vendor_id`),
    INDEX `idx_inventory_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- ORDER MANAGEMENT
-- =============================================================================

-- Orders
CREATE TABLE IF NOT EXISTS `orders` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `order_number` VARCHAR(50) NOT NULL UNIQUE,
    `customer_id` BIGINT UNSIGNED NOT NULL,
    `status` ENUM('pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded') DEFAULT 'pending',
    `payment_status` ENUM('pending', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded') DEFAULT 'pending',
    `payment_method` VARCHAR(50),
    `payment_transaction_id` VARCHAR(255),
    `subtotal` DECIMAL(15,2) NOT NULL,
    `tax_amount` DECIMAL(15,2) DEFAULT 0.00,
    `shipping_amount` DECIMAL(15,2) DEFAULT 0.00,
    `discount_amount` DECIMAL(15,2) DEFAULT 0.00,
    `total_amount` DECIMAL(15,2) NOT NULL,
    `currency` VARCHAR(3) DEFAULT 'USD',
    `shipping_address_encrypted` TEXT NOT NULL,
    `billing_address_encrypted` TEXT,
    `notes` TEXT,
    `customer_notes` TEXT,
    `internal_notes` TEXT,
    `ip_address` VARCHAR(45),
    `user_agent` TEXT,
    `confirmed_at` TIMESTAMP NULL,
    `shipped_at` TIMESTAMP NULL,
    `delivered_at` TIMESTAMP NULL,
    `cancelled_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`customer_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
    INDEX `idx_orders_customer` (`customer_id`),
    INDEX `idx_orders_number` (`order_number`),
    INDEX `idx_orders_status` (`status`),
    INDEX `idx_orders_payment` (`payment_status`),
    INDEX `idx_orders_created` (`created_at`),
    INDEX `idx_orders_transaction` (`payment_transaction_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Order items
CREATE TABLE IF NOT EXISTS `order_items` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `variant_id` BIGINT UNSIGNED NULL,
    `vendor_id` BIGINT UNSIGNED NOT NULL,
    `product_name` VARCHAR(500) NOT NULL,
    `sku` VARCHAR(100) NOT NULL,
    `quantity` INT UNSIGNED NOT NULL,
    `unit_price` DECIMAL(15,2) NOT NULL,
    `total_price` DECIMAL(15,2) NOT NULL,
    `tax_amount` DECIMAL(15,2) DEFAULT 0.00,
    `discount_amount` DECIMAL(15,2) DEFAULT 0.00,
    `vendor_commission` DECIMAL(15,2) NOT NULL,
    `attributes` JSON,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE,
    FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT,
    FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE SET NULL,
    FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT,
    INDEX `idx_items_order` (`order_id`),
    INDEX `idx_items_product` (`product_id`),
    INDEX `idx_items_vendor` (`vendor_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Order status history
CREATE TABLE IF NOT EXISTS `order_status_history` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `status` VARCHAR(50) NOT NULL,
    `previous_status` VARCHAR(50),
    `notes` TEXT,
    `created_by` BIGINT UNSIGNED,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE,
    INDEX `idx_status_history_order` (`order_id`),
    INDEX `idx_status_history_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- DELIVERY MANAGEMENT
-- =============================================================================

-- Delivery assignments
CREATE TABLE IF NOT EXISTS `deliveries` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `order_id` BIGINT UNSIGNED NOT NULL UNIQUE,
    `delivery_partner_id` BIGINT UNSIGNED,
    `status` ENUM('pending_assignment', 'assigned', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'failed', 'returned') DEFAULT 'pending_assignment',
    `pickup_address_encrypted` TEXT NOT NULL,
    `delivery_address_encrypted` TEXT NOT NULL,
    `pickup_latitude` DECIMAL(10, 8),
    `pickup_longitude` DECIMAL(11, 8),
    `delivery_latitude` DECIMAL(10, 8),
    `delivery_longitude` DECIMAL(11, 8),
    `estimated_distance_km` DECIMAL(8,2),
    `estimated_duration_min` INT UNSIGNED,
    `actual_distance_km` DECIMAL(8,2),
    `actual_duration_min` INT UNSIGNED,
    `delivery_fee` DECIMAL(10,2) DEFAULT 0.00,
    `partner_earnings` DECIMAL(10,2) DEFAULT 0.00,
    `picked_up_at` TIMESTAMP NULL,
    `delivered_at` TIMESTAMP NULL,
    `delivery_proof_image` VARCHAR(500),
    `recipient_name` VARCHAR(255),
    `delivery_notes` TEXT,
    `failure_reason` TEXT,
    `assigned_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE,
    FOREIGN KEY (`delivery_partner_id`) REFERENCES `delivery_partners`(`id`) ON DELETE SET NULL,
    INDEX `idx_deliveries_order` (`order_id`),
    INDEX `idx_deliveries_partner` (`delivery_partner_id`),
    INDEX `idx_deliveries_status` (`status`),
    INDEX `idx_deliveries_assigned` (`assigned_at`),
    INDEX `idx_deliveries_pickup_loc` (`pickup_latitude`, `pickup_longitude`),
    INDEX `idx_deliveries_delivery_loc` (`delivery_latitude`, `delivery_longitude`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Delivery tracking (real-time location updates)
CREATE TABLE IF NOT EXISTS `delivery_tracking` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `delivery_id` BIGINT UNSIGNED NOT NULL,
    `latitude` DECIMAL(10, 8) NOT NULL,
    `longitude` DECIMAL(11, 8) NOT NULL,
    `accuracy_meters` DECIMAL(8,2),
    `speed_kmh` DECIMAL(5,2),
    `heading` SMALLINT UNSIGNED,
    `recorded_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`delivery_id`) REFERENCES `deliveries`(`id`) ON DELETE CASCADE,
    INDEX `idx_tracking_delivery` (`delivery_id`),
    INDEX `idx_tracking_recorded` (`recorded_at`),
    INDEX `idx_tracking_location` (`latitude`, `longitude`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci PARTITION BY RANGE (UNIX_TIMESTAMP(recorded_at)) (
    PARTITION p_current VALUES LESS THAN (UNIX_TIMESTAMP('2025-01-01')),
    PARTITION p_future VALUES LESS THAN MAXVALUE
);

-- =============================================================================
-- PAYMENTS
-- =============================================================================

-- Payment transactions
CREATE TABLE IF NOT EXISTS `payment_transactions` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `transaction_type` ENUM('authorization', 'capture', 'refund', 'partial_refund', 'void') NOT NULL,
    `amount` DECIMAL(15,2) NOT NULL,
    `currency` VARCHAR(3) DEFAULT 'USD',
    `payment_method` VARCHAR(50) NOT NULL,
    `payment_provider` VARCHAR(50) NOT NULL,
    `provider_transaction_id` VARCHAR(255) NOT NULL,
    `provider_response` JSON,
    `status` ENUM('pending', 'success', 'failed', 'cancelled') DEFAULT 'pending',
    `failure_reason` TEXT,
    `processed_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT,
    INDEX `idx_payments_order` (`order_id`),
    INDEX `idx_payments_provider` (`provider_transaction_id`),
    INDEX `idx_payments_status` (`status`),
    INDEX `idx_payments_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Vendor payouts
CREATE TABLE IF NOT EXISTS `vendor_payouts` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `vendor_id` BIGINT UNSIGNED NOT NULL,
    `amount` DECIMAL(15,2) NOT NULL,
    `commission_deducted` DECIMAL(15,2) NOT NULL,
    `net_amount` DECIMAL(15,2) NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `status` ENUM('pending', 'processing', 'completed', 'failed') DEFAULT 'pending',
    `payout_method` VARCHAR(50),
    `payout_reference` VARCHAR(255),
    `processed_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT,
    INDEX `idx_payouts_vendor` (`vendor_id`),
    INDEX `idx_payouts_status` (`status`),
    INDEX `idx_payouts_period` (`period_start`, `period_end`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- REVIEWS & RATINGS
-- =============================================================================

-- Product reviews
CREATE TABLE IF NOT EXISTS `product_reviews` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `customer_id` BIGINT UNSIGNED NOT NULL,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `rating` TINYINT UNSIGNED NOT NULL CHECK (rating BETWEEN 1 AND 5),
    `title` VARCHAR(255),
    `content` TEXT,
    `is_verified_purchase` BOOLEAN DEFAULT FALSE,
    `is_approved` BOOLEAN DEFAULT FALSE,
    `helpful_count` INT UNSIGNED DEFAULT 0,
    `images` JSON,
    `vendor_response` TEXT,
    `vendor_responded_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE,
    FOREIGN KEY (`customer_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
    FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE,
    UNIQUE KEY `unique_review` (`product_id`, `customer_id`, `order_id`),
    INDEX `idx_reviews_product` (`product_id`),
    INDEX `idx_reviews_customer` (`customer_id`),
    INDEX `idx_reviews_rating` (`rating`),
    INDEX `idx_reviews_approved` (`is_approved`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- AUDIT & SECURITY
-- =============================================================================

-- Audit logs for all sensitive operations
CREATE TABLE IF NOT EXISTS `audit_logs` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `user_id` BIGINT UNSIGNED,
    `action` VARCHAR(100) NOT NULL,
    `entity_type` VARCHAR(50) NOT NULL,
    `entity_id` BIGINT UNSIGNED,
    `old_values` JSON,
    `new_values` JSON,
    `ip_address` VARCHAR(45) NOT NULL,
    `user_agent` TEXT,
    `session_id` VARCHAR(255),
    `metadata` JSON,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL,
    INDEX `idx_audit_user` (`user_id`),
    INDEX `idx_audit_action` (`action`),
    INDEX `idx_audit_entity` (`entity_type`, `entity_id`),
    INDEX `idx_audit_created` (`created_at`),
    INDEX `idx_audit_ip` (`ip_address`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci PARTITION BY RANGE (UNIX_TIMESTAMP(created_at)) (
    PARTITION p_audit_current VALUES LESS THAN (UNIX_TIMESTAMP('2025-01-01')),
    PARTITION p_audit_future VALUES LESS THAN MAXVALUE
);

-- API rate limiting tracking
CREATE TABLE IF NOT EXISTS `rate_limit_logs` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `identifier` VARCHAR(255) NOT NULL,
    `identifier_type` ENUM('ip', 'user', 'api_key') NOT NULL,
    `endpoint` VARCHAR(255) NOT NULL,
    `request_count` INT UNSIGNED DEFAULT 1,
    `window_start` TIMESTAMP NOT NULL,
    `is_blocked` BOOLEAN DEFAULT FALSE,
    `blocked_until` TIMESTAMP NULL,
    
    INDEX `idx_rate_identifier` (`identifier`, `identifier_type`),
    INDEX `idx_rate_endpoint` (`endpoint`),
    INDEX `idx_rate_window` (`window_start`),
    INDEX `idx_rate_blocked` (`is_blocked`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sessions for additional security
CREATE TABLE IF NOT EXISTS `user_sessions` (
    `id` VARCHAR(255) PRIMARY KEY,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `ip_address` VARCHAR(45) NOT NULL,
    `user_agent` TEXT,
    `is_valid` BOOLEAN DEFAULT TRUE,
    `expires_at` TIMESTAMP NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `last_activity_at` TIMESTAMP NULL,
    
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
    INDEX `idx_sessions_user` (`user_id`),
    INDEX `idx_sessions_valid` (`is_valid`),
    INDEX `idx_sessions_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- NOTIFICATIONS
-- =============================================================================

CREATE TABLE IF NOT EXISTS `notifications` (
    `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `type` VARCHAR(50) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `content` TEXT,
    `data` JSON,
    `is_read` BOOLEAN DEFAULT FALSE,
    `read_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
    INDEX `idx_notifications_user` (`user_id`),
    INDEX `idx_notifications_read` (`is_read`),
    INDEX `idx_notifications_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- VIEWS FOR ANALYTICS
-- =============================================================================

-- Vendor sales summary view
CREATE OR REPLACE VIEW `vendor_sales_summary` AS
SELECT 
    v.id AS vendor_id,
    v.business_name,
    COUNT(DISTINCT o.id) AS total_orders,
    SUM(oi.total_price) AS total_revenue,
    SUM(oi.vendor_commission) AS total_commission,
    SUM(oi.total_price - oi.vendor_commission) AS net_earnings,
    COUNT(DISTINCT oi.product_id) AS products_sold,
    AVG(pr.rating) AS average_rating
FROM vendors v
LEFT JOIN order_items oi ON v.id = oi.vendor_id
LEFT JOIN orders o ON oi.order_id = o.id AND o.status NOT IN ('cancelled', 'refunded')
LEFT JOIN product_reviews pr ON oi.product_id = pr.product_id
GROUP BY v.id, v.business_name;

-- Low stock alert view
CREATE OR REPLACE VIEW `low_stock_alerts` AS
SELECT 
    p.id AS product_id,
    p.name AS product_name,
    p.sku,
    p.quantity_in_stock,
    p.low_stock_threshold,
    v.id AS vendor_id,
    v.business_name,
    CASE 
        WHEN p.quantity_in_stock = 0 THEN 'out_of_stock'
        WHEN p.quantity_in_stock <= p.low_stock_threshold THEN 'low_stock'
    END AS alert_type
FROM products p
JOIN vendors v ON p.vendor_id = v.id
WHERE p.quantity_in_stock <= p.low_stock_threshold
   OR p.quantity_in_stock = 0;

-- =============================================================================
-- STORED PROCEDURES
-- =============================================================================

DELIMITER //

-- Procedure to decrement inventory safely
CREATE PROCEDURE `decrement_inventory`(
    IN p_product_id BIGINT UNSIGNED,
    IN p_variant_id BIGINT UNSIGNED,
    IN p_quantity INT UNSIGNED,
    IN p_order_id BIGINT UNSIGNED,
    IN p_vendor_id BIGINT UNSIGNED
)
BEGIN
    DECLARE v_current_stock INT UNSIGNED;
    DECLARE v_new_stock INT UNSIGNED;
    DECLARE v_threshold INT UNSIGNED;
    
    START TRANSACTION;
    
    -- Get current stock with lock
    IF p_variant_id IS NOT NULL THEN
        SELECT quantity_in_stock, low_stock_threshold INTO v_current_stock, v_threshold
        FROM product_variants WHERE id = p_variant_id FOR UPDATE;
    ELSE
        SELECT quantity_in_stock, low_stock_threshold INTO v_current_stock, v_threshold
        FROM products WHERE id = p_product_id FOR UPDATE;
    END IF;
    
    -- Check if enough stock
    IF v_current_stock < p_quantity THEN
        ROLLBACK;
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Insufficient inventory';
    END IF;
    
    SET v_new_stock = v_current_stock - p_quantity;
    
    -- Update stock
    IF p_variant_id IS NOT NULL THEN
        UPDATE product_variants SET quantity_in_stock = v_new_stock WHERE id = p_variant_id;
    ELSE
        UPDATE products SET quantity_in_stock = v_new_stock WHERE id = p_product_id;
    END IF;
    
    -- Log inventory change
    INSERT INTO inventory_logs (
        product_id, variant_id, vendor_id, previous_quantity, 
        new_quantity, adjustment, reason, reference_id, reference_type
    ) VALUES (
        p_product_id, p_variant_id, p_vendor_id, v_current_stock,
        v_new_stock, -p_quantity, 'sale', p_order_id, 'order'
    );
    
    COMMIT;
END //

-- Procedure to create order with inventory check
CREATE PROCEDURE `create_order_with_items`(
    IN p_customer_id BIGINT UNSIGNED,
    IN p_shipping_address TEXT,
    IN p_billing_address TEXT,
    IN p_items JSON,
    OUT p_order_id BIGINT UNSIGNED
)
BEGIN
    DECLARE v_item_index INT DEFAULT 0;
    DECLARE v_item_count INT;
    DECLARE v_product_id BIGINT UNSIGNED;
    DECLARE v_variant_id BIGINT UNSIGNED;
    DECLARE v_quantity INT UNSIGNED;
    DECLARE v_current_stock INT UNSIGNED;
    DECLARE v_subtotal DECIMAL(15,2) DEFAULT 0.00;
    DECLARE v_item_price DECIMAL(15,2);
    DECLARE v_vendor_id BIGINT UNSIGNED;
    DECLARE v_product_name VARCHAR(500);
    DECLARE v_sku VARCHAR(100);
    DECLARE v_commission_rate DECIMAL(5,2);
    
    SET v_item_count = JSON_LENGTH(p_items);
    
    START TRANSACTION;
    
    -- Validate all items have stock before creating order
    WHILE v_item_index < v_item_count DO
        SET v_product_id = JSON_UNQUOTE(JSON_EXTRACT(p_items, CONCAT('$[', v_item_index, '].product_id')));
        SET v_variant_id = JSON_UNQUOTE(JSON_EXTRACT(p_items, CONCAT('$[', v_item_index, '].variant_id')));
        SET v_quantity = JSON_UNQUOTE(JSON_EXTRACT(p_items, CONCAT('$[', v_item_index, '].quantity')));
        
        IF v_variant_id IS NOT NULL THEN
            SELECT quantity_in_stock INTO v_current_stock 
            FROM product_variants WHERE id = v_variant_id FOR UPDATE;
        ELSE
            SELECT quantity_in_stock INTO v_current_stock 
            FROM products WHERE id = v_product_id FOR UPDATE;
        END IF;
        
        IF v_current_stock < v_quantity THEN
            ROLLBACK;
            SIGNAL SQLSTATE '45000' 
            SET MESSAGE_TEXT = CONCAT('Insufficient stock for product ', v_product_id);
        END IF;
        
        SET v_item_index = v_item_index + 1;
    END WHILE;
    
    -- Create order
    INSERT INTO orders (
        order_number, customer_id, status, shipping_address_encrypted,
        billing_address_encrypted, subtotal, total_amount
    ) VALUES (
        CONCAT('AURA-', UNIX_TIMESTAMP(), '-', FLOOR(RAND() * 10000)),
        p_customer_id, 'pending', p_shipping_address, p_billing_address, 0, 0
    );
    
    SET p_order_id = LAST_INSERT_ID();
    
    -- Process items and decrement inventory
    SET v_item_index = 0;
    WHILE v_item_index < v_item_count DO
        SET v_product_id = JSON_UNQUOTE(JSON_EXTRACT(p_items, CONCAT('$[', v_item_index, '].product_id')));
        SET v_variant_id = JSON_UNQUOTE(JSON_EXTRACT(p_items, CONCAT('$[', v_item_index, '].variant_id')));
        SET v_quantity = JSON_UNQUOTE(JSON_EXTRACT(p_items, CONCAT('$[', v_item_index, '].quantity')));
        
        SELECT p.vendor_id, p.name, p.sku, p.base_price, v.commission_rate
        INTO v_vendor_id, v_product_name, v_sku, v_item_price, v_commission_rate
        FROM products p
        JOIN vendors v ON p.vendor_id = v.id
        WHERE p.id = v_product_id;
        
        IF v_variant_id IS NOT NULL THEN
            SELECT pv.price_adjustment INTO @v_price_adj FROM product_variants pv WHERE pv.id = v_variant_id;
            SET v_item_price = v_item_price + IFNULL(@v_price_adj, 0);
        END IF;
        
        INSERT INTO order_items (
            order_id, product_id, variant_id, vendor_id, product_name,
            sku, quantity, unit_price, total_price, vendor_commission
        ) VALUES (
            p_order_id, v_product_id, v_variant_id, v_vendor_id, v_product_name,
            v_sku, v_quantity, v_item_price, v_item_price * v_quantity,
            (v_item_price * v_quantity * v_commission_rate / 100)
        );
        
        SET v_subtotal = v_subtotal + (v_item_price * v_quantity);
        
        -- Decrement inventory
        CALL decrement_inventory(v_product_id, v_variant_id, v_quantity, p_order_id, v_vendor_id);
        
        SET v_item_index = v_item_index + 1;
    END WHILE;
    
    -- Update order totals
    UPDATE orders SET subtotal = v_subtotal, total_amount = v_subtotal WHERE id = p_order_id;
    
    COMMIT;
END //

DELIMITER ;

-- =============================================================================
-- TRIGGERS
-- =============================================================================

DELIMITER //

-- Trigger to update product rating on review
CREATE TRIGGER `update_product_rating_after_review`
AFTER INSERT ON `product_reviews`
FOR EACH ROW
BEGIN
    UPDATE products 
    SET rating = (
        SELECT AVG(rating) FROM product_reviews 
        WHERE product_id = NEW.product_id AND is_approved = TRUE
    ),
    review_count = (
        SELECT COUNT(*) FROM product_reviews 
        WHERE product_id = NEW.product_id AND is_approved = TRUE
    )
    WHERE id = NEW.product_id;
END //

-- Trigger to update vendor total sales
CREATE TRIGGER `update_vendor_sales_after_order`
AFTER UPDATE ON `orders`
FOR EACH ROW
BEGIN
    IF OLD.status != 'delivered' AND NEW.status = 'delivered' THEN
        UPDATE vendors v
        SET total_sales = total_sales + 1
        WHERE v.id IN (
            SELECT vendor_id FROM order_items WHERE order_id = NEW.id
        );
        
        UPDATE customers
        SET total_orders = total_orders + 1,
            total_spent = total_spent + NEW.total_amount
        WHERE user_id = NEW.customer_id;
    END IF;
END //

DELIMITER ;

SET FOREIGN_KEY_CHECKS = 1;
