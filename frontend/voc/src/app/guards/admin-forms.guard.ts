import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const adminFormsGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  return authService.ensureUserLoaded().pipe(
    map((user) => {
      if (user && authService.canAdminForms()) {
        return true;
      }
      return router.createUrlTree(['/requests-beta']);
    })
  );
};
