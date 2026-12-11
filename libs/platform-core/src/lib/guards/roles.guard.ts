import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  PERMISSIONS_KEY,
  ANY_PERMISSIONS_KEY,
  SIN_GOD_MODE_KEY,
  CUENTA_LLAVE_MAESTRA,
} from '../decorators/permissions.decorator';
import { PermissionsCacheService } from '../ability/permissions-cache.service';
import { isPlatformAdminRole } from '../ability/platform-admin';

@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger(RolesGuard.name);

  constructor(
    private reflector: Reflector,
    private permsCache: PermissionsCacheService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // ── Metadata primero (seguro como guard GLOBAL) ─────────────────────
    // Si la ruta no declara @RequirePermissions no hay nada que autorizar acá
    // (rutas @Public como login, o rutas solo-auth): devolvemos true SIN tocar
    // `user`. La autenticación ya la garantizó JwtAuthGuard.
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    // OR-group: @RequireAnyPermission(...) — basta con tener UNO. Se resuelve
    // por handler/clase igual que el AND-group; los dos grupos coexisten.
    const anyPermissions = this.reflector.getAllAndOverride<string[]>(
      ANY_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    const hasAnd = !!requiredPermissions && requiredPermissions.length > 0;
    const hasAny = !!anyPermissions && anyPermissions.length > 0;
    if (!hasAnd && !hasAny) {
      return true;
    }

    // WS/otros transportes: este guard es HTTP. Los gateways validan su JWT.
    if (context.getType() !== 'http') return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException('Usuario no autenticado.');
    }

    // ── PERMISOS FRESCOS por request ────────────────────────────────────
    // Fuente de verdad = `role_permissions` en DB (no el snapshot del JWT),
    // cacheada en memoria con TTL 30s + invalidación en update. Así un cambio
    // en /admin/roles aplica al instante sin re-login.
    //
    // `[ID.13]` Los permisos son la UNIÓN de los roles del usuario (perfil base
    // + complementos de `identity.user_roles`), no los de una sola columna. Si
    // el usuario no tiene filas ahí, cae al comportamiento anterior con
    // `role_name` — nunca a cero permisos.
    const permissions = await this.permsCache.getPermissionsForUser(
      user.sub ?? user.id,
      user.tenant_id,
      user.role_name,
    );
    // `[AUTHZ-HARD.2]` God-mode desde los roles FRESCOS de DB, no del token. Antes se decidía con
    // `user.role_name` del JWT: degradar a un superadmin (dejándolo activo) no le quitaba el
    // god-mode hasta que expiraba el token (12h). Ahora si su rol vigente ya no es admin, no pasa.
    const rolesFrescos = await this.permsCache.getRolesForUser(
      user.sub ?? user.id,
      user.tenant_id,
      user.role_name,
    );
    // Adjuntamos al request para que controllers/services downstream consulten
    // `req.user.permissions` fresco (anti-escalation, /me).
    //
    // Ya NO se construye una ability de CASL acá. No aportaba: la decisión de abajo es un lookup
    // por clave exacta sobre este mismo mapa, y el god-mode se resuelve por rol. Lo único que
    // hacía era serializar `rules` al request — una copia paralela del permiso, incompleta por
    // construcción (51 de 164 claves del enum no tienen subject en `ability.factory`) y que ya
    // causó los dos errores opuestos: dejar pasar de más (el colapso a subject que documenta el
    // comentario de abajo) y de menos (`can('manage','catalogs')` con reglas
    // `['read','create','update','delete']` da false → 403 a todo rol no-admin).
    request.user.permissions = permissions;
    // `[EXP.2]` Y los ROLES frescos, por el mismo motivo que los permisos: un servicio que
    // decide QUÉ MOSTRAR dentro de una pantalla ya autorizada necesita saber si el que pide es
    // admin, y **el god-mode se resuelve por rol, no por el mapa** (ADR-054).
    //
    // ⛔ No es teórico: medido en prod el 2026-09-30, `superadmin` —7 personas— **no tiene**
    // `COMMERCIAL_PREVENTION_VER` en su mapa; entra por god-mode. Un bloque gateado contra el
    // mapa a secas se le ocultaría a los siete.
    //
    // Va acá y no inyectando `PermissionsCacheService` en cada servicio: `AbilityModule` es
    // `@Global()` pero se registra en `app.module` DESPUÉS de los módulos de negocio, y este
    // repo ya documenta —con una app que no arrancaba— que con `@Global()` el orden de
    // registro sigue mandando. Acá el servicio ya está resuelto y el dato llega por el request.
    request.user.roles_frescos = rolesFrescos;

    // God-mode de plataforma (admin/superadmin) pasa todo. Ya no depende de un
    // permiso de negocio (ver `ability/platform-admin.ts`). Se evalúa sobre los roles
    // FRESCOS (perfil base + complementos), no sobre el snapshot del token.
    // ⭐⭐ `[ICR.M27]` …salvo donde el controlador marcó `@SinGodMode()`. Edgar, 2026-12-01:
    // «en inventarios no existe god mode, sólo para superoot». En el conteo físico el permiso
    // no abre una pantalla: DEFINE QUÉ VE la persona, y un conteo ciego deja de ser ciego si
    // quien cuenta puede leer el teórico. La única cuenta que conserva el atajo es `superoot`,
    // la llave de emergencia, que nadie usa para contar.
    const sinGodMode = this.reflector.getAllAndOverride<boolean>(
      SIN_GOD_MODE_KEY,
      [context.getHandler(), context.getClass()],
    );
    const esLlaveMaestra = String(user?.username ?? '').toLowerCase() === CUENTA_LLAVE_MAESTRA;
    if (rolesFrescos.some((r) => isPlatformAdminRole(r)) && (!sinGodMode || esLlaveMaestra)) {
      return true;
    }

    // Chequeo por CLAVE EXACTA (no colapso a subject). Antes el guard resolvía
    // Permission → subject y aceptaba `can('read', subject)`, así que cualquier
    // clave del módulo (p.ej. ORDERS_VER) abría TODAS las rutas del módulo
    // (ORDERS_FULFILL/CANCELAR/…). Ahora @RequirePermissions(X) exige que el rol
    // tenga literalmente `X: true`.
    const andOk = !hasAnd || requiredPermissions!.every((perm) => permissions[perm] === true);
    // OR-group: al menos uno presente.
    const anyOk = !hasAny || anyPermissions!.some((perm) => permissions[perm] === true);

    if (!andOk || !anyOk) {
      const missingAnd = hasAnd ? requiredPermissions!.filter((p) => permissions[p] !== true) : [];
      const missingAny = !anyOk ? `uno de [${anyPermissions!.join(', ')}]` : '';
      this.logger.warn(
        // `[OPS.PERM.1]` Con la RUTA: sin ella, un 403 que se repetía cada minuto no decía qué pantalla lo pedía.
        `Bloqueo 403. Usuario: ${user.username} (rol ${user.role_name}). ${request.method ?? '?'} ${String(request.originalUrl ?? request.url ?? '?').split('?')[0]}. Faltan permisos: ${[missingAnd.join(', '), missingAny].filter(Boolean).join(' + ')}`,
      );
      throw new ForbiddenException(
        'No tienes los permisos dinámicos necesarios.',
      );
    }
    return true;
  }
}
