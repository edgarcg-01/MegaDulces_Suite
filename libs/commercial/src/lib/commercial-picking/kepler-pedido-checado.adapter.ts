import { Injectable, Logger } from '@nestjs/common';
import { PoolClient } from 'pg';

import {
  decidirChecado, llavePedido, permisosChecado, sentenciasChecado, TABLAS_KEPLER,
  type PlanChecado, type PedidoEnKepler, type ResultadoEscritura, type Tablas,
} from './kepler-pedido-checado';
import { KeplerPedidoEstatusBase } from './kepler-pedido-estatus.adapter';

/** Lo que la bandeja manda escribir. */
export interface ChecadoAKepler {
  sucursal: string;
  serie: number;
  folio: string;
  /** Renglones que tenía el checado en la Suite. */
  renglones: number;
  hora: string;
}

/**
 * `[GP.12.4]` — **Pasa a CHECADO un `U-D-40` en Kepler, todo o nada** (ADR-117, patrón de `KeplerOcCancelAdapter`).
 *
 * La regla vive en `kepler-pedido-checado.ts`; la conexión y la transacción, en `KeplerPedidoEstatusBase`. Aquí se lee
 * y se escribe en UNA transacción contra el servidor de la sucursal (`KEPLER_PUSH_URL_NN`). La cabecera se lee con
 * `FOR UPDATE NOWAIT`: si alguien tiene el pedido abierto en Kepler, se rechaza al instante (y se reintenta).
 *
 * ⛔ Nunca se prueba contra el Kepler vivo desde una laptop: el ensayo (`kepler-pedido-checado.ensayo.spec.ts`) corre
 * las MISMAS sentencias sobre copias temporales y hace ROLLBACK, y sólo con `KEPLER_ENSAYO=1`.
 */
@Injectable()
export class KeplerPedidoChecadoAdapter extends KeplerPedidoEstatusBase {
  protected readonly logger = new Logger(KeplerPedidoChecadoAdapter.name);

  /** El único paso que ESCRIBE. Aparte para que el ensayo corra las mismas sentencias sobre copias. */
  protected async confirmar(c: PoolClient, plan: PlanChecado, tablas: Tablas = TABLAS_KEPLER): Promise<string | null> {
    return this.ejecutar(c, plan.sucursal, 'pasar a CHECADO', permisosChecado(), sentenciasChecado(plan, tablas));
  }

  /** Lee el pedido bloqueado. Público para el ensayo, que lo usa contra el Kepler de pruebas. */
  async leer(c: PoolClient, e: ChecadoAKepler): Promise<{ pedido: PedidoEnKepler | null; coincidencias: number }> {
    const h = await c.query(
      `SELECT upper(btrim(c11::text)) estatus, btrim(c43) estado FROM md.kdm1 WHERE ${llavePedido(1)} FOR UPDATE NOWAIT`,
      [e.sucursal, String(e.serie), e.folio]);
    if (h.rowCount !== 1) return { pedido: null, coincidencias: h.rowCount ?? 0 };
    const r = await c.query(
      `SELECT count(*)::int n,
              count(*) FILTER (WHERE NOT (coalesce(btrim(c52::text), '') ~ '^[0-9]+(\\.[0-9]+)?$'))::int sin_surtida
         FROM md.kdm2 WHERE ${llavePedido(1)}`,
      [e.sucursal, String(e.serie), e.folio]);
    return {
      coincidencias: 1,
      pedido: { estatus: h.rows[0].estatus ?? '', estado: h.rows[0].estado ?? '', renglones: r.rows[0].n, sin_surtida: r.rows[0].sin_surtida },
    };
  }

  escribir(e: ChecadoAKepler): Promise<ResultadoEscritura> {
    return this.escribirEstatus({
      sucursal: e.sucursal,
      pedido: `[GP.12.4] ${e.sucursal} UD40${String(e.serie).padStart(2, '0')}-${e.folio}`,
      estatus: 'CHECADO',
      leer: (c) => this.leer(c, e),
      decidir: (leido) => decidirChecado({ ...leido, renglones_suite: e.renglones }),
      confirmar: (c, leido) => this.confirmar(c, { sucursal: e.sucursal, serie: e.serie, folio: e.folio, renglones: leido.pedido!.renglones, hora: e.hora }),
    });
  }
}
