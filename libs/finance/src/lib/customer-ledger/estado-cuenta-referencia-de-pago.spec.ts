import 'reflect-metadata';
import { referenciaDePagoDeCliente } from '@megadulces/contracts';
import { EstadoCuentaClienteDocument, type DetalleEC } from './estado-cuenta-cliente.document';
import { leerCodigosDeCliente, referenciaDePago } from '../bank/cobros-clientes/propuesta-cobro';

/**
 * `[CAU.3.7]` La referencia de pago que se le pide al cliente (`MD` + sucursal + código) llega a lo que Crédito ya le
 * manda —el PDF del estado de cuenta— y es la MISMA que el banco lee: lo que la Suite imprime, la Suite lo reconoce.
 */

const DET = (over: Partial<DetalleEC> = {}, cliente: Partial<DetalleEC['cliente']> = {}): DetalleEC => ({
  hoy: '2026-12-17',
  cliente: { sucursal: '06', cliente_code: 'C3040', cliente_nombre: 'CLIENTE DE PRUEBA', rfc: null, vendedor: null,
    vendedor_nombre: null, limite_credito: null, dias_credito: null, ...cliente },
  saldo: 1000, vencido: 0, saldo_a_favor: 0, sin_documento: 0,
  partidas: [{ doc_label: 'Venta crédito', folio_digital: '0000580', fecha: '2026-12-01', vencimiento: '2026-12-31',
    importe: 1000, saldo_documento: 1000, dias_vencido: null, vencida: false, saldada: false }],
  ...over,
} as DetalleEC);
const doc = new EstadoCuentaClienteDocument(null as never, null as never, null as never);
const EMISOR = { nombre: 'EMISOR', rfc: 'MDU000000AAA' };
const texto = (h: string) => h.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('[CAU.3.7] la referencia de pago, de ida y vuelta', () => {
  it('lo que se imprime es lo que el banco lee: misma sucursal y mismo código', () => {
    for (const [s, c] of [['06', 'C3040'], ['08', '25025'], ['01', 'AB123']] as const) {
      const ref = referenciaDePagoDeCliente(s, c)!;
      const leidos = leerCodigosDeCliente([`SPEI RECIBIDO ${ref} PAGO FACTURAS`]);
      expect(leidos).toContainEqual(expect.objectContaining({ sucursal: s, codigo: c }));
    }
  });

  it('finance y contracts dan la misma referencia (una sola regla)', () => {
    expect(referenciaDePago('06', 'c3040')).toBe('MD06C3040');
    expect(referenciaDePagoDeCliente('06', 'c3040')).toBe('MD06C3040');
  });

  it('un código que no cabe no tiene referencia (no se inventa una que el banco no lea)', () => {
    expect(referenciaDePagoDeCliente('06', 'AAAA 99')).toBeNull();
    expect(referenciaDePagoDeCliente('06', '99-99')).toBeNull();
    expect(referenciaDePagoDeCliente('6', 'C3040')).toBeNull();
    expect(referenciaDePagoDeCliente(null, 'C3040')).toBeNull();
  });
});

describe('[CAU.3.7] el PDF del estado de cuenta pide la referencia', () => {
  it('con saldo, la imprime', () => {
    expect(texto(doc.html(DET(), EMISOR))).toContain('Referencia de pago: MD06C3040');
  });

  it('sin saldo, o con un código que no cabe, no pide ninguna', () => {
    expect(texto(doc.html(DET({ saldo: 0 }), EMISOR))).not.toContain('Referencia de pago');
    expect(texto(doc.html(DET({}, { cliente_code: 'AAAA 99' }), EMISOR))).not.toContain('Referencia de pago');
  });
});
