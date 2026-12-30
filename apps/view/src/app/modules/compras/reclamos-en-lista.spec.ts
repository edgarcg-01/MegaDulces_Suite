import type { ReceivingClaim } from './receiving-claims.service';
import { cualesDelVale, decisionDelReclamo, decisionesAnteriores, delMismoVale, diferenciaDelReclamo, reclamoEnLista, siguientePorDecidir, totalDeReclamos } from './reclamos-en-lista';

/** `[PQ.112.19]` Cómo se lee un reclamo en la bandeja de Compras. Vectores sintéticos (el repo es público). */
const reclamo = (id: string, o: Partial<ReceivingClaim> = {}): ReceivingClaim => ({
  id, folio: '0007401', source_ref: null, entry_write_id: 'c1', oc_folio: '7400001', counted_by: 'quien_cuenta', closed_by: 'quien_cierra', decision: null, decisions: [],
  kind: 'faltante', status: 'open', sku: id, product_name: `PRODUCTO ${id}`, product_id: null, expected_qty: 72, received_qty: 45, qty_claimed: 27, qty_unit: 'PZA',
  unit_cost: 12.4, amount: 334.8, amount_source: 'con_impuesto', responsible_kind: 'supplier', responsible_code: 'P0009', responsible_label: 'DULCES', supplier_id: 's1',
  supplier_name: 'Dulces del Bajío', responsible_warehouse_id: null, responsible_warehouse_code: null, responsible_warehouse_name: null, warehouse_id: 'w1',
  warehouse_code: '01', warehouse_name: 'X', opened_at: '2026-12-29T12:00:00-06:00', claimed_at: null, claimed_by_username: null, claim_channel: null, resolved_at: null,
  resolved_by_username: null, resolution_note: null, notes: null, age_days: 0, ...o,
});

describe('un reclamo en palabras', () => {
  it('⭐ la diferencia dice cuánto y para qué lado', () => {
    expect(diferenciaDelReclamo(reclamo('A'))).toBe('Faltan 27 pz');
    expect(diferenciaDelReclamo(reclamo('A', { qty_claimed: 1 }))).toBe('Falta 1 pz');
    expect(diferenciaDelReclamo(reclamo('A', { kind: 'sobrante', qty_claimed: 1.5, qty_unit: 'KG' }))).toBe('Sobran 1.5 kg');
    expect(diferenciaDelReclamo(reclamo('A', { kind: 'dañado', qty_claimed: 4 }))).toBe('Dañado: 4 pz');
    expect(diferenciaDelReclamo(reclamo('A', { kind: 'dañado', qty_claimed: null }))).toBe('Dañado: falta la cantidad');
    // El documento trae más de una unidad: no se escoge una.
    expect(diferenciaDelReclamo(reclamo('A', { qty_unit: 'ambigua' }))).toBe('Faltan 27');
  });

  it('⭐ la decisión, o cómo terminó', () => {
    expect(decisionDelReclamo({ status: 'open', decision: null })).toBe('Falta decidir');
    expect(decisionDelReclamo({ status: 'claimed', decision: 'nota_credito' })).toBe('Nota de crédito');
    expect(decisionDelReclamo({ status: 'claimed', decision: null })).toBe('Reclamado');
    expect(decisionDelReclamo({ status: 'accepted', decision: 'nota_credito' })).toBe('Ya llegó la nota');
    expect(decisionDelReclamo({ status: 'accepted', decision: 'aceptar_sobrante' })).toBe('Nos lo quedamos');
    expect(decisionDelReclamo({ status: 'discarded', decision: 'vale_mal' })).toBe('El vale está mal');
    // Se había pedido la nota y luego se vio que se contó mal.
    expect(decisionDelReclamo({ status: 'discarded', decision: 'nota_credito' })).toBe('Error de conteo');
    expect(decisionDelReclamo({ status: 'written_off', decision: 'devolucion' })).toBe('No se recuperó');
  });

  it('la sucursal va por su nombre, y lo que faltó se ordena antes que lo que sobró', () => {
    expect(reclamoEnLista(reclamo('A')).sucursal_t).toBe('Padre Hidalgo');
    expect(reclamoEnLista(reclamo('A')).diferencia_n).toBe(-27);
    expect(reclamoEnLista(reclamo('A', { kind: 'sobrante' })).diferencia_n).toBe(27);
  });
});

describe('las decisiones que ya no valen', () => {
  const d = (decision: string) => ({ decision, by: 'compras', at: '2026-12-29T12:00:00-06:00', note: null }) as never;

  it('⭐ la vigente no se repite entre las anteriores', () => {
    expect(decisionesAnteriores({ status: 'claimed', decision: 'nota_credito', decisions: [d('devolucion'), d('nota_credito')] })).toEqual([d('devolucion')]);
    expect(decisionesAnteriores({ status: 'discarded', decision: 'vale_mal', decisions: [d('nota_credito'), d('vale_mal')] })).toEqual([d('nota_credito')]);
  });

  it('⛔ si terminó en error de conteo, lo que se había decidido ya no vale', () => {
    expect(decisionesAnteriores({ status: 'discarded', decision: 'nota_credito', decisions: [d('nota_credito')] })).toEqual([d('nota_credito')]);
  });
});

describe('el total de lo que se ve', () => {
  it('⛔ no suma lo que llegó de más ni lo que viene sin impuestos con lo que se reclama', () => {
    const t = totalDeReclamos([
      reclamo('A'), reclamo('B', { amount: 0.1 }), reclamo('C', { amount: 0.2 }), reclamo('D', { kind: 'sobrante', amount: 15 }),
      reclamo('E', { amount_source: 'erp_line', amount: 100 }), reclamo('F', { amount: null, amount_source: 'sin_dato' }),
    ]);
    expect(t).toEqual({ cuantos: 6, reclamado: 335.1, deMas: 15, sinImpuestos: 100 });
  });
});

describe('decidir en fila', () => {
  const filas = [
    reclamo('A'), reclamo('B'), reclamo('C', { kind: 'sobrante' }), reclamo('D', { entry_write_id: 'c2', folio: '0007402' }), reclamo('E', { status: 'claimed' }), reclamo('F', { entry_write_id: 'c3', warehouse_id: 'w2' }),
  ].map(reclamoEnLista);
  const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id);

  it('⭐ juntos van los del mismo vale, sucursal y tipo que nadie ha decidido', () => {
    expect(ids(delMismoVale(filas[0], filas))).toEqual(['A', 'B']);
    expect(ids(delMismoVale(filas[2], filas))).toEqual(['C']);
  });

  it('⭐ la misma recepción sigue junta aunque el folio del vale haya cambiado; otra con el mismo folio, no', () => {
    const xs = [reclamo('A'), reclamo('B', { folio: '0007499' }), reclamo('C', { entry_write_id: 'c9' })].map(reclamoEnLista);
    expect(ids(delMismoVale(xs[0], xs))).toEqual(['A', 'B']);
  });

  it('los capturados a mano, sin recepción, van juntos por folio y sucursal', () => {
    const sin = { entry_write_id: null };
    const xs = [reclamo('A', sin), reclamo('B', sin), reclamo('C', { ...sin, folio: '0007402' }), reclamo('D', { ...sin, warehouse_id: 'w2' }), reclamo('E')].map(reclamoEnLista);
    expect(ids(delMismoVale(xs[0], xs))).toEqual(['A', 'B']);
  });

  it('dice a cuáles se les pone la misma decisión', () => {
    expect(cualesDelVale({ kind: 'faltante' }, 2)).toBe('los 2 que faltaron');
    expect(cualesDelVale({ kind: 'sobrante' }, 3)).toBe('los 3 que sobraron');
    expect(cualesDelVale({ kind: 'dañado' }, 2)).toBe('los 2 del vale');
  });

  it('⭐ sigue el de abajo; al final regresa al primero que quede', () => {
    expect(siguientePorDecidir(filas, new Set(['A', 'B']))?.id).toBe('C');
    expect(siguientePorDecidir(filas, new Set(['F']))?.id).toBe('A');
    expect(siguientePorDecidir(filas, new Set(['A', 'B', 'C', 'D', 'F']))).toBeNull();
  });
});
