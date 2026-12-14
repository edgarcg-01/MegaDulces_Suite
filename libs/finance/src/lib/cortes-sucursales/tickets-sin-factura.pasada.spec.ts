import { CATALOGO_UD12_MEDIDO } from './factura-no-fiscal.armador';
import { armarTicketsSinFactura, type TicketSinFacturaCrudo } from './tickets-sin-factura';
import {
  MAX_EN_DUDA, MAX_INTENTOS, MINUTOS_ESCRIBIENDO, camposDelResultado, candidatosDeLaPasada, configuracionDe, conRechazosCubiertos, deMesPasado, diasConConversion,
  disponiblesHoy, evaluarSeleccion, llaveFila, MAX_TICKETS_ELEGIDOS, planDeConfirmacion, retomable, simularTicket, sucursalPorDefecto,
  sumarAsientos, ticketsElegidos, type FilaConversion, type TicketDelDia,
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
    expect(c).toEqual({ encendida: true, motivos: [], tope_dia: 1, escritas_hoy: 0, sucursales_v1: ['03', '01', '02', '04', '05', '06', '07', '08'] });
  });
  it('❌ sin renglón en kepler_push_switch → apagada (falla cerrada)', () => {
    expect(configuracionDe('03', abierto, null, 0).encendida).toBe(false);
  });
  it('❌ interruptor apagado → apagada, y lo dice', () => {
    expect(configuracionDe('03', abierto, { encendida: false, tope_dia: null }, 0).motivos.join()).toMatch(/apagado/);
  });
  it('❌ fuera de la v1 (el CEDIS) → apagada aunque todo lo demás esté abierto', () => {
    expect(configuracionDe('00', abierto, { encendida: true, tope_dia: null }, 0).motivos.join()).toMatch(/La v1 sólo convierte 03, 01, 02, 04, 05, 06, 07, 08: 00 no es una tienda/);
  });
  it('[CSU.40] las ocho tiendas están en la v1: con interruptor encendido, 07 queda encendida; sin interruptor, apagada y lo dice', () => {
    expect(configuracionDe('07', abierto, { encendida: true, tope_dia: null }, 0)).toMatchObject({ encendida: true, motivos: [] });
    expect(configuracionDe('07', abierto, null, 0).motivos.join()).toMatch(/no tiene interruptor/);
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

describe('[CSU.43] los tickets marcados: la regla de «Validar» y de «Convertir»', () => {
  // Un día con tickets en la forma real: el 0020448 (convertible), uno con un producto sin ficha (el 40216 de CSU.35c), uno
  // cuyos renglones no suman su total, y otro convertible que según el caso ya está en la bitácora.
  const crudo = (folio: string, renglones: TicketSinFacturaCrudo['renglones'], total = '52.13'): TicketSinFacturaCrudo =>
    ({ ...C20448, folio, total, saldo: total, renglones });
  const SC = crudo('0033139', [{ r: 1, q: 1, p: 1, i: 52.13, s: '40216', k: null }]);
  const NC = crudo('0033140', [{ r: 1, q: 1, p: 1, i: 50, s: '17086', k: '41.38' }]);
  const C2 = crudo('0020449', [{ r: 1, q: 1, p: 1, i: 52.13, s: '17086', k: '41.38' }]);
  const crudos = [C20448, SC, NC, C2];
  const tickets = armarTicketsSinFactura(crudos, [], HOY);
  const cat = { ...CATALOGO_UD12_MEDIDO };
  const delDia = (filas: Record<string, FilaConversion> = {}, catalogo: typeof cat | null = cat): TicketDelDia[] => tickets.map((t, i) => ({
    t, simulacion: t.clase === 'convertible' ? simularTicket(crudos[i], t, catalogo, HOY) : null, fila: filas[t.folio] ?? null,
  }));
  const sinBitacora = new Map<string, FilaConversion>();
  const el = (folio: string, caja = 1) => ({ caja, folio });

  it('las clases del día de prueba son las que se buscan (control)', () => {
    expect(tickets.map((t) => `${t.folio}:${t.clase}`)).toEqual(['0020448:convertible', '0033139:sin_costo', '0033140:no_cuadra', '0020449:convertible']);
  });

  it('cada ticket marcado tiene su veredicto, en el orden en que llegó; sólo los listos se convierten', () => {
    const r = evaluarSeleccion([el('0033139'), el('0020448'), el('0033140')], delDia(), sinBitacora, '03');
    expect(r.veredictos.map((v) => [v.documento, v.listo])).toEqual([['UD1001-0033139', false], ['UD1001-0020448', true], ['UD1001-0033140', false]]);
    expect(r.listos.map((x) => x.t.folio)).toEqual(['0020448']);
    expect(r.veredictos[1]).toEqual({ caja: 1, folio: '0020448', documento: 'UD1001-0020448', total: 52.13, listo: true, reintento: false, motivo: null });
  });

  it('encola únicamente los tickets listos del corte elegido y explica los otros', () => {
    const corte = { clave: 'historico:1:2026-04-26:25', caja: 1, fecha: '2026-04-26', apertura: '25', folio: null };
    const dia = delDia().map((x) => ({ ...x, t: { ...x.t,
      corte: x.t.folio === '0020448' ? corte : { ...corte, clave: 'historico:1:2026-04-26:26', apertura: '26' },
    } }));
    const r = evaluarSeleccion([el('0020448'), el('0020449')], dia, sinBitacora, '03', corte.clave);
    expect(r.listos.map((x) => x.t.folio)).toEqual(['0020448']);
    expect(r.veredictos[1]).toMatchObject({ listo: false, motivo: 'El ticket no pertenece al corte seleccionado' });
  });

  it('el que no se convierte dice por qué: el producto sin costo estándar, por su clave; el que no cuadra, que se revisa', () => {
    const [sc, nc] = evaluarSeleccion([el('0033139'), el('0033140')], delDia(), sinBitacora, '03').veredictos;
    expect(sc.motivo).toBe('Kepler no tiene costo estándar del producto 40216 en la ficha de esta sucursal');
    expect(nc.motivo).toMatch(/no suman su total.*se revisa en Kepler/);
    expect(sc.total).toBe(52.13);
  });

  it('[CSU.45] el del día con el corte abierto y el de fecha posterior a hoy dicen por qué no se convierten', () => {
    const abierto = { ...C2, folio: '0020450', medios: ['52.13', '0', '0', '', '0', '0'], cierres: [] };
    const futuro = { ...C2, folio: '0020451', fecha: '2099-01-01' };
    const ts = armarTicketsSinFactura([abierto, futuro], [], HOY);
    expect(ts.map((t) => t.clase)).toEqual(['sin_corte', 'reciente']);
    const v = evaluarSeleccion([el('0020450'), el('0020451')], ts.map((t) => ({ t, simulacion: null, fila: null })), sinBitacora, '03').veredictos;
    expect(v.map((x) => [x.listo, x.motivo])).toEqual([
      [false, 'Su corte de caja todavía no está cerrado en Kepler, o no se identificó uno solo'],
      [false, 'Su fecha es posterior a hoy: se revisa en Kepler'],
    ]);
  });

  it('el que ya está en la bitácora no se vuelve a mandar: en cola, o ya convertido con su folio', () => {
    const v = evaluarSeleccion([el('0020448'), el('0020449')], delDia({
      '0020448': fila({ status: 'pendiente' }),
      '0020449': fila({ id: 'f2', ticket_folio: '0020449', status: 'escrito', kepler_folio: '0000438' }),
    }), sinBitacora, '03');
    expect(v.veredictos.map((x) => x.motivo)).toEqual(['Ya está en cola para convertirse', 'Ya se convirtió: UD1201-0000438']);
    expect(v.listos).toEqual([]);
  });

  it('el que no se escribió (o quedó en duda) se vuelve a intentar: listo, con reintento', () => {
    for (const status of ['rechazado', 'en_duda'] as const) {
      const v = evaluarSeleccion([el('0020448')], delDia({ '0020448': fila({ status }) }), sinBitacora, '03');
      expect(v.veredictos[0]).toMatchObject({ listo: true, reintento: true, motivo: null });
    }
  });

  it('❌ uno que ya no aparece sin factura en ese día lo dice; si la Suite lo escribió, dice su folio', () => {
    const escrita = fila({ ticket_folio: '0099999', status: 'escrito', kepler_folio: '0000500' });
    const v = evaluarSeleccion([el('0012345'), el('0099999'), el('0020448', 2)], delDia(), new Map([[llaveFila(escrita), escrita]]), '03').veredictos;
    expect(v[0]).toMatchObject({ listo: false, total: null, motivo: expect.stringMatching(/^Ya no aparece sin factura en este día/) });
    expect(v[1].motivo).toBe('Ya se convirtió: UD1201-0000500');
    // La caja también cuenta: el folio 0020448 de la caja 2 no es el de la caja 1.
    expect(v[2]).toMatchObject({ documento: 'UD1002-0020448', listo: false });
  });

  it('❌ sin catálogo en el ODS, la simulación lo detiene: no se escribiría, NO MEDIDO', () => {
    const v = evaluarSeleccion([el('0020448')], delDia({}, null), sinBitacora, '03');
    expect(v.veredictos[0]).toMatchObject({ listo: false, motivo: expect.stringMatching(/^No se escribiría: NO MEDIDO/) });
  });

  it('marcar todos los del día da lo mismo que confirmar el día completo (la misma regla)', () => {
    const dd = delDia({ '0020449': fila({ id: 'f2', ticket_folio: '0020449', status: 'rechazado' }) });
    const porDia = dd.filter((x) => x.t.clase === 'convertible' && x.simulacion?.motivo === null
      && (!x.fila || x.fila.status === 'rechazado' || x.fila.status === 'en_duda')).map((x) => x.t.folio);
    const porSeleccion = evaluarSeleccion(tickets.map((t) => el(t.folio)), dd, sinBitacora, '03').listos.map((x) => x.t.folio);
    expect(porSeleccion).toEqual(porDia);
    expect(porSeleccion).toEqual(['0020448', '0020449']);
  });

  describe('lo que manda la pantalla, revisado antes de tocar la base', () => {
    it('sin repetir, en el orden en que llegaron; la caja como número', () => {
      expect(ticketsElegidos([{ caja: '1', folio: ' 0020448 ' }, { caja: 1, folio: '0020448' }, { caja: 2, folio: '0020448' }]))
        .toEqual({ ok: true, tickets: [{ caja: 1, folio: '0020448' }, { caja: 2, folio: '0020448' }] });
    });
    it('❌ nada marcado, o algo que no es una lista → motivo (400)', () => {
      for (const x of [undefined, null, [], 'UD1001-0020448', { caja: 1, folio: '1' }]) expect(ticketsElegidos(x).ok).toBe(false);
    });
    it('❌ una caja o un folio mal formados → motivo (400): ni comillas ni comodines en el folio', () => {
      for (const t of [{ caja: 0, folio: '1' }, { caja: 100, folio: '1' }, { caja: 1.5, folio: '1' }, { caja: 1, folio: '' },
        { caja: 1, folio: "1' OR '1'='1" }, { caja: 1, folio: '%' }, { caja: 1 }]) {
        expect(ticketsElegidos([t])).toEqual({ ok: false, motivo: 'Cada ticket marcado lleva su caja (1 a 99) y su folio.' });
      }
    });
    it(`❌ más de ${MAX_TICKETS_ELEGIDOS} → motivo (400); justo ${MAX_TICKETS_ELEGIDOS} pasa`, () => {
      const n = (k: number) => Array.from({ length: k }, (_, i) => ({ caja: 1, folio: String(i + 1) }));
      expect(ticketsElegidos(n(MAX_TICKETS_ELEGIDOS)).ok).toBe(true);
      expect(ticketsElegidos(n(MAX_TICKETS_ELEGIDOS + 1))).toEqual({ ok: false, motivo: expect.stringMatching(/hasta 2,000 tickets por vez; llegaron 2,001/) });
    });
  });
});

describe('[CSU.47] de los que no se escribieron, cuáles ya cubre otra factura', () => {
  // El caso medido el 2026-12-14: 180 tickets de Padre Hidalgo del 11-dic quedaron «rechazado» porque la factura global del
  // día ya los cubría; ya no están entre los sin factura y no piden nada. Uno que sigue sin factura sí pide algo.
  const dia = { fecha: '2026-12-11', por_clase: {}, conversion: { rechazado: 3 } };
  const t = (folio: string, clase: string) => ({ sucursal: '03', caja: 1, folio, clase }) as never;
  const filas = [
    fila({ id: 'a', ticket_folio: '0000001', ticket_date: '2026-12-11', status: 'rechazado' }),
    fila({ id: 'b', ticket_folio: '0000002', ticket_date: '2026-12-11', status: 'rechazado' }),
    fila({ id: 'c', ticket_folio: '0000003', ticket_date: '2026-12-11', status: 'rechazado' }),
    fila({ id: 'd', ticket_folio: '0000004', ticket_date: '2026-12-11', status: 'escrito' }),
  ];

  it('ausente de los tickets o ya facturado cuenta como cubierto; el que sigue convertible, no', () => {
    const [d] = conRechazosCubiertos([dia], filas, [t('0000002', 'ya_facturado'), t('0000003', 'convertible')]);
    expect(d.rechazado_cubierto).toBe(2);
  });
  it('un día sin rechazos cubiertos queda igual, sin el campo', () => {
    const [d] = conRechazosCubiertos([dia], filas, [t('0000001', 'convertible'), t('0000002', 'convertible'), t('0000003', 'sin_ficha')]);
    expect(d).toEqual(dia);
  });
  it('un «escrito» que ya no está entre los tickets no cuenta: sólo los rechazados', () => {
    const [d] = conRechazosCubiertos([{ ...dia, conversion: { escrito: 1 } }], [filas[3]], []);
    expect(d.rechazado_cubierto).toBeUndefined();
  });
});
