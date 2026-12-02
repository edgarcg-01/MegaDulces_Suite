/**
 * `[CB.92]` + `[CB.93]` LOS TRASPASOS ENTRE CUENTAS PROPIAS QUE EL BANCO YA MOVIÓ, Y CUÁLES TIENE KEPLER — el detector
 * (`bank/traspasos-entre-cuentas`) y el emparejador único (`contpaqi/traspasos.ts`), los módulos TS reales, contra prod
 * en SÓLO LECTURA. Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md.
 *
 *   A. CONTROL — los dos traspasos con los que Francisco pidió el módulo (2026-12-01): Santander 1604 → 2169, $530,000,
 *      del 19-nov, y BanBajío 3660 → 2169, $45,000, del 13-nov. Los dos salen `en_kepler` con su `N-A-26`.
 *   B. ⭐ EL TESTIGO ES KEPLER — una persona teclea cada `N-A-26` a mano, sin ver el detector. En noviembre:
 *      · cada `N-A-26` del mes queda explicado (en un par, en una pierna suelta, o con una cuenta sin descarga): ninguno
 *        «sin movimiento en el banco»;
 *      · hasta el último día que Kepler tiene completo, cada par con evidencia tiene su `N-A-26` (precisión del
 *        detector contra lo que un humano capturó).
 *   C. NEGATIVA (placebo) — las entradas corridas 7 días: los pares con evidencia caen a casi nada. Si el detector
 *      casara por importe, el placebo casaría decenas.
 *   D. Lo que falta en Kepler hoy: se publica (la métrica de la fase), no se afirma.
 *   Sin la descarga de prod (CI): NO MEDIDO, nunca verde.
 */
const path = require('path');
const fs = require('fs');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
require('ts-node').register({
  transpileOnly: true, skipProject: true,
  compilerOptions: { module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0' },
});
{
  const ts = require('typescript');
  const RAIZ = path.resolve(__dirname, '..', '..');
  const cfg = ts.parseConfigFileTextToJson('tsconfig.base.json', fs.readFileSync(path.join(RAIZ, 'tsconfig.base.json'), 'utf8')).config;
  const paths = cfg.compilerOptions.paths || {};
  const Module = require('module');
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) {
    return orig.call(this, paths[req] ? path.join(RAIZ, paths[req][0]) : req, ...rest);
  };
}
const LIB = path.resolve(__dirname, '../../libs/finance/src/lib');
const { leerEntradaDeTraspasos, detectarEnRango } = require(path.join(LIB, 'bank/traspasos-entre-cuentas/traspasos.query.ts'));
const { alcanzaParaEscribir } = require(path.join(LIB, 'bank/traspasos-entre-cuentas/detector.ts'));

const T = '00000000-0000-0000-0000-00000000d01c';
const RANGO = { desde: '2026-11-01', hasta: '2026-11-30' };
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };
const knex = require('knex')(require('../knexfile-newdb.js').development);
const salir = async () => {
  await knex.destroy();
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
};
const soloLectura = (fn) => knex.transaction(async (trx) => {
  await trx.raw('SET TRANSACTION READ ONLY');
  await trx.raw('SET LOCAL statement_timeout = 120000');
  await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
  return fn(trx);
});
const $ = (n) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const masDias = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

(async () => {
  console.log('\n[CB.92 + CB.93] Traspasos entre cuentas propias: el banco contra Kepler (prod, sólo lectura)');
  let entrada;
  const t0 = Date.now();
  try {
    entrada = await soloLectura((trx) => leerEntradaDeTraspasos(trx, T, RANGO));
  } catch (e) {
    noMedido(`no se pudo leer la descarga ni Kepler: ${e.message}`);
    return salir();
  }
  const ms = Date.now() - t0;
  const conDescarga = entrada.cuentas.filter((c) => c.descarga_desde && c.descarga_desde <= RANGO.hasta && c.descarga_hasta >= RANGO.desde);
  if (entrada.renglones.length < 500 || conDescarga.length < 5 || !entrada.kepler.length) {
    noMedido(`sin la descarga de noviembre de prod (renglones ${entrada.renglones.length}, cuentas con descarga ${conDescarga.length}, N-A-26 ${entrada.kepler.length})`);
    return salir();
  }
  const d = detectarEnRango(entrada, RANGO);
  console.log(`  · leído en ${ms} ms: ${entrada.renglones.length} renglones de ${conDescarga.length} cuentas, ${entrada.kepler.length} N-A-26`);
  console.log(`  · ${JSON.stringify(d.resumen)}`);

  // ── A. CONTROL ────────────────────────────────────────────────────────────────────────────────────────────────
  console.log('\n  A. Los dos traspasos de las capturas de Kepler');
  const busca = (o, de, imp, f) => d.traspasos.find((t) => t.origen.etiqueta === o && t.destino.etiqueta === de && t.importe === imp && t.fecha === f);
  const t1 = busca('1604', '2169', 530000, '2026-11-19');
  ok(t1 && t1.estado === 'en_kepler' && t1.kepler.folio === '0001324',
    `Santander 1604 → 2169, $530,000, 19-nov: ${t1 ? `${t1.estado} ${t1.kepler?.folio ?? ''} (evidencia ${t1.evidencia}, llave ${t1.llave})` : 'NO DETECTADO'}`);
  const t2 = busca('3660', '2169', 45000, '2026-11-13');
  ok(t2 && t2.estado === 'en_kepler' && t2.kepler.folio === '0001316',
    `BanBajío 3660 → 2169, $45,000, 13-nov: ${t2 ? `${t2.estado} ${t2.kepler?.folio ?? ''} (evidencia ${t2.evidencia}, llave ${t2.llave})` : 'NO DETECTADO'}`);
  const devuelto = d.sueltas.find((s) => s.etiqueta === '3660' && s.fecha === '2026-11-13' && s.importe === 45000);
  ok(devuelto && devuelto.motivo === 'devuelta', `ese día 3660 mandó otro de $45,000 que el banco regresó: ${devuelto ? devuelto.motivo : 'no aparece'}`);

  // ── B. KEPLER ES EL TESTIGO ───────────────────────────────────────────────────────────────────────────────────
  console.log('\n  B. Kepler, tecleado a mano, como testigo');
  const delMes = entrada.kepler.filter((k) => k.fecha >= RANGO.desde && k.fecha <= RANGO.hasta);
  const enPar = new Set(d.traspasos.filter((t) => t.kepler).map((t) => t.kepler.folio));
  const enSuelta = new Set(d.sueltas.filter((s) => s.kepler).map((s) => s.kepler.folio));
  const solo = d.solo_en_kepler;
  const sinBanco = solo.filter((k) => k.motivo === 'sin_movimiento_en_el_banco');
  ok(delMes.length === enPar.size + enSuelta.size + solo.length,
    `los ${delMes.length} N-A-26 de noviembre se reparten sin repetirse: ${enPar.size} en par + ${enSuelta.size} en pierna suelta + ${solo.length} sin descarga`);
  ok(sinBanco.length === 0, `ningún N-A-26 queda «sin movimiento en el banco» (${sinBanco.map((k) => `${k.folio} ${k.origen}→${k.destino} ${$(k.importe)}`).join(', ') || 'ninguno'})`);
  const ultimoKepler = delMes.map((k) => k.fecha).sort().pop();
  const hastaKepler = d.traspasos.filter((t) => t.fecha <= ultimoKepler && t.evidencia > 0);
  const conDoc = hastaKepler.filter((t) => t.estado === 'en_kepler');
  const precision = hastaKepler.length ? conDoc.length / hastaKepler.length : 0;
  ok(hastaKepler.length >= 30 && precision >= 0.95,
    `hasta el ${ultimoKepler} (el último día que Kepler tiene), ${conDoc.length} de ${hastaKepler.length} pares con evidencia tienen su N-A-26 (${(precision * 100).toFixed(1)} %)`);
  for (const t of hastaKepler.filter((x) => x.estado !== 'en_kepler')) {
    console.log(`      sin N-A-26: ${t.fecha} ${t.origen.etiqueta}→${t.destino.etiqueta} ${$(t.importe)} (${t.estado}, evidencia ${t.evidencia})`);
  }

  // ── C. NEGATIVA: el placebo ───────────────────────────────────────────────────────────────────────────────────
  // Medido el 2026-12-01: con llave, 0 a +2, +3, +7 y +14 días; con evidencia, 8 · 4 · 3 · 1 — traspasos semanales del
  // mismo importe entre las mismas dos cuentas, que se citan (la cita no sabe de fechas; la ventana de 1 día sí).
  console.log('\n  C. Placebo: las entradas corridas 7 y 14 días');
  const reales = d.traspasos.filter((t) => t.evidencia > 0).length;
  for (const dias of [7, 14]) {
    const corridas = { ...entrada, renglones: entrada.renglones.map((r) => (Number(r.entra) > 0 ? { ...r, fecha: masDias(r.fecha, dias) } : r)) };
    const p = detectarEnRango(corridas, RANGO);
    const conEvidencia = p.traspasos.filter((t) => t.evidencia > 0);
    ok(conEvidencia.filter((t) => t.llave).length === 0, `+${dias} días: ningún par comparte llave (${conEvidencia.filter((t) => t.llave).length})`);
    ok(reales >= 50 && conEvidencia.length <= reales * 0.05,
      `+${dias} días: ${conEvidencia.length} pares con evidencia contra ${reales} reales (≤ 5 %)`);
  }

  // ── D. Lo que falta en Kepler (la métrica de la fase) ─────────────────────────────────────────────────────────
  console.log('\n  D. Lo que el banco movió y Kepler no tiene');
  const falta = d.traspasos.filter((t) => t.estado === 'falta_en_kepler');
  ok(falta.every((t) => alcanzaParaEscribir(t.evidencias) && t.origen.clave_kepler && t.destino.clave_kepler),
    `los ${falta.length} «falta en Kepler» (${$(d.resumen.importe_falta_en_kepler)}) nombran la cuenta o comparten llave, y tienen las dos claves`);
  console.log(`      por confirmar ${d.resumen.por_confirmar} · atraso mediano de la captura ${d.resumen.atraso_mediano} días · `
    + `sueltas ${d.resumen.sueltas} · devueltas ${d.resumen.devueltas} · genéricas sin pareja ${d.resumen.genericas_sin_pareja}`);
  ok(ms < 15000, `la lectura del mes tarda ${ms} ms (< 15 s)`);

  // ── E. [CB.99] El historial: el libro de Tesorería antes de la descarga ───────────────────────────────────────
  console.log('\n  E. El historial (ene–oct, libro de Tesorería) contra Kepler');
  const HIST = { desde: '2026-01-01', hasta: '2026-10-31' };
  let eh;
  const tH = Date.now();
  try {
    eh = await soloLectura((trx) => leerEntradaDeTraspasos(trx, T, HIST));
  } catch (e) {
    noMedido(`no se pudo leer el historial: ${e.message}`);
    return salir();
  }
  const msH = Date.now() - tH;
  const h = detectarEnRango(eh, HIST);
  console.log(`  · leído en ${msH} ms: ${eh.renglones.length} renglones; ${JSON.stringify(h.resumen)}`);
  // Los meses que Kepler tiene completos (medido: abril, mayo y junio son los que faltan).
  const completo = (t) => !['2026-04', '2026-05', '2026-06'].includes(t.fecha.slice(0, 7));
  const escribibles = h.traspasos.filter((t) => completo(t) && alcanzaParaEscribir(t.evidencias));
  const conDocumento = escribibles.filter((t) => t.estado === 'en_kepler');
  const precisionH = escribibles.length ? conDocumento.length / escribibles.length : 0;
  ok(escribibles.length >= 800 && precisionH >= 0.97,
    `en los meses completos, ${conDocumento.length} de ${escribibles.length} pares que la Suite escribiría sola tienen su N-A-26 con las mismas cuentas (${(precisionH * 100).toFixed(1)} %)`);
  const debiles = h.traspasos.filter((t) => !alcanzaParaEscribir(t.evidencias));
  ok(debiles.every((t) => t.estado !== 'falta_en_kepler'),
    `ninguno de los ${debiles.length} pares con sólo el banco nombrado o la marca de Tesorería queda «por escribir»`);
  const conflictos = h.traspasos.filter((t) => t.estado === 'kepler_con_otra_cuenta');
  ok(conflictos.every((t) => t.kepler_distinto && (t.kepler_distinto.origen === t.origen.clave_kepler) !== (t.kepler_distinto.destino === t.destino.clave_kepler)),
    `los ${conflictos.length} con Kepler de otra cuenta comparten exactamente una cuenta con su N-A-26: ${conflictos.map((t) => `${t.fecha} ${t.origen.etiqueta}→${t.destino.etiqueta} vs ${t.kepler_distinto.folio} ${t.kepler_distinto.origen}→${t.kepler_distinto.destino}`).join(' · ')}`);
  const corridasH = { ...eh, renglones: eh.renglones.map((r) => (Number(r.entra) > 0 ? { ...r, fecha: masDias(r.fecha, 28) } : r)) };
  const ph = detectarEnRango(corridasH, HIST);
  const realesH = h.traspasos.filter((t) => alcanzaParaEscribir(t.evidencias)).length;
  const placeboH = ph.traspasos.filter((t) => alcanzaParaEscribir(t.evidencias)).length;
  ok(placeboH <= realesH * 0.05, `placebo +28 días: ${placeboH} pares que se escribirían solos contra ${realesH} reales (≤ 5 %)`);
  ok(msH < 60000, `la lectura de diez meses tarda ${msH} ms (< 60 s)`);
  return salir();
})().catch(async (e) => { console.error(e); fail++; await salir(); });
