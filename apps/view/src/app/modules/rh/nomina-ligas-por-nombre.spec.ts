import type { HrCasoDeLaColaDto, HrLigaPorNombreDto } from '@megadulces/contracts';
import {
  casoDeLaCola, casoDeLigaPorNombre, estadoDeLiga, ordenDeLiga, ordenarLigasPorNombre, resultadoDelGuardado,
  tituloDelGuardado,
} from './nomina-cola-formato';

/**
 * `[NE.5.1]` D31 (firmada por Edgar el 2026-12-29) — el botón «Guardar ligas» de «Nómina sin persona».
 * Los textos esperados son los de la ficha y la hoja corta (verbo + objeto, una línea por aviso).
 * ⛔ Nombres INVENTADOS: el repo es público.
 */
function liga(p: Partial<HrLigaPorNombreDto> & { codigo: string }): HrLigaPorNombreDto {
  return {
    nombreNomina: '', ultimoPago: null, pagos: 0,
    persona: { userId: `u-${p.codigo}`, nombre: `PERSONA ${p.codigo}`, status: 'active' },
    estado: 'sin-guardar', guardada: null, ...p,
  };
}

describe('[NE.5.1] Nómina sin persona — las ligas por nombre', () => {
  it('cada estado se dice en palabras de RH', () => {
    expect(estadoDeLiga('guardada')).toBe('Guardada');
    expect(estadoDeLiga('sin-guardar')).toBe('Sin guardar');
    // No dice «a mano»: la pantalla sólo sabe que la guardada apunta a otra persona (auditoría 29-dic).
    expect(estadoDeLiga('otra-persona')).toBe('Guardada con otra persona');
  });

  it('ordenar la columna «Liga» sigue el orden de la lista, no el alfabeto', () => {
    expect(ordenDeLiga('sin-guardar')).toBeLessThan(ordenDeLiga('otra-persona'));
    expect(ordenDeLiga('otra-persona')).toBeLessThan(ordenDeLiga('guardada'));
  });

  it('lo que falta guardar va primero; luego lo guardado con otra persona; al final lo guardado', () => {
    const ls = [
      liga({ codigo: 'G', estado: 'guardada', ultimoPago: '2026-12-24' }),
      liga({ codigo: 'O', estado: 'otra-persona', ultimoPago: '2026-12-24' }),
      liga({ codigo: 'S1', estado: 'sin-guardar', ultimoPago: '2026-12-18', nombreNomina: 'BETA' }),
      liga({ codigo: 'S2', estado: 'sin-guardar', ultimoPago: '2026-12-24', nombreNomina: 'ZETA' }),
    ];
    expect(ordenarLigasPorNombre(ls).map((l) => l.codigo)).toEqual(['S2', 'S1', 'O', 'G']);
  });

  it('el aviso del resultado dice lo que el servidor contó, sin callar lo que no tocó', () => {
    expect(resultadoDelGuardado({ insertados: 198, yaEstaban: 0, noTocados: 0 })).toBe('Se guardaron 198 ligas.');
    expect(resultadoDelGuardado({ insertados: 1, yaEstaban: 2, noTocados: 1 }))
      .toBe('Se guardó 1 liga. 2 ya estaban guardadas. 1 no se tocó: ya está guardada con otra persona.');
    expect(resultadoDelGuardado({ insertados: 0, yaEstaban: 5, noTocados: 0 }))
      .toBe('No había ligas nuevas que guardar. 5 ya estaban guardadas.');
  });

  it('el título del aviso no dice «guardadas» si no se guardó ninguna', () => {
    expect(tituloDelGuardado({ insertados: 3 })).toBe('Ligas guardadas');
    expect(tituloDelGuardado({ insertados: 0 })).toBe('Nada nuevo que guardar');
  });

  it('la ventana dice por qué está ahí cada caso: el motivo de la cola, o con quién liga su nombre', () => {
    const c: HrCasoDeLaColaDto = { codigo: 'C', motivo: 'ambiguo', detalle: '', nombreNomina: 'X', ultimoPago: null, pagos: 3, candidatos: [] };
    expect(casoDeLaCola(c).porQue).toBe('Varias personas se llaman así');
    expect(casoDeLigaPorNombre(liga({ codigo: 'L' })).porQue).toBe('Su nombre liga con PERSONA L');
    expect(casoDeLigaPorNombre(liga({ codigo: 'L', persona: { userId: 'u', nombre: '', status: '' } })).porQue)
      .toBe('Su nombre liga con una persona que ya no está en la Suite');
    // Una liga por nombre no trae candidatos: a quién más ligarla se busca por los apellidos.
    expect(casoDeLigaPorNombre(liga({ codigo: 'L' })).candidatos).toEqual([]);
  });
});
