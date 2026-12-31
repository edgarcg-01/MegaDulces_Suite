import type { CompraTarjetaConEscrituraDto, ComprasTarjetaDto, EscrituraCompraDto, FacturaRecibidaDto, PropuestaCompraDto } from '@megadulces/contracts';
import { warehouseName } from '@megadulces/contracts';
import { enCamino, facturaEnUnaLinea, motivoEnPalabras, pendientes } from './bancos-tarjeta';

// `[CB.114]` La compra cuya factura ya tiene su gasto. Datos inventados: el repo es público.
const F: FacturaRecibidaDto = { uuid: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001', rfc: 'GDC010101AB1', total: 500, fecha: '2026-11-10', serie: 'B', folio: '1001' };
const PREVIO = 'la factura B1001 ya está en Kepler con el gasto 06-0000100: falta registrar su pago, no otro gasto';
const DICHO = `La factura B1001 ya está en Kepler con el gasto 0000100 de ${warehouseName('06')}: falta registrar su pago, no otro gasto`;

const compra = (p: Partial<PropuestaCompraDto> = {}, o: Partial<CompraTarjetaConEscrituraDto> = {}): CompraTarjetaConEscrituraDto => {
  const c = { id: 'l1', cuenta: '9412', fechaBanco: '2026-11-11', fechaCompra: '2026-11-10', fechaDe: 'concepto' as const, importe: 500, rfc: 'GDC010101AB1', tarjeta: '1234', comercio: 'GASOLINERA DE PRUEBA' };
  return {
    id: 'l1', cuenta: '9412', banco: 'BANBAJIO', fecha_banco: '2026-11-11', importe: 500, estado: 'por_confirmar', motivo: null, kepler_pago: null, compra: c,
    factura: { estado: 'una', factura: F },
    propuesta: { compra: c, sucursal: { valor: '00', evidencia: 5, de: 5 }, acreedor: { valor: 'G0042', evidencia: 5, de: 5 }, factura: { estado: 'una', factura: F }, reparto: null, pendientes: [], ...p },
    escritura: null, opciones_reparto: [], no_se_escribe_sola: null, ...o,
  };
};
const datos = (...compras: CompraTarjetaConEscrituraDto[]): ComprasTarjetaDto => {
  const cero = { compras: 0, importe_con_iva: 0 };
  return {
    medido: true, motivo: null, desde: '2026-10-01', hasta: '2026-12-31', compras,
    resumen: { ya_en_kepler: cero, detenida: cero, fuera_del_frente: cero, por_confirmar: cero, confirmada: cero }, historia: { gastos: 0, desde: '2026-08-10' },
    configuracion: { encendida: true, automatico: true, sucursales_encendidas: ['00'], cuentas: [{ cuenta: '9412', desde: '2026-11-01' }] }, escrituras: {},
  };
};

describe('[CB.114] la compra cuya factura ya tiene su gasto', () => {
  it('⛔ espera a una persona, pero la ventana NO deja confirmarla: escribiría el gasto dos veces', () => {
    const d = datos(compra({ gasto_previo: PREVIO, pendientes: [PREVIO, 'esta tarjeta no tiene un reparto anterior: repartir el gasto'] }));
    expect(pendientes(d)).toEqual([expect.objectContaining({ tipo: 'fuera', seResuelveAqui: false, motivo: DICHO })]);
    expect(enCamino(d)).toBe(0);
  });

  it('CONTROL: la misma compra sin gasto previo sí se resuelve aquí', () => {
    const p = pendientes(datos(compra({ gasto_previo: null, pendientes: ['esta tarjeta no tiene un reparto anterior: repartir el gasto'] })));
    expect(p).toEqual([expect.objectContaining({ tipo: 'resolver', seResuelveAqui: true })]);
  });

  it('⛔ la que Kepler no aceptó tampoco se ofrece corregir si su gasto ya existe', () => {
    const escritura: EscrituraCompraDto = {
      id: 'e1', estado: 'rechazado', sucursal: '00', acreedor: 'G0042', partes: [], factura: F.uuid, sin_factura: false, unidad: null, confirmado_por: 'persona', confirmado_en: '2026-12-07T18:00:00.000Z',
      solicitud: null, gasto: null, pagos: [], intentos: 1, proximo_intento: null, nota: null, escrito_en: null,
    };
    const tipo = (gasto_previo: string | null) => pendientes(datos(compra({ gasto_previo }, { estado: 'confirmada', escritura }))).map((x) => [x.tipo, x.seResuelveAqui]);
    expect(tipo(PREVIO)).toEqual([['fuera', false]]);
    expect(tipo(null)).toEqual([['corregir', true]]);
  });

  it('la sucursal de un documento de Kepler va por su nombre, nunca por su número', () => {
    const m = motivoEnPalabras('en Kepler hay un gasto sin pagar de este acreedor por el mismo importe (06-0000100 del 14/11/2026): revisar que no sea el de esta compra');
    expect(m).toContain(`(0000100 de ${warehouseName('06')} del 14/11/2026)`);
    expect(m).not.toContain('06-');
  });

  it('la factura de casetas dice cuál cruce es y que el total es de la factura entera', () => {
    const t = facturaEnUnaLinea({ ...F, total: 900, cruce: { caseta: 'LAS LOMAS', dia: '2026-11-10', importe: 116 } });
    expect(t).toMatch(/^B1001 · cruce del 10\/11\/2026 por \$116\.00, de una factura de \$900\.00 con impuestos$/);
    expect(facturaEnUnaLinea(F)).toBe('B1001 · 10/11/2026 · $500.00 con impuestos');
  });
});
