/**
 * AURA Platform - Encryption Utilities
 * Military-grade AES-256 encryption for PII protection
 * @module utils/encryption
 */

const crypto = require('crypto');

// Configuration from environment
const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH = 32;
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

/**
 * Get encryption key from environment and validate
 * @returns {Buffer} 32-byte encryption key
 * @throws {Error} If encryption key is invalid
 */
const getEncryptionKey = () => {
  const keyBase64 = process.env.AES_ENCRYPTION_KEY;
  
  if (!keyBase64) {
    throw new Error('AES_ENCRYPTION_KEY environment variable is not set');
  }
  
  const key = Buffer.from(keyBase64, 'base64');
  
  if (key.length !== KEY_LENGTH) {
    throw new Error(`Encryption key must be ${KEY_LENGTH} bytes (got ${key.length})`);
  }
  
  return key;
};

/**
 * Encrypt sensitive data using AES-256-GCM
 * @param {string} plaintext - Data to encrypt
 * @returns {string} Encrypted data in format: iv:authTag:ciphertext (base64)
 * @throws {Error} If encryption fails
 */
const encrypt = (plaintext) => {
  try {
    if (!plaintext) return null;
    
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    
    let encrypted = cipher.update(String(plaintext), 'utf8', 'base64');
    encrypted += cipher.final('base64');
    
    const authTag = cipher.getAuthTag();
    
    // Combine IV + authTag + ciphertext
    const result = Buffer.concat([
      iv,
      authTag,
      Buffer.from(encrypted, 'base64')
    ]).toString('base64');
    
    return result;
  } catch (error) {
    throw new Error(`Encryption failed: ${error.message}`);
  }
};

/**
 * Decrypt data encrypted with AES-256-GCM
 * @param {string} encryptedData - Data in format: iv:authTag:ciphertext (base64)
 * @returns {string} Decrypted plaintext
 * @throws {Error} If decryption fails
 */
const decrypt = (encryptedData) => {
  try {
    if (!encryptedData) return null;
    
    const key = getEncryptionKey();
    const dataBuffer = Buffer.from(encryptedData, 'base64');
    
    // Extract components
    const iv = dataBuffer.slice(0, IV_LENGTH);
    const authTag = dataBuffer.slice(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const ciphertext = dataBuffer.slice(IV_LENGTH + AUTH_TAG_LENGTH);
    
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    
    let decrypted = decipher.update(ciphertext.toString('base64'), 'base64', 'utf8');
    decrypted += decipher.final('utf8');
    
    return decrypted;
  } catch (error) {
    throw new Error(`Decryption failed: ${error.message}`);
  }
};

/**
 * Generate SHA-256 hash for searchable fields (email lookup)
 * @param {string} value - Value to hash
 * @returns {string} Hex-encoded SHA-256 hash
 */
const generateHash = (value) => {
  if (!value) return null;
  return crypto
    .createHash('sha256')
    .update(String(value).toLowerCase().trim())
    .digest('hex');
};

/**
 * Hash sensitive data for comparison (one-way)
 * @param {string} data - Data to hash
 * @param {string} salt - Optional salt
 * @returns {string} Hashed value
 */
const hashSensitive = (data, salt = '') => {
  if (!data) return null;
  return crypto
    .createHmac('sha256', process.env.HMAC_SECRET || 'default-secret')
    .update(String(data) + salt)
    .digest('hex');
};

/**
 * Generate cryptographically secure random token
 * @param {number} length - Token length in bytes
 * @returns {string} Hex-encoded random token
 */
const generateSecureToken = (length = 32) => {
  return crypto.randomBytes(length).toString('hex');
};

/**
 * Constant-time comparison to prevent timing attacks
 * @param {string} a - First value
 * @param {string} b - Second value
 * @returns {boolean} True if values are equal
 */
const secureCompare = (a, b) => {
  try {
    return crypto.timingSafeEqual(
      Buffer.from(String(a)),
      Buffer.from(String(b))
    );
  } catch {
    return false;
  }
};

/**
 * Encrypt object fields selectively
 * @param {Object} obj - Object to encrypt fields from
 * @param {string[]} fields - Array of field names to encrypt
 * @returns {Object} Object with encrypted fields
 */
const encryptObjectFields = (obj, fields) => {
  const result = { ...obj };
  fields.forEach(field => {
    if (result[field] !== undefined && result[field] !== null) {
      result[`${field}_encrypted`] = encrypt(result[field]);
      delete result[field];
    }
  });
  return result;
};

/**
 * Decrypt object fields selectively
 * @param {Object} obj - Object with encrypted fields
 * @param {string[]} fields - Array of field names to decrypt
 * @returns {Object} Object with decrypted fields
 */
const decryptObjectFields = (obj, fields) => {
  const result = { ...obj };
  fields.forEach(field => {
    const encryptedField = `${field}_encrypted`;
    if (result[encryptedField] !== undefined && result[encryptedField] !== null) {
      result[field] = decrypt(result[encryptedField]);
      delete result[encryptedField];
    }
  });
  return result;
};

module.exports = {
  encrypt,
  decrypt,
  generateHash,
  hashSensitive,
  generateSecureToken,
  secureCompare,
  encryptObjectFields,
  decryptObjectFields
};
