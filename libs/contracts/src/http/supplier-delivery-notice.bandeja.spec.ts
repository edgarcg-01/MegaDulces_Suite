import { facturasPorSucursal, type DestinoDelVale } from './supplier-delivery-notice.contract';

const d = (sucursal: string, supplier_code = 'P1'): DestinoDelVale =>
  ({ sucursal, supplier_code, supplier_name: null, open_oc: 1, can_confirm: true });

describe('[PQ.112.5] N2 — cuántas facturas por registrar lleva cada sucursal', () => {
  it('cada sucursal cuenta las facturas que caen en ella; la suma pasa del total porque una factura cae en varias (anexo R, M21)', () => {
    const pendientes = [
      { destinations: [d('01'), d('08')] },
      { destinations: [d('08')] },
      { destinations: [d('03'), d('05'), d('08')] },
    ];
    const c = facturasPorSucursal(pendientes);
    expect(c).toEqual({ '01': 1, '03': 1, '05': 1, '08': 3 });
    // La bandeja cuenta lo mismo que la suma por sucursal: cada pareja factura × sucursal, una vez.
    const parejas = pendientes.reduce((s, f) => s + new Set(f.destinations.map((x) => x.sucursal)).size, 0);
    expect(Object.values(c).reduce((s, n) => s + n, 0)).toBe(parejas);
    expect(parejas).toBeGreaterThan(pendientes.length);
  });

  it('dos proveedores de la misma factura con OC en la misma sucursal cuentan UNA vez', () => {
    expect(facturasPorSucursal([{ destinations: [d('08', 'P1'), d('08', 'P2'), d('01', 'P2')] }])).toEqual({ '01': 1, '08': 1 });
  });

  it('sin facturas, ninguna sucursal (no un cero inventado por sucursal)', () => {
    expect(facturasPorSucursal([])).toEqual({});
  });
});
