/**
 * `[PDV.R0]` Prueba de INTEGRACIÓN del libro de la caja contra Postgres real, como `app_runtime`, en una transacción
 * que se revierte. Ejerce lo que el protocolo promete y lo que la base garantiza: repetir no duplica, desordenado se
 * acomoda, cada forma de alterar o suplantar se rechaza con su motivo, un evento no se edita ni se borra (ni siendo el
 * dueño de la tabla) y desde lo guardado se recalcula la huella sin el código.
 *
 * Los valores esperados salen de la construcción de la prueba (qué se mandó y en qué orden), no del código que se prueba.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import {
  PROTOCOLO_CAJA_VERSION, marcaDeAgua, textoParaHuella, type EventoCaja, type EventoSinHuella, type RespuestaLoteCaja,
} from '@megadulces/contracts/pos/protocolo-caja';
import { estadoDeCaja, huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = '04';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[PDV.R0] NO MEDIDO: sin TP_IT_DB la prueba del libro de la caja no corre.');

/** El código de la excepción de Nest, o el de Postgres, de lo que falló dentro de un SAVEPOINT; 200 si no falló. */
async function status(trx: Knex.Transaction, fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<number | string> {
  try {
    await trx.transaction(async (sp) => { await fn(sp); });
    return 200;
  } catch (e) {
    const x = e as { getStatus?: () => number; code?: string; message: string };
    return typeof x.getStatus === 'function' ? x.getStatus() : (x.code ?? x.message);
  }
}

const sellar = (e: EventoSinHuella): EventoCaja => ({ ...e, hash: huellaDe(textoParaHuella(e)) });

/** Una caja de prueba que arma eventos encadenados como lo hará la caja real (R1). */
function cajaDePrueba(deviceId: string, suc = SUC) {
  const hechos: EventoCaja[] = [];
  const armar = (seq: number, prev: string | null, payload: Record<string, unknown> = { n: seq }): EventoCaja => sellar({
    v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: deviceId, seq, kind: 'renglon_agregado',
    occurred_at: `2026-12-01T10:${String(seq % 60).padStart(2, '0')}:00-06:00`, warehouse_code: suc,
    actor: 'CAJERA1', authorized_by: null, payload, prev_hash: prev,
  });
  return {
    hechos,
    /** El siguiente evento legítimo de la cadena. */
    siguiente(payload?: Record<string, unknown>): EventoCaja {
      const e = armar(hechos.length + 1, hechos.at(-1)?.hash ?? null, payload);
      hechos.push(e);
      return e;
    },
    armar,
  };
}

const estados = (r: RespuestaLoteCaja) => r.resultados.map((x) => (x.estado === 'rechazado' ? `rechazado:${x.motivo}` : x.estado));

suite('[PDV.R0] libro de la caja contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const dev = randomUUID();
  const caja = cajaDePrueba(dev);
  const subir = (eventos: unknown[], deviceId = dev) => ingerirLoteCaja(trx, { tenantId: M, deviceId, eventos, subidoPor: 'CAJERA1' });
  const cuantos = async () => Number((await trx('commercial.pos_events').where({ device_id: dev }).count({ n: '*' }))[0].n);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('control: una caja sin registrar rechaza todo y su marca es 0', async () => {
    const r = await subir([caja.armar(1, null)]);
    expect(estados(r)).toEqual(['rechazado:dispositivo_no_registrado']);
    expect(r).toMatchObject({ marca: 0, max: 0, huecos: [] });
  });

  it('registrar es idempotente; la misma caja en OTRA sucursal se rechaza (409)', async () => {
    expect(await registrarDispositivo(trx, { tenantId: M, deviceId: dev, warehouseCode: SUC, label: 'Caja IT', registradoPor: 'ENCARGADA' })).toEqual({ nuevo: true });
    expect(await registrarDispositivo(trx, { tenantId: M, deviceId: dev, warehouseCode: SUC, label: 'Caja IT', registradoPor: 'ENCARGADA' })).toEqual({ nuevo: false });
    expect(await status(trx, (sp) => registrarDispositivo(sp, { tenantId: M, deviceId: dev, warehouseCode: '07', label: 'x', registradoPor: 'x' }))).toBe(409);
  });

  it('un lote 1…3 entra entero y la marca llega a 3', async () => {
    const r = await subir([caja.siguiente(), caja.siguiente(), caja.siguiente()]);
    expect(estados(r)).toEqual(['nuevo', 'nuevo', 'nuevo']);
    expect(r).toMatchObject({ marca: 3, max: 3, huecos: [] });
  });

  it('repetir el MISMO lote no duplica: tres «duplicado» y siguen siendo 3 filas', async () => {
    const r = await subir(caja.hechos.slice(0, 3));
    expect(estados(r)).toEqual(['duplicado', 'duplicado', 'duplicado']);
    expect(await cuantos()).toBe(3);
  });

  it('desordenado: el 5 antes que el 4 entra, la marca se queda en 3 y nombra el hueco; al llegar el 4 sube a 5', async () => {
    const e4 = caja.siguiente(), e5 = caja.siguiente();
    let r = await subir([e5]);
    expect(estados(r)).toEqual(['nuevo']);
    expect(r).toMatchObject({ marca: 3, max: 5, huecos: [4] });
    r = await subir([e4]);
    expect(estados(r)).toEqual(['nuevo']);
    expect(r).toMatchObject({ marca: 5, max: 5, huecos: [] });
  });

  it('NEGATIVA: cambiar el contenido sin rehacer la huella se rechaza y no entra nada', async () => {
    const bueno = caja.armar(6, caja.hechos[4].hash, { total_centavos: 1000 });
    const alterado = { ...bueno, payload: { total_centavos: 1 } };
    expect(estados(await subir([alterado]))).toEqual(['rechazado:huella_no_coincide']);
    expect(await cuantos()).toBe(5);
  });

  it('NEGATIVA: el mismo event_id con otro contenido (y su huella rehecha) se rechaza', async () => {
    const e3 = caja.hechos[2];
    const suplantado = sellar({ ...e3, payload: { n: 'otro' } } as EventoSinHuella);
    expect(estados(await subir([suplantado]))).toEqual(['rechazado:mismo_id_otro_contenido']);
  });

  it('NEGATIVA: otro evento que reclama un consecutivo ya guardado se rechaza', async () => {
    const otro = caja.armar(3, caja.hechos[1].hash, { n: 'reemplazo' });
    expect(estados(await subir([otro]))).toEqual(['rechazado:seq_ocupado']);
  });

  it('NEGATIVA: la cadena se verifica contra los dos vecinos guardados, aunque lleguen desordenados', async () => {
    // La cadena legítima 6-7-8; el 8 llega primero.
    const e6 = caja.siguiente(), e7 = caja.siguiente(), e8 = caja.siguiente();
    expect(estados(await subir([e8]))).toEqual(['nuevo']);
    // Un 7 falso que sí sigue al 6 legítimo, pero al que el 8 guardado no sigue.
    const falso7 = caja.armar(7, e6.hash, { n: 'falso' });
    expect(estados(await subir([falso7]))).toEqual(['rechazado:cadena_rota']);
    // Un 6 falso que no sigue al 5 guardado.
    const falso6 = caja.armar(6, 'f'.repeat(64), { n: 'falso' });
    expect(estados(await subir([falso6]))).toEqual(['rechazado:cadena_rota']);
    // Llegan los legítimos y la cadena se cierra.
    const r = await subir([e7, e6]);
    expect(estados(r)).toEqual(['nuevo', 'nuevo']);
    expect(r).toMatchObject({ marca: 8, max: 8, huecos: [] });
  });

  it('un evento malo NO tumba el lote: el bueno entra, el malo se nombra', async () => {
    const malo = { ...caja.armar(99, 'a'.repeat(64)), occurred_at: '2026-12-12 10:00' };
    const otraSuc = caja.armar(99, 'a'.repeat(64), { n: 'x' });
    const deOtraSuc = sellar({ ...otraSuc, warehouse_code: '07' } as EventoSinHuella);
    const deOtraCaja = sellar({ ...caja.armar(99, 'a'.repeat(64)), device_id: randomUUID() } as EventoSinHuella);
    const bueno = caja.siguiente();
    const r = await subir([malo, deOtraSuc, deOtraCaja, bueno]);
    expect(estados(r)).toEqual(['rechazado:mal_formado', 'rechazado:sucursal_distinta', 'rechazado:lote_de_varios_dispositivos', 'nuevo']);
    expect(r.marca).toBe(9);
  });

  it('NEGATIVA: un evento no se edita ni se borra — app_runtime no tiene el permiso, y al dueño lo frena el disparador', async () => {
    const id = caja.hechos[0].event_id;
    expect(await status(trx, (sp) => sp('commercial.pos_events').where({ event_id: id }).update({ actor: 'OTRA' }))).toBe('42501');
    expect(await status(trx, (sp) => sp('commercial.pos_events').where({ event_id: id }).del())).toBe('42501');
    const comoDueno = (sql: string) => status(trx, async (sp) => { await sp.raw('RESET ROLE'); await sp.raw(sql, [id]); });
    expect(await comoDueno(`UPDATE commercial.pos_events SET actor = 'OTRA' WHERE event_id = ?`)).toBe('23514');
    expect(await comoDueno(`DELETE FROM commercial.pos_events WHERE event_id = ?`)).toBe('23514');
    expect(await status(trx, async (sp) => { await sp.raw('RESET ROLE'); await sp.raw('TRUNCATE commercial.pos_events'); })).toBe('23514');
    // Control: el rol volvió a app_runtime al revertir cada SAVEPOINT.
    expect((await trx.raw('SELECT current_user AS u')).rows[0].u).toBe('app_runtime');
    expect(await cuantos()).toBe(9);
  });

  it('desde lo guardado se recalcula cada huella y se recorre la cadena SIN el código de la caja', async () => {
    const filas: { seq: string; canonical: string; hash: string; prev_hash: string | null }[] =
      await trx('commercial.pos_events').where({ device_id: dev }).orderBy('seq').select('seq', 'canonical', 'hash', 'prev_hash');
    expect(filas.map((f) => Number(f.seq))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    filas.forEach((f, i) => {
      expect(huellaDe(f.canonical)).toBe(f.hash);
      expect(f.prev_hash).toBe(i === 0 ? null : filas[i - 1].hash);
    });
  });

  it('la marca en SQL coincide con la del protocolo (la pura) sobre un conjunto con huecos', async () => {
    const dev2 = randomUUID();
    const c2 = cajaDePrueba(dev2);
    await registrarDispositivo(trx, { tenantId: M, deviceId: dev2, warehouseCode: SUC, label: 'Caja IT 2', registradoPor: 'ENCARGADA' });
    const cadena = Array.from({ length: 7 }, () => c2.siguiente());
    const mandar = [cadena[0], cadena[1], cadena[3], cadena[6]]; // 1, 2, 4, 7
    await ingerirLoteCaja(trx, { tenantId: M, deviceId: dev2, eventos: mandar, subidoPor: 'X' });
    expect(await estadoDeCaja(trx, M, dev2)).toEqual({ marca: marcaDeAgua([1, 2, 4, 7]), max: 7, huecos: [3, 5, 6] });
  });

  it('aislamiento: con otro tenant no se ve ni un evento de esta caja (RLS)', async () => {
    const n = await status(trx, async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      const c = Number((await sp('commercial.pos_events').where({ device_id: dev }).count({ n: '*' }))[0].n);
      if (c !== 0) throw new Error(`se ven ${c}`);
      throw new Error('revertir');
    });
    expect(n).toBe('revertir');
  });
  // ── Hallazgos de la revisión independiente del 2026-12-12 ──

  it('NEGATIVA: un consecutivo más allá de lo guardado + un lote se rechaza y no envenena la marca ni los huecos', async () => {
    const lejano = caja.armar(9 + 500 + 1, 'a'.repeat(64));
    const r = await subir([lejano]);
    expect(estados(r)).toEqual(['rechazado:seq_fuera_de_rango']);
    expect(r).toMatchObject({ marca: 9, max: 9, huecos: [] });
  });

  it('NEGATIVA: la base rechaza un prev_hash NULL con seq > 1 (antes el CHECK lo dejaba pasar: false OR NULL)', async () => {
    const e = caja.armar(10, null);
    const fila = {
      tenant_id: M, event_id: e.event_id, device_id: dev, seq: 10, kind: e.kind, occurred_at: e.occurred_at,
      warehouse_code: SUC, actor: 'X', payload: '{}', canonical: 'x', prev_hash: null, hash: e.hash, protocol_version: 1, submitted_by: 'X',
    };
    expect(await status(trx, (sp) => sp('commercial.pos_events').insert(fila))).toBe('23514');
  });

  it('una caja dada de baja: lo hecho ANTES de la baja entra, lo de después no; repetir sigue siendo «duplicado»; no se revive', async () => {
    const dev3 = randomUUID();
    const c3 = cajaDePrueba(dev3);
    await registrarDispositivo(trx, { tenantId: M, deviceId: dev3, warehouseCode: SUC, label: 'Caja IT 3', registradoPor: 'ENCARGADA' });
    const e1 = c3.siguiente(), e2 = c3.siguiente();
    const sube3 = (ev: unknown[]) => ingerirLoteCaja(trx, { tenantId: M, deviceId: dev3, eventos: ev, subidoPor: 'X' });
    expect(estados(await sube3([e1]))).toEqual(['nuevo']);
    // La baja, como la hará el acto (UPDATE de sus columnas, lo único que app_runtime puede tocar).
    await trx('commercial.pos_devices').where({ id: dev3 }).update({ retired_at: trx.raw('now()'), retired_by: 'ENCARGADA', retired_reason: 'prueba' });
    // e2 pasó el 1-dic a las 10:02 (antes de now(), fecha fija en el pasado): se hizo sin red antes de la baja y entra.
    expect(estados(await sube3([e2]))).toEqual(['nuevo']);
    const despues = c3.armar(3, e2.hash);
    const posterior = sellar({ ...despues, occurred_at: '2999-01-01T00:00:00Z' } as EventoSinHuella);
    expect(estados(await sube3([posterior, e1]))).toEqual(['duplicado', 'rechazado:dispositivo_dado_de_baja']);
    expect(await status(trx, (sp) => registrarDispositivo(sp, { tenantId: M, deviceId: dev3, warehouseCode: SUC, label: 'Caja IT 3', registradoPor: 'X' }))).toBe(409);
  });

  it('NEGATIVA: largos de más dan 400 al registrar, no un 500 de la base', async () => {
    expect(await status(trx, (sp) => registrarDispositivo(sp, { tenantId: M, deviceId: randomUUID(), warehouseCode: SUC, label: 'L'.repeat(81), registradoPor: 'X' }))).toBe(400);
    expect(await status(trx, (sp) => registrarDispositivo(sp, { tenantId: M, deviceId: randomUUID(), warehouseCode: '0'.repeat(11), label: 'L', registradoPor: 'X' }))).toBe(400);
  });
});
