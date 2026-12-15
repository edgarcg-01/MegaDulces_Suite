#!/usr/bin/env node
/**
 * [PQ.3.33] Varios ejecutivos por proveedor, cada uno con sus sucursales · la migración y la API contra Postgres real:
 * el repositorio y los servicios REALES (ts-node) escribiendo como `app_runtime` con el tenant puesto y el payload de la
 * pantalla (regla 13).
 *
 * ── QUÉ AFIRMA (anexo C §10.28; DC69–DC72) ─────────────────────────────────────────────────────────
 *  0. La migración 20261214125210, dos veces (idempotente): la llave parcial (uno por papel salvo el ejecutivo) JUNTO a
 *     la vieja, que no se quita; la tabla de sucursales con su llave al contacto, sus CHECK, RLS forzada y sin DELETE
 *     para `app_runtime`. Su `down`, con sucursales capturadas, conserva todo (regla 5).
 *  1. Con la llave VIEJA todavía puesta (el código nuevo corriendo antes de la segunda migración): la ficha dice que no
 *     admite varios; el primer ejecutivo entra con sus sucursales; el segundo se rechaza con su porqué; el camino de
 *     antes (PUT …/ejecutivo) corrige al único sin tocar sus sucursales; recordar a otra persona la reemplaza y suelta
 *     sus sucursales; el `ON CONFLICT` del aviso de pago (cobranza) funciona.
 *  2. Sin la llave vieja (como queda después de la segunda migración): dos ejecutivos (el caso del pedido), una sucursal
 *     un ejecutivo (409 que nombra a quién), pasar una sucursal de uno a otro (se suelta con quién y cuándo), el doble
 *     clic no duplica, quitar a uno suelta sus sucursales y la ficha dice cuáles quedan sin ejecutivo, agregar reusa la
 *     fila del quitado; recordar con dos: la misma persona completa, otra no entra (entrar «sin plaza» es DC72, en
 *     PQ.3.33.1); Citas con dos ejecutivos en la misma reunión; Visitas no adivina entre dos; el camino de antes con
 *     dos → 409; el aviso de pago sigue.
 *  3. La base, última palabra (llaves, CHECK, la llave compuesta al contacto, sin DELETE) y RLS con otro tenant.
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas. ⚠️ Sin las tablas (migraciones 20261122001437,
 * 20261125203927, 20261201220849, 20261202160634 y 20261205092958 sin aplicar) sale con 2 = NO MEDIDO.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq3-33-varios-ejecutivos-api');
const { noMedido, correr } = require('./_lib/no-medido');

const RAIZ = path.resolve(__dirname, '..', '..');
const MIG = path.join(RAIZ, 'database/migrations-newdb/20261214125210_pq3_33_varios_ejecutivos_por_proveedor.js');
let SK;
let SS;
let SMod;
let SC;
let SV;
try {
  require('reflect-metadata');
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  SK = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-contacts/supplier-contacts.repo.ts'));
  SS = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-contacts/supplier-contacts.service.ts'));
  SMod = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-contacts/supplier-contacts.module.ts'));
  SC = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-meetings/supplier-meetings.service.ts'));
  SV = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-visits/supplier-visits.repo.ts'));
} catch (e) {
  noMedido(`no se pudo cargar el repositorio con ts-node: ${e.message}`);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000aa';

let ok = 0;
let ko = 0;
const check = (desc, cond, detalle) => {
  if (cond) { ok += 1; console.log(`  ✓ ${desc}`); }
  else { ko += 1; console.log(`  ✗ ${desc}${detalle !== undefined ? `  → ${JSON.stringify(detalle)}` : ''}`); }
};

correr(async () => {
  console.log('\n[PQ.3.33] Varios ejecutivos por proveedor · migración y API — Postgres real\n');
  const hay = (await knex.raw(`SELECT to_regclass('finance.supplier_collection_contacts') IS NOT NULL
                                    AND to_regclass('commercial.supplier_meeting_participants') IS NOT NULL
                                    AND to_regclass('commercial.supplier_meeting_invitations') IS NOT NULL
                                    AND to_regclass('commercial.supplier_visit_offers') IS NOT NULL
                                    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'finance'
                                                AND table_name = 'supplier_collection_contacts' AND column_name = 'role') AS ok`)).rows[0].ok;
  if (!hay) { await knex.destroy(); noMedido('faltan el directorio con papel (PQ.3.32) o las tablas de Citas y Visitas (migraciones 20261122001437, 20261125203927, 20261201220849, 20261202160634 o 20261205092958 sin aplicar)'); return; }

  {
    const { Test } = require('@nestjs/testing');
    const { Global, Module } = require('@nestjs/common');
    const [TenantKnex, TenantContext] = Reflect.getMetadata('design:paramtypes', SS.SupplierContactsService) || [];
    class PlataformaDoble {}
    const dobles = [{ provide: TenantKnex, useValue: { marca: 'tk' } }, { provide: TenantContext, useValue: { marca: 'ctx' } }];
    Module({ providers: dobles, exports: dobles.map((d) => d.provide) })(PlataformaDoble);
    Global()(PlataformaDoble);
    const ref = await Test.createTestingModule({ imports: [PlataformaDoble, SMod.SupplierContactsModule] }).compile();
    const s = ref.get(SS.SupplierContactsService);
    check('Nest arma el módulo con las rutas nuevas (las dos dependencias, ninguna vacía)', s.tk?.marca === 'tk' && s.tenantCtx?.marca === 'ctx'
      && typeof s.agregarEjecutivo === 'function' && typeof s.corregirEjecutivo === 'function', { tk: !!s.tk, ctx: !!s.tenantCtx });
    await ref.close();
  }

  const trx = await knex.transaction();
  try {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const T = 'finance.supplier_collection_contacts';
    const B = 'finance.supplier_contact_branches';

    // ── 0. La migración ───────────────────────────────────────────────────────────────────────────────────────
    // El estado de ANTES en la llave: la vieja (uno por papel, también el ejecutivo). Si la base ya pasó la segunda
    // migración, se recrea aquí, para medir que ESTA migración no la quita.
    await trx.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_collection_contacts_papel ON ${T} (tenant_id, proveedor_code, role)`);
    const M = require(MIG);
    await M.up(trx);
    await M.up(trx);
    const idx = (await trx.raw(`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'finance' AND tablename = 'supplier_collection_contacts' AND indexdef ILIKE '%UNIQUE%'`)).rows;
    check('migración dos veces: la llave nueva (uno por papel SALVO el ejecutivo) y la vieja sigue puesta',
      idx.some((x) => x.indexname === 'ux_supplier_collection_contacts_papel_unico' && /WHERE \(role <> 'ejecutivo'::text\)/.test(x.indexdef))
        && idx.some((x) => x.indexname === 'ux_supplier_collection_contacts_papel'), idx.map((x) => x.indexname));
    const rls = (await trx.raw(`SELECT relrowsecurity r, relforcerowsecurity f FROM pg_class WHERE oid = '${B}'::regclass`)).rows[0];
    const priv = (await trx.raw(`SELECT has_table_privilege('app_runtime', '${B}', 'SELECT') s, has_table_privilege('app_runtime', '${B}', 'INSERT') i,
                                        has_table_privilege('app_runtime', '${B}', 'UPDATE') u, has_table_privilege('app_runtime', '${B}', 'DELETE') d`)).rows[0];
    check('las sucursales: RLS forzada; app_runtime lee, inserta y actualiza, NO borra', rls.r && rls.f && priv.s && priv.i && priv.u && !priv.d, { rls, priv });

    // ── Lo que hay antes (como dueño) ─────────────────────────────────────────────────────────────────────────────
    await trx('identity.role_permissions').insert({ tenant_id: TENANT, role_name: 'pq333_agenda', permissions: { COMPRAS_CITAS_AGENDAR: true } });
    const persona = async (username, nombre) => {
      const [u] = await trx('identity.users').insert({ tenant_id: TENANT, username, nombre, role_name: 'pq333_agenda', activo: true, password_hash: '!sin-acceso-prueba' }).returning('id');
      return u.id ?? u;
    };
    const ANA = await persona('pq333_ana', 'Prueba Ana Compras');
    const BETO = await persona('pq333_beto', 'Prueba Beto Compras');
    await trx('catalog.suppliers').insert([{ tenant_id: TENANT, code: 'PQ333A', name: 'PRUEBA VARIOS EJECUTIVOS' }, { tenant_id: TENANT, code: 'PQ333B', name: 'PRUEBA OTRO PROVEEDOR' }]);
    // Tres sucursales de prueba en dos plazas (la zona de compra del almacén), y una cuarta dada de baja.
    await trx('commercial.warehouses').insert([
      { tenant_id: TENANT, code: 'PQ333-91', name: 'Prueba Noventa y Uno', kepler_code: '91', purchase_zone: 'Plaza Prueba A', is_purchase_hub: true },
      { tenant_id: TENANT, code: 'PQ333-92', name: 'Prueba Noventa y Dos', kepler_code: '92', purchase_zone: 'Plaza Prueba A' },
      { tenant_id: TENANT, code: 'PQ333-93', name: 'Prueba Noventa y Tres', kepler_code: '93', purchase_zone: 'Plaza Prueba B' },
      { tenant_id: TENANT, code: 'PQ333-94', name: 'Prueba Dada de Baja', kepler_code: '94', purchase_zone: 'Plaza Prueba B', deleted_at: trx.fn.now() },
    ]);

    // ── Desde aquí, el rol de producción ────────────────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    const ana = { userId: ANA, username: 'pq333_ana' };
    const beto = { userId: BETO, username: 'pq333_beto' };
    const run = { run: (fn) => fn(trx) };
    const ctx = { requireTenantId: () => TENANT };
    const svc = new SS.SupplierContactsService(run, ctx);
    const citas = new SC.SupplierMeetingsService(run, ctx);
    const rechazo = async (f) => {
      await trx.raw('SAVEPOINT rechazo');
      try { await f(); await trx.raw('RELEASE SAVEPOINT rechazo'); return 'ok'; } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT rechazo');
        return `${e.getStatus ? e.getStatus() : (e.code || 'crudo')} ${e.message}`;
      }
    };
    const neg = async (desc, f, esperado) => { const r = await rechazo(f); check(`${desc} → ${esperado}`, r.startsWith(esperado), r); };
    const ejes = (d) => d.contactos.filter((c) => c.papel === 'ejecutivo');
    const filasEje = async () => (await trx.raw(`SELECT id::text id, contact_name, email, whatsapp FROM ${T} WHERE proveedor_code = 'PQ333A' AND role = 'ejecutivo' ORDER BY created_at, id`)).rows;
    const vigentes = async () => (await trx.raw(`SELECT c.contact_name, b.branch_code FROM ${B} b JOIN ${T} c ON c.id = b.contact_id
      WHERE b.proveedor_code = 'PQ333A' AND b.released_at IS NULL ORDER BY 2`)).rows.map((r) => `${r.branch_code}:${r.contact_name}`);
    const cobranza = (nombre, correo) => trx.raw(`
      INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, email, whatsapp, created_by, updated_by)
      VALUES (?, 'PQ333A', 'cobranza', ?, ?, NULL, 'aviso', 'aviso')
      ON CONFLICT (tenant_id, proveedor_code, role) WHERE role <> 'ejecutivo' DO UPDATE SET
        contact_name = coalesce(EXCLUDED.contact_name, ${T}.contact_name), email = coalesce(EXCLUDED.email, ${T}.email),
        updated_by = EXCLUDED.updated_by, updated_at = now()`, [TENANT, nombre, correo]);

    // ── 1. Con la llave VIEJA todavía puesta ────────────────────────────────────────────────────────────────────
    const L0 = await svc.leer('PQ333A');
    const nuestras = (d) => d.cobertura.sucursales.filter((s) => ['91', '92', '93', '94'].includes(s.code));
    check('la ficha: no admite varios todavía; las sucursales vivas con su plaza (la dada de baja no)',
      L0.cobertura.measured && L0.cobertura.admite_varios === false
        && JSON.stringify(nuestras(L0)) === JSON.stringify([
          { code: '91', nombre: 'Prueba Noventa y Uno', plaza: 'Plaza Prueba A' }, { code: '92', nombre: 'Prueba Noventa y Dos', plaza: 'Plaza Prueba A' },
          { code: '93', nombre: 'Prueba Noventa y Tres', plaza: 'Plaza Prueba B' }]), L0.cobertura);
    check('sin nadie: un ejecutivo «sin contacto» primero, y los otros tres papeles sin sucursales',
      JSON.stringify(L0.contactos.map((c) => c.papel)) === JSON.stringify(['ejecutivo', 'cobranza', 'mercadotecnia', 'gerente'])
        && L0.contactos[0].id === null && JSON.stringify(L0.contactos[0].sucursales) === '[]' && L0.contactos.slice(1).every((c) => c.sucursales === null), L0.contactos);
    const A1 = await svc.agregarEjecutivo(ana, 'PQ333A', { nombre: ' Ana   Ejecutiva ', email: 'Ana@Prov333.test', sucursales: ['92', '91', '91'] });
    const anaE = ejes(A1)[0];
    check('el primer ejecutivo entra normalizado, con sus sucursales en orden y sin repetir, y con quién',
      ejes(A1).length === 1 && anaE.nombre === 'Ana Ejecutiva' && anaE.email === 'ana@prov333.test' && JSON.stringify(anaE.sucursales) === '["91","92"]'
        && anaE.actualizado_por === 'Prueba Ana Compras' && !!anaE.id, anaE);
    await neg('el segundo, con la llave vieja', () => svc.agregarEjecutivo(ana, 'PQ333A', { nombre: 'Beto Ejecutivo', sucursales: ['93'] }), '409 Este proveedor ya tiene ejecutivo: corrígelo o quítalo para poner a otro.');
    const G1 = await svc.guardar(ana, 'PQ333A', 'ejecutivo', { nombre: 'Ana Ejecutiva', email: 'ana.nuevo@prov333.test' });
    check('el camino de antes (PUT …/ejecutivo) corrige al único y no le toca las sucursales',
      ejes(G1).length === 1 && ejes(G1)[0].email === 'ana.nuevo@prov333.test' && JSON.stringify(ejes(G1)[0].sucursales) === '["91","92"]', ejes(G1));
    await cobranza('Cobra Uno', 'cobra@prov333.test');
    await cobranza(null, 'cobra2@prov333.test');
    const cob = (await trx.raw(`SELECT contact_name, email FROM ${T} WHERE proveedor_code = 'PQ333A' AND role = 'cobranza'`)).rows;
    check('el ON CONFLICT del aviso de pago (con el predicado) funciona con la llave vieja: una cobranza, completada',
      cob.length === 1 && cob[0].contact_name === 'Cobra Uno' && cob[0].email === 'cobra2@prov333.test', cob);
    await SK.recordarContacto(trx, TENANT, BETO, 'PQ333A', 'ejecutivo', { nombre: 'Otra Persona', whatsapp: '523311110000' });
    const R1 = await svc.leer('PQ333A');
    check('recordar a OTRA persona con la llave vieja: la reemplaza (como hasta PQ.3.32) y suelta sus sucursales',
      ejes(R1).length === 1 && ejes(R1)[0].nombre === 'Otra Persona' && ejes(R1)[0].email === null && JSON.stringify(ejes(R1)[0].sucursales) === '[]'
        && (await filasEje()).length === 1, ejes(R1));
    const soltadas = (await trx.raw(`SELECT branch_code, released_by FROM ${B} WHERE proveedor_code = 'PQ333A' AND released_at IS NOT NULL ORDER BY 1`)).rows;
    check('las sucursales soltadas quedan con quién las soltó (no se borran)', soltadas.length === 2 && soltadas.every((s) => s.released_by === BETO), soltadas);

    // ── 2. Sin la llave vieja: como queda después de la segunda migración ─────────────────────────────────────────
    await trx.raw('RESET ROLE');
    await trx.raw(`DROP INDEX finance.ux_supplier_collection_contacts_papel`);
    await trx.raw('SET LOCAL ROLE app_runtime');
    const unico = (await filasEje())[0];
    const A2 = await svc.corregirEjecutivo(ana, 'PQ333A', unico.id, { nombre: 'Ana Ejecutiva', email: 'ana@prov333.test', whatsapp: '', sucursales: ['91', '92'] });
    check('ya admite varios; corregir por id: datos y sucursales', A2.cobertura.admite_varios === true && ejes(A2).length === 1
      && ejes(A2)[0].nombre === 'Ana Ejecutiva' && ejes(A2)[0].whatsapp === null && JSON.stringify(ejes(A2)[0].sucursales) === '["91","92"]', ejes(A2));
    const anaId = ejes(A2)[0].id;
    await neg('otro ejecutivo con una sucursal que ya atiende Ana', () => svc.agregarEjecutivo(beto, 'PQ333A', { nombre: 'Beto Ejecutivo', sucursales: ['93', '92'] }),
      '409 Ana Ejecutiva ya atiende Prueba Noventa y Dos: quítasela primero.');
    await neg('agregar sin nombre', () => svc.agregarEjecutivo(beto, 'PQ333A', { email: 'x@prov333.test' }), '400 Para agregar un ejecutivo escribe su nombre.');
    await neg('una sucursal que no es de compra', () => svc.agregarEjecutivo(beto, 'PQ333A', { nombre: 'Beto Ejecutivo', sucursales: ['94'] }), '400 Una de las sucursales no existe o está dada de baja');
    const A3 = await svc.agregarEjecutivo(beto, 'PQ333A', { nombre: 'Beto Ejecutivo', whatsapp: '33 2222 1111', sucursales: ['93'] });
    check('el caso del pedido: dos ejecutivos, cada uno con su plaza, en el orden de sus sucursales',
      JSON.stringify(ejes(A3).map((e) => [e.nombre, e.sucursales])) === JSON.stringify([['Ana Ejecutiva', ['91', '92']], ['Beto Ejecutivo', ['93']]]), ejes(A3));
    await svc.agregarEjecutivo(beto, 'PQ333A', { nombre: 'Beto Ejecutivo', whatsapp: '33 2222 1111', sucursales: ['93'] });
    check('el doble clic (lo mismo otra vez) no lo duplica', (await filasEje()).length === 2, await filasEje());
    await neg('el mismo nombre con otros datos', () => svc.agregarEjecutivo(beto, 'PQ333A', { nombre: 'beto ejecutivo', email: 'otro@prov333.test' }), '409 Beto Ejecutivo ya está en la ficha');
    const betoId = ejes(A3)[1].id;
    await neg('pasarle a Beto la 92 sin quitársela a Ana', () => svc.corregirEjecutivo(beto, 'PQ333A', betoId, { nombre: 'Beto Ejecutivo', whatsapp: '3322221111', sucursales: ['92', '93'] }),
      '409 Ana Ejecutiva ya atiende Prueba Noventa y Dos');
    await svc.corregirEjecutivo(ana, 'PQ333A', anaId, { nombre: 'Ana Ejecutiva', email: 'ana@prov333.test', sucursales: ['91'] });
    await svc.corregirEjecutivo(beto, 'PQ333A', betoId, { nombre: 'Beto Ejecutivo', whatsapp: '3322221111', sucursales: ['92', '93'] });
    check('pasar la 92 de Ana a Beto: se suelta de una y la toma la otra', JSON.stringify(await vigentes()) === JSON.stringify(['91:Ana Ejecutiva', '92:Beto Ejecutivo', '93:Beto Ejecutivo']), await vigentes());
    await neg('a Beto con el nombre de Ana', () => svc.corregirEjecutivo(beto, 'PQ333A', betoId, { nombre: 'ANA ejecutiva' }), '409 Ana Ejecutiva ya está en la ficha como otro ejecutivo.');
    await neg('un id que no es de esta ficha', () => svc.corregirEjecutivo(beto, 'PQ333A', '00000000-0000-0000-0000-000000000333', { nombre: 'X' }), '404 Ese ejecutivo ya no está');
    await neg('un id sin forma', () => svc.corregirEjecutivo(beto, 'PQ333A', 'abc', { nombre: 'X' }), '400 Falta el ejecutivo');
    await neg('el camino de antes con dos ejecutivos', () => svc.guardar(ana, 'PQ333A', 'ejecutivo', { nombre: 'X' }), '409 Este proveedor tiene 2 ejecutivos');

    const Q = await svc.corregirEjecutivo(ana, 'PQ333A', anaId, { nombre: '', email: '', whatsapp: '' });
    check('quitar a Ana: sale de la lista, suelta la 91, y la ficha dice que la 91 queda sin ejecutivo',
      ejes(Q).length === 1 && ejes(Q)[0].nombre === 'Beto Ejecutivo' && JSON.stringify(await vigentes()) === JSON.stringify(['92:Beto Ejecutivo', '93:Beto Ejecutivo'])
        && (await filasEje()).length === 2, { ejes: ejes(Q), vigentes: await vigentes() });
    const C1 = await svc.agregarEjecutivo(ana, 'PQ333A', { nombre: 'Carla Ejecutiva', sucursales: ['91'] });
    check('agregar a otra reusa la fila de la quitada (no deja filas vacías)', ejes(C1).length === 2 && (await filasEje()).length === 2
      && ejes(C1).find((e) => e.nombre === 'Carla Ejecutiva')?.id === anaId, ejes(C1));

    // Citas y Visitas recuerdan (regla de R1; que otra persona entre «sin plaza» es DC72, PQ.3.33.1).
    await SK.recordarContacto(trx, TENANT, ANA, 'PQ333A', 'ejecutivo', { nombre: 'carla ejecutiva', email: 'carla@prov333.test' });
    await SK.recordarContacto(trx, TENANT, ANA, 'PQ333A', 'ejecutivo', { nombre: 'Dora Nueva', whatsapp: '523344445555' });
    const D1 = await svc.leer('PQ333A');
    check('recordar con dos ejecutivos: la misma persona completa su correo; otra no entra ni reemplaza a nadie (entra «sin plaza» en PQ.3.33.1)',
      // La forma más reciente del nombre es la que queda (la regla de PQ.3.32): se busca sin mayúsculas.
      ejes(D1).length === 2 && ejes(D1).find((e) => e.nombre?.toLowerCase() === 'carla ejecutiva')?.email === 'carla@prov333.test'
        && !ejes(D1).some((e) => e.nombre === 'Dora Nueva') && (await filasEje()).length === 2, ejes(D1).map((e) => [e.nombre, e.sucursales]));
    await SK.recordarContacto(trx, TENANT, ANA, 'PQ333A', 'ejecutivo', { whatsapp: '523300000000' });
    check('recordar sin nombre con varios: no se sabe de quién y no cambia nada', (await filasEje()).every((f) => f.whatsapp !== '523300000000'), await filasEje());

    // Citas: dos ejecutivos en la misma reunión (DC69); se recuerdan los dos.
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date + 3, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const reunion = await citas.agendar(ana, { supplier_code: 'PQ333A', kind: 'executive', date: hoy, start_time: '10:00', end_time: '11:00', mode: 'in_person',
      location: null, topics: [], work_plan_year: null, participants: [{ side: 'internal', user_id: ANA, area: 'compras' },
        { side: 'supplier', name: 'Beto Ejecutivo', email: 'beto@prov333.test', contact_role: 'ejecutivo' },
        { side: 'supplier', name: 'Eva Ejecutiva', contact_role: 'ejecutivo' }] });
    const E1 = await svc.leer('PQ333A');
    check('Citas: dos ejecutivos en la misma reunión; Beto completa su correo y Eva no entra a la ficha (PQ.3.33.1)', !!reunion.id
      && ejes(E1).find((e) => e.nombre === 'Beto Ejecutivo')?.email === 'beto@prov333.test' && !ejes(E1).some((e) => e.nombre === 'Eva Ejecutiva')
      && ejes(E1).length === 2, ejes(E1).map((e) => e.nombre));
    await neg('Citas: dos de cobranza siguen sin caber', () => citas.agendar(ana, { supplier_code: 'PQ333A', kind: 'executive', date: hoy, start_time: '12:00', end_time: '13:00',
      mode: 'in_person', location: null, topics: [], work_plan_year: null, participants: [{ side: 'internal', user_id: ANA, area: 'compras' },
        { side: 'supplier', name: 'Uno', contact_role: 'cobranza' }, { side: 'supplier', name: 'Dos', contact_role: 'cobranza' }] }), '400 Dos personas del proveedor con el papel «Cobranza»');
    const V = await SV.leerContacto(trx, TENANT, 'PQ333A');
    check('Visitas no adivina entre varios: no propone ejecutivo (PQ.3.33.1 propone por la sucursal)', V.ejecutivo === null, V.ejecutivo);
    await cobranza('Cobra Uno', 'cobra3@prov333.test');
    check('sin la llave vieja, el ON CONFLICT del aviso de pago sigue: una sola cobranza',
      (await trx.raw(`SELECT count(*)::int n FROM ${T} WHERE proveedor_code = 'PQ333A' AND role = 'cobranza'`)).rows[0].n === 1);

    // ── 3. La base, última palabra ───────────────────────────────────────────────────────────────────────────
    const directo = async (desc, sql, b, codigo) => { const r = await rechazo(() => trx.raw(sql, b)); check(`base · ${desc} (${codigo})`, r.startsWith(codigo), r); };
    const betoFila = (await trx.raw(`SELECT id::text id FROM ${T} WHERE proveedor_code = 'PQ333A' AND role = 'ejecutivo' AND contact_name = 'Beto Ejecutivo'`)).rows[0].id;
    await directo('dos ejecutivos vigentes en la misma sucursal', `INSERT INTO ${B} (tenant_id, contact_id, proveedor_code, branch_code, created_by) VALUES (?, ?, 'PQ333A', '91', 'x')`, [TENANT, betoFila], '23505');
    await directo('la sucursal colgada del contacto de OTRO proveedor', `INSERT INTO ${B} (tenant_id, contact_id, proveedor_code, branch_code, created_by) VALUES (?, ?, 'PQ333B', '91', 'x')`, [TENANT, betoFila], '23503');
    await directo('una sucursal sin forma', `INSERT INTO ${B} (tenant_id, contact_id, proveedor_code, branch_code, created_by) VALUES (?, ?, 'PQ333A', '9', 'x')`, [TENANT, betoFila], '23514');
    await directo('soltar sin decir quién', `UPDATE ${B} SET released_at = now() WHERE proveedor_code = 'PQ333A' AND branch_code = '92' AND released_at IS NULL`, [], '23514');
    await directo('dos cobranzas (la llave parcial)', `INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, created_by) VALUES (?, 'PQ333A', 'cobranza', 'Y', 'x')`, [TENANT], '23505');
    await directo('app_runtime no borra sucursales', `DELETE FROM ${B} WHERE proveedor_code = 'PQ333A'`, [], '42501');

    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const vistas = (await trx.raw(`SELECT count(*)::int n FROM ${B}`)).rows[0].n;
    check('RLS: como app_runtime con otro tenant, sin filtrar, no se ve ninguna sucursal asignada', vistas === 0, vistas);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

    // `down` con sucursales capturadas: conserva todo (regla 5). Se prueba y se deshace.
    await trx.raw('RESET ROLE');
    await trx.raw('SAVEPOINT bajar');
    await M.down(trx);
    const sigue = (await trx.raw(`SELECT to_regclass('${B}') IS NOT NULL AS ok`)).rows[0].ok;
    await trx.raw('ROLLBACK TO SAVEPOINT bajar');
    check('down con sucursales asignadas: la tabla se conserva (regla 5)', sigue === true, sigue);
  } finally {
    if (!trx.isCompleted()) await trx.rollback();
    await knex.destroy();
  }
  console.log(`\n  ${ok} ✓ · ${ko} ✗\n`);
  process.exit(ko ? 1 : 0);
});
