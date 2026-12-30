/**
 * `[PQ.112.6]` Cerrar la recepción de una OC (E4c, anexo R §9b) contra Postgres REAL, con el rol de la app y la RLS
 * forzada (ley 6: un endpoint que escribe no está probado hasta que corrió contra base real con el rol de la app). Lo que
 * un doble de Knex no ve: los CHECK y la llave única de la bandeja, el candado del cierre contra anular, las cajas
 * anuladas que no cuentan y el vale leído del ODS por su liga con la OC.
 *
 * Base desechable copiada de la del CI (`TP_IT_DB`, con todas las migraciones); sin la variable se SALTA y lo dice.
 * El testigo de cada cifra es lo sembrado, no el código que se prueba.
 */
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { crearBaseDesechable, type BaseDesechable } from '../commercial-inventory/trece-mas-trece/base-desechable.arnes-it';
import { RecepcionPorOcCierreService } from './recepcion-por-oc.cierre.service';
import { RecepcionPorOcService } from './recepcion-por-oc.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('cerrar la recepción de una OC no se ejerce', '[PQ.112.6]').medir ? describe : describe.skip;
const T = '00000000-0000-0000-0000-00000000d01c';
const SUC = '87';
const USUARIO = 'prueba_cierre';

suite('[PQ.112.6] Cerrar la recepción de una OC (rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let cierre: RecepcionPorOcCierreService;
  let recepcion: RecepcionPorOcService;

  const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null, username: USUARIO }) };
  const comoApp = <R>(fn: (trx: Knex.Transaction) => Promise<R>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const scope = {
    assertCanRead: async (_d: string, v: string) => { if (v !== SUC) throw new ForbiddenException(`warehouse ${v} fuera de tu alcance`); },
    assertCanWrite: async (_d: string, v: string) => { if (v !== SUC) throw new ForbiddenException(`warehouse ${v} fuera de tu alcance`); },
  };

  /** Una OC con su vale (A1: 30 PZA, A2: 12.5 KG) y lo recibido: A1 = 6 sueltas + una caja de 24; A2 = 12.5 kilos. */
  async function sembrar(oc: string, vale: string): Promise<{ lineaA1: string }> {
    const k = base.knex;
    const hoy = new Date();
    await k('kepler_ods.kdm1').insert([
      { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 35, c5: 1, c6: oc, c9: hoy, c43: 'N', c16: 100 },
      { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: vale, c9: hoy, c43: 'N', c16: 100, c37: 35, c38: 1, c39: oc },
    ]);
    await k('kepler_ods.kdm2').insert([
      { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: vale, c7: 1, c8: 'A1', c9: 30, c11: 'PZA', c29: 1, c32: hoy },
      { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: vale, c7: 2, c8: 'A2', c9: 12.5, c11: 'KG', c29: 1, c32: hoy },
    ]);
    const linea = (sku: string, sueltas: number, kilos: number | null, unidad: string) => ({
      tenant_id: T, sucursal: SUC, oc_folio: oc, sku, nombre: `PRODUCTO ${sku}`, unidad_base: unidad, sueltas, kilos,
      request_key: k.raw('gen_random_uuid()'), dia_recepcion: hoy, created_by: USUARIO,
    });
    const [a1] = await k('commercial.receiving_scan_lines').insert(linea('A1', 6, null, 'PZA')).returning('id');
    await k('commercial.receiving_scan_lines').insert(linea('A2', 0, 12.5, 'KG'));
    const caja = (consecutivo: number, caducidad: string, estado: 'vigente' | 'anulada') => ({
      tenant_id: T, sucursal: SUC, sku: 'A1', unidad: 'CJA', unidad_base: 'PZA', uxc: 24, consecutivo, caducidad, dia_recepcion: hoy,
      color_rollo: 'verde', oc_folio: oc, scan_line_id: a1.id, estado,
      ...(estado === 'anulada' ? { anulada_at: hoy, anulada_by: USUARIO, anulada_motivo: 'mal escaneada' } : {}),
    });
    // La anulada trae la caducidad MÁS próxima y 24 piezas: si contara, saldrían 54 y enero.
    await k('commercial.receiving_boxes').insert([caja(1, '2027-03-31', 'vigente'), caja(2, '2027-01-31', 'anulada')]);
    return { lineaA1: a1.id as string };
  }

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'cierre');
    const ocupado = await base.knex('kepler_ods.kdm1').where({ sucursal: SUC }).first();
    if (ocupado) throw new Error(`La base ya tiene datos de la sucursal ${SUC}: esta prueba necesita ese código libre.`);
    cierre = new RecepcionPorOcCierreService({ run: comoApp } as never, ctx as never, scope as never);
    recepcion = new RecepcionPorOcService({ run: comoApp } as never, ctx as never, scope as never, {} as never);
  });

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('la vista: lo recibido en unidad base cuadra con el vale, sin contar la caja anulada; caducidad más próxima de las vigentes', async () => {
    await sembrar('7000001', '7000101');
    const v = await cierre.vista('7000001', SUC);
    expect(v.cierre).toBeNull();
    expect(v.vale).toEqual({ folio: '7000101', estado: 'N' });
    expect(v.diferencias).toEqual([]);
    expect(v.renglones.map((r) => [r.sku, r.recibido, r.en_vale, r.cuadra])).toEqual([['A1', 30, 30, true], ['A2', 12.5, 12.5, true]]);
    expect(v.caducidad_mas_proxima).toBe('2027-03-31');
    expect(v.escribe_la_suite).toBe(false);
  });

  it('con diferencias contra el vale, cerrar sin confirmar se niega y no deja fila', async () => {
    await base.knex('kepler_ods.kdm2').where({ sucursal: SUC, c6: '7000101', c7: 1 }).update({ c9: 31 });
    const v = await cierre.vista('7000001', SUC);
    expect(v.diferencias).toEqual(['A1: el vale trae 31 PZA y se recibieron 30']);
    await expect(cierre.cerrar('7000001', { sucursal: SUC })).rejects.toBeInstanceOf(ConflictException);
    expect(await base.knex('commercial.purchase_entry_kepler_writes').where({ sucursal: SUC, oc_folio: '7000001' })).toHaveLength(0);
    await base.knex('kepler_ods.kdm2').where({ sucursal: SUC, c6: '7000101', c7: 1 }).update({ c9: 30 });
  });

  it('con el interruptor apagado se cierra en sombra; repetir no duplica; después no se anula nada', async () => {
    const r = await cierre.cerrar('7000001', { sucursal: SUC });
    expect(r.cierre).toMatchObject({ estado: 'a_mano', cerrada_por: USUARIO });
    expect(r.cierre?.nota).toMatch(/^En sombra/);
    const { rows: filas } = await base.knex.raw(
      `SELECT received, to_char(nearest_expiry, 'YYYY-MM-DD') AS caducidad, status, closed_by
         FROM commercial.purchase_entry_kepler_writes WHERE sucursal = ? AND oc_folio = ?`, [SUC, '7000001']);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ received: [{ sku: 'A1', cantidad: 30 }, { sku: 'A2', cantidad: 12.5 }], caducidad: '2027-03-31', status: 'a_mano', closed_by: USUARIO });

    const otra = await cierre.cerrar('7000001', { sucursal: SUC });
    expect(otra.cierre?.cerrada_at).toBe(r.cierre?.cerrada_at);
    expect(await base.knex('commercial.purchase_entry_kepler_writes').where({ sucursal: SUC, oc_folio: '7000001' })).toHaveLength(1);

    const linea = await base.knex('commercial.receiving_scan_lines').where({ sucursal: SUC, oc_folio: '7000001', sku: 'A1' }).first('id');
    await expect(recepcion.anular(linea.id, 'ya no', { supervisa: true })).rejects.toThrow(/ya la cerró prueba_cierre/);
  });

  it('con el interruptor encendido y el vale cuadrando, queda pendiente para la pasada', async () => {
    await base.knex('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: SUC, tipo: 'orden_entrada', encendida: true, tope_dia: 1 });
    await sembrar('7000002', '7000102');
    const r = await cierre.cerrar('7000002', { sucursal: SUC });
    expect(r.escribe_la_suite).toBe(true);
    expect(r.cierre).toMatchObject({ estado: 'pendiente' });
    expect(r.cierre?.nota).toContain('7000102');
  });

  it('un vale con renglones en cero cuadra: no se enseñan ni frenan que la escriba la Suite', async () => {
    await sembrar('7000003', '7000103');
    const k = base.knex;
    const cero = (renglon: number, sku: string | null) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6: '7000103', c7: renglon, c8: sku, c9: 0, c11: 'PZA', c29: 1, c32: new Date() });
    await k('kepler_ods.kdm2').insert([cero(3, 'A9'), cero(4, null)]);
    const v = await cierre.vista('7000003', SUC);
    expect(v.diferencias).toEqual([]);
    expect(v.renglones.map((r) => [r.sku, r.cuadra])).toEqual([['A1', true], ['A2', true]]);
    expect((await cierre.cerrar('7000003', { sucursal: SUC })).cierre).toMatchObject({ estado: 'pendiente' });
  });

  it('otra sucursal fuera del alcance no se cierra', async () => {
    await expect(cierre.cerrar('7000001', { sucursal: '86' })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
