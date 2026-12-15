import { bloqueadaPorAnterior, peticionDeVisitaDeRuta } from './visita-de-ruta';
import type { VisitaDeRutaPendiente } from './offline-database.service';

/**
 * `[VTK.31]` La petición que sube cada visita de ruta guardada sin señal.
 * Negativa: el cierre de un cliente cuya llegada no subió queda bloqueado en el ciclo.
 */
const base: VisitaDeRutaPendiente = {
  id: 'v', userId: 'u', customerId: 'c', tipo: 'llegada', visitedAt: '2026-11-23T16:00:00.000Z',
  latitude: 20.1, longitude: -102.1, sincronizado: false, intentos_fallidos: 0,
  ultimo_intento: '2026-11-23T16:00:00.000Z', createdAt: '2026-11-23T16:00:00.000Z',
};

describe('peticionDeVisitaDeRuta', () => {
  it('la llegada va a check-in con su hora real y su GPS', () => {
    expect(peticionDeVisitaDeRuta(base)).toEqual({
      ruta: '/commercial/vendor-routes/check-in',
      cuerpo: { customer_id: 'c', latitude: 20.1, longitude: -102.1, visited_at: '2026-11-23T16:00:00.000Z' },
    });
  });

  it('el cierre va a visits/finish con la hora del cierre y la de la llegada que cierra', () => {
    const r = peticionDeVisitaDeRuta({ ...base, tipo: 'cierre', endedAt: '2026-11-23T16:05:00.000Z', noSaleReason: 'cerrado', notes: 'x' });
    expect(r.ruta).toBe('/commercial/vendor-routes/visits/finish');
    expect(r.cuerpo).toEqual({
      customer_id: 'c', had_order: false, had_ticket: false, no_sale_reason: 'cerrado', notes: 'x',
      ended_at: '2026-11-23T16:05:00.000Z', visited_at: '2026-11-23T16:00:00.000Z',
    });
  });
});

describe('bloqueadaPorAnterior', () => {
  it('NEGATIVA: bloquea sólo al mismo cliente de la misma persona', () => {
    const bloqueados = new Set(['u|c']);
    expect(bloqueadaPorAnterior(base, bloqueados)).toBe(true);
    expect(bloqueadaPorAnterior({ ...base, customerId: 'otro' }, bloqueados)).toBe(false);
    expect(bloqueadaPorAnterior({ ...base, userId: 'otra' }, bloqueados)).toBe(false);
  });
});
