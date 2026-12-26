/**
 * `[MCP.79]` R2 — Un pedido que la vendedora declaró pagado con tarjeta, cheque o a crédito no se lee en devoluciones
 * como «sin cobrar» (que diría que el cliente no pagó), y no se le regresa en efectivo.
 */
import { comoSeCobro, motivosParaCerrar } from './devoluciones.reglas';

describe('[MCP.79] R2 devoluciones con medios declarados', () => {
  const entrega = { entregado: true, enGuia: true };

  it('sin otros medios, igual que antes', () => {
    expect(comoSeCobro({ ...entrega, efectivo: 100, transferencia: 0 })).toEqual({ medio: 'efectivo', cobrado: 100 });
    expect(comoSeCobro({ ...entrega, efectivo: 0, transferencia: 0, otros: 0 })).toEqual({ medio: 'sin_cobrar', cobrado: 0 });
    expect(comoSeCobro({ ...entrega, efectivo: 0, transferencia: 0, otros: null })).toEqual({ medio: 'sin_cobrar', cobrado: 0 });
  });

  it('con tarjeta, cheque o crédito: «otro medio», y lo cobrado los suma en centavos', () => {
    expect(comoSeCobro({ ...entrega, efectivo: 0, transferencia: 0, otros: 100 })).toEqual({ medio: 'otro_medio', cobrado: 100 });
    expect(comoSeCobro({ ...entrega, efectivo: 30.1, transferencia: 0.2, otros: 49.7 })).toEqual({ medio: 'otro_medio', cobrado: 80 });
  });

  it('NEGATIVO: lo pagado con otro medio no se regresa en efectivo', () => {
    const base = {
      autorizado: 30, nota: { folio: 'UA2501-0000001', fecha: '2026-12-17', importe: 30 }, ligada: true, hoy: '2026-12-17', fechaTicket: '2026-12-16',
      motivo: '', medio: 'efectivo', regresa: 30 as number | null, puedeOtroDia: false,
    };
    expect(motivosParaCerrar({ ...base, cobro: 'efectivo' })).toEqual([]);
    expect(motivosParaCerrar({ ...base, cobro: 'otro_medio' }).join(' ')).toContain('sólo se regresa en efectivo');
  });
});
