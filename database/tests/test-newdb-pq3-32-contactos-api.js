#!/usr/bin/env node
/**
 * [PQ.3.32] Los contactos del proveedor en su ficha · la migración y la API contra Postgres real: el repositorio y los
 * servicios REALES (ts-node) escribiendo como `app_runtime` con el tenant puesto y el payload de la pantalla (regla 13).
 *
 * ── QUÉ AFIRMA (anexo C §10.27; DC65–DC68) ─────────────────────────────────────────────────────────
 *  0. La migración 20261205092958, dos veces (idempotente): el papel (lo que había es cobranza), la llave
 *     (proveedor, papel) en lugar de (proveedor), los CHECK (papel, WhatsApp, correo, nombre) y el papel de la gente del
 *     proveedor en Citas. El ejecutivo de PQ.3.13 se MUDA al directorio una sola vez y no pisa a uno que ya esté. Su
 *     `down`, con papeles que no son cobranza, conserva todo (regla 5).
 *  1. El contenedor REAL de Nest arma el módulo; `design:paramtypes` del servicio.
 *  2. Leer la ficha: los cuatro papeles en orden (sin nadie: «sin contacto»), lo de Kepler (correo y teléfonos de la ficha
 *     del acreedor, sin repetir) y los 404/400.
 *  3. Corregir un papel (DC66): normaliza, deja quién y cuándo, guardar lo mismo no lo mueve, los tres vacíos lo
 *     quitan (la fila se queda), y las negativas (correo, WhatsApp, papel) con su porqué y sin fila.
 *  4. Citas (DC68): agendar con un papel lo recuerda en la ficha; al editar, sólo lo agregado; un renglón que no cambió
 *     no reescribe una ficha corregida después; las negativas (papel de Mega Dulces, papel repetido, papel desconocido).
 *  5. La base, última palabra (CHECK y llave) y RLS con otro tenant.
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas. ⚠️ Sin las tablas (migraciones 20261122001437,
 * 20261125203927, 20261202160634 y 20261205092958 sin aplicar) sale con 2 = NO MEDIDO.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq3-32-contactos-api');
const { noMedido, correr } = require('./_lib/no-medido');

const RAIZ = path.resolve(__dirname, '..', '..');
const MIG = path.join(RAIZ, 'database/migrations-newdb/20261205092958_pq3_32_contactos_del_proveedor_por_papel.js');
let SK;
let SS;
let SMod;
let SC;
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
  console.log('\n[PQ.3.32] Los contactos del proveedor en su ficha · migración y API — Postgres real\n');
  const hay = (await knex.raw(`SELECT to_regclass('finance.supplier_collection_contacts') IS NOT NULL
                                    AND to_regclass('commercial.supplier_meeting_participants') IS NOT NULL
                                    AND to_regclass('commercial.supplier_meeting_invitations') IS NOT NULL AS ok`)).rows[0].ok;
  if (!hay) { await knex.destroy(); noMedido('faltan finance.supplier_collection_contacts o las tablas de Citas (migraciones 20261122001437, 20261125203927 o 20261202160634 sin aplicar)'); return; }

  const tipos = (Reflect.getMetadata('design:paramtypes', SS.SupplierContactsService) || []).map((t) => t && t.name);
  check('design:paramtypes del servicio = [TenantKnexService, TenantContextService]',
    JSON.stringify(tipos) === JSON.stringify(['TenantKnexService', 'TenantContextService']), tipos);
  {
    const { Test } = require('@nestjs/testing');
    const { Global, Module } = require('@nestjs/common');
    // Las dos clases de la plataforma son las que pide el servicio (su `design:paramtypes`): así la prueba no importa
    // `platform-core` desde `database/` (los límites entre proyectos lo prohíben).
    const [TenantKnex, TenantContext] = Reflect.getMetadata('design:paramtypes', SS.SupplierContactsService) || [];
    class PlataformaDoble {}
    const dobles = [{ provide: TenantKnex, useValue: { marca: 'tk' } }, { provide: TenantContext, useValue: { marca: 'ctx' } }];
    Module({ providers: dobles, exports: dobles.map((d) => d.provide) })(PlataformaDoble);
    Global()(PlataformaDoble);
    const ref = await Test.createTestingModule({ imports: [PlataformaDoble, SMod.SupplierContactsModule] }).compile();
    const s = ref.get(SS.SupplierContactsService);
    check('Nest arma el módulo con la plataforma (las dos dependencias, ninguna vacía)', s.tk?.marca === 'tk' && s.tenantCtx?.marca === 'ctx', { tk: !!s.tk, ctx: !!s.tenantCtx });
    await ref.close();
  }

  const trx = await knex.transaction();
  try {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const T = 'finance.supplier_collection_contacts';

    // ── 0. La migración ───────────────────────────────────────────────────────────────────────────────────────
    // El ejecutivo de PQ.3.13 que había ANTES (como dueño): se muda una sola vez y no pisa a uno que ya esté.
    const hayEjecutivos = (await trx.raw(`SELECT to_regclass('commercial.supplier_executives') IS NOT NULL AS ok`)).rows[0].ok;
    if (hayEjecutivos) {
      await trx.raw(`INSERT INTO commercial.supplier_executives (tenant_id, supplier_code, name, whatsapp, created_by, updated_by) VALUES
        (?, 'PQ332M', 'Ejecutivo Mudado', '523300000001', 'x', 'x'), (?, 'PQ332N', 'Ejecutivo Viejo', '523300000002', 'x', 'x')`, [TENANT, TENANT]);
    }
    const yaRol = (await trx.raw(`SELECT count(*)::int n FROM information_schema.columns WHERE table_schema = 'finance' AND table_name = 'supplier_collection_contacts' AND column_name = 'role'`)).rows[0].n === 1;
    if (yaRol) {
      // El directorio ya tiene al ejecutivo de PQ332N (lo corrigieron en la ficha): la mudanza no lo pisa.
      await trx.raw(`INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, created_by) VALUES (?, 'PQ332N', 'ejecutivo', 'Ejecutivo Corregido', 'x')`, [TENANT]);
    }
    // El estado de ANTES también en la llave: la vieja (un contacto por proveedor). Si la base ya pasó la migración, se
    // recrea aquí (cabe: hasta ahora hay un contacto por proveedor), para que la prueba mida que la migración la QUITA.
    await trx.raw('SAVEPOINT llave_vieja');
    let llaveViejaSembrada = true;
    try {
      await trx.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_collection_contacts_proveedor ON ${T} (tenant_id, proveedor_code)`);
      await trx.raw('RELEASE SAVEPOINT llave_vieja');
    } catch {
      await trx.raw('ROLLBACK TO SAVEPOINT llave_vieja');
      llaveViejaSembrada = false;
    }
    const M = require(MIG);
    await M.up(trx);
    await M.up(trx);
    await trx.raw(`SET LOCAL row_security = on`);
    const cols = (await trx.raw(`SELECT column_name, column_default, is_nullable FROM information_schema.columns
      WHERE table_schema = 'finance' AND table_name = 'supplier_collection_contacts' AND column_name = 'role'`)).rows[0];
    check('migración dos veces: el papel, obligatorio, y lo que había es cobranza', cols?.is_nullable === 'NO' && /cobranza/.test(cols?.column_default ?? ''), cols);
    const idx = (await trx.raw(`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'finance' AND tablename = 'supplier_collection_contacts' AND indexdef ILIKE '%UNIQUE%'`)).rows;
    check(`la llave es (proveedor, papel); la vieja (uno por proveedor) ya no está${llaveViejaSembrada ? ' (estaba antes de migrar)' : ' (NO MEDIDO que la quite: no se pudo sembrar)'}`,
      idx.some((x) => x.indexname === 'ux_supplier_collection_contacts_papel' && /\(tenant_id, proveedor_code, role\)/.test(x.indexdef))
        && !idx.some((x) => x.indexname === 'ux_supplier_collection_contacts_proveedor'), idx.map((x) => x.indexname));
    if (hayEjecutivos) {
      const mud = (await trx.raw(`SELECT proveedor_code, role, contact_name, whatsapp FROM ${T} WHERE proveedor_code IN ('PQ332M', 'PQ332N') ORDER BY 1`)).rows;
      check('el ejecutivo de PQ.3.13 se muda UNA vez como papel ejecutivo, y no pisa al que ya estaba en el directorio',
        mud.length === 2 && mud[0].role === 'ejecutivo' && mud[0].contact_name === 'Ejecutivo Mudado' && mud[0].whatsapp === '523300000001'
          && mud[1].contact_name === (yaRol ? 'Ejecutivo Corregido' : 'Ejecutivo Viejo'), mud);
    } else {
      check('mudanza del ejecutivo: esta base no tiene commercial.supplier_executives (NO MEDIDO aquí)', true);
    }
    const pc = (await trx.raw(`SELECT count(*)::int n FROM pg_constraint WHERE conname = 'supplier_meeting_participants_contact_role_chk'`)).rows[0].n;
    check('Citas: el papel de la gente del proveedor, con su CHECK', pc === 1, pc);
    // `down` con papeles que no son cobranza: conserva todo (regla 5). Se prueba y se deshace.
    // Hay al menos un papel que no es cobranza: el ejecutivo mudado o, sin la tabla vieja, uno sembrado aquí.
    if (!hayEjecutivos) await trx.raw(`INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, created_by) VALUES (?, 'PQ332M', 'gerente', 'Gerente Sembrado', 'x')`, [TENANT]);
    await trx.raw('SAVEPOINT bajar');
    await M.down(trx);
    const sigue = (await trx.raw(`SELECT count(*)::int n FROM information_schema.columns WHERE table_schema = 'finance' AND table_name = 'supplier_collection_contacts' AND column_name = 'role'`)).rows[0].n;
    const llave = (await trx.raw(`SELECT count(*)::int n FROM pg_indexes WHERE schemaname = 'finance' AND indexname = 'ux_supplier_collection_contacts_papel'`)).rows[0].n;
    await trx.raw('ROLLBACK TO SAVEPOINT bajar');
    await trx.raw(`SET LOCAL row_security = on`);
    check('down con papeles que no son cobranza: el papel y su llave se conservan (regla 5)', sigue === 1 && llave === 1, { sigue, llave });

    // ── Lo que hay antes (como dueño) ─────────────────────────────────────────────────────────────────────────────
    const rol = async (role_name, permissions) => trx('identity.role_permissions').insert({ tenant_id: TENANT, role_name, permissions });
    await rol('pq332_agenda', { COMPRAS_CITAS_AGENDAR: true });
    const persona = async (username, nombre, role_name, email = null) => {
      const [u] = await trx('identity.users').insert({ tenant_id: TENANT, username, nombre, role_name, activo: true, email, password_hash: '!sin-acceso-prueba' }).returning('id');
      return u.id ?? u;
    };
    const ANA = await persona('pq332_ana', 'Prueba Ana Compras', 'pq332_agenda', 'ana.pq332@megadulces.test');
    const BETO = await persona('pq332_beto', 'Prueba Beto Compras', 'pq332_agenda');
    await trx('catalog.suppliers').insert({ tenant_id: TENANT, code: 'PQ332A', name: 'PRUEBA CONTACTOS ALFA' });
    await trx('catalog.suppliers').insert({ tenant_id: TENANT, code: 'PQ332K', name: 'PRUEBA CONTACTOS CON KEPLER' });
    // Kepler sintético: la ficha del acreedor en dos sucursales (el correo repetido y teléfonos que se repiten).
    await trx('kepler_ods.kdxd').insert([
      { sucursal: '01', c2: 'PQ332K', c3: 'PRUEBA KEPLER', c7: '33 1111 2222', c8: '3311112222', c11: 'Ventas@Kepler332.test' },
      { sucursal: '02', c2: 'PQ332K', c3: 'PRUEBA KEPLER', c7: '33 1111 2222', c9: '55 3333 4444', c11: 'ventas@kepler332.test' },
    ]);

    // ── Desde aquí, el rol de producción ────────────────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    const ana = { userId: ANA, username: 'pq332_ana' };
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
    const filas = async (code) => (await trx.raw(`SELECT role, contact_name, email, whatsapp, updated_at FROM ${T} WHERE proveedor_code = ? ORDER BY role`, [code])).rows;

    // ── 2. Leer ──────────────────────────────────────────────────────────────────────────────────────────────
    const L0 = await svc.leer('PQ332A');
    check('la ficha: los cuatro papeles en orden, sin nadie todavía', JSON.stringify(L0.contactos.map((c) => c.papel)) === JSON.stringify(['ejecutivo', 'cobranza', 'mercadotecnia', 'gerente'])
      && L0.contactos.every((c) => !c.guardado && c.nombre === null && c.actualizado_por === null) && L0.supplier_name === 'PRUEBA CONTACTOS ALFA', L0);
    check('sin ficha en Kepler: medida y vacía (no «no se pudo leer»)', L0.kepler.measured === true && L0.kepler.correo === null && L0.kepler.telefonos.length === 0, L0.kepler);
    const LK = await svc.leer('PQ332K');
    check('Kepler: el correo (en minúsculas, el de las dos sucursales) y los teléfonos de Tel 1–3 sin repetir',
      LK.kepler.measured && LK.kepler.correo === 'ventas@kepler332.test' && JSON.stringify(LK.kepler.telefonos) === JSON.stringify(['33 1111 2222', '3311112222', '55 3333 4444'])
        && /no dice de quién/.test(LK.kepler.note), LK.kepler);
    await neg('clave fuera del catálogo', () => svc.leer('NO-EXISTE-332'), '404 La clave NO-EXISTE-332');
    await neg('sin clave', () => svc.leer('  '), '400 Falta la clave');

    // ── 3. Corregir un papel ────────────────────────────────────────────────────────────────────────────────
    const G1 = await svc.guardar(ana, 'PQ332A', 'mercadotecnia', { nombre: '  Laura   Mkt ', email: ' Laura@Proveedor332.TEST ', whatsapp: '33 2222 3333' });
    const mkt = G1.contactos.find((c) => c.papel === 'mercadotecnia');
    check('guardar: normalizado, con quién (su nombre) y cuándo',
      mkt.guardado && mkt.nombre === 'Laura Mkt' && mkt.email === 'laura@proveedor332.test' && mkt.whatsapp === '523322223333'
        && mkt.actualizado_por === 'Prueba Ana Compras' && /^\d{4}-\d\d-\d\dT/.test(mkt.actualizado ?? ''), mkt);
    // En una transacción `now()` no cambia: «no se reescribió» se mide por QUIÉN. Otra persona guarda lo mismo y no se
    // adjudica el cambio.
    const G2 = await svc.guardar({ userId: BETO, username: 'pq332_beto' }, 'PQ332A', 'mercadotecnia', { nombre: 'Laura Mkt', email: 'laura@proveedor332.test', whatsapp: '523322223333' });
    const mkt2 = G2.contactos.find((c) => c.papel === 'mercadotecnia');
    check('guardar lo mismo (otra persona) no reescribe: sigue diciendo quién lo cambió de verdad', mkt2.actualizado_por === 'Prueba Ana Compras', mkt2);
    await svc.guardar(ana, 'PQ332A', 'gerente', { nombre: 'Gerente Uno', email: 'gerente@proveedor332.test' });
    const G3 = await svc.guardar(ana, 'PQ332A', 'gerente', { nombre: '', email: '', whatsapp: '' });
    const ger = G3.contactos.find((c) => c.papel === 'gerente');
    check('los tres vacíos lo quitan: la fila se queda (con quién) y la ficha dice que no hay nadie',
      ger.guardado && ger.nombre === null && ger.email === null && ger.whatsapp === null && ger.actualizado_por === 'Prueba Ana Compras'
        && (await filas('PQ332A')).filter((f) => f.role === 'gerente').length === 1, ger);
    const n0 = (await filas('PQ332A')).length;
    await neg('correo sin forma de correo', () => svc.guardar(ana, 'PQ332A', 'cobranza', { nombre: 'X', email: 'x@' }), '400 El correo no tiene forma de correo');
    await neg('WhatsApp que no es de México', () => svc.guardar(ana, 'PQ332A', 'cobranza', { whatsapp: '123' }), '400 El WhatsApp debe ser un número de México');
    await neg('papel desconocido', () => svc.guardar(ana, 'PQ332A', 'ventas', { nombre: 'X' }), '400 Papel desconocido');
    await neg('proveedor fuera del catálogo', () => svc.guardar(ana, 'NO-EXISTE-332', 'cobranza', { nombre: 'X' }), '404 La clave NO-EXISTE-332');
    check('las negativas no dejan fila', (await filas('PQ332A')).length === n0, n0);

    // recordar (Visitas/Citas): la misma persona completa, otra reemplaza.
    await SK.recordarContacto(trx, TENANT, ANA, 'PQ332A', 'mercadotecnia', { nombre: 'laura mkt', email: 'laura.nuevo@proveedor332.test' });
    let f = (await filas('PQ332A')).find((x) => x.role === 'mercadotecnia');
    check('recordar a la MISMA persona: completa el correo y conserva el WhatsApp', f.email === 'laura.nuevo@proveedor332.test' && f.whatsapp === '523322223333', f);
    await SK.recordarContacto(trx, TENANT, ANA, 'PQ332A', 'mercadotecnia', { nombre: 'Pedro Mkt' });
    f = (await filas('PQ332A')).find((x) => x.role === 'mercadotecnia');
    check('recordar a OTRA persona: la reemplaza entera (el correo y el WhatsApp eran de la anterior)', f.contact_name === 'Pedro Mkt' && f.email === null && f.whatsapp === null, f);

    // ── 4. Citas (DC68) ─────────────────────────────────────────────────────────────────────────────────────
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date + 3, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const cita = (gente) => ({ supplier_code: 'PQ332A', kind: 'executive', date: hoy, start_time: '10:00', end_time: '11:00', mode: 'in_person',
      location: null, topics: [], work_plan_year: null, participants: [{ side: 'internal', user_id: ANA, area: 'compras' }, ...gente] });
    const R1 = await citas.agendar(ana, cita([{ side: 'supplier', name: 'Eje Cita', email: 'Eje@Proveedor332.test', contact_role: 'ejecutivo' },
      { side: 'supplier', name: 'Sin Papel', email: 'sinpapel@proveedor332.test' }]));
    f = (await filas('PQ332A')).find((x) => x.role === 'ejecutivo');
    const pr = (await trx.raw(`SELECT name, contact_role FROM commercial.supplier_meeting_participants WHERE meeting_id = ? AND side = 'supplier' ORDER BY name`, [R1.id])).rows;
    check('agendar con papel: el ejecutivo queda en la ficha con su correo; el renglón lleva su papel',
      f?.contact_name === 'Eje Cita' && f.email === 'eje@proveedor332.test' && pr.find((x) => x.name === 'Eje Cita')?.contact_role === 'ejecutivo', { f, pr });
    check('sin papel no se recuerda nada', !(await filas('PQ332A')).some((x) => x.contact_name === 'Sin Papel'), await filas('PQ332A'));
    const D1 = await citas.detalle(R1.id);
    const vistaEje = D1.reunion.participants.find((p) => p.nombre === 'Eje Cita');
    const vistaAna = D1.reunion.participants.find((p) => p.side === 'internal');
    check('la reunión publica el papel de la gente del proveedor (de Mega Dulces, null)',
      vistaEje?.contact_role === 'ejecutivo' && vistaEje.email === 'eje@proveedor332.test' && vistaAna?.contact_role === null, { vistaEje, vistaAna });
    // La ficha se corrige DESPUÉS de la reunión; editar la reunión (otra hora, misma gente) no la reescribe.
    await svc.guardar(ana, 'PQ332A', 'ejecutivo', { nombre: 'Eje Cita', email: 'eje.correcto@proveedor332.test' });
    const actual = (await trx.raw(`SELECT id, name, email, contact_role FROM commercial.supplier_meeting_participants WHERE meeting_id = ? AND removed_at IS NULL AND side = 'supplier'`, [R1.id])).rows;
    const misma = actual.map((p) => ({ id: p.id, side: 'supplier', name: p.name, email: p.email, contact_role: p.contact_role }));
    const interno = (await trx.raw(`SELECT id FROM commercial.supplier_meeting_participants WHERE meeting_id = ? AND removed_at IS NULL AND side = 'internal'`, [R1.id])).rows[0].id;
    await citas.editar(ana, R1.id, { ...cita([]), start_time: '12:00', end_time: '13:00', participants: [{ id: interno, side: 'internal', user_id: ANA, area: 'compras' }, ...misma] });
    f = (await filas('PQ332A')).find((x) => x.role === 'ejecutivo');
    check('editar la hora con la misma gente NO reescribe la ficha corregida después', f.email === 'eje.correcto@proveedor332.test', f);
    // Editar: ponerle papel a alguien = agregarlo; se recuerda.
    const sinPapel = misma.find((p) => p.name === 'Sin Papel');
    await citas.editar(ana, R1.id, { ...cita([]), start_time: '12:00', end_time: '13:00',
      participants: [{ id: interno, side: 'internal', user_id: ANA, area: 'compras' }, ...misma.filter((p) => p !== sinPapel), { ...sinPapel, contact_role: 'gerente' }] });
    f = (await filas('PQ332A')).find((x) => x.role === 'gerente');
    check('al editar, ponerle papel a alguien lo recuerda en la ficha (el gerente que estaba vacío)', f?.contact_name === 'Sin Papel' && f.email === 'sinpapel@proveedor332.test', f);
    await neg('papel a alguien de Mega Dulces', () => citas.agendar(ana, { ...cita([]), participants: [{ side: 'internal', user_id: ANA, area: 'compras', contact_role: 'gerente' }] }),
      '400 El papel es sólo de la gente del proveedor');
    await neg('dos con el mismo papel', () => citas.agendar(ana, cita([{ side: 'supplier', name: 'Uno', contact_role: 'cobranza' }, { side: 'supplier', name: 'Dos', contact_role: 'cobranza' }])),
      '400 Dos personas del proveedor con el papel «Cobranza»');
    await neg('papel desconocido en la cita', () => citas.agendar(ana, cita([{ side: 'supplier', name: 'Uno', contact_role: 'ventas' }])), '400 Papel desconocido');

    // ── 5. La base, última palabra ───────────────────────────────────────────────────────────────────────────
    const directo = async (desc, sql, b, codigo) => { const r = await rechazo(() => trx.raw(sql, b)); check(`base · ${desc} (${codigo})`, r.startsWith(codigo), r); };
    await directo('papel desconocido', `INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, created_by) VALUES (?, 'PQ332A', 'ventas', 'X', 'x')`, [TENANT], '23514');
    await directo('dos del mismo papel', `INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, created_by) VALUES (?, 'PQ332A', 'cobranza', 'X', 'x'), (?, 'PQ332A', 'cobranza', 'Y', 'x')`, [TENANT, TENANT], '23505');
    await directo('WhatsApp sin normalizar', `INSERT INTO ${T} (tenant_id, proveedor_code, role, whatsapp, created_by) VALUES (?, 'PQ332Z', 'cobranza', '3312345678', 'x')`, [TENANT], '23514');
    await directo('correo sin forma', `INSERT INTO ${T} (tenant_id, proveedor_code, role, email, created_by) VALUES (?, 'PQ332Z', 'cobranza', 'sin arroba', 'x')`, [TENANT], '23514');
    await directo('nombre en blanco', `INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, created_by) VALUES (?, 'PQ332Z', 'cobranza', '   ', 'x')`, [TENANT], '23514');
    await directo('papel a una persona de Mega Dulces en Citas', `UPDATE commercial.supplier_meeting_participants SET contact_role = 'gerente' WHERE meeting_id = ? AND side = 'internal'`, [R1.id], '23514');
    await directo('app_runtime no borra contactos', `DELETE FROM ${T} WHERE proveedor_code = 'PQ332A'`, [], '42501');

    // RLS: otro tenant.
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const vistas = (await trx.raw(`SELECT count(*)::int n FROM ${T}`)).rows[0].n;
    check('RLS: como app_runtime con otro tenant, sin filtrar por tenant, no se ve ningún contacto', vistas === 0, vistas);
    const otro = new SS.SupplierContactsService(run, { requireTenantId: () => OTRO });
    const rO = await rechazo(() => otro.leer('PQ332A'));
    check('otro tenant: el proveedor no está en su catálogo (404)', rO.startsWith('404'), rO);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  } finally {
    if (!trx.isCompleted()) await trx.rollback();
    await knex.destroy();
  }
  console.log(`\n  ${ok} ✓ · ${ko} ✗\n`);
  process.exit(ko ? 1 : 0);
});
