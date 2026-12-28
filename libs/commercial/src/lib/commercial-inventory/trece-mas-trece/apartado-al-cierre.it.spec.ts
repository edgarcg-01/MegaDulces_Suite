/**
 * `[ICR.8E.23]` **Lo que el supervisor apartó no se ajusta y llega a Prevención**, contra una base real.
 *
 * Dos folios iguales, cerrados con el mismo método del endpoint. En uno se aparta un producto que el cierre ajusta
 * solo; en el otro no (el control: sin apartar, ese mismo producto SÍ se ajusta).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), en una base DESECHABLE que se borra al terminar.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import type { Almacen } from './piso';
import { hayApartados } from './por-revisar';
import { DEFINICION_CLASES_ABC, DEFINICION_DIFERENCIA_MINIMA, DEFINICION_PLAZO_DIAS, DEFINICIONES_SEGUIMIENTO, LISTAS_SEGUIMIENTO } from '../seguimiento/seguimiento';
import { BusinessDefinitionsService } from '@megadulces/platform-core';
import { todayMx } from '@megadulces/platform-core';
import { Recuento13Service } from './recuento13.service';
import { correrEscenario, TENANT, type Escenario } from './simulador-de-piso.arnes-it';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('el producto apartado no se ejerce', '[ICR.8E.23]').medir ? describe : describe.skip;
const mig = (f: string) =>
  createRequire(__filename)(join(__dirname, '../../../../../../database/migrations-newdb/', f)) as { up: (k: Knex) => Promise<void> };

// El K2 de la firma y del cierre: su acta cumple y tiene diferencias contra Kepler.
const ALMACEN_K2: Almacen = {
  anaqueles: [
    { id: 'A001', niveles: [{ nivel: '1', productos: { P00001: 10, P00002: 10, P00004: 10 } }, { nivel: '2', productos: {} }] },
    { id: 'A002', niveles: [{ nivel: '1', productos: { P00003: 12 } }, { nivel: '2', productos: { P00006: 5 } }, { nivel: '3', productos: { P00005: 8 } }] },
  ],
  kepler: { P00001: 10, P00002: 10, P00003: 20, P00004: 14, P00005: 8, P00006: 5, F00001: 7 },
};
const k2 = (id: string): Escenario => ({
  id,
  semilla: 'k2-respuesta-conocida',
  almacen: ALMACEN_K2,
  contadores: 1,
  recontadores: 1,
  conducta: { fijo: { 'A001|1|P00002': 14, 'A001|1|P00004': 18, 'A002|2|P00006': null } },
});

function sesion(knex: Knex, userId: string) {
  const ctx = { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_seg' }) };
  const tk = new TenantKnexService(knex as never, ctx as never);
  const conteo = new InventoryCountService(tk as never, ctx as never, { emitFolioEvent: () => undefined } as never);
  return new Recuento13Service(tk as never, ctx as never, conteo);
}


suite('[ICR.8E.23] apartado hasta el cierre (base desechable)', () => {
  let base: BaseDesechable;
  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'apartado');
    if (!(await hayApartados(base.knex))) await base.knex.transaction((trx) => mig('20261228010000_icr_8e23_apartar_un_producto_dudoso.js').up(trx));
    // La clase ABC de prueba y la vista del seguimiento encima, como en prod (igual que `siembra.it.spec.ts`).
    await base.knex.raw('CREATE TABLE analytics.v_abc_class (tenant_id uuid, warehouse_id uuid, product_id uuid, abc_class text)');
    await base.knex.raw('GRANT SELECT ON analytics.v_abc_class TO app_runtime');
    await mig('20261209172648_icr_seg_2_vista_del_seguimiento.js').up(base.knex);
    await mig('20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js').up(base.knex);
    await mig('20261214162110_icr_rd3a_prevencion_en_el_seguimiento.js').up(base.knex);
  }, 240_000);
  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  /** Dirección contesta con un mínimo que nadie alcanza: a la lista sólo puede entrar lo que pasa a Prevención. */
  async function reglas(edgar: string) {
    const ctx = { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId: edgar, username: 'sim13_seg' }) };
    const svc = new BusinessDefinitionsService(new TenantKnexService(base.knex as never, ctx as never) as never, ctx as never);
    const valores: Record<string, unknown> = { [DEFINICION_DIFERENCIA_MINIMA]: 9_000_000, [DEFINICION_CLASES_ABC]: ['A'], [DEFINICION_PLAZO_DIAS]: 3 };
    for (const key of DEFINICIONES_SEGUIMIENTO) {
      const def = (await base.knex('platform.business_definitions').where({ key }).first('id')) as { id: string };
      await svc.actualizar(def.id, { assigned_to: edgar });
      await svc.contestar(def.id, { value: valores[key], valid_from: todayMx(), note: 'Prueba del producto apartado.' } as never);
    }
  }

  async function cerrado(id: string, apartar: boolean) {
    const r = await correrEscenario(base.knex, k2(id));
    if (!apartar) await reglas(r.contexto.usuario['edgar']);
    const { folio, usuario, productoDe } = r.contexto;
    await base.knex.raw(
      `INSERT INTO analytics.v_abc_class (tenant_id, warehouse_id, product_id, abc_class)
       SELECT i.tenant_id, c.warehouse_id, i.product_id, 'A' FROM commercial.inventory_count_items i JOIN commercial.inventory_counts c ON c.id = i.count_id WHERE i.count_id = ?`,
      [folio]);
    await base.knex('commercial.inventory_counts').where({ id: folio }).update({ captain_user_id: usuario['cap'] });
    await sesion(base.knex, usuario['cap']).firmarActa(folio, false);
    if (apartar) await sesion(base.knex, usuario['edgar']).apartar(folio, { product_id: productoDe['P00003'], motivo: 'lo vimos en otro lado' });
    await sesion(base.knex, usuario['edgar']).cerrarConAjuste(folio, true);
    const item = await base.knex('commercial.inventory_count_items').where({ count_id: folio, product_id: productoDe['P00003'] }).first();
    const lista = await base.knex('commercial.inventory_count_recounts').where({ count_id: folio, item_id: item.id }).whereIn('list', [...LISTAS_SEGUIMIENTO]);
    return { item, lista };
  }

  it('sin apartar se ajusta; apartado queda en Prevención, sin ajuste y en la lista de seguimiento', async () => {
    const control = await cerrado('K2APA', false);
    expect(control.item.close_class).toMatch(/^A/);
    expect(control.item.final_qty).not.toBeNull();
    expect(control.lista).toHaveLength(0);

    const { item, lista } = await cerrado('K2APB', true);
    expect(item.close_class).toBe('P');
    expect(item.final_qty).toBeNull();
    expect(item.set_aside_reason).toBe('lo vimos en otro lado');
    expect(lista.length).toBeGreaterThan(0);
  }, 240_000);
});
