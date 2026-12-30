import type { PoolClient } from 'pg';

import { columnasKdc126, tablaCuentasDe } from '../shared/kepler-contable';
import { CAPTURISTA_SUITE, POLIZA_INGRESOS, SERIE_COBRO, TIPO_COBRO_TERMINAL } from './cobro.armador';
import type { EscrituraCobroKepler } from './kepler-cobro-sink.adapter';

/**
 * `[CB.103]` **Lo que el ensayo del cobro revisa antes de deshacer.** Corre DENTRO de la transacción del adaptador real,
 * después de que `confirmar` hizo los `INSERT` en `md` y sumó `kdc126`, y antes del `ROLLBACK` (en el lugar de
 * `cerrar`). A diferencia del ensayo del traspaso, aquí la escritura **sí se ejerce** contra el Kepler vivo —permisos,
 * llaves, tipos y el efecto en los saldos— y se lee de vuelta de las tablas reales; nada sobrevive al `ROLLBACK`.
 *
 * NO escribe nada. Devuelve lo que no es como Kepler lo deja (medido sobre los cobros de noviembre).
 */

/** Lo que vale `kdc126` ANTES de la suma del cobro, por cuenta y columna (los dos juegos del mes). */
export type Kdc126Antes = Record<string, Record<string, number>>;

/** Lee las columnas del mes de `kdc126` que el cobro va a mover. Se llama ANTES de `confirmar`. */
export async function leerKdc126(c: PoolClient, w: EscrituraCobroKepler): Promise<Kdc126Antes> {
  const k = columnasKdc126(w.plan.kdc126.mes);
  const cols = [...k.cargo, ...k.abono];
  const out: Kdc126Antes = {};
  for (const m of w.plan.kdc126.movimientos) {
    const r = await c.query(`SELECT ${cols.map((x) => `${x}::numeric AS ${x}`).join(', ')} FROM md.${tablaCuentasDe(w.plan.tablaPoliza)} WHERE btrim(c1) = $1`, [m.cuenta]);
    if (r.rowCount === 1) out[m.cuenta] = Object.fromEntries(cols.map((x) => [x, Number(r.rows[0][x])]));
  }
  return out;
}

const r2 = (n: unknown): number => Math.round(Number(n) * 100) / 100;

export async function revisarEscrituraCobro(
  c: PoolClient, w: EscrituraCobroKepler, antes: Kdc126Antes,
): Promise<{ fallas: string[]; revisado: Record<string, unknown> }> {
  const no: string[] = [];
  const { plan } = w;
  const terminal = w.tipo === TIPO_COBRO_TERMINAL;
  const doc = [w.sucursal, w.tipo, SERIE_COBRO, w.folio];

  // ── kdm1: UN documento con ese folio, el nuestro, con lo que decidió el armador ──────────────────────────────
  const h = (await c.query(
    `SELECT to_char(c9, 'YYYY-MM-DD') c9, to_char(c68, 'YYYY-MM-DD') c68, btrim(c69) c69, btrim(c10) c10, btrim(c11) c11,
            btrim(c12) c12, c16::numeric c16, c42::numeric c42, btrim(c43) c43, btrim(c67) c67, btrim(coalesce(c24, '')) c24,
            btrim(coalesce(c45, '')) c45
       FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`, doc)).rows;
  if (h.length !== 1) no.push(`kdm1 trae ${h.length} documentos U-A-${w.tipo} ${w.folio}: se esperaba uno (el nuestro)`);
  const H = h[0] ?? {};
  const k1 = plan.kdm1;
  for (const col of ['c9', 'c68', 'c69', 'c10', 'c11', 'c12', 'c43', 'c67', ...(terminal ? ['c24', 'c45'] : [])]) {
    if (String(H[col] ?? '') !== String(k1[col] ?? '')) no.push(`kdm1.${col} = «${H[col]}» y el plan dice «${k1[col]}»`);
  }
  if (r2(H.c16) !== r2(plan.total) || r2(H.c42) !== r2(plan.total)) no.push(`kdm1 importe c16 ${H.c16} / c42 ${H.c42} ≠ ${plan.total}`);
  if (H.c67 !== CAPTURISTA_SUITE) no.push(`kdm1.c67 = ${H.c67}: la Suite firma como ${CAPTURISTA_SUITE}`);

  // ── El contador: avanzó a folio+1 ─────────────────────────────────────────────────────────────────────────────
  const cont = (await c.query(`SELECT c4::text c4 FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [w.contador])).rows[0];
  if (!cont || Number(cont.c4) !== Number(w.folio) + 1) no.push(`sqliov ${w.contador} = ${cont?.c4} ≠ folio+1 (${Number(w.folio) + 1})`);

  // ── kdue: UN renglón de abono en la cartera ─────────────────────────────────────────────────────────────────
  const e = (await c.query(
    `SELECT btrim(c2) c2, to_char(c7, 'YYYY-MM-DD') c7, c11::numeric c11, btrim(c16) c16, c17::numeric c17, btrim(c29) c29,
            btrim(coalesce(c18::text, '')) c18, btrim(coalesce(c22::text, '')) c22
       FROM md.kdue WHERE c1 = $1 AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`, doc)).rows;
  if (e.length !== 1) no.push(`kdue trae ${e.length} renglones del cobro: se esperaba uno`);
  const E = e[0] ?? {};
  const ku = plan.kdue;
  for (const col of ['c2', 'c7', 'c16', 'c29', ...(terminal ? ['c18', 'c22'] : [])]) {
    if (String(E[col] ?? '') !== String(ku[col] ?? '')) no.push(`kdue.${col} = «${E[col]}» y el plan dice «${ku[col]}»`);
  }
  if (r2(E.c11) !== r2(plan.total) || r2(E.c17) !== r2(plan.total)) no.push(`kdue importe c11 ${E.c11} / c17 ${E.c17} ≠ ${plan.total}`);

  // ── kdm5: una aplicación por documento, en orden ─────────────────────────────────────────────────────────────
  const m = (await c.query(
    `SELECT c7::int c7, btrim(c8) c8, c9::int c9, c10::int c10, btrim(c11) c11, c12::numeric c12, c13::numeric c13, btrim(c14) c14
       FROM md.kdm5 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4
      ORDER BY c7`, doc)).rows;
  if (m.length !== plan.kdm5.length) no.push(`kdm5 trae ${m.length} aplicaciones y el plan ${plan.kdm5.length}`);
  plan.kdm5.forEach((p, i) => {
    const x = m[i] ?? {};
    const quiere = `${p['c7']}|D|${p['c9']}|${p['c10']}|${p['c11']}|${r2(p['c12'])}|${r2(p['c13'])}|${p['c14']}`;
    const hay = `${x.c7}|${x.c8}|${x.c9}|${x.c10}|${x.c11}|${r2(x.c12)}|${r2(x.c13)}|${x.c14}`;
    if (quiere !== hay) no.push(`kdm5 renglón ${i + 1}: ${hay} ≠ ${quiere}`);
  });

  // ── La póliza: el número es sólo nuestro, los renglones en el orden de Kepler, c9 = c5, cuadrada ──────────────
  const t = plan.tablaPoliza;
  const p = (await c.query(
    `SELECT c10::int c10, btrim(c3) c3, btrim(c4) c4, c5::numeric c5, c9::numeric c9, btrim(c7) c7, btrim(coalesce(c23, '')) c23,
            to_char(c2, 'YYYY-MM-DD') c2, btrim(c15) || btrim(c16) || btrim(c17::text) || '-' || btrim(c18::text) || '-' || btrim(c19) doc,
            btrim(c6) c6
       FROM md.${t} WHERE c8 = $1 AND c1 = $2 ORDER BY c10`, [POLIZA_INGRESOS, w.poliza])).rows;
  const nuestro = `UA${w.tipo}-${SERIE_COBRO}-${w.folio}`;
  const ajenos = p.filter((x) => x.doc !== nuestro);
  if (ajenos.length) no.push(`la póliza ${POLIZA_INGRESOS} ${w.poliza} de ${t} trae ${ajenos.length} renglones de otro documento`);
  const mios = p.filter((x) => x.doc === nuestro);
  if (mios.length !== plan.poliza.length) no.push(`la póliza trae ${mios.length} renglones y el plan ${plan.poliza.length}`);
  plan.poliza.forEach((r, i) => {
    const x = mios[i] ?? {};
    const c7 = r.c7 === 'referencia' ? w.referencia : w.folio;
    const quiere = `${r.campos['c10']}|${r.cuenta}|${r.campos['c4']}|${r2(r.campos['c5'])}|${r2(r.campos['c5'])}|${c7}|${plan.kdm1['c9']}`;
    const hay = `${x.c10}|${x.c3}|${x.c4}|${r2(x.c5)}|${r2(x.c9)}|${x.c7}|${x.c2}`;
    if (quiere !== hay) no.push(`póliza renglón ${i + 1}: ${hay} ≠ ${quiere}`);
    if (r.campos['c23'] !== undefined && x.c23 !== r.campos['c23']) no.push(`póliza renglón ${i + 1}: c23 «${x.c23}» ≠ «${r.campos['c23']}»`);
  });
  const cargo = mios.filter((x) => x.c4 === 'C').reduce((s, x) => s + Math.round(Number(x.c5) * 100), 0);
  const abono = mios.filter((x) => x.c4 === 'A').reduce((s, x) => s + Math.round(Number(x.c5) * 100), 0);
  if (cargo !== abono || cargo !== Math.round(plan.total * 100)) no.push(`póliza descuadrada: cargo ${cargo / 100}, abono ${abono / 100}, total ${plan.total}`);

  // ── kdc126: subió EXACTAMENTE lo de la póliza, en los dos juegos ──────────────────────────────────────────────
  const k = columnasKdc126(plan.kdc126.mes);
  const kdc126: Record<string, unknown> = {};
  for (const mv of plan.kdc126.movimientos) {
    const a = antes[mv.cuenta];
    const r = await c.query(
      `SELECT ${[...k.cargo, ...k.abono].map((x) => `${x}::numeric AS ${x}`).join(', ')} FROM md.${tablaCuentasDe(t)} WHERE btrim(c1) = $1`, [mv.cuenta]);
    if (!a || r.rowCount !== 1) { no.push(`kdc126 de la cuenta ${mv.cuenta}: ${r.rowCount} filas`); continue; }
    const delta = (col: string): number => r2(Number(r.rows[0][col]) - a[col]);
    const d = { cargo: k.cargo.map(delta), abono: k.abono.map(delta) };
    kdc126[mv.cuenta] = d;
    if (d.cargo.some((x) => x !== r2(mv.cargo)) || d.abono.some((x) => x !== r2(mv.abono))) {
      no.push(`kdc126 ${mv.cuenta} subió cargo ${d.cargo.join('/')} y abono ${d.abono.join('/')}; la póliza dice ${mv.cargo} y ${mv.abono} ` +
        `(si difiere en los dos juegos por igual, pudo entrar una captura ajena entre la lectura y la suma)`);
    }
  }

  return {
    fallas: no,
    revisado: {
      documento: `${w.sucursal}/U-A-${w.tipo}/${w.folio}`, plantilla: w.plantilla, tablaBase: w.tablaBase, poliza: `${POLIZA_INGRESOS} ${w.poliza} en ${t}`,
      kdm1: H, kdue: E, kdm5: m, renglones: mios.map((x) => `${x.c10} ${x.c3} ${x.c4} ${r2(x.c5)} c7=${x.c7} c23=${x.c23}`),
      kdc126_subio: kdc126,
    },
  };
}
