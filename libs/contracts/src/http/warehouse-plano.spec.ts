import { racksDeLaCara, type MiraHacia, type RacksDeCara } from './warehouse-fixtures.contract';
import {
  PLANO_CUADROS_MAX,
  acomodarEnElPlano,
  deLaRejillaAlPlano,
  elMuebleDe,
  girarMueble,
  huellaDeCara,
  laOtraCaraEnElPlano,
  largoDeCara,
  moverMueble,
  partirCara,
  queTieneEnfrenteEnElPlano,
  revisarPlano,
  unirCaras,
  type CaraDelPlano,
} from './warehouse-plano.contract';

/**
 * `[UB.PL.26]` El plano libre en cuadros. El caso de fondo es la forma del único croquis acomodado
 * a mano que hay en prod (2026-12-17): tres pasillos, C arriba, y en medio dos anaqueles espalda con
 * espalda — los pares de C con los nones de B, y los pares de B con los nones de A.
 */

function cara(
  id: string,
  fixture_id: string,
  racks_modo: RacksDeCara,
  lugar: [number, number, MiraHacia] | null,
  rango: [number, number] | null = null,
): CaraDelPlano {
  return {
    id,
    fixture_id,
    racks_modo,
    rack_desde: rango ? rango[0] : null,
    rack_hasta: rango ? rango[1] : null,
    fila: lugar ? lugar[0] : null,
    columna: lugar ? lugar[1] : null,
    mira: lugar ? lugar[2] : null,
  };
}

// Racks por pieza: A y B con 22, C con 18; una cabecera de 3, una caja que no guarda nada.
const RACKS = new Map<string, number>([
  ['A', 22],
  ['B', 22],
  ['C', 18],
  ['D', 3],
  ['CAJA', 1],
]);

/** La rejilla tal como está hoy: renglón y columna de CELDA, no de cuadro. */
const REJILLA: CaraDelPlano[] = [
  cara('Cn', 'C', 'nones', [1, 1, 'abajo']),
  cara('Bn', 'B', 'nones', [2, 1, 'abajo']),
  cara('Cp', 'C', 'pares', [2, 1, 'arriba']),
  cara('Bp', 'B', 'pares', [3, 1, 'arriba']),
  cara('An', 'A', 'nones', [3, 1, 'abajo']),
  cara('Ap', 'A', 'pares', [4, 1, 'arriba']),
];

function aplicar(caras: CaraDelPlano[], cambios: { id: string; fila: number | null; columna: number | null; mira: MiraHacia | null }[]): CaraDelPlano[] {
  return caras.map((c) => {
    const k = cambios.find((x) => x.id === c.id);
    return k ? { ...c, fila: k.fila, columna: k.columna, mira: k.mira } : c;
  });
}

function planoDeHoy(): CaraDelPlano[] {
  const r = deLaRejillaAlPlano(REJILLA, RACKS);
  if (!r.ok) throw new Error(r.motivo);
  return aplicar(REJILLA, r.cambios);
}

describe('[UB.PL.26] el largo y la huella: un rack, un cuadro', () => {
  it('una cara ocupa tantos cuadros como racks lleva, y una que no guarda nada ocupa uno', () => {
    expect(largoDeCara({ racks_modo: 'nones', rack_desde: null, rack_hasta: null }, 22)).toBe(11);
    expect(largoDeCara({ racks_modo: 'todos', rack_desde: null, rack_hasta: null }, 3)).toBe(3);
    expect(largoDeCara({ racks_modo: 'ninguno', rack_desde: null, rack_hasta: null }, 1)).toBe(1);
  });

  it('mirando arriba o abajo corre a lo ancho; mirando a un lado corre a lo alto', () => {
    expect(huellaDeCara({ fila: 2, columna: 5, mira: 'abajo' }, 3)).toEqual([
      { fila: 2, columna: 5 },
      { fila: 2, columna: 6 },
      { fila: 2, columna: 7 },
    ]);
    expect(huellaDeCara({ fila: 2, columna: 5, mira: 'derecha' }, 2)).toEqual([
      { fila: 2, columna: 5 },
      { fila: 3, columna: 5 },
    ]);
    expect(huellaDeCara({ fila: null, columna: null, mira: null }, 4)).toEqual([]);
  });

  it('un tramo de nones dice qué nones lleva, y sin extremos sigue siendo la corrida entera', () => {
    expect(racksDeLaCara({ racks_modo: 'nones', rack_desde: 1, rack_hasta: 9 }, 22)).toEqual([1, 3, 5, 7, 9]);
    expect(racksDeLaCara({ racks_modo: 'pares', rack_desde: 12, rack_hasta: 22 }, 22)).toEqual([12, 14, 16, 18, 20, 22]);
    expect(racksDeLaCara({ racks_modo: 'nones', rack_desde: null, rack_hasta: null }, 6)).toEqual([1, 3, 5]);
  });
});

describe('[UB.PL.26] de la rejilla al plano, sin cambiar lo que dice', () => {
  it('cada renglón de la rejilla queda con un corredor de un cuadro debajo', () => {
    const plano = planoDeHoy();
    const en = (id: string) => plano.find((c) => c.id === id);
    expect([en('Cn')?.fila, en('Cp')?.fila, en('Bp')?.fila, en('Ap')?.fila]).toEqual([1, 3, 5, 7]);
    expect(plano.every((c) => c.columna === 1)).toBe(true);
    expect(revisarPlano(plano, RACKS)).toEqual({ ok: true });
  });

  it('lo que estaba enfrente sigue enfrente, y lo que estaba espalda con espalda sigue siendo un mueble', () => {
    const plano = planoDeHoy();
    expect(queTieneEnfrenteEnElPlano(plano, RACKS, 'Cn')).toEqual([{ id: 'Cp', racks: 9, corredor: 1 }]);
    expect(queTieneEnfrenteEnElPlano(plano, RACKS, 'Bn').map((e) => e.id)).toEqual(['Bp']);
    expect(queTieneEnfrenteEnElPlano(plano, RACKS, 'An').map((e) => e.id)).toEqual(['Ap']);
    expect(laOtraCaraEnElPlano(plano, RACKS, 'Cp')).toEqual(['Bn']);
    expect(elMuebleDe(plano, RACKS, 'Bp').sort()).toEqual(['An', 'Bp']);
  });

  it('un croquis sin nada acomodado no cambia nada', () => {
    const sueltas = REJILLA.map((c) => ({ ...c, fila: null, columna: null, mira: null }));
    expect(deLaRejillaAlPlano(sueltas, RACKS)).toEqual({ ok: true, cambios: [] });
  });
});

describe('[UB.PL.26] mover a cualquier lugar', () => {
  it('una cabecera se pone EN MEDIO de un corredor, que en la rejilla no se podía', () => {
    const plano = [...planoDeHoy(), cara('D', 'D', 'todos', null)];
    // El corredor de C es la fila 2. La cabecera va ahí, al final del pasillo, mirando a la derecha.
    const r = acomodarEnElPlano(plano, RACKS, [{ id: 'D', fila: 2, columna: 12, mira: 'derecha' }]);
    expect(r).toEqual({ ok: true, cambios: [{ id: 'D', fila: 2, columna: 12, mira: 'derecha' }] });
  });

  it('se puede poner algo arriba de todo lo demás, en la fila 1, y a la izquierda', () => {
    const plano = [...planoDeHoy().map((c) => ({ ...c, fila: (c.fila as number) + 2, columna: (c.columna as number) + 2 })), cara('CAJA', 'CAJA', 'ninguno', null)];
    expect(acomodarEnElPlano(plano, RACKS, [{ id: 'CAJA', fila: 1, columna: 1, mira: 'abajo' }]).ok).toBe(true);
  });

  it('⛔ NEGATIVA: dos caras mirando al mismo lado no pueden pisar el mismo cuadro, aunque sea uno solo', () => {
    const plano = [...planoDeHoy(), cara('D', 'D', 'todos', null)];
    // La cabecera mide 3: puesta en la fila 1 desde la columna 9, su primer cuadro es el último de Cn.
    const r = acomodarEnElPlano(plano, RACKS, [{ id: 'D', fila: 1, columna: 9, mira: 'abajo' }]);
    expect(r.ok).toBe(false);
    // Una columna más allá ya no se pisan.
    expect(acomodarEnElPlano(plano, RACKS, [{ id: 'D', fila: 1, columna: 10, mira: 'abajo' }]).ok).toBe(true);
  });

  it('⛔ NEGATIVA: una cara que se sale del plano no cabe, aunque su primer cuadro sí', () => {
    const plano = planoDeHoy();
    const r = acomodarEnElPlano(plano, RACKS, [{ id: 'Cn', fila: 1, columna: PLANO_CUADROS_MAX - 5, mira: 'abajo' }]);
    expect(r.ok).toBe(false);
    expect(acomodarEnElPlano(plano, RACKS, [{ id: 'Cn', fila: 1, columna: PLANO_CUADROS_MAX - 8, mira: 'abajo' }]).ok).toBe(true);
  });

  it('⛔ NEGATIVA: un gesto con una misma cara dos veces, o sin decir hacia dónde mira, no se acepta', () => {
    const plano = planoDeHoy();
    expect(acomodarEnElPlano(plano, RACKS, [{ id: 'Cn', fila: 1, columna: 1, mira: 'abajo' }, { id: 'Cn', fila: 9, columna: 1, mira: 'abajo' }]).ok).toBe(false);
    expect(acomodarEnElPlano(plano, RACKS, [{ id: 'Cn', fila: 9, columna: 1, mira: null }]).ok).toBe(false);
    expect(acomodarEnElPlano(plano, RACKS, [{ id: 'nadie', fila: 9, columna: 1, mira: 'abajo' }]).ok).toBe(false);
  });

  it('un defecto viejo en otra parte del plano no le impide a nadie mover otra cosa', () => {
    const conDefecto = [...planoDeHoy(), cara('X', 'C', 'nones', [1, 1, 'abajo'])];
    expect(revisarPlano(conDefecto, RACKS).ok).toBe(false);
    expect(acomodarEnElPlano(conDefecto, RACKS, [{ id: 'Ap', fila: 9, columna: 1, mira: 'arriba' }]).ok).toBe(true);
  });

  it('sacar una cara del plano la deja sin lugar', () => {
    const r = acomodarEnElPlano(planoDeHoy(), RACKS, [{ id: 'Ap', fila: null, columna: null, mira: null }]);
    expect(r).toEqual({ ok: true, cambios: [{ id: 'Ap', fila: null, columna: null, mira: null }] });
  });
});

describe('[UB.PL.26] el mueble entero se mueve y se gira junto', () => {
  it('mover el anaquel entre B y C lleva sus dos caras, y no toca las demás', () => {
    const r = moverMueble(planoDeHoy(), RACKS, 'Cp', 0, 3);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cambios.map((c) => c.id).sort()).toEqual(['Bn', 'Cp']);
    expect(r.cambios.every((c) => c.columna === 4 && c.fila === 3)).toBe(true);
  });

  it('⛔ NEGATIVA: mover un mueble encima de otro que mira igual no se hace, y no se mueve ninguna de sus caras', () => {
    const r = moverMueble(planoDeHoy(), RACKS, 'Cp', 2, 0);
    expect(r.ok).toBe(false);
  });

  it('girar un cuarto de vuelta: lo que corría a lo ancho corre a lo alto, y cada cara mira al lado siguiente', () => {
    const plano = planoDeHoy().filter((c) => c.id === 'Cp' || c.id === 'Bn');
    const r = girarMueble(plano, RACKS, 'Cp');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const girado = aplicar(plano, r.cambios);
    const cp = girado.find((c) => c.id === 'Cp') as CaraDelPlano;
    const bn = girado.find((c) => c.id === 'Bn') as CaraDelPlano;
    expect(cp.mira).toBe('derecha');
    expect(bn.mira).toBe('izquierda');
    expect(huellaDeCara(cp, 9).every((q) => q.columna === 1)).toBe(true);
    // Siguen espalda con espalda: girar no separa un mueble.
    expect(laOtraCaraEnElPlano(girado, RACKS, 'Cp')).toEqual(['Bn']);
    // Cuatro cuartos de vuelta lo dejan como estaba.
    let actual = girado;
    for (let i = 0; i < 3; i++) {
      const g = girarMueble(actual, RACKS, 'Cp');
      if (!g.ok) throw new Error(g.motivo);
      actual = aplicar(actual, g.cambios);
    }
    expect(actual).toEqual(plano);
  });
});

describe('[UB.PL.26] partir y unir un pasillo', () => {
  it('partir los nones de B en el rack 13 deja dos tramos, y la nueva queda donde ya estaban esos racks', () => {
    const bn = planoDeHoy().find((c) => c.id === 'Bn') as CaraDelPlano;
    const p = partirCara(bn, 22, 13);
    expect(p).toEqual({
      ok: true,
      queda: { racks_modo: 'nones', rack_desde: 1, rack_hasta: 11 },
      nueva: { racks_modo: 'nones', rack_desde: 13, rack_hasta: 21, fila: 3, columna: 7, mira: 'abajo' },
    });
  });

  it('el pasillo partido se abre con un corredor en medio, y cada tramo dice qué tiene enfrente', () => {
    // C partido en el rack 11: dos tramos de nones y dos de pares, y el segundo par se recorre 2 cuadros.
    const plano = planoDeHoy().filter((c) => c.fixture_id === 'C');
    const cn = plano.find((c) => c.id === 'Cn') as CaraDelPlano;
    const cp = plano.find((c) => c.id === 'Cp') as CaraDelPlano;
    const pn = partirCara(cn, 18, 11);
    const pp = partirCara(cp, 18, 12);
    if (!pn.ok || !pp.ok) throw new Error('no partió');
    const partido: CaraDelPlano[] = [
      { ...cn, ...pn.queda },
      { ...cp, ...pp.queda },
      { id: 'Cn2', fixture_id: 'C', ...pn.nueva },
      { id: 'Cp2', fixture_id: 'C', ...pp.nueva },
    ];
    expect(revisarPlano(partido, RACKS)).toEqual({ ok: true });
    const r = acomodarEnElPlano(partido, RACKS, [
      { id: 'Cn2', fila: 1, columna: (pn.nueva.columna as number) + 2, mira: 'abajo' },
      { id: 'Cp2', fila: 3, columna: (pp.nueva.columna as number) + 2, mira: 'arriba' },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const abierto = aplicar(partido, r.cambios);
    expect(queTieneEnfrenteEnElPlano(abierto, RACKS, 'Cn').map((e) => e.id)).toEqual(['Cp']);
    expect(queTieneEnfrenteEnElPlano(abierto, RACKS, 'Cn2').map((e) => e.id)).toEqual(['Cp2']);
  });

  it('partir un mueble de una sola cara deja dos tramos de «rango», no «todos» con extremos', () => {
    const d = cara('D', 'D', 'todos', null);
    const p = partirCara(d, 3, 2);
    expect(p.ok && p.queda).toEqual({ racks_modo: 'rango', rack_desde: 1, rack_hasta: 1 });
    expect(p.ok && p.nueva.racks_modo).toBe('rango');
    expect(p.ok && [p.nueva.fila, p.nueva.columna, p.nueva.mira]).toEqual([null, null, null]);
  });

  it('⛔ NEGATIVA: no se parte en el primer rack, en uno que no es de la cara, ni lo que no guarda nada', () => {
    const bn = cara('Bn', 'B', 'nones', null);
    expect(partirCara(bn, 22, 1).ok).toBe(false);
    expect(partirCara(bn, 22, 12).ok).toBe(false);
    expect(partirCara(cara('CAJA', 'CAJA', 'ninguno', null), 1, 1).ok).toBe(false);
  });

  it('unir los dos tramos los vuelve la corrida entera, sin extremos, y se queda el que empieza antes', () => {
    const a = cara('a', 'B', 'nones', [3, 1, 'abajo'], [1, 11]);
    const b = cara('b', 'B', 'nones', [3, 9, 'abajo'], [13, 21]);
    expect(unirCaras(b, a, 22)).toEqual({ ok: true, queda: 'a', retira: 'b', racks: { racks_modo: 'nones', rack_desde: null, rack_hasta: null } });
    // Dos tramos de «rango» que juntos son todo el mueble vuelven a ser «todos».
    const r1 = cara('r1', 'D', 'rango', null, [1, 1]);
    const r2 = cara('r2', 'D', 'rango', null, [2, 3]);
    expect(unirCaras(r1, r2, 3)).toEqual({ ok: true, queda: 'r1', retira: 'r2', racks: { racks_modo: 'todos', rack_desde: null, rack_hasta: null } });
  });

  it('⛔ NEGATIVA: no se unen tramos con un hueco en medio, de otro mueble, de otro modo, o que se pisan', () => {
    const a = cara('a', 'B', 'nones', null, [1, 7]);
    expect(unirCaras(a, cara('b', 'B', 'nones', null, [11, 21]), 22).ok).toBe(false);
    expect(unirCaras(a, cara('b', 'A', 'nones', null, [9, 21]), 22).ok).toBe(false);
    expect(unirCaras(a, cara('b', 'B', 'pares', null, [8, 22]), 22).ok).toBe(false);
    expect(unirCaras(a, cara('b', 'B', 'nones', null, [5, 21]), 22).ok).toBe(false);
    expect(unirCaras(a, a, 22).ok).toBe(false);
  });
});
