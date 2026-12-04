import { candadosDelDia, esElMismoPago, solicitudQueSeContinua } from './comisiones-kepler.query';

/**
 * `[CB.62]` Los tres candados contra duplicados, con los casos que los motivaron (medidos en prod el 2026-11-10).
 * Lo que importa son los negativos: cada uno es una forma de escribir en Kepler un gasto que Finanzas ya capturó.
 */
const com = (o: { kepler_pago?: string | null; kepler_gasto?: string | null } = {}) => ({ tipo: 'comision' as const, kepler_pago: null, kepler_gasto: null, ...o });
const iva = (o: { kepler_pago?: string | null } = {}) => ({ tipo: 'iva' as const, kepler_pago: null, kepler_gasto: null, ...o });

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
    const r = candadosDelDia([com(), iva()], ['gasto 0000084 ($17.32)']);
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
    expect(candadosDelDia([com(), iva()], ['gasto 0000084 ($17.32)'])?.soloPorFecha).toBe(true);
  });

  it('⛔ el candado 1 (todos los pagos capturados) NO: escribir duplicaría el pago, antes y después del corte', () => {
    expect(candadosDelDia([com({ kepler_pago: '0000232' }), iva({ kepler_pago: '0000233' })], [])?.soloPorFecha).toBeUndefined();
  });

  it('⛔ el candado 2 (la comisión ya es renglón de un gasto) tampoco: duplicaría el gasto', () => {
    expect(candadosDelDia([com({ kepler_gasto: 'gasto 0000321' }), iva()], [])?.soloPorFecha).toBeUndefined();
  });

  it('⛔ y con pagos capturados Y documento de la fecha, gana el candado que duplica: NO se levanta', () => {
    const r = candadosDelDia([com({ kepler_pago: '0000232' }), iva()], ['gasto 0000084 ($17.32)']);
    expect(r?.estado).toBe('parcial');
    expect(r?.soloPorFecha).toBeUndefined();
  });
});
