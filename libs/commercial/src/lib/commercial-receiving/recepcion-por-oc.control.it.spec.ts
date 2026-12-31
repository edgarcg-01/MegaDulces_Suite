/**
 * `[PQ.112.23]` El control de las órdenes (DR45) contra Postgres REAL, con el rol de la app y la RLS forzada: que cada orden
 * caiga en un solo estado leyendo sus documentos de Kepler, que la cuenta y la lista digan lo mismo y que se encuentre por lo
 * que la persona tiene en la mano. El testigo es lo sembrado, contado a mano.
 */
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { EstadoDeLaOrden } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { crearBaseDesechable, type BaseDesechable } from '../commercial-inventory/trece-mas-trece/base-desechable.arnes-it';
import { ReceivingBoxesService } from './receiving-boxes.service';
import { MAX_ORDENES, RecepcionPorOcControlService } from './recepcion-por-oc.control.service';
import { RecepcionPorOcService } from './recepcion-por-oc.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('el control de las órdenes no se ejerce', '[PQ.112.23]').medir ? describe : describe.skip;
const T = '00000000-0000-0000-0000-00000000d01c';
const SUC = '88';
const OTRA = '89';

const hace = (dias: number): Date => { const d = new Date(); d.setDate(d.getDate() - dias); return d; };

suite('[PQ.112.23] El control de las órdenes (rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let control: RecepcionPorOcControlService;

  const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null, username: 'quien_recibe' }) };
  const comoApp = <R>(fn: (trx: Knex.Transaction) => Promise<R>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  /** Con qué área se preguntó el alcance: la de almacén, o la general de Compras. */
  const areas: Array<string | undefined> = [];
  const scope = { assertCanRead: async (_d: string, v: string, area?: string) => { areas.push(area); if (v !== SUC) throw new ForbiddenException('fuera de tu alcance'); } };
  const folios = async (que: Parameters<RecepcionPorOcControlService['ordenes']>[1] = {}) => (await control.ordenes(SUC, que)).ocs.map((o) => o.folio);

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'control');
    const k = base.knex;
    if (await k('kepler_ods.kdm1').where({ sucursal: SUC }).first()) throw new Error(`La sucursal ${SUC} ya tiene datos.`);
    const doc = (c4: number, c6: string, dias: number, x: Record<string, unknown> = {}, suc = SUC) =>
      ({ sucursal: suc, c1: suc, c2: 'X', c3: 'A', c4, c5: 1, c6, c9: hace(dias), c43: 'N', c16: 100, c32: null, c37: null, c38: null, c39: null, ...x });
    const oc = (c6: string, dias: number, prov: string, c43 = 'N') => doc(35, c6, dias, { c32: prov, c43 });
    const ocDe = (c6: string, dias: number, codigo: string, prov: string, c43 = 'N') => doc(35, c6, dias, { c10: codigo, c32: prov, c43 });
    const vale = (c6: string, deOc: string, dias: number, c43 = 'N') => doc(37, c6, dias, { c37: 35, c38: 1, c39: deOc, c43 });
    const entrada = (c6: string, deVale: string, dias: number, c43 = 'F') => doc(40, c6, dias, { c37: 37, c38: 1, c39: deVale, c43 });
    await k('kepler_ods.kdm1').insert([
      oc('8800001', 2, 'DULCES DEL NORTE'),                          // por llegar
      oc('8800002', 74, 'PIÑATAS TOÑO'),                             // por llegar, vieja
      oc('8800003', 5, 'SAN SEBASTIÁN'),                             // recibiendo: algo escaneado
      oc('8800004', 6, 'KLASS'), vale('0008804', '8800004', 0),      // recibiendo: vale de hoy
      oc('8800005', 20, 'ZAMORA'), vale('0008805', '8800005', 12),   // detenida: vale viejo
      oc('8800006', 70, 'SELECTAS'),                                 // detenida: cerrada, espera su vale
      oc('8800007', 9, 'CABADAS', 'F'), vale('0008807', '8800007', 3), entrada('0009907', '0008807', 3),        // completada en Kepler
      oc('8800008', 9, 'AGUSTIN', 'F'), vale('0008808', '8800008', 1), entrada('0009908', '0008808', 1),        // completada por la Suite
      oc('8800009', 60, 'CABADAS', 'F'), vale('0008809', '8800009', 50), entrada('0009909', '0008809', 50),     // completada hace más de 30 días
      oc('8800010', 8, 'NORTE', 'C'),                                                                             // cancelada
      oc('8800011', 8, 'NORTE', 'C'), vale('0008811', '8800011', 8, 'C'), entrada('0009911', '0008811', 8, 'C'),  // cancelada con todo
      oc('8800012', 8, 'NORTE', 'F'), vale('0008812', '8800012', 6), entrada('0009912', '0008812', 6, 'C'),       // ⛔ su entrada se canceló
      oc('8800013', 7, 'EN PARTES', 'F'), vale('0008813', '8800013', 5), vale('0008814', '8800013', 4),
      entrada('0009913', '0008813', 5), entrada('0009914', '0008814', 4), entrada('0009915', '0008814', 4, 'C'),   // llegó en dos partes, con una entrada cancelada y rehecha
      oc('8800018', 7, 'EN PARTES', 'F'), vale('0008818', '8800018', 5), vale('0008819', '8800018', 4), entrada('0009918', '0008818', 5), entrada('0009919', '0008819', 4), // en dos partes
      oc('8800014', 1, 'RECIEN', 'N'), vale('0008815', '8800014', 0),                                             // la Suite escribió y Kepler no la regresa
      oc('8800015', 121, 'MUY VIEJA'),                                                                            // fuera de los 120 días
      oc('8800016', 11, 'A MANO', 'F'), vale('0008816', '8800016', 10), entrada('0009916', '0008816', 10),       // se cerró aquí y su entrada ya la había capturado una persona
      oc('8800017', 7, 'RECHAZADA'), vale('0008817', '8800017', 0),                                               // Kepler rechazó la entrada de la Suite
      oc('0009907', 3, 'PERFETTI'),                                                                               // ⛔ su folio es el de la entrada de OTRA compra
      doc(35, '8900001', 2, { c32: 'DE OTRA SUCURSAL' }, OTRA),
      // ── DR46: mercancía que ya entró con otra orden (el caso de la 0000922, en chico) ──
      ocDe('8800020', 12, 'P20', 'GLOBOS', 'F'), vale('0008820', '8800020', 11), entrada('0009920', '0008820', 11),   // la que sí entró
      ocDe('8800021', 80, 'P20', 'GLOBOS'),                                                                           // ⛔ se cerró aquí y ya había entrado con la 8800020
      ocDe('8800022', 3, 'P22', 'BOTANAS', 'F'), vale('0008822', '8800022', 1), entrada('0009922', '0008822', 1),     // entró ayer
      ocDe('8800023', 2, 'P22', 'BOTANAS'),                                                                           // se escaneó aquí por error: entró con la 8800022
      ocDe('8800024', 2, 'P22', 'BOTANAS'),                                                                           // por llegar, pide lo mismo
    ]);
    const linea = (c4: number, c6: string, c7: number, c8: string, c10: string, c9: number, c11 = 'CJA') =>
      ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6, c7, c8, c9, c10, c11, c29: 1, c32: hace(0) });
    await k('kepler_ods.kdm2').insert([
      linea(35, '8800001', 1, 'Q1', 'BOMBON SANDIA', 40), linea(35, '8800001', 2, 'Q2', 'CHOCOLATE 100% CACAO', 18),
      linea(35, '8800003', 1, 'Q1', 'BOMBON SANDIA', 40), linea(35, '8800003', 2, 'Q2', 'CHOCOLATE 100% CACAO', 18),
      linea(35, '8800007', 1, 'Q1', 'BOMBON SANDIA', 40), linea(35, '8800010', 1, 'Q2', 'CHOCOLATE 100% CACAO', 18),
      // ⛔ El vale en cajas y la entrada en piezas, como en la 08: manda la entrada.
      linea(37, '0008807', 1, 'Q1', 'BOMBON SANDIA', 3), linea(40, '0009907', 1, 'Q1', 'BOMBON SANDIA', 65, 'CJA'), linea(40, '0009907', 2, 'QX', 'SIN FICHA', 7, 'PZA'),
      linea(40, '0009918', 1, 'Q1', 'BOMBON SANDIA', 20), linea(40, '0009919', 1, 'Q1', 'BOMBON SANDIA', 60),
      linea(40, '0009913', 1, 'Q1', 'BOMBON SANDIA', 20), linea(40, '0009914', 1, 'Q1', 'BOMBON SANDIA', 60), linea(40, '0009915', 1, 'Q1', 'BOMBON SANDIA', 999),
      ...['Q1', 'Q2', 'Q3'].flatMap((q, i) => [linea(35, '8800020', i + 1, q, `GLOBO ${q}`, 100, 'PZA'), linea(40, '0009920', i + 1, q, `GLOBO ${q}`, 100, 'PZA')]),
      linea(35, '8800021', 1, 'Q1', 'GLOBO Q1', 100, 'PZA'), linea(35, '8800021', 2, 'Q4', 'GLOBO Q4', 50, 'PZA'),
      linea(35, '8800022', 1, 'Q2', 'BOTANA Q2', 36, 'PZA'), linea(40, '0009922', 1, 'Q2', 'BOTANA Q2', 36, 'PZA'),
      linea(35, '8800023', 1, 'Q3', 'BOTANA Q3', 10, 'PZA'), linea(35, '8800024', 1, 'Q2', 'BOTANA Q2', 36, 'PZA'),
    ]);
    const ficha = (c1: string, c2: string, uxc: number, c7: string) => ({ sucursal: SUC, c1, c2, c11: 'PZA', c7, c83: 'CJA', c84: uxc, c77: '10', c79: uxc * 10 });
    await k('kepler_ods.kdii').insert([ficha('Q1', 'BOMBON SANDIA', 20, '7501111111111'), ficha('Q2', 'CHOCOLATE 100% CACAO', 18, '7502222222222'), ficha('Q3', 'GLOBO Q3', 10, '7503333333333')]);
    const recibido = async (oc_folio: string, quien: string, sku = 'Q1', sueltas = 5) => (await k('commercial.receiving_scan_lines').insert({
      tenant_id: T, sucursal: SUC, oc_folio, sku, nombre: 'BOMBON SANDIA', unidad_base: 'PZA', fuera_de_oc: false, sueltas, conteo: 'tecleado',
      request_key: `44444444-4444-4444-8444-0000${oc_folio}${sku.slice(-1)}`, dia_recepcion: hace(0), created_by: quien,
    }).returning('id'))[0].id as string;
    for (const [q, n] of [['Q1', 100], ['Q2', 100], ['Q3', 100]] as const) await recibido('8800021', 'ana', q, n);
    await recibido('8800023', 'quien_recibe', 'Q2', 36);
    const rol = await k('identity.role_permissions').where({ tenant_id: T }).first('role_name');
    await k('identity.users').insert({ tenant_id: T, username: 'ana', nombre: 'ANA PEREZ', password_hash: 'x', role_name: rol.role_name, activo: true });
    await recibido('8800003', 'ana');
    // Se registró en la orden equivocada y se quitó: no la pone en «Recibiendo».
    await k('commercial.receiving_scan_lines').where({ id: await recibido('8800001', 'ana') }).update({ estado: 'anulada', anulada_at: new Date(), anulada_by: 'ana', anulada_motivo: 'orden equivocada' });
    await recibido('8800013', 'ana'); // se escaneó y nadie la cerró
    await recibido('8800017', 'ana');
    const linea8 = await recibido('8800008', 'beto');
    await k('commercial.receiving_boxes').insert([1, 2, 3].map((i) => ({
      tenant_id: T, sucursal: SUC, sku: 'Q1', nombre: 'BOMBON SANDIA', unidad: 'CJA', unidad_base: 'PZA', uxc: 20, consecutivo: i, numero: 4999999000 + i,
      caducidad: i < 3 ? '2030-04-30' : '2030-05-31', dia_recepcion: hace(0), oc_folio: '8800008', created_by: 'beto', scan_line_id: linea8, color_rollo: 'BLANCO',
      request_key: '55555555-5555-4555-8555-555555555555',
    })));
    // ⛔ Una caja de otra sucursal cuya compra lleva el mismo folio que una de ésta.
    await k('commercial.receiving_boxes').insert({
      tenant_id: T, sucursal: OTRA, sku: 'Q1', nombre: 'BOMBON SANDIA', unidad: 'CJA', unidad_base: 'PZA', uxc: 20, consecutivo: 1, numero: 4999999010, caducidad: null,
      dia_recepcion: hace(0), oc_folio: '8800001', created_by: 'otra', color_rollo: 'BLANCO', request_key: '66666666-6666-4666-8666-666666666666',
    });
    const cierre = (oc_folio: string, status: string, x = {}) => ({
      tenant_id: T, sucursal: SUC, oc_folio, received: JSON.stringify([{ sku: 'Q1', cantidad: 65 }]), status, closed_by: 'carla', closed_at: new Date(), attempts: 0, ...x,
    });
    await k('commercial.purchase_entry_kepler_writes').insert([
      cierre('8800006', 'pendiente'), cierre('8800021', 'pendiente'),
      cierre('8800008', 'escrito', { entry_folio: '0009908', entry_written_at: new Date(), voucher_folio: '0008808', voucher_series: 1, entry_captured_by: 'SUITE' }),
      cierre('8800016', 'escrito', { entry_folio: '0009916', entry_written_at: hace(9), voucher_folio: '0008816', voucher_series: 1, entry_captured_by: 'LUPITA' }),
      cierre('8800017', 'rechazado', { voucher_folio: '0008817', voucher_series: 1 }),
      cierre('8800014', 'escrito', { entry_folio: '0009999', entry_written_at: new Date(), voucher_folio: '0008815', voucher_series: 1, entry_captured_by: 'SUITE' }),
    ]);
    control = new RecepcionPorOcControlService({ run: comoApp } as never, ctx as never, scope as never);
  }, 200_000);
  afterAll(async () => { await base?.destruir(); }, 60_000);

  const una = async (folio: string, que: Parameters<RecepcionPorOcControlService['ordenes']>[1] = {}) => (await control.ordenes(SUC, que)).ocs.find((o) => o.folio === folio)!;

  it('⭐ al entrar: primero lo detenido, luego lo que se recibe (lo mío antes) y al final lo que falta por llegar', async () => {
    const r = await control.ordenes(SUC);
    expect(r.ocs.map((o) => [o.folio, o.estado, o.motivo])).toEqual([
      ['8800017', 'detenida', 'a_mano'], ['8800012', 'detenida', 'entrada_cancelada'], ['8800005', 'detenida', 'vale_sin_entrada'], ['8800006', 'detenida', 'sin_vale'], ['8800021', 'detenida', 'entro_con_otra'],
      ['8800023', 'recibiendo', 'cambiar_de_orden'], ['8800013', 'recibiendo', 'falta_escanear'], ['8800003', 'recibiendo', null], ['8800004', 'recibiendo', 'con_vale'],
      ['8800024', 'por_llegar', null], ['8800001', 'por_llegar', null], ['0009907', 'por_llegar', null], ['8800002', 'por_llegar', null],
    ]);
    const de = (folio: string) => r.ocs.find((o) => o.folio === folio)!;
    expect(de('8800001')).toMatchObject({ proveedor_nombre: 'DULCES DEL NORTE', productos: 2, recibidos: 0, dias: 2, vale: null, entrada: null, coincide: null, avance: null, le_toca: null });
    expect(de('8800003')).toMatchObject({ productos: 2, recibidos: 1 });
    expect(de('8800003').ultimo).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.has_more).toBe(false);
  });

  it('⭐ de lo que está a medias: cuánto va, contando sólo los productos completos, y a quién le toca', async () => {
    // Pidió 40 cajas de 20 y van 5 piezas: un producto empezado, ninguno completo.
    expect(await una('8800003')).toMatchObject({ avance: { completos: 0, productos: 2, escaneados: 1, de_mas: 0 }, le_toca: { a: 'persona', nombre: 'Ana P.' } });
    expect((await una('8800003')).desde).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    // Ya entró a Kepler con 80 piezas: contra eso se cuenta.
    expect(await una('8800013')).toMatchObject({ avance: { completos: 0, productos: 1, escaneados: 1 }, entradas: 2 });
    expect((await una('8800004')).le_toca).toEqual({ a: 'recepcion', nombre: null });
    expect((await una('8800006')).le_toca).toEqual({ a: 'compras', nombre: null });
    expect((await una('8800017')).le_toca).toEqual({ a: 'recepcion', nombre: null });
  });

  it('⛔ lo cerrado aquí que ya había entrado con otra orden se detiene, y dice con cuál; Compras lo decide', async () => {
    const o = await una('8800021');
    expect(o).toMatchObject({ motivo: 'entro_con_otra', con: ['8800020'], le_toca: { a: 'compras' }, avisada: false });
    // Contestado que llegó aparte, ya no se señala: sigue su camino, que es esperar el vale.
    const k = base.knex;
    await k('commercial.receiving_order_events').insert({ tenant_id: T, sucursal: SUC, oc_folio: '8800021', kind: 'separate_goods', detail: '{}', request_key: 'prueba-aparte', created_by: 'compras' });
    expect(await una('8800021')).toMatchObject({ motivo: 'sin_vale', con: [] });
    await k('commercial.receiving_order_events').where({ request_key: 'prueba-aparte' }).del();
  });

  it('⭐ lo escaneado en la orden equivocada: dice a cuál pasarlo, y le toca a quien lo escaneó', async () => {
    expect(await una('8800023')).toMatchObject({ motivo: 'cambiar_de_orden', con: ['8800022'], le_toca: { a: 'tu', nombre: null } });
  });

  it('⭐ una por llegar cuyo proveedor ya trajo eso con otra orden lo dice en la lista', async () => {
    expect((await una('8800024')).pista).toMatch(/8800022/);
    expect((await una('8800001')).pista).toBeNull();
  });

  it('⭐ lo último que cerró hoy quien entra; lo de otra persona y lo de ayer no', async () => {
    expect((await control.ordenes(SUC)).ultima_cerrada).toBeNull();
    const w = base.knex('commercial.purchase_entry_kepler_writes').where({ tenant_id: T, sucursal: SUC, oc_folio: '8800016' });
    await w.clone().update({ closed_by: 'quien_recibe', closed_at: new Date(Date.now() - 86_400_000) });
    expect((await control.ordenes(SUC)).ultima_cerrada).toBeNull();
    const ahora = new Date();
    await w.clone().update({ closed_at: ahora });
    expect((await control.ordenes(SUC)).ultima_cerrada).toEqual({ folio: '8800016', proveedor_nombre: 'A MANO', at: ahora.toISOString() });
    await w.clone().update({ closed_by: 'carla' });
  });

  it('⭐ la cuenta de cada estado es la de su lista, y ninguna orden cae en dos', async () => {
    const { cuenta } = await control.ordenes(SUC);
    expect(cuenta).toEqual({ por_llegar: 4, recibiendo: 4, detenida: 5, completada: 7, cancelada: 2 });
    const vistas: string[] = [];
    for (const [estado, n] of Object.entries(cuenta!) as Array<[EstadoDeLaOrden, number]>) {
      const f = await folios({ estado });
      expect([estado, f.length]).toEqual([estado, n]);
      vistas.push(...f);
    }
    expect(new Set(vistas).size).toBe(vistas.length);
    expect(vistas).not.toContain('8800009'); // completada hace más de 30 días
    expect(vistas).not.toContain('8800015');
  });

  it('⛔ la que tiene su entrada cancelada sale detenida, no completada', async () => {
    const r = await control.ordenes(SUC, { estado: 'detenida' });
    expect(Object.fromEntries(r.ocs.map((o) => [o.folio, o.motivo]))).toEqual({ 8800012: 'entrada_cancelada', 8800005: 'vale_sin_entrada', 8800006: 'sin_vale', 8800017: 'a_mano', 8800021: 'entro_con_otra' });
    expect(r.ocs.find((o) => o.folio === '8800005')?.vale?.folio).toBe('0008805');
  });

  it('⭐ completadas: la última que entró, primero, con su orden de entrada y si la escribió la Suite', async () => {
    const r = await control.ordenes(SUC, { estado: 'completada' });
    expect(r.ocs.map((o) => [o.folio, o.entrada?.folio, o.entrada?.de_la_suite])).toEqual([
      ['8800014', '0009999', true], ['8800022', '0009922', false], ['8800008', '0009908', true], ['8800007', '0009907', false], ['8800018', '0009919', false],
      ['8800016', '0009916', false], // ⛔ se cerró aquí, pero la capturó una persona
      ['8800020', '0009920', false],
    ]);
    // Cuántos ENTRARON, no cuántos se pidieron: la 8800007 pidió uno y entraron dos.
    const n = Object.fromEntries(r.ocs.map((o) => [o.folio, o.productos]));
    expect(n).toMatchObject({ 8800007: 2, 8800018: 1, 8800014: 1 });
    for (const folio of ['8800007', '8800018', '8800014']) expect((await control.entrada(folio, SUC)).productos.length).toBe(n[folio]);
    // ⛔ Escaneada y sin cerrar no está completada, aunque Kepler ya tenga su entrada.
    expect(r.ocs.map((o) => o.folio)).not.toContain('8800013');
  });

  it('⭐ de lo completado, contra lo pedido: cuánto llegó de menos y de más, y la lista de las distintas', async () => {
    const r = await control.ordenes(SUC, { estado: 'completada' });
    const de = Object.fromEntries(r.ocs.map((o) => [o.folio, o.contra_lo_pedido]));
    expect(de['8800020']).toEqual({ llegaron: 3, pedidos: 3, de_menos: 0, de_mas: 0, sin_comparar: 0 });
    expect(de['8800007']).toMatchObject({ llegaron: 0, pedidos: 1, de_menos: 1, de_mas: 1 }); // pidió 40 cajas de 20 y entraron 65 piezas, y un producto que no pidió
    expect(de['8800008']).toBeNull(); // en Kepler no dice qué pide
    expect(await folios({ estado: 'completada', distintas: true })).toEqual(['8800007']);
    const d = await control.entrada('8800007', SUC);
    expect(d.de_menos).toMatchObject([{ sku: 'Q1', pedido: 800, llego: 65, pedido_en: { cajas: 40, sueltas: 0 }, llego_en: { cajas: 3, sueltas: 5 } }]);
    expect(d.de_mas).toMatchObject([{ sku: 'QX', nombre: 'SIN FICHA', pedido: 0, llego: 7, pedido_en: null }]);
  });

  it('⭐ de una cancelada: qué otras órdenes de ese proveedor hay, por si el camión ya está enfrente', async () => {
    await base.knex('kepler_ods.kdm1').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 35, c5: 1, c6: '8800025', c9: hace(4), c43: 'C', c10: 'P22', c32: 'BOTANAS', c68: '2026-12-30', c69: '14:00' });
    const d = await control.entrada('8800025', SUC);
    expect(d).toMatchObject({ estado: 'cancelada', cancelada_at: '2026-12-30 14:00', productos: [] });
    expect(d.otras_del_proveedor!.map((o) => [o.folio, o.estado, o.productos])).toEqual([['8800023', 'recibiendo', 1], ['8800024', 'por_llegar', 1]]);
    await base.knex('kepler_ods.kdm1').where({ sucursal: SUC, c6: '8800025' }).del();
  });

  it('⭐ se encuentra en cualquier estado por lo que se tiene en la mano, y dice qué coincidió', async () => {
    const busca = async (q: string) => Object.fromEntries((await control.ordenes(SUC, { q })).ocs.map((o) => [o.folio, o.coincide?.texto ?? null]));
    expect(await busca('8800009')).toEqual({ 8800009: 'Orden de compra 8800009' }); // aunque pasó de 30 días
    expect(await busca('0009907')).toEqual({ '0009907': 'Orden de compra 0009907', 8800007: 'Orden de entrada 0009907' }); // ⛔ dos compras
    expect((await control.ordenes(SUC, { q: '0009907' })).ocs.map((o) => o.coincide?.folio)).toEqual(['0009907', '0009907']);
    expect(await busca('san sebastian')).toEqual({ 8800003: null });              // sin acento
    expect(await busca('9908')).toEqual({ 8800008: 'Orden de entrada 0009908' });
    expect(await busca('8805')).toEqual({ 8800005: 'Vale 0008805' });
    expect(await busca('bombon')).toEqual({ 8800001: 'Trae BOMBON SANDIA', 8800003: 'Trae BOMBON SANDIA', 8800007: 'Trae BOMBON SANDIA' });
    expect(await busca('7502222222222')).toEqual({
      8800001: 'Trae CHOCOLATE 100% CACAO', 8800003: 'Trae CHOCOLATE 100% CACAO', 8800010: 'Trae CHOCOLATE 100% CACAO',
      8800020: 'Trae GLOBO Q2', 8800022: 'Trae BOTANA Q2', 8800024: 'Trae BOTANA Q2',
    });
    expect(await busca('4999999002')).toEqual({ 8800008: 'Caja 4999999002: BOMBON SANDIA, caduca abr 2030' });
    expect(await busca('4999999999')).toEqual({});
    expect(await busca('100%')).toEqual({ 8800001: 'Trae CHOCOLATE 100% CACAO', 8800003: 'Trae CHOCOLATE 100% CACAO', 8800010: 'Trae CHOCOLATE 100% CACAO' });
    expect(await busca('0%1')).toEqual({});                                       // el % se busca, no es comodín
    expect((await control.ordenes(SUC, { q: '4999999002' })).ocs[0].coincide?.con).toBe('caja');
    expect(await busca('4999999010')).toEqual({});                                // la caja de otra sucursal, tampoco
    expect(await busca('8900001')).toEqual({});                                   // la de otra sucursal no sale
  });

  it('⭐ el detalle: qué entró en cajas de la ficha, con su caducidad y quién recibió', async () => {
    const d = await control.entrada('8800007', SUC);
    expect(d).toMatchObject({ estado: 'completada', vales: [{ folio: '0008807' }], entradas: [{ folio: '0009907', de_la_suite: false }], recibio: [], cerrada: null });
    expect(d.productos).toEqual([
      { sku: 'Q1', nombre: 'BOMBON SANDIA', base: 65, unidad_base: 'PZA', cantidad: { cajas: 3, sueltas: 5, kilos: null, base: 65 }, caducidades: [] },
      { sku: 'QX', nombre: 'SIN FICHA', base: 7, unidad_base: null, cantidad: null, caducidades: [] },
    ]);
    // En dos partes: la suma de sus dos entradas.
    const p = await control.entrada('8800018', SUC);
    expect(p.entradas.map((e) => e.folio)).toEqual(['0009918', '0009919']);
    expect(p.productos).toMatchObject([{ sku: 'Q1', base: 80, cantidad: { cajas: 4, sueltas: 0 } }]);
  });

  it('recién escrita por la Suite, el detalle sale de lo que se cerró; cancelada, dice qué se pidió y no que entró', async () => {
    const d = await control.entrada('8800014', SUC);
    expect(d).toMatchObject({ estado: 'completada', entradas: [{ folio: '0009999', de_la_suite: true }], cerrada: { por: 'carla' }, productos: [{ sku: 'Q1', nombre: 'BOMBON SANDIA', base: 65 }] });
    const c = await control.entrada('8800010', SUC);
    expect(c).toMatchObject({ estado: 'cancelada', entradas: [], productos: [{ sku: 'Q2', base: null, cantidad: null }] });
    const s = await control.entrada('8800008', SUC);
    expect(s.recibio).toEqual(['beto']);
  });

  it('⭐ un documento de la compra se busca por su cadena: el mismo folio existe en otras, y ése no se enseña', async () => {
    const d = (clase: string, folio: string, oc = '8800007') => control.documento(oc, SUC, clase, folio);
    expect(await d('entrada', '0009907')).toMatchObject({
      clase: 'entrada', folio: '0009907', renglones: [{ sku: 'Q1', base: 65, cantidad: { cajas: 3, sueltas: 5 }, como_dice: '65 CJA' }, { sku: 'QX', nombre: 'SIN FICHA', base: 7, unidad_base: null, cantidad: null }],
    });
    // Del vale se enseña lo que dice: en unas sucursales va en cajas y en otras en piezas, así que no se convierte.
    expect((await d('vale', '0008807')).renglones).toMatchObject([{ sku: 'Q1', base: null, cantidad: null, como_dice: '3 CJA' }]);
    expect((await d('compra', '8800007')).renglones).toMatchObject([{ sku: 'Q1', como_dice: '40 CJA' }]);
    await expect(d('entrada', '0009907', '8800008')).rejects.toThrow(NotFoundException);   // es de otra compra
    await expect(d('compra', '0009907')).rejects.toThrow(NotFoundException);               // una compra con el folio de esa entrada, pero no es ésta
    await expect(d('entrada', '0009915', '8800013')).rejects.toThrow(NotFoundException);   // cancelada
    await expect(d('factura', '0009907')).rejects.toThrow(BadRequestException);
    await expect(control.documento('8900001', OTRA, 'compra', '8900001')).rejects.toThrow(ForbiddenException);
  });

  it('⭐ Compras abre la entrada y el documento con su alcance; quien recibe, con el de su almacén', async () => {
    areas.length = 0;
    await control.entrada('8800007', SUC, { decide: true });
    await control.documento('8800007', SUC, 'vale', '0008807', { decide: true });
    await control.entrada('8800007', SUC, { decide: false });
    await control.documento('8800007', SUC, 'vale', '0008807');
    expect(areas).toEqual([undefined, undefined, 'almacen', 'almacen']);
  });

  it('⛔ otra sucursal, un estado que no existe y un folio que no está', async () => {
    await expect(control.ordenes(OTRA)).rejects.toThrow(ForbiddenException);
    await expect(control.entrada('8900001', OTRA)).rejects.toThrow(ForbiddenException);
    await expect(control.ordenes(SUC, { estado: 'abierta' })).rejects.toThrow(BadRequestException);
    await expect(control.entrada('8800015', SUC)).rejects.toThrow(NotFoundException);
  });

  it('⭐ los códigos que baja el equipo dicen lo mismo que leerlos con señal, y uno de dos productos no se adivina', async () => {
    const tenant = { run: comoApp } as never;
    const servicio = new RecepcionPorOcService(tenant, ctx as never, scope as never, new ReceivingBoxesService(tenant, ctx as never, scope as never));
    await base.knex('commercial.receiving_barcode_links').insert({ tenant_id: T, sucursal: SUC, barcode: '7509999999999', sku: 'Q1', oc_folio: '8800001', ligado_by: 'ana', updated_by: 'ana' });
    const { lecturas } = await servicio.lecturas('8800001', SUC);
    const codigos = lecturas.flatMap((l) => l.codigos);
    expect([...codigos].sort()).toEqual(['7501111111111', '7502222222222', '7509999999999', 'CQ1', 'CQ2']);
    for (const l of lecturas) for (const c of l.codigos) expect(await servicio.leer('8800001', SUC, c), c).toEqual(l.producto);
    // Con vale, cada uno trae lo que falta; el que sólo viene en el vale también se reconoce.
    const conVale = await servicio.lecturas('8800007', SUC);
    expect(conVale.lecturas.find((l) => l.producto.sku === 'Q1')!.producto.vale).toEqual((await servicio.producto('8800007', SUC, 'Q1') as { vale: unknown }).vale);
    await base.knex('kepler_ods.kdii').where({ sucursal: SUC, c1: 'Q2' }).update({ c85: '7501111111111' });
    expect((await servicio.lecturas('8800001', SUC)).lecturas.flatMap((l) => l.codigos)).not.toContain('7501111111111');
    await base.knex('kepler_ods.kdii').where({ sucursal: SUC, c1: 'Q2' }).update({ c85: null });
    await expect(servicio.lecturas('8800001', OTRA)).rejects.toThrow(ForbiddenException);
  });

  it('⭐ por páginas: la segunda sigue donde quedó la primera', async () => {
    const k = base.knex;
    await k('kepler_ods.kdm1').insert(Array.from({ length: MAX_ORDENES }, (_, i) => ({
      sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 35, c5: 1, c6: `87${String(i).padStart(5, '0')}`, c9: hace(3), c43: 'N', c16: 1, c32: 'MUCHAS',
    })));
    const una = await control.ordenes(SUC, { estado: 'por_llegar' });
    const dos = await control.ordenes(SUC, { estado: 'por_llegar', desde: String(MAX_ORDENES) });
    expect([una.ocs.length, una.has_more, dos.ocs.length, dos.has_more]).toEqual([MAX_ORDENES, true, 4, false]);
    expect(new Set([...una.ocs, ...dos.ocs].map((o) => o.folio)).size).toBe(MAX_ORDENES + 4);
    expect(una.cuenta!.por_llegar).toBe(MAX_ORDENES + 4);
  });
});
