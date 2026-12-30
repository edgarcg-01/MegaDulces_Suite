import { agruparPorProveedor, type LineaCompra, type OrigenCosto } from './pedido-requisicion-global';
import { notaPrecio, notasPrecio } from './pedido-requisicion-pdf';

/** `[PQ.203]` La nota al pie dice de dónde salió ESE precio. Los textos esperados salen de D61, no del código. */
const AL = new Date(2026, 11, 29, 18, 24);
const p = (sku: string, ...origenes: OrigenCosto[]) => ({ sku, origenes });

describe('[PQ.203] notasPrecio — el papel no manda a corregir donde no sirve', () => {
  it('línea apagada: el mismo texto de siempre', () => {
    expect(notasPrecio(AL, [{ sku: '1' }, p('2', 'ficha')])).toEqual([notaPrecio(AL)]);
    expect(notasPrecio(AL, [])).toEqual([notaPrecio(AL)]);
  });

  it('⛔ última entrada: no dice que sale de la ficha ni pide corregirla', () => {
    const [t, ...mas] = notasPrecio(AL, [p('92005', 'last_receipt'), p('92001', 'last_receipt')]);
    expect(mas).toEqual([]);
    expect(t).toContain('última entrada de este proveedor');
    expect(t).toContain('sin impuestos');
    expect(t).not.toContain('Costos por Proveedor por Productos');
    expect(t).not.toContain('corríjalo en Kepler');
  });

  it('capturado: se corrige en el pedido', () => {
    const [t] = notasPrecio(AL, [p('92002', 'captured')]);
    expect(t).toContain('capturó Compras');
    expect(t).toContain('corríjalo en el pedido');
  });

  it('hoja mezclada: cada nota dice de qué códigos habla, y ninguno se queda sin nota', () => {
    const ns = notasPrecio(AL, [p('92005', 'last_receipt'), p('92002', 'captured'), p('17083', 'ficha'), p('92001', 'last_receipt', 'captured')]);
    expect(ns.map((n) => n.split(': ')[0])).toEqual(['17083', '92005, 92001', '92002, 92001']);
  });

  it('la hoja junta los orígenes de sus sucursales, sin repetirlos', () => {
    const l = (branchCode: string, origenCosto?: OrigenCosto): LineaCompra => ({
      supplierId: 'a', supplierName: 'A', productId: 'x', sku: '92005', nombre: 'VASO', uxc: 20, unidad: 'paq', branchCode, branchName: branchCode,
      entregaCode: branchCode, entregaName: branchCode, cajas: 1, valor: 100, costoCaja: 86.2, origenCosto,
    });
    const de = (...ls: LineaCompra[]) => agruparPorProveedor(ls)[0].productos[0].origenes;
    expect(de(l('01', 'last_receipt'), l('07', 'last_receipt'), l('03', 'captured'))).toEqual(['last_receipt', 'captured']);
    expect(de(l('01'))).toBeUndefined();
  });
});
