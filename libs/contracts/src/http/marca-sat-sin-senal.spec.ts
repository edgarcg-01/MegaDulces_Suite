import {
  ETIQUETA_SAT_SIN_DATO,
  TEXTO_SAT_SIN_DATO,
  lecturaDice,
  marcaSatDelPapel,
  marcaSatSegunLectura,
  rolDeLectura,
  satSinDatoDelPapel,
  type LecturaDice,
  type MarcaSat,
  type SatSinDato,
} from './receipt-expediente.contract';

/**
 * `[RE.101.1]` «No está en el SAT» sólo cuando el papel muestra que es factura.
 *
 * El valor esperado sale del testigo, no del código: el motor real corrido contra prod el 2026-12-13 marcó «No está en
 * el SAT» a 201 papeles, y la revisión uno por uno encontró que sólo 12 traían señal de factura (folio fiscal leído o
 * factura reconocida por el lector). Los otros 189 eran notas de productores chicos, sólo nuestra orden de entrada o
 * papeles ilegibles: la marca afirmaba una factura que nadie vio.
 */
const sinCfdi = { cfdi: false, liga: null, ambiguos: 0, enEspera: false } as const;

describe('[RE.101.1] lecturaDice — lo que la lectura muestra, sin valor inicial', () => {
  it('folio fiscal leído o factura reconocida: «factura»', () => {
    expect(lecturaDice([], 'A1B2C3D4-0000-0000-0000-000000000000')).toBe('factura');
    expect(lecturaDice(['factura'])).toBe('factura');
    expect(lecturaDice(['remision', 'factura'])).toBe('factura');
  });

  it('remisión, vale o ticket: lo que reconoció', () => {
    expect(lecturaDice(['remision'])).toBe('remision');
    expect(lecturaDice(['vale'])).toBe('remision');
    expect(lecturaDice(['ticket'])).toBe('ticket');
  });

  it('nada reconocido, o sólo «otro» o nuestra hoja: «nada»', () => {
    expect(lecturaDice(null)).toBe('nada');
    expect(lecturaDice([])).toBe('nada');
    expect(lecturaDice(['otro'])).toBe('nada');
    expect(lecturaDice(['aplica_orden_entrada', 'orden_recepcion'])).toBe('nada');
    expect(lecturaDice([], '   ')).toBe('nada');
  });

  it('D5 no cambia: el tipo inicial sigue naciendo en factura cuando la lectura no dice nada', () => {
    expect(rolDeLectura([])).toBe('factura');
    expect(rolDeLectura(['otro'])).toBe('factura');
    expect(rolDeLectura(['ticket'])).toBe('ticket');
  });
});

describe('[RE.101.1] marcaSatDelPapel — sin señal de factura no se afirma «No está»', () => {
  it('NEGATIVA: sin CFDI y la lectura no dice nada → sin marca, nunca «No está en el SAT»', () => {
    expect(marcaSatDelPapel({ ...sinCfdi, esFactura: true, lecturaDice: 'nada' })).toBeNull();
  });

  it('NEGATIVA: tampoco «Esperando su CFDI» si la lectura no dice nada', () => {
    expect(marcaSatDelPapel({ ...sinCfdi, enEspera: true, esFactura: true, lecturaDice: 'nada' })).toBeNull();
  });

  it('con señal de factura sigue diciendo «No está» y «Esperando»', () => {
    expect(marcaSatDelPapel({ ...sinCfdi, esFactura: true, lecturaDice: 'factura' })).toBe('no_esta');
    expect(marcaSatDelPapel({ ...sinCfdi, enEspera: true, esFactura: true, lecturaDice: 'factura' })).toBe('no_llega');
  });

  it('si su CFDI aparece, se dice aunque la lectura no diga nada', () => {
    const liga = { metodo: 'uuid' as const, exacta: true, candidatos: 1 };
    expect(marcaSatDelPapel({ cfdi: true, liga, ambiguos: 0, enEspera: false, esFactura: true, lecturaDice: 'nada' })).toBe('ligada');
    expect(marcaSatDelPapel({ cfdi: false, liga: null, ambiguos: 2, enEspera: false, esFactura: true, lecturaDice: 'nada' })).toBe('por_confirmar');
  });

  it('la tarjeta y la fila usan la misma regla', () => {
    const casos: Array<[MarcaSat | null, LecturaDice, MarcaSat | null]> = [
      ['no_esta', 'nada', null],
      ['no_llega', 'nada', null],
      ['no_esta', 'remision', null],
      ['no_esta', 'factura', 'no_esta'],
      ['ligada', 'nada', 'ligada'],
      ['por_confirmar', 'ticket', 'por_confirmar'],
      [null, 'nada', null],
    ];
    for (const [m, dice, esperado] of casos) expect(marcaSatSegunLectura(m, dice)).toBe(esperado);
  });
});

describe('[RE.101.1] satSinDatoDelPapel — se dice por qué no lleva marca', () => {
  const base = { esFactura: true, dice: 'nada' as const, sat: null };

  it('no se pudo leer manda aunque el lector haya reconocido algo, y cuenta cuando no hubo lector', () => {
    expect(satSinDatoDelPapel({ ...base, tipos: [], ocrStatus: 'ilegible' })).toBe('ilegible');
    expect(satSinDatoDelPapel({ ...base, tipos: ['otro'], ocrStatus: 'ilegible' })).toBe('ilegible');
    expect(satSinDatoDelPapel({ ...base, tipos: [], ocrStatus: 'sin_key' })).toBe('ilegible');
    // Sin estado es una lectura vieja: no se afirma que no se pudo leer.
    expect(satSinDatoDelPapel({ ...base, tipos: [], ocrStatus: null })).toBe('sin_folio_fiscal');
  });

  it('sólo nuestra orden de entrada o de recepción: falta el papel del proveedor', () => {
    expect(satSinDatoDelPapel({ ...base, tipos: ['aplica_orden_entrada'], ocrStatus: 'ok' })).toBe('solo_nuestra_hoja');
    expect(satSinDatoDelPapel({ ...base, tipos: ['aplica_orden_entrada', 'orden_recepcion'], ocrStatus: 'ok' })).toBe('solo_nuestra_hoja');
  });

  it('se leyó algo, pero ni folio fiscal ni factura', () => {
    expect(satSinDatoDelPapel({ ...base, tipos: ['otro'], ocrStatus: 'ok' })).toBe('sin_folio_fiscal');
    expect(satSinDatoDelPapel({ ...base, tipos: ['aplica_orden_entrada', 'otro'], ocrStatus: 'ok' })).toBe('sin_folio_fiscal');
    expect(satSinDatoDelPapel({ ...base, tipos: [], ocrStatus: 'ok' })).toBe('sin_folio_fiscal');
  });

  it('NEGATIVA: no inventa un porqué donde sí hay marca, señal o no es factura', () => {
    expect(satSinDatoDelPapel({ ...base, sat: 'ligada', tipos: [] })).toBeNull();
    expect(satSinDatoDelPapel({ ...base, dice: 'remision', tipos: ['remision'] })).toBeNull();
    expect(satSinDatoDelPapel({ ...base, esFactura: false, tipos: [] })).toBeNull();
  });

  it('cada porqué tiene su texto en la tarjeta y su etiqueta corta en el renglón', () => {
    for (const k of ['ilegible', 'solo_nuestra_hoja', 'sin_folio_fiscal'] as SatSinDato[]) {
      expect(TEXTO_SAT_SIN_DATO[k].length).toBeGreaterThan(0);
      // Corta: «SAT: sin dato · » + la etiqueta cabe en dos renglones de la celda «Factura» del Fold 7 (9rem).
      expect(ETIQUETA_SAT_SIN_DATO[k].length).toBeLessThanOrEqual(24);
    }
  });
});

describe('[RE.101.1] testigo — los 201 papeles «No está en el SAT» del 2026-12-13', () => {
  /** [tipos que reconoció el lector, ¿leyó folio fiscal?, ocr_status, cuántos papeles] — del motor contra prod. */
  const TESTIGO: Array<[string[], boolean, string, number]> = [
    [['otro'], false, 'ok', 77],
    [[], false, 'ilegible', 51],
    [[], false, 'ok', 25],
    [['aplica_orden_entrada'], false, 'ok', 19],
    [['factura'], false, 'ok', 6],
    [['aplica_orden_entrada', 'aplica_orden_entrada'], false, 'ok', 6],
    [['orden_recepcion'], false, 'ok', 4],
    [['otro'], false, 'ilegible', 3],
    [['otro', 'otro'], false, 'ok', 2],
    [['remision', 'orden_recepcion', 'factura'], false, 'ok', 1],
    [['remision', 'factura'], false, 'ok', 1],
    [['otro', 'orden_recepcion'], false, 'ilegible', 1],
    [['factura', 'otro'], true, 'ok', 1],
    [['aplica_orden_entrada', 'otro'], false, 'ok', 1],
    [['factura', 'aplica_orden_entrada'], false, 'ok', 1],
    [['factura'], true, 'ok', 1],
    [['factura', 'vale'], false, 'ok', 1],
  ];
  const UUID = 'A1B2C3D4-0000-0000-0000-000000000000';

  it('son 201 papeles', () => {
    expect(TESTIGO.reduce((s, x) => s + x[3], 0)).toBe(201);
  });

  it('sólo 12 conservan «No está en el SAT»; los otros 189 quedan «SAT: sin dato» con su porqué', () => {
    const cuenta = new Map<string, number>();
    for (const [tipos, uuid, ocr, n] of TESTIGO) {
      const dice = lecturaDice(tipos, uuid ? UUID : null);
      const sat = marcaSatDelPapel({ ...sinCfdi, esFactura: true, lecturaDice: dice });
      const k = sat ?? satSinDatoDelPapel({ esFactura: true, dice, sat, tipos, ocrStatus: ocr }) ?? 'sin_porque';
      cuenta.set(k, (cuenta.get(k) ?? 0) + n);
    }
    expect(cuenta.get('no_esta')).toBe(12);
    expect(cuenta.get('ilegible')).toBe(55);
    expect(cuenta.get('solo_nuestra_hoja')).toBe(29);
    expect(cuenta.get('sin_folio_fiscal')).toBe(105);
    expect(cuenta.has('sin_porque')).toBe(false);
  });
});
