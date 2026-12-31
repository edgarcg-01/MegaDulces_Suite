/**
 * `[PDV.PV]` DM — Prueba de INTEGRACIÓN de «Punto de venta»: vendido, tickets, turnos y ventas desde el libro de la caja.
 * Contra Postgres real, como `app_runtime`, en una transacción que se revierte. Los eventos entran por el mismo camino que
 * los sube la caja (`ingerirLoteCaja`). Los valores esperados están hechos a mano con los importes sembrados.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { todayMx } from '@megadulces/platform-core';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import {
  detalleDeTicket, detalleDeTurno, resumenDelPanel, soloHaySimulacion, sucursalesConCaja, ticketsDelPanel, turnosDelPanel, ultimoRecibido, ventasDelPanel,
  type FiltroPanel,
} from './pos-panel';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const x = () => randomBytes(3).toString('hex');
const SUC = `IT${x()}`, OTRA = `IT${x()}`, HOY = `IT${x()}`, FEA = `IT${x()}`;
const USR = `pdvpv_${x()}`, ANA = USR.toUpperCase();

const suite = baseRealDisponible('Punto de venta no corre contra la base', '[PDV.PV]').medir ? describe : describe.skip;

type Acto = { kind: TipoEventoCaja; at: string; actor?: string; por?: string; p?: Record<string, unknown> };
const reng = (codigo: string, nombre: string, cantidad: number, precio: number, quitado = false) => ({
  codigo, nombre, unidad: 'PZA', cantidad, precio_con_impuestos: precio, importe_con_impuestos: quitado ? 0 : cantidad * precio, ...(quitado ? { quitado: { por: 'SUPER' } } : {}),
});
const efe = (aplicado: number, recibido = aplicado) => ({ forma: 'efectivo', recibido, aplicado, cambio: recibido - aplicado });
const venta = (id: string, folio: string, renglones: { importe_con_impuestos: number }[], pagos: unknown[]) => ({
  ticket_id: id, folio, renglones, pagos, total_con_impuestos: renglones.reduce((a, r) => a + r.importe_con_impuestos, 0),
});

suite('[PDV.PV] Punto de venta contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let c1 = '', c2 = '', cReal = '', cOtra = '', antesDeLoReal = false;

  async function caja(suc: string, label: string, actos: Acto[], practica = true): Promise<string> {
    const deviceId = randomUUID();
    await registrarDispositivo(trx, { tenantId: M, deviceId, warehouseCode: suc, label, registradoPor: 'ENCARGADA' });
    let prev: string | null = null;
    const eventos: EventoCaja[] = actos.map((a, i) => {
      const e: EventoSinHuella = {
        v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: deviceId, seq: i + 1, kind: a.kind, occurred_at: a.at, warehouse_code: suc,
        actor: a.actor ?? ANA, authorized_by: a.por ?? null, payload: { ...(practica ? { practica: true } : {}), moneda: 'MXN', ...a.p }, prev_hash: prev,
      };
      prev = huellaDe(textoParaHuella(e));
      return { ...e, hash: prev };
    });
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId, eventos, subidoPor: 'IT' });
    expect(r.resultados.map((z) => z.estado)).toEqual(actos.map(() => 'nuevo'));
    return deviceId;
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx('identity.users').insert({ tenant_id: M, username: USR, nombre: 'Ana Prueba', password_hash: 'x', role_name: 'admin' });
    await trx.raw('SET LOCAL ROLE app_runtime');
    const d15 = (h: string) => `2026-12-15T${h}:00-06:00`;
    c1 = await caja(SUC, 'Caja 1', [
      { kind: 'turno_abierto', at: d15('09:00'), por: 'SUPER', p: { fondo: 500, autorizacion: 'sin_red' } },
      { kind: 'ticket_cerrado', at: d15('09:10'), p: { ...venta('T1', 'A-1', [reng('111', 'MAZAPÁN 30 PZ', 2, 30), reng('222', 'CHICLE', 1, 40), reng('333', 'PALETA', 1, 99, true)], [efe(100, 200)]), cliente: { nombre: 'Tienda Lupita' } } },
      { kind: 'ticket_cerrado', at: d15('10:30'), p: venta('T2', 'A-2', [reng('222', 'CHICLE', 5, 50)], [efe(50), { forma: 'tarjeta_debito', recibido: 200, aplicado: 200, cambio: 0, referencia: '1234' }]) },
      { kind: 'ticket_cancelado', at: d15('10:40'), por: 'SUPER', p: { ...venta('T3', 'A-3', [reng('222', 'CHICLE', 2, 40)], []), motivo: 'El cliente se arrepintió', autorizacion: 'qr_sin_red' } },
      { kind: 'ticket_cerrado', at: d15('10:50'), p: venta('T4', 'A-4', [reng('222', 'CHICLE', 1, 70)], [efe(70)]) },
      { kind: 'ticket_devuelto', at: d15('11:00'), por: 'SUPER', p: { ticket_id: 'T4', folio: 'A-4', efectivo: 70, total_con_impuestos: 70, motivo: 'Salió mal', autorizacion: 'qr_sin_red' } },
      { kind: 'retiro', at: d15('12:00'), por: 'SUPER', p: { folio: 'R-1', monto: 300, autorizacion: 'qr_sin_red' } },
      // El libro da 500 + (100 + 50 + 70) − 70 − 300 = 350. La caja anotó 345: la pantalla tiene que poder decirlo.
      { kind: 'corte', at: d15('13:00'), por: 'SUPER', p: { turno_seq: 1, cajera: ANA, contado: 340, esperado: 345, diferencia: -5, autorizacion: 'qr_sin_red' } },
      { kind: 'turno_cerrado', at: d15('13:01') },
      { kind: 'turno_abierto', at: d15('14:00'), actor: 'BETO', p: { fondo: 200 } },
      { kind: 'ticket_cerrado', at: d15('14:05'), actor: 'BETO', p: venta('T5', 'A-5', [reng('222', 'CHICLE', 1, 30)], [efe(30)]) },
    ]);
    // Abierto desde el 14 a las 23:30 de México (ya 15 en UTC) y nunca cerrado: su ticket es del 14, su turno llega al 15.
    c2 = await caja(SUC, 'Caja 2', [
      { kind: 'turno_abierto', at: '2026-12-14T23:00:00-06:00', p: { fondo: 100 } },
      { kind: 'ticket_cerrado', at: '2026-12-14T23:30:00-06:00', p: venta('T1', 'B-1', [reng('222', 'CHICLE', 1, 40)], [efe(40)]) },
    ]);
    antesDeLoReal = await soloHaySimulacion(trx, M);
    cReal = await caja(SUC, 'Caja real', [
      { kind: 'turno_abierto', at: d15('09:00'), p: { fondo: 1000 } },
      { kind: 'ticket_cerrado', at: d15('09:30'), p: venta('T9', 'Z-1', [reng('222', 'CHICLE', 1, 5000)], [efe(5000)]) },
    ], false);
    cOtra = await caja(OTRA, 'Caja 1', [
      { kind: 'turno_abierto', at: d15('09:00'), p: { fondo: 10 } },
      { kind: 'ticket_cerrado', at: d15('09:30'), p: venta('T1', 'C-1', [reng('222', 'CHICLE', 1, 999)], [efe(999)]) },
    ]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const f = (o: Partial<FiltroPanel> = {}): FiltroPanel => ({ tenantId: M, desde: '2026-12-15', hasta: '2026-12-15', sucs: [SUC], practica: true, yo: 'QUIEN_REVISA', ...o });

  it('resumen: lo devuelto y lo cancelado no son venta, y lo de antes es el día anterior', async () => {
    const r = await resumenDelPanel(trx, f());
    expect([r.tickets, r.vendido, r.vendido_antes]).toEqual([3, 380, 40]);
    expect([r.cancelados, r.devueltos]).toEqual([{ tickets: 1, importe: 80 }, { tickets: 1, importe: 70 }]);
    expect(r.cortes).toEqual({ total: 1, con_diferencia: 1, faltante: 10, sobrante: 0 });
    expect(r.cortes_por_revisar.map((c) => [c.cajera_nombre, c.contado, c.esperado, c.diferencia])).toEqual([['Ana Prueba', 340, 350, -10]]);
    expect(await sucursalesConCaja(trx, M, [SUC, OTRA, 'NOEXISTE'])).toEqual([SUC, OTRA].sort());
    expect(await sucursalesConCaja(trx, M, [])).toEqual([]);
    expect(r.actos.map((a) => [a.kind, a.ticket_id, a.device_id])).toEqual(expect.arrayContaining([['ticket_devuelto', 'T4', c1], ['ticket_cancelado', 'T3', c1]]));
    expect(r.actos.every((a) => a.practica)).toBe(true);
  });

  it('cajas: el turno abierto y lo que debe haber en su gaveta; la cerrada no lleva efectivo', async () => {
    const { cajas } = await resumenDelPanel(trx, f());
    expect(cajas.map((c) => [c.nombre, c.turno?.cajera, c.turno?.cerrado_at, c.tickets, c.vendido, c.en_gaveta])).toEqual([
      ['Caja 1', 'BETO', null, 3, 380, 230], ['Caja 2', ANA, null, 0, 0, 140], ['Caja real', undefined, undefined, 0, 0, null],
    ]);
  });

  it('el corte es ciego: el turno abierto de quien pregunta no dice cobrado, devuelto ni esperado', async () => {
    const yo = f({ yo: ANA });
    const { cajas } = await resumenDelPanel(trx, yo);
    expect(cajas.map((c) => [c.nombre, c.en_gaveta, c.propio])).toEqual([['Caja 1', 230, false], ['Caja 2', null, true], ['Caja real', null, false]]);
    const mio = (await turnosDelPanel(trx, yo, {})).turnos.find((t) => t.device_id === c2);
    expect([mio?.propio, mio?.cobrado, mio?.devuelto, mio?.esperado, mio?.fondo]).toEqual([true, null, null, null, 100]);
    const det = await detalleDeTurno(trx, yo, c2, 2);
    expect([det?.cobrado, det?.esperado]).toEqual([null, null]);
    // Su turno ya cortado sí se ve: contarlo otra vez no se puede.
    expect((await detalleDeTurno(trx, yo, c1, 1))?.esperado).toBe(350);
  });

  it('las tres vistas de ventas, la lista de tickets y el resumen suman lo mismo', async () => {
    const v = await ventasDelPanel(trx, f());
    expect(v.por_hora).toEqual([{ hora: 9, tickets: 1, vendido: 100 }, { hora: 10, tickets: 1, vendido: 250 }, { hora: 14, tickets: 1, vendido: 30 }]);
    expect(v.por_producto).toEqual([{ codigo: '222', nombre: 'CHICLE', tickets: 3, vendido: 320 }, { codigo: '111', nombre: 'MAZAPÁN 30 PZ', tickets: 1, vendido: 60 }]);
    expect(v.por_forma).toEqual([{ forma: 'tarjeta_debito', tickets: 1, vendido: 200 }, { forma: 'efectivo', tickets: 3, vendido: 180 }]);
    const suma = (l: { vendido: number }[]) => l.reduce((a, y) => a + y.vendido, 0);
    const lista = await ticketsDelPanel(trx, f(), {});
    expect([v.vendido, suma(v.por_hora), suma(v.por_producto), suma(v.por_forma), lista.vendido, (await resumenDelPanel(trx, f())).vendido]).toEqual(Array(6).fill(380));
    expect(v.tickets).toBe(3);
  });

  it('tickets: el más nuevo primero, con su estado y sin contar lo quitado', async () => {
    const { total, tickets } = await ticketsDelPanel(trx, f(), {});
    expect(total).toBe(5);
    expect(tickets.map((t) => [t.folio, t.estado, t.total, t.productos, t.formas.join('+')])).toEqual([
      ['A-5', 'cobrado', 30, 1, 'efectivo'], ['A-4', 'devuelto', 70, 1, 'efectivo'], ['A-3', 'cancelado', 80, 1, ''],
      ['A-2', 'cobrado', 250, 1, 'efectivo+tarjeta_debito'], ['A-1', 'cobrado', 100, 2, 'efectivo'],
    ]);
  });

  it('tickets: cada filtro deja sólo lo suyo', async () => {
    const folios = async (y: Parameters<typeof ticketsDelPanel>[2]) => (await ticketsDelPanel(trx, f(), y)).tickets.map((t) => t.folio);
    expect(await folios({ q: 'mazapan' })).toEqual(['A-1']);                 // sin acento encuentra MAZAPÁN
    expect(await folios({ q: 'MAZAPÁN' })).toEqual(['A-1']);
    expect(await folios({ q: '111' })).toEqual(['A-1']);
    expect(await folios({ q: 'paleta' })).toEqual([]);                      // lo quitado no se vendió
    expect(await folios({ q: 'ana prueba' })).toEqual(['A-4', 'A-3', 'A-2', 'A-1']);
    expect(await folios({ q: 'a-2' })).toEqual(['A-2']);
    expect(await folios({ q: '%' })).toEqual([]);                           // un comodín se busca tal cual
    expect(await folios({ q: 'A_1' })).toEqual([]);
    expect(await folios({ forma: 'tarjeta_debito' })).toEqual(['A-2']);
    expect(await folios({ producto: '111' })).toEqual(['A-1']);
    expect(await folios({ producto: '333' })).toEqual([]);                  // quitado
    expect(await folios({ estado: 'devuelto' })).toEqual(['A-4']);
    expect(await folios({ estado: 'no_vendido' })).toEqual(['A-4', 'A-3']);
    expect(await folios({ hora: 10 })).toEqual(['A-4', 'A-3', 'A-2']);
    const p2 = await ticketsDelPanel(trx, f(), { offset: 3 });
    expect([p2.total, p2.tickets.map((t) => t.folio)]).toEqual([5, ['A-2', 'A-1']]); // el total no depende de la página
  });

  it('turnos: la cuenta del efectivo sale del libro y dice cuando la caja anotó otra cosa', async () => {
    const { total, turnos } = await turnosDelPanel(trx, f(), {});
    expect(total).toBe(3); // el de la caja 2 abrió el 14 y sigue abierto: también es del 15
    expect(turnos.map((t) => [t.caja, t.cajera, t.fondo, t.cobrado, t.devuelto, t.retirado, t.esperado, t.contado, t.diferencia, t.esperado_en_el_corte])).toEqual([
      ['Caja 1', 'BETO', 200, 30, 0, 0, 230, null, null, null],
      ['Caja 1', ANA, 500, 220, 70, 300, 350, 340, -10, 345],
      ['Caja 2', ANA, 100, 40, 0, 0, 140, null, null, null],
    ]);
    expect((await turnosDelPanel(trx, f(), { solo_diferencia: true })).turnos.map((t) => t.cajera)).toEqual([ANA]);
    // El 14 sólo existe el de la caja 2; el 16, los dos que siguen abiertos.
    expect((await turnosDelPanel(trx, f({ desde: '2026-12-14', hasta: '2026-12-14' }), {})).turnos.map((t) => t.caja)).toEqual(['Caja 2']);
    expect((await turnosDelPanel(trx, f({ desde: '2026-12-16', hasta: '2026-12-16' }), {})).turnos.map((t) => [t.caja, t.cajera])).toEqual([['Caja 1', 'BETO'], ['Caja 2', ANA]]);
  });

  it('el detalle del turno se abre con cualquier movimiento de adentro, con sus retiros y quién autorizó', async () => {
    const t = await detalleDeTurno(trx, f(), c1, 6);
    expect([t?.seq, t?.tickets, t?.contado_por, t?.corte?.autorizo]).toEqual([1, 3, 'Ana Prueba', 'SUPER']);
    expect(t?.retiros.map((r) => [r.folio, r.monto, r.autorizo])).toEqual([['R-1', 300, 'SUPER']]);
    // Un sello que nadie puede comprobar no da un nombre: la pantalla dice «sin comprobar».
    expect(t?.apertura).toEqual({ autorizo: null, comprobada: 'nadie', a_distancia: false });
    expect((await detalleDeTurno(trx, f(), c1, 11))?.cajera).toBe('BETO');
  });

  it('un turno que se cerró sin contar dice «sin corte», no cero de diferencia', async () => {
    await caja(FEA, 'Sin corte', [
      { kind: 'turno_abierto', at: '2026-12-15T09:00:00-06:00', p: { fondo: 50 } }, { kind: 'turno_cerrado', at: '2026-12-15T10:00:00-06:00' },
      { kind: 'turno_abierto', at: '2026-12-15T11:00:00-06:00', p: { fondo: 60 } }, { kind: 'turno_abierto', at: '2026-12-15T12:00:00-06:00', p: { fondo: 70 } },
    ]);
    const { turnos } = await turnosDelPanel(trx, f({ sucs: [FEA] }), {});
    expect(turnos.map((t) => [t.fondo, t.sin_corte, t.diferencia, t.cerrado_at === null])).toEqual([[70, false, null, true], [60, true, null, false], [50, true, null, false]]);
    // El que cuadró se ve con todos y no en «sólo con diferencia»; el que se cerró sin contar, tampoco.
    await caja(FEA, 'Cuadra', [
      { kind: 'turno_abierto', at: '2026-12-15T09:00:00-06:00', p: { fondo: 80 } }, { kind: 'corte', at: '2026-12-15T10:00:00-06:00', p: { turno_seq: 1, cajera: ANA, contado: 80, esperado: 80, diferencia: 0 } },
    ]);
    expect((await turnosDelPanel(trx, f({ sucs: [FEA] }), {})).turnos.find((t) => t.caja === 'Cuadra')?.diferencia).toBe(0);
    expect((await turnosDelPanel(trx, f({ sucs: [FEA] }), { solo_diferencia: true })).total).toBe(0);
  });

  it('el detalle del ticket: productos sin lo quitado, pagos con cambio, cliente y qué le pasó', async () => {
    const t = await detalleDeTicket(trx, f(), c1, 'T1');
    expect(t?.renglones.map((r) => [r.nombre, r.cantidad, r.precio, r.importe])).toEqual([['MAZAPÁN 30 PZ', 2, 30, 60], ['CHICLE', 1, 40, 40]]);
    expect([t?.cliente, t?.pagos[0], t?.cierre]).toEqual(['Tienda Lupita', { forma: 'efectivo', recibido: 200, aplicado: 100, cambio: 100, referencia: null }, null]);
    const d = await detalleDeTicket(trx, f(), c1, 'T4');
    expect([d?.estado, d?.total, d?.cierre?.motivo, d?.cierre?.autorizo]).toEqual(['devuelto', 70, 'Salió mal', 'SUPER']);
    expect((await detalleDeTicket(trx, f(), c1, 'T3'))?.cierre?.motivo).toBe('El cliente se arrepintió');
    // El mismo id de ticket en otra caja es otro ticket.
    expect((await detalleDeTicket(trx, f(), c2, 'T1'))?.folio).toBe('B-1');
  });

  it('NEGATIVA: nada fuera del alcance, ni por la lista ni pidiendo el ticket o el turno por su id', async () => {
    expect((await ticketsDelPanel(trx, f({ sucs: [] }), {})).total).toBe(0);
    expect((await resumenDelPanel(trx, f({ sucs: [] }))).cajas).toEqual([]);
    expect((await turnosDelPanel(trx, f({ sucs: [] }), {})).total).toBe(0);
    expect(await detalleDeTicket(trx, f(), cOtra, 'T1')).toBeNull();
    expect(await detalleDeTurno(trx, f(), cOtra, 1)).toBeNull();
    // El control: con su sucursal, sí existen.
    expect((await detalleDeTicket(trx, f({ sucs: [OTRA] }), cOtra, 'T1'))?.total).toBe(999);
    expect((await detalleDeTurno(trx, f({ sucs: null }), cOtra, 1))?.fondo).toBe(10);
    expect((await ticketsDelPanel(trx, f({ tenantId: randomUUID(), sucs: null }), {})).total).toBe(0);
  });

  it('NEGATIVA: simulación y real no se suman', async () => {
    const real = f({ practica: false });
    expect((await resumenDelPanel(trx, real)).vendido).toBe(5000);
    expect((await ventasDelPanel(trx, real)).tickets).toBe(1);
    expect((await turnosDelPanel(trx, real, {})).turnos.map((t) => [t.device_id, t.esperado])).toEqual([[cReal, 6000]]);
    expect(antesDeLoReal).toBe(true);                              // con puros actos de simulación
    expect(await soloHaySimulacion(trx, M)).toBe(false);          // ya hay un acto real
    expect(await soloHaySimulacion(trx, randomUUID())).toBe(true); // sin libro, nadie ha cobrado de verdad
  });

  it('hoy se compara con ayer hasta la misma hora, no con el día entero', async () => {
    const hoy = todayMx(), ayer = new Date(Date.parse(hoy + 'T12:00:00Z') - 86_400_000).toISOString().slice(0, 10);
    await caja(HOY, 'Caja 1', [
      { kind: 'turno_abierto', at: `${ayer}T00:00:00-06:00`, p: { fondo: 1 } },
      { kind: 'ticket_cerrado', at: `${ayer}T00:00:00.001-06:00`, p: venta('H1', 'H-1', [reng('1', 'X', 1, 11)], [efe(11)]) },
      { kind: 'ticket_cerrado', at: `${ayer}T23:59:59.900-06:00`, p: venta('H2', 'H-2', [reng('1', 'X', 1, 500)], [efe(500)]) },
    ]);
    expect((await resumenDelPanel(trx, f({ sucs: [HOY], desde: hoy, hasta: hoy }))).vendido_antes).toBe(11);
    expect((await resumenDelPanel(trx, f({ sucs: [HOY], desde: ayer, hasta: ayer }))).vendido).toBe(511);
  });

  it('la edad del libro es la de esas sucursales; sin libro, desconocida', async () => {
    expect(await ultimoRecibido(trx, f())).not.toBeNull();
    expect(await ultimoRecibido(trx, f({ sucs: ['NOEXISTE'] }))).toBeNull();
  });
});
