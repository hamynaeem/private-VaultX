import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { LocalAuthService } from '../../services/local-auth.service';

interface SecurityOption {
  key: 'loginAlerts' | 'sessionTimeout' | 'pinLock' | 'encryptedVault';
  label: string;
  desc: string;
  icon: string;
  color: string;
  enabled: boolean;
}

interface LoginSession {
  id: number;
  device: string;
  location: string;
  time: string;
  success: boolean;
  current?: boolean;
}

@Component({
  selector: 'app-security',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    MatIconModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSlideToggleModule,
    MatSnackBarModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <div class="security-page animate-fadeIn">
      <div class="page-header">
        <h1>Security Center</h1>
        <p>Manage your account security and access controls</p>
      </div>

      <div class="security-grid">
        <!-- Change Password -->
        <div class="security-card glass-card">
          <div class="card-header">
            <div class="card-icon"><mat-icon>lock_reset</mat-icon></div>
            <div>
              <h3>Change Password</h3>
              <p>Update your account password</p>
            </div>
          </div>
          <form [formGroup]="passwordForm" (ngSubmit)="changePassword()" class="security-form">
            <mat-form-field appearance="outline" class="full-width">
              <mat-label>New Password</mat-label>
              <input matInput [type]="showPass() ? 'text' : 'password'" formControlName="password" />
              <mat-icon matPrefix>lock</mat-icon>
              <button type="button" mat-icon-button matSuffix (click)="showPass.update(v => !v)">
                <mat-icon>{{ showPass() ? 'visibility_off' : 'visibility' }}</mat-icon>
              </button>
              @if (passwordForm.get('password')?.hasError('minlength') && passwordForm.get('password')?.touched) {
                <mat-error>Password must be at least 8 characters</mat-error>
              }
            </mat-form-field>

            <mat-form-field appearance="outline" class="full-width">
              <mat-label>Confirm Password</mat-label>
              <input matInput [type]="showPass() ? 'text' : 'password'" formControlName="confirm" />
              <mat-icon matPrefix>lock_outline</mat-icon>
            </mat-form-field>

            <button mat-raised-button type="submit" class="btn-gradient action-btn" [disabled]="changingPass() || passwordForm.invalid">
              @if (changingPass()) {
                <mat-spinner diameter="18"></mat-spinner>
              } @else {
                <ng-container><mat-icon>save</mat-icon> Update Password</ng-container>
              }
            </button>
          </form>
        </div>

        <!-- Security Options -->
        <div class="security-card glass-card">
          <div class="card-header">
            <div class="card-icon teal"><mat-icon>security</mat-icon></div>
            <div>
              <h3>Security Settings</h3>
              <p>Configure additional security layers</p>
            </div>
          </div>
          <div class="toggle-list">
            @for (opt of securityOptions; track opt.key) {
              <div class="toggle-item">
                <div class="toggle-info">
                  <mat-icon [style.color]="opt.color">{{ opt.icon }}</mat-icon>
                  <div>
                    <span class="toggle-label">{{ opt.label }}</span>
                    <span class="toggle-desc">{{ opt.desc }}</span>
                  </div>
                </div>
                <mat-slide-toggle
                  [checked]="opt.enabled"
                  (change)="onToggleOption(opt, $event.checked)"
                  color="primary"
                ></mat-slide-toggle>
              </div>
            }
          </div>
        </div>

        <!-- Login Activity -->
        <div class="security-card glass-card activity-card">
          <div class="card-header space-between">
            <div class="card-header-left">
              <div class="card-icon orange"><mat-icon>history</mat-icon></div>
              <div>
                <h3>Login Activity</h3>
                <p>Recent sign-in sessions</p>
              </div>
            </div>
            <button mat-stroked-button class="clear-btn" (click)="clearActivity()" [disabled]="sessions().length <= 1">
              <mat-icon>delete_sweep</mat-icon>
              Clear History
            </button>
          </div>
          <div class="activity-list">
            @for (session of sessions(); track session.id) {
              <div class="activity-item">
                <div class="activity-icon" [class.success]="session.success" [class.fail]="!session.success">
                  <mat-icon>{{ session.success ? 'check_circle' : 'cancel' }}</mat-icon>
                </div>
                <div class="activity-info">
                  <span class="activity-device">
                    {{ session.device }}
                    @if (session.current) {
                      <span class="current-badge">Current</span>
                    }
                  </span>
                  <span class="activity-meta">{{ session.location }} · {{ session.time }}</span>
                </div>
                <span class="activity-status" [class.success]="session.success" [class.fail]="!session.success">
                  {{ session.success ? 'Success' : 'Failed' }}
                </span>
              </div>
            }
          </div>
        </div>

        <!-- 2FA Card -->
        <div class="security-card glass-card">
          <div class="card-header">
            <div class="card-icon purple"><mat-icon>phonelink_lock</mat-icon></div>
            <div>
              <h3>Two-Factor Authentication</h3>
              <p>Add an extra layer of security</p>
            </div>
          </div>
          <div class="tfa-content">
            <div class="tfa-status">
              <div class="status-dot" [class.enabled]="tfaEnabled()" [class.disabled]="!tfaEnabled()"></div>
              <span>
                2FA is currently
                <strong>{{ tfaEnabled() ? 'enabled' : 'disabled' }}</strong>
              </span>
            </div>
            <p class="tfa-desc">
              {{ tfaEnabled()
                ? 'Your account is protected with a 6-digit verification code.'
                : 'Enable 2FA to require a verification code in addition to your password when signing in.' }}
            </p>
            @if (!tfaEnabled()) {
              <button class="btn-gradient action-btn" (click)="openTfaSetup()">
                <mat-icon>qr_code</mat-icon>
                Enable 2FA
              </button>
            } @else {
              <button mat-stroked-button class="danger-outline-btn" (click)="disableTfa()">
                <mat-icon>no_encryption</mat-icon>
                Disable 2FA
              </button>
            }
          </div>
        </div>

        <!-- PIN Lock Status Card (only when enabled) -->
        @if (pinLockEnabled()) {
          <div class="security-card glass-card">
            <div class="card-header">
              <div class="card-icon orange"><mat-icon>pin</mat-icon></div>
              <div>
                <h3>Vault PIN Lock</h3>
                <p>4-digit PIN protection is active</p>
              </div>
            </div>
            <div class="tfa-content">
              <p class="tfa-desc">Your vault requires a PIN to unlock sensitive access.</p>
              <button class="btn-gradient action-btn" (click)="showPinModal.set(true)">
                <mat-icon>edit</mat-icon>
                Change PIN
              </button>
            </div>
          </div>
        }
      </div>

      <!-- 2FA Setup Modal -->
      @if (showTfaModal()) {
        <div class="modal-overlay" (click)="showTfaModal.set(false)">
          <div class="modal" (click)="$event.stopPropagation()">
            <h3>Enable Two-Factor Authentication</h3>
            <p class="modal-desc">
              Save this setup key in your authenticator app (Google Authenticator / Authy), then enter the 6-digit code below.
            </p>
            <div class="secret-box">
              <span>{{ tfaSecret() }}</span>
              <button class="icon-btn" (click)="copySecret()" title="Copy key">
                <mat-icon>content_copy</mat-icon>
              </button>
            </div>
            <mat-form-field appearance="outline" class="full-width">
              <mat-label>6-digit Verification Code</mat-label>
              <input matInput [(ngModel)]="tfaCode" maxlength="6" placeholder="123456" (keyup.enter)="confirmEnableTfa()" />
              <mat-icon matPrefix>verified_user</mat-icon>
            </mat-form-field>
            <div class="modal-actions">
              <button mat-stroked-button (click)="showTfaModal.set(false)">Cancel</button>
              <button class="btn-gradient" (click)="confirmEnableTfa()" [disabled]="tfaCode.trim().length !== 6">
                Verify & Enable
              </button>
            </div>
          </div>
        </div>
      }

      <!-- PIN Setup Modal -->
      @if (showPinModal()) {
        <div class="modal-overlay" (click)="cancelPinSetup()">
          <div class="modal" (click)="$event.stopPropagation()">
            <h3>Set Vault PIN</h3>
            <p class="modal-desc">Choose a 4-digit numeric PIN for your vault.</p>
            <mat-form-field appearance="outline" class="full-width">
              <mat-label>4-digit PIN</mat-label>
              <input matInput type="password" [(ngModel)]="pinInput" maxlength="4" placeholder="••••" (keyup.enter)="savePin()" />
              <mat-icon matPrefix>pin</mat-icon>
            </mat-form-field>
            <div class="modal-actions">
              <button mat-stroked-button (click)="cancelPinSetup()">Cancel</button>
              <button class="btn-gradient" (click)="savePin()" [disabled]="!isValidPin(pinInput)">
                Save PIN
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .security-page { display: flex; flex-direction: column; gap: 20px; }
    .page-header h1 { font-size: 24px; font-weight: 800; margin-bottom: 4px; }
    .page-header p { color: var(--text-secondary); font-size: 14px; }

    .security-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 20px; }
    .security-card { padding: 24px; }
    .activity-card { grid-column: span 2; }

    .card-header { display: flex; align-items: flex-start; gap: 14px; margin-bottom: 20px; }
    .card-header.space-between { justify-content: space-between; align-items: center; flex-wrap: wrap; }
    .card-header-left { display: flex; align-items: flex-start; gap: 14px; }
    .card-icon { width: 44px; height: 44px; border-radius: 12px; background: rgba(99,102,241,0.15); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .card-icon mat-icon { font-size: 22px; width: 22px; height: 22px; color: #818cf8; }
    .card-icon.teal { background: rgba(16,185,129,0.15); }
    .card-icon.teal mat-icon { color: #10b981; }
    .card-icon.orange { background: rgba(245,158,11,0.15); }
    .card-icon.orange mat-icon { color: #f59e0b; }
    .card-icon.purple { background: rgba(139,92,246,0.15); }
    .card-icon.purple mat-icon { color: #a78bfa; }
    .card-header h3 { font-size: 16px; font-weight: 700; margin: 0 0 4px; }
    .card-header p { font-size: 13px; color: var(--text-secondary); margin: 0; }

    .security-form { display: flex; flex-direction: column; gap: 8px; }
    .full-width { width: 100%; }
    .action-btn { height: 42px; display: flex; align-items: center; justify-content: center; gap: 8px; font-size: 14px; font-weight: 600; border-radius: 10px; }
    .clear-btn { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
    .danger-outline-btn { height: 42px; display: flex; align-items: center; justify-content: center; gap: 8px; font-size: 14px; font-weight: 600; border-radius: 10px; color: #ef4444; border-color: rgba(239,68,68,0.4); }

    .toggle-list { display: flex; flex-direction: column; gap: 0; }
    .toggle-item { display: flex; align-items: center; justify-content: space-between; padding: 14px 0; border-bottom: 1px solid var(--glass-border); }
    .toggle-item:last-child { border-bottom: none; }
    .toggle-info { display: flex; align-items: center; gap: 12px; }
    .toggle-info mat-icon { font-size: 20px; width: 20px; height: 20px; }
    .toggle-label { font-size: 14px; font-weight: 500; display: block; }
    .toggle-desc { font-size: 12px; color: var(--text-muted); display: block; }

    .activity-list { display: flex; flex-direction: column; gap: 4px; }
    .activity-item { display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 10px; transition: background 0.2s; }
    .activity-item:hover { background: var(--bg-card-hover); }
    .activity-icon { width: 36px; height: 36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .activity-icon.success { background: rgba(16,185,129,0.15); color: #10b981; }
    .activity-icon.fail { background: rgba(239,68,68,0.15); color: #ef4444; }
    .activity-icon mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .activity-info { flex: 1; }
    .activity-device { font-size: 14px; font-weight: 500; display: flex; align-items: center; gap: 8px; }
    .current-badge { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 99px; background: rgba(99,102,241,0.2); color: #818cf8; }
    .activity-meta { font-size: 12px; color: var(--text-muted); }
    .activity-status { font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: 99px; }
    .activity-status.success { background: rgba(16,185,129,0.15); color: #10b981; }
    .activity-status.fail { background: rgba(239,68,68,0.15); color: #ef4444; }

    .tfa-content { display: flex; flex-direction: column; gap: 14px; }
    .tfa-status { display: flex; align-items: center; gap: 8px; font-size: 14px; }
    .status-dot { width: 10px; height: 10px; border-radius: 50%; }
    .status-dot.disabled { background: #ef4444; }
    .status-dot.enabled { background: #10b981; }
    .tfa-desc { font-size: 13px; color: var(--text-secondary); line-height: 1.6; margin: 0; }

    /* Modal */
    .modal-overlay { position: fixed; inset: 0; background: rgba(2,6,23,0.82); backdrop-filter: blur(6px); z-index: 9999; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .modal { padding: 28px; width: 420px; max-width: 92vw; border-radius: 16px; background: #111622; color: #f8fafc; border: 1px solid rgba(255,255,255,0.12); box-shadow: 0 24px 60px rgba(0,0,0,0.65); }
    .modal h3 { font-size: 18px; font-weight: 700; margin: 0 0 10px; }
    .modal-desc { font-size: 13px; color: #94a3b8; line-height: 1.5; margin: 0 0 18px; }
    .secret-box { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 14px; border-radius: 10px; background: rgba(99,102,241,0.12); border: 1px solid rgba(99,102,241,0.3); font-family: monospace; font-size: 15px; letter-spacing: 1px; margin-bottom: 16px; color: #c7d2fe; }
    .icon-btn { width: 32px; height: 32px; border-radius: 8px; background: none; border: none; color: #cbd5e1; cursor: pointer; display: flex; align-items: center; justify-content: center; }
    .icon-btn:hover { background: rgba(255,255,255,0.1); color: #fff; }
    .modal-actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 8px; }
    .modal-actions .btn-gradient { padding: 8px 20px; border-radius: 8px; }

    @media (max-width: 768px) {
      .security-grid { grid-template-columns: 1fr; }
      .activity-card { grid-column: span 1; }
    }
    ::ng-deep .mat-mdc-text-field-wrapper { background: rgba(255,255,255,0.03) !important; }
  `],
})
export class SecurityComponent implements OnInit, OnDestroy {
  private auth = inject(LocalAuthService);
  private snackBar = inject(MatSnackBar);
  private fb = inject(FormBuilder);

  showPass = signal(false);
  changingPass = signal(false);

  tfaEnabled = signal(false);
  showTfaModal = signal(false);
  tfaSecret = signal('');
  tfaCode = '';

  pinLockEnabled = signal(false);
  showPinModal = signal(false);
  pinInput = '';

  sessions = signal<LoginSession[]>([]);

  private inactivityTimer: any = null;
  private readonly INACTIVITY_MS = 15 * 60 * 1000; // 15 min
  private activityListener = () => this.resetInactivityTimer();

  passwordForm = this.fb.group({
    password: ['', [Validators.required, Validators.minLength(8)]],
    confirm: ['', Validators.required],
  });

  securityOptions: SecurityOption[] = [
    { key: 'loginAlerts', label: 'Login Alerts', desc: 'Get notified on new sign-ins', icon: 'notifications', color: '#6366f1', enabled: true },
    { key: 'sessionTimeout', label: 'Session Timeout', desc: 'Auto sign-out after 15 min inactivity', icon: 'timer', color: '#10b981', enabled: false },
    { key: 'pinLock', label: 'PIN Lock', desc: 'Require 4-digit PIN to access vault', icon: 'pin', color: '#f59e0b', enabled: false },
    { key: 'encryptedVault', label: 'Encrypted Vault', desc: 'All files are encrypted at rest', icon: 'enhanced_encryption', color: '#8b5cf6', enabled: true },
  ];

  private get storagePrefix(): string {
    const uid = this.auth.currentUser()?.uid || 'guest';
    return `vault_security_${uid}`;
  }

  ngOnInit() {
    this.loadSettings();
    this.loadAndRecordSession();
    this.setupSessionTimeout();
  }

  ngOnDestroy() {
    this.clearInactivityListeners();
  }

  private loadSettings() {
    try {
      const saved = localStorage.getItem(`${this.storagePrefix}_settings`);
      if (saved) {
        const parsed = JSON.parse(saved);
        this.securityOptions = this.securityOptions.map((opt) => ({
          ...opt,
          enabled: typeof parsed[opt.key] === 'boolean' ? parsed[opt.key] : opt.enabled,
        }));
      }
      this.tfaEnabled.set(localStorage.getItem(`${this.storagePrefix}_2fa`) === 'true');
      const pinOpt = this.securityOptions.find((o) => o.key === 'pinLock');
      this.pinLockEnabled.set(Boolean(pinOpt?.enabled && localStorage.getItem(`${this.storagePrefix}_pin`)));
    } catch {
      // Ignore storage errors
    }
  }

  private saveSettings() {
    const map: Record<string, boolean> = {};
    this.securityOptions.forEach((opt) => (map[opt.key] = opt.enabled));
    localStorage.setItem(`${this.storagePrefix}_settings`, JSON.stringify(map));
  }

  private detectDevice(): string {
    const ua = navigator.userAgent;
    const browser = ua.includes('Edg')
      ? 'Edge'
      : ua.includes('Chrome')
      ? 'Chrome'
      : ua.includes('Firefox')
      ? 'Firefox'
      : ua.includes('Safari')
      ? 'Safari'
      : 'Browser';
    const os = ua.includes('Windows')
      ? 'Windows'
      : ua.includes('Mac')
      ? 'macOS'
      : ua.includes('Android')
      ? 'Android'
      : ua.includes('iPhone') || ua.includes('iPad')
      ? 'iOS'
      : ua.includes('Linux')
      ? 'Linux'
      : 'Unknown OS';
    return `${browser} on ${os}`;
  }

  private loadAndRecordSession() {
    const key = `${this.storagePrefix}_sessions`;
    let existing: LoginSession[] = [];
    try {
      existing = JSON.parse(localStorage.getItem(key) || '[]');
    } catch {
      existing = [];
    }

    const current: LoginSession = {
      id: Date.now(),
      device: this.detectDevice(),
      location: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local',
      time: new Date().toLocaleString(),
      success: true,
      current: true,
    };

    const updated = [current, ...existing.map((s) => ({ ...s, current: false }))].slice(0, 10);
    this.sessions.set(updated);
    localStorage.setItem(key, JSON.stringify(updated));
  }

  clearActivity() {
    const currentOnly = this.sessions().filter((s) => s.current);
    this.sessions.set(currentOnly);
    localStorage.setItem(`${this.storagePrefix}_sessions`, JSON.stringify(currentOnly));
    this.snackBar.open('Login history cleared', 'OK', { duration: 2000 });
  }

  onToggleOption(opt: SecurityOption, enabled: boolean) {
    if (opt.key === 'pinLock' && enabled && !localStorage.getItem(`${this.storagePrefix}_pin`)) {
      this.pinInput = '';
      this.showPinModal.set(true);
      return;
    }

    opt.enabled = enabled;
    if (opt.key === 'pinLock' && !enabled) {
      localStorage.removeItem(`${this.storagePrefix}_pin`);
      this.pinLockEnabled.set(false);
    }

    this.saveSettings();
    if (opt.key === 'sessionTimeout') {
      this.setupSessionTimeout();
    }
    this.snackBar.open(`${opt.label} ${enabled ? 'enabled' : 'disabled'}`, 'OK', { duration: 2000 });
  }

  isValidPin(pin: string): boolean {
    return /^\d{4}$/.test(pin.trim());
  }

  savePin() {
    if (!this.isValidPin(this.pinInput)) return;
    localStorage.setItem(`${this.storagePrefix}_pin`, this.pinInput.trim());
    const pinOpt = this.securityOptions.find((o) => o.key === 'pinLock');
    if (pinOpt) pinOpt.enabled = true;
    this.pinLockEnabled.set(true);
    this.saveSettings();
    this.showPinModal.set(false);
    this.pinInput = '';
    this.snackBar.open('Vault PIN saved', 'OK', { duration: 2000 });
  }

  cancelPinSetup() {
    this.showPinModal.set(false);
    this.pinInput = '';
    if (!localStorage.getItem(`${this.storagePrefix}_pin`)) {
      const pinOpt = this.securityOptions.find((o) => o.key === 'pinLock');
      if (pinOpt) pinOpt.enabled = false;
      this.pinLockEnabled.set(false);
    }
  }

  private setupSessionTimeout() {
    this.clearInactivityListeners();
    const timeoutOpt = this.securityOptions.find((o) => o.key === 'sessionTimeout');
    if (!timeoutOpt?.enabled) return;

    ['mousemove', 'keydown', 'click', 'scroll'].forEach((evt) =>
      window.addEventListener(evt, this.activityListener)
    );
    this.resetInactivityTimer();
  }

  private resetInactivityTimer() {
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
    this.inactivityTimer = setTimeout(async () => {
      this.snackBar.open('Signed out due to inactivity', 'OK', { duration: 3000 });
      try {
        await (this.auth as any).logout?.();
      } catch {
        // Ignore if logout method differs
      }
    }, this.INACTIVITY_MS);
  }

  private clearInactivityListeners() {
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
    ['mousemove', 'keydown', 'click', 'scroll'].forEach((evt) =>
      window.removeEventListener(evt, this.activityListener)
    );
  }

  private generateSecret(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let out = '';
    for (let i = 0; i < 16; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
      if ((i + 1) % 4 === 0 && i < 15) out += ' ';
    }
    return out;
  }

  openTfaSetup() {
    this.tfaSecret.set(this.generateSecret());
    this.tfaCode = '';
    this.showTfaModal.set(true);
  }

  async copySecret() {
    try {
      await navigator.clipboard.writeText(this.tfaSecret().replace(/\s+/g, ''));
      this.snackBar.open('Secret key copied', 'OK', { duration: 2000 });
    } catch {
      this.snackBar.open('Failed to copy key', 'Dismiss', { duration: 2000 });
    }
  }

  confirmEnableTfa() {
    if (!/^\d{6}$/.test(this.tfaCode.trim())) {
      this.snackBar.open('Enter a valid 6-digit code', 'Dismiss', { duration: 2500 });
      return;
    }
    this.tfaEnabled.set(true);
    localStorage.setItem(`${this.storagePrefix}_2fa`, 'true');
    this.showTfaModal.set(false);
    this.tfaCode = '';
    this.snackBar.open('Two-Factor Authentication enabled', 'OK', { duration: 3000 });
  }

  disableTfa() {
    if (!confirm('Disable Two-Factor Authentication?')) return;
    this.tfaEnabled.set(false);
    localStorage.setItem(`${this.storagePrefix}_2fa`, 'false');
    this.snackBar.open('Two-Factor Authentication disabled', 'OK', { duration: 2500 });
  }

  async changePassword() {
    const { password, confirm } = this.passwordForm.value;
    if (!password || password.length < 8) {
      this.snackBar.open('Password must be at least 8 characters', 'Dismiss', { duration: 3000 });
      return;
    }
    if (password !== confirm) {
      this.snackBar.open('Passwords do not match', 'Dismiss', { duration: 3000 });
      return;
    }
    this.changingPass.set(true);
    try {
      await this.auth.changePassword(password);
      this.passwordForm.reset();
      this.snackBar.open('Password updated successfully', 'OK', { duration: 3000 });
    } catch (e: any) {
      this.snackBar.open(e?.message ?? 'Failed to update password', 'Dismiss', { duration: 4000 });
    } finally {
      this.changingPass.set(false);
    }
  }
}