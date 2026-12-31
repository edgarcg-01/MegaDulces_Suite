import {
  DIAS_DE_LA_LIGA_DEL_ESTADO_DE_CUENTA, leerAsientoDelAhorrador, porQueNoSirveLaLiga, venceLaLiga,
} from './estado-de-cuenta-del-ahorrador';

/**
 * `[CAH.1.6]` Lo que puede estar mal sin verse: leer el reparto del cierre como «la semana CCA-2026-0001»,
 * confundir la entrega del cierre con el reparto, o dar por buena una liga vencida o revocada.
 */
describe('[CAH.1.6] qué fue cada asiento de la cuenta de una persona', () => {
  it('una semana del recibo: su sábado y su concepto', () => {
    expect(leerAsientoDelAhorrador('cah:A1:2026-12-05:056')).toEqual({ tipo: 'semana', semana: '2026-12-05', concepto: '056', folio: null });
    expect(leerAsientoDelAhorrador('cah:A1:2026-12-05:057').concepto).toBe('057');
  });

  it('la baja, el reparto y la entrega del cierre, con su folio', () => {
    expect(leerAsientoDelAhorrador('cah:retiro:BCA-2026-0001')).toEqual({ tipo: 'baja', semana: null, concepto: null, folio: 'BCA-2026-0001' });
    expect(leerAsientoDelAhorrador('cah:cierre:CCA-2026-0001')).toEqual({ tipo: 'reparto', semana: null, concepto: null, folio: 'CCA-2026-0001' });
    expect(leerAsientoDelAhorrador('cah:cierre:CCA-2026-0001:A1')).toEqual({ tipo: 'cierre', semana: null, concepto: null, folio: 'CCA-2026-0001' });
  });

  it('⛔ lo que no tiene forma conocida es «otro», nunca una semana', () => {
    for (const r of ['cah:A1:CCA-2026-0001:056', 'cah:A1:2026-12-05:058', 'cah:envio:2026-12-05', 'cah:prestamo:PCA-2026-0001', 'otra:cosa', '', null]) {
      expect(leerAsientoDelAhorrador(r).tipo, String(r)).toBe('otro');
      expect(leerAsientoDelAhorrador(r).semana, String(r)).toBeNull();
    }
  });
});

describe('[CAH.1.6] si la liga sirve', () => {
  const ahora = new Date('2026-12-29T18:00:00Z');
  it('viva hasta el último instante; vencida desde que vence', () => {
    expect(porQueNoSirveLaLiga({ venceEl: new Date('2026-12-29T18:00:01Z'), revocadaEl: null }, ahora)).toBeNull();
    expect(porQueNoSirveLaLiga({ venceEl: ahora, revocadaEl: null }, ahora)).toBe('vencida');
  });
  it('la revocada gana a la vencida', () => {
    expect(porQueNoSirveLaLiga({ venceEl: new Date('2026-12-01T00:00:00Z'), revocadaEl: new Date('2026-11-30T00:00:00Z') }, ahora)).toBe('revocada');
  });
  it('vence a los 30 días', () => {
    expect(DIAS_DE_LA_LIGA_DEL_ESTADO_DE_CUENTA).toBe(30);
    expect(venceLaLiga(ahora).toISOString()).toBe('2027-01-28T18:00:00.000Z');
  });
});
