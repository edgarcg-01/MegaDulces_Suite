import { CATALOGO_UD12_MEDIDO } from './factura-no-fiscal.armador';
import { armarTicketsSinFactura, type TicketSinFacturaCrudo } from './tickets-sin-factura';
import {
  MAX_EN_DUDA, MAX_INTENTOS, MINUTOS_ESCRIBIENDO, camposDelResultado, candidatosDeLaPasada, configuracionDe, deMesPasado, diasConConversion,
  disponiblesHoy, llaveFila, planDeConfirmacion, retomable, simularTicket, sucursalPorDefecto, sumarAsientos, type FilaConversion,
} from './tickets-sin-factura.pasada';

/**
 * `[CSU.41]` Las reglas del lote, con el caso real de la `UD1201-0000437` (`UD1001-0020448`, 13-mar-2026, $52.13 con
 * IVA $7.19): la póliza que se simula es la que Kepler escribió (CSU.38), y la bitácora pasa por cada estado.
 */
const HOY = '2026-12-01';
const AHORA = '2026-12-01T18:00:00.000Z';

const C20448: TicketSinFacturaCrudo = {
  sucursal: '03', caja: '1', folio: '0020448', fecha: '2026-03-13', estado: 'A', total: '52.13', saldo: '52.13', iva: '7.19', ieps: '0',
  // [CSU.35c] Su producto y el costo estándar de la ficha de la 03 (medidos en prod el 2026-12-04): sin ellos, CSU.35 ya
  // no lo da por convertible.
  renglones: [{ r: 1, q: 1, p: 1, i: 52.13, s: '17086', k: '41.38' }],
};
const [T20448] = armarTicketsSinFactura([C20448], [], HOY);

const fila = (x: Partial<FilaConversion> = {}): FilaConversion => ({
  id: 'f1', sucursal: '03', caja: 1, ticket_folio: '0020448', ticket_date: '2026-03-13', amount: '52.13', status: 'pendiente',
  attempts: 0, updated_at: AHORA, kepler_folio: null, kepler_poliza: null, kepler_poliza_table: null, note: null, written_at: null,
  confirmed_by_name: 'finanzas.prueba', confirmed_at: AHORA, ...x,
});
const minutosAntes = (n: number) => new Date(Date.parse(AHORA) - n * 60_000).toISOString();

describe('[CSU.41] la simulación es la póliza que escribe el escritor', () => {
  it('0020448 → la póliza 272 de marzo que escribió Kepler: 115 C 52.13 · 205-001 A 7.19 · 401-001 A 44.94', () => {
    expect(T20448.clase).toBe('convertible');
    expect(simularTicket(C20448, T20448, { ...CATALOGO_UD12_MEDIDO }, HOY)).toEqual({
      motivo: null,
      asientos: [
        { cuenta: '115', cargo_abono: 'C', importe: 52.13 },
        { cuenta: '205-001', cargo_abono: 'A', importe: 7.19 },
        { cuenta: '401-001', cargo_abono: 'A', importe: 44.94 },
      ],
    });
  });
  it('❌ sin catálogo en el ODS: NO MEDIDO, sin asientos (nunca una póliza inventada)', () => {
    const s = simularTicket(C20448, T20448, null, HOY);
    expect(s.asientos).toEqual([]);
    expect(s.motivo).toMatch(/^NO MEDIDO/);
  });
  it('❌ un catálogo distinto del medido (cuenta de ventas 401-004): el armador se niega, igual que al escribir', () => {
    expect(simularTicket(C20448, T20448, { ...CATALOGO_UD12_MEDIDO, ventas: '401-004' }, HOY).motivo).toMatch(/no es el medido/);
  });
  it('la póliza del día suma por cuenta y naturaleza, a centavos', () => {
    const a = [{ cuenta: '115', cargo_abono: 'C' as const, importe: 0.1 }, { cuenta: '401-001', cargo_abono: 'A' as const, importe: 0.1 }];
    const b = [{ cuenta: '115', cargo_abono: 'C' as const, importe: 0.2 }, { cuenta: '401-001', cargo_abono: 'A' as const, importe: 0.2 }];
    expect(sumarAsientos([a, b])).toEqual([{ cuenta: '115', cargo_abono: 'C', importe: 0.3 }, { cuenta: '401-001', cargo_abono: 'A', importe: 0.3 }]);
  });
  it('[CSU.42] el cargo primero y los abonos por cuenta, aunque el primer ticket no traiga IEPS', () => {
    const sinIeps = [{ cuenta: '115', cargo_abono: 'C' as const, importe: 10 }, { cuenta: '205-001', cargo_abono: 'A' as const, importe: 1 }, { cuenta: '401-001', cargo_abono: 'A' as const, importe: 9 }];
    const conIeps = [{ cuenta: '205-002', cargo_abono: 'A' as const, importe: 2 }, { cuenta: '401-001', cargo_abono: 'A' as const, importe: 8 }, { cuenta: '115', cargo_abono: 'C' as const, importe: 10 }];
    expect(sumarAsientos([sinIeps, conIeps]).map((x) => x.cuenta)).toEqual(['115', '205-001', '205-002', '401-001']);
  });
});

describe('[CSU.41] qué encola confirmar un día', () => {
  it('[revisión] en duda (sin respuesta de Kepler) → volver a confirmar lo re-encola', () => {
    const b = new Map([[llaveFila(fila({ status: 'en_duda', attempts: MAX_EN_DUDA })), fila({ status: 'en_duda', attempts: MAX_EN_DUDA })]]);
    expect(planDeConfirmacion([T20448], b).reencolar.map((f) => f.status)).toEqual(['en_duda']);
  });
  it('nuevo → entra; rechazado → se vuelve a intentar; en cola o escrito → no se toca', () => {
    const otro = { ...T20448, folio: '0020449' };
    const tercero = { ...T20448, folio: '0020450' };
    const bitacora = new Map([
      [llaveFila(fila({ ticket_folio: '0020449', status: 'rechazado' })), fila({ ticket_folio: '0020449', status: 'rechazado' })],
      [llaveFila(fila({ ticket_folio: '0020450', status: 'escrito' })), fila({ ticket_folio: '0020450', status: 'escrito' })],
    ]);
    const p = planDeConfirmacion([T20448, otro, tercero], bitacora);
    expect(p.nuevos.map((t) => t.folio)).toEqual(['0020448']);
    expect(p.reencolar.map((f) => f.ticket_folio)).toEqual(['0020449']);
    expect(p.ya_estaban).toBe(1);
  });
});

describe('[CSU.41] qué toma la pasada', () => {
  it(`[revisión] en duda: se reintenta hasta ${MAX_EN_DUDA} veces, no para siempre`, () => {
    expect(retomable(fila({ status: 'en_duda', attempts: MAX_EN_DUDA - 1 }), AHORA)).toBe(true);
    expect(retomable(fila({ status: 'en_duda', attempts: MAX_EN_DUDA }), AHORA)).toBe(false);
  });
  it('pendiente, apagado y en duda: sí; escrito y rechazado: no', () => {
    expect((['pendiente', 'apagado', 'en_duda'] as const).every((s) => retomable(fila({ status: s }), AHORA))).toBe(true);
    expect((['escrito', 'rechazado'] as const).some((s) => retomable(fila({ status: s }), AHORA))).toBe(false);
  });
  it(`escribiendo: sólo si lleva más de ${MINUTOS_ESCRIBIENDO} minutos (el proceso murió a media escritura)`, () => {
    expect(retomable(fila({ status: 'escribiendo', updated_at: minutosAntes(MINUTOS_ESCRIBIENDO - 1) }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'escribiendo', updated_at: minutosAntes(MINUTOS_ESCRIBIENDO + 1) }), AHORA)).toBe(true);
  });
  it('del ticket más viejo al más nuevo, y por caja y folio dentro del día', () => {
    const c = candidatosDeLaPasada([
      fila({ id: 'c', ticket_date: '2026-04-25', ticket_folio: '0000001' }),
      fila({ id: 'b', ticket_date: '2026-03-13', caja: 2, ticket_folio: '0000001' }),
      fila({ id: 'a', ticket_date: '2026-03-13', caja: 1, ticket_folio: '0020448' }),
      fila({ id: 'x', status: 'escrito' }),
    ], AHORA);
    expect(c.map((f) => f.id)).toEqual(['a', 'b', 'c']);
  });
  it('[CSU.42] la pantalla abre la sucursal de la v1 si está en el alcance; si no, la primera del alcance; sin ninguna, null', () => {
    expect(sucursalPorDefecto({ todas: true, sucursales: [] })).toBe('03');
    expect(sucursalPorDefecto({ todas: false, sucursales: [{ codigo: '01' }, { codigo: '03' }] })).toBe('03');
    expect(sucursalPorDefecto({ todas: false, sucursales: [{ codigo: '08' }] })).toBe('08');
    expect(sucursalPorDefecto({ todas: false, sucursales: [] })).toBeNull();
  });
  it('el tope del día: null = sin tope; nunca negativo', () => {
    expect(disponiblesHoy(null, 999)).toBe(Number.POSITIVE_INFINITY);
    expect(disponiblesHoy(1, 0)).toBe(1);
    expect(disponiblesHoy(1, 1)).toBe(0);
    expect(disponiblesHoy(1, 5)).toBe(0);
  });
});

describe('[CSU.41] lo que deja cada resultado en la bitácora', () => {
  const escrito = { estado: 'escrito' as const, kepler: { sucursal: '03', folio: '0000437', ticket: '1-0020448', fecha: '2026-03-13', total: 52.13, tablaPoliza: 'kdc22603', poliza: 272 } };
  const rechazo = (reintentable: boolean) => ({ estado: 'rechazado' as const, motivo: 'lock timeout', reintentable });

  it('escrito → folio, póliza y tabla del mes del ticket', () => {
    expect(camposDelResultado(escrito, 1, AHORA)).toMatchObject({
      status: 'escrito', kepler_folio: '0000437', kepler_poliza: 272, kepler_poliza_table: 'kdc22603', written_at: AHORA,
    });
  });
  it('apagado → apagado (se escribe al encender)', () => {
    expect(camposDelResultado({ estado: 'apagado', motivo: 'falta KEPLER_PUSH_URL_03' }, 1, AHORA).status).toBe('apagado');
  });
  it('⭐ un rechazo con la UD1201 de la Suite ya en Kepler → escrito (el intento anterior llegó), con la póliza que se halló', () => {
    const c = camposDelResultado(rechazo(false), 2, AHORA, { folio: '0000437', poliza: 272, tablaPoliza: 'kdc22603' });
    expect(c).toMatchObject({ status: 'escrito', kepler_folio: '0000437', kepler_poliza: 272, kepler_poliza_table: 'kdc22603', written_at: AHORA });
  });
  it('…y si la póliza no se halló, queda en blanco (no se inventa)', () => {
    const c = camposDelResultado(rechazo(false), 2, AHORA, { folio: '0000437', poliza: null, tablaPoliza: null });
    expect(c).toMatchObject({ status: 'escrito', kepler_poliza: null, kepler_poliza_table: null });
  });
  it('un rechazo y Kepler no contesta → en duda', () => {
    expect(camposDelResultado(rechazo(false), 1, AHORA, null).status).toBe('en_duda');
  });
  it(`pasajero → pendiente hasta el intento ${MAX_INTENTOS}; luego rechazado`, () => {
    expect(camposDelResultado(rechazo(true), MAX_INTENTOS - 1, AHORA, undefined).status).toBe('pendiente');
    expect(camposDelResultado(rechazo(true), MAX_INTENTOS, AHORA, undefined).status).toBe('rechazado');
  });
  it('permanente → rechazado a la primera (no se reintenta solo)', () => {
    expect(camposDelResultado(rechazo(false), 1, AHORA, undefined)).toEqual({ status: 'rechazado', note: 'lock timeout' });
  });
});

describe('[CSU.41] la configuración que ve la pantalla', () => {
  const abierto = { encendida: true, motivos: [] };
  it('03 con todo abierto y el interruptor encendido → encendida', () => {
    const c = configuracionDe('03', abierto, { encendida: true, tope_dia: 1 }, 0);
    expect(c).toEqual({ encendida: true, motivos: [], tope_dia: 1, escritas_hoy: 0, sucursales_v1: ['03'] });
  });
  it('❌ sin renglón en kepler_push_switch → apagada (falla cerrada)', () => {
    expect(configuracionDe('03', abierto, null, 0).encendida).toBe(false);
  });
  it('❌ interruptor apagado → apagada, y lo dice', () => {
    expect(configuracionDe('03', abierto, { encendida: false, tope_dia: null }, 0).motivos.join()).toMatch(/apagado/);
  });
  it('❌ fuera de la v1 → apagada aunque todo lo demás esté abierto', () => {
    expect(configuracionDe('07', abierto, { encendida: true, tope_dia: null }, 0).motivos.join()).toMatch(/La v1 sólo convierte 03/);
  });
  it('los candados de proceso llegan tal cual', () => {
    expect(configuracionDe('03', { encendida: false, motivos: ['KEPLER_FACTURA_NO_FISCAL_ESCRITURA no está «encendida»'] },
      { encendida: true, tope_dia: null }, 0).motivos).toEqual(['KEPLER_FACTURA_NO_FISCAL_ESCRITURA no está «encendida»']);
  });
});

describe('[CSU.41] los días y Contabilidad', () => {
  it('un día que se convirtió entero sigue apareciendo, con sus conversiones', () => {
    const d = diasConConversion(
      [{ sucursal: '03', fecha: '2026-04-25', por_clase: { convertible: { tickets: 2, importe: 10 } } }],
      [fila({ ticket_date: '2026-03-13', status: 'escrito' }), fila({ id: 'f2', ticket_date: '2026-03-13', status: 'escrito' }),
        fila({ id: 'f3', ticket_date: '2026-04-25', status: 'pendiente' })],
    );
    expect(d).toEqual([
      { fecha: '2026-03-13', por_clase: {}, conversion: { escrito: 2 } },
      { fecha: '2026-04-25', por_clase: { convertible: { tickets: 2, importe: 10 } }, conversion: { pendiente: 1 } },
    ]);
  });
  it('mes pasado: la póliza de marzo escrita en diciembre sí; la de diciembre escrita el 1-dic a las 23:30 de México no', () => {
    expect(deMesPasado('2026-03-13', AHORA)).toBe(true);
    // 2026-12-02T05:30Z es 1-dic 23:30 en México: mismo mes.
    expect(deMesPasado('2026-12-01', '2026-12-02T05:30:00.000Z')).toBe(false);
    // 2026-12-01T05:30Z es 30-nov 23:30 en México: una póliza de noviembre escrita entonces NO es de mes pasado.
    expect(deMesPasado('2026-11-30', '2026-12-01T05:30:00.000Z')).toBe(false);
  });
});
