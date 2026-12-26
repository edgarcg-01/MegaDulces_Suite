import { BadRequestException, NotFoundException } from '@nestjs/common';
import { estadoDelPedidoFactura } from '@megadulces/contracts/pos/protocolo-caja';
import { folioFiscal, PosFacturaPedidosController, PosFacturaPedidosService } from './pos-factura-pedidos.controller';

/**
 * `[PDV.VAL]` R2 — La bandeja de la sucursal: la puerta (una llave por acto, ley 8), el folio fiscal como lo pegan, y el
 * estado DERIVADO (lo dice el testigo del SAT, no un clic). Lo que hace con la base: pos-factura-pedidos.it.spec.ts.
 */
const AHORA = new Date('2026-12-19T12:00:00-06:00');
const pedido = (o: Partial<Parameters<typeof estadoDelPedidoFactura>[0]> = {}) => ({ rfc: 'AAA010101AA1', vence_at: '2026-12-20T23:59:59-06:00', cfdi: null, ...o });
const cfdi = (testigo: { receptor_rfc: string; total: number; vigente: boolean } | null) => ({ uuid: 'X', capturado_por: 'ANA', capturado_at: AHORA.toISOString(), testigo });

describe('[PDV.VAL] R2 la bandeja de la sucursal', () => {
  it('ver y dar el folio piden la llave de atender pedidos', () => {
    expect(Reflect.getMetadata('permissions', PosFacturaPedidosController.prototype.listar)).toEqual(['STORE_POS_FACTURA_ATENDER']);
    expect(Reflect.getMetadata('permissions', PosFacturaPedidosController.prototype.darFolio)).toEqual(['STORE_POS_FACTURA_ATENDER']);
  });

  it('el folio fiscal como lo pegan (minúsculas, espacios, «UUID:») queda como lo guarda el SAT; otra cosa no es folio', () => {
    expect(folioFiscal(' uuid: 162bbf00-4afb-4d0b-9457-d7b71307ab62 ')).toBe('162BBF00-4AFB-4D0B-9457-D7B71307AB62');
    expect(folioFiscal('Folio fiscal 162BBF00-4AFB-4D0B-9457-D7B71307AB62')).toBe('162BBF00-4AFB-4D0B-9457-D7B71307AB62');
    expect(folioFiscal('P-000001')).toBeNull();
    expect(folioFiscal('162BBF00-4AFB-4D0B-9457')).toBeNull();
  });

  it('el estado lo dice el testigo: sin folio, por facturar o vencido; con folio, por confirmar, facturado o no cuadra', () => {
    expect(estadoDelPedidoFactura(pedido(), AHORA)).toBe('por_facturar');
    expect(estadoDelPedidoFactura(pedido({ vence_at: '2026-12-19T11:00:00-06:00' }), AHORA)).toBe('vencido');
    expect(estadoDelPedidoFactura(pedido({ cfdi: cfdi(null) }), AHORA)).toBe('por_confirmar');
    expect(estadoDelPedidoFactura(pedido({ cfdi: cfdi({ receptor_rfc: 'aaa010101aa1', total: 10, vigente: true }) }), AHORA)).toBe('facturado');
    // Control: un folio dado se queda aunque el plazo pase; vencer es sólo para lo que nadie facturó.
    expect(estadoDelPedidoFactura(pedido({ vence_at: '2026-12-19T11:00:00-06:00', cfdi: cfdi(null) }), AHORA)).toBe('por_confirmar');
  });

  it('NEGATIVA: un CFDI de otro RFC, o cancelado, no cuenta como facturado', () => {
    expect(estadoDelPedidoFactura(pedido({ cfdi: cfdi({ receptor_rfc: 'BBB010101BB1', total: 10, vigente: true }) }), AHORA)).toBe('no_cuadra');
    expect(estadoDelPedidoFactura(pedido({ cfdi: cfdi({ receptor_rfc: 'AAA010101AA1', total: 10, vigente: false }) }), AHORA)).toBe('no_cuadra');
  });

  it('NEGATIVA: un pedido o un folio con otra forma se rechaza sin tocar la base', async () => {
    const tk = { run: vi.fn() };
    const s = new PosFacturaPedidosService(tk as never, { requireTenantId: () => 'T', get: () => ({ username: 'ANA' }) } as never, {} as never);
    await expect(s.darFolio('no-es-uuid', { uuid: '162BBF00-4AFB-4D0B-9457-D7B71307AB62' })).rejects.toThrow(NotFoundException);
    await expect(s.darFolio('0f0e0d0c-0b0a-4908-8706-050403020100', { uuid: 'P-000001' })).rejects.toThrow(BadRequestException);
    expect(tk.run).not.toHaveBeenCalled();
  });
});
