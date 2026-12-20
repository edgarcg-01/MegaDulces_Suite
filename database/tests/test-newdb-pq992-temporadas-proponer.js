/**
 * `[PQ.99.2]` «Proponer el año siguiente» contra una base REAL (ley 6: un endpoint que ESCRIBE no está probado
 * hasta que corrió contra base real, con el rol de la app y con lo que manda la pantalla).
 *
 * Carga con ts-node el MISMO `temporadas.repo.ts` que usa la API y lo corre como `app_runtime` con el tenant
 * puesto (RLS y GRANT de producción). Todo en UNA transacción que se revierte.
 *
 * ⭐ Los valores esperados NO salen del código que se prueba: las fechas fijas se calculan sumando años al texto
 *    y el Día del Padre contando domingos en el calendario, con una función de esta prueba. La prueba no depende
 *    del día en que corra: propone el año siguiente al de hoy en México.
 *
 * ⛔ Escribe (y revierte): no corre contra producción (`assertSafeTarget`). A mano, con `DATABASE_URL_NEW`
 * apuntando a una base local (localhost):
 *   node database/tests/test-newdb-pq992-temporadas-proponer.js
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq992-temporadas-proponer');
const { noMedido, correr } = require('./_lib/no-medido');
const RAIZ = path.resolve(__dirname, '..', '..');

let R;
let T132;
try {
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  R = require(path.join(RAIZ, 'libs/commercial/src/lib/temporadas/temporadas.repo.ts'));
  // La cola de la bandeja «Temporadas por confirmar» (PQ.132): el MISMO texto que corre en producción.
  T132 = require(path.join(RAIZ, 'libs/trade/src/lib/users/temporadas-por-confirmar.sql.ts'));
} catch (e) {
  noMedido(`no se pudo cargar el repositorio con ts-node: ${e.message}`);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);
const mig = require('../migrations-newdb/20261110010537_pq94_temporadas_calendario_y_productos.js');

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTRO_TENANT = '00000000-0000-0000-0000-0000000e9920';

let ok = 0;
let ko = 0;
const check = (desc, cond, detalle) => {
  if (cond) { ok += 1; console.log(`  ✓ ${desc}`); }
  else { ko += 1; console.log(`  ✗ ${desc}${detalle !== undefined ? `  → ${JSON.stringify(detalle)}` : ''}`); }
};
/** Corre `fn` en un SAVEPOINT; devuelve el error (o null) y deja la transacción usable. */
async function errorDe(trx, fn) {
  await trx.raw('SAVEPOINT sp_pq992');
  try { await fn(); await trx.raw('RELEASE SAVEPOINT sp_pq992'); return null; } catch (e) { await trx.raw('ROLLBACK TO SAVEPOINT sp_pq992'); return e; }
}

// ── Testigos propios (no los del contrato) ─────────────────────────────────────────────────────────
/** La misma fecha k años después, sobre el texto (sin 29-feb en lo que aquí se usa). */
const masAnios = (s, k) => (s == null ? null : `${Number(s.slice(0, 4)) + k}${s.slice(4)}`);
const pad = (n) => String(n).padStart(2, '0');
const texto = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
/** El tercer domingo de junio, contando día por día. */
function tercerDomingoDeJunio(y) {
  let domingos = 0;
  for (let dia = 1; dia <= 30; dia += 1) {
    const d = new Date(Date.UTC(y, 5, dia));
    if (d.getUTCDay() === 0 && (domingos += 1) === 3) return d;
  }
  throw new Error('junio sin tres domingos');
}
const correrDias = (d, n) => texto(new Date(d.getTime() + n * 86400000));
const bisiesto = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

correr(async () => {
  console.log('\n[PQ.99.2] Proponer el año siguiente — el repositorio real, como app_runtime\n');
  const trx = await knex.transaction();
  try {
    if ((await trx.raw('show transaction_read_only')).rows[0].transaction_read_only === 'on') noMedido('la conexión es de sólo lectura');
    if (!(await trx('identity.tenants').where({ id: TENANT }).first('id'))) noMedido(`no existe el tenant ${TENANT}`);
    if (!(await trx.schema.withSchema('catalog').hasTable('season_products'))) await mig.up(trx);
    if (typeof R.proponerAnio !== 'function' || typeof R.insertarPropuesta !== 'function') noMedido('el repositorio no trae proponerAnio / insertarPropuesta');

    const usuario = await trx('identity.users').where({ tenant_id: TENANT }).first('id', 'username');
    if (!usuario) noMedido('la base no tiene usuarios del tenant');
    const quien = { userId: usuario.id, username: usuario.username ?? null };

    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const Y = Number(hoy.slice(0, 4));
    const OBJ = Y + 1;
    const sembradas = await trx('catalog.seasons').where({ tenant_id: TENANT, active: true }).whereNull('deleted_at').select('id', 'key', 'name', 'date_rule');
    if (sembradas.length < 7) noMedido('la base no trae las 7 temporadas sembradas');
    if (await trx('catalog.season_dates').where({ tenant_id: TENANT, year: OBJ }).whereNull('deleted_at').first('id')) {
      noMedido(`la base ya trae fechas de ${OBJ}: esta prueba necesita una base sin ese año`);
    }

    // Dos temporadas de prueba, como superusuario: una sin ningún año (no hay de dónde copiar) y una cuyo remate
    // cae en 29-feb (al copiarse a un año no bisiesto, el remate choca con el fin de la venta).
    const [sinAnios] = await trx('catalog.seasons').insert({ tenant_id: TENANT, key: 'pq992_sin_anios', name: 'PQ992 sin años', date_rule: 'fija', sort_order: 900, created_by_username: 'prueba-pq992' }).returning('id');
    const [bisi] = await trx('catalog.seasons').insert({ tenant_id: TENANT, key: 'pq992_bisiesto', name: 'PQ992 bisiesto', date_rule: 'fija', sort_order: 901, created_by_username: 'prueba-pq992' }).returning('id');
    await trx('catalog.season_dates').insert({ tenant_id: TENANT, season_id: bisi.id, year: 2024, sale_from: '2024-02-01', sale_to: '2024-02-28', clearance_from: '2024-02-29', status: 'propuesta', proposal_source: 'prueba-pq992', created_by_username: 'prueba-pq992' });

    const estadoAntes = (await trx('catalog.v_product_season_status').where({ tenant_id: TENANT }).count('* as n'))[0].n;

    // Desde aquí, como la API en producción: rol de la app y tenant puesto (RLS + GRANT reales).
    await trx.raw('SET LOCAL ROLE app_runtime');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

    // 0 · San Valentín del año anterior al objetivo se confirma CON compra y corte (D3: se copian).
    const sv = sembradas.find((s) => s.key === 'san_valentin');
    const filaSV = await trx('catalog.season_dates').where({ tenant_id: TENANT, season_id: sv.id }).where('year', '<', OBJ).whereNull('deleted_at').orderBy('year', 'desc')
      .first('id', 'year', trx.raw(`to_char(sale_from,'YYYY-MM-DD') AS sale_from`), trx.raw(`to_char(sale_to,'YYYY-MM-DD') AS sale_to`), trx.raw(`to_char(clearance_from,'YYYY-MM-DD') AS clearance_from`));
    const svBuy = `${filaSV.year - 1}-12-15`;
    const svCut = `${filaSV.year}-02-07`;
    await R.confirmarFechas(trx, TENANT, quien, filaSV.id, { sale_from: filaSV.sale_from, sale_to: filaSV.sale_to, buy_by: svBuy, cutoff: svCut, clearance_from: filaSV.clearance_from });

    // 1 · Lo que se rechaza entero.
    for (const malo of [Y - 1, Y + 2, '2027x', null]) {
      const e = await errorDe(trx, () => R.proponerAnio(trx, TENANT, quien, { year: malo }));
      check(`año ${JSON.stringify(malo)} → invalida «Sólo se puede proponer ${Y} o ${Y + 1}.»`, e?.tipo === 'invalida' && e.message === `Sólo se puede proponer ${Y} o ${Y + 1}.`, e?.message);
    }
    const eSinQuien = await errorDe(trx, () => R.proponerAnio(trx, TENANT, { userId: '', username: null }, { year: OBJ }));
    check('sin usuario → invalida (nadie propone en anónimo)', eSinQuien?.tipo === 'invalida', eSinQuien?.message);
    check('lo rechazado no dejó ninguna fila', (await trx('catalog.season_dates').where({ tenant_id: TENANT, year: OBJ }).whereNull('deleted_at')).length === 0);

    // 2 · Proponer el año siguiente.
    const r1 = await R.proponerAnio(trx, TENANT, quien, { year: OBJ });
    const de = (r, id) => r.temporadas.find((t) => t.season_id === id);
    check('la respuesta trae el año y una línea por temporada activa (7 + 2 de prueba)', r1.year === OBJ && r1.temporadas.length === 9, r1.temporadas.map((t) => [t.temporada, t.resultado]));
    check('las 7 sembradas quedan «creada»', sembradas.every((s) => de(r1, s.id)?.resultado === 'creada'), r1.temporadas.map((t) => [t.temporada, t.resultado, t.motivo]));
    check('la que no tiene ningún año → sin_anio_anterior, con su motivo', de(r1, sinAnios.id)?.resultado === 'sin_anio_anterior' && de(r1, sinAnios.id).motivo === 'No tiene un año anterior de dónde copiar.', de(r1, sinAnios.id));
    const espBisi = bisiesto(OBJ) ? 'creada' : 'invalida';
    check(`la del remate en 29-feb → ${espBisi} (${OBJ} ${bisiesto(OBJ) ? 'es' : 'no es'} bisiesto)`, de(r1, bisi.id)?.resultado === espBisi
      && (espBisi === 'creada' || (de(r1, bisi.id).motivo === 'El remate empieza después de que termina la venta.' && de(r1, bisi.id).desde_anio === 2024)), de(r1, bisi.id));
    check('el orden es el del calendario (sort_order): San Valentín primero, las de prueba al final', r1.temporadas[0].season_id === sv.id
      && r1.temporadas[7].season_id === sinAnios.id && r1.temporadas[8].season_id === bisi.id, r1.temporadas.map((t) => t.temporada));

    const filas = await trx('catalog.season_dates').where({ tenant_id: TENANT, year: OBJ }).whereNull('deleted_at')
      .select('season_id', 'status', 'proposal_source', 'created_by', 'created_by_username', 'confirmed_by', 'confirmed_at',
        trx.raw(`to_char(sale_from,'YYYY-MM-DD') AS sale_from`), trx.raw(`to_char(sale_to,'YYYY-MM-DD') AS sale_to`),
        trx.raw(`to_char(buy_by,'YYYY-MM-DD') AS buy_by`), trx.raw(`to_char(cutoff,'YYYY-MM-DD') AS cutoff`), trx.raw(`to_char(clearance_from,'YYYY-MM-DD') AS clearance_from`));
    const creadas = r1.temporadas.filter((t) => t.resultado === 'creada').length;
    check(`en la base quedan tantas filas de ${OBJ} como «creada» dice la respuesta (${creadas})`, filas.length === creadas, filas.length);
    check('todas «propuesta», sin confirmación, con quién propuso y de dónde salieron', filas.every((f) => f.status === 'propuesta' && f.confirmed_by === null
      && f.confirmed_at === null && f.created_by === quien.userId && f.created_by_username === quien.username
      && f.proposal_source.includes(`«Proponer ${OBJ}»`)), filas.map((f) => [f.status, f.created_by, f.proposal_source]));

    // San Valentín: cada fecha k años después, incluidas la compra y el corte que se confirmaron (D3).
    const k = OBJ - filaSV.year;
    const fSV = filas.find((f) => f.season_id === sv.id);
    const espSV = { sale_from: masAnios(filaSV.sale_from, k), sale_to: masAnios(filaSV.sale_to, k), buy_by: masAnios(svBuy, k), cutoff: masAnios(svCut, k), clearance_from: masAnios(filaSV.clearance_from, k) };
    check(`San Valentín ${OBJ} = cada fecha ${k} año(s) después, con la compra y el corte confirmados`, fSV && Object.entries(espSV).every(([c, v]) => fSV[c] === v), { fSV, espSV });
    check('la respuesta lleva las mismas fechas que la base', JSON.stringify(de(r1, sv.id).fechas) === JSON.stringify({ sale_from: fSV.sale_from, sale_to: fSV.sale_to, buy_by: fSV.buy_by, cutoff: fSV.cutoff, clearance_from: fSV.clearance_from }), de(r1, sv.id).fechas);
    if (OBJ === 2027) check('(calendario) San Valentín 2027 = 2027-01-05 → 2027-02-14, remate 2027-02-15, compra 2026-12-15, corte 2027-02-07',
      fSV.sale_from === '2027-01-05' && fSV.sale_to === '2027-02-14' && fSV.clearance_from === '2027-02-15' && fSV.buy_by === '2026-12-15' && fSV.cutoff === '2027-02-07', fSV);

    // Día del Padre (móvil): la venta termina el tercer domingo de junio y las demás guardan su distancia.
    const padre = sembradas.find((s) => s.key === 'dia_del_padre');
    const fP = filas.find((f) => f.season_id === padre.id);
    const dom = tercerDomingoDeJunio(OBJ);
    check(`Día del Padre ${OBJ}: termina el tercer domingo de junio (${texto(dom)}), empieza 21 días antes y el remate al día siguiente`,
      fP && fP.sale_to === texto(dom) && fP.sale_from === correrDias(dom, -21) && fP.clearance_from === correrDias(dom, 1) && fP.buy_by === null && fP.cutoff === null, fP);
    if (OBJ === 2027) check('(calendario) Día del Padre 2027 = 2027-05-30 → 2027-06-20, remate 2027-06-21', fP.sale_from === '2027-05-30' && fP.sale_to === '2027-06-20' && fP.clearance_from === '2027-06-21', fP);
    check('la fuente del Día del Padre dice la regla móvil en llano', /tercer domingo de junio/.test(fP.proposal_source), fP.proposal_source);

    // 2b · La bandeja «Temporadas por confirmar» (PQ.132) recibe la propuesta si su venta empieza en 45 días o menos.
    const cola = (await trx.raw(`SELECT * FROM ${T132.SQL_TEMPORADAS_EN_VENTANA}`, [TENANT, TENANT])).rows;
    const filaSVObj = await trx('catalog.season_dates').where({ tenant_id: TENANT, season_id: sv.id, year: OBJ }).whereNull('deleted_at').first('id');
    const faltan = diasEntre(hoy, fSV.sale_from);
    const debeEntrar = faltan <= 45;
    check(`la bandeja «Temporadas por confirmar» ${debeEntrar ? 'recibe' : 'todavía no recibe'} San Valentín ${OBJ} (faltan ${faltan} días para su venta; entra a 45)`,
      cola.some((c) => c.id === filaSVObj.id) === debeEntrar, cola.map((c) => [c.temporada, c.year, c.status]));

    // 3 · Lo propuesto no frena nada: el estado de hoy no cambia.
    await trx.raw('RESET ROLE');
    const estadoDespues = (await trx('catalog.v_product_season_status').where({ tenant_id: TENANT }).count('* as n'))[0].n;
    await trx.raw('SET LOCAL ROLE app_runtime');
    check('el estado de los productos (v_product_season_status) no cambió', String(estadoAntes) === String(estadoDespues), { estadoAntes, estadoDespues });

    // 4 · Repetir no duplica.
    const r2 = await R.proponerAnio(trx, TENANT, quien, { year: OBJ });
    check('repetir: ninguna «creada»; las ya creadas dicen «ya_existia»', r2.temporadas.every((t) => t.resultado !== 'creada')
      && r1.temporadas.filter((t) => t.resultado === 'creada').every((t) => de(r2, t.season_id).resultado === 'ya_existia'), r2.temporadas.map((t) => [t.temporada, t.resultado]));
    check('y la base sigue con las mismas filas', (await trx('catalog.season_dates').where({ tenant_id: TENANT, year: OBJ }).whereNull('deleted_at')).length === filas.length);
    // La carrera: dos personas proponen a la vez y la segunda inserta sobre lo que la primera ya creó.
    let insertoOtraVez;
    const eCarrera = await errorDe(trx, async () => { insertoOtraVez = await R.insertarPropuesta(trx, TENANT, quien, sv.id, OBJ, espSV, 'carrera'); });
    check('la segunda inserción del mismo año no truena ni duplica: devuelve false', eCarrera === null && insertoOtraVez === false, eCarrera?.code || eCarrera?.message || insertoOtraVez);

    // 5 · El año en curso también se puede pedir (la respuesta dice qué ya existía).
    const r3 = await R.proponerAnio(trx, TENANT, quien, { year: Y });
    check(`proponer ${Y} (el año en curso) es válido y no toca lo que ya tenía ${Y}`, r3.year === Y
      && sembradas.every((s) => ['ya_existia', 'creada'].includes(de(r3, s.id)?.resultado)), r3.temporadas.map((t) => [t.temporada, t.resultado]));

    // 6 · Otro tenant: no ve ni crea nada, y la RLS no deja escribir en el tenant ajeno.
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO_TENANT]);
    const rOtro = await R.proponerAnio(trx, OTRO_TENANT, quien, { year: OBJ });
    check('otro tenant: no ve ninguna temporada y no crea nada', rOtro.temporadas.length === 0, rOtro);
    // (en una temporada SIN fila de ese año: con ON CONFLICT DO NOTHING, Postgres sólo revisa la RLS de lo que inserta)
    const eRls = await errorDe(trx, () => R.insertarPropuesta(trx, TENANT, quien, sinAnios.id, OBJ, espSV, 'cruzado'));
    check('con la sesión de otro tenant, insertar en mega_dulces lo frena la RLS', eRls && eRls.code === '42501', eRls?.code || eRls?.message || 'no tronó');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    await trx.raw('RESET ROLE');
  } finally {
    await trx.rollback().catch(() => undefined);
  }

  // 7 · Dos personas proponen a la vez, en dos conexiones y con COMMIT de verdad: quedan 7 filas, no 14, y la
  //     segunda no truena. Lo creado aquí se borra al final (marcado con su propio nombre de usuario).
  const MARCA = 'prueba-pq992-carrera';
  const usuario = await knex('identity.users').where({ tenant_id: TENANT }).first('id');
  const quienCarrera = { userId: usuario.id, username: MARCA };
  const Y = Number((await knex.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY') AS y`)).rows[0].y);
  const OBJ = Y + 1;
  const preparar = async (t) => {
    await t.raw('SET LOCAL ROLE app_runtime');
    await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  };
  const limpiar = () => knex.transaction(async (t) => {
    await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    return t('catalog.season_dates').where({ tenant_id: TENANT, year: OBJ, created_by_username: MARCA }).del();
  });
  const tA = await knex.transaction();
  const tB = await knex.transaction();
  try {
    await preparar(tA);
    await preparar(tB);
    const pidB = (await tB.raw('SELECT pg_backend_pid() AS p')).rows[0].p;
    const rA = await R.proponerAnio(tA, TENANT, quienCarrera, { year: OBJ });
    const pB = R.proponerAnio(tB, TENANT, quienCarrera, { year: OBJ }).then((r) => ({ r }), (e) => ({ e }));
    let espero = false;
    for (let i = 0; i < 50 && !espero; i += 1) {
      await dormir(100);
      espero = (await knex.raw('SELECT wait_event_type FROM pg_stat_activity WHERE pid = ?', [pidB])).rows[0]?.wait_event_type === 'Lock';
    }
    await tA.commit();
    const b = await pB;
    if (b.e) await tB.rollback().catch(() => undefined); else await tB.commit();
    const creadasA = rA.temporadas.filter((t) => t.resultado === 'creada').length;
    check('carrera: la segunda persona esperó a la primera en el índice único', espero);
    check(`carrera: la segunda no truena y dice «ya_existia» en las ${creadasA} que creó la primera`, !b.e && creadasA === 7
      && b.r.temporadas.filter((t) => t.resultado === 'ya_existia').length === creadasA && !b.r.temporadas.some((t) => t.resultado === 'creada'),
    b.e ? (b.e.code || b.e.message) : b.r.temporadas.map((t) => t.resultado));
    const n = (await knex('catalog.season_dates').where({ tenant_id: TENANT, year: OBJ }).whereNull('deleted_at').count('* as n'))[0].n;
    check(`carrera: en la base quedan ${creadasA} filas de ${OBJ}, no el doble`, Number(n) === creadasA, n);
  } finally {
    await tA.rollback().catch(() => undefined);
    await tB.rollback().catch(() => undefined);
    const borradas = await limpiar().catch((e) => { console.log(`  ⛔ no se pudo borrar lo creado en la carrera: ${e.message}`); return -1; });
    const quedan = (await knex('catalog.season_dates').where({ tenant_id: TENANT, year: OBJ, created_by_username: MARCA }).count('* as n'))[0].n;
    check(`limpieza: se borró lo creado en la carrera (${borradas}) y no queda nada`, Number(quedan) === 0, { borradas, quedan });
    await knex.destroy();
  }
  console.log(`\n  ${ok} ✓ · ${ko} ✗\n`);
  process.exit(ko ? 1 : 0);
});
