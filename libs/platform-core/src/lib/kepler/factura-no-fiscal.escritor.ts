import type { PoolClient } from 'pg';

import type { PlanFacturaNoFiscal } from './factura-no-fiscal.armador';
import { columnasKdc126, periodoSinAbrir, tablaCuentasDe, tablaPolizaAnterior } from './kepler-contable';
import { clonarFila } from './kepler-filas';

/**
 * `[MCP.40.2]` — **La factura no fiscal (`UD1201`) desde un ticket, ESCRITA en Kepler: preparar y escribir.**
 *
 * Mudado del escritor de CSU (`KeplerFacturaNoFiscalSinkAdapter`, `[CSU.39]`) el 2026-12-05 para que lo usen los dos
 * dominios: la conversión de CSU (el ticket ya está en Kepler) y la preventa de comercial (`[MCP.40]`: el ticket se
 * escribe en la MISMA transacción, justo antes). La huella es la del anexo TF §3: la factura clonada del ticket con las
 * columnas del plan, sus renglones, el ticket cerrado (`c42` 0, `c43` F, `kdm2.c24` 0), la póliza de diario del mes de
 * la fecha (número `MAX+1` del mes y tipo) y los acumulados de `kdc126` con su mayor.
 *
 * Dos pasos, para que un ensayo corra el primero contra el Kepler real y termine en ROLLBACK sin escribir:
 *   1. `prepararFacturaNoFiscal`: arma en tablas temporales `_h` (cabecera), `_l` (renglones) y `_p` (póliza). No toca `md`.
 *      Los nombres son los que lee `revisarEscrituraFacturaNoFiscal` (la revisión del ensayo de CSU): no se cambian.
 *   2. `escribirFacturaNoFiscal`: lo preparado a `md`, con sus comprobaciones. ⛔ NO hace COMMIT: lo hace quien llama,
 *      porque en la preventa va en la misma transacción que el ticket (todo o nada, D5 de MCP).
 */

const TABLA_POLIZA = /^kdc2\d{4}$/;
const TEMPORAL = /^_[a-z0-9]{1,8}$/;

/** La llave del ticket en `md.kdm1`/`md.kdm2` (sucursal, caja, folio): `$1`, `$2`, `$3`. */
export const LLAVE_TICKET_SQL = `c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND c5 = $2::numeric AND c6 = $3`;

/**
 * De dónde se clona la factura: del ticket que ya está en `md` (CSU), o de las tablas temporales donde el mismo escritor
 * armó el ticket que todavía no inserta (preventa). En el segundo caso, `cabecera` trae una fila y `renglones` las del
 * ticket con su `c7`.
 */
export type FuenteTicket = { en: 'md' } | { en: 'temporal'; cabecera: string; renglones: string };

export interface TicketDeLaFactura {
  sucursal: string;
  /** `kdm1.c5` del ticket. */
  caja: number;
  /** `kdm1.c6` del ticket, con sus ceros. */
  ticket: string;
  plan: PlanFacturaNoFiscal;
}

export type ResultadoPreparar = { ok: true; poliza: number } | { ok: false; motivo: string; /** `[PGP.267]` Kepler no ha abierto el periodo: quien llama contesta `apagado`, que se reintenta. */ apagado?: true };

/** Paso 1: la factura, sus renglones y la póliza en `_h`, `_l` y `_p`. Devuelve el número de póliza (`MAX+1` del mes y tipo). */
export async function prepararFacturaNoFiscal(c: PoolClient, t: TicketDeLaFactura & { fuente: FuenteTicket }): Promise<ResultadoPreparar> {
  const { plan } = t;
  const llave = [t.sucursal, t.caja, t.ticket];
  const f = t.fuente;
  if (f.en === 'temporal' && (!TEMPORAL.test(f.cabecera) || !TEMPORAL.test(f.renglones))) {
    return { ok: false, motivo: `Tablas temporales del ticket inválidas: ${f.cabecera}, ${f.renglones}` };
  }

  await c.query('CREATE TEMP TABLE _h (LIKE md.kdm1) ON COMMIT DROP');
  if (f.en === 'md') await c.query(`CREATE TEMP TABLE _h0 ON COMMIT DROP AS SELECT * FROM md.kdm1 WHERE ${LLAVE_TICKET_SQL}`, llave);
  else await c.query(`CREATE TEMP TABLE _h0 ON COMMIT DROP AS SELECT * FROM ${f.cabecera}`);
  await clonarFila(c, '_h0', '_h', plan.cabecera);
  await c.query('CREATE TEMP TABLE _l (LIKE md.kdm2) ON COMMIT DROP');
  for (const p of plan.renglones) {
    if (f.en === 'md') {
      await c.query(`CREATE TEMP TABLE _l0 ON COMMIT DROP AS SELECT * FROM md.kdm2 WHERE ${LLAVE_TICKET_SQL} AND c7 = $4::numeric`, [...llave, p.renglon]);
    } else {
      await c.query(`CREATE TEMP TABLE _l0 ON COMMIT DROP AS SELECT * FROM ${f.renglones} WHERE c7 = $1::numeric`, [p.renglon]);
    }
    await clonarFila(c, '_l0', '_l', p.columnas);
    await c.query('DROP TABLE _l0');
  }

  // La póliza: número MAX+1 del mes y tipo; la fila base, un renglón de póliza U de ese mes o, si todavía no hay, del anterior.
  const tabla = plan.tablaPoliza;
  if (!TABLA_POLIZA.test(tabla)) return { ok: false, motivo: `Tabla de pólizas inválida: ${tabla}` };
  const sinAbrir = await periodoSinAbrir(c, t.sucursal, tabla);
  if (sinAbrir) return { ok: false, motivo: sinAbrir, apagado: true };
  // `[PGP.267]` La tabla del mes nace vacía: sin el mes anterior, la primera venta de enero se rechazaba. Medido el 2026-12-30 en
  // 8 Kepler (nov y dic): todo lo que cambia entre renglones de la U-D-12 lo pone el plan; lo heredado es igual en los dos meses.
  let base = 0;
  for (const tb of [tabla, tablaPolizaAnterior(tabla)]) {
    if (tb !== tabla) {
      const ok = (await c.query(`SELECT coalesce(has_table_privilege(to_regclass($1)::oid, 'SELECT'), false) AS ok`, [`md.${tb}`])).rows[0].ok;
      if (!ok) continue;
    }
    await c.query(
      `CREATE TEMP TABLE _p0 ON COMMIT DROP AS SELECT * FROM md.${tb}
        WHERE c8 = 'D' AND btrim(c15) = 'U' AND btrim(c16) = 'D' ORDER BY (btrim(c17::text) = '12') DESC LIMIT 1`);
    base = (await c.query('SELECT count(*)::int n FROM _p0')).rows[0].n;
    if (base === 1) break;
    await c.query('DROP TABLE _p0');
  }
  if (base !== 1) return { ok: false, motivo: `Kepler (${t.sucursal}) no tiene ninguna póliza de diario de ventas en ${tabla} ni en el mes anterior para tomarla de base` };
  const poliza = Number((await c.query(`SELECT coalesce(max(c1), 0)::int + 1 AS n FROM md.${tabla} WHERE c8 = 'D'`)).rows[0].n);
  await c.query(`CREATE TEMP TABLE _p (LIKE md.${tabla}) ON COMMIT DROP`);
  for (const renglon of plan.poliza.renglones) await clonarFila(c, '_p0', '_p', { ...renglon, c1: poliza });
  return { ok: true, poliza };
}

/**
 * Paso 2: lo preparado a `md`. Lanza si algo ya no está como se leyó (el ticket lo convirtió alguien, un renglón ya no
 * está pendiente, otro documento tomó la póliza, una cuenta no tiene su acumulado): quien llama hace ROLLBACK.
 * ⛔ Sin COMMIT.
 */
export async function escribirFacturaNoFiscal(c: PoolClient, w: TicketDeLaFactura & { folio: string; poliza: number }): Promise<void> {
  const { plan } = w;
  if (!TABLA_POLIZA.test(plan.tablaPoliza)) throw new Error(`Tabla de pólizas inválida: ${plan.tablaPoliza}`);
  const llave = [w.sucursal, w.caja, w.ticket];

  await c.query('INSERT INTO md.kdm1 SELECT * FROM _h');
  await c.query('INSERT INTO md.kdm2 SELECT * FROM _l');

  // El ticket se cierra sólo si sigue como se leyó: si no, alguien lo convirtió y no se escribe nada.
  const e = plan.cierreTicket.esperado;
  const t = await c.query(
    `UPDATE md.kdm1 SET c42 = 0, c43 = 'F' WHERE ${LLAVE_TICKET_SQL} AND btrim(c43) = $4 AND round(c42::numeric, 2) = $5::numeric`,
    [...llave, e.c43, e.c42]);
  if (t.rowCount !== 1) throw new Error(`El ticket ${w.caja}-${w.ticket} de ${w.sucursal} ya no está como se leyó: alguien lo convirtió`);
  for (const r of plan.cierreTicket.renglones) {
    const u = await c.query(
      `UPDATE md.kdm2 SET c24 = 0 WHERE ${LLAVE_TICKET_SQL} AND c7 = $4::numeric AND c24 = $5::numeric`, [...llave, r.renglon, r.esperado_c24]);
    if (u.rowCount !== 1) throw new Error(`El renglón ${r.renglon} del ticket ${w.caja}-${w.ticket} ya no está pendiente`);
  }

  await c.query(`INSERT INTO md.${plan.tablaPoliza} SELECT * FROM _p`);
  // El número de póliza se leyó como MAX+1: si otro documento lo tomó mientras tanto, no se escribe.
  const ajenas = (await c.query(
    `SELECT count(*)::int n FROM md.${plan.tablaPoliza}
      WHERE c8 = 'D' AND c1 = $1::numeric AND NOT (btrim(c15) = 'U' AND btrim(c16) = 'D' AND btrim(c17::text) = '12' AND btrim(c19) = $2)`,
    [w.poliza, w.folio])).rows[0].n;
  if (ajenas) throw new Error(`Otro documento tomó la póliza ${w.poliza} en ${plan.tablaPoliza}`);

  const tablaCuentas = tablaCuentasDe(plan.tablaPoliza);
  const k = columnasKdc126(Number(String(plan.poliza.fecha).slice(5, 7)));
  for (const m of plan.kdc126) {
    const r = await c.query(
      `UPDATE md.${tablaCuentas} SET ${k.cargo[0]} = ${k.cargo[0]} + $1, ${k.cargo[1]} = ${k.cargo[1]} + $1,
                            ${k.abono[0]} = ${k.abono[0]} + $2, ${k.abono[1]} = ${k.abono[1]} + $2
        WHERE btrim(c1) = $3`, [m.cargo, m.abono, m.cuenta]);
    if (r.rowCount !== 1) throw new Error(`El acumulado de la cuenta ${m.cuenta} (${tablaCuentas}) trae ${r.rowCount} filas en ${w.sucursal}: se esperaba una`);
  }
}
