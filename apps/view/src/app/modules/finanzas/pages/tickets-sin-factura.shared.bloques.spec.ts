import { describe, expect, it } from 'vitest';
import type { DiaSinFacturaDto } from '@megadulces/contracts';
import { avisoDeBloques, bloquesDelRango, fechasDeBloques, juntarBloques, textoDeRango } from './tickets-sin-factura.shared';

/** `[CSU.35b]` Los días llegan por bloques: cómo se juntan y qué se dice mientras falta uno. */
const HOY = '2026-12-29';
const dia = (fecha: string, tickets: number, importe: number): DiaSinFacturaDto => ({ fecha, por_clase: { convertible: { tickets, importe } }, conversion: {} });

describe('[CSU.35b] juntar los bloques que ya llegaron', () => {
  it('los días en orden y cada clase sumada en centavos (0.1 + 0.2 no da 0.30000000000000004)', () => {
    const hoy = { por_clase: { convertible: { tickets: 1, importe: 0.1 }, reciente: { tickets: 2, importe: 5 } }, dias: [dia('2026-12-29', 1, 0.1)] };
    const mes = { por_clase: { convertible: { tickets: 3, importe: 0.2 } }, dias: [dia('2026-12-01', 3, 0.2)] };
    const r = juntarBloques([hoy, mes]);
    expect(r.dias.map((d) => d.fecha)).toEqual(['2026-12-01', '2026-12-29']);
    // Lo de fecha posterior a hoy no vive en ningún día: sólo aquí se conserva.
    expect(r.por_clase).toEqual({ convertible: { tickets: 4, importe: 0.3 }, reciente: { tickets: 2, importe: 5 } });
  });
  it('sin bloques, nada', () => { expect(juntarBloques([])).toEqual({ por_clase: {}, dias: [] }); });
});

describe('[CSU.35b] los bloques que le hacen falta a un rango', () => {
  it.each([
    [{ desde: null, hasta: null }, ['hoy', 'semana', 'mes', 'antes']],
    [{ desde: '2026-12-28', hasta: '2026-12-29' }, ['hoy']],
    [{ desde: '2026-12-27', hasta: '2026-12-28' }, ['hoy', 'semana']],
    [{ desde: '2026-11-28', hasta: '2026-12-21' }, ['mes']],
    [{ desde: '2026-11-27', hasta: '2026-11-27' }, ['antes']],
    [{ desde: '2026-12-22', hasta: null }, ['hoy', 'semana']],
    [{ desde: null, hasta: '2026-12-21' }, ['mes', 'antes']],
  ])('%j → %j', (rango, bloques) => { expect(bloquesDelRango(HOY, rango)).toEqual(bloques); });
});

describe('[CSU.35b] lo que se dice de las cifras', () => {
  it('los seguidos se dicen como un solo tramo; los separados, cada uno', () => {
    expect(fechasDeBloques(['semana'], HOY)).toBe('del 22/12/26 al 27/12/26');
    expect(fechasDeBloques(['semana', 'mes'], HOY)).toBe('del 28/11/26 al 27/12/26');
    expect(fechasDeBloques(['antes', 'semana', 'mes'], HOY)).toBe('hasta el 27/12/26');
    expect(fechasDeBloques(['semana', 'antes'], HOY)).toBe('del 22/12/26 al 27/12/26 y hasta el 27/11/26');
    expect(fechasDeBloques(['hoy'], HOY)).toBe('desde el 28/12/26');
    expect(fechasDeBloques(['hoy', 'semana', 'mes', 'antes'], HOY)).toBe('de todas las fechas');
  });
  it('completas dicen qué fechas cuentan; con rango, el rango', () => {
    expect(avisoDeBloques(HOY, [], [], '')).toBe('Las cifras cuentan los tickets de todas las fechas.');
    expect(avisoDeBloques(HOY, [], [], textoDeRango({ desde: '2026-12-01', hasta: '2026-12-15' }))).toBe('Las cifras cuentan los tickets del 01/12/26 al 15/12/26.');
  });
  it('❌ con algo por llegar o que falló nunca dicen que están completas', () => {
    expect(avisoDeBloques(HOY, ['antes'], [], '')).toBe('Cargando los tickets hasta el 27/11/26: las cifras todavía no los incluyen.');
    expect(avisoDeBloques(HOY, [], ['mes'], '')).toBe('No se pudieron cargar los tickets del 28/11/26 al 21/12/26: las cifras no los incluyen.');
    expect(avisoDeBloques(HOY, ['antes'], ['mes'], '')).toMatch(/^No se pudieron cargar .* Cargando los tickets hasta el 27\/11\/26/);
    expect(avisoDeBloques(null, ['hoy', 'semana'], [], '')).toBe('Cargando los tickets: las cifras todavía no los incluyen.');
  });
});
