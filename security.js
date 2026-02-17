/**
 * AURA Platform - Security Middleware
 * OWASP Top 10 protection implementation
 * @module middleware/security
 */

const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const hpp = require('hpp');
const cors = require('cors');
const crypto = require('crypto');
const logger = require('../config/logger');

// In-memory store for rate limiting (use Redis in production)
const requestCounts = new Map();

/**
 * Generate nonce for CSP
 * @returns {string} Cryptographically secure nonce
 */
const generateNonce = () => {
  return crypto.randomBytes(16).toString('base64');
};

/**
 * Helmet configuration for security headers
 */
const helmetMiddleware = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: [
        "'self'",
        "'unsafe-inline'", // Required for some Google Pay implementations
        (req, res) => `'nonce-${res.locals.nonce || generateNonce()}'`,
        'https://pay.google.com',
        'https://js.stripe.com',
        'https://maps.googleapis.com'
      ],
      styleSrc: [
        "'self'",
        "'unsafe-inline'",
        'https://fonts.googleapis.com'
      ],
      imgSrc: [
        "'self'",
        'data:',
        'blob:',
        'https:',
        '*.googleusercontent.com',
        '*.amazonaws.com'
      ],
      connectSrc: [
        "'self'",
        'https://api.stripe.com',
        'https://maps.googleapis.com',
        'wss://*.aura-marketplace.com'
      ],
      fontSrc: [
        "'self'",
        'https://fonts.gstatic.com'
      ],
      frameSrc: [
        "'self'",
        'https://pay.google.com',
        'https://js.stripe.com',
        'https://hooks.stripe.com'
      ],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      reportUri: process.env.CSP_REPORT_URI || '/api/v1/csp-report'
    },
    reportOnly: process.env.CSP_REPORT_ONLY === 'true'
  },
  crossOriginEmbedderPolicy: false, // Allow embedded resources
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  dnsPrefetchControl: { allow: false },
  frameguard: { action: 'deny' },
  hidePoweredBy: true,
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  },
  ieNoOpen: true,
  noSniff: true,
  originAgentCluster: true,
  permittedCrossDomainPolicies: { permittedPolicies: 'none' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  xssFilter: true
});

/**
 * CORS configuration
 */
const corsMiddleware = cors({
  origin: (origin, callback) => {
    const allowedOrigins = process.env.CORS_ORIGIN 
      ? process.env.CORS_ORIGIN.split(',') 
      : ['http://localhost:3000'];
    
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      logger.warn(`CORS blocked request from: ${origin}`);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-CSRF-Token',
    'X-Requested-With',
    'Accept',
    'Accept-Version',
    'Content-Length',
    'Content-MD5',
    'Date',
    'X-Api-Version',
    'X-Request-ID'
  ],
  exposedHeaders: ['X-Request-ID', 'X-RateLimit-Limit', 'X-RateLimit-Remaining'],
  maxAge: 86400,
  preflightContinue: false,
  optionsSuccessStatus: 204
});

/**
 * General API rate limiter
 */
const generalRateLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS, 10) || 100,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    // Use user ID if authenticated, otherwise IP
    return req.user?.id || req.ip;
  },
  handler: (req, res) => {
    logger.warn(`Rate limit exceeded for: ${req.ip}`);
    res.status(429).json({
      success: false,
      error: 'Too many requests, please try again later',
      retryAfter: Math.ceil(req.rateLimit.resetTime / 1000)
    });
  },
  skip: (req) => {
    // Skip health checks
    return req.path === '/health';
  }
});

/**
 * Strict rate limiter for authentication endpoints
 */
const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_AUTH_MAX, 10) || 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.ip;
  },
  handler: (req, res) => {
    logger.warn(`Auth rate limit exceeded for: ${req.ip}`);
    res.status(429).json({
      success: false,
      error: 'Too many authentication attempts, please try again later',
      retryAfter: 900
    });
  }
});

/**
 * Custom rate limiter for sensitive operations
 */
const sensitiveOperationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.user?.id || req.ip;
  },
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: 'Operation limit exceeded, please try again later'
    });
  }
});

/**
 * HPP (HTTP Parameter Pollution) protection
 */
const hppMiddleware = hpp({
  whitelist: [
    'sort',
    'fields',
    'page',
    'limit'
  ]
});

/**
 * Request ID middleware for tracking
 */
const requestIdMiddleware = (req, res, next) => {
  req.id = req.headers['x-request-id'] || crypto.randomUUID();
  res.setHeader('X-Request-ID', req.id);
  next();
};

/**
 * Security headers middleware (additional to Helmet)
 */
const additionalSecurityHeaders = (req, res, next) => {
  // Prevent MIME type sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  
  // Control referrer information
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  
  // Permissions policy
  res.setHeader('Permissions-Policy', 
    'accelerometer=(), camera=(), geolocation=(self), gyroscope=(), magnetometer=(), microphone=(), payment=(self), usb=()'
  );
  
  // Remove server information
  res.removeHeader('X-Powered-By');
  
  next();
};

/**
 * Input sanitization middleware
 */
const sanitizeInput = (req, res, next) => {
  const sanitize = (obj) => {
    if (typeof obj !== 'object' || obj === null) return obj;
    
    Object.keys(obj).forEach(key => {
      if (typeof obj[key] === 'string') {
        // Remove potential XSS vectors
        obj[key] = obj[key]
          .replace(/[<>]/g, '')
          .replace(/javascript:/gi, '')
          .replace(/on\w+=/gi, '');
      } else if (typeof obj[key] === 'object') {
        sanitize(obj[key]);
      }
    });
    
    return obj;
  };
  
  if (req.body) req.body = sanitize(req.body);
  if (req.query) req.query = sanitize(req.query);
  if (req.params) req.params = sanitize(req.params);
  
  next();
};

/**
 * SQL Injection detection middleware
 */
const sqlInjectionDetection = (req, res, next) => {
  const sqlPattern = /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE|UNION|SCRIPT|APPLET|OBJECT|EMBED|FORM|IFRAME|FRAME|SET|DECLARE)\b)|(--|#|\/\*|\*\/|;)/i;
  
  const checkValue = (value, path) => {
    if (typeof value === 'string' && sqlPattern.test(value)) {
      logger.warn(`Potential SQL injection detected: ${path} = ${value.substring(0, 100)}`);
      return true;
    }
    return false;
  };
  
  const scanObject = (obj, path = '') => {
    for (const key in obj) {
      const currentPath = path ? `${path}.${key}` : key;
      if (typeof obj[key] === 'string') {
        if (checkValue(obj[key], currentPath)) {
          return true;
        }
      } else if (typeof obj[key] === 'object' && obj[key] !== null) {
        if (scanObject(obj[key], currentPath)) {
          return true;
        }
      }
    }
    return false;
  };
  
  if (scanObject(req.body) || scanObject(req.query) || scanObject(req.params)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid input detected'
    });
  }
  
  next();
};

/**
 * Brute force protection middleware
 */
const bruteForceProtection = (options = {}) => {
  const { maxAttempts = 5, windowMs = 15 * 60 * 1000, blockDurationMs = 60 * 60 * 1000 } = options;
  const attempts = new Map();
  
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    
    // Clean up old entries
    for (const [k, v] of attempts) {
      if (now - v.firstAttempt > windowMs) {
        attempts.delete(k);
      }
    }
    
    const record = attempts.get(key);
    
    if (record) {
      // Check if blocked
      if (record.blockedUntil && now < record.blockedUntil) {
        const remaining = Math.ceil((record.blockedUntil - now) / 1000);
        return res.status(423).json({
          success: false,
          error: 'Account temporarily locked',
          retryAfter: remaining
        });
      }
      
      // Increment attempt count
      record.count++;
      record.lastAttempt = now;
      
      // Block if max attempts reached
      if (record.count >= maxAttempts) {
        record.blockedUntil = now + blockDurationMs;
        logger.warn(`Brute force protection triggered for: ${key}`);
        return res.status(423).json({
          success: false,
          error: 'Too many failed attempts. Account temporarily locked.',
          retryAfter: Math.ceil(blockDurationMs / 1000)
        });
      }
    } else {
      attempts.set(key, {
        count: 1,
        firstAttempt: now,
        lastAttempt: now,
        blockedUntil: null
      });
    }
    
    // Attach reset function to response
    res.resetBruteForce = () => {
      attempts.delete(key);
    };
    
    next();
  };
};

module.exports = {
  helmetMiddleware,
  corsMiddleware,
  generalRateLimiter,
  authRateLimiter,
  sensitiveOperationLimiter,
  hppMiddleware,
  requestIdMiddleware,
  additionalSecurityHeaders,
  sanitizeInput,
  sqlInjectionDetection,
  bruteForceProtection,
  generateNonce
};
