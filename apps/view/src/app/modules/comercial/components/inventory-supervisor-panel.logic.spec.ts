import {
  MINUTOS_DETENIDO,
  TEXTO_ESTADO,
  avisosAfirmables,
  ICONO_ESTADO,
  conteoTermino,
  edadDelDato,
  lineasDeAvance,
  nombreDelConteo,
  queHacerAhora,
  textoDeConteos,
  porQueNoFijar,
  recontadorPara,
  textoSinCapturas,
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
import { ROTULO_ZONA } from './inventory-supervisor-panel.logic';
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

describe('[ICR.UI.J] panel del supervisor · lo que se dice cuando no se sabe', () => {
  it('⛔ el estado «sin capturas» dice lo que se sabe (no llegan), no «Detenido»', () => {
    expect(TEXTO_ESTADO.detenido).toBe('Sin capturas recibidas');
    expect(textoSinCapturas(22)).toBe('Sin capturas recibidas hace 22 min (puede estar sin señal)');
    expect(textoSinCapturas(null)).toBe('Sin capturas recibidas (puede estar sin señal)');
  });

  it('⛔ «Nada pendiente» sólo con la cola Y las cajas leídas; cargando o con error, no se afirma', () => {
    expect(avisosAfirmables('ok', 'ok')).toBe(true);
    expect(avisosAfirmables('error', 'ok')).toBe(false);
    expect(avisosAfirmables('ok', 'error')).toBe(false);
    expect(avisosAfirmables('cargando', 'ok')).toBe(false);
    expect(avisosAfirmables('ok', 'cargando')).toBe(false);
  });

  it('la edad del dato se dice SIEMPRE; pasado 60 s es vieja; sin hora legible, también', () => {
    const t = Date.parse('2026-12-02T10:00:00Z');
    expect(edadDelDato('2026-12-02T09:59:48Z', t)).toEqual({ texto: 'Dato de hace 12 s', viejo: false });
    expect(edadDelDato('2026-12-02T09:59:00Z', t).viejo).toBe(false); // justo 60 s
    expect(edadDelDato('2026-12-02T09:55:00Z', t)).toEqual({ texto: 'Dato de hace 5 min', viejo: true });
    expect(edadDelDato(null, t)).toEqual({ texto: 'Todavía sin dato leído', viejo: false });
    expect(edadDelDato('no-es-fecha', t).viejo).toBe(true);
  });

  it('el ancla dice en qué conteo va, con palabras del piso', () => {
    expect(textoDeConteos(1, true)).toBe('Primer conteo en curso');
    expect(textoDeConteos(2, true)).toBe('Primer conteo → segundo en curso');
    expect(textoDeConteos(1, false)).toBe('Un solo conteo');
    expect(nombreDelConteo(2)).toBe('segundo conteo');
  });

  it('⭐ la UNA línea de qué hacer ahora, por prioridad', () => {
    const base = { cola: 'ok' as const, afirmable: true, avisos: 0, pass: 1, termino: false, compuertaVerde: false, actaFirmada: false, cerradas: 31, de: 40 };
    expect(queHacerAhora(base)).toBe('Todo en orden: 31 de 40 anaqueles cerrados en el primer conteo.');
    expect(queHacerAhora({ ...base, avisos: 3 })).toBe('3 cosas te esperan: míralas en «Atiende ahora».');
    expect(queHacerAhora({ ...base, avisos: 1 })).toMatch(/^1 cosa te espera/);
    expect(queHacerAhora({ ...base, termino: true })).toBe('Se acabaron los anaqueles del primer conteo: reparte la hoja de recuento.');
    expect(queHacerAhora({ ...base, termino: true, compuertaVerde: true })).toBe('Las cinco revisiones están cumplidas: firma el acta del primer conteo.');
    // ⛔ Sin lectura no hay «Todo en orden».
    expect(queHacerAhora({ ...base, cola: 'error' })).toMatch(/No se pudo leer la cola/);
    expect(queHacerAhora({ ...base, afirmable: false })).toMatch(/No se pudo leer todo/);
  });

  it('el avance en dos renglones: anaqueles cerrados por conteo, con los vacíos dichos', () => {
    const cola = [fila('a', 1, 'done', { closed_empty: true }), fila('b', 1, 'done'), fila('a', 2, 'done')];
    const ls = lineasDeAvance(cola, new Set(['a', 'b', 'c']), 3, true);
    expect(ls.map((l) => l.antes + l.cifra + l.despues)).toEqual([
      'Primer conteo: 2 de 3 anaqueles cerrados (1 vacío)',
      'Segundo conteo: 1 de 3 anaqueles cerrados',
    ]);
    expect(lineasDeAvance(cola, new Set(['a', 'b', 'c']), 3, false)).toHaveLength(1);
  });

  it('se acabó el conteo sólo con TODOS los anaqueles cerrados en ese conteo', () => {
    const as = anaquelesDelMapa([{ id: 'a', codigo: 'TA01', zona: 'T' }, { id: 'b', codigo: 'TA02', zona: 'T' }], []);
    expect(conteoTermino(as, [fila('a', 1, 'done')], 1)).toBe(false);
    expect(conteoTermino(as, [fila('a', 1, 'done'), fila('b', 1, 'done')], 1)).toBe(true);
    expect(conteoTermino(as, [fila('a', 1, 'done'), fila('b', 1, 'done')], 2)).toBe(false);
    expect(conteoTermino([], [], 1)).toBe(false);
  });

  it('cada estado del mapa lleva texto e ícono', () => {
    for (const e of Object.keys(TEXTO_ESTADO) as (keyof typeof TEXTO_ESTADO)[]) {
      expect(TEXTO_ESTADO[e].length).toBeGreaterThan(3);
      expect(ICONO_ESTADO[e]).toMatch(/^pi-/);
    }
  });

  it('«Fijar» apagado dice por qué, en orden: guardando, piezas, motivo', () => {
    expect(porQueNoFijar(12, 'unidad_costo', false)).toBeNull();
    expect(porQueNoFijar(0, 'unidad_costo', false)).toBeNull(); // 0 piezas es un valor, no «vacío»
    expect(porQueNoFijar(null, 'unidad_costo', false)).toBe('Escribe cuántas piezas trae.');
    expect(porQueNoFijar(undefined, null, false)).toBe('Escribe cuántas piezas trae.');
    expect(porQueNoFijar(12, null, false)).toBe('Elige el motivo arriba.');
    expect(porQueNoFijar(12, 'x', true)).toBe('Guardando…');
  });

  it('⭐ recuento en un toque: lo elegido para el producto manda; si no, el último; nunca quien lo contó', () => {
    const ana = { user_id: 'u1', nombre: 'Ana' };
    expect(recontadorPara([], ana, undefined)).toBe('u1');
    expect(recontadorPara(['Ana'], ana, undefined)).toBeNull();
    expect(recontadorPara(['Ana'], ana, 'u9')).toBe('u9');
    expect(recontadorPara(undefined, null, undefined)).toBeNull();
  });
});

describe('⭐⭐ [ICR.UI.14] faseDelSupervisor: una frase y UNA acción', async () => {
  const { faseDelSupervisor } = await import('./inventory-supervisor-panel.logic');
  const base = { lectura: 'ok' as const, status: 'counting', pass: 1, dobleCiego: true, termino: false, actaFirmada: false, porResolver: 0, cerradas: 1, de: 3 };
  it('contando: cuántos anaqueles van cerrados, sin acción', () => {
    expect(faseDelSupervisor(base)).toEqual({ fase: 'vuelta1', frase: '1.er conteo: 1 de 3 anaqueles cerrados.', accion: null, textoAccion: null });
    expect(faseDelSupervisor({ ...base, porResolver: 2 }).frase).toBe('1.er conteo: 1 de 3 anaqueles cerrados · 2 cosas por resolver.');
  });
  it('1.er conteo ciego cerrado → «Empezar el 2.º conteo»', () => {
    expect(faseDelSupervisor({ ...base, termino: true, cerradas: 3 })).toMatchObject({ fase: 'vuelta1', accion: 'segundo_conteo', textoAccion: 'Empezar el 2.º conteo' });
  });
  it('último conteo cerrado → «Firmar el acta»; firmada → «Pasar a revisar diferencias»', () => {
    expect(faseDelSupervisor({ ...base, pass: 2, termino: true })).toMatchObject({ fase: 'antes_de_firmar', accion: 'firmar' });
    expect(faseDelSupervisor({ ...base, dobleCiego: false, termino: true })).toMatchObject({ fase: 'antes_de_firmar', accion: 'firmar' });
    expect(faseDelSupervisor({ ...base, pass: 2, termino: true, actaFirmada: true })).toMatchObject({ accion: 'a_revision' });
  });
  it('⛔ NEGATIVA: sin lectura de la cola no se afirma avance ni se ofrece acción', () => {
    expect(faseDelSupervisor({ ...base, lectura: 'error', termino: true })).toEqual({ fase: 'sin_dato', frase: '—', accion: null, textoAccion: null });
  });
  it('⛔ NEGATIVA: con un anaquel abierto en el 1.er conteo NO se ofrece el 2.º', () => {
    expect(faseDelSupervisor({ ...base, termino: false, cerradas: 2 }).accion).toBeNull();
  });
  it('revisión y cerrado: sólo la frase', () => {
    expect(faseDelSupervisor({ ...base, status: 'review' })).toMatchObject({ fase: 'revision', accion: null });
    expect(faseDelSupervisor({ ...base, status: 'cancelled' })).toMatchObject({ fase: 'cerrado', frase: 'Folio cancelado.' });
  });
});

describe('[ICR.Z1.27] el rótulo de la zona del supervisor (zona + pasillo)', () => {
  it('TA → Tienda · pasillo A; BA → Bodega · pasillo A; T/B solas; - fuera de anaquel', () => {
    expect(['TA', 'TC', 'BA', 'T', 'B', '-'].map(ROTULO_ZONA)).toEqual(['Tienda · pasillo A', 'Tienda · pasillo C', 'Bodega · pasillo A', 'Tienda', 'Bodega', 'Mercancía fuera de anaquel']);
  });
});

describe('⭐⭐ [ICR.UI.16] el supervisor ve lo que se cuenta en OTRA vuelta (INV-2026-00023, 2-dic)', async () => {
  const { abiertosDeVueltaAnterior, textoCortoEnVuelta, faseDelSupervisor } = await import('./inventory-supervisor-panel.logic');
  const mapa = [{ id: 'a', codigo: 'TA01', zona: 'TA' }, { id: 'b', codigo: 'TA02', zona: 'TA' }];

  it('folio forzado a la 2.ª: cuenta los anaqueles de la 1.ª todavía abiertos (el montón no cuenta)', () => {
    const cola = [fila('a', 1, 'taken'), fila('b', 1, 'done'), fila('b', 2, 'taken'), fila(null, 1, 'taken')];
    const as = anaquelesDelMapa(mapa, cola);
    expect(abiertosDeVueltaAnterior(as, cola, 2)).toBe(1);
    expect(abiertosDeVueltaAnterior(as, cola, 1)).toBe(0);
  });

  it('⛔ la 2.ª no termina mientras quede uno abierto de la 1.ª, aunque los de la 2.ª estén cerrados', () => {
    const as = anaquelesDelMapa(mapa, []);
    expect(conteoTermino(as, [fila('a', 1, 'taken'), fila('a', 2, 'done'), fila('b', 1, 'done'), fila('b', 2, 'done')], 2)).toBe(false);
    expect(conteoTermino(as, [fila('a', 1, 'done'), fila('a', 2, 'done'), fila('b', 1, 'done'), fila('b', 2, 'done')], 2)).toBe(true);
  });

  it('el cuadro dice la vuelta cuando no es la del folio; en la vuelta del folio, igual que antes', () => {
    expect(textoCortoEnVuelta('v1_en_curso', 2)).toBe('Contando 1.º');
    expect(textoCortoEnVuelta('v1_cerrada', 2)).toBe('Sin empezar 2.º');
    expect(textoCortoEnVuelta('v2_en_curso', 1)).toBe('Contando 2.º');
    expect(textoCortoEnVuelta('v1_en_curso', 1)).toBe('Contando');
  });

  it('el anaquel sabe en qué vuelta lo tiene la persona', () => {
    const as = anaquelesDelMapa(mapa, [fila('a', 1, 'done'), fila('a', 2, 'taken')]);
    expect(as.find((x) => x.id === 'a')?.vuelta).toBe(2);
    expect(as.find((x) => x.id === 'b')?.vuelta).toBeNull();
  });

  it('la frase lo dice primero: «Quedan N anaqueles del 1.er conteo»', () => {
    const base = { lectura: 'ok' as const, status: 'counting', pass: 2, dobleCiego: true, termino: false, actaFirmada: false, porResolver: 0, cerradas: 3, de: 56 };
    expect(faseDelSupervisor({ ...base, abiertosAnterior: 9 }).frase).toBe('Quedan 9 anaqueles del 1.er conteo · 2.º conteo: 3 de 56 anaqueles cerrados.');
    expect(faseDelSupervisor({ ...base, abiertosAnterior: 0 }).frase).toBe('2.º conteo: 3 de 56 anaqueles cerrados.');
  });
});
