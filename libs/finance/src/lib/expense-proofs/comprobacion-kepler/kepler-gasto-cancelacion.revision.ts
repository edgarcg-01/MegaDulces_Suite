import type { PoolClient } from 'pg';
import {
  CAPTURISTA_SUITE, columnaCargoKdxg, columnaCargoSinIvaKdxg, columnasKdc126, movimientosKdc126, movimientosKdcn26,
  tablaCentrosDe, tablaCuentasDe,
} from '@megadulces/platform-core';

import { polizaLeida, textoBajaPoliza, type PlanCancelacionGasto } from './gasto-kepler.cancelacion';
import { permisosDeLaCancelacion, type EscrituraCancelacionGasto } from './kepler-gasto-cancelacion.adapter';

/**
 * `[PGP.265]` R1 C2 — **Lo que el ensayo revisa en vez de confirmar la cancelación del gasto.** Corre dentro de la
 * transacción del adaptador real, ya con las sentencias corridas y antes del ROLLBACK:
 *  · `fotoDeAcumulados` — antes de la primera sentencia (`antesDeEscribir`): los acumulados que se van a restar y el
 *    contador, tal como estaban;
 *  · `revisarCancelacionGasto` — después: lo que quedó, contra lo que Kepler deja al cancelar a mano (R0, anexo §3,
 *    puntos 9 y 10) y contra la foto. Devuelve `fallas` (el verde exige cero), `avisos` y `revisado`.
 * NO escribe nada en `md`. La usan el ensayo contra el Kepler vivo y la prueba contra Postgres real.
 */

export interface FotoDeAcumulados {
  /** Por cuenta: los dos juegos de cargo y de abono del mes, en centavos. `null` = la cuenta no tiene una sola fila. */
  kdc126: Record<string, [number, number, number, number] | null>;
  /** Por celda `concepto|departamento|proyecto|periodo`: `c7` en centavos; `null` = no hay una sola celda. */
  kdcn26: Record<string, number | null>;
  /** El cargo del mes y el cargo sin IVA del mes del acreedor, en centavos. */
  kdxg: { cargo: number; sinIva: number } | null;
  /** `c4` del contador del gasto (`KFXA1001.NN`): la cancelación no lo mueve. */
  contador: string | null;
}

const cent = (v: unknown): number => Math.round(Number(v) * 100);
const llaveCelda = (m: { concepto: string; departamento: string; proyecto: string; periodo: string }): string =>
  `${m.concepto}|${m.departamento}|${m.proyecto}|${m.periodo}`;

/** Lo que la póliza leída sumó: lo mismo que `sentenciasCancelacionGasto` resta (mismas funciones, misma fecha). */
function movimientos(plan: PlanCancelacionGasto) {
  const t = /^kdc2(\d{2})(\d{2})$/.exec(plan.tablaPoliza);
  if (!t) throw new Error(`Tabla de pólizas inválida: ${plan.tablaPoliza}`);
  const mes = Number(t[2]);
  const poliza = polizaLeida(plan.polizaLeida, `20${t[1]}-${t[2]}-01`);
  return {
    mes,
    kdc126: movimientosKdc126(poliza).filter((m) => m.cargo || m.abono),
    kdcn26: movimientosKdcn26(poliza, plan.departamentos).filter((m) => m.importe),
  };
}

export async function fotoDeAcumulados(c: PoolClient, w: EscrituraCancelacionGasto): Promise<FotoDeAcumulados> {
  const contador = ((await c.query(`SELECT btrim(c4) AS c4 FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [`KFXA1001.${w.sucursal}`])).rows[0]?.c4 ?? null) as string | null;
  if (w.tipo !== 'gasto') return { kdc126: {}, kdcn26: {}, kdxg: null, contador };
  const p = w.plan;
  const m = movimientos(p);
  const k = columnasKdc126(m.mes);
  const kdc126: FotoDeAcumulados['kdc126'] = {};
  for (const x of m.kdc126) {
    const r = (await c.query(
      `SELECT ${k.cargo[0]}::text a, ${k.cargo[1]}::text b, ${k.abono[0]}::text c, ${k.abono[1]}::text d FROM md.${tablaCuentasDe(p.tablaPoliza)} WHERE btrim(c1) = $1`, [x.cuenta])).rows;
    kdc126[x.cuenta] = r.length === 1 ? [cent(r[0].a), cent(r[0].b), cent(r[0].c), cent(r[0].d)] : null;
  }
  const kdcn26: FotoDeAcumulados['kdcn26'] = {};
  for (const x of m.kdcn26) {
    const r = (await c.query(
      `SELECT c7::text c7 FROM md.${tablaCentrosDe(p.tablaPoliza)} WHERE btrim(c1) = $1 AND btrim(c2) = $2 AND btrim(c3) = $3 AND btrim(c4) = $4`,
      [x.concepto, x.departamento, x.proyecto, x.periodo])).rows;
    kdcn26[llaveCelda(x)] = r.length === 1 ? cent(r[0].c7) : null;
  }
  const cc = columnaCargoKdxg(m.mes);
  const cs = columnaCargoSinIvaKdxg(m.mes);
  const g = (await c.query(
    `SELECT ${cc}::text cargo, ${cs}::text sin_iva FROM md.kdxg WHERE btrim(c1) = 'PESOS' AND btrim(c2) = $1 AND btrim(c3) = $2`, [p.sucursal, p.acreedor])).rows;
  return { kdc126, kdcn26, kdxg: g.length === 1 ? { cargo: cent(g[0].cargo), sinIva: cent(g[0].sin_iva) } : null, contador };
}

export async function revisarCancelacionGasto(
  c: PoolClient, w: EscrituraCancelacionGasto, antes: FotoDeAcumulados,
): Promise<{ fallas: string[]; avisos: string[]; revisado: Record<string, unknown> }> {
  const no: string[] = [];
  const avisos: string[] = [];
  const suc = w.sucursal;
  const capturista = CAPTURISTA_SUITE;

  // ── La solicitud: cancelada como la cancela Kepler (la F3), sin renglones ─────────────────────────────────────────
  const solicitud = w.tipo === 'gasto' ? w.plan.solicitud : w.solicitud;
  const s = (await c.query(
    `SELECT btrim(c43) c43, c14::text c14, c16::text c16, c42::text c42, btrim(c67) c67 FROM md.kdm1
      WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 15 AND c5 = 1 AND btrim(c6) = $2`, [suc, solicitud])).rows;
  if (s.length !== 1) no.push(`la solicitud ${solicitud}: ${s.length} filas`);
  else if (s[0].c43 !== 'C' || cent(s[0].c14) || cent(s[0].c16) || cent(s[0].c42) || s[0].c67 !== capturista) {
    no.push(`la solicitud ${solicitud} no quedó cancelada como en Kepler: ${JSON.stringify(s[0])}`);
  }
  const rs = Number((await c.query(
    `SELECT count(*)::int n FROM md.kdm6 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 15 AND c5 = 1 AND btrim(c6) = $2`, [suc, solicitud])).rows[0].n);
  if (rs) no.push(`la solicitud ${solicitud} conserva ${rs} renglones: Kepler los borra`);

  const contador = ((await c.query(`SELECT btrim(c4) AS c4 FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [`KFXA1001.${suc}`])).rows[0]?.c4 ?? null) as string | null;
  if (contador !== antes.contador) no.push(`el contador KFXA1001.${suc} se movió (${antes.contador} → ${contador}): la cancelación no lo toca`);

  const permisos: Record<string, boolean> = {};
  if (w.tipo !== 'gasto') {
    return { fallas: no, avisos, revisado: { tipo: w.tipo, sentencias: w.sentencias.length, contador } };
  }

  const p = w.plan;
  const o = w.original;
  // ── 1 · El gasto: C, total y saldo en 0, quién y cuándo; el IVA no se toca (R0) ───────────────────────────────────
  const g = (await c.query(
    `SELECT btrim(c43) c43, c16::text c16, c42::text c42, c14::text c14, btrim(c67) c67, to_char(c68, 'YYYY-MM-DD') c68, btrim(c69) c69
       FROM md.kdm1 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 10 AND c5 = 1 AND btrim(c6) = $2`, [suc, p.folio])).rows;
  if (g.length !== 1) no.push(`el gasto ${p.folio}: ${g.length} filas`);
  else {
    const G = g[0];
    if (G.c43 !== 'C' || cent(G.c16) || cent(G.c42)) no.push(`el gasto ${p.folio} no quedó en C con total y saldo en 0: ${JSON.stringify(G)}`);
    if (G.c67 !== p.capturista || G.c68 !== p.fecha || G.c69 !== p.hora) no.push(`el gasto ${p.folio} no dice quién y cuándo lo canceló: ${G.c67} ${G.c68} ${G.c69}`);
    if (cent(G.c14) !== cent(o.gasto?.iva)) no.push(`el IVA del gasto cambió (${o.gasto?.iva} → ${G.c14}): Kepler no lo toca`);
  }
  // ── 2 · Sus renglones: borrados ────────────────────────────────────────────────────────────────────────────────────
  const rg = Number((await c.query(
    `SELECT count(*)::int n FROM md.kdm6 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 10 AND c5 = 1 AND btrim(c6) = $2`, [suc, p.folio])).rows[0].n);
  if (rg) no.push(`el gasto conserva ${rg} renglones: Kepler los borra`);
  // ── 3 · La cuenta por pagar: queda, en 0; el IVA del cargo no se toca ─────────────────────────────────────────────
  const e = (await c.query(
    `SELECT c11::text c11, c13::text c13, c17::text c17, c20::text c20 FROM md.kdxe
      WHERE btrim(c1) = $1 AND btrim(c2) = $3 AND btrim(c3) = 'A' AND c4 = 10 AND c5 = 1 AND btrim(c6) = $2`, [suc, p.folio, p.acreedor])).rows;
  if (e.length !== 1) no.push(`la cuenta por pagar: ${e.length} filas (Kepler la deja, en 0)`);
  else if (cent(e[0].c11) || cent(e[0].c17) || cent(e[0].c20) || cent(e[0].c13) !== cent(o.cargo?.c13)) {
    no.push(`la cuenta por pagar no quedó como en Kepler (c11, c17 y c20 en 0; c13 igual): ${JSON.stringify(e[0])}`);
  }
  // ── 4 · La póliza: no se borra; sus renglones en BAJA y en ceros ───────────────────────────────────────────────────
  const pz = (await c.query(
    `SELECT c5::text c5, c9::text c9, btrim(c6) c6, btrim(c19) c19 FROM md.${p.tablaPoliza}
      WHERE btrim(c8) = 'D' AND c1 = $1 AND btrim(c15) = 'X' AND btrim(c16) = 'A' AND c17 = 10 AND c18 = 1 AND btrim(c6) = $2`,
    [p.poliza, textoBajaPoliza(p.folio)])).rows;
  if (pz.length !== p.polizaLeida.length) no.push(`la póliza D ${p.poliza}: ${pz.length} renglones en BAJA, se leyeron ${p.polizaLeida.length}`);
  if (pz.some((r) => cent(r.c5) || cent(r.c9) || r.c19 !== '')) no.push(`la póliza D ${p.poliza} no quedó en ceros y sin documento: ${JSON.stringify(pz)}`);
  // ── 5 · kdc126: cada cuenta bajó exactamente lo que la póliza sumó ─────────────────────────────────────────────────
  const m = movimientos(p);
  const k = columnasKdc126(m.mes);
  for (const x of m.kdc126) {
    const a = antes.kdc126[x.cuenta];
    const r = (await c.query(
      `SELECT ${k.cargo[0]}::text a, ${k.cargo[1]}::text b, ${k.abono[0]}::text c, ${k.abono[1]}::text d FROM md.${tablaCuentasDe(p.tablaPoliza)} WHERE btrim(c1) = $1`, [x.cuenta])).rows;
    if (!a || r.length !== 1) { no.push(`kdc126 ${x.cuenta}: sin una sola fila`); continue; }
    const despues = [cent(r[0].a), cent(r[0].b), cent(r[0].c), cent(r[0].d)];
    const esperado = [a[0] - cent(x.cargo), a[1] - cent(x.cargo), a[2] - cent(x.abono), a[3] - cent(x.abono)];
    if (despues.some((v, i) => v !== esperado[i])) no.push(`kdc126 ${x.cuenta}: quedó ${despues.join('/')}, se esperaba ${esperado.join('/')} (en centavos)`);
  }
  // ── 6 · kdcn26: cada celda bajó lo que la póliza movió ─────────────────────────────────────────────────────────────
  for (const x of m.kdcn26) {
    const a = antes.kdcn26[llaveCelda(x)];
    const r = (await c.query(
      `SELECT c7::text c7 FROM md.${tablaCentrosDe(p.tablaPoliza)} WHERE btrim(c1) = $1 AND btrim(c2) = $2 AND btrim(c3) = $3 AND btrim(c4) = $4`,
      [x.concepto, x.departamento, x.proyecto, x.periodo])).rows;
    if (a === null || a === undefined || r.length !== 1) { no.push(`kdcn26 ${llaveCelda(x)}: sin una sola celda`); continue; }
    if (cent(r[0].c7) !== a - cent(x.importe)) no.push(`kdcn26 ${llaveCelda(x)}: quedó ${cent(r[0].c7)}, se esperaba ${a - cent(x.importe)} (en centavos)`);
  }
  // ── 7 · kdxg: el cargo del mes baja el total; el sin IVA, sólo si este gasto lo sumó (D8) ──────────────────────────
  const cc = columnaCargoKdxg(m.mes);
  const cs = columnaCargoSinIvaKdxg(m.mes);
  const xg = (await c.query(
    `SELECT ${cc}::text cargo, ${cs}::text sin_iva FROM md.kdxg WHERE btrim(c1) = 'PESOS' AND btrim(c2) = $1 AND btrim(c3) = $2`, [suc, p.acreedor])).rows;
  if (!antes.kdxg || xg.length !== 1) no.push(`kdxg ${p.acreedor}: sin una sola fila`);
  else {
    if (cent(xg[0].cargo) !== antes.kdxg.cargo - cent(p.total)) no.push(`kdxg ${cc}: quedó ${cent(xg[0].cargo)}, se esperaba ${antes.kdxg.cargo - cent(p.total)} (en centavos)`);
    const sinIva = p.sinIva === null ? 0 : cent(p.sinIva);
    if (cent(xg[0].sin_iva) !== antes.kdxg.sinIva - sinIva) no.push(`kdxg ${cs}: quedó ${cent(xg[0].sin_iva)}, se esperaba ${antes.kdxg.sinIva - sinIva} (D8)`);
    if (p.sinIva === null && antes.kdxg.sinIva < 0) avisos.push(`kdxg ${cs} del acreedor ${p.acreedor} ya venía negativo (${antes.kdxg.sinIva}): AUD-DAT.48, D8b`);
  }
  // ── Los permisos que la cancelación usa (el adaptador ya los preguntó antes de empezar) ────────────────────────────
  for (const x of permisosDeLaCancelacion(p.tablaPoliza)) {
    permisos[x.que] = (await c.query(`SELECT (${x.expr}) AS ok`)).rows[0].ok === true;
    if (!permisos[x.que]) no.push(`falta permiso: ${x.que}`);
  }
  return {
    fallas: no, avisos,
    revisado: { tipo: w.tipo, sentencias: w.sentencias.length, cuentas: m.kdc126.length, celdas: m.kdcn26.length, permisos, contador },
  };
}
