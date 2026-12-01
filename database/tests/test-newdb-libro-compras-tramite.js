/* eslint-disable no-console */
/**
 * `[LC.17]` — Candado del TRÁMITE de «Movimientos no asociados»: los tres endpoints que
 * ESCRIBEN (`generar`, `estado`, y el registro de facturas que hace `generar`) más la descarga.
 *
 * ⛔⛔ Regla 13 de `CLAUDE.md`: un endpoint que escribe no está probado hasta que una prueba lo
 * ejerció contra una base REAL con el payload de la pantalla. Hasta LC.17 estos tres no tenían
 * ninguna: `test-newdb-libro-compras-caratula.js` revisa esquema y texto del código, y
 * `test-newdb-libro-compras-txt.js` sólo el layout.
 *
 * Lo que motivó LC.17, medido en prod el 2026-10-21:
 *   · el complemento de 2026-07 seguía `generado` con su TXT en formato LEGADO (P=147/M=211) y
 *     la descarga lo servía tal cual — ContPAQi lo rechaza;
 *   · `generar` no registraba las facturas incluidas por default, así que la puerta exacta
 *     «ya se entregó» no las veía y el mes las volvía a ofrecer (doble registro);
 *   · `generar` regeneraba encima de una entrega, y `marcar` aceptaba cualquier salto.
 *
 * Dos modos, según contra qué base corre (y lo dice):
 *   destino LOCAL (job `pruebas-db`) → COMPLETO: siembra un mes 2031-03 con postgres, ejerce el
 *     servicio real como `app_runtime` (RLS activo) con el payload de la pantalla, y limpia.
 *   destino PROD → SÓLO LECTURA: las corridas reales de 2026-06/07 se declaran no entregables y
 *     las guardas rechazan ANTES de escribir (la sesión es read-only: si escribieran, fallaría).
 *     Lo demás se declara NO MEDIDO.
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
// Los alias salen del tsconfig y no de una lista a mano: platform-core importa subrutas
// (`@megadulces/contracts/authz/permissions`) que una lista de dos se perdía.
const ALIAS = {};
const fs = require('fs');
for (const m of fs.readFileSync(path.join(ROOT, 'tsconfig.base.json'), 'utf8')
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
// [PGP.227] platform-core no carga sin un secreto de firma, y el job `pruebas-db` no trae uno: la suite moría al crear
// el servicio («[AUTHZ-HARD] JWT_SECRET no está definido») y en el CI no pasaba de la siembra. Uno de prueba, sólo para
// este proceso (el mismo patrón que las suites de ALC y CGA.72).
process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-lc17-${'x'.repeat(40)}`;
const { classify, assertSafeTarget } = require('./_lib/assert-safe-target');

const SRC = path.join(ROOT, 'libs', 'finance', 'src', 'lib', 'purchase-book');
const MEGA = '00000000-0000-0000-0000-00000000d01c';
const MES = '2031-03';
const RFC = 'LCX170101AAA';
const SUF = '9990017';
// [LC.18] Un proveedor con cuenta pero SIN libro reciente, y uno NUEVO sin cuenta en el mapa.
const RFC_SIN_HIST = 'LCY170101AAA';
const SUF_SIN_HIST = '9990027';
const RFC_NUEVO = 'LCZ170101AAA';
const SUF_NUEVO = '9990037';
const UUIDS = [
  '1C170000-0000-4000-8000-000000000001', '1C170000-0000-4000-8000-000000000002',
  '1C170000-0000-4000-8000-000000000003', '1C170000-0000-4000-8000-000000000004',
];
// [LC.19.6] Otro mes, sin corrida, para «preparar»: un proveedor con UNA cuenta de nombre idéntico
// (se asigna sola) y uno con DOS cuentas del mismo nombre (no se adivina).
const MES2 = '2031-04';
const RFC_AUTO = 'LCA190101AAA';
const SUF_AUTO = '9990047';
const RFC_DOBLE = 'LCD190101AAA';
const SUF_DOBLE = ['9990057', '9990067'];
const UUIDS2 = ['1C190000-0000-4000-8000-000000000001', '1C190000-0000-4000-8000-000000000002'];
// [PGP.227] Dos facturas del proveedor CON historial fuera de la norma fiscal: una S01 y una con régimen 601.
const UUIDS_NF = ['1C227000-0000-4000-8000-000000000001', '1C227000-0000-4000-8000-000000000002'];
// `EstatusService` (libs/fiscal) sólo consulta al SAT lo que trae emisor, RECEPTOR y total: sin el receptor la siembra
// no se podía verificar y [1c] daba «pidió 0» (y [2] se caía con «sin verificar ante el SAT»).
const RFC_RECEPTOR = 'LCR170101AAA';

let ok = 0;
let fail = 0;
let nm = 0;
const check = (cond, label) => {
  if (cond) { ok += 1; console.log(`  ✓ ${label}`); } else { fail += 1; console.log(`  ✗ ${label}`); }
};
const noMedido = (label) => { nm += 1; console.log(`  ⚠ NO MEDIDO: ${label}`); };
const silencio = { log() {}, warn() {}, error() {}, debug() {} };
const fin = () => {
  console.log(`\n${fail === 0 ? '✅' : '❌'} LC.17 trámite de no asociados: ${ok} ✓ / ${fail} ✗`
    + (nm ? ` · ${nm} NO MEDIDO` : '') + '\n');
  process.exit(fail === 0 ? 0 : 1);
};

/** El servicio REAL, con un `TenantKnex` mínimo: una transacción con el tenant puesto. */
function servicio(pool, satPort) {
  const { PurchaseBookService } = require(path.join(SRC, 'purchase-book.service.ts'));
  const tk = {
    run: async (cb) => pool.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [MEGA]);
      return cb(trx);
    }),
  };
  const ctx = { get: () => ({ userId: null, tenantId: MEGA }), requireTenantId: () => MEGA };
  // [LC.19.1] El 4.º argumento es el port del SAT (@Optional): sin él, el libro no puede verificar.
  const svc = new PurchaseBookService(tk, ctx, undefined, satPort);
  svc.logger = silencio;
  return svc;
}

/** Corre `fn` y devuelve el error (o null). Para afirmar un rechazo con su mensaje. */
async function rechazo(fn) {
  try { await fn(); return null; } catch (e) { return e; }
}
const msg = (e) => String((e && (e.response?.message || e.message)) || '');

async function soloLectura(url) {
  console.log('\n[modo SÓLO LECTURA — destino prod]');
  const pool = knexLib({
    client: 'pg', connection: url,
    pool: { min: 0, max: 2, afterCreate: (c, d) => c.query('SET default_transaction_read_only = on', (e) => d(e, c)) },
  });
  try {
    const svc = servicio(pool);
    const { vigenciaArchivo, construirTxt } = require(path.join(SRC, 'poliza-txt.ts'));

    console.log('\n[0] La vigencia, sobre un archivo que el emisor escribe HOY');
    const nuevo = construirTxt('20310331', 2, 'CANDADO', [
      { cuenta: '5010000001', referencia: 'A1', abono: false, importe: 10, concepto: '' },
      { cuenta: '2120000001', referencia: 'A1', abono: true, importe: 10, concepto: '' },
    ]);
    check(vigenciaArchivo(nuevo).vigente === true, 'el archivo del emisor actual es entregable');
    const legado = nuevo.split('\r\n').map((l) => (l.startsWith('M1') ? `M ${l.slice(2)}` : l)).join('\r\n');
    check(vigenciaArchivo(legado).vigente === false, '⛔ prueba negativa: con la etiqueta legada «M » deja de ser entregable');
    check(vigenciaArchivo(null).vigente === false, 'sin contenido no es entregable');

    const runs = await pool('finance.purchase_book_runs')
      .where({ tenant_id: MEGA, tipo: 'complemento' }).whereIn('anio_mes', ['2026-06', '2026-07'])
      .whereNull('deleted_at').select('anio_mes', 'estado');
    const jul = runs.find((r) => r.anio_mes === '2026-07');
    const jun = runs.find((r) => r.anio_mes === '2026-06');

    if (jul && jul.estado === 'generado') {
      console.log('\n[1] 2026-07: el TXT guardado tiene el formato legado');
      const d = await svc.getMes('2026-07', 'complemento');
      check(d.run && d.run.archivo_vigente === false, 'la pantalla recibe archivo_vigente = false');
      check(/formato anterior/.test(String(d.run && d.run.archivo_motivo)), `y el motivo: «${String(d.run && d.run.archivo_motivo).slice(0, 60)}…»`);
      check(d.run && !('archivo_contenido' in d.run), 'la pantalla ya no recibe los ~77 KB del archivo');
      const e1 = await rechazo(() => svc.obtenerArchivo('2026-07', 'complemento'));
      check(e1 && /formato anterior/.test(msg(e1)), 'la descarga lo rechaza en vez de servirlo');
      const e2 = await rechazo(() => svc.marcar('2026-07', 'entregado', { tipo: 'complemento', entregado_a: 'candado' }));
      check(e2 && /no se puede marcar entregado/.test(msg(e2)), 'y no se puede marcar entregado (rechaza antes de escribir)');
      const e3 = await rechazo(() => svc.marcar('2026-07', 'aplicado', { tipo: 'complemento' }));
      check(e3 && /no se puede pasar de generado a aplicado/.test(msg(e3)), '⛔ generado → aplicado se rechaza (nadie lo entregó)');
    } else {
      noMedido(`2026-07 ya no está en generado (${jul ? jul.estado : 'sin corrida'}): se regeneró o se movió`);
    }

    if (jun && jun.estado === 'generado') {
      console.log('\n[2] 2026-06: la firma sin el archivo');
      const d = await svc.getMes('2026-06', 'complemento');
      check(d.run && d.run.archivo_vigente === false && /firma/.test(String(d.run.archivo_motivo)),
        'archivo_vigente = false, por la firma sin contenido');
      const e = await rechazo(() => svc.marcar('2026-06', 'entregado', { tipo: 'complemento' }));
      check(e && /no se puede marcar entregado/.test(msg(e)), 'no se puede marcar entregado sin archivo');
    } else {
      noMedido(`2026-06 ya no está en generado (${jun ? jun.estado : 'sin corrida'})`);
    }

    console.log('\n[3] LC.18 — proveedor nuevo: sugerir y asignar su cuenta');
    // BOMBONELYZ entró al libro manual de ago y sep-2026 con la cuenta 2120000562, que no
    // estaba en el mapa: es el caso real que motivó el alta.
    const nuevoRfc = 'BBD250118K92';
    const yaMapeado = await pool('finance.gl_supplier_accounts')
      .where({ tenant_id: MEGA }).whereRaw('upper(rfc) = ?', [nuevoRfc]).whereNull('deleted_at').first();
    if (yaMapeado) {
      noMedido(`${nuevoRfc} ya está en el mapa (${yaMapeado.cuenta_proveedor}): alguien la asignó; la sugerencia no se mide`);
    } else {
      const sg = await svc.sugerirCuenta(nuevoRfc);
      const top = sg.candidatas[0];
      check(top && top.cuenta === '2120000562', `sugiere 2120000562 primero para ${sg.nombre} (dio ${top ? `${top.cuenta} ${top.nombre} · ${top.razon}` : 'nada'})`);
    }
    // Los rechazos se prueban con un RFC que NO esté en el mapa (si BOMBONELYZ ya se asignó, su
    // rechazo sería «ya tiene la cuenta» antes de llegar a los demás frenos).
    const { rows: libres } = await pool.raw(
      `SELECT DISTINCT f.emisor_rfc AS rfc FROM fiscal.cfdis f
        WHERE f.tenant_id = ? AND f.rol = 'recibidas' AND f.fecha >= '2026-09-01'
          AND f.emisor_rfc ~ '^[A-Z&]{3}[0-9]{6}[A-Z0-9]{3}$'
          AND NOT EXISTS (SELECT 1 FROM finance.gl_supplier_accounts a WHERE a.tenant_id = f.tenant_id
                          AND a.deleted_at IS NULL AND upper(a.rfc) = upper(f.emisor_rfc))
        LIMIT 1`, [MEGA]);
    const rfcLibre = libres[0] && libres[0].rfc;
    let e = await rechazo(() => svc.asignarCuenta(rfcLibre, '2129999999'));
    check(e && /no existe en ContPAQi/.test(msg(e)), `asignar una cuenta que no existe en ContPAQi se rechaza (${rfcLibre})`);
    e = await rechazo(() => svc.asignarCuenta(rfcLibre, '2120000020'));
    check(e && /ya es del RFC/.test(msg(e)), 'asignar la cuenta de OTRO proveedor se rechaza (2120000020 es de GIS020419575)');
    e = await rechazo(() => svc.asignarCuenta('NO-ES-RFC', '2120000562'));
    check(e && /RFC inválido/.test(msg(e)), 'un RFC mal formado se rechaza');
    e = await rechazo(() => svc.asignarCuenta(rfcLibre, '5020000562'));
    check(e && /empieza con 212/.test(msg(e)), 'una cuenta que no es de proveedor (502…) se rechaza');
    if (yaMapeado) {
      e = await rechazo(() => svc.asignarCuenta(nuevoRfc, '2120000563'));
      check(e && /ya tiene la cuenta/.test(msg(e)), `${nuevoRfc} ya asignado: cambiarle la cuenta desde aquí se rechaza`);
    }

    console.log('\n[4] LC.18 — octubre-2026, el mes que toca armar');
    const t0 = Date.now();
    const oct = await svc.getMes('2026-10', 'complemento');
    const ms = Date.now() - t0;
    check(oct.cuentas_impuesto && oct.cuentas_impuesto.desde === '2026-09' && oct.cuentas_impuesto.iva.cuenta === '1060000000',
      `IVA/IEPS a las cuentas del libro de sep-2026 (${oct.cuentas_impuesto && oct.cuentas_impuesto.iva.cuenta} / ${oct.cuentas_impuesto && oct.cuentas_impuesto.ieps.cuenta})`);
    const sinHist = oct.facturas.filter((f) => f.cuenta_existe && !f.ya_en_poliza && !f.en_libro_reciente);
    check(sinHist.length > 0 && sinHist.every((f) => !f.incluida && /no entró al libro/.test(String(f.motivo_exclusion))),
      `las ${sinHist.length} de proveedores sin libro reciente no entran solas, y dicen por qué`);
    check(oct.facturas.filter((f) => f.incluida).every((f) => r2c(f.base_exenta + f.subtotal16 + f.ieps + f.iva) === r2c(f.total)),
      'cada factura incluida cuadra: 501 + 502 + IEPS + IVA = total');
    check(ms < 1000, `el mes abre en ${ms} ms (< 1 s, medido desde la prueba con red incluida)`);
    // [LC.19.1] Lo que no consta vigente ante el SAT es BLOQUEANTE, y el conteo viaja a la pantalla.
    const octSin = oct.facturas.filter((f) => f.incluida && f.estatus_sat !== 'vigente' && f.estatus_sat !== 'cancelado');
    const bloqSat = oct.bloqueantes.some((b) => /sin verificar ante el SAT/.test(b));
    check(octSin.length === oct.resumen.sin_verificar_sat && bloqSat === (octSin.length > 0),
      `LC.19.1: ${octSin.length} de ${oct.resumen.incluidas} marcadas sin verificar ante el SAT → bloqueante ${bloqSat ? 'presente' : 'ausente'}, resumen.sin_verificar_sat = ${oct.resumen.sin_verificar_sat}`);
    // [LC.19.2] Se exige que esté MEDIDA (con hora), no que esté fresca: una caída real del feed
    // se ve en la pantalla como bloqueo, y no es un defecto del código.
    const fr = oct.frescura;
    check(fr && fr.inputs.length === 2 && fr.inputs.every((i) => !!i.at),
      `LC.19.2: la frescura de las 2 fuentes está medida (${fr ? fr.inputs.map((i) => `${i.key} ${i.status} hace ${i.age_human}`).join(' · ') : 'sin frescura'})`);
    // [LC.21] Dos implementaciones de «qué entra»: el SQL del rail y el getMes del detalle. Tienen
    // que dar lo mismo en cada mes, con las decisiones a mano incluidas (oct-2026 tiene 2
    // desmarcadas a mano: con la fórmula vieja la tarjeta decía 277 y el mes 275).
    const rail = await svc.listNoAsociados();
    const dif = [];
    for (const m of rail.slice(0, 6)) {
      const dm = await svc.getMes(m.anio_mes, 'complemento');
      if (dm.resumen.incluidas !== m.entran || Math.abs(dm.resumen.total - m.monto_entran) >= 0.01) {
        dif.push(`${m.anio_mes}: tarjeta ${m.entran} vs mes ${dm.resumen.incluidas}`);
      }
    }
    check(dif.length === 0, `⭐ LC.21: la tarjeta del rail = el chip del mes en los ${Math.min(6, rail.length)} meses más nuevos${dif.length ? ` — ${dif.join(' · ')}` : ''}`);
    const sinPort = await servicio(pool).verificarSat('2026-10', 'complemento');
    check(sinPort.disponible === false && sinPort.consultados === 0 && sinPort.restantes === 0,
      `sin el port del SAT no consulta nada y lo DECLARA (disponible=false; ${sinPort.por_verificar} por verificar), no las da por vigentes`);

    noMedido('generar · registrar las facturas · entregar · cancelar · aplicar · asignar cuenta: contra prod no se escribe desde una prueba — corre completo en `pruebas-db`');
  } finally {
    await pool.destroy();
  }
}
const r2c = (n) => Math.round(Number(n) * 100) / 100;

async function completo(urlAdmin, urlRuntime) {
  console.log('\n[modo COMPLETO — destino local]');
  assertSafeTarget('test-newdb-libro-compras-tramite', { url: urlAdmin });
  assertSafeTarget('test-newdb-libro-compras-tramite', { url: urlRuntime });
  const admin = knexLib({ client: 'pg', connection: urlAdmin, pool: { min: 0, max: 2 } });
  const runtime = knexLib({ client: 'pg', connection: urlRuntime, pool: { min: 0, max: 3 } });
  const LATIDOS = ['contpaqi_add_cfdis', 'feed_contpaqi'];
  let latidosPrevios = null;
  const restaurarLatidos = async () => {
    if (!latidosPrevios) return;
    await admin('analytics.cron_runs').where({ tenant_id: MEGA }).whereIn('job_key', LATIDOS).del();
    if (latidosPrevios.length) await admin('analytics.cron_runs').insert(latidosPrevios);
  };
  const limpiar = async () => {
    const ids = (await admin('finance.purchase_book_runs').where({ tenant_id: MEGA, anio_mes: MES }).select('id')).map((r) => r.id);
    if (ids.length) await admin('finance.purchase_book_run_items').whereIn('run_id', ids).del();
    await admin('finance.purchase_book_runs').where({ tenant_id: MEGA, anio_mes: MES }).del();
    await admin('fiscal.cfdis').where({ tenant_id: MEGA }).whereIn('uuid', [...UUIDS, ...UUIDS2, ...UUIDS_NF]).del();
    if (await admin.schema.withSchema('finance').hasTable('cfdi_norm_authorizations')) {
      await admin('finance.cfdi_norm_authorizations').where({ tenant_id: MEGA }).whereIn('cfdi_uuid', UUIDS_NF.map((u) => u.toLowerCase())).del();
    }
    await admin('finance.gl_supplier_accounts').where({ tenant_id: MEGA }).whereIn('rfc', [RFC, RFC_SIN_HIST, RFC_NUEVO, RFC_AUTO, RFC_DOBLE]).del();
    await admin('analytics.gl_poliza_lines').where({ tenant_id: MEGA, source: 'contpaqi', anio_mes: '2031-02' })
      .whereIn('cuenta', [`212${SUF}`]).del();
    // [LC.19.6] La póliza «de ContPAQi» que siembra la prueba del aplicado automático (mes futuro: no hay datos reales).
    await admin('analytics.gl_poliza_lines').where({ tenant_id: MEGA, source: 'contpaqi', anio_mes: MES }).del();
    await admin('analytics.contpaqi_accounts').where({ tenant_id: MEGA })
      .whereIn('codigo', [`212${SUF_NUEVO}`, `501${SUF_NUEVO}`, `502${SUF_NUEVO}`, `212${SUF_AUTO}`, ...SUF_DOBLE.map((s) => `212${s}`)]).del();
  };
  try {
    for (const t of ['finance.purchase_book_runs', 'finance.purchase_book_run_items', 'fiscal.cfdis', 'finance.gl_supplier_accounts',
      'analytics.gl_poliza_lines', 'analytics.contpaqi_accounts', 'contpaqi.supplier_accounts', 'analytics.cron_runs']) {
      const [s, n] = t.split('.');
      if (!(await admin.schema.withSchema(s).hasTable(n))) { noMedido(`${t} no existe en este destino`); return; }
    }
    await limpiar();
    // [LC.19.2] El libro mide la edad de sus dos fuentes por el latido del carril. En un destino
    // de pruebas no corre ningún feed: se siembran frescos y al final se deja lo que había.
    latidosPrevios = await admin('analytics.cron_runs').where({ tenant_id: MEGA }).whereIn('job_key', LATIDOS).select('*');
    for (const job_key of LATIDOS) {
      await admin('analytics.cron_runs')
        .insert({ tenant_id: MEGA, job_key, label: 'candado LC.19.2', status: 'ok', last_start: admin.fn.now(), last_finish: admin.fn.now() })
        .onConflict(['tenant_id', 'job_key']).merge(['status', 'last_start', 'last_finish']);
    }

    console.log('\n[0] Sembrar un mes de prueba con postgres (salta el RLS: siembra, no prueba)');
    await admin('finance.gl_supplier_accounts').insert({
      tenant_id: MEGA, rfc: RFC, supplier_name: 'CANDADO LC17', account_suffix: SUF,
      cuenta_proveedor: `212${SUF}`, cuenta_compra_exenta: `501${SUF}`, cuenta_compra_iva: `502${SUF}`,
      proveedor_existe: true, compra_exenta_existe: true, compra_iva_existe: true,
    });
    // Una gravada (100 + 16 de IVA) y una exenta (50): las dos patas de compras del asiento.
    const cfdis = [
      { uuid: UUIDS[0], total: 116, subtotal: 100, imp: { iva_trasladado: 16, ieps_trasladado: 0, subtotal_iva_16: 100 } },
      { uuid: UUIDS[1], total: 50, subtotal: 50, imp: { iva_trasladado: 0, ieps_trasladado: 0, subtotal_iva_16: 0 } },
    ];
    for (const [i, c] of cfdis.entries()) {
      await admin('fiscal.cfdis').insert({
        tenant_id: MEGA, uuid: c.uuid, tipo_comprobante: 'I', serie: 'LC', folio: `17${i}`,
        fecha: `2031-03-1${i}`, emisor_rfc: RFC, emisor_nombre: 'CANDADO LC17', receptor_rfc: RFC_RECEPTOR,
        subtotal: c.subtotal, descuento: 0, total: c.total, impuestos: JSON.stringify(c.imp),
        rol: 'recibidas', source: 'contpaqi_add', aso_contabilidad: false,
      });
    }
    // [LC.18] El historial: el proveedor entró al libro (Diario folio 1) el mes anterior.
    await admin('analytics.gl_poliza_lines').insert({
      tenant_id: MEGA, source: 'contpaqi', sucursal: '00', ejercicio: 2031, periodo: 2, tipo_pol: '3', folio: '1',
      num_movto: 1, cuenta: `212${SUF}`, cargo_abono: 'A', importe: 1, anio_mes: '2031-02',
    });
    // Uno con cuenta y sin historial, y uno sin cuenta cuya 212 sí existe en ContPAQi.
    await admin('finance.gl_supplier_accounts').insert({
      tenant_id: MEGA, rfc: RFC_SIN_HIST, supplier_name: 'CANDADO SIN HISTORIAL', account_suffix: SUF_SIN_HIST,
      cuenta_proveedor: `212${SUF_SIN_HIST}`, cuenta_compra_exenta: `501${SUF_SIN_HIST}`, cuenta_compra_iva: `502${SUF_SIN_HIST}`,
      proveedor_existe: true, compra_exenta_existe: true, compra_iva_existe: true,
    });
    for (const codigo of [`212${SUF_NUEVO}`, `501${SUF_NUEVO}`, `502${SUF_NUEVO}`]) {
      await admin('analytics.contpaqi_accounts').insert({ tenant_id: MEGA, codigo, nombre: 'CANDADO PROVEEDOR NUEVO LC18', computed_at: admin.fn.now() });
    }
    for (const [i, [uuid, rfc, nombre]] of [[UUIDS[2], RFC_SIN_HIST, 'CANDADO SIN HISTORIAL'], [UUIDS[3], RFC_NUEVO, 'CANDADO PROVEEDOR NUEVO LC18']].entries()) {
      await admin('fiscal.cfdis').insert({
        tenant_id: MEGA, uuid, tipo_comprobante: 'I', serie: 'LC', folio: `18${i}`,
        fecha: '2031-03-20', emisor_rfc: rfc, emisor_nombre: nombre, receptor_rfc: RFC_RECEPTOR,
        subtotal: 80, descuento: 0, total: 80, impuestos: JSON.stringify({ iva_trasladado: 0, ieps_trasladado: 0 }),
        rol: 'recibidas', source: 'contpaqi_add', aso_contabilidad: false,
      });
    }
    check(true, `sembrado: 3 proveedores (con historial / sin historial / nuevo) · 4 CFDIs sin asociar en ${MES}`);

    const svc = servicio(runtime);
    const T = { tipo: 'complemento' };
    const items = () => admin('finance.purchase_book_run_items as i')
      .join('finance.purchase_book_runs as r', 'r.id', 'i.run_id')
      .where({ 'r.tenant_id': MEGA, 'r.anio_mes': MES }).select('i.cfdi_uuid', 'i.origen', 'i.incluida');
    const corrida = () => admin('finance.purchase_book_runs').where({ tenant_id: MEGA, anio_mes: MES, tipo: 'complemento' }).first();

    console.log('\n[1] El mes, antes de tocar nada');
    let d = await svc.getMes(MES, 'complemento');
    check(d.resumen.incluidas === 2, `las 2 del proveedor con historial entran por default (dio ${d.resumen.incluidas})`);
    const fSinHist = d.facturas.find((f) => f.uuid === UUIDS[2]);
    check(fSinHist && !fSinHist.incluida && /no entró al libro/.test(String(fSinHist.motivo_exclusion)),
      '⭐ LC.18: la del proveedor sin libro reciente NO entra sola, y dice por qué');
    const fNuevo = d.facturas.find((f) => f.uuid === UUIDS[3]);
    check(fNuevo && !fNuevo.account_suffix && !fNuevo.incluida, 'la del proveedor nuevo queda sin cuenta');

    console.log('\n[1b] LC.18 (e2e) — marcar a mano crea la corrida: tiene que nacer CON UUID');
    // Lo encontró el e2e en prod: la corrida en borrador nacía con incluye_uuid = false (el
    // default de la columna), la pantalla lo leía y el TXT de oct-2026 salió sin UUID.
    await svc.setInclusion(MES, [UUIDS[0]], true, undefined, 'complemento');
    const borr = await corrida();
    check(borr.estado === 'borrador' && borr.incluye_uuid === true, `la corrida en borrador nace con incluye_uuid = true (dio ${borr.incluye_uuid})`);

    console.log('\n[1c] LC.19.1 — lo que no consta vigente ante el SAT no se postea');
    d = await svc.getMes(MES, 'complemento');
    check(d.resumen.sin_verificar_sat === 2 && d.bloqueantes.some((b) => /sin verificar ante el SAT/.test(b)),
      `recién llegadas (estatus «desconocido»): ${d.resumen.sin_verificar_sat} sin verificar y es BLOQUEANTE, no aviso`);
    const eSat = await rechazo(() => svc.generar(MES, { impuestos: 'global', uuid: true, ...T }));
    check(eSat && /sin verificar ante el SAT/.test(msg(eSat)), '⛔ prueba negativa: generar con facturas sin verificar se rechaza en el servidor');
    check(!(await corrida()).archivo_contenido, 'y no dejó archivo');
    // La cadena REAL: libro → EstatusService de libs/fiscal (su SQL, como app_runtime, con RLS)
    // → el WS del SAT, que es lo único falso. A la del proveedor sin historial «no la encuentra».
    const pedidos = [];
    const soapFalso = {
      consulta: async ({ id }) => {
        pedidos.push(id);
        return { estado: id === UUIDS[2] ? 'No Encontrado' : 'Vigente', esCancelable: '', estatusCancelacion: '', codigoEstatus: '' };
      },
    };
    const { EstatusService } = require(path.join(ROOT, 'libs', 'fiscal', 'src', 'lib', 'estatus', 'estatus.service.ts'));
    const tkFiscal = {
      // EstatusService llama run(tenantId, cb); el libro, run(cb).
      run: async (a, b) => runtime.transaction(async (trx) => {
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [MEGA]);
        return (typeof a === 'function' ? a : b)(trx);
      }),
    };
    const estatusReal = new EstatusService(tkFiscal, { requireTenantId: () => MEGA }, soapFalso, undefined);
    estatusReal.logger = silencio;
    estatusReal.sleep = async () => {};
    const svcSat = servicio(runtime, estatusReal);
    const v1 = await svcSat.verificarSat(MES, 'complemento');
    check([...pedidos].sort().join() === [UUIDS[0], UUIDS[1], UUIDS[2]].sort().join(),
      `pide al SAT las marcadas y las que se podrían marcar; NO la que no tiene cuenta (pidió ${pedidos.length})`);
    check(v1.vigentes === 2 && v1.no_encontrados === 1 && v1.restantes === 0, `una vuelta: 2 vigentes, 1 no encontrada, 0 restantes`);
    const v2 = await svcSat.verificarSat(MES, 'complemento');
    check(v2.consultados === 0 && v2.por_verificar === 0, '⭐ no cicla: la «no encontrada» consultada hace menos de 15 min no se vuelve a pedir');
    d = await svc.getMes(MES, 'complemento');
    check(d.resumen.sin_verificar_sat === 0 && !d.bloqueantes.some((b) => /SAT/.test(b)), 'con las marcadas vigentes, el bloqueo se levanta');
    const fNoEnc = d.facturas.find((f) => f.uuid === UUIDS[2]);
    check(fNoEnc && fNoEnc.estatus_sat === 'desconocido' && !!fNoEnc.estatus_verificado_at, 'la no encontrada sigue «desconocido» (no se da por vigente), con la hora de la consulta');

    console.log('\n[1n] PGP.227 — la norma fiscal del CFDI: fuera de norma se ve, no entra sola y no se postea');
    if (!(await admin.schema.withSchema('finance').hasTable('cfdi_norm_authorizations'))) {
      noMedido('falta la migración de [PGP.224] (20261126215436): sin la tabla de decisiones no se prueba la norma del libro');
    } else {
      // Vigentes (el SAT ya no estorba: el rechazo que se mida es sólo el de la norma) y del proveedor con historial,
      // así que sin la norma entrarían solas.
      for (const [i, [uuid, uso, regimen]] of [[UUIDS_NF[0], 'S01', '612'], [UUIDS_NF[1], 'G01', '601']].entries()) {
        await admin('fiscal.cfdis').insert({
          tenant_id: MEGA, uuid, tipo_comprobante: 'I', serie: 'NF', folio: `227${i}`, fecha: `2031-03-2${i + 1}`,
          emisor_rfc: RFC, emisor_nombre: 'CANDADO LC17', receptor_rfc: RFC_RECEPTOR, receptor_uso_cfdi: uso, receptor_regimen: regimen,
          metodo_pago: 'PPD', forma_pago: '99', subtotal: 1000, descuento: 0, total: 1160,
          impuestos: JSON.stringify({ iva_trasladado: 160, ieps_trasladado: 0, subtotal_iva_16: 1000 }),
          rol: 'recibidas', source: 'contpaqi_add', aso_contabilidad: false, estatus_sat: 'vigente',
        });
      }
      d = await svc.getMes(MES, 'complemento');
      const [fS01, fReg] = UUIDS_NF.map((u) => d.facturas.find((f) => f.uuid === u));
      check(fS01 && !fS01.incluida && /S01/.test(String(fS01.fuera_de_norma)) && /Facturas fuera de norma/.test(String(fS01.fuera_de_norma))
        && /fuera de la norma fiscal/.test(String(fS01.motivo_exclusion))
        // El renglón lleva el motivo CORTO (la regla y dónde se decide); el texto entero, en `fuera_de_norma`.
        && /uso S01/.test(String(fS01.motivo_exclusion)) && /Facturas fuera de norma/.test(String(fS01.motivo_exclusion))
        && String(fS01.motivo_exclusion).length <= 110,
        `⭐ la S01 del proveedor con historial NO entra sola, y dice por qué y dónde se decide («${fS01 && fS01.motivo_exclusion}»)`);
      check(fReg && !fReg.incluida && /612/.test(String(fReg.fuera_de_norma)), `la de régimen 601 tampoco («${fReg && fReg.fuera_de_norma}»)`);
      check(d.facturas.filter((f) => UUIDS.slice(0, 2).includes(f.uuid)).every((f) => f.incluida && f.fuera_de_norma === null),
        'control: las dos del mismo proveedor que están en norma siguen entrando (fuera_de_norma = null)');
      check(!d.bloqueantes.some((b) => /norma fiscal/.test(b)), 'excluidas no bloquean el mes');
      // LC.21: la tarjeta del tablero y el detalle dicen lo mismo — el SQL del tablero ya no las cuenta como «entran».
      const tarjeta = (await svc.listNoAsociados(120)).find((m) => m.anio_mes === MES);
      check(tarjeta && tarjeta.entran === d.resumen.incluidas && Math.abs(tarjeta.monto_entran - d.resumen.total) < 0.005,
        `⭐ LC.21: la tarjeta del mes cuenta lo mismo que el detalle (tarjeta ${tarjeta && tarjeta.entran} / $${tarjeta && tarjeta.monto_entran} · detalle ${d.resumen.incluidas} / $${d.resumen.total})`);
      // Marcada a mano (lo que hace la pantalla con el checkbox): bloquea y el servidor no la postea.
      await svc.setInclusion(MES, [UUIDS_NF[0]], true, undefined, 'complemento');
      d = await svc.getMes(MES, 'complemento');
      check(d.bloqueantes.some((b) => /fuera de la norma fiscal/.test(b) && /Facturas fuera de norma/.test(b)),
        `marcada a mano, la S01 es BLOQUEANTE y dice dónde se decide (${d.bloqueantes.join(' · ')})`);
      const eNorma = await rechazo(() => svc.generar(MES, { impuestos: 'global', uuid: true, ...T }));
      check(eNorma && /fuera de la norma fiscal/.test(msg(eNorma)), `⛔ prueba negativa: generar con la S01 marcada se rechaza en el servidor (${eNorma && msg(eNorma)})`);
      check(!(await corrida()).archivo_contenido, 'y no dejó archivo');
      // Administración o Contabilidad decide «se usa» (la tabla de PGP.224, como la escribe la bandeja).
      await admin('finance.cfdi_norm_authorizations').insert({
        tenant_id: MEGA, cfdi_uuid: UUIDS_NF[0].toLowerCase(), norm_rule: 'sin_efectos_fiscales', decision: 'se_usa',
        reason: 'decisión de prueba del libro de compras', created_by: 'conta.prueba', updated_by: 'conta.prueba',
      });
      d = await svc.getMes(MES, 'complemento');
      const fDec = d.facturas.find((f) => f.uuid === UUIDS_NF[0]);
      check(fDec && fDec.fuera_de_norma === null && fDec.incluida && !d.bloqueantes.some((b) => /norma fiscal/.test(b)),
        '⭐ decidida «se usa», la S01 ya puede entrar y el bloqueo se levanta (la siguiente lectura, sin caché)');
      // Fuera del resto de la suite: [2] espera exactamente las 2 facturas de siempre.
      await svc.setInclusion(MES, [UUIDS_NF[0]], false, 'prueba PGP.227', 'complemento');
      const ids = (await admin('finance.purchase_book_runs').where({ tenant_id: MEGA, anio_mes: MES }).select('id')).map((r) => r.id);
      await admin('finance.purchase_book_run_items').whereIn('run_id', ids).whereIn('cfdi_uuid', UUIDS_NF).del();
      await admin('finance.cfdi_norm_authorizations').where({ tenant_id: MEGA }).whereIn('cfdi_uuid', UUIDS_NF.map((u) => u.toLowerCase())).del();
      await admin('fiscal.cfdis').where({ tenant_id: MEGA }).whereIn('uuid', UUIDS_NF).del();
      d = await svc.getMes(MES, 'complemento');
      check(!d.facturas.some((f) => UUIDS_NF.includes(f.uuid)) && d.resumen.incluidas === 2, 'limpio: el mes vuelve a sus 2 facturas');
    }

    console.log('\n[1d] LC.19.2 — con las pólizas sin leer no se genera');
    check(d.frescura && d.frescura.status === 'fresh' && d.frescura.inputs.length === 2,
      `la respuesta declara la frescura de sus 2 fuentes (${d.frescura && d.frescura.inputs.map((i) => `${i.key}=${i.status}`).join(', ')})`);
    await admin('analytics.cron_runs').where({ tenant_id: MEGA, job_key: 'feed_contpaqi' })
      .update({ last_start: admin.raw(`now() - interval '3 hours'`), last_finish: admin.raw(`now() - interval '3 hours'`) });
    d = await svc.getMes(MES, 'complemento');
    check(d.bloqueantes.some((b) => /pólizas de ContPAQi no se leen desde hace/.test(b)),
      `pólizas de hace 3 h → BLOQUEANTE (${d.frescura.inputs.find((i) => i.key === 'polizas').status})`);
    const eFresca = await rechazo(() => svc.generar(MES, { impuestos: 'global', uuid: true, ...T }));
    check(eFresca && /no se leen desde hace/.test(msg(eFresca)), '⛔ prueba negativa: el servidor no genera con las pólizas viejas');
    await admin('analytics.cron_runs').where({ tenant_id: MEGA, job_key: 'contpaqi_add_cfdis' })
      .update({ last_start: admin.raw(`now() - interval '3 hours'`), last_finish: admin.raw(`now() - interval '3 hours'`) });
    await admin('analytics.cron_runs').where({ tenant_id: MEGA, job_key: 'feed_contpaqi' })
      .update({ last_start: admin.fn.now(), last_finish: admin.fn.now() });
    d = await svc.getMes(MES, 'complemento');
    check(!d.bloqueantes.some((b) => /pólizas de ContPAQi|cuándo se leyeron/.test(b)) && d.avisos.some((a) => /CFDIs del ADD no se actualizan/.test(a)),
      'CFDIs viejos con pólizas al día → AVISO, no bloqueo (lo que falte entra en un complemento)');
    await admin('analytics.cron_runs').where({ tenant_id: MEGA, job_key: 'contpaqi_add_cfdis' })
      .update({ last_start: admin.fn.now(), last_finish: admin.fn.now() });

    console.log('\n[2] generar, con el payload de la pantalla { impuestos, uuid }');
    const g = await svc.generar(MES, { impuestos: 'global', uuid: true, ...T });
    check(g.facturas === 2 && g.cargos === g.abonos, `2 facturas, cuadra en ${g.cargos}`);
    let it = await items();
    check(it.length === 2 && it.every((r) => r.incluida) && it.filter((r) => r.origen === 'generado').length === 1,
      `⭐ B1: las 2 incluidas quedan registradas — la marcada a mano conserva su decisión, la de default queda como generado (dio ${it.map((r) => r.origen).join(',')})`);
    d = await svc.getMes(MES, 'complemento');
    check(d.resumen.incluidas === 2, 'lo registrado por generar NO cuenta como decisión: siguen entrando por default');
    check(d.run.archivo_vigente === true && !('archivo_contenido' in d.run), 'la pantalla ve un archivo entregable, sin el contenido');
    const c0 = await corrida();
    check(c0.folio_poliza === 1 && c0.concepto === 'REGISTRO DE COMPRAS DEL MES DE MARZO 2031',
      `⭐ LC.18: sin libro del mes en ContPAQi la corrida nace como folio 1 «${c0.concepto}» (no complemento en el 2)`);
    check(c0.archivo_nombre === `poliza-compras-${MES}.txt`, `el libro del mes se llama ${c0.archivo_nombre} (no «complemento-…»)`);
    check(/1C170000-0000-4000-8000-000000000001/.test(c0.archivo_contenido), 'el TXT lleva el UUID en el concepto del renglón');
    const { parsearTxt } = require(path.join(SRC, 'poliza-txt.ts'));
    const refs212 = parsearTxt(c0.archivo_contenido).movimientos
      .filter((m) => m.cuenta === `212${SUF}`).map((m) => m.referencia).sort();
    check(refs212.join(',') === '170,171', `la referencia del renglón son los últimos 5 del folio (dio ${refs212.join(',')})`);

    console.log('\n[3] Las transiciones que no van');
    let e = await rechazo(() => svc.marcar(MES, 'aplicado', T));
    check(e && /de generado a aplicado/.test(msg(e)), '⛔ generado → aplicado se rechaza');
    e = await rechazo(() => svc.marcar(MES, 'borrador', T));
    check(e && /no se puede pasar/.test(msg(e)), '⛔ un estado que no existe en la máquina se rechaza (antes: 500 por el CHECK)');

    console.log('\n[4] descargar y entregar');
    const a = await svc.obtenerArchivo(MES, 'complemento');
    check(a.txt === (await corrida()).archivo_contenido, 'la descarga es el archivo guardado, byte a byte');
    await svc.marcar(MES, 'entregado', { ...T, entregado_a: 'Candado LC17' });
    check((await corrida()).estado === 'entregado', 'queda entregado');

    console.log('\n[5] Lo entregado ya no se puede pisar, y la puerta exacta lo ve');
    e = await rechazo(() => svc.generar(MES, { impuestos: 'global', uuid: true, ...T }));
    check(e && /ya se entregó/.test(msg(e)), '⭐ B3: generar encima de una entrega se rechaza');
    d = await svc.getMes(MES, 'complemento');
    check(d.facturas.filter((f) => UUIDS.slice(0, 2).includes(f.uuid)).every((f) => f.prueba_certeza === 'exacta' && !f.incluida),
      '⭐ B1: el mes ya NO vuelve a ofrecer las facturas entregadas (certeza exacta, fuera) — incluida la marcada a mano');
    check(d.resumen.incluidas === 0, `con el mes entregado no queda nada «por entrar» (dio ${d.resumen.incluidas}; el e2e vio 1)`);
    e = await rechazo(() => svc.setInclusion(MES, [UUIDS[0]], false, 'x', 'complemento'));
    check(e && /entregado/.test(msg(e)), 'tampoco se cambia qué entra');

    console.log('\n[6] Cancelar la entrega (ContPAQi la rechazó)');
    await svc.marcar(MES, 'cancelado', { ...T, notas: 'Entrega cancelada: candado' });
    let r = await corrida();
    check(r.estado === 'cancelado' && /candado/.test(String(r.notas)), 'queda cancelada, con su motivo en notas');
    e = await rechazo(() => svc.obtenerArchivo(MES, 'complemento'));
    check(e && /no tiene archivo/.test(msg(e)), 'una cancelada ya no sirve su archivo');
    d = await svc.getMes(MES, 'complemento');
    check(d.resumen.incluidas === 2 && d.facturas.every((f) => f.prueba_certeza === null),
      'las facturas vuelven a estar pendientes');

    console.log('\n[7] Volver a generar tras cancelar');
    await svc.generar(MES, { impuestos: 'global', uuid: true, ...T });
    r = await corrida();
    check(r.estado === 'generado' && r.entregado_at === null, 'generado de nuevo, sin la entrega anterior pegada');
    it = await items();
    check(it.length === 2, `sigue habiendo una fila por factura (dio ${it.length}), no se duplicaron`);

    console.log('\n[7b] LC.19.6 — poner el porqué de una exclusión no tira el archivo');
    await svc.setInclusion(MES, [UUIDS[2]], false, undefined, 'complemento');
    await svc.generar(MES, { impuestos: 'global', uuid: true, ...T });
    const sm = await svc.setInclusion(MES, [UUIDS[2]], false, 'gasto o servicio', 'complemento');
    r = await corrida();
    const itSm = (await items()).find((x) => x.cfdi_uuid === UUIDS[2]);
    check(sm.archivo_invalidado === false && r.estado === 'generado' && !!r.archivo_contenido,
      `⭐ sólo cambió el motivo: el archivo sigue (${r.estado}, archivo_invalidado=${sm.archivo_invalidado})`);
    const { rows: [mot] } = await admin.raw(
      `SELECT i.motivo FROM finance.purchase_book_run_items i JOIN finance.purchase_book_runs r ON r.id = i.run_id
        WHERE r.tenant_id = ? AND r.anio_mes = ? AND i.cfdi_uuid = ?`, [MEGA, MES, UUIDS[2]]);
    check(itSm && itSm.incluida === false && mot && mot.motivo === 'gasto o servicio', 'y el motivo de la lista cerrada quedó guardado');
    const camb = await svc.setInclusion(MES, [UUIDS[1]], false, undefined, 'complemento');
    check(camb.archivo_invalidado === true && (await corrida()).estado === 'borrador',
      '⛔ prueba negativa: sacar una que estaba DENTRO sí invalida el archivo');
    await svc.setInclusion(MES, [UUIDS[1]], true, undefined, 'complemento');
    await svc.generar(MES, { impuestos: 'global', uuid: true, ...T });
    r = await corrida();

    console.log('\n[8] Un archivo legado guardado no se entrega');
    const bueno = r.archivo_contenido;
    const viejo = bueno.split('\r\n').map((l) => (l.startsWith('M1') ? `M ${l.slice(2)}` : l)).join('\r\n');
    await admin('finance.purchase_book_runs').where({ id: r.id }).update({ archivo_contenido: viejo });
    e = await rechazo(() => svc.obtenerArchivo(MES, 'complemento'));
    check(e && /formato anterior/.test(msg(e)), 'la descarga lo rechaza');
    e = await rechazo(() => svc.marcar(MES, 'entregado', T));
    check(e && /no se puede marcar entregado/.test(msg(e)), 'y no se marca entregado');
    d = await svc.getMes(MES, 'complemento');
    check(d.run.archivo_vigente === false, 'la pantalla lo sabe (archivo_vigente = false)');
    await admin('finance.purchase_book_runs').where({ id: r.id }).update({ archivo_contenido: bueno });

    console.log('\n[8b] LC.19.6 — aplicado SOLO, cuando ContPAQi casa renglón por renglón (sin «entregado»)');
    const { parsearTxt: parsear } = require(path.join(SRC, 'poliza-txt.ts'));
    const px = parsear(bueno);
    const sembrarPoliza = async (alterar) => {
      await admin('analytics.gl_poliza_lines').where({ tenant_id: MEGA, source: 'contpaqi', anio_mes: MES }).del();
      await admin('analytics.gl_poliza_lines').insert(px.movimientos.map((m, i) => ({
        tenant_id: MEGA, source: 'contpaqi', sucursal: '00', ejercicio: 2031, periodo: 3, tipo_pol: '3', folio: String(px.header.folio),
        num_movto: i + 1, cuenta: m.cuenta, cargo_abono: m.abono ? 'A' : 'C',
        importe: alterar && i === 0 ? r2c(m.importe + 0.01) : m.importe, anio_mes: MES,
      })));
      // El espejo de pólizas tiene que ser más nuevo que la generación (guarda de cuadrarContraContpaqi).
      await admin('analytics.cron_runs').where({ tenant_id: MEGA, job_key: 'feed_contpaqi' })
        .update({ last_start: admin.fn.now(), last_finish: admin.fn.now() });
    };
    await sembrarPoliza(true);
    let pr = await svc.preparar(MES);
    check(!pr.aplicado.hecho && /no casa/.test(String(pr.aplicado.motivo)) && (await corrida()).estado === 'generado',
      `⛔ prueba negativa: un renglón editado al importar (+$0.01) NO se marca solo — «${String(pr.aplicado.motivo).slice(0, 70)}…»`);
    await sembrarPoliza(false);
    pr = await svc.preparar(MES);
    r = await corrida();
    check(pr.aplicado.hecho && r.estado === 'aplicado' && /aplicado automático/.test(String(r.notas)),
      `⭐ casa renglón por renglón → aplicado solo, con su nota (${pr.aplicado.motivo})`);

    console.log('\n[9] aplicado es terminal');
    e = await rechazo(() => svc.marcar(MES, 'cancelado', T));
    check(e && /ya está aplicado/.test(msg(e)), '⛔ una aplicada no se cancela (sus facturas volverían a ofrecerse)');
    e = await rechazo(() => svc.marcar(MES, 'entregado', T));
    check(e && /ya está aplicado/.test(msg(e)), '⛔ ni retrocede a entregado');

    console.log('\n[10] LC.18 — proveedor nuevo: sugerir, asignar y que entre al mapa');
    const sg = await svc.sugerirCuenta(RFC_NUEVO);
    check(sg.candidatas[0] && sg.candidatas[0].cuenta === `212${SUF_NUEVO}`,
      `sugiere su 212 por el nombre (dio ${sg.candidatas[0] ? sg.candidatas[0].cuenta : 'nada'})`);
    e = await rechazo(() => svc.asignarCuenta(RFC_NUEVO, '2129999998'));
    check(e && /no existe en ContPAQi/.test(msg(e)), '⛔ una 212 que no existe en ContPAQi se rechaza, y no escribe');
    check(!(await admin('finance.gl_supplier_accounts').where({ tenant_id: MEGA, rfc: RFC_NUEVO }).first()), 'cero filas tras el rechazo');
    e = await rechazo(() => svc.asignarCuenta(RFC_NUEVO, `212${SUF}`));
    check(e && /ya es del RFC/.test(msg(e)), '⛔ la cuenta de otro proveedor no se reasigna');
    // El payload de la pantalla: { rfc, cuenta }.
    const asig = await svc.asignarCuenta(RFC_NUEVO, `212${SUF_NUEVO}`);
    check(asig.accion === 'alta' && asig.compra_exenta_existe && asig.compra_iva_existe,
      `alta con sus 501/502 verificadas en ContPAQi (${asig.accion})`);
    const fila = await admin('finance.gl_supplier_accounts').where({ tenant_id: MEGA, rfc: RFC_NUEVO }).first();
    check(fila && fila.cuenta_proveedor === `212${SUF_NUEVO}` && fila.source === 'manual_lc', 'la fila quedó en el mapa del libro, rotulada como manual');
    e = await rechazo(() => svc.asignarCuenta(RFC_NUEVO, `212${SUF_SIN_HIST}`));
    check(e && /ya tiene la cuenta/.test(msg(e)), '⛔ un RFC con cuenta no se cambia desde aquí');
    d = await svc.getMes(MES, 'complemento');
    const fN = d.facturas.find((f) => f.uuid === UUIDS[3]);
    check(fN && fN.account_suffix === SUF_NUEVO && fN.cuenta_existe && !fN.en_libro_reciente && !fN.incluida,
      'el mes ya la ve con cuenta; como nunca entró al libro, espera revisión (no entra sola)');

    console.log('\n[11] LC.19.6 — preparar asigna sola la cuenta de nombre idéntico, y sólo esa');
    await admin('analytics.contpaqi_accounts').insert([
      { tenant_id: MEGA, codigo: `212${SUF_AUTO}`, nombre: 'CANDADO AUTO LC19', computed_at: admin.fn.now() },
      ...SUF_DOBLE.map((s) => ({ tenant_id: MEGA, codigo: `212${s}`, nombre: 'CANDADO DOBLE LC19', computed_at: admin.fn.now() })),
    ]);
    for (const [i, [uuid, rfc, nombre]] of [[UUIDS2[0], RFC_AUTO, 'CANDADO AUTO LC19'], [UUIDS2[1], RFC_DOBLE, 'CANDADO DOBLE LC19']].entries()) {
      await admin('fiscal.cfdis').insert({
        tenant_id: MEGA, uuid, tipo_comprobante: 'I', serie: 'LC', folio: `19${i}`, fecha: '2031-04-10',
        emisor_rfc: rfc, emisor_nombre: nombre, subtotal: 100, descuento: 0, total: 100,
        impuestos: JSON.stringify({ iva_trasladado: 0, ieps_trasladado: 0 }), rol: 'recibidas', source: 'contpaqi_add', aso_contabilidad: false,
      });
    }
    const svc2 = servicio(runtime); // instancia nueva: el caché de candidatas no conoce las cuentas recién sembradas
    const p2 = await svc2.preparar(MES2);
    const auto = await admin('finance.gl_supplier_accounts').where({ tenant_id: MEGA, rfc: RFC_AUTO }).first();
    check(p2.cuentas_asignadas.some((c) => c.rfc === RFC_AUTO && c.cuenta === `212${SUF_AUTO}`) && auto && auto.source === 'auto_lc',
      `⭐ nombre idéntico y una sola candidata libre → asignada sola, rotulada auto_lc (${auto ? auto.source : 'sin fila'})`);
    check(!(await admin('finance.gl_supplier_accounts').where({ tenant_id: MEGA, rfc: RFC_DOBLE }).first())
      && !p2.cuentas_asignadas.some((c) => c.rfc === RFC_DOBLE),
      '⛔ prueba negativa: dos cuentas con el mismo nombre → no se adivina, queda para una persona');
    check(!p2.generado.hecho && /mes que toca/.test(String(p2.generado.motivo)),
      '⛔ el archivo no se arma solo fuera del mes que toca (2031-04 no es el anterior al actual)');
    check(p2.sat && p2.sat.disponible === false, 'sin el port del SAT, preparar lo declara (disponible=false) y no da nada por vigente');
  } finally {
    try { await limpiar(); } catch (e) { console.log(`  ⚠ limpieza incompleta: ${e.message}`); }
    try { await restaurarLatidos(); } catch (e) { console.log(`  ⚠ no se restauraron los latidos: ${e.message}`); }
    await admin.destroy();
    await runtime.destroy();
  }
}

(async () => {
  const urlAdmin = process.env.DATABASE_URL_NEW;
  const urlRuntime = process.env.DATABASE_URL_NEW_RUNTIME;
  const kAdmin = classify(urlAdmin).kind;
  const kRuntime = classify(urlRuntime).kind;
  if (kAdmin === 'local' && kRuntime === 'local') await completo(urlAdmin, urlRuntime);
  else if (kAdmin === 'prod') await soloLectura(urlAdmin);
  else noMedido(`destino ${kAdmin}/${kRuntime}: ni local ni prod — no se corre`);
  fin();
})().catch((e) => {
  console.log(`  ✗ excepción: ${e && e.message}`);
  fail += 1;
  fin();
});
