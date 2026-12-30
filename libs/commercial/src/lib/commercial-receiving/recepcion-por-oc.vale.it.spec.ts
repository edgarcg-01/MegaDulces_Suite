/**
 * `[PQ.112.13]` Recibir con lo que dice el vale (DR39) contra Postgres REAL, con el rol de la app y la RLS forzada. Lo que un
 * doble de Knex no ve: el vale leído del ODS por su liga con la OC, la caja de la ficha, las columnas que la app puede
 * escribir y dos personas que aceptan el mismo producto al mismo tiempo. El testigo es lo sembrado, contado a mano.
 */
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { RegistrarRecibidoRequest } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { crearBaseDesechable, type BaseDesechable } from '../commercial-inventory/trece-mas-trece/base-desechable.arnes-it';
import { ReceivingBoxesService } from './receiving-boxes.service';
import { RecepcionPorOcCierreService } from './recepcion-por-oc.cierre.service';
import { RecepcionPorOcService } from './recepcion-por-oc.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('recibir con el vale no se ejerce', '[PQ.112.13]').medir ? describe : describe.skip;
const T = '00000000-0000-0000-0000-00000000d01c';
const SUC = '87';
const OC = '7300001';
const VALE = '0007301';

suite('[PQ.112.13] Recibir con el vale (rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let servicio: RecepcionPorOcService;
  let cierre: RecepcionPorOcCierreService;
  let n = 0;
  let lento = false;

  const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null, username: 'quien_recibe' }) };
  const comoApp = <R>(fn: (trx: Knex.Transaction) => Promise<R>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      const r = await fn(trx);
      if (lento) await new Promise((ok) => setTimeout(ok, 400));
      return r;
    });
  const alcance = async (_d: string, v: string) => { if (v !== SUC) throw new ForbiddenException('fuera de tu alcance'); };
  const scope = { assertCanRead: alcance, assertCanWrite: alcance };
  const envio = (sku: string, cajas: number, x: Partial<RegistrarRecibidoRequest> = {}) => servicio.registrar(OC, {
    request_key: `33333333-3333-4333-8333-${String(++n).padStart(12, '0')}`, sucursal: SUC, sku, codigo_escaneado: null, conteo: 'vale',
    cajas: Array.from({ length: cajas }, (_, i) => ({ consecutivo: i + 1, caducidad: '2030-04-30' })), ...x,
  });
  const guardado = async (id: string) => (await base.knex('commercial.receiving_scan_lines').where({ id }).first('conteo', 'voucher_folio', 'voucher_missing')) as
    { conteo: string | null; voucher_folio: string | null; voucher_missing: string | null };
  const faltan = async (sku: string) => {
    const d = await servicio.oc(OC, SUC);
    return [...d.productos, ...d.fuera_de_oc].find((p) => p.sku === sku)?.vale?.falta ?? null;
  };

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'vale');
    const k = base.knex;
    const hoy = new Date();
    if (await k('kepler_ods.kdm1').where({ sucursal: SUC }).first()) throw new Error(`La sucursal ${SUC} ya tiene datos.`);
    const cabeza = (c4: number, c6: string, c43: string, liga = {}) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6, c9: hoy, c43, c16: 100, c37: null, c38: null, c39: null, ...liga });
    const deLaOc = { c37: 35, c38: 1, c39: OC };
    await k('kepler_ods.kdm1').insert([
      cabeza(35, OC, 'N'),
      cabeza(37, '0007300', 'C', deLaOc), // cancelado: no cuenta, aunque sea de la misma OC
      cabeza(37, VALE, 'N', deLaOc),
    ]);
    const linea = (c4: number, c6: string, c7: number, c8: string, c9: number, c11: string) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6, c7, c8, c9, c11, c29: 1, c32: hoy });
    await k('kepler_ods.kdm2').insert([
      linea(35, OC, 1, 'P1', 240, 'KG'), linea(35, OC, 2, 'P2', 50, 'PZA'), linea(35, OC, 3, 'P3', 1, 'KG'), linea(35, OC, 4, 'P4', 1, 'PZA'),
      linea(37, '0007300', 1, 'P1', 999, 'CJA'),
      // P1: 12 cajas de 20 aunque la OC diga KG y el vale CJA. P2: dos cajas de 18 y 7 sueltas. P3: kilos. P4: en cero. P5: no venía en la OC.
      linea(37, VALE, 1, 'P1', 240, 'CJA'), linea(37, VALE, 2, 'P2', 43, 'PZA'), linea(37, VALE, 3, 'P3', 40.32, 'KG'),
      linea(37, VALE, 4, 'P4', 0, 'PZA'), linea(37, VALE, 5, 'P5', 36, 'PZA'),
    ]);
    const conCaja = (c1: string, c2: string, base_: string, uxc: number) => ({ sucursal: SUC, c1, c2, c11: base_, c83: 'CJA', c84: uxc, c77: '10', c79: uxc * 10 });
    await k('kepler_ods.kdii').insert([conCaja('P1', 'BOMBON', 'PAQ', 20), conCaja('P2', 'CHOCOLATE', 'PZA', 18), conCaja('P5', 'PALETA', 'PZA', 12)]);
    await k('kepler_ods.kdii').insert([{ sucursal: SUC, c1: 'P3', c2: 'ROLLO', c11: 'KG' }, { sucursal: SUC, c1: 'P4', c2: 'CHICLE', c11: 'PZA' }]);
    const cajas = new ReceivingBoxesService({ run: comoApp } as never, ctx as never, scope as never);
    servicio = new RecepcionPorOcService({ run: comoApp } as never, ctx as never, scope as never, cajas);
    cierre = new RecepcionPorOcCierreService({ run: comoApp } as never, ctx as never, scope as never);
  }, 200_000);
  afterAll(async () => { await base?.destruir(); }, 60_000);

  it('⭐ la OC dice de qué vale se recibe y cuánto falta de cada producto, en cajas de la ficha', async () => {
    const d = await servicio.oc(OC, SUC);
    expect(d.vale).toEqual({ folio: VALE });
    expect(d.vales).toBe(1);
    expect(Object.fromEntries(d.productos.map((p) => [p.sku, p.vale?.trae ?? null]))).toEqual({
      P1: { cajas: 12, sueltas: 0, kilos: null, base: 240 },
      P2: { cajas: 2, sueltas: 7, kilos: null, base: 43 },
      P3: { cajas: 0, sueltas: 0, kilos: 40.32, base: 40.32 },
      P4: null,
    });
    expect(d.fuera_de_oc).toMatchObject([{ sku: 'P5', nombre: 'PALETA', unidad_base: 'PZA', cajas_recibidas: 0, vale: { falta: { cajas: 3, base: 36 } } }]);
  });

  it('⭐ el producto que se abre trae lo que falta; el que sólo está en el vale también se abre', async () => {
    expect(await servicio.producto(OC, SUC, 'p1')).toMatchObject({ sku: 'P1', unidad_base: 'PAQ', caja: { uxc: 20 }, fuera_de_oc: false, vale: { folio: VALE, falta: { cajas: 12 } } });
    expect(await servicio.producto(OC, SUC, 'P5')).toMatchObject({ sku: 'P5', fuera_de_oc: true, vale: { falta: { cajas: 3 } } });
    expect(await servicio.producto(OC, SUC, 'P4')).toMatchObject({ sku: 'P4', vale: null });
    await expect(servicio.producto(OC, SUC, 'NO-VIENE')).rejects.toThrow(NotFoundException);
  });

  it('⭐ dos personas aceptan el mismo producto a la vez: entra una sola vez, y a la otra se le dice', async () => {
    // Cada una tarda en confirmar: sin el candado, la segunda leería antes de ver lo de la primera y entrarían 24 cajas.
    lento = true;
    const aceptar = () => envio('P1', 12, { vale: { folio: VALE, falta: 240 } });
    const r = await Promise.allSettled([aceptar(), aceptar()]).finally(() => { lento = false; });
    const bien = r.filter((x) => x.status === 'fulfilled');
    const mal = r.filter((x): x is PromiseRejectedResult => x.status === 'rejected');
    expect([bien.length, mal.length]).toEqual([1, 1]);
    expect(mal[0].reason).toBeInstanceOf(ConflictException);
    expect(String(mal[0].reason.message)).toMatch(/ya se registró completo/);
    const id = (bien[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof envio>>>).value.recibido.id;
    expect(await guardado(id)).toEqual({ conteo: 'vale', voucher_folio: VALE, voucher_missing: '240.000' });
    expect(await faltan('P1')).toEqual({ cajas: 0, sueltas: 0, kilos: null, base: 0 });
  });

  it('si de verdad llegaron más, con la pantalla al día se guarda', async () => {
    const r = await envio('P1', 1, { conteo: 'tecleado', vale: { folio: VALE, falta: 0 } });
    expect(await guardado(r.recibido.id)).toEqual({ conteo: 'tecleado', voucher_folio: VALE, voucher_missing: '0.000' });
  });

  it('⭐ corregir la cantidad deja dicho cuánto faltaba, y lo demás sigue pendiente', async () => {
    const r = await envio('P2', 1, { conteo: 'tecleado', vale: { folio: VALE, falta: 43 } });
    expect(await guardado(r.recibido.id)).toEqual({ conteo: 'tecleado', voucher_folio: VALE, voucher_missing: '43.000' });
    expect(await faltan('P2')).toEqual({ cajas: 1, sueltas: 7, kilos: null, base: 25 });
  });

  it('⛔ decir «vale» con otra cantidad no se cree: queda como escrita', async () => {
    const r = await envio('P5', 1, { vale: { folio: VALE, falta: 36 } });
    expect((await guardado(r.recibido.id)).conteo).toBe('tecleado');
  });

  it('⭐ los kilos del vale se aceptan sin cajas; los de un producto que se cuenta por paquete, no', async () => {
    const r = await envio('P3', 0, { kilos: 40.32, vale: { folio: VALE, falta: 40.32 } });
    expect(await guardado(r.recibido.id)).toEqual({ conteo: 'vale', voucher_folio: VALE, voucher_missing: '40.320' });
    await expect(envio('P1', 0, { conteo: 'escaneado', kilos: 12 })).rejects.toThrow(/no va por kilo/);
  });

  it('⛔ llegaron otros kilos u otras piezas que las del vale: se guardan sin cajas, y queda dicho que se corrigió', async () => {
    const kilos = await envio('P3', 0, { conteo: 'tecleado', kilos: 1.5, vale: { folio: VALE, falta: 0 } });
    expect(await guardado(kilos.recibido.id)).toEqual({ conteo: 'tecleado', voucher_folio: VALE, voucher_missing: '0.000' });
    const piezas = await envio('P2', 0, { conteo: 'tecleado', sueltas: 5, vale: { folio: VALE, falta: 25 } });
    expect(await guardado(piezas.recibido.id)).toEqual({ conteo: 'tecleado', voucher_folio: VALE, voucher_missing: '25.000' });
    await servicio.anular(piezas.recibido.id, 'prueba', { supervisa: true });
  });

  it('sin vale en el envío (una pantalla de antes) se guarda como antes', async () => {
    const r = await envio('P5', 1, { conteo: 'escaneado' });
    expect(await guardado(r.recibido.id)).toEqual({ conteo: 'escaneado', voucher_folio: null, voucher_missing: null });
  });

  it('⛔ la app no puede cambiar después qué vale fue ni cuánto faltaba', async () => {
    for (const cambio of [{ voucher_folio: 'X' }, { voucher_missing: 1 }]) {
      await expect(comoApp((trx) => trx('commercial.receiving_scan_lines').where({ sucursal: SUC }).update(cambio))).rejects.toThrow(/permission denied|permiso denegado/);
    }
  });

  it('⭐ el cierre dice el vale en la unidad de la ficha y nombra lo que no se recibió', async () => {
    await base.knex('kepler_ods.kdm2').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: VALE, c7: 6, c8: 'P4', c9: 10, c11: 'CJA', c29: 1, c32: new Date() });
    const v = await cierre.vista(OC, SUC);
    expect(v.renglones.find((r) => r.sku === 'P1')).toMatchObject({ recibido: 260, unidad_base: 'PAQ', en_vale: 240, unidad_vale: 'PAQ', caja: { uxc: 20 }, cuadra: false });
    expect(v.renglones.find((r) => r.sku === 'P4')).toMatchObject({ nombre: 'CHICLE', recibido: 0, en_vale: 10, unidad_vale: 'PZA', caja: null });
    expect(v.vales).toBe(1);
  });

  it('⭐ Recepción cancela el vale y captura otro: con lo que se veía del anterior ya no se guarda de más', async () => {
    await base.knex('kepler_ods.kdm1').where({ sucursal: SUC, c4: 37, c6: VALE }).update({ c43: 'C' });
    const hoy = new Date();
    await base.knex('kepler_ods.kdm1').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: '0007302', c9: hoy, c43: 'N', c16: 100, c37: 35, c38: 1, c39: OC });
    await base.knex('kepler_ods.kdm2').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: '0007302', c7: 1, c8: 'P5', c9: 36, c11: 'PZA', c29: 1, c32: hoy });
    // Ya hay 2 cajas (24): del vale nuevo falta 1. Quien veía «faltan 3» no puede meter 3.
    await expect(envio('P5', 3, { vale: { folio: VALE, falta: 36 } })).rejects.toThrow(/ahora es el 0007302 y falta 1 caja\b/);
    // Ni quien no veía ningún vale.
    await expect(envio('P5', 3, { conteo: 'escaneado', vale: null })).rejects.toThrow(/ya capturó el vale 0007302: falta 1 caja\b/);
    expect((await envio('P5', 1, { vale: { folio: '0007302', falta: 12 } })).cajas).toHaveLength(1);
  });

  it('⛔ lo que el vale trae y no se puede medir se nombra: no pasa por «no viene»', async () => {
    // P9 no tiene ficha en la sucursal: ni su unidad ni su caja se saben.
    await base.knex('kepler_ods.kdm2').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: '0007302', c7: 2, c8: 'P9', c9: 10, c11: 'PZA', c29: 1, c32: new Date() });
    const d = await servicio.oc(OC, SUC);
    expect(d.fuera_de_oc.find((p) => p.sku === 'P9')).toMatchObject({ vale: null, vale_sin_medida: true, cajas_recibidas: 0 });
    expect(d.productos.every((p) => !p.vale_sin_medida)).toBe(true);
  });

  it('⛔ el mismo producto en dos renglones del vale se suma al cerrar', async () => {
    const otro = (c7: number, c9: number) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: '0007302', c7, c8: 'P2', c9, c11: 'PZA', c29: 1, c32: new Date() });
    await base.knex('kepler_ods.kdm2').insert([otro(3, 10), otro(4, 8)]);
    // Recibidas: una caja de 18. El vale la trae partida en 10 y 8.
    expect((await cierre.vista(OC, SUC)).renglones.filter((r) => r.sku === 'P2')).toMatchObject([{ recibido: 18, en_vale: 18, cuadra: true }]);
  });

  it('⛔ Recepción captura un segundo vale: no se elige, y se dice que hay dos', async () => {
    const hoy = new Date();
    await base.knex('kepler_ods.kdm1').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: '0007303', c9: hoy, c43: 'N', c16: 100, c37: 35, c38: 1, c39: OC });
    await expect(envio('P2', 1, { vale: { folio: '0007302', falta: 18 } })).rejects.toThrow(/tiene 2 vales en Kepler/);
    await base.knex('kepler_ods.kdm1').where({ sucursal: SUC, c4: 37, c6: '0007303' }).update({ c43: 'C' });
  });

  it('⛔ cancelan el vale y no hay otro: la cantidad que él puso ya no se guarda; lo contado, sí', async () => {
    await base.knex('kepler_ods.kdm1').where({ sucursal: SUC, c4: 37, c6: '0007302' }).update({ c43: 'C' });
    await expect(envio('P2', 1, { vale: { folio: '0007302', falta: 18 } })).rejects.toThrow(/El vale 0007302 ya no trae este producto/);
    expect(await guardado((await envio('P2', 1, { conteo: 'escaneado', vale: null })).recibido.id)).toEqual({ conteo: 'escaneado', voucher_folio: null, voucher_missing: null });
  });
});
