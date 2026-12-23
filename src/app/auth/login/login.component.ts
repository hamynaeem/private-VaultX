import { Component, inject, signal, ViewEncapsulation } from '@angular/core';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
  ],
  template: `
    <main class="auth-wrapper">
      <div class="auth-bg" aria-hidden="true">
        <div class="blob blob-1"></div>
        <div class="blob blob-2"></div>
        <div class="blob blob-3"></div>
        <div class="bg-grid"></div>
      </div>

      <section class="auth-card glass-card animate-fadeIn" aria-labelledby="login-heading">
        <header class="auth-logo">
          <div class="logo-icon">
            <mat-icon>shield</mat-icon>
          </div>
          <h1 class="gradient-text">VaultX</h1>
          <p>Your Secure Private Clouds</p>
        </header>

        <div class="auth-header">
          <h2 id="login-heading">Welcome Back</h2>
          <p class="subtitle">Sign in to access your secure vault</p>
        </div>

        <form [formGroup]="form" (ngSubmit)="onLogin()" class="auth-form" novalidate>
          <mat-form-field appearance="outline" class="full-width">
            <mat-label>Email Address</mat-label>
            <input
              matInput
              type="email"
              formControlName="email"
              autocomplete="email"
              inputmode="email"
              placeholder="you@example.com"
            />
            <mat-icon matPrefix>email</mat-icon>
            @if (form.controls.email.touched && form.controls.email.hasError('required')) {
              <mat-error>Email is required</mat-error>
            }
            @if (form.controls.email.touched && form.controls.email.hasError('email')) {
              <mat-error>Invalid email format</mat-error>
            }
          </mat-form-field>

          <mat-form-field appearance="outline" class="full-width">
            <mat-label>Password</mat-label>
            <input
              matInput
              [type]="showPass() ? 'text' : 'password'"
              formControlName="password"
              autocomplete="current-password"
            />
            <mat-icon matPrefix>lock</mat-icon>
            <button
              type="button"
              mat-icon-button
              matSuffix
              [attr.aria-label]="showPass() ? 'Hide password' : 'Show password'"
              (click)="togglePassword()"
            >
              <mat-icon>{{ showPass() ? 'visibility_off' : 'visibility' }}</mat-icon>
            </button>
            @if (form.controls.password.touched && form.controls.password.hasError('required')) {
              <mat-error>Password is required</mat-error>
            }
          </mat-form-field>

          <div class="forgot-link">
            <a routerLink="/auth/forgot-password">Forgot Password?</a>
          </div>

          <button
            mat-raised-button
            type="submit"
            class="btn-gradient submit-btn"
            [disabled]="loading() || googleLoading()"
          >
            @if (loading()) {
              <mat-spinner diameter="20"></mat-spinner>
            } @else {
              <mat-icon>login</mat-icon>
              <span>Sign In</span>
            }
          </button>
        </form>

        <div class="divider"><span>or continue with</span></div>

        <button
          type="button"
          class="google-btn"
          (click)="onGoogleSignIn()"
          [disabled]="loading() || googleLoading()"
        >
          @if (googleLoading()) {
            <mat-spinner diameter="20"></mat-spinner>
            <span>Signing in...</span>
          } @else {
            <img
              src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg"
              alt=""
              width="20"
              height="20"
            />
            <span>Continue with Google</span>
          }
        </button>

        <p class="auth-switch">
          Don't have an account?
          <a routerLink="/auth/register">Create Account</a>
        </p>
      </section>
    </main>
  `,
  styles: [`
    .auth-wrapper {
      min-height: 100vh;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: clamp(16px, 4vw, 32px);
      position: relative;
      overflow-x: hidden;
      background: var(--bg-primary);
    }

    /* Ambient background */
    .auth-bg {
      position: fixed;
      inset: 0;
      z-index: 0;
      pointer-events: none;
      overflow: hidden;
    }

    .bg-grid {
      position: absolute;
      inset: 0;
      background-image:
        linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
      background-size: 48px 48px;
      mask-image: radial-gradient(ellipse at center, black 35%, transparent 80%);
      -webkit-mask-image: radial-gradient(ellipse at center, black 35%, transparent 80%);
    }

    .blob {
      position: absolute;
      border-radius: 50%;
      filter: blur(clamp(60px, 10vw, 100px));
      opacity: 0.2;
      will-change: transform;
      animation: blobFloat 14s ease-in-out infinite alternate;
    }

    .blob-1 {
      width: clamp(240px, 38vw, 460px);
      height: clamp(240px, 38vw, 460px);
      background: #6366f1;
      top: -12%;
      left: -10%;
    }

    .blob-2 {
      width: clamp(200px, 30vw, 380px);
      height: clamp(200px, 30vw, 380px);
      background: #8b5cf6;
      bottom: -10%;
      right: -8%;
      animation-delay: -5s;
    }

    .blob-3 {
      width: clamp(180px, 24vw, 300px);
      height: clamp(180px, 24vw, 300px);
      background: #0ea5e9;
      top: 48%;
      left: 58%;
      opacity: 0.14;
      animation-delay: -9s;
    }

    @keyframes blobFloat {
      0% { transform: translate(0, 0) scale(1); }
      100% { transform: translate(24px, -18px) scale(1.06); }
    }

    /* Card */
    .auth-card {
      position: relative;
      z-index: 1;
      width: 100%;
      max-width: 440px;
      padding: clamp(24px, 5vw, 42px) clamp(20px, 5vw, 38px);
      border-radius: clamp(18px, 3vw, 24px);
      border: 1px solid rgba(255, 255, 255, 0.1);
      box-shadow:
        0 24px 64px rgba(0, 0, 0, 0.35),
        inset 0 1px 0 rgba(255, 255, 255, 0.12);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
    }

    /* Branding */
    .auth-logo {
      text-align: center;
      margin-bottom: clamp(18px, 3vw, 26px);
    }

    .logo-icon {
      width: clamp(52px, 12vw, 64px);
      height: clamp(52px, 12vw, 64px);
      border-radius: clamp(15px, 3vw, 20px);
      background: linear-gradient(135deg, #6366f1, #8b5cf6);
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 12px;
      box-shadow:
        0 10px 30px rgba(99, 102, 241, 0.42),
        inset 0 1px 0 rgba(255, 255, 255, 0.35);
    }

    .logo-icon mat-icon {
      color: #fff;
      font-size: clamp(26px, 6vw, 32px);
      width: clamp(26px, 6vw, 32px);
      height: clamp(26px, 6vw, 32px);
    }

    .auth-card h1 {
      font-size: clamp(24px, 5vw, 30px);
      font-weight: 800;
      letter-spacing: -0.02em;
      margin: 0;
      line-height: 1.15;
    }

    .auth-logo p {
      color: var(--text-secondary);
      font-size: 13px;
      margin: 4px 0 0;
    }

    .auth-header {
      text-align: center;
      margin-bottom: clamp(18px, 3vw, 24px);
    }

    .auth-card h2 {
      font-size: clamp(18px, 4vw, 21px);
      font-weight: 700;
      color: var(--text-primary);
      margin: 0 0 6px;
      letter-spacing: -0.01em;
    }

    .subtitle {
      color: var(--text-secondary);
      font-size: 14px;
      margin: 0;
      line-height: 1.45;
    }

    /* Form */
    .auth-form {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .full-width {
      width: 100%;
    }

    .forgot-link {
      text-align: right;
      margin: -2px 0 8px;
    }

    .forgot-link a,
    .auth-switch a {
      color: var(--primary-light);
      text-decoration: none;
      font-size: 13.5px;
      font-weight: 500;
      transition: opacity 0.15s ease;
    }

    .forgot-link a:hover,
    .auth-switch a:hover {
      text-decoration: underline;
      opacity: 0.9;
    }

    .forgot-link a:focus-visible,
    .auth-switch a:focus-visible,
    .google-btn:focus-visible,
    .submit-btn:focus-visible {
      outline: 2px solid var(--primary-light);
      outline-offset: 2px;
    }

    /* Buttons */
    .submit-btn {
      width: 100%;
      height: 50px;
      border-radius: 12px !important;
      font-size: 15px;
      font-weight: 600;
      letter-spacing: 0.01em;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: transform 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease;
    }

    .submit-btn:hover:not(:disabled) {
      transform: translateY(-1px);
      box-shadow: 0 10px 24px rgba(99, 102, 241, 0.35);
    }

    .submit-btn:active:not(:disabled) {
      transform: translateY(0);
    }

    .divider {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 18px 0;
      color: var(--text-muted);
      font-size: 12.5px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }

    .divider::before,
    .divider::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--border-color);
    }

    .google-btn {
      width: 100%;
      height: 48px;
      background: var(--bg-card);
      border: 1px solid var(--glass-border);
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      color: var(--text-primary);
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
    }

    .google-btn:hover:not(:disabled) {
      background: var(--bg-card-hover);
      border-color: rgba(255, 255, 255, 0.22);
      transform: translateY(-1px);
    }

    .google-btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .auth-switch {
      text-align: center;
      color: var(--text-secondary);
      font-size: 14px;
      margin: 20px 0 0;
    }

    /* Material field polish */
    .auth-wrapper .mat-mdc-form-field {
      --mdc-outlined-text-field-container-shape: 12px;
    }

    .auth-wrapper .mat-mdc-text-field-wrapper {
      background: rgba(255, 255, 255, 0.035);
      transition: background-color 0.2s ease;
    }

    .auth-wrapper .mat-mdc-text-field-wrapper:hover {
      background: rgba(255, 255, 255, 0.055);
    }

    /* Extra-small phones */
    @media (max-width: 420px) {
      .auth-wrapper {
        padding: 12px;
        align-items: center;
      }

      .auth-card {
        border-radius: 18px;
      }

      .submit-btn,
      .google-btn {
        height: 46px;
      }
    }

    /* Reduced motion accessibility */
    @media (prefers-reduced-motion: reduce) {
      .blob {
        animation: none;
      }
      .submit-btn,
      .google-btn,
      .auth-wrapper .mat-mdc-text-field-wrapper {
        transition: none;
      }
    }
  `],
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly fb = inject(FormBuilder);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  readonly loading = signal(false);
  readonly googleLoading = signal(false);
  readonly showPass = signal(false);

  togglePassword(): void {
    this.showPass.update((v) => !v);
  }

  async onLogin(): Promise<void> {
    if (this.loading() || this.googleLoading()) return;

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { email, password } = this.form.getRawValue();
    this.loading.set(true);
    try {
      await this.auth.login(email.trim(), password);
    } catch (error: unknown) {
      this.showError(error);
    } finally {
      this.loading.set(false);
    }
  }

  async onGoogleSignIn(): Promise<void> {
    if (this.loading() || this.googleLoading()) return;

    this.googleLoading.set(true);
    try {
      await this.auth.googleSignIn();
    } catch (error: unknown) {
      this.showError(error);
    } finally {
      this.googleLoading.set(false);
    }
  }

  private showError(error: unknown): void {
    this.snackBar.open(this.getErrorMessage(error), 'Dismiss', { duration: 4500 });
  }

  private getErrorMessage(error: unknown): string {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';

    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/user-not-found':
      case 'auth/wrong-password':
        return 'Invalid email or password';
      case 'auth/too-many-requests':
        return 'Too many attempts. Try again later.';
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
        return 'Google sign-in was cancelled.';
      case 'auth/popup-blocked':
        return 'Popup was blocked by your browser. Please allow popups and try again.';
      case 'auth/unauthorized-domain':
        return `This domain (${window.location.hostname}) is not authorized in Firebase Console.`;
      default:
        return typeof error === 'object' && error !== null && 'message' in error
          ? String((error as { message?: unknown }).message ?? 'An error occurred')
          : 'An error occurred';
    }
  }
}