/**
 * AURA Platform - Winston Logger Configuration
 * Structured logging with rotation
 * @module config/logger
 */

const winston = require('winston');
const DailyRotateFile = require('winston-daily-rotate-file');
const path = require('path');

// Log levels
const levels = {
  error: 0,
  warn: 1,
  info: 2,
  http: 3,
  verbose: 4,
  debug: 5,
  silly: 6
};

// Log colors
const colors = {
  error: 'red',
  warn: 'yellow',
  info: 'green',
  http: 'magenta',
  verbose: 'cyan',
  debug: 'blue',
  silly: 'gray'
};

winston.addColors(colors);

// Sensitive fields to mask
const sensitiveFields = [
  'password',
  'password_hash',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'secret',
  'credit_card',
  'ssn',
  'first_name_encrypted',
  'last_name_encrypted',
  'phone_encrypted',
  'email_encrypted',
  'address_encrypted'
];

/**
 * Mask sensitive data in log objects
 * @param {Object} obj - Object to mask
 * @returns {Object} Masked object
 */
const maskSensitiveData = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  
  const masked = { ...obj };
  
  Object.keys(masked).forEach(key => {
    if (sensitiveFields.some(field => key.toLowerCase().includes(field.toLowerCase()))) {
      masked[key] = '***REDACTED***';
    } else if (typeof masked[key] === 'object' && masked[key] !== null) {
      masked[key] = maskSensitiveData(masked[key]);
    }
  });
  
  return masked;
};

// Custom format
const customFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
  winston.format.errors({ stack: true }),
  winston.format.json(),
  winston.format.printf(({ level, message, timestamp, ...metadata }) => {
    const maskedMetadata = maskSensitiveData(metadata);
    
    return JSON.stringify({
      timestamp,
      level: level.toUpperCase(),
      message,
      ...maskedMetadata,
      service: 'aura-platform',
      environment: process.env.NODE_ENV || 'development'
    });
  })
);

// Console format (human-readable for development)
const consoleFormat = winston.format.combine(
  winston.format.colorize({ all: true }),
  winston.format.timestamp({ format: 'HH:mm:ss' }),
  winston.format.printf(({ level, message, timestamp, ...metadata }) => {
    const maskedMetadata = maskSensitiveData(metadata);
    const metaStr = Object.keys(maskedMetadata).length > 0 
      ? `\n${JSON.stringify(maskedMetadata, null, 2)}` 
      : '';
    
    return `[${timestamp}] ${level}: ${message}${metaStr}`;
  })
);

// Transports
const transports = [];

// File transport with rotation
if (process.env.LOG_ENABLE_FILE !== 'false') {
  const logDir = process.env.LOG_DIR || './logs';
  
  transports.push(
    new DailyRotateFile({
      filename: path.join(logDir, 'application-%DATE%.log'),
      datePattern: 'YYYY-MM-DD',
      zippedArchive: true,
      maxSize: process.env.LOG_MAX_SIZE || '20m',
      maxFiles: process.env.LOG_MAX_FILES || '14d',
      format: customFormat,
      level: process.env.LOG_LEVEL || 'info'
    })
  );
  
  // Separate error log
  transports.push(
    new DailyRotateFile({
      filename: path.join(logDir, 'error-%DATE%.log'),
      datePattern: 'YYYY-MM-DD',
      zippedArchive: true,
      maxSize: '20m',
      maxFiles: '30d',
      format: customFormat,
      level: 'error'
    })
  );
  
  // Security audit log
  transports.push(
    new DailyRotateFile({
      filename: path.join(logDir, 'security-%DATE%.log'),
      datePattern: 'YYYY-MM-DD',
      zippedArchive: true,
      maxSize: '20m',
      maxFiles: '90d',
      format: customFormat,
      level: 'warn'
    })
  );
}

// Console transport
if (process.env.LOG_ENABLE_CONSOLE !== 'false' || process.env.NODE_ENV === 'development') {
  transports.push(
    new winston.transports.Console({
      format: consoleFormat,
      level: process.env.NODE_ENV === 'development' ? 'debug' : 'info'
    })
  );
}

// Create logger
const logger = winston.createLogger({
  levels,
  transports,
  exitOnError: false,
  handleExceptions: true,
  handleRejections: true
});

// Security audit helper
logger.security = (event, metadata = {}) => {
  logger.warn('SECURITY_EVENT', {
    event_type: event,
    ...metadata,
    audit: true
  });
};

// Audit log helper
logger.audit = (action, entity, metadata = {}) => {
  logger.info('AUDIT_LOG', {
    action,
    entity_type: entity,
    ...metadata,
    audit: true
  });
};

// Performance log helper
logger.performance = (operation, duration, metadata = {}) => {
  logger.debug('PERFORMANCE', {
    operation,
    duration_ms: duration,
    ...metadata
  });
};

module.exports = logger;
