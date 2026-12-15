import { cuentaComoEscrita, escritasQueCuentan } from '@megadulces/contracts';

import { parametrosEstadoEnKepler } from './tickets-sin-factura';
import {
  conEstadoEnKepler, conversionDto, diasConConversion, enKeplerDe, escritasConFolio, evaluarSeleccion, llaveFila, type FilaConversion,
} from './tickets-sin-factura.pasada';

/**
 * `[CSU.47]` C1 — **La baja en Kepler se ve en la Suite** (anexo TF §8j). La bitácora sigue diciendo `escrito`; lo que
 * dice Kepler de la `UD1201` se lee aparte y decide si cuenta. El caso real: la 01 del 11-dic, caja 3, el ticket
 * `UD1003-0027658` convertido a `UD1201-0004139`, que Contabilidad dio de baja el 13-dic porque la global `UD601-0000225`
 * ya lo cubría (medido en prod: la factura en `C`, el ticket saldado por la global).
 */
const AHORA = '2026-12-12T03:05:41.000Z';
const fila = (x: Partial<FilaConversion> = {}): FilaConversion => ({
  id: 'w1', sucursal: '01', caja: 3, ticket_folio: '0027658', ticket_date: '2026-12-11', amount: '13.98', status: 'escrito',
  attempts: 1, updated_at: AHORA, kepler_folio: '0004139', kepler_poliza: 6934, kepler_poliza_table: 'kdc22612', note: null,
  written_at: AHORA, confirmed_by_name: 'superuser', confirmed_at: AHORA, ...x,
});

describe('[CSU.47] qué dice Kepler de la UD1201 de un renglón escrito', () => {
  it('la que Kepler canceló (c43 = C) está de baja; una viva, viva; la que la réplica no trae, sin ver', () => {
    expect(enKeplerDe(fila({ kepler_estado: 'C', kepler_liga: true }))).toBe('de_baja');
    expect(enKeplerDe(fila({ kepler_estado: 'N', kepler_liga: true }))).toBe('viva');
    expect(enKeplerDe(fila({ kepler_estado: '', kepler_liga: true }))).toBe('viva');
    expect(enKeplerDe(fila({ kepler_estado: null, kepler_liga: null }))).toBe('sin_ver');
  });
  it('si el folio es de otro ticket, la liga manda: lo que diga esa factura no es de la nuestra', () => {
    expect(enKeplerDe(fila({ kepler_estado: 'N', kepler_liga: false }))).toBe('liga_rota');
    expect(enKeplerDe(fila({ kepler_estado: 'C', kepler_liga: false }))).toBe('liga_rota');
  });
  it('no aplica si no se preguntó, si no está escrita o si no tiene folio', () => {
    expect(enKeplerDe(fila())).toBeNull();
    expect(enKeplerDe(fila({ status: 'pendiente', kepler_folio: null, kepler_estado: 'C', kepler_liga: true }))).toBeNull();
    expect(enKeplerDe(fila({ kepler_folio: null, kepler_estado: 'C', kepler_liga: true }))).toBeNull();
  });
  it('cuenta como escrita la viva, la que no se ve todavía y la que no se preguntó; la de baja y la de liga rota, no', () => {
    expect(['viva', 'sin_ver', null, undefined].map(cuentaComoEscrita)).toEqual([true, true, true, true]);
    expect((['de_baja', 'liga_rota'] as const).map(cuentaComoEscrita)).toEqual([false, false]);
  });
});

describe('[CSU.47] la pregunta a Kepler y su respuesta', () => {
  it('sólo se pregunta por las escritas con folio, y los parámetros van en su orden', () => {
    const filas = [fila(), fila({ id: 'w2', status: 'pendiente', kepler_folio: null }), fila({ id: 'w3', ticket_folio: '0027659', kepler_folio: '0004140' })];
    const preguntadas = escritasConFolio(filas);
    expect(preguntadas.map((f) => f.id)).toEqual(['w1', 'w3']);
    expect(parametrosEstadoEnKepler(preguntadas)).toEqual([['01', '01'], [3, 3], ['0027658', '0027659'], ['0004139', '0004140']]);
  });
  it('cada respuesta vuelve a su renglón por su posición; la que no se halló queda sin ver; las no preguntadas no cambian', () => {
    const filas = [fila(), fila({ id: 'w2', status: 'rechazado', kepler_folio: null }), fila({ id: 'w3', ticket_folio: '0027659', kepler_folio: '0004140' })];
    const preguntadas = escritasConFolio(filas);
    const r = conEstadoEnKepler(filas, preguntadas, [
      { n: '2', hallada: null, estado: null, liga: null },
      { n: 1, hallada: true, estado: 'C', liga: true },
    ]);
    expect(r.map((f) => [f.id, f.kepler_estado, f.kepler_liga])).toEqual([['w1', 'C', true], ['w2', undefined, undefined], ['w3', null, null]]);
    expect(r.map(enKeplerDe)).toEqual(['de_baja', null, 'sin_ver']);
  });
});

describe('[CSU.47] los días y el ticket', () => {
  it('el día sigue contando lo que escribió la Suite, y aparte lo que dice Kepler: la de baja no cuenta como escrita', () => {
    const [d] = diasConConversion([], [
      fila({ kepler_estado: 'C', kepler_liga: true }),
      fila({ id: 'w2', ticket_folio: '0027700', kepler_folio: '0004180', kepler_estado: 'N', kepler_liga: true }),
      fila({ id: 'w3', ticket_folio: '0027701', kepler_folio: '0004181', kepler_estado: null, kepler_liga: null }),
      fila({ id: 'w4', ticket_folio: '0027702', status: 'rechazado', kepler_folio: null }),
    ]);
    expect(d).toEqual({
      fecha: '2026-12-11', por_clase: {}, conversion: { escrito: 3, rechazado: 1 }, en_kepler: { de_baja: 1, viva: 1, sin_ver: 1 },
    });
    expect(escritasQueCuentan(d)).toBe(2);
  });
  it('sin preguntar a Kepler el día queda como antes (sin en_kepler), y cuentan todas las escritas', () => {
    const [d] = diasConConversion([], [fila(), fila({ id: 'w2', ticket_folio: '0027700', kepler_folio: '0004180' })]);
    expect(d).toEqual({ fecha: '2026-12-11', por_clase: {}, conversion: { escrito: 2 } });
    expect(escritasQueCuentan(d)).toBe(2);
  });
  it('la conversión del ticket dice lo que dice Kepler, y sólo si se le preguntó', () => {
    expect(conversionDto(fila({ kepler_estado: 'C', kepler_liga: true })).en_kepler).toBe('de_baja');
    expect('en_kepler' in conversionDto(fila())).toBe(false);
  });
  it('D6: el ticket cuya UD1201 se dio de baja no se vuelve a mandar solo, y dice por qué', () => {
    const escrita = fila({ kepler_estado: 'C', kepler_liga: true });
    const v = evaluarSeleccion([{ caja: 3, folio: '0027658' }], [], new Map([[llaveFila(escrita), escrita]]), '01');
    expect(v.listos).toEqual([]);
    expect(v.veredictos[0]).toMatchObject({
      listo: false, motivo: 'Su UD1201-0004139 se dio de baja en Kepler: no se vuelve a convertir sola, se revisa con Contabilidad',
    });
  });
  it('el de liga rota tampoco, y pide revisarlo en Kepler', () => {
    const escrita = fila({ kepler_estado: 'N', kepler_liga: false });
    const v = evaluarSeleccion([{ caja: 3, folio: '0027658' }], [], new Map([[llaveFila(escrita), escrita]]), '01');
    expect(v.veredictos[0]).toMatchObject({ listo: false, motivo: 'En Kepler, el folio UD1201-0004139 es de otro ticket: se revisa en Kepler' });
  });
});
