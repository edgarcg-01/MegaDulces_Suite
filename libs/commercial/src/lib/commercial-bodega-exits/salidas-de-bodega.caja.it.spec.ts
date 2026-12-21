/**
 * `[SDB.4]` — **La salida de UNA caja, contra Postgres real** (ley 6: un endpoint que escribe no está probado hasta que
 * corrió contra una base real, con el rol de la app y con lo que manda la pantalla). Corre `SalidasDeBodegaService` de
 * verdad, cada llamada como `app_runtime` y con su tenant, dentro de UNA transacción que se revierte: no deja nada.
 *
 * Sólo corre con `TP_IT_DB` apuntando a una base LOCAL; nunca contra prod.
 * ⛔ Producto, claves y cajas INVENTADOS: el repo es público.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import type { RegistrarSalidaDeCajaRequest } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { ReceivingBoxesService } from '../commercial-receiving/receiving-boxes.service';
import { SalidasDeBodegaService } from './salidas-de-bodega.service';

const { medir, URL } = baseRealDisponible('la salida por caja no se prueba contra la base', '[SDB.4]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000e1a01';
const SUC = '98';
const SKU = 'ZZSB41';
const MIGS = [
  ['commercial', 'receiving_boxes', null, '20261215123608_pq112_12_cajas_con_numero'],
  ['commercial', 'receiving_boxes', 'request_key', '20261215134056_pq112_12_cajas_llave_del_envio'],
  ['commercial', 'bodega_exits', null, '20261220143438_sdb1_salidas_de_bodega'],
  ['commercial', 'bodega_exits', 'box_id', '20261220213119_sdb4_salida_por_caja'],
] as const;
const mig = (n: string) => createRequire(__filename)(resolvePath(__dirname, '../../../../../database/migrations-newdb', `${n}.js`)) as { up: (k: Knex) => Promise<void> };

suite('[SDB.4] la salida de una caja (Postgres real, como app_runtime, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: SalidasDeBodegaService;
  let tenantDeLaLlamada = M;
  /** Los números de las cajas sembradas, por su papel en la prueba. */
  const caja: Record<'feb' | 'mar' | 'sinFecha' | 'anulada' | 'otraSucursal' | 'otroTenant' | 'paraCancelar', string> = {} as never;
  const sacar = (numero: string, o: Partial<RegistrarSalidaDeCajaRequest> = {}): RegistrarSalidaDeCajaRequest => ({
    request_key: randomUUID(), sucursal: SUC, numero_caja: numero, ...o,
  });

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

    // Siete cajas inventadas de un producto que no existe, en una sucursal que no existe (98).
    const sembrar = async (o: { tenant?: string; sucursal?: string; caducidad?: string | null; anulada?: boolean; consecutivo: number }) => {
      const { rows: [r] } = await trx.raw(
        `INSERT INTO commercial.receiving_boxes
           (tenant_id, sucursal, sku, nombre, unidad, unidad_base, uxc, consecutivo, caducidad, dia_recepcion, color_rollo,
            estado, anulada_at, anulada_by, anulada_motivo, created_by)
         VALUES (?, ?, ?, 'DULCE DE PRUEBA CAJAS', 'CJA', 'PZA', 24, ?, ?::date, '2026-12-16', 'AMARILLO',
                 ?, ?, ?, ?, 'recibe_prueba')
         RETURNING numero::text AS numero`,
        [
          o.tenant ?? M, o.sucursal ?? SUC, SKU, o.consecutivo, o.caducidad === undefined ? '2027-02-28' : o.caducidad,
          o.anulada ? 'anulada' : 'vigente', o.anulada ? new Date() : null, o.anulada ? 'recibe_prueba' : null,
          o.anulada ? 'Etiqueta repetida' : null,
        ],
      );
      return String(r.numero);
    };
    caja.feb = await sembrar({ consecutivo: 1, caducidad: '2027-02-28' });
    caja.mar = await sembrar({ consecutivo: 2, caducidad: '2027-03-31' });
    caja.sinFecha = await sembrar({ consecutivo: 3, caducidad: null });
    caja.anulada = await sembrar({ consecutivo: 4, anulada: true });
    caja.otraSucursal = await sembrar({ consecutivo: 5, sucursal: '97' });
    caja.otroTenant = await sembrar({ consecutivo: 6, tenant: OTRO });
    caja.paraCancelar = await sembrar({ consecutivo: 7, caducidad: '2027-03-31' });

    const tk = {
      run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction(async (sp) => {
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenantDeLaLlamada]);
        const r = await fn(sp);
        await sp.raw(`RESET ROLE`);
        return r;
      }),
    };
    const ctx = {
      requireTenantId: () => tenantDeLaLlamada,
      get: () => ({ tenantId: tenantDeLaLlamada, userId: 'u-prueba', username: 'almacen_prueba' }),
    };
    const scope = {
      current: async () => ({}),
      canRead: () => true,
      canWrite: () => true,
      assertCanRead: async () => undefined,
      assertCanWrite: async () => undefined,
    };
    const cajas = new ReceivingBoxesService(tk as never, ctx as never, scope as never);
    svc = new SalidasDeBodegaService(tk as never, ctx as never, scope as never, cajas);
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('⭐ la caja sale con SU caducidad y sus piezas, sin que nadie capture nada', async () => {
    // [SDB.5] La de febrero sigue en bodega: sin «sacar de todos modos», marzo avisa (se prueba en la suite de SDB.5).
    const r = await svc.registrarCaja(sacar(caja.mar, { skip_older: true }));
    expect(r.repetido).toBe(false);
    expect(r.salida).toMatchObject({
      sucursal: SUC, sku: SKU, nombre: 'DULCE DE PRUEBA CAJAS', unidad: 'CJA', unidad_base: 'PZA', factor: 24, cantidad: 1,
      piezas: 24, caducidad: '2027-03-31', sin_caducidad: false, numero_caja: caja.mar, estado: 'registrada',
      registrada_por: 'almacen_prueba',
    });
    // La de febrero sigue en bodega: se sabe cuál salió.
    const { rows } = await trx.raw(
      `SELECT b.numero::text AS numero FROM commercial.receiving_boxes b
        WHERE b.sku = ? AND b.estado = 'vigente' AND b.sucursal = ?
          AND NOT EXISTS (SELECT 1 FROM commercial.bodega_exits e WHERE e.box_id = b.id AND e.estado = 'registrada')
        ORDER BY b.numero`,
      [SKU, SUC],
    );
    expect(rows.map((x: { numero: string }) => x.numero)).toContain(caja.feb);
    expect(rows.map((x: { numero: string }) => x.numero)).not.toContain(caja.mar);
  });

  it('la misma llave dos veces no duplica (el lector que lee dos veces, la red que reintenta)', async () => {
    const llave = randomUUID();
    const uno = await svc.registrarCaja(sacar(caja.feb, { request_key: llave }));
    const dos = await svc.registrarCaja(sacar(caja.feb, { request_key: llave }));
    expect(dos).toMatchObject({ repetido: true, salida: { id: uno.salida.id, numero_caja: caja.feb } });
    const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.bodega_exits WHERE request_key = ?`, [llave]);
    expect(rows[0].n).toBe(1);
  });

  it('⭐ una caja que ya salió no sale otra vez: dice cuándo y quién la sacó', async () => {
    await expect(svc.registrarCaja(sacar(caja.feb))).rejects.toThrow(/ya salió el \d{2}\/\d{2} a las \d{2}:\d{2}; la registró almacen_prueba/);
  });

  it('cancelar la salida devuelve la caja a bodega, y puede volver a salir', async () => {
    const r = await svc.registrarCaja(sacar(caja.paraCancelar));
    await svc.cancelar(r.salida.id, 'Se escaneó la caja equivocada');
    const otra = await svc.registrarCaja(sacar(caja.paraCancelar));
    expect(otra.salida).toMatchObject({ numero_caja: caja.paraCancelar, estado: 'registrada' });
    expect(otra.salida.id).not.toBe(r.salida.id);
  });

  it('la caja que se recibió sin caducidad sale «sin fecha», declarado, nunca inventado', async () => {
    const r = await svc.registrarCaja(sacar(caja.sinFecha));
    expect(r.salida).toMatchObject({ caducidad: null, sin_caducidad: true, numero_caja: caja.sinFecha });
  });

  it('no sale la caja anulada, ni la de otra sucursal, ni una etiqueta que no existe, ni algo que no es etiqueta', async () => {
    await expect(svc.registrarCaja(sacar(caja.anulada))).rejects.toThrow(/se anuló/);
    await expect(svc.registrarCaja(sacar(caja.otraSucursal))).rejects.toThrow(/está en .*, no en/);
    await expect(svc.registrarCaja(sacar('4999999998'))).rejects.toThrow(/no es de ninguna caja/);
    await expect(svc.registrarCaja(sacar('7500000000017'))).rejects.toThrow(/no es el número de una etiqueta/);
  });

  it('la caja de otro tenant no existe para éste', async () => {
    await expect(svc.registrarCaja(sacar(caja.otroTenant))).rejects.toThrow(/no es de ninguna caja/);
  });

  it('la lista del día dice el número de cada caja que salió', async () => {
    const r = await svc.delDia(SUC);
    const porCaja = r.salidas.filter((s) => s.numero_caja);
    expect(porCaja.map((s) => s.numero_caja)).toEqual(expect.arrayContaining([caja.mar, caja.feb, caja.sinFecha]));
  });

  it('⭐ la base no deja dos salidas vivas de la misma caja, ni una salida por caja de más de una', async () => {
    const { rows: [viva] } = await trx.raw(
      `SELECT box_id, request_key FROM commercial.bodega_exits e
        WHERE e.estado = 'registrada' AND e.box_id = (SELECT id FROM commercial.receiving_boxes WHERE numero = ?::bigint)`,
      [caja.mar],
    );
    const { rows: [libre] } = await trx.raw(`SELECT id FROM commercial.receiving_boxes WHERE numero = ?::bigint`, [caja.anulada]);
    const insertar = (cantidad: number, boxId: string) => trx.transaction(async (sp) => sp.raw(
      `INSERT INTO commercial.bodega_exits (tenant_id, sucursal, sku, unidad, unidad_base, factor, cantidad, piezas,
         caducidad, sin_caducidad, dia, request_key, box_id, created_by)
       VALUES (?, ?, ?, 'CJA', 'PZA', 24, ?, ?, '2027-03-31', false, '2026-12-20', ?, ?, 'a_mano')`,
      [M, SUC, SKU, cantidad, 24 * cantidad, randomUUID(), boxId],
    ));
    await expect(insertar(1, viva.box_id)).rejects.toThrow(/ux_bodega_exits_caja_viva/);
    await expect(insertar(2, libre.id)).rejects.toThrow(/bodega_exits_caja_es_una/);
  });

  it('la app no puede cambiar a qué caja apunta una salida', async () => {
    const { rows: [s] } = await trx.raw(`SELECT id FROM commercial.bodega_exits WHERE box_id IS NOT NULL LIMIT 1`);
    const como = (sql: string) => trx.transaction(async (sp) => {
      await sp.raw(`SET LOCAL ROLE app_runtime`);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      await sp.raw(sql, [s.id]);
    });
    await expect(como(`UPDATE commercial.bodega_exits SET box_id = NULL WHERE id = ?`)).rejects.toThrow(/permission denied|permiso denegado/);
  });
});
