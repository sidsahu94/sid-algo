/**
 * Institutional Account & Session Authentication Service
 * Uses salted scrypt password hashes, constant-time signature comparisons,
 * brute-force lockout protection, verification codes, and password recovery tokens.
 */

import crypto from 'node:crypto';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
export const USER_SESSION_COOKIE = 'sid_user_session';
export const USER_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

export class AuthService {
  constructor(db) {
    this.db = db;
    this.loginAttempts = new Map();
    this.actionAttempts = new Map();
    this.maxFailures = 5;
    this.lockoutMs = 15 * 60 * 1000;
  }

  /**
   * Sliding-window limiter for sensitive account actions (verification,
   * password recovery). Separate from login lockout so a stolen session cannot
   * brute-force short codes or spam recovery without bound.
   */
  enforceActionLimit(key, { max = 10, windowMs = 15 * 60 * 1000 } = {}) {
    const now = Date.now();
    const bucket = this.actionAttempts.get(key);
    const inWindow = bucket && (now - bucket.firstAt) < windowMs ? bucket : { count: 0, firstAt: now };
    if (inWindow.count >= max) {
      const retrySec = Math.max(1, Math.ceil((inWindow.firstAt + windowMs - now) / 1000));
      const err = new Error(`Too many attempts. Retry in ${retrySec}s.`);
      err.statusCode = 429;
      err.code = 'RATE_LIMITED';
      err.retryAfterSec = retrySec;
      throw err;
    }
    inWindow.count += 1;
    this.actionAttempts.set(key, inWindow);
    if (this.actionAttempts.size > 5000) {
      let evict = 500;
      for (const oldKey of this.actionAttempts.keys()) {
        this.actionAttempts.delete(oldKey);
        if (--evict <= 0) break;
      }
    }
  }

  clearActionLimit(key) {
    this.actionAttempts.delete(key);
  }

  getSigningSecret() {
    if (process.env.USER_SESSION_SECRET) return process.env.USER_SESSION_SECRET;
    if (process.env.API_AUTH_TOKEN) {
      return crypto.createHmac('sha256', process.env.API_AUTH_TOKEN).update('sid-user-session-v1').digest('hex');
    }
    return EPHEMERAL_FALLBACK_SECRET;
  }

  hashPassword(password) {
    const raw = String(password || '');
    if (raw.length > 256) {
      const err = new Error('Password must not exceed 256 characters.');
      err.statusCode = 400;
      err.code = 'PASSWORD_TOO_LONG';
      throw err;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(raw, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  verifyPassword(password, stored) {
    if (typeof stored !== 'string' || !stored.includes(':')) return false;
    const raw = String(password || '');
    if (raw.length > 256) return false;
    const [salt, hexHash] = stored.split(':');
    if (!salt || !hexHash) return false;
    const derived = crypto.scryptSync(raw, salt, 64).toString('hex');
    return safeEqual(derived, hexHash);
  }

  toPublicUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: Boolean(user.emailVerified),
      onboardingComplete: Boolean(user.onboardingComplete),
      role: user.role || 'TRADER',
      preferences: user.preferences || {},
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt || null
    };
  }

  createUserSessionCookieValue(userId) {
    const user = this.db.findUserById(userId);
    const exp = Date.now() + USER_SESSION_TTL_MS;
    const payload = Buffer.from(JSON.stringify({
      uid: userId,
      exp,
      // Server-side revocation counter: bumping the user's sessionVersion
      // invalidates every previously issued cookie immediately.
      v: Number(user?.sessionVersion || 0)
    }), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', this.getSigningSecret()).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  verifyUserSessionCookieValue(cookieVal) {
    if (typeof cookieVal !== 'string' || !cookieVal.includes('.')) return null;
    const [payload, sig] = cookieVal.split('.');
    if (!payload || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', this.getSigningSecret()).update(payload).digest('hex');
    if (!safeEqual(sig, expectedSig)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!parsed?.uid || !Number.isFinite(parsed.exp) || parsed.exp < Date.now()) return null;
      const user = this.db.findUserById(parsed.uid);
      if (!user) return null;
      // Reject cookies issued before the latest revocation/password reset.
      if (Number(parsed.v || 0) !== Number(user.sessionVersion || 0)) return null;
      return this.toPublicUser(user);
    } catch {
      return null;
    }
  }

  revokeUserSessions(userId) {
    const user = this.db.findUserById(userId);
    if (!user) return null;
    return this.db.updateUser(userId, {
      sessionVersion: Number(user.sessionVersion || 0) + 1
    });
  }

  _checkRateLimit(key) {
    const now = Date.now();
    const rec = this.loginAttempts.get(key);
    if (rec && rec.lockedUntil && rec.lockedUntil > now) {
      const retrySec = Math.ceil((rec.lockedUntil - now) / 1000);
      const err = new Error(`Too many failed attempts. Retry in ${retrySec}s.`);
      err.statusCode = 429;
      err.code = 'AUTH_LOCKED';
      err.retryAfterSec = retrySec;
      throw err;
    }
  }

  _recordFailure(key) {
    const now = Date.now();
    const prev = this.loginAttempts.get(key);
    const inWin = prev && (now - prev.firstFailAt) < this.lockoutMs;
    const count = inWin ? prev.count + 1 : 1;
    this.loginAttempts.set(key, {
      count,
      firstFailAt: inWin ? prev.firstFailAt : now,
      lockedUntil: count >= this.maxFailures ? now + this.lockoutMs : null
    });
    if (this.loginAttempts.size > 2000) {
      let evict = 200;
      for (const oldKey of this.loginAttempts.keys()) {
        this.loginAttempts.delete(oldKey);
        if (--evict <= 0) break;
      }
    }
  }

  register({ email, name, password }, { assignAdmin = false } = {}) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim().slice(0, 60);
    const rawPass = String(password || '');

    if (!EMAIL_RE.test(cleanEmail)) {
      const err = new Error('Please enter a valid email address.');
      err.statusCode = 400;
      err.code = 'INVALID_EMAIL';
      throw err;
    }
    if (cleanName.length < 2) {
      const err = new Error('Display name must be at least 2 characters.');
      err.statusCode = 400;
      err.code = 'INVALID_NAME';
      throw err;
    }
    if (rawPass.trim().length < 8 || rawPass.length > 256) {
      const err = new Error('Password must be between 8 and 256 characters long.');
      err.statusCode = 400;
      err.code = 'WEAK_PASSWORD';
      throw err;
    }
    const charClasses = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(rawPass)).length;
    if (charClasses < 2) {
      const err = new Error('Password must include at least two character types (letters, numbers, or symbols).');
      err.statusCode = 400;
      err.code = 'WEAK_PASSWORD';
      throw err;
    }
    if (this.db.findUserByEmail(cleanEmail)) {
      const err = new Error('An account with this email already exists.');
      err.statusCode = 409;
      err.code = 'EMAIL_EXISTS';
      throw err;
    }

    const verifyCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const isFirstUser = this.db.countUsers() === 0;
    const grantAdmin = Boolean(assignAdmin && isFirstUser);
    const user = {
      id: `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      email: cleanEmail,
      name: cleanName,
      passwordHash: this.hashPassword(rawPass),
      emailVerified: false,
      verifyTokenHash: hashToken(verifyCode),
      verifyExpiresAt: Date.now() + 24 * 60 * 60 * 1000,
      resetTokenHash: null,
      resetExpiresAt: null,
      onboardingComplete: false,
      sessionVersion: 0,
      role: grantAdmin ? 'ADMIN' : 'TRADER',
      preferences: {
        preferredMarket: 'CRYPTO',
        experienceLevel: 'INTERMEDIATE',
        tradingStyle: 'INTRADAY',
        chartLayout: 'ADVANCED',
        executionPreference: 'MANUAL_ONLY',
        riskProfile: 'MODERATE',
        signalPreference: 'BOTH',
        accentColor: '#20C9A6',
        bullColor: '#20C997',
        bearColor: '#F06464',
        showGrid: true,
        showVolume: true,
        sidebarCollapsed: false,
        favoriteSymbols: ['BTCUSDT', 'XAUUSD', 'EURUSD']
      },
      createdAt: Date.now(),
      lastLoginAt: Date.now()
    };

    this.db.createUser(user);
    this.db.recordAudit?.('AuthService', 'USER_REGISTERED', { userId: user.id, email: cleanEmail });

    const smtpConfigured = Boolean(process.env.SMTP_HOST);
    return {
      user: this.toPublicUser(user),
      sessionCookie: this.createUserSessionCookieValue(user.id),
      verification: {
        smtpConfigured,
        notice: smtpConfigured
          ? 'Verification code dispatched to your registered email.'
          : 'No external SMTP mailer is configured on this self-hosted instance. Enter the verification code below to confirm your address.',
        // Never leak verification codes over the API in production. Local
        // self-hosted development may surface them for convenience.
        ...(process.env.NODE_ENV !== 'production' ? { localVerificationCode: verifyCode } : {})
      }
    };
  }

  login({ email, password, ip = 'local' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rateKey = `${ip}:${cleanEmail}`;
    this._checkRateLimit(rateKey);

    const user = this.db.findUserByEmail(cleanEmail);
    if (!user || !this.verifyPassword(String(password || ''), user.passwordHash)) {
      this._recordFailure(rateKey);
      const err = new Error('Invalid email or password.');
      err.statusCode = 401;
      err.code = 'INVALID_CREDENTIALS';
      throw err;
    }

    this.loginAttempts.delete(rateKey);
    const updated = this.db.updateUser(user.id, { lastLoginAt: Date.now() });
    this.db.recordAudit?.('AuthService', 'USER_LOGIN', { userId: user.id });

    return {
      user: this.toPublicUser(updated),
      sessionCookie: this.createUserSessionCookieValue(user.id)
    };
  }

  verifyEmail(userId, code) {
    const user = this.db.findUserById(userId);
    if (!user) {
      const err = new Error('User account not found.');
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }
    if (user.emailVerified) return this.toPublicUser(user);
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode || !user.verifyTokenHash || !safeEqual(hashToken(cleanCode), user.verifyTokenHash)) {
      const err = new Error('Invalid verification code.');
      err.statusCode = 400;
      err.code = 'INVALID_VERIFICATION_CODE';
      throw err;
    }
    if (user.verifyExpiresAt && user.verifyExpiresAt < Date.now()) {
      const err = new Error('Verification code expired. Request a new code.');
      err.statusCode = 400;
      err.code = 'VERIFICATION_EXPIRED';
      throw err;
    }
    const updated = this.db.updateUser(user.id, {
      emailVerified: true,
      verifyTokenHash: null,
      verifyExpiresAt: null
    });
    this.db.recordAudit?.('AuthService', 'EMAIL_VERIFIED', { userId: user.id });
    return this.toPublicUser(updated);
  }

  resendVerification(userId) {
    const user = this.db.findUserById(userId);
    if (!user) {
      const err = new Error('User account not found.');
      err.statusCode = 404;
      throw err;
    }
    if (user.emailVerified) {
      const err = new Error('Email address is already verified.');
      err.statusCode = 400;
      err.code = 'ALREADY_VERIFIED';
      throw err;
    }
    const verifyCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    this.db.updateUser(user.id, {
      verifyTokenHash: hashToken(verifyCode),
      verifyExpiresAt: Date.now() + 24 * 60 * 60 * 1000
    });
    const smtpConfigured = Boolean(process.env.SMTP_HOST);
    return {
      smtpConfigured,
      notice: smtpConfigured
        ? 'A fresh verification code has been dispatched.'
        : 'Self-hosted mode (no SMTP): use this verification code directly.',
      ...(process.env.NODE_ENV !== 'production' ? { localVerificationCode: verifyCode } : {})
    };
  }

  forgotPassword(email) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const user = this.db.findUserByEmail(cleanEmail);
    const smtpConfigured = Boolean(process.env.SMTP_HOST);
    if (!user) {
      // Do not enumerate emails in public responses
      return {
        accepted: true,
        smtpConfigured,
        notice: 'If an account matches this email, recovery instructions are ready.'
      };
    }

    const resetToken = crypto.randomBytes(12).toString('hex').toUpperCase();
    this.db.updateUser(user.id, {
      resetTokenHash: hashToken(resetToken),
      resetExpiresAt: Date.now() + 15 * 60 * 1000
    });
    this.db.recordAudit?.('AuthService', 'PASSWORD_RESET_REQUESTED', { userId: user.id });

    return {
      accepted: true,
      smtpConfigured,
      notice: smtpConfigured
        ? 'Recovery token generated and queued via configured mailer.'
        : 'No external SMTP mailer is configured. Contact your instance administrator with API_AUTH_TOKEN to issue an out-of-band recovery token.'
    };
  }

  /**
   * Operator-only out-of-band password reset token issuance.
   * Never invoked by public unauthenticated routes.
   */
  issueOperatorRecoveryToken(email) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const user = this.db.findUserByEmail(cleanEmail);
    if (!user) {
      const err = new Error('User account not found.');
      err.statusCode = 404;
      err.code = 'USER_NOT_FOUND';
      throw err;
    }
    const resetToken = crypto.randomBytes(12).toString('hex').toUpperCase();
    const expiresAt = Date.now() + 15 * 60 * 1000;
    this.db.updateUser(user.id, {
      resetTokenHash: hashToken(resetToken),
      resetExpiresAt: expiresAt
    });
    this.db.recordAudit?.('AuthService', 'OPERATOR_RESET_ISSUED', { userId: user.id });
    return { email: user.email, resetToken, expiresAt };
  }

  resetPassword({ email, token, newPassword }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanToken = String(token || '').trim().toUpperCase();
    const rawPass = String(newPassword || '');
    if (rawPass.trim().length < 8 || rawPass.length > 256) {
      const err = new Error('New password must be between 8 and 256 characters.');
      err.statusCode = 400;
      throw err;
    }
    const charClasses = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(rawPass)).length;
    if (charClasses < 2) {
      const err = new Error('New password must include at least two character types (letters, numbers, or symbols).');
      err.statusCode = 400;
      err.code = 'WEAK_PASSWORD';
      throw err;
    }
    const user = this.db.findUserByEmail(cleanEmail);
    if (!user || !user.resetTokenHash || !safeEqual(hashToken(cleanToken), user.resetTokenHash)) {
      const err = new Error('Invalid password recovery token or email.');
      err.statusCode = 400;
      err.code = 'INVALID_RESET_TOKEN';
      throw err;
    }
    if (!user.resetExpiresAt || user.resetExpiresAt < Date.now()) {
      const err = new Error('Password recovery token has expired. Request a new reset.');
      err.statusCode = 400;
      err.code = 'RESET_EXPIRED';
      throw err;
    }

    const updated = this.db.updateUser(user.id, {
      passwordHash: this.hashPassword(rawPass),
      resetTokenHash: null,
      resetExpiresAt: null,
      // Every existing session/token issued under the old password is now
      // revoked; the caller receives a fresh cookie below.
      sessionVersion: Number(user.sessionVersion || 0) + 1
    });
    this.db.recordAudit?.('AuthService', 'PASSWORD_RESET_COMPLETED', { userId: user.id });
    return {
      user: this.toPublicUser(updated),
      sessionCookie: this.createUserSessionCookieValue(user.id)
    };
  }

  savePreferences(userId, patch = {}) {
    const user = this.db.findUserById(userId);
    if (!user) return null;
    const allowedKeys = [
      'preferredMarket', 'experienceLevel', 'tradingStyle', 'chartLayout',
      'executionPreference', 'riskProfile', 'signalPreference', 'accentColor',
      'density', 'bullColor', 'bearColor', 'showGrid', 'showVolume',
      'sidebarCollapsed', 'favoriteSymbols', 'homeInstruments',
      'currency', 'timezone', 'language', 'numberFormat'
    ];
    const cleanPatch = {};
    for (const k of allowedKeys) {
      if (patch[k] !== undefined) cleanPatch[k] = patch[k];
    }
    const updated = this.db.updateUser(user.id, {
      preferences: { ...(user.preferences || {}), ...cleanPatch }
    });
    return this.toPublicUser(updated);
  }

  completeOnboarding(userId, payload = {}) {
    const user = this.db.findUserById(userId);
    if (!user) return null;
    const nextPrefs = {
      ...(user.preferences || {}),
      ...(payload.preferredMarket ? { preferredMarket: String(payload.preferredMarket) } : {}),
      ...(payload.experienceLevel ? { experienceLevel: String(payload.experienceLevel) } : {}),
      ...(payload.tradingStyle ? { tradingStyle: String(payload.tradingStyle) } : {}),
      ...(payload.chartLayout ? { chartLayout: String(payload.chartLayout) } : {})
    };
    const updated = this.db.updateUser(user.id, {
      onboardingComplete: true,
      preferences: nextPrefs
    });
    this.db.recordAudit?.('AuthService', 'ONBOARDING_COMPLETED', { userId: user.id, skipped: Boolean(payload.skipped) });
    return this.toPublicUser(updated);
  }
}