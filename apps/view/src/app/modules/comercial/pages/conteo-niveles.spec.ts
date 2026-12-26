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

/**
 * ⛔ `[ICR.13+13.O5]` (D4) **Un nivel es vacío sólo si alguien lo confirma.**
 *
 * Aquí vivía la prueba que FIJABA el defecto («regla del PM, 2-dic: escaneado y sin captura → vacío solo»): escanear
 * la etiqueta de un nivel, distraerse y tocar «Terminé» lo dejaba declarado vacío sin que nadie lo dijera. Se
 * invierte: todo nivel sin captura se pregunta; «Todos están vacíos» marca y NO cierra; cierra el botón que nombra
 * los niveles.
 */
describe('[ICR.13+13.O5] (D4) un nivel es vacío sólo si alguien lo confirma', async () => {
  const m = await import('./conteo-niveles');
  const sin = nivelesSinVisitar(tiraDeNiveles(rack, [], 'F', null)); // b1 y b2; b3 ya está declarado vacío

  it('⛔ escanear o tocar la etiqueta ya no declara nada: la regla que lo hacía no existe, y el nivel donde estás parado se pregunta igual', () => {
    expect((m as Record<string, unknown>)['repartirSinVisitar']).toBeUndefined();
    // «b2» es el nivel actual (su etiqueta se escaneó) y no tiene captura: sigue pendiente, se pregunta.
    expect(nivelesSinVisitar(tiraDeNiveles(rack, [], 'F', 'b2')).map((n) => n.bin_id)).toEqual(['b1', 'b2']);
  });

  it('«Todos están vacíos» MARCA cada nivel preguntado; no devuelve ninguna decisión de cierre', () => {
    const marcadas = m.marcarTodosVacios(sin);
    expect(marcadas).toEqual({ b1: 'vacio', b2: 'vacio' });
    expect(m.todosMarcadosVacios(sin, marcadas)).toBe(true);
    // Y con eso sale el botón que confirma, nombrando los niveles.
    expect(m.textoConfirmarVacios(sin)).toBe('Confirmar vacíos: niveles 1 y 2');
  });

  it('⛔ después de «Todos están vacíos», volver a tocar «Vacío» en un nivel NO cierra (sería cerrar por la puerta de atrás)', () => {
    const marcadas = m.marcarTodosVacios(sin);
    const r = m.responderUnNivel(sin, marcadas, 'b1', 'vacio');
    expect(r.decision).toBeNull();
    expect(r.respuestas).toEqual(marcadas);
  });

  it('CONTROL: contestar «Vacío» nivel por nivel sí cierra al contestar el último (cada nivel tuvo su toque)', () => {
    const uno = m.responderUnNivel(sin, {}, 'b1', 'vacio');
    expect(uno.decision).toBeNull();
    expect(m.todosMarcadosVacios(sin, uno.respuestas)).toBe(false);
    const dos = m.responderUnNivel(sin, uno.respuestas, 'b2', 'vacio');
    expect(dos.decision).toEqual({ cerrar: true, niveles_vacios: ['b1', 'b2'] });
  });

  it('«Me falta contarlo» manda de vuelta a ese nivel, también después de marcar todos', () => {
    expect(m.responderUnNivel(sin, m.marcarTodosVacios(sin), 'b2', 'falta').decision).toEqual({ cerrar: false, volver_a: 'b2' });
    expect(m.responderUnNivel(sin, {}, 'b1', 'falta').decision).toEqual({ cerrar: false, volver_a: 'b1' });
  });

  it('sin niveles preguntados no hay nada «todo marcado» (no sale un botón de confirmar vacío de nada)', () => {
    expect(m.todosMarcadosVacios([], {})).toBe(false);
    expect(m.todosMarcadosVacios(sin, { b1: 'vacio' })).toBe(false);
    expect(m.todosMarcadosVacios(sin, { b1: 'vacio', b2: 'falta' })).toBe(false);
  });

  it('el botón de confirmar NOMBRA los niveles: uno, dos, varios, y el código si el nivel no tiene número', () => {
    const n = (nivel: number | null, code = 'TC06' + nivel) => ({ nivel, code });
    expect(m.textoConfirmarVacios([n(4)])).toBe('Confirmar vacío: nivel 4');
    expect(m.textoConfirmarVacios([n(3), n(4)])).toBe('Confirmar vacíos: niveles 3 y 4');
    expect(m.textoConfirmarVacios([n(3), n(4), n(5)])).toBe('Confirmar vacíos: niveles 3, 4 y 5');
    expect(m.textoConfirmarVacios([n(null, 'TC069')])).toBe('Confirmar vacío: nivel TC069');
  });
});

/**
 * ⛔ `[ICR.13+13.O5]` (D5) **El anaquel no se cierra con capturas por subir**, y un número que no se pudo leer no es
 * cero. Lo que se le dice a quien tocó «Terminé»; `null` = nada falta, se puede cerrar.
 */
describe('[ICR.13+13.O5] (D5) lo que se dice al tocar «Terminé» con capturas por subir', async () => {
  const { avisoPorSubir } = await import('./conteo-niveles');
  it('con cero por subir no hay aviso: se cierra', () => {
    expect(avisoPorSubir(0)).toBeNull();
  });
  it('con capturas por subir dice CUÁNTAS y qué hacer', () => {
    expect(avisoPorSubir(1)).toBe('Falta 1 captura por subir. Toca «Terminé» cuando suba.');
    expect(avisoPorSubir(3)).toBe('Faltan 3 capturas por subir. Toca «Terminé» cuando suban.');
  });
  it('⛔ si no se pudo contar, NO se toma como cero: se dice y no se cierra', () => {
    for (const raro of [null, undefined, Number.NaN, -1, 1.5]) {
      expect(avisoPorSubir(raro as number | null | undefined), String(raro)).toBe('No se pudo revisar si todo subió. Toca «Terminé» otra vez.');
    }
  });
});

describe('[ICR.13+13.O5] (revisión a ciegas) el aviso nombra el botón que se tocó, y un nivel con una captura sin entrar no se pregunta «¿vacío?»', async () => {
  const { avisoPorSubir, nivelesConCapturaSinEntrar, avisoCapturaSinEntrar } = await import('./conteo-niveles');
  it('(H10) «Sí, está vacío» pasa por la misma compuerta, y el aviso nombra ESE botón', () => {
    expect(avisoPorSubir(1, 'Sí, está vacío')).toBe('Falta 1 captura por subir. Toca «Sí, está vacío» cuando suba.');
    expect(avisoPorSubir(2, 'Sí, está vacío')).toBe('Faltan 2 capturas por subir. Toca «Sí, está vacío» cuando suban.');
    expect(avisoPorSubir(null, 'Sí, está vacío')).toBe('No se pudo revisar si todo subió. Toca «Sí, está vacío» otra vez.');
    expect(avisoPorSubir(0, 'Sí, está vacío')).toBeNull();
  });
  const niveles = [{ bin_id: 'n2', nivel: 2, code: 'TC062' }, { bin_id: 'n3', nivel: 3, code: 'TC063' }, { bin_id: 'n4', nivel: null, code: 'TC06X' }];
  const rack = { aisle_id: 'a6', pass: 1 };
  it('⛔ (H1) el nivel con una captura de ESTE anaquel y ESTA vuelta que no ha entrado se aparta de los que se iban a preguntar', () => {
    const sinEntrar = [{ bin_id: 'n3', aisle_id: 'a6', capture_pass: 1 }];
    expect(nivelesConCapturaSinEntrar(niveles, sinEntrar, rack).map((n) => n.bin_id)).toEqual(['n3']);
    // Varias capturas en el mismo nivel no lo repiten, y el orden es el de la pregunta.
    const varias = [{ bin_id: 'n4', aisle_id: 'a6', capture_pass: 1 }, { bin_id: 'n2', aisle_id: 'a6', capture_pass: 1 }, { bin_id: 'n2', aisle_id: 'a6', capture_pass: 1 }];
    expect(nivelesConCapturaSinEntrar(niveles, varias, rack).map((n) => n.bin_id)).toEqual(['n2', 'n4']);
  });
  it('CONTROL: otra vuelta, otro anaquel, sin nivel, o un nivel que no se preguntó, no apartan nada', () => {
    const sinEntrar = [
      { bin_id: 'n3', aisle_id: 'a6', capture_pass: 2 },
      { bin_id: 'n3', aisle_id: 'a7', capture_pass: 1 },
      { bin_id: 'n2', aisle_id: null, capture_pass: 1 },
      { bin_id: null, aisle_id: 'a6', capture_pass: 1 },
      { bin_id: 'n9', aisle_id: 'a6', capture_pass: 1 },
    ];
    expect(nivelesConCapturaSinEntrar(niveles, sinEntrar, rack)).toEqual([]);
    expect(nivelesConCapturaSinEntrar(niveles, [], rack)).toEqual([]);
  });
  it('lo que se dice en lugar de preguntar: nombra el nivel (o su código, si no tiene número) y qué hacer', () => {
    expect(avisoCapturaSinEntrar([])).toBeNull();
    // (segunda revisión) Dice DÓNDE se resuelve (el chip «Falta que hagas algo») y a quién avisar: «los avisos de
    // arriba» están plegados bajo ese chip, y un «sin nombre» sólo lo destraba el supervisor.
    expect(avisoCapturaSinEntrar([niveles[1]])).toBe('El nivel 3 tiene una captura que no ha entrado al folio. Si no sube sola, resuélvela en «Falta que hagas algo» o avisa a tu supervisor. Luego toca «Terminé».');
    expect(avisoCapturaSinEntrar(niveles.slice(0, 2))).toBe('Los niveles 2 y 3 tienen capturas que no han entrado al folio. Si no suben solas, resuélvelas en «Falta que hagas algo» o avisa a tu supervisor. Luego toca «Terminé».');
    expect(avisoCapturaSinEntrar(niveles)).toBe('Los niveles 2, 3 y TC06X tienen capturas que no han entrado al folio. Si no suben solas, resuélvelas en «Falta que hagas algo» o avisa a tu supervisor. Luego toca «Terminé».');
  });
});

describe('[ICR.13+13.O5] (segunda revisión a ciegas) un anaquel con una captura que no ha entrado no se declara vacío, y lo que no se leyó no es cero', async () => {
  const { capturasSinEntrarDelAnaquel, avisoAnaquelConCapturaSinEntrar, avisoColaSinLeer, esRackNoTomado } = await import('./conteo-niveles');
  const rack = { aisle_id: 'a6', pass: 1 };
  it('⛔ (H-F) cuenta las capturas de ESTE anaquel y ESTA vuelta que el teléfono tiene y el servidor no, con nivel o sin él', () => {
    const sinEntrar = [
      { bin_id: 'n3', aisle_id: 'a6', capture_pass: 1 },
      { bin_id: null, aisle_id: 'a6', capture_pass: 1 },
      { bin_id: 'n3', aisle_id: 'a6', capture_pass: 2 },
      { bin_id: 'n3', aisle_id: 'a7', capture_pass: 1 },
      { bin_id: 'n1', aisle_id: null, capture_pass: 1 },
    ];
    expect(capturasSinEntrarDelAnaquel(sinEntrar, rack)).toBe(2);
    expect(capturasSinEntrarDelAnaquel([], rack)).toBe(0);
    // El montón «sin anaquel» es su propio anaquel.
    expect(capturasSinEntrarDelAnaquel(sinEntrar, { aisle_id: null, pass: 1 })).toBe(1);
  });
  it('(H-F) lo que se dice en lugar de cerrar como vacío; cero = nada que decir', () => {
    expect(avisoAnaquelConCapturaSinEntrar(0)).toBeNull();
    expect(avisoAnaquelConCapturaSinEntrar(1)).toBe('Este anaquel no está vacío: tiene una captura que no ha entrado al folio. Si no sube sola, resuélvela en «Falta que hagas algo» o avisa a tu supervisor.');
    expect(avisoAnaquelConCapturaSinEntrar(3)).toBe('Este anaquel no está vacío: tiene 3 capturas que no han entrado al folio. Si no suben solas, resuélvelas en «Falta que hagas algo» o avisa a tu supervisor.');
  });
  it('(H-F) si la cola no se pudo leer se dice, con el botón que se tocó', () => {
    expect(avisoColaSinLeer()).toBe('No se pudo revisar lo que este teléfono tiene sin subir. Toca «Terminé» otra vez.');
    expect(avisoColaSinLeer('Sí, está vacío')).toBe('No se pudo revisar lo que este teléfono tiene sin subir. Toca «Sí, está vacío» otra vez.');
  });
  it('(H-H) reconoce el rechazo «ese anaquel ya no lo tienes tú», y sólo ése', () => {
    expect(esRackNoTomado({ status: 409, error: { statusCode: 409, message: 'No tienes ese rack tomado. Toca «Dame el siguiente».' } })).toBe(true);
    expect(esRackNoTomado({ status: 409, error: { code: 'NIVELES_SIN_DECLARAR', message: 'Faltan niveles por contar o declarar vacíos.' } })).toBe(false);
    expect(esRackNoTomado({ status: 500, error: { message: 'No tienes ese rack tomado.' } })).toBe(false);
    expect(esRackNoTomado({ name: 'TimeoutError' })).toBe(false);
    expect(esRackNoTomado(null)).toBe(false);
  });
});

describe('[ICR.Z1.3] contrato §3: la tarjeta «Anotado» y las unidades en palabras', async () => {
  const { lineasDeAnotado, palabraDeUnidad } = await import('./conteo-niveles');
  const base = { scan_uuid: 's', nombre: 'Ferrero Rocher 24P', cantidad: 3, unidad: 'CJA', piezas: 72, unidadBase: 'PZA', sinEquivalencia: false, anaquel: 'TC06', nivel: 'nivel 2', llevas: 5, sumo: true, sinSenal: false };
  it('cajas con su equivalente, dónde y lo que lleva', () => {
    expect(lineasDeAnotado(base)).toEqual({ titulo: 'Anotado: Ferrero Rocher 24P', cuanto: 'Sumaste 3 cajas (= 72 piezas) en TC06 · nivel 2', llevas: 'Llevas aquí: 5 cajas', senal: null });
  });
  it('piezas, caja sin factor y sin señal', () => {
    expect(lineasDeAnotado({ ...base, unidad: 'PZA', cantidad: 12, piezas: null, sumo: false }).cuanto).toBe('12 piezas en TC06 · nivel 2');
    expect(lineasDeAnotado({ ...base, piezas: null, sinEquivalencia: true, sumo: false }).cuanto).toBe('3 cajas (falta saber cuánto trae: avisa al supervisor) en TC06 · nivel 2');
    // ⛔ [ICR.Z1.23] Sin unidad conocida NO se inventa «piezas»: el número va solo (decía «2 piezas» de algo en paquetes).
    expect(lineasDeAnotado({ ...base, unidad: null, cantidad: 2, piezas: null, sumo: false }).cuanto).toBe('2 en TC06 · nivel 2');
    expect(lineasDeAnotado({ ...base, sinSenal: true }).senal).toBe('Se sube cuando vuelva la señal');
  });
  // [ICR.FL.C5] Edgar, 2026-12-24: palabras completas (reemplaza su «podemos abreviar a pza, cja, paq» del 2-dic).
  it('abreviada, sin plural, y sin unidad → vacío (nunca «pieza» inventada)', () => {
    expect([palabraDeUnidad('CJA', 1), palabraDeUnidad('CJA', 3), palabraDeUnidad('PAQ', 2), palabraDeUnidad('KGS', 2), palabraDeUnidad(null, 1)]).toEqual(['caja', 'cajas', 'paquetes', 'kilos', '']);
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
      { unit: 'PZA', etiqueta: 'Pieza', completa: 'Pieza' }, { unit: 'PAQ', etiqueta: 'Paquete', completa: 'Paquete de 6 piezas' }, { unit: 'CJA', etiqueta: 'Caja', completa: 'Caja de 24 piezas' },
    ], hayMas: true });
    // Con dos, cabe la completa.
    expect(botonesDeUnidad(us.slice(0, 2)).botones.map((b) => b.etiqueta)).toEqual(['Pieza', 'Caja de 24 piezas']);
  });
  it('las más usadas con este producto mandan; sin factor lo dice', () => {
    const r = botonesDeUnidad(us, ['DIS', 'DIS', 'CJA']);
    expect(r.botones.map((b) => b.completa)).toEqual(['Exhibidor (no sé cuánto trae)', 'Caja de 24 piezas', 'Pieza']);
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
