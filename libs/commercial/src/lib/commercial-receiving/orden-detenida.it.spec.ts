/**
 * `[PQ.112.23]` Los actos de una orden que no avanza (DR46) contra Postgres REAL, con el rol de la app y la RLS forzada: contestar
 * si es la misma mercancía, cerrar con faltantes, avisar a Compras y que la pasada no escriba dos veces lo mismo. El testigo es
 * lo sembrado: el caso de Padre Hidalgo (22 productos cerrados que ya habían entrado con otras dos órdenes), en chico.
 */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { crearBaseDesechable, type BaseDesechable } from '../commercial-inventory/trece-mas-trece/base-desechable.arnes-it';
import { EsperanAComprasService } from './esperan-a-compras.service';
import { OrdenDetenidaService, type QuienContesta } from './orden-detenida.service';
import { OrdenEntradaKeplerService } from './orden-entrada-kepler.service';
import { RecepcionPorOcCierreService } from './recepcion-por-oc.cierre.service';
import { RecepcionPorOcControlService } from './recepcion-por-oc.control.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('los actos de una orden detenida no se ejercen', '[PQ.112.23]').medir ? describe : describe.skip;
const T = '00000000-0000-0000-0000-00000000d01c';
const SUC = '88';
const RECIBE: QuienContesta = { recibe: true, supervisa: false, decide: false };
const JEFE: QuienContesta = { recibe: true, supervisa: true, decide: false };
const COMPRAS: QuienContesta = { recibe: false, supervisa: false, decide: true };
const hace = (dias: number): Date => { const d = new Date(); d.setDate(d.getDate() - dias); return d; };

suite('[PQ.112.23] Los actos de una orden que no avanza (rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let quien = 'ana';
  let avisos: Array<{ titulo: string; mensaje: string; ocFolio: string | null }> = [];
  let escribio: string[] = [];
  let pasadas = 0;

  const comoApp = <R>(fn: (trx: Knex.Transaction) => Promise<R>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const tk = { run: <R>(a: string | ((t: Knex.Transaction) => Promise<R>), b?: (t: Knex.Transaction) => Promise<R>) => comoApp(typeof a === 'string' ? b! : a) } as never;
  const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null, username: quien }) } as never;
  const alcance = async (_d: string, v: string): Promise<void> => { if (v !== SUC) throw new ForbiddenException('fuera de tu alcance'); };
  const scope = { assertCanRead: alcance, assertCanWrite: alcance } as never;
  const aviso = { avisar: async () => 1, avisarCaso: async (_t: string, c: never) => { avisos.push(c); return 1; } } as never;
  const kepler = {
    escribir: async (_s: string, oc: string) => {
      escribio.push(oc);
      return { tipo: 'vale', vale: { serie: 1, folio: '0007704', estado: 'N' }, res: { ok: true, folio: '0006604', yaExistia: false, capturo: 'SUITE', existencia: [] } };
    },
  } as never;

  const esperan = new EsperanAComprasService(tk, ctx, aviso);
  const pasada = new OrdenEntradaKeplerService(tk, kepler, aviso, esperan);
  const detenida = new OrdenDetenidaService(tk, ctx, scope, { pasada: async () => { pasadas++; } } as never, aviso);
  const cierre = new RecepcionPorOcCierreService(tk, ctx, scope, undefined, aviso);
  const control = new RecepcionPorOcControlService(tk, ctx, scope);

  const k = () => base.knex;
  const una = async (folio: string) => (await control.ordenes(SUC, { q: folio })).ocs.find((o) => o.folio === folio)!;
  const vigentes = async (oc: string) => Object.fromEntries((await k()('commercial.receiving_scan_lines').where({ sucursal: SUC, oc_folio: oc, estado: 'vigente' }).orderBy('sku').select('sku', 'fuera_de_oc')).map((l) => [l.sku, l.fuera_de_oc]));
  const eventos = async (oc: string | null) => (await k()('commercial.receiving_order_events').where({ sucursal: SUC, oc_folio: oc }).orderBy('created_at').select('kind', 'created_by', 'detail'));
  const llave = (n: number): string => `abcdef00-0000-4000-8000-${String(n).padStart(12, '0')}`;

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'detenida');
    if (await k()('kepler_ods.kdm1').where({ sucursal: SUC }).first()) throw new Error(`La sucursal ${SUC} ya tiene datos.`);
    const doc = (c4: number, c6: string, dias: number, x: Record<string, unknown> = {}) =>
      ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6, c9: hace(dias), c43: 'N', c16: 100, c32: null, c37: null, c38: null, c39: null, ...x });
    const oc = (c6: string, dias: number, prov: string, c43 = 'N') => doc(35, c6, dias, { c10: prov, c32: `PROVEEDOR ${prov}`, c43 });
    const vale = (c6: string, deOc: string, dias: number) => doc(37, c6, dias, { c37: 35, c38: 1, c39: deOc });
    const entrada = (c6: string, deVale: string, dias: number, c43 = 'F') => doc(40, c6, dias, { c37: 37, c38: 1, c39: deVale, c43 });
    await k()('kepler_ods.kdm1').insert([
      oc('7700001', 12, 'P1', 'F'), vale('0007701', '7700001', 11), entrada('0006601', '0007701', 11),  // con la que entró
      oc('7700011', 12, 'P1', 'F'), vale('0007711', '7700011', 11), entrada('0006611', '0007711', 11),  // y ésta, que trae el A6
      oc('7700002', 80, 'P1'),                                                                            // ⛔ cerrada aquí: es la misma mercancía
      oc('7700003', 12, 'P3', 'F'), vale('0007703', '7700003', 11), entrada('0006603', '0007703', 11),
      oc('7700004', 80, 'P3'), vale('0007704', '7700004', 0),                                             // ⛔ igual, y ya con su vale: la pasada la escribiría
      oc('7700005', 3, 'P5', 'F'), vale('0007705', '7700005', 1), entrada('0006605', '0007705', 1),
      oc('7700006', 2, 'P5'),                                                                             // escaneada con el folio equivocado
      oc('7700007', 5, 'P7'),                                                                             // a medias, sin vale
      oc('7700008', 5, 'P8'), vale('0007708', '7700008', 0),                                              // a medias, con vale
      oc('7700009', 5, 'P9', 'F'), vale('0007709', '7700009', 4), entrada('0006609', '0007709', 4, 'C'),  // se canceló su entrada
    ]);
    const linea = (c4: number, c6: string, c7: number, c8: string, c9: number) =>
      ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6, c7, c8, c9, c10: `PRODUCTO ${c8}`, c11: 'PZA', c29: 1, c32: hace(0) });
    const cinco = ['A1', 'A2', 'A3', 'A4', 'A5'];
    await k()('kepler_ods.kdm2').insert([
      ...cinco.slice(0, 4).map((s, i) => linea(35, '7700001', i + 1, s, 100)), ...cinco.map((s, i) => linea(40, '0006601', i + 1, s, 100)),   // la 7700001 no pide A5
      linea(35, '7700011', 1, 'A6', 40), linea(40, '0006611', 1, 'A6', 40), linea(35, '7700002', 1, 'A2', 100), linea(35, '7700002', 2, 'A9', 30),
      ...cinco.slice(0, 3).flatMap((s, i) => [linea(35, '7700003', i + 1, s, 50), linea(40, '0006603', i + 1, s, 50), linea(35, '7700004', i + 1, s, 50), linea(37, '0007704', i + 1, s, 50)]),
      linea(35, '7700005', 1, 'A1', 36), linea(40, '0006605', 1, 'A1', 36), linea(35, '7700006', 1, 'A4', 10),
      linea(35, '7700007', 1, 'A1', 200), linea(35, '7700007', 2, 'A2', 100),
      linea(35, '7700008', 1, 'A1', 200), linea(35, '7700008', 2, 'A2', 100), linea(37, '0007708', 1, 'A1', 200), linea(37, '0007708', 2, 'A2', 100),
      linea(35, '7700009', 1, 'A1', 200),
    ]);
    await k()('kepler_ods.kdii').insert([...cinco, 'A6', 'A9'].map((c1, i) => ({ sucursal: SUC, c1, c2: `PRODUCTO ${c1}`, c11: 'PZA', c7: `750100000000${i}`, c83: 'CJA', c84: 20, c77: '10', c79: 200 })));
    let n = 0;
    const escanea = async (oc_folio: string, sku: string, sueltas: number, cajas = 0, created_by = 'ana', fuera_de_oc = false): Promise<void> => {
      const comun = { tenant_id: T, sucursal: SUC, sku, nombre: `PRODUCTO ${sku}`, unidad_base: 'PZA', oc_folio, dia_recepcion: hace(0), created_by, request_key: `44444444-4444-4444-8444-${String(++n).padStart(12, '0')}` };
      const [{ id }] = await k()('commercial.receiving_scan_lines').insert({ ...comun, fuera_de_oc, sueltas, conteo: 'tecleado' }).returning('id');
      if (cajas) await k()('commercial.receiving_boxes').insert(Array.from({ length: cajas }, (_, i) => ({ ...comun, unidad: 'CJA', uxc: 20, consecutivo: i + 1, numero: 4990000000 + n * 100 + i, caducidad: '2030-04-30', scan_line_id: id, color_rollo: 'BLANCO' })));
    };
    await escanea('7700001', 'A1', 100, 0, 'beto');       // también está escaneado en la orden buena
    await escanea('7700002', 'A1', 80, 1);                // el mismo: se quita de aquí
    await escanea('7700001', 'A6', 0, 2, 'beto', true);   // ⛔ escaneado en una y entró con la otra
    await escanea('7700002', 'A6', 40, 0, 'ana', true);
    await escanea('7700002', 'A2', 60, 2);
    await escanea('7700002', 'A3', 100, 0, 'ana', true);
    await escanea('7700002', 'A4', 100, 0, 'ana', true);
    await escanea('7700002', 'A5', 70, 0, 'ana', true);   // en Kepler son 100: hay que contarlo
    for (const s of cinco.slice(0, 3)) await escanea('7700004', s, 50);
    await escanea('7700006', 'A1', 36, 0, 'ana', true);
    await escanea('7700007', 'A1', 0, 4);
    await escanea('7700008', 'A1', 0, 4);
    const cerrada = (oc_folio: string, skus: string[], base: number, x = {}) => ({
      tenant_id: T, sucursal: SUC, oc_folio, received: JSON.stringify(skus.map((sku) => ({ sku, cantidad: base }))), status: 'pendiente', closed_by: 'carla', closed_at: hace(1), attempts: 0, ...x,
    });
    await k()('commercial.purchase_entry_kepler_writes').insert([cerrada('7700002', [...cinco, 'A6'], 100), cerrada('7700004', cinco.slice(0, 3), 50)]);
    await k()('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: SUC, tipo: 'orden_entrada', encendida: true, tope_dia: null, reinicia_acumulados: true })
      .onConflict(['tenant_id', 'sucursal', 'tipo']).merge(['encendida', 'tope_dia', 'reinicia_acumulados']);
    if (!(await k()('commercial.warehouses').where({ tenant_id: T, code: SUC }).first())) await k()('commercial.warehouses').insert({ tenant_id: T, code: SUC, name: 'Prueba 88' });
  }, 200_000);
  afterAll(async () => { await base?.destruir(); }, 60_000);
  beforeEach(() => { quien = 'ana'; avisos = []; escribio = []; });

  it('⛔ la pasada no escribe en Kepler lo que ya había entrado con otra orden, y avisa a Compras una sola vez', async () => {
    const r = await pasada.pasada(T);
    expect(escribio).toEqual([]);
    expect([...r.detenidas].sort()).toEqual([`${SUC} OC 7700002: parece haber entrado ya con las OC 7700001 y 7700011; espera a Compras`, `${SUC} OC 7700004: parece haber entrado ya con la OC 7700003; espera a Compras`]);
    expect(await k()('commercial.purchase_entry_kepler_writes').where({ sucursal: SUC }).pluck('attempts')).toEqual([0, 0]);
    expect(avisos.map((a) => a.ocFolio).sort()).toEqual(['7700002', '7700004', '7700009']);
    expect(avisos.find((a) => a.ocFolio === '7700002')!.mensaje).toBe('PROVEEDOR P1, OC 7700002. Lo que se recibió parece haber entrado ya con las OC 7700001 y 7700011. Di si es la misma mercancía.');
    avisos = [];
    await pasada.pasada(T);
    expect(avisos).toEqual([]);
    expect(await una('7700002')).toMatchObject({ estado: 'detenida', motivo: 'entro_con_otra', avisada: true });
  });

  it('⭐ lo que espera a Compras: las que no avanzan, con quién y qué', async () => {
    const { casos } = await esperan.casos();
    expect(casos.map((c) => [c.oc_folio, c.clase, c.motivo]).sort()).toEqual([['7700002', 'entro_con_otra', 'entro_con_otra'], ['7700004', 'entro_con_otra', 'entro_con_otra'], ['7700009', 'detenida', 'entrada_cancelada']]);
    expect(casos.find((c) => c.oc_folio === '7700009')).toMatchObject({ sucursal: SUC, proveedor_nombre: 'PROVEEDOR P9', aviso_de: null, texto: 'Se canceló su orden de entrada en Kepler. Falta capturarla otra vez, o cancelar la compra.' });
    expect(await esperan.cuantos()).toBe(3);
  });

  it('⭐ el detalle: con cuál entró, qué cantidad no coincide, qué está dos veces y qué pide la orden que nadie escaneó', async () => {
    const d = await detenida.detalle('7700002', SUC, COMPRAS);
    expect(d).toMatchObject({
      estado: 'detenida', motivo: 'entro_con_otra', le_toca: { a: 'compras' }, avisada: true, puede_contestar: true,
      con: [{ oc: '7700001', entrada: '0006601', productos: 5 }, { oc: '7700011', entrada: '0006611', productos: 1 }], pide: { total: 2, escaneados: 1, faltan: [{ sku: 'A9', nombre: 'PRODUCTO A9' }] },
    });
    expect(d.ya_entraron.map((p) => [p.sku, p.escaneado!.base, p.en_kepler, p.oc, p.repetido_en, p.fuera_de_oc])).toEqual([
      ['A5', 70, 100, '7700001', null, true], ['A1', 100, 100, '7700001', '7700001', false], ['A6', 40, 40, '7700011', '7700001', true],
      ['A2', 100, 100, '7700001', null, false], ['A3', 100, 100, '7700001', null, true], ['A4', 100, 100, '7700001', null, true],
    ]);
    expect(d.ya_entraron.find((p) => p.sku === 'A2')!.escaneado).toEqual({ base: 100, cajas: 2, por_caja: 20, sueltas: 60 });
    expect((await detenida.detalle('7700002', SUC, JEFE)).puede_contestar).toBe(false);
    await expect(detenida.detalle('7700002', '89', COMPRAS)).rejects.toThrow(ForbiddenException);
  });

  it('⛔ una recepción cerrada no la contesta quien recibe, ni el jefe: sólo Compras', async () => {
    for (const p of [RECIBE, JEFE]) await expect(detenida.mercancia('7700002', { sucursal: SUC, respuesta: 'misma', request_key: llave(1) }, p)).rejects.toThrow(ForbiddenException);
    expect(await una('7700002')).toMatchObject({ motivo: 'entro_con_otra' });
  });

  it('⛔ si la Suite la está escribiendo en Kepler, no se anula nada', async () => {
    const t = () => k()('commercial.purchase_entry_kepler_writes').where({ sucursal: SUC, oc_folio: '7700002' });
    await t().update({ status: 'escribiendo' });
    await expect(detenida.mercancia('7700002', { sucursal: SUC, respuesta: 'misma', request_key: llave(2) }, COMPRAS)).rejects.toThrow(ConflictException);
    await t().update({ status: 'pendiente' });
    expect(Object.keys(await vigentes('7700002'))).toHaveLength(6);
  });

  it('⭐⭐ «Sí, es la misma»: pasa a la orden con la que entró, quita lo repetido, anula el cierre y la orden vuelve a Por llegar', async () => {
    const [{ id: cierreId }] = await k()('commercial.purchase_entry_kepler_writes').where({ sucursal: SUC, oc_folio: '7700002' }).select('id');
    const almacen = await k()('commercial.warehouses').where({ tenant_id: T, code: SUC }).first('id');
    await k()('commercial.receiving_claims').insert({ tenant_id: T, entry_write_id: cierreId, warehouse_id: almacen.id, folio: 'X', sku: 'A5', kind: 'faltante', expected_qty: 100, received_qty: 70, qty_claimed: 30, responsible_kind: 'supplier', status: 'open', dedup_key: 'prueba-a5' });
    quien = 'lupita_compras';
    const pide = { sucursal: SUC, respuesta: 'misma' as const, request_key: llave(3) };
    const r = await detenida.mercancia('7700002', pide, COMPRAS);
    expect(r).toEqual({ respuesta: 'misma', a: [{ oc: '7700001', productos: 4, por_contar: 1 }, { oc: '7700011', productos: 1, por_contar: 0 }], repetidos: 2 });
    expect(await vigentes('7700002')).toEqual({});
    expect(await vigentes('7700001')).toEqual({ A1: false, A2: false, A3: false, A4: false, A5: true }); // la 7700001 no pide A5, y el A6 ya no está aquí
    expect(await vigentes('7700011')).toEqual({ A6: false });
    const anulada = await k()('commercial.receiving_scan_lines').where({ sucursal: SUC, oc_folio: '7700002', estado: 'anulada' }).orderBy('sku').select('sku', 'anulada_by', 'anulada_motivo');
    expect(anulada).toEqual(['A1', 'A6'].map((sku) => ({ sku, anulada_by: 'lupita_compras', anulada_motivo: 'Repetido: ya está en la OC 7700001' })));
    // Sus cajas también, y cada una dice por qué.
    const cajas = await k()('commercial.receiving_boxes as b').join('commercial.receiving_box_events as e', 'e.box_id', 'b.id').where({ 'b.sucursal': SUC }).whereIn('e.evento', ['cambio_de_orden', 'anulada']).orderBy('b.sku').select('b.sku', 'b.oc_folio', 'b.estado', 'e.evento');
    expect(cajas).toEqual([{ sku: 'A1', oc_folio: '7700002', estado: 'anulada', evento: 'anulada' }, ...[1, 2].map(() => ({ sku: 'A2', oc_folio: '7700001', estado: 'vigente', evento: 'cambio_de_orden' })), ...[1, 2].map(() => ({ sku: 'A6', oc_folio: '7700011', estado: 'vigente', evento: 'cambio_de_orden' }))]);
    expect(await k()('commercial.purchase_entry_kepler_writes').where({ id: cierreId }).first('status', 'note')).toEqual({ status: 'anulado', note: 'Anulado: es la misma mercancía que entró con las OC 7700001 y 7700011. Lo dijo lupita_compras' });
    expect(await k()('commercial.receiving_claims').where({ dedup_key: 'prueba-a5' }).first('status', 'resolved_by_username')).toEqual({ status: 'discarded', resolved_by_username: 'lupita_compras' });
    expect(await una('7700002')).toMatchObject({ estado: 'por_llegar', motivo: null });
    expect(await una('7700001')).toMatchObject({ estado: 'recibiendo', motivo: 'falta_escanear', avance: { completos: 4, productos: 5 } });

    // Repetir el envío devuelve lo mismo; contestar otra vez, no.
    expect(await detenida.mercancia('7700002', pide, COMPRAS)).toEqual(r);
    await expect(detenida.mercancia('7700002', { ...pide, request_key: llave(4) }, COMPRAS)).rejects.toThrow(ConflictException);
    expect((await eventos('7700002')).map((e) => e.kind)).toEqual(['stopped', 'same_goods']);
    // Y la orden se puede volver a recibir y cerrar.
    expect((await cierre.vista('7700002', SUC)).cierre).toBeNull();
  });

  it('⭐ «No, llegó aparte»: ya no se señala, y la pasada la escribe', async () => {
    quien = 'lupita_compras';
    pasadas = 0;
    expect(await detenida.mercancia('7700004', { sucursal: SUC, respuesta: 'aparte', request_key: llave(5) }, COMPRAS)).toEqual({ respuesta: 'aparte', a: [], repetidos: 0 });
    expect(pasadas).toBe(1);
    expect(await una('7700004')).toMatchObject({ motivo: 'por_escribir' });
    await pasada.pasada(T);
    expect(escribio).toEqual(['7700004']);
  });

  it('⭐ lo escaneado con el folio equivocado: lo pasa quien lo escaneó, o su jefe; otra persona no', async () => {
    expect(await una('7700006')).toMatchObject({ motivo: 'cambiar_de_orden', con: ['7700005'], le_toca: { a: 'tu' } });
    quien = 'beto';
    expect((await detenida.detalle('7700006', SUC, RECIBE)).puede_contestar).toBe(false);
    expect((await detenida.detalle('7700006', SUC, JEFE)).puede_contestar).toBe(true);
    await expect(detenida.mercancia('7700006', { sucursal: SUC, respuesta: 'misma', request_key: llave(6) }, RECIBE)).rejects.toThrow(/otra persona/);
    quien = 'ana';
    expect(await detenida.mercancia('7700006', { sucursal: SUC, respuesta: 'misma', request_key: llave(6) }, RECIBE)).toEqual({ respuesta: 'misma', a: [{ oc: '7700005', productos: 1, por_contar: 0 }], repetidos: 0 });
    expect(await vigentes('7700005')).toEqual({ A1: false }); // en ésta sí venía
    expect((await eventos('7700006')).map((e) => e.kind)).toEqual(['moved']);
    expect(await una('7700005')).toMatchObject({ estado: 'recibiendo', motivo: 'falta_cerrar' });
  });

  it('⭐ antes de cerrar dice qué falta: contra el vale, o contra lo pedido si no lo hay', async () => {
    const sinVale = await cierre.vista('7700007', SUC);
    expect(sinVale).toMatchObject({ vale: null, entrada: null, avance: { completos: 0, productos: 2, cajas: { van: 4, de: 15 } } });
    expect(sinVale.faltan).toMatchObject([
      { sku: 'A1', van: 80, de: 200, van_en: { cajas: 4, sueltas: 0 }, de_en: { cajas: 10, sueltas: 0 }, por_caja: 20 }, { sku: 'A2', van: 0, de: 100, de_en: { cajas: 5 } },
    ]);
    expect(await cierre.vista('7700005', SUC)).toMatchObject({ entrada: '0006605', faltan: [], avance: { completos: 1, productos: 1 } });
  });

  it('⛔ sin vale no se puede recibir «sin etiqueta»: no se sabe cuántas son', async () => {
    await expect(cierre.cerrar('7700007', { sucursal: SUC, faltantes: 'sin_etiqueta' })).rejects.toThrow(BadRequestException);
    await expect(cierre.cerrar('7700007', { sucursal: SUC, faltantes: 'otra' as never })).rejects.toThrow(BadRequestException);
  });

  it('⭐ «Vienen después»: la orden sigue abierta y queda escrito', async () => {
    await detenida.vieneDespues('7700007', { sucursal: SUC, request_key: llave(7) });
    await detenida.vieneDespues('7700007', { sucursal: SUC, request_key: llave(7) });
    expect((await eventos('7700007')).map((e) => [e.kind, e.created_by])).toEqual([['rest_later', 'ana']]);
    expect(await una('7700007')).toMatchObject({ estado: 'recibiendo' });
    await expect(detenida.vieneDespues('7700009', { sucursal: SUC, request_key: llave(8) })).rejects.toThrow(BadRequestException);
  });

  it('⭐ «Ya no van a llegar», sin vale: se cierra con lo escaneado y Compras recibe el aviso', async () => {
    const r = await cierre.cerrar('7700007', { sucursal: SUC, faltantes: 'no_llegaron' });
    expect(r.cierre).toMatchObject({ estado: 'pendiente', cerrada_por: 'ana' });
    expect(avisos).toMatchObject([{ ocFolio: '7700007', titulo: 'no llegó todo', mensaje: 'PROVEEDOR P7, OC 7700007. Se cerró la recepción y no llegaron 11 cajas.' }]);
    const caso = (await esperan.casos()).casos.find((c) => c.clase === 'no_llegaron')!;
    expect(caso).toMatchObject({ oc_folio: '7700007', texto: 'Se cerró la recepción y no llegaron 11 cajas.', aviso_de: 'ana' });
    await expect(detenida.vieneDespues('7700007', { sucursal: SUC, request_key: llave(9) })).rejects.toThrow(ConflictException);
    // Cerrarla otra vez devuelve el mismo cierre y no avisa de nuevo.
    await cierre.cerrar('7700007', { sucursal: SUC, faltantes: 'no_llegaron' });
    expect(avisos).toHaveLength(1);
  });

  it('⭐ «Están aquí, sin etiqueta»: se reciben con la cantidad del vale, y cuadra', async () => {
    const r = await cierre.cerrar('7700008', { sucursal: SUC, faltantes: 'sin_etiqueta' });
    expect(r).toMatchObject({ cierre: { estado: 'pendiente' }, diferencias: [], en_compras: 0, faltan: [] });
    expect((await k()('commercial.purchase_entry_kepler_writes').where({ sucursal: SUC, oc_folio: '7700008' }).first('received')).received).toEqual([{ sku: 'A1', cantidad: 200 }, { sku: 'A2', cantidad: 100 }]);
    expect((await eventos('7700008')).map((e) => [e.kind, e.detail.texto])).toEqual([['closed_unlabeled', 'Se recibieron sin etiqueta ni caducidad: 11 cajas.']]);
    // Volver a verla dice lo que se cerró, no lo que se escaneó.
    expect(await cierre.vista('7700008', SUC)).toMatchObject({ diferencias: [], faltan: [] });
    expect(avisos).toEqual([]);
  });

  it('⭐ un camión sin orden: Compras recibe un aviso, y sale de su lista al atenderlo', async () => {
    const pide = { sucursal: SUC, proveedor: '  Paletas   Mara ', request_key: llave(10) };
    await detenida.avisarCamion(pide);
    await detenida.avisarCamion(pide);
    expect(avisos).toMatchObject([{ ocFolio: null, mensaje: 'Es de Paletas Mara. Haz su orden en Kepler para que se pueda recibir.' }]);
    const camion = (await esperan.casos()).casos.find((c) => c.clase === 'camion_sin_orden')!;
    expect(camion).toMatchObject({ proveedor_nombre: 'Paletas Mara', oc_folio: null, aviso_de: 'ana' });
    quien = 'lupita_compras';
    await esperan.atender(camion.id);
    await esperan.atender(camion.id);
    expect((await esperan.casos()).casos.filter((c) => c.clase === 'camion_sin_orden')).toEqual([]);
    await expect(esperan.atender(`${SUC}:7700009`)).rejects.toThrow(BadRequestException);
    await expect(detenida.avisarCamion({ ...pide, proveedor: ' ' })).rejects.toThrow(BadRequestException);
  });

  it('⭐ lo que se acaba de cerrar distinto a lo pedido llega a Compras una vez', async () => {
    // La 7700008 se cerró completa; la 7700004 también. La 7700010 pidió 200 y entraron 100.
    await k()('kepler_ods.kdm1').insert([
      { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 35, c5: 1, c6: '7700010', c9: hace(2), c43: 'F', c16: 1, c10: 'P10', c32: 'PROVEEDOR P10' },
      { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: '0007710', c9: hace(0), c43: 'F', c16: 1, c37: 35, c38: 1, c39: '7700010' },
      { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 40, c5: 1, c6: '0006610', c9: hace(0), c43: 'F', c16: 1, c37: 37, c38: 1, c39: '0007710' },
    ]);
    const l = (c4: number, c6: string, c9: number) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6, c7: 1, c8: 'A1', c9, c10: 'PRODUCTO A1', c11: 'PZA', c29: 1, c32: hace(0) });
    await k()('kepler_ods.kdm2').insert([l(35, '7700010', 200), l(37, '0007710', 100), l(40, '0006610', 100)]);
    await k()('commercial.purchase_entry_kepler_writes').insert({
      tenant_id: T, sucursal: SUC, oc_folio: '7700010', received: JSON.stringify([{ sku: 'A1', cantidad: 100 }]), status: 'escrito', closed_by: 'carla', closed_at: new Date(), attempts: 1,
      entry_folio: '0006610', entry_written_at: new Date(), voucher_folio: '0007710', voucher_series: 1, entry_captured_by: 'SUITE',
    });
    await esperan.revisar(T);
    expect(avisos.filter((a) => a.titulo === 'llegó distinto a lo pedido')).toMatchObject([{ ocFolio: '7700010', mensaje: 'PROVEEDOR P10, OC 7700010. Llegó distinta a lo pedido: 1 producto de menos.' }]);
    expect((await control.entrada('7700010', SUC)).avisada).toBe(true);
    avisos = [];
    await esperan.revisar(T);
    expect(avisos).toEqual([]);
  });
});
