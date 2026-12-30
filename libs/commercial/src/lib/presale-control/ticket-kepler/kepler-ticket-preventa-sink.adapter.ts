import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import {
  CAPTURISTA_SUITE, clonarFila, cuentaVentasDelGrupo, escribirFacturaNoFiscal, prepararFacturaNoFiscal, reservarFolioKepler,
  urlDeServidor, type CatalogoUD12, type Env, type PlanFacturaNoFiscal,
} from '@megadulces/platform-core';

import { claveFicha } from '../../commercial-quotes/kepler-pedido-tlmk';
import { factorPresentacionFicha, type FilaFichaKepler } from '../../commercial-replenishment/ficha-kepler';
import { armarTicket, motivoDelCosto, type CapturaTicket, type ClienteTicket, type FichaTicket, type LineaPedidoTicket, type PlanTicket } from './ticket-kepler.armador';
import { facturaDelTicket } from './ticket-kepler.factura';
import { delMismoTotal, motivosDeTicketsAMano, type TicketAMano } from './ticket-kepler.compuerta';

/**
 * `[MCP.40.2.1]` — **Escribe en Kepler el ticket de caja (`U-D-10`) del pedido de preventa revisado, y su factura no
 * fiscal (`UD1201`), en UNA transacción.** Anexo TK §3 y §6 (C2), D1/D5–D15; ADR-132. Modelo: los escritores de
 * ADR-092/113/129 — se CLONA un ticket que Kepler ya aceptó (el último vivo de la misma caja y de una ruta) y se pisan
 * sólo las columnas que decidió el armador.
 *
 * Las escrituras, todas en una transacción en el servidor de la sucursal (la huella de la prueba en vivo, §3.1b):
 *   `sqliov` (folio del ticket y de la factura) · `kdm1`/`kdm2` del ticket · `kdij` × renglón · `kdue` (cartera) ·
 *   `kdil.c9`/`c7` y `kdik.c6`/`c9` × renglón (Kepler no tiene disparadores) · `kdpv_folio_caja.c49` (la venta de la
 *   apertura) · la factura: `kdm1`, `kdm2`, el ticket a `F`, la póliza `kdc2AAMM` y `kdc126` (`escribirFacturaNoFiscal`).
 *
 * Lo vivo se lee de KEPLER, nunca del ODS: la apertura (bloqueada), la marca, la plantilla, el cliente, la ficha y el
 * saldo de cada producto (bloqueado). ⭐ **Idempotente por la marca:** `kdm1.c24` = el folio `PD-`; si Kepler ya tiene
 * un ticket vivo con esa marca, no se escribe otro (`ya_estaba`) y quien llama lo liga.
 *
 * ── Candados, todos abiertos para escribir ─────────────────────────────────────────────────
 *   1. `KEPLER_TICKET_PREVENTA_ESCRITURA=encendida` (apagado por default) · 2. `KEPLER_PUSH_URL_NN` · 3. el renglón
 *   `ticket_preventa` de `commercial.kepler_push_switch` y su tope (los revisa el servicio, en la compuerta; el tope se
 *   vuelve a contar aquí, en Kepler y bajo el candado de la apertura) · 4. la clave de permiso, sin god-mode
 *   (`@SinGodMode`) · 5. los `GRANT` en el servidor (`ops/prod/kepler-grants/mcp40_ticket_preventa.sql`).
 */

export interface EntregaTicket {
  sucursal: string;
  /** La caja de la ruta en Kepler (`kdm1.c5`): la 4 en la 01. */
  caja: number;
  /** El folio del pedido (`PD-…`): la marca en `kdm1.c24`. */
  marca: string;
  /** El vendedor de la ruta en Kepler (`1V001`). */
  vendedor: string;
  /** La clave del cliente en Kepler en esa sucursal. */
  cliente: string;
  lineas: LineaPedidoTicket[];
  descuentoCanasta: number;
  /**
   * Cuántos tickets de la preventa puede escribir la Suite HOY en esta caja (el tope del interruptor; null o ausente = sin
   * tope). Se cuenta en Kepler, bajo el candado de la apertura: ahí se forman dos clics de pedidos distintos, y lo que cuenta
   * es lo que Kepler tiene escrito, no las ligas de la Suite (una liga que falla después del COMMIT no reabre el tope).
   */
  tope?: number | null;
  /**
   * `[TK.UI.1]` Buscar, bajo el candado de la apertura, tickets del cliente tecleados a mano en la caja desde `desde`
   * (`YYYY-MM-DD`, la captura del pedido). `ignorar`: los que ya están ligados a OTRO pedido en la Suite. Si queda alguno,
   * no se escribe. Ausente = no se busca (el ensayo).
   */
  aMano?: {
    desde: string; ignorar: string[];
    /** `[MCP.89]` Las claves de los OTROS registros del cliente: ahí sólo frena un ticket por el mismo total. */
    otrosRegistros?: string[];
  };
  /** `[MCP.74]` Con qué pagó el cliente. Ausente = efectivo (el ensayo y las pruebas de antes); el servicio siempre lo manda. */
  medio?: CapturaTicket['medio'];
}

export interface KeplerTicketEscrito {
  sucursal: string;
  caja: number;
  /** Folio del ticket, con sus ceros, y su folio digital (`01UD1004-0004013`). */
  ticket: string;
  folioDigital: string;
  factura: string;
  total: number;
  /** `[MCP.88]` Los impuestos que se escribieron en el ticket (`kdm1.c14`/`c15`), para el papel del cliente. */
  iva?: number;
  ieps?: number;
  tablaPoliza: string;
  poliza: number;
}

export type ResultadoTicketKepler =
  | { estado: 'escrito'; kepler: KeplerTicketEscrito }
  | { estado: 'ya_estaba'; folioDigital: string }
  | { estado: 'apagado'; motivo: string }
  | { estado: 'rechazado'; motivos: string[]; reintentable: boolean };

/**
 * Lo que el paso que ESCRIBE recibe, ya armado en tablas temporales (`_th`, `_tl`, `_tk`, `_tu` y `_h`, `_l`, `_p`). Los
 * nombres los lee `revisarEscrituraTicket` (la revisión del ensayo en `md`): no se cambian.
 */
export interface EscrituraTicket {
  sucursal: string;
  caja: number;
  apertura: number;
  folio: string;
  plan: PlanTicket;
  factura: { folio: string; poliza: number; plan: PlanFacturaNoFiscal };
}

/** La apertura abierta de la caja, leída de Kepler (sólo lectura). */
export interface CajaKepler { apertura: number; abiertaEl: string }

/** El interruptor de proceso: apagado salvo que diga exactamente `encendida`. */
export function escrituraDeTicketEncendida(env: Env): boolean {
  return (env['KEPLER_TICKET_PREVENTA_ESCRITURA'] ?? '').trim() === 'encendida';
}

const FOLIO = /^\d{7}$/;
const VENDEDOR_RUTA_SQL = '^[0-9]+V[0-9]{3}$';
const rechazo = (motivos: string | string[], reintentable = false): ResultadoTicketKepler =>
  ({ estado: 'rechazado', motivos: Array.isArray(motivos) ? motivos : [motivos], reintentable });

/**
 * `[MCP.70]` D-70.1: qué se contesta cuando falla el paso que guarda. Si la conexión se cortó al mandar el `COMMIT`, Kepler pudo
 * haberlo guardado igual: decir «no se cobró» invita a cobrar otra vez. Se vuelve a preguntar por la marca del pedido, con otra
 * conexión: si está, se contesta `ya_estaba` (el servicio la liga); si no está, el rechazo de siempre; si no se pudo preguntar,
 * se dice que no se sabe. Volver a tocar «Cobrar» es seguro en los tres casos: `escribir` busca la marca antes de escribir.
 */
export async function resultadoDeUnFalloAlGuardar(
  motivo: string, preguntarMarca: () => Promise<string | null>,
): Promise<ResultadoTicketKepler> {
  let ya: string | null;
  try {
    ya = await preguntarMarca();
  } catch {
    return rechazo(`No se sabe si quedó cobrado: Kepler dejó de contestar al guardar (${motivo}). Vuelve a tocar «Cobrar en Kepler»: si el ticket ya está escrito, se liga y no se escribe otro`, true);
  }
  if (ya) return { estado: 'ya_estaba', folioDigital: ya };
  return rechazo(motivo, /lock|timeout|could not serialize|deadlock|duplicate key|tomó la póliza|ya no está abierta|connection|ECONN/i.test(motivo));
}
/**
 * `[MCP.64.1]` D-64.6: donde el ticket a mano se busca SÓLO en la caja de la ruta. La 01 ya cobra en vivo y no cambia con este
 * ajuste; pasarla a todas las cajas pide antes medir la consulta en su Kepler.
 */
const SUCURSAL_SOLO_SU_CAJA = '01';
const sinCatalogoDeGrupos = (sucursal: string): string =>
  `La Suite no puede leer en Kepler (${sucursal}) a qué cuenta de ventas va el cliente: falta un permiso. Avisa a Sistemas`;
const num = (v: unknown): number => Number(String(v ?? '').replace(/[^0-9.-]/g, '') || 0);

/** El costo promedio del saldo (`kdik k`), el de la vista previa y el del escritor. NULL sólo con existencia CERO (`[MCP.40.4.2]`). */
const PROMEDIO_SQL = 'CASE WHEN (k.c4 + k.c5 - k.c6) <> 0 THEN (k.c7 + k.c8 - k.c9)::numeric / (k.c4 + k.c5 - k.c6) END';

/** La llave de un ticket de la caja en `md.kdm1`/`md.kdm2`: `$1` sucursal, `$2` caja, `$3` folio. */
const TICKET = `c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND c5 = $2::numeric AND c6 = $3`;

@Injectable()
export class KeplerTicketPreventaSinkAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(KeplerTicketPreventaSinkAdapter.name);
  private readonly pools = new Map<string, Pool>();

  /** Las variables de entorno, en un método y no en el constructor (el caso de #414). El ensayo lo reemplaza. */
  protected get env(): Env { return process.env; }
  /** `YYYY-MM-DD` en México: la fecha del ticket. */
  protected get hoy(): string { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()); }
  /** `HH:MM` en México: la hora de captura (`c62`, `c69`). */
  protected get hora(): string {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  }

  private poolDe(url: string): Pool {
    let p = this.pools.get(url);
    if (!p) {
      p = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 8000, statement_timeout: 30000 });
      this.pools.set(url, p);
    }
    return p;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.pools.values()].map((p) => p.end().catch(() => undefined)));
  }

  /** ¿Están los candados de proceso abiertos para esa sucursal (1 y 2)? Para que la pantalla lo diga sin intentar escribir. */
  configuracion(sucursal: string): { encendida: boolean; motivos: string[] } {
    const motivos: string[] = [];
    if (!escrituraDeTicketEncendida(this.env)) motivos.push('KEPLER_TICKET_PREVENTA_ESCRITURA no está «encendida»');
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) motivos.push(srv.motivo);
    return { encendida: !motivos.length, motivos };
  }

  /** Para la compuerta (sólo lectura): la apertura abierta de la caja y el ticket vivo con la marca. `null` = no se pudo preguntar. */
  async estadoParaCobrar(
    sucursal: string, caja: number, marca: string, aMano?: {
      cliente: string; desde: string;
      /** `[MCP.89]` */
      otrosRegistros?: { claves: readonly string[]; total: number };
    },
  ): Promise<{ caja: CajaKepler | null; marcaEnKepler: string | null; ticketsAMano?: TicketAMano[]; motivoCuenta?: string | null } | null> {
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) return null;
    try {
      const c = await this.poolDe(srv.valor).connect();
      try {
        return {
          caja: await this.aperturaAbierta(c, sucursal, caja, false),
          marcaEnKepler: await this.ticketConMarca(c, sucursal, caja, marca),
          ...(aMano ? {
            ticketsAMano: [
              ...await this.ticketsAMano(c, sucursal, caja, aMano.cliente, aMano.desde),
              ...await this.ticketsEnOtrosRegistros(c, sucursal, caja, aMano.otrosRegistros?.claves ?? [], aMano.otrosRegistros?.total ?? 0, aMano.desde),
            ],
            motivoCuenta: await this.motivoSinCuenta(c, sucursal, aMano.cliente),
          } : {}),
        };
      } finally {
        c.release();
      }
    } catch (err) {
      this.logger.error(`No se pudo preguntar a Kepler ${sucursal} por la caja ${caja}: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * `[MCP.68]` Para la vista previa (sólo lectura): los productos cuyo costo en Kepler haría rechazar el ticket entero, con su
   * porqué. Es un adelanto de lo que `escribir` revisa bajo candado. Lanza si Kepler no contesta: quien llama decide.
   */
  async productosSinCosto(sucursal: string, skus: readonly string[]): Promise<{ sku: string; motivo: string }[]> {
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) throw new Error(srv.motivo);
    const c = await this.poolDe(srv.valor).connect();
    try {
      return await this.sinCosto(c, sucursal, skus);
    } finally {
      c.release();
    }
  }

  /**
   * `[MCP.90]` Para los renglones que llegaron sin unidad (sólo lectura): la unidad base de cada producto en su ficha de Kepler
   * (`kdii.c11`), la MISMA que toma `fichaDeKepler` cuando el pedido no trae presentación. En mayúsculas. Lanza si Kepler no
   * contesta: quien llama decide.
   */
  async unidadesBase(sucursal: string, skus: readonly string[]): Promise<Map<string, string>> {
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) throw new Error(srv.motivo);
    const c = await this.poolDe(srv.valor).connect();
    try {
      return await this.leerUnidadesBase(c, skus);
    } finally {
      c.release();
    }
  }

  /** La consulta de `unidadesBase`. `protected` para la prueba. */
  protected async leerUnidadesBase(c: PoolClient, skus: readonly string[]): Promise<Map<string, string>> {
    const r = await c.query(
      `SELECT btrim(c1) AS sku, upper(btrim(coalesce(c11, ''))) AS base FROM md.kdii WHERE btrim(c1) = ANY($1::text[])`,
      [[...new Set(skus)]]);
    return new Map((r.rows as { sku: string; base: string }[]).map((f) => [f.sku, f.base]));
  }

  /** La consulta de `productosSinCosto`. Un producto sin saldo no sale aquí: ése lo nombra `escribir`. `protected` para la prueba. */
  protected async sinCosto(c: PoolClient, sucursal: string, skus: readonly string[]): Promise<{ sku: string; motivo: string }[]> {
    const r = await c.query(
      `SELECT btrim(k.c2) AS sku, ${PROMEDIO_SQL} AS promedio, k.c16 AS ultima FROM md.kdik k WHERE k.c1 = $1 AND btrim(k.c2) = ANY($2::text[])`,
      [sucursal, [...new Set(skus)]]);
    return (r.rows as { sku: string; promedio: unknown; ultima: unknown }[]).flatMap((f) => {
      const motivo = motivoDelCosto(f.sku, f.promedio == null ? null : Number(f.promedio), f.ultima == null ? null : Number(f.ultima));
      return motivo ? [{ sku: f.sku, motivo }] : [];
    });
  }

  /**
   * La apertura ABIERTA de la caja (`c4 = 1`), la más reciente. `protected` para el ensayo en `md`, que fuera del horario de
   * la ruta (la caja ya cortada) ensaya contra la última apertura y lo declara (`[MCP.40.2.3]`).
   */
  protected async aperturaAbierta(c: PoolClient, sucursal: string, caja: number, bloquear: boolean): Promise<CajaKepler | null> {
    const r = await c.query(
      `SELECT c3::int AS apertura, to_char(c5::date, 'YYYY-MM-DD') AS abierta_el FROM md.kdpv_folio_caja
        WHERE btrim(c1) = $1 AND btrim(c2::text) = $2 AND c4::numeric = 1
        ORDER BY c3 DESC LIMIT 1${bloquear ? ' FOR UPDATE' : ''}`, [sucursal, String(caja)]);
    const f = r.rows[0] as { apertura: number; abierta_el: string } | undefined;
    return f ? { apertura: Number(f.apertura), abiertaEl: f.abierta_el } : null;
  }

  /** `[MCP.70]` La marca, preguntada con una conexión nueva: la del intento que falló puede estar muerta. */
  protected async marcaConOtraConexion(url: string, e: EntregaTicket): Promise<string | null> {
    const c = await this.poolDe(url).connect();
    try {
      return await this.ticketConMarca(c, e.sucursal, e.caja, e.marca);
    } finally {
      c.release();
    }
  }

  private async ticketConMarca(c: PoolClient, sucursal: string, caja: number, marca: string): Promise<string | null> {
    const r = await c.query(
      `SELECT btrim(c6) AS folio FROM md.kdm1
        WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND c5 = $2::numeric AND btrim(c24) = $3
          AND coalesce(btrim(c43), '') <> 'C' ORDER BY c6 DESC LIMIT 1`, [sucursal, String(caja), marca]);
    const f = r.rows[0] as { folio: string } | undefined;
    return f ? `${sucursal}UD10${String(caja).padStart(2, '0')}-${f.folio}` : null;
  }

  /**
   * `[TK.UI.1]` Los tickets vivos del cliente en la caja desde `desde` que NO escribió la Suite (sin la marca `PD-` en
   * `c24`, que en los 754 tickets medidos tecleados en Kepler está vacía). `protected` para la prueba contra Postgres.
   *
   * `[MCP.64.1]` D-64.6 (Edgar, 2026-12-16, vía el dev): también en las OTRAS cajas de la sucursal, pero ahí sólo los que llevan
   * vendedor de ruta (`c12`). En la 05, 2 de 92 tickets de la ruta se teclearon en otra caja; sin ese filtro, una compra de
   * mostrador del mismo cliente frenaría su pedido.
   */
  protected async ticketsAMano(c: PoolClient, sucursal: string, caja: number, cliente: string, desde: string): Promise<TicketAMano[]> {
    const todas = sucursal !== SUCURSAL_SOLO_SU_CAJA;
    const r = await c.query(
      `SELECT btrim(c6) AS folio, c5::int AS caja, to_char(c9::date, 'YYYY-MM-DD') AS fecha, c16 AS total FROM md.kdm1
        WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric
          AND ${todas ? '(c5 = $2::numeric OR btrim(c12) ~ $5)' : 'c5 = $2::numeric'} AND btrim(c10) = $3
          AND c9::date >= $4::date AND coalesce(btrim(c24), '') NOT LIKE 'PD-%' AND coalesce(btrim(c43), '') <> 'C'
        ORDER BY c9::date DESC, c6 DESC LIMIT 10`, [sucursal, String(caja), cliente, desde, ...(todas ? [VENDEDOR_RUTA_SQL] : [])]);
    return (r.rows as { folio: string; caja: number; fecha: string; total: unknown }[]).map((f) => ({
      folioDigital: `${sucursal}UD10${String(f.caja).padStart(2, '0')}-${f.folio}`, fecha: f.fecha, total: num(f.total),
      ...(Number(f.caja) === caja ? {} : { otraCaja: Number(f.caja) }),
    }));
  }

  /** `[MCP.89]` Los tickets a mano en los OTROS registros del mismo cliente, sólo los que valen lo mismo que el pedido. */
  protected async ticketsEnOtrosRegistros(
    c: PoolClient, sucursal: string, caja: number, claves: readonly string[], total: number, desde: string,
  ): Promise<TicketAMano[]> {
    const r: TicketAMano[] = [];
    for (const clave of claves) r.push(...delMismoTotal(await this.ticketsAMano(c, sucursal, caja, clave, desde), total, clave));
    return r;
  }

  /**
   * Los tickets que la Suite ya escribió hoy en la caja: capturista `SUITE` y marca `PD-` (Kepler no escribe ninguna de las
   * dos). Los cancelados también cuentan: el tope es de escrituras (el canario), no de ventas vivas.
   */
  private async escritosHoyPorLaSuite(c: PoolClient, sucursal: string, caja: number, hoy: string): Promise<number> {
    const r = await c.query(
      `SELECT count(*)::int AS n FROM md.kdm1
        WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND c5 = $2::numeric AND c9::date = $3::date
          AND btrim(c67) = $4 AND btrim(c24) LIKE 'PD-%'`, [sucursal, String(caja), hoy, CAPTURISTA_SUITE]);
    return Number((r.rows[0] as { n: number }).n);
  }

  /**
   * El único paso que ESCRIBE en el ERP. Aparte para que el ensayo corra todo lo anterior contra el Kepler real y termine en
   * ROLLBACK aquí.
   */
  protected async confirmar(c: PoolClient, w: EscrituraTicket): Promise<void> {
    await c.query('INSERT INTO md.kdm1 SELECT * FROM _th');
    await c.query('INSERT INTO md.kdm2 SELECT * FROM _tl');
    await c.query('INSERT INTO md.kdij SELECT * FROM _tk');
    await c.query('INSERT INTO md.kdue SELECT * FROM _tu');
    // El saldo: Kepler no tiene disparadores; la salida se suma a mano (las reglas del escritor de inventario, ICR.K8).
    for (const s of w.plan.saldos) {
      const l = await c.query(`UPDATE md.kdil SET c9 = c9 + $3, c7 = $4 WHERE c1 = $1 AND btrim(c3) = $2`, [w.sucursal, s.sku, s.cantidad, s.fecha]);
      const k = await c.query(`UPDATE md.kdik SET c6 = c6 + $3, c9 = c9 + $4 WHERE c1 = $1 AND btrim(c2) = $2`, [w.sucursal, s.sku, s.cantidad, s.importe]);
      if (l.rowCount !== 1 || k.rowCount !== 1) throw new Error(`Saldo de ${s.sku}: kdil tocó ${l.rowCount} y kdik ${k.rowCount} filas; se esperaba 1 y 1`);
    }
    // La venta de la apertura, sólo si sigue abierta.
    const a = await c.query(
      `UPDATE md.kdpv_folio_caja SET c49 = c49 + $4
        WHERE btrim(c1) = $1 AND btrim(c2::text) = $2 AND c3::int = $3 AND c4::numeric = 1`,
      [w.sucursal, String(w.caja), w.apertura, w.plan.apertura.suma]);
    if (a.rowCount !== 1) throw new Error(`La apertura ${w.apertura} de la caja ${w.caja} ya no está abierta`);
    await escribirFacturaNoFiscal(c, { sucursal: w.sucursal, caja: w.caja, ticket: w.folio, folio: w.factura.folio, poliza: w.factura.poliza, plan: w.factura.plan });
    await c.query('COMMIT');
  }

  async escribir(e: EntregaTicket): Promise<ResultadoTicketKepler> {
    if (!escrituraDeTicketEncendida(this.env)) {
      return { estado: 'apagado', motivo: 'La escritura de tickets de la preventa a Kepler está apagada (KEPLER_TICKET_PREVENTA_ESCRITURA)' };
    }
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };
    if (!Number.isInteger(e.caja) || e.caja < 1) return rechazo(`Caja inválida: ${e.caja}`);
    const hoy = this.hoy;
    const hora = this.hora;

    let c: PoolClient;
    // [MCP.70] D-70.1: desde aquí, un fallo puede haber dejado el ticket guardado en Kepler.
    let guardando = false;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      return rechazo(`No se pudo conectar a Kepler (${e.sucursal}): ${(err as Error).message}`, true);
    }
    try {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout = '3s'");

      // ── La caja abierta HOY (bloqueada: su venta acumulada se suma al final) y la marca ─────
      const caja = await this.aperturaAbierta(c, e.sucursal, e.caja, true);
      if (!caja) return await this.deshacer(c, rechazo(`La caja ${e.caja} no está abierta en Kepler (${e.sucursal})`));
      if (caja.abiertaEl !== hoy) return await this.deshacer(c, rechazo(`La caja ${e.caja} tiene abierta la apertura ${caja.apertura} del ${caja.abiertaEl}`));
      const ya = await this.ticketConMarca(c, e.sucursal, e.caja, e.marca);
      if (ya) {
        await c.query('ROLLBACK');
        return { estado: 'ya_estaba', folioDigital: ya };
      }
      // ── [TK.UI.1] Un ticket del cliente tecleado a mano, bajo el mismo candado: el que entró mientras se armaba la vista previa ─────
      if (e.aMano) {
        const ignorar = new Set(e.aMano.ignorar);
        const total = Math.round(e.lineas.reduce((s, l) => s + Math.round(l.importe * 100), 0)) / 100;
        const otros = [
          ...await this.ticketsAMano(c, e.sucursal, e.caja, e.cliente, e.aMano.desde),
          ...await this.ticketsEnOtrosRegistros(c, e.sucursal, e.caja, e.aMano.otrosRegistros ?? [], total, e.aMano.desde),
        ].filter((x) => !ignorar.has(x.folioDigital));
        const m = motivosDeTicketsAMano(otros);
        if (m.length) return await this.deshacer(c, rechazo(m));
      }
      // ── El tope del día, bajo el mismo candado: el segundo de dos clics simultáneos lo cuenta ya con el primero escrito ─────
      if (e.tope != null) {
        const escritos = await this.escritosHoyPorLaSuite(c, e.sucursal, e.caja, hoy);
        if (escritos >= e.tope) {
          return await this.deshacer(c, rechazo(`La Suite ya escribió hoy ${escritos} ticket(s) en la caja ${e.caja} de Kepler (${e.sucursal}): es el tope del día (${e.tope})`));
        }
      }

      // ── La plantilla: el último ticket vivo de la caja con vendedor de ruta, con renglón, kárdex y cartera ─────
      const pl = (await c.query(
        `SELECT btrim(c6) AS folio FROM md.kdm1
          WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND c5 = $2::numeric
            AND btrim(c12) ~ $3 AND coalesce(btrim(c43), '') <> 'C'
          ORDER BY c6 DESC LIMIT 1`, [e.sucursal, String(e.caja), VENDEDOR_RUTA_SQL])).rows[0] as { folio: string } | undefined;
      if (!pl) return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene un ticket de ruta vivo en la caja ${e.caja} del que copiar`));
      const llavePl = [e.sucursal, String(e.caja), pl.folio];
      await c.query(`CREATE TEMP TABLE _th0 ON COMMIT DROP AS SELECT * FROM md.kdm1 WHERE ${TICKET}`, llavePl);
      const nl = await c.query(`CREATE TEMP TABLE _tl0 ON COMMIT DROP AS SELECT * FROM md.kdm2 WHERE ${TICKET} ORDER BY c7 LIMIT 1`, llavePl);
      const nk = await c.query(
        `CREATE TEMP TABLE _tk0 ON COMMIT DROP AS SELECT * FROM md.kdij
          WHERE c1 = $1 AND c4 = 'U' AND c5 = 'D' AND c6 = 10::numeric AND c7 = $2::numeric AND btrim(c8) = $3 ORDER BY c9 LIMIT 1`, llavePl);
      const nu = await c.query(
        `CREATE TEMP TABLE _tu0 ON COMMIT DROP AS SELECT * FROM md.kdue
          WHERE c1 = $1 AND btrim(c4::text) = '10' AND btrim(c5::text) = $2 AND btrim(c6) = $3 LIMIT 1`, llavePl);
      if (nl.rowCount !== 1 || nk.rowCount !== 1 || nu.rowCount !== 1) {
        return await this.deshacer(c, rechazo(`El ticket plantilla ${pl.folio} no trae renglón, kárdex y cartera de los que copiar (${nl.rowCount}/${nk.rowCount}/${nu.rowCount})`));
      }

      // ── El cliente (kdud) y su condición de pago (su último ticket en la sucursal) ─────────
      const cl = (await c.query(
        `SELECT btrim(coalesce(c3, '')) nombre, btrim(coalesce(c10, '')) rfc, coalesce(c4, '') c33, coalesce(c5, '') c34,
                btrim(coalesce(c6, '')) estado, btrim(coalesce(c27::text, '')) cp
           FROM md.kdud WHERE btrim(c2) = $1 LIMIT 1`, [e.cliente])).rows[0];
      if (!cl) return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene al cliente ${e.cliente}`));
      const cond = (await c.query(
        `SELECT coalesce(c30, '') c30, btrim(coalesce(c17::text, '0')) c17, btrim(coalesce(c19::text, '0')) c19 FROM md.kdm1
          WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND btrim(c10) = $2 AND coalesce(btrim(c43), '') <> 'C'
          ORDER BY c9 DESC, c6 DESC LIMIT 1`, [e.sucursal, e.cliente])).rows[0];
      const cliente: ClienteTicket = {
        clave: e.cliente, nombre: cl.nombre, rfc: cl.rfc, c33: cl.c33, c34: cl.c34, c35: [cl.estado, cl.cp].filter(Boolean).join(' '),
        condicion: cond?.c30 || 'Pago de contado', diasCredito: Number(cond?.c17 || 0) || 0, c19: cond?.c19 || '0',
      };

      // ── La ficha y el saldo de cada producto (el saldo, bloqueado) ─────────────────────────
      const skus = [...new Set(e.lineas.map((l) => String(l.sku).trim()))];
      const fichas = (await c.query(
        `SELECT btrim(c1) sku, btrim(coalesce(c2, '')) nombre, c11, c18, c19, c77, c78, c79, c80, c81, c83, c84, c90, c91, c92
           FROM md.kdii WHERE btrim(c1) = ANY($1::text[])`, [skus])).rows as Record<string, unknown>[];
      const saldos = (await c.query(
      // `[MCP.40.4.2]` `<> 0`, no `> 0`: con existencia NEGATIVA el cociente da el costo correcto (dos signos
      // iguales), y descartarlo frenaba 541 de los 959 SKU negativos de la 01. Con existencia CERO sigue dando
      // NULL, que es el único caso en que de verdad no se sabe a qué costo sale.
        `SELECT btrim(l.c3) AS sku, (l.c4 + l.c8 - l.c9)::numeric AS existencia,
                ${PROMEDIO_SQL} AS promedio, k.c16 AS ultima
           FROM md.kdil l JOIN md.kdik k ON k.c1 = l.c1 AND btrim(k.c2) = btrim(l.c3)
          WHERE l.c1 = $1 AND btrim(l.c3) = ANY($2::text[])
            FOR UPDATE OF l, k`, [e.sucursal, skus])).rows as Record<string, unknown>[];
      const porFicha = new Map(fichas.map((f) => [String(f.sku), f]));
      const porSaldo = new Map(saldos.map((s) => [String(s.sku), s]));
      const faltan = skus.filter((s) => !porFicha.has(s) || !porSaldo.has(s));
      if (faltan.length) return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene ficha o saldo de ${faltan.join(', ')}`));
      const mapa = new Map<string, FichaTicket>();
      for (const l of e.lineas) {
        const f = porFicha.get(String(l.sku).trim()) as Record<string, unknown>;
        const s = porSaldo.get(String(l.sku).trim()) as Record<string, unknown>;
        mapa.set(claveFicha(String(l.sku).trim(), l.presentacion), fichaDeKepler(f, s, l.presentacion));
      }

      // ── El folio del ticket (contador de Kepler) y el plan ─────────────────────────────────
      const fT = await reservarFolioKepler(c, { sucursal: e.sucursal, grupo: 'U', naturaleza: 'D', tipo: 10, serie: e.caja });
      if (!fT.ok) return await this.deshacer(c, rechazo(fT.motivo));
      if (!FOLIO.test(fT.valor.folio)) return await this.deshacer(c, rechazo(`Folio de ticket inválido: ${fT.valor.folio}`));
      const captura = { caja: e.caja, apertura: caja.apertura, folio: fT.valor.folio, fecha: hoy, hora, usuario: CAPTURISTA_SUITE, vendedor: e.vendedor, marca: e.marca, medio: e.medio };
      const r = armarTicket({ lineas: e.lineas, descuentoCanasta: e.descuentoCanasta }, mapa, cliente, captura);
      if (!r.ok) return await this.deshacer(c, rechazo(r.motivos));
      const plan = r.plan;

      // ── El ticket en tablas temporales ─────────────────────────────────────────────────────
      await c.query('CREATE TEMP TABLE _th (LIKE md.kdm1) ON COMMIT DROP');
      await clonarFila(c, '_th0', '_th', plan.cabecera);
      await c.query('CREATE TEMP TABLE _tl (LIKE md.kdm2) ON COMMIT DROP');
      for (const x of plan.renglones) await clonarFila(c, '_tl0', '_tl', x.columnas);
      await c.query('CREATE TEMP TABLE _tk (LIKE md.kdij) ON COMMIT DROP');
      for (const x of plan.kardex) await clonarFila(c, '_tk0', '_tk', x.columnas);
      await c.query('CREATE TEMP TABLE _tu (LIKE md.kdue) ON COMMIT DROP');
      await clonarFila(c, '_tu0', '_tu', plan.cartera);

      // ── La factura no fiscal: catálogo, cuenta de ventas del cliente, folio y plan ─────────
      const m = (await c.query(
        `SELECT btrim(c7) c7, btrim(c19) c19, btrim(c20) c20, btrim(c21) c21, btrim(c22) c22
           FROM md.kdmm WHERE c1 = 'U' AND c2 = 'D' AND c3 = 12::numeric AND c4 = 1::numeric`)).rows[0];
      if (!m) return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene la UD1201 en su catálogo (kdmm)`));
      const catalogo: CatalogoUD12 = { cargo: m.c19, ventas: m.c20, iva: m.c21, ieps: m.c22, afectaCartera: m.c7 === 'S' };
      const cuenta = await this.cuentaDelCliente(c, e.sucursal, e.cliente, catalogo);
      if (!cuenta.ok) return await this.deshacer(c, rechazo(cuenta.motivo));
      const fF = await reservarFolioKepler(c, { sucursal: e.sucursal, grupo: 'U', naturaleza: 'D', tipo: 12, serie: 1 });
      if (!fF.ok) return await this.deshacer(c, rechazo(fF.motivo));
      const pf = facturaDelTicket(plan, cliente, captura, {
        sucursal: e.sucursal, catalogo, cuentaVentas: cuenta.cuenta, captura: { folio: fF.valor.folio, usuario: CAPTURISTA_SUITE, fechaCaptura: hoy, hora },
      });
      if (!pf.ok) return await this.deshacer(c, rechazo(pf.motivo));
      const prep = await prepararFacturaNoFiscal(c, {
        sucursal: e.sucursal, caja: e.caja, ticket: fT.valor.folio, plan: pf.plan, fuente: { en: 'temporal', cabecera: '_th', renglones: '_tl' },
      });
      if (!prep.ok) return await this.deshacer(c, prep.apagado ? { estado: 'apagado', motivo: prep.motivo } : rechazo(prep.motivo));

      guardando = true;
      await this.confirmar(c, {
        sucursal: e.sucursal, caja: e.caja, apertura: caja.apertura, folio: fT.valor.folio, plan,
        factura: { folio: fF.valor.folio, poliza: prep.poliza, plan: pf.plan },
      });
      const folioDigital = `${e.sucursal}UD10${String(e.caja).padStart(2, '0')}-${fT.valor.folio}`;
      this.logger.log(`[${e.marca}] ticket ${folioDigital} + UD1201-${fF.valor.folio} (póliza ${prep.poliza}), $${plan.totales.total}`);
      // [MCP.68] D-68.2: lo que salió sin costo promedio queda dicho en el registro del cobro.
      for (const aviso of plan.avisos ?? []) this.logger.warn(`[${e.marca}] ticket ${folioDigital}: ${aviso}`);
      return {
        estado: 'escrito',
        kepler: {
          sucursal: e.sucursal, caja: e.caja, ticket: fT.valor.folio, folioDigital, factura: fF.valor.folio,
          total: plan.totales.total, iva: plan.totales.iva, ieps: plan.totales.ieps, tablaPoliza: pf.plan.tablaPoliza, poliza: prep.poliza,
        },
      };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      this.logger.error(`[${e.marca}] escribir el ticket en ${e.sucursal} falló${guardando ? ' al guardar' : ''}: ${motivo}`);
      if (guardando) return resultadoDeUnFalloAlGuardar(motivo, () => this.marcaConOtraConexion(srv.valor, e));
      return rechazo(motivo, /lock|timeout|could not serialize|deadlock|duplicate key|tomó la póliza|ya no está abierta|connection|ECONN/i.test(motivo));
    } finally {
      c.release();
    }
  }

  /**
   * `[MCP.64]` La cuenta según el grupo del cliente en el Kepler vivo, con la regla de Cortes (`cuentaVentasDelGrupo`).
   * `null` = no se puede leer `md.kduj` (falta `csu46_tickets_con_nombre.sql` en ese servidor). Con dos fichas del cliente,
   * sólo pasa si las dos dicen la misma cuenta.
   */
  protected async cuentaPorGrupo(c: PoolClient, cliente: string): Promise<{ ok: true; cuenta: string | null } | { ok: false; motivo: string } | null> {
    // Con un nombre que no existe, `to_regclass` da NULL y `has_table_privilege(NULL)` también: se lee como «no se puede».
    const puede = (await c.query(`SELECT coalesce(has_table_privilege(to_regclass('md.kduj'), 'SELECT'), false) AS ok`)).rows[0] as { ok: boolean } | undefined;
    if (!puede?.ok) return null;
    const fichas = (await c.query(
      `SELECT btrim(d.c13) AS grupo,
              (SELECT json_agg(btrim(j.c3)) FROM md.kduj j WHERE btrim(j.c1) = btrim(d.c13) AND btrim(d.c13) <> '') AS cuentas
         FROM md.kdud d WHERE btrim(d.c2) = $1`, [cliente])).rows as { grupo: string | null; cuentas: string[] | null }[];
    if (!fichas.length) return { ok: false, motivo: `Kepler no tiene al cliente ${cliente}` };
    const cuentas = new Set<string | null>();
    for (const f of fichas) {
      const r = cuentaVentasDelGrupo(f.grupo, f.cuentas);
      if (!r.ok) return { ok: false, motivo: r.causa };
      cuentas.add(r.cuenta);
    }
    if (cuentas.size > 1) return { ok: false, motivo: `El cliente ${cliente} tiene dos fichas en Kepler con cuentas de ventas distintas: no se sabe cuál usar (se decide en Contabilidad)` };
    return { ok: true, cuenta: [...cuentas][0] };
  }

  /** Para la vista previa: por qué no se sabría a qué cuenta va la venta, antes de que la cajera intente cobrar. */
  private async motivoSinCuenta(c: PoolClient, sucursal: string, cliente: string): Promise<string | null> {
    const r = await this.cuentaPorGrupo(c, cliente);
    if (r) return r.ok ? null : r.motivo;
    return sinCatalogoDeGrupos(sucursal);
  }

  /**
   * `[MCP.64]` La cuenta de ventas de la póliza: la del grupo del cliente en el Kepler de la sucursal, en TODAS (D-57.1, «sí» de
   * Edgar 2026-12-28). La 01 usaba la historia del cliente (D11) y una sola factura suelta a otra cuenta frenaba el cobro
   * (PD-2026-04354, PD-2026-05142). Medido §12.1 en la 01, diciembre: 685 de 687 facturas van a la cuenta de su grupo; las 2
   * restantes son una corrección en caja del 11-dic. Sin el permiso de leer `kduj` no se escribe: adivinar la cuenta asentaría
   * la venta donde no va.
   */
  protected async cuentaDelCliente(
    c: PoolClient, sucursal: string, cliente: string, catalogo: CatalogoUD12,
  ): Promise<{ ok: true; cuenta: string } | { ok: false; motivo: string }> {
    const r = await this.cuentaPorGrupo(c, cliente);
    if (!r) return { ok: false, motivo: sinCatalogoDeGrupos(sucursal) };
    return r.ok ? { ok: true, cuenta: r.cuenta ?? catalogo.ventas } : r;
  }

  private async deshacer(c: PoolClient, r: ResultadoTicketKepler): Promise<ResultadoTicketKepler> {
    await c.query('ROLLBACK').catch(() => undefined);
    return r;
  }
}

/**
 * La ficha (`md.kdii`) y el saldo (`kdil`/`kdik`) de un producto, en lo que pide el armador. El costo y el precio de lista
 * de la PRESENTACIÓN vendida salen de su escalón en la ficha (medido en la caja 4 de la 01): base → `c77`/`c90`; la Unidad
 * Dos (`c80`) → `c78`/`c91`; la Tres (`c83`) → `c79`/`c92`. El precio de lista va por unidad base (÷ factor; 280 de 290).
 */
export function fichaDeKepler(f: Record<string, unknown>, s: Record<string, unknown>, presentacion: string | null): FichaTicket {
  const rot = (v: unknown) => String(v ?? '').trim().toUpperCase();
  const base = rot(f.c11);
  const pres = rot(presentacion) || base;
  const factor = factorPresentacionFicha(f as FilaFichaKepler, pres);
  const escalon = pres === base ? 1 : pres === rot(f.c80) ? 2 : pres === rot(f.c83) ? 3 : 0;
  const costoPres = escalon === 1 ? num(f.c77) : escalon === 2 ? num(f.c78) : escalon === 3 ? num(f.c79) : num(f.c77);
  const listaPres = escalon === 1 ? num(f.c90) : escalon === 2 ? num(f.c91) : escalon === 3 ? num(f.c92) : num(f.c90);
  const promedio = s.promedio == null ? null : Number(s.promedio);
  const ultima = s.ultima == null ? null : Number(s.ultima);
  return {
    nombre: String(f.nombre ?? ''),
    unidadBase: base,
    iva: num(f.c18),
    ieps: num(f.c19),
    costoEstandar: num(f.c77),
    costoPresentacion: costoPres,
    factorPresentacion: factor,
    precioLista: factor ? listaPres / factor : listaPres,
    costoPromedio: promedio,
    costoUltimaEntrada: ultima,
    existencia: num(s.existencia),
  };
}
