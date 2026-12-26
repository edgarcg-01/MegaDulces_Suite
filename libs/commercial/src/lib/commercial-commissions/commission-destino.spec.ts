import { BadRequestException } from '@nestjs/common';
import { avisoDeAno, normalizarDestino, sucursalValida, type GuardarDestino } from './commission-destino.service';

const base = (o: Partial<GuardarDestino> = {}): GuardarDestino => ({
  group_key: 'Padre Hidalgo|ruta_directa', sucursal: '01', project_code: '1-20-26-02', department_code: '1-01-10-20',
  idempotency_key: '11111111-2222-4333-8444-555555555555', ...o,
});

describe('[RD.C2.6] a dónde va una solicitud: lo que se acepta', () => {
  it('normaliza espacios y la nota vacía a null', () => {
    const d = normalizarDestino(base({ project_code: ' 1-20-26-02 ', note: '  ' }));
    expect(d.project_code).toBe('1-20-26-02');
    expect(d.note).toBeNull();
  });

  it('la sucursal es un código de Kepler de dos dígitos; un nombre o un número suelto se rechaza', () => {
    expect(sucursalValida('06')).toBe('06');
    expect(() => sucursalValida('6')).toThrow(BadRequestException);
    expect(() => sucursalValida('Canindo')).toThrow(BadRequestException);
    expect(() => normalizarDestino(base({ sucursal: '' }))).toThrow(BadRequestException);
  });

  it('sin proyecto, sin departamento o sin llave de idempotencia no se guarda', () => {
    expect(() => normalizarDestino(base({ project_code: '' }))).toThrow(BadRequestException);
    expect(() => normalizarDestino(base({ department_code: '   ' }))).toThrow(BadRequestException);
    expect(() => normalizarDestino(base({ idempotency_key: 'no-es-uuid' }))).toThrow(BadRequestException);
  });

  it('una nota de más de 500 letras se rechaza', () => {
    expect(() => normalizarDestino(base({ note: 'x'.repeat(501) }))).toThrow(BadRequestException);
  });
});

describe('[RD.C2.6] el año del presupuesto contra la fecha de pago', () => {
  // Testigo: en prod la catorcena 25 se pagó el 2026-12-19 y la 26 se paga el 2027-01-02.
  it('un presupuesto 2026 sirve para la catorcena que se paga en 2026', () => {
    expect(avisoDeAno('1-20-26-02', '2026-12-19')).toBeNull();
  });

  it('el mismo presupuesto 2026 en la catorcena que se paga en enero de 2027 avisa que Kepler la rechazaría', () => {
    const a = avisoDeAno('1-20-26-02', '2027-01-02');
    expect(a).toMatch(/2026/);
    expect(a).toMatch(/2027/);
    expect(a).toMatch(/Kepler la rechazaría/);
  });

  it('un código que no tiene forma de presupuesto no se juzga por el año', () => {
    expect(avisoDeAno('GENERAL', '2027-01-02')).toBeNull();
  });
});
