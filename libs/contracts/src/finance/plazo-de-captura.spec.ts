import { diasHabiles, pasoElPlazoDeCaptura, PLAZO_DE_CAPTURA } from './plazo-de-captura';

/**
 * `[CSU.49]` El plazo de captura. Los valores esperados se contaron en un calendario de diciembre de 2026, no con el
 * código: el 11 es viernes, el 12 y el 13 son fin de semana, el 14 es lunes.
 */
describe('[CSU.49] días hábiles', () => {
  it('un corte del viernes lleva 0 el sábado y el domingo, y 1 el lunes', () => {
    expect(['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'].map((h) => diasHabiles('2026-12-11', h))).toEqual([0, 0, 0, 1]);
  });
  it('un corte del sábado o del domingo lleva 1 el lunes', () => {
    expect(diasHabiles('2026-12-12', '2026-12-14')).toBe(1);
    expect(diasHabiles('2026-12-13', '2026-12-14')).toBe(1);
  });
  it('cruza el mes y el año', () => {
    expect(diasHabiles('2026-11-30', '2026-12-01')).toBe(1); // lunes → martes
    expect(diasHabiles('2026-12-31', '2027-01-04')).toBe(2); // jueves → lunes: viernes y lunes
  });
  it('una fecha posterior a hoy no da días negativos', () => {
    expect(diasHabiles('2026-12-15', '2026-12-11')).toBe(0);
  });
  it('⛔ declarado: el festivo cuenta como hábil (viernes 25-dic)', () => {
    expect(diasHabiles('2026-12-24', '2026-12-28')).toBe(2);
  });
});

describe('[CSU.49] ¿pasó el plazo?', () => {
  it('el plazo firmado es de 5 días hábiles', () => {
    expect(PLAZO_DE_CAPTURA).toBe(5);
  });
  it('un corte del lunes 7 sigue en plazo el lunes 14 (5 hábiles) y lo pasa el martes 15 (6)', () => {
    expect(pasoElPlazoDeCaptura('2026-12-07', '2026-12-14')).toBe(false);
    expect(pasoElPlazoDeCaptura('2026-12-07', '2026-12-15')).toBe(true);
  });
  it('negativa: con 3 días corridos, el corte del viernes 11 ya estaba vencido el martes 15; en hábiles lleva 2', () => {
    expect(diasHabiles('2026-12-11', '2026-12-15')).toBe(2);
    expect(pasoElPlazoDeCaptura('2026-12-11', '2026-12-15')).toBe(false);
  });
});
