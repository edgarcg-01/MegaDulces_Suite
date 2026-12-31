import type { CompraTarjetaConEscrituraDto, ComprasTarjetaDto, EscrituraCompraDto, FacturaRecibidaDto } from '@megadulces/contracts';
import { comoSeEscribio, enCamino, escritas, pendientes, QUIEN_AUTOMATICO, QUIEN_SOLO_PAGO } from './bancos-tarjeta';

// `[CB.116]` La compra cuyo gasto ya está en Kepler: la Suite sólo registra su pago. Datos inventados: el repo es público.
const F: FacturaRecibidaDto = { uuid: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001', rfc: 'GDC010101AB1', total: 500, fecha: '2026-11-10', serie: 'B', folio: '1001' };
const PREVIO = 'la factura B1001 ya está en Kepler con el gasto 06-0000100: falta registrar su pago, no otro gasto';
const compra = (o: Partial<CompraTarjetaConEscrituraDto> = {}): CompraTarjetaConEscrituraDto => {
  const c = { id: 'l1', cuenta: '9412', fechaBanco: '2026-11-11', fechaCompra: '2026-11-10', fechaDe: 'concepto' as const, importe: 500, rfc: 'GDC010101AB1', tarjeta: '1234', comercio: 'GASOLINERA DE PRUEBA' };
  return {
    id: 'l1', cuenta: '9412', banco: 'BANBAJIO', fecha_banco: '2026-11-11', importe: 500, estado: 'por_confirmar', motivo: null, kepler_pago: null, compra: c, factura: { estado: 'una', factura: F },
    propuesta: {
      compra: c, sucursal: { valor: '00', evidencia: 5, de: 5 }, acreedor: { valor: 'G0042', evidencia: 5, de: 5 }, factura: { estado: 'una', factura: F }, reparto: null, pendientes: [PREVIO],
      gasto_previo: PREVIO, pago_de_gasto: { sucursal: '06', solicitud: '0000200', gasto: '0000100' },
    },
    escritura: null, opciones_reparto: [], no_se_escribe_sola: null, ...o,
  };
};
const datos = (encendida: boolean, ...compras: CompraTarjetaConEscrituraDto[]): ComprasTarjetaDto => {
  const cero = { compras: 0, importe_con_iva: 0 };
  return {
    medido: true, motivo: null, desde: '2026-10-01', hasta: '2026-12-31', compras,
    resumen: { ya_en_kepler: cero, detenida: cero, fuera_del_frente: cero, por_confirmar: cero, confirmada: cero }, historia: { gastos: 0, desde: '2026-08-10' },
    configuracion: { encendida, automatico: true, sucursales_encendidas: ['00', '06'], cuentas: [{ cuenta: '9412', desde: '2026-11-01' }] }, escrituras: {},
  };
};
const escritura = (o: Partial<EscrituraCompraDto> = {}): EscrituraCompraDto => ({
  id: 'e1', estado: 'escrito', sucursal: '06', acreedor: 'G0042', partes: [], factura: F.uuid, sin_factura: false, unidad: null, confirmado_por: QUIEN_SOLO_PAGO, confirmado_en: '2026-12-31T18:00:00.000Z',
  solicitud: '0000200', gasto: '0000100', pagos: ['0000300'], intentos: 1, proximo_intento: null, nota: null, escrito_en: '2026-12-31T18:01:00.000Z', ...o,
});

describe('[CB.116] la compra a la que sólo le falta el pago', () => {
  it('⭐ no le pide nada a nadie: va en camino', () => {
    const d = datos(true, compra());
    expect([pendientes(d).length, enCamino(d)]).toEqual([0, 1]);
  });
  it('⛔ si la escritura está apagada o el servidor dice que no pasa, NO se esconde: la ve una persona', () => {
    for (const d of [datos(false, compra()), datos(true, compra({ no_se_escribe_sola: 'no_pasa' })), datos(true, compra({ no_se_escribe_sola: 'factura_frenada' }))]) {
      expect(pendientes(d)).toEqual([expect.objectContaining({ tipo: 'fuera', seResuelveAqui: false })]);
      expect(enCamino(d)).toBe(0);
    }
  });
  it('⛔ si el pago no se pudo registrar, dice que falta el PAGO: no que «se escribió a medias»', () => {
    const p = pendientes(datos(true, compra({ estado: 'confirmada', escritura: escritura({ estado: 'reintento', pagos: [], escrito_en: null }) })));
    expect(p[0]?.motivo).toMatch(/^El gasto 0000100 ya estaba en Kepler y no se pudo registrar su pago/);
  });
  it('ya escrita, dice que la Suite sólo registró el pago; las otras dos siguen diciendo lo suyo', () => {
    const como = (confirmado_por: string) => comoSeEscribio(escritas(datos(true, compra({ estado: 'confirmada', escritura: escritura({ confirmado_por }) })))[0]);
    expect(como(QUIEN_SOLO_PAGO)).toEqual({ corto: 'Sólo el pago', largo: 'Sólo su pago: el gasto ya estaba en Kepler' });
    expect([como(QUIEN_AUTOMATICO).corto, como('persona-de-finanzas').largo]).toEqual(['Sola', 'La confirmó persona-de-finanzas']);
  });
});
