import { ConflictException, Injectable } from '@nestjs/common';
import { TenantKnexService } from '@megadulces/platform-core';
import type { IdentityProgress } from '@megadulces/contracts';
import { resumirAvance, sinMedir, type FilaMeta, type FilaResolucion } from './identity-progress';

/** La ventana de `is_active` en la vista. Se publica para que la pantalla diga de qué universo habla. */
const DIAS_ACTIVO = 90;

/**
 * `[ALC.10.4.1]` **El avance del catálogo de clientes contra su meta.** Sólo lee, y todo sale de una
 * vista derivada: la regla de qué cuenta como resuelto vive ahí (D-g), no en este archivo.
 */
@Injectable()
export class IdentityProgressService {
  constructor(private readonly tk: TenantKnexService) {}

  async progress(): Promise<IdentityProgress> {
    return this.tk.run(async (trx) => {
      const { rows: filas } = (await trx.raw(
        `/* alc10:avance */
         SELECT kepler_code, key_group, name, resolution, pending_reason, divergent_labels, group_codes
           FROM commercial.v_customer_identity_resolution
          WHERE is_active
          ORDER BY kepler_code`,
      )) as { rows: FilaResolucion[] };
      if (sinMedir(filas)) throw new ConflictException('No se pudieron leer las decisiones sobre clientes repetidos. Vuelve a entrar.');

      const { rows: metas } = (await trx.raw(
        `/* alc10:metas */
         SELECT key_group, target_pct, due_date::text AS due_date, owner_area
           FROM commercial.customer_identity_goals
          WHERE tenant_id = public.current_tenant_id() AND valid_to IS NULL`,
      )) as { rows: FilaMeta[] };

      // En su propio punto de retorno: si la edad del dato no se puede leer, el avance sale igual y la edad dice «sin dato».
      const sync: { last_push_at: string | Date | null } | undefined = await trx.transaction((t) => t.raw(
        `/* alc10:maestro-al-dia */ SELECT max(last_push_at) AS last_push_at FROM kepler_ods.sync_state WHERE table_name ILIKE 'kdud'`,
      )).then((r) => r.rows[0], () => undefined);

      return {
        ...resumirAvance(filas, metas),
        window_days: DIAS_ACTIVO,
        kepler_as_of: sync?.last_push_at ? new Date(sync.last_push_at).toISOString() : null,
      };
    });
  }
}
