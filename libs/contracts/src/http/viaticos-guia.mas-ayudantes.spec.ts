import {
  AYUDANTE_REPETIDO, AYUDANTES_EXTRA_GUIA, EXTRAS_DE_MAS, EXTRAS_SIN_AYUDANTES_1_Y_2, MAX_AYUDANTES, MAX_AYUDANTES_EXTRA,
  ayudantesDeLaGuia, ayudantesExtraDe, erroresDeTripulacion, idsDeAyudantesExtra, viaticosDeLaGuia,
  type HorarioGuia, type TarifasViatico,
} from './viaticos-guia.contract';
import { comisionDeAyudanteExtra } from './nuevo-embarque.contract';

/**
 * `[EMB.MAS-AYUDANTES]` Las reglas del contrato para los ayudantes 3 a 6, probadas directo: el tope, cómo se lee
 * `extra_helpers`, el orden de la tripulación, la validación (la misma en la pantalla y en la API), el viático y la
 * comisión. Personas y montos inventados.
 */
describe('[EMB.MAS-AYUDANTES] tope de ayudantes', () => {
  it('seis por viaje: los dos de siempre y cuatro más, con una llave de viático para cada extra', () => {
    expect(MAX_AYUDANTES).toBe(6);
    expect(MAX_AYUDANTES_EXTRA).toBe(4);
    expect(AYUDANTES_EXTRA_GUIA).toEqual(['helper3', 'helper4', 'helper5', 'helper6']);
    expect(EXTRAS_DE_MAS).toContain('6');
  });
});

describe('[EMB.MAS-AYUDANTES] idsDeAyudantesExtra — lo que manda la pantalla', () => {
  it('quita vacíos, nulos y espacios, y respeta el orden', () => {
    expect(idsDeAyudantesExtra([' a3 ', null, '', undefined, 'a4'])).toEqual(['a3', 'a4']);
  });

  it('PRUEBA NEGATIVA: omitido o nulo es ninguno, no un error', () => {
    expect(idsDeAyudantesExtra(undefined)).toEqual([]);
    expect(idsDeAyudantesExtra(null)).toEqual([]);
  });
});

describe('[EMB.MAS-AYUDANTES] ayudantesExtraDe — extra_helpers como lo devuelve la base', () => {
  it('lee el jsonb ya leído, en orden, con la comisión como número', () => {
    expect(ayudantesExtraDe([{ driver_id: 'a3', commission: '87.50' }, { driver_id: 'a4', commission: 0 }]))
      .toEqual([{ driver_id: 'a3', commission: 87.5 }, { driver_id: 'a4', commission: 0 }]);
  });

  it('lee también el texto JSON', () => {
    expect(ayudantesExtraDe('[{"driver_id":"a3","commission":12.25}]')).toEqual([{ driver_id: 'a3', commission: 12.25 }]);
  });

  it('una comisión que no es número cuenta como 0, no como NaN', () => {
    expect(ayudantesExtraDe([{ driver_id: 'a3', commission: 'x' }, { driver_id: 'a4' }]))
      .toEqual([{ driver_id: 'a3', commission: 0 }, { driver_id: 'a4', commission: 0 }]);
  });

  it('PRUEBA NEGATIVA: basura no inventa a nadie', () => {
    for (const v of [null, undefined, 7, {}, 'no es json', '{"driver_id":"a3"}', [null, 3, 'a3', {}, { driver_id: '' }, { driver_id: 5 }]]) {
      expect(ayudantesExtraDe(v)).toEqual([]);
    }
  });
});

describe('[EMB.MAS-AYUDANTES] ayudantesDeLaGuia — la tripulación en orden', () => {
  it('ayudante 1 y 2 de sus columnas, luego los extra con su posición y su llave de viático', () => {
    expect(ayudantesDeLaGuia({
      helper1_id: 'a1', helper1_commission: '50', helper2_id: 'a2', helper2_commission: 50,
      extra_helpers: [{ driver_id: 'a3', commission: 50 }, { driver_id: 'a4', commission: 50 }],
    })).toEqual([
      { posicion: 1, clave: 'helper1', driver_id: 'a1', commission: 50 },
      { posicion: 2, clave: 'helper2', driver_id: 'a2', commission: 50 },
      { posicion: 3, clave: 'helper3', driver_id: 'a3', commission: 50 },
      { posicion: 4, clave: 'helper4', driver_id: 'a4', commission: 50 },
    ]);
  });

  it('nunca pasa de cuatro extra aunque la entrada traiga más', () => {
    const seis = ['a3', 'a4', 'a5', 'a6', 'a7', 'a8'].map((driver_id) => ({ driver_id, commission: 1 }));
    const r = ayudantesDeLaGuia({ helper1_id: 'a1', helper2_id: 'a2', extra_helpers: seis });
    expect(r.map((a) => a.clave)).toEqual(['helper1', 'helper2', 'helper3', 'helper4', 'helper5', 'helper6']);
  });

  it('PRUEBA NEGATIVA: sin ayudantes, ninguno', () => {
    expect(ayudantesDeLaGuia({ helper1_id: null, helper2_id: null, extra_helpers: [] })).toEqual([]);
  });
});

describe('[EMB.MAS-AYUDANTES] erroresDeTripulacion con extras (la pantalla y la API dicen lo mismo)', () => {
  const base = { driver_id: 'c', helper1_id: 'a1', helper2_id: 'a2' };

  it('hasta cuatro extras distintos, con los ayudantes 1 y 2: sin errores', () => {
    expect(erroresDeTripulacion({ ...base, extra_helper_ids: ['a3', 'a4', 'a5', 'a6'] })).toEqual([]);
  });

  it('sin los ayudantes 1 y 2 no se capturan extras', () => {
    expect(erroresDeTripulacion({ ...base, helper2_id: null, extra_helper_ids: ['a3'] })).toContain(EXTRAS_SIN_AYUDANTES_1_Y_2);
    expect(erroresDeTripulacion({ ...base, helper1_id: null, helper2_id: null, extra_helper_ids: ['a3'] })).toContain(EXTRAS_SIN_AYUDANTES_1_Y_2);
  });

  it('cinco extras (siete ayudantes) es de más', () => {
    expect(erroresDeTripulacion({ ...base, extra_helper_ids: ['a3', 'a4', 'a5', 'a6', 'a7'] })).toContain(EXTRAS_DE_MAS);
  });

  it('un extra repetido, o igual al ayudante 1 o 2, es un repetido', () => {
    expect(erroresDeTripulacion({ ...base, extra_helper_ids: ['a3', 'a3'] })).toContain(AYUDANTE_REPETIDO);
    expect(erroresDeTripulacion({ ...base, extra_helper_ids: ['a2'] })).toContain(AYUDANTE_REPETIDO);
  });

  it('un extra igual al chofer lo dice como el chofer de ayudante', () => {
    expect(erroresDeTripulacion({ ...base, extra_helper_ids: ['c'] })).toContain('El chofer no puede ir también como ayudante.');
  });

  it('PRUEBA NEGATIVA: los renglones vacíos no cuentan como extras', () => {
    expect(erroresDeTripulacion({ ...base, helper2_id: null, extra_helper_ids: ['', null] })).toEqual([]);
  });
});

describe('[EMB.MAS-AYUDANTES] el mismo uuid en mayúsculas es la misma persona', () => {
  // Las columnas uuid (chofer, ayudantes 1 y 2) lo guardan en minúsculas; extra_helpers (jsonb) guarda el texto.
  const CH = '11111111-1111-4111-8111-11111111aaaa';
  const H1 = 'abcdefab-cdef-4abc-8def-abcdefabcdef';
  const H2 = '22222222-2222-4222-8222-2222222222bb';
  const H3 = '33333333-3333-4333-8333-3333333333cc';
  const t = { driver_id: CH, helper1_id: H1, helper2_id: H2 };

  it('idsDeAyudantesExtra los deja recortados y en minúsculas (así se guardan)', () => {
    expect(idsDeAyudantesExtra([` ${H3.toUpperCase()} `, H1])).toEqual([H3, H1]);
  });

  it('PRUEBA NEGATIVA: el ayudante 1 en minúsculas y el mismo id en mayúsculas como extra es un repetido', () => {
    expect(erroresDeTripulacion({ ...t, extra_helper_ids: [H1.toUpperCase()] })).toContain(AYUDANTE_REPETIDO);
  });

  it('PRUEBA NEGATIVA: al revés (el ayudante 2 en mayúsculas y el extra en minúsculas), también', () => {
    expect(erroresDeTripulacion({ ...t, helper2_id: H2.toUpperCase(), extra_helper_ids: [H2] })).toContain(AYUDANTE_REPETIDO);
  });

  it('PRUEBA NEGATIVA: el mismo extra dos veces, una en mayúsculas', () => {
    expect(erroresDeTripulacion({ ...t, extra_helper_ids: [H3, H3.toUpperCase()] })).toContain(AYUDANTE_REPETIDO);
  });

  it('PRUEBA NEGATIVA: el chofer en mayúsculas como extra o como ayudante 1 lo dice como el chofer de ayudante', () => {
    expect(erroresDeTripulacion({ ...t, extra_helper_ids: [CH.toUpperCase()] })).toContain('El chofer no puede ir también como ayudante.');
    expect(erroresDeTripulacion({ ...t, helper1_id: CH.toUpperCase() })).toContain('El chofer no puede ir también como ayudante.');
  });

  it('PRUEBA NEGATIVA: al revés, el chofer en mayúsculas en el cuerpo y el mismo id en minúsculas como extra', () => {
    expect(erroresDeTripulacion({ ...t, driver_id: CH.toUpperCase(), extra_helper_ids: [CH] })).toContain('El chofer no puede ir también como ayudante.');
  });

  it('PRUEBA NEGATIVA: ayudante 1 y 2 con el mismo id en distinta caja son la misma persona', () => {
    expect(erroresDeTripulacion({ ...t, helper2_id: H1.toUpperCase() })).toContain('Ayudante 1 y ayudante 2 son la misma persona.');
  });

  it('CONTROL: personas distintas, escritas en mayúsculas o en minúsculas, no son error', () => {
    expect(erroresDeTripulacion({ driver_id: CH.toUpperCase(), helper1_id: H1, helper2_id: H2.toUpperCase(), extra_helper_ids: [H3.toUpperCase()] }))
      .toEqual([]);
  });
});

describe('[EMB.MAS-AYUDANTES] viaticosDeLaGuia con extras', () => {
  const tarifas: TarifasViatico = { cafe: 20, desayuno: 50.25, comida: 75.1, cena: 90 };
  // Sale 06:30 y llega 16:00: desayuno y comida = $125.35 por persona.
  const h: HorarioGuia = { salida: '06:30', llegada: '16:00', duerme_fuera: false };
  const todos = { driver: true, helper1: true, helper2: true };

  it('a cada extra le toca lo mismo que a los demás, con su llave', () => {
    const v = viaticosDeLaGuia(h, tarifas, todos, 2);
    expect(v.helper3).toEqual({ va: true, cafe: false, desayuno: true, comida: true, cena: false, subtotal: 125.35 });
    expect(v.helper4?.subtotal).toBe(125.35);
    expect(v.helper5).toBeUndefined();
    expect(v.total).toBe(626.75);
  });

  it('PRUEBA NEGATIVA: sin extras (o con un número raro) sale igual que antes', () => {
    const antes = viaticosDeLaGuia(h, tarifas, todos);
    expect(antes.helper3).toBeUndefined();
    expect(antes.total).toBe(376.05);
    expect(viaticosDeLaGuia(h, tarifas, todos, -3).total).toBe(376.05);
    expect(viaticosDeLaGuia(h, tarifas, todos, Number.NaN).total).toBe(376.05);
  });

  it('nunca paga más de cuatro extras', () => {
    expect(viaticosDeLaGuia(h, tarifas, todos, 9).total).toBe(viaticosDeLaGuia(h, tarifas, todos, 4).total);
  });
});

describe('[EMB.MAS-AYUDANTES] comisionDeAyudanteExtra', () => {
  it('la misma tarifa de ayudante que Ayudante 1 y 2', () => {
    expect(comisionDeAyudanteExtra({ helper: 87.5 })).toBe(87.5);
  });

  it('PRUEBA NEGATIVA: sin tarifa da 0, no null ni NaN (la falta la frena erroresDeTarifa)', () => {
    expect(comisionDeAyudanteExtra({ helper: null })).toBe(0);
  });
});

describe('[EMB.MAS-AYUDANTES] una lista enorme no traba la validación', () => {
  // El cuerpo de la API puede traer miles de ids (lo topa sólo el límite de tamaño del servidor) y esta función los
  // revisa antes de rechazarlos. Buscar cada id en la lista entera la volvía cuadrática: segundos de CPU bloqueada.
  const ids = Array.from({ length: 60_000 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  const t = { driver_id: 'c', helper1_id: 'a1', helper2_id: 'a2' };

  it('60,000 ids distintos: dice que son de más y que no hay repetidos, en menos de un segundo', () => {
    const inicio = performance.now();
    const errores = erroresDeTripulacion({ ...t, extra_helper_ids: ids });
    const ms = performance.now() - inicio;
    expect(errores).toContain(EXTRAS_DE_MAS);
    expect(errores).not.toContain(AYUDANTE_REPETIDO);
    expect(ms).toBeLessThan(1000);
  });

  it('PRUEBA NEGATIVA: el primer id repetido al final de la lista enorme sigue siendo un repetido', () => {
    expect(erroresDeTripulacion({ ...t, extra_helper_ids: [...ids, ids[0]] })).toContain(AYUDANTE_REPETIDO);
  });
});
