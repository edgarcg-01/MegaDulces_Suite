/**
 * `[PQ.112.13]` Corregir la fecha de lo ya recibido (Padre Hidalgo, 2026-12-24) contra Postgres REAL, con el rol de la app
 * y la RLS forzada. Lo que un doble de Knex no ve: el permiso de la app para cambiar la columna, el CHECK del evento, las
 * cajas anuladas que no se tocan y el candado del cierre. El testigo es lo sembrado.
 */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { crearBaseDesechable, type BaseDesechable } from '../commercial-inventory/trece-mas-trece/base-desechable.arnes-it';
import { ReceivingBoxesService } from './receiving-boxes.service';
import { RecepcionPorOcService } from './recepcion-por-oc.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('corregir la fecha de lo recibido no se ejerce', '[PQ.112.13]').medir ? describe : describe.skip;
const T = '00000000-0000-0000-0000-00000000d01c';
const SUC = '87';
const OC = '7100001';

suite('[PQ.112.13] Corregir la fecha de lo recibido (rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let servicio: RecepcionPorOcService;
  let usuario = 'quien_recibe';
  const enviadas: Array<{ request_key: string; etiquetas: unknown[] }> = [];
  const cajasDe: Record<string, string[]> = {};
  let id = '';

  const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null, username: usuario }) };
  const comoApp = <R>(fn: (trx: Knex.Transaction) => Promise<R>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const alcance = async (_d: string, v: string) => { if (v !== SUC) throw new ForbiddenException('fuera de tu alcance'); };
  const scope = { assertCanRead: alcance, assertCanWrite: alcance };
  const corregir = (de: string | null, a: string | null, supervisa = false) =>
    servicio.corregirFecha(id, { de, a, request_key: `k-${Math.random()}` }, { supervisa });
  const fechas = async () => (await base.knex.raw(
    `SELECT consecutivo, estado, to_char(caducidad, 'YYYY-MM-DD') AS caducidad FROM commercial.receiving_boxes WHERE scan_line_id = ? ORDER BY consecutivo`, [id],
  )).rows.map((r: { consecutivo: number; estado: string; caducidad: string | null }) => `${Number(r.consecutivo)} ${r.estado} ${r.caducidad}`);

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'fecha');
    const k = base.knex;
    const hoy = new Date();
    if (await k('kepler_ods.kdm1').where({ sucursal: SUC }).first()) throw new Error(`La sucursal ${SUC} ya tiene datos.`);
    await k('kepler_ods.kdm1').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 35, c5: 1, c6: OC, c9: hoy, c43: 'N', c16: 100 });
    // B2 viene en la OC y su ficha no dice la caja: se abre por su clave y se recibe por piezas.
    await k('kepler_ods.kdm2').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 35, c5: 1, c6: OC, c7: 1, c8: 'B2', c9: 24, c11: 'PZA', c32: hoy });
    await k('kepler_ods.kdii').insert({ sucursal: SUC, c1: 'B2', c2: 'PAPA', c11: 'PZA' });
    const [linea] = await k('commercial.receiving_scan_lines').insert({
      tenant_id: T, sucursal: SUC, oc_folio: OC, sku: 'A1', nombre: 'CUERITO', unidad_base: 'PAQ', sueltas: 2, kilos: null,
      request_key: k.raw('gen_random_uuid()'), dia_recepcion: hoy, created_by: 'quien_recibe',
    }).returning('id');
    id = linea.id;
    // 1 y 2 con la fecha mala, 3 con la buena, 4 sin fecha, 5 ANULADA con la fecha mala.
    const caja = (consecutivo: number, caducidad: string | null, anulada = false) => ({
      tenant_id: T, sucursal: SUC, sku: 'A1', nombre: 'CUERITO', unidad: 'CJA', unidad_base: 'PAQ', uxc: 15, consecutivo, caducidad, dia_recepcion: hoy,
      color_rollo: 'verde', oc_folio: OC, scan_line_id: id, estado: anulada ? 'anulada' : 'vigente',
      ...(anulada ? { anulada_at: hoy, anulada_by: 'x', anulada_motivo: 'prueba' } : {}),
    });
    const filas = await k('commercial.receiving_boxes').insert([
      caja(1, '2030-04-30'), caja(2, '2030-04-30'), caja(3, '2030-08-31'), caja(4, null), caja(5, '2030-04-30', true),
    ]).returning(['id']);
    cajasDe['malas'] = [filas[0].id, filas[1].id];
    const cajas = new ReceivingBoxesService({ run: comoApp } as never, ctx as never, scope as never);
    const pc = { enviar: async (_t: string, _q: string | null, e: { request_key: string; etiquetas: unknown[] }) => { enviadas.push(e); return 1; } };
    servicio = new RecepcionPorOcService({ run: comoApp } as never, ctx as never, scope as never, cajas, pc as never);
  }, 120_000);
  afterAll(async () => { await base?.destruir(); }, 60_000);

  it('la lista dice cuántas cajas hay de cada fecha, sin la anulada, y en qué unidad van las sueltas', async () => {
    const r = await servicio.recibido(OC, SUC, { supervisa: false });
    expect(r.renglones[0]).toMatchObject({
      cajas: 4, sueltas: 2, unidad_base: 'PAQ',
      caducidades: [{ caducidad: '2030-04-30', cajas: 2 }, { caducidad: '2030-08-31', cajas: 1 }, { caducidad: null, cajas: 1 }],
    });
  });

  it('⛔ lo de otra persona sólo lo corrige quien supervisa; y no queda nada cambiado', async () => {
    usuario = 'otra_persona';
    await expect(corregir('2030-04-30', '2030-05-31')).rejects.toBeInstanceOf(ForbiddenException);
    usuario = 'quien_recibe';
    expect(await fechas()).toEqual(['1 vigente 2030-04-30', '2 vigente 2030-04-30', '3 vigente 2030-08-31', '4 vigente null', '5 anulada 2030-04-30']);
  });

  it('⛔ una fecha que ya pasó, la misma o una que no es fecha se rechazan', async () => {
    await expect(corregir('2030-04-30', '2020-01-31')).rejects.toThrow(/ya pasó/);
    await expect(corregir('2030-04-30', '2030-04-30')).rejects.toBeInstanceOf(BadRequestException);
    await expect(corregir('2030-04-30', '2030-13-31')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('⭐ cambia sólo las cajas vigentes con esa fecha, deja su evento y saca SUS etiquetas nuevas', async () => {
    const r = await corregir('2030-04-30', '2030-05-31');
    expect(r.pcs_imprimiendo).toBe(1);
    expect(r.etiquetas.map((e) => [e.consecutivo, e.caducidad, e.contenido])).toEqual([['1', 'MAY 30', 'UXC 15 PAQ'], ['2', 'MAY 30', 'UXC 15 PAQ']]);
    expect(enviadas.at(-1)?.etiquetas).toHaveLength(2);
    expect(await fechas()).toEqual(['1 vigente 2030-05-31', '2 vigente 2030-05-31', '3 vigente 2030-08-31', '4 vigente null', '5 anulada 2030-04-30']);
    const ev = await base.knex('commercial.receiving_box_events').where({ evento: 'caducidad_corregida' }).select('box_id', 'antes', 'despues', 'motivo', 'created_by');
    expect(ev.map((e) => e.box_id).sort()).toEqual([...cajasDe['malas']].sort());
    expect(ev[0]).toMatchObject({ antes: { caducidad: '2030-04-30' }, despues: { caducidad: '2030-05-31' }, motivo: 'La fecha se anotó mal al recibir', created_by: 'quien_recibe' });
  });

  it('repetir el mismo envío no cambia nada ni imprime: ya no hay cajas con esa fecha', async () => {
    const antes = enviadas.length;
    await expect(corregir('2030-04-30', '2030-05-31')).rejects.toBeInstanceOf(ConflictException);
    expect(enviadas).toHaveLength(antes);
    expect(await base.knex('commercial.receiving_box_events').where({ evento: 'caducidad_corregida' })).toHaveLength(2);
  });

  it('de «sin caducidad» a una fecha, y de una fecha a «sin caducidad»', async () => {
    await corregir(null, '2030-06-30');
    await corregir('2030-08-31', null, true);
    expect(await fechas()).toEqual(['1 vigente 2030-05-31', '2 vigente 2030-05-31', '3 vigente null', '4 vigente 2030-06-30', '5 anulada 2030-04-30']);
  });

  it('⭐ lo que llegó sin caja cuenta como recibido, en su unidad, y el producto se abre por su clave', async () => {
    const d = await servicio.oc(OC, SUC);
    expect(d.fuera_de_oc[0]).toMatchObject({ sku: 'A1', cajas_recibidas: 4, sueltas_recibidas: 2, unidad_base: 'PAQ' });
    expect(d.productos[0]).toMatchObject({ sku: 'B2', cajas_recibidas: 0, sueltas_recibidas: 0, unidad_base: null });
    expect(await servicio.producto(OC, SUC, 'b2')).toMatchObject({ tipo: 'producto', sku: 'B2', nombre: 'PAPA', caja: null, fuera_de_oc: false });
    await expect(servicio.producto(OC, SUC, 'NO-VIENE')).rejects.toThrow(/no viene en esta OC/);
  });

  it('⭐ el mismo envío repetido no duplica; si cambió la cantidad, no se da por guardada la nueva', async () => {
    const envio = (sueltas: number) => servicio.registrar(OC, {
      request_key: '11111111-1111-4111-8111-111111111111', sucursal: SUC, sku: 'B2', codigo_escaneado: null, conteo: 'escaneado', cajas: [], sueltas,
    });
    expect((await envio(24)).repetido).toBe(false);
    expect(await envio(24)).toMatchObject({ repetido: true, recibido: { sueltas: 24 } });
    await expect(envio(30)).rejects.toThrow(/ya se había guardado, con otra cantidad/);
    const d = await servicio.oc(OC, SUC);
    expect(d.productos[0]).toMatchObject({ sueltas_recibidas: 24, unidad_base: 'PZA' });
  });

  it('⭐ guarda cómo se contaron las cajas; sin cajas o de antes, no lo inventa; y la app no lo puede cambiar', async () => {
    await base.knex('kepler_ods.kdii').insert({ sucursal: SUC, c1: 'C3', c2: 'CHOCOLATE', c11: 'PZA', c83: 'CJA', c84: 18, c77: '10', c79: 180 });
    const envio = (n: number, conteo: 'escaneado' | 'tecleado', cajas: number, sueltas = 0) => servicio.registrar(OC, {
      request_key: `22222222-2222-4222-8222-22222222222${n}`, sucursal: SUC, sku: 'C3', codigo_escaneado: null, conteo,
      cajas: Array.from({ length: cajas }, (_, i) => ({ consecutivo: i + 1, caducidad: '2030-04-30' })), sueltas,
    });
    const a = await envio(1, 'tecleado', 5);
    const b = await envio(2, 'escaneado', 2);
    const c = await envio(3, 'escaneado', 0, 7);
    const r = await servicio.recibido(OC, SUC, { supervisa: false });
    const conteo = (x: string) => r.renglones.find((f) => f.id === x)?.conteo;
    expect([a, b, c].map((x) => conteo(x.recibido.id))).toEqual(['tecleado', 'escaneado', null]);
    expect(conteo(id)).toBeNull(); // sembrado sin el dato, como lo de antes
    await expect(comoApp((trx) => trx('commercial.receiving_scan_lines').where({ id: a.recibido.id }).update({ conteo: 'escaneado' }))).rejects.toThrow(/permission denied|permiso denegado/);
  });

  it('⛔ con la recepción cerrada ya no se corrige: el cierre congeló la caducidad más próxima', async () => {
    await base.knex('commercial.purchase_entry_kepler_writes').insert({
      tenant_id: T, sucursal: SUC, oc_folio: OC, received: JSON.stringify([{ sku: 'A1', cantidad: 62 }]), status: 'a_mano', closed_by: 'jefatura', closed_at: new Date(),
    });
    await expect(corregir('2030-05-31', '2030-07-31')).rejects.toThrow(/ya la cerró jefatura/);
  });
});
