import type { BuyFromOption, BuyFromProduct } from '@megadulces/contracts';
import { costoDeProveedor, gruposDeProveedores, proveedorDe, resumir } from './pedido-comprar-a';

const RECIBO = { branch: '01', folio: '0000010', date: '2026-12-19' };
const opcion = (id: string | null, name: string, cost: BuyFromOption['cost']): BuyFromOption =>
  ({ supplier_id: id, code: `K-${name}`, name, last_receipt: RECIBO, cost });
const OFERTA: BuyFromProduct = {
  product_id: 'p1', warehouse_id: 'w1', line: { supplier_id: 'linea', code: 'K-LINEA', name: 'LINEA' },
  proposed: { code: 'K-UNO', reason: 'last_supplier', receipt: RECIBO },
  options: [
    opcion('uno', 'UNO', { status: 'ok', box_cost: 1200, base_cost: 100, verified: false, receipt: RECIBO }),
    opcion('dos', 'DOS', { status: 'review', issue: 'looks_taxed', receipt: RECIBO }),
  ],
};
const propone = (code: string | null): BuyFromProduct => ({ ...OFERTA, proposed: { ...OFERTA.proposed, code } });

describe('[PQ.203] a quién se le compra', () => {
  it('la propuesta del servidor entra sola, y lo que elige la persona gana', () => {
    expect(proveedorDe(OFERTA, undefined)).toEqual({ id: 'uno', name: 'UNO' });
    expect(proveedorDe(OFERTA, { id: 'dos', name: 'DOS' })?.id).toBe('dos');
    expect(proveedorDe(propone('K-LINEA'), undefined)).toEqual({ id: 'linea', name: 'LINEA' });
  });
  it('⛔ sin propuesta, o si el propuesto no tiene ficha, hay que elegir: nunca cae en la línea callado', () => {
    expect(proveedorDe(propone(null), undefined)).toBeNull();
    expect(proveedorDe({ ...OFERTA, options: [opcion(null, 'UNO', OFERTA.options[0].cost)] }, undefined)).toBeNull();
    expect(proveedorDe(undefined, undefined)).toBeNull();
  });
  it('el costo es el de SU entrada; lo capturado no lo cambia', () => {
    expect(costoDeProveedor(OFERTA, 'uno', 999)).toMatchObject({ estado: 'ok', costo: 1200, fuente: 'last_receipt' });
  });
  it('⛔ «por revisar», o nunca entregó: falta hasta que se capture un costo mayor que cero', () => {
    expect(costoDeProveedor(OFERTA, 'dos', undefined)).toEqual({ estado: 'falta', motivo: 'su última entrada parece traer impuestos en el costo' });
    expect(costoDeProveedor(OFERTA, 'dos', 0).estado).toBe('falta');
    expect(costoDeProveedor(OFERTA, 'otro', undefined)).toEqual({ estado: 'falta', motivo: 'no ha entregado este producto en 12 meses' });
    expect(costoDeProveedor(OFERTA, 'dos', 1100)).toMatchObject({ estado: 'ok', costo: 1100, fuente: 'captured' });
  });
  it('⛔ lo recordado y la última entrada se enseñan, pero sigue faltando hasta que la persona lo confirma', () => {
    const REC = { supplier_id: 'dos', box_cost: 1090, date: '2026-12-10', by: 'ANA' };
    const o: BuyFromProduct = { ...OFERTA, captured: [REC], options: [OFERTA.options[0],
      opcion('dos', 'DOS', { status: 'review', issue: 'looks_taxed', receipt: RECIBO, last_box_cost: 1264.4 })] };
    const c = costoDeProveedor(o, 'dos', undefined);
    expect(c).toMatchObject({ estado: 'falta', recordado: REC, referencia: { costo: 1264.4, fecha: '2026-12-19' } });
    expect(resumir([c])).toMatchObject({ estado: 'falta', min: null, recordado: REC, referencia: { min: 1264.4, max: 1264.4 } });
    expect(costoDeProveedor(o, 'otro', undefined)).not.toHaveProperty('recordado');      // es de otro proveedor
    expect(costoDeProveedor(o, 'dos', 1090)).toMatchObject({ estado: 'ok', fuente: 'captured' });
  });
  it('con varias sucursales manda lo que falta, y el costo dice de cuánto a cuánto', () => {
    const ok = costoDeProveedor(OFERTA, 'uno', undefined);
    expect(resumir([ok, { estado: 'falta', motivo: 'x' }])).toMatchObject({ estado: 'falta', motivo: 'x' });
    expect(resumir([ok, { estado: 'error' }]).estado).toBe('error');
    expect(resumir([ok, { ...ok, costo: 1300 } as typeof ok])).toMatchObject({ estado: 'ok', min: 1200, max: 1300, confirmado: false });
    expect(resumir([]).estado).toBe('cargando');
  });
  it('cada proveedor sale una vez; el que no tiene ficha se ve y no se puede elegir', () => {
    const u = { id: 'uno', name: 'UNO' }, d = { id: 'dos', name: 'DOS' }, t = { id: 'tres', name: 'TRES' };
    const g = gruposDeProveedores([u], [u, d], [u, d, t], ['CUATRO']);
    expect(g.map((x) => x.items.map((i) => i.label))).toEqual([['UNO', 'CUATRO (sin alta en la Suite)'], ['DOS'], ['TRES']]);
    expect(g[0].items[1].disabled).toBe(true);
  });
});
