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
  KNEX_CONNECTION,
  Permission,
  PermissionsCacheService,
  isPlatformAdminRole,
  CUENTA_LLAVE_MAESTRA,
} from '@megadulces/platform-core';
import { METODO_13_13 } from './trece-mas-trece/metodo';

/** Los estados en que un folio todavía se cuenta. Misma lista que `myCountingFolios`. */
const CONTABLES = ['counting', 'review'];
/**
 * ⭐ `[ICR.R5a]` (D40, Edgar 2026-12-16) **Y un 13+13 en preconteo**: nace `open`, sin corte, y SE CUENTA (la bodega
 * reservada). `myCountingFolios` ya lo listaba desde `[ICR.PB.4]`, pero esta puerta no: quien estaba asignado sin la
 * clave CONTAR veía su folio en la lista y caía en «Sin acceso» al entrar, y el supervisor del folio no podía reabrir
 * un anaquel (`rack/reopen` es sólo de preconteo). Se tapó repartiendo CONTAR persona por persona (51 en prod el
 * 2026-12-16), que es justo lo que `[IC.27]` quería evitar. Misma condición que `myCountingFolios`.
 */
const PRECONTEO = { 'c.status': 'open', 'c.method': METODO_13_13 } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Los papeles que una persona puede tener en el equipo de un folio (CHECK `commercial_inv_assign_role_valid`). */
export type PapelDelFolio = 'counter' | 'recounter' | 'supervisor';
export const PAPELES_DEL_FOLIO_KEY = 'papeles_del_folio';
/**
 * ⭐ `[ICR.13+13.O6.C2]` Qué papel del equipo del folio abre ESTA ruta a quien no trae `CONTAR`. Por omisión,
 * `counter` (lo de siempre). Las acciones de recuento del 13+13 la abren al recontador de fuera y al supervisor
 * del folio: el recontador viene de otra sucursal y no tiene por qué traer la clave; su llave es la asignación,
 * que se apaga sola cuando el folio deja de contarse. ⛔ Abrir la RUTA no es dejar HACER: quién puede tomar
 * qué tarea lo decide el modelo (`trece-mas-trece/modelo.ts`) antes de escribir.
 */
export const PapelesDelFolio = (...papeles: PapelDelFolio[]): MethodDecorator => SetMetadata(PAPELES_DEL_FOLIO_KEY, papeles);

export const ENTREGA_LO_CONTADO_KEY = 'entrega_lo_contado';
/**
 * ⭐ `[ICR.8E.1]` Esta ruta le recibe lo contado a quien YA NO está en el equipo pero sí contó en ese folio. En 8 Esquinas
 * se quitó a dos personas a medio anaquel y 20 capturas suyas no entraron. ⛔ No le devuelve el permiso de contar: la
 * petición sigue marcada `solo_entrega` y el controlador sólo la guarda como pendiente para el supervisor.
 */
export const EntregaLoContado = (): MethodDecorator => SetMetadata(ENTREGA_LO_CONTADO_KEY, true);

/**
 * `[IC.27]` — **Estar asignado al folio ES la llave para contarlo.**
 *
 * ── La decisión (Edgar, 2026-11-24) ──────────────────────────────────────────────────────
 *
 * El equipo de un inventario físico **no sale de un puesto**: se junta gente de otras
 * sucursales y de oficinas, promotoras incluidas. Por eso la lista de «quién cuenta» pasó a
 * ser universal (`assignableUsers`, todos los activos internos). Pero abrir el catálogo sin
 * tocar los gates habría sido una trampa: **medido en prod el 2026-11-24, 96 de las 263
 * personas activas son promotoras (`promotor` 79 + `promotor_ruta` 17) y NINGUNA tiene
 * `COMMERCIAL_INVENTORY_CONTAR`** — asignarlas las habría mandado a un 403.
 *
 * No es hipotético: en junio se asignó a contar a `maria_rocha` y `victor_mata`
 * (`promotor_ruta`, clave en `false`) y no podían abrir el folio al que estaban asignadas.
 *
 * ── Por qué la asignación y no repartir la clave ────────────────────────────────────────
 *
 * Repartir `CONTAR` a los roles de piso la deja prendida para siempre y para ~200 personas,
 * haya conteo o no. La asignación, en cambio, **se apaga sola**: cuando el folio sale de
 * `counting`/`review` la llave deja de existir, sin permisos residuales que alguien tenga
 * que acordarse de retirar.
 *
 * ── El alcance, exacto ───────────────────────────────────────────────────────────────────
 *
 *  · Quien tiene `CONTAR` (o es admin de plataforma) pasa como siempre, a cualquier folio.
 *  · Quien NO la tiene pasa **sólo** si está asignado como `counter` en un folio CONTABLE —
 *    y, en las rutas con `:id`, sólo en **ese** folio. Nunca a un folio ajeno, nunca a uno
 *    cerrado, y nunca al «modo abierto» (folio sin contadores asignados): ese atajo es para
 *    quien ya trae la clave.
 *  · El conteo sigue siendo CIEGO: estas rutas no devuelven el teórico. El teórico vive en
 *    `:id/items`, que es de `SUPERVISAR` y este guard no toca.
 *
 * ⚠️ **Consulta con `KNEX_CONNECTION`** (superusuario, sin RLS) porque los guards corren
 * ANTES del `TenantContextInterceptor`: acá todavía no hay contexto de tenant, así que
 * `tenant_id` va explícito en el WHERE, igual que en `PermissionsCacheService`.
 *
 * ⚠️ `PermissionsCacheService` entra `@Optional()` a propósito: `AbilityModule` es `@Global()`
 * pero se registra DESPUÉS de los módulos de negocio, y este repo ya tiró la API en prod con
 * el CI en verde por una dependencia inyectada que no resolvió (#414). Sin el cache, el guard
 * cae al snapshot del token — el comportamiento de hoy —, nunca a «dejar pasar».
 */
@Injectable()
export class ContarOAsignadoGuard implements CanActivate {
  private readonly logger = new Logger(ContarOAsignadoGuard.name);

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

    // ── 1. ¿Trae la clave? ────────────────────────────────────────────────────────────────
    let permissions: Record<string, boolean> = user.permissions || {};
    let roles: string[] = user.role_name ? [user.role_name] : [];
    if (this.permsCache) {
      permissions = await this.permsCache.getPermissionsForUser(userId, tenantId, user.role_name);
      roles = await this.permsCache.getRolesForUser(userId, tenantId, user.role_name);
      // Mismo contrato que `RolesGuard`: lo que sigue lee permisos FRESCOS del request.
      request.user.permissions = permissions;
      request.user.roles_frescos = roles;
    }
    // ⭐⭐ `[ICR.M27]` En inventarios NO hay god-mode (Edgar, 2026-12-01), sólo `superoot`.
    // Acá el atajo era menos dañino que en `RolesGuard` —esta puerta sólo deja CONTAR— pero se
    // quita igual: si pasa por rol y no por asignación, el folio no sabe quién es su contador, y
    // de esa asignación dependen el reparto de racks y la regla de que la segunda vuelta no
    // caiga en quien hizo la primera. Un superadmin que entra por god-mode rompe el doble conteo
    // sin que nada lo marque.
    if (
      String(user.username ?? '').toLowerCase() === CUENTA_LLAVE_MAESTRA &&
      roles.some((r) => isPlatformAdminRole(r))
    )
      return true;
    if (permissions[Permission.COMMERCIAL_INVENTORY_CONTAR] === true) return true;

    // ── 2. ¿Está asignado? ────────────────────────────────────────────────────────────────
    if (!userId || !tenantId) throw new ForbiddenException('Sesión sin usuario; no se puede contar.');
    const countId = request.params?.id;
    // Un id con forma inválida ni siquiera arma la consulta: mandarlo como uuid revienta en
    // Postgres con un 500 donde corresponde un 403.
    if (countId && !UUID.test(countId))
      throw new ForbiddenException('No estás asignado a este conteo.');
    // ⭐ `[ICR.13+13.O6.C2]` Los papeles los fija la ruta con `@PapelesDelFolio()`. Se leen con `Reflect` y no con
    // `Reflector` para no tocar el constructor de un guard que ya usan 10 rutas (#414: una firma inyectada que no
    // resolvió tiró la API en prod con el CI en verde).
    const handler = typeof context.getHandler === 'function' ? context.getHandler() : undefined;
    const marcados = handler ? (Reflect.getMetadata?.(PAPELES_DEL_FOLIO_KEY, handler) as PapelDelFolio[] | undefined) : undefined;
    const papeles: PapelDelFolio[] = marcados?.length ? marcados : ['counter'];
    const soloContador = papeles.length === 1 && papeles[0] === 'counter';
    const asignacion = (estado: (q: Knex.QueryBuilder) => void) => {
      const query = this.knex('commercial.inventory_count_assignments as a')
        .join('commercial.inventory_counts as c', 'c.id', 'a.count_id')
        .where({
          'a.tenant_id': tenantId,
          'a.user_id': userId,
          ...(soloContador ? { 'a.assignment_role': 'counter' } : {}),
        });
      estado(query);
      if (!soloContador) query.whereIn('a.assignment_role', papeles);
      if (countId) query.andWhere('a.count_id', countId);
      return query.first('a.count_id');
    };
    // `[ICR.R5a]` (D40) Primero lo de siempre; sólo si no hay, el preconteo (una consulta más, y sólo para quien no
    // trae la clave ni está contando un folio ya cortado).
    const asignado =
      (await asignacion((q) => q.whereIn('c.status', CONTABLES))) ?? (await asignacion((q) => q.where(PRECONTEO)));
    if (!asignado && countId && handler && Reflect.getMetadata?.(ENTREGA_LO_CONTADO_KEY, handler) === true && (await this.contoAqui(countId, tenantId, userId))) {
      request.solo_entrega = true;
      return true;
    }
    if (!asignado) {
      this.logger.warn(
        `Bloqueo 403 al contar. Usuario: ${user.username} (rol ${user.role_name}). `
          + `Sin COMMERCIAL_INVENTORY_CONTAR y sin asignación viva (${papeles.join('/')})${countId ? ` en el folio ${countId}` : ''}.`,
      );
      throw new ForbiddenException(
        'No estás asignado a este conteo. Pídele a quien arma el equipo que te agregue como contador.',
      );
    }
    return true;
  }

  /** `[ICR.8E.1]` ¿Tuvo un anaquel en este folio? Es la prueba de que contó aquí mientras estaba en el equipo. */
  private async contoAqui(countId: string, tenantId: string, userId: string): Promise<boolean> {
    const f = await this.knex('commercial.inventory_count_rack_state')
      .where({ count_id: countId, tenant_id: tenantId })
      .whereRaw('?::uuid = ANY(held_by)', [userId])
      .first('id');
    return !!f;
  }
}
