/**
 * `[SDB.5]` — **Qué queda en bodega, y la más vieja primero, contra Postgres real** (ley 6). Corre `SalidasDeBodegaService`
 * de verdad, cada llamada como `app_runtime` y con su tenant, dentro de UNA transacción que se revierte: no deja nada.
 *
 * El caso de Edgar (2026-12-20): cajas de febrero y de marzo del mismo producto; se tiene que saber cuántas quedan de
 * cada una, y sacar una de marzo habiendo de febrero avisa antes de registrar.
 *
 * Sólo corre con `TP_IT_DB` apuntando a una base LOCAL; nunca contra prod.
 * ⛔ Producto, claves y cajas INVENTADOS: el repo es público.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { HAY_UNA_MAS_VIEJA, type CajasPorCaducidad, type RegistrarSalidaDeCajaRequest } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { ReceivingBoxesService } from '../commercial-receiving/receiving-boxes.service';
import { SalidasDeBodegaService } from './salidas-de-bodega.service';

const { medir, URL } = baseRealDisponible('la más vieja primero no se prueba contra la base', '[SDB.5]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = '96';
const ORIGEN = '95';
const SKU = 'ZZSB51';
const MIGS = [
  ['commercial', 'receiving_boxes', null, '20261215123608_pq112_12_cajas_con_numero'],
  ['commercial', 'receiving_boxes', 'request_key', '20261215134056_pq112_12_cajas_llave_del_envio'],
  ['commercial', 'bodega_exits', null, '20261220143438_sdb1_salidas_de_bodega'],
  ['commercial', 'bodega_exits', 'box_id', '20261220213119_sdb4_salida_por_caja'],
  ['commercial', 'bodega_exits', 'skipped_box_id', '20261221091323_sdb5_la_mas_vieja_primero'],
] as const;
const mig = (n: string) => createRequire(__filename)(resolvePath(__dirname, '../../../../../database/migrations-newdb', `${n}.js`)) as { up: (k: Knex) => Promise<void> };

/** El 409 de la más vieja, tal como lo arma el servidor. */
const cuerpo = (e: unknown) => (e as { getResponse?: () => unknown }).getResponse?.() as Record<string, unknown>;

suite('[SDB.5] qué queda en bodega y la más vieja primero (Postgres real, como app_runtime, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: SalidasDeBodegaService;
  const caja: Record<'feb1' | 'feb2' | 'mar1' | 'mar2' | 'sinFecha' | 'llegoPorTraspaso' | 'seFuePorTraspaso', string> = {} as never;
  const sacar = (numero: string, o: Partial<RegistrarSalidaDeCajaRequest> = {}): RegistrarSalidaDeCajaRequest => ({
    request_key: randomUUID(), sucursal: SUC, numero_caja: numero, ...o,
  });
  const grupos = async (): Promise<CajasPorCaducidad[]> => (await svc.enBodega(SUC, SKU)).grupos;
  const salidasDe = async (numero: string) => {
    const { rows } = await trx.raw(
      `SELECT count(*)::int AS n FROM commercial.bodega_exits e
        WHERE e.box_id = (SELECT id FROM commercial.receiving_boxes WHERE numero = ?::bigint)`, [numero]);
    return rows[0].n as number;
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    for (const [esquema, tabla, columna, nombre] of MIGS) {
      const falta = columna
        ? !(await trx.schema.withSchema(esquema).hasColumn(tabla, columna))
        : !(await trx.schema.withSchema(esquema).hasTable(tabla));
      if (falta) await mig(nombre).up(trx);
    }
    // El evento «traspasada» ([PQ.199]) es el que dice dónde está una caja. Si esta base no lo tiene todavía, se agrega
    // aquí con la misma restricción que deja su migración (dentro de la transacción que se revierte).
    const { rows: [ck] } = await trx.raw(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint
      WHERE conrelid = 'commercial.receiving_box_events'::regclass AND conname = 'receiving_box_events_evento_check'`);
    if (!String(ck?.d ?? '').includes('traspasada')) {
      await trx.raw(`ALTER TABLE commercial.receiving_box_events DROP CONSTRAINT IF EXISTS receiving_box_events_evento_check`);
      await trx.raw(`ALTER TABLE commercial.receiving_box_events ADD CONSTRAINT receiving_box_events_evento_check
        CHECK (evento = ANY (ARRAY['impresa'::text, 'reimpresa'::text, 'caducidad_corregida'::text, 'anulada'::text, 'traspasada'::text]))`);
    }

    // Cajas inventadas de un producto que no existe, en sucursales que no existen (95 y 96).
    const sembrar = async (consecutivo: number, caducidad: string | null, sucursal = SUC) => {
      const { rows: [r] } = await trx.raw(
        `INSERT INTO commercial.receiving_boxes
           (tenant_id, sucursal, sku, nombre, unidad, unidad_base, uxc, consecutivo, caducidad, dia_recepcion, color_rollo,
            estado, created_by)
         VALUES (?, ?, ?, 'DULCE DE PRUEBA FEBRERO Y MARZO', 'CJA', 'PZA', 12, ?, ?::date, '2026-12-16', 'AMARILLO', 'vigente', 'recibe_prueba')
         RETURNING id, numero::text AS numero`,
        [M, sucursal, SKU, consecutivo, caducidad],
      );
      return r as { id: string; numero: string };
    };
    const traspasar = async (boxId: string, de: string, a: string) => trx.raw(
      `INSERT INTO commercial.receiving_box_events (tenant_id, box_id, evento, antes, despues, created_by)
       VALUES (?, ?, 'traspasada', ?::jsonb, ?::jsonb, 'recibe_prueba')`,
      [M, boxId, JSON.stringify({ sucursal: de }), JSON.stringify({ sucursal: a })],
    );
    caja.feb1 = (await sembrar(1, '2027-02-28')).numero;
    caja.feb2 = (await sembrar(2, '2027-02-28')).numero;
    caja.mar1 = (await sembrar(3, '2027-03-31')).numero;
    caja.mar2 = (await sembrar(4, '2027-03-31')).numero;
    caja.sinFecha = (await sembrar(5, null)).numero;
    // Una de marzo que se recibió en la 95 y se traspasó a la 96: está en la 96.
    const llego = await sembrar(6, '2027-03-31', ORIGEN);
    await traspasar(llego.id, ORIGEN, SUC);
    caja.llegoPorTraspaso = llego.numero;
    // Una de ENERO que se recibió en la 96 y se fue a la 95: ya no está en la 96, y no cuenta como «más vieja».
    const sefue = await sembrar(7, '2027-01-31');
    await traspasar(sefue.id, SUC, ORIGEN);
    caja.seFuePorTraspaso = sefue.numero;

    const tk = {
      run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction(async (sp) => {
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        const r = await fn(sp);
        await sp.raw(`RESET ROLE`);
        return r;
      }),
    };
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: 'u-prueba', username: 'almacen_prueba' }) };
    const scope = {
      current: async () => ({}), canRead: () => true, canWrite: () => true,
      assertCanRead: async () => undefined, assertCanWrite: async () => undefined,
    };
    const cajas = new ReceivingBoxesService(tk as never, ctx as never, scope as never);
    svc = new SalidasDeBodegaService(tk as never, ctx as never, scope as never, cajas);
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('⭐ lo que queda en bodega, por caducidad: la más vieja primero, «sin fecha» al final; cuenta la que llegó por traspaso y no la que se fue', async () => {
    expect(await grupos()).toEqual([
      { caducidad: '2027-02-28', cajas: 2 },
      { caducidad: '2027-03-31', cajas: 3 },
      { caducidad: null, cajas: 1 },
    ]);
    expect((await svc.enBodega(SUC, SKU)).total).toBe(6);
  });

  it('sacar la más vieja no avisa, y la cuenta baja en ESA caducidad (entraron − salieron)', async () => {
    const r = await svc.registrarCaja(sacar(caja.feb1));
    expect(r.salida).toMatchObject({ numero_caja: caja.feb1, caducidad: '2027-02-28', numero_caja_mas_vieja: null });
    expect(r.quedan).toEqual([
      { caducidad: '2027-02-28', cajas: 1 },
      { caducidad: '2027-03-31', cajas: 3 },
      { caducidad: null, cajas: 1 },
    ]);
  });

  it('⭐ sacar una de marzo habiendo de febrero AVISA y no registra nada', async () => {
    let error: unknown;
    try {
      await svc.registrarCaja(sacar(caja.mar1));
    } catch (e) {
      error = e;
    }
    expect((error as { getStatus?: () => number })?.getStatus?.()).toBe(409);
    expect(cuerpo(error)).toMatchObject({
      codigo: HAY_UNA_MAS_VIEJA,
      mas_vieja: { numero: caja.feb2, caducidad: '2027-02-28' },
      mas_viejas: 1,
      caducidad_escaneada: '2027-03-31',
    });
    expect(String(cuerpo(error).mensaje)).toMatch(/la \d+ caduca el 28\/02\/2027, y ésta el 31\/03\/2027/);
    expect(await salidasDe(caja.mar1)).toBe(0);
  });

  it('⭐ «sacar ésta de todos modos», con la MISMA llave del aviso: sale y la salida dice cuál más vieja dejó', async () => {
    const llave = randomUUID();
    await expect(svc.registrarCaja(sacar(caja.mar1, { request_key: llave }))).rejects.toThrow();
    const r = await svc.registrarCaja(sacar(caja.mar1, { request_key: llave, skip_older: true }));
    expect(r.salida).toMatchObject({ numero_caja: caja.mar1, numero_caja_mas_vieja: caja.feb2, estado: 'registrada' });
    expect(r.quedan?.find((g) => g.caducidad === '2027-03-31')?.cajas).toBe(2);
    // La lista del día también lo dice.
    const dia = await svc.delDia(SUC);
    expect(dia.salidas.find((s) => s.numero_caja === caja.mar1)?.numero_caja_mas_vieja).toBe(caja.feb2);
  });

  it('una caja «sin fecha» no se compara: sale sin aviso aunque haya de febrero', async () => {
    const r = await svc.registrarCaja(sacar(caja.sinFecha));
    expect(r.salida).toMatchObject({ numero_caja: caja.sinFecha, sin_caducidad: true, numero_caja_mas_vieja: null });
  });

  it('cancelar una salida devuelve la caja a la cuenta; la de enero que se fue por traspaso nunca cuenta como más vieja', async () => {
    const feb2 = await svc.registrarCaja(sacar(caja.feb2));
    expect(feb2.salida.numero_caja_mas_vieja).toBeNull();
    // Ya no queda febrero en la 96: marzo sale sin aviso (la de enero está en la 95).
    const mar2 = await svc.registrarCaja(sacar(caja.mar2));
    expect(mar2.salida.numero_caja_mas_vieja).toBeNull();
    await svc.cancelar(mar2.salida.id, 'Prueba: se devolvió a bodega');
    await svc.cancelar(feb2.salida.id, 'Prueba: se devolvió a bodega');
    expect(await grupos()).toEqual([
      { caducidad: '2027-02-28', cajas: 1 },
      { caducidad: '2027-03-31', cajas: 2 },
    ]);
    // Con febrero de vuelta, marzo vuelve a avisar.
    const aviso = await svc.registrarCaja(sacar(caja.llegoPorTraspaso)).then(() => null, (e) => cuerpo(e));
    expect(aviso).toMatchObject({ codigo: HAY_UNA_MAS_VIEJA, mas_vieja: { numero: caja.feb2 } });
  });

  it('la base no deja marcar una «más vieja» en una salida que no es de caja, ni la misma caja', async () => {
    const { rows: [b] } = await trx.raw(`SELECT id FROM commercial.receiving_boxes WHERE numero = ?::bigint`, [caja.feb1]);
    const insertar = (boxId: string | null) => trx.transaction(async (sp) => sp.raw(
      `INSERT INTO commercial.bodega_exits (tenant_id, sucursal, sku, unidad, unidad_base, factor, cantidad, piezas,
         caducidad, sin_caducidad, dia, request_key, box_id, skipped_box_id, created_by)
       VALUES (?, ?, ?, 'CJA', 'PZA', 12, 1, 12, '2027-03-31', false, '2026-12-21', ?, ?, ?, 'a_mano')`,
      [M, SUC, SKU, randomUUID(), boxId, b.id],
    ));
    await expect(insertar(null)).rejects.toThrow(/bodega_exits_mas_vieja_es_de_caja/);
    await expect(insertar(b.id)).rejects.toThrow(/bodega_exits_mas_vieja_es_de_caja/);
  });

  it('la app no puede cambiar cuál caja más vieja quedó', async () => {
    const { rows: [s] } = await trx.raw(`SELECT id FROM commercial.bodega_exits WHERE skipped_box_id IS NOT NULL LIMIT 1`);
    const como = () => trx.transaction(async (sp) => {
      await sp.raw(`SET LOCAL ROLE app_runtime`);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      await sp.raw(`UPDATE commercial.bodega_exits SET skipped_box_id = NULL WHERE id = ?`, [s.id]);
    });
    await expect(como()).rejects.toThrow(/permission denied|permiso denegado/);
  });
});
