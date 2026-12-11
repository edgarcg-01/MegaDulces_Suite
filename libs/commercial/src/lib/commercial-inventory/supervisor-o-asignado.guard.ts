import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { Knex } from 'knex';
import {
  CUENTA_LLAVE_MAESTRA,
  KNEX_CONNECTION,
  Permission,
  PermissionsCacheService,
  SIN_GOD_MODE_KEY,
  isPlatformAdminRole,
} from '@megadulces/platform-core';

/**
 * ⭐⭐ `[ICR.13+13.SUP]` — **Ser el supervisor ASIGNADO a un folio ES la llave para operarlo.**
 *
 * ── La decisión (Edgar, 2026-12-08) ──────────────────────────────────────────────────────
 *
 * «Abrir folios» y «estar asignado» son actos distintos, y deben ser interfaces distintas.
 * Quien ABRE y REPARTE un 13+13 usa la clave `ASIGNAR` (la lista de folios). Quien es el
 * SUPERVISOR del folio —hace el tercer conteo a ciegas y firma el acta si es el capitán— llega
 * a su panel **porque está asignado**, no porque traiga la clave global `SUPERVISAR`.
 *
 * Es el mismo patrón que ya probó el contador (`ContarOAsignadoGuard`, `[IC.27]`): el equipo de
 * un inventario no sale de un puesto. El encargado de una tienda (`encargado_tienda`) es el
 * capitán natural de SU inventario, pero su rol trae `ASIGNAR`/`AJUSTAR`/`VER`, **no**
 * `SUPERVISAR`. Medido en prod el 2026-12-08: 4 de 5 líderes del inventario de La Piedad no
 * podían abrir el panel que firma el acta.
 *
 * ── Por qué la asignación y no repartir `SUPERVISAR` ─────────────────────────────────────
 *
 * `SUPERVISAR` es la llave PESADA: abre `/sessions/:id` (el teórico fila por fila), la
 * reconciliación y los indicadores, en CUALQUIER folio. Repartirla a `encargado_tienda` le
 * abriría el teórico de todas las tiendas. El panel del 13+13, en cambio, es **ciego** (no trae
 * cantidades ni teórico): abrirlo por asignación no enseña nada sensible, y la asignación **se
 * apaga sola** cuando el folio deja de estar en vuelo.
 *
 * ── El alcance, exacto ───────────────────────────────────────────────────────────────────
 *
 *  · Quien tiene la clave que la ruta exige (`SUPERVISAR`, o `FIRMAR_ACTA` donde la ruta la
 *    acepta) pasa como siempre, a cualquier folio. También el admin de plataforma por god-mode,
 *    con la misma regla que `RolesGuard` (salvo `@SinGodMode`, y siempre `superoot`).
 *  · Quien NO la tiene pasa **sólo** si está asignado como `supervisor` en ESE folio, y mientras
 *    el folio sigue en vuelo (`counting`/`review`/`ready_to_reconcile`). Nunca a un folio ajeno,
 *    nunca a uno cerrado o reconciliado.
 *  · Abrir la ruta no es dejar ESCRIBIR: firmar, ordenar un recuento completo o leer un teórico
 *    los vuelve a validar el servicio (`firmarActa` exige capitán o `FIRMAR_ACTA`;
 *    `recuento-completo`/`teorico` exigen la asignación de supervisor y que el folio sea
 *    contable). Esta guarda sólo decide quién CRUZA la puerta.
 *
 * ⚠️ Mismas cautelas que `ContarOAsignadoGuard`: consulta con `KNEX_CONNECTION` (sin RLS, el
 * guard corre antes del `TenantContextInterceptor`, con `tenant_id` explícito), `permsCache`
 * `@Optional()` (si no resolvió, cae al snapshot del token — nunca a «dejar pasar»), y la
 * metadata de permisos se lee con `Reflect.getMetadata` (no `Reflector`) para no tocar un
 * constructor del que ya dependió un incidente en prod (#414).
 */

/** Un folio 13+13 sigue «en vuelo» mientras se cuenta o espera reconciliarse. */
const EN_VUELO = ['counting', 'review', 'ready_to_reconcile'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ⭐ `[ICR.13+13.SUP]` Las claves GLOBALES que satisfacen una ruta del panel; basta UNA.
 *
 * ⛔ Es una clave de metadata PROPIA (`claves_del_panel`), **no** `@RequirePermissions`/
 * `@RequireAnyPermission`. Esas se quitaron de estas rutas a propósito: el `RolesGuard` corre como
 * `APP_GUARD` GLOBAL y, si la ruta las declara, él las exige ANTES de que esta guarda pueda mirar
 * la asignación — y bloquearía al supervisor del folio que no trae `SUPERVISAR`. Al no declararlas,
 * `RolesGuard` hace early-return (`!hasAnd && !hasAny`) y deja a ESTA guarda como única autoridad.
 */
export const CLAVES_DEL_PANEL_KEY = 'claves_del_panel';
export const ClavesDelPanel = (...claves: Permission[]): MethodDecorator =>
  SetMetadata(CLAVES_DEL_PANEL_KEY, claves);

@Injectable()
export class SupervisorOAsignadoGuard implements CanActivate {
  private readonly logger = new Logger(SupervisorOAsignadoGuard.name);

  constructor(
    @Inject(KNEX_CONNECTION) private readonly knex: Knex,
    @Optional() private readonly permsCache?: PermissionsCacheService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) throw new ForbiddenException('Usuario no autenticado.');

    const userId = user.sub ?? user.id;
    const tenantId = user.tenant_id;

    // ── Permisos y roles FRESCOS (mismo contrato que RolesGuard) ──────────────────────────
    let permissions: Record<string, boolean> = user.permissions || {};
    let roles: string[] = user.role_name ? [user.role_name] : [];
    if (this.permsCache) {
      permissions = await this.permsCache.getPermissionsForUser(userId, tenantId, user.role_name);
      roles = await this.permsCache.getRolesForUser(userId, tenantId, user.role_name);
      request.user.permissions = permissions;
      request.user.roles_frescos = roles;
    }

    const handler = typeof context.getHandler === 'function' ? context.getHandler() : undefined;
    const clazz = typeof context.getClass === 'function' ? context.getClass() : undefined;
    // Las claves que abren la ruta (`@ClavesDelPanel`) y `@SinGodMode` se leen en handler o clase,
    // igual que `RolesGuard` (`getAllAndOverride([handler, class])`). `Reflect` y no `Reflector`
    // para no tocar un constructor del que ya dependió un incidente en prod (#414).
    const claves = ((handler ? Reflect.getMetadata?.(CLAVES_DEL_PANEL_KEY, handler) : undefined)
      ?? (clazz ? Reflect.getMetadata?.(CLAVES_DEL_PANEL_KEY, clazz) : undefined)) as string[] | undefined;
    const sinGodMode = (((handler ? Reflect.getMetadata?.(SIN_GOD_MODE_KEY, handler) : undefined)
      ?? (clazz ? Reflect.getMetadata?.(SIN_GOD_MODE_KEY, clazz) : undefined)) === true);

    // ── 1. god-mode de plataforma, igual que RolesGuard ───────────────────────────────────
    const esLlaveMaestra = String(user.username ?? '').toLowerCase() === CUENTA_LLAVE_MAESTRA;
    if (roles.some((r) => isPlatformAdminRole(r)) && (!sinGodMode || esLlaveMaestra)) return true;

    // ── 2. ¿Trae ALGUNA de las claves que la ruta acepta? (SUPERVISAR, o FIRMAR_ACTA) ──────
    if (claves && claves.length > 0 && claves.some((p) => permissions[p] === true)) return true;

    // ── 3. ¿Es el supervisor asignado a ESTE folio, todavía en vuelo? ─────────────────────
    const countId = request.params?.id;
    if (countId && !UUID.test(countId)) throw new ForbiddenException('No estás asignado a este folio.');
    if (userId && tenantId && countId && this.knex) {
      const asignado = await this.knex('commercial.inventory_count_assignments as a')
        .join('commercial.inventory_counts as c', 'c.id', 'a.count_id')
        .where({
          'a.tenant_id': tenantId,
          'a.user_id': userId,
          'a.count_id': countId,
          'a.assignment_role': 'supervisor',
        })
        .whereIn('c.status', EN_VUELO)
        .first('a.count_id');
      if (asignado) return true;
    }

    this.logger.warn(
      `Bloqueo 403 en el panel del 13+13. Usuario: ${user.username} (rol ${user.role_name}). `
        + `Sin la clave de la ruta y sin asignación de supervisor${countId ? ` en el folio ${countId}` : ''}.`,
    );
    throw new ForbiddenException(
      'No supervisas este folio. Pídele a quien arma el equipo que te asigne como supervisor.',
    );
  }
}
