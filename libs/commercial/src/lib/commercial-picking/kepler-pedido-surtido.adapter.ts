import { Injectable, Logger } from '@nestjs/common';
import { PoolClient } from 'pg';

import { llavePedido, TABLAS_KEPLER, type ResultadoEscritura, type Tablas } from './kepler-pedido-checado';
import {
  decidirSurtido, permisosSurtido, sentenciasSurtido,
  type ClaveSurtida, type ModoSurtido, type PedidoSurtidoEnKepler, type PlanSurtido, type RenglonSurtidoEnKepler,
} from './kepler-pedido-surtido';
import { KeplerPedidoEstatusBase } from './kepler-pedido-estatus.adapter';

/** Lo que la bandeja manda escribir. */
export interface SurtidoAKepler {
  sucursal: string;
  serie: number;
  folio: string;
  modo: ModoSurtido;
  /** Lo surtido por clave, en unidad base (congelado al arrancar y repartido al cerrar). */
  esperado: ClaveSurtida[];
  hora: string;
}

/**
 * `[GP.12.1]` `[GP.12.2]` — **Pasa a SURTIDO un `U-D-40` en Kepler, todo o nada** (ADR-117, mismo esqueleto que
 * `KeplerPedidoChecadoAdapter`). La regla vive en `kepler-pedido-surtido.ts`; la conexión y la transacción, en
 * `KeplerPedidoEstatusBase`. La cabecera se lee con `FOR UPDATE NOWAIT` y los renglones dentro de la misma transacción.
 *
 * ⛔ Nunca se prueba contra el Kepler vivo desde una laptop: el ensayo corre las MISMAS sentencias sobre copias
 * temporales y hace ROLLBACK (patrón de `kepler-pedido-checado.ensayo.spec.ts`), sólo con `KEPLER_ENSAYO=1`.
 */
@Injectable()
export class KeplerPedidoSurtidoAdapter extends KeplerPedidoEstatusBase {
  protected readonly logger = new Logger(KeplerPedidoSurtidoAdapter.name);

  /** El único paso que ESCRIBE. Aparte para que un ensayo corra las mismas sentencias sobre copias. */
  protected async confirmar(c: PoolClient, plan: PlanSurtido, modo: ModoSurtido, tablas: Tablas = TABLAS_KEPLER): Promise<string | null> {
    return this.ejecutar(c, plan.sucursal, modo === 'completo' ? 'pasar a SURTIDO' : 'pasar a SURTIDO con diferencias',
      permisosSurtido(modo), sentenciasSurtido(plan, tablas));
  }

  /** Lee el pedido bloqueado. Todo como texto: los tipos reales de Kepler no se suponen. */
  async leer(c: PoolClient, e: Pick<SurtidoAKepler, 'sucursal' | 'serie' | 'folio'>): Promise<{ pedido: PedidoSurtidoEnKepler | null; coincidencias: number }> {
    const llave = [e.sucursal, String(e.serie), e.folio];
    const h = await c.query(
      `SELECT upper(btrim(c11::text)) estatus, btrim(c43) estado, btrim(c13::text) c13, btrim(c14::text) c14,
              btrim(c15::text) c15, btrim(c16::text) c16, btrim(c19::text) c19, btrim(c42::text) c42
         FROM md.kdm1 WHERE ${llavePedido(1)} FOR UPDATE NOWAIT`, llave);
    if (h.rowCount !== 1) return { pedido: null, coincidencias: h.rowCount ?? 0 };
    const r = await c.query(
      `SELECT btrim(c7::text) renglon, btrim(c8::text) sku, btrim(c9::text) c9, btrim(c12::text) c12, btrim(c13::text) c13,
              btrim(c17::text) c17, btrim(c18::text) c18, btrim(c56::text) c56, btrim(c58::text) c58
         FROM md.kdm2 WHERE ${llavePedido(1)}`, llave);
    const x = h.rows[0];
    return {
      coincidencias: 1,
      pedido: {
        estatus: x.estatus ?? '', estado: x.estado ?? '',
        c13: x.c13, c14: x.c14, c15: x.c15, c16: x.c16, c19: x.c19, c42: x.c42,
        renglones: r.rows as RenglonSurtidoEnKepler[],
      },
    };
  }

  escribir(e: SurtidoAKepler): Promise<ResultadoEscritura> {
    let plan: PlanSurtido | null = null;
    return this.escribirEstatus({
      sucursal: e.sucursal,
      pedido: `[GP.12.1] ${e.sucursal} UD40${String(e.serie).padStart(2, '0')}-${e.folio}`,
      estatus: e.modo === 'completo' ? 'SURTIDO' : 'SURTIDO (con diferencias)',
      leer: (c) => this.leer(c, e),
      decidir: (leido) => {
        const d = decidirSurtido({ ...leido, modo: e.modo, esperado: e.esperado });
        if (!d.ok) return d;
        plan = { sucursal: e.sucursal, serie: e.serie, folio: e.folio, hora: e.hora, cambios: d.plan };
        return { ok: true };
      },
      confirmar: (c) => this.confirmar(c, plan!, e.modo),
    });
  }
}
