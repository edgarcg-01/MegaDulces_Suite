import { Injectable, Logger } from '@nestjs/common';
import { PoolClient } from 'pg';

import { llavePedido, TABLAS_KEPLER, type ResultadoEscritura, type Tablas } from './kepler-pedido-checado';
import {
  decidirEmbarcado, permisosEmbarcado, sentenciasEmbarcado, type PedidoAEmbarcar, type PlanEmbarcado,
} from './kepler-pedido-embarcado';
import { KeplerPedidoEstatusBase } from './kepler-pedido-estatus.adapter';

/** Lo que la bandeja manda escribir. */
export interface EmbarcadoAKepler {
  sucursal: string;
  serie: number;
  folio: string;
  /** Renglones que la Suite escribió CHECADO. */
  renglones: number;
  hora: string;
}

/**
 * `[GP.12.5]` — **Pasa a EMBARCADO un `U-D-40` en Kepler, todo o nada** (misma forma que `KeplerPedidoChecadoAdapter`).
 *
 * La regla vive en `kepler-pedido-embarcado.ts`; la conexión y la transacción, en `KeplerPedidoEstatusBase`. La
 * cabecera se lee con `FOR UPDATE NOWAIT`.
 *
 * ⛔ Nunca se prueba contra el Kepler vivo desde una laptop: el ensayo (`kepler-pedido-embarcado.ensayo.spec.ts`) corre
 * las MISMAS sentencias sobre copias temporales y hace ROLLBACK, y sólo con `KEPLER_ENSAYO=1`.
 */
@Injectable()
export class KeplerPedidoEmbarcadoAdapter extends KeplerPedidoEstatusBase {
  protected readonly logger = new Logger(KeplerPedidoEmbarcadoAdapter.name);

  /** El único paso que ESCRIBE. Aparte para que el ensayo corra las mismas sentencias sobre copias. */
  protected async confirmar(c: PoolClient, plan: PlanEmbarcado, tablas: Tablas = TABLAS_KEPLER): Promise<string | null> {
    return this.ejecutar(c, plan.sucursal, 'pasar a EMBARCADO', permisosEmbarcado(), sentenciasEmbarcado(plan, tablas));
  }

  /** Lee el pedido bloqueado. Público para el ensayo, que lo usa contra el Kepler de pruebas. */
  async leer(c: PoolClient, e: EmbarcadoAKepler): Promise<{ pedido: PedidoAEmbarcar | null; coincidencias: number }> {
    const h = await c.query(
      `SELECT upper(btrim(c11::text)) estatus, btrim(c43) estado FROM md.kdm1 WHERE ${llavePedido(1)} FOR UPDATE NOWAIT`,
      [e.sucursal, String(e.serie), e.folio]);
    if (h.rowCount !== 1) return { pedido: null, coincidencias: h.rowCount ?? 0 };
    const r = await c.query(
      `SELECT count(*)::int n,
              count(*) FILTER (WHERE NOT (coalesce(btrim(c53::text), '') ~ '^[0-9]+(\\.[0-9]+)?$'))::int sin_checada
         FROM md.kdm2 WHERE ${llavePedido(1)}`,
      [e.sucursal, String(e.serie), e.folio]);
    return {
      coincidencias: 1,
      pedido: { estatus: h.rows[0].estatus ?? '', estado: h.rows[0].estado ?? '', renglones: r.rows[0].n, sin_checada: r.rows[0].sin_checada },
    };
  }

  escribir(e: EmbarcadoAKepler): Promise<ResultadoEscritura> {
    return this.escribirEstatus({
      sucursal: e.sucursal,
      pedido: `[GP.12.5] ${e.sucursal} UD40${String(e.serie).padStart(2, '0')}-${e.folio}`,
      estatus: 'EMBARCADO',
      leer: (c) => this.leer(c, e),
      decidir: (leido) => decidirEmbarcado({ ...leido, renglones_suite: e.renglones }),
      confirmar: (c, leido) => this.confirmar(c, { sucursal: e.sucursal, serie: e.serie, folio: e.folio, renglones: leido.pedido!.renglones, hora: e.hora }),
    });
  }
}
