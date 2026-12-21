import { filtrarPorBusqueda } from '@megadulces/ui-web';
import {
  SIN_RANGO_DIAS, camposDeAviso, camposDeFactura, cumpleFiltroKepler, enRangoDias, fechaLocalDeIso, filtroKeplerDeLaDireccion,
  diferenciaDelTicket, formasDelImporte, hayRangoDias, isoDeFechaLocal, rangoDeLaDireccion, sumaDelTicket, textoDelRango,
} from './vale-entrada-filtros';

/**
 * `[PQ.112.5]` N2.3 — Los filtros del vale de entrada. Los valores son ficticios (el repo es público), con la forma de una factura real de Padre
 * Hidalgo vista en la pantalla de prod el 2026-12-19 (folio, total con centavos y UUID), no del código que se prueba.
 */
const factura = {
  factura: 'FX-900123', proveedor: 'DULCERIA LA ESTRELLA DEL NORTE', rfc: 'DEN990101AB1',
  uuid: '1A2B3C4D-0000-4000-8000-00000000AB01', total: 48215.70, destinos: [{ supplier_name: 'DULC LA ESTRELLA DEL NORTE SA DE CV' }],
};
const otra = { ...factura, factura: 'F-3609', proveedor: 'PROVEEDOR DE PRUEBA', rfc: 'XAXX010101000', uuid: 'AAAA', total: 1027.3, destinos: [] };

describe('[PQ.112.5] N2.3 los filtros del vale de entrada', () => {
  const buscar = (q: string) => filtrarPorBusqueda([factura, otra], q, camposDeFactura).map((f) => f.factura);

  it('el importe se encuentra como lo pinta la pantalla, como se dicta y sin centavos', () => {
    expect(buscar('$48,215.70')).toEqual(['FX-900123']);
    expect(buscar('48,215.70')).toEqual(['FX-900123']);
    expect(buscar('48215.70')).toEqual(['FX-900123']);
    expect(buscar('48215')).toEqual(['FX-900123']);
  });

  it('el UUID se encuentra completo o por su principio, sin importar mayúsculas', () => {
    expect(buscar('1a2b3c4d-0000-4000-8000-00000000ab01')).toEqual(['FX-900123']);
    expect(buscar('1A2B3C4D')).toEqual(['FX-900123']);
  });

  it('sigue encontrando por folio, proveedor (SAT o Kepler) y RFC', () => {
    expect(buscar('900123')).toEqual(['FX-900123']);
    expect(buscar('estrella')).toEqual(['FX-900123']);
    expect(buscar('sa de cv')).toEqual(['FX-900123']);
    expect(buscar('DEN990101')).toEqual(['FX-900123']);
  });

  it('CONTROL: un importe que no es de ninguna no encuentra nada', () => {
    expect(buscar('555,555.55')).toEqual([]);
  });

  it('formasDelImporte no inventa un importe donde no hay', () => {
    expect(formasDelImporte(null)).toEqual([]);
    expect(formasDelImporte(Number.NaN)).toEqual([]);
    expect(formasDelImporte(1027.3)).toEqual(['$1,027.30', '1027.30', '1027']);
  });

  it('el aviso confirmado se encuentra también por el folio con que Kepler lo aplicó', () => {
    const a = { factura: 'FD-1', proveedor: 'X', supplier_code: 'PV001', uuid: 'U', total_with_tax: 10, applied: { folio: '0009001' } };
    expect(filtrarPorBusqueda([a], '0009001', camposDeAviso)).toHaveLength(1);
    expect(filtrarPorBusqueda([a], 'pv001', camposDeAviso)).toHaveLength(1);
  });

  it('el rango incluye sus dos extremos y deja fuera lo de afuera', () => {
    const r = { desde: '2026-12-06', hasta: '2026-12-10' };
    expect(['2026-12-05', '2026-12-06', '2026-12-10', '2026-12-11'].map((d) => enRangoDias(d, r))).toEqual([false, true, true, false]);
    expect(enRangoDias('2026-12-10T23:59:00', r)).toBe(true);
    expect(enRangoDias('2026-12-01', SIN_RANGO_DIAS)).toBe(true);
    expect(enRangoDias('2026-12-11', { desde: '2026-12-11', hasta: null })).toBe(true);
  });

  it('el rango de la dirección ignora lo que no es fecha y acomoda uno al revés', () => {
    expect(rangoDeLaDireccion('2026-12-10', '2026-12-06')).toEqual({ desde: '2026-12-06', hasta: '2026-12-10' });
    expect(rangoDeLaDireccion('ayer', '2026-12-06')).toEqual({ desde: null, hasta: '2026-12-06' });
    expect(hayRangoDias(rangoDeLaDireccion(null, null))).toBe(false);
  });

  it('la fecha del selector es el día local, ida y vuelta', () => {
    expect(isoDeFechaLocal(fechaLocalDeIso('2026-12-06'))).toBe('2026-12-06');
    expect(isoDeFechaLocal(new Date(2026, 11, 6, 23, 30))).toBe('2026-12-06');
  });

  it('el rango se dice en palabras para la tira y la exportación', () => {
    expect(textoDelRango({ desde: '2026-12-06', hasta: '2026-12-10' })).toBe('del 06/12/26 al 10/12/26');
    expect(textoDelRango({ desde: '2026-12-06', hasta: '2026-12-06' })).toBe('del 06/12/26');
    expect(textoDelRango({ desde: null, hasta: '2026-12-10' })).toBe('hasta el 10/12/26');
    expect(textoDelRango(SIN_RANGO_DIAS)).toBe('');
  });

  it('En Kepler: sin aplicar, aplicadas o todas; lo desconocido de la dirección es «todas»', () => {
    const aplicada = { applied: { folio: '1' } };
    const pendiente = { applied: null };
    expect([cumpleFiltroKepler(aplicada, 'sin-aplicar'), cumpleFiltroKepler(pendiente, 'sin-aplicar')]).toEqual([false, true]);
    expect([cumpleFiltroKepler(aplicada, 'aplicadas'), cumpleFiltroKepler(pendiente, 'aplicadas')]).toEqual([true, false]);
    expect([cumpleFiltroKepler(aplicada, 'todas'), cumpleFiltroKepler(pendiente, 'todas')]).toEqual([true, true]);
    expect(filtroKeplerDeLaDireccion('cualquier-cosa')).toBe('todas');
    expect(filtroKeplerDeLaDireccion('sin-aplicar')).toBe('sin-aplicar');
  });
});

/**
 * El ticket de la factura (Edgar, 2026-12-20). Los casos tienen la forma de los que dio prod el 2026-12-20 con valores
 * ficticios: uno con descuento, uno sin, y uno con descuento del 100 % (total $0.00, como F-685156).
 */
describe("[PQ.112.5] el monto de compras se lee como ticket", () => {
  const conDescuento = { subtotal: 1000, descuento: 100, impuestos: 144, total: 1044 };
  const sinDescuento = { subtotal: 224.5, descuento: 0, impuestos: 35.92, total: 260.42 };
  const todoDescuento = { subtotal: 500, descuento: 500, impuestos: 0, total: 0 };

  it("cuadra cuando subtotal − descuento + impuestos da el total, al centavo", () => {
    expect([conDescuento, sinDescuento, todoDescuento].map(diferenciaDelTicket)).toEqual([0, 0, 0]);
  });

  it("CONTROL: dice cuánto falta cuando no cuadra, y null si falta un dato", () => {
    expect(diferenciaDelTicket({ ...sinDescuento, total: 275.29 })).toBe(14.87);
    expect(diferenciaDelTicket({ ...sinDescuento, impuestos: null })).toBeNull();
  });

  it("la suma es la de cada columna, y lo que no tiene desglose se cuenta aparte, no se suma como cero", () => {
    const t = sumaDelTicket([conDescuento, sinDescuento, todoDescuento, { subtotal: null, descuento: null, impuestos: null, total: 99 }]);
    expect(t).toEqual({ subtotal: 1724.5, descuento: 600, impuestos: 179.92, total: 1304.42, sinDesglose: 1, noCuadran: 0 });
  });
});
