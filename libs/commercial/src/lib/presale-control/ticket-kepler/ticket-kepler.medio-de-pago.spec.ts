/**
 * `[MCP.74]` El ticket lleva el medio con que pagó el cliente (anexo TK §21).
 *
 * Testigo, medido en prod (sólo lectura) el 2026-12-17 sobre los tickets `U-D-10` del mostrador de 30 días: la columna
 * del medio lleva el total y las demás `'0'`, con `c86` vacía; `c97` es «lo que entregó | el cambio» y sin efectivo va
 * `0|0`. Antes la Suite escribía todo en `c83` (efectivo) y dejaba las otras cinco como venían en el ticket que clona.
 */
import { armarTicket, columnasDelPago, medioDelCobro, type CapturaTicket, type ClienteTicket, type FichaTicket, type LineaPedidoTicket } from './ticket-kepler.armador';

const ficha: FichaTicket = {
  nombre: 'PRODUCTO', unidadBase: 'PZA', iva: 0, ieps: 0, costoEstandar: 2.4, costoPresentacion: 2.4, factorPresentacion: 1,
  precioLista: 3.01, costoPromedio: 2.4, existencia: 631,
};
const cliente: ClienteTicket = {
  clave: 'C1', nombre: 'CLIENTE C1', rfc: 'XAXX010101000', c33: 'CALLE C1', c34: 'CENTRO', c35: 'MICHOACAN 59300',
  condicion: 'Pago de contado', diasCredito: 0, c19: '0',
};
const captura: CapturaTicket = { caja: 4, apertura: 1, folio: '0004012', fecha: '2026-12-05', hora: '10:00', usuario: '61', vendedor: '1V001', marca: 'PD-2026-02937' };
const lineas: LineaPedidoTicket[] = [{ sku: '91100', cantidad: 2, presentacion: 'PZA', factor: 1, importe: 6.02 }];
const armar = (medio?: unknown) =>
  armarTicket({ lineas, descuentoCanasta: 0 }, new Map([['91100', ficha]]), cliente, { ...captura, medio } as CapturaTicket);
const pago = (medio?: unknown) => {
  const r = armar(medio);
  if (!r.ok) throw new Error(r.motivos.join());
  const c = r.plan.cabecera;
  return { c83: c['c83'], c84: c['c84'], c85: c['c85'], c86: c['c86'], c87: c['c87'], c88: c['c88'], c97: c['c97'] };
};

describe('[MCP.74] el ticket lleva el medio con que pagó el cliente', () => {
  it('⭐ efectivo: el total en c83 y c97 = total|0, como hasta hoy', () => {
    expect(pago('cash')).toEqual({ c83: '6.02', c84: '0', c85: '0', c86: '', c87: '0', c88: '0', c97: '6.02|0' });
  });

  it('⭐ tarjeta de crédito: el total en c84, c83 en 0 y c97 = 0|0', () => {
    expect(pago('credit_card')).toEqual({ c83: '0', c84: '6.02', c85: '0', c86: '', c87: '0', c88: '0', c97: '0|0' });
  });

  it('⭐ tarjeta de débito: el total en c85', () => {
    expect(pago('debit_card')).toEqual({ c83: '0', c84: '0', c85: '6.02', c86: '', c87: '0', c88: '0', c97: '0|0' });
  });

  it('⭐ transferencia: el total en c87', () => {
    expect(pago('transfer')).toEqual({ c83: '0', c84: '0', c85: '0', c86: '', c87: '6.02', c88: '0', c97: '0|0' });
  });

  it('las seis columnas se escriben siempre, para no heredar el pago del ticket que se clona', () => {
    for (const m of ['cash', 'credit_card', 'debit_card', 'transfer', undefined]) {
      expect(Object.keys(pago(m)).every((k) => typeof pago(m)[k as 'c83'] === 'string')).toBe(true);
    }
  });

  it('la suma de las columnas de pago es el total, al centavo', () => {
    for (const m of ['cash', 'credit_card', 'debit_card', 'transfer'] as const) {
      const p = columnasDelPago(m, 1027.5);
      const suma = ['c83', 'c84', 'c85', 'c86', 'c87', 'c88'].reduce((s, k) => s + Math.round(Number(p?.[k] || 0) * 100), 0);
      expect(suma).toBe(102750);
    }
  });

  it('sin medio (el ensayo y lo de antes): efectivo, igual que antes de MCP.74', () => {
    expect(pago(undefined)).toEqual(pago('cash'));
  });

  it('NEGATIVO: un medio que no es de los cuatro no escribe y lo dice', () => {
    for (const m of ['cheque', 'CASH', '', 'c84', 'toString', '__proto__', 7, null]) {
      const r = armar(m);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.motivos.join()).toMatch(/medio de pago .* no es uno de los que se cobran en Kepler/);
    }
  });

  it('NEGATIVO: lo que llega en el cobro se lee sin adivinar', () => {
    expect(medioDelCobro('transfer')).toBe('transfer');
    for (const m of [undefined, null, '', 'Efectivo', 'tarjeta', 'hasOwnProperty', 1, {}]) expect(medioDelCobro(m)).toBeNull();
  });

  it('NEGATIVO: un total imposible no se reparte', () => {
    expect(columnasDelPago('cash', -1)).toBeNull();
    expect(columnasDelPago('cash', Number.NaN)).toBeNull();
    expect(columnasDelPago('nada' as never, 10)).toBeNull();
  });
});
