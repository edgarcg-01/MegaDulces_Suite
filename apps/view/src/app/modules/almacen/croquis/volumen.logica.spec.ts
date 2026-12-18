import { describe, it, expect } from 'vitest';
import {
  alturaDeCara,
  techoDeVolumen,
  fraccionDeAlto,
  avisoDelVolumen,
  avisoDeOrientacion,
  rielesDelMueble,
  type AlturaDeCara,
  type FrenteParaVolumen,
} from './volumen.logica';

/** Un frente con los racks que se le pasen, cada uno con tantos niveles como diga el número. */
const frente = (...alturas: number[]): FrenteParaVolumen => ({
  celdas: alturas.map((n, i) => ({ rack: i + 1, niveles: Array.from({ length: n }, (_, k) => ({ nivel: k + 1 })) })),
});

describe('[UB.CR.5.1] la altura se DERIVA de los racks, y donde no hay racks se declara', () => {
  it('un mueble que no guarda códigos (frente nulo) no se dibuja alto', () => {
    const a = alturaDeCara(null);
    expect(a.sinMedir).toBe(true);
    expect(a.niveles).toBe(0);
    expect(a.racks).toBe(0);
  });

  it('⛔ un mueble dibujado sobre un pasillo VACÍO no se dibuja alto, y dice cuántos racks tenía', () => {
    // El caso de prod: Padre Hidalgo declara muebles en los pasillos H, I, J y K —entre 4 y 6
    // niveles en `warehouse_fixtures.niveles`— y esos pasillos no tienen NI UNA ubicación.
    const a = alturaDeCara(frente(0, 0, 0, 0));
    expect(a.sinMedir).toBe(true);
    expect(a.niveles).toBe(0);
    expect(a.racks).toBe(4);
    expect(a.racksConUbicaciones).toBe(0);
  });

  it('un mueble parejo toma la altura de sus racks y se declara parejo', () => {
    const a = alturaDeCara(frente(5, 5, 5));
    expect(a.sinMedir).toBe(false);
    expect(a.niveles).toBe(5);
    expect(a.nivelesMin).toBe(5);
    expect(a.pareja).toBe(true);
    expect(a.racksConUbicaciones).toBe(3);
  });

  it('un mueble con racks de alturas distintas toma el MÁS ALTO y se declara desparejo', () => {
    const a = alturaDeCara(frente(4, 5, 9));
    expect(a.niveles).toBe(9);
    expect(a.nivelesMin).toBe(4);
    expect(a.pareja).toBe(false);
  });

  it('un mueble con un rack vacío en medio NO es parejo, aunque los demás midan igual', () => {
    const a = alturaDeCara(frente(5, 0, 5));
    expect(a.niveles).toBe(5);
    expect(a.nivelesMin).toBe(5);
    expect(a.racksConUbicaciones).toBe(2);
    expect(a.racks).toBe(3);
    expect(a.pareja).toBe(false);
  });
});

describe('[UB.CR.5.1] el techo del volumen', () => {
  it('es el rack más alto de TODA la pantalla, no el de su renglón', () => {
    expect(techoDeVolumen([alturaDeCara(frente(4)), alturaDeCara(frente(9)), alturaDeCara(frente(5))])).toBe(9);
  });

  it('⛔ sin ninguna cara medida es 0: no hay volumen que dibujar', () => {
    expect(techoDeVolumen([alturaDeCara(null), alturaDeCara(frente(0, 0))])).toBe(0);
  });

  it('las caras sin medir no bajan el techo de las que sí se midieron', () => {
    expect(techoDeVolumen([alturaDeCara(null), alturaDeCara(frente(7))])).toBe(7);
  });
});

describe('[UB.CR.5.1] ⛔ «no sé qué tan alto es» NO se dibuja como «es bajo»', () => {
  it('una cara sin medir devuelve null, no 0', () => {
    expect(fraccionDeAlto(alturaDeCara(null), 9)).toBeNull();
  });

  it('con techo 0 no se dibuja nada, ni siquiera lo medido', () => {
    expect(fraccionDeAlto(alturaDeCara(frente(5)), 0)).toBeNull();
  });

  it('una cara medida devuelve su fracción del techo', () => {
    expect(fraccionDeAlto(alturaDeCara(frente(3)), 6)).toBeCloseTo(0.5, 6);
    expect(fraccionDeAlto(alturaDeCara(frente(9)), 9)).toBe(1);
  });

  it('nunca pasa de 1, aunque una cara supere el techo que se le pase', () => {
    expect(fraccionDeAlto(alturaDeCara(frente(12)), 9)).toBe(1);
  });
});

describe('[UB.CR.5.1] el aviso declara lo que no se midió', () => {
  const ok = (n: number): AlturaDeCara => alturaDeCara(frente(...Array.from({ length: 3 }, () => n)));

  it('con todo medido y parejo no dice nada', () => {
    const a = avisoDelVolumen([ok(5), ok(5)]);
    expect(a.frase).toBe('');
    expect(a.medidas).toBe(2);
    expect(a.sinMedir).toBe(0);
  });

  it('cuenta las que no se pudieron medir y lo dice en plural', () => {
    const a = avisoDelVolumen([ok(5), alturaDeCara(null), alturaDeCara(frente(0, 0))]);
    expect(a.sinMedir).toBe(2);
    expect(a.medidas).toBe(1);
    expect(a.frase).toContain('2 muebles no se dibujan altos');
    expect(a.frase).toContain('no tienen ubicaciones');
  });

  it('con una sola, habla en singular', () => {
    const a = avisoDelVolumen([ok(5), alturaDeCara(null)]);
    expect(a.frase).toContain('1 mueble no se dibuja alto');
    expect(a.frase).not.toContain('muebles');
  });

  it('declara también los muebles desparejos, que se dibujan con su rack más alto', () => {
    const a = avisoDelVolumen([ok(5), alturaDeCara(frente(4, 9))]);
    expect(a.desparejas).toBe(1);
    expect(a.frase).toContain('su rack más alto');
  });

  it('dice las dos cosas cuando pasan las dos', () => {
    const a = avisoDelVolumen([alturaDeCara(null), alturaDeCara(frente(4, 9))]);
    expect(a.frase).toContain('no se dibuja alto');
    expect(a.frase).toContain('su rack más alto');
  });
});

describe('[UB.CR.5.3] la orientación se ve PROPUESTA', () => {
  it('con 6 caras medidas de 35 —el dato de prod—, avisa por las 29 que faltan', () => {
    const t = avisoDeOrientacion(6, 35);
    expect(t).not.toBeNull();
    expect(t).toContain('29 muebles');
    expect(t).toContain('propuesta, no una medición');
  });

  it('⛔ con TODAS medidas no avisa: decir «es una propuesta» sería falso al revés', () => {
    expect(avisoDeOrientacion(35, 35)).toBeNull();
  });

  it('sin caras no avisa', () => {
    expect(avisoDeOrientacion(0, 0)).toBeNull();
  });

  it('con una sola faltante habla en singular', () => {
    expect(avisoDeOrientacion(34, 35)).toContain('1 mueble ');
  });
});

describe('[UB.RC.1] los rieles del mueble son UNO POR NIVEL, no un patrón de paso fijo', () => {
  it('un mueble de 3 niveles dibuja 3 rieles', () => {
    expect(rielesDelMueble(alturaDeCara(frente(3, 3)))).toBe(3);
  });

  it('⛔ el riel NO depende del alto dibujado: con techo 9, un mueble de 3 sigue dibujando 3', () => {
    // El defecto viejo: la pared medía 3/9 × 2.6rem = 0.87rem y, a paso fijo de .48rem, le
    // tocaban menos de 2 rayas. El número de rieles sale del DATO, no del tamaño del dibujo.
    const bajo = alturaDeCara(frente(3));
    const alto = alturaDeCara(frente(9));
    expect(techoDeVolumen([bajo, alto])).toBe(9);
    expect(fraccionDeAlto(bajo, 9)).toBeCloseTo(0.333, 2);
    expect(rielesDelMueble(bajo)).toBe(3);
  });

  it('un mueble desparejo dibuja los rieles de su rack más alto, igual que su altura', () => {
    const a = alturaDeCara(frente(4, 9));
    expect(a.pareja).toBe(false);
    expect(rielesDelMueble(a)).toBe(a.niveles);
  });

  it('⛔ NEGATIVA: una cara sin medir no dibuja NI UN riel — no se inventan pisos', () => {
    expect(rielesDelMueble(alturaDeCara(null))).toBe(0);
    expect(rielesDelMueble(alturaDeCara(frente()))).toBe(0);
    expect(rielesDelMueble(alturaDeCara(frente(0, 0)))).toBe(0);
  });
});
