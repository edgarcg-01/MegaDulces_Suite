import { estadoDelPedidoFactura, type PedidoFacturaSucursal } from '@megadulces/contracts/pos/protocolo-caja';
import { avisoDevuelto, cuenta, faltaNotaDeCredito, pendientes, resueltos, textoDelPedido } from './facturas-pedidas.logica';

/**
 * `[PDV.SEG]` S16 — La bandeja con tickets que la cajera devolvió. Datos sintéticos (RFC con forma, no de nadie).
 *   devuelto sin folio fiscal            → «Devuelto», a lo resuelto: ya no se factura.
 *   devuelto después de facturarse       → sigue «facturado» por el SAT, pero sube a pendientes en rojo: falta la nota de crédito.
 *   devuelto con un folio que espera     → el SAT manda; el aviso pide revisar.
 */
const AHORA = new Date('2026-12-21T12:00:00-06:00');
const VENCE = '2026-12-22T05:59:59.000Z';
const cfdi = (vigente = true) => ({ uuid: 'U', capturado_por: 'ANA', capturado_at: '', testigo: { receptor_rfc: 'AAA010101AA1', total: 100, vigente } });
const p = (o: Partial<PedidoFacturaSucursal>): PedidoFacturaSucursal => {
  const base = {
    id: 'x', warehouse_code: '04', folio: 'P-000001', fecha: '2026-12-21', total_con_impuestos: 100, practica: true,
    rfc: 'AAA010101AA1', razon_social: 'ABARROTES DE PRUEBA', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000',
    correo: null, origen_datos: 'capturado' as const, registrar: false, celular: null, pedido_at: '2026-12-21T16:00:00.000Z',
    vence_at: VENCE, cfdi: null, candidatos: [], ...o,
  };
  return { ...base, estado: estadoDelPedidoFactura(base, AHORA) };
};

describe('[PDV.SEG] S16 la bandeja con tickets devueltos', () => {
  it('el estado: sin folio fiscal, devuelto; con folio, lo dice el SAT aunque se haya devuelto', () => {
    expect(p({ devuelto: true }).estado).toBe('devuelto');
    expect(p({ devuelto: true, cfdi: cfdi() }).estado).toBe('facturado');
    expect(p({ devuelto: true, cfdi: { ...cfdi(), testigo: null } }).estado).toBe('por_confirmar');
    // devuelto gana sobre el plazo: no es que «venció», es que ya no hay venta.
    expect(estadoDelPedidoFactura({ rfc: 'AAA010101AA1', vence_at: '2026-12-01T05:59:59.000Z', cfdi: null, devuelto: true }, AHORA)).toBe('devuelto');
  });

  it('CONTROL: sin devolución todo sigue como antes', () => {
    expect(p({}).estado).toBe('por_facturar');
    expect(p({ devuelto: false, cfdi: cfdi() }).estado).toBe('facturado');
    expect(avisoDevuelto(p({ cfdi: cfdi() }))).toBeNull();
    expect(faltaNotaDeCredito(p({ cfdi: cfdi() }))).toBe(false);
  });

  it('la cola: la nota de crédito que falta sube detrás de lo que no cuadra; el devuelto sin factura va a lo resuelto', () => {
    const ps = [
      p({ id: 'por_facturar' }),
      p({ id: 'nota', devuelto: true, cfdi: cfdi() }),
      p({ id: 'devuelto', devuelto: true }),
      p({ id: 'no_cuadra', cfdi: cfdi(false) }),
      p({ id: 'facturada', cfdi: cfdi() }),
    ];
    expect(pendientes(ps).map((x) => x.id)).toEqual(['no_cuadra', 'nota', 'por_facturar']);
    expect(resueltos(ps).map((x) => x.id).sort()).toEqual(['devuelto', 'facturada']);
    // Cada pedido está en uno de los dos lados, nunca en los dos ni en ninguno.
    expect(pendientes(ps).length + resueltos(ps).length).toBe(ps.length);
    expect(cuenta(ps)).toEqual({ por_facturar: 1, por_confirmar: 0, facturado: 2, no_cuadra: 1, vencido: 0 });
  });

  it('lo que dice la pastilla y el aviso', () => {
    expect(textoDelPedido(p({ devuelto: true }))).toEqual({ texto: 'Devuelto', severidad: 'secondary' });
    expect(textoDelPedido(p({ devuelto: true, cfdi: cfdi() }))).toEqual({ texto: 'Falta nota de crédito', severidad: 'danger' });
    expect(textoDelPedido(p({ cfdi: cfdi() })).texto).toBe('Facturada');
    expect(avisoDevuelto(p({ devuelto: true }))).toBe('Se devolvió en la caja: ya no se factura.');
    expect(avisoDevuelto(p({ devuelto: true, cfdi: cfdi() }))).toBe('Se devolvió en la caja después de facturarse: haz su nota de crédito en Kepler.');
    expect(avisoDevuelto(p({ devuelto: true, cfdi: cfdi(false) }))).toBe('Se devolvió en la caja: revisa esta factura antes de seguir.');
  });
});
