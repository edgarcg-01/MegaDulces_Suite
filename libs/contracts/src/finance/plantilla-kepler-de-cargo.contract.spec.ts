import {
  CALIDADES_QUE_PRELLENAN, plantillaDelRenglon, problemasDePlantilla, renglonDelCargo, tipoSugeridoPorKepler,
  type CargoConSuGasto, type GastoKeplerDelCargo, type ParteDeGastoKepler,
} from './plantilla-kepler-de-cargo.contract';

/**
 * Formas medidas en prod el 2026-12-09 (anexo CR §3.9), con importes de prueba: la cuota de comisión a 339 / 702-002 /
 * gasto financiero / Finanzas; el arrendamiento vehicular de la arrendadora; el gasto mensual de un crédito con interés y
 * capital; la camioneta pagada a un solo gasto del activo.
 */
const COMISION: Omit<ParteDeGastoKepler, 'importe'> = { concepto: '339', cuenta: '702-002', proyecto: '9-04-26-07', departamento: '1-09-04' };
const TPV: Omit<ParteDeGastoKepler, 'importe'> = { concepto: '199', cuenta: '611-003', proyecto: '9-04-26-10', departamento: '1-02-30-00' };
const ARRENDAMIENTO: Omit<ParteDeGastoKepler, 'importe'> = { concepto: '115', cuenta: '602-001', proyecto: '1-20-26-02', departamento: '1-01-10-20' };
const INTERES: Omit<ParteDeGastoKepler, 'importe'> = { concepto: '198', cuenta: '702-001', proyecto: '9-04-26-07', departamento: '1-09-04' };
const CAPITAL: Omit<ParteDeGastoKepler, 'importe'> = { concepto: '296', cuenta: '210-001', proyecto: '9-04-26-08', departamento: '1-09-04' };

let folio = 100;
function gasto(acreedor: string, partes: ParteDeGastoKepler[], total?: number, f?: string): GastoKeplerDelCargo {
  const base = partes.reduce((s, p) => s + p.importe, 0);
  return { sucursal: '00', folio: f ?? String(folio++).padStart(7, '0'), acreedor, fecha: '2026-11-05', total: total ?? Math.round(base * 116) / 100, partes };
}
const cargo = (fecha: string, importe: number, g: GastoKeplerDelCargo | null, ilegible?: string): CargoConSuGasto => ({ fecha, importe, gasto: g, ilegible: ilegible ?? null });

describe('[PGP.216.1] renglonDelCargo — qué renglón del gasto es el cargo', () => {
  it('el renglón por el importe del cargo (la base, sin IVA)', () => {
    const g = gasto('GB003', [{ ...COMISION, importe: 950 }]);
    expect(renglonDelCargo(950, g)).toEqual({ parte: g.partes[0], modo: 'gasto' });
  });

  it('el banco cobra con IVA y Kepler guarda la base: 1,000 × 1.16 = 1,160', () => {
    const g = gasto('GAR001', [{ ...ARRENDAMIENTO, importe: 1000 }]);
    expect(renglonDelCargo(1160, g)?.modo).toBe('gasto');
  });

  it('el gasto del mes de un crédito: el capital sale por su importe, no el interés', () => {
    const g = gasto('GB001', [{ ...INTERES, importe: 47_350.16 }, { ...CAPITAL, importe: 83_333.33 }, { ...CAPITAL, concepto: '297', importe: 110_611.11 }]);
    expect(renglonDelCargo(83_333.33, g)?.parte.concepto).toBe('296');
    expect(renglonDelCargo(110_611.11, g)?.parte.concepto).toBe('297');
  });

  it('el IVA del interés es otro pago al MISMO gasto: modo iva con el renglón del interés', () => {
    const g = gasto('GB001', [{ ...INTERES, importe: 47_350.16 }, { ...CAPITAL, importe: 83_333.33 }]);
    const r = renglonDelCargo(7_576.03, g);
    expect(r?.modo).toBe('iva');
    expect(r?.parte.concepto).toBe('198');
  });

  it('⛔ dos renglones igual de buenos: no adivina', () => {
    const g = gasto('GB003', [{ ...COMISION, importe: 500 }, { ...TPV, importe: 500 }]);
    expect(renglonDelCargo(500, g)).toBeNull();
  });

  it('⛔ un gasto de otro importe no es el del cargo', () => {
    expect(renglonDelCargo(900, gasto('GB003', [{ ...COMISION, importe: 950 }]))).toBeNull();
  });
});

describe('[PGP.216.1] plantillaDelRenglon — la forma con que Finanzas capturó los cargos', () => {
  it('firme: 4 de 4 cargos con la misma forma → se prellena', () => {
    const p = plantillaDelRenglon(['2026-08-03', '2026-09-03', '2026-10-03', '2026-11-03'].map((f) => cargo(f, 950, gasto('GB003', [{ ...COMISION, importe: 950 }]))));
    expect(p.calidad).toBe('firme');
    expect(p.legibles).toBe(4);
    expect(p.propuesta).toMatchObject({ acreedor: 'GB003', sucursal: '00', modo: 'gasto', concepto: '339', cuenta: '702-002', proyecto: '9-04-26-07', departamento: '1-09-04', documento: null });
    expect(p.formas).toHaveLength(1);
    expect(p.formas[0]).toMatchObject({ veces: 4, ultima: '2026-11-03' });
  });

  it('cada forma lleva el gasto de su cargo MÁS RECIENTE (el documento fuente), aunque los cargos lleguen desordenados', () => {
    const p = plantillaDelRenglon([
      cargo('2026-10-03', 950, gasto('GB003', [{ ...COMISION, importe: 950 }], undefined, '0000510')),
      cargo('2026-11-03', 950, gasto('GB003', [{ ...COMISION, importe: 950 }], undefined, '0000611')),
      cargo('2026-09-03', 950, gasto('GB003', [{ ...COMISION, importe: 950 }], undefined, '0000409')),
    ]);
    expect(p.formas[0]).toMatchObject({ veces: 3, ultima: '2026-11-03', gasto: { sucursal: '00', folio: '0000611' } });
  });

  it('probable: 3 de 5 → se prellena con la más usada y ofrece la otra', () => {
    const p = plantillaDelRenglon([
      cargo('2026-07-01', 950, gasto('GB003', [{ ...COMISION, importe: 950 }])),
      cargo('2026-08-01', 950, gasto('GB003', [{ ...COMISION, importe: 950 }])),
      cargo('2026-09-01', 950, gasto('GB003', [{ ...COMISION, importe: 950 }])),
      cargo('2026-10-01', 950, gasto('GB003', [{ ...TPV, importe: 950 }])),
      cargo('2026-11-01', 950, gasto('GB003', [{ ...TPV, importe: 950 }])),
    ]);
    expect(p.calidad).toBe('probable');
    expect(p.propuesta?.concepto).toBe('339');
    expect(p.formas.map((f) => f.veces)).toEqual([3, 2]);
  });

  it('ambigua: 1 y 1 → NO se prellena (se elige), pero las dos formas se ofrecen', () => {
    const p = plantillaDelRenglon([
      cargo('2026-10-01', 950, gasto('GB003', [{ ...COMISION, importe: 950 }])),
      cargo('2026-11-01', 950, gasto('GB003', [{ ...TPV, importe: 950 }])),
    ]);
    expect(p.calidad).toBe('ambigua');
    expect(p.propuesta).toBeNull();
    expect(p.formas).toHaveLength(2);
    // Empate: la más reciente primero.
    expect(p.formas[0].forma.concepto).toBe('199');
  });

  it('una sola vez: se prellena (es lo único que dice Kepler) y se rotula', () => {
    const p = plantillaDelRenglon([cargo('2026-11-15', 49_200.64, gasto('AB002', [{ ...INTERES, importe: 49_200.64 }]))]);
    expect(p.calidad).toBe('una_vez');
    expect(p.propuesta?.acreedor).toBe('AB002');
    expect(CALIDADES_QUE_PRELLENAN).toContain('una_vez');
  });

  it('⛔ sin historia: no inventa plantilla; cuenta lo que no tiene documento y lo ilegible por su motivo', () => {
    const p = plantillaDelRenglon([
      cargo('2026-10-01', 1200, null),
      cargo('2026-11-01', 1200, null),
      cargo('2026-11-15', 1200, null, 'el pago casado es por otro importe'),
    ]);
    expect(p.calidad).toBe('sin_historia');
    expect(p.propuesta).toBeNull();
    expect(p.formas).toEqual([]);
    expect(p.sin_documento).toBe(2);
    expect(p.ilegibles).toEqual([{ motivo: 'el pago casado es por otro importe', cargos: 1 }]);
  });

  it('el IVA de un crédito: firme en modo iva con el concepto del interés', () => {
    const p = plantillaDelRenglon(['2026-09-05', '2026-10-05', '2026-11-05'].map((f) =>
      cargo(f, 7_576.03, gasto('GB001', [{ ...INTERES, importe: 47_350.16 }, { ...CAPITAL, importe: 83_333.33 }]))));
    expect(p.calidad).toBe('firme');
    expect(p.propuesta).toMatchObject({ modo: 'iva', concepto: '198', cuenta: '702-001' });
  });

  it('la camioneta: el MISMO gasto del activo recibe el pago de 3 meses → abono a ese documento', () => {
    const activo = gasto('GS012', [{ concepto: '317', cuenta: '150-010', proyecto: 'S/A', departamento: '1-10-01-00', importe: 560_130 }], 560_130, '0000042');
    const p = plantillaDelRenglon(['2026-09-05', '2026-10-05', '2026-11-05'].map((f) => cargo(f, 27_072.95, activo)));
    expect(p.calidad).toBe('firme');
    expect(p.propuesta).toMatchObject({ acreedor: 'GS012', sucursal: '00', modo: 'abono', documento: '0000042', cuenta: '150-010' });
  });

  it('⛔ un gasto de otro importe UNA vez no es abono: es ilegible', () => {
    const p = plantillaDelRenglon([cargo('2026-11-05', 27_072.95, gasto('GS012', [{ ...ARRENDAMIENTO, importe: 560_130 }], 560_130))]);
    expect(p.calidad).toBe('sin_historia');
    expect(p.ilegibles).toEqual([{ motivo: 'el gasto es por otro importe', cargos: 1 }]);
  });

  it('⛔ el abono exige un gasto de un renglón que vale MÁS que el cargo', () => {
    const chico = gasto('GB003', [{ ...COMISION, importe: 10 }], 11.6, '0000077');
    const p = plantillaDelRenglon([cargo('2026-10-05', 950, chico), cargo('2026-11-05', 950, chico)]);
    expect(p.legibles).toBe(0);
    expect(p.ilegibles[0].cargos).toBe(2);
  });
});

describe('[PGP.216.1] tipoSugeridoPorKepler — «Qué es» según la cuenta de Kepler', () => {
  const firme = (parte: Omit<ParteDeGastoKepler, 'importe'>, acr = 'GAR001') => plantillaDelRenglon(['2026-09-01', '2026-10-01', '2026-11-01'].map((f) => cargo(f, 1160, gasto(acr, [{ ...parte, importe: 1000 }]))));

  it('las domiciliaciones de la arrendadora son arrendamiento (602-001)', () => {
    expect(tipoSugeridoPorKepler([firme(ARRENDAMIENTO)])).toEqual({ tipo: 'arrendamiento', porque: 'arrendamiento vehicular, cuenta 602-001' });
  });

  it('interés y capital del mismo contrato: crédito', () => {
    expect(tipoSugeridoPorKepler([firme(INTERES, 'GB001'), firme(CAPITAL, 'GB001')])?.tipo).toBe('credito');
  });

  it('⛔ renglones que dicen tipos distintos: no se sugiere', () => {
    expect(tipoSugeridoPorKepler([firme(ARRENDAMIENTO), firme(COMISION, 'GB003')])).toBeNull();
  });

  it('⛔ una cuenta fuera de la lista explícita: no se adivina', () => {
    expect(tipoSugeridoPorKepler([firme({ concepto: '355', cuenta: '150-011', proyecto: '1-09-26-02', departamento: '1-09-38' })])).toBeNull();
  });

  it('⛔ una plantilla ambigua o de una sola vez no sugiere tipo', () => {
    const unaVez = plantillaDelRenglon([cargo('2026-11-01', 1160, gasto('GAR001', [{ ...ARRENDAMIENTO, importe: 1000 }]))]);
    expect(tipoSugeridoPorKepler([unaVez])).toBeNull();
    expect(tipoSugeridoPorKepler([])).toBeNull();
  });
});

describe('[PGP.216.1] problemasDePlantilla — lo que le falta para guardarse', () => {
  it('completa: gasto con acreedor, concepto, proyecto y departamento', () => {
    expect(problemasDePlantilla({ acreedor: 'GB003', sucursal: '00', modo: 'gasto', concepto: '339', proyecto: '9-04-26-07', departamento: '1-09-04' })).toEqual([]);
  });

  it('completa: abono con su documento (sin concepto)', () => {
    expect(problemasDePlantilla({ acreedor: 'GS012', sucursal: '00', modo: 'abono', documento: '0000042' })).toEqual([]);
  });

  it('⛔ lo que falta, en llano', () => {
    expect(problemasDePlantilla(null)).toEqual(['Falta la plantilla.']);
    expect(problemasDePlantilla({ acreedor: '', modo: 'gasto' })).toEqual([
      'Falta el acreedor del gasto en Kepler.', 'Elige la sucursal de Kepler.', 'Falta el concepto de Kepler.', 'Falta el proyecto de Kepler.', 'Falta el departamento de Kepler.',
    ]);
    expect(problemasDePlantilla({ acreedor: 'GB003', sucursal: '00', modo: 'otro' as never })).toEqual(['Di cómo se escribe: gasto, IVA de un gasto o pago a un documento.']);
    expect(problemasDePlantilla({ acreedor: 'GS012', sucursal: '00', modo: 'abono', documento: 'X-A-10' })).toEqual(['Falta el folio del documento de Kepler al que se paga.']);
  });

  it('⛔ la sucursal son dos dígitos (la pantalla la elige por nombre)', () => {
    expect(problemasDePlantilla({ acreedor: 'GB003', sucursal: '0', modo: 'abono', documento: '42' })).toEqual(['Elige la sucursal de Kepler.']);
    expect(problemasDePlantilla({ acreedor: 'GB003', sucursal: '00;', modo: 'abono', documento: '42' })).toEqual(['Elige la sucursal de Kepler.']);
  });

  it('⛔ un código con comillas o de más de 10 caracteres no pasa', () => {
    expect(problemasDePlantilla({ acreedor: "GB'003", sucursal: '00', modo: 'gasto', concepto: '339', proyecto: '9-04-26-07-XYZ', departamento: '1-09-04' }))
      .toEqual(['Falta el acreedor del gasto en Kepler.', 'Falta el proyecto de Kepler.']);
  });
});
