// ⛔ Sin `import … from 'vitest'`: este proyecto usa `globals: true` y ese import hace que el archivo
// NO CARGUE bajo el runner de Nx — reporta 0 casos, que se lee como «no aporta pruebas», no como rojo.
// ⚠️ Correrlo SOLO (`vitest run --config …`) da 14 en verde CON el import puesto: es un falso verde.
// El instrumento que vale es `nx test commercial`. Arreglado el 2026-11-30, con el permiso de Edgar y
// tras preguntarle a las cuatro sesiones vivas: ninguna lo reclamó. Sólo se quitó esa línea.
import { aLiberarPorAbandono, avisoDeLiberados, type SurtidoTomado } from './abandono';

/**
 * `[GP.RF.50]` La regla que suelta un surtido parado. Los casos salen de lo medido en prod el
 * 2026-11-23: 27 surtidos sin terminar, el más viejo tomado hace 47 días, y un almacén (Canindo)
 * con nueve esperando desde hace 18.
 */
describe('aLiberarPorAbandono · a cuáles les toca volver a la fila (GP.RF.50)', () => {
  const AHORA = new Date('2026-11-23T20:00:00.000Z');
  const PH = 'w-ph';
  const CANINDO = 'w-canindo';

  const S = (extra: Partial<SurtidoTomado> = {}): SurtidoTomado => ({
    id: 'ola-1',
    code: 'W-2026-00017',
    warehouse_id: PH,
    assigned_to: 'u-surtidor',
    status: 'en_surtido',
    ultimo_avance: '2026-11-23T10:00:00.000Z', // 10 h antes
    ...extra,
  });

  const umbral = (horas: number | null, almacen = PH) => new Map([[almacen, horas]]);

  it('⭐ suelta el que pasó el umbral de su almacén, y dice cuántas horas lleva y de quién era', () => {
    const r = aLiberarPorAbandono([S()], umbral(8), AHORA);
    expect(r).toEqual([{ id: 'ola-1', code: 'W-2026-00017', era_de: 'u-surtidor', horas: 10 }]);
  });

  it('NEGATIVA: con el almacén apagado (sin umbral) no suelta nada — es como se comporta hoy', () => {
    expect(aLiberarPorAbandono([S()], umbral(null), AHORA)).toEqual([]);
    expect(aLiberarPorAbandono([S()], new Map(), AHORA)).toEqual([]);
  });

  it('NEGATIVA: el que todavía no llega al umbral se queda con quien lo trae', () => {
    expect(aLiberarPorAbandono([S()], umbral(12), AHORA)).toEqual([]);
  });

  it('en el límite exacto sí suelta: 10 h con umbral de 10', () => {
    expect(aLiberarPorAbandono([S()], umbral(10), AHORA)).toHaveLength(1);
  });

  it('NEGATIVA: lo que ya no es de nadie, o ya terminó, no se toca', () => {
    expect(aLiberarPorAbandono([S({ assigned_to: null })], umbral(1), AHORA)).toEqual([]);
    expect(aLiberarPorAbandono([S({ status: 'surtida' })], umbral(1), AHORA)).toEqual([]);
    expect(aLiberarPorAbandono([S({ status: 'cancelada' })], umbral(1), AHORA)).toEqual([]);
  });

  // ADR-056: lo que no se puede medir no se convierte en una acción.
  it('NEGATIVA: sin señal de avance no decide nada, ni siquiera con el umbral más bajo', () => {
    expect(aLiberarPorAbandono([S({ ultimo_avance: null })], umbral(1), AHORA)).toEqual([]);
    expect(aLiberarPorAbandono([S({ ultimo_avance: 'no es fecha' })], umbral(1), AHORA)).toEqual([]);
  });

  it('NEGATIVA: un reloj adelantado no fabrica un abandono', () => {
    const futuro = S({ ultimo_avance: '2026-11-24T06:00:00.000Z' });
    expect(aLiberarPorAbandono([futuro], umbral(1), AHORA)).toEqual([]);
  });

  it('NEGATIVA: un umbral fuera de lo que la migración acepta se ignora (no se adivina otro)', () => {
    for (const malo of [0, -3, 73, 2.5]) {
      expect(aLiberarPorAbandono([S()], umbral(malo), AHORA)).toEqual([]);
    }
  });

  it('cada almacén manda sobre el suyo: Canindo prendido, Padre Hidalgo apagado', () => {
    const olas = [
      S({ id: 'ph', code: 'W-PH', warehouse_id: PH }),
      S({ id: 'ca', code: 'W-CA', warehouse_id: CANINDO }),
    ];
    const r = aLiberarPorAbandono(olas, new Map([[CANINDO, 4], [PH, null]]), AHORA);
    expect(r.map((x) => x.id)).toEqual(['ca']);
  });

  it('⭐ el más parado va primero: es el que se nombra en el aviso', () => {
    const olas = [
      S({ id: 'nueva', code: 'W-NUEVA', ultimo_avance: '2026-11-23T09:00:00.000Z' }),  // 11 h
      S({ id: 'vieja', code: 'W-VIEJA', ultimo_avance: '2026-10-07T20:00:00.000Z' }),  // 47 días
    ];
    const r = aLiberarPorAbandono(olas, umbral(8), AHORA);
    expect(r.map((x) => x.id)).toEqual(['vieja', 'nueva']);
    expect(r[0].horas).toBe(47 * 24);
  });

  it('el caso de prod: el de 46 días en Padre Hidalgo sale con sus horas', () => {
    const real = S({ code: 'W-2026-00017', ultimo_avance: '2026-10-08T20:00:00.000Z' });
    const [uno] = aLiberarPorAbandono([real], umbral(24), AHORA);
    expect(uno.horas).toBe(46 * 24);
  });
});

describe('avisoDeLiberados · lo que lee la persona (GP.RF.50)', () => {
  it('sin nada que decir, no dice nada', () => {
    expect(avisoDeLiberados([])).toBeNull();
  });

  it('uno solo se nombra, con sus horas', () => {
    expect(avisoDeLiberados([{ id: 'a', code: 'W-2026-00017', era_de: 'u1', horas: 46 }]))
      .toBe('W-2026-00017 volvió a la fila: llevaba 46 h sin avanzar.');
  });

  it('varios: cuántos fueron y cuál es el peor', () => {
    const txt = avisoDeLiberados([
      { id: 'a', code: 'W-A', era_de: 'u1', horas: 50 },
      { id: 'b', code: 'W-B', era_de: 'u2', horas: 9 },
    ]);
    expect(txt).toBe('2 surtidos volvieron a la fila por llevar horas sin avanzar; el más parado, W-A, con 50 h.');
  });
});
