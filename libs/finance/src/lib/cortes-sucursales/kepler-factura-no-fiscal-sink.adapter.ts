import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { CAPTURISTA_SUITE, reservarFolioKepler, urlDeServidor, type Env } from '@megadulces/platform-core';

import { columnasKdc126, tablaPolizaDelMes } from '../shared/kepler-contable';
import { clonarFila } from '../shared/kepler-filas';
import {
  planFacturaNoFiscal, type CatalogoUD12, type DireccionCliente, type PlanFacturaNoFiscal, type TicketParaConvertir,
} from './factura-no-fiscal.armador';
import { VENTANA_GLOBAL_DIAS } from './tickets-sin-factura';
import { corteComprobado, corteDelTicketSql, pagoDelTicketEnCorte } from './tickets-sin-factura.corte';

/**
 * `[CSU.39]` C2 — **Escribe en Kepler la factura no fiscal (`UD1201`) de un ticket de contado que ninguna factura cubrió.**
 * Anexo TF (`FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md`), ADR-129 (⏳: lo ratifica Edgar). Modelo: el pago
 * `X-D-26` (`KeplerPagoSinkAdapter`) y el ajuste de abono: se CLONA lo que el ERP ya aceptó —aquí, el propio ticket— y se
 * pisan sólo las columnas que decidió el armador (`planFacturaNoFiscal`, CSU.38).
 *
 * Las escrituras de una conversión, todas en UNA transacción en el servidor de la sucursal (la huella medida, anexo §3):
 *   `sqliov` (folio) · `kdm1` (la factura) · `kdm2` × N · `kdm1` del ticket (`c42` 0, `c43` F) · `kdm2.c24` × N (0) ·
 *   `kdc2AAMM` × (2–4) (la póliza de diario del mes del ticket) · `kdc126` × (cuentas y sus mayores).
 *
 * Lo vivo se lee de KEPLER, nunca del ODS, y con el ticket bloqueado (`FOR UPDATE`): su estado, su saldo, sus
 * renglones, las facturas vivas que lo apunten (las `U-D-5`/`U-D-12` por cabecera; las globales por renglón a
 * ±`VENTANA_GLOBAL_DIAS` días), el catálogo de la `U-D-12`, la dirección del cliente y el costo estándar de cada producto (`kdii.c77`).
 *
 * ⭐ **Idempotente por construcción.** El `UPDATE` que cierra el ticket exige el estado y el saldo que se leyeron: si una
 * persona lo convirtió en Kepler entretanto, o un `COMMIT` anterior llegó y su respuesta se perdió, el ticket ya está en
 * `F` y no se escribe nada (no hay dos facturas del mismo ticket). `c67 = 'SUITE'` dice qué escribió la Suite.
 *
 * ── Cinco candados, todos abiertos para escribir ───────────────────────────────────────────
 *   1. `KEPLER_FACTURA_NO_FISCAL_ESCRITURA=encendida` (apagado por default) · 2. `KEPLER_PUSH_URL_NN` ·
 *   3. el renglón `factura_no_fiscal` de `commercial.kepler_push_switch` (lo revisa quien llama, con su tope diario) ·
 *   4. la clave de permiso (D7) · 5. los `GRANT` (`ops/prod/kepler-grants/csu39_factura_no_fiscal.sql`).
 *
 * ⚠️ `kdc126` es el acumulado del AÑO en curso: un ticket de otro año se rechaza (no se sabe dónde guarda Kepler los
 * años cerrados), como en el pago. Sin `LOCK TABLE`: el número de póliza es `MAX+1` del mes y tipo, y antes del `COMMIT`
 * se revisa que ningún otro documento lo haya tomado.
 */

/** Lo que pide quien llama: el ticket. Todo lo demás se relee de Kepler. */
export interface EntregaFacturaNoFiscal { sucursal: string; caja: number; folio: string; cutKey?: string | null }

export interface KeplerFacturaEscrita {
  sucursal: string; folio: string; ticket: string; fecha: string; total: number; tablaPoliza: string; poliza: number;
}

/** `[CSU.41]` La `UD1201` de la Suite que se encontró en Kepler para un ticket, con su póliza si se halló. */
export interface FacturaEncontrada { folio: string; poliza: number | null; tablaPoliza: string | null }

export type ResultadoFacturaNoFiscal =
  | { estado: 'escrito'; kepler: KeplerFacturaEscrita }
  | { estado: 'apagado'; motivo: string }
  | { estado: 'rechazado'; motivo: string; reintentable: boolean };

/** Lo que el paso que ESCRIBE recibe, ya armado en tablas temporales (`_h`, `_l`, `_p`). */
export interface EscrituraFacturaNoFiscal {
  sucursal: string; caja: number; ticket: string; folio: string; poliza: number; plan: PlanFacturaNoFiscal;
}

/** El interruptor de proceso: apagado salvo que diga exactamente `encendida`. */
export function escrituraDeFacturaNoFiscalEncendida(env: Env): boolean {
  return (env['KEPLER_FACTURA_NO_FISCAL_ESCRITURA'] ?? '').trim() === 'encendida';
}

const TABLA_POLIZA = /^kdc2\d{4}$/;
const FOLIO = /^\d{7}$/;
const centavos = (n: number): number => Math.round(n * 100);
const rechazo = (motivo: string, reintentable = false): ResultadoFacturaNoFiscal => ({ estado: 'rechazado', motivo, reintentable });

/** La llave del ticket en `md.kdm1`/`md.kdm2` (sucursal, caja, folio): `$1`, `$2`, `$3`. */
const DEL_TICKET = `c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND c5 = $2::numeric AND c6 = $3`;

@Injectable()
export class KeplerFacturaNoFiscalSinkAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(KeplerFacturaNoFiscalSinkAdapter.name);
  private readonly pools = new Map<string, Pool>();

  /** Las variables de entorno, en un método y no en el constructor (el caso de #414). El ensayo lo reemplaza. */
  protected get env(): Env { return process.env; }
  /** `YYYY-MM-DD` en México: el año de `kdc126` y la fecha de captura (`c68`). */
  protected get hoy(): string { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()); }
  /** `HH:MM` en México: la hora de captura (`c69`). */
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

  /**
   * `[CSU.41]` ¿Están los candados de proceso abiertos para esa sucursal (1 y 2)? Para que la pantalla lo diga sin
   * intentar escribir. El interruptor por sucursal (3) lo lee el servicio; la clave (4) y los `GRANT` (5), su lugar.
   */
  configuracion(sucursal: string): { encendida: boolean; motivos: string[] } {
    const motivos: string[] = [];
    if (!escrituraDeFacturaNoFiscalEncendida(this.env)) motivos.push('KEPLER_FACTURA_NO_FISCAL_ESCRITURA no está «encendida»');
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) motivos.push(srv.motivo);
    return { encendida: !motivos.length, motivos };
  }

  /**
   * La factura que la Suite ya escribió para ese ticket, leída del Kepler vivo (sólo lectura), con su póliza. Para un
   * intento que quedó en duda: si existe, el intento llegó. `undefined` si no hay; `null` si no se pudo preguntar.
   */
  async facturaDeLaSuite(e: EntregaFacturaNoFiscal): Promise<FacturaEncontrada | null | undefined> {
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return null;
    try {
      const c = await this.poolDe(srv.valor).connect();
      try {
        const r = await c.query(
          `SELECT btrim(c6) AS folio, to_char(c9::date, 'YYYY-MM-DD') AS fecha FROM md.kdm1
            WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12::numeric AND coalesce(c43, '') <> 'C'
              AND btrim(c36) = 'D' AND c37 = 10::numeric AND c38 = $2::numeric AND btrim(c39) = $3 AND btrim(c67) = $4
            ORDER BY c6 DESC LIMIT 1`, [e.sucursal, String(e.caja), e.folio, CAPTURISTA_SUITE]);
        const f = r.rows[0] as { folio: string; fecha: string } | undefined;
        if (!f) return undefined;
        // `[CSU.41]` Y su póliza, para que la lista de Contabilidad no quede con el número en blanco.
        const tabla = tablaPolizaDelMes(f.fecha);
        if (!tabla || !TABLA_POLIZA.test(tabla)) return { folio: f.folio, poliza: null, tablaPoliza: null };
        const p = await c.query(
          `SELECT c1::int AS n FROM md.${tabla}
            WHERE c8 = 'D' AND btrim(c15) = 'U' AND btrim(c16) = 'D' AND btrim(c17::text) = '12' AND btrim(c19) = $1 LIMIT 1`, [f.folio]);
        return { folio: f.folio, poliza: p.rows[0] ? Number(p.rows[0].n) : null, tablaPoliza: p.rows[0] ? tabla : null };
      } finally {
        c.release();
      }
    } catch (err) {
      this.logger.error(`No se pudo preguntar a Kepler ${e.sucursal} por el ticket ${e.caja}-${e.folio}: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * El único paso que ESCRIBE en el ERP. Aparte para que el ensayo corra todo lo anterior contra el Kepler real y
   * termine en ROLLBACK aquí.
   */
  protected async confirmar(c: PoolClient, w: EscrituraFacturaNoFiscal): Promise<void> {
    const { plan } = w;
    if (!TABLA_POLIZA.test(plan.tablaPoliza)) throw new Error(`Tabla de pólizas inválida: ${plan.tablaPoliza}`);
    const llave = [w.sucursal, w.caja, w.ticket];

    await c.query('INSERT INTO md.kdm1 SELECT * FROM _h');
    await c.query('INSERT INTO md.kdm2 SELECT * FROM _l');

    // El ticket se cierra sólo si sigue como se leyó: si no, alguien lo convirtió y no se escribe nada.
    const e = plan.cierreTicket.esperado;
    const t = await c.query(
      `UPDATE md.kdm1 SET c42 = 0, c43 = 'F' WHERE ${DEL_TICKET} AND btrim(c43) = $4 AND round(c42::numeric, 2) = $5::numeric`,
      [...llave, e.c43, e.c42]);
    if (t.rowCount !== 1) throw new Error(`El ticket ${w.caja}-${w.ticket} de ${w.sucursal} ya no está como se leyó: alguien lo convirtió`);
    for (const r of plan.cierreTicket.renglones) {
      const u = await c.query(
        `UPDATE md.kdm2 SET c24 = 0 WHERE ${DEL_TICKET} AND c7 = $4::numeric AND c24 = $5::numeric`, [...llave, r.renglon, r.esperado_c24]);
      if (u.rowCount !== 1) throw new Error(`El renglón ${r.renglon} del ticket ${w.caja}-${w.ticket} ya no está pendiente`);
    }

    await c.query(`INSERT INTO md.${plan.tablaPoliza} SELECT * FROM _p`);
    // El número de póliza se leyó como MAX+1: si otro documento lo tomó mientras tanto, no se escribe.
    const ajenas = (await c.query(
      `SELECT count(*)::int n FROM md.${plan.tablaPoliza}
        WHERE c8 = 'D' AND c1 = $1::numeric AND NOT (btrim(c15) = 'U' AND btrim(c16) = 'D' AND btrim(c17::text) = '12' AND btrim(c19) = $2)`,
      [w.poliza, w.folio])).rows[0].n;
    if (ajenas) throw new Error(`Otro documento tomó la póliza ${w.poliza} en ${plan.tablaPoliza}`);

    const k = columnasKdc126(Number(String(plan.poliza.fecha).slice(5, 7)));
    for (const m of plan.kdc126) {
      const r = await c.query(
        `UPDATE md.kdc126 SET ${k.cargo[0]} = ${k.cargo[0]} + $1, ${k.cargo[1]} = ${k.cargo[1]} + $1,
                              ${k.abono[0]} = ${k.abono[0]} + $2, ${k.abono[1]} = ${k.abono[1]} + $2
          WHERE btrim(c1) = $3`, [m.cargo, m.abono, m.cuenta]);
      if (r.rowCount !== 1) throw new Error(`El acumulado de la cuenta ${m.cuenta} (kdc126) trae ${r.rowCount} filas en ${w.sucursal}: se esperaba una`);
    }
    await c.query('COMMIT');
  }

  async convertir(e: EntregaFacturaNoFiscal): Promise<ResultadoFacturaNoFiscal> {
    if (!escrituraDeFacturaNoFiscalEncendida(this.env)) {
      return { estado: 'apagado', motivo: 'La escritura de facturas no fiscales a Kepler está apagada (KEPLER_FACTURA_NO_FISCAL_ESCRITURA)' };
    }
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };
    if (!FOLIO.test(e.folio) || !Number.isInteger(e.caja) || e.caja < 1) return rechazo(`Ticket inválido: ${e.caja}-${e.folio}`);
    const llave = [e.sucursal, e.caja, e.folio];

    // [CSU.41] Revisión: conectar fuera del try lanzaba y tumbaba la pasada entera (el renglón quedaba «escribiendo»).
    let c: PoolClient;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      return rechazo(`No se pudo conectar a Kepler (${e.sucursal}): ${(err as Error).message}`, true);
    }
    try {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout = '3s'");

      // ── El ticket, bloqueado y leído de Kepler ─────────────────────────────────────────────
      const tk = (await c.query(
        `SELECT to_char(c9::date, 'YYYY-MM-DD') fecha, btrim(c10) cliente, btrim(coalesce(c32, '')) nombre, btrim(c43) estado,
                c14::float8 iva, c15::float8 ieps, c16::float8 total, c42::float8 saldo
           FROM md.kdm1 WHERE ${DEL_TICKET} FOR UPDATE`, llave)).rows[0];
      if (!tk) return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene el ticket ${e.caja}-${e.folio}`));
      if (tk.cliente !== 'CONTADO') return await this.deshacer(c, rechazo(`El ticket ${e.caja}-${e.folio} es de ${tk.cliente}, no de CONTADO`));
      if (String(tk.fecha).slice(0, 4) !== this.hoy.slice(0, 4)) {
        return await this.deshacer(c, rechazo(`El ticket es de ${String(tk.fecha).slice(0, 4)} y los acumulados de Kepler (kdc126) son del año en curso: se convierte a mano`));
      }
      // El worker siempre manda cutKey. Los ensayos anteriores de CSU.39 ejercen la huella contable por separado.
      if (e.cutKey !== undefined) {
        if (!e.cutKey) return await this.deshacer(c, rechazo('Confirma de nuevo el ticket dentro de su corte'));
        const lectura = (await c.query(
          `SELECT ARRAY[k.c83,k.c84,k.c85,k.c86,k.c87,k.c88] AS medios,
                  (SELECT json_agg(cf) FROM (${corteDelTicketSql('md')}) cf) AS cierres
             FROM md.kdm1 k WHERE ${DEL_TICKET}`, llave)).rows[0];
        if (pagoDelTicketEnCorte(Number(tk.total), lectura?.medios ?? null) !== 'efectivo') {
          return await this.deshacer(c, rechazo('Kepler ya no comprueba el pago completo en efectivo'));
        }
        if (corteComprobado(tk.fecha, e.caja, lectura?.cierres ?? null)?.clave !== e.cutKey) {
          return await this.deshacer(c, rechazo('Kepler ya no confirma que el ticket pertenezca al corte seleccionado'));
        }
      }
      const lineas = (await c.query(
        `SELECT c7::int renglon, btrim(c8) sku, c9::float8 cantidad, c24::float8 pendiente, c13::float8 importe
           FROM md.kdm2 WHERE ${DEL_TICKET} ORDER BY c7 FOR UPDATE`, llave)).rows;
      if (!lineas.length) return await this.deshacer(c, rechazo(`El ticket ${e.caja}-${e.folio} no tiene renglones en Kepler`));
      const suma = lineas.reduce((s, l) => s + centavos(Number(l.importe)), 0);
      if (suma !== centavos(Number(tk.total))) {
        return await this.deshacer(c, rechazo(`Los renglones del ticket ${e.caja}-${e.folio} suman ${(suma / 100).toFixed(2)} y su total es ${Number(tk.total).toFixed(2)}`));
      }

      // ── Ninguna factura viva lo apunta (el testigo de CSU.37) ──────────────────────────────
      const viva = (await c.query(
        `SELECT
           (SELECT count(*) FROM md.kdm1 f
             WHERE f.c1 = $1 AND f.c2 = 'U' AND f.c3 = 'D' AND f.c4 IN (5, 12) AND coalesce(f.c43, '') <> 'C'
               AND btrim(f.c36) = 'D' AND f.c37 = 10::numeric AND f.c38 = $2::numeric AND btrim(f.c39) = $3)::int AS cabecera,
           (SELECT count(*) FROM md.kdm1 h
              JOIN md.kdm2 l ON l.c1 = h.c1 AND l.c2 = h.c2 AND l.c3 = h.c3 AND l.c4 = h.c4 AND l.c5 = h.c5 AND l.c6 = h.c6
             WHERE h.c1 = $1 AND h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 6::numeric AND coalesce(h.c43, '') <> 'C'
               AND h.c9::date BETWEEN $4::date - $5::int AND $4::date + $5::int
               AND btrim(l.c19) = 'D' AND l.c20 = 10::numeric AND l.c21 = $2::numeric AND btrim(l.c22) = $3)::int AS global`,
        // c37/c38 (cabecera) y c20/c21 (renglón) son numeric en Kepler: se comparan como número, no como texto.
        [...llave, tk.fecha, VENTANA_GLOBAL_DIAS])).rows[0];
      if (viva.cabecera || viva.global) {
        return await this.deshacer(c, rechazo(`Una factura viva ya apunta al ticket ${e.caja}-${e.folio} (${viva.cabecera ? 'U-D-5/U-D-12' : 'global'}): no se factura dos veces`));
      }

      // ── El catálogo de la U-D-12, la dirección del cliente y el costo de cada producto ────
      const m = (await c.query(
        `SELECT btrim(c7) c7, btrim(c19) c19, btrim(c20) c20, btrim(c21) c21, btrim(c22) c22
           FROM md.kdmm WHERE c1 = 'U' AND c2 = 'D' AND c3 = 12::numeric AND c4 = 1::numeric`)).rows[0];
      if (!m) return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene la UD1201 en su catálogo (kdmm)`));
      const cat: CatalogoUD12 = { cargo: m.c19, ventas: m.c20, iva: m.c21, ieps: m.c22, afectaCartera: m.c7 === 'S' };
      const d = (await c.query(
        `SELECT coalesce(c4, '') calle, coalesce(c5, '') ciudad, coalesce(c6, '') estado, btrim(coalesce(c27::text, '')) cp
           FROM md.kdud WHERE btrim(c2) = 'CONTADO' LIMIT 1`)).rows[0] as DireccionCliente | undefined;
      if (!d) return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene al cliente CONTADO (kdud)`));
      // [CSU.36] `kdm2.c50` de la U-D-12 es el COSTO ESTÁNDAR de la ficha de esta sucursal (`kdii.c77`, por unidad base),
      // el vigente al escribir. Medido en la red desde el 1-oct (32,748 renglones): con el ticket del mismo día es el `c63`
      // que el POS congeló en él en 29,186 de 29,291; las capturadas el 2-dic, 156 de 156 contra el `c77` de ese día.
      // No es `kdik.c16` (el promedio móvil del almacén): ése acertaba 113 de 156. Un `c77` vacío o en cero no se inventa.
      const costos = new Map<string, number>((await c.query(
        `SELECT btrim(c1) sku, nullif(btrim(c77::text), '')::numeric::float8 costo FROM md.kdii WHERE btrim(c1) = ANY($1::text[])`,
        [lineas.map((l) => l.sku)])).rows
        .filter((x) => x.costo !== null && Number(x.costo) > 0)
        .map((x) => [x.sku as string, Number(x.costo)]));

      // [CSU.41] Revisión: un producto sin costo se escribía con c50 = 0. No se inventa: se rechaza y se dice.
      const sinCosto = [...new Set(lineas.map((l) => l.sku as string))].filter((sku) => !costos.has(sku));
      if (sinCosto.length) {
        return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene costo estándar (kdii.c77) de ${sinCosto.join(', ')}: no se escribe un costo inventado`));
      }

      // ── El folio (contador de Kepler) y el plan ────────────────────────────────────────────
      const f = await reservarFolioKepler(c, { sucursal: e.sucursal, grupo: 'U', naturaleza: 'D', tipo: 12, serie: 1 });
      if (!f.ok) return await this.deshacer(c, rechazo(f.motivo));
      const ticket: TicketParaConvertir = {
        sucursal: e.sucursal, caja: e.caja, folio: e.folio, fecha: tk.fecha, estado: tk.estado,
        total: Number(tk.total), iva: Number(tk.iva), ieps: Number(tk.ieps), saldo: Number(tk.saldo), cliente: tk.nombre || 'CONTADO',
        renglones: lineas.map((l) => ({
          renglon: Number(l.renglon), sku: l.sku, cantidad: Number(l.cantidad), pendiente: Number(l.pendiente), costo: costos.get(l.sku) as number,
        })),
      };
      const r = planFacturaNoFiscal(ticket, cat, d, { folio: f.valor.folio, usuario: CAPTURISTA_SUITE, fechaCaptura: this.hoy, hora: this.hora });
      if (!r.ok) return await this.deshacer(c, rechazo(r.motivo));
      const plan = r.plan;

      // ── El clon en tablas temporales ───────────────────────────────────────────────────────
      await c.query('CREATE TEMP TABLE _h (LIKE md.kdm1) ON COMMIT DROP');
      await c.query(`CREATE TEMP TABLE _h0 ON COMMIT DROP AS SELECT * FROM md.kdm1 WHERE ${DEL_TICKET}`, llave);
      await clonarFila(c, '_h0', '_h', plan.cabecera);
      await c.query('CREATE TEMP TABLE _l (LIKE md.kdm2) ON COMMIT DROP');
      for (const p of plan.renglones) {
        await c.query(`CREATE TEMP TABLE _l0 ON COMMIT DROP AS SELECT * FROM md.kdm2 WHERE ${DEL_TICKET} AND c7 = $4::numeric`, [...llave, p.renglon]);
        await clonarFila(c, '_l0', '_l', p.columnas);
        await c.query('DROP TABLE _l0');
      }

      // ── La póliza: número MAX+1 del mes y tipo; la fila base, un renglón de póliza U de ese mes ─
      const tabla = plan.tablaPoliza;
      if (!TABLA_POLIZA.test(tabla)) return await this.deshacer(c, rechazo(`Tabla de pólizas inválida: ${tabla}`));
      const existe = (await c.query('SELECT to_regclass($1) IS NOT NULL AS ok', [`md.${tabla}`])).rows[0].ok;
      if (!existe) return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene la tabla de pólizas del mes (${tabla})`));
      await c.query(
        `CREATE TEMP TABLE _p0 ON COMMIT DROP AS SELECT * FROM md.${tabla}
          WHERE c8 = 'D' AND btrim(c15) = 'U' AND btrim(c16) = 'D' ORDER BY (btrim(c17::text) = '12') DESC LIMIT 1`);
      const base = (await c.query('SELECT count(*)::int n FROM _p0')).rows[0].n;
      if (base !== 1) return await this.deshacer(c, rechazo(`Kepler (${e.sucursal}) no tiene ninguna póliza de diario de ventas en ${tabla} para tomarla de base`));
      const poliza = Number((await c.query(`SELECT coalesce(max(c1), 0)::int + 1 AS n FROM md.${tabla} WHERE c8 = 'D'`)).rows[0].n);
      await c.query(`CREATE TEMP TABLE _p (LIKE md.${tabla}) ON COMMIT DROP`);
      for (const renglon of plan.poliza.renglones) await clonarFila(c, '_p0', '_p', { ...renglon, c1: poliza });

      await this.confirmar(c, { sucursal: e.sucursal, caja: e.caja, ticket: e.folio, folio: f.valor.folio, poliza, plan });
      return {
        estado: 'escrito',
        kepler: { sucursal: e.sucursal, folio: f.valor.folio, ticket: `${e.caja}-${e.folio}`, fecha: tk.fecha, total: Number(tk.total), tablaPoliza: tabla, poliza },
      };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      this.logger.error(`Convertir el ticket ${e.caja}-${e.folio} de ${e.sucursal} falló: ${motivo}`);
      // Un candado o una carrera se pueden reintentar; lo demás, no.
      return rechazo(motivo, /lock|timeout|could not serialize|deadlock|duplicate key|tomó la póliza|connection|ECONN/i.test(motivo));
    } finally {
      c.release();
    }
  }

  private async deshacer(c: PoolClient, r: ResultadoFacturaNoFiscal): Promise<ResultadoFacturaNoFiscal> {
    await c.query('ROLLBACK').catch(() => undefined);
    return r;
  }
}
