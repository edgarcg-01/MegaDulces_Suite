/**
 * `[ICR.Z1.3]` Las reglas de la pantalla del contador que dependen del NIVEL del anaquel.
 * Edgar, 2026-12-02: «primero se lee la etiqueta del rack con nivel, cuenta, termina y lee la
 * etiqueta del nivel 2…». ⛔ La etiqueta de un nivel nunca es un producto.
 */
import {
  decisionDeCierre, instruccionDelContador, leerEtiqueta, nivelInicial, nivelesSinVisitar, nombreDeVuelta,
  pareceEscaneoEnCantidad, rotuloDelNivel, tiraDeNiveles, type NivelDeLaCola,
} from './conteo-niveles';

const niveles: NivelDeLaCola[] = [
  { bin_id: 'b1', code: 'TC061', nivel: 1, estado: 'pendiente' },
  { bin_id: 'b2', code: 'TC062', nivel: 2, estado: 'pendiente' },
  { bin_id: 'b3', code: 'TC063', nivel: 3, estado: 'vacio' },
];
const rack = { aisle_id: 'R', code: 'TC06', pass: 1, niveles };

describe('[ICR.Z1.3] escanear la etiqueta de un nivel cambia de nivel y NUNCA es producto', () => {
  it('TC062 es el nivel 2; TC06 es el anaquel; TC069 es una etiqueta de este anaquel sin nivel en el mapa', () => {
    expect(leerEtiqueta('TC062', rack)).toEqual({ tipo: 'nivel', nivel: niveles[1] });
    expect(leerEtiqueta(' tc-06 2 ', rack)).toEqual({ tipo: 'nivel', nivel: niveles[1] });
    expect(leerEtiqueta('TC06', rack)).toEqual({ tipo: 'anaquel' });
    expect(leerEtiqueta('TC069', rack)).toEqual({ tipo: 'nivel_desconocido', codigo: 'TC069' });
  });
  it('⛔ CONTROL: un código de producto, otro anaquel o sin anaquel → null (se busca como producto)', () => {
    expect(leerEtiqueta('7501234567890', rack)).toBeNull();
    expect(leerEtiqueta('TC071', rack)).toBeNull();
    expect(leerEtiqueta('TB062', rack)).toBeNull();
    expect(leerEtiqueta('TC062', null)).toBeNull();
  });
});

describe('[ICR.Z1.3] la tira de niveles', () => {
  const cap = (bin: string | null, extra: Partial<{ deshecha: boolean; aisle_id: string; capture_pass: number; count_id: string }> = {}) =>
    ({ count_id: 'F', aisle_id: 'R', capture_pass: 1, bin_id: bin, deshecha: false, ...extra });
  it('una captura propia viva en un nivel lo vuelve contado; deshecha, otro anaquel, otra vuelta u otro folio no', () => {
    const t = tiraDeNiveles(rack, [cap('b1'), cap('b2', { deshecha: true }), cap('b2', { aisle_id: 'X' }), cap('b2', { capture_pass: 2 }), cap('b2', { count_id: 'G' })], 'F', 'b2');
    expect(t.map((n) => [n.code, n.estado, n.actual])).toEqual([['TC061', 'contado', false], ['TC062', 'pendiente', true], ['TC063', 'vacio', false]]);
    expect(nivelesSinVisitar(t).map((n) => n.code)).toEqual(['TC062']);
  });
  it('sin niveles en el mapa no hay tira, ni nivel inventado', () => {
    expect(tiraDeNiveles({ ...rack, niveles: [] }, [], 'F', null)).toEqual([]);
    expect(rotuloDelNivel([], null)).toBeNull();
  });
  it('«nivel 2 de 3» y el nivel inicial es el primer pendiente', () => {
    expect(rotuloDelNivel(niveles, 'b2')).toBe('nivel 2 de 3');
    expect(nivelInicial([{ ...niveles[0], estado: 'contado' }, niveles[1]])?.bin_id).toBe('b2');
  });
});

describe('[ICR.Z1.3] la ventana de «Terminé»', () => {
  const p = [{ bin_id: 'b2' }, { bin_id: 'b4' }];
  it('con todos «Vacío» cierra mandando esos niveles; uno «Me falta» regresa a él; a medias espera', () => {
    expect(decisionDeCierre(p, { b2: 'vacio' })).toBeNull();
    expect(decisionDeCierre(p, { b2: 'vacio', b4: 'vacio' })).toEqual({ cerrar: true, niveles_vacios: ['b2', 'b4'] });
    expect(decisionDeCierre(p, { b2: 'vacio', b4: 'falta' })).toEqual({ cerrar: false, volver_a: 'b4' });
  });
});

describe('criterios de Edgar: qué hacer ahora, vocabulario y el Enter del lector', () => {
  const base = { anaquel: 'TC06', porConfirmar: false, tira: tiraDeNiveles(rack, [], 'F', null), nivelActual: null, productoEnPantalla: null, preguntandoNiveles: false };
  it('cada estado dice qué hacer en una línea', () => {
    expect(instruccionDelContador({ ...base, porConfirmar: true })).toBe('Ve al anaquel TC06 y escanea la etiqueta de su nivel 1');
    expect(instruccionDelContador(base)).toBe('Escanea la etiqueta del nivel 1 de TC06');
    const t2 = tiraDeNiveles(rack, [], 'F', 'b2');
    expect(instruccionDelContador({ ...base, tira: t2, nivelActual: 'b2' })).toBe('Escanea un producto del nivel 2');
    const t1 = tiraDeNiveles(rack, [{ count_id: 'F', aisle_id: 'R', capture_pass: 1, bin_id: 'b1', deshecha: false }], 'F', 'b1');
    expect(instruccionDelContador({ ...base, tira: t1, nivelActual: 'b1' })).toBe('¿Terminaste el nivel 1? Escanea la etiqueta del nivel 2');
    expect(instruccionDelContador({ ...base, productoEnPantalla: 'ESCOBA' })).toBe('Escribe cuántas hay y toca Anotar');
    expect(instruccionDelContador({ ...base, anaquel: null })).toBe('Escanea un producto');
  });
  it('primer / segundo conteo, nunca «vuelta» ni «fase»', () => {
    expect([nombreDeVuelta(1), nombreDeVuelta(2), nombreDeVuelta(3)]).toEqual(['primer conteo', 'segundo conteo', 'reconteo']);
  });
  it('⛔ un código tecleado por el lector en la cantidad no se confirma; una persona sí', () => {
    const lector = [0, 8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 88, 96];
    expect(pareceEscaneoEnCantidad(lector, null)).toBe(true);
    expect(pareceEscaneoEnCantidad([0, 180, 400], 12)).toBe(false);
    expect(pareceEscaneoEnCantidad([0, 150, 300, 450, 600, 750], 123456)).toBe(false);
    expect(pareceEscaneoEnCantidad([], 75012345)).toBe(true);
    // El caso medido: 00203 (cinco dígitos del lector) y el mínimo de tres.
    expect(pareceEscaneoEnCantidad([0, 7, 14, 21, 28], 203)).toBe(true);
    expect(pareceEscaneoEnCantidad([0, 9, 18], 120)).toBe(true);
    expect(pareceEscaneoEnCantidad([0, 9], 12)).toBe(false);
  });
});

describe('[ICR.Z1.3] regla del PM: un nivel escaneado está visitado', () => {
  it('escaneado y sin captura → vacío solo; no escaneado → se pregunta', async () => {
    const { repartirSinVisitar } = await import('./conteo-niveles');
    const t = tiraDeNiveles(rack, [], 'F', null);
    const sin = nivelesSinVisitar(t);
    expect(repartirSinVisitar(sin, new Set(['b2']))).toEqual({ preguntar: [sin[0]], vaciosSolos: ['b2'] });
    expect(repartirSinVisitar(sin, new Set())).toEqual({ preguntar: sin, vaciosSolos: [] });
  });
});

describe('[ICR.Z1.3] contrato §3: la tarjeta «Anotado» y las unidades en palabras', async () => {
  const { lineasDeAnotado, palabraDeUnidad } = await import('./conteo-niveles');
  const base = { scan_uuid: 's', nombre: 'Ferrero Rocher 24P', cantidad: 3, unidad: 'CJA', piezas: 72, unidadBase: 'PZA', sinEquivalencia: false, anaquel: 'TC06', nivel: 'nivel 2', llevas: 5, sumo: true, sinSenal: false };
  it('cajas con su equivalente, dónde y lo que lleva', () => {
    expect(lineasDeAnotado(base)).toEqual({ titulo: 'Anotado: Ferrero Rocher 24P', cuanto: 'Sumaste 3 cja (= 72 pza) en TC06 · nivel 2', llevas: 'Llevas aquí: 5 cja', senal: null });
  });
  it('piezas, caja sin factor y sin señal', () => {
    expect(lineasDeAnotado({ ...base, unidad: 'PZA', cantidad: 12, piezas: null, sumo: false }).cuanto).toBe('12 pza en TC06 · nivel 2');
    expect(lineasDeAnotado({ ...base, piezas: null, sinEquivalencia: true, sumo: false }).cuanto).toBe('3 cja (falta saber cuánto trae: avisa al supervisor) en TC06 · nivel 2');
    // ⛔ [ICR.Z1.23] Sin unidad conocida NO se inventa «piezas»: el número va solo (decía «2 piezas» de algo en paquetes).
    expect(lineasDeAnotado({ ...base, unidad: null, cantidad: 2, piezas: null, sumo: false }).cuanto).toBe('2 en TC06 · nivel 2');
    expect(lineasDeAnotado({ ...base, sinSenal: true }).senal).toBe('Se sube cuando vuelva la señal');
  });
  // [ICR.Z1.23] Edgar, 2-dic: «podemos abreviar a pza, cja, paq» (reemplaza «nunca la sigla sola»).
  it('abreviada, sin plural, y sin unidad → vacío (nunca «pieza» inventada)', () => {
    expect([palabraDeUnidad('CJA', 1), palabraDeUnidad('CJA', 3), palabraDeUnidad('PAQ', 2), palabraDeUnidad('KGS', 2), palabraDeUnidad(null, 1)]).toEqual(['cja', 'cja', 'paq', 'kg', '']);
  });
});

describe('[ICR.Z1.3] contrato §2 fila 5: la unidad como botones', async () => {
  const { botonesDeUnidad } = await import('./conteo-niveles');
  const us = [
    { unit: 'CJA', factor: 24 }, { unit: 'PZA', factor: 1, es_nativa: true }, { unit: 'PAQ', factor: 6 }, { unit: 'DIS', factor: null },
  ];
  it('sin uso: la nativa primero, luego de menor a mayor; más de 3 → «Otra»', () => {
    // (auditoría visual, ronda 3) Con tres unidades se ve sólo la unidad; la completa va al lector de pantalla.
    expect(botonesDeUnidad(us)).toEqual({ botones: [
      { unit: 'PZA', etiqueta: 'Pza', completa: 'Pza' }, { unit: 'PAQ', etiqueta: 'Paq', completa: 'Paq de 6 pza' }, { unit: 'CJA', etiqueta: 'Cja', completa: 'Cja de 24 pza' },
    ], hayMas: true });
    // Con dos, cabe la completa.
    expect(botonesDeUnidad(us.slice(0, 2)).botones.map((b) => b.etiqueta)).toEqual(['Pza', 'Cja de 24 pza']);
  });
  it('las más usadas con este producto mandan; sin factor lo dice', () => {
    const r = botonesDeUnidad(us, ['DIS', 'DIS', 'CJA']);
    expect(r.botones.map((b) => b.completa)).toEqual(['Dsp (no sé cuánto trae)', 'Cja de 24 pza', 'Pza']);
  });
});

describe('(auditoría visual, ronda 3) la verificación del factor en una línea', async () => {
  const { preguntaDelFactor } = await import('./conteo-niveles');
  it('«¿La caja trae 24? Si no, toca otra unidad.» con su artículo', () => {
    expect(preguntaDelFactor('CJA', 24)).toBe('¿La caja trae 24? Si no, toca otra unidad.');
    expect(preguntaDelFactor('PAQ', 10)).toBe('¿El paquete trae 10? Si no, toca otra unidad.');
    expect(preguntaDelFactor('KG', 2.5)).toBe('¿El kilo trae 2.5? Si no, toca otra unidad.');
  });
});
