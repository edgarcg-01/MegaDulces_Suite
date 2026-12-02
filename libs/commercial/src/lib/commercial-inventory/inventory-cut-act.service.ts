import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantKnexService } from '@megadulces/platform-core';
import type { ActaDeCorteDelFolio } from '@megadulces/contracts';
import { leerActaDeCorte } from './acta-de-corte';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lo que se lee del folio para armar el acta. Las horas vienen como TEXTO desde SQL. */
interface FolioDelActa {
  id: string;
  folio: string;
  type: string;
  warehouse_code: string;
  warehouse_name: string | null;
  kepler_code: string | null;
  cut_at_iso: string | null;
  started_at_iso: string | null;
  /** `YYYY-MM-DD HH:MM` en America/Mexico_City (la hora en que Kepler guarda la captura). */
  corte_local: string | null;
  corte_origen: 'corte' | 'apertura';
  captain_user_id: string | null;
  captain_name: string | null;
}

/**
 * ⭐ `[ICR.Z0.4]` — **El acta de corte de un folio TOTAL** (etapa 3 del plan de cuadre a cero).
 *
 * Toma la hora de corte que el folio guardó al abrirse (`inventory_counts.cut_at`, la misma
 * transacción que congeló la foto del teórico) y lee el acta con el primitivo `leerActaDeCorte`,
 * el MISMO que usa `database/scripts/icr/acta-de-corte.js` (ADR-056).
 *
 * ── La hora, y por qué al minuto ────────────────────────────────────────────────────────────
 * Kepler guarda la captura al MINUTO y en hora local (`kdm1.c68 + c69`). El corte se lleva a
 * `America/Mexico_City` y se trunca al minuto: un documento capturado en ese mismo minuto cuenta
 * como «después» y el acta lo marca (`en_el_minuto_del_corte`), igual que el script.
 *
 * ── Folios anteriores a esta pieza ──────────────────────────────────────────────────────────
 * Un folio `full` abierto antes del 2026-12-02 no tiene `cut_at`: su foto se congeló al abrir,
 * así que se usa `started_at` y se DECLARA (`corte_origen: 'apertura'`). No se inventa un corte.
 *
 * ⛔ Un folio cíclico NO tiene acta (principio 4 del §14.1: el cuadre a cero y su corte son sólo de
 * folios totales): 409 con el motivo.
 */
@Injectable()
export class InventoryCutActService {
  constructor(private readonly tk: TenantKnexService) {}

  async getCutAct(countId: string): Promise<ActaDeCorteDelFolio> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      // El acta lee documentos: se acota el tiempo para que una vista lenta no tome la conexión.
      await trx.raw(`SET LOCAL statement_timeout = '30s'`);
      const r = (await trx.raw(
        `SELECT c.id, c.folio, c.type,
                w.code AS warehouse_code, w.name AS warehouse_name, w.kepler_code,
                to_char(c.cut_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')     AS cut_at_iso,
                to_char(c.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS started_at_iso,
                to_char(COALESCE(c.cut_at, c.started_at) AT TIME ZONE 'America/Mexico_City',
                        'YYYY-MM-DD HH24:MI')                                           AS corte_local,
                CASE WHEN c.cut_at IS NOT NULL THEN 'corte' ELSE 'apertura' END          AS corte_origen,
                c.captain_user_id,
                COALESCE(NULLIF(u.nombre, ''), u.username)                               AS captain_name
           FROM commercial.inventory_counts c
           JOIN commercial.warehouses w ON w.id = c.warehouse_id
           LEFT JOIN identity.users u ON u.id = c.captain_user_id
          WHERE c.id = ?`,
        [countId],
      )) as { rows: FolioDelActa[] };
      const f = r.rows[0];
      if (!f) throw new NotFoundException('Folio no encontrado');
      if (f.type !== 'full')
        throw new ConflictException(
          'El acta de corte es del inventario TOTAL: un conteo cíclico no congela la tienda ni tiene hora de corte.',
        );
      if (!f.kepler_code)
        throw new ConflictException(
          `El almacén ${f.warehouse_code} no tiene clave de Kepler: no hay documentos con qué armar el acta.`,
        );
      if (!f.corte_local || !(f.cut_at_iso || f.started_at_iso))
        throw new ConflictException('El folio no tiene hora de corte ni de apertura: no se puede armar el acta.');

      const acta = await leerActaDeCorte(trx, { kepler_code: f.kepler_code, corte: f.corte_local });
      return {
        ...acta,
        count_id: f.id,
        folio: f.folio,
        warehouse_code: f.warehouse_code,
        warehouse_name: f.warehouse_name,
        cut_at: (f.cut_at_iso ?? f.started_at_iso) as string,
        corte_origen: f.corte_origen,
        captain_user_id: f.captain_user_id,
        captain_name: f.captain_name,
      };
    });
  }
}
