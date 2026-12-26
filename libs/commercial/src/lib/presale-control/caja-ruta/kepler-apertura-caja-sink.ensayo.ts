import type { PoolClient } from 'pg';
import type { Env } from '@megadulces/platform-core';

import { KeplerAperturaCajaSinkAdapter } from './kepler-apertura-caja-sink.adapter';

/**
 * `[MCP.71]` — **El que abre la caja, REAL, con el COMMIT cambiado por ROLLBACK.** Corre todo `abrir()` contra el Kepler vivo
 * —el candado, el último turno bloqueado, el INSERT con sus llaves y permisos, el recuento— y deshace. Guarda el renglón tal
 * como Kepler lo aceptó, con lo que la base puso por defecto. Se corre con la caja CERRADA: abierta, contesta `ya_estaba`.
 */
export class KeplerAperturaCajaEnsayo extends KeplerAperturaCajaSinkAdapter {
  /** El renglón completo que se habría quedado. */
  renglon: Record<string, unknown> | null = null;

  constructor(private readonly deEnsayo: Env) { super(); }

  protected override get env(): Env { return { ...this.deEnsayo, KEPLER_APERTURA_CAJA_ESCRITURA: 'encendida' }; }

  protected override async confirmar(c: PoolClient): Promise<void> {
    // Lo insertado en ESTA transacción.
    this.renglon = (await c.query(
      `SELECT * FROM md.kdpv_folio_caja WHERE xmin::text = (txid_current() % 4294967296)::text AND c4::numeric = 1`)).rows[0] ?? null;
    await c.query('ROLLBACK');
  }
}
