import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { Knex } from 'knex';
import { KNEX_CONNECTION, CUENTA_LLAVE_MAESTRA } from '@megadulces/platform-core';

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
 */
@Injectable()
export class NoContadorDelFolioGuard implements CanActivate {
  private readonly logger = new Logger(NoContadorDelFolioGuard.name);

  constructor(@Optional() @Inject(KNEX_CONNECTION) private readonly knex?: Knex) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) return true; // la autenticación la resuelve el guard de antes

    if (String(user.username ?? '').toLowerCase() === CUENTA_LLAVE_MAESTRA) return true;

    const countId = request.params?.id;
    // Sin folio en la ruta no hay nada que proteger acá; y un id con forma inválida se deja
    // pasar a propósito, para que conteste el 400 de la ruta y no un 403 que confunde.
    if (!countId || !UUID.test(countId)) return true;

    const userId = user.sub ?? user.id;
    const tenantId = user.tenant_id;
    if (!userId || !tenantId || !this.knex) return true;

    const fila = await this.knex('commercial.inventory_count_assignments as a')
      .join('commercial.inventory_counts as c', 'c.id', 'a.count_id')
      .where('a.count_id', countId)
      .andWhere('a.user_id', userId)
      .andWhere('a.tenant_id', tenantId)
      .andWhere('a.assignment_role', 'counter')
      .whereIn('c.status', CONTABLES)
      // ⛔ Sólo los folios CIEGOS. En uno de una sola vuelta el teórico no es un secreto que
      // proteger, y bloquear ahí sería quitarle una pantalla a alguien sin ganar nada.
      .andWhere('c.blind_double_count', true)
      .select('c.folio')
      .first();

    if (!fila) return true;

    this.logger.warn(
      `[ICR.M27] Bloqueo 403: ${user.username} (rol ${user.role_name}) pidió el teórico del folio ` +
        `${fila.folio}, donde está asignado como CONTADOR. Un conteo ciego deja de serlo.`,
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
}
