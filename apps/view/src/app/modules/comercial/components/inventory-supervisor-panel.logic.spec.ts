import {
  MINUTOS_DETENIDO,
  anaquelesDelMapa,
  avancePorVuelta,
  conteoPorEstado,
  enMisZonas,
  estadoDelAnaquel,
  filaDetenida,
  haceCuanto,
  vueltaUnoTermino,
  type FilaDeCola,
} from './inventory-supervisor-panel.logic';
import { notasDelFolio } from '../pages/comercial-inventory-session-detail.component';

/**
 * `[ICR.Z1.6]` La lógica del panel del supervisor: el estado de cada anaquel (con texto), el
 * avance en UBICACIONES por vuelta (ICR.UI.4), «la vuelta 1 terminó» (turno de comida), qué ve
 * cada quien por su zona, y las notas del folio una por línea.
 */
const fila = (aisle: string | null, pass: number, status: string, extra: Partial<FilaDeCola> = {}): FilaDeCola => ({
  aisle_id: aisle,
  code: aisle ?? 'Sin rack',
  pass,
  status,
  holder: status === 'taken' ? { user_id: 'u1', name: 'Ana' } : null,
  taken_at: null,
  minutos_tomado: status === 'taken' ? 3 : null,
  minutos_sin_capturar: status === 'taken' ? 2 : null,
  productos_capturados: 0,
  ...extra,
});

describe('[ICR.Z1.6] panel del supervisor · estado de un anaquel', () => {
  it('sin filas = sin empezar; libre = sin empezar', () => {
    expect(estadoDelAnaquel([])).toBe('sin_empezar');
    expect(estadoDelAnaquel([fila('a', 1, 'free')])).toBe('sin_empezar');
  });
  it('vuelta 1 en curso, cerrada; vuelta 2 en curso, cerrada (la vuelta 2 manda)', () => {
    expect(estadoDelAnaquel([fila('a', 1, 'taken')])).toBe('v1_en_curso');
    expect(estadoDelAnaquel([fila('a', 1, 'done')])).toBe('v1_cerrada');
    expect(estadoDelAnaquel([fila('a', 1, 'done'), fila('a', 2, 'free')])).toBe('v1_cerrada');
    expect(estadoDelAnaquel([fila('a', 1, 'done'), fila('a', 2, 'taken')])).toBe('v2_en_curso');
    expect(estadoDelAnaquel([fila('a', 1, 'done'), fila('a', 2, 'done')])).toBe('v2_cerrada');
  });
  it('vacío confirmado sólo con closed_empty = true (false o null es un cierre normal)', () => {
    expect(estadoDelAnaquel([fila('a', 1, 'done', { closed_empty: true })])).toBe('vacio_confirmado');
    expect(estadoDelAnaquel([fila('a', 1, 'done', { closed_empty: false })])).toBe('v1_cerrada');
    expect(estadoDelAnaquel([fila('a', 1, 'done', { closed_empty: null })])).toBe('v1_cerrada');
  });
  it(`⛔ detenido: más de ${MINUTOS_DETENIDO} min sin capturar gana sobre todo; justo ${MINUTOS_DETENIDO} todavía no`, () => {
    expect(filaDetenida(fila('a', 1, 'taken', { minutos_sin_capturar: MINUTOS_DETENIDO + 1 }))).toBe(true);
    expect(filaDetenida(fila('a', 1, 'taken', { minutos_sin_capturar: MINUTOS_DETENIDO }))).toBe(false);
    // Sin ninguna captura: cuenta el tiempo que lleva tomado.
    expect(filaDetenida(fila('a', 1, 'taken', { minutos_sin_capturar: null, minutos_tomado: 40 }))).toBe(true);
    // Una fila cerrada nunca está detenida.
    expect(filaDetenida(fila('a', 1, 'done', { minutos_sin_capturar: 99 }))).toBe(false);
    expect(estadoDelAnaquel([fila('a', 1, 'done'), fila('a', 2, 'taken', { minutos_sin_capturar: 30 })])).toBe('detenido');
  });
});

describe('[ICR.Z1.6] panel del supervisor · el mapa, la vuelta y la zona', () => {
  const mapa = [
    { id: 'a', codigo: 'TA01', zona: 'T' },
    { id: 'b', codigo: 'TA02', zona: 'T' },
    { id: 'c', codigo: 'BA01', zona: 'B' },
  ];

  it('⭐ el universo es el MAPA: un anaquel que no entró a la cola sale «sin empezar», no desaparece', () => {
    const as = anaquelesDelMapa(mapa, [fila('a', 1, 'done')]);
    expect(as.map((x) => [x.codigo, x.estado])).toEqual([
      ['TA01', 'v1_cerrada'],
      ['TA02', 'sin_empezar'],
      ['BA01', 'sin_empezar'],
    ]);
    // El montón sin rack aparece sólo si está en la cola.
    expect(anaquelesDelMapa(mapa, [fila(null, 1, 'free')]).some((x) => x.id === null)).toBe(true);
  });

  it('⭐ avance en UBICACIONES por vuelta (ICR.UI.4); la vuelta 2 cuenta sólo los anaqueles que la tienen', () => {
    const cola = [fila('a', 1, 'done'), fila('b', 1, 'done'), fila('a', 2, 'taken'), fila('b', 2, 'done')];
    const av = avancePorVuelta(cola, new Set(['a', 'b', 'c']), 3);
    expect(av).toEqual([
      { vuelta: 1, cerradas: 2, de: 3 },
      { vuelta: 2, cerradas: 1, de: 2 },
    ]);
  });

  it('⛔ «la vuelta 1 terminó» sólo con TODO el mapa cerrado en vuelta 1; un mapa vacío no terminó', () => {
    const as = anaquelesDelMapa(mapa, []);
    const cola = [fila('a', 1, 'done'), fila('b', 1, 'done')];
    expect(vueltaUnoTermino(as, cola)).toBe(false); // BA01 nunca entró
    expect(vueltaUnoTermino(as, [...cola, fila('c', 1, 'done', { closed_empty: true })])).toBe(true);
    expect(vueltaUnoTermino([], [])).toBe(false);
  });

  it('la leyenda cuenta por estado, sólo los que existen', () => {
    const as = anaquelesDelMapa(mapa, [fila('a', 1, 'done'), fila('b', 1, 'taken', { minutos_sin_capturar: 20 })]);
    expect(conteoPorEstado(as)).toEqual([
      { estado: 'detenido', n: 1 },
      { estado: 'sin_empezar', n: 1 },
      { estado: 'v1_cerrada', n: 1 },
    ]);
  });

  it('⛔ zona: el supervisor con zona ve sólo la suya; null = todas; un renglón sin zona conocida se muestra', () => {
    expect(enMisZonas(['T'], ['T'])).toBe(true);
    expect(enMisZonas(['B'], ['T'])).toBe(false);
    expect(enMisZonas(['B', 'T'], ['T'])).toBe(true);
    expect(enMisZonas(['B'], null)).toBe(true);
    expect(enMisZonas([], ['T'])).toBe(true);
    expect(enMisZonas(undefined, ['T'])).toBe(true);
  });

  it('«al día»: segundos y minutos; sin dato se dice', () => {
    const t = Date.parse('2026-12-02T10:00:00Z');
    expect(haceCuanto('2026-12-02T09:59:20Z', t)).toBe('hace 40 s');
    expect(haceCuanto('2026-12-02T09:57:00Z', t)).toBe('hace 3 min');
    expect(haceCuanto(null, t)).toBe('sin dato');
    expect(haceCuanto('no-es-fecha', t)).toBe('sin dato');
  });
});

describe('[ICR.T0] notas del folio, una por línea', () => {
  it('parte por línea, quita vacías y espacios (también \\r)', () => {
    expect(notasDelFolio('Conteo total\n[Avance forzado] Fase 1 → revisión · Motivo: x\r\n\n[Cancelado] y')).toEqual([
      'Conteo total',
      '[Avance forzado] Fase 1 → revisión · Motivo: x',
      '[Cancelado] y',
    ]);
    expect(notasDelFolio(null)).toEqual([]);
    expect(notasDelFolio('')).toEqual([]);
  });
});
