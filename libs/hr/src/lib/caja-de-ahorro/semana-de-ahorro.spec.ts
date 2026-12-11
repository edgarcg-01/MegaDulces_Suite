import {
  derivarSemanaDeAhorro, sabadoDeLaSemana, aCentavos, llaveDeAsiento,
  CONCEPTO_AHORRO, CONCEPTO_PRESTAMO, type RenglonDeRecibo,
} from './semana-de-ahorro';

/**
 * `[CAH.1.2]` — **La semana de caja de ahorro, derivada del recibo.**
 *
 * Los casos que importan son los que tienen que **detener** la semana. Si alguien «simplifica»
 * tomando el primer renglón, promediando los dos importes o asentando uno por recibo, esto se
 * pone rojo antes de que a 177 personas se les cobre doble.
 *
 * El dato de forma sale de prod (2026-12-11, sólo lectura): el recibo recargado difiere **sólo**
 * en `payroll_doc`, los importes nunca difieren dentro de un grupo, y el descuento siempre es
 * positivo y de a lo sumo dos decimales.
 */

const BASE: RenglonDeRecibo = {
  sourceRepo: '12677b5d',
  employeeCode: '0123',
  payrollDoc: 'doc-A',
  conceptCode: CONCEPTO_AHORRO,
  amount: '200.000000',
  periodFrom: '2026-06-13',
  periodTo: '2026-06-19',
  paidOn: '2026-06-19',
  payrollType: 'O',
  periodicity: '05',
};
const r = (p: Partial<RenglonDeRecibo> = {}): RenglonDeRecibo => ({ ...BASE, ...p });

describe('sabadoDeLaSemana', () => {
  it('un sábado es su propia semana', () => {
    expect(sabadoDeLaSemana('2026-06-13')).toBe('2026-06-13');
  });

  it('cualquier día de la semana cae en su sábado', () => {
    expect(sabadoDeLaSemana('2026-06-14')).toBe('2026-06-13'); // domingo
    expect(sabadoDeLaSemana('2026-06-19')).toBe('2026-06-13'); // viernes
    expect(sabadoDeLaSemana('2026-06-20')).toBe('2026-06-20'); // sábado siguiente
  });

  it('⭐ el tramo de 4 días de marzo cae en la MISMA semana que el periodo que lo contiene', () => {
    // Medido en prod: 2026-03-07..03-13 (171 renglones) y 2026-03-10..03-13 (1 renglón) se
    // solapan. Con period_from como llave serían dos semanas; con el sábado, una sola.
    expect(sabadoDeLaSemana('2026-03-10')).toBe(sabadoDeLaSemana('2026-03-07'));
    expect(sabadoDeLaSemana('2026-03-10')).toBe('2026-03-07');
  });

  it('cruza el cambio de año y el bisiesto sin correrse un día', () => {
    expect(sabadoDeLaSemana('2027-01-01')).toBe('2026-12-26');
    expect(sabadoDeLaSemana('2024-02-29')).toBe('2024-02-24');
  });

  it('una fecha ilegible se rechaza, no se adivina', () => {
    expect(() => sabadoDeLaSemana('13/06/2026')).toThrow();
    expect(() => sabadoDeLaSemana('')).toThrow();
  });
});

describe('aCentavos', () => {
  it('convierte el numeric(18,6) del ODS sin perder un centavo', () => {
    expect(aCentavos('200.000000')).toBe(20000n);
    expect(aCentavos('1154.840000')).toBe(115484n);
    expect(aCentavos('8.000000')).toBe(800n);
    expect(aCentavos('2000')).toBe(200000n);
  });

  it('⛔ NO redondea un tercer decimal con valor: devuelve null para que el llamador lo declare', () => {
    expect(aCentavos('0.015000')).toBeNull();
    expect(aCentavos('100.001000')).toBeNull();
  });

  it('un valor que no es número da null, no NaN', () => {
    expect(aCentavos('x')).toBeNull();
    expect(aCentavos('')).toBeNull();
  });
});

describe('derivarSemanaDeAhorro — el camino normal', () => {
  it('un renglón por persona da un asiento, en centavos', () => {
    const d = derivarSemanaDeAhorro([r()]);
    expect(d.puedeAsentarse).toBe(true);
    expect(d.conflictos).toEqual([]);
    expect(d.asientos).toHaveLength(1);
    expect(d.asientos[0]).toMatchObject({
      employeeCode: '0123', semana: '2026-06-13', concepto: CONCEPTO_AHORRO, centavos: 20000n,
    });
  });

  it('ahorro y préstamo de la misma persona y semana son DOS asientos', () => {
    const d = derivarSemanaDeAhorro([r(), r({ payrollDoc: 'doc-B', conceptCode: CONCEPTO_PRESTAMO, amount: '50.000000' })]);
    expect(d.puedeAsentarse).toBe(true);
    expect(d.asientos.map((a) => a.concepto)).toEqual([CONCEPTO_AHORRO, CONCEPTO_PRESTAMO]);
    expect(d.asientos.map((a) => a.centavos)).toEqual([20000n, 5000n]);
  });

  it('dos personas distintas no se mezclan', () => {
    const d = derivarSemanaDeAhorro([r(), r({ employeeCode: '0456', payrollDoc: 'doc-B', amount: '300.000000' })]);
    expect(d.asientos).toHaveLength(2);
    expect(d.copiasDescartadas).toBe(0);
  });
});

describe('derivarSemanaDeAhorro — el recibo RECARGADO (el defecto medido)', () => {
  it('⭐ dos copias idénticas con distinto documento dan UN solo asiento', () => {
    const d = derivarSemanaDeAhorro([r({ payrollDoc: 'doc-A' }), r({ payrollDoc: 'doc-B' })]);
    expect(d.puedeAsentarse).toBe(true);
    expect(d.asientos).toHaveLength(1);
    expect(d.asientos[0].centavos).toBe(20000n);
    expect(d.copiasDescartadas).toBe(1);
  });

  it('el asiento conserva LOS DOS documentos que lo respaldan', () => {
    const d = derivarSemanaDeAhorro([r({ payrollDoc: 'doc-B' }), r({ payrollDoc: 'doc-A' })]);
    expect(d.asientos[0].documentos).toEqual(['doc-A', 'doc-B']);
  });

  it('⛔ asentar por recibo cobraría doble: la suma de una semana recargada es la de una sola', () => {
    const semana = Array.from({ length: 50 }, (_, i) => i).flatMap((i) => [
      r({ employeeCode: `e${i}`, payrollDoc: `a${i}` }),
      r({ employeeCode: `e${i}`, payrollDoc: `b${i}` }), // la copia
    ]);
    const d = derivarSemanaDeAhorro(semana);
    expect(d.asientos).toHaveLength(50);
    expect(d.copiasDescartadas).toBe(50);
    expect(d.asientos.reduce((s, a) => s + a.centavos, 0n)).toBe(50n * 20000n);
  });
});

describe('derivarSemanaDeAhorro — lo que DETIENE la semana', () => {
  it('⛔⛔ dos importes distintos no se promedian ni se eligen: conflicto y CERO asientos', () => {
    const d = derivarSemanaDeAhorro([r({ payrollDoc: 'doc-A', amount: '200.000000' }), r({ payrollDoc: 'doc-B', amount: '300.000000' })]);
    expect(d.puedeAsentarse).toBe(false);
    expect(d.asientos).toHaveLength(0);
    expect(d.conflictos).toHaveLength(1);
    expect(d.conflictos[0].codigo).toBe('importe_distinto');
    expect(d.conflictos[0].documentos).toEqual(['doc-A', 'doc-B']);
    expect(d.conflictos[0].motivo).toMatch(/no se promedia/);
  });

  it('⛔ dos recibos que NO son copia (otra fecha de pago) se detienen: podrían deber sumarse', () => {
    const d = derivarSemanaDeAhorro([r({ payrollDoc: 'doc-A' }), r({ payrollDoc: 'doc-B', paidOn: '2026-06-17' })]);
    expect(d.puedeAsentarse).toBe(false);
    expect(d.asientos).toHaveLength(0);
    expect(d.conflictos[0].codigo).toBe('recibos_distintos');
  });

  it('⛔⛔ los DOS periodos solapados de marzo son UNA semana: se detiene, no se cobra dos veces', () => {
    // Medido en prod: 2026-03-07..03-13 y 2026-03-10..03-13 conviven. Si la llave fuera
    // period_from, esta persona recibiría DOS descuentos en una sola semana de calendario.
    const d = derivarSemanaDeAhorro([
      r({ payrollDoc: 'doc-A', periodFrom: '2026-03-07', periodTo: '2026-03-13', paidOn: '2026-03-13' }),
      r({ payrollDoc: 'doc-B', periodFrom: '2026-03-10', periodTo: '2026-03-13', paidOn: '2026-03-13' }),
    ]);
    expect(d.asientos).toHaveLength(0);
    expect(d.puedeAsentarse).toBe(false);
    expect(d.conflictos).toHaveLength(1);
    expect(d.conflictos[0].semana).toBe('2026-03-07');
    expect(d.conflictos[0].codigo).toBe('recibos_distintos');
  });

  it('⛔ un renglón de OTRO repositorio se rechaza: es el mismo peso contado dos veces', () => {
    const d = derivarSemanaDeAhorro([r({ sourceRepo: '1c7bf869' })]);
    expect(d.puedeAsentarse).toBe(false);
    expect(d.asientos).toHaveLength(0);
    expect(d.conflictos[0].codigo).toBe('repo_ajeno');
  });

  it('⛔ un concepto que no es de caja de ahorro no entra al libro de la caja', () => {
    const d = derivarSemanaDeAhorro([r({ conceptCode: '001' })]);
    expect(d.conflictos[0].codigo).toBe('concepto_ajeno');
    expect(d.asientos).toHaveLength(0);
  });

  it('⛔ un importe con tres decimales se declara en vez de redondearse', () => {
    const d = derivarSemanaDeAhorro([r({ amount: '200.005000' })]);
    expect(d.conflictos[0].codigo).toBe('dato_invalido');
    expect(d.conflictos[0].motivo).toMatch(/sin redondear/);
  });

  it('⛔ un descuento en cero o negativo no se asienta', () => {
    expect(derivarSemanaDeAhorro([r({ amount: '0.000000' })]).conflictos[0].codigo).toBe('dato_invalido');
    expect(derivarSemanaDeAhorro([r({ amount: '-200.000000' })]).conflictos[0].codigo).toBe('dato_invalido');
  });

  it('⛔ una fecha de periodo ilegible no se adivina', () => {
    const d = derivarSemanaDeAhorro([r({ periodFrom: '13/06/2026' })]);
    expect(d.conflictos[0].codigo).toBe('dato_invalido');
  });

  it('⛔⛔ UN conflicto detiene la semana ENTERA, aunque los demás estén limpios', () => {
    const limpios = Array.from({ length: 10 }, (_, i) => r({ employeeCode: `e${i}`, payrollDoc: `d${i}` }));
    const d = derivarSemanaDeAhorro([
      ...limpios,
      r({ employeeCode: 'malo', payrollDoc: 'x1', amount: '200.000000' }),
      r({ employeeCode: 'malo', payrollDoc: 'x2', amount: '250.000000' }),
    ]);
    expect(d.puedeAsentarse).toBe(false);
    // …y aun así devuelve los 10 limpios, para que la pantalla muestre las dos cosas.
    expect(d.asientos).toHaveLength(10);
    expect(d.conflictos).toHaveLength(1);
  });
});

describe('llaveDeAsiento', () => {
  it('es estable y distingue persona, semana y concepto', () => {
    const a = { employeeCode: '0123', semana: '2026-06-13', concepto: CONCEPTO_AHORRO } as const;
    expect(llaveDeAsiento(a)).toBe('CAH:0123:2026-06-13:056');
    expect(llaveDeAsiento({ ...a, concepto: CONCEPTO_PRESTAMO })).not.toBe(llaveDeAsiento(a));
    expect(llaveDeAsiento({ ...a, semana: '2026-06-20' })).not.toBe(llaveDeAsiento(a));
  });
});
