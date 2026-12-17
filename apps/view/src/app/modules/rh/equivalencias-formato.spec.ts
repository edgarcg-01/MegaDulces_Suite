import {
  NO_SE_MANDA, autorDeLaNota, claveDeOpcion, conReglaDecidida, claveEnPalabras, consecuenciaDelCambio, estadoDeReglaEnPalabras, evidenciaEnPalabras,
  opcionesDeClave, resumenDelMapa,
} from './equivalencias-formato';

describe('[NE.4.2] equivalencias-formato', () => {
  it('dice la clave con su nombre, sin él, o que no va a NomiPAQ', () => {
    expect(claveEnPalabras('FINJ', 'Falta injustificada')).toBe('FINJ · Falta injustificada');
    expect(claveEnPalabras('FINJ', null)).toBe('FINJ');
    expect(claveEnPalabras(null, null)).toBe('No va a NomiPAQ');
  });

  it('dice quién confirmó y cuándo, o que es propuesta', () => {
    expect(estadoDeReglaEnPalabras({ estado: 'propuesto', confirmadoPor: null, confirmadoEl: null })).toBe('Propuesta de la Suite');
    expect(estadoDeReglaEnPalabras({ estado: 'confirmado', confirmadoPor: 'Ana Prueba', confirmadoEl: '2026-12-15' }))
      .toBe('Confirmada por Ana Prueba el martes 15 de diciembre');
    expect(estadoDeReglaEnPalabras({ estado: 'confirmado', confirmadoPor: null, confirmadoEl: null })).toBe('Confirmada');
  });

  it('el selector ofrece «no va a NomiPAQ» primero y lo traduce a null de ida', () => {
    const o = opcionesDeClave([{ clave: 'VAC', nombre: 'Vacaciones' }]);
    expect(o).toEqual([{ label: 'No va a NomiPAQ', value: NO_SE_MANDA }, { label: 'VAC · Vacaciones', value: 'VAC' }]);
    expect(claveDeOpcion(NO_SE_MANDA)).toBeNull();
    expect(claveDeOpcion('VAC')).toBe('VAC');
  });

  it('la línea de arriba dice cuánto falta y cuántos tipos no tienen equivalente', () => {
    expect(resumenDelMapa({ propuestos: 18, confirmados: 0, sinRegla: [] })).toBe('Faltan 18 por confirmar de 18.');
    expect(resumenDelMapa({ propuestos: 0, confirmados: 18, sinRegla: [{ suiteKind: 'otros', nombreTipo: 'Otros' }] }))
      .toBe('Las 18 equivalencias están confirmadas por RH. Un tipo no tiene equivalente.');
    expect(resumenDelMapa({ propuestos: 3, confirmados: 15, sinRegla: [{ suiteKind: 'a', nombreTipo: 'A' }, { suiteKind: 'b', nombreTipo: 'B' }] }))
      .toBe('Faltan 3 por confirmar de 18. 2 tipos no tienen equivalente.');
  });

  it('la evidencia de la semana omite los ceros y dice cuando la clave no aparece', () => {
    const porClave = [{ clave: 'FINJ', coincide: 5, soloSuite: 0, soloNomipaq: 40 }];
    expect(evidenciaEnPalabras('FINJ', porClave)).toBe('En la semana: 5 coinciden · 40 sólo en NomiPAQ.');
    expect(evidenciaEnPalabras('VAC', porClave)).toBe('En la semana: no aparece en ninguna de las dos.');
    expect(evidenciaEnPalabras(null, porClave)).toBeNull();
  });

  it('desde cuándo vale el cambio: la firmada de hoy en adelante; la propuesta y el alta, también hacia atrás', () => {
    expect(consecuenciaDelCambio({ estado: 'confirmado' })).toMatch(/desde hoy/);
    expect(consecuenciaDelCambio({ estado: 'propuesto' })).toMatch(/semanas pasadas/);
    expect(consecuenciaDelCambio(null)).toMatch(/semanas pasadas/);
    expect(autorDeLaNota({ notaDeRh: true })).toBe('Motivo de RH:');
    expect(autorDeLaNota({ notaDeRh: false })).toBe('La Suite propuso:');
  });
});

describe('[NE.4.2] conReglaDecidida', () => {
  const base = {
    reglas: [{ suiteKind: 'a', nombreTipo: 'A', nomipaqCode: 'FINJ', nombreClave: 'Falta', estado: 'propuesto' as const, nota: null,
      notaDeRh: false, enNomipaq: true, cambiaManana: false, validFrom: '2026-01-01', confirmadoPor: null, confirmadoEl: null }],
    sinRegla: [{ suiteKind: 'b', nombreTipo: 'B' }],
    claves: [], propuestos: 1, confirmados: 0,
  };
  it('pone la regla en su lugar, saca al tipo de «sin clave» y recuenta', () => {
    const conf = conReglaDecidida(base, { ...base.reglas[0], estado: 'confirmado' });
    expect(conf).toMatchObject({ propuestos: 0, confirmados: 1 });
    const alta = conReglaDecidida(base, { ...base.reglas[0], suiteKind: 'b', estado: 'confirmado' });
    expect(alta.sinRegla).toEqual([]);
    expect(alta.reglas).toHaveLength(2);
    expect(alta).toMatchObject({ propuestos: 1, confirmados: 1 });
  });
});
