import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SetMetadata } from '@nestjs/common';
import { Knex } from 'knex';
import { KNEX_CONNECTION, CUENTA_LLAVE_MAESTRA } from '@megadulces/platform-core';

/**
 * ⭐⭐ `[ICR.M52]` La llave de la lista BLANCA: esta ruta es trabajo de quien cuenta.
 *
 * Lo que marca no es un permiso: es que la ruta **no revela el teórico ni la varianza**, y
 * por eso quien está contando el folio puede usarla. Ponerla obliga a pensarlo una vez, al
 * escribir la ruta, que es cuando se sabe qué devuelve.
 */
export const CONTADOR_PUEDE_KEY = 'contador_puede';
export const ContadorPuede = (): MethodDecorator & ClassDecorator =>
  SetMetadata(CONTADOR_PUEDE_KEY, true);

/**
 * ⭐⭐ `[ICR.13+13.O6.C3]` (C3-3) La lista blanca del SUPERVISOR de un folio 13+13.
 *
 * En el 13+13 el supervisor del folio hace el tercer conteo, y la regla 6 dice que quien recuenta no vio el primer
 * conteo ni Kepler. Así que, en las rutas DE ESE FOLIO, el supervisor asignado es tan ciego como quien cuenta: sólo
 * entra a las marcadas con esta llave, que no revelan el teórico, las diferencias ni el primer conteo —o, como
 * `trece/teorico`, lo revelan dejando huella—. La marca se pone al escribir la ruta, que es cuando se sabe qué
 * devuelve; una ruta nueva nace cerrada para él.
 */
export const SUPERVISOR_DEL_FOLIO_PUEDE_KEY = 'supervisor_del_folio_puede';
export const SupervisorDelFolioPuede = (): MethodDecorator & ClassDecorator =>
  SetMetadata(SUPERVISOR_DEL_FOLIO_PUEDE_KEY, true);

/** `[ICR.13+13.O6.C3]` El código del 403 para el supervisor de un 13+13: la pantalla lo manda a la suya. */
export const CODIGO_SUPERVISOR_DEL_13_13 = 'SUPERVISOR_CIEGO_DEL_13_13';

/** Un folio en el que todavía se cuenta. Misma lista que `ContarOAsignadoGuard`. */
const CONTABLES = ['counting', 'review'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `[ICR.M28]` El código que la pantalla lee para saber que esto NO es «te falta un permiso»
 * sino «esta pantalla no es la tuya». Se exporta para que el frontend no lo adivine por el
 * texto del mensaje.
 */
export const CODIGO_ERES_CONTADOR = 'ERES_CONTADOR_DE_ESTE_FOLIO';

/**
 * ⭐⭐ `[ICR.M27]` — **Quien CUENTA un folio no puede ver el teórico DE ESE FOLIO.**
 *
 * Edgar, 2026-12-01, mirando el ensayo: *«los superadmin, aunque sean contadores, les aparece
 * toda la información»*.
 *
 * ── Por qué `@SinGodMode()` no alcanzaba ────────────────────────────────────────────────────
 *
 * El primer reflejo fue quitar el god-mode, y hay que quitarlo. Pero medido en prod ese mismo
 * día, **no arregla esto**: el rol `superadmin` tiene `COMMERCIAL_INVENTORY_SUPERVISAR: true`
 * escrito literalmente en `role_permissions`, igual que `supervisor`. Los tres participantes
 * marcados superadmin no pasaban por el atajo — **pasaban por la puerta de adelante**. Quitar el
 * god-mode y declarar el problema resuelto habría sido arreglar lo que no era.
 *
 * ── La regla que sí funciona ────────────────────────────────────────────────────────────────
 *
 * La ceguera de un conteo no es una propiedad del PERMISO, es una propiedad de **lo que esa
 * persona está haciendo en ese folio**. Quien tiene una asignación viva como `counter` en el
 * folio X no puede leer el teórico de X, tenga las llaves que tenga. En otro folio sí: la
 * restricción es por folio, no por persona.
 *
 * Y no es sólo pudor sobre un número. Un conteo ciego vale porque las dos vueltas son
 * **independientes**; si quien cuenta vio el esperado, su número ya no es un testigo, es una
 * copia. El doble conteo pasa a ser teatro y la diferencia que debía aparecer nunca aparece.
 *
 * ⛔ Esto **no** dice que un supervisor no pueda contar: dice que no puede hacer las dos cosas
 * **en el mismo folio a la vez**. Si de verdad tiene que supervisarlo, que se quite de contador
 * —el supervisor puede hacerlo desde el equipo del folio— y entra.
 *
 * ⭐ La única exenta es `superoot`, la llave de emergencia, que no cuenta inventarios.
 *
 * ── ⛔⛔ `[ICR.M52]` Por qué ahora NIEGA POR DEFECTO ──────────────────────────────────────
 *
 * Edgar, 2026-12-01: *«Viviana, que sigue siendo contadora en la fase dos, le sale
 * información de supervisor; estás haciendo pequeños parches y no arreglas las cosas de
 * profundidad»*. Tenía razón, y la causa es de forma, no de caso.
 *
 * Este guard nació puesto **ruta por ruta**: once `@UseGuards(...)` escritos a mano sobre las
 * rutas que alguien recordó. Medido ese día sobre el controlador: de **29 rutas, 11 tenían el
 * guard y 18 no** — entre ellas el equipo del folio (`:id/assignments`), las sesiones, las
 * interrupciones, el estado de la exportación y **las cinco rutas de la cola de anaqueles**.
 * Una lista de prohibiciones escrita a mano **envejece sola**: la ruta que se escriba mañana
 * nace abierta, y nadie se entera hasta que alguien ve lo que no debía.
 *
 * ⭐ Invertido: el guard va en la **clase** y niega todo a quien cuenta el folio; las rutas
 * que son trabajo del contador se marcan con `@ContadorPuede()`. Una ruta nueva nace **ciega
 * por omisión** y hay que pensarla para abrirla, que es el orden correcto.
 *
 * ⭐ Y cubre las rutas **sin folio en la URL** (`/ira`, la lista): si la persona está contando
 * un folio ciego AHORA, tampoco le corresponde el tablero de exactitud. Antes esas ni
 * siquiera podían evaluarse, porque el guard sólo sabía mirar `:id`.
 */
@Injectable()
export class NoContadorDelFolioGuard implements CanActivate {
  private readonly logger = new Logger(NoContadorDelFolioGuard.name);

  constructor(
    private readonly reflector: Reflector,
    @Optional() @Inject(KNEX_CONNECTION) private readonly knex?: Knex,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) return true; // la autenticación la resuelve el guard de antes

    if (String(user.username ?? '').toLowerCase() === CUENTA_LLAVE_MAESTRA) return true;

    // ⭐ `[ICR.M52]` La lista BLANCA: si la ruta está marcada como trabajo de quien cuenta,
    //    pasa. Todo lo demás de estos controladores se le niega mientras cuente el folio.
    const puedeElContador = this.reflector.getAllAndOverride<boolean>(CONTADOR_PUEDE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (puedeElContador) return true;

    const countId = request.params?.id;
    // ⛔ Un id con forma inválida se deja pasar a propósito, para que conteste el 400 de la
    //    ruta y no un 403 que confunde. Pero SIN folio en la URL ya no se deja pasar: se
    //    pregunta si la persona está contando algún folio ciego ahora mismo (`[ICR.M52]`).
    if (countId && !UUID.test(countId)) return true;

    const userId = user.sub ?? user.id;
    const tenantId = user.tenant_id;
    if (!userId || !tenantId || !this.knex) return true;

    const consulta = this.knex('commercial.inventory_count_assignments as a')
      .join('commercial.inventory_counts as c', 'c.id', 'a.count_id')
      .andWhere('a.user_id', userId)
      .andWhere('a.tenant_id', tenantId)
      // ⭐ `[ICR.13+13.O6.C2]` El recontador de fuera también: quien recuenta no vio el primer conteo ni Kepler
      // (regla 6 del 13+13). Su teórico lo pide el supervisor y queda en `book_views`.
      .whereIn('a.assignment_role', ['counter', 'recounter'])
      .whereIn('c.status', CONTABLES)
      // ⛔ Sólo los folios CIEGOS. En uno de una sola vuelta el teórico no es un secreto que
      // proteger, y bloquear ahí sería quitarle una pantalla a alguien sin ganar nada.
      // ⭐ `[ICR.13+13.O6.C2]` El 13+13 es de UNA vuelta (`blind_double_count = false`) y AUN ASÍ es ciego:
      // sin esta segunda condición el guard dejaba pasar a sus contadores. `to_jsonb(c)->>'method'` y no
      // `c.method`: este guard corre en todas las rutas del inventario y no puede tronar si la migración
      // 20261204163437 todavía no está en esa base.
      .andWhereRaw(`(c.blind_double_count OR to_jsonb(c) ->> 'method' = 'trece_mas_trece')`)
      .select('c.folio');
    if (countId) consulta.where('a.count_id', countId);
    const fila = await consulta.first();

    if (!fila) return this.supervisorDel13(context, request, user, countId, userId, tenantId);

    this.logger.warn(
      `[ICR.M52] Bloqueo 403: ${user.username} (rol ${user.role_name}) pidió ` +
        `${request.method} ${request.route?.path ?? request.url}, que no es trabajo de contador, ` +
        `y está asignado como CONTADOR del folio ${fila.folio}. Un conteo ciego deja de serlo.`,
    );
    // ⭐ `[ICR.M28]` Va con `code`, no sólo con texto. La pantalla tiene que distinguir «sos el
    // contador de este folio» de «no tenés la clave»: en el primer caso no corresponde un error
    // rojo sino mandar a la persona a SU pantalla. Y si el frontend tuviera que reconocerlo por
    // el mensaje, cambiar una palabra acá rompería la pantalla sin que nada lo marque.
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: CODIGO_ERES_CONTADOR,
      message:
        'Estás contando este folio, así que no puedes ver el teórico: el conteo es ciego. ' +
        'Si necesitas supervisarlo, quítate del equipo de contadores primero.',
    });
  }

  /**
   * `[ICR.13+13.O6.C3]` (C3-3) El supervisor asignado a un folio 13+13 que todavía se cuenta: en las rutas de ESE
   * folio sólo entra a las marcadas con `@SupervisorDelFolioPuede()`. Sin folio en la URL no se le niega nada: lo que
   * protege la regla 6 es el teórico de su folio, y quitarle las pantallas de otros folios no ganaría nada.
   */
  private async supervisorDel13(
    context: ExecutionContext,
    request: { method?: string; route?: { path?: string }; url?: string },
    user: { username?: string; role_name?: string },
    countId: string | undefined,
    userId: string,
    tenantId: string,
  ): Promise<boolean> {
    if (!countId || !this.knex) return true;
    const puede = this.reflector.getAllAndOverride<boolean>(SUPERVISOR_DEL_FOLIO_PUEDE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (puede) return true;
    const fila = await this.knex('commercial.inventory_count_assignments as a')
      .join('commercial.inventory_counts as c', 'c.id', 'a.count_id')
      .where('a.count_id', countId)
      .andWhere('a.user_id', userId)
      .andWhere('a.tenant_id', tenantId)
      .andWhere('a.assignment_role', 'supervisor')
      .whereIn('c.status', CONTABLES)
      // Por `to_jsonb`, como arriba: este guard no puede tronar si la migración 20261204163437 no está.
      .andWhereRaw(`to_jsonb(c) ->> 'method' = 'trece_mas_trece'`)
      .select('c.folio')
      .first();
    if (!fila) return true;
    this.logger.warn(
      `[ICR.13+13] Bloqueo 403: ${user.username} (rol ${user.role_name}) pidió ` +
        `${request.method} ${request.route?.path ?? request.url}, y es SUPERVISOR del folio 13+13 ${fila.folio}: ` +
        `hace el tercer conteo, así que no ve el teórico ni las diferencias de ese folio (regla 6).`,
    );
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: CODIGO_SUPERVISOR_DEL_13_13,
      message:
        'Supervisas este folio 13+13 y haces su tercer conteo, así que no puedes ver su teórico ni sus diferencias aquí. ' +
        'Tu pantalla es la del 13+13; el teórico de un producto se pide ahí y queda registrado.',
    });
  }
}
