import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/auth.service';
import { AppDataSource } from '../config/typeorm.config';
import { MenuItem } from '../models';
import { JWTPayload } from '../types';
const authService = new AuthService();

const ADMIN_ROLES = ['admin', 'administrador'];
const isAdminRole = (role?: string | null): boolean => ADMIN_ROLES.includes((role || '').toLowerCase().trim());
const normalizeRoute = (route?: string | null): string =>
  (route || '').split(/[?#]/)[0].trim().replace(/^\/+|\/+$/g, '').toLowerCase();

declare global {
  namespace Express {
    interface Request {
      user?: JWTPayload;
    }
  }
}

export const authenticateToken = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers['authorization'];
  let token = authHeader && authHeader.split(' ')[1];

  if (!token && req.query?.token && typeof req.query.token === 'string') {
    token = req.query.token;
  }

  if (!token) {
    res.status(401).json({
      success: false,
      message: 'Token no proporcionado'
    });
    return;
  }

  try {
    const decoded = await authService.verifyToken(token);

    if (!decoded) {
      res.status(401).json({
        success: false,
        message: 'Token inválido o expirado'
      });
      return;
    }

    req.user = decoded;
    next();
  } catch (error) {
    res.status(401).json({
      success: false,
      message: 'Token inválido o expirado'
    });
    return;
  }
};

export const optionalAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (token) {
    try {
      const decoded = await authService.verifyToken(token);
      if (decoded) {
        req.user = decoded;
      }
    } catch (error) {

      console.warn('Token inválido en optionalAuth:', error);
    }
  }

  next();
};

export const requirePermission = (permission: string) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: 'Token de acceso requerido'
        });
        return;
      }

      if (isAdminRole(req.user.role)) {
        next();
        return;
      }

      const userPermissions = await authService.getUserPermissions(req.user.userId);
      const hasPermission = userPermissions.some(p => p.toLowerCase() === permission.toLowerCase());

      if (!hasPermission) {
        res.status(403).json({
          success: false,
          message: `Permiso requerido: ${permission}`
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Error verificando permisos:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  };
};

export const requireAnyPermission = (permissions: string[]) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: 'Token de acceso requerido'
        });
        return;
      }

      if (isAdminRole(req.user.role)) {
        next();
        return;
      }

      const userPermissions = await authService.getUserPermissions(req.user.userId);
      const lowerUserPerms = userPermissions.map(p => p.toLowerCase());
      const hasPermission = permissions.some(p => lowerUserPerms.includes(p.toLowerCase()));

      if (!hasPermission) {
        res.status(403).json({
          success: false,
          message: `Se requiere uno de los siguientes permisos: ${permissions.join(', ')}`
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Error verificando permisos:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  };
};

export const requireRole = (allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: 'Token de acceso requerido'
      });
      return;
    }

    const userRole = (req.user.role || '').toLowerCase().trim();
    const isAllowed = allowedRoles.some(r => r.toLowerCase().trim() === userRole);

    if (!isAllowed) {
      res.status(403).json({
        success: false,
        message: `Acceso denegado: se requiere rol de administrador`
      });
      return;
    }

    next();
  };
};

export const requireAllPermissions = (permissions: string[]) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: 'Token de acceso requerido'
        });
        return;
      }

      if (isAdminRole(req.user.role)) {
        next();
        return;
      }

      const userPermissions = await authService.getUserPermissions(req.user.userId);
      const lowerUserPerms = userPermissions.map(p => p.toLowerCase());
      const hasAllPermissions = permissions.every(p => lowerUserPerms.includes(p.toLowerCase()));

      if (!hasAllPermissions) {
        const missingPermissions = permissions.filter(p => !lowerUserPerms.includes(p.toLowerCase()));
        res.status(403).json({
          success: false,
          message: `Permisos faltantes: ${missingPermissions.join(', ')}`
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Error verificando permisos:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  };
};

export const requireMenuRoutePermission = (routePath: string) => {
  const targetRoute = normalizeRoute(routePath);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: 'Token de acceso requerido'
        });
        return;
      }

      if (isAdminRole(req.user.role)) {
        next();
        return;
      }

      if (!AppDataSource.isInitialized) {
        res.status(503).json({
          success: false,
          message: 'Base de datos no disponible'
        });
        return;
      }

      const menuItems = await AppDataSource.getRepository(MenuItem).find({
        where: { isActive: true },
        relations: ['permission']
      });

      const byId = new Map<number, MenuItem>(menuItems.map(item => [item.id, item]));
      const matchingItems = menuItems.filter(item => normalizeRoute(item.route) === targetRoute);

      const requiredPermissions = new Set<string>();
      for (const item of matchingItems) {
        let current: MenuItem | undefined = item;
        const visited = new Set<number>();
        while (current && !visited.has(current.id)) {
          visited.add(current.id);
          if (current.permission?.name) {
            requiredPermissions.add(current.permission.name.toLowerCase().trim());
          }
          current = current.parentId ? byId.get(current.parentId) : undefined;
        }
      }

      if (requiredPermissions.size > 0) {
        const userPermissions = await authService.getUserPermissions(req.user.userId);
        const userPermSet = new Set(userPermissions.map(p => (p || '').toLowerCase().trim()));
        const hasAllRequired = [...requiredPermissions].every(p => userPermSet.has(p));

        if (!hasAllRequired) {
          res.status(403).json({
            success: false,
            message: 'No tienes permiso para acceder a esta sección.'
          });
          return;
        }
      }

      next();
    } catch (error) {
      console.error('Error verificando permiso de ruta de menú:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  };
};

export const authenticateTokenOrWebhook = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET;
  const providedSecret = (req.headers['x-webhook-secret'] as string) || (req.headers['x-api-key'] as string);

  if (webhookSecret && providedSecret && providedSecret === webhookSecret) {
    return next();
  }

  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    res.status(401).json({
      success: false,
      message: 'Autenticación requerida (Token JWT o cabecera X-Webhook-Secret válida)'
    });
    return;
  }

  if (webhookSecret && token === webhookSecret) {
    return next();
  }

  try {
    const decoded = await authService.verifyToken(token);
    if (!decoded) {
      res.status(401).json({
        success: false,
        message: 'Token inválido o expirado'
      });
      return;
    }

    req.user = decoded;
    next();
  } catch (error) {
    res.status(401).json({
      success: false,
      message: 'Token inválido o expirado'
    });
  }
};
