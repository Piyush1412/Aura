/**
 * AURA Platform - Authentication Routes
 * User registration, login, token management, 2FA
 * @module routes/auth
 */

const express = require('express');
const bcrypt = require('bcrypt');
const { body, validationResult } = require('express-validator');

const db = require('../config/database');
const jwt = require('../utils/jwt');
const encryption = require('../utils/encryption');
const logger = require('../config/logger');
const { authRateLimiter, bruteForceProtection } = require('../middleware/security');
const { authenticate, require2FA } = require('../middleware/auth');

const router = express.Router();

// Validation rules
const registerValidation = [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Valid email is required'),
  body('password')
    .isLength({ min: 8 })
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must be at least 8 characters with uppercase, lowercase, number and special character'),
  body('firstName')
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('First name is required'),
  body('lastName')
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Last name is required'),
  body('role')
    .optional()
    .isIn(['customer', 'vendor', 'delivery_partner'])
    .withMessage('Invalid role')
];

const loginValidation = [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Valid email is required'),
  body('password')
    .notEmpty()
    .withMessage('Password is required')
];

// =============================================================================
// REGISTRATION
// =============================================================================

router.post('/register', registerValidation, async (req, res) => {
  try {
    // Validate input
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: errors.array()
      });
    }
    
    const { email, password, firstName, lastName, role = 'customer', ...additionalData } = req.body;
    
    // Check if email exists (using hash for privacy)
    const emailHash = encryption.generateHash(email);
    const [existingUser] = await db.query(
      'SELECT id FROM users WHERE email_hash = ?',
      [emailHash]
    );
    
    if (existingUser) {
      return res.status(409).json({
        success: false,
        error: 'Email already registered'
      });
    }
    
    // Hash password
    const passwordHash = await bcrypt.hash(password, parseInt(process.env.BCRYPT_SALT_ROUNDS, 10) || 12);
    
    // Encrypt PII
    const firstNameEncrypted = encryption.encrypt(firstName);
    const lastNameEncrypted = encryption.encrypt(lastName);
    const phoneEncrypted = additionalData.phone ? encryption.encrypt(additionalData.phone) : null;
    
    // Get role ID
    const [roleData] = await db.query(
      'SELECT id FROM roles WHERE name = ?',
      [role]
    );
    
    if (!roleData) {
      return res.status(400).json({
        success: false,
        error: 'Invalid role'
      });
    }
    
    // Create user
    const [result] = await db.query(
      `INSERT INTO users (role_id, email, email_hash, password_hash, 
                          first_name_encrypted, last_name_encrypted, phone_encrypted)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [roleData.id, email, emailHash, passwordHash, firstNameEncrypted, lastNameEncrypted, phoneEncrypted]
    );
    
    const userId = result.insertId;
    
    // Create role-specific profile
    if (role === 'customer') {
      await db.query(
        'INSERT INTO customers (user_id, preferences) VALUES (?, ?)',
        [userId, JSON.stringify({})]
      );
    } else if (role === 'vendor') {
      await db.query(
        `INSERT INTO vendors (user_id, business_name, business_name_normalized, 
                              slug, business_email_encrypted, status)
         VALUES (?, ?, ?, ?, ?, 'pending')`,
        [
          userId,
          additionalData.businessName || `${firstName}'s Store`,
          (additionalData.businessName || `${firstName}'s Store`).toLowerCase(),
          `vendor-${userId}-${Date.now()}`,
          encryption.encrypt(email)
        ]
      );
    } else if (role === 'delivery_partner') {
      await db.query(
        `INSERT INTO delivery_partners (user_id, vehicle_type, status)
         VALUES (?, ?, 'pending')`,
        [userId, additionalData.vehicleType || 'bicycle']
      );
    }
    
    // Generate email verification token
    const verificationToken = jwt.generateEmailVerificationToken(userId, email);
    
    // TODO: Send verification email
    
    logger.audit('USER_REGISTERED', 'user', {
      userId,
      email: emailHash,
      role,
      ip: req.ip
    });
    
    res.status(201).json({
      success: true,
      message: 'Registration successful. Please verify your email.',
      data: {
        userId,
        email,
        role,
        requiresVerification: process.env.FEATURE_EMAIL_VERIFICATION_REQUIRED === 'true'
      }
    });
  } catch (error) {
    logger.error('Registration error:', error);
    res.status(500).json({
      success: false,
      error: 'Registration failed'
    });
  }
});

// =============================================================================
// LOGIN
// =============================================================================

router.post('/login', authRateLimiter, bruteForceProtection({ maxAttempts: 5 }), loginValidation, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: errors.array()
      });
    }
    
    const { email, password, twoFactorCode } = req.body;
    
    // Find user by email hash
    const emailHash = encryption.generateHash(email);
    const [user] = await db.query(
      `SELECT u.id, u.email, u.password_hash, u.role_id, u.is_active, 
              u.is_verified, u.two_factor_enabled, u.two_factor_secret,
              u.failed_login_attempts, u.locked_until, r.name as role_name,
              r.permissions
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.email_hash = ?`,
      [emailHash]
    );
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials'
      });
    }
    
    // Check if account is locked
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      const remaining = Math.ceil((new Date(user.locked_until) - new Date()) / 1000);
      return res.status(423).json({
        success: false,
        error: 'Account temporarily locked',
        retryAfter: remaining
      });
    }
    
    // Check if active
    if (!user.is_active) {
      return res.status(401).json({
        success: false,
        error: 'Account deactivated'
      });
    }
    
    // Verify password
    const validPassword = await bcrypt.compare(password, user.password_hash);
    
    if (!validPassword) {
      // Increment failed attempts
      await db.query(
        `UPDATE users 
         SET failed_login_attempts = failed_login_attempts + 1,
             locked_until = CASE WHEN failed_login_attempts >= 4 THEN DATE_ADD(NOW(), INTERVAL 30 MINUTE) ELSE NULL END
         WHERE id = ?`,
        [user.id]
      );
      
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials'
      });
    }
    
    // Check 2FA if enabled
    if (user.two_factor_enabled) {
      if (!twoFactorCode) {
        return res.status(403).json({
          success: false,
          error: 'Two-factor authentication code required',
          code: '2FA_REQUIRED'
        });
      }
      
      // Verify TOTP
      const speakeasy = require('speakeasy');
      const verified = speakeasy.totp.verify({
        secret: user.two_factor_secret,
        encoding: 'base32',
        token: twoFactorCode,
        window: 2
      });
      
      if (!verified) {
        return res.status(401).json({
          success: false,
          error: 'Invalid 2FA code'
        });
      }
    }
    
    // Reset failed attempts and update last login
    await db.query(
      `UPDATE users 
       SET failed_login_attempts = 0, 
           locked_until = NULL,
           last_login_at = NOW()
       WHERE id = ?`,
      [user.id]
    );
    
    // Reset brute force counter
    if (res.resetBruteForce) {
      res.resetBruteForce();
    }
    
    // Generate tokens
    const tokens = jwt.generateTokenPair({
      userId: user.id,
      email: user.email,
      role: user.role_name,
      permissions: JSON.parse(user.permissions || '{}')
    });
    
    // Set HTTP-only cookies
    res.cookie('accessToken', tokens.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 15 * 60 * 1000 // 15 minutes
    });
    
    res.cookie('refreshToken', tokens.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    });
    
    logger.audit('USER_LOGIN', 'user', {
      userId: user.id,
      role: user.role_name,
      ip: req.ip,
      userAgent: req.headers['user-agent']
    });
    
    res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user.id,
          email: user.email,
          role: user.role_name,
          isVerified: user.is_verified,
          twoFactorEnabled: user.two_factor_enabled
        },
        tokens: {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresIn: 900 // 15 minutes
        }
      }
    });
  } catch (error) {
    logger.error('Login error:', error);
    res.status(500).json({
      success: false,
      error: 'Login failed'
    });
  }
});

// =============================================================================
// TOKEN REFRESH
// =============================================================================

router.post('/refresh', async (req, res) => {
  try {
    const refreshToken = req.cookies.refreshToken || req.body.refreshToken;
    
    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        error: 'Refresh token required'
      });
    }
    
    // Verify refresh token
    const decoded = jwt.verifyRefreshToken(refreshToken);
    
    // Check if user still exists and is active
    const [user] = await db.query(
      `SELECT u.id, u.email, u.role_id, u.is_active, r.name as role_name, r.permissions
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.id = ? AND u.is_active = TRUE`,
      [decoded.sub]
    );
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'User not found or inactive'
      });
    }
    
    // Generate new tokens
    const tokens = jwt.generateTokenPair({
      userId: user.id,
      email: user.email,
      role: user.role_name,
      permissions: JSON.parse(user.permissions || '{}')
    });
    
    // Update cookies
    res.cookie('accessToken', tokens.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 15 * 60 * 1000
    });
    
    res.cookie('refreshToken', tokens.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000
    });
    
    res.json({
      success: true,
      data: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: 900
      }
    });
  } catch (error) {
    if (error.message === 'REFRESH_TOKEN_EXPIRED') {
      return res.status(401).json({
        success: false,
        error: 'Refresh token expired',
        code: 'REFRESH_EXPIRED'
      });
    }
    
    logger.error('Token refresh error:', error);
    res.status(401).json({
      success: false,
      error: 'Invalid refresh token'
    });
  }
});

// =============================================================================
// LOGOUT
// =============================================================================

router.post('/logout', authenticate, async (req, res) => {
  try {
    // Clear cookies
    res.clearCookie('accessToken');
    res.clearCookie('refreshToken');
    
    logger.audit('USER_LOGOUT', 'user', {
      userId: req.user.id,
      ip: req.ip
    });
    
    res.json({
      success: true,
      message: 'Logout successful'
    });
  } catch (error) {
    logger.error('Logout error:', error);
    res.status(500).json({
      success: false,
      error: 'Logout failed'
    });
  }
});

// =============================================================================
// 2FA SETUP
// =============================================================================

router.post('/2fa/setup', authenticate, async (req, res) => {
  try {
    const speakeasy = require('speakeasy');
    const QRCode = require('qrcode');
    
    // Generate secret
    const secret = speakeasy.generateSecret({
      name: `AURA:${req.user.email}`,
      length: 32
    });
    
    // Generate QR code
    const qrCodeUrl = await QRCode.toDataURL(secret.otpauth_url);
    
    // Store secret temporarily (will be confirmed)
    await db.query(
      'UPDATE users SET two_factor_secret = ? WHERE id = ?',
      [secret.base32, req.user.id]
    );
    
    res.json({
      success: true,
      data: {
        secret: secret.base32,
        qrCode: qrCodeUrl,
        manualEntryKey: secret.base32
      }
    });
  } catch (error) {
    logger.error('2FA setup error:', error);
    res.status(500).json({
      success: false,
      error: '2FA setup failed'
    });
  }
});

router.post('/2fa/verify', authenticate, async (req, res) => {
  try {
    const { code } = req.body;
    
    const [user] = await db.query(
      'SELECT two_factor_secret FROM users WHERE id = ?',
      [req.user.id]
    );
    
    if (!user || !user.two_factor_secret) {
      return res.status(400).json({
        success: false,
        error: '2FA not set up'
      });
    }
    
    const speakeasy = require('speakeasy');
    const verified = speakeasy.totp.verify({
      secret: user.two_factor_secret,
      encoding: 'base32',
      token: code,
      window: 2
    });
    
    if (!verified) {
      return res.status(400).json({
        success: false,
        error: 'Invalid verification code'
      });
    }
    
    // Enable 2FA
    await db.query(
      'UPDATE users SET two_factor_enabled = TRUE WHERE id = ?',
      [req.user.id]
    );
    
    // Generate backup codes
    const backupCodes = Array.from({ length: 10 }, () => 
      Math.random().toString(36).substring(2, 8).toUpperCase()
    );
    
    // TODO: Store hashed backup codes
    
    res.json({
      success: true,
      message: 'Two-factor authentication enabled',
      data: {
        backupCodes
      }
    });
  } catch (error) {
    logger.error('2FA verification error:', error);
    res.status(500).json({
      success: false,
      error: '2FA verification failed'
    });
  }
});

// =============================================================================
// EMAIL VERIFICATION
// =============================================================================

router.get('/verify-email/:token', async (req, res) => {
  try {
    const { token } = req.params;
    
    const decoded = jwt.verifyAccessToken(token);
    
    if (decoded.type !== 'email_verification') {
      return res.status(400).json({
        success: false,
        error: 'Invalid token type'
      });
    }
    
    await db.query(
      'UPDATE users SET is_verified = TRUE, email_verified_at = NOW() WHERE id = ?',
      [decoded.sub]
    );
    
    res.json({
      success: true,
      message: 'Email verified successfully'
    });
  } catch (error) {
    if (error.message === 'ACCESS_TOKEN_EXPIRED') {
      return res.status(400).json({
        success: false,
        error: 'Verification link expired'
      });
    }
    
    res.status(400).json({
      success: false,
      error: 'Invalid verification token'
    });
  }
});

// =============================================================================
// PASSWORD RESET
// =============================================================================

router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;
    
    const emailHash = encryption.generateHash(email);
    const [user] = await db.query(
      'SELECT id FROM users WHERE email_hash = ? AND is_active = TRUE',
      [emailHash]
    );
    
    // Always return success to prevent email enumeration
    if (!user) {
      return res.json({
        success: true,
        message: 'If an account exists, a reset link has been sent'
      });
    }
    
    // Generate reset token
    const resetToken = jwt.generatePasswordResetToken(user.id, Date.now());
    
    // TODO: Send reset email
    
    logger.audit('PASSWORD_RESET_REQUESTED', 'user', {
      userId: user.id,
      ip: req.ip
    });
    
    res.json({
      success: true,
      message: 'If an account exists, a reset link has been sent'
    });
  } catch (error) {
    logger.error('Password reset request error:', error);
    res.status(500).json({
      success: false,
      error: 'Request failed'
    });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    
    const decoded = jwt.verifyAccessToken(token);
    
    if (decoded.type !== 'password_reset') {
      return res.status(400).json({
        success: false,
        error: 'Invalid token type'
      });
    }
    
    // Validate password strength
    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 8 characters'
      });
    }
    
    // Hash new password
    const passwordHash = await bcrypt.hash(newPassword, parseInt(process.env.BCRYPT_SALT_ROUNDS, 10) || 12);
    
    await db.query(
      'UPDATE users SET password_hash = ? WHERE id = ?',
      [passwordHash, decoded.sub]
    );
    
    logger.audit('PASSWORD_RESET_COMPLETED', 'user', {
      userId: decoded.sub,
      ip: req.ip
    });
    
    res.json({
      success: true,
      message: 'Password reset successful'
    });
  } catch (error) {
    if (error.message === 'ACCESS_TOKEN_EXPIRED') {
      return res.status(400).json({
        success: false,
        error: 'Reset link expired'
      });
    }
    
    res.status(400).json({
      success: false,
      error: 'Invalid reset token'
    });
  }
});

module.exports = router;
