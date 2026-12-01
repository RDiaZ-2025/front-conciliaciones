import { BaseApiService } from './base-api.service';
import { Injectable } from '@angular/core';
import { Observable, catchError, shareReplay, tap, throwError } from 'rxjs';
import { environment } from '../../environments/environment';

export interface MenuItem {
  id: number;
  label: string;
  icon?: string;
  route?: string;
  parentId?: number;
  displayOrder: number;
  isActive: boolean;
  project: string;
  children?: MenuItem[];
  permissionName?: string;
  permissionId?: number;
}

export interface MenuApiResponse {
  success: boolean;
  data: MenuItem[];
  message?: string;
}

@Injectable({
  providedIn: 'root'
})
export class MenuService extends BaseApiService {
  private baseUrl = `${environment.apiUrl}/menus`;
  private allMenuItemsCache$: Observable<MenuApiResponse> | null = null;

  getAllMenuItems(project?: string): Observable<MenuApiResponse> {
    const url = project ? `${this.baseUrl}?project=${project}` : this.baseUrl;
    return this.http.get<MenuApiResponse>(url);
  }

  getAllMenuItemsCached(): Observable<MenuApiResponse> {
    if (!this.allMenuItemsCache$) {
      this.allMenuItemsCache$ = this.getAllMenuItems().pipe(
        catchError(err => {
          this.allMenuItemsCache$ = null;
          return throwError(() => err);
        }),
        shareReplay(1)
      );
    }
    return this.allMenuItemsCache$;
  }

  clearCache(): void {
    this.allMenuItemsCache$ = null;
  }

  getRequiredPermissionsForUrl(items: MenuItem[], url: string): string[] | null {
    const target = this.normalizeRoute(url);
    if (!target || !items?.length) return null;

    const flatMap = new Map<number, MenuItem>();
    const collectAll = (list: MenuItem[]) => {
      for (const item of list) {
        flatMap.set(item.id, item);
        if (item.children?.length) {
          collectAll(item.children);
        }
      }
    };
    collectAll(items);

    const matchedPermissions = new Set<string>();
    let matched = false;

    const traverse = (list: MenuItem[], ancestorPerms: string[]) => {
      for (const item of list) {
        if (item.isActive === false) continue;

        const chainPerms = [...ancestorPerms];
        if (item.permissionName?.trim()) {
          chainPerms.push(item.permissionName.trim());
        }

        if (item.route && this.normalizeRoute(item.route) === target) {
          matched = true;
          for (const perm of chainPerms) {
            matchedPermissions.add(perm);
          }
          // También revisar ancestros por parentId si la lista llegó plana
          let parentId = item.parentId;
          const visited = new Set<number>([item.id]);
          while (parentId != null && !visited.has(parentId)) {
            visited.add(parentId);
            const parent = flatMap.get(parentId);
            if (!parent) break;
            if (parent.permissionName?.trim()) {
              matchedPermissions.add(parent.permissionName.trim());
            }
            parentId = parent.parentId;
          }
        }

        if (item.children?.length) {
          traverse(item.children, chainPerms);
        }
      }
    };

    traverse(items, []);
    return matched ? [...matchedPermissions] : null;
  }

  private normalizeRoute(route: string): string {
    return (route || '').split(/[?#]/)[0].trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  }

  getMenuItemsByPermissions(permissions: string[], project?: string): Observable<MenuApiResponse> {
    return this.http.post<MenuApiResponse>(`${this.baseUrl}/by-permissions`, { permissions, project });
  }

  createMenuItem(menuItem: Partial<MenuItem>): Observable<{ success: boolean; data: { id: number }; message?: string }> {
    return this.http.post<{ success: boolean; data: { id: number }; message?: string }>(this.baseUrl, menuItem).pipe(
      tap(() => this.clearCache())
    );
  }

  updateMenuItem(id: number, menuItem: Partial<MenuItem>): Observable<{ success: boolean; message?: string }> {
    return this.http.put<{ success: boolean; message?: string }>(`${this.baseUrl}/${id}`, menuItem).pipe(
      tap(() => this.clearCache())
    );
  }

  deleteMenuItem(id: number): Observable<{ success: boolean; message?: string }> {
    return this.http.delete<{ success: boolean; message?: string }>(`${this.baseUrl}/${id}`).pipe(
      tap(() => this.clearCache())
    );
  }
}
