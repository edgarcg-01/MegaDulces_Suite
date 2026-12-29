import { diaDeRuta, nombreDeEquipo, rutaDelEquipo, type EventoDeRuta } from './ruta-directa';

/** `[RD.CAJA.8]` El día de una ruta, con actos escritos a mano. Los esperados se sacan con papel, no con el código. */
let seq = 0;
const ev = (kind: EventoDeRuta['kind'], payload: Record<string, unknown>, authorized_by: string | null = null): EventoDeRuta =>
  ({ device_id: 'd', seq: ++seq, kind, occurred_at: '2026-12-30T10:00:00-06:00', warehouse_code: '01', actor: 'VENDE21', authorized_by, payload: { practica: true, ...payload } });
const r = (codigo: string, cantidad: number, unidad = 'PAQ', quitado: unknown = null) => ({ codigo, nombre: 'P ' + codigo, unidad, cantidad, quitado });
beforeEach(() => { seq = 0; });

describe('[RD.CAJA.6] de qué ruta es un equipo', () => {
  it('lo dice su nombre, y nada más que un nombre exacto', () => {
    expect(['Ruta 21', 'Ruta 505 (2)', ' Ruta 7 '].map(rutaDelEquipo)).toEqual(['21', '505', '7']);
    expect(['Caja 2', 'Ruta 21, Ruta 22', 'Mi Ruta 21', 'Ruta', '', null].map(rutaDelEquipo)).toEqual([null, null, null, null, null, null]);
  });
  it('un segundo equipo de la ruta lleva otro nombre; el de otra ruta no cuenta', () => {
    expect(nombreDeEquipo('21', ['Caja 1', 'Ruta 22'])).toBe('Ruta 21');
    expect(nombreDeEquipo('21', ['Ruta 21', 'Ruta 21 (4)'])).toBe('Ruta 21 (5)');
  });
});

describe('[RD.CAJA.8] el día de la ruta', () => {
  it('subió, vendió, regresó y cuánto cambió el camión, por producto y unidad', () => {
    const d = diaDeRuta([
      ev('turno_abierto', { fondo: 500 }),
      ev('carga_recibida', { folio: '482', serie: '', renglones: [{ sku: 'A', producto: 'P A', unidad: 'PAQ', embarque: 40, subio: 38 }, { sku: 'B', producto: 'P B', unidad: 'KG', embarque: 10, subio: 10 }] }, 'SUPER1'),
      ev('ticket_cerrado', { ticket_id: 't1', total_con_impuestos: 100.1, renglones: [r('A', 3), r('A', 5, 'PZA'), r('B', 1.25, 'KG'), r('A', 9, 'PAQ', { motivo: 'x', quien: 'y' })] }),
      ev('ticket_cerrado', { ticket_id: 't2', total_con_impuestos: 50.2, renglones: [r('A', 2)] }),
      ev('ticket_devuelto', { ticket_id: 't2', total_con_impuestos: 50.2 }),
      ev('mercancia_regresada', { renglones: [{ sku: 'A', producto: 'P A', unidad: 'PAQ', cantidad: 4, motivo: 'Dañado' }] }, 'SUPER1'),
      ev('corte', { contado: 600.1, diferencia: 0, devoluciones: [{ ticket_id: 't2', recibida: true }] }, 'SUPER1'),
    ], 'Ruta 21');
    // A en paquete: 38 − 3 − 4 = 31. La pieza va aparte: nunca se resta del paquete.
    expect(d.productos).toEqual([
      { sku: 'A', producto: 'P A', unidad: 'PAQ', embarque: 40, subio: 38, vendio: 3, regreso: 4, cambio: 31 },
      { sku: 'A', producto: 'P A', unidad: 'PZA', embarque: 0, subio: 0, vendio: 5, regreso: 0, cambio: -5 },
      { sku: 'B', producto: 'P B', unidad: 'KG', embarque: 10, subio: 10, vendio: 1.25, regreso: 0, cambio: 8.75 },
    ]);
    expect(d).toMatchObject({ ruta: '21', vendedor: 'VENDE21', practica: true, tickets: 2, vendido_con_impuestos: 150.3, devueltos: 1, devuelto_con_impuestos: 50.2, devueltos_sin_mercancia: 0 });
    expect(d.regresos[0]).toMatchObject({ danado: 1, quien: 'SUPER1' });
    expect(d.por_revisar).toEqual(['1 producto no coincide con el embarque 482']);
  });

  it('dice lo que nadie firmó, lo que no se comprobó, el faltante y lo que se recibió dos veces', () => {
    const carga = { folio: '9', serie: '', renglones: [{ sku: 'A', producto: 'P A', unidad: 'PAQ', embarque: 1, subio: 1 }] };
    const d = diaDeRuta([
      ev('carga_recibida', { ...carga, autorizacion: 'pendiente_supervisor' }), ev('carga_recibida', { ...carga, autorizacion: 'pin_sin_validar' }),
      ev('ticket_cerrado', { ticket_id: 't1', total_con_impuestos: 10, renglones: [r('A', 1)] }), ev('ticket_devuelto', { ticket_id: 't1', total_con_impuestos: 10 }),
      ev('corte', { contado: 1, diferencia: -20, autorizacion: 'pendiente_supervisor', devoluciones: [{ ticket_id: 't1', recibida: false }] }),
    ], 'Ruta 21');
    expect(d.por_revisar).toEqual([
      'Faltan $20.00 en el corte', 'Nadie recibió el corte', 'Nadie firmó la carga 9', 'El PIN de quien firmó la carga 9 no se comprobó',
      'El embarque 9 se recibió más de una vez', '1 ticket devuelto sin la mercancía a la vista',
    ]);
  });

  it('vender sin haber recibido carga se señala; un corte sin lo esperado no dice que cuadró', () => {
    const d = diaDeRuta([ev('ticket_cerrado', { ticket_id: 't', total_con_impuestos: 10, renglones: [] }), ev('corte', { contado: 1 }, 'SUPER1')], 'Ruta 21');
    expect(d.por_revisar).toEqual(['El corte no dice cuánto debía traer', 'Vendió sin recibir carga']);
    expect(d.cortes[0].diferencia).toBeNull();
  });
});
