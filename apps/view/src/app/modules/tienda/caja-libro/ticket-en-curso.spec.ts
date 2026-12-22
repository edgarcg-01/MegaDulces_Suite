// [PDV.SEG] Sin `import ... from 'vitest'`: la config usa `globals: true`.
// Ningún ticket se pierde (2026-12-22). Los valores esperados están escritos a mano, no salen del código que se prueba.
import type { LineaCaja } from '../caja-motor';
import { asentadoEnElLibro, claveTicketEnCurso, cobradoViejo, decidirRecuperacion, hayQueGuardar, leerTicketEnCurso } from './ticket-en-curso';

const linea = (codigo: string, cantidad: number, quitado = false): LineaCaja => ({
  codigo, nombre: 'P ' + codigo, unidad: 'PZA', lista: 10, escalera: [], ivaPct: 0, iepsPct: 8, granel: false, cantidad,
  quitado: quitado ? { motivo: 'Se escaneó de más', quien: 'autorizó supervisor (práctica)' } : null, presentaciones: [],
});

const guardado = (extra: Record<string, unknown> = {}) => JSON.stringify({
  v: 1, sucursal: '05', ticket_id: 't-1', numero: 7, folio: 'P-000007', lineas: [linea('100', 2), linea('200', 1, true)],
  pagos: [], cliente: null, estado: 'venta', ref_pendiente: null, token_factura: null, impresiones: 0, guardado_at: '2026-12-22T10:00:00Z',
  ...extra,
});

describe('ticket en curso: qué se guarda', () => {
  it('la clave es por sucursal', () => {
    expect(claveTicketEnCurso('05')).toBe('md.caja.ticket-en-curso.05');
  });

  it('un ticket vacío en venta no se guarda; con un renglón, un pago, en cobro o con referencia pendiente, sí', () => {
    const vacio = { lineas: [], pagos: [], estado: 'venta' as const, ref_pendiente: null };
    expect(hayQueGuardar(vacio)).toBe(false);
    expect(hayQueGuardar({ ...vacio, lineas: [linea('100', 1)] })).toBe(true);
    expect(hayQueGuardar({ ...vacio, pagos: [{}] })).toBe(true);
    expect(hayQueGuardar({ ...vacio, estado: 'cobro' })).toBe(true);
    expect(hayQueGuardar({ ...vacio, estado: 'cobrado' })).toBe(true);
    expect(hayQueGuardar({ ...vacio, ref_pendiente: { forma: 'Tarjeta de débito', importe: 50 } })).toBe(true);
  });
});

describe('ticket en curso: leer lo guardado', () => {
  it('lo bueno se lee completo', () => {
    const t = leerTicketEnCurso(guardado(), '05');
    expect(t?.folio).toBe('P-000007');
    expect(t?.numero).toBe(7);
    expect(t?.lineas).toHaveLength(2);
    expect(t?.lineas[1].quitado?.motivo).toBe('Se escaneó de más');
  });

  it('de otra sucursal, roto o sin su forma, no se lee', () => {
    expect(leerTicketEnCurso(guardado(), '06')).toBeNull();
    expect(leerTicketEnCurso('{no es json', '05')).toBeNull();
    expect(leerTicketEnCurso(null, '05')).toBeNull();
    expect(leerTicketEnCurso(guardado({ v: 2 }), '05')).toBeNull();
    expect(leerTicketEnCurso(guardado({ ticket_id: '' }), '05')).toBeNull();
    expect(leerTicketEnCurso(guardado({ numero: 0 }), '05')).toBeNull();
    expect(leerTicketEnCurso(guardado({ estado: 'otro' }), '05')).toBeNull();
    expect(leerTicketEnCurso(guardado({ lineas: [{ codigo: '1', cantidad: 'dos', lista: 1 }] }), '05')).toBeNull();
  });

  it('las impresiones raras cuentan como cero', () => {
    expect(leerTicketEnCurso(guardado({ impresiones: -3 }), '05')?.impresiones).toBe(0);
    expect(leerTicketEnCurso(guardado({ impresiones: 2 }), '05')?.impresiones).toBe(2);
  });
});

describe('ticket en curso: lo asentado en el libro manda', () => {
  const ev = (kind: string, ticket_id: string) => ({ kind, payload: { ticket_id } });

  it('busca SU ticket, no otro', () => {
    expect(asentadoEnElLibro('t-1', [ev('ticket_cerrado', 't-2')])).toBeNull();
    expect(asentadoEnElLibro('t-1', [ev('renglon_quitado', 't-1')])).toBeNull();
    expect(asentadoEnElLibro('t-1', [ev('ticket_cerrado', 't-1')])).toBe('cerrado');
    expect(asentadoEnElLibro('t-1', [ev('ticket_cancelado', 't-1')])).toBe('cancelado');
  });

  it('cobrado en el libro: NO se retoma para cobrar otra vez', () => {
    const t = { ticket_id: 't-1', folio: 'P-000007', lineas: [linea('100', 2)], pagos: [{}], estado: 'cobro' as const };
    const r = decidirRecuperacion(t, [ev('ticket_cerrado', 't-1')]);
    expect(r.accion).toBe('cobrado');
    expect(r.aviso).toBe('El ticket P-000007 ya está cobrado: no se cobra otra vez. F9 lo imprime; escanea para el siguiente.');
  });

  it('cancelado en el libro: se descarta', () => {
    const t = { ticket_id: 't-1', folio: 'P-000007', lineas: [linea('100', 2)], pagos: [], estado: 'venta' as const };
    expect(decidirRecuperacion(t, [ev('ticket_cancelado', 't-1')])).toEqual({ accion: 'descartar', aviso: 'El ticket P-000007 ya se había cancelado: empieza uno nuevo.' });
  });

  it('sin asentar: se retoma y dice cuántos productos (los quitados no cuentan)', () => {
    const t = { ticket_id: 't-1', folio: 'P-000007', lineas: [linea('100', 2), linea('200', 1, true), linea('300', 4)], pagos: [], estado: 'venta' as const };
    expect(decidirRecuperacion(t, [])).toEqual({ accion: 'retomar', aviso: 'Recuperé el ticket P-000007 que quedó sin cobrar, con 2 productos. Sigue donde ibas.' });
    expect(decidirRecuperacion({ ...t, lineas: [linea('100', 2)] }, null).aviso).toBe('Recuperé el ticket P-000007 que quedó sin cobrar, con 1 producto. Sigue donde ibas.');
  });

  it('a medio cobro con pagos: se retoma y avisa que no se cobren otra vez', () => {
    const t = { ticket_id: 't-1', folio: 'P-000007', lineas: [linea('100', 2)], pagos: [{}], estado: 'cobro' as const };
    expect(decidirRecuperacion(t, []).aviso).toBe('Recuperé el ticket P-000007 que quedó sin cobrar, con 1 producto. Sigue donde ibas. Ya lleva pagos anotados: no los cobres otra vez.');
  });

  it('guardado como cobrado: se muestra cobrado aunque el libro no se pueda leer', () => {
    const t = { ticket_id: 't-1', folio: 'P-000007', lineas: [linea('100', 2)], pagos: [{}], estado: 'cobrado' as const };
    expect(decidirRecuperacion(t, null).accion).toBe('cobrado');
  });
});

describe('ticket en curso: un cobrado viejo no reaparece', () => {
  const ahora = Date.parse('2026-12-22T12:00:00Z');
  it('cobrado hace 1 h se muestra; hace 3 h o sin hora, no; uno sin cobrar nunca es viejo', () => {
    expect(cobradoViejo({ estado: 'cobrado', guardado_at: '2026-12-22T11:00:00Z' }, ahora)).toBe(false);
    expect(cobradoViejo({ estado: 'cobrado', guardado_at: '2026-12-22T09:00:00Z' }, ahora)).toBe(true);
    expect(cobradoViejo({ estado: 'cobrado', guardado_at: '' }, ahora)).toBe(true);
    expect(cobradoViejo({ estado: 'venta', guardado_at: '2026-12-01T09:00:00Z' }, ahora)).toBe(false);
  });
});
