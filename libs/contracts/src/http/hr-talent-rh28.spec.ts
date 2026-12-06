import {
  hrDeclaroQueSi, hrDetalleRespuesta, hrInterpretarHrAvatar, hrPsicoCapturada, hrRiesgoPsicometrico,
} from './hr-talent.contract';

/**
 * `[RH.28.4]` y `[RH.28.5]` Las reglas que vienen de Mega Talento (`reingreso.model.ts`, `proceso.model.ts`), en un solo
 * lugar para el servidor y la pantalla. Lo que se defiende: «no»/«ninguno»/«N/A» no avisan; vacío NO es «no»; una sola
 * señal crítica basta para «alto riesgo»; y sin pruebas capturadas no se presume que no hay riesgo.
 */
describe('[RH.28.4] ¿ya trabajó aquí? ¿familiar en la empresa?', () => {
  it('cualquier cosa que no sea una negación es sí (el bot pide detalles: «Cajera» contesta el puesto)', () => {
    expect(['Sí, en Zamora', 'Cajera', 'Mi primo Juan', 'sí'].map(hrDeclaroQueSi)).toEqual([true, true, true, true]);
  });

  it('⛔ NEGATIVA — las negaciones de Mega Talento, con mayúsculas, espacios y puntuación, no avisan', () => {
    expect(['no', 'No.', ' NINGUNO ', 'ninguna', 'N/A', 'na', 'no aplica', 'Nunca', 'jamás', 'es la primera vez'].map(hrDeclaroQueSi))
      .toEqual(Array(10).fill(false));
  });

  it('⛔ NEGATIVA — vacío o nulo es «no se le preguntó», no un sí', () => {
    expect([null, undefined, '', '   '].map(hrDeclaroQueSi)).toEqual([false, false, false, false]);
  });

  it('un «sí» a secas se dice como tal; lo demás, como lo escribió', () => {
    expect(hrDetalleRespuesta('Sí')).toBe('Dijo que sí, sin dar detalles');
    expect(hrDetalleRespuesta('si.')).toBe('Dijo que sí, sin dar detalles');
    expect(hrDetalleRespuesta('Sí, en PH de surtidor')).toBe('Sí, en PH de surtidor');
    expect(hrDetalleRespuesta(null)).toBe('');
  });
});

describe('[RH.28.5] psicométricas (IntegriTEST · StabiliTEST · HR Avatar)', () => {
  it('HR Avatar en palabras, con las bandas de Mega Talento', () => {
    expect([90, 70, 55, 40, 10].map((n) => hrInterpretarHrAvatar(n).label)).toEqual(['Alto', 'Medio-alto', 'Medio', 'Marginal', 'Bajo']);
    expect(hrInterpretarHrAvatar(null).label).toBe('Sin resultados');
  });

  it('⭐ una sola señal crítica basta para «alto riesgo»; las intermedias, «bajo riesgo»', () => {
    expect(hrRiesgoPsicometrico({ integritest: 'recomendado', stabilitest: 'riesgo_alto', hrAvatar: 90 })).toBe('alto_riesgo');
    expect(hrRiesgoPsicometrico({ integritest: 'no_recomendado' })).toBe('alto_riesgo');
    expect(hrRiesgoPsicometrico({ hrAvatar: 20 })).toBe('alto_riesgo');
    expect(hrRiesgoPsicometrico({ integritest: 'marginal', hrAvatar: 90 })).toBe('bajo_riesgo');
    expect(hrRiesgoPsicometrico({ hrAvatar: 60 })).toBe('bajo_riesgo');
    expect(hrRiesgoPsicometrico({ integritest: 'recomendado', stabilitest: 'riesgo_bajo', hrAvatar: 80 })).toBe('sin_riesgo');
  });

  it('⛔ NEGATIVA — sin ninguna prueba capturada no hay resultado (la pantalla no dice «sin riesgo»)', () => {
    expect([null, {}, { integritest: '' as const }, { hrAvatar: null }].map(hrPsicoCapturada)).toEqual([false, false, false, false]);
    expect(hrPsicoCapturada({ hrAvatar: 0 })).toBe(true);   // un cero es un resultado
  });
});
