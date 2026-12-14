import type { ConversionTicketDto, DiaSinFacturaDto, DiaTicketsSinFacturaDto } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import {
  ESTADO_CUBIERTO, camposBuscablesYa, estadoDeYaFacturado, filaDeSucursal, motivoEnPalabras, notaDeLaConversion, ordenarSucursales, renglonDia,
  resumenTickets, textoDeTodas, type FilaSucursal,
} from './tickets-sin-factura.shared';

/**
 * `[CSU.47]` La revisión de la pantalla del 2026-12-14, con los casos medidos en prod: los 180 tickets de Padre Hidalgo del
 * 11-dic que Kepler no escribió porque otra factura ya los cubría (salían en rojo, «Revisar»), las notas de la pasada tal
 * cual las guarda la bitácora, y la bandeja de todas las sucursales.
 */

const conv = (estado: ConversionTicketDto['estado'], nota: string | null = null): ConversionTicketDto => ({
  estado, folio: null, poliza: null, tabla_poliza: null, nota, intentos: 1, escrito_en: null, confirmado_por: null, confirmado_en: null,
});

describe('[CSU.47] lo que no se escribió porque otra factura ya lo cubría', () => {
  const dia: DiaSinFacturaDto = {
    fecha: '2026-12-11', por_clase: { convertible: { tickets: 4, importe: 100 } }, conversion: { escrito: 366, rechazado: 180 }, rechazado_cubierto: 180,
  };

  it('el día no pide revisar: dice cuántos ya cubrió otra factura, sin rojo', () => {
    const r = renglonDia(dia);
    expect(r.conRechazo).toBe(false);
    expect(r.conversion).toBe('366 escritas · 180 ya los cubrió otra factura');
  });
  it('con uno que sigue sin factura, ése sí pide revisar y se cuenta aparte', () => {
    const r = renglonDia({ ...dia, conversion: { escrito: 366, rechazado: 181 } });
    expect(r.conRechazo).toBe(true);
    expect(r.conversion).toBe('366 escritas · 1 no se escribió · 180 ya los cubrió otra factura');
  });
  it('una API anterior que no manda el campo: todo rechazo sigue pidiendo revisar (como antes)', () => {
    const { rechazado_cubierto: _, ...viejo } = dia;
    expect(renglonDia(viejo).conRechazo).toBe(true);
  });
  it('arriba, «no se escribieron» cuenta sólo los que piden algo', () => {
    const r = resumenTickets({ por_clase: {}, dias: [{ ...dia, conversion: { escrito: 366, rechazado: 181 } }] });
    expect(r).toMatchObject({ escritas: 366, noSeEscribieron: 1, cubiertos: 180 });
  });
  it('se ordena por importe: el renglón lo trae aunque no haya nada que convertir', () => {
    expect(renglonDia(dia).importe).toBe(100);
    expect(renglonDia({ ...dia, por_clase: {} }).importe).toBe(0);
  });
});

describe('[CSU.47] el motivo, en palabras', () => {
  // Las cuatro notas medidas en la bitácora el 2026-12-14 (157 + 19 + 4 de los 180).
  it.each([
    ['Una factura viva ya apunta al ticket 1-20447 (global): no se factura dos veces', 'Ya lo cubre la factura global del día'],
    ['Una factura viva ya apunta al ticket 1-20447: no se factura dos veces', 'Ya lo cubre otra factura'],
    ['Renglones no pendientes completos: 3', 'Kepler ya facturó sus renglones'],
    ['El ticket está en «F», no en A ni N', 'Kepler ya lo marca como facturado'],
  ])('%s', (nota, palabras) => expect(motivoEnPalabras(nota)).toBe(palabras));
  it('lo que no reconoce pasa tal cual; sin nota, nada', () => {
    expect(motivoEnPalabras('El cliente cambió')).toBe('El cliente cambió');
    expect(motivoEnPalabras(null)).toBeNull();
    expect(motivoEnPalabras('  ')).toBeNull();
  });
  it('la nota de un ticket que no se escribió sale en palabras', () => {
    const d = { configuracion: { encendida: true, tope_dia: null, escritas_hoy: 0 } } as never;
    expect(notaDeLaConversion({ conversion: conv('rechazado', 'Renglones no pendientes completos: 3') }, d)).toBe('Kepler ya facturó sus renglones');
  });
});

describe('[CSU.47] ya facturados en Kepler', () => {
  it('un «no se escribió» con motivo de factura: «Lo cubrió otra factura», en gris, con su motivo', () => {
    expect(estadoDeYaFacturado(conv('rechazado', 'Una factura viva ya apunta al ticket 1-1 (global): no se factura dos veces')))
      .toEqual({ ...ESTADO_CUBIERTO, motivo: 'Ya lo cubre la factura global del día' });
    expect(ESTADO_CUBIERTO.sev).not.toBe('danger');
  });
  it('un «no se escribió» con otro motivo no afirma que lo cubrió una factura', () => {
    expect(estadoDeYaFacturado(conv('rechazado', 'El cliente cambió'))).toEqual({ label: 'Ya no está sin factura', sev: 'secondary', motivo: 'El cliente cambió' });
  });
  it('lo escrito dice «Escrita», sin motivo', () => {
    expect(estadoDeYaFacturado(conv('escrito'))).toEqual({ label: 'Escrita', sev: 'success', motivo: null });
  });
  it('se busca por folio sin ceros, por la factura y por el cliente', () => {
    const ya: DiaTicketsSinFacturaDto['ya_convertidos'] = [
      { caja: 1, folio: '0020447', documento: 'UD1001-0020447', total: 52.13, conversion: { ...conv('escrito'), folio: '0000438' } },
      { caja: 2, folio: '0000005', documento: 'UD1002-0000005', total: 10, conversion: conv('rechazado'), cliente: { clave: '0042', nombre: 'Abarrotes Lupita' } },
    ];
    const q = (s: string) => filtrarPorBusqueda(ya, s, camposBuscablesYa).map((x) => x.documento);
    expect(q('20447')).toEqual(['UD1001-0020447']);
    expect(q('UD1201-0000438')).toEqual(['UD1001-0020447']);
    expect(q('lupita')).toEqual(['UD1002-0000005']);
  });
});

describe('[CSU.47] la bandeja de todas las sucursales', () => {
  const base = (codigo: string, nombre: string) => ({ codigo, nombre });
  const d = (dias: DiaSinFacturaDto[]) => ({ por_clase: { convertible: { tickets: dias.reduce((s, x) => s + (x.por_clase.convertible?.tickets ?? 0), 0), importe: dias.reduce((s, x) => s + (x.por_clase.convertible?.importe ?? 0), 0) } }, dias });

  it('cada sucursal dice cuánto puede convertir y su día más grande', () => {
    const f = filaDeSucursal(base('01', 'Padre Hidalgo'), d([
      { fecha: '2026-12-12', por_clase: { convertible: { tickets: 91, importe: 2000 } }, conversion: {} },
      { fecha: '2026-12-13', por_clase: { convertible: { tickets: 833, importe: 9000.5 } }, conversion: {} },
    ]));
    expect(f).toMatchObject({ estado: 'lista', convertible: { tickets: 924 }, diaMayor: { fecha: '2026-12-13', tickets: 833 } });
  });
  it('la que no se pudo leer lo dice: no es un cero', () => {
    expect(filaDeSucursal(base('04', 'Yurécuaro'), null).estado).toBe('error');
  });
  it('la de más importe, primero', () => {
    const fs: FilaSucursal[] = [
      filaDeSucursal(base('05', 'Zamora Centro'), d([{ fecha: '2026-12-13', por_clase: { convertible: { tickets: 27, importe: 500 } }, conversion: {} }])),
      filaDeSucursal(base('08', 'Morelia Abastos'), d([{ fecha: '2026-12-13', por_clase: { convertible: { tickets: 76, importe: 7000 } }, conversion: {} }])),
    ];
    expect(ordenarSucursales(fs).map((x) => x.codigo)).toEqual(['08', '05']);
  });
  it('mientras lee no publica «nada por convertir»; al terminar suma lo que leyó', () => {
    const leyendo: FilaSucursal = { ...base('01', 'Padre Hidalgo'), estado: 'leyendo', convertible: { tickets: 0, importe: 0 }, diaMayor: null, noSeEscribieron: 0 };
    const vacia = filaDeSucursal(base('06', 'Canindo'), d([]));
    expect(textoDeTodas([leyendo, vacia])).toBe('1 de 2 sucursales leídas');
    expect(textoDeTodas([vacia])).toBe('nada por convertir');
    const con = filaDeSucursal(base('07', 'Morelia Madero'), d([{ fecha: '2026-12-13', por_clase: { convertible: { tickets: 24, importe: 1234 } }, conversion: {} }]));
    expect(textoDeTodas([con, filaDeSucursal(base('04', 'Yurécuaro'), null)])).toBe('1 no se pudo leer · 24 tickets por $1,234.00 con impuestos');
  });
});

describe('[CSU.47] las sucursales del selector llevan su código de Kepler', () => {
  it('Morelia Madero es la 07, no su alias de Wincaja 32: las ocho son 01 a 08', async () => {
    const { SUCURSALES_POS } = await import('./finanzas-facturas-contado.component');
    expect(SUCURSALES_POS.find((s) => s.nombre === 'Morelia Madero')?.codigo).toBe('07');
    expect(SUCURSALES_POS.map((s) => s.codigo).sort()).toEqual(['01', '02', '03', '04', '05', '06', '07', '08']);
  });
});
