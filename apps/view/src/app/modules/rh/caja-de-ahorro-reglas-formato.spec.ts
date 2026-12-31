import { describe, expect, it } from 'vitest';
import type { ReglasDelPrestamoHttp, TasaDelPrestamoHttp, TopeDelPrestamoHttp } from '@megadulces/contracts';
import {
  cierreAbierto, faltaEnPalabras, fechaLarga, queLeFaltaAlCierre, filasDePlazos, historial, porciento, primerCampoDeLaTasa, queLeFaltaALaTasa,
  queLeFaltaAlTope, semanasTecleadas, tasaDelPlazoPrevia, tasaEnPalabras, tasaTecleada, comoSeFijo,
  topeEnPalabras, topeProgramado, topeVigente, type FormaDeTasa,
} from './caja-de-ahorro-reglas-formato';

/** `[CAH.1.4r]` Reglas del préstamo: datos de prueba con la forma del formato (0.4 % por semana). */
const tasa = (x: Partial<TasaDelPrestamoHttp> = {}): TasaDelPrestamoHttp => ({
  id: 't', condicion: 'socio', semanas: 10, tasaPct: '0.4000', base: 'semanal', tasaDelPlazoPct: '4.0000',
  desde: '2026-12-29', hasta: null, momento: 'vigente', autoridad: 'Dirección', referencia: null, ...x,
});
const tope = (x: Partial<TopeDelPrestamoHttp> = {}): TopeDelPrestamoHttp => ({
  id: 'l', maximoMinor: '1000000', desde: '2026-12-29', hasta: null, momento: 'vigente', autoridad: 'Dirección', referencia: null, ...x,
});
const reglas = (x: Partial<ReglasDelPrestamoHttp> = {}): ReglasDelPrestamoHttp => ({
  hoy: '2026-12-29', tasas: [], topes: [], cierres: [], faltaParaPrestar: [], ...x,
});
const forma = (x: Partial<FormaDeTasa> = {}): FormaDeTasa => ({
  condicion: 'socio', semanas: '10', tasa: '0.4', base: 'semanal', desde: '2026-12-29', autoridad: 'Dirección', ...x,
});

describe('palabras', () => {
  it('porciento quita los ceros de relleno', () => {
    expect(porciento('4.0000')).toBe('4 %');
    expect(porciento('0.4000')).toBe('0.4 %');
    expect(porciento('0.4500')).toBe('0.45 %');
    expect(porciento(null)).toBe('—');
  });
  it('la tasa se lee por todo el plazo, y dice cómo se fijó si fue por semana', () => {
    expect(tasaEnPalabras(tasa())).toBe('4 % del plazo');
    expect(comoSeFijo(tasa())).toBe('0.4 % por semana');
    expect(comoSeFijo(tasa({ base: 'del_plazo', tasaPct: '4.0000' }))).toBe('');
    expect(tasaEnPalabras(tasa({ tasaDelPlazoPct: null, base: 'anual' }))).toBe('—');
  });
  it('fechaLarga', () => {
    expect(fechaLarga('2026-12-29')).toBe('29 de diciembre de 2026');
    expect(fechaLarga(null)).toBe('—');
  });
  it('el tope dice que es por persona', () => {
    expect(topeEnPalabras(tope())).toMatch(/10,000\.00 por persona$/);
    expect(topeEnPalabras(null)).toBe('Sin tope');
  });
});

describe('filasDePlazos', () => {
  it('un renglón por plazo, de corto a largo, con socio y no socio', () => {
    const f = filasDePlazos(reglas({ tasas: [
      tasa({ id: 'a', semanas: 15 }), tasa({ id: 'b', semanas: 10 }),
      tasa({ id: 'c', semanas: 10, condicion: 'no_socio', tasaPct: '0.8000', tasaDelPlazoPct: '8.0000' }),
    ] }));
    expect(f.map((x) => x.semanas)).toEqual([10, 15]);
    expect(f[0].socio.vigente?.id).toBe('b');
    expect(f[0].noSocio.vigente?.id).toBe('c');
    expect(f[1].noSocio.vigente).toBeNull();
  });
  it('lo programado se muestra junto a lo vigente, y lo cerrado no', () => {
    const f = filasDePlazos(reglas({ tasas: [
      tasa({ id: 'v', hasta: '2027-01-31' }), tasa({ id: 'p', desde: '2027-02-01', momento: 'programada' }),
      tasa({ id: 'x', semanas: 25, momento: 'cerrada', hasta: '2026-12-01' }),
    ] }));
    expect(f).toHaveLength(1);
    expect(f[0].socio.vigente?.id).toBe('v');
    expect(f[0].socio.programada?.id).toBe('p');
  });
  it('sin reglas no hay renglones', () => {
    expect(filasDePlazos(null)).toEqual([]);
  });
});

describe('tope e historial', () => {
  it('separa el vigente del programado', () => {
    const r = reglas({ topes: [tope(), tope({ id: 'p', momento: 'programada', desde: '2027-03-01' })] });
    expect(topeVigente(r)?.id).toBe('l');
    expect(topeProgramado(r)?.id).toBe('p');
  });
  it('el historial trae lo cerrado, lo más reciente primero', () => {
    const h = historial(reglas({
      tasas: [tasa({ id: 'a', momento: 'cerrada', hasta: '2026-12-28' })],
      topes: [tope({ id: 'b', momento: 'cerrada', hasta: '2026-12-29' }), tope()],
    }));
    expect(h.map((x) => x.id)).toEqual(['b', 'a']);
    expect(h[1].que).toBe('Tasa a 10 semanas, socios');
  });
});

describe('lo que falta', () => {
  it('para prestar, en una línea', () => {
    expect(faltaEnPalabras(reglas({ faltaParaPrestar: ['el tope por persona', 'al menos una tasa para socios'] })))
      .toBe('Todavía no se puede prestar: falta el tope por persona y al menos una tasa para socios.');
    expect(faltaEnPalabras(reglas())).toBe('');
  });
  it('en la tasa, campo por campo, y el foco va al primero vacío', () => {
    expect(queLeFaltaALaTasa(forma({ semanas: '0' }))).toMatch(/plazo/);
    expect(queLeFaltaALaTasa(forma({ tasa: 'cuatro' }))).toMatch(/tasa/);
    expect(queLeFaltaALaTasa(forma({ desde: '' }))).toMatch(/día/);
    expect(queLeFaltaALaTasa(forma({ autoridad: ' ' }))).toMatch(/dictó/);
    expect(queLeFaltaALaTasa(forma())).toBe('');
    expect(primerCampoDeLaTasa(forma({ tasa: '' }))).toBe('rg-tasa');
    expect(primerCampoDeLaTasa(forma())).toBe('rg-guardar-tasa');
  });
  it('en el tope', () => {
    expect(queLeFaltaAlTope({ monto: '', desde: 'x', autoridad: 'x' })).toMatch(/monto/);
    expect(queLeFaltaAlTope({ monto: '10,000', desde: '2026-12-29', autoridad: 'Dirección' })).toBe('');
  });
});

describe('lo tecleado', () => {
  it('acepta la tasa con coma, espacios o signo de por ciento', () => {
    expect(tasaTecleada('0.4')).toBe('0.4');
    expect(tasaTecleada(' 0,40 % ')).toBe('0.40');
    expect(tasaTecleada('0.12345')).toBeNull();
    expect(tasaTecleada('')).toBeNull();
  });
  it('las semanas son enteras de 1 a 52', () => {
    expect(semanasTecleadas('10')).toBe(10);
    expect(semanasTecleadas('10.5')).toBeNull();
    expect(semanasTecleadas('53')).toBeNull();
  });
  it('la tasa de todo el plazo antes de guardar', () => {
    expect(tasaDelPlazoPrevia(forma())).toBe('4 % de todo el plazo');
    expect(tasaDelPlazoPrevia(forma({ semanas: '15' }))).toBe('6 % de todo el plazo');
    expect(tasaDelPlazoPrevia(forma({ base: 'del_plazo', tasa: '6' }))).toBe('6 % de todo el plazo');
    expect(tasaDelPlazoPrevia(forma({ tasa: '' }))).toBe('');
  });
});

describe('[CAH.1.4p] el cierre del ciclo', () => {
  const cierre = (year: number, ultimoSabado: string, enUso = false) => ({ id: String(year), year, ultimoSabado, autoridad: 'Finanzas', referencia: null, enUso });

  it('el ciclo abierto es el primer cierre que no ha pasado', () => {
    const r = reglas({ hoy: '2027-02-03', cierres: [cierre(2028, '2028-12-09'), cierre(2026, '2026-12-12'), cierre(2027, '2027-12-11')] });
    expect(cierreAbierto(r)?.year).toBe(2027);
    expect(cierreAbierto(reglas({ hoy: '2027-02-03', cierres: [cierre(2026, '2026-12-12')] }))).toBeNull();
    expect(cierreAbierto(null)).toBeNull();
  });

  it.each([
    [{ year: '27', ultimoSabado: '2027-12-11', autoridad: 'F' }, 'Escribe el año del ciclo.'],
    [{ year: '2027', ultimoSabado: '', autoridad: 'F' }, 'Escribe el último sábado con descuento.'],
    [{ year: '2027', ultimoSabado: '2027-12-10', autoridad: 'F' }, 'El último descuento cae en sábado.'],
    [{ year: '2028', ultimoSabado: '2027-12-11', autoridad: 'F' }, 'El sábado tiene que ser del mismo año del ciclo.'],
    [{ year: '2027', ultimoSabado: '2027-12-11', autoridad: ' ' }, 'Escribe quién lo dictó.'],
    [{ year: '2027', ultimoSabado: '2027-12-11', autoridad: 'Finanzas' }, ''],
  ])('%o', (f, esperado) => {
    expect(queLeFaltaAlCierre(f)).toBe(esperado);
  });
});
