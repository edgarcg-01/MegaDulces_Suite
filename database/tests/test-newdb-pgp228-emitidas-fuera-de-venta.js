/**
 * `[PGP.228]` — Lo que no es venta sale de los dos testigos del ingreso (anexo NF de PGP; D-NF8).
 *
 * Prueba el SQL EXACTO que aplica la migración `20261130105129_pgp228_emitidas_fuera_de_la_venta.js` (sus funciones
 * `vistaCierre` y `vistaMatch`, exportadas) y la consulta `INSOLUTO_SAT` del ajuste de abono, y los CRUZA contra la
 * regla de `libs/contracts` (`normaFiscalDelCfdi` con uso `venta`): una vista sólo puede decirlo en SQL, así que esta
 * suite es la que impide que el SQL y la regla se separen.
 *
 * Dos partes, según contra qué base corre:
 *
 *   [L] contra destino LOCAL (job `pruebas-db`), dentro de UNA transacción que se revierte: aplica las dos vistas con el
 *       cuerpo nuevo, siembra filas sintéticas en un mes pasado (2026-02) con cada caso de la norma (vigente, sin verificar, cancelada
 *       en las dos cajas, renta 606, régimen ausente, S01 global, nota de crédito, nómina, complemento y una recibida),
 *       lee como `app_runtime` y compara contra la regla fila por fila. Prueba negativa: el cuerpo de ANTES sí suma lo
 *       que no es venta. Y el complemento de pago cancelado ya no da el saldo insoluto (la caja `'Cancelado'`).
 *   [B] contra PROD, sólo lectura: el antes y el después del testigo de ventas por mes, con el cuerpo nuevo corrido como
 *       consulta (no se crea nada), y cuántas emitidas dejan el cruce CFDI por CFDI. Es la medición de la regla 15.
 */
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: {
    module: 'commonjs', target: 'es2020', esModuleInterop: true,
    experimentalDecorators: true, emitDecoratorMetadata: true,
    moduleResolution: 'node', ignoreDeprecations: '6.0',
  },
});
const ALIAS = {};
for (const m of require('fs').readFileSync(path.join(ROOT, 'tsconfig.base.json'), 'utf8')
  .matchAll(/"(@megadulces\/[^"]+)"\s*:\s*\[\s*"([^"]+)"/g)) {
  ALIAS[m[1]] = path.join(ROOT, m[2]);
}
const Module = require('module');
const resolveOriginal = Module._resolveFilename;
Module._resolveFilename = function resolver(pedido, ...resto) {
  return ALIAS[pedido] ? ALIAS[pedido] : resolveOriginal.call(this, pedido, ...resto);
};

const knexLib = require('knex');
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
// Cargar el servicio del ajuste de abono exige un secreto de firma ([AUTHZ-HARD]). En el CI no hay `.env`: sin esto la suite
// se caía al llegar al insoluto (medido en una copia limpia del PR, 11 ✓ / 1 ✗). Uno de prueba, sólo para este proceso.
process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp228-${'x'.repeat(40)}`;
const { classify, assertSafeTarget } = require('./_lib/assert-safe-target');

const MIG = require(path.join(ROOT, 'database', 'migrations-newdb', '20261130105129_pgp228_emitidas_fuera_de_la_venta.js'));
const { normaFiscalDelCfdi, detieneElRegistro } = require(path.join(ROOT, 'libs', 'contracts', 'src', 'finance', 'norma-fiscal-cfdi.contract.ts'));

const MEGA = '00000000-0000-0000-0000-00000000d01c';
const PROD_SYSTEM_ID = '7688376744939610156';
// Un mes PASADO (una póliza con fecha futura es «provisional» y no cuenta en la señal) y ≥ 2025 (lo que mira la vista).
// La base local puede traer datos reales de ese mes: por eso se comparan DIFERENCIAS (después de sembrar − antes).
const MES = '2026-02';
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

let ok = 0;
let fail = 0;
let nm = 0;
const check = (cond, label) => {
  if (cond) { ok += 1; console.log(`  ✓ ${label}`); } else { fail += 1; console.log(`  ✗ ${label}`); }
};
const noMedido = (label) => { nm += 1; console.log(`  ⚠ NO MEDIDO: ${label}`); };
const fin = () => {
  console.log(`\n${fail === 0 ? '✅' : '❌'} PGP.228 lo que no es venta sale del testigo: ${ok} ✓ / ${fail} ✗`
    + (nm ? ` · ${nm} NO MEDIDO` : '') + '\n');
  process.exit(fail === 0 ? 0 : 1);
};
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const cuerpo = (ddl) => ddl.slice(ddl.indexOf(' AS') + 3); // «CREATE OR REPLACE VIEW x AS <cuerpo>» → el SELECT

/** ¿La norma la deja ser venta? La misma pregunta que se hace en TS, sin decisiones (en venta no hay a quién pedirlas). */
const esVenta = (c) => !detieneElRegistro(normaFiscalDelCfdi({ cfdi: c, uso: 'venta', fecha_operacion: HOY, hoy: HOY, autorizaciones: [] }));

// Cada caso de la norma, con un importe distinto para que la suma diga cuáles entraron.
const U = (n) => `0C228000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CASOS = [
  { n: 1, tipo: 'I', regimen: '612', estatus: 'vigente', uso: 'G01', total: 1000, que: 'factura vigente del 612' },
  { n: 2, tipo: 'I', regimen: '612', estatus: 'desconocido', uso: 'G03', total: 200, que: 'sin verificar ante el SAT (N4 sólo avisa)' },
  { n: 3, tipo: 'I', regimen: '612', estatus: 'cancelado', uso: 'G01', total: 300, que: 'cancelada (N0)' },
  // `'Cancelado'` con mayúscula no se puede sembrar: el CHECK de `estatus_sat` sólo admite minúsculas (igual en prod). Por
  // eso la consulta del ajuste de abono que comparaba contra `'Cancelado'` no podía excluir NADA, por construcción.
  { n: 4, tipo: 'I', regimen: '612', estatus: 'en_proceso_cancelacion', uso: 'G01', total: 30, que: 'cancelación en proceso (sigue vigente)' },
  { n: 5, tipo: 'I', regimen: '606', estatus: 'vigente', uso: 'G03', total: 400, que: 'renta en 606 (N3, D-NF8)' },
  { n: 6, tipo: 'I', regimen: null, estatus: 'desconocido', uso: 'G01', total: 50, que: 'sin régimen (sin_medir: no detiene)' },
  { n: 7, tipo: 'I', regimen: ' 612 ', estatus: 'vigente', uso: 'G01', total: 5, que: 'régimen con espacios' },
  { n: 8, tipo: 'I', regimen: '612', estatus: 'vigente', uso: 'S01', total: 80, que: 'factura global S01 (en venta es lo normal)' },
  { n: 9, tipo: 'E', regimen: '612', estatus: 'vigente', uso: 'G02', total: 90, que: 'nota de crédito' },
  { n: 10, tipo: 'N', regimen: '612', estatus: 'vigente', uso: 'CN01', total: 5000, que: 'recibo de nómina' },
  { n: 11, tipo: 'P', regimen: '612', estatus: 'vigente', uso: 'CP01', total: 0, que: 'complemento de pago' },
  { n: 12, tipo: 'E', regimen: '606', estatus: 'vigente', uso: 'G02', total: 9, que: 'nota de crédito de una renta' },
  { n: 13, tipo: 'I', regimen: '612', estatus: 'vigente', uso: 'G01', total: 777, que: 'RECIBIDA (es compra, no venta)', rol: 'recibidas' },
].map((c) => ({ ...c, uuid: U(c.n), rol: c.rol ?? 'emitidas' }));

const fila = (c) => ({
  tenant_id: MEGA, uuid: c.uuid, tipo_comprobante: c.tipo, rol: c.rol, source: 'contpaqi_add', fecha: '2026-02-10 12:00:00+00',
  serie: 'ZZ', folio: String(22800 + c.n),
  emisor_rfc: c.rol === 'emitidas' ? 'MDE010101AB1' : 'PRV010101AB2', emisor_nombre: 'PGP228 PRUEBA', emisor_regimen: c.regimen,
  receptor_rfc: c.rol === 'emitidas' ? 'CLI010101AB3' : 'MDE010101AB1', receptor_nombre: 'PGP228 CLIENTE', receptor_uso_cfdi: c.uso,
  receptor_regimen: '612', metodo_pago: 'PUE', forma_pago: '01', subtotal: c.total, descuento: 0, total: c.total, estatus_sat: c.estatus,
});
const paraNorma = (c) => ({
  uuid: c.uuid, rol: c.rol, fecha: '2026-02-10', estatus_sat: c.estatus, metodo_pago: 'PUE', forma_pago: '01',
  receptor_uso_cfdi: c.uso, receptor_regimen: '612', emisor_regimen: c.regimen, emisor_rfc: 'MDE010101AB1', tipo_comprobante: c.tipo,
});

async function local(urlAdmin) {
  console.log(`\n[L] Contra destino local, en una transacción que se revierte: el mes ${MES}, con filas sintéticas`);
  assertSafeTarget('test-newdb-pgp228-emitidas-fuera-de-venta', { url: urlAdmin });
  const admin = knexLib({ client: 'pg', connection: urlAdmin, pool: { min: 0, max: 1 } });
  try {
    const { rows: [s] } = await admin.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (s.id === PROD_SYSTEM_ID) throw new Error('el destino «local» es PRODUCCIÓN. Me niego.');
    for (const [esq, t] of [['fiscal', 'cfdis'], ['analytics', 'gl_polizas'], ['analytics', 'gl_poliza_lines'], ['kepler_ods', 'kdm1']]) {
      if (!(await admin.schema.withSchema(esq).hasTable(t))) { noMedido(`${esq}.${t} no existe en este destino`); return; }
    }
    const trx = await admin.transaction();
    try {
      const comoRuntime = async (fn) => {
        await trx.raw('SET LOCAL ROLE app_runtime');
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [MEGA]);
        try { return await fn(); } finally { await trx.raw('RESET ROLE'); }
      };
      const aplicar = async (cierre, match) => {
        await trx.raw(cierre);
        await trx.raw(match);
        for (const v of ['analytics.v_contpaqi_cierre_mensual', 'analytics.v_cfdi_emitido_match']) {
          await trx.raw(`ALTER VIEW ${v} SET (security_invoker = true)`);
          await trx.raw(`GRANT SELECT ON ${v} TO app_runtime`);
        }
      };
      const NUEVO = () => aplicar(MIG.vistaCierre(MIG.TESTIGO_VENTAS, MIG.FUENTE_VENTAS), MIG.vistaMatch(MIG.CRUCE_VENTAS));
      const ANTES = () => aplicar(MIG.vistaCierre('', MIG.FUENTE_ANTES), MIG.vistaMatch(''));
      /** Lo que la vista dice del mes como `app_runtime`. Sin fila (mes sin pólizas) = 0: lo que cuenta es la diferencia. */
      const leer = () => comoRuntime(async () => {
        const v = (await trx.raw(
          `SELECT familia, testigo::float8 AS testigo, senal::float8 AS senal, cobertura::float8 AS cobertura, testigo_fuente
             FROM analytics.v_contpaqi_cierre_mensual WHERE anio_mes = ? AND familia IN ('ventas', 'compras')`, [MES])).rows;
        const m = (await trx.raw(`SELECT uuid, veredicto FROM analytics.v_cfdi_emitido_match WHERE uuid = ANY(?)`, [CASOS.map((c) => c.uuid)])).rows;
        const de = (f) => v.find((x) => x.familia === f) ?? { testigo: 0, senal: 0, cobertura: null, testigo_fuente: null };
        return { ventas: de('ventas'), compras: de('compras'), cruce: new Set(m.map((x) => x.uuid)) };
      });

      // La póliza va ANTES de la línea base: el mes sólo existe en la vista si tiene pólizas, y sin ella la línea base
      // daría cero y la diferencia arrastraría todo lo que la base ya tenía de ese mes.
      const pol = { tenant_id: MEGA, source: 'contpaqi', ejercicio: 2026, periodo: 2, tipo_pol: '3', folio: '922801' };
      await trx('analytics.gl_polizas').insert({ ...pol, anio_mes: MES, fecha: '2026-02-10', concepto: 'PGP228 VENTAS', cargos: 1000, abonos: 1000, num_lines: 2 });

      // ── La línea base de cada cuerpo, ANTES de sembrar los CFDI ──
      await NUEVO();
      const b1 = await leer();
      await ANTES();
      const b0 = await leer();

      // Siembra con postgres (salta el RLS: siembra, no prueba).
      await trx('fiscal.cfdis').insert(CASOS.map(fila));
      await trx('analytics.gl_poliza_lines').insert([[1, '1050001', 'C'], [2, '4010001', 'A']]
        .map(([num_movto, cuenta, cargo_abono]) => ({ ...pol, num_movto, cuenta, cargo_abono, importe: 1000, anio_mes: MES })));
      // Dos complementos de la MISMA factura: la parcialidad 2 (la última) está cancelada.
      // La serie del CFDI es sucursal + doc_code de Kepler (`serieCfdiDe`): sucursal 99 sintética, documento UD0801.
      const nodo = (p, insoluto) => `<cfdi:Comprobante><pago20:Pagos><pago20:Pago><pago20:DoctoRelacionado IdDocumento="X" Serie="99UD0801" Folio="228001" NumParcialidad="${p}" ImpSaldoAnt="1000.00" ImpPagado="500.00" ImpSaldoInsoluto="${insoluto}"/></pago20:Pago></pago20:Pagos></cfdi:Comprobante>`;
      await trx('fiscal.cfdis').insert([[21, 1, '500.00', 'vigente', '2026-02-11'], [22, 2, '0.00', 'cancelado', '2026-02-12']]
        .map(([n, p, ins, est, f]) => ({ ...fila({ ...CASOS[0], n, uuid: U(n), tipo: 'P', total: 0, estatus: est }), fecha: `${f} 12:00:00+00`, xml: nodo(p, ins) })));
      check(true, `sembrado: ${CASOS.length} CFDI (uno por caso de la norma), una póliza de ventas de $1,000 y dos complementos`);

      // ── Lo que dice la regla, caso por caso ──
      const emitidas = CASOS.filter((c) => c.rol === 'emitidas');
      const ventaRegla = emitidas.filter((c) => c.tipo === 'I' && esVenta(paraNorma(c)));
      const cruceRegla = new Set(emitidas.filter((c) => ['I', 'E'].includes(c.tipo) && esVenta(paraNorma(c))).map((c) => c.uuid));
      const esperado = r2(ventaRegla.reduce((s, c) => s + c.total, 0));
      check(ventaRegla.map((c) => c.n).join(',') === '1,2,4,6,7,8',
        'la regla TS: son venta la vigente, la sin verificar, la de cancelación en proceso, la sin régimen, la de espacios y la S01 global'
        + ` (${ventaRegla.map((c) => c.n).join(',')})`);

      // ── DESPUÉS: el cuerpo que aplica la migración ──
      await NUEVO();
      const d = await leer();
      const dv = r2(d.ventas.testigo - b1.ventas.testigo);
      check(dv === esperado, `⭐ el testigo de ventas crece exactamente lo que la regla llama venta: +$${dv} = $${esperado}`);
      check(r2(d.ventas.senal - b1.ventas.senal) === 1000 && d.ventas.testigo > 0
        && Math.abs(d.ventas.cobertura - Math.round((d.ventas.senal / d.ventas.testigo) * 10000) / 10000) < 0.00005,
      `y la cobertura es la señal contra ese testigo (${d.ventas.cobertura})`);
      check(/facturas de venta \(con impuestos\)/.test(String(d.ventas.testigo_fuente)) && String(d.ventas.testigo_fuente).length <= 50,
        `la etiqueta que ve la pantalla dice qué suma y que va con impuestos («${d.ventas.testigo_fuente}»)`);
      const dc = r2(d.compras.testigo - b1.compras.testigo);
      check(dc === 777, `el testigo de COMPRAS no se tocó: la recibida suma igual (+$${dc})`);
      const sobran = [...d.cruce].filter((u) => !cruceRegla.has(u));
      const faltan = [...cruceRegla].filter((u) => !d.cruce.has(u));
      check(sobran.length === 0 && faltan.length === 0,
        `⭐ el cruce CFDI por CFDI publica exactamente lo que la regla llama venta (I y E): ${d.cruce.size} = ${cruceRegla.size}`
        + (sobran.length || faltan.length ? ` — sobran ${sobran.join(',')} · faltan ${faltan.join(',')}` : ''));
      check(!d.cruce.has(U(5)) && !d.cruce.has(U(3)) && !d.cruce.has(U(12)) && d.cruce.has(U(9)) && d.cruce.has(U(4)),
        'la renta 606, su nota y la cancelada ya no están en el cruce; la nota del 612 y la de cancelación en proceso sí');

      // ── Prueba negativa: el cuerpo de ANTES sí suma lo que no es venta ──
      await ANTES();
      const a = await leer();
      const todo = r2(emitidas.reduce((s, c) => s + c.total, 0));
      const da = r2(a.ventas.testigo - b0.ventas.testigo);
      check(da === todo && todo !== esperado,
        `negativa: con el cuerpo de antes el testigo suma TODAS las emitidas, nómina y notas incluidas (+$${da} = $${todo})`);
      check(a.cruce.has(U(5)) && a.cruce.has(U(3)), 'negativa: con el cuerpo de antes la renta y la cancelada sí estaban en el cruce');
      check(r2(a.compras.testigo) === r2(d.compras.testigo),
        `el testigo de COMPRAS es el mismo con el cuerpo nuevo y con el de antes ($${r2(d.compras.testigo)})`);

      // ── El ajuste de abono: el saldo insoluto ante el SAT no sale de un complemento cancelado ──
      const AJ = require(path.join(ROOT, 'libs', 'finance', 'src', 'lib', 'customer-ledger', 'ajuste-abono.service.ts'));
      const { INSOLUTO_SAT } = AJ;
      const VIEJO = INSOLUTO_SAT.replace("lower(coalesce(c.estatus_sat, '')) NOT LIKE 'cancel%'", "coalesce(c.estatus_sat, '') <> 'Cancelado'");
      // GOTCHAS §71: en un SQL de knex.raw no va ni un `?` fuera de los parámetros. `:{0,1}` es `:?` sin el signo.
      const CON_SIGNO = INSOLUTO_SAT.replace(':{0,1}DoctoRelacionado', ':?DoctoRelacionado');
      check(VIEJO !== INSOLUTO_SAT && CON_SIGNO !== INSOLUTO_SAT && !/\?/.test(INSOLUTO_SAT.replace(/\|\| \? \|\||= \?/g, '')),
        'la consulta del insoluto trae los dos arreglos y no le queda ningún «?» fuera de sus 3 parámetros');
      const insoluto = (sql) => comoRuntime(async () => (await trx.raw(sql, ['228001', '99UD0801', '228001'])).rows[0]?.insoluto ?? null);
      // El método REAL, el que guarda el insoluto en el registro del ajuste: atrapa el error y devuelve null.
      const avisos = [];
      const svc = new AJ.AjusteAbonoService(null, null);
      svc.logger = { warn: (m) => avisos.push(m), log: () => undefined, error: () => undefined, debug: () => undefined };
      const metodo = await comoRuntime(() => svc.medirInsolutoSat(trx, '99', [{ docCode: 'UD0801', folio: '228001' }]));
      check(metodo === 500 && avisos.length === 0,
        `⭐ medirInsolutoSat (el método real) da el insoluto del último complemento VIGENTE: $${metodo}, sin avisos (${avisos.length})`);
      const viejo = await insoluto(VIEJO);
      check(viejo === 0, `negativa: con 'Cancelado' en mayúscula la cancelada contaba y el insoluto daba $${viejo}`);
      let error = null;
      try { await insoluto(CON_SIGNO); } catch (e) { error = e; }
      check(/Expected 3 bindings, saw 4/.test(String(error && error.message)),
        `negativa: con «:?» en la expresión regular, knex lo cuenta como parámetro y la consulta truena («${String(error && error.message).slice(0, 40)}»)`);
    } finally {
      await trx.rollback();
    }
    const resto = await admin('fiscal.cfdis').where({ tenant_id: MEGA }).where('uuid', 'like', '0C228000-%').count({ n: '*' });
    check(Number(resto[0].n) === 0, 'la transacción se revirtió: no quedó nada sembrado');
  } finally {
    await admin.destroy();
  }
}

async function soloLectura(url) {
  console.log('\n[B] Contra PROD, sólo lectura: el antes y el después del testigo de ventas (el cuerpo nuevo como consulta)');
  const pool = knexLib({
    client: 'pg', connection: url,
    pool: { min: 0, max: 1, afterCreate: (c, done) => c.query('SET default_transaction_read_only = on', (e) => done(e, c)) },
  });
  try {
    await pool.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true), set_config('statement_timeout', '120000', true)`, [MEGA]);
      const q = (ddl) => `SELECT anio_mes, testigo::float8 AS testigo, cobertura::float8 AS cobertura FROM (${cuerpo(ddl)}) v
                           WHERE familia = 'ventas' AND anio_mes >= '2025-01' ORDER BY 1`;
      const antes = (await trx.raw(q(MIG.vistaCierre('', MIG.FUENTE_ANTES)))).rows;
      const despues = new Map((await trx.raw(q(MIG.vistaCierre(MIG.TESTIGO_VENTAS, MIG.FUENTE_VENTAS)))).rows.map((r) => [r.anio_mes, r]));
      let sube = 0;
      console.log('    mes       testigo antes      → después            cobertura');
      for (const a of antes) {
        const d = despues.get(a.anio_mes);
        if (d && d.testigo > a.testigo + 0.005) sube += 1;
        console.log(`    ${a.anio_mes}  $${r2(a.testigo).toLocaleString('es-MX').padStart(15)} → $${r2(d && d.testigo).toLocaleString('es-MX').padStart(15)}   ${a.cobertura} → ${d && d.cobertura}`);
      }
      check(antes.length > 12, `el cierre de ventas tiene ${antes.length} meses medidos desde 2025-01`);
      check(sube === 0, 'quitar lo que no es venta nunca sube el testigo de un mes');
      const fuera = (await trx.raw(
        `SELECT CASE WHEN lower(coalesce(estatus_sat, '')) LIKE 'cancel%' THEN 'cancelada' ELSE 'otro régimen' END AS porque,
                count(*)::int AS n, round(sum(total), 2)::float8 AS monto
           FROM fiscal.cfdis
          WHERE rol = 'emitidas' AND tipo_comprobante IN ('I', 'E') AND fecha >= TIMESTAMPTZ '2026-01-01 00:00:00+00'
            AND NOT (${MIG.ES_VENTA()})
          GROUP BY 1 ORDER BY 1`)).rows;
      console.log(`    salen del cruce CFDI por CFDI en 2026: ${fuera.map((f) => `${f.porque} ${f.n} ($${f.monto})`).join(' · ') || 'ninguna'}`);
      check(true, 'medido sin crear nada (transacción de sólo lectura)');
    });
  } finally {
    await pool.destroy();
  }
}

(async () => {
  const url = process.env.DATABASE_URL_NEW;
  const k = classify(url).kind;
  if (k === 'local') await local(url);
  else if (k === 'prod') await soloLectura(url);
  else noMedido(`destino ${k}: ni local ni prod — no se corre`);
  fin();
})().catch((e) => {
  console.log(`  ✗ excepción: ${e && e.message}`);
  fail += 1;
  fin();
});
