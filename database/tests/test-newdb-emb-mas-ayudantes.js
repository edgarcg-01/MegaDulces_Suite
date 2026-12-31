/**
 * `[EMB.MAS-AYUDANTES]` Más de dos ayudantes por viaje — LA BASE Y EL SERVIDOR DE GUÍAS contra un Postgres real
 * (ley 6): la migración que agrega `logistics.delivery_guides.extra_helpers` y los caminos que la escriben, con el
 * servicio REAL (`LogisticsGuidesService`) corriendo como `app_runtime` (con RLS) y el cuerpo que mandan las pantallas.
 *
 * ⭐ Por qué aquí y no en un `*.servicio-real.spec.ts` de libs/logistics: contra base, el CI corre las suites de
 * `database/tests/` registradas en `run-all-tests.js` (job «Pruebas contra Postgres real», `--solo-db`). En
 * `.github/workflows/ci.yml` ningún paso corre contra base un spec de libs/logistics: los `*.it.spec` van por finance,
 * commercial, fiscal y hr, y los `*.servicio-real` por caja. Un spec de logística con su propia variable
 * (`costo-unidad.servicio-real.spec.ts` con `FCU_TEST_DB_URL`) se salta en todas partes.
 *
 *   1. LA MIGRACIÓN 20261230144108: jsonb NOT NULL DEFAULT '[]'; `up` dos veces no truena y deja un solo CHECK;
 *      `down` quita exactamente lo suyo (dos veces tampoco truena) y `up` lo regresa igual. La vista del cierre lee
 *      la columna: ese `down` corre DESPUÉS del `down` de la vista y su `up` ANTES del de la vista (si otra vista la
 *      leyera, el `down` en aislado se declara NO MEDIDO); las guías que ya existían
 *      quedan en []; una guía que no menciona la columna nace con []. El CHECK deja pasar 4 extras y rechaza 5, un
 *      número, un objeto, el texto «[]» (un arreglo codificado dos veces) y el null de JSON (23514); el NULL de SQL
 *      lo rechaza el NOT NULL (23502).
 *  1b. LA VISTA DEL CIERRE 20261231085154 (`logistics.v_trip_pay_items`, la que pinta «Cierre y pago» del embarque):
 *      `up` dos veces no truena; el objeto (oid), sus columnas (nombre y tipo, de pg_attribute), sus permisos
 *      (relacl) y security_invoker quedan iguales; `down` vuelve al texto de V_PAY_ITEMS de 20261012084447, leído de
 *      su archivo, y a su COMMENT; sin la columna, el `up` de la vista se niega y dice qué migración falta.
 *  1c. SUS RENGLONES: una guía con chofer, ayudantes 1 y 2 y dos extras da los renglones de los extras (rol ayudante,
 *      comisión y viático, cada viático con la llave de su lugar); una guía sin extras da los mismos renglones con
 *      la vista de antes que con la nueva; después del `down` de la vista los extras ya no salen; un elemento que no
 *      es objeto, un id que no es uuid, una comisión que no es número o (sin el CHECK) un valor que no es arreglo no
 *      tumban la vista.
 *   2. COMPLETAR (POST /logistics/guides/:id/complete) con el cuerpo de Logística › Pagos de viaje: cada extra cobra
 *      la tarifa de ayudante de la ruta y el viático del horario (helper3, helper4 en el desglose); el total es por 5
 *      personas. Se lee LA FILA, no sólo la respuesta, y lo que lee «Cierre y pago»: la vista, como app_runtime.
 *   3. LA TRIPULACIÓN AL SALIR (POST /logistics/guides/:id/tripulacion): los extras quedan en el orden capturado y con
 *      comisión 0; sin el campo (una pantalla anterior) se quedan; con [] se quitan.
 *   4. LO QUE SE FRENA, sin escribir nada: un extra sin ayudante 2 (400), 5 extras (400), un extra dado de baja (409).
 *   5. REABRIR deja a los mismos extras con la comisión en 0, y la GUÍA MANUAL (Embarques › Nueva guía) los paga.
 *
 * Los montos son inventados y lo esperado sale a mano de la regla (cabecera de `viaticos-guia.contract.ts`: café si
 * sale antes de las 6:00, desayuno antes de las 7:00, comida si llega después de las 15:00, cena si duerme fuera o
 * llega después de las 20:00; cada extra cobra igual que Ayudante 1 y 2, David 2026-12-30):
 *
 *   ruta: chofer $145.00 · ayudante $87.50          viático: café $24.50 · desayuno $55.25 · comida $75.10 · cena $96.40
 *   sale 06:30 y llega 16:00 → desayuno + comida = $130.35 por persona
 *   completar con 2 extras: chofer + ayudantes 1 y 2 + 2 extras = 5 × $130.35 = $651.75
 *   guía manual con 1 extra: 4 × $130.35 = $521.40
 *   la vista del cierre (1c) se siembra con montos DISTINTOS por lugar: si leyera la llave de otro lugar (helper4
 *   por helper3), el monto la delata
 *
 * Escribe SÓLO en una base local (el CI) y todo se revierte; al final confirma que no quedó nada y que la columna
 * y la vista del cierre siguen como estaban. Necesita un usuario dueño de la tabla y de la vista (`down`/`up` hacen
 * ALTER TABLE y CREATE OR REPLACE VIEW): en el CI es `postgres`.
 * Sin base local: NO MEDIDO (exit 2), nunca ✓.
 *
 * Uso (como en el CI):
 *   DATABASE_URL_NEW=postgresql://postgres:postgres@localhost:5432/postgres_platform \
 *     node database/tests/test-newdb-emb-mas-ayudantes.js
 */
const fs = require('fs');
const path = require('path');
const { classify } = require('./_lib/assert-safe-target');
const { esFaltaDeAcceso } = require('./_lib/no-medido');

const RAIZ = path.resolve(__dirname, '..', '..');
const T = '00000000-0000-0000-0000-00000000d01c';
/** Quien guarda la tripulación y reabre (`crew_saved_by` y `reopened_by` no llevan llave foránea). */
const USUARIO = '00000000-0000-4000-8000-0000000ea001';
const CK = 'ck_delivery_guides_extra_helpers';
const REVERTIR = new Error('__ROLLBACK__');

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => {
  if (c) { pass++; console.log('  ✓', m); return; }
  fail++;
  console.log('  ✗', m, extra === undefined ? '' : `— ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`);
};
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };
const salir = () => { console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`); process.exit(fail ? 1 : pass ? 0 : 2); };

// En centavos: 55.25 + 75.10 no debe dar 130.35000000000002.
const cts = (v) => Math.round(Number(v) * 100);
/** Desayuno + comida: lo que da salir a las 06:30 y llegar a las 16:00. */
const POR_PERSONA = 5525 + 7510;
const viaticoBien = (p) => !!p && p.va === true && p.cafe === false && p.desayuno === true && p.comida === true
  && p.cena === false && cts(p.subtotal) === POR_PERSONA;
/** `extra_helpers` en una línea comparable: `id:centavos` en orden. */
const extrasDe = (v) => (Array.isArray(v) ? v : []).map((e) => `${e && e.driver_id}:${cts(e && e.commission)}`).join(' ');
/** Cada elemento guarda exactamente `{ driver_id, commission }`, como dice la migración. */
const formaBien = (v) => Array.isArray(v) && v.every((e) => e && Object.keys(e).sort().join() === 'commission,driver_id');
const estado = (e) => (e && typeof e.getStatus === 'function' ? e.getStatus() : e ? 'sin código' : null);
const msg = (e) => (e ? String(e.message) : '');
const intento = async (fn) => { try { return { r: await fn(), e: null }; } catch (e) { return { r: null, e }; } };
/** Un SQL en una línea, para cotejar textos sin que cuenten los espacios ni los fines de renglón. */
const plano = (s) => String(s || '').replace(/\s+/g, ' ').trim();
/**
 * El testigo del `down` de la vista del cierre: el texto de V_PAY_ITEMS y el COMMENT de la vista como los dejó
 * 20261012084447, leídos de SU archivo (no de la migración que se prueba).
 */
function lo20261012() {
  let txt = '';
  try { txt = fs.readFileSync(path.join(__dirname, '..', 'migrations-newdb', '20261012084447_emb_pago_por_viaje_cierre.js'), 'utf8'); } catch { /* queda vacío: el cotejo sale rojo */ }
  return {
    vista: (txt.match(/const V_PAY_ITEMS = `([\s\S]*?)`;/) || [])[1] || null,
    comentario: (txt.match(/'logistics\.v_trip_pay_items':\s*'([^']*)'/) || [])[1] || null,
  };
}

// El servicio arrastra el módulo de sesión, que no carga sin una clave de firma. Aquí no se firma nada.
process.env.JWT_SECRET ||= 'solo-para-cargar-el-servicio-de-guias-en-la-prueba';
let Servicio, C;
try {
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', esModuleInterop: true, experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  require('reflect-metadata');
  ({ LogisticsGuidesService: Servicio } = require(path.join(RAIZ, 'libs/logistics/src/lib/logistics-guides/logistics-guides.service.ts')));
  C = require(path.join(RAIZ, 'libs/contracts/src/http/viaticos-guia.contract.ts'));
} catch (e) { console.log(`  ✗ no se pudo cargar el servicio de guías con ts-node: ${e.message}`); process.exit(1); }
const mig = require('../migrations-newdb/20261230144108_emb_mas_ayudantes.js');
/** La vista del cierre lee la columna de `mig`: su `up` va después del de `mig` y su `down` antes. */
const migVista = require('../migrations-newdb/20261231085154_emb_mas_ayudantes_cierre_y_pago.js');

const URL = (process.env.DATABASE_URL_NEW || '').replace('@localhost:', '@127.0.0.1:');
const destino = classify(URL || null);

(async () => {
  console.log('\n[EMB.MAS-AYUDANTES] Más de dos ayudantes por viaje — la base y el servidor de guías\n');
  console.log(`  servicio cargado: ${typeof Servicio === 'function' ? 'LogisticsGuidesService' : '(no)'} · migración: ${typeof mig.up === 'function' && typeof mig.down === 'function' ? 'up y down' : '(no)'} · vista del cierre: ${typeof migVista.up === 'function' && typeof migVista.down === 'function' ? 'up y down' : '(no)'}`);
  if (!URL) { noMedido('falta DATABASE_URL_NEW: sin base no se ejercen la migración ni el servidor de guías'); return salir(); }
  // ⛔ Nunca la URL (lleva credenciales): sólo el host.
  if (destino.kind !== 'local') { noMedido(`destino ${destino.kind} (${destino.host || 'host desconocido'}): esta prueba escribe y sólo corre en una base local (el CI)`); return salir(); }
  console.log(`  destino: ${destino.host}/${destino.db}`);

  const knex = require('knex')({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
  let habiaColumna = null;
  /** La vista del cierre como estaba al empezar (null: esta base no la tiene · undefined: no se llegó a medir). */
  let vistaAntes;
  try {
    await knex.transaction(async (trx) => {
      const q = async (sql, b = []) => (await trx.raw(sql, b)).rows;
      /** `fn` en un SAVEPOINT; devuelve el error o null. Con `revertir`, lo deshace aunque salga bien. */
      const enSavepoint = async (fn, revertir = false) => {
        try { await trx.transaction(async (sp) => { await fn(sp); if (revertir) throw REVERTIR; }); return null; } catch (e) { return e === REVERTIR ? null : e; }
      };
      await q(`select set_config('app.tenant_id', ?, true)`, [T]);

      const [hay] = await q(`select to_regclass('logistics.delivery_guides') is not null as guias,
        to_regclass('logistics.config_finance') is not null as tarifas, to_regclass('identity.tenants') is not null as tenants`);
      if (!hay.guias || !hay.tarifas || !hay.tenants) {
        noMedido('a esta base le faltan logistics.delivery_guides, logistics.config_finance o identity.tenants');
        throw REVERTIR;
      }
      /** Como el seed 01 (01_first_tenant_mega_dulces.js): la columna es `nombre` (NOT NULL) y `slug` es única. */
      const sembrarTenant = (cx, id, slug) => cx.raw(`insert into identity.tenants (id, slug, nombre)
        values (?, ?, 'Mega Dulces') on conflict do nothing`, [id, slug]);
      if (!(await q(`select 1 from identity.tenants where id = ?`, [T])).length) {
        await sembrarTenant(trx, T, 'mega_dulces');
        if (!(await q(`select 1 from identity.tenants where id = ?`, [T])).length) {
          noMedido('a esta base le falta el tenant de la prueba y su slug ya es de otro tenant: no se siembra encima');
          throw REVERTIR;
        }
      }
      // Ese respaldo sólo corre en una base sin el tenant (el CI lo siembra): se ensaya en un SAVEPOINT que se deshace,
      // para que una columna mal escrita salga roja aunque el respaldo no haga falta.
      const ensayo = await enSavepoint((sp) => sembrarTenant(sp, '00000000-0000-4000-8000-0000000ea0f0', 'prueba-mas-ayudantes'), true);
      ok(!ensayo, 'el respaldo que siembra el tenant usa las columnas reales de identity.tenants (slug y nombre, como el seed 01)', ensayo && ensayo.message);

      // ── La escena (inventada; se siembra como dueño y se revierte) ──────────────────────────────────
      const persona = async (nombre, rol, activo = true) => (await q(
        `insert into logistics.drivers (tenant_id, full_name, roles, employee_type, status, active)
         values (?, ?, array[?]::text[], 'interno', ?, ?) returning id`, [T, nombre, rol, activo ? 'activo' : 'inactivo', activo]))[0].id;
      const CH = await persona('CHOFER PRUEBA', 'chofer');
      const A = [];
      for (const nombre of ['Persona Uno', 'Persona Dos', 'Persona Tres', 'Persona Cuatro', 'Persona Cinco', 'Persona Seis', 'Persona Siete']) {
        A.push(await persona(nombre, 'ayudante'));
      }
      const [A1, A2, A3, A4, A5, A6, A7] = A;
      const BAJA = await persona('Persona Ocho', 'ayudante', false);
      const [ruta] = await q(`insert into logistics.routes (tenant_id, name, driver_commission, helper_commission)
        values (?, 'RUTA PRUEBA MAS AYUDANTES', 145.00, 87.50) returning id`, [T]);
      for (const [key, value] of [['viatico_cafe', 24.5], ['viatico_desayuno', 55.25], ['viatico_comida', 75.1], ['viatico_cena', 96.4]]) {
        await q(`insert into logistics.config_finance (tenant_id, key, category, value, active) values (?, ?, 'viatico', ?, true)
          on conflict (tenant_id, key) do update set category = 'viatico', value = excluded.value, active = true`, [T, key, value]);
      }
      let n = 0;
      const embarque = async () => (await q(`insert into logistics.shipments (tenant_id, folio, shipment_date, type, status, route_id)
        values (?, ?, current_date, 'entrega', 'programado', ?) returning id`, [T, `EMB-PRB-MASAYUD-${++n}`, ruta.id]))[0].id;
      const guia = async (s) => (await q(`insert into logistics.delivery_guides (tenant_id, number, shipment_id, type, status)
        values (?, ?, ?, 'entrega', 'pendiente') returning id`, [T, `GUIA-PRB-MASAYUD-${n}`, s]))[0].id;
      const G1 = await guia(await embarque()); // se completa y luego se reabre
      const G2 = await guia(await embarque()); // la tripulación al salir
      const G3 = await guia(await embarque()); // el CHECK y lo que se frena
      const S4 = await embarque(); //            la guía manual

      // ── 1. La migración ──────────────────────────────────────────────────────────────────────────
      console.log('\n── 1. La migración 20261230144108_emb_mas_ayudantes');
      const columna = async () => (await q(`
        select format_type(a.atttypid, a.atttypmod) as tipo, a.attnotnull as not_null, pg_get_expr(d.adbin, d.adrelid) as def
          from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
         where a.attrelid = 'logistics.delivery_guides'::regclass and a.attname = 'extra_helpers' and not a.attisdropped`))[0] || null;
      const checks = async () => (await q(`select count(*)::int as n from pg_constraint
        where conname = ? and conrelid = 'logistics.delivery_guides'::regclass`, [CK]))[0].n;
      const columnaBien = (c) => !!c && c.tipo === 'jsonb' && c.not_null === true && c.def === "'[]'::jsonb";
      /** La vista del cierre: lo que su CREATE OR REPLACE tiene que conservar, su COMMENT y si ya lee extra_helpers. */
      const vistaDelCierre = async () => (await q(`
        select c.oid::text as oid, c.relkind::text as tipo, c.relacl::text as acl, coalesce(c.reloptions, '{}')::text as opciones,
               obj_description(c.oid, 'pg_class') as comentario, pg_get_viewdef(c.oid) as definicion,
               (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum)
                  from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columnas,
               exists (select 1 from pg_depend d join pg_rewrite r on r.oid = d.objid
                         join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
                        where d.classid = 'pg_rewrite'::regclass and r.ev_class = c.oid
                          and d.refobjid = 'logistics.delivery_guides'::regclass and a.attname = 'extra_helpers') as lee_extras
          from pg_class c where c.oid = to_regclass('logistics.v_trip_pay_items')`))[0] || null;
      /** Lo que un CREATE OR REPLACE no puede cambiar: el objeto, sus columnas (nombre y tipo), sus permisos y security_invoker. */
      const forma = (v) => (v ? [v.oid, v.tipo, v.columnas, v.acl, v.opciones].join(' · ') : null);
      habiaColumna = !!(await columna());
      vistaAntes = await vistaDelCierre();
      console.log(habiaColumna ? '  ⓘ la base ya trae la columna (la migración corrió al levantarla)'
        : '  ⓘ la base no traía la columna: se aplica aquí, dentro de la transacción');
      let e = await enSavepoint((sp) => mig.up(sp));
      ok(!e, habiaColumna ? 'up sobre una base que ya la tiene no truena' : 'up corre', e && e.message);
      e = await enSavepoint((sp) => mig.up(sp));
      ok(!e, 'up una segunda vez tampoco truena (idempotente)', e && e.message);
      let c = await columna();
      ok(columnaBien(c), `extra_helpers es jsonb NOT NULL DEFAULT '[]'`, c);
      ok((await checks()) === 1, 'y lleva su CHECK una sola vez, aunque up corrió de más');

      // ── 1b. La vista del cierre: su `up` va DESPUÉS del de la columna y su `down`, ANTES ──────────────
      console.log('\n── 1b. La vista del cierre: 20261231085154_emb_mas_ayudantes_cierre_y_pago');
      if (!vistaAntes) {
        noMedido('a esta base le falta logistics.v_trip_pay_items (20261012084447 sin aplicar): la vista del cierre y sus renglones no se miden');
      } else {
        console.log(vistaAntes.lee_extras ? '  ⓘ la vista ya lee extra_helpers (la migración corrió al levantar la base)'
          : '  ⓘ la vista todavía es la de 20261012084447: se redefine aquí, dentro de la transacción');
        e = await enSavepoint((sp) => migVista.up(sp));
        ok(!e, vistaAntes.lee_extras ? 'up de la vista sobre una base que ya la tiene no truena' : 'up de la vista corre, después del de la columna', e && e.message);
        e = await enSavepoint((sp) => migVista.up(sp));
        ok(!e, 'up de la vista una segunda vez tampoco truena (idempotente)', e && e.message);
        const conExtras = await vistaDelCierre();
        ok(!!conExtras && conExtras.lee_extras, 'la vista lee extra_helpers (pg_depend)', conExtras && conExtras.definicion);
        ok(forma(conExtras) === forma(vistaAntes),
          'el mismo objeto, con las mismas columnas (nombre y tipo, de pg_attribute), los mismos permisos (relacl) y security_invoker',
          [forma(vistaAntes), forma(conExtras)]);
        if (vistaAntes.lee_extras) ok(!!conExtras && conExtras.definicion === vistaAntes.definicion, 'up sobre una base que ya la tiene deja la misma definición');
        ok(!!conExtras && /\[EMB\.MAS-AYUDANTES\]/.test(conExtras.comentario || ''), 'su COMMENT dice de dónde salen los ayudantes 3 a 6', conExtras && conExtras.comentario);
        e = await enSavepoint((sp) => migVista.down(sp));
        const original = await vistaDelCierre();
        ok(!e && !!original && !original.lee_extras, 'down de la vista corre y deja de leer extra_helpers', e ? e.message : original && original.definicion);
        ok(forma(original) === forma(vistaAntes), 'y conserva el objeto, las columnas, los permisos y security_invoker', [forma(vistaAntes), forma(original)]);
        const testigo = lo20261012();
        ok(!!testigo.vista && plano(migVista.VISTA_ORIGINAL).replace('CREATE OR REPLACE VIEW', 'CREATE VIEW') === plano(testigo.vista),
          'el down vuelve al V_PAY_ITEMS de 20261012084447, leído de su archivo (sólo cambia CREATE por CREATE OR REPLACE)');
        ok(!!original && !!testigo.comentario && original.comentario === testigo.comentario, 'y a su COMMENT de 20261012084447', original && original.comentario);
        if (!vistaAntes.lee_extras) ok(!!original && original.definicion === vistaAntes.definicion, 'pg_get_viewdef: la misma definición que antes del up');
        e = await enSavepoint((sp) => migVista.down(sp));
        ok(!e, 'down de la vista otra vez no truena', e && e.message);
      }

      // Ya sin la vista nueva. Si OTRA vista leyera la columna, el `down` de ESTA migración, solo, no podría quitarla
      // (su reversa iría con la migración que la creó): se declara, no se pinta rojo.
      const dependientes = (await q(`select distinct v.oid::regclass::text as vista
          from pg_depend d join pg_rewrite r on r.oid = d.objid join pg_class v on v.oid = r.ev_class
          join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
         where d.classid = 'pg_rewrite'::regclass and d.refobjid = 'logistics.delivery_guides'::regclass
           and a.attname = 'extra_helpers' and v.oid <> d.refobjid`)).map((x) => x.vista);
      if (dependientes.length) {
        noMedido(`down y up en aislado: la columna ya la leen ${dependientes.join(', ')}; su reversa va con la migración que las creó`);
      } else {
        e = await enSavepoint((sp) => mig.down(sp));
        c = await columna();
        ok(!e && !c && (await checks()) === 0, 'down quita la columna y el CHECK', e ? e.message : c);
        e = await enSavepoint((sp) => mig.down(sp));
        ok(!e, 'down otra vez no truena', e && e.message);
        if (vistaAntes) {
          e = await enSavepoint((sp) => migVista.up(sp));
          ok(!!e && msg(e).includes('20261230144108'), 'PRUEBA NEGATIVA: sin la columna, el up de la vista se niega y dice qué migración falta', e ? msg(e) : 'corrió');
        }
        e = await enSavepoint((sp) => mig.up(sp));
        c = await columna();
        ok(!e && columnaBien(c) && (await checks()) === 1, 'up de nuevo la deja igual: jsonb NOT NULL DEFAULT [] con su CHECK', e ? e.message : c);
      }
      // El `up` de la vista, DESPUÉS del de la columna: lo que sigue corre con la vista como en producción.
      if (vistaAntes) {
        e = await enSavepoint((sp) => migVista.up(sp));
        const otraVez = await vistaDelCierre();
        ok(!e && !!otraVez && otraVez.lee_extras && forma(otraVez) === forma(vistaAntes),
          'up de la vista después del de la columna: la vuelve a leer, con la misma forma', e ? e.message : forma(otraVez));
      }
      const [viejas] = await q(`select count(*)::int as n, (count(*) filter (where extra_helpers = '[]'::jsonb))::int as vacias
        from logistics.delivery_guides where id in (?, ?, ?)`, [G1, G2, G3]);
      ok(viejas.n === 3 && viejas.vacias === 3, 'las guías que ya existían quedan con [] (el default llena las filas de antes)', viejas);
      let nueva = null;
      e = await enSavepoint(async (sp) => {
        nueva = (await sp.raw(`insert into logistics.delivery_guides (tenant_id, number, shipment_id)
          values (?, 'GUIA-PRB-MASAYUD-DEF', ?) returning extra_helpers`, [T, S4])).rows[0];
      }, true);
      ok(!e && !!nueva && Array.isArray(nueva.extra_helpers) && nueva.extra_helpers.length === 0,
        'una guía que no menciona la columna nace con [] (ningún camino que inserta tiene que cambiar)', e ? e.message : nueva);

      const intentaGuardar = (valor) => enSavepoint((sp) => sp.raw(`update logistics.delivery_guides set extra_helpers = ?::jsonb where id = ?`, [valor, G3]), true);
      const lista = (k) => JSON.stringify(A.slice(0, k).map((driver_id) => ({ driver_id, commission: 0 })));
      e = await intentaGuardar(lista(4));
      ok(!e, 'el CHECK deja pasar 4 extras (6 ayudantes en total)', e && e.message);
      e = await intentaGuardar(lista(5));
      ok(!!e && e.code === '23514' && e.constraint === CK, 'PRUEBA NEGATIVA: el CHECK rechaza 5 extras (23514)', e ? `${e.code} ${e.constraint || ''}` : 'pasó');
      for (const [valor, que] of [['7', 'un número'], ['{"driver_id":"x","commission":0}', 'un objeto suelto'],
        ['"[]"', 'el texto «[]» (un arreglo codificado dos veces)'], ['null', 'el null de JSON']]) {
        e = await intentaGuardar(valor);
        ok(!!e && e.code === '23514' && e.constraint === CK, `PRUEBA NEGATIVA: el CHECK rechaza ${que} (23514)`, e ? `${e.code} ${e.constraint || ''}` : 'pasó');
      }
      e = await enSavepoint((sp) => sp.raw(`update logistics.delivery_guides set extra_helpers = null where id = ?`, [G3]), true);
      ok(!!e && e.code === '23502', 'PRUEBA NEGATIVA: el NULL de SQL lo rechaza el NOT NULL (23502)', e ? e.code : 'pasó');
      ok(C.MAX_AYUDANTES_EXTRA === 4 && C.MAX_AYUDANTES === 6, 'el contrato topa igual que la base: 4 extras, 6 ayudantes en total');

      // ── 1c. Los renglones de la vista del cierre (como dueño; como app_runtime, en la sección 2) ──────────
      console.log('\n── 1c. Los renglones de la vista del cierre: los ayudantes 3 a 6 salen como los ayudantes 1 y 2');
      /** Cada persona de la escena con su etiqueta, para que un renglón se lea solo: `rol:persona:concepto:centavos`. */
      const etiqueta = new Map([[CH, 'CH'], ...A.map((id, i) => [id, `A${i + 1}`])]);
      const renglon = (f) => `${f.rol}:${etiqueta.get(f.driver_id) || f.driver_id}:${f.concept}:${cts(f.amount)}`;
      const unir = (xs) => xs.slice().sort().join(' | ');
      const leeLaVista = async (cx, g) => (await cx.raw(`select * from logistics.v_trip_pay_items
        where source = 'guia' and source_id = ? order by rol, driver_id, concept`, [g])).rows;
      /** Lo que la vista da para una guía, en un SAVEPOINT: si la vista truena, se reporta y la transacción sigue. */
      const renglones = async (g) => {
        let filas = null;
        const error = await enSavepoint(async (sp) => { filas = await leeLaVista(sp, g); });
        return { error, filas: filas || [], texto: filas ? unir(filas.map(renglon)) : null, json: filas ? JSON.stringify(filas) : null };
      };
      if (vistaAntes) {
        const desglose = (subtotales) => JSON.stringify(Object.fromEntries(Object.entries(subtotales).map(([k, v]) => [k, { subtotal: v }])));
        /** Chofer $145.00 y ayudantes 1 y 2 $87.50, como la ruta; los extras y el desglose, los de cada caso. */
        const tripulacion = (id, extras, subtotales) => q(`update logistics.delivery_guides
            set driver_id = ?, driver_commission = 145.00, helper1_id = ?, helper1_commission = 87.50,
                helper2_id = ?, helper2_commission = 87.50, extra_helpers = ?::jsonb, per_diem_breakdown = ?::jsonb
          where id = ?`, [CH, A1, A2, JSON.stringify(extras), desglose(subtotales), id]);
        const G5 = await guia(await embarque()); // chofer, ayudantes 1 y 2 y dos extras
        const G6 = await guia(await embarque()); // sin extras
        const G7 = await guia(await embarque()); // sólo extras con datos raros, en SAVEPOINTs que se deshacen
        // Un viático distinto en cada lugar (helper3 ≠ helper4 ≠ helper5): si la vista leyera la llave de otro lugar, el
        // monto la delata. El ayudante 4 va en mayúsculas y con la comisión en texto: es el mismo uuid y el mismo número.
        await tripulacion(G5, [{ driver_id: A3, commission: 87.5 }, { driver_id: A4.toUpperCase(), commission: '90.25' }],
          { driver: 130.35, helper1: 130.35, helper2: 130.35, helper3: 96.4, helper4: 75.1, helper5: 55.25 });
        await tripulacion(G6, [], { driver: 130.35, helper1: 130.35, helper2: 130.35 });
        const SEIS = ['chofer:CH:comision:14500', 'chofer:CH:viatico:13035', 'ayudante:A1:comision:8750',
          'ayudante:A1:viatico:13035', 'ayudante:A2:comision:8750', 'ayudante:A2:viatico:13035'];
        const DE_LOS_EXTRAS = ['ayudante:A3:comision:8750', 'ayudante:A3:viatico:9640', 'ayudante:A4:comision:9025', 'ayudante:A4:viatico:7510'];
        const con5 = await renglones(G5);
        ok(!con5.error && con5.texto === unir([...SEIS, ...DE_LOS_EXTRAS]),
          'dos extras: rol ayudante, su comisión ($87.50 y $90.25) y el viático de SU lugar (helper3 $96.40, helper4 $75.10; helper5 sobra y no se lee)',
          con5.error ? msg(con5.error) : con5.texto);
        const delViaje = (f) => JSON.stringify([f.tenant_id, f.source, f.source_id, f.shipment_id, f.shipment_folio, f.kepler_sucursal,
          f.kepler_guia, f.shipment_date, f.guide_number, f.estado_viaje, f.paradas, f.paradas_cerradas, f.paradas_con_diferencia,
          f.paradas_pendientes, f.liberado, f.motivo]);
        const nombres = new Map([[A3, 'Persona Tres'], [A4, 'Persona Cuatro']]);
        const losExtras = con5.filas.filter((f) => nombres.has(f.driver_id));
        ok(losExtras.length === 4 && losExtras.every((f) => f.persona === nombres.get(f.driver_id)) && new Set(con5.filas.map(delViaje)).size === 1,
          'cada extra lleva su nombre y los mismos datos del viaje que el chofer (embarque, guía, estado, si ya se liberó)', con5.filas);
        const con6 = await renglones(G6);
        ok(!con6.error && con6.texto === unir(SEIS), 'una guía sin extras da sus seis renglones de siempre', con6.error ? msg(con6.error) : con6.texto);

        // PRUEBAS NEGATIVAS de las guardas: sin ellas, '…'::uuid o '…'::numeric truenan, y como la vista calcula a todas
        // las personas antes de filtrar, tumbarían «Cierre y pago» de TODOS los viajes. Los tres lugares con el mismo
        // viático: aquí se prueba que lo raro no tumba la vista, no a qué lugar se asigna (la API sólo escribe objetos con uuid).
        let raros = null, conRaros5 = null;
        e = await enSavepoint(async (sp) => {
          await sp.raw(`update logistics.delivery_guides set extra_helpers = ?::jsonb, per_diem_breakdown = ?::jsonb where id = ?`,
            [JSON.stringify(['texto', { driver_id: 'no-es-un-id', commission: 87.5 }, { driver_id: A5, commission: 'abc' }]),
              desglose({ helper3: 33.33, helper4: 33.33, helper5: 33.33 }), G7]);
          raros = unir((await leeLaVista(sp, G7)).map(renglon));
          conRaros5 = unir((await leeLaVista(sp, G5)).map(renglon));
        }, true);
        ok(!e && raros === 'ayudante:A5:viatico:3333' && conRaros5 === con5.texto,
          'PRUEBA NEGATIVA: un elemento que no es objeto, un id que no es uuid y una comisión «abc» no tumban la vista: sólo sale el viático del id válido, y las demás guías salen igual',
          e ? msg(e) : [raros, conRaros5]);
        let noArreglo = null;
        e = await enSavepoint(async (sp) => {
          await sp.raw(`alter table logistics.delivery_guides drop constraint ${CK}`);
          await sp.raw(`update logistics.delivery_guides set extra_helpers = ?::jsonb where id = ?`, [JSON.stringify({ driver_id: A5, commission: 87.5 }), G7]);
          noArreglo = unir((await leeLaVista(sp, G7)).map(renglon));
        }, true);
        ok(!e && noArreglo === '', 'PRUEBA NEGATIVA: sin el CHECK, un extra_helpers que no es arreglo tampoco tumba la vista (sólo lee arreglos)',
          e ? msg(e) : noArreglo);

        // El `down` de la vista: los extras dejan de salir y lo demás queda igual, columna por columna.
        e = await enSavepoint((sp) => migVista.down(sp));
        const sin5 = await renglones(G5);
        const sin6 = await renglones(G6);
        ok(!e && !sin5.error && sin5.texto === unir(SEIS), 'después del down de la vista los extras ya no salen: la misma guía vuelve a sus seis renglones',
          e ? msg(e) : sin5.error ? msg(sin5.error) : sin5.texto);
        ok(!sin5.error && sin5.json === JSON.stringify(con5.filas.filter((f) => !nombres.has(f.driver_id))),
          'y los del chofer y los ayudantes 1 y 2 son los mismos, columna por columna, con la vista de antes que con la nueva');
        ok(!sin6.error && sin6.json === con6.json, 'una guía sin extras da los mismos renglones, columna por columna, con la vista de antes que con la nueva',
          sin6.error ? msg(sin6.error) : [sin6.json, con6.json]);
        e = await enSavepoint((sp) => migVista.up(sp));
        const otra5 = await renglones(G5);
        ok(!e && !otra5.error && otra5.texto === con5.texto, 'up de la vista otra vez: los extras vuelven',
          e ? msg(e) : otra5.error ? msg(otra5.error) : otra5.texto);
      }

      // ── El servicio real, como app_runtime (con RLS), igual que en producción ────────────────────────
      const tk = {
        // Como `runWithTenant` (tenant-knex.service.ts): una transacción con app.tenant_id; aquí, un SAVEPOINT de la prueba.
        run: (a, b) => {
          const fn = typeof a === 'function' ? a : b;
          return trx.transaction(async (t) => { await t.raw(`select set_config('app.tenant_id', ?, true)`, [T]); return fn(t); });
        },
      };
      const ctx = { get: () => ({ userId: USUARIO, tenantId: T }), requireTenantId: () => T };
      const erp = { nuevoEmbarque: async () => { throw new Error('un embarque manual no lee la hoja de Kepler'); } };
      const svc = new Servicio(tk, ctx, erp);
      await q('set local role app_runtime');
      const fila = async (id) => (await q(`select driver_id, helper1_id, helper2_id, driver_commission, helper1_commission, helper2_commission,
          extra_helpers, jsonb_typeof(extra_helpers) as tipo, per_diem_total, per_diem_breakdown, departure_time, arrival_time,
          crew_saved_at, crew_saved_by
        from logistics.delivery_guides where id = ?`, [id]))[0];

      // ── 2. Completar ─────────────────────────────────────────────────────────────────────────────
      console.log('\n── 2. Completar: cada extra cobra la tarifa de ayudante y su viático');
      // El cuerpo de logistica-pagos-viajes.component.ts › guardarTripulacion() al cerrar el viaje (CompletarGuiaBody). La
      // guía no tenía chofer: la pantalla manda `driver_id` (…cambioDeChofer) y `seen_driver_id` llega vacío.
      const cierre = { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3, A4], departure_time: '06:30', arrival_time: '16:00', overnight: false, driver_id: CH };
      const c1 = await intento(() => svc.complete(G1, cierre, ''));
      ok(!c1.e, 'completar con dos ayudantes extra responde sin error', c1.e ? `${estado(c1.e)} ${msg(c1.e)}` : undefined);
      const f1 = await fila(G1);
      ok(f1.tipo === 'array' && extrasDe(f1.extra_helpers) === `${A3}:8750 ${A4}:8750` && formaBien(f1.extra_helpers),
        'LA FILA: extra_helpers = [{driver_id, commission}] con los ayudantes 3 y 4 en orden, cada uno con la tarifa de ayudante ($87.50)', f1.extra_helpers);
      ok(f1.driver_id === CH && f1.helper1_id === A1 && f1.helper2_id === A2 && cts(f1.driver_commission) === 14500
        && cts(f1.helper1_commission) === 8750 && cts(f1.helper2_commission) === 8750,
      'chofer $145.00 y ayudantes 1 y 2 $87.50 cada uno, como siempre', [f1.driver_commission, f1.helper1_commission, f1.helper2_commission]);
      const b1 = f1.per_diem_breakdown || {};
      const quienes = ['driver', 'helper1', 'helper2', 'helper3', 'helper4'];
      ok(quienes.every((k) => viaticoBien(b1[k])),
        'per_diem_breakdown: chofer, ayudantes 1 y 2, helper3 y helper4 con desayuno y comida (salió 06:30, llegó 16:00), $130.35 cada uno', b1);
      ok(!('helper5' in b1) && !('helper6' in b1), 'helper5 y helper6 no aparecen: sólo las llaves de los que van');
      ok(cts(f1.per_diem_total) === 5 * POR_PERSONA && cts(b1.total) === 5 * POR_PERSONA, `per_diem_total = 5 × $130.35 = $651.75 (fila: ${f1.per_diem_total})`);
      const suma = quienes.reduce((t, k) => t + cts(b1[k] && b1[k].subtotal), 0);
      ok(suma === cts(f1.per_diem_total), `control: los subtotales del desglose suman el total de la fila (${suma / 100})`);
      ok(!!c1.r && extrasDe(c1.r.extra_helpers) === extrasDe(f1.extra_helpers) && cts(c1.r.per_diem_total) === cts(f1.per_diem_total),
        'la respuesta dice lo mismo que la fila (extra_helpers y per_diem_total)', c1.r);
      if (vistaAntes) {
        // Lo que pinta «Cierre y pago» del embarque (TripClosureService.cierre() lee esta vista), como app_runtime y con
        // la RLS, sobre la guía que acaba de escribir el servicio real. Lo esperado sale de la ruta y del horario (cabecera).
        const v1 = await renglones(G1);
        const esperado = unir([['chofer', 'CH', 14500], ['ayudante', 'A1', 8750], ['ayudante', 'A2', 8750], ['ayudante', 'A3', 8750], ['ayudante', 'A4', 8750]]
          .flatMap(([rol, p, comision]) => [`${rol}:${p}:comision:${comision}`, `${rol}:${p}:viatico:${POR_PERSONA}`]));
        ok(!v1.error && v1.texto === esperado,
          'LA VISTA DEL CIERRE, como app_runtime: los 5 con su comisión y su viático de $130.35 (10 renglones), igual que la fila',
          v1.error ? msg(v1.error) : v1.texto);
      }

      // ── 3. La tripulación al salir ───────────────────────────────────────────────────────────────
      console.log('\n── 3. La tripulación al salir: en orden y con comisión 0; sin el campo se quedan; con [] se quitan');
      // La misma pantalla, rama «al salir» (TripulacionGuiaBody): sin horario.
      const t1 = await intento(() => svc.guardarTripulacion(G2, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A5, A3, A6], driver_id: CH }, ''));
      ok(!t1.e, 'guardar la tripulación con tres ayudantes extra responde sin error', t1.e ? `${estado(t1.e)} ${msg(t1.e)}` : undefined);
      let f2 = await fila(G2);
      ok(f2.tipo === 'array' && extrasDe(f2.extra_helpers) === `${A5}:0 ${A3}:0 ${A6}:0` && formaBien(f2.extra_helpers),
        'LA FILA: los tres extras en el orden capturado (5, 3, 6) y con comisión 0: sin horario no hay comisión', f2.extra_helpers);
      ok(f2.departure_time === null && f2.per_diem_breakdown === null && cts(f2.per_diem_total) === 0 && cts(f2.helper1_commission) === 0,
        'no calcula nada: sin horario, comisión y viático siguen en 0', f2);
      ok(f2.driver_id === CH && f2.crew_saved_at !== null && f2.crew_saved_by === USUARIO, 'quedan el chofer, cuándo y quién la guardó', f2);
      ok(!!t1.r && (t1.r.extra_helper_ids || []).join(' ') === [A5, A3, A6].join(' '), 'la respuesta trae extra_helper_ids como quedaron', t1.r);
      // Una pantalla anterior al campo no lo manda: los que ya tenía la guía se quedan.
      const t2 = await intento(() => svc.guardarTripulacion(G2, { helper1_id: A1, helper2_id: A2 }, CH));
      f2 = await fila(G2);
      ok(!t2.e && extrasDe(f2.extra_helpers) === `${A5}:0 ${A3}:0 ${A6}:0`, 'sin extra_helper_ids (una pantalla anterior), los extras que ya tenía se quedan',
        t2.e ? `${estado(t2.e)} ${msg(t2.e)}` : f2.extra_helpers);
      // Las pantallas lo mandan siempre: con la lista vacía se quitan.
      const t3 = await intento(() => svc.guardarTripulacion(G2, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [] }, CH));
      f2 = await fila(G2);
      ok(!t3.e && f2.tipo === 'array' && f2.extra_helpers.length === 0, 'con extra_helper_ids: [] se quitan: queda [] (un arreglo, no null)',
        t3.e ? `${estado(t3.e)} ${msg(t3.e)}` : f2.extra_helpers);

      // ── 4. Lo que se frena ───────────────────────────────────────────────────────────────────────
      console.log('\n── 4. Lo que se frena, sin escribir nada');
      const antes = JSON.stringify(await fila(G3));
      const sinCambios = async () => JSON.stringify(await fila(G3)) === antes;
      const n1 = await intento(() => svc.complete(G3, { helper1_id: A1, helper2_id: null, extra_helper_ids: [A3], departure_time: '06:30', arrival_time: '16:00', overnight: false, driver_id: CH }, ''));
      ok(estado(n1.e) === 400 && msg(n1.e).includes(C.EXTRAS_SIN_AYUDANTES_1_Y_2),
        `PRUEBA NEGATIVA: completar con un extra y sin ayudante 2 es 400 «${C.EXTRAS_SIN_AYUDANTES_1_Y_2}»`, n1.e ? `${estado(n1.e)} ${msg(n1.e)}` : 'se guardó');
      ok(await sinCambios(), 'y no escribió nada');
      const n2 = await intento(() => svc.guardarTripulacion(G3, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [A3, A4, A5, A6, A7], driver_id: CH }, ''));
      ok(estado(n2.e) === 400 && msg(n2.e).includes(C.EXTRAS_DE_MAS),
        `PRUEBA NEGATIVA: 5 extras (7 ayudantes) es 400 «${C.EXTRAS_DE_MAS}»`, n2.e ? `${estado(n2.e)} ${msg(n2.e)}` : 'se guardó');
      ok(await sinCambios(), 'y no escribió nada');
      const n3 = await intento(() => svc.guardarTripulacion(G3, { helper1_id: A1, helper2_id: A2, extra_helper_ids: [BAJA], driver_id: CH }, ''));
      ok(estado(n3.e) === 409 && /no está activo \(helper3\)/.test(msg(n3.e)),
        'PRUEBA NEGATIVA: un extra dado de baja es 409 y dice su lugar (helper3)', n3.e ? `${estado(n3.e)} ${msg(n3.e)}` : 'se guardó');
      ok(await sinCambios(), 'y no escribió nada');

      // ── 5. Reabrir y la guía manual ──────────────────────────────────────────────────────────────
      console.log('\n── 5. Reabrir y la guía manual');
      const r1 = await intento(() => svc.reabrir(G1, { motivo: 'el horario de regreso era otro' }));
      const f5 = await fila(G1);
      ok(!r1.e && extrasDe(f5.extra_helpers) === `${A3}:0 ${A4}:0` && f5.departure_time === null && f5.per_diem_breakdown === null && cts(f5.per_diem_total) === 0,
        'reabrir deja a los mismos extras, en su orden, con la comisión en 0, y borra horario y viático', r1.e ? `${estado(r1.e)} ${msg(r1.e)}` : f5);
      // El cuerpo de logistica-shipment-detail.component.ts › createGuide() (NuevaGuiaBody), en un embarque manual con ruta.
      const m1 = await intento(() => svc.create({ shipment_id: S4, driver_id: CH, helper1_id: A1, helper2_id: A2, extra_helper_ids: [A6], departure_time: '06:30', arrival_time: '16:00', overnight: false }));
      const f6 = m1.r ? await fila(m1.r.id) : null;
      const b6 = (f6 && f6.per_diem_breakdown) || {};
      ok(!m1.e && !!f6 && extrasDe(f6.extra_helpers) === `${A6}:8750` && formaBien(f6.extra_helpers) && viaticoBien(b6.helper3)
        && !('helper4' in b6) && cts(f6.per_diem_total) === 4 * POR_PERSONA,
      'la guía manual guarda al ayudante 3 con la tarifa de ayudante ($87.50) y le paga su viático: 4 × $130.35 = $521.40',
      m1.e ? `${estado(m1.e)} ${msg(m1.e)}` : f6);

      throw REVERTIR;
    });
  } catch (e) {
    if (e !== REVERTIR) {
      if (esFaltaDeAcceso(e)) noMedido(`no se pudo llegar a la base (${String(e.message).slice(0, 120)})`);
      else { fail++; console.log('  ✗ la prueba se cayó:', String(e.stack || e.message).slice(0, 900)); }
    }
  }
  // Después del ROLLBACK, con otra consulta: no quedó nada, y la columna y la vista del cierre están como estaban.
  if (habiaColumna !== null) {
    try {
      const [r] = (await knex.raw(`select
          (select count(*)::int from logistics.shipments where folio like 'EMB-PRB-MASAYUD-%') as embarques,
          (select count(*)::int from pg_attribute where attrelid = 'logistics.delivery_guides'::regclass
              and attname = 'extra_helpers' and not attisdropped) as columna,
          pg_get_viewdef(to_regclass('logistics.v_trip_pay_items')::oid) as vista`)).rows;
      ok(r.embarques === 0, 'no quedan residuos de la prueba (todo se revirtió)', { embarques: r.embarques });
      ok(r.columna === (habiaColumna ? 1 : 0), 'la columna quedó como estaba: el down/up de la prueba también se revirtió', { columna: r.columna });
      if (vistaAntes !== undefined) {
        ok((r.vista || null) === (vistaAntes ? vistaAntes.definicion : null),
          'la vista del cierre quedó como estaba: su up/down de la prueba también se revirtió', r.vista);
      }
    } catch (e) { fail++; console.log('  ✗ no se pudo revisar el residuo:', e.message); }
  }
  await knex.destroy();
  return salir();
})();
