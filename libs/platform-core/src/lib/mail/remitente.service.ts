import { Injectable, Logger } from '@nestjs/common';
import { TenantKnexService } from '../database/tenant-knex.service';
import { nombreVisible, remitenteDe, type BuzonRemitente, type Remitente } from './remitente';

/**
 * `[OBS.0.3]` — **Quién firma un correo de la Suite y a dónde contesta el que lo recibe.**
 *
 * Lee `identity.outbound_mailboxes` y la cruza con el área y la sucursal de quien provoca el aviso. La
 * REGLA de precedencia vive aparte, en `remitente.ts`, sin base ni Nest: acá sólo está el acceso a datos.
 *
 * ⭐ Vive en `platform-core` (ADR-056) porque lo necesitan Mesa de Servicio, las invitaciones de Citas y
 * las alarmas de Salud BD. Que cada frente resolviera «de quién sale esto» por su cuenta es la forma
 * conocida de terminar con tres reglas distintas y ninguna documentada.
 *
 * ⚠️ **Nunca lanza.** Un aviso que no sabe de qué buzón sale igual tiene que salir: si la consulta falla,
 * se registra y se devuelve `null`, que el llamador traduce en «el remitente general». Lo contrario sería
 * que un problema de catálogo apague el canal entero, y ese canal ya estuvo dos meses mudo.
 */
@Injectable()
export class RemitenteService {
  private readonly logger = new Logger('RemitenteService');

  constructor(private readonly tk: TenantKnexService) {}

  /**
   * El buzón que le toca a `userId`, o `null` si no tiene ninguno — que es el caso de la mayoría de la
   * gente (medido el 2026-12-03: unas 153 de 279 personas no tienen buzón porque la empresa no se lo dio).
   */
  async paraUsuario(
    userId: string,
    tenantId?: string,
    /**
     * ⭐ La transacción de quien llama, cuando la hay. Importa: los avisos de Mesa de Servicio se
     * entregan DENTRO de una transacción, y abrir otra conexión desde ahí para leer dos tablas chicas
     * es pedir una conexión del pool mientras se sostiene otra — el camino corto a quedarse sin pool
     * bajo carga.
     */
    trxDeQuienLlama?: import('knex').Knex.Transaction
  ): Promise<Remitente | null> {
    if (!String(userId || '').trim()) return null;
    try {
      const cb = async (trx: import('knex').Knex.Transaction) => {
        const u = await trx('identity.users')
          .select('id', 'department_code', 'warehouse_code')
          .where('id', userId)
          .first();
        if (!u) return null;
        // Se traen sólo las filas que pueden aplicarle a ESTA persona: tres como máximo, no la tabla.
        const buzones: BuzonRemitente[] = await trx('identity.outbound_mailboxes')
          .select('scope', 'scope_key', 'email', 'display_name')
          .where('activo', true)
          .andWhere((q) => {
            q.where((w) => w.where('scope', 'user').andWhere('scope_key', String(u.id)));
            if (u.department_code) {
              q.orWhere((w) => w.where('scope', 'department').andWhere('scope_key', u.department_code));
            }
            if (u.warehouse_code) {
              q.orWhere((w) => w.where('scope', 'warehouse').andWhere('scope_key', u.warehouse_code));
            }
          });
        return remitenteDe(
          { id: String(u.id), department_code: u.department_code, warehouse_code: u.warehouse_code },
          buzones
        );
      };
      if (trxDeQuienLlama) return await cb(trxDeQuienLlama);
      return tenantId ? await this.tk.run(tenantId, cb) : await this.tk.run(cb);
    } catch (e) {
      // Se declara y se sigue: el aviso sale con el remitente general.
      this.logger.warn(`no pude resolver el buzón de ${userId}: ${(e as Error).message}`);
      return null;
    }
  }

  /** Lo que el enviador necesita: el nombre que se ve y a dónde contesta quien recibe. */
  async cabecerasPara(
    userId: string,
    general: string,
    tenantId?: string,
    trxDeQuienLlama?: import('knex').Knex.Transaction
  ): Promise<{ fromName: string; replyTo?: string }> {
    const r = await this.paraUsuario(userId, tenantId, trxDeQuienLlama);
    const fromName = nombreVisible(r, general);
    return r ? { fromName, replyTo: r.email } : { fromName };
  }
}
