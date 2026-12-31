import type { HrCandidatoDeLaSuiteDto, HrCasoDeLaColaDto, HrCasoResueltoDto } from '@megadulces/contracts';
import {
  busquedasPropuestas, cobroEnLaUltimaSemana, estadoDePersona, fechaCorta, motivoEnPalabras, ordenarCasos,
  ordenarResueltos, palabrasDelNombre, personasElegibles, propuesta, puedeLigar, siguientePendiente, soloFecha,
} from './nomina-cola-formato';

/** ⛔ Nombres INVENTADOS: el repo es público. */
function caso(p: Partial<HrCasoDeLaColaDto> & { codigo: string }): HrCasoDeLaColaDto {
  return { motivo: 'sin-candidato', detalle: '', nombreNomina: '', ultimoPago: null, pagos: 0, candidatos: [], ...p };
}
function cand(userId: string, status = 'active'): HrCandidatoDeLaSuiteDto {
  return { userId, nombre: `PERSONA ${userId}`, status, codigosYaLigados: [] };
}

describe('[NE.4.1] Nómina sin persona — reglas de la pantalla', () => {
  it('cada motivo se dice en palabras de RH, sin el nombre interno', () => {
    expect(motivoEnPalabras('sin-candidato')).toBe('Nadie se llama así en la Suite');
    expect(motivoEnPalabras('ambiguo')).toBe('Varias personas se llaman así');
    expect(motivoEnPalabras('solo-baja')).toBe('En la Suite está de baja');
    for (const m of ['sin-candidato', 'ambiguo', 'solo-baja', 'juicio', 'choque'] as const) {
      expect(motivoEnPalabras(m)).not.toMatch(/-|candidato|ambiguo/);
    }
  });

  it('el estado de la persona en palabras; lo desconocido es «—», nunca se adivina', () => {
    expect(estadoDePersona('active')).toBe('Activa');
    expect(estadoDePersona('invited')).toBe('Sin acceso a la Suite');
    expect(estadoDePersona('terminated')).toBe('De baja');
    expect(estadoDePersona('otra_cosa')).toBe('—');
    expect(estadoDePersona(null)).toBe('—');
  });

  it('la fecha del servidor trae hora: se corta al día', () => {
    expect(soloFecha('2026-12-15 00:00:00')).toBe('2026-12-15');
    expect(soloFecha('2026-12-15')).toBe('2026-12-15');
    expect(soloFecha(null)).toBeNull();
    expect(fechaCorta('2026-12-11 00:00:00')).toBe('11 de diciembre');
    expect(fechaCorta(null)).toBe('—');
  });

  it('«cobró en la última semana» es dentro de los 7 días del último pago, no fuera', () => {
    expect(cobroEnLaUltimaSemana('2026-12-15 00:00:00', '2026-12-15 00:00:00')).toBe(true);
    expect(cobroEnLaUltimaSemana('2026-12-09', '2026-12-15')).toBe(true);
    expect(cobroEnLaUltimaSemana('2026-12-08', '2026-12-15')).toBe(false);   // 7 días: otra semana
    expect(cobroEnLaUltimaSemana(null, '2026-12-15')).toBe(false);
    expect(cobroEnLaUltimaSemana('2026-12-15', null)).toBe(false);
  });

  it('la bandeja va por quien cobró más reciente, luego por quien cobra más seguido, luego por nombre', () => {
    const r = ordenarCasos([
      caso({ codigo: 'A', nombreNomina: 'ZETA', ultimoPago: '2026-09-18 00:00:00', pagos: 14 }),
      caso({ codigo: 'B', nombreNomina: 'BETA', ultimoPago: '2026-12-15 00:00:00', pagos: 3 }),
      caso({ codigo: 'C', nombreNomina: 'ALFA', ultimoPago: '2026-12-15 00:00:00', pagos: 14 }),
      caso({ codigo: 'D', nombreNomina: 'ALFA', ultimoPago: null, pagos: 0 }),
      caso({ codigo: 'E', nombreNomina: 'ABEJA', ultimoPago: '2026-12-15 00:00:00', pagos: 14 }),
    ]);
    expect(r.map((c) => c.codigo)).toEqual(['E', 'C', 'B', 'A', 'D']);
  });

  it('lo ligado, lo más nuevo primero', () => {
    const base = caso({ codigo: 'X' });
    const res = (codigo: string, ligadoEl: string | null): HrCasoResueltoDto => ({
      ...base, codigo, nombreNomina: codigo, persona: { userId: 'u', nombre: 'n', status: 'active' }, nota: 'n', ligadoPor: '', ligadoEl,
    });
    expect(ordenarResueltos([res('A', '2026-12-01'), res('B', '2026-12-16'), res('C', null)]).map((x) => x.codigo)).toEqual(['B', 'A', 'C']);
  });

  it('la búsqueda arranca con los dos apellidos y luego con el primero (NomiPAQ los escribe primero)', () => {
    expect(busquedasPropuestas('PEREZ RUIZ ANA SOFIA')).toEqual(['PEREZ RUIZ', 'PEREZ']);
    expect(busquedasPropuestas('PEREZ ANA')).toEqual(['PEREZ']);
    expect(busquedasPropuestas('  ')).toEqual([]);
    expect(busquedasPropuestas(null)).toEqual([]);
    // una letra suelta no es un apellido: no se busca con ella
    expect(busquedasPropuestas('DE LA O ANA MARIA')).toEqual(['DE LA', 'DE']);
    expect(palabrasDelNombre('PEREZ  RUIZ ANA ANA')).toEqual(['PEREZ', 'RUIZ', 'ANA']);
  });

  it('candidatos y búsqueda se juntan sin repetir, y los candidatos van primero', () => {
    const r = personasElegibles(
      [cand('u1', 'terminated')],
      [{ user_id: 'u2', nombre: 'DOS', status: 'active', warehouse_code: null }, { user_id: 'u1', nombre: 'UNO otra vez', status: 'terminated', warehouse_code: null }],
    );
    expect(r.map((p) => [p.userId, p.origen])).toEqual([['u1', 'candidato'], ['u2', 'busqueda']]);
    expect(personasElegibles([], null)).toEqual([]);
  });

  it('se propone ya marcada sólo cuando hay un único candidato; con varios, nadie', () => {
    expect(propuesta({ candidatos: [cand('u1', 'terminated')] })).toBe('u1');
    expect(propuesta({ candidatos: [cand('u1'), cand('u2')] })).toBeNull();
    expect(propuesta({ candidatos: [] })).toBeNull();
  });

  it('ligar pide persona y firma; corregir a la misma persona no manda nada', () => {
    expect(puedeLigar({ userId: 'u1', nota: 'misma CURP' })).toBe(true);
    expect(puedeLigar({ userId: null, nota: 'misma CURP' })).toBe(false);
    expect(puedeLigar({ userId: 'u1', nota: 'ok' })).toBe(false);
    expect(puedeLigar({ userId: 'u1', nota: '    .   ' })).toBe(false);
    expect(puedeLigar({ userId: 'u1', nota: 'misma CURP', actual: 'u1' })).toBe(false);
    expect(puedeLigar({ userId: 'u2', nota: 'misma CURP', actual: 'u1' })).toBe(true);
  });

  it('al ligar uno, sigue el que estaba debajo; si era el último, el primero; si no queda nadie, ninguno', () => {
    const l = [{ codigo: 'A' }, { codigo: 'B' }, { codigo: 'C' }];
    expect(siguientePendiente(l, 'A')?.codigo).toBe('B');
    expect(siguientePendiente(l, 'C')?.codigo).toBe('A');
    expect(siguientePendiente([{ codigo: 'A' }], 'A')).toBeNull();
  });
});

/**
 * Auditoría de la pantalla del 2026-12-29. Lo que el puente llama `choque` son dos códigos de personas
 * distintas que caen, por su nombre, en la misma persona de la Suite (`puente-padrones.ts`): no hay liga
 * hecha. El testigo es esa definición, no lo que hoy devuelve la función.
 */
describe('[NE.4.1] Nómina sin persona — el choque y el juicio, en lo que de verdad son', () => {
  it('el choque no dice que el código ya sea de otra persona: dice que otra de la nómina se llama igual', () => {
    expect(motivoEnPalabras('choque')).toBe('Otra persona de la nómina se llama igual');
    expect(motivoEnPalabras('choque')).not.toMatch(/ya es de otra/);
  });

  it('el juicio dice por qué hay que revisarlo', () => {
    expect(motivoEnPalabras('juicio')).toBe('Sólo coinciden apellidos y primer nombre');
  });

  it('⛔ en un choque no se propone a nadie, aunque haya un solo candidato: ligaría dos sueldos a una persona', () => {
    expect(propuesta(caso({ codigo: 'A', motivo: 'choque', candidatos: [cand('u1')] }))).toBeNull();
    // Los demás motivos con un solo candidato siguen proponiéndolo.
    expect(propuesta(caso({ codigo: 'B', motivo: 'solo-baja', candidatos: [cand('u1', 'terminated')] }))).toBe('u1');
    expect(propuesta(caso({ codigo: 'C', motivo: 'juicio', candidatos: [cand('u2')] }))).toBe('u2');
  });
});
