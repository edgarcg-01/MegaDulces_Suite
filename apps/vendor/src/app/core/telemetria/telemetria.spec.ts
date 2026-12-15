import {
  MAX_PENDIENTES,
  TOPE_POR_MINUTO,
  VENTANA_REPETIDO_MS,
  crearCola,
  devolver,
  encolar,
  nombreDeFallaHttp,
  rutaApi,
  tomarLotes,
  type EventoVendor,
} from './telemetria';

/**
 * `[VTK.29]` La regla de lo que la app del vendedor reporta cuando algo le falla.
 * Negativas: un 400/404/409 NO se reporta; la ruta NO lleva ids ni query; sin señal la misma falla
 * NO se encola N veces; pasado el tope NO entra nada nuevo.
 */
const ev = (o: Partial<EventoVendor> = {}): EventoVendor => ({
  kind: 'error',
  name: 'sin_respuesta',
  props: { ruta: 'commercial/price-lists', status: 0 },
  ts: 0,
  env: 'vendor',
  release: 'vendor@test',
  session_id: 's',
  tenant_id: 't1',
  user_id: 'u1',
  ...o,
});

describe('rutaApi', () => {
  it('quita dominio, /api, query e ids', () => {
    expect(rutaApi('https://vendedor.megadulcessuite.com/api/commercial/customers/0b0c2a43-1111-4abc-8def-123456789abc?x=1'))
      .toBe('commercial/customers/:id');
    expect(rutaApi('/api/commercial/price-lists/0b0c2a43-1111-4abc-8def-123456789abc/prices?pageSize=10000&warehouse_id=abc'))
      .toBe('commercial/price-lists/:id/prices');
    expect(rutaApi('/api/commercial/orders/frequent/12345')).toBe('commercial/orders/frequent/:id');
  });

  it('también la pantalla: /vendor/order/<cliente> no dice qué cliente', () => {
    expect(rutaApi('/vendor/order/0b0c2a43-1111-4abc-8def-123456789abc')).toBe('vendor/order/:id');
  });

  it('NEGATIVA: un texto que no es URL no revienta', () => {
    expect(rutaApi('')).toBe('');
    expect(() => rutaApi(null as unknown as string)).not.toThrow();
  });
});

describe('nombreDeFallaHttp', () => {
  it.each([
    [0, 'sin_respuesta'],
    [401, 'sesion_vencida'],
    [403, 'sin_permiso'],
    [429, 'limite_de_peticiones'],
    [500, 'servidor_fallo'],
    [504, 'servidor_fallo'],
  ])('%i → %s', (status, nombre) => {
    expect(nombreDeFallaHttp(status)).toBe(nombre);
  });

  it.each([400, 404, 409, 422])('NEGATIVA: %i es respuesta del negocio y no se reporta', (status) => {
    expect(nombreDeFallaHttp(status)).toBeNull();
  });
});

describe('cola de telemetría', () => {
  it('la misma falla en la misma ruta, dentro del minuto, se CUENTA en vez de encolarse', () => {
    const c = crearCola();
    expect(encolar(c, ev(), 1_000)).toBe('encolado');
    expect(encolar(c, ev(), 2_000)).toBe('repetido');
    expect(encolar(c, ev(), 3_000)).toBe('repetido');
    expect(c.pendientes).toHaveLength(1);
    expect(c.pendientes[0].props['veces']).toBe(3);
  });

  it('pasada la ventana, la misma falla vuelve a ser un evento nuevo', () => {
    const c = crearCola();
    encolar(c, ev(), 0);
    expect(encolar(c, ev(), VENTANA_REPETIDO_MS + 1)).toBe('encolado');
    expect(c.pendientes).toHaveLength(2);
  });

  it('otra ruta u otro estado NO es repetido', () => {
    const c = crearCola();
    encolar(c, ev(), 0);
    expect(encolar(c, ev({ props: { ruta: 'commercial/customers/:id', status: 0 } }), 1)).toBe('encolado');
    expect(encolar(c, ev({ name: 'servidor_fallo', props: { ruta: 'commercial/price-lists', status: 504 } }), 2)).toBe('encolado');
  });

  it(`NEGATIVA: después de ${TOPE_POR_MINUTO} eventos nuevos en un minuto, no entra nada más`, () => {
    const c = crearCola();
    for (let i = 0; i < TOPE_POR_MINUTO; i++) {
      expect(encolar(c, ev({ props: { ruta: `r${i}`, status: 0 } }), i)).toBe('encolado');
    }
    expect(encolar(c, ev({ props: { ruta: 'otra', status: 0 } }), TOPE_POR_MINUTO)).toBe('tope');
    expect(c.pendientes).toHaveLength(TOPE_POR_MINUTO);
    // Pasado el minuto, vuelve a aceptar.
    expect(encolar(c, ev({ props: { ruta: 'otra', status: 0 } }), 60_000 + TOPE_POR_MINUTO)).toBe('encolado');
  });

  it('agrupa por persona para atribuir cada lote, y vacía la cola', () => {
    const c = crearCola();
    encolar(c, ev(), 0);
    encolar(c, ev({ user_id: 'u2', props: { ruta: 'x', status: 0 } }), 1);
    encolar(c, ev({ props: { ruta: 'y', status: 0 } }), 2);
    const lotes = tomarLotes(c);
    expect(lotes).toHaveLength(2);
    expect(lotes.find((l) => l.user_id === 'u1')!.events).toHaveLength(2);
    expect(lotes.find((l) => l.user_id === 'u2')!.events).toHaveLength(1);
    expect(c.pendientes).toHaveLength(0);
  });

  it(`si no se pudo enviar, vuelve a la cola sin pasar de ${MAX_PENDIENTES}`, () => {
    const c = crearCola();
    const muchos = Array.from({ length: MAX_PENDIENTES + 20 }, (_, i) => ev({ props: { ruta: `r${i}` } }));
    devolver(c, muchos);
    expect(c.pendientes).toHaveLength(MAX_PENDIENTES);
    expect(c.pendientes[0].props['ruta']).toBe('r0');
  });
});
