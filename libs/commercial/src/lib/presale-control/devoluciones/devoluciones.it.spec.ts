/**
 * `[MCP.72]` La devolución de punta a punta contra Postgres REAL, como `app_runtime` (RLS y permisos de la app): registrar, autorizar con
 * código, encontrar la nota y cerrar. Los tickets y las notas salen de la vista y la función verdaderas, sembrando `kepler_ods`.
 *
 * Todo en una transacción que se revierte. La migración se aplica dentro de ella, dos veces: tiene que ser idempotente.
 */
import { createRequire } from 'node:module';
import { resolve as ruta } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import type { PresaleReturnCreateRequest } from '@megadulces/contracts';

import { PresaleControlService } from '../presale-control.service';
import { DevolucionesKepler } from './devoluciones.kepler';
import { DevolucionesService } from './devoluciones.service';

const { medir, URL } = baseRealDisponible('la devolución de preventa no se ejerce contra base real', '[MCP.72]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const MIG = createRequire(__filename)(ruta(__dirname, '../../../../../..', 'database/migrations-newdb/20261216164815_mcp72_devoluciones_de_preventa.js')) as
  { up: (k: Knex) => Promise<void>; down: (k: Knex) => Promise<void> };

class Servicio extends DevolucionesService {
  dia = '2031-01-12';
  protected override get hoy() { return this.dia; }
}

suite('[MCP.72] devolución de preventa (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: Servicio;
  let mesa: PresaleControlService;
  const id: Record<string, string> = {};
  let sesion = '';
  let tenant = M;
  let alcance: string[] | null = null;
  let n = 0;
  const uuid = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, '0')}`;
  const ctx = { get: () => ({ userId: sesion, tenantId: tenant, username: 'it' }), requireTenantId: () => tenant };
  /** Cada `run` es un savepoint como `app_runtime`, igual que la app: si algo lanza, se deshace. */
  const tk = {
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction(async (sp) => {
      await sp.raw('SET LOCAL ROLE app_runtime');
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      const r = await fn(sp);
      await sp.raw('RESET ROLE');
      return r;
    }),
  };
  const scope = {
    readParam: async () => alcance,
    assertCanWrite: async (_d: string, b: string) => { if (alcance && !alcance.includes(b)) throw Object.assign(new Error('fuera de alcance'), { status: 403 }); },
  };

  const dice = async (p: Promise<unknown>): Promise<string> => p.then(() => 'OK', (e: Error) => e.message);
  const como = async <T>(quien: string, fn: () => Promise<T>): Promise<T> => {
    const antes = sesion;
    sesion = id[quien];
    try { return await fn(); } finally { sesion = antes; }
  };
  const ticket = async (folio: string, total: number, fecha = '2031-01-11') => {
    const b = { sucursal: '01', c1: '01', c2: 'U', c3: 'D', c4: 10, c5: 4, c6: folio };
    await trx('kepler_ods.kdm1').insert({ ...b, c9: fecha, c10: '09972', c16: total });
    await trx('kepler_ods.kdm2').insert([{ ...b, c7: 1, c8: '972001', c9: 10, c11: 'PZA', c12: 10, c13: 100 }, { ...b, c7: 2, c8: '972002', c9: 5, c11: 'PZA', c12: 10, c13: 50 }]);
    await trx('kepler_ods.kdm1').insert({ ...b, c4: 12, c5: 1, c6: `9${folio.slice(1)}`, c9: fecha, c10: '09972', c16: total, c36: 'D', c37: 10, c38: 4, c39: folio });
  };
  const nota = (folio: string, deTicket: string | null, importe: number, mas: Record<string, unknown> = {}) => trx('kepler_ods.kdm1').insert({
    sucursal: '01', c1: '01', c2: 'U', c3: 'A', c4: 25, c5: 1, c6: folio, c9: '2031-01-12', c10: '09972', c16: importe,
    ...(deTicket ? { c36: 'D', c37: 12, c38: 1, c39: `9${deTicket.slice(1)}` } : {}), ...mas,
  });
  /** Un pedido con su ticket de 150 cobrado en 135 (descuento de cabecera). */
  const cobrado = async (total = 135, source = 'mesa'): Promise<{ order: string; folio: string; corto: string }> => {
    const corto = String(9_720_000 + ++n);
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code: `PD-IT72-${corto}`, customer_id: id['cliente'], user_id: id['cajera'], warehouse_id: id['alm'], status: 'confirmed', total,
      requested_delivery_date: '2031-01-12', delivery_type: 'route', created_at: '2031-01-10T18:00:00Z',
    }).returning('id');
    await ticket(corto, total);
    const folio = `01UD1004-${corto}`;
    await trx('commercial.order_kepler_documents').insert({ tenant_id: M, order_id: o.id, sucursal: '01', folio_digital: folio, link_source: source, linked_by: id['cajera'] });
    return { order: o.id as string, folio, corto };
  };
  const pido = (t: { order: string; folio: string }, quantity = 2, mas: Partial<PresaleReturnCreateRequest> = {}): PresaleReturnCreateRequest => ({
    request_id: uuid(), order_id: t.order, ticket_folio: t.folio, reason_code: 'no_lo_quiso', lines: [{ ticket_line: 1, quantity, destination: 'venta' }], ...mas,
  });
  const autorizada = async (t: { order: string; folio: string }, q = 2) => {
    const d = await svc.registrar(pido(t, q));
    const { code } = await como('encargada', () => svc.generar(d.id));
    await svc.autorizar(d.id, code);
    // El reparto mira notas desde el día en que se registró: se pone en el día de la simulación.
    await trx.raw('ALTER TABLE commercial.presale_returns DISABLE TRIGGER presale_returns_guard');
    await trx('commercial.presale_returns').where({ id: d.id }).update({ requested_at: '2031-01-12T16:00:00Z' });
    await trx.raw('ALTER TABLE commercial.presale_returns ENABLE TRIGGER presale_returns_guard');
    return d.id;
  };
  const entregado = async (t: { order: string; folio: string }, efectivo: number, transferencia = 0) => {
    const [g] = await trx('commercial.load_guides').insert({ ...(await guia()), folio: `GIT-${++n}` }).returning('id');
    await trx('commercial.load_guide_orders').insert({
      tenant_id: M, guide_id: g.id, order_id: t.order, status: 'entregado', added_by: id['cajera'], delivered_at: '2031-01-12T15:00:00Z', delivered_by: id['cajera'], delivery_outcome: 'completo',
      delivered_folio_digital: t.folio, cash_amount: efectivo, transfer_amount: transferencia, ...(transferencia ? { transfer_ref: 'R1' } : {}),
    });
  };
  const guia = async () => ({ tenant_id: M, rider_user_id: id['cajera'], branch: '01', sales_route: `R${++n}`, business_date: '2031-01-12', status: 'abierta' });
  const fila = (d: string) => trx('commercial.presale_returns').where({ id: d }).first();
  const enLista = async (d: string) => {
    const l = await svc.lista({});
    return [...l.open, ...l.ended].find((x) => x.id === d);
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    if ((await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await MIG.up(trx);
    await MIG.up(trx);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const { role_name } = await trx('identity.users').where({ tenant_id: M }).whereNotNull('role_name').first('role_name');
    for (const u of ['cajera', 'cajera2', 'encargada']) {
      id[u] = (await trx('identity.users').insert({ tenant_id: M, username: `it72b_${u}`, nombre: `it72b_${u}`, role_name, status: 'invited' }).returning('id'))[0].id;
    }
    id['alm'] = ((await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'IT72', name: 'IT 72', kepler_code: '01' }).returning('id'))[0]).id;
    id['cliente'] = (await trx('commercial.customers').insert({ tenant_id: M, code: 'IT72B', name: 'IT 72', erp_customer_code: '09972', erp_source_branch: '01' }).returning('id'))[0].id;
    sesion = id['cajera'];
    const k = new DevolucionesKepler(ctx as never);
    svc = new Servicio(tk as never, ctx as never, scope as never, k);
    mesa = new PresaleControlService(tk as never, ctx as never, scope as never);
  }, 120_000);
  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('busca por pedido o por ticket y reparte el descuento', async () => {
    const t = await cobrado();
    for (const f of [t.folio, `pd-it72-${t.corto}`]) {
      const v = await svc.ticket(f, {});
      expect(v).toMatchObject({ order_id: t.order, ticket_total: 135, collected: 'sin_dato', reasons: [] });
      expect(v.lines.map((l) => [l.available, l.available_amount])).toEqual([[10, 90], [5, 45]]);
    }
    alcance = ['02'];
    expect(await dice(svc.ticket(t.folio, {}))).toContain('en tu sucursal');
    expect(await dice(svc.registrar(pido(t)))).toContain('fuera de alcance');
    alcance = null;
  });

  it('registra, y repetir la misma confirmación no registra otra', async () => {
    const t = await cobrado();
    const p = pido(t);
    const [a, b] = [await svc.registrar(p), await svc.registrar(p)];
    expect(b.id).toBe(a.id);
    expect(await fila(a.id)).toMatchObject({ status: 'solicitada', amount: '18.00', sucursal: '01', requested_by: id['cajera'] });
    expect(await trx('commercial.presale_return_lines').where({ return_id: a.id })).toMatchObject([{ sku: '972001', quantity: '2.0000', amount: '18.00', destination: 'venta' }]);
    expect(await dice(svc.registrar(pido(t, 9)))).toContain('ya se devolvieron 2');
    expect(await dice(svc.registrar(pido(t, 1, { ticket_folio: '01UD1004-0000001' })))).toContain('cambió');
    expect(await dice(como('cajera2', () => svc.registrar(p)))).toContain('ya se usó');
  });

  it('lo cancelado suelta sus piezas', async () => {
    const t = await cobrado();
    const d = await svc.registrar(pido(t, 10));
    expect(await dice(svc.registrar(pido(t, 1)))).toContain('se vendieron 10');
    await svc.cancelar(d.id, 'se equivocó');
    expect(await dice(svc.registrar(pido(t, 10)))).toBe('OK');
    expect(await dice(svc.cancelar(d.id, 'otra vez'))).toContain('cancelada');
  });

  it('el código: lo genera otra persona, sirve una vez y autoriza a nombre de quien lo generó', async () => {
    const t = await cobrado();
    const d = await svc.registrar(pido(t));
    expect(await dice(svc.generar(d.id))).toContain('otra persona');
    const viejo = await como('encargada', () => svc.generar(d.id));
    const nuevo = await como('encargada', () => svc.generar(d.id));
    expect(await dice(como('encargada', () => svc.autorizar(d.id, nuevo.code)))).toContain('otra persona');
    if (viejo.code !== nuevo.code) expect(await dice(svc.autorizar(d.id, viejo.code))).toContain('no coincide');
    expect((await trx('commercial.authorization_codes').where({ subject_id: d.id })).some((c) => JSON.stringify(c).includes(`"${nuevo.code}"`))).toBe(false);
    await svc.autorizar(d.id, nuevo.code);
    expect(await fila(d.id)).toMatchObject({ status: 'autorizada', decided_by: id['encargada'], entered_by: id['cajera'] });
    expect(await dice(svc.autorizar(d.id, nuevo.code))).toContain('autorizada');
  });

  it('el código de una devolución no sirve para otra, ni vencido', async () => {
    const t = await cobrado();
    const [a, b] = [await svc.registrar(pido(t, 1)), await svc.registrar(pido(t, 1))];
    const { code } = await como('encargada', () => svc.generar(a.id));
    expect(await dice(svc.autorizar(b.id, code))).toContain('No hay un código vigente');
    await trx('commercial.authorization_codes').where({ subject_id: a.id }).update({ expires_at: '2020-01-01' });
    expect(await dice(svc.autorizar(a.id, code))).toContain('venció');
    expect((await fila(a.id)).status).toBe('solicitada');
  });

  it('cinco fallos anulan el código, quedan anotados, y diez frenan a la persona', async () => {
    await trx('commercial.authorization_code_attempts').del();
    const t = await cobrado();
    const d = await svc.registrar(pido(t));
    const malo = (c: string) => (c === '000000' ? '000001' : '000000');
    await como('cajera2', async () => {
      for (let vuelta = 0; vuelta < 2; vuelta++) {
        const { code } = await como('encargada', () => svc.generar(d.id));
        for (let i = 1; i <= 5; i++) expect(await dice(svc.autorizar(d.id, malo(code)))).toContain(i < 5 ? 'no coincide' : 'se anuló');
        expect(await dice(svc.autorizar(d.id, code))).toContain(vuelta === 0 ? 'No hay un código vigente' : 'espera 15 minutos');
        if (vuelta === 0) await trx('commercial.authorization_code_attempts').whereNull('code_id').del();
      }
      const { code } = await como('encargada', () => svc.generar(d.id));
      expect(await dice(svc.autorizar(d.id, code))).toContain('espera 15 minutos');
    });
    expect(await trx('commercial.authorization_code_attempts').where({ tried_by: id['cajera2'], ok: false })).toHaveLength(10);
    expect((await fila(d.id)).status).toBe('solicitada');
  });

  it('rechazar pide motivo y termina', async () => {
    const t = await cobrado();
    const d = await svc.registrar(pido(t));
    expect(await dice(como('encargada', () => svc.rechazar(d.id, 'no')))).toContain('motivo');
    await como('encargada', () => svc.rechazar(d.id, 'viene abierto'));
    expect(await fila(d.id)).toMatchObject({ status: 'rechazada', decided_by: id['encargada'], ended_reason: 'viene abierto' });
    expect(await dice(como('encargada', () => svc.generar(d.id)))).toContain('rechazada');
  });

  it('autorizada: dice la factura, encuentra la nota y cierra con el dinero', async () => {
    const t = await cobrado();
    await entregado(t, 135);
    const d = await autorizada(t);
    expect(await enLista(d)).toMatchObject({ invoice_folio: `UD1201-9${t.corto.slice(1)}`, note: null, kepler_read: true });
    expect(await dice(svc.cerrar(d, { note_folio: 'UA2501-8000001', refund_method: 'efectivo' }, false))).toContain('no está en Kepler');
    await nota('8000001', t.corto, 18);
    expect(await enLista(d)).toMatchObject({ note: { folio: 'UA2501-8000001', amount: 18 }, refund_amount: 18 });
    expect(await dice(svc.cancelar(d, 'ya no quiso'))).toContain('Ya tiene su nota');
    expect(await dice(svc.cerrar(d, { note_folio: 'UA2501-8000001', refund_method: 'sin_dinero' }, false))).toContain('falta regresarle');
    await svc.cerrar(d, { note_folio: 'UA2501-8000001', refund_method: 'efectivo' }, false);
    expect(await fila(d)).toMatchObject({ status: 'cerrada', note_source: 'kepler', refund_amount: '18.00', collected: 'efectivo', closed_by: id['cajera'] });
    expect((await enLista(d))?.note_missing).toBe(false);
    await trx('kepler_ods.kdm1').where({ sucursal: '01', c3: 'A', c6: '8000001' }).update({ c43: 'C' });
    expect((await enLista(d))?.note_missing).toBe(true);
  });

  it('en la puerta pagó sólo lo que se quedó: hay nota y no hay dinero', async () => {
    const t = await cobrado();
    await entregado(t, 117);
    const d = await autorizada(t);
    await nota('8000002', t.corto, 18);
    expect(await dice(svc.cerrar(d, { note_folio: 'UA2501-8000002', refund_method: 'efectivo' }, false))).toContain('no hay dinero');
    expect(await dice(svc.cerrar(d, { note_folio: 'UA2501-8000002', refund_method: 'sin_dinero' }, false))).toBe('OK');
  });

  it('dos parciales no se cierran con la misma nota', async () => {
    const t = await cobrado();
    const [a, b] = [await autorizada(t), await autorizada(t)];
    await nota('8000003', t.corto, 18);
    await svc.cerrar(a, { note_folio: 'UA2501-8000003', refund_method: 'efectivo' }, false);
    expect(await dice(svc.cerrar(b, { note_folio: 'UA2501-8000003', refund_method: 'efectivo' }, false))).toContain('ya cerró');
  });

  it('una nota sin origen se captura a mano con su razón; la de otro ticket o cancelada, no', async () => {
    const [t, otro] = [await cobrado(), await cobrado()];
    const d = await autorizada(t);
    await nota('8000004', null, 18);
    await nota('8000005', otro.corto, 18);
    await nota('8000006', null, 18, { c43: 'C' });
    const cierra = (f: string, reason?: string) => dice(svc.cerrar(d, { note_folio: f, refund_method: 'efectivo', reason }, false));
    expect(await cierra('UA2501-8000005', 'porque sí')).toContain('otro ticket');
    expect(await cierra('UA2501-8000006', 'porque sí')).toContain('cancelada');
    expect(await cierra('UA2501-8000004')).toContain('no está ligada');
    expect(await cierra('UA2501-8000004', 'la hicieron sin factura')).toBe('OK');
    expect(await fila(d)).toMatchObject({ note_source: 'manual', note_reason: 'la hicieron sin factura' });
  });

  it('al otro día, sólo con la llave de autorizar', async () => {
    const t = await cobrado();
    const d = await autorizada(t);
    await nota('8000007', t.corto, 18);
    svc.dia = '2031-01-13';
    const b = { note_folio: 'UA2501-8000007', refund_method: 'efectivo' as const, reason: 'sale del fondo de hoy' };
    expect(await dice(svc.cerrar(d, b, false))).toContain('encargada');
    expect(await dice(svc.cerrar(d, b, true))).toBe('OK');
    svc.dia = '2031-01-12';
  });

  it('una nota que no salió de la Suite frena otra devolución del mismo ticket', async () => {
    const t = await cobrado();
    await nota('8000008', t.corto, 40);
    expect((await svc.ticket(t.folio, {})).reasons.join()).toContain('UA2501-8000008');
    expect(await dice(svc.registrar(pido(t)))).toContain('no salió de la Suite');
  });

  it('cobrado por transferencia: por ahora no se registra', async () => {
    const t = await cobrado();
    await entregado(t, 0, 135);
    expect(await dice(svc.registrar(pido(t)))).toContain('transferencia');
  });

  it('DV2: el ticket que cobró la Suite se quita sólo con código; el de la mesa, como siempre', async () => {
    const [m, s] = [await cobrado(), await cobrado(135, 'suite')];
    expect(await dice(mesa.unlink(m.order, 'liga equivocada', {}))).toBe('OK');
    expect(await dice(mesa.unlink(s.order, 'liga equivocada', {}))).toContain('código');
    const { code } = await como('encargada', () => svc.generarParaDesligar(s.order));
    expect(await dice(mesa.unlink(s.order, 'liga equivocada', {}, code === '123456' ? '654321' : '123456'))).toContain('no coincide');
    expect(await dice(mesa.unlink(s.order, 'liga equivocada', {}, code))).toBe('OK');
    expect((await trx('commercial.order_kepler_documents').where({ order_id: s.order }).first()).unlinked_at).not.toBeNull();
  });

  it('con una devolución registrada, la liga ya no se quita', async () => {
    const t = await cobrado();
    await svc.registrar(pido(t));
    expect(await dice(mesa.unlink(t.order, 'liga equivocada', {}))).toContain('DEV-');
  });

  it('la base: otra empresa no ve nada, nadie borra y lo registrado no se edita', async () => {
    const t = await cobrado();
    const d = await svc.registrar(pido(t));
    tenant = OTRO;
    expect(await svc.lista({})).toMatchObject({ open: [], ended: [] });
    expect(await dice(svc.cancelar(d.id, 'de otra empresa'))).toContain('no encontrada');
    tenant = M;
    const app = (sql: string) => dice(tk.run((x) => x.raw(sql, [d.id])));
    expect(await app('DELETE FROM commercial.presale_returns WHERE id = ?')).toContain('permission denied');
    expect(await app('UPDATE commercial.presale_return_lines SET amount = 1 WHERE return_id = ?')).toContain('permission denied');
    expect(await app('UPDATE commercial.presale_returns SET amount = 1 WHERE id = ?')).toContain('no se edita');
    expect(await app(`UPDATE commercial.presale_returns SET status = 'autorizada', decided_at = now(), decided_by = requested_by WHERE id = ?`)).toContain('no_se_autoriza_sola');
    expect(await app(`UPDATE commercial.presale_returns SET status = 'cerrada' WHERE id = ?`)).toContain('no puede pasar');
  });

  it('bajar la migración se niega si ya hay devoluciones', async () => {
    expect(await dice(trx.transaction((sp) => MIG.down(sp)))).toContain('no se borra');
  });
});
