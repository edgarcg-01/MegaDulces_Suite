/**
 * `[CB.103.1]` LA PASADA QUE ESCRIBE LOS COBROS DE TERMINAL EN KEPLER, CONTRA POSTGRES REAL — el motor
 * (`libs/finance/src/lib/bank/depositos-terminal/cobros-terminal.motor.ts`), el mismo código que corre el worker, con la
 * bitácora `finance.bank_terminal_kepler_writes` de verdad, **como `app_runtime` y con el tenant fijado**. Todo en UNA
 * transacción que se revierte, y se prueba el rollback.
 *
 * Lo que se sustituye, y por qué: los HECHOS (la descarga del banco, el arqueo, los cortes de Kepler) son sintéticos —el
 * CI no tiene el ODS, y el lector real ya se validó en sólo lectura contra prod—, y el ESCRITOR es un doble con guion
 * que responde por depósito (Kepler no existe en el CI; el escritor real se ensayó con ROLLBACK en `[CB.103]`). Lo que
 * es real: el detector, la elección de candidatos, el reclamo optimista, lo que se guarda, las restricciones, el RLS.
 *
 *   A. Apagada: con las nueve sucursales apagadas no se lee nada (los hechos ni se piden) y no queda renglón.
 *   B. CONTROL: dos días probados, tres depósitos. Uno se escribe (folio, póliza, referencia, evidencia), dos se
 *      rechazan con su `next_at`; el escritor recibe la CLAVE de Kepler y un reparto que suma el depósito.
 *   C. Idempotencia: la pasada siguiente no llama al escritor.
 *   D. Reclamo optimista: cuando vence el `next_at`, otra pasada reclama un depósito a media corrida; ésta lo deja.
 *      Y si el escritor revienta, el depósito queda `en_duda`, no `rechazado`.
 *   E. `en_duda` se retoma (y la tienda gana: `cedido` con SU folio); un `escribiendo` fresco no se toca, ni lo
 *      retoman dos pasadas a la vez (el reclamo exige los intentos, no sólo el estado); uno
 *      abandonado sí.
 *   K. `[CB.103.7]` La corrección del corte cobrado de más: la pasada la intenta una vez por plan y deja su huella.
 *   F. La lectura (`leerEstado`): cuenta lo que hizo la Suite, y el cobro de la Suite NO detiene su día —NEGATIVA: el
 *      mismo cobro capturado por la tienda sí lo detiene—. `[CB.103.2]`: el efectivo que la tienda teclea al corte desde
 *      la cuenta de terminal no lo detiene (CONTROL: rotulado «tarjeta», sí), y un cobro por la SUMA de dos depósitos sí
 *      (NEGATIVA: tecleado en otra sucursal, no).
 *   H. `[CB.103.3]` El vigía del cobro doble: sin cobro de la tienda, ninguno (CONTROL); la tienda vuelve a teclear un
 *      depósito escrito → la lectura lo nombra con los dos folios; con las nueve APAGADAS la pasada lo sigue viendo (lee
 *      los hechos, no llama al escritor), y sin nada escrito en la ventana, apagada no lee nada (NEGATIVA).
 *   G. Las restricciones de la tabla (estado, folio, referencia, importe, llave única), el RLS y que `app_runtime`
 *      no borra.
 *   Sin la tabla (falta la migración): NO MEDIDO, nunca verde.
 */
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
const RAIZ = path.resolve(__dirname, '..', '..');

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let motor, armador;
try {
  // `experimentalDecorators`: el lector importa (transitivo) `@megadulces/platform-core`, que trae decoradores de Nest.
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0',
      experimentalDecorators: true, emitDecoratorMetadata: true },
  });
  require('reflect-metadata');
  const ts = require('typescript');
  const cfg = ts.parseConfigFileTextToJson('tsconfig.base.json', fs.readFileSync(path.join(RAIZ, 'tsconfig.base.json'), 'utf8')).config;
  const paths = cfg.compilerOptions.paths || {};
  const Module = require('module');
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) {
    return orig.call(this, paths[req] ? path.join(RAIZ, paths[req][0]) : req, ...rest);
  };
  const LIB = path.join(RAIZ, 'libs/finance/src/lib');
  motor = require(path.join(LIB, 'bank/depositos-terminal/cobros-terminal.motor.ts'));
  armador = require(path.join(LIB, 'customer-ledger/cobro.armador.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el motor con ts-node: ${e.message}`);
  process.exit(2);
}
const { correrPasada, leerEstado, leerBitacora, TABLA } = motor;

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cb1031-cobros-terminal-pasada');

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000cb103';
const SUC = '05';
const HOY = '2026-12-06';

/**
 * Los hechos de mentira (repo público): una cuenta de terminal `9001` (clave de Kepler `BCO9001`) de la sucursal 05.
 * Día 28-nov: la tarjeta del arqueo (1,000.00 + 500.50) la igualan al centavo un crédito y un débito del 29.
 * Día 30-nov: 400.00 de tarjeta, un depósito del 1-dic. Una sola combinación por día: los dos días quedan probados.
 */
function hechosDe(ids, extra = {}) {
  const dep = (id, fecha, importe, clase) => ({ id, cuenta: '9001', terminal: '1111111', clase, fecha, importe, movimiento: null });
  const corte = (folio, caja, f, importe, aplicaciones = []) =>
    ({ sucursal: SUC, folio, referencia: `Caja ${caja}-${f}`, importe, estatus: '', aplicaciones });
  return {
    desde: '2026-11-15', hasta: HOY,
    depositos: [dep(ids.credito, '2026-11-29', 900.25, 'CREDITO'), dep(ids.debito, '2026-11-29', 600.25, 'DEBITO'), dep(ids.d400, '2026-12-01', 400, 'CREDITO')],
    terminales: new Map([['9001|1111111', { sucursal: SUC }]]),
    turnos: [
      { sucursal: SUC, dia: '2026-11-28', caja: '1', folio: '50', tarjeta: extra.tarjeta50 || 1000, cerrado: true },
      { sucursal: SUC, dia: '2026-11-28', caja: '2', folio: '51', tarjeta: 500.5, cerrado: true },
      { sucursal: SUC, dia: '2026-11-30', caja: '3', folio: '52', tarjeta: 400, cerrado: true },
      ...(extra.turnosExtra || []),
    ],
    cortes: [corte('0000101', 1, 50, extra.importe101 || 1000, extra.aplicaciones101 || []), corte('0000102', 2, 51, extra.importe102 || 500.5, extra.aplicaciones102 || []), corte('0000103', 3, 52, 400), ...(extra.cortesExtra || [])],
    cobros: extra.cobros || [],
    descargaHasta: new Map([['9001', '2026-12-05']]),
    claveDe: new Map([['9001', 'BCO9001']]),
  };
}

/** El escritor de mentira: responde por depósito según el guion y anota lo que le pidieron. */
function escritorDeGuion() {
  const e = {
    encendidas: [SUC], llamadas: [], guion: new Map(),
    sucursalesTerminalEncendidas: () => e.encendidas.slice(),
    configuracionTerminal: (s) => ({ encendida: e.encendidas.includes(s), motivos: e.encendidas.includes(s) ? [] : ['apagada'] }),
    entregarTerminal: async (entrega) => {
      e.llamadas.push(entrega);
      const r = (e.guion.get(entrega.deposito.id) || []).shift();
      if (!r) throw new Error(`el guion no tiene respuesta para ${entrega.deposito.id}`);
      return typeof r === 'function' ? r(entrega) : r;
    },
  };
  return e;
}

(async () => {
  try {
    console.log('\n[CB.103.1] La pasada de los cobros de terminal — el motor REAL contra Postgres, como app_runtime\n');
    const id = (await knex.raw('SELECT system_identifier::text sid, current_database() db FROM pg_control_system()')).rows[0];
    console.log(`   base ${id.db} · system_identifier ${id.sid}`);
    if (!(await knex.raw('SELECT to_regclass(?) t', [TABLA])).rows[0].t) {
      noMedido(`la base no tiene ${TABLA} (falta la migración 20261206175801)`);
      return;
    }

    const ids = { credito: randomUUID(), debito: randomUUID(), d400: randomUUID() };
    const todos = Object.values(ids);
    await knex.transaction(async (trx) => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      const fijarTenant = (t) => trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      await fijarTenant(T);
      // `pg` devuelve un Date: Date.parse(Date) pasaría por toString() y perdería los milisegundos.
      const T0 = new Date((await trx.raw('SELECT now() AS t')).rows[0].t).getTime();
      let reloj = T0;
      const a = (min) => { reloj = T0 + min * 60_000; };
      let sp = 0;
      /** Algo que hace «otra pasada» justo antes de la transacción número `en` (para meterse entre leer y reclamar). */
      let gancho = null;
      // Cada llamada en su SAVEPOINT, como una transacción propia del servicio: un error no aborta la prueba.
      const run = async (fn) => {
        const k = ++sp;
        if (gancho && gancho.en === k) { const g = gancho; gancho = null; await g.fn(); }
        const n = `sp_cb1031_${k}`;
        await trx.raw(`SAVEPOINT ${n}`);
        try { const r = await fn(trx); await trx.raw(`RELEASE SAVEPOINT ${n}`); return r; }
        catch (e) { await trx.raw(`ROLLBACK TO SAVEPOINT ${n}`); throw e; }
      };
      const falla = async (fn) => { try { await run(fn); return null; } catch (e) { return e.message; } };
      const esc = escritorDeGuion();
      let lecturas = 0;
      let extra = {};
      const dep = {
        tenantId: T, run, escritor: esc, ahora: () => new Date(reloj).toISOString(),
        leerHechos: async () => { lecturas++; return hechosDe(ids, extra); },
      };
      const fila = async (sid) => (await leerBitacora(trx, T)).find((b) => b.statement_line_id === sid);
      const crudo = async (sid) => (await trx.raw(`SELECT evidence, amount::text AS amount, created_at FROM ${TABLA} WHERE statement_line_id = ?`, [sid])).rows[0];

      // ── A. Apagada ──────────────────────────────────────────────────────────────────────────────────────────
      esc.encendidas = [];
      const r0 = await correrPasada(dep, HOY);
      ok(r0.apagado && lecturas === 0 && esc.llamadas.length === 0 && (await leerBitacora(trx, T)).filter((b) => todos.includes(b.statement_line_id)).length === 0,
        'A. con las nueve apagadas: apagado, los hechos ni se piden, el escritor no se llama, ningún renglón', { r0, lecturas });
      esc.encendidas = [SUC];

      // ── B. CONTROL: la primera pasada ───────────────────────────────────────────────────────────────────────
      const escrito = (folio, poliza) => (entrega) => ({ estado: 'escrito', referencia: armador.referenciaDeCobroTerminal(entrega.deposito.id),
        kepler: { sucursal: SUC, folio, caja: '1', poliza, tablaPoliza: 'kdm1p2611', facturas: 1, total: entrega.deposito.importe, saldos: [], timbrado: false } });
      const rechazo = { estado: 'rechazado', motivo: 'Kepler no contestó a tiempo', reintentable: true };
      esc.guion.set(ids.credito, [escrito('0000777', 4242)]);
      esc.guion.set(ids.debito, [rechazo]);
      esc.guion.set(ids.d400, [rechazo]);
      a(0);
      const r1 = await correrPasada(dep, HOY);
      ok(!r1.apagado && r1.candidatos === 3 && r1.escritos === 1 && r1.rechazados === 2 && r1.fallas.length === 2,
        'B. CONTROL: 3 candidatos de 2 días probados → 1 escrito, 2 rechazados (con su porqué en fallas)', r1);
      const llamadaCredito = esc.llamadas.find((l) => l.deposito.id === ids.credito);
      ok(llamadaCredito && llamadaCredito.deposito.cuenta === 'BCO9001' && llamadaCredito.sucursal === SUC && llamadaCredito.diaVenta === '2026-11-28',
        'B. el escritor recibe la CLAVE de Kepler (BCO9001), no la etiqueta de la Suite, y el día de venta probado', llamadaCredito);
      // [CB.103.2] y con quién pudo sumarlo la tienda: los otros depósitos de su cuenta y sucursal a ±3 días (el débito del
      // mismo día y el del 1-dic), para que el escritor repita el candado sumado contra el Kepler vivo.
      const vecinosCredito = (llamadaCredito?.vecinos || []).map((v) => v.id).sort();
      ok(JSON.stringify(vecinosCredito) === JSON.stringify([ids.debito, ids.d400].sort()) && llamadaCredito.vecinos.every((v) => v.fecha && v.importe > 0),
        '[CB.103.2] el escritor recibe los vecinos del depósito (misma cuenta y sucursal, ±3 días), con fecha e importe', llamadaCredito?.vecinos);
      const suma = (xs) => Math.round(xs.reduce((s, x) => s + x.importe, 0) * 100) / 100;
      ok(esc.llamadas.every((l) => suma(l.aplicaciones) === l.deposito.importe),
        'B. cada entrega reparte entre cortes exactamente el importe del depósito', esc.llamadas.map((l) => [l.deposito.importe, suma(l.aplicaciones)]));
      const fc = await fila(ids.credito);
      const rc = await crudo(ids.credito);
      ok(fc && fc.status === 'escrito' && fc.kepler_folio === '0000777' && fc.kepler_poliza === 4242 && fc.attempts === 1 && fc.written_at
        && fc.reference === armador.referenciaDeCobroTerminal(ids.credito) && fc.account_key === 'BCO9001' && fc.sale_date === '2026-11-28'
        && fc.deposit_date === '2026-11-29' && rc.amount === '900.25',
        'B. el escrito guarda folio, póliza, cuándo, la referencia SUITE-DT del depósito, la clave, los dos días y el importe', fc);
      ok(rc.evidence.version === 'CB.102' && rc.evidence.deposito.clave_kepler === 'BCO9001' && suma(rc.evidence.aplicaciones) === 900.25,
        'B. la evidencia queda congelada (versión del detector, la clave y el reparto)', rc.evidence);
      const fd = await fila(ids.debito);
      ok(fd.status === 'rechazado' && fd.attempts === 1 && fd.next_at === new Date(T0 + 15 * 60_000).toISOString() && /no contestó/.test(fd.note || ''),
        'B. el rechazo pasajero queda con su next_at (+15 min) y su nota', fd);

      // ── C. Idempotencia ─────────────────────────────────────────────────────────────────────────────────────
      const antes = esc.llamadas.length;
      const r2 = await correrPasada(dep, HOY);
      ok(r2.candidatos === 0 && esc.llamadas.length === antes, 'C. la pasada siguiente no llama al escritor: lo escrito no se repite y el next_at no ha llegado', r2);

      // ── D. Reclamo optimista y el escritor que revienta ─────────────────────────────────────────────────────
      a(16);
      // El débito (29-nov) va antes que el de 400 (1-dic). Mientras se escribe el débito, OTRA pasada reclama el de 400.
      esc.guion.set(ids.debito, [async () => {
        await trx(TABLA).where({ tenant_id: T, statement_line_id: ids.d400 })
          .update({ status: 'escribiendo', attempts: trx.raw('attempts + 1'), next_at: null, updated_at: new Date(reloj).toISOString() });
        throw new Error('se cortó la conexión');
      }]);
      const llamadas3 = esc.llamadas.length;
      const r3 = await correrPasada(dep, HOY);
      const nuevas3 = esc.llamadas.slice(llamadas3).map((l) => l.deposito.id);
      ok(r3.candidatos === 2 && nuevas3.length === 1 && nuevas3[0] === ids.debito,
        'D. vencido el next_at entran los dos, pero el que otra pasada reclamó a media corrida NO se escribe (el reclamo exige los intentos que leyó)', { r3, nuevas3 });
      const fd3 = await fila(ids.debito);
      ok(fd3.status === 'en_duda' && fd3.attempts === 2 && fd3.next_at === null && /COMMIT en duda/.test(fd3.note || '') && r3.en_duda === 1,
        'D. el escritor que revienta deja el depósito en_duda (Kepler pudo haberlo guardado), no rechazado', fd3);
      const f4003 = await fila(ids.d400);
      ok(f4003.status === 'escribiendo' && f4003.attempts === 2, 'D. el reclamo de la otra pasada queda intacto', f4003);

      // ── E. en_duda se retoma; escribiendo fresco no, abandonado sí ──────────────────────────────────────────
      esc.guion.set(ids.debito, [{ estado: 'cede', folio: '0000500', motivo: 'la tienda ya cobró este depósito' }]);
      const llamadas4 = esc.llamadas.length;
      const r4 = await correrPasada(dep, HOY);
      const nuevas4 = esc.llamadas.slice(llamadas4).map((l) => l.deposito.id);
      const fd4 = await fila(ids.debito);
      ok(nuevas4.length === 1 && nuevas4[0] === ids.debito && fd4.status === 'cedido' && fd4.kepler_folio === '0000500' && fd4.attempts === 3 && r4.cedidos === 1,
        'E. en_duda se retoma, y si la tienda ya lo tenía queda cedido con el folio de la TIENDA', { nuevas4, fd4 });
      ok(!nuevas4.includes(ids.d400), 'E. un escribiendo de hace 0 min no se toca (otra pasada lo está escribiendo)');
      // ⭐ El caso en que el reclamo depende de los INTENTOS y no del estado: dos pasadas ven el mismo `escribiendo`
      // abandonado; la otra lo reclama entre nuestra lectura y nuestro reclamo, y el estado sigue siendo `escribiendo`.
      a(16 + 11);
      gancho = { en: sp + 2, fn: () => trx(TABLA).where({ tenant_id: T, statement_line_id: ids.d400 })
        .update({ attempts: trx.raw('attempts + 1'), updated_at: new Date(reloj).toISOString() }) };
      const llamadas5 = esc.llamadas.length;
      const r5 = await correrPasada(dep, HOY);
      const f4005 = await fila(ids.d400);
      ok(r5.candidatos === 1 && esc.llamadas.length === llamadas5 && f4005.status === 'escribiendo' && f4005.attempts === 3,
        'E. un escribiendo abandonado que OTRA pasada retoma a la vez no se escribe dos veces: el estado no cambió, los intentos sí', { r5, f4005 });
      a(16 + 11 + 11);
      esc.guion.set(ids.d400, [escrito('0000778', 4243)]);
      const r5b = await correrPasada(dep, HOY);
      const f4005b = await fila(ids.d400);
      ok(r5b.candidatos === 1 && f4005b.status === 'escrito' && f4005b.kepler_folio === '0000778' && f4005b.attempts === 4,
        'E. un escribiendo abandonado más de 10 min se retoma (el proceso murió a media escritura) y se escribe', { r5b, f4005b });
      const llamadas6 = esc.llamadas.length;
      const r6 = await correrPasada(dep, HOY);
      ok(r6.candidatos === 0 && esc.llamadas.length === llamadas6, 'E. con los tres cerrados, la pasada no hace nada', r6);

      // ── F. La lectura ───────────────────────────────────────────────────────────────────────────────────────
      const e1 = await leerEstado(dep, '2026-11-15', HOY);
      ok(e1.medido && e1.resumen.escritos_por_la_suite === 2 && e1.resumen.cedidos_a_la_tienda === 1 && e1.resumen.rechazados === 0
        && e1.resumen.en_duda === 0 && e1.resumen.por_escribir === 0 && e1.resumen.con_dia_probado === 3,
        'F. la lectura cuenta lo que hizo la Suite (2 escritos, 1 cedido, 0 por escribir) sobre 3 depósitos con día probado', e1.resumen);
      ok(e1.escrituras.filter((x) => todos.includes(x.renglon_banco)).length === 3 && e1.configuracion.some((c) => c.sucursal === SUC && c.encendida),
        'F. trae las tres escrituras y la configuración de la sucursal', e1.configuracion);
      // El cobro que escribió la Suite ya está en Kepler (folio 0000777, aplicado al corte del 28): no detiene su día.
      const ua5 = (folio, capturista) => ({
        aplicaciones101: [{ doc: 'U-A-5', folio, clave: 'BCO9001', capturista, aplicado: 900.25 }],
        cobros: [{ sucursal: SUC, folio, clave: 'BCO9001', importe: 900.25, fecha: '2026-11-29', capturista }],
      });
      extra = ua5('0000777', 'REEDITADO');
      const e2 = await leerEstado(dep, '2026-11-15', HOY);
      ok(e2.resumen.con_dia_probado === 3 && !e2.detenidos.some((x) => x.dia === '2026-11-28'),
        'F. el cobro de la Suite en Kepler (por su folio en la bitácora) NO detiene su día', e2.detenidos);
      extra = ua5('0000999', 'CAJERA');
      const e3 = await leerEstado(dep, '2026-11-15', HOY);
      ok(e3.resumen.con_dia_probado === 1 && e3.detenidos.some((x) => x.dia === '2026-11-28' && x.motivo === 'la_tienda_ya_lo_tecleo'),
        'F. NEGATIVA: el mismo cobro capturado por la tienda SÍ detiene el día (la_tienda_ya_lo_tecleo)', e3.detenidos);
      // [CB.104] el día detenido trae su peso y sus depósitos, para abrirlo en la pantalla
      const d28 = e3.detenidos.find((x) => x.dia === '2026-11-28');
      ok(d28 && d28.depositos === 2 && d28.renglones_son === 'del_dia' && d28.importe_con_impuestos === 1500.5 && d28.tarjeta_del_dia_con_impuestos === 1500.5
        && d28.renglones.length === 2
        && d28.renglones.every((r) => r.fecha_banco === '2026-11-29' && r.cuenta === '9001' && r.clase && r.importe_con_impuestos > 0)
        && JSON.stringify(d28.renglones.map((r) => r.renglon_banco).sort()) === JSON.stringify([ids.credito, ids.debito].sort()),
        '[CB.104] el día detenido con su combinación probada trae sus dos depósitos (del día), su importe y la tarjeta del POS', d28);
      // ⛔ NEGATIVA: un día cuya tarjeta del POS no cuadra con nada trae CANDIDATOS: su suma no es el importe de ningún día.
      extra = { tarjeta50: 1111 };
      const eSin = await leerEstado(dep, '2026-11-15', HOY);
      const dSin = eSin.detenidos.find((x) => x.dia === '2026-11-28');
      ok(dSin && dSin.motivo === 'sin_combinacion' && dSin.renglones_son === 'candidatos' && dSin.importe_con_impuestos === null
        && dSin.tarjeta_del_dia_con_impuestos === 1611.5 && dSin.renglones.length >= 2,
        '[CB.104] NEGATIVA: un día sin combinación trae candidatos, sin importe sumado (null), y la tarjeta que registró el POS', dSin);
      extra = {};
      // [CB.103.2] Sólo la tarjeta detiene el día. El corte del 28 vende también 99.75 en efectivo, que la tienda teclea
      // desde la cuenta de terminal (Practicaja): antes eso detenía el día; ahora no. Rotulado «tarjeta», sí.
      const efectivo = (referencia) => ({
        importe101: 1099.75,
        aplicaciones101: [{ doc: 'U-A-5', folio: '0000888', clave: 'BCO9001', capturista: 'CAJERA', referencia, aplicado: 99.75 }],
        cobros: [{ sucursal: SUC, folio: '0000888', clave: 'BCO9001', importe: 99.75, fecha: '2026-11-29', capturista: 'CAJERA' }],
      });
      extra = efectivo('PRACTICAJA');
      const e4 = await leerEstado(dep, '2026-11-15', HOY);
      ok(e4.resumen.con_dia_probado === 3 && !e4.detenidos.some((x) => x.dia === '2026-11-28'),
        '[CB.103.2] el efectivo que la tienda teclea al corte desde la cuenta de terminal NO detiene el día', e4.detenidos);
      extra = efectivo('TARJETA');
      const e5 = await leerEstado(dep, '2026-11-15', HOY);
      ok(e5.resumen.con_dia_probado === 1 && e5.detenidos.some((x) => x.dia === '2026-11-28' && x.motivo === 'la_tienda_ya_lo_tecleo'),
        '[CB.103.2] CONTROL: el mismo cobro rotulado «tarjeta» SÍ lo detiene', e5.detenidos);
      // El candado sumado: la tienda tecleó UN cobro por el crédito y el débito juntos (900.25 + 600.25).
      const sumado = (sucursal) => ({ cobros: [{ sucursal, folio: '0000889', clave: 'BCO9001', importe: 1500.5, fecha: '2026-11-29', capturista: 'CAJERA' }] });
      extra = sumado(SUC);
      const e6 = await leerEstado(dep, '2026-11-15', HOY);
      ok(e6.resumen.con_dia_probado === 1 && e6.detenidos.some((x) => x.dia === '2026-11-28' && x.motivo === 'la_tienda_ya_lo_tecleo'),
        '[CB.103.2] un cobro de la tienda por la SUMA de dos depósitos detiene su día', e6.detenidos);
      extra = sumado('07');
      const e7 = await leerEstado(dep, '2026-11-15', HOY);
      ok(e7.resumen.con_dia_probado === 3 && !e7.detenidos.some((x) => x.dia === '2026-11-28'),
        '[CB.103.2] NEGATIVA: la misma suma tecleada en OTRA sucursal no lo detiene', e7.detenidos);
      extra = {};

      // ── H. [CB.103.3] El vigía del cobro doble ──────────────────────────────────────────────────────────────
      // Escritos por la Suite: el crédito (0000777) y el de 400 (0000778). El débito lo cedió a la tienda (0000500).
      const h1 = await leerEstado(dep, '2026-11-15', HOY);
      ok(h1.vigia.vigilados === 2 && h1.vigia.fuera_de_la_ventana === 0 && h1.vigia.cobros_dobles.length === 0,
        '[CB.103.3] CONTROL: los 2 escritos de la Suite se vigilan y, sin otro cobro de la tienda, ninguno es doble', h1.vigia);
      // La tienda vuelve a teclear el crédito (900.25) cuatro días después: el corte del 28 queda sobrecobrado.
      extra = { cobros: [{ sucursal: SUC, folio: '0000901', clave: 'BCO9001', importe: 900.25, fecha: '2026-12-03', capturista: 'CAJERA' }] };
      const h2 = await leerEstado(dep, '2026-11-15', HOY);
      const d2 = h2.vigia.cobros_dobles[0];
      ok(h2.vigia.cobros_dobles.length === 1 && d2.renglon_banco === ids.credito && d2.regla === 'mismo_importe' && d2.folio_suite === '0000777'
        && JSON.stringify(d2.cobros_de_la_tienda) === JSON.stringify([{ sucursal: SUC, folio: '0000901', importe_con_impuestos: 900.25 }])
        && d2.dia_venta === '2026-11-28' && /0000901/.test(d2.detalle) && /0000777/.test(d2.detalle),
        '[CB.103.3] la tienda vuelve a teclear un depósito escrito → la lectura lo nombra: el depósito, los dos folios y el importe', h2.vigia);
      // Con las nueve apagadas, lo escrito se sigue vigilando: la pasada lee los hechos y no llama al escritor.
      esc.encendidas = [];
      const lecturasH = lecturas, llamadasH = esc.llamadas.length;
      const rh = await correrPasada(dep, HOY);
      ok(rh.apagado && lecturas === lecturasH + 1 && esc.llamadas.length === llamadasH && rh.candidatos === 0 && rh.vigilados === 2
        && rh.cobros_dobles.length === 1 && /0000901/.test(rh.cobros_dobles[0]),
        '[CB.103.3] con las nueve APAGADAS el vigía sigue: lee los hechos, ve el cobro doble y no llama al escritor', { rh, lecturas });
      // NEGATIVA: sin nada escrito en la ventana (21 días antes de un HOY lejano), apagada no lee nada.
      const rl = await correrPasada(dep, '2027-03-01');
      ok(rl.apagado && lecturas === lecturasH + 1 && rl.vigilados === 0 && rl.cobros_dobles.length === 0,
        '[CB.103.3] NEGATIVA: apagada y sin nada escrito en la ventana, la pasada ni lee los hechos', { rl, lecturas });

      // ── I. [CB.103.5] El duplicado de la tienda se cancela solo (con la escritura apagada: lo escrito sigue ahí) ──
      const pedidos = [];
      let respuesta = (p) => ({ estado: 'cancelado', folio: p.folioTienda, poliza: 1, tabla: 'kdc22612', cortes: [] });
      esc.cancelador = [];
      esc.configuracionCancelador = (s) => ({ encendida: esc.cancelador.includes(s), motivos: [] });
      esc.cancelarDuplicadoDeTienda = async (p) => { pedidos.push(p); return respuesta(p); };
      const ri0 = await correrPasada(dep, HOY);
      ok(pedidos.length === 0 && ri0.duplicados_cancelados.length === 0 && ri0.cobros_dobles.length === 1,
        '[CB.103.5] NEGATIVA: con el cancelador apagado no se pide cancelar nada y el cobro doble se sigue gritando', ri0);
      esc.cancelador = [SUC];
      const ri1 = await correrPasada(dep, HOY);
      const p1 = pedidos[0] || {};
      ok(pedidos.length === 1 && p1.sucursal === SUC && p1.folioTienda === '0000901' && p1.folioSuite === '0000777' && p1.importeDeposito === 900.25
        && JSON.stringify(p1.cortesDelDia) === JSON.stringify(['0000101', '0000102'])
        && ri1.duplicados_cancelados.length === 1 && /0000901.*0000777/.test(ri1.duplicados_cancelados[0]) && ri1.cobros_dobles.length === 0,
        '[CB.103.5] CONTROL: encendido, pide cancelar el 0000901 de la tienda con el 0000777 de la Suite y los cortes del 28; el doble deja de gritarse', { ri1, p1 });
      respuesta = () => ({ estado: 'rechazado', motivo: 'motivo de prueba', reintentable: false });
      const ri2 = await correrPasada(dep, HOY);
      ok(ri2.duplicados_cancelados.length === 0 && ri2.cobros_dobles.length === 1 && ri2.fallas.some((f) => /0000901.*motivo de prueba/.test(f)),
        '[CB.103.5] si el cancelador rechaza, se dice por qué y el cobro doble se sigue gritando', ri2);
      // El cobro de la tienda por la SUMA de dos depósitos no es sólo este: no se pide cancelar, sigue para una persona.
      extra = { cobros: [{ sucursal: SUC, folio: '0000902', clave: 'BCO9001', importe: 1300.25, fecha: '2026-12-03', capturista: 'CAJERA' }] };
      const antesSuma = pedidos.length;
      const ri3 = await correrPasada(dep, HOY);
      ok(pedidos.length === antesSuma && ri3.duplicados_cancelados.length === 0,
        '[CB.103.5] NEGATIVA: un cobro de la tienda que no es sólo este depósito no se cancela solo', { ri3 });
      delete esc.configuracionCancelador; delete esc.cancelarDuplicadoDeTienda;
      extra = {};

      // ── J. [CB.103.6] El corte cobrado de más: la tienda aplica su efectivo al corte completo encima de la tarjeta ──
      const ap = (folio, capturista, aplicado, referencia) => ({ doc: 'U-A-5', folio, clave: capturista === 'SUITE' ? 'BCO9001' : 'BCO7133', capturista, referencia, aplicado });
      extra = { aplicaciones101: [ap('0000777', 'SUITE', 500, 'SUITE-DT-x'), ap('0000903', 'CAJERA', 1000, 'EFECTIVO')] };
      const rj = await correrPasada(dep, HOY);
      ok(rj.cortes_cobrados_de_mas.length === 1 && /corte 0000101 \(Caja 1-50\)/.test(rj.cortes_cobrados_de_mas[0])
        && /de más por \$500\.00/.test(rj.cortes_cobrados_de_mas[0]) && /0000903 por \$1000\.00/.test(rj.cortes_cobrados_de_mas[0]) && rj.cobros_dobles.length === 0,
        '[CB.103.6] CONTROL: la Suite aplicó 500 de tarjeta y la tienda el corte completo (1,000) → la pasada nombra el corte, cuánto pasa y los dos folios', rj);
      // La pantalla lee lo mismo, con el día del corte por el arqueo, y sólo los días de venta del rango.
      const ej = await leerEstado(dep, '2026-11-15', HOY);
      const cj = ej.vigia.cortes_cobrados_de_mas;
      ok(cj && cj.length === 1 && cj[0].corte === '0000101' && cj[0].dia_venta === '2026-11-28' && cj[0].de_mas_con_impuestos === 500
        && cj[0].folios_suite.join() === '0000777' && cj[0].cobros_de_la_tienda.length === 1 && cj[0].cobros_de_la_tienda[0].folio === '0000903'
        && cj[0].cobros_de_la_tienda[0].aplicado_con_impuestos === 1000,
        '[CB.103.6] CONTROL: la lectura de la pantalla trae el corte, su día de venta, lo de más y los dos documentos', cj);
      const ejFuera = await leerEstado(dep, '2026-11-29', HOY);
      ok(Array.isArray(ejFuera.vigia.cortes_cobrados_de_mas) && ejFuera.vigia.cortes_cobrados_de_mas.length === 0,
        '[CB.103.6] NEGATIVA: un corte del 28-nov no sale en un rango que empieza el 29 (el lector lo evalúa, la pantalla no lo publica)', ejFuera.vigia);
      extra = { aplicaciones101: [ap('0000777', 'SUITE', 500, 'SUITE-DT-x'), ap('0000903', 'CAJERA', 500, 'EFECTIVO')] };
      const rj2 = await correrPasada(dep, HOY);
      ok(rj2.cortes_cobrados_de_mas.length === 0,
        '[CB.103.6] NEGATIVA: si la tienda aplica sólo el efectivo, el corte cuadra y no se avisa', rj2);
      const ej2 = await leerEstado(dep, '2026-11-15', HOY);
      ok(ej2.vigia.cortes_cobrados_de_mas.length === 0, '[CB.103.6] NEGATIVA: tampoco en la pantalla', ej2.vigia);
      extra = {};

      // ── K. [CB.103.7] La Suite corrige el corte cobrado de más: mueve lo que sobra a la caja del mismo día que debe ──
      const TR = 'finance.bank_terminal_corte_reassignments';
      if (!(await trx.raw('SELECT to_regclass(?) t', [TR])).rows[0].t) {
        noMedido(`la base no tiene ${TR} (falta la migración 20261209152412): la corrección no se probó contra Postgres`);
      } else {
        const pedidosR = [];
        const guionR = [];
        let reasignadorOn = true;
        esc.configuracionReasignador = (s) => ({ encendida: reasignadorOn && s === SUC, motivos: [] });
        esc.reasignarCorteDeMas = async (x) => { pedidosR.push(x); const g = guionR.shift(); if (!g) throw new Error('el guion del reasignador está vacío'); return g; };
        // La tienda aplicó su efectivo (0000903) al corte completo de la caja 1 encima de la tarjeta de la Suite (0000777),
        // y el mismo cobro a la caja 2, que quedó debiendo 900.50.
        const deMas = (aplicado101) => ({
          aplicaciones101: [ap('0000777', 'SUITE', 500, 'SUITE-DT-x'), ap('0000903', 'CAJERA', aplicado101, 'EFECTIVO')],
          importe102: 1000.5, aplicaciones102: [ap('0000903', 'CAJERA', 100, 'EFECTIVO')],
        });
        const filaR = async () => (await trx(TR).where({ tenant_id: T, kepler_branch: SUC, cobro_folio: '0000903' }).orderBy('created_at')
          .select('status', 'amount', 'from_corte', 'to_corte', 'from_applied_before', 'to_applied_before', 'from_balance_before', 'from_balance_after',
            'to_balance_after', 'kepler_poliza', 'note', 'attempts', 'next_at')).map((x) => ({ ...x, next_at: x.next_at ? new Date(x.next_at).toISOString() : null }));
        extra = deMas(1000);
        a(1000);
        guionR.push({ estado: 'reasignado', poliza: 55, tabla: 'kdc22611', desde: { corte: '0000101', antes: -500, despues: 0 }, hacia: { corte: '0000102', antes: 900.5, despues: 400.5 } });
        const rk = await correrPasada(dep, HOY);
        const p0 = pedidosR[0];
        ok(pedidosR.length === 1 && p0.folioTienda === '0000903' && p0.monto === 500 && p0.desde.corte === '0000101' && p0.desde.aplicado === 1000
          && p0.hacia.corte === '0000102' && p0.hacia.aplicado === 100 && p0.diaVenta === '2026-11-28',
          '[CB.103.7] CONTROL: la pasada pide mover 500 del 0000903 del corte 0000101 a la caja 2 (0000102), del mismo día', pedidosR);
        ok(rk.cortes_corregidos.length === 1 && /movió \$500\.00 del U-A-5 0000903/.test(rk.cortes_corregidos[0]) && rk.cortes_cobrados_de_mas.length === 0,
          '[CB.103.7] lo corregido sale como corregido y ya no como «cobrado de más»', rk);
        const k1 = await filaR();
        ok(k1.length === 1 && k1[0].status === 'reasignado' && k1[0].amount === '500.00' && k1[0].from_applied_before === '1000.00'
          && k1[0].to_applied_before === '100.00' && Number(k1[0].from_balance_before) === -500 && Number(k1[0].from_balance_after) === 0
          && Number(k1[0].to_balance_after) === 400.5 && k1[0].kepler_poliza === 55 && /0000903/.test(k1[0].note || ''),
          '[CB.103.7] la huella queda en la bitácora: cuánto, de qué cobro, los dos cortes, el antes y el después y la póliza', k1);
        // El mismo plan (Kepler todavía no se lee corregido) no se intenta dos veces.
        guionR.push({ estado: 'rechazado', motivo: 'no debía llamarse', reintentable: false });
        await correrPasada(dep, HOY);
        ok(pedidosR.length === 1, '[CB.103.7] NEGATIVA: el mismo plan ya reasignado no se vuelve a pedir', pedidosR.length);
        guionR.length = 0;

        // Rechazo sin reintento: otro plan (la tienda cambió lo aplicado), se guarda y no se repite.
        extra = deMas(1100);
        guionR.push({ estado: 'rechazado', motivo: 'Las aplicaciones cambiaron desde que se leyeron', reintentable: false });
        const rk2 = await correrPasada(dep, HOY);
        const k2 = (await filaR()).find((x) => x.from_applied_before === '1100.00');
        ok(pedidosR.length === 2 && k2 && k2.status === 'rechazado' && k2.next_at === null && /cambiaron/.test(k2.note || '')
          && rk2.cortes_cobrados_de_mas.length === 1 && rk2.fallas.some((x) => /0000101: no se corrigió/.test(x)),
          '[CB.103.7] NEGATIVA: un rechazo sin reintento queda en la bitácora, se grita, y el corte sigue «cobrado de más»', { k2, rk2 });
        await correrPasada(dep, HOY);
        ok(pedidosR.length === 2, '[CB.103.7] NEGATIVA: un plan rechazado sin reintento no se vuelve a pedir', pedidosR.length);

        // Rechazo pasajero: se reintenta después de 10 minutos, no antes.
        extra = deMas(1200);
        guionR.push({ estado: 'rechazado', motivo: 'could not obtain lock', reintentable: true });
        await correrPasada(dep, HOY);
        let k3 = (await filaR()).find((x) => x.from_applied_before === '1200.00');
        ok(k3 && k3.status === 'rechazado' && k3.next_at === new Date(T0 + 1010 * 60_000).toISOString(),
          '[CB.103.7] un rechazo pasajero queda con su reintento a los 10 minutos', k3);
        a(1005);
        await correrPasada(dep, HOY);
        ok(pedidosR.length === 3, '[CB.103.7] NEGATIVA: antes de su reintento no se vuelve a pedir', pedidosR.length);
        a(1011);
        guionR.push({ estado: 'reasignado', poliza: 56, tabla: 'kdc22611', desde: { corte: '0000101', antes: -500, despues: 0 }, hacia: { corte: '0000102', antes: 900.5, despues: 400.5 } });
        await correrPasada(dep, HOY);
        k3 = (await filaR()).find((x) => x.from_applied_before === '1200.00');
        ok(pedidosR.length === 4 && k3.status === 'reasignado' && k3.attempts === 2 && k3.next_at === null && k3.kepler_poliza === 56,
          '[CB.103.7] CONTROL: pasado su reintento se pide otra vez, y el renglón suma el intento y queda reasignado', k3);

        // Apagado: no se pide nada y el corte sigue avisándose.
        extra = deMas(1300);
        reasignadorOn = false;
        const rk5 = await correrPasada(dep, HOY);
        ok(pedidosR.length === 4 && rk5.cortes_cobrados_de_mas.length === 1 && rk5.cortes_corregidos.length === 0,
          '[CB.103.7] NEGATIVA: con el reasignador apagado no se pide nada y el corte sigue «cobrado de más»', rk5);
        // La pantalla dice quién lo corrige: apagado → la tienda, con el porqué; encendido y con plan → la Suite.
        const ck1 = (await leerEstado(dep, '2026-11-15', HOY)).vigia.cortes_cobrados_de_mas;
        ok(ck1 && ck1.length === 1 && ck1[0].correccion.por === 'tienda' && /apagada/.test(ck1[0].correccion.motivo || ''),
          '[CB.103.7] NEGATIVA: con el reasignador apagado la pantalla dice que lo corrige la tienda, y por qué', ck1);
        reasignadorOn = true;
        const ck2 = (await leerEstado(dep, '2026-11-15', HOY)).vigia.cortes_cobrados_de_mas;
        ok(ck2 && ck2.length === 1 && ck2[0].correccion.por === 'suite' && ck2[0].correccion.motivo === null,
          '[CB.103.7] CONTROL: encendido y con plan, la pantalla dice que lo corrige la Suite sola', ck2);

        // Sin plan (la caja 2 no tiene el mismo cobro): no se pide nada.
        reasignadorOn = true;
        extra = { ...deMas(1400), aplicaciones102: [ap('0000904', 'CAJERA', 100, 'EFECTIVO')] };
        await correrPasada(dep, HOY);
        ok(pedidosR.length === 4, '[CB.103.7] NEGATIVA: sin una caja del mismo día con el mismo cobro, no se pide nada', pedidosR.length);
        const ck3 = (await leerEstado(dep, '2026-11-15', HOY)).vigia.cortes_cobrados_de_mas;
        ok(ck3 && ck3.length === 1 && ck3[0].correccion.por === 'tienda' && /mismo cobro/.test(ck3[0].correccion.motivo || ''),
          '[CB.103.7] NEGATIVA: sin plan, aunque esté encendido, la pantalla dice que lo corrige la tienda y por qué la Suite no pudo', ck3);

        // Dos cortes de más del mismo día con el mismo cobro: si el primero se rechaza, el segundo no se intenta en esa pasada
        // (se armó contando con lo que movía el primero).
        extra = { ...deMas(1500),
          cortesExtra: [{ sucursal: SUC, folio: '0000104', referencia: 'Caja 4-53', importe: 700, estatus: '', aplicaciones: [ap('0000778', 'SUITE', 300, 'SUITE-DT-y'), ap('0000903', 'CAJERA', 700, 'EFECTIVO')] }],
          turnosExtra: [{ sucursal: SUC, dia: '2026-11-28', caja: '4', folio: '53', tarjeta: 300, cerrado: true }] };
        guionR.push({ estado: 'rechazado', motivo: 'Kepler dijo que no', reintentable: false });
        guionR.push({ estado: 'reasignado', poliza: 57, tabla: 'kdc22611', desde: { corte: '0000104', antes: -300, despues: 0 }, hacia: { corte: '0000102', antes: 900.5, despues: 600.5 } });
        const antesDos = pedidosR.length;
        await correrPasada(dep, HOY);
        ok(pedidosR.length === antesDos + 1 && pedidosR[antesDos].desde.corte === '0000101',
          '[CB.103.7] NEGATIVA: si se rechaza el primer plan de un cobro, el siguiente del MISMO cobro no se intenta en esa pasada', pedidosR.slice(antesDos));
        guionR.length = 0;

        // app_runtime no borra la huella.
        ok(/permission|permiso/i.test(await falla((tt) => tt(TR).where({ tenant_id: T }).del()) || ''),
          '[CB.103.7] app_runtime no puede borrar la bitácora de las correcciones');
        delete esc.configuracionReasignador; delete esc.reasignarCorteDeMas;
        extra = {};
      }
      esc.encendidas = [SUC];
      extra = {};
      // [CB.104] El lector evalúa cinco días de cada lado; la lectura publica SÓLO el rango pedido. Hasta el 28-nov: el día
      // 28 (2 depósitos) sí; el 30 (el de 400) no, aunque se evalúe; y los depósitos del rango por fecha del banco: 0.
      const eR = await leerEstado(dep, '2026-11-15', '2026-11-28');
      ok(eR.resumen.con_dia_probado === 2 && eR.resumen.depositos === 0 && !eR.detenidos.some((x) => x.dia > '2026-11-28'),
        '[CB.104] la lectura publica sólo el rango pedido: el día 30 se evalúa pero no se publica', eR.resumen);

      // ── G. Restricciones, RLS, sin borrar ───────────────────────────────────────────────────────────────────
      const base = (p = {}) => ({
        tenant_id: T, statement_line_id: randomUUID(), kepler_branch: SUC, account_key: 'BCO9001', deposit_date: '2026-11-29',
        sale_date: '2026-11-28', amount: 10, reference: 'SUITE-DT-0123456789a', status: 'rechazado', evidence: '{}', ...p,
      });
      const ins = (p) => falla((t) => t(TABLA).insert(base(p)));
      ok(/status_ck/.test(await ins({ status: 'inventado' }) || ''), 'G. un estado que no existe → rechazado por la base (status_ck)');
      ok(/folio_ck/.test(await ins({ status: 'escrito', kepler_folio: null }) || ''), 'G. escrito sin folio → rechazado (folio_ck): sin folio no se puede decir que Kepler lo tiene');
      ok(/folio_ck/.test(await ins({ status: 'cedido', kepler_folio: '12' }) || ''), 'G. cedido con un folio que no es de 7 dígitos → rechazado (folio_ck)');
      ok(/reference_ck/.test(await ins({ reference: 'OTRA-COSA' }) || ''), 'G. una referencia que no es SUITE-DT-<hash> → rechazada (reference_ck)');
      ok(/amount_ck/.test(await ins({ amount: 0 }) || ''), 'G. importe cero → rechazado (amount_ck)');
      ok(await ins({}) === null, 'G. CONTROL: el mismo renglón, bien formado, sí entra');
      ok(/unique|duplicate|duplicad/i.test(await ins({ statement_line_id: ids.credito }) || ''), 'G. el mismo depósito dos veces → llave única (tenant, renglón del banco)');
      ok(/permission|permiso/i.test(await falla((t) => t(TABLA).where({ statement_line_id: ids.credito }).del()) || ''),
        'G. app_runtime NO borra: una escritura en Kepler no se olvida');
      await fijarTenant(OTRO);
      const ajenas = (await leerBitacora(trx, OTRO)).length + (await trx(TABLA).whereIn('statement_line_id', todos).count({ n: '*' }))[0].n * 1;
      ok(ajenas === 0, 'G. RLS: con otro tenant no se ve ningún renglón', ajenas);
      ok(/row-level security|seguridad|pol[ií]tica/i.test(await ins({}) || ''), 'G. RLS: con otro tenant no se puede escribir un renglón de éste (WITH CHECK)');
      await fijarTenant(T);

      throw Object.assign(new Error('rollback'), { esRollback: true });
    }).catch((e) => { if (!e.esRollback) throw e; });

    const quedaron = await knex.transaction(async (t) => {
      await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      return (await t.raw(`SELECT count(*)::int n FROM ${TABLA} WHERE statement_line_id = ANY(?::uuid[])`, [todos])).rows[0].n;
    });
    ok(quedaron === 0, 'ROLLBACK real: no quedó ningún renglón de la prueba');
  } catch (e) {
    fail++;
    console.log('  ✗ error inesperado:', e.stack || e.message);
  } finally {
    await knex.destroy();
    console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
    process.exit(fail ? 1 : (pass ? 0 : 2));
  }
})();
