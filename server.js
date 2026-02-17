/**
 * AURA Platform - Main Server Entry Point
 * Express application with security middleware and modular routing
 * @module server
 */

require('dotenv').config();

const express = require('express');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const morgan = require('morgan');

const logger = require('./config/logger');
const db = require('./config/database');

const {
  helmetMiddleware,
  corsMiddleware,
  generalRateLimiter,
  hppMiddleware,
  requestIdMiddleware,
  additionalSecurityHeaders,
  sanitizeInput,
  sqlInjectionDetection
} = require('./middleware/security');

// Import routes
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const productRoutes = require('./routes/products');
const orderRoutes = require('./routes/orders');
const vendorRoutes = require('./routes/vendors');
const deliveryRoutes = require('./routes/deliveries');
const adminRoutes = require('./routes/admin');
const paymentRoutes = require('./routes/payments');
const analyticsRoutes = require('./routes/analytics');

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 5000;

// Trust proxy (for production behind load balancer)
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// =============================================================================
// GLOBAL MIDDLEWARE
// =============================================================================

// Request ID for tracing
app.use(requestIdMiddleware);

// Security headers
app.use(helmetMiddleware);
app.use(additionalSecurityHeaders);

// CORS
app.use(corsMiddleware);

// Compression
app.use(compression());

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Cookie parsing
app.use(cookieParser(process.env.SESSION_SECRET));

// HTTP request logging
app.use(morgan('combined', {
  stream: {
    write: (message) => logger.http(message.trim())
  }
}));

// Security middleware
app.use(sanitizeInput);
app.use(sqlInjectionDetection);
app.use(hppMiddleware);

// Rate limiting
app.use(generalRateLimiter);

// =============================================================================
// HEALTH CHECKS
// =============================================================================

app.get('/health', async (req, res) => {
  const dbHealth = await db.healthCheck();
  
  const health = {
    status: dbHealth.status === 'healthy' ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    environment: process.env.NODE_ENV,
    database: dbHealth,
    uptime: process.uptime()
  };
  
  const statusCode = health.status === 'healthy' ? 200 : 503;
  res.status(statusCode).json(health);
});

app.get('/health/detailed', async (req, res) => {
  // Require token for detailed health check
  const token = req.headers['x-health-token'];
  if (token !== process.env.HEALTH_CHECK_TOKEN) {
    return res.status(403).json({ error: 'Invalid health check token' });
  }
  
  const dbHealth = await db.healthCheck();
  
  const detailedHealth = {
    status: dbHealth.status === 'healthy' ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    environment: process.env.NODE_ENV,
    node: {
      version: process.version,
      memory: process.memoryUsage(),
      uptime: process.uptime(),
      pid: process.pid
    },
    database: dbHealth,
    env: {
      port: PORT,
      api_version: process.env.API_VERSION,
      features: {
        two_fa: process.env.FEATURE_2FA_ENABLED === 'true',
        vendor_approval: process.env.FEATURE_VENDOR_APPROVAL_REQUIRED === 'true',
        email_verification: process.env.FEATURE_EMAIL_VERIFICATION_REQUIRED === 'true',
        rate_limiting: process.env.FEATURE_RATE_LIMITING_ENABLED === 'true',
        audit_logging: process.env.FEATURE_AUDIT_LOGGING_ENABLED === 'true'
      }
    }
  };
  
  res.json(detailedHealth);
});

// =============================================================================
// API ROUTES
// =============================================================================

const apiPrefix = process.env.API_PREFIX || '/api/v1';

// Public routes
app.use(`${apiPrefix}/auth`, authRoutes);
app.use(`${apiPrefix}/products`, productRoutes);

// Protected routes
app.use(`${apiPrefix}/users`, userRoutes);
app.use(`${apiPrefix}/orders`, orderRoutes);
app.use(`${apiPrefix}/vendors`, vendorRoutes);
app.use(`${apiPrefix}/deliveries`, deliveryRoutes);
app.use(`${apiPrefix}/payments`, paymentRoutes);
app.use(`${apiPrefix}/analytics`, analyticsRoutes);

// Admin routes (strictest protection)
app.use(`${apiPrefix}/admin`, adminRoutes);

// =============================================================================
// ERROR HANDLING
// =============================================================================

// 404 handler
app.use((req, res) => {
  logger.warn(`Route not found: ${req.method} ${req.path}`);
  res.status(404).json({
    success: false,
    error: 'Resource not found',
    path: req.path
  });
});

// Global error handler
app.use((err, req, res, next) => {
  // Log error
  logger.error('Unhandled error:', {
    error: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
    requestId: req.id,
    userId: req.user?.id
  });
  
  // Don't leak error details in production
  const isDevelopment = process.env.NODE_ENV === 'development';
  
  // Handle specific error types
  if (err.name === 'UnauthorizedError') {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized'
    });
  }
  
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: err.errors
    });
  }
  
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      error: 'Duplicate entry'
    });
  }
  
  // Default error response
  res.status(err.status || 500).json({
    success: false,
    error: isDevelopment ? err.message : 'Internal server error',
    ...(isDevelopment && { stack: err.stack }),
    requestId: req.id
  });
});

// =============================================================================
// SERVER STARTUP
// =============================================================================

const server = app.listen(PORT, () => {
  logger.info(`AURA Platform Server started`, {
    port: PORT,
    environment: process.env.NODE_ENV,
    apiPrefix,
    pid: process.pid
  });
});

// Graceful shutdown
const gracefulShutdown = (signal) => {
  logger.info(`${signal} received. Starting graceful shutdown...`);
  
  server.close(async () => {
    logger.info('HTTP server closed');
    
    try {
      await db.closePool();
      logger.info('Database connections closed');
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown:', error);
      process.exit(1);
    }
  });
  
  // Force shutdown after 30 seconds
  setTimeout(() => {
    logger.error('Forced shutdown due to timeout');
    process.exit(1);
  }, 30000);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Unhandled errors
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled rejection:', { reason, promise });
  process.exit(1);
});

module.exports = app;
