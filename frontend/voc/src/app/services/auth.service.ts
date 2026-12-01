import { BaseApiService } from './base-api.service';
import { Injectable, signal, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap, of, catchError, map, shareReplay } from 'rxjs';
import { environment } from '../../environments/environment';

import { NotificationService } from './notification.service';
import { MenuService } from './menu.service';

export interface User {
  id: string;
  name: string;
  email: string;
  role?: string;
  permissions: string[];
  teams?: string[];
  teamId?: number;
}

export interface LoginResponse {
  success: boolean;
  token?: string;
  user?: any;
  message?: string;
  data?: any;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService extends BaseApiService {
  private router = inject(Router);
  private notificationService = inject(NotificationService);
  private menuService = inject(MenuService);
  private apiUrl = `${environment.apiUrl}/auth`;

  currentUser = signal<User | null>(null);
  private tokenVerified = false;
  private verifyInFlight$: Observable<User | null> | null = null;

  constructor() {
    super();
    this.initializeAuth();
  }

  private normalizePermissions(perms: string[]): string[] {
    return perms.map(p => p.toLowerCase());
  }

  private initializeAuth() {
    const token = localStorage.getItem('auth_token');
    const storedUser = localStorage.getItem('user');

    if (storedUser) {
      try {
        const parsedUser = JSON.parse(storedUser);
        this.currentUser.set(parsedUser);
      } catch (e) {
        console.error('Error parsing stored user', e);
      }
    }

    if (token) {
      this.ensureUserLoaded().subscribe();
    }
  }

  ensureUserLoaded(): Observable<User | null> {
    const token = localStorage.getItem('auth_token');
    if (!token) {
      return of(null);
    }

    if (this.tokenVerified && this.currentUser()) {
      return of(this.currentUser());
    }

    if (!this.verifyInFlight$) {
      const storedUser = localStorage.getItem('user');
      this.verifyInFlight$ = this.verifyToken().pipe(
        map((userData) => {
          if (userData) {
            const rawData = userData.data || userData;
            const permissions = rawData.permissions
              ? this.normalizePermissions(rawData.permissions)
              : (userData.permissions ? this.normalizePermissions(userData.permissions) : []);

            let teamId = rawData.teamId;
            let role = rawData.role;
            if (storedUser) {
              try {
                const parsedUser = JSON.parse(storedUser);
                if (teamId == null) teamId = parsedUser.teamId;
                if (!role) role = parsedUser.role;
              } catch (e) { }
            }

            const normalizedUser: User = {
              id: rawData.id,
              name: rawData.name,
              email: rawData.email,
              role: role || 'user',
              permissions: permissions,
              teams: rawData.teams || [],
              teamId: teamId
            };
            this.currentUser.set(normalizedUser);
            localStorage.setItem('user', JSON.stringify(normalizedUser));
            this.tokenVerified = true;
            return normalizedUser;
          }

          this.logout();
          return null;
        }),
        catchError(() => {
          this.logout();
          return of(null);
        }),
        shareReplay(1)
      );
    }

    return this.verifyInFlight$;
  }

  login(credentials: { email: string, password: string }): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${this.apiUrl}/login`, credentials).pipe(
      tap(response => {
        if (response.success) {
          const rawUser = response.user || response.data;

          if (response.token) {
            localStorage.setItem('auth_token', response.token);
          }

          if (rawUser) {
            const permissions = rawUser.permissions ? this.normalizePermissions(rawUser.permissions) : [];
            const userData: User = {
              id: rawUser.id,
              name: rawUser.name,
              email: rawUser.email,
              role: rawUser.role || 'user',
              permissions: permissions,
              teams: rawUser.teams || [],
              teamId: rawUser.teamId
            };

            localStorage.setItem('user', JSON.stringify(userData));
            this.currentUser.set(userData);
            this.tokenVerified = true;
            this.verifyInFlight$ = null;
            this.menuService.clearCache();
          }
        }
      })
    );
  }

  logout(): void {
    try {
      this.notificationService.stopRealtime();
    } catch (e) {
      console.error('Error stopping realtime notifications on logout:', e);
    }
    this.tokenVerified = false;
    this.verifyInFlight$ = null;
    this.menuService.clearCache();
    localStorage.removeItem('auth_token');
    localStorage.removeItem('user');
    this.currentUser.set(null);
    this.router.navigate(['/login']);
  }

  changePassword(currentPassword: string, newPassword: string): Observable<{ success: boolean; message: string }> {
    return this.http.post<{ success: boolean; message: string }>(`${this.apiUrl}/change-password`, {
      currentPassword,
      newPassword
    });
  }

  verifyToken(): Observable<any> {
    return this.http.get(`${this.apiUrl}/verify`).pipe(
      catchError(() => {
        return of(null);
      })
    );
  }

  hasPermission(permission: string): boolean {
    const user = this.currentUser();
    if (!user || !user.permissions) return false;
    const target = permission.toLowerCase().trim();
    return user.permissions.some(p => (p || '').toLowerCase().trim() === target);
  }

  isAdmin(): boolean {
    const user = this.currentUser();
    if (!user) return false;
    const role = (user.role || '').toLowerCase();
    const isTeamAdmin = user.teamId === 7 || (user.teams || []).some(t => ['administración', 'administracion', 'admin'].includes(t.toLowerCase()));
    return role === 'admin' || role === 'administrador' || isTeamAdmin || this.hasPermission('admin') || this.hasPermission('admin_panel') || this.hasPermission('production_admin');
  }

  isCommercial(): boolean {
    const user = this.currentUser();
    if (!user) return false;
    const role = (user.role || '').toLowerCase();
    const isTeamCommercial = user.teamId === 6 || (user.teams || []).some(t => ['comercial', 'commercial'].includes(t.toLowerCase()));
    return role === 'comercial' || role === 'commercial' || isTeamCommercial;
  }

  isCommercialOrAdmin(): boolean {
    return this.isAdmin() || this.isCommercial();
  }

  hasAdminRole(): boolean {
    const user = this.currentUser();
    if (!user) return false;
    const role = (user.role || '').toLowerCase().trim();
    return role === 'admin' || role === 'administrador';
  }

  canAdminForms(): boolean {
    return this.hasAdminRole();
  }
}
