import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { SqliteService } from './sqlite.service';
import { VaultUser } from '../models/vault.models';

const SESSION_KEY = 'vaultx_active_user_id';
const ALLOWED_DOMAINS = ['gmail.com', 'outlook.com', 'proton.me', 'protonmail.com'];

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
        if (this.restorePromise) {
      await this.restorePromise;
    }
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
    const parts = normalized.split('@');
    if (parts.length !== 2 || !parts[0]) return false;
    return ALLOWED_DOMAINS.includes(parts[1]);
  }

  async register(fullName: string, email: string, password: string): Promise<VaultUser> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!this.isAllowedEmailDomain(normalizedEmail)) {
      throw new Error(
        'Registration is restricted to Gmail (gmail.com), Outlook (outlook.com), and Proton Mail (proton.me, protonmail.com) addresses.',
      );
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

    const id = crypto.randomUUID();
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

  private generateSalt(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  private async hashPassword(password: string, salt: string): Promise<string> {
    const enc = new TextEncoder();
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
}
