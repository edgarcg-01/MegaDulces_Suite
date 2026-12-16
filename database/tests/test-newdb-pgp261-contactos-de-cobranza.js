#!/usr/bin/env node
'use strict';
/**
 * [PGP.261] Los contactos de cobranza de los proveedores de un día — servicio REAL (ts-node) contra base real, con un
 * Kepler sintético en `kepler_ods` (acreedores CZZ261*, año 2099), todo dentro de una transacción que se revierte al
 * final (cero efecto). Las escrituras corren con el rol de la app (`app_runtime`), no como superusuario: la RLS cuenta.
 *
 * Verifica:
 *   1. ⭐ la lista del día: un renglón por proveedor (dos pagos del mismo = uno, con su cuenta), primero el que no tiene
 *      a dónde; entra el pago sin preparar y el anticipo sin factura; no entran el cheque, el cancelado ni el rebotado;
 *   2. lo que no es de un proveedor (un gasto) se cuenta y se nombra, no desaparece;
 *   3. ⭐ la propuesta de Kepler: el correo que más se repite entre sucursales y los teléfonos usables, sin guardarla;
 *   4. ⭐ guardar varios: limpia correo y WhatsApp, deja quién, y NO toca el ejecutivo del mismo proveedor;
 *   5. ⛔ fallo parcial: un correo malo y una clave que no existe se rechazan con su porqué y los demás se guardan;
 *   6. ⭐ sólo cambia lo que llegó: guardar el correo no borra el WhatsApp que otro capturó; vacío sí lo quita;
 *   7. repetir lo mismo no duplica ni mueve quién lo hizo;
 *   8. ⛔ otro tenant no ve ni pisa estos contactos;
 *   9. ⛔ fecha inválida, petición vacía o sin usuario: se rechaza sin escribir.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
// Cargar `platform-core` exige un secreto de firma; aquí no se firma nada.
process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp261-${'x'.repeat(40)}`;

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000261ff';
const DIA = '2099-04-10';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio, leerPapel;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  ({ ContactosDeCobranzaService: Servicio } = require(path.join(__dirname, '../../libs/finance/src/lib/payment-calendar/contactos-de-cobranza.service.ts')));
  // El testigo: la lectura con la que Compras pinta la ficha del proveedor ([PQ.3.32]), en otro módulo.
  ({ leerPapel } = require(path.join(__dirname, '../../libs/commercial/src/lib/supplier-contacts/supplier-contacts.repo.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp261-contactos-de-cobranza');

const nada = () => undefined;
const esperaError = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

(async () => {
  console.log('\n[PGP.261] Los contactos de cobranza del día — servicio real, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    const { rows: [hay] } = await knex.raw(`SELECT to_regclass('kepler_ods.kdxe') IS NOT NULL AND to_regclass('kepler_ods.kdxd') IS NOT NULL AS ods,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'finance' AND table_name = 'supplier_collection_contacts' AND column_name = 'role') AS papel,
      EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') AS rol`);
    if (!hay.ods || !hay.papel || !hay.rol) {
      console.log(`  · NO MEDIDO: a este entorno le falta ${[!hay.ods && 'kepler_ods', !hay.papel && 'el directorio por papel (PQ.3.32)', !hay.rol && 'el rol app_runtime'].filter(Boolean).join(', ')}`);
      await knex.destroy();
      process.exit(0);
    }

    await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);

      // ── Kepler sintético. A: dos sucursales con fichas distintas. B: teléfono que no sirve. D: el del cheque.
      const ficha = (suc, c2, c3, correo, tels = []) => trx('kepler_ods.kdxd').insert({ sucursal: suc, c1: suc, c2, c3, c11: correo, c7: tels[0] ?? null, c8: tels[1] ?? null });
      await ficha('00', 'CZZ261A', 'PROVEEDOR A DE PRUEBA', 'VIEJO@prov-a.mx', ['351 111 2233']);
      await ficha('01', 'CZZ261A', 'PROVEEDOR A DE PRUEBA', 'cobranza@prov-a.mx', ['(351) 111-2233', '3522223344']);
      await ficha('02', 'CZZ261A', 'PROVEEDOR A DE PRUEBA', ' Cobranza@prov-a.mx', []);
      await ficha('00', 'CZZ261B', 'PROVEEDOR B DE PRUEBA', 'S/C', ['351 111 2233 EXT 5']);
      await ficha('00', 'CZZ261D', 'PROVEEDOR D DE PRUEBA', null);
      const factura = (folio, c2) => trx('kepler_ods.kdxe').insert({ sucursal: '00', c1: '00', c2, c3: 'A', c4: 20, c5: 1, c6: folio, c7: '2099-04-01', c11: 1000 });
      for (const [f, c] of [['FZZ261A1', 'CZZ261A'], ['FZZ261A2', 'CZZ261A'], ['FZZ261B1', 'CZZ261B'], ['FZZ261D1', 'CZZ261D'], ['FZZ261D2', 'CZZ261D'], ['FZZ261D3', 'CZZ261D']]) await factura(f, c);
      const oid = async (folio) => (await trx.raw(`SELECT md5('kepler_payable|00|20|1|' || ?)::uuid::text AS id`, [folio])).rows[0].id;

      // ── El Calendario de ese día.
      await trx('finance.payment_calendar_lots').where({ tenant_id: T, lot_date: DIA }).del();
      const lote = (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: DIA }).returning('*'))[0];
      const pago = async (origen, obligacion, extra = {}) => {
        const a = (await trx('finance.payment_allocations').insert({ tenant_id: T, lot_id: lote.id, classification: 'proveedor_mercancia', amount_assigned: 100, payment_method: 'transferencia', ...extra }).returning('*'))[0];
        await trx('finance.payment_allocation_items').insert({ tenant_id: T, allocation_id: a.id, obligation_source: origen, obligation_id: obligacion, applied_amount: 100 });
        return a;
      };
      await pago('kepler_payable', await oid('FZZ261A1'), { status: 'executed', executed_at: trx.fn.now() });
      await pago('kepler_payable', await oid('FZZ261A2'));
      await pago('kepler_payable', await oid('FZZ261B1'), { payment_method: null });
      await pago('kepler_payable', await oid('FZZ261D1'), { payment_method: 'cheque' });
      await pago('kepler_payable', await oid('FZZ261D2'), { status: 'cancelled' });
      await pago('kepler_payable', await oid('FZZ261D3'), { status: 'failed' });
      const prov = (await trx('catalog.suppliers').insert({ tenant_id: T, code: 'CZZ261C', name: 'PROVEEDOR C DEL ANTICIPO' }).returning('*'))[0];
      const obl = (await trx('commercial.supplier_payment_obligations').insert({ tenant_id: T, supplier_id: prov.id, original_amount: 100, concept: 'Anticipo de prueba', nature: 'anticipo', authorized_by: 'prueba_pgp261' }).returning('*'))[0];
      await pago('supplier_payable', obl.id);
      const gasto = (await trx('finance.financial_commitments').insert({
        tenant_id: T, beneficiary: 'ARRENDADORA DE PRUEBA', concept: 'Renta', subtype: 'arrendamiento', original_amount: 100, authorized_by: 'prueba_pgp261',
      }).returning('*'))[0];
      await pago('financial_commitment', gasto.id);

      // El ejecutivo de A: otro papel del mismo directorio, que no se debe leer ni tocar.
      await trx('finance.supplier_collection_contacts').insert({ tenant_id: T, proveedor_code: 'CZZ261A', role: 'ejecutivo', contact_name: 'Ejecutivo de Prueba', email: 'ventas@prov-a.mx', created_by: 'prueba_pgp261' });
      // C ya tiene cobranza, sólo por WhatsApp.
      await trx('finance.supplier_collection_contacts').insert({ tenant_id: T, proveedor_code: 'CZZ261C', role: 'cobranza', whatsapp: '523519998877', created_by: 'otra_persona' });

      // Desde aquí, con el rol de la app: la RLS y los permisos cuentan.
      await trx.raw('SET LOCAL ROLE app_runtime');
      const servicioDe = (tenant) => {
        const s = Object.create(Servicio.prototype);
        return Object.assign(s, {
          logger: { log: nada, warn: nada, error: nada, debug: nada },
          tenantCtx: { requireTenantId: () => tenant },
          tk: { run: (fn) => trx.transaction(async (sp) => { await sp.raw("SELECT set_config('app.tenant_id', ?, true)", [tenant]); return fn(sp); }) },
        });
      };
      const s = servicioDe(T);
      const fila = async (codigo, role = 'cobranza') => trx('finance.supplier_collection_contacts').where({ tenant_id: T, proveedor_code: codigo, role }).first();

      // 1–3. la lista
      const d1 = await s.delDia(DIA);
      const porCodigo = new Map(d1.proveedores.map((p) => [p.codigo, p]));
      ok(JSON.stringify(d1.proveedores.map((p) => `${p.codigo}:${p.pagos}`)) === JSON.stringify(['CZZ261A:2', 'CZZ261B:1', 'CZZ261C:1']),
        `1. ⭐ un renglón por proveedor, el que ya tiene contacto al final; sin cheque, cancelado ni rebotado (${d1.proveedores.map((p) => `${p.codigo}:${p.pagos}`).join(', ')})`);
      ok(porCodigo.get('CZZ261A')?.nombre === 'PROVEEDOR A DE PRUEBA' && porCodigo.get('CZZ261C')?.nombre === 'PROVEEDOR C DEL ANTICIPO',
        '1. el nombre sale de Kepler si no está en el catálogo, y el anticipo trae el de su obligación');
      ok(porCodigo.get('CZZ261A')?.contacto === null && porCodigo.get('CZZ261C')?.contacto?.whatsapp === '523519998877', '1. el ejecutivo NO cuenta como cobranza; la cobranza que ya había, sí');
      ok(d1.sin_proveedor.pagos === 1 && d1.sin_proveedor.beneficiarios[0] === 'ARRENDADORA DE PRUEBA', `2. el gasto se cuenta y se nombra (${JSON.stringify(d1.sin_proveedor)})`);
      ok(d1.kepler_medido === true && porCodigo.get('CZZ261A')?.kepler.correo === 'cobranza@prov-a.mx'
        && JSON.stringify(porCodigo.get('CZZ261A')?.kepler.telefonos) === JSON.stringify(['523511112233', '523522223344']),
      `3. ⭐ Kepler propone el correo que más se repite y los teléfonos sin repetir (${JSON.stringify(porCodigo.get('CZZ261A')?.kepler)})`);
      ok(porCodigo.get('CZZ261B')?.kepler.correo === null && porCodigo.get('CZZ261B')?.kepler.telefonos.length === 0 && !(await fila('CZZ261A')),
        '3. ⛔ «S/C» y un teléfono con extensión no se proponen; leer no guarda nada');

      // 4–5. guardar varios, con dos malos
      const g = await s.guardar({ contactos: [
        { codigo: 'CZZ261A', email: ' Pagos@PROV-A.mx ', whatsapp: '351 123 4567', nombre: '  Ana   Prueba ' },
        { codigo: 'CZZ261B', email: 'no-es-correo' },
        { codigo: 'CZZ261NOEXISTE', email: 'x@x.mx' },
        { codigo: 'CZZ261C', email: 'cobranza@prov-c.mx' },
      ] }, 'Tesorería Prueba');
      const a4 = await fila('CZZ261A');
      const ej4 = await fila('CZZ261A', 'ejecutivo');
      const enCompras = await leerPapel(trx, T, 'CZZ261A', 'cobranza');
      ok(a4?.email === 'pagos@prov-a.mx' && a4?.whatsapp === '523511234567' && a4?.contact_name === 'Ana Prueba' && a4?.created_by === 'Tesorería Prueba',
        '4. ⭐ guarda limpio y con quién');
      ok(enCompras.guardado === true && enCompras.email === a4?.email && enCompras.whatsapp === a4?.whatsapp && enCompras.nombre === 'Ana Prueba' && enCompras.actualizado_por === 'Tesorería Prueba',
        `4. ⭐ la ficha del proveedor en Compras lee el mismo contacto (${JSON.stringify(enCompras)})`);
      ok(ej4?.email === 'ventas@prov-a.mx' && ej4?.contact_name === 'Ejecutivo de Prueba' && ej4?.updated_by === null, '4. el ejecutivo del mismo proveedor queda intacto');
      ok(JSON.stringify(g.guardados.map((x) => x.codigo)) === JSON.stringify(['CZZ261A', 'CZZ261C']) && g.fallidos.length === 2
        && /forma de correo/.test(g.fallidos.find((x) => x.codigo === 'CZZ261B')?.motivo ?? '') && /no es de un proveedor/.test(g.fallidos.find((x) => x.codigo === 'CZZ261NOEXISTE')?.motivo ?? '')
        && !(await fila('CZZ261B')) && !(await fila('CZZ261NOEXISTE')),
      `5. ⛔ los malos se rechazan con su porqué y los demás se guardan (${g.fallidos.map((x) => `${x.codigo}: ${x.motivo}`).join(' | ')})`);

      // 6. sólo lo que llegó
      const c6 = await fila('CZZ261C');
      ok(c6?.email === 'cobranza@prov-c.mx' && c6?.whatsapp === '523519998877' && g.guardados[1].contacto.whatsapp === '523519998877',
        '6. ⭐ guardar el correo conserva el WhatsApp que otro capturó');
      await s.guardar({ contactos: [{ codigo: 'CZZ261C', whatsapp: '' }] }, 'Tesorería Prueba');
      const c6b = await fila('CZZ261C');
      ok(c6b?.whatsapp === null && c6b?.email === 'cobranza@prov-c.mx', '6. vacío sí lo quita, y sólo ése');

      // 7. repetir
      await s.guardar({ contactos: [{ codigo: 'CZZ261A', email: 'pagos@prov-a.mx' }] }, 'Otra Persona');
      const n7 = Number((await trx('finance.supplier_collection_contacts').where({ tenant_id: T, proveedor_code: 'CZZ261A', role: 'cobranza' }).count('* as n'))[0].n);
      ok(n7 === 1 && (await fila('CZZ261A'))?.updated_by === 'Tesorería Prueba', '7. repetir lo mismo no duplica ni cambia quién lo hizo');
      const doble = await s.guardar({ contactos: [{ codigo: 'CZZ261B', email: 'uno@prov-b.mx' }, { codigo: 'CZZ261B', email: 'dos@prov-b.mx' }] }, 'Tesorería Prueba');
      ok(doble.guardados.length === 1 && doble.fallidos.length === 1 && (await fila('CZZ261B'))?.email === 'uno@prov-b.mx', '7. el mismo proveedor dos veces en una petición: entra uno y el otro se dice');

      // 8. otro tenant
      const d8 = await servicioDe(OTRO).delDia(DIA);
      const e8 = await servicioDe(OTRO).guardar({ contactos: [{ codigo: 'CZZ261C', email: 'ajeno@otro.mx' }] }, 'Ajeno').catch((e) => e);
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      ok(d8.proveedores.length === 0 && d8.sin_proveedor.pagos === 0 && (await fila('CZZ261C'))?.email === 'cobranza@prov-c.mx' && (e8 instanceof Error || e8.guardados.length === 0),
        '8. ⛔ otro tenant no ve los pagos ni pisa el contacto');

      // 9. rechazos
      const antes = Number((await trx('finance.supplier_collection_contacts').count('* as n'))[0].n);
      const errores = [await esperaError(() => s.delDia('2099-02-30')), await esperaError(() => s.delDia('hoy')), await esperaError(() => s.guardar({ contactos: [] }, 'X')),
        await esperaError(() => s.guardar(null, 'X')), await esperaError(() => s.guardar({ contactos: [{ codigo: 'CZZ261A', email: 'z@z.mx' }] }, undefined))];
      ok(errores.every((e) => e && [400, 403].includes(e.status)) && Number((await trx('finance.supplier_collection_contacts').count('* as n'))[0].n) === antes,
        `9. ⛔ fecha inválida, petición vacía o sin usuario: 400/403 sin escribir (${errores.map((e) => e && e.status).join(', ')})`);

      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) { fail++; console.log('  ✗ error:', e.message); }
  } finally {
    await knex.destroy();
    console.log(`\n${pass} ✓ / ${fail} ✗`);
    process.exit(fail ? 1 : 0);
  }
})();
