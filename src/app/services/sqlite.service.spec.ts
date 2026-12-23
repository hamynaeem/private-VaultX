import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { vi } from 'vitest';
import { SqliteService } from './sqlite.service';
import { LocalAuthService } from './local-auth.service';
import { routes } from '../app.routes';
import { App } from '../app';

describe('SqliteService & Auth -> Dashboard flow', () => {
  let sqlite: SqliteService;
  let auth: LocalAuthService;
  let router: Router;

  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, String(v)),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
    });
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideNoopAnimations()],
    });
    sqlite = TestBed.inject(SqliteService);
    auth = TestBed.inject(LocalAuthService);
    router = TestBed.inject(Router);
  });

  it('initializes SQLite WASM and executes schema queries', async () => {
    await sqlite.init();
    expect(sqlite.ready()).toBe(true);

    const rows = await sqlite.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    );
    const tableNames = rows.map((r) => r.name);
    expect(tableNames).toContain('users');
    expect(tableNames).toContain('folders');
    expect(tableNames).toContain('files');
    expect(tableNames).toContain('app_settings');
  });

  it('registers, logs in, and navigates to /dashboard without transaction or effect-loop errors', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const syncSpy = vi.spyOn(sqlite, 'syncUserState');

    const createdUser = await auth.register('Alice Tester', 'alice@gmail.com', 'Secret123!');
    expect(createdUser.email).toBe('alice@gmail.com');
    expect(auth.isAuthenticated()).toBe(true);

    const navigatedAfterRegister = await router.navigate(['/dashboard']);
    expect(navigatedAfterRegister).toBe(true);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(router.url).toBe('/dashboard');
    const callsAfterMount = syncSpy.mock.calls.length;
    // Ensure ShellComponent effect does NOT re-trigger infinitely
    await new Promise((r) => setTimeout(r, 50));
    fixture.detectChanges();
    expect(syncSpy.mock.calls.length).toBe(callsAfterMount);

    await auth.logout();
    expect(auth.isAuthenticated()).toBe(false);
    expect(router.url).toBe('/auth/login');

    const loggedInUser = await auth.login('alice@gmail.com', 'Secret123!');
    expect(loggedInUser.uid).toBe(createdUser.uid);

    const navigatedAfterLogin = await router.navigate(['/dashboard']);
    expect(navigatedAfterLogin).toBe(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(router.url).toBe('/dashboard');
  });

  it('creates an account and navigates to /dashboard when the user clicks Create Account on /auth/register', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    await router.navigate(['/auth/register']);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const fullNameInput = host.querySelector('input[formControlName="fullName"]') as HTMLInputElement;
    const emailInput = host.querySelector('input[formControlName="email"]') as HTMLInputElement;
    const passwordInput = host.querySelector('input[formControlName="password"]') as HTMLInputElement;
    const confirmInput = host.querySelector('input[formControlName="confirmPassword"]') as HTMLInputElement;
    const submitBtn = host.querySelector('button[type="submit"]') as HTMLButtonElement;

    expect(fullNameInput).toBeTruthy();
    expect(submitBtn).toBeTruthy();

    const setInput = (el: HTMLInputElement, value: string) => {
      el.value = value;
      el.dispatchEvent(new Event('input'));
      el.dispatchEvent(new Event('blur'));
    };

    setInput(fullNameInput, 'Bob Builder');
    setInput(emailInput, 'bob@example.com');
    setInput(passwordInput, 'vaultpass1');
    setInput(confirmInput, 'vaultpass1');
    fixture.detectChanges();

    submitBtn.click();
    await vi.waitFor(() => {
      expect(auth.isAuthenticated()).toBe(true);
      expect(router.url).toBe('/dashboard');
    }, { timeout: 4000 });

    expect(auth.currentUser()?.email).toBe('bob@example.com');
    expect(auth.currentUser()?.fullName).toBe('Bob Builder');
  });
});
