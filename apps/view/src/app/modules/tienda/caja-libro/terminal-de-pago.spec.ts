/**
 * `[PDV.TPV]` Lo que contesta la terminal sólo se vuelve pago si es exactamente lo que se pidió. Sin terminal conectada
 * (hoy), la caja no intenta cobrar con ella.
 */
import { pagoDesdeTerminal, SIN_TERMINAL, type RespuestaTerminal } from './terminal-de-pago';

const aprobado = (o: Partial<Extract<RespuestaTerminal, { aprobado: true }>> = {}): RespuestaTerminal => ({
  aprobado: true, forma: 'tarjeta_debito', autorizacion: ' 0a1b2c ', referencia: '123456789012', ultimos4: '4321',
  terminal: 'T-PRUEBA-01', afiliacion: null, importe: 147.5, ...o,
});

describe('terminal de pago', () => {
  it('sin terminal conectada no está disponible y no aprueba nada', async () => {
    expect(await SIN_TERMINAL.disponible()).toBe(false);
    expect((await SIN_TERMINAL.cobrar({ importe: 1, ticketId: 't', folio: 'P-1' })).aprobado).toBe(false);
  });

  it('un cobro aprobado por lo pedido da el pago con la forma que dijo la terminal', () => {
    const p = pagoDesdeTerminal(aprobado(), 147.5);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect([p.forma.codigo, p.forma.sat, p.referencia]).toEqual(['tarjeta_debito', '28', '0A1B2C']);
    expect(p.datos.terminal).toBe('T-PRUEBA-01');
  });

  it('NEGATIVA: un centavo de diferencia no se aplica', () => {
    const p = pagoDesdeTerminal(aprobado({ importe: 147.49 }), 147.5);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.motivo).toMatch(/147\.49.*147\.50/);
  });

  it('NEGATIVA: rechazado, sin autorización o con una forma que no es tarjeta, no se aplica', () => {
    expect(pagoDesdeTerminal({ aprobado: false, motivo: 'Fondos insuficientes' }, 10)).toEqual({ ok: false, motivo: 'Fondos insuficientes' });
    expect(pagoDesdeTerminal(aprobado({ autorizacion: '  ' }), 147.5).ok).toBe(false);
    expect(pagoDesdeTerminal(aprobado({ forma: 'efectivo' as never }), 147.5).ok).toBe(false);
  });
});
