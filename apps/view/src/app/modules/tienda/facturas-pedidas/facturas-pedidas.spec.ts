import type { PedidoFacturaSucursal } from '@megadulces/contracts/pos/protocolo-caja';
import { celularLegible, cuenta, datosParaCopiar, folioCorto, pendientes, porQueNoCuadra, resueltos, textoEstado, venceTexto } from './facturas-pedidas.logica';

/** `[PDV.VAL]` R2 — Lo que decide la bandeja de facturas pedidas. Datos sintéticos (RFC con forma, no de nadie). */
const p = (o: Partial<PedidoFacturaSucursal>): PedidoFacturaSucursal => ({
  id: 'x', warehouse_code: '04', folio: 'P-000001', fecha: '2026-12-19', total_con_impuestos: 100, practica: true,
  rfc: 'AAA010101AA1', razon_social: 'ABARROTES DE PRUEBA', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000',
  correo: null, origen_datos: 'capturado', registrar: false, celular: null, pedido_at: '2026-12-19T16:00:00.000Z',
  vence_at: '2026-12-21T05:59:59.000Z', cfdi: null, estado: 'por_facturar', candidatos: [], ...o,
});

describe('[PDV.VAL] R2 la bandeja de facturas pedidas', () => {
  it('arriba lo más urgente: un folio que no cuadra, luego lo que vence primero, y al final lo que espera al SAT', () => {
    const ps = [
      p({ id: 'espera', estado: 'por_confirmar' }),
      p({ id: 'tarde', vence_at: '2026-12-22T05:59:59.000Z' }),
      p({ id: 'pronto', vence_at: '2026-12-20T05:59:59.000Z' }),
      p({ id: 'mal', estado: 'no_cuadra' }),
      p({ id: 'hecha', estado: 'facturado' }),
      p({ id: 'vieja', estado: 'vencido' }),
    ];
    expect(pendientes(ps).map((x) => x.id)).toEqual(['mal', 'pronto', 'tarde', 'espera']);
    expect(resueltos(ps).map((x) => x.id).sort()).toEqual(['hecha', 'vieja']);
    expect(cuenta(ps)).toEqual({ por_facturar: 2, por_confirmar: 1, facturado: 1, no_cuadra: 1, vencido: 1 });
  });

  it('el estado en palabras; sólo lo que pide algo lleva tono', () => {
    expect(textoEstado('no_cuadra')).toEqual({ texto: 'Revisa el folio', severidad: 'danger' });
    expect(textoEstado('facturado').texto).toBe('Facturada');
    expect(textoEstado('por_confirmar').severidad).toBe('secondary');
  });

  it('por qué no cuadra: cancelada, o de otro RFC; si cuadra, nada', () => {
    const cfdi = (rfc: string, vigente: boolean) => ({ uuid: 'U', capturado_por: 'ANA', capturado_at: '', testigo: { receptor_rfc: rfc, total: 100, vigente } });
    expect(porQueNoCuadra(p({ estado: 'no_cuadra', cfdi: cfdi('AAA010101AA1', false) }))).toBe('Esa factura está cancelada ante el SAT.');
    expect(porQueNoCuadra(p({ estado: 'no_cuadra', cfdi: cfdi('BBB010101BB1', true) }))).toBe('Esa factura es para el RFC BBB010101BB1, no para AAA010101AA1.');
    expect(porQueNoCuadra(p({ estado: 'facturado', cfdi: cfdi('AAA010101AA1', true) }))).toBeNull();
  });

  it('los datos para Kepler en su orden; el correo sólo si lo dejó', () => {
    expect(datosParaCopiar(p({})).map((d) => d.rotulo)).toEqual(['RFC', 'Razón social', 'Régimen fiscal', 'Uso del CFDI', 'Código postal']);
    expect(datosParaCopiar(p({ correo: 'a@b.mx' })).at(-1)).toEqual({ rotulo: 'Correo', valor: 'a@b.mx' });
  });

  it('cuándo vence, contra hoy en México; el celular y el folio legibles', () => {
    const ahora = new Date('2026-12-19T18:00:00-06:00');
    expect(venceTexto(p({ vence_at: '2026-12-19T23:59:59-06:00' }), ahora)).toBe('Vence hoy');
    expect(venceTexto(p({ vence_at: '2026-12-20T23:59:59-06:00' }), ahora)).toBe('Vence mañana');
    expect(celularLegible('3531234567')).toBe('353 123 4567');
    expect(folioCorto('162BBF00-4AFB-4D0B-9457-D7B71307AB62')).toBe('162BBF00…AB62');
  });
});
