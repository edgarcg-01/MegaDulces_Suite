import type { EstadoActa } from './modelo';
import { actaLegible, idsDelActa } from './recuento13.service';

/**
 * `[EA-C2]` El acta que ve el supervisor no lista identificadores internos: el anaquel va por su código y la persona por
 * su nombre. Es lo que tiene que leer para saber qué detiene el acta (condiciones 1 y 4).
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const A1 = '11111111-1111-4111-8111-111111111111';
const A2 = '22222222-2222-4222-8222-222222222222';
const P1 = '33333333-3333-4333-8333-333333333333';
const SIN = '44444444-4444-4444-8444-444444444444';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const acta = (d1: string, d4: string): EstadoActa => ({
  cumple: false,
  exactitud: { medida: false } as EstadoActa['exactitud'],
  condiciones: [
    { numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: false, detalle: d1 },
    { numero: 2, nombre: 'Nada pendiente', medida: false, cumple: false, detalle: 'no se puede medir con anaqueles abiertos' },
    { numero: 4, nombre: 'Nadie escalado con recuento pendiente', medida: false, cumple: false, detalle: d4 },
  ],
  excepciones_regla5: [],
});

describe('[EA-C2] el acta del panel, legible', () => {
  it('⛔ el anaquel por su código y la persona por su nombre, en orden: ningún identificador interno llega a la pantalla', () => {
    const nombres = new Map<string, string | null>([[A1, 'A01'], [A2, 'B07'], [P1, 'Ana Pérez']]);
    const a = actaLegible(acta(`abiertos: ${A2}, ${A1}`, `sin veredicto de muestra: ${P1}`), nombres);
    expect(a.condiciones.map((c) => c.detalle)).toEqual([
      'abiertos: A01, B07',
      'no se puede medir con anaqueles abiertos',
      'sin veredicto de muestra: Ana Pérez',
    ]);
    expect(a.condiciones.some((c) => UUID.test(c.detalle))).toBe(false);
  });

  it('lo que no tiene nombre se dice, no se publica el identificador', () => {
    const a = actaLegible(acta(`abiertos: ${SIN}`, `sin veredicto de muestra: ${SIN}`), new Map([[SIN, null]]));
    expect(a.condiciones[0].detalle).toBe('abiertos: (sin código)');
    expect(a.condiciones[2].detalle).toBe('sin veredicto de muestra: (sin nombre)');
  });

  it('una lista larga dice cuántos son y muestra los primeros, no cien códigos en un renglón', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `${String(i).repeat(8)}-0000-4000-8000-000000000000`);
    const nombres = new Map(ids.map((id, i) => [id, `R${i}`] as [string, string]));
    const a = actaLegible(acta(`abiertos: ${ids.join(', ')}`, '0 recuentos de escalados pendientes'), nombres);
    expect(a.condiciones[0].detalle).toBe('abiertos (9): R0, R1, R2, R3, R4, R5 y 3 más');
    expect(a.condiciones[2].detalle).toBe('0 recuentos de escalados pendientes');
  });

  it('CONTROL: el acta que entra no se toca (la usa el cierre), y lo demás pasa igual', () => {
    const entra = acta(`abiertos: ${A1}`, `sin veredicto de muestra: ${P1}`);
    const copia = JSON.parse(JSON.stringify(entra));
    const sale = actaLegible(entra, new Map([[A1, 'A01'], [P1, 'Ana']]));
    expect(entra).toEqual(copia);
    expect(sale.cumple).toBe(entra.cumple);
    expect(sale.exactitud).toEqual(entra.exactitud);
    expect(sale.condiciones.map((c) => [c.numero, c.medida, c.cumple])).toEqual(entra.condiciones.map((c) => [c.numero, c.medida, c.cumple]));
  });

  it('idsDelActa junta los identificadores de las condiciones 1 y 4, sin repetir', () => {
    expect(idsDelActa(acta(`abiertos: ${A1}, ${A2}`, `sin veredicto de muestra: ${P1}, ${A1}`)).sort()).toEqual([A1, A2, P1].sort());
    expect(idsDelActa(acta('todos cerrados', '0 recuentos de escalados pendientes'))).toEqual([]);
  });
});
