/**
 * AURA Platform - JWT Authentication Utilities
 * Secure token management with HttpOnly cookies
 * @module utils/jwt
 */

const jwt = require('jsonwebtoken');
const crypto = require('crypto');

// Token configuration
const ACCESS_TOKEN_EXPIRY = process.env.JWT_ACCESS_EXPIRY || '15m';
const REFRESH_TOKEN_EXPIRY = process.env.JWT_REFRESH_EXPIRY || '7d';
const ISSUER = process.env.JWT_ISSUER || 'aura-platform';
const AUDIENCE = process.env.JWT_AUDIENCE || 'aura-users';

/**
 * Generate cryptographically secure JWT ID
 * @returns {string} Unique JWT ID
 */
const generateJti = () => {
  return crypto.randomBytes(32).toString('hex');
};

/**
 * Generate access token
 * @param {Object} payload - User data to encode
 * @returns {string} Signed JWT access token
 */
const generateAccessToken = (payload) => {
  const tokenPayload = {
    sub: payload.userId,
    email: payload.email,
    role: payload.role,
    permissions: payload.permissions,
    jti: generateJti(),
    type: 'access'
  };

  return jwt.sign(tokenPayload, process.env.JWT_ACCESS_SECRET, {
    expiresIn: ACCESS_TOKEN_EXPIRY,
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithm: 'HS256'
  });
};

/**
 * Generate refresh token
 * @param {Object} payload - User data to encode
 * @returns {string} Signed JWT refresh token
 */
const generateRefreshToken = (payload) => {
  const tokenPayload = {
    sub: payload.userId,
    jti: generateJti(),
    type: 'refresh',
    tokenVersion: payload.tokenVersion || 0
  };

  return jwt.sign(tokenPayload, process.env.JWT_REFRESH_SECRET, {
    expiresIn: REFRESH_TOKEN_EXPIRY,
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithm: 'HS256'
  });
};

/**
 * Generate both tokens
 * @param {Object} payload - User data
 * @returns {Object} Object containing accessToken and refreshToken
 */
const generateTokenPair = (payload) => {
  return {
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken(payload)
  };
};

/**
 * Verify access token
 * @param {string} token - JWT to verify
 * @returns {Object} Decoded token payload
 * @throws {Error} If token is invalid or expired
 */
const verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, process.env.JWT_ACCESS_SECRET, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256']
    });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new Error('ACCESS_TOKEN_EXPIRED');
    }
    if (error.name === 'JsonWebTokenError') {
      throw new Error('INVALID_TOKEN');
    }
    throw error;
  }
};

/**
 * Verify refresh token
 * @param {string} token - Refresh JWT to verify
 * @returns {Object} Decoded token payload
 * @throws {Error} If token is invalid or expired
 */
const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, process.env.JWT_REFRESH_SECRET, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256']
    });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new Error('REFRESH_TOKEN_EXPIRED');
    }
    if (error.name === 'JsonWebTokenError') {
      throw new Error('INVALID_TOKEN');
    }
    throw error;
  }
};

/**
 * Decode token without verification (for debugging)
 * @param {string} token - JWT to decode
 * @returns {Object} Decoded payload
 */
const decodeToken = (token) => {
  return jwt.decode(token, { complete: true });
};

/**
 * Get token expiration time
 * @param {string} token - JWT
 * @returns {number|null} Expiration timestamp or null
 */
const getTokenExpiration = (token) => {
  const decoded = jwt.decode(token);
  return decoded ? decoded.exp : null;
};

/**
 * Check if token is about to expire
 * @param {string} token - JWT
 * @param {number} thresholdSeconds - Threshold in seconds
 * @returns {boolean} True if token expires within threshold
 */
const isTokenExpiringSoon = (token, thresholdSeconds = 300) => {
  const exp = getTokenExpiration(token);
  if (!exp) return true;
  return (exp - Math.floor(Date.now() / 1000)) < thresholdSeconds;
};

/**
 * Generate password reset token
 * @param {string} userId - User ID
 * @param {number} tokenVersion - Current token version
 * @returns {string} Signed reset token
 */
const generatePasswordResetToken = (userId, tokenVersion) => {
  return jwt.sign(
    { 
      sub: userId, 
      jti: generateJti(),
      type: 'password_reset',
      tokenVersion 
    },
    process.env.JWT_ACCESS_SECRET,
    { 
      expiresIn: '1h',
      issuer: ISSUER,
      audience: AUDIENCE
    }
  );
};

/**
 * Generate email verification token
 * @param {string} userId - User ID
 * @param {string} email - Email to verify
 * @returns {string} Signed verification token
 */
const generateEmailVerificationToken = (userId, email) => {
  return jwt.sign(
    { 
      sub: userId, 
      email,
      jti: generateJti(),
      type: 'email_verification'
    },
    process.env.JWT_ACCESS_SECRET,
    { 
      expiresIn: '24h',
      issuer: ISSUER,
      audience: AUDIENCE
    }
  );
};

/**
 * Calculate token TTL in seconds
 * @param {string} token - JWT
 * @returns {number} Seconds until expiration
 */
const getTokenTTL = (token) => {
  const exp = getTokenExpiration(token);
  if (!exp) return 0;
  return Math.max(0, exp - Math.floor(Date.now() / 1000));
};

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  generateTokenPair,
  verifyAccessToken,
  verifyRefreshToken,
  decodeToken,
  getTokenExpiration,
  isTokenExpiringSoon,
  generatePasswordResetToken,
  generateEmailVerificationToken,
  getTokenTTL
};
