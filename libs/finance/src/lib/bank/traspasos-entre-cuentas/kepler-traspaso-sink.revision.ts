import type { PoolClient } from 'pg';

import { columnasKdc126, tablaCuentasDe } from '../../shared/kepler-contable';
import type { EscrituraTraspasoKepler } from './kepler-traspaso-sink.adapter';

/**
 * `[CB.95]` **Lo que el ensayo revisa en vez de escribir.** Corre dentro de la transacción del adaptador real, en el
 * lugar de `confirmar`: lee las temporales que armó y las filas reales que el UPDATE tocaría, y devuelve lo que no
 * cuadra. NO escribe nada en `md`. Mismo criterio de «verde» que el ensayo del pago (`kepler-pago-sink.revision.ts`).
 */
export async function revisarEscrituraTraspaso(c: PoolClient, w: EscrituraTraspasoKepler): Promise<{ fallas: string[]; revisado: Record<string, unknown> }> {
  const no: string[] = [];
  const h = (await c.query(
    `SELECT c6, btrim(c2) c2, btrim(c3) c3, btrim(c4::text) c4, to_char(c9,'YYYY-MM-DD') c9, to_char(c18,'YYYY-MM-DD') c18,
            btrim(c11) c11, c16::text c16, c42::text c42, btrim(c45) c45, btrim(c47) c47, btrim(c26) c26, btrim(c67) c67,
            btrim(c48) c48, btrim(c43) c43, btrim(c24) c24, btrim(c32) c32
       FROM _h`)).rows;
  const p = (await c.query(
    `SELECT c1::int c1, to_char(c2,'YYYY-MM-DD') c2, btrim(c3) c3, btrim(c4) c4, c5::numeric c5, c9::numeric c9, btrim(c7) c7,
            btrim(c8) c8, c10::int c10, btrim(c15) c15, btrim(c16) c16, btrim(c17::text) c17, btrim(c19) c19
       FROM _p ORDER BY c10`)).rows;

  // ── kdm1: un documento, folio del CONTADOR de Kepler (> MAX, y el contador avanzó a folio+1) ─────────────────
  const max = Number((await c.query(
    `SELECT coalesce(max(c6::int), 0) m FROM md.kdm1 WHERE c1=$1 AND c2='N' AND c3='A' AND btrim(c4::text)='26' AND btrim(c5::text)='1'`,
    [w.sucursal])).rows[0].m);
  if (h.length !== 1) no.push(`_h trae ${h.length} filas: se esperaba un documento`);
  const H = h[0] ?? {};
  if (H.c6 !== w.folio) no.push(`kdm1.c6 ${H.c6} ≠ folio ${w.folio}`);
  if (Number(w.folio) <= max) no.push(`folio ${w.folio} ≤ MAX existente (${max}): chocaría con un folio ya usado`);
  const contador = `KFNA2601.${w.sucursal}`;
  const cont = (await c.query(`SELECT c4::text c4 FROM md.sqliov WHERE c1=$1 AND c2=0 AND c3=0`, [contador])).rows[0];
  if (!cont || Number(cont.c4) !== Number(w.folio) + 1) no.push(`sqliov.c4 (${contador}) = ${cont?.c4} ≠ folio+1 (${Number(w.folio) + 1}): el contador no avanzó`);
  const k1 = w.plan.kdm1;
  if (`${H.c2}-${H.c3}-${H.c4}` !== 'N-A-26') no.push(`el documento es ${H.c2}-${H.c3}-${H.c4}, no N-A-26`);
  if (H.c9 !== k1['c9'] || H.c18 !== k1['c18']) no.push(`fechas c9 ${H.c9} / c18 ${H.c18} ≠ ${k1['c9']}`);
  if (Number(H.c16) !== Number(k1['c16']) || Number(H.c42) !== Number(H.c16)) no.push(`importe c16 ${H.c16} / c42 ${H.c42}`);
  if (H.c45 !== k1['c45'] || H.c47 !== k1['c47']) no.push(`cuentas ${H.c45}→${H.c47} ≠ ${k1['c45']}→${k1['c47']}`);
  if (H.c26 !== w.plan.marca) no.push(`marca c26 ${H.c26} ≠ ${w.plan.marca}`);
  if (H.c67 !== 'SUITE' || H.c48 !== 'SUITE') no.push(`c67 ${H.c67} / c48 ${H.c48}`);
  if (H.c43 !== 'N') no.push(`c43 ${H.c43}`);
  if (H.c11 !== k1['c11']) no.push(`referencia ${H.c11} ≠ ${k1['c11']}`);
  if (!H.c32) no.push('sin beneficiario (c32): la plantilla venía vacía');

  // ── La póliza: MAX+1 del mes, dos renglones (abono y cargo a la 102), cuadrada, con el documento ───────────────
  const maxPol = Number((await c.query(`SELECT coalesce(max(c1), 0)::int m FROM md.${w.tablaPoliza} WHERE c8='E'`)).rows[0].m);
  if (w.poliza !== maxPol + 1 || p.some((x) => x.c1 !== w.poliza)) no.push(`póliza ${w.poliza} ≠ MAX+1 (${maxPol + 1})`);
  if (p.length !== 2) no.push(`la póliza trae ${p.length} renglones: se esperaban 2`);
  if (p.map((x) => `${x.c10}${x.c4}${x.c3}`).join(',') !== '1A102,2C102') no.push(`renglones ${p.map((x) => `${x.c10}${x.c4}${x.c3}`).join(',')} ≠ 1A102,2C102`);
  const cargo = p.filter((x) => x.c4 === 'C').reduce((s, x) => s + Math.round(Number(x.c5) * 100), 0);
  const abono = p.filter((x) => x.c4 === 'A').reduce((s, x) => s + Math.round(Number(x.c5) * 100), 0);
  if (cargo !== abono || abono !== Math.round(Number(k1['c16']) * 100)) no.push(`póliza descuadrada (cargo ${cargo / 100}, abono ${abono / 100})`);
  if (p.some((x) => x.c2 !== w.plan.poliza.fecha || x.c8 !== 'E' || x.c19 !== w.folio || `${x.c15}${x.c16}${x.c17}` !== 'NA26')) {
    no.push('algún renglón de la póliza no trae la fecha, el tipo E o el documento N-A-26 con su folio');
  }

  // ── El acumulado: exactamente una fila de la 102 ───────────────────────────────────────────────────────────
  const k = columnasKdc126(w.plan.acumulados.mes);
  const acum: Record<string, unknown> = {};
  for (const m of w.plan.acumulados.cuentas) {
    const r = await c.query(`SELECT ${k.cargo[0]}::text cargo, ${k.abono[0]}::text abono FROM md.${tablaCuentasDe(w.tablaPoliza)} WHERE btrim(c1)=$1`, [m.cuenta]);
    if (r.rowCount !== 1) no.push(`kdc126 de la cuenta ${m.cuenta}: ${r.rowCount} filas`);
    acum[`kdc126_${m.cuenta}`] = r.rows[0] ?? null;
  }

  // ── Los permisos que la escritura de verdad pide (el ensayo no los ejerce: termina en ROLLBACK) ────────────────
  const pide: [string, string, string | null][] = [
    ['md.kdm1', 'INSERT', null], [`md.${w.tablaPoliza}`, 'INSERT', null],
    ['md.sqliov', 'SELECT', null], ['md.sqliov', 'UPDATE', 'c4'],
    ...[...k.cargo, ...k.abono].map((col): [string, string, string] => [`md.${tablaCuentasDe(w.tablaPoliza)}`, 'UPDATE', col]),
  ];
  const permisos: Record<string, boolean> = {};
  for (const [tabla, priv, col] of pide) {
    const ok = col
      ? (await c.query(`SELECT has_column_privilege($1, $2, $3) ok`, [tabla, col, priv])).rows[0].ok
      : (await c.query(`SELECT has_table_privilege($1, $2) ok`, [tabla, priv])).rows[0].ok;
    permisos[`${priv} ${tabla}${col ? `(${col})` : ''}`] = ok;
    if (!ok) no.push(`sin permiso: ${priv} ${tabla}${col ? `(${col})` : ''}`);
  }
  acum['permisos'] = permisos;

  return { fallas: no, revisado: { tablaPoliza: w.tablaPoliza, folio: w.folio, poliza: w.poliza, kdm1: { ...H, c32: H.c32 ? '(de la plantilla)' : '' }, renglones: p, acumulados_hoy: acum } };
}
