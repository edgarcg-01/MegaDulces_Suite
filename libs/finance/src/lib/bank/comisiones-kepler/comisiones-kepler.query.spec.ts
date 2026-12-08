import { candadosDelDia, esElMismoPago, solicitudQueSeContinua } from './comisiones-kepler.query';

/**
 * `[CB.62]` Los tres candados contra duplicados, con los casos que los motivaron (medidos en prod el 2026-11-10).
 * Lo que importa son los negativos: cada uno es una forma de escribir en Kepler un gasto que Finanzas ya capturó.
 */
const com = (o: { kepler_pago?: string | null; kepler_gasto?: string | null; kepler_gasto_propio?: boolean | null } = {}) =>
  ({ tipo: 'comision' as const, kepler_pago: null, kepler_gasto: null, kepler_gasto_propio: null, ...o });
const iva = (o: { kepler_pago?: string | null } = {}) => ({ tipo: 'iva' as const, kepler_pago: null, kepler_gasto: null, kepler_gasto_propio: null, ...o });
/** `[CB.62.36c]` Una captura de ese día, con su dueño: sin marca es de Finanzas; con marca `SUITE SG-`, nuestra. */
const deFinanzas = (etiqueta: string) => ({ etiqueta, propia: false });
const deLaSuite = (etiqueta: string) => ({ etiqueta, propia: true });

/**
 * ⛔⛔ `[CB.62.48]` **El motivo tiene que decir de QUIÉN es el documento que frena.**
 *
 * *Medido en prod el 2026-12-07, sobre los 13 días que la pantalla mostraba frenados: **5 lo estaban por un gasto
 * que escribió la propia Suite** (Canindo 01/12 y 23/11, Morelia Madero 01/12, 28/11 y 26/11) y el motivo decía
 * «Finanzas ya capturó». En Canindo, **ni uno solo** de los renglones 611-003 de esa quincena es de Finanzas.*
 *
 * ⭐ Y el daño no es cosmético: con ese texto a la vista, el diagnóstico de los 13 días se hizo mal —se repartieron
 * como «Finanzas lo dejó a medias» cuando 5 son **la Suite frenándose contra su propio documento**, que pide otra
 * cura. Un rótulo que miente no sólo informa mal: **dirige el trabajo al lugar equivocado**.
 */
describe('[CB.62.48] el candado 2 dice de quién es el documento', () => {
  it('⛔ el gasto que escribió la SUITE no se le atribuye a Finanzas', () => {
    const r = candadosDelDia([com({ kepler_gasto: 'gasto 0000395', kepler_gasto_propio: true }), iva()], []);
    expect(r?.estado).toBe('parcial');
    expect(r?.motivos.join(' ')).toMatch(/la Suite ya escribió 1 de 1 comisiones en Kepler \(gasto 0000395\)/);
    expect(r?.motivos.join(' '), 'le atribuyó a Finanzas un gasto nuestro').not.toMatch(/Finanzas ya capturó/);
  });

  it('el gasto de FINANZAS sí se nombra como suyo', () => {
    const r = candadosDelDia([com({ kepler_gasto: 'gasto 0000338', kepler_gasto_propio: false }), iva()], []);
    expect(r?.motivos.join(' ')).toMatch(/Finanzas ya capturó 1 de 1 comisiones en Kepler \(gasto 0000338\)/);
    expect(r?.motivos.join(' ')).not.toMatch(/la Suite ya escribió/);
  });

  it('⭐ un día con los dos los separa, y no suma peras con manzanas', () => {
    const r = candadosDelDia([
      com({ kepler_gasto: 'gasto 0000395', kepler_gasto_propio: true }), iva(),
      com({ kepler_gasto: 'gasto 0000338', kepler_gasto_propio: false }), iva(),
    ], []);
    expect(r?.motivos.join(' ')).toMatch(/Finanzas ya capturó 1 de 2 comisiones en Kepler \(gasto 0000338\)/);
    expect(r?.motivos.join(' ')).toMatch(/la Suite ya escribió 1 de 2 comisiones en Kepler \(gasto 0000395\)/);
  });

  it('⛔ sin dueño conocido NO se inventa uno: ni Finanzas ni la Suite', () => {
    const r = candadosDelDia([com({ kepler_gasto: 'gasto 0000321' }), iva()], []);
    const m = r?.motivos.join(' ') ?? '';
    expect(m).toMatch(/sin saber quién las escribió/);
    expect(m).not.toMatch(/Finanzas ya capturó/);
    expect(m).not.toMatch(/la Suite ya escribió/);
  });

  it('⛔ el candado NO cambia: frena igual, sea de quien sea', () => {
    for (const propio of [true, false, null]) {
      expect(candadosDelDia([com({ kepler_gasto: 'gasto 1', kepler_gasto_propio: propio }), iva()], [])?.estado).toBe('parcial');
    }
  });
});

describe('[CB.62] candadosDelDia', () => {
  it('un día sin nada de Finanzas pasa (null): se puede armar', () => {
    expect(candadosDelDia([com(), iva()], [])).toBeNull();
  });

  it('⛔ 1 · todos sus pagos ya capturados → ya_en_kepler', () => {
    expect(candadosDelDia([com({ kepler_pago: '0000232' }), iva({ kepler_pago: '0000233' })], [])?.estado).toBe('ya_en_kepler');
  });

  it('⛔ 2 · parte de los pagos capturados → parcial', () => {
    const r = candadosDelDia([com({ kepler_pago: '0000232' }), iva()], []);
    expect(r?.estado).toBe('parcial');
    expect(r?.motivos.join(' ')).toMatch(/1 de 2 pagos capturados/);
  });

  it('⛔ 2 · el gasto 0000321 de Morelia Abastos ya capturado SIN ningún pago → parcial, no se duplica', () => {
    const r = candadosDelDia([com({ kepler_gasto: 'gasto 0000321' }), iva(), com({ kepler_gasto: 'gasto 0000321' }), iva()], []);
    expect(r?.estado).toBe('parcial');
    expect(r?.motivos.join(' ')).toMatch(/2 de 2 comisiones .*gasto 0000321.*ningún pago capturado/);
  });

  it('⛔ 3 · Yurécuaro 4-nov: Finanzas tiene un gasto de ese día con otros importes → parcial', () => {
    const r = candadosDelDia([com(), iva()], [deFinanzas('gasto 0000084 ($17.32)')]);
    expect(r?.estado).toBe('parcial');
    expect(r?.motivos[0]).toMatch(/gasto 0000084.*otros importes/);
  });

  it('un día sin cargos no se da por capturado (no es «todos sus pagos»)', () => {
    expect(candadosDelDia([], [])).toBeNull();
  });
});

/**
 * `[CB.62.25]` La solicitud de Finanzas que se CONTINÚA. ⛔ Lo que importa acá son los **negativos**: cada uno
 * es una forma de escribirle un gasto a un documento que no lo estaba esperando. El positivo es uno solo y
 * sale del caso real de la 07 (solicitud 0000208, 7 comisiones, 14 cargos, ningún pago, 2026-11-23).
 */
describe('[CB.62.25] solicitudQueSeContinua', () => {
  const sol = (f: string) => com({ kepler_gasto: `solicitud ${f}` });

  it('07 23-nov: una sola solicitud cubre TODAS las comisiones y no hay ni un pago → se continúa', () => {
    expect(solicitudQueSeContinua([sol('0000208'), iva(), sol('0000208'), iva()])).toEqual({ folio: '0000208', comisiones: 2 });
  });

  it('⛔ si YA hay un pago capturado, el día no está intacto → null', () => {
    expect(solicitudQueSeContinua([sol('0000208'), iva({ kepler_pago: '0000760' })])).toBeNull();
  });

  it('⛔⛔ si la referencia es un GASTO y no una solicitud → null: ese gasto ya consumió su solicitud', () => {
    expect(solicitudQueSeContinua([com({ kepler_gasto: 'gasto 0000321' }), iva()])).toBeNull();
  });

  it('⛔ mezcla de gasto y solicitud el mismo día → null, no se elige a dedo', () => {
    expect(solicitudQueSeContinua([sol('0000208'), iva(), com({ kepler_gasto: 'gasto 0000321' }), iva()])).toBeNull();
  });

  it('⛔ DOS solicitudes distintas cubren el día → null', () => {
    expect(solicitudQueSeContinua([sol('0000208'), iva(), sol('0000210'), iva()])).toBeNull();
  });

  it('⛔ la solicitud cubre 1 de 3 comisiones (el caso de la 05, 14-nov) → null', () => {
    expect(solicitudQueSeContinua([sol('0000104'), iva(), com(), iva(), com(), iva()])).toBeNull();
  });

  it('⛔ un día sin comisiones (sólo IVA) no se continúa → null', () => {
    expect(solicitudQueSeContinua([iva(), iva()])).toBeNull();
  });

  it('⛔ un día sin cargos → null', () => {
    expect(solicitudQueSeContinua([])).toBeNull();
  });

  it('⛔ una referencia vacía o con basura no se lee como solicitud → null', () => {
    expect(solicitudQueSeContinua([com({ kepler_gasto: 'solicitud    ' }), iva()])).toBeNull();
    expect(solicitudQueSeContinua([com({ kepler_gasto: '0000208' }), iva()])).toBeNull();
  });
});

/**
 * `[CB.62.9]` El caso REAL que lo trajo: al mirar la pantalla con datos de prod, los 8 cargos del día
 * 01/26-nov decían «casado con X-D-26 0000760, que no es su pago» — y dos de ellos SÍ eran su pago.
 * El instrumento quitaba los no-dígitos de «X-D-26 0000760» y lo dejaba en «260000760».
 */
describe('[CB.62.9] esElMismoPago — el folio, no el tipo de documento', () => {
  it('⛔ el caso real: «X-D-26 0000760» ES el pago «pago 0000760»', () => {
    expect(esElMismoPago('X-D-26 0000760', 'pago 0000760')).toBe(true);
  });

  it('el mutante: si no se recortara el tipo, «260000760» no casaría — y daría false', () => {
    // Si alguien quita el `replace(/^\S+\s+/, '')`, este caso se vuelve false y la prueba de arriba truena.
    expect('X-D-26 0000760'.replace(/\D+/g, '')).toBe('260000760');
    expect(esElMismoPago('X-D-26 0000760', 'pago 0000760')).toBe(true);
  });

  it('otro folio no es su pago', () => {
    expect(esElMismoPago('X-D-26 0000761', 'pago 0000760')).toBe(false);
  });

  it('el mismo folio en OTRA sucursal no es su pago: el folio reinicia por plaza', () => {
    expect(esElMismoPago('X-D-26 0000760', 'pago 0000760', '08', '01')).toBe(false);
    expect(esElMismoPago('X-D-26 0000760', 'pago 0000760', '01', '01')).toBe(true);
  });

  it('sin pago propio o sin documento casado, nunca es «su pago»', () => {
    expect(esElMismoPago('X-D-26 0000760', null)).toBe(false);
    expect(esElMismoPago(null, 'pago 0000760')).toBe(false);
    expect(esElMismoPago('', '')).toBe(false);
  });

  it('si una de las dos sucursales no se conoce, no se descarta por eso', () => {
    expect(esElMismoPago('X-D-26 0000760', 'pago 0000760', null, '01')).toBe(true);
    expect(esElMismoPago('X-D-26 0000760', 'pago 0000760', '01', null)).toBe(true);
  });
});

/**
 * ⭐⭐ `[CB.62.38]` **De los tres candados, SÓLO el de fecha cambia de sentido con el corte.**
 *
 * Los dos primeros frenan porque escribir duplicaría un pago o un gasto, y eso vale antes y después del
 * cambio de manos. El tercero frena porque Finanzas tiene *algún* documento de esa fecha que **ni siquiera
 * casa en importe** — y con D3 firmada («finanzas ya no se encarga de esto, sólo observa») eso deja de ser
 * «el día está tomado» y pasa a ser una anomalía que se reporta.
 *
 * ⛔ Por eso la marca `soloPorFecha` es la pieza que hay que probar en los dos sentidos: que la trae el que
 * debe y **que NO la traen los otros dos**. Sin la segunda mitad, un error que la pusiera en todos abriría
 * la puerta a escribir encima de un gasto ya capturado, y la prueba del positivo seguiría en verde.
 */
describe('[CB.62.38] soloPorFecha marca el único candado que el corte levanta', () => {
  it('⭐ el candado 3 (Finanzas tiene un documento de esa fecha que no casa) SÍ sale marcado', () => {
    expect(candadosDelDia([com(), iva()], [deFinanzas('gasto 0000084 ($17.32)')])?.soloPorFecha).toBe(true);
  });

  it('⛔ el candado 1 (todos los pagos capturados) NO: escribir duplicaría el pago, antes y después del corte', () => {
    expect(candadosDelDia([com({ kepler_pago: '0000232' }), iva({ kepler_pago: '0000233' })], [])?.soloPorFecha).toBeUndefined();
  });

  it('⛔ el candado 2 (la comisión ya es renglón de un gasto) tampoco: duplicaría el gasto', () => {
    expect(candadosDelDia([com({ kepler_gasto: 'gasto 0000321' }), iva()], [])?.soloPorFecha).toBeUndefined();
  });

  it('⛔ y con pagos capturados Y documento de la fecha, gana el candado que duplica: NO se levanta', () => {
    const r = candadosDelDia([com({ kepler_pago: '0000232' }), iva()], [deFinanzas('gasto 0000084 ($17.32)')]);
    expect(r?.estado).toBe('parcial');
    expect(r?.soloPorFecha).toBeUndefined();
  });
});

/**
 * `[CB.62.36c]` **El documento de ese día puede ser NUESTRO.** Pasa en el único camino que reintenta: la
 * Suite escribe la solicitud, el gasto falla, y al siguiente intento su propio folio aparece en la lista de
 * capturas. *Medido en prod el 2026-12-05: la 02 del 31-oct está en `reintento` esperando el GRANT y tiene 3
 * documentos `GB004` de esa fecha — `gasto 0000276` y `solicitud 0000334` de Finanzas, y `solicitud 0000398` ($586.13)
 * **de la Suite**.* Hasta este arreglo, el motivo los nombraba a los tres como de Finanzas.
 *
 * ⛔ Lo que NO cambia —y por eso se prueba— es el **freno**: un documento propio frena el día igual que uno
 * ajeno. Si se levantara, un reintento escribiría encima de lo que ya escribió.
 */
describe('[CB.62.36c] cada folio se atribuye a quien lo escribió', () => {
  it('⭐ un documento de la SUITE no se reporta como de Finanzas', () => {
    const r = candadosDelDia([com(), iva()], [deLaSuite('solicitud 0000398 ($586.13)')]);
    expect(r?.motivos.join(' ')).toMatch(/la Suite ya escribió de ese día solicitud 0000398/);
    expect(r?.motivos.join(' ')).not.toMatch(/Finanzas ya tiene/);
  });

  it('⛔ pero FRENA igual: el freno no distingue dueño, y levantarlo duplicaría lo propio', () => {
    const r = candadosDelDia([com(), iva()], [deLaSuite('solicitud 0000398 ($586.13)')]);
    expect(r?.estado).toBe('parcial');
    expect(r?.soloPorFecha).toBe(true);
  });

  it('⭐ el caso real de la 02: 2 de Finanzas y 1 nuestra, cada una de su lado', () => {
    const r = candadosDelDia([com(), iva()], [
      deFinanzas('gasto 0000276 ($745.30)'), deFinanzas('solicitud 0000334 ($745.30)'), deLaSuite('solicitud 0000398 ($586.13)'),
    ]);
    const m = r?.motivos.join(' ') ?? '';
    expect(m).toMatch(/Finanzas ya tiene de ese día gasto 0000276 .*, solicitud 0000334 .* con otros importes/);
    expect(m).toMatch(/la Suite ya escribió de ese día solicitud 0000398/);
    expect(m).not.toMatch(/Finanzas ya tiene de ese día [^·]*solicitud 0000398/);
  });

  it('⛔ y sólo de Finanzas sigue diciéndolo como siempre (no se rompió el caso viejo)', () => {
    const r = candadosDelDia([com(), iva()], [deFinanzas('gasto 0000084 ($17.32)')]);
    expect(r?.motivos[0]).toMatch(/^Finanzas ya tiene de ese día gasto 0000084 \(\$17\.32\) con otros importes: se revisa/);
    expect(r?.motivos.join(' ')).not.toMatch(/la Suite ya escribió/);
  });
});
