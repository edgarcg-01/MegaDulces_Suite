/**
 * `[ICR.SEG.1.0]` **Cerrar o cancelar un folio cancela sus recuentos vivos, y el motor no los revive**, contra una base
 * real (ley 6).
 *
 * Medido en prod el 2026-12-09: Abastos (INV-2026-00027) se cerró con 2,284 recuentos vivos, 21 tomados por alguien, y
 * un folio cancelado conservaba 181. Nadie los podía hacer, pero vivos se leen como trabajo pendiente y se mezclan con
 * el seguimiento después del inventario. Esta prueba ejerce los caminos con los mismos métodos de los endpoints:
 *  · `Recuento13Service.cerrarConAjuste` (el cierre del 13+13),
 *  · `reconciliar13` después del cierre (el motor no debe volver a pedirlos), y
 *  · `InventoryCountService.cancel` (cancelar el folio), y
 *  · la migración `20261209181259`, que limpia los que quedaron vivos antes de este cambio.
 *
 * El control con respuesta conocida: antes de cerrar se siembran dos recuentos vivos (uno pendiente y uno tomado por
 * alguien) copiando un recuento del mismo folio. El testigo de que los canceló el cierre, y no el motor, es el motivo:
 * el motor cancela con el suyo («la reconstrucción del folio ya no la pide»).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), en una base DESECHABLE que se borra al terminar.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import type { Almacen } from './piso';
import { MOTIVO_FOLIO_CANCELADO, MOTIVO_FOLIO_CERRADO, reconciliar13 } from './reconciliador';
import { Recuento13Service } from './recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from './simulador-de-piso.arnes-it';

const URL = process.env.TP_IT_DB ?? '';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.SEG.1.0] NO MEDIDO: sin TP_IT_DB no se ejerce que el cierre cancele los recuentos vivos.');

// El K2 de la firma y del cierre: su acta cumple y tiene diferencias contra Kepler, así que deja recuentos.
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

function servicios(knex: Knex, userId: string) {
  const ctx = { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_seg10' }) };
  const tk = new TenantKnexService(knex as never, ctx as never);
  const conteo = new InventoryCountService(tk as never, ctx as never, { emitFolioEvent: () => undefined } as never);
  return { conteo, recuento: new Recuento13Service(tk as never, ctx as never, conteo) };
}

const VIVOS = ['pendiente', 'tomada'];
const MIGRACION = '../../../../../../database/migrations-newdb/20261209181259_icr_seg_10_recuentos_vivos_de_folios_cerrados.js';
const migracion = () => createRequire(__filename)(resolvePath(__dirname, MIGRACION)) as { up: (k: Knex) => Promise<void> };

/**
 * Siembra un recuento pendiente y uno tomado por `quien`, copiando un recuento del folio sobre un producto que no
 * tiene uno vivo en esa lista (`uq_inv_recounts_13_viva_producto`). Devuelve sus ids.
 */
async function sembrarVivos(knex: Knex, countId: string, quien: string): Promise<string[]> {
  const ids: string[] = [];
  for (const [status, tomadoPor] of [['pendiente', null], ['tomada', quien]] as const) {
    const { rows } = await knex.raw(
      `INSERT INTO commercial.inventory_count_recounts
       SELECT (jsonb_populate_record(r, jsonb_build_object(
                 'id', gen_random_uuid(), 'status', ?::text, 'taken_by', ?::uuid,
                 'taken_at', CASE WHEN ?::uuid IS NULL THEN NULL ELSE now() END,
                 'item_id', i.id, 'product_id', i.product_id,
                 'result', NULL, 'quantity', NULL, 'recounted_by', NULL, 'recounted_at', NULL,
                 'cancel_reason', NULL, 'parent_id', NULL, 'note', 'SIM sembrado por ICR.SEG.1.0'))).*
         FROM commercial.inventory_count_recounts r
         JOIN commercial.inventory_count_items i ON i.count_id = r.count_id
        WHERE r.count_id = ?
          AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_recounts v
                           WHERE v.count_id = r.count_id AND v.list = r.list AND v.item_id = i.id
                             AND v.status IN ('pendiente', 'tomada'))
        ORDER BY r.created_at, i.id LIMIT 1
       RETURNING id`,
      [status, tomadoPor, tomadoPor, countId],
    );
    expect(rows.length, 'el folio no tiene ningún recuento que copiar: el escenario no sirve de control').toBe(1);
    ids.push(rows[0].id as string);
  }
  return ids;
}

async function vivosDe(knex: Knex, countId: string): Promise<number> {
  const [{ n }] = await knex('commercial.inventory_count_recounts').where({ count_id: countId }).whereIn('status', VIVOS).count<{ n: string }[]>({ n: '*' });
  return Number(n);
}

suite('[ICR.SEG.1.0] Cerrar o cancelar un folio cancela sus recuentos vivos (base desechable)', () => {
  let base: BaseDesechable;
  let cerrar: ResultadoDelPiso;
  let cancelar: ResultadoDelPiso;
  let sembradosCierre: string[];
  let sembradosCancelar: string[];
  let hechosAntes: number;
  let viejo: ResultadoDelPiso;
  let abierto: ResultadoDelPiso;
  let sembradosViejo: string[];
  let sembradosAbierto: string[];

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'seg10');
    cerrar = await correrEscenario(base.knex, k2('K2SEG10'));
    await base.knex('commercial.inventory_counts').where({ id: cerrar.contexto.folio }).update({ captain_user_id: cerrar.contexto.usuario['cap'] });
    await servicios(base.knex, cerrar.contexto.usuario['cap']).recuento.firmarActa(cerrar.contexto.folio, false);
    sembradosCierre = await sembrarVivos(base.knex, cerrar.contexto.folio, cerrar.contexto.usuario['cap']);
    const [{ n }] = await base.knex('commercial.inventory_count_recounts').where({ count_id: cerrar.contexto.folio, status: 'hecha' }).count<{ n: string }[]>({ n: '*' });
    hechosAntes = Number(n);

    cancelar = await correrEscenario(base.knex, k2('K2SEG10C'));
    sembradosCancelar = await sembrarVivos(base.knex, cancelar.contexto.folio, cancelar.contexto.usuario['cap']);

    // Lo que dejó el código de antes: un folio cancelado con recuentos vivos, y otro que se sigue contando.
    viejo = await correrEscenario(base.knex, k2('K2SEG10V'));
    sembradosViejo = await sembrarVivos(base.knex, viejo.contexto.folio, viejo.contexto.usuario['cap']);
    await base.knex('commercial.inventory_counts').where({ id: viejo.contexto.folio }).update({ status: 'cancelled', closed_at: base.knex.fn.now() });
    abierto = await correrEscenario(base.knex, k2('K2SEG10A'));
    sembradosAbierto = await sembrarVivos(base.knex, abierto.contexto.folio, abierto.contexto.usuario['cap']);
  }, 420_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('punto de partida: los dos folios tienen recuentos vivos', async () => {
    expect(await vivosDe(base.knex, cerrar.contexto.folio)).toBeGreaterThanOrEqual(2);
    expect(await vivosDe(base.knex, cancelar.contexto.folio)).toBeGreaterThanOrEqual(2);
  });

  it('cerrar el 13+13 cancela los vivos con su motivo, conserva quién lo tenía tomado y no toca los hechos', async () => {
    const edgar = cerrar.contexto.usuario['edgar'];
    const res = await servicios(base.knex, edgar).recuento.cerrarConAjuste(cerrar.contexto.folio, true);
    expect(res.status).toBe('reconciled');
    expect(await vivosDe(base.knex, cerrar.contexto.folio)).toBe(0);

    const sembrados = await base.knex('commercial.inventory_count_recounts').whereIn('id', sembradosCierre)
      .select('id', 'status', 'cancel_reason', 'taken_by', 'updated_by');
    expect(sembrados).toHaveLength(2);
    for (const x of sembrados) {
      expect(x.status).toBe('cancelada');
      expect(x.cancel_reason).toBe(MOTIVO_FOLIO_CERRADO); // lo canceló el cierre, no el motor
      expect(x.updated_by).toBe(edgar);
    }
    expect(sembrados.find((x) => x.id === sembradosCierre[1])!.taken_by).toBe(cerrar.contexto.usuario['cap']);

    const [{ n }] = await base.knex('commercial.inventory_count_recounts').where({ count_id: cerrar.contexto.folio, status: 'hecha' }).count<{ n: string }[]>({ n: '*' });
    expect(Number(n)).toBe(hechosAntes);
  });

  it('el motor no escribe en un folio cerrado, ni cuando la base perdió una tarea que el modelo espera', async () => {
    // Las tareas que el cierre canceló el modelo las ve canceladas y no las vuelve a pedir. Para que el candado tenga
    // algo que frenar, la base pierde un recuento HECHO: el modelo lo vuelve a pedir y, sin el candado, el motor lo crea.
    const [{ n: borradas }] = (await base.knex.raw(
      `WITH x AS (DELETE FROM commercial.inventory_count_recounts
                   WHERE id = (SELECT id FROM commercial.inventory_count_recounts
                                WHERE count_id = ? AND status = 'hecha' ORDER BY created_at LIMIT 1)
                  RETURNING 1)
       SELECT count(*)::int AS n FROM x`,
      [cerrar.contexto.folio])).rows as { n: number }[];
    expect(borradas, 'el folio no tiene ningún recuento hecho: el escenario no sirve de control').toBe(1);

    const res = await base.knex.transaction((trx) => reconciliar13(trx, cerrar.contexto.folio, cerrar.contexto.usuario['edgar']));
    expect(res.insertadas).toBe(0);
    expect(res.canceladas).toBe(0);
    expect(res.no_modelado).toContain('folio cerrado: el motor ya no reparte');
    expect(await vivosDe(base.knex, cerrar.contexto.folio)).toBe(0);
  });

  it('la migración limpia los vivos de un folio ya cancelado, no toca un folio abierto y repetirla no cambia nada', async () => {
    const abiertoAntes = await vivosDe(base.knex, abierto.contexto.folio);
    expect(await vivosDe(base.knex, viejo.contexto.folio)).toBeGreaterThanOrEqual(2);

    await base.knex.transaction((trx) => migracion().up(trx));
    expect(await vivosDe(base.knex, viejo.contexto.folio)).toBe(0);
    const viejos = await base.knex('commercial.inventory_count_recounts').whereIn('id', sembradosViejo).orderBy('status')
      .select('id', 'status', 'cancel_reason', 'taken_by', 'updated_by');
    for (const x of viejos) {
      expect(x.status).toBe('cancelada');
      expect(x.cancel_reason).toBe(MOTIVO_FOLIO_CANCELADO);
      expect(x.updated_by).toBeNull();
    }
    expect(viejos.find((x) => x.id === sembradosViejo[1])!.taken_by).toBe(viejo.contexto.usuario['cap']);

    // El control: el folio que se sigue contando conserva sus vivos, los sembrados incluidos.
    expect(await vivosDe(base.knex, abierto.contexto.folio)).toBe(abiertoAntes);
    const abiertos = await base.knex('commercial.inventory_count_recounts').whereIn('id', sembradosAbierto).pluck('status');
    expect(abiertos.sort()).toEqual(['pendiente', 'tomada']);

    // Idempotente: la segunda vez no encuentra nada que cancelar.
    const [{ n: antes }] = await base.knex('commercial.inventory_count_recounts').where({ status: 'cancelada' }).count<{ n: string }[]>({ n: '*' });
    await base.knex.transaction((trx) => migracion().up(trx));
    const [{ n: despues }] = await base.knex('commercial.inventory_count_recounts').where({ status: 'cancelada' }).count<{ n: string }[]>({ n: '*' });
    expect(Number(despues)).toBe(Number(antes));
  });

  it('cancelar el folio cancela sus vivos con su motivo', async () => {
    const edgar = cancelar.contexto.usuario['edgar'];
    const res = await servicios(base.knex, edgar).conteo.cancel(cancelar.contexto.folio, 'SIM prueba ICR.SEG.1.0: el folio se abandona');
    expect(res.status).toBe('cancelled');
    expect(await vivosDe(base.knex, cancelar.contexto.folio)).toBe(0);
    const motivos = await base.knex('commercial.inventory_count_recounts').whereIn('id', sembradosCancelar).pluck('cancel_reason');
    expect(motivos).toEqual([MOTIVO_FOLIO_CANCELADO, MOTIVO_FOLIO_CANCELADO]);

    const motor = await base.knex.transaction((trx) => reconciliar13(trx, cancelar.contexto.folio, edgar));
    expect(motor.insertadas).toBe(0);
    expect(motor.no_modelado).toContain('folio cancelado: el motor ya no reparte');
  });
});
