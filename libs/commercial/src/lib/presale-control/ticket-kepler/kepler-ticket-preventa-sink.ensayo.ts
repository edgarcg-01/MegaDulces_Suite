import type { PoolClient } from 'pg';
import type { Env } from '@megadulces/platform-core';

import { KeplerTicketPreventaSinkAdapter, type CajaKepler, type EntregaTicket, type EscrituraTicket } from './kepler-ticket-preventa-sink.adapter';
import { revisarEscrituraTicket, type RevisionTicket } from './kepler-ticket-preventa-sink.revision';

/**
 * `[MCP.40.2.3]` — **El escritor del ticket de la preventa, REAL, con el único paso que escribe cambiado por revisar y
 * deshacer.** Corre todo `escribir()` contra el Kepler vivo —la apertura y los saldos bloqueados, la plantilla, el cliente,
 * las fichas, los dos folios del contador, el plan, los clones y la póliza en tablas temporales— y en `confirmar` revisa lo
 * armado (`revisarEscrituraTicket`) y hace ROLLBACK. Nada queda escrito: ni el ticket ni los contadores.
 *
 * Una sola clase para los tres lugares que ensayan, para no copiarla: el spec (`*.ensayo.spec.ts`), el paquete que corre en
 * `md` (`ops/prod/ensayo-ticket-preventa/`) y la prueba local de los permisos (`database/scripts/mcp40-ensayo-local.js`).
 * No es un provider del módulo: Nest no la ve.
 *
 * ⚠️ Mientras dura (menos de un segundo), la transacción retiene el contador de la caja y la fila de la apertura: si la
 * cajera guarda un ticket justo entonces, Kepler espera a que termine. Se corre a una hora acordada o fuera de la venta.
 */
export interface OpcionesEnsayoTicket {
  /** `KEPLER_PUSH_URL_NN` del servidor. El interruptor de proceso (`KEPLER_TICKET_PREVENTA_ESCRITURA`) se enciende aquí. */
  env: Env;
  /**
   * `abierta-hoy` (por omisión): el candado real, la caja tiene que estar abierta HOY. `ultima`: si no lo está (de noche, ya
   * cortada, o abierta desde otro día), se ensaya contra esa apertura —la abierta, o si no hay, la última cerrada— con la fecha
   * de hoy, y la revisión lo DECLARA en sus avisos: lo único que no se ejerce es ese candado.
   */
  apertura?: 'abierta-hoy' | 'ultima';
}

/**
 * El pedido de la prueba en vivo del 2026-12-05 (anexo TK §3.1b: cliente 10449, ruta 1V001, caja 4 de la 01, ticket `0004012`
 * de $21.64) con una marca que no existe en Kepler. El que usan los ensayos cuando no se les da otro.
 */
export const PEDIDO_PRUEBA_EN_VIVO: EntregaTicket = {
  sucursal: '01', caja: 4, marca: 'PD-2026-99999', vendedor: '1V001', cliente: '10449', descuentoCanasta: 0,
  lineas: [
    { sku: '83400', cantidad: 3, presentacion: 'PZA', factor: 1, importe: 18.63 },
    { sku: '91100', cantidad: 1, presentacion: 'PZA', factor: 1, importe: 3.01 },
  ],
  // Para que la cuenta del tope (sobre `kdm1`, bajo el candado de la apertura) corra contra el `md` real. Alto a propósito:
  // el ensayo mide que la consulta funcione allá, no frena por los tickets que la Suite ya haya escrito ese día.
  tope: 100,
};

export class KeplerTicketPreventaEnsayo extends KeplerTicketPreventaSinkAdapter {
  public revision: RevisionTicket | null = null;
  /** La apertura contra la que se ensayó: si estaba abierta y si era de HOY (si no, el candado de la caja no se ejerció). */
  public aperturaUsada: { apertura: number; abierta: boolean; abiertaEl: string; deHoy: boolean } | null = null;

  constructor(private readonly opciones: OpcionesEnsayoTicket) {
    super();
  }

  protected override get env(): Env {
    return { ...this.opciones.env, KEPLER_TICKET_PREVENTA_ESCRITURA: 'encendida' };
  }

  protected override async aperturaAbierta(c: PoolClient, sucursal: string, caja: number, bloquear: boolean): Promise<CajaKepler | null> {
    const abierta = await super.aperturaAbierta(c, sucursal, caja, bloquear);
    if (abierta) this.aperturaUsada = { apertura: abierta.apertura, abierta: true, abiertaEl: abierta.abiertaEl, deHoy: abierta.abiertaEl === this.hoy };
    if (this.opciones.apertura !== 'ultima' || (abierta && abierta.abiertaEl === this.hoy)) return abierta;
    // `ultima`: la abierta de otro día, o si no hay, la última cerrada; con la fecha de hoy para que el escritor siga.
    if (abierta) return { apertura: abierta.apertura, abiertaEl: this.hoy };
    const r = await c.query(
      `SELECT c3::int AS apertura, to_char(c5::date, 'YYYY-MM-DD') AS abierta_el FROM md.kdpv_folio_caja
        WHERE btrim(c1) = $1 AND btrim(c2::text) = $2 ORDER BY c3 DESC LIMIT 1${bloquear ? ' FOR UPDATE' : ''}`, [sucursal, String(caja)]);
    const f = r.rows[0] as { apertura: number; abierta_el: string } | undefined;
    if (!f) return null;
    this.aperturaUsada = { apertura: Number(f.apertura), abierta: false, abiertaEl: f.abierta_el, deHoy: false };
    return { apertura: Number(f.apertura), abiertaEl: this.hoy };
  }

  protected override async confirmar(c: PoolClient, w: EscrituraTicket): Promise<void> {
    const u = this.aperturaUsada;
    this.revision = await revisarEscrituraTicket(c, w, { aperturaCerrada: u?.abierta === false });
    if (u && !u.deHoy) {
      this.revision.avisos.push(
        `se ensayó contra la apertura ${u.apertura} del ${u.abiertaEl} (${u.abierta ? 'abierta' : 'cerrada'}): el candado «caja abierta hoy» NO se ejerció`);
    }
    await c.query('ROLLBACK');
  }
}
