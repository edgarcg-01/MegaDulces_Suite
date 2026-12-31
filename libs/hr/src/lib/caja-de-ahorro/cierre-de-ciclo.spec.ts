import { calcularCierre, motivoParaNoCerrar, rendimientoDelCiclo, repartirRendimiento, type CuentasDelCorte, type SocioAlCorte } from './cierre-de-ciclo';

/**
 * `[CAH.1.5]` El cierre del ciclo. Lo que puede estar mal sin verse: repartir un centavo de más o de
 * menos, repartir deuda que nadie ha cobrado, que el orden de llegada cambie quién se lleva el
 * centavo, pedirle al fondo más de lo que tiene, o abrir el cierre con una semana sin registrar.
 */
const socio = (empleado: string, ahorro: number, pendiente = 0, nombre = empleado): SocioAlCorte =>
  ({ empleado, nombre, ahorroMinor: BigInt(ahorro), pendienteMinor: BigInt(pendiente) });
const CORTE: CuentasDelCorte = {
  saldoDelBancoMinor: 1_100_000n, retenidoNoEnviadoMinor: 50_000n, fondoDebeALaEmpresaMinor: 20_000n, explicadoPorPrestamosMinor: 200_000n,
};
const SOCIOS = [socio('A', 600_000), socio('B', 400_000, 100_000), socio('C', 30_000, 50_000)];

describe('[CAH.1.5] cuánto rindió el fondo', () => {
  it('lo que tiene: banco + retenido − lo que debe a la empresa + lo que le deben y su ahorro cubre', () => {
    const r = rendimientoDelCiclo(CORTE, SOCIOS);
    expect(r.ahorradoMinor).toBe(1_030_000n);
    expect(r.tieneMinor).toBe(1_100_000n + 50_000n - 20_000n + 0n + 100_000n + 30_000n);
    expect(r.rendimientoMinor).toBe(230_000n);
  });

  it('⛔ lo que alguien debe más allá de su ahorro NO se reparte: queda aparte', () => {
    const r = rendimientoDelCiclo(CORTE, SOCIOS);
    expect(r.noRepartibleMinor).toBe(20_000n);
    expect(r.diferenciaMinor).toBe(230_000n + 20_000n - 200_000n);
  });

  it('⛔ no acepta negativos ni un banco en negativo', () => {
    expect(() => rendimientoDelCiclo({ ...CORTE, saldoDelBancoMinor: -1n }, SOCIOS)).toThrow(/negativo/);
    expect(() => rendimientoDelCiclo({ ...CORTE, fondoDebeALaEmpresaMinor: -1n }, SOCIOS)).toThrow(/negativo/);
    expect(() => rendimientoDelCiclo(CORTE, [socio('X', -1)])).toThrow(/negativo/);
  });
});

describe('[CAH.1.5] el reparto a prorrata, al centavo', () => {
  it('⭐ la suma de las partes es el rendimiento exacto, y cada parte está a menos de un centavo de la exacta', () => {
    const p = repartirRendimiento(230_000n, SOCIOS);
    expect([...p.values()].reduce((a, b) => a + b, 0n)).toBe(230_000n);
    for (const s of SOCIOS) {
      const exacta = (230_000 * Number(s.ahorroMinor)) / 1_030_000;
      expect(Math.abs(Number(p.get(s.empleado)) - exacta)).toBeLessThan(1);
    }
  });

  it('⛔ el centavo que sobra no depende del orden de llegada: empate, al número menor', () => {
    const a = repartirRendimiento(100n, [socio('B', 1), socio('A', 1), socio('C', 1)]);
    const b = repartirRendimiento(100n, [socio('C', 1), socio('A', 1), socio('B', 1)]);
    expect([a.get('A'), a.get('B'), a.get('C')]).toEqual([34n, 33n, 33n]);
    expect(b).toEqual(a);
  });

  it('el residuo mayor se lleva el centavo, y quien no ahorró no recibe nada', () => {
    const p = repartirRendimiento(10n, [socio('A', 2), socio('B', 1), socio('Z', 0)]);
    expect([p.get('A'), p.get('B'), p.get('Z')]).toEqual([7n, 3n, 0n]);
  });

  it('⛔ un rendimiento negativo no se reparte', () => {
    expect(() => repartirRendimiento(-1n, SOCIOS)).toThrow(/Finanzas/);
  });
});

describe('[CAH.1.5] lo que se le entrega a cada quien y lo que regresa el fondo', () => {
  const c = calcularCierre(CORTE, SOCIOS);
  const de = (e: string) => c.entregas.find((x) => x.empleado === e)!;

  it('ahorro + parte − préstamo; lo que no alcanza queda como falta', () => {
    expect(de('A').compensadoMinor).toBe(0n);
    expect(de('A').aEntregarMinor).toBe(600_000n + de('A').parteMinor);
    expect(de('B').compensadoMinor).toBe(100_000n);
    expect(de('B').aEntregarMinor).toBe(400_000n + de('B').parteMinor - 100_000n);
    expect(de('C').compensadoMinor).toBe(30_000n + de('C').parteMinor);
    expect(de('C').aEntregarMinor).toBe(0n);
    expect(de('C').faltaMinor).toBe(50_000n - 30_000n - de('C').parteMinor);
  });

  it('⭐ lo que regresa el fondo = lo que se entrega + lo que debe a la empresa − lo que ella retuvo, y nunca más que su banco', () => {
    expect(c.regresoMinor).toBe(c.aEntregarMinor + 20_000n - 50_000n);
    expect(c.regresoMinor <= CORTE.saldoDelBancoMinor).toBe(true);
    // lo que queda en el fondo es exactamente lo que se cobró de deuda con la parte del rendimiento
    expect(CORTE.saldoDelBancoMinor - c.regresoMinor).toBe(de('C').parteMinor);
  });

  it('cada peso, una explicación: entregado + cobrado = ahorrado + rendimiento', () => {
    expect(c.aEntregarMinor + c.compensadoMinor).toBe(c.rendimiento.ahorradoMinor + c.rendimiento.rendimientoMinor);
  });

  it('⛔ la misma persona dos veces no se cierra', () => {
    expect(() => calcularCierre(CORTE, [socio('A', 1), socio('A', 2)])).toThrow(/dos veces/);
  });

  it('el resultado no depende del orden de llegada', () => {
    expect(calcularCierre(CORTE, [...SOCIOS].reverse())).toEqual(c);
  });
});

describe('[CAH.1.5] cuándo no se puede cerrar', () => {
  const base = { hoy: '2027-12-20', ultimaSemanaDelCiclo: '2027-12-11', semanasSinRegistrar: [], bajasPorEntregar: [], prestamosPorEntregar: [] };
  const ok = calcularCierre(CORTE, SOCIOS);

  it('se puede con todo en orden', () => {
    expect(motivoParaNoCerrar(base, ok)).toBeNull();
    expect(motivoParaNoCerrar(base, null)).toBeNull();
  });

  it('⛔ antes de que se pague la última semana del ciclo', () => {
    expect(motivoParaNoCerrar({ ...base, hoy: '2027-12-16' }, ok)?.motivo).toBe('ciclo_sin_terminar');
    expect(motivoParaNoCerrar({ ...base, hoy: '2027-12-17' }, ok)).toBeNull();
  });

  it('⛔ con semanas sin registrar, bajas por entregar o préstamos por entregar, en ese orden', () => {
    const todo = { ...base, semanasSinRegistrar: ['2027-12-04'], bajasPorEntregar: ['BCA-2027-0001'], prestamosPorEntregar: ['PCA-2027-0009'] };
    expect(motivoParaNoCerrar(todo, ok)?.motivo).toBe('semanas_sin_registrar');
    expect(motivoParaNoCerrar({ ...todo, semanasSinRegistrar: [] }, ok)?.razon).toContain('BCA-2027-0001');
    expect(motivoParaNoCerrar({ ...base, prestamosPorEntregar: ['P1', 'P2', 'P3', 'P4'] }, ok)?.razon).toContain('P1, P2, P3 y 1 más');
  });

  it('⛔ con un préstamo cuyo saldo todavía no se sabe', () => {
    expect(motivoParaNoCerrar({ ...base, prestamosPorAclarar: ['PCA-2027-0003'] }, ok)?.motivo).toBe('prestamos_por_aclarar');
    expect(motivoParaNoCerrar({ ...base, prestamosPorAclarar: [] }, ok)).toBeNull();
  });

  it('⛔ sin ahorro, con rendimiento negativo o con un regreso negativo', () => {
    expect(motivoParaNoCerrar(base, calcularCierre(CORTE, [socio('A', 0)]))?.motivo).toBe('sin_socios');
    const negativo = { ...ok, rendimiento: { ...ok.rendimiento, rendimientoMinor: -1n } };
    expect(motivoParaNoCerrar(base, negativo)?.motivo).toBe('rendimiento_negativo');
    expect(motivoParaNoCerrar(base, { ...ok, regresoMinor: -1n })?.motivo).toBe('regreso_negativo');
  });
});
