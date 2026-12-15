import {
  estadoPorDiasSinDescuento,
  derivarEstadoDeAhorrador, derivarPadronDeAhorradores, ultimaSemanaDelRepositorio,
  DIAS_PARA_SEGUIR_AHORRANDO, DIAS_PARA_PAUSADO,
} from './estado-de-ahorrador';
import { CONCEPTO_AHORRO, CONCEPTO_PRESTAMO, type RenglonDeRecibo } from './semana-de-ahorro';

/**
 * `[CAH.1.1]` — **El estado de cada ahorrador, derivado del recibo.**
 *
 * Lo que estos casos defienden no es el cálculo: es lo que el cálculo **no puede saber**. Si
 * alguien renombra `descontado` a `saldo`, borra `entregadoConocido` o mide el corte contra el
 * reloj en vez de contra el dato, esto se pone rojo — y son justo los tres atajos que harían que
 * una pantalla le dijera a una persona que tiene un dinero que nadie midió.
 *
 * La forma sale de prod (2026-12-12, sólo lectura, clúster `7688376744939610156`): el descuento
 * es positivo, de a lo sumo dos decimales, y el repositorio vigente es `12677b5d`.
 */

const REPO = '12677b5d';

const r = (o: Partial<RenglonDeRecibo> = {}): RenglonDeRecibo => ({
  sourceRepo: REPO,
  employeeCode: '0123',
  payrollDoc: 'doc-A',
  conceptCode: CONCEPTO_AHORRO,
  amount: '200.000000',
  periodFrom: '2026-06-13',
  periodTo: '2026-06-19',
  paidOn: '2026-06-19',
  payrollType: 'O',
  periodicity: '05',
  ...o,
});

describe('el corte sale del DATO, nunca del reloj', () => {
  it('la última semana del repositorio es el máximo `paidOn` de cualquiera', () => {
    expect(ultimaSemanaDelRepositorio([
      r({ paidOn: '2026-11-20' }), r({ employeeCode: '9', paidOn: '2026-12-04' }), r({ paidOn: '2026-10-02' }),
    ])).toBe('2026-12-04');
  });

  it('sin renglones no inventa un corte', () => {
    expect(ultimaSemanaDelRepositorio([])).toBeNull();
  });

  it('⛔ con la ingesta atrasada 42 días, quien ahorró hasta el final SIGUE ahorrando', () => {
    // El caso real: el desglose estuvo 42 días sin llegar. Medido contra el reloj, el padrón
    // entero aparecería inactivo sin que nadie hubiera dejado de ahorrar.
    const filas = [r({ paidOn: '2026-10-17' })];
    const corte = ultimaSemanaDelRepositorio(filas)!;
    expect(derivarEstadoDeAhorrador('0123', filas, corte).estado).toBe('ahorrando');
    // Y el mismo dato medido contra una fecha 42 días posterior diría otra cosa:
    expect(derivarEstadoDeAhorrador('0123', filas, '2026-11-28').estado).toBe('pausado');
  });
});

describe('los tres estados, en sus bordes', () => {
  const corte = '2026-12-04';
  const estadoCon = (paidOn: string) => derivarEstadoDeAhorrador('0123', [r({ paidOn })], corte).estado;

  it(`justo en ${DIAS_PARA_SEGUIR_AHORRANDO} días todavía ahorra`, () => {
    expect(estadoCon('2026-11-13')).toBe('ahorrando');   // 21 días
  });

  it('un día más y está pausado', () => {
    expect(estadoCon('2026-11-12')).toBe('pausado');     // 22 días
  });

  it(`justo en ${DIAS_PARA_PAUSADO} días sigue pausado`, () => {
    expect(estadoCon('2026-09-05')).toBe('pausado');     // 90 días
  });

  it('un día más y está inactivo', () => {
    expect(estadoCon('2026-09-04')).toBe('inactivo');    // 91 días
  });

  it('quien nunca ahorró no es «ahorrando» por omisión', () => {
    const e = derivarEstadoDeAhorrador('0123', [r({ conceptCode: CONCEPTO_PRESTAMO })], corte);
    expect(e.estado).toBe('inactivo');
    expect(e.hasta).toBeNull();
    expect(e.cuotaVigente).toBeNull();
  });
});

describe('⛔ lo que el archivo NO sabe, y declara', () => {
  it('nunca dice saber lo entregado', () => {
    const e = derivarEstadoDeAhorrador('0123', [r()], '2026-06-19');
    expect(e.entregadoConocido).toBe(false);
    // Y el campo se llama por lo que es: nadie puede leerlo como un saldo.
    expect(Object.keys(e)).toContain('descontado');
    expect(Object.keys(e)).not.toContain('saldo');
  });

  it('lo descontado SÓLO suma el concepto de ahorro; el préstamo va aparte', () => {
    const e = derivarEstadoDeAhorrador('0123', [
      r({ amount: '200.00' }),
      r({ conceptCode: CONCEPTO_PRESTAMO, amount: '150.00' }),
    ], '2026-06-19');
    expect(e.descontado).toBe(20_000n);
    expect(e.abonadoAlPrestamo).toBe(15_000n);
  });

  it('un renglón de otro repositorio NO se suma: se cuenta como ilegible', () => {
    const e = derivarEstadoDeAhorrador('0123', [
      r({ amount: '200.00' }), r({ sourceRepo: '1c7bf869', amount: '999.00' }),
    ], '2026-06-19');
    expect(e.descontado).toBe(20_000n);
    expect(e.renglonesIlegibles).toBe(1);
  });

  it('un importe con más de dos decimales no se redondea: se declara ilegible', () => {
    const e = derivarEstadoDeAhorrador('0123', [r({ amount: '200.005' })], '2026-06-19');
    expect(e.descontado).toBe(0n);
    expect(e.renglonesIlegibles).toBe(1);
  });
});

describe('la cuota vigente, que cambia y nadie captura', () => {
  const corte = '2026-12-04';

  it('es el importe más reciente, no el más frecuente', () => {
    const e = derivarEstadoDeAhorrador('0123', [
      r({ paidOn: '2026-10-02', amount: '200.00' }),
      r({ paidOn: '2026-10-09', amount: '200.00' }),
      r({ paidOn: '2026-10-16', amount: '200.00' }),
      r({ paidOn: '2026-11-27', amount: '350.00' }),
    ], corte);
    expect(e.cuotaVigente).toBe(35_000n);
    expect(e.cuotaDesde).toBe('2026-11-27');
    expect(e.cuotasDistintas).toBe(2);
  });

  it('dice desde cuándo se repite sin cambiar, no desde el primer descuento', () => {
    const e = derivarEstadoDeAhorrador('0123', [
      r({ paidOn: '2026-10-02', amount: '200.00' }),
      r({ paidOn: '2026-11-20', amount: '350.00' }),
      r({ paidOn: '2026-11-27', amount: '350.00' }),
    ], corte);
    expect(e.cuotaDesde).toBe('2026-11-20');
    expect(e.desde).toBe('2026-10-02');
  });
});

describe('las semanas se cuentan una vez, aunque el recibo venga recargado', () => {
  it('el mismo recibo bajo dos `payrollDoc` es UNA semana', () => {
    const e = derivarEstadoDeAhorrador('0123', [
      r({ paidOn: '2026-06-19', payrollDoc: 'doc-A' }),
      r({ paidOn: '2026-06-19', payrollDoc: 'doc-B' }),
    ], '2026-06-19');
    expect(e.semanas).toBe(1);
  });
});

describe('el padrón', () => {
  // ⛔ Las fechas son VIEJAS a propósito. Con fechas cercanas a hoy, un padrón que midiera el
  // corte contra el reloj daría el mismo resultado que uno que lo mide contra el dato, y el caso
  // de abajo pasaría por casualidad. Medido: con un fixture de diciembre, esa mutación no se
  // ponía roja.
  const filas = [
    r({ employeeCode: 'A', paidOn: '2026-06-19', amount: '200.00' }),
    r({ employeeCode: 'B', paidOn: '2026-06-19', amount: '900.00' }),
    r({ employeeCode: 'C', paidOn: '2026-01-10', amount: '500.00' }),
  ];

  it('una entrada por persona, ordenada por lo más descontado', () => {
    const p = derivarPadronDeAhorradores(filas);
    expect(p.map((x) => x.employeeCode)).toEqual(['B', 'C', 'A']);
  });

  it('⛔ toma el corte del DATO, no del reloj ni de cada persona', () => {
    const p = derivarPadronDeAhorradores(filas);
    // El corte es 2026-06-19, la última semana del conjunto. Contra el reloj, A estaría inactivo.
    expect(p.find((x) => x.employeeCode === 'A')!.estado).toBe('ahorrando');
    expect(p.find((x) => x.employeeCode === 'A')!.diasSinDescuento).toBe(0);
    expect(p.find((x) => x.employeeCode === 'C')!.estado).toBe('inactivo');
  });

  it('sin renglones devuelve una lista vacía, no una fila en cero', () => {
    expect(derivarPadronDeAhorradores([])).toEqual([]);
  });
});

describe('[CAH.1.1] el umbral del estado vive en UN solo lugar', () => {
  // ⛔ Dos caminos lo usan: el que recorre renglones (el detalle de una persona) y el que recibe
  // la última fecha ya agregada por SQL (el padrón, 579 personas). Si el umbral se escribiera dos
  // veces, la lista y la ficha de la misma persona podrían decir estados distintos el mismo día.
  it('los tres estados, en sus bordes exactos', () => {
    expect(estadoPorDiasSinDescuento(0)).toBe('ahorrando');
    expect(estadoPorDiasSinDescuento(DIAS_PARA_SEGUIR_AHORRANDO)).toBe('ahorrando');
    expect(estadoPorDiasSinDescuento(DIAS_PARA_SEGUIR_AHORRANDO + 1)).toBe('pausado');
    expect(estadoPorDiasSinDescuento(DIAS_PARA_PAUSADO)).toBe('pausado');
    expect(estadoPorDiasSinDescuento(DIAS_PARA_PAUSADO + 1)).toBe('inactivo');
  });

  it('quien nunca tuvo un descuento es inactivo, no «ahorrando»', () => {
    // El derivador le pone MAX_SAFE_INTEGER a quien no tiene ninguna fecha. ⛔ Si el umbral se
    // invirtiera, 579 personas del padrón —incluidas las 4 que sólo abonaron préstamo y nunca
    // ahorraron— aparecerían como si siguieran ahorrando.
    expect(estadoPorDiasSinDescuento(Number.MAX_SAFE_INTEGER)).toBe('inactivo');
  });

  it('el derivador completo usa ESTA función, no una copia del umbral', () => {
    // Se compara el estado que sale del camino largo contra el que sale de la función, con los
    // mismos días. Si alguien vuelve a escribir el umbral dentro del derivador, esto se cae.
    for (const dias of [0, 21, 22, 90, 91, 365]) {
      const hasta = new Date(Date.UTC(2026, 0, 1) + dias * 86400000).toISOString().slice(0, 10);
      const e = derivarEstadoDeAhorrador(
        'E1',
        [r({ employeeCode: 'E1', conceptCode: CONCEPTO_AHORRO, amount: '100.00', paidOn: '2026-01-01' })],
        hasta,
      );
      expect(e.estado).toBe(estadoPorDiasSinDescuento(dias));
    }
  });
});
