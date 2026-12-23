import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { SqliteService } from './sqlite.service';
import { VaultUser } from '../models/vault.models';

const SESSION_KEY = 'vaultx_active_user_id';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Injectable({
  providedIn: 'root',
})
export class LocalAuthService {
  private sqlite = inject(SqliteService);
  private router = inject(Router);

  readonly currentUser = this.sqlite.currentUser;
  readonly vaultUser = this.sqlite.vaultUser;
  readonly isAuthenticated = computed(() => this.currentUser() !== null);
  readonly loading = signal<boolean>(true);
  private restorePromise: Promise<void> | null = null;

  constructor() {
    void this.restoreSession();
  }

  async restoreSession(): Promise<void> {
    if (this.restorePromise) return this.restorePromise;

    this.loading.set(true);
    this.restorePromise = (async () => {
      try {
        await this.sqlite.init();
        const savedUserId = localStorage.getItem(SESSION_KEY);
        if (savedUserId) {
          await this.sqlite.syncUserState(savedUserId);
          if (!this.sqlite.currentUser()) {
            localStorage.removeItem(SESSION_KEY);
          }
        }
      } catch (err) {
        console.error('Failed to restore local auth session:', err);
      } finally {
        this.loading.set(false);
        this.restorePromise = null;
      }
    })();

    return this.restorePromise;
  }

  isAllowedEmailDomain(email: string): boolean {
    const normalized = email.trim().toLowerCase();
    return EMAIL_PATTERN.test(normalized);
  }

  async register(fullName: string, email: string, password: string): Promise<VaultUser> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!this.isAllowedEmailDomain(normalizedEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (!password || password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    if (this.restorePromise) {
      await this.restorePromise;
    }
    await this.sqlite.init();
    const existing = await this.sqlite.queryOne<{ id: string }>(
      'SELECT id FROM users WHERE email = ?',
      [normalizedEmail],
    );
    if (existing) {
      throw new Error('An account with this email already exists on this device.');
    }

    const id = this.generateUuid();
    const salt = this.generateSalt();
    const passwordHash = await this.hashPassword(password, salt);
    const now = Date.now();

    await this.sqlite.runInTransaction(async () => {
      await this.sqlite.execute(
        `INSERT INTO users (id, email, full_name, password_hash, salt, photo_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, normalizedEmail, fullName.trim() || normalizedEmail.split('@')[0], passwordHash, salt, '', now, now],
      );
      await this.sqlite.execute(
        `INSERT INTO app_settings (user_id, theme, storage_limit_bytes, vault_root_path, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [id, 'system', 5 * 1024 * 1024 * 1024, `VaultX/${id}`, now],
      );
    });

    localStorage.setItem(SESSION_KEY, id);
    await this.sqlite.syncUserState(id);
    this.loading.set(false);
    const user = this.sqlite.currentUser();
    if (!user) throw new Error('Failed to load newly created user.');
    return user;
  }

  async login(email: string, password: string): Promise<VaultUser> {
    const normalizedEmail = email.trim().toLowerCase();
    if (this.restorePromise) {
      await this.restorePromise;
    }
    await this.sqlite.init();

    const row = await this.sqlite.queryOne<any>('SELECT * FROM users WHERE email = ?', [
      normalizedEmail,
    ]);
    if (!row) {
      throw new Error('No local account found for this email.');
    }

    const candidateHash = await this.hashPassword(password, row.salt);
    if (candidateHash !== row.password_hash) {
      throw new Error('Incorrect password.');
    }

    localStorage.setItem(SESSION_KEY, row.id);
    await this.sqlite.syncUserState(row.id);
    this.loading.set(false);
    const user = this.sqlite.currentUser();
    if (!user) throw new Error('Failed to load user session.');
    return user;
  }

  async updateProfile(patch: { fullName?: string; photoURL?: string }): Promise<void> {
    const user = this.currentUser();
    if (!user) throw new Error('No active user.');

    const now = Date.now();
    const fullName = patch.fullName !== undefined ? patch.fullName.trim() : user.fullName;
    const photoURL = patch.photoURL !== undefined ? patch.photoURL : user.photoURL;

    await this.sqlite.execute(
      'UPDATE users SET full_name = ?, photo_url = ?, updated_at = ? WHERE id = ?',
      [fullName, photoURL, now, user.uid],
    );
    await this.sqlite.syncUserState(user.uid);
  }

  async changePassword(newPassword: string, currentPassword?: string): Promise<void> {
    const user = this.currentUser();
    if (!user) throw new Error('No active user.');
    if (!newPassword || newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }

    const row = await this.sqlite.queryOne<any>('SELECT * FROM users WHERE id = ?', [user.uid]);
    if (!row) throw new Error('User record not found.');

    if (currentPassword !== undefined) {
      const currentHash = await this.hashPassword(currentPassword, row.salt);
      if (currentHash !== row.password_hash) {
        throw new Error('Current password is incorrect.');
      }
    }

    const newSalt = this.generateSalt();
    const newHash = await this.hashPassword(newPassword, newSalt);
    await this.sqlite.execute(
      'UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?',
      [newHash, newSalt, Date.now(), user.uid],
    );
  }

  async logout(): Promise<void> {
    localStorage.removeItem(SESSION_KEY);
    await this.sqlite.syncUserState(null);
    await this.router.navigate(['/auth/login']);
  }

  async startCreateAccount(): Promise<void> {
    localStorage.removeItem(SESSION_KEY);
    await this.sqlite.syncUserState(null);
    await this.router.navigate(['/auth/register']);
  }

  async deleteAccount(wipeLocalFiles?: () => Promise<void>): Promise<void> {
    const user = this.currentUser();
    if (!user) throw new Error('No active user.');

    if (wipeLocalFiles) {
      await wipeLocalFiles();
    }

    await this.sqlite.runInTransaction(async () => {
      await this.sqlite.execute('DELETE FROM files WHERE user_id = ?', [user.uid]);
      await this.sqlite.execute('DELETE FROM folders WHERE user_id = ?', [user.uid]);
      await this.sqlite.execute('DELETE FROM app_settings WHERE user_id = ?', [user.uid]);
      await this.sqlite.execute('DELETE FROM users WHERE id = ?', [user.uid]);
    });

    localStorage.removeItem(SESSION_KEY);
    await this.sqlite.syncUserState(null);
    await this.router.navigate(['/auth/login']);
  }

  private generateUuid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  private generateSalt(): string {
    const bytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  private async hashPassword(password: string, salt: string): Promise<string> {
    const enc = new TextEncoder();
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.importKey === 'function') {
      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        enc.encode(password),
        { name: 'PBKDF2' },
        false,
        ['deriveBits'],
      );
      const derivedBits = await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: enc.encode(salt),
          iterations: 100_000,
          hash: 'SHA-256',
        },
        keyMaterial,
        256,
      );
      return Array.from(new Uint8Array(derivedBits))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }

    // Fallback hash for non-secure HTTP LAN contexts where WebCrypto SubtleCrypto is unavailable
    return this.fallbackSha256Hash(`${salt}:${password}`);
  }

  private fallbackSha256Hash(input: string): string {
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));
    const bytes = Array.from(new TextEncoder().encode(input));
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push((bitLen / Math.pow(2, i * 8)) & 0xff);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Int32Array(64);

    for (let i = 0; i < bytes.length; i += 64) {
      for (let t = 0; t < 16; t++) {
        const j = i + t * 4;
        w[t] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
      }
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
        const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
        const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7]
      .map((v) => (v >>> 0).toString(16).padStart(8, '0'))
      .join('');
  }
}
