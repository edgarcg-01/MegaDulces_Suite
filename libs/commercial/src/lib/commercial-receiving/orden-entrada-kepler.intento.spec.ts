import { camposDelIntento, disponiblesHoy, MAX_INTENTOS, type IntentoDeOrden } from './orden-entrada-kepler.pasada';

const AHORA = '2026-12-16T20:00:00.000Z';
const VALE = { serie: 1, folio: '0001300', estado: 'N' };

describe('[PQ.112.6] E4d — el estado que deja un intento de la pasada', () => {
  it('sin vale capturado: sigue pendiente y NO gasta el intento', () => {
    const i: IntentoDeOrden = { tipo: 'sin_vale', caso: 'esperar', motivo: 'Recepción todavía no captura el vale' };
    expect(camposDelIntento(i, 3, 2, AHORA)).toEqual({ status: 'pendiente', attempts: 2, note: 'Recepción todavía no captura el vale' });
  });

  it('dos vales abiertos: a mano, sin reintentar', () => {
    const i: IntentoDeOrden = { tipo: 'sin_vale', caso: 'a_mano', motivo: 'La OC tiene 2 vales abiertos' };
    expect(camposDelIntento(i, 1, 0, AHORA)).toMatchObject({ status: 'a_mano', attempts: 1 });
  });

  it('Kepler no contesta: pendiente hasta el último intento, y entonces rechazado', () => {
    const i: IntentoDeOrden = { tipo: 'no_conecta', motivo: 'Kepler (sucursal 01) no responde', reintentable: true };
    expect(camposDelIntento(i, 1, 0, AHORA)).toEqual({ status: 'pendiente', attempts: 1, note: `Kepler (sucursal 01) no responde (intento 1 de ${MAX_INTENTOS})` });
    expect(camposDelIntento(i, MAX_INTENTOS, MAX_INTENTOS - 1, AHORA).status).toBe('rechazado');
  });

  it('sin dirección del servidor de la sucursal: rechazado de una vez (lo arregla una persona)', () => {
    expect(camposDelIntento({ tipo: 'no_conecta', motivo: 'sin KEPLER_PUSH_URL_01', reintentable: false }, 1, 0, AHORA).status).toBe('rechazado');
  });

  it('con vale: lo que dijo el escritor (escrita, ya existía, no cuadra, lanzó)', () => {
    expect(camposDelIntento({ tipo: 'vale', vale: VALE, res: { ok: true, folio: '0001100', yaExistia: false, capturo: 'SUITE', existencia: [] } }, 1, 0, AHORA))
      .toMatchObject({ status: 'escrito', entry_folio: '0001100', voucher_folio: '0001300', entry_written_at: AHORA });
    expect(camposDelIntento({ tipo: 'vale', vale: VALE, res: { ok: false, motivo: 'no cuadra', reintentable: false } }, 1, 0, AHORA).status).toBe('a_mano');
    expect(camposDelIntento({ tipo: 'vale', vale: VALE, res: { lanzo: 'conexión cerrada' } }, 2, 1, AHORA)).toMatchObject({ status: 'en_duda', attempts: 2 });
  });

  it('el tope del día: sin tope no detiene; con tope 1 y una escrita, cero', () => {
    expect(disponiblesHoy(null, 40)).toBe(Number.POSITIVE_INFINITY);
    expect(disponiblesHoy(1, 0)).toBe(1);
    expect(disponiblesHoy(1, 1)).toBe(0);
    expect(disponiblesHoy(1, 3)).toBe(0);
  });
});
