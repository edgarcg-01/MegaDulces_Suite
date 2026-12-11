import {
  decidirProvision, estimarProvision, fechaDeLaSemana, metodoDeLaNomina, notaDeProvision, pagaNominaCadaViernes, provisionesPorProgramar,
  semanaDelGasto, semanaIso, semanasPorProvisionar, sucursalesEsperadas, vecesEnElMes, viernesCerrados, viernesDelBanco, viernesEnOAntes,
} from './provision-de-nomina.contract';
import { importeDelPeriodo, proximoCargo } from './contratos-de-cargo.contract';

/** Las 9 sucursales que pasan nómina cada semana desde el corte del 1-oct (medido en prod el 2026-11-30). */
const NUEVE = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];

describe('[PGP.215] la semana ISO', () => {
  it('el viernes 20-nov-2026 es la semana 47 (la que dice el gasto «NOM SEM: 47 (2026)»)', () => {
    expect(semanaIso('2026-11-20')).toBe('2026-W47');
    expect(fechaDeLaSemana('2026-W47', 5)).toBe('2026-11-20');
  });
  it('el año es el del jueves: el 1-ene-2027 (viernes) cae en la semana 53 de 2026', () => {
    expect(semanaIso('2027-01-01')).toBe('2026-W53');
    expect(semanaIso('2026-12-28')).toBe('2026-W53');
    expect(semanaIso('2027-01-04')).toBe('2027-W01');
    expect(fechaDeLaSemana('2026-W53', 5)).toBe('2027-01-01');
  });
  it('NEGATIVA: una semana que no existe no da fecha (2025 no tiene semana 53; no hay semana 54)', () => {
    expect(fechaDeLaSemana('2025-W53', 5)).toBeNull();
    expect(fechaDeLaSemana('2026-W54', 5)).toBeNull();
    expect(fechaDeLaSemana('2026-11', 5)).toBeNull();
    expect(fechaDeLaSemana('2026-W47', 8)).toBeNull();
  });
  it('cuántos viernes trae un mes: noviembre de 2026, 4; octubre, 5', () => {
    expect(vecesEnElMes('2026-11', 5)).toBe(4);
    expect(vecesEnElMes('2026-10', 5)).toBe(5);
  });
});

describe('[PGP.215] los viernes', () => {
  it('la semana del banco va del sábado al viernes', () => {
    expect(viernesDelBanco('2026-11-14')).toBe('2026-11-20'); // sábado
    expect(viernesDelBanco('2026-11-18')).toBe('2026-11-20'); // miércoles (cheque que se cobra)
    expect(viernesDelBanco('2026-11-20')).toBe('2026-11-20'); // viernes
  });
  it('el gasto sin semana en el texto va al viernes en o antes de su fecha', () => {
    expect(viernesEnOAntes('2026-11-21')).toBe('2026-11-20'); // sábado
    expect(viernesEnOAntes('2026-11-24')).toBe('2026-11-20'); // martes siguiente
    expect(viernesEnOAntes('2026-11-20')).toBe('2026-11-20');
  });
  it('DCR7: el lunes 30-nov estima con los viernes 20, 13, 6-nov y 30-oct (el 27-nov todavía no está categorizado)', () => {
    expect(viernesCerrados('2026-11-30')).toEqual(['2026-11-20', '2026-11-13', '2026-11-06', '2026-10-30']);
  });
  it('el viernes 4-dic ya cuenta el 27-nov (hace 7 días)', () => {
    expect(viernesCerrados('2026-12-04')[0]).toBe('2026-11-27');
  });
  it('se provisiona la semana de hoy y la siguiente', () => {
    expect(semanasPorProvisionar('2026-11-30')).toEqual(['2026-W49', '2026-W50']);
  });
});

describe('[PGP.215] qué días se provisionan desde hoy (servidor y texto de «al confirmar»)', () => {
  it('un lunes: el viernes de esta semana y el de la siguiente', () => {
    expect(provisionesPorProgramar('2026-11-30', 5)).toEqual([{ periodo: '2026-W49', fecha: '2026-12-04' }, { periodo: '2026-W50', fecha: '2026-12-11' }]);
  });
  it('el mismo viernes todavía entra', () => {
    expect(provisionesPorProgramar('2026-12-04', 5).map((p) => p.fecha)).toEqual(['2026-12-04', '2026-12-11']);
  });
  it('⛔ NEGATIVA: un sábado, la de esta semana ya pasó y sólo entra la siguiente', () => {
    expect(provisionesPorProgramar('2026-12-05', 5)).toEqual([{ periodo: '2026-W50', fecha: '2026-12-11' }]);
  });
  it('a fin de año, la semana 53 y la 01 del año siguiente', () => {
    expect(provisionesPorProgramar('2026-12-28', 5)).toEqual([{ periodo: '2026-W53', fecha: '2027-01-01' }, { periodo: '2027-W01', fecha: '2027-01-08' }]);
  });
  it('NEGATIVA: un día que no es de la semana no da ninguna', () => {
    expect(provisionesPorProgramar('2026-11-30', 15)).toEqual([]);
  });
});

describe('[PGP.215] a qué semana corresponde un gasto de Kepler', () => {
  it('lo dice el texto, aunque la fecha sea de otra semana (el finiquito de la 46 pasado el viernes 20)', () => {
    expect(semanaDelGasto('ZAMORA CENTRO (DAMASO) FINIQUITO (X) NOM SEM: 46 (2026)', '2026-11-20')).toEqual({ periodo: '2026-W46', viernes: '2026-11-13', por: 'texto' });
    expect(semanaDelGasto('CEDIS, LOG, ADVOS NOM SEM:47 (2026)', '2026-11-21')).toEqual({ periodo: '2026-W47', viernes: '2026-11-20', por: 'texto' });
  });
  it('sin semana en el texto, la del viernes en o antes de su fecha', () => {
    expect(semanaDelGasto('PH, STFF, TLMKT, RV, RD', '2026-11-21')).toEqual({ periodo: '2026-W47', viernes: '2026-11-20', por: 'fecha' });
    expect(semanaDelGasto(null, '2026-11-24')).toEqual({ periodo: '2026-W47', viernes: '2026-11-20', por: 'fecha' });
  });
  it('NEGATIVA: una semana que no existe en el texto no se toma (va por la fecha)', () => {
    expect(semanaDelGasto('NOM SEM: 60 (2026)', '2026-11-21').por).toBe('fecha');
  });
  it('⛔ NEGATIVA: una semana del texto cuyo viernes cae DESPUÉS del gasto no se toma (2027 con «semana 1 = la del 1-ene»)', () => {
    // El 1-ene-2027 es viernes: para la ISO es la 53 de 2026 y el 8-ene es la 01. Una numeración que cuenta desde el 1-ene
    // va una semana adelante; tomarla daría por cubierta la provisión de la semana siguiente.
    expect(semanaDelGasto('NOM SEM: 2 (2027)', '2027-01-09')).toEqual({ periodo: '2027-W01', viernes: '2027-01-08', por: 'fecha' });
    expect(semanaDelGasto('NOM SEM: 1 (2027)', '2027-01-02')).toEqual({ periodo: '2026-W53', viernes: '2027-01-01', por: 'fecha' });
    // El finiquito del martes siguiente (35 de 199 en el C0) también: aceptar «la misma semana ISO» lo mandaría a la 02.
    expect(semanaDelGasto('NOM SEM: 2 (2027)', '2027-01-12')).toEqual({ periodo: '2027-W01', viernes: '2027-01-08', por: 'fecha' });
  });
  it('el costo, a la vista: un gasto pasado ANTES de su viernes (0 de 199 en el C0) va por su fecha a la semana anterior', () => {
    // La provisión de su semana no lo ve y aparta de más hasta el viernes: el lado seguro. El otro lado (tomar el texto
    // adelantado) la retiraría antes de que se pague.
    expect(semanaDelGasto('NOM SEM: 50 (2026)', '2026-12-09')).toEqual({ periodo: '2026-W49', viernes: '2026-12-04', por: 'fecha' });
  });
  it('control: con la numeración ISO, o pasado tarde, el texto sí manda', () => {
    expect(semanaDelGasto('NOM SEM: 1 (2027)', '2027-01-09')).toEqual({ periodo: '2027-W01', viernes: '2027-01-08', por: 'texto' });
    expect(semanaDelGasto('NOM SEM: 47 (2026)', '2026-12-01')).toEqual({ periodo: '2026-W47', viernes: '2026-11-20', por: 'texto' });
  });
  it('las sucursales que se esperan son las que pasaron nómina en las 4 semanas anteriores', () => {
    const conGasto = new Map<string, Set<string>>([
      ['2026-W46', new Set(NUEVE)], ['2026-W45', new Set(['00', '01'])], ['2026-W41', new Set(['99'])], ['2026-W47', new Set(['77'])],
    ]);
    // La 47 espera las de la 43 a la 46: no las de la 41 (demasiado vieja) ni la de la propia 47.
    expect(sucursalesEsperadas('2026-W47', conGasto)).toEqual(NUEVE);
  });
});

describe('[PGP.215] DCR7: la estimación', () => {
  const pagos = [
    { viernes: '2026-11-20', importe: 342_000 }, { viernes: '2026-11-13', importe: 300_000 },
    { viernes: '2026-11-06', importe: 285_000 }, { viernes: '2026-10-30', importe: 305_000 },
    { viernes: '2026-10-23', importe: 999_999 }, // fuera de los 4 viernes cerrados: no cuenta
  ];
  const cerrados = viernesCerrados('2026-11-30');
  it('la suma de los 4 viernes cerrados entre 4', () => {
    expect(estimarProvision(pagos, cerrados).importe).toBe(308_000);
  });
  it('un viernes sin nómina cuenta como cero (DCR7 tal cual), no se brinca', () => {
    expect(estimarProvision(pagos.filter((p) => p.viernes !== '2026-11-13'), cerrados).importe).toBe(233_000);
  });
  it('sólo se propone la cuenta que pagó nómina los 4 viernes (las ocasionales yerran hasta 13,000 %)', () => {
    expect(pagaNominaCadaViernes(pagos, cerrados)).toBe(true);
    expect(pagaNominaCadaViernes(pagos.filter((p) => p.viernes !== '2026-11-06'), cerrados)).toBe(false);
    expect(pagaNominaCadaViernes(pagos, cerrados.slice(0, 3))).toBe(false);
  });
  it('el método: cheque si más de la mitad salió en cheques', () => {
    expect(metodoDeLaNomina(260, 383)).toBe('cheque');
    expect(metodoDeLaNomina(0, 300)).toBe('transferencia');
    expect(metodoDeLaNomina(150, 300)).toBe('transferencia');
    expect(metodoDeLaNomina(0, 0)).toBe('transferencia');
  });
  it('la nota dice con qué viernes se estimó', () => {
    const n = notaDeProvision({ viernes_usados: estimarProvision(pagos, cerrados).viernes, metodo: 'cheque' });
    expect(n).toContain('20/11, 13/11, 06/11, 30/10');
    expect(n).toContain('cheques');
  });
});

describe('[PGP.215] DCR12: qué hacer con la provisión de la semana', () => {
  const base = { viernes: '2026-11-20', estimado: 300_000, esperadas: NUEVE, conGasto: [] as string[] };
  it('antes del viernes aparta lo estimado menos los cheques que ya se cobraron', () => {
    expect(decidirProvision({ ...base, hoy: '2026-11-18', pagado: 40_000 })).toMatchObject({ accion: 'apartar', importe: 260_000 });
    expect(decidirProvision({ ...base, hoy: '2026-11-18', pagado: 0 })).toMatchObject({ accion: 'apartar', importe: 300_000 });
  });
  it('si el banco ya pagó lo estimado, queda pagada aunque sea viernes', () => {
    expect(decidirProvision({ ...base, hoy: '2026-11-20', pagado: 341_666 })).toMatchObject({ accion: 'pagada_por_el_banco', importe: 341_666 });
  });
  it('pasado el viernes, queda pagada con lo que salió del banco, y dice qué sucursal falta de pasar su gasto', () => {
    const d = decidirProvision({ ...base, hoy: '2026-11-21', pagado: 250_000, conGasto: NUEVE.filter((s) => s !== '04') });
    expect(d).toEqual({ accion: 'pagada_por_el_banco', importe: 250_000, faltan: ['04'], gasto_medido: true });
  });
  it('con todas las sucursales y sin pago del banco, desaparece: la cubre el gasto (DCR3)', () => {
    expect(decidirProvision({ ...base, hoy: '2026-11-21', pagado: 0, conGasto: NUEVE })).toMatchObject({ accion: 'cubierta_por_el_gasto', importe: 0, faltan: [] });
  });
  it('con lo primero: si el banco ya pagó, gana el banco aunque el gasto también esté (es el motivo con que se retira)', () => {
    expect(decidirProvision({ ...base, hoy: '2026-11-21', pagado: 280_000, conGasto: NUEVE }).accion).toBe('pagada_por_el_banco');
  });
  it('NEGATIVA: pasado el viernes sin pago ni gasto, se queda y nombra a las que faltan (nunca se borra sola)', () => {
    const d = decidirProvision({ ...base, hoy: '2026-11-25', pagado: 0, conGasto: ['00'] });
    expect(d.accion).toBe('apartar');
    expect(d.importe).toBe(300_000);
    expect(d.faltan).toEqual(NUEVE.filter((s) => s !== '00'));
  });
  it('la nómina real ya programada en el Calendario deja de apartarse (no se cuenta dos veces en el aviso de saldo)', () => {
    expect(decidirProvision({ ...base, hoy: '2026-11-18', pagado: 40_000, programado: 100_000 })).toMatchObject({ accion: 'apartar', importe: 160_000 });
    expect(decidirProvision({ ...base, hoy: '2026-11-18', pagado: 40_000, programado: 260_000 })).toMatchObject({ accion: 'cubierta_por_lo_programado', importe: 0 });
    // Control: sin nada programado, lo de siempre.
    expect(decidirProvision({ ...base, hoy: '2026-11-18', pagado: 40_000 })).toMatchObject({ accion: 'apartar', importe: 260_000 });
  });

  it('NEGATIVA: sin con qué medir el gasto, nunca se da por cubierta', () => {
    expect(decidirProvision({ ...base, hoy: '2026-11-25', pagado: 0, esperadas: null })).toMatchObject({ accion: 'apartar', gasto_medido: false, faltan: [] });
    expect(decidirProvision({ ...base, hoy: '2026-11-25', pagado: 0, esperadas: [] }).accion).toBe('apartar');
  });
});

describe('[PGP.215] la pantalla de contratos con un contrato semanal', () => {
  const nomina = {
    cadencia: 'semanal' as const, dia_desde: 5, dia_hasta: 5, inicio: null, fin: null,
    renglones: [{ regla_importe: 'estimado' as const, importe_fijo: null, cargos_por_periodo: 1, series_key: 'nomina|c1', tabla: [] }],
    evidencia: [{ series_key: 'nomina|c1', ultimo_importe: 342_000, promedio: 308_000 }],
  };
  it('al mes = el promedio × los viernes del mes (noviembre 4, octubre 5), rotulado estimado', () => {
    expect(importeDelPeriodo(nomina, '2026-11')).toEqual({ importe: 1_232_000, estimado: true, sin_dato: 0 });
    expect(importeDelPeriodo(nomina, '2026-10').importe).toBe(1_540_000);
  });
  it('NEGATIVA: sin la cadencia se leería como un solo cargo al mes', () => {
    expect(importeDelPeriodo({ ...nomina, cadencia: undefined }, '2026-11').importe).toBe(308_000);
  });
  it('el próximo cargo es el viernes de esta semana, o el de la siguiente si ya pasó', () => {
    expect(proximoCargo(nomina, '2026-11-30')).toBe('2026-12-04');
    expect(proximoCargo(nomina, '2026-12-04')).toBe('2026-12-04');
    expect(proximoCargo(nomina, '2026-12-05')).toBe('2026-12-11');
    expect(proximoCargo({ ...nomina, fin: '2026-12-01' }, '2026-11-30')).toBeNull();
  });
});
