import { Component, inject, signal, ViewEncapsulation } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  FormControl,
  FormGroupDirective,
  NgForm,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { LocalAuthService } from '../../services/local-auth.service';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function trimmedRequiredValidator(control: AbstractControl): ValidationErrors | null {
  const val = String(control.value ?? '').trim();
  return val.length > 0 ? null : { required: true };
}

function trimmedEmailValidator(control: AbstractControl): ValidationErrors | null {
  const val = String(control.value ?? '').trim();
  if (!val) return null;
  return EMAIL_REGEX.test(val) ? null : { email: true };
}

function passwordMatchValidator(group: AbstractControl): ValidationErrors | null {
  const password = group.get('password')?.value;
  const confirmPassword = group.get('confirmPassword')?.value;
  if (!password || !confirmPassword) return null;
  return password === confirmPassword ? null : { mismatch: true };
}

class ConfirmPasswordErrorStateMatcher implements ErrorStateMatcher {
  isErrorState(control: FormControl | null, form: FormGroupDirective | NgForm | null): boolean {
    const isSubmitted = Boolean(form && form.submitted);
    const touchedOrSubmitted = Boolean(control && (control.touched || control.dirty || isSubmitted));
    const hasControlError = Boolean(control && control.invalid);
    const hasMismatch = Boolean(control?.parent?.hasError('mismatch'));
    return touchedOrSubmitted && (hasControlError || hasMismatch);
  }
}

@Component({
  selector: 'app-register',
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
        <div class="bg-grid"></div>
      </div>

      <section class="auth-card glass-card animate-fadeIn" aria-labelledby="register-heading">
        <header class="auth-logo">
          <div class="logo-icon"><mat-icon>shield</mat-icon></div>
          <h1 class="gradient-text">VaultX</h1>
          <p>Create your secure vault</p>
        </header>

        <div class="auth-header">
          <h2 id="register-heading">Create Account</h2>
          <p class="subtitle">Join VaultX and protect your files</p>
        </div>

        <form [formGroup]="form" (ngSubmit)="onRegister()" class="auth-form" novalidate>
          <mat-form-field appearance="outline" class="full-width">
            <mat-label>Full Name</mat-label>
            <input
              matInput
              formControlName="fullName"
              autocomplete="name"
              placeholder="John Doe"
            />
            <mat-icon matPrefix>person</mat-icon>
            @if (form.controls.fullName.hasError('required')) {
              <mat-error>Full name is required</mat-error>
            }
          </mat-form-field>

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
            @if (form.controls.email.hasError('required')) {
              <mat-error>Email is required</mat-error>
            } @else if (form.controls.email.hasError('email')) {
              <mat-error>Invalid email</mat-error>
            }
          </mat-form-field>

          <mat-form-field appearance="outline" class="full-width">
            <mat-label>Password</mat-label>
            <input
              matInput
              [type]="showPass() ? 'text' : 'password'"
              formControlName="password"
              autocomplete="new-password"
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
            @if (form.controls.password.hasError('required')) {
              <mat-error>Password is required</mat-error>
            } @else if (form.controls.password.hasError('minlength')) {
              <mat-error>Password must be at least 6 characters</mat-error>
            }
          </mat-form-field>

          <mat-form-field appearance="outline" class="full-width">
            <mat-label>Confirm Password</mat-label>
            <input
              matInput
              [type]="showPass() ? 'text' : 'password'"
              formControlName="confirmPassword"
              [errorStateMatcher]="confirmErrorMatcher"
              autocomplete="new-password"
            />
            <mat-icon matPrefix>lock_outline</mat-icon>
            @if (form.controls.confirmPassword.hasError('required')) {
              <mat-error>Please confirm your password</mat-error>
            } @else if (form.hasError('mismatch')) {
              <mat-error>Passwords do not match</mat-error>
            }
          </mat-form-field>

          <button
            mat-raised-button
            type="submit"
            class="btn-gradient submit-btn"
            [disabled]="loading()"
          >
            @if (loading()) {
              <mat-spinner diameter="20"></mat-spinner>
            } @else {
              <span class="btn-content">
                <mat-icon>person_add</mat-icon>
                <span>Create Account</span>
              </span>
            }
          </button>
        </form>

        <p class="auth-switch">
          Already have an account?
          <a routerLink="/auth/login">Sign In</a>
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
    .auth-bg { position: fixed; inset: 0; z-index: 0; pointer-events: none; overflow: hidden; }
    .bg-grid {
      position: absolute; inset: 0;
      background-image:
        linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
      background-size: 48px 48px;
      mask-image: radial-gradient(ellipse at center, black 35%, transparent 80%);
      -webkit-mask-image: radial-gradient(ellipse at center, black 35%, transparent 80%);
    }
    .blob {
      position: absolute; border-radius: 50%;
      filter: blur(clamp(60px, 10vw, 100px)); opacity: 0.18;
      animation: blobFloat 14s ease-in-out infinite alternate;
    }
    .blob-1 { width: clamp(220px, 34vw, 380px); height: clamp(220px, 34vw, 380px); background: #8b5cf6; top: -10%; right: -8%; }
    .blob-2 { width: clamp(200px, 30vw, 340px); height: clamp(200px, 30vw, 340px); background: #0ea5e9; bottom: -10%; left: -8%; animation-delay: -6s; }
    @keyframes blobFloat {
      0% { transform: translate(0, 0) scale(1); }
      100% { transform: translate(-20px, 16px) scale(1.05); }
    }
    .auth-card {
      position: relative; z-index: 1; width: 100%; max-width: 440px;
      padding: clamp(24px, 5vw, 40px) clamp(20px, 5vw, 36px);
      border-radius: clamp(18px, 3vw, 24px);
      border: 1px solid rgba(255, 255, 255, 0.1);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.12);
      backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
    }
    .auth-logo { text-align: center; margin-bottom: clamp(16px, 3vw, 22px); }
    .logo-icon {
      width: clamp(52px, 12vw, 64px); height: clamp(52px, 12vw, 64px);
      border-radius: clamp(15px, 3vw, 20px);
      background: linear-gradient(135deg, #6366f1, #8b5cf6);
      display: flex; align-items: center; justify-content: center;
      margin: 0 auto 12px; box-shadow: 0 10px 30px rgba(99, 102, 241, 0.42);
    }
    .logo-icon mat-icon { color: #fff; font-size: clamp(26px, 6vw, 32px); width: clamp(26px, 6vw, 32px); height: clamp(26px, 6vw, 32px); }
    .auth-card h1 { font-size: clamp(24px, 5vw, 30px); font-weight: 800; margin: 0; letter-spacing: -0.02em; }
    .auth-logo p { color: var(--text-secondary); font-size: 13px; margin: 4px 0 0; }
    .auth-header { text-align: center; margin-bottom: clamp(16px, 3vw, 22px); }
    .auth-card h2 { font-size: clamp(18px, 4vw, 21px); font-weight: 700; color: var(--text-primary); margin: 0 0 4px; }
    .subtitle { color: var(--text-secondary); font-size: 14px; margin: 0; }
    .auth-form { display: flex; flex-direction: column; gap: 6px; }
    .full-width { width: 100%; }
    .submit-btn {
      width: 100%; height: 50px; border-radius: 12px !important;
      font-size: 15px; font-weight: 600;
      display: flex; align-items: center; justify-content: center; gap: 8px;
      transition: transform 0.2s ease, box-shadow 0.2s ease;
    }
    .btn-content {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    }
    .submit-btn:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 10px 24px rgba(99, 102, 241, 0.35); }
    .divider {
      display: flex; align-items: center; gap: 12px; margin: 16px 0;
      color: var(--text-muted); font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.06em;
    }
    .divider::before, .divider::after { content: ''; flex: 1; height: 1px; background: var(--border-color); }
    .google-btn {
      width: 100%; height: 48px; background: var(--bg-card);
      border: 1px solid var(--glass-border); border-radius: 12px;
      display: flex; align-items: center; justify-content: center; gap: 10px;
      color: var(--text-primary); font-size: 14px; font-weight: 500; cursor: pointer;
      transition: background-color 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
    }
    .google-btn:hover:not(:disabled) { background: var(--bg-card-hover); border-color: rgba(255, 255, 255, 0.22); transform: translateY(-1px); }
    .google-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .auth-switch { text-align: center; color: var(--text-secondary); font-size: 14px; margin: 18px 0 0; }
    .auth-switch a { color: var(--primary-light); text-decoration: none; font-weight: 500; }
    .auth-switch a:hover { text-decoration: underline; }
    .auth-wrapper .mat-mdc-form-field { --mdc-outlined-text-field-container-shape: 12px; }
    .auth-wrapper .mat-mdc-text-field-wrapper { background: rgba(255, 255, 255, 0.035); }
    @media (max-width: 420px) {
      .auth-wrapper { padding: 12px; }
      .submit-btn, .google-btn { height: 46px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .blob { animation: none; }
      .submit-btn, .google-btn { transition: none; }
    }
  `],
})
export class RegisterComponent {
  private readonly auth = inject(LocalAuthService);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly fb = inject(FormBuilder);

  readonly confirmErrorMatcher = new ConfirmPasswordErrorStateMatcher();

  readonly form = this.fb.nonNullable.group(
    {
      fullName: ['', trimmedRequiredValidator],
      email: ['', [trimmedRequiredValidator, trimmedEmailValidator]],
      password: ['', [Validators.required, Validators.minLength(6)]],
      confirmPassword: ['', Validators.required],
    },
    { validators: passwordMatchValidator },
  );

  readonly loading = signal(false);
  readonly showPass = signal(false);

  togglePassword(): void {
    this.showPass.update((v) => !v);
  }

  async onRegister(): Promise<void> {
    if (this.loading()) return;

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.snackBar.open(this.getValidationMessage(), 'Dismiss', { duration: 4000 });
      return;
    }

    const { fullName, email, password } = this.form.getRawValue();
    this.loading.set(true);
    try {
      await this.auth.register(fullName.trim(), email.trim(), password);
      this.snackBar.open('Account created successfully!', 'OK', { duration: 4000 });
      await this.router.navigate(['/dashboard']);
    } catch (error: unknown) {
      this.showError(error);
    } finally {
      this.loading.set(false);
    }
  }

  private getValidationMessage(): string {
    if (this.form.controls.fullName.invalid) {
      return 'Please enter your full name.';
    }
    if (this.form.controls.email.hasError('required')) {
      return 'Please enter your email address.';
    }
    if (this.form.controls.email.hasError('email')) {
      return 'Please enter a valid email address.';
    }
    if (this.form.controls.password.hasError('required')) {
      return 'Please enter a password.';
    }
    if (this.form.controls.password.hasError('minlength')) {
      return 'Password must be at least 6 characters.';
    }
    if (this.form.controls.confirmPassword.hasError('required')) {
      return 'Please confirm your password.';
    }
    if (this.form.hasError('mismatch')) {
      return 'Passwords do not match.';
    }
    return 'Please complete all required fields.';
  }

  private showError(error: unknown): void {
    const msg =
      typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? 'Registration failed.')
        : 'Registration failed.';
    this.snackBar.open(msg, 'Dismiss', { duration: 4500 });
  }
}