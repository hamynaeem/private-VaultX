import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { LocalAuthService } from '../services/local-auth.service';

export const authGuard: CanActivateFn = async () => {
  const auth = inject(LocalAuthService);
  const router = inject(Router);

  if (auth.loading()) {
    await auth.restoreSession();
  }

  if (auth.isAuthenticated()) {
    return true;
  }

  return router.createUrlTree(['/auth/login']);
};

export const guestGuard: CanActivateFn = async () => {
  const auth = inject(LocalAuthService);
  const router = inject(Router);

  if (auth.loading()) {
    await auth.restoreSession();
  }

  if (!auth.isAuthenticated()) {
    return true;
  }

  return router.createUrlTree(['/dashboard']);
};
