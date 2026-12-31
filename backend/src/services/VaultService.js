/**
 * AES-256-GCM Broker Credential Vault
 * Encrypts API keys, TOTP secrets, access tokens, and broker metadata at rest using authenticated AES-256-GCM.
 * Never returns plaintext secrets on list/read API endpoints.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ALGO = 'aes-256-gcm';
const KEY_LEN = 32;
const IV_LEN = 12;

export class VaultService {
  constructor({ db = null, masterKey = process.env.VAULT_MASTER_KEY || null, devKeyPath = null } = {}) {
    this.db = db;
    this.masterKey = masterKey;
    this.devKeyPath = devKeyPath || path.resolve(process.cwd(), 'database', '.vault.key');
    this.ephemeralFallbackKey = null;
    this.profiles = new Map();
    this.restoreFromDb();
  }

  _deriveKey(salt = 'sid-algo-vault-salt-v1') {
    const secret = this.masterKey
      || process.env.VAULT_MASTER_KEY
      || (process.env.API_AUTH_TOKEN
        ? crypto.createHmac('sha256', process.env.API_AUTH_TOKEN).update('sid-vault-domain-v1').digest('hex')
        : null);
    if (secret && String(secret).trim().length >= 8) {
      return crypto.scryptSync(String(secret), salt, KEY_LEN);
    }
    if (process.env.NODE_ENV === 'production') {
      throw new Error('VAULT_MASTER_KEY is required in production before encrypting broker credentials.');
    }
    if (!this.ephemeralFallbackKey) {
      try {
        if (fs.existsSync(this.devKeyPath)) {
          const hex = fs.readFileSync(this.devKeyPath, 'utf8').trim();
          if (hex.length === 64) {
            this.ephemeralFallbackKey = Buffer.from(hex, 'hex');
            return this.ephemeralFallbackKey;
          }
        }
        const generated = crypto.randomBytes(KEY_LEN);
        fs.mkdirSync(path.dirname(this.devKeyPath), { recursive: true });
        fs.writeFileSync(this.devKeyPath, generated.toString('hex'), { mode: 0o600 });
        this.ephemeralFallbackKey = generated;
      } catch {
        this.ephemeralFallbackKey = crypto.randomBytes(KEY_LEN);
      }
    }
    return this.ephemeralFallbackKey;
  }

  restoreFromDb() {
    if (!this.db) return;
    const saved = this.db.encryptedVault;
    if (Array.isArray(saved)) {
      this.profiles.clear();
      for (const item of saved) {
        if (item?.id && item?.encryptedPayload) {
          this.profiles.set(item.id, item);
        }
      }
    }
  }

  _persist() {
    if (!this.db) return;
    this.db.encryptedVault = Array.from(this.profiles.values());
    this.db.flushSnapshot?.();
  }

  encryptCredentials(credentialsObj) {
    if (!credentialsObj || typeof credentialsObj !== 'object' || Array.isArray(credentialsObj)) {
      throw new Error('Credentials payload must be a plain object.');
    }
    const salt = crypto.randomBytes(16).toString('base64');
    const key = this._deriveKey(salt);
    const iv = crypto.randomBytes(IV_LEN);
    const cipher = crypto.createCipheriv(ALGO, key, iv);
    const plaintext = Buffer.from(JSON.stringify(credentialsObj), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      v: 2,
      alg: ALGO,
      salt,
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
      ciphertext: ciphertext.toString('base64')
    };
  }

  decryptCredentials(encryptedPayload) {
    if (!encryptedPayload || ![1, 2].includes(encryptedPayload.v) || encryptedPayload.alg !== ALGO) {
      throw new Error('Unsupported or malformed encrypted credential envelope.');
    }
    const salt = encryptedPayload.v === 2 && encryptedPayload.salt
      ? encryptedPayload.salt
      : 'sid-algo-vault-salt-v1';
    const key = this._deriveKey(salt);
    const iv = Buffer.from(encryptedPayload.iv, 'base64');
    const authTag = Buffer.from(encryptedPayload.authTag, 'base64');
    const ciphertext = Buffer.from(encryptedPayload.ciphertext, 'base64');

    const decipher = crypto.createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plaintext.toString('utf8'));
  }

  saveBrokerProfile({ id = null, broker, label, environment = 'PAPER', credentials = {}, status = 'CONFIGURED' } = {}) {
    const cleanBroker = String(broker || '').toUpperCase().trim();
    if (!cleanBroker) throw new Error('Broker identifier is required (e.g., ZERODHA_KITE, DHAN, ANGEL_ONE, BINANCE, BYBIT, OANDA).');
    const cleanEnv = String(environment || 'PAPER').toUpperCase();
    if (!['PAPER', 'LIVE'].includes(cleanEnv)) throw new Error('Environment must be PAPER or LIVE.');

    const keyCount = Object.keys(credentials || {}).filter((k) => credentials[k] != null && String(credentials[k]).trim() !== '').length;
    if (keyCount === 0) throw new Error('At least one non-empty credential field is required.');

    const profileId = id || `brk_${cleanBroker.toLowerCase()}_${Date.now().toString(36)}`;
    const encryptedPayload = this.encryptCredentials(credentials);
    const record = {
      id: profileId,
      broker: cleanBroker,
      label: String(label || `${cleanBroker} (${cleanEnv})`).slice(0, 80),
      environment: cleanEnv,
      status,
      fieldNames: Object.keys(credentials).filter((k) => credentials[k] != null && String(credentials[k]).trim() !== ''),
      encryptedPayload,
      createdAt: this.profiles.get(profileId)?.createdAt || Date.now(),
      updatedAt: Date.now()
    };
    this.profiles.set(profileId, record);
    this._persist();
    this.db?.recordAudit?.('VaultService', 'BROKER_CREDENTIALS_STORED', {
      profileId,
      broker: cleanBroker,
      environment: cleanEnv,
      fieldCount: record.fieldNames.length
    });
    return this.redactRecord(record);
  }

  redactRecord(record) {
    if (!record) return null;
    return {
      id: record.id,
      broker: record.broker,
      label: record.label,
      environment: record.environment,
      status: record.status,
      encryption: `${record.encryptedPayload?.alg || ALGO}:v${record.encryptedPayload?.v || 1}`,
      fieldNames: record.fieldNames || [],
      createdAt: record.createdAt,
      updatedAt: record.updatedAt
    };
  }

  listRedactedBrokers() {
    return Array.from(this.profiles.values()).map((r) => this.redactRecord(r));
  }

  getDecryptedCredentials(profileId) {
    const record = this.profiles.get(profileId);
    if (!record) throw new Error(`Broker profile ${profileId} not found`);
    return this.decryptCredentials(record.encryptedPayload);
  }

  removeBrokerProfile(profileId) {
    const existed = this.profiles.delete(profileId);
    if (existed) {
      this._persist();
      this.db?.recordAudit?.('VaultService', 'BROKER_CREDENTIALS_REMOVED', { profileId });
    }
    return existed;
  }
}
