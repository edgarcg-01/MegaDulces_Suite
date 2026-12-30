import type { PoolClient } from 'pg';

import { tablaCuentasDe } from '../shared/kepler-contable';
import { FORMA_NOTA, POLIZA_FORMA_A, TIPO_NOTA } from './nota-kepler.armador';
import type { EscrituraNotaKepler } from './kepler-nota-sink.adapter';

/**
 * `[ECA.11]` R0 — **Lo que el ensayo de `md` revisa en vez de escribir la nota.** Corre dentro de la transacción del
 * escritor real, en el lugar de `confirmar`: lee las temporales (`_h0`/`_h` la nota, `_e` su renglón D, `_f` las
 * aplicaciones, `_m5` los renglones, `_p` la póliza), el contador ya avanzado, las facturas y los acumulados que va a
 * tocar, y los permisos que pide escribir DE VERDAD (`has_*_privilege`). NO escribe nada en `md`.
 *  · `fallas`   — lo que no cuadra: el verde exige cero;
 *  · `avisos`   — lo que no impide escribir pero una persona debe saber;
 *  · `revisado` — lo que vio.
 */
export async function revisarEscrituraNota(c: PoolClient, w: EscrituraNotaKepler): Promise<{ fallas: string[]; avisos: string[]; revisado: Record<string, unknown> }> {
  const no: string[] = [];
  const avisos: string[] = [];
  const cent = (v: unknown) => Math.round(Number(v) * 100);
  const plan = w.plan;
  const total = plan.acumulados.abonoAcreedor;

  // ── La nota: el clon de la plantilla, con lo que el armador decide ────────────────────────────────────────────────
  const h = (await c.query(
    `SELECT btrim(c1) c1, c2, c3, c4::text c4, c5::text c5, btrim(c6) c6, to_char(c9, 'YYYY-MM-DD') c9, btrim(c10) c10, btrim(c11) c11,
            btrim(c12) c12, c14::text c14, c15::text c15, c16::text c16, c42::text c42, btrim(c24) c24, btrim(c31) c31, btrim(c43) c43,
            btrim(c67) c67, to_char(c68, 'YYYY-MM-DD') c68, btrim(c32) c32 FROM _h`)).rows;
  if (h.length !== 1) no.push(`_h trae ${h.length} filas: se esperaba una`);
  const H = h[0] ?? {};
  if (H.c1 !== w.sucursal || H.c6 !== w.folio || H.c2 !== 'X' || H.c3 !== 'D' || H.c4 !== String(TIPO_NOTA) || H.c5 !== w.serie) {
    no.push(`llave ${H.c1}/${H.c2}-${H.c3}-${H.c4}-${H.c5}/${H.c6} ≠ ${w.sucursal}/X-D-55-${w.serie}/${w.folio}`);
  }
  for (const col of ['c9', 'c10', 'c11', 'c12', 'c24', 'c31', 'c32', 'c43', 'c67', 'c68'] as const) {
    if (String(H[col] ?? '') !== String(plan.kdm1[col] ?? '').trim()) no.push(`nota ${col} = «${H[col]}», el plan dice «${plan.kdm1[col]}»`);
  }
  if (H.c31 !== FORMA_NOTA) no.push(`c31 = «${H.c31}», una nota es «${FORMA_NOTA}»`);
  for (const col of ['c16', 'c42'] as const) if (cent(H[col]) !== cent(total)) no.push(`nota ${col} = ${H[col]} ≠ total ${total}`);
  if (cent(H.c14) !== cent(plan.kdm1['c14']) || cent(H.c15) !== cent(plan.kdm1['c15'])) no.push(`IVA/IEPS ${H.c14}/${H.c15} ≠ ${plan.kdm1['c14']}/${plan.kdm1['c15']}`);
  // Lo que no decide el armador se queda como en la plantilla, que capturó una persona.
  const cols = async (t: string) => (await c.query(
    `SELECT a.attname AS n FROM pg_attribute a WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`, [t])).rows.map((x) => x.n as string);
  const propias = new Set<string>([...Object.keys(plan.kdm1), 'c6']);
  const copiadas = (await cols('_h')).filter((x) => !propias.has(x));
  const igual = (await c.query(`SELECT ${copiadas.map((x) => `(h.${x} IS NOT DISTINCT FROM s.${x}) AS ${x}`).join(', ')} FROM _h h, _h0 s`)).rows[0] as Record<string, boolean> | undefined;
  const distintas = copiadas.filter((x) => igual?.[x] !== true);
  if (distintas.length) no.push(`columnas de la nota que debían copiarse de la plantilla y cambiaron: ${distintas.join(', ')}`);
  // `c19` y `c20` se copian de la plantilla y no se sabe qué guardan: vacías en 351 y 377 de las 385 notas medidas.
  const pl = (await c.query(`SELECT btrim(coalesce(c19, '')) c19, btrim(coalesce(c20, '')) c20 FROM _h0`)).rows[0] ?? {};
  if (pl.c19 || pl.c20) avisos.push(`la plantilla trae c19 «${pl.c19}» y c20 «${pl.c20}»; casi todas las notas los llevan vacíos (351 y 377 de 385): elegir otra plantilla`);

  // ── Su renglón de cuentas por pagar (D) ───────────────────────────────────────────────────────────────────────────
  const e = (await c.query(`SELECT btrim(c1) c1, btrim(c2) c2, c3, c4::text c4, btrim(c6) c6, c11::text c11, c17::text c17, c20::text c20, btrim(c16) c16 FROM _e`)).rows;
  if (e.length !== 1) no.push(`_e trae ${e.length} filas: se esperaba una`);
  const E = e[0] ?? {};
  if (E.c1 !== w.sucursal || E.c2 !== plan.acumulados.acreedor || E.c3 !== 'D' || E.c4 !== String(TIPO_NOTA) || E.c6 !== w.folio) no.push(`kdxe llave ${E.c1}/${E.c2}/${E.c3}/${E.c4}/${E.c6}`);
  if (cent(E.c11) !== cent(total) || cent(E.c17) !== cent(total)) no.push(`kdxe c11 ${E.c11} / c17 ${E.c17} ≠ total ${total}`);
  if (cent(E.c20) !== 0) no.push(`kdxe c20 = ${E.c20}: la nota se aplica completa`);

  // ── Aplicaciones y renglones: una por factura, suman el total ────────────────────────────────────────────────────
  const f = (await c.query(`SELECT btrim(c6) c6, c4::text c4, btrim(c9) c9, c10::text c10 FROM _f`)).rows;
  if (f.length !== plan.kdxf.length) no.push(`_f trae ${f.length} aplicaciones; el plan ${plan.kdxf.length}`);
  if (f.some((x) => x.c6 !== w.folio || x.c4 !== String(TIPO_NOTA))) no.push('una aplicación no es de esta nota');
  if (f.reduce((s, x) => s + cent(x.c10), 0) !== cent(total)) no.push('las aplicaciones no suman el total de la nota');
  const m5 = Number((await c.query(`SELECT count(*)::int n FROM _m5 WHERE btrim(c6) = $1 AND c4 = ${TIPO_NOTA}`, [w.folio])).rows[0].n);
  if (m5 !== plan.kdm5.length) no.push(`_m5 trae ${m5} renglones de la nota; el plan ${plan.kdm5.length}`);
  for (const s of plan.saldos) {
    const saldo = (await c.query(
      `SELECT c20::text s FROM md.kdxe WHERE btrim(c1) = $1 AND btrim(c2) = $2 AND c3 = 'A' AND btrim(c4::text) = $3 AND btrim(c5::text) = $4 AND c6 = $5`,
      [s.almacen, s.acreedor, String(s.tipo), String(s.subtipo), s.folio])).rows;
    if (saldo.length !== 1) no.push(`la factura ${s.tipo}-${s.subtipo}-${s.folio} aparece ${saldo.length} veces`);
    else if (cent(saldo[0].s) < cent(s.menos)) no.push(`la factura ${s.tipo}-${s.subtipo}-${s.folio} debe ${saldo[0].s} y la nota le aplica ${s.menos}`);
  }

  // ── La póliza: D, forma A, su número y que cuadre ───────────────────────────────────────────────────────────────
  const p = (await c.query(
    `SELECT c1::int c1, to_char(c2, 'YYYY-MM-DD') c2, btrim(c3) c3, c4, c5::text c5, c9::text c9, c8, btrim(coalesce(c23, '')) c23, btrim(c40) c40,
            btrim(c15) c15, btrim(c16) c16, c17::text c17, c18::text c18, btrim(c19) c19, btrim(c14) c14, c10::int c10 FROM _p ORDER BY c10`)).rows;
  if (p.length !== plan.poliza.renglones.length) no.push(`_p trae ${p.length} renglones; el plan ${plan.poliza.renglones.length}`);
  let cargos = 0, abonos = 0;
  for (const r of p) {
    if (r.c1 !== w.poliza || r.c8 !== 'D' || r.c2 !== plan.poliza.fecha || r.c15 !== 'X' || r.c16 !== 'D' || r.c17 !== String(TIPO_NOTA) || r.c18 !== w.serie || r.c19 !== w.folio || r.c14 !== w.sucursal) {
      no.push(`renglón ${r.c10} de la póliza: ${r.c1}/${r.c8}/${r.c2}/${r.c15}-${r.c16}-${r.c17}-${r.c18}/${r.c19}/${r.c14}`);
    }
    if (cent(r.c9) !== POLIZA_FORMA_A.c9 || r.c23 !== POLIZA_FORMA_A.c23 || r.c40 !== POLIZA_FORMA_A.c40) no.push(`renglón ${r.c10} no es forma A (c9 ${r.c9}, c23 «${r.c23}», c40 «${r.c40}»)`);
    if (r.c4 === 'C') cargos += cent(r.c5); else if (r.c4 === 'A') abonos += cent(r.c5); else no.push(`renglón ${r.c10}: lado «${r.c4}»`);
  }
  if (cargos !== cent(total) || abonos !== cent(total)) no.push(`la póliza no cuadra: cargos ${cargos / 100}, abonos ${abonos / 100}, total ${total}`);
  const max = Number((await c.query(`SELECT coalesce(max(c1), 0)::int m FROM md.${w.tablaPoliza} WHERE c8 = 'D'`)).rows[0].m);
  if (w.poliza !== max + 1) no.push(`número de póliza ${w.poliza} ≠ MAX+1 (${max + 1})`);

  // ── Los acumulados que se van a tocar ────────────────────────────────────────────────────────────────────────────
  for (const m of plan.acumulados.cuentas) {
    const n = Number((await c.query(`SELECT count(*)::int n FROM md.${tablaCuentasDe(w.tablaPoliza)} WHERE btrim(c1) = $1`, [m.cuenta])).rows[0].n);
    if (n !== 1) no.push(`kdc126: la cuenta ${m.cuenta} trae ${n} filas`);
  }
  const xg = Number((await c.query(`SELECT count(*)::int n FROM md.kdxg WHERE btrim(c1) = 'PESOS' AND btrim(c2) = $1 AND btrim(c3) = $2`,
    [w.sucursal, plan.acumulados.acreedor])).rows[0].n);
  if (xg > 1) no.push(`kdxg: el acreedor ${plan.acumulados.acreedor} trae ${xg} filas propias en ${w.sucursal}`);
  if (xg === 0) avisos.push(`kdxg: el acreedor ${plan.acumulados.acreedor} no tenía movimientos en ${w.sucursal}; su acumulado NACE con esta nota`);

  // ── El folio y el contador ───────────────────────────────────────────────────────────────────────────────────────
  const ct = w.contador;
  const ahora = (await c.query(`SELECT btrim(c4) c4 FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [ct.llave])).rows[0]?.c4;
  if (ahora !== ct.contadorNuevo) no.push(`el contador ${ct.llave} quedó en ${ahora}, se esperaba ${ct.contadorNuevo}`);
  if (Number(w.folio) !== Math.max(Number(ct.contadorAntes), ct.maximo + 1)) no.push(`folio ${w.folio} ≠ greatest(${ct.contadorAntes}, ${ct.maximo}+1)`);
  if (ct.contadorAtrasado) avisos.push(`el contador ${ct.llave} venía ATRASADO (${ct.contadorAntes} con el último folio en ${ct.maximo}): esta escritura lo repara`);

  // ── Los permisos que pide escribir de verdad (sin usarlos) ───────────────────────────────────────────────────────
  const permisos: Record<string, boolean> = {};
  const t = `md.${w.tablaPoliza}`;
  const tc = `md.${tablaCuentasDe(w.tablaPoliza)}`;
  for (const [expr, que] of [
    [`has_table_privilege(current_user, 'md.kdm1', 'INSERT') AND has_table_privilege(current_user, 'md.kdm1', 'SELECT')`, 'SELECT, INSERT md.kdm1'],
    [`has_table_privilege(current_user, 'md.kdm5', 'INSERT')`, 'INSERT md.kdm5'],
    [`has_table_privilege(current_user, 'md.kdxe', 'INSERT') AND has_column_privilege(current_user, 'md.kdxe', 'c20', 'UPDATE')`, 'INSERT, UPDATE (c20) md.kdxe'],
    [`has_table_privilege(current_user, 'md.kdxf', 'INSERT')`, 'INSERT md.kdxf'],
    [`has_table_privilege(current_user, '${t}', 'INSERT') AND has_table_privilege(current_user, '${t}', 'SELECT')`, `SELECT, INSERT ${t}`],
    [`has_table_privilege(current_user, '${tc}', 'UPDATE') AND has_table_privilege(current_user, '${tc}', 'SELECT')`, `SELECT, UPDATE ${tc}`],
    [`has_table_privilege(current_user, 'md.kdxg', 'UPDATE') AND has_table_privilege(current_user, 'md.kdxg', 'INSERT') AND has_table_privilege(current_user, 'md.kdxg', 'SELECT')`, 'SELECT, INSERT, UPDATE md.kdxg'],
    [`has_column_privilege(current_user, 'md.sqliov', 'c4', 'UPDATE')`, 'UPDATE (c4) md.sqliov'],
    [`has_table_privilege(current_user, 'md.kdxd', 'SELECT')`, 'SELECT md.kdxd'],
  ] as const) {
    permisos[que] = (await c.query(`SELECT (${expr}) AS ok`)).rows[0].ok === true;
    if (!permisos[que]) no.push(`falta permiso: ${que}`);
  }

  return {
    fallas: no, avisos,
    revisado: { nota: H, cuentaPorPagar: E, aplicaciones: f.length, poliza: { tabla: w.tablaPoliza, numero: w.poliza, renglones: p.length }, contador: { ...ct, ahora }, permisos, avisosDelArmador: plan.avisos },
  };
}
