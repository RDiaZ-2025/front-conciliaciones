import { inject } from '@angular/core';
import { Router, type CanActivateChildFn } from '@angular/router';
import { catchError, map, of, switchMap } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { MenuService } from '../services/menu.service';

export const routePermissionGuard: CanActivateChildFn = (childRoute, state) => {
  const authService = inject(AuthService);
  const menuService = inject(MenuService);
  const router = inject(Router);

  const normalizedUrl = (state.url || '')
    .split(/[?#]/)[0]
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();

  if (!normalizedUrl || normalizedUrl === 'home') {
    return true;
  }

  const staticRequiredPermissions: string[] = childRoute.data?.['requiredPermissions'] || [];

  return authService.ensureUserLoaded().pipe(
    switchMap((user) => {
      if (!user) {
        return of(router.createUrlTree(['/login']));
      }

      if (staticRequiredPermissions.length > 0 && !authService.hasAdminRole()) {
        const hasStaticPerms = staticRequiredPermissions.every(p => authService.hasPermission(p));
        if (!hasStaticPerms) {
          return of(router.createUrlTree(['/home']));
        }
      }

      return menuService.getAllMenuItemsCached().pipe(
        map((response) => {
          const items = response?.success ? response.data : [];
          const requiredMenuPerms = menuService.getRequiredPermissionsForUrl(items, normalizedUrl);

          if (requiredMenuPerms && requiredMenuPerms.length > 0) {
            const hasAllMenuPerms = requiredMenuPerms.every(p => authService.hasPermission(p));
            if (!hasAllMenuPerms) {
              return router.createUrlTree(['/home']);
            }
          }

          return true;
        }),
        catchError(() => {
          return of(authService.hasAdminRole() ? true : router.createUrlTree(['/home']));
        })
      );
    })
  );
};
