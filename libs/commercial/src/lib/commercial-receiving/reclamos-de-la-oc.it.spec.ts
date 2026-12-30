/**
 * `[PQ.112.19]` Lo que no cuadra con el vale pasa a Compras (Edgar, 2026-12-29), contra Postgres REAL con el rol de la app y la
 * RLS forzada. Lo que un doble de Knex no ve: los CHECK de la bandeja, la llave que impide duplicar, el costo leído del vale en
 * el ODS y que la diferencia y el cierre se guardan juntos. El testigo es lo sembrado, contado a mano:
 *  · A1 (caja de 24): el vale trae 72 por $720 con IVA 16 % e IEPS 8 % = $12.40 la pieza; llegaron 45. Faltan 27: $334.80.
 *  · A2 (kilos): trae 12.5 por $125 sin impuestos; llegaron 14. Sobran 1.5: $15.00.
 *  · A3: en cero. A4: no viene en el vale y llegaron 5: sin importe. A5: 10 de 10.
 */
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Knex } from 'knex';
import { todayMx } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { crearBaseDesechable, type BaseDesechable } from '../commercial-inventory/trece-mas-trece/base-desechable.arnes-it';
import { AvisoAComprasService } from './aviso-a-compras.service';
import type { IntentoDeOrden } from './orden-entrada-kepler.pasada';
import { OrdenEntradaKeplerAvisoService } from './orden-entrada-kepler.aviso.service';
import { OrdenEntradaKeplerService } from './orden-entrada-kepler.service';
import { RecepcionPorOcCierreService } from './recepcion-por-oc.cierre.service';
import { ReceivingClaimsService } from './receiving-claims.service';
import { pasarDiferenciasACompras } from './reclamos-de-la-oc';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('pasar a Compras lo que no cuadra no se ejerce', '[PQ.112.19]').medir ? describe : describe.skip;
const T = '00000000-0000-0000-0000-00000000d01c';
const SUC = '87';
const TABLA = 'commercial.receiving_claims';

suite('[PQ.112.19] Lo que no cuadra pasa a Compras (rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let cierre: RecepcionPorOcCierreService;
  let compras: ReceivingClaimsService;
  let avisos: Array<{ para_usuario?: string; title: string; message: string; route?: string }>;
  let intento: IntentoDeOrden;
  let pasada: OrdenEntradaKeplerService;

  const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null, username: 'gerente_compras' }) };
  const comoApp = <R>(fn: (trx: Knex.Transaction) => Promise<R>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const tk = { run: (a: unknown, b?: unknown) => comoApp((typeof a === 'string' ? b : a) as never), get global() { return base.knex; } };
  const scope = { assertCanRead: async () => undefined, assertCanWrite: async () => undefined };
  const reclamos = (oc: string) => base.knex(`${TABLA} as c`).join('commercial.purchase_entry_kepler_writes as w', 'w.id', 'c.entry_write_id')
    .where({ 'w.oc_folio': oc }).orderBy('c.sku').select('c.*');
  const cifras = async (oc: string) => (await reclamos(oc)).map((x) => [x.sku, x.kind, Number(x.expected_qty), Number(x.received_qty), Number(x.qty_claimed), x.amount == null ? null : Number(x.amount), x.amount_source, x.notes]);

  /** El vale y lo recibido de la cuenta de arriba. */
  async function sembrar(oc: string, vales: string[]): Promise<void> {
    const k = base.knex;
    const hoy = new Date();
    const cab = (c4: number, c6: string, x = {}) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6, c9: hoy, c43: 'N', c16: 1, c10: 'P0009', c32: 'DULCES DEL BAJIO', c37: null, c38: null, c39: null, ...x });
    await k('kepler_ods.kdm1').insert([cab(35, oc), ...vales.map((v) => cab(37, v, { c37: 35, c38: 1, c39: oc }))]);
    const lin = (c6: string, c7: number, c8: string, c9: number, c11: string, c13: number, c17: string | null, c18: string | null) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6, c7, c8, c9, c11, c13, c17, c18, c29: 1, c32: hoy });
    for (const v of vales) {
      await k('kepler_ods.kdm2').insert([
        lin(v, 1, 'A1', 72, 'CJA', 720, '-16', '-8'), lin(v, 2, 'A2', 12.5, 'KG', 125, null, null), lin(v, 3, 'A3', 0, 'PZA', 0, null, null), lin(v, 4, 'A5', 10, 'PZA', 50, null, null),
      ]);
    }
    const [a1] = await k('commercial.receiving_scan_lines').insert(linea(oc, 'A1', 21, null, 'PZA')).returning('id');
    await k('commercial.receiving_scan_lines').insert([linea(oc, 'A2', 0, 14, 'KG'), linea(oc, 'A4', 5, null, 'PZA'), linea(oc, 'A5', 10, null, 'PZA')]);
    await k('commercial.receiving_boxes').insert({
      tenant_id: T, sucursal: SUC, sku: 'A1', unidad: 'CJA', unidad_base: 'PZA', uxc: 24, consecutivo: 1, caducidad: '2030-04-30', dia_recepcion: hoy,
      color_rollo: 'verde', oc_folio: oc, scan_line_id: a1.id, estado: 'vigente',
    });
  }
  const linea = (oc: string, sku: string, sueltas: number, kilos: number | null, unidad: string) => ({
    tenant_id: T, sucursal: SUC, oc_folio: oc, sku, nombre: `PRODUCTO ${sku}`, unidad_base: unidad, sueltas, kilos,
    request_key: base.knex.raw('gen_random_uuid()'), dia_recepcion: new Date(), created_by: 'quien_recibe',
  });

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'reclamos');
    const k = base.knex;
    if (await k('kepler_ods.kdm1').where({ sucursal: SUC }).first()) throw new Error(`La sucursal ${SUC} ya tiene datos.`);
    await k('commercial.warehouses').insert({ tenant_id: T, code: SUC, name: 'Sucursal de prueba' });
    await k('catalog.suppliers').insert({ tenant_id: T, code: 'P0009', name: 'Dulces del Bajío' });
    await k('kepler_ods.kdii').insert([{ sucursal: SUC, c1: 'A1', c2: 'BOMBON', c11: 'PZA', c83: 'CJA', c84: 24, c77: '10', c79: 240 }]);
    await k('kepler_ods.kdii').insert([{ sucursal: SUC, c1: 'A2', c2: 'GOMITA', c11: 'KG' }, { sucursal: SUC, c1: 'A5', c2: 'CHICLE', c11: 'PZA' }]);
    const aviso = { avisar: async (_t: string, p: Record<string, unknown>) => { avisos.push(p as never); return 1; } };
    cierre = new RecepcionPorOcCierreService(tk as never, ctx as never, scope as never, undefined, aviso as never);
    compras = new ReceivingClaimsService(tk as never, ctx as never);
    pasada = new OrdenEntradaKeplerService(tk as never, { escribir: async () => intento } as never, aviso as never);
  }, 200_000);
  beforeEach(() => { avisos = []; });
  afterAll(async () => { await base?.destruir(); }, 60_000);

  it('⭐ cerrar con diferencias: un renglón por producto que no cuadra, en piezas y en cajas, con impuestos, y un solo aviso', async () => {
    await sembrar('7400001', ['0007401']);
    const v = await cierre.cerrar('7400001', { sucursal: SUC, confirmo_diferencias: true });
    expect(v.en_compras).toBe(3);
    expect(await cifras('7400001')).toEqual([
      ['A1', 'faltante', 72, 45, 27, 334.8, 'con_impuesto', '1 caja y 3 pz (caja de 24)'],
      ['A2', 'sobrante', 12.5, 14, 1.5, 15, 'con_impuesto', null],
      ['A4', 'sobrante', 0, 5, 5, null, 'sin_dato', null],
    ]);
    const [a1] = await reclamos('7400001');
    expect(a1).toMatchObject({ folio: '0007401', product_name: 'BOMBON', qty_unit: 'PZA', status: 'open', responsible_kind: 'supplier', responsible_code: 'P0009', session_id: null, receiving_line_id: null });
    expect(a1.supplier_id).toBeTruthy();
    // La espera se cuenta desde que se cerró, y esta recepción ya no espera que la comparen.
    const w = await base.knex('commercial.purchase_entry_kepler_writes').where({ oc_folio: '7400001' }).first('closed_at', 'compared_at');
    expect([a1.opened_at.getTime(), w.compared_at.getTime()]).toEqual([w.closed_at.getTime(), w.closed_at.getTime()]);
    expect(avisos).toEqual([expect.objectContaining({ sucursal: SUC, ocFolio: '7400001', valeFolio: '0007401', faltan: 1, sobran: 2 })]);
  });

  it('⛔ cerrar otra vez no duplica ni vuelve a avisar', async () => {
    const v = await cierre.cerrar('7400001', { sucursal: SUC, confirmo_diferencias: true });
    expect(v.en_compras).toBe(3);
    expect(await reclamos('7400001')).toHaveLength(3);
    expect(avisos).toEqual([]);
  });

  it('⛔ con dos vales abiertos no se sabe contra cuál comparar: no se inventa un faltante', async () => {
    await sembrar('7400002', ['0007402', '0007403']);
    const v = await cierre.cerrar('7400002', { sucursal: SUC, confirmo_diferencias: true });
    expect(v.en_compras ?? 0).toBe(0);
    expect(await reclamos('7400002')).toEqual([]);
  });

  it('⛔ si no se puede pasar a Compras, tampoco se cierra: no queda una recepción cerrada con la diferencia perdida', async () => {
    await sembrar('7400003', ['0007404']);
    await base.knex('commercial.warehouses').where({ code: SUC }).update({ deleted_at: new Date() });
    await expect(cierre.cerrar('7400003', { sucursal: SUC, confirmo_diferencias: true })).rejects.toThrow(/no tiene almacén en la Suite/);
    expect(await base.knex('commercial.purchase_entry_kepler_writes').where({ oc_folio: '7400003' })).toEqual([]);
    await base.knex('commercial.warehouses').where({ code: SUC }).update({ deleted_at: null });
  });

  it('⭐ la bandeja: se busca por la orden o el vale, lo que sobró no suma a lo reclamado y dice quién contó y quién cerró', async () => {
    const porOc = await compras.list({ search: '7400001', status: 'abiertos' });
    expect(porOc.total).toBe(3);
    expect(porOc.data[0]).toMatchObject({ oc_folio: '7400001', closed_by: 'gerente_compras', counted_by: 'quien_recibe', warehouse_code: SUC, supplier_name: 'Dulces del Bajío' });
    // Los tres se abrieron a la misma hora: el orden no baila entre páginas.
    const paginas = [1, 2, 3].map((page) => compras.list({ search: '7400001', page, pageSize: 1 }));
    expect((await Promise.all(paginas)).map((p) => p.data[0].sku)).toEqual(['A1', 'A2', 'A4']);
    expect(await compras.undecided()).toEqual({ undecided: 3 });
    expect(porOc.kpis).toMatchObject({ open_count: 3, undecided: 3, open_amount: 334.8, open_amount_net: 0, open_without_amount: 0 });
    expect((await compras.list({ search: '0007401' })).total).toBe(3);
  });

  it('⭐ Compras decide: queda quién, cuándo y todas las decisiones; lo que falta cumplir sigue abierto', async () => {
    const [a1, a2, a4] = await reclamos('7400001');
    const espera = await compras.decide(a1.id, { decision: 'entrega_pendiente', note: 'llega el lunes' });
    expect(espera).toMatchObject({ status: 'claimed', decision: 'entrega_pendiente' });
    const nota = await compras.decide(a1.id, { decision: 'nota_credito' });
    expect(nota.decisions.map((d: { decision: string; by: string; note: string | null }) => [d.decision, d.by, d.note])).toEqual([['entrega_pendiente', 'gerente_compras', 'llega el lunes'], ['nota_credito', 'gerente_compras', null]]);
    expect((await compras.decide(a1.id, { decision: 'nota_credito' })).decisions).toHaveLength(2);
    expect(await compras.undecided()).toEqual({ undecided: 2 });
    // La nota de «llega después» no explica la nota de crédito: se queda en su decisión.
    expect(nota.resolution_note).toBeNull();
    // El folio llega después de pedir la nota: se guarda sin cambiar de decisión ni la fecha en que se pidió.
    const folio = await compras.decide(a1.id, { decision: 'nota_credito', note: 'NC 881', seen_decision: 'nota_credito' });
    expect(folio).toMatchObject({ status: 'claimed', resolution_note: 'NC 881', claimed_at: nota.claimed_at });
    expect(folio.decisions).toHaveLength(3);
    expect((await compras.decide(a1.id, { decision: 'nota_credito', note: 'NC 881' })).decisions).toHaveLength(3);
    // Otra persona decidió mientras ésta miraba la pantalla: no se pisa.
    await expect(compras.decide(a1.id, { decision: 'entrega_pendiente', seen_decision: null })).rejects.toThrow('Otra persona ya decidió «Nota de crédito». Revisa y decide otra vez.');
    await expect(compras.resolve(a1.id, { resolution: 'accepted', seen_decision: 'entrega_pendiente' })).rejects.toBeInstanceOf(ConflictException);
    await expect(compras.resolve(a2.id, { resolution: 'written_off' })).rejects.toBeInstanceOf(BadRequestException);
    expect(await compras.decide(a2.id, { decision: 'aceptar_sobrante' })).toMatchObject({ status: 'accepted' });
    expect(await compras.decide(a4.id, { decision: 'vale_mal' })).toMatchObject({ status: 'discarded', resolution_note: 'El vale está mal' });
    await expect(compras.decide(a4.id, { decision: 'devolucion' })).rejects.toBeInstanceOf(ConflictException);
    await expect(compras.decide(a1.id, { decision: 'aceptar_sobrante' })).rejects.toBeInstanceOf(BadRequestException);
    expect((await compras.list({ search: '7400001' })).kpis).toMatchObject({ open_count: 1, undecided: 0, open_amount: 334.8 });
  });

  it('⭐ la sucursal y lo cerrado los filtra el servidor: la lista y las cifras cuentan lo mismo', async () => {
    const aqui = await compras.list({ search: '7400001', warehouse_code: SUC, status: 'cerrados' });
    expect(aqui.data.map((x: { sku: string }) => x.sku).sort()).toEqual(['A2', 'A4']);
    expect(aqui.kpis.open_count).toBe(1);
    const otra = await compras.list({ search: '7400001', warehouse_code: '01' });
    expect([otra.total, otra.kpis.open_count, otra.kpis.open_amount]).toEqual([0, 0, 0]);
    // El selector no se vacía al escoger una sucursal sin nada.
    expect(otra.warehouses).toContain(SUC);
  });

  it('⛔ pasar otra vez la misma diferencia no la duplica ni borra lo que Compras ya decidió', async () => {
    const [a1] = await reclamos('7400001');
    const datos = {
      tenantId: T, cierreId: a1.entry_write_id, sucursal: SUC, ocFolio: '7400001', vale: { serie: 1, folio: '0007401', estado: 'N' },
      delVale: [{ renglon: 1, sku: 'A1', cantidad: 72, unidad: 'CJA', almacen: '1' }] as never, recibido: [{ sku: 'A1', cantidad: 45 }], cerradaEn: new Date().toISOString(),
    };
    expect(await comoApp((trx) => pasarDiferenciasACompras(trx, datos, { userId: null }))).toBeNull();
    const despues = await reclamos('7400001');
    expect(despues).toHaveLength(3);
    expect(despues[0]).toMatchObject({ status: 'claimed', decision: 'nota_credito' });
  });

  it('⛔ la cantidad de estas diferencias la dice la recepción: no se teclea', async () => {
    const [a1] = await reclamos('7400001');
    await expect(compras.setQty(a1.id, 5)).rejects.toThrow();
    expect(Number((await reclamos('7400001'))[0].qty_claimed)).toBe(27);
  });

  it('⛔ la base exige de dónde viene: ni sin origen ni con los dos', async () => {
    const [a1] = await reclamos('7400001');
    await expect(base.knex(TABLA).where({ id: a1.id }).update({ entry_write_id: null })).rejects.toThrow(/origen_chk/);
    await expect(base.knex(TABLA).where({ id: a1.id }).update({ kind: 'otra' })).rejects.toThrow(/kind_chk/);
    await expect(base.knex(TABLA).where({ id: a1.id }).update({ decision: 'tirarlo' })).rejects.toThrow(/decision_chk/);
  });

  describe('el vale llegó después de cerrar (lo encuentra la pasada de Kepler)', () => {
    const encolar = (oc: string) => base.knex('commercial.purchase_entry_kepler_writes').insert({
      tenant_id: T, sucursal: SUC, oc_folio: oc, received: JSON.stringify([{ sku: 'A1', cantidad: 45 }]), status: 'pendiente', attempts: 0, closed_by: 'quien_recibe', closed_at: new Date(),
    });
    const noCuadra = (folio: string): IntentoDeOrden => ({
      tipo: 'vale', vale: { serie: 1, folio, estado: 'N' }, res: { ok: false, motivo: `Lo recibido no cuadra con el vale ${folio}`, reintentable: false },
      noCuadra: [{ renglon: 1, sku: 'A1', cantidad: 72, unidad: 'CJA', almacen: '1' }] as never,
    });
    const estado = (oc: string) => base.knex('commercial.purchase_entry_kepler_writes').where({ oc_folio: oc }).first('status', 'note');

    it('⭐ queda a mano y la diferencia pasa a Compras, con aviso', async () => {
      await base.knex('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: SUC, tipo: 'orden_entrada', encendida: true, tope_dia: null });
      await encolar('7400010');
      intento = noCuadra('0007401');
      await pasada.pasada(T, todayMx());
      expect(await estado('7400010')).toMatchObject({ status: 'a_mano' });
      expect(await cifras('7400010')).toEqual([['A1', 'faltante', 72, 45, 27, 334.8, 'con_impuesto', '1 caja y 3 pz (caja de 24)']]);
      expect(avisos).toHaveLength(1);
    });

    it('⛔ si no se puede pasar, el estado de la orden no se pierde y la nota lo dice', async () => {
      await encolar('7400011');
      // Falla en la base, no antes: sin su propio punto de retorno se llevaría también el estado de la orden.
      intento = { ...noCuadra('0007401'), noCuadra: [{ renglon: 1, sku: 'A1', cantidad: 1e30, unidad: 'CJA', almacen: '1' }] as never } as IntentoDeOrden;
      await base.knex('commercial.warehouses').where({ code: SUC }).update({ deleted_at: null });
      const r = await pasada.pasada(T, todayMx());
      const e = await estado('7400011');
      expect(e.status).toBe('a_mano');
      expect(e.note).toMatch(/Compras no la recibió en su bandeja$/);
      expect(r.fallas.join(' ')).toContain('no pasó a Compras');
      expect(await reclamos('7400011')).toEqual([]);
      await base.knex('commercial.warehouses').where({ code: SUC }).update({ deleted_at: null });
    });
  });

  describe('se cerró sin vale y la escritura no la va a tomar', () => {
    const cab = (c6: string, c39: string) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6, c9: new Date(), c43: 'N', c16: 1, c10: 'P0009', c32: 'DULCES DEL BAJIO', c37: 35, c38: 1, c39 });
    const lin = (c6: string) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 37, c5: 1, c6, c7: 1, c8: 'A1', c9: 72, c11: 'CJA', c13: 720, c17: '-16', c18: '-8', c29: 1, c32: new Date() });
    const cerrada = (oc: string, x = {}) => base.knex('commercial.purchase_entry_kepler_writes').insert({
      tenant_id: T, sucursal: SUC, oc_folio: oc, received: JSON.stringify([{ sku: 'A1', cantidad: 45 }]), status: 'a_mano', note: 'En sombra', attempts: 0, closed_by: 'quien_recibe',
      closed_at: base.knex.raw(`now() - interval '3 days'`), ...x,
    });
    const fila = (oc: string) => base.knex('commercial.purchase_entry_kepler_writes').where({ oc_folio: oc }).first();

    it('⭐ sin vale no se compara; en cuanto Recepción lo captura, la diferencia pasa a Compras con la fecha en que se recibió', async () => {
      await cerrada('7400020', { note: 'En sombra · Compras no la recibió en su bandeja' });
      await pasada.pasada(T, todayMx());
      expect([(await fila('7400020')).compared_at, await reclamos('7400020'), avisos]).toEqual([null, [], []]);
      // La cabecera llega antes que sus renglones: compararla así diría que todo sobró.
      await base.knex('kepler_ods.kdm1').insert(cab('0007420', '7400020'));
      await pasada.pasada(T, todayMx());
      expect([(await fila('7400020')).compared_at, await reclamos('7400020')]).toEqual([null, []]);
      await base.knex('kepler_ods.kdm2').insert(lin('0007420'));
      await pasada.pasada(T, todayMx());
      const w = await fila('7400020');
      expect(w.compared_at).toBeTruthy();
      expect([w.status, w.note]).toEqual(['a_mano', 'En sombra']);
      expect(await cifras('7400020')).toEqual([['A1', 'faltante', 72, 45, 27, 334.8, 'con_impuesto', '1 caja y 3 pz (caja de 24)']]);
      expect((await reclamos('7400020'))[0].opened_at.getTime()).toBe(w.closed_at.getTime());
      expect(avisos).toEqual([expect.objectContaining({ ocFolio: '7400020', valeFolio: '0007420', faltan: 1, sobran: 0 })]);
      await pasada.pasada(T, todayMx());
      expect([await reclamos('7400020'), avisos].map((x) => x.length)).toEqual([1, 1]);
    });

    it('⭐ que llegue su vale despierta a la pasada, aunque la orden ya esté a mano', async () => {
      const oyente = new OrdenEntradaKeplerAvisoService(tk as never, pasada, {} as never);
      await cerrada('7400024');
      const antes = await oyente.firma();
      expect(await oyente.firma()).toBe(antes);
      await base.knex('kepler_ods.kdm1').insert(cab('0007425', '7400024'));
      expect(await oyente.firma()).not.toBe(antes);
      await base.knex('commercial.purchase_entry_kepler_writes').where({ oc_folio: '7400024' }).update({ compared_at: new Date() });
    });

    it('⛔ con dos vales vivos espera a que quede uno', async () => {
      await cerrada('7400021');
      await base.knex('kepler_ods.kdm1').insert([cab('0007421', '7400021'), cab('0007422', '7400021')]);
      await base.knex('kepler_ods.kdm2').insert([lin('0007421'), lin('0007422')]);
      await pasada.pasada(T, todayMx());
      expect(await reclamos('7400021')).toEqual([]);
      await base.knex('kepler_ods.kdm1').where({ c6: '0007421' }).update({ c43: 'C' });
      await pasada.pasada(T, todayMx());
      expect((await reclamos('7400021')).map((x) => x.folio)).toEqual(['0007422']);
    });

    it('⛔ lo que ya se había comparado, y lo cerrado hace más de 60 días, no se revisa hacia atrás', async () => {
      await cerrada('7400022', { compared_at: new Date() });
      await cerrada('7400023', { closed_at: base.knex.raw(`now() - interval '61 days'`) });
      await base.knex('kepler_ods.kdm1').insert([cab('0007423', '7400022'), cab('0007424', '7400023')]);
      await base.knex('kepler_ods.kdm2').insert([lin('0007423'), lin('0007424')]);
      await pasada.pasada(T, todayMx());
      expect([await reclamos('7400022'), await reclamos('7400023')]).toEqual([[], []]);
    });
  });

  it('⛔ un aviso que falla no deja sin aviso a los demás', async () => {
    const k = base.knex;
    await k('identity.role_permissions').insert({ tenant_id: T, role_name: 'prueba_compras_b', permissions: JSON.stringify({ COMPRAS_COSTO_DECIDIR: true }) });
    await k('identity.users').insert(['compra_b1', 'compra_b2'].map((username) => ({ tenant_id: T, username, password_hash: 'x', role_name: 'prueba_compras_b', activo: true })));
    const intentos: string[] = [];
    const servicio = new AvisoAComprasService(tk as never, {
      notifyCritical: async () => undefined,
      notify: async (_t, n) => { intentos.push(String(n.para_usuario)); if (n.para_usuario === 'compra_b1') throw new Error('sin conexión'); },
    });
    const n = await servicio.avisar(T, { sucursal: '01', ocFolio: '1', valeFolio: '0007401', proveedor: null, faltan: 1, sobran: 0 });
    expect(intentos).toEqual(expect.arrayContaining(['compra_b1', 'compra_b2']));
    expect(n).toBe(intentos.length - 1);
  });

  it('⭐ el aviso le llega sólo a Compras, con la bandeja ya buscada en ese vale', async () => {
    const mandados: Array<{ para_usuario?: string; title: string; message: string; route?: string }> = [];
    const servicio = new AvisoAComprasService(tk as never, { notifyCritical: async () => undefined, notify: async (_t, n) => { mandados.push(n as never); } });
    const k = base.knex;
    const rol = (role_name: string, permissions: Record<string, boolean>) => ({ tenant_id: T, role_name, permissions: JSON.stringify(permissions) });
    // La tienda también ve la bandeja; quien decide es Compras.
    await k('identity.role_permissions').insert([rol('prueba_compras', { COMPRAS_COSTO_DECIDIR: true, COMPRAS_HALLAZGOS_VER: true }), rol('prueba_tienda', { COMPRAS_HALLAZGOS_VER: true, COMPRAS_HALLAZGOS_GESTIONAR: true })]);
    const persona = (username: string, role_name: string, activo = true) => ({ tenant_id: T, username, password_hash: 'x', role_name, activo });
    await k('identity.users').insert([persona('compra_a', 'prueba_compras'), persona('compra_baja', 'prueba_compras', false), persona('tienda_a', 'prueba_tienda')]);
    const n = await servicio.avisar(T, { sucursal: '01', ocFolio: '1', valeFolio: '0007401', proveedor: 'DULCES DEL BAJIO', faltan: 1, sobran: 2 });
    expect(n).toBe(mandados.length);
    const aQuien = mandados.map((m) => m.para_usuario);
    expect(aQuien).toContain('compra_a');
    expect(aQuien).not.toContain('compra_baja');
    expect(aQuien).not.toContain('tienda_a');
    for (const m of mandados) expect(m).toMatchObject({ message: 'DULCES DEL BAJIO: falta 1 producto y 2 llegaron de más. Decide qué se hace.', route: '/compras/reclamos?search=0007401&wh=01' });
  });
});
