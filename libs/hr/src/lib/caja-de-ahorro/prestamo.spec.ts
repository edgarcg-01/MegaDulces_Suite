import {
  cotizar, estadoDelPrestamo, liquidarAnticipado, pctAPpm, sumarSemanas, terminoVigente,
  type Cotizacion, type TerminoDePrestamo,
} from './prestamo';

/**
 * `[CAH.1.4]` C1 — el préstamo. Cada valor esperado es una cuenta a mano con las fórmulas de la hoja
 * PRESTAMO del formato (hechos 111–113): `tasa = plazo × 0.4 %` al socio y `× 0.8 %` a quien no lo es,
 * `interés = importe × tasa`, `total = importe + interés + cobro del cheque`, abono = `total / plazo`.
 * Las tasas son las del formato; Dirección todavía las ratifica (D3), por eso aquí son datos de prueba.
 */
const termino = (x: Partial<TerminoDePrestamo> = {}): TerminoDePrestamo => ({
  condicion: 'socio', weeks: 10, ratePct: '0.4000', rateBasis: 'semanal', validFrom: '2027-01-01', validTo: null, ...x,
});
const TERMINOS: TerminoDePrestamo[] = [10, 15, 20, 25].flatMap((weeks) => [
  termino({ weeks }),
  termino({ weeks, condicion: 'no_socio', ratePct: '0.8000' }),
]);
const contexto = (x: Partial<Parameters<typeof cotizar>[1]> = {}) => ({
  terminos: TERMINOS, cierreDelCiclo: '2027-12-11', disponibleMinor: 50_000_000n, ...x,
});
const solicitud = (x: Partial<Parameters<typeof cotizar>[0]> = {}) => ({
  condicion: 'socio' as const, weeks: 10, importeMinor: 1_000_000n, cobroChequeMinor: 0n,
  otorgadoEl: '2027-02-03', primerAbono: '2027-02-06', ...x,
});
const ok = (r: ReturnType<typeof cotizar>): Cotizacion => {
  if (!r.ok) throw new Error(`se esperaba cotización y salió ${r.motivo}: ${r.razon}`);
  return r.valor;
};
const suma = (c: Cotizacion) => c.calendario.reduce((s, a) => s + a.importeMinor, 0n);

describe('[CAH.1.4] la tasa viaja exacta, sin flotantes', () => {
  it('por ciento → ppm', () => {
    expect(pctAPpm('0.4000')).toBe(4_000n);
    expect(pctAPpm('0.4')).toBe(4_000n);
    expect(pctAPpm('4')).toBe(40_000n);
    expect(pctAPpm('0.0001')).toBe(1n);
  });
  it('⛔ lo que no es una tasa no se adivina', () => {
    expect(pctAPpm('0.4.0')).toBeNull();
    expect(pctAPpm('0.40001')).toBeNull();
    expect(pctAPpm('-1')).toBeNull();
    expect(pctAPpm('')).toBeNull();
  });
  it('las semanas se suman en calendario', () => {
    expect(sumarSemanas('2027-02-06', 9)).toBe('2027-04-10');
    expect(sumarSemanas('2027-07-03', 24)).toBe('2027-12-18');
  });
});

describe('[CAH.1.4] cotizar con las reglas del formato', () => {
  it('socio, 10 semanas, $10,000.00: 4 % de interés, $10,400.00 en diez abonos de $1,040.00', () => {
    const c = ok(cotizar(solicitud(), contexto()));
    expect(c.tasaDelPlazoPpm).toBe(40_000n);
    expect(c.interesMinor).toBe(40_000n);
    expect(c.totalMinor).toBe(1_040_000n);
    expect(c.calendario.map((a) => a.importeMinor)).toEqual(Array(10).fill(104_000n));
  });

  it('quien no es socio paga el doble: 8 % en 10 semanas', () => {
    const c = ok(cotizar(solicitud({ condicion: 'no_socio' }), contexto()));
    expect(c.interesMinor).toBe(80_000n);
    expect(c.totalMinor).toBe(1_080_000n);
  });

  it('15 semanas, $7,777.77 y $15.00 de cheque: interés $466.67 (466.6662 redondeado), total $8,259.44', () => {
    const c = ok(cotizar(solicitud({ weeks: 15, importeMinor: 777_777n, cobroChequeMinor: 1_500n }), contexto()));
    expect(c.interesMinor).toBe(46_667n);
    expect(c.totalMinor).toBe(825_944n);
    // 825,944 / 15 = 55,062 resto 14: catorce abonos de $550.63 y uno de $550.62.
    expect(c.calendario.filter((a) => a.importeMinor === 55_063n)).toHaveLength(14);
    expect(c.calendario[14].importeMinor).toBe(55_062n);
    expect(suma(c)).toBe(c.totalMinor);
  });

  it('la tasa del plazo y la semanal son la misma regla (hecho 112: 6 % en 15 semanas = 0.4 % × 15)', () => {
    const delPlazo = [termino({ weeks: 15, ratePct: '6', rateBasis: 'del_plazo' })];
    const a = ok(cotizar(solicitud({ weeks: 15 }), contexto()));
    const b = ok(cotizar(solicitud({ weeks: 15 }), contexto({ terminos: delPlazo })));
    expect(b.interesMinor).toBe(a.interesMinor);
  });

  it('⭐ el calendario empieza en el primer abono, no en la semana 1 del año (el formato sí)', () => {
    const c = ok(cotizar(solicitud(), contexto()));
    expect(c.calendario[0].sabado).toBe('2027-02-06');
    expect(c.ultimoAbono).toBe('2027-04-10');
  });

  it('la tasa la decide el día en que se otorga', () => {
    const terminos = [
      termino({ validTo: '2027-02-28' }),
      termino({ ratePct: '0.5000', validFrom: '2027-03-01' }),
    ];
    expect(ok(cotizar(solicitud({ otorgadoEl: '2027-02-28', primerAbono: '2027-03-06' }), contexto({ terminos }))).interesMinor).toBe(40_000n);
    expect(ok(cotizar(solicitud({ otorgadoEl: '2027-03-01', primerAbono: '2027-03-06' }), contexto({ terminos }))).interesMinor).toBe(50_000n);
  });
});

describe('[CAH.1.4] lo que frena', () => {
  const motivo = (r: ReturnType<typeof cotizar>) => (r.ok ? 'ok' : r.motivo);

  it('⛔ un préstamo que pasa del cierre de diciembre no se da; el que termina justo en el cierre, sí', () => {
    const s = solicitud({ weeks: 25, otorgadoEl: '2027-07-01', primerAbono: '2027-07-03' });
    expect(motivo(cotizar(s, contexto({ cierreDelCiclo: '2027-12-11' })))).toBe('pasa_del_cierre');
    expect(motivo(cotizar(s, contexto({ cierreDelCiclo: '2027-12-18' })))).toBe('ok');
  });

  it('⛔ no se presta más de lo que hay en el fondo; exactamente lo que hay, sí', () => {
    expect(motivo(cotizar(solicitud(), contexto({ disponibleMinor: 999_999n })))).toBe('sin_fondo');
    expect(motivo(cotizar(solicitud(), contexto({ disponibleMinor: 1_000_000n })))).toBe('ok');
  });

  it('⛔ sin tasa vigente para ese plazo, condición o fecha, no hay préstamo', () => {
    expect(motivo(cotizar(solicitud({ weeks: 12 }), contexto()))).toBe('sin_termino_vigente');
    expect(motivo(cotizar(solicitud({ otorgadoEl: '2026-12-31', primerAbono: '2027-01-02' }), contexto()))).toBe('sin_termino_vigente');
    expect(motivo(cotizar(solicitud(), contexto({ terminos: [termino({ condicion: 'no_socio' })] })))).toBe('sin_termino_vigente');
  });

  it('⛔ dos tasas vigentes a la vez no se resuelven eligiendo una', () => {
    const terminos = [termino(), termino({ ratePct: '0.5000' })];
    expect(motivo(cotizar(solicitud(), contexto({ terminos })))).toBe('dos_terminos_vigentes');
    expect(terminoVigente(terminos, 'socio', 10, '2027-02-03').ok).toBe(false);
  });

  it('⛔ una tasa anual no se convierte a semanas por su cuenta', () => {
    const terminos = [termino({ rateBasis: 'anual', ratePct: '20' })];
    expect(motivo(cotizar(solicitud(), contexto({ terminos })))).toBe('base_no_soportada');
  });

  it('⛔ importe en cero, cobro negativo o fechas mal formadas', () => {
    expect(motivo(cotizar(solicitud({ importeMinor: 0n }), contexto()))).toBe('importe_invalido');
    expect(motivo(cotizar(solicitud({ cobroChequeMinor: -1n }), contexto()))).toBe('cobro_invalido');
    expect(motivo(cotizar(solicitud({ otorgadoEl: '2027-02-30' }), contexto()))).toBe('fecha_invalida');
    expect(motivo(cotizar(solicitud({ primerAbono: '2027-01-30' }), contexto()))).toBe('fecha_invalida');
  });
});

describe('[CAH.1.4] el reparto de abonos, como propiedad', () => {
  it('para cualquier total y plazo: suma exacta, ninguno negativo, nunca más de un centavo de diferencia', () => {
    for (const weeks of [10, 15, 20, 25]) {
      for (let k = 0; k < 400; k++) {
        // Importes de un centavo a ~$100,000, repartidos sin azar para que la prueba se repita igual.
        const importeMinor = BigInt(1 + ((k * 7_919 + weeks * 104_729) % 10_000_000));
        const cobroChequeMinor = BigInt(k % 3 === 0 ? 1_500 : 0);
        const c = ok(cotizar(solicitud({ weeks, importeMinor, cobroChequeMinor }), contexto()));
        const montos = c.calendario.map((a) => a.importeMinor);
        expect(suma(c)).toBe(c.totalMinor);
        expect(montos.every((m) => m >= 0n)).toBe(true);
        const max = montos.reduce((a, b) => (b > a ? b : a));
        const min = montos.reduce((a, b) => (b < a ? b : a));
        expect(max - min <= 1n).toBe(true);
        expect(c.calendario).toHaveLength(weeks);
      }
    }
  });

  it('⛔ con un total menor que el plazo ningún abono sale negativo', () => {
    const c = ok(cotizar(solicitud({ weeks: 25, importeMinor: 3n }), contexto()));
    expect(suma(c)).toBe(c.totalMinor);
    expect(c.calendario.every((a) => a.importeMinor >= 0n)).toBe(true);
  });
});

describe('[CAH.1.4] cómo va, contra lo que el recibo cobró', () => {
  const c = ok(cotizar(solicitud(), contexto()));
  const cobro = (sabado: string, importeMinor = 104_000n) => ({ sabado, importeMinor });
  const tres = [cobro('2027-02-06'), cobro('2027-02-13'), cobro('2027-02-20')];

  it('tres abonos cobrados: pendiente $7,280.00 = total − abonado (el formato restaba del interés)', () => {
    const e = estadoDelPrestamo(c, tres, '2027-02-20');
    expect(e.abonadoMinor).toBe(312_000n);
    expect(e.pendienteMinor).toBe(728_000n);
    expect(e.atrasoMinor).toBe(0n);
    expect(e.abonosRestantes).toBe(7);
    expect(e.saldado).toBe(false);
  });

  it('⛔ lo que el recibo no cobró es atraso, no se supone pagado', () => {
    const e = estadoDelPrestamo(c, tres.slice(0, 2), '2027-02-20');
    expect(e.atrasoMinor).toBe(104_000n);
    expect(e.pendienteMinor).toBe(832_000n);
  });

  it('un cobro con fecha posterior al corte no cuenta todavía', () => {
    expect(estadoDelPrestamo(c, tres, '2027-02-13').abonadoMinor).toBe(208_000n);
  });

  it('cobrado de más después de saldar: pendiente cero y el sobrepago se dice', () => {
    const once = [...Array(10).keys()].map((i) => cobro(sumarSemanas('2027-02-06', i))).concat(cobro('2027-04-17'));
    const e = estadoDelPrestamo(c, once, '2027-04-17');
    expect(e.saldado).toBe(true);
    expect(e.pendienteMinor).toBe(0n);
    expect(e.sobrepagoMinor).toBe(104_000n);
  });
});

describe('[CAH.1.4] saldar antes de tiempo', () => {
  const c = ok(cotizar(solicitud(), contexto()));
  const tres = ['2027-02-06', '2027-02-13', '2027-02-20'].map((sabado) => ({ sabado, importeMinor: 104_000n }));

  it('con bonificación: se descuenta el interés de las 7 semanas que no corrieron ($280.00)', () => {
    const l = liquidarAnticipado(c, tres, '2027-02-20', { bonificarInteresNoCorrido: true });
    expect(l.interesNoCorridoMinor).toBe(28_000n);
    expect(l.aPagarMinor).toBe(700_000n);
  });

  it('sin bonificación (la regla no está decidida): se paga todo lo pendiente', () => {
    const l = liquidarAnticipado(c, tres, '2027-02-20', { bonificarInteresNoCorrido: false });
    expect(l.bonificacionMinor).toBe(0n);
    expect(l.aPagarMinor).toBe(728_000n);
  });

  it('⛔ la bonificación nunca deja a pagar menos de cero (adelantó casi todo: debe $100.00, el interés no corrido es $280.00)', () => {
    const adelanto = [{ sabado: '2027-02-20', importeMinor: 1_030_000n }];
    const l = liquidarAnticipado(c, adelanto, '2027-02-20', { bonificarInteresNoCorrido: true });
    expect(l.pendienteMinor).toBe(10_000n);
    expect(l.bonificacionMinor).toBe(10_000n);
    expect(l.aPagarMinor).toBe(0n);
  });
});
