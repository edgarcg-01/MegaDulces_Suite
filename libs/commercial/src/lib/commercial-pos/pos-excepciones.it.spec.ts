/**
 * `[PDV.VAL]` V1 — Prueba de INTEGRACIÓN de las excepciones de la caja por cajera. Contra Postgres real, como
 * `app_runtime`, en una transacción que se revierte. Los eventos entran por el mismo camino que los sube la caja
 * (`ingerirLoteCaja`), con los payloads que arma la caja (`actos-caja.ts`).
 *
 * Los valores esperados están hechos a mano con los importes sembrados. La sucursal es inventada por corrida y la
 * prueba sólo mira la suya.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { actosDeExcepcion, excepcionesDeCaja } from './pos-excepciones';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const OTRA = `IT${randomBytes(3).toString('hex')}`;
const USR = `pdvval_${randomBytes(3).toString('hex')}`;   // en minúsculas, como los guarda identity.users
const ANA = USR.toUpperCase();                             // como lo escribe la caja en el libro

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[PDV.VAL] NO MEDIDO: sin TP_IT_DB las excepciones de la caja no corren contra la base.');

const renglon = (importe: number, precio: number) => ({
  codigo: '7501', nombre: 'Paleta', unidad: 'PZA', cantidad: importe / precio, precio_con_impuestos: precio,
  importe_con_impuestos: importe, iva_pct: 0, ieps_pct: 8, quitado: null,
});

suite('[PDV.VAL] excepciones de la caja contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  /** Sube los actos de una caja encadenados, como lo hace la caja. */
  async function subir(suc: string, actos: Array<{ kind: TipoEventoCaja; actor: string; payload: Record<string, unknown>; at: string }>) {
    const deviceId = randomUUID();
    await registrarDispositivo(trx, { tenantId: M, deviceId, warehouseCode: suc, label: 'Caja IT', registradoPor: 'ENCARGADA' });
    const eventos: EventoCaja[] = [];
    let prev: string | null = null;
    actos.forEach((a, i) => {
      const e: EventoSinHuella = {
        v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: deviceId, seq: i + 1, kind: a.kind,
        occurred_at: a.at, warehouse_code: suc, actor: a.actor, authorized_by: null, payload: a.payload, prev_hash: prev,
      };
      const h = huellaDe(textoParaHuella(e));
      eventos.push({ ...e, hash: h });
      prev = h;
    });
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId, eventos, subidoPor: 'IT' });
    expect(r.resultados.every((x) => x.estado === 'nuevo')).toBe(true);
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx('identity.users').insert({ tenant_id: M, username: USR, nombre: 'Ana Prueba', password_hash: 'x', role_name: 'admin' });
    await trx.raw('SET LOCAL ROLE app_runtime');
    const p = { practica: true, moneda: 'MXN' };
    await subir(SUC, [
      { kind: 'turno_abierto', actor: ANA, payload: { ...p, fondo: 1500, denominations: { '500': 3 } }, at: '2026-12-15T08:00:00-06:00' },
      { kind: 'ticket_cerrado', actor: ANA, payload: { ...p, total_con_impuestos: 97.5, renglones: [], pagos: [] }, at: '2026-12-15T09:00:00-06:00' },
      { kind: 'ticket_cerrado', actor: ANA, payload: { ...p, total_con_impuestos: 52.5, renglones: [], pagos: [] }, at: '2026-12-15T09:10:00-06:00' },
      // quitar con supervisor: cuesta el renglón (37.50); bajar uno: un precio (12.50); la corrección de 15 s va aparte
      { kind: 'renglon_quitado', actor: ANA, payload: { ...p, accion: 'quitar', autorizacion: 'pin_sin_validar', renglon: renglon(37.5, 12.5) }, at: '2026-12-15T09:20:00-06:00' },
      { kind: 'renglon_quitado', actor: ANA, payload: { ...p, accion: 'bajar', autorizacion: 'pin_sin_validar', renglon: renglon(37.5, 12.5) }, at: '2026-12-15T09:21:00-06:00' },
      { kind: 'renglon_quitado', actor: ANA, payload: { ...p, accion: 'quitar', autorizacion: 'correccion_inmediata', renglon: renglon(11, 11) }, at: '2026-12-15T09:22:00-06:00' },
      { kind: 'ticket_cancelado', actor: ANA, payload: { ...p, total_con_impuestos: 40, renglones: [] }, at: '2026-12-15T10:00:00-06:00' },
      { kind: 'gaveta_abierta', actor: ANA, payload: { practica: true, motivo: 'cobro_efectivo' }, at: '2026-12-15T09:00:02-06:00' },
      { kind: 'gaveta_abierta', actor: ANA, payload: { practica: true, motivo: 'sin_orden' }, at: '2026-12-15T11:00:00-06:00' },
      { kind: 'retiro', actor: ANA, payload: { ...p, folio: 'R-1', monto: 2000, denominations: { '1000': 2 } }, at: '2026-12-15T12:00:00-06:00' },
      // otra cajera, sin nombre en la Suite, en la misma caja
      { kind: 'ticket_cerrado', actor: 'BETO', payload: { ...p, total_con_impuestos: 10, renglones: [], pagos: [] }, at: '2026-12-15T13:00:00-06:00' },
      // 23:30 del 14 en México es 05:30 del 15 en UTC: es del día 14 y no entra en el periodo del 15
      { kind: 'ticket_cancelado', actor: ANA, payload: { ...p, total_con_impuestos: 999, renglones: [] }, at: '2026-12-14T23:30:00-06:00' },
    ]);
    // un acto real (sin `practica`) no se suma con los de práctica
    await subir(SUC, [{ kind: 'ticket_cancelado', actor: ANA, payload: { moneda: 'MXN', total_con_impuestos: 5, renglones: [] }, at: '2026-12-15T14:00:00-06:00' }]);
    await subir(OTRA, [{ kind: 'ticket_cancelado', actor: ANA, payload: { ...p, total_con_impuestos: 7, renglones: [] }, at: '2026-12-15T09:00:00-06:00' }]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const del15 = (codes: string[] | null) => excepcionesDeCaja(trx, M, { desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: codes });

  it('por cajera y sucursal, con los importes hechos a mano; práctica y real separados', async () => {
    const { cajeras, ultimo_recibido } = await del15([SUC]);
    const sin = cajeras.map(({ ultimo_evento: _u, ...c }) => c);
    expect(sin).toEqual([
      { warehouse_code: SUC, actor: ANA, nombre: 'Ana Prueba', practica: false, tickets: 0, vendido_con_impuestos: 0,
        renglones_quitados: 0, quitado_con_impuestos: 0, correcciones_inmediatas: 0, tickets_cancelados: 1, cancelado_con_impuestos: 5,
        gaveta_aperturas: 0, gaveta_sin_orden: 0, retiros: 0, retirado: 0 },
      { warehouse_code: SUC, actor: ANA, nombre: 'Ana Prueba', practica: true, tickets: 2, vendido_con_impuestos: 150,
        renglones_quitados: 2, quitado_con_impuestos: 50, correcciones_inmediatas: 1, tickets_cancelados: 1, cancelado_con_impuestos: 40,
        gaveta_aperturas: 2, gaveta_sin_orden: 1, retiros: 1, retirado: 2000 },
      { warehouse_code: SUC, actor: 'BETO', nombre: null, practica: true, tickets: 1, vendido_con_impuestos: 10,
        renglones_quitados: 0, quitado_con_impuestos: 0, correcciones_inmediatas: 0, tickets_cancelados: 0, cancelado_con_impuestos: 0,
        gaveta_aperturas: 0, gaveta_sin_orden: 0, retiros: 0, retirado: 0 },
    ]);
    expect(cajeras[1].ultimo_evento).toBe(new Date('2026-12-15T12:00:00-06:00').toISOString());
    expect(ultimo_recibido).not.toBeNull();
  });

  it('el día 14 de México trae el cancelado de las 23:30 que el 15 no trae', async () => {
    const { cajeras } = await excepcionesDeCaja(trx, M, { desde: '2026-12-14', hasta: '2026-12-14', warehouse_codes: [SUC] });
    expect(cajeras.map((c) => [c.actor, c.tickets_cancelados, c.cancelado_con_impuestos])).toEqual([[ANA, 1, 999]]);
  });

  it('el alcance recorta: otra sucursal no se mezcla, y un alcance vacío da cero filas', async () => {
    expect((await del15([OTRA])).cajeras.map((c) => [c.warehouse_code, c.cancelado_con_impuestos])).toEqual([[OTRA, 7]]);
    expect(await del15([])).toEqual({ cajeras: [], ultimo_recibido: null });
    const ambas = (await del15([SUC, OTRA])).cajeras.map((c) => c.warehouse_code);
    expect(new Set(ambas)).toEqual(new Set([SUC, OTRA]));
  });

  it('el detalle: cada acto detrás de las cifras, del más nuevo al más viejo, sin la gaveta ordenada', async () => {
    const { excepciones, completas } = await actosDeExcepcion(trx, M, { desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: [SUC] }, 1000);
    expect(completas).toBe(true);
    expect(excepciones.map((x) => [x.kind, x.practica, x.accion, x.correccion_inmediata, x.importe_con_impuestos])).toEqual([
      ['ticket_cancelado', false, null, false, 5],
      ['gaveta_abierta', true, null, false, null],
      ['ticket_cancelado', true, null, false, 40],
      ['renglon_quitado', true, 'quitar', true, 11],
      ['renglon_quitado', true, 'bajar', false, 12.5],
      ['renglon_quitado', true, 'quitar', false, 37.5],
    ]);
    expect(excepciones[3].producto).toBe('Paleta');
  });

  it('con tope, dice que no están todos (no se corta en silencio)', async () => {
    const r = await actosDeExcepcion(trx, M, { desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: [SUC] }, 2);
    expect(r.excepciones.length).toBe(2);
    expect(r.completas).toBe(false);
    expect((await actosDeExcepcion(trx, M, { desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: [SUC] }, 6)).completas).toBe(true);
  });

  it('por cajera, sus cifras de excepción suman lo mismo que sus actos: la pantalla compara una con otra para avisar «se ven N de M»', async () => {
    const f = { desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: [SUC] };
    const { cajeras } = await excepcionesDeCaja(trx, M, f);
    const { excepciones, completas } = await actosDeExcepcion(trx, M, f, 1000);
    expect(completas).toBe(true);
    const clave = (x: { warehouse_code: string; actor: string; practica: boolean }) => `${x.warehouse_code}|${x.actor}|${x.practica}`;
    let conActos = 0;
    for (const c of cajeras) {
      const n = excepciones.filter((x) => clave(x) === clave(c)).length;
      expect(n).toBe(c.renglones_quitados + c.correcciones_inmediatas + c.tickets_cancelados + c.gaveta_sin_orden);
      if (n) conActos++;
    }
    expect(conActos).toBeGreaterThan(0); // el control: la igualdad no es sólo 0 = 0
  });

  it('NEGATIVA: con la sesión de otro tenant, la política de la tabla no deja ver ninguno', async () => {
    await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      expect((await excepcionesDeCaja(sp, M, { desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: [SUC] })).cajeras).toEqual([]);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      expect((await excepcionesDeCaja(sp, M, { desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: [SUC] })).cajeras.length).toBe(3); // el control
    });
  });
});
