import type {
  LibroDeCajaDeAhorroHttp, LibroDelAhorradorHttp, MovimientoEnElLibroHttp, PersonaEnElLibroHttp,
} from '@megadulces/contracts';
import {
  cuadreEnPalabras, movimientosPorCuenta, registradoDelSocio, semanasEnPalabras, todoCuadra,
} from './caja-de-ahorro-libro-formato';

/**
 * `[CAH.2.4]` Lo que «Socios» dice de lo registrado. Cada caso es una manera de mentir sin que
 * se note mirando la pantalla con datos que cuadran.
 */
const persona = (x: Partial<PersonaEnElLibroHttp> = {}): PersonaEnElLibroHttp => ({
  employeeCode: 'E100', nombre: 'Ana Ruiz', ahorradoMinor: '100000', abonadoAlPrestamoMinor: '0',
  semanas: 2, ultimaSemana: '2023-03-11', enReciboMinor: '100000', cuadraConRecibo: true,
  diferenciaConReciboMinor: '0', cuadraConAsientos: true, ...x,
});
const ok = { cuadra: true, diferenciaMinor: '0', explicacion: 'x' } as const;
const libro = (x: Partial<LibroDeCajaDeAhorroHttp> = {}): LibroDeCajaDeAhorroHttp => ({
  personas: [persona()], ahorradoMinor: '100000', abonadoAlPrestamoMinor: '0',
  retenidoNoEnviadoMinor: '100000', asientosVivos: 2, semanasRegistradas: 2, ultimaSemana: '2023-03-11',
  controles: { cuentasContraAsientos: ok, sumaCero: ok, reciboContraLibro: ok },
  envioAlBancoRegistrado: false, adeudoDePrestamoMedido: false, ...x,
});
const mov = (x: Partial<MovimientoEnElLibroHttp> = {}): MovimientoEnElLibroHttp => ({
  entryId: 'a1', seq: '1', tipo: 'semana', semana: '2023-03-04', concepto: '056', cuenta: 'ahorro',
  centavos: '50000', acumuladoMinor: '50000', registradoEl: '2026-12-16', deshechoPor: null,
  deshaceA: null, motivo: null, recibos: ['1234'], ...x,
});

describe('[CAH.2.4] cómo se dice lo registrado en Socios', () => {
  it('con los tres controles en verde, todo cuadra', () => {
    expect(todoCuadra(libro())).toBe(true);
    expect(cuadreEnPalabras(libro()).map((c) => c.cuadra)).toEqual([true, true, true]);
  });

  it('⛔ un control que NO aplica no cuenta como «todo cuadra», y dice por qué', () => {
    const l = libro({ controles: { cuentasContraAsientos: ok, reciboContraLibro: ok,
      sumaCero: { cuadra: null, diferenciaMinor: '500', explicacion: 'no aplica' } } });
    expect(todoCuadra(l)).toBe(false);
    const r = cuadreEnPalabras(l)[2];
    expect(r.cuadra).toBeNull();
    expect(r.texto).toContain('no se compara');
  });

  it('la diferencia con el recibo se dice en pesos y sin signo', () => {
    const l = libro({ controles: { cuentasContraAsientos: ok, sumaCero: ok,
      reciboContraLibro: { cuadra: false, diferenciaMinor: '-2550', explicacion: 'x' } } });
    expect(cuadreEnPalabras(l)[0].texto).toContain('difieren $25.50');
  });

  it('⛔ el cuadre no habla el idioma del libro', () => {
    const malos = libro({ controles: {
      cuentasContraAsientos: { cuadra: false, diferenciaMinor: '1', explicacion: 'x' },
      sumaCero: { cuadra: false, diferenciaMinor: '1', explicacion: 'x' },
      reciboContraLibro: { cuadra: false, diferenciaMinor: '1', explicacion: 'x' } } });
    for (const l of [libro(), malos]) {
      for (const c of cuadreEnPalabras(l)) expect(c.texto).not.toMatch(/asiento|libro|saldo|acto/i);
    }
  });

  it('la columna dice lo registrado del socio', () => {
    expect(registradoDelSocio(libro(), 'E100')).toEqual({ texto: '$1,000.00', noCuadra: false });
  });

  it('⛔ sin lectura, o sin cuenta, la columna dice «—» y NO $0.00', () => {
    expect(registradoDelSocio(null, 'E100').texto).toBe('—');
    expect(registradoDelSocio(libro(), 'E999').texto).toBe('—');
  });

  it('una cuenta en cero SÍ se dice $0.00: ésa es una medición', () => {
    const l = libro({ personas: [persona({ ahorradoMinor: '0' })] });
    expect(registradoDelSocio(l, 'E100').texto).toBe('$0.00');
  });

  it('⭐ el socio cuya cuenta no cuadra con el recibo se señala en su fila', () => {
    const l = libro({ personas: [persona({ cuadraConRecibo: false })] });
    expect(registradoDelSocio(l, 'E100').noCuadra).toBe(true);
    const l2 = libro({ personas: [persona({ cuadraConAsientos: false })] });
    expect(registradoDelSocio(l2, 'E100').noCuadra).toBe(true);
  });

  it('las semanas registradas, en palabras; sin ninguna, nada', () => {
    expect(semanasEnPalabras(libro())).toBe('2 semanas registradas, la última del 11 al 17 de marzo');
    expect(semanasEnPalabras(libro({ semanasRegistradas: 1 }))).toMatch(/^1 semana registrada,/);
    expect(semanasEnPalabras(libro({ semanasRegistradas: 0, ultimaSemana: null }))).toBe('');
  });

  describe('los movimientos de un socio', () => {
    const del = (movimientos: MovimientoEnElLibroHttp[]): LibroDelAhorradorHttp => ({
      employeeCode: 'E100', nombre: 'Ana Ruiz', tieneCuentas: true, ahorradoMinor: '0',
      abonadoAlPrestamoMinor: '0', movimientos, adeudoDePrestamoMedido: false,
    });

    it('⛔ van en DOS listas: el acumulado de cada una es el de su cuenta', () => {
      const r = movimientosPorCuenta(del([
        mov({ entryId: 'a1', cuenta: 'ahorro', acumuladoMinor: '50000' }),
        mov({ entryId: 'p1', cuenta: 'prestamo', concepto: '057', centavos: '3000', acumuladoMinor: '3000' }),
        mov({ entryId: 'a2', cuenta: 'ahorro', semana: '2023-03-11', acumuladoMinor: '100000' }),
      ]));
      expect(r.ahorro.map((m) => m.queda)).toEqual(['$500.00', '$1,000.00']);
      expect(r.prestamo.map((m) => [m.que, m.queda])).toEqual([['Abono al préstamo', '$30.00']]);
    });

    it('la semana deshecha lo dice, y la reversa dice por qué y resta', () => {
      const r = movimientosPorCuenta(del([
        mov({ entryId: 'a1', deshechoPor: 'r1' }),
        mov({ entryId: 'r1', tipo: 'reversa', centavos: '-50000', acumuladoMinor: '0',
          deshaceA: 'a1', motivo: 'Se registró dos veces' }),
      ]));
      expect(r.ahorro[0]).toMatchObject({ que: 'Ahorro de la semana', nota: 'Se deshizo después', deshecho: true });
      expect(r.ahorro[1]).toMatchObject({
        que: 'Se deshizo la semana', nota: 'Por qué: Se registró dos veces', importe: '-$500.00',
        queda: '$0.00', deshecho: false,
      });
    });

    it('cada renglón dice de qué recibo salió, y su semana en palabras', () => {
      const [m] = movimientosPorCuenta(del([mov({ recibos: ['1234', '1240'] })])).ahorro;
      expect(m.recibos).toBe('Recibo 1234, 1240');
      expect(m.semana).toBe('Del 4 al 10 de marzo');
    });
  });
});
