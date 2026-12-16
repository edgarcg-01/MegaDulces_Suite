// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver la nota de `allocation.spec.ts`).
import {
  acomodarCarga,
  diferenciasDeCarga,
  valeLlego,
  type CargaAcomodada,
  type LecturaDeCarga,
  type RenglonContado,
  type ValeDeCarga,
} from './receiving-load';

/**
 * `[PQ.190]` De qué embarque es cada caja (anexo T §10.9, DT23 y DT25). Los productos y las cantidades son supuestos; el
 * reparto contra las cargas REALES de la 07 (49 tandas, con los 12 productos que vienen en dos embarques) se corre fuera
 * del repo, que es público.
 */

const vale = (id: string, ...renglones: Array<[sku: string, esperado: number]>): ValeDeCarga => ({
  id,
  renglones: renglones.map(([sku, esperado], i) => ({ id: `${id}.${sku}.${i}`, sku, esperado })),
});
const lee = (id: string, sku: string, unidades: number, factor = 1, enVale = 'v1'): LecturaDeCarga =>
  ({ id, sku, unidades, vale: enVale, factorEn: () => factor });
/** Lo que alguien recibió escribiendo la cantidad en ESE vale: no cambia de embarque. */
const escrito = (id: string, sku: string, cantidad: number, enVale: string): LecturaDeCarga =>
  ({ id, sku, unidades: cantidad, vale: enVale, factorEn: (v) => (v === enVale ? 1 : null) });
/** Lo contado por renglón, en su unidad. */
const porRenglon = (c: CargaAcomodada, ls: LecturaDeCarga[]): Record<string, number> => {
  const o: Record<string, number> = {};
  for (const p of c.partes) {
    const f = ls.find((l) => l.id === p.lectura)?.factorEn(p.vale) ?? 1;
    const k = p.renglon ?? `${p.vale}.sobrante`;
    o[k] = Math.round(((o[k] ?? 0) + p.unidades * f) * 1000) / 1000;
  }
  return o;
};
const total = (c: CargaAcomodada, id: string): number => c.partes.filter((p) => p.lectura === id).reduce((a, p) => a + p.unidades, 0);

describe('acomodarCarga · un producto en dos embarques (DT23)', () => {
  const A = vale('v1', ['X', 60], ['SOLO1', 12]);
  const B = vale('v2', ['X', 36], ['SOLO2', 12]);
  const llegaronLosDos = [lee('s1', 'SOLO1', 1, 12), lee('s2', 'SOLO2', 1, 12)];

  it('⭐ llena primero el más viejo y pasa al otro lo que ya no cabe, partiendo la lectura', () => {
    const ls = [...llegaronLosDos, lee('x', 'X', 8, 12)];
    const c = acomodarCarga([A, B], ls);
    expect(porRenglon(c, ls)).toEqual({ 'v1.SOLO1.1': 12, 'v2.SOLO2.1': 12, 'v1.X.0': 60, 'v2.X.0': 36 });
    expect(c.partes.filter((p) => p.lectura === 'x').map((p) => p.unidades)).toEqual([5, 3]);
    expect([...c.llegaron].sort()).toEqual(['v1', 'v2']);
  });

  it('si faltó, el corto es el más nuevo', () => {
    const ls = [...llegaronLosDos, lee('x', 'X', 6, 12)];
    expect(porRenglon(acomodarCarga([A, B], ls), ls)).toMatchObject({ 'v1.X.0': 60, 'v2.X.0': 12 });
  });

  it('lo que sobra se queda en el más viejo que lo trae', () => {
    const ls = [...llegaronLosDos, lee('x', 'X', 10, 12)];
    expect(porRenglon(acomodarCarga([A, B], ls), ls)).toMatchObject({ 'v1.X.0': 84, 'v2.X.0': 36 });
  });

  it('la caja se acomoda antes que el paquete: si no, el paquete le quita su lugar en el más viejo', () => {
    const ls = [...llegaronLosDos, lee('paq', 'X', 1, 9), lee('caja', 'X', 1, 216)];
    const c = acomodarCarga([vale('v1', ['X', 216], ['SOLO1', 12]), vale('v2', ['X', 9], ['SOLO2', 12])], ls);
    expect(porRenglon(c, ls)).toMatchObject({ 'v1.X.0': 216, 'v2.X.0': 9 });
  });

  it('⭐ el orden en que se escaneó no cambia el resultado', () => {
    const ls = [lee('s1', 'SOLO1', 1, 12), lee('s2', 'SOLO2', 1, 12), lee('a', 'X', 3, 12), lee('b', 'X', 4, 12), lee('c', 'X', 1, 12)];
    const esperado = { 'v1.X.0': 60, 'v2.X.0': 36 };
    for (const orden of [[0, 1, 2, 3, 4], [4, 3, 2, 1, 0], [2, 4, 0, 3, 1]]) {
      const r = orden.map((i) => ls[i]);
      expect(porRenglon(acomodarCarga([A, B], r), r)).toMatchObject(esperado);
    }
  });
});

describe('acomodarCarga · un embarque que no llegó (DT25)', () => {
  const VIEJO = vale('v1', ['X', 36], ['SOLO1', 12]);
  const NUEVO = vale('v2', ['X', 60], ['SOLO2', 12]);

  it('⭐ no recibe cajas sólo por compartir un producto con otro que sí llegó, aunque sea el más viejo', () => {
    const ls = [lee('s2', 'SOLO2', 1, 12), lee('x', 'X', 5, 12)];
    const c = acomodarCarga([VIEJO, NUEVO], ls);
    expect([...c.llegaron]).toEqual(['v2']);
    expect(porRenglon(c, ls)).toEqual({ 'v2.SOLO2.1': 12, 'v2.X.0': 60 });
  });

  it('⭐ si lo leído no cabe en el que llegó, el otro también llegó (lo suyo se perdió) y se llena el más viejo primero', () => {
    const ls = [lee('s2', 'SOLO2', 1, 12), lee('x', 'X', 8, 12)];
    const c = acomodarCarga([VIEJO, NUEVO], ls);
    expect([...c.llegaron].sort()).toEqual(['v1', 'v2']);
    expect(porRenglon(c, ls)).toMatchObject({ 'v1.X.0': 36, 'v2.X.0': 60 });
  });

  it('una caja de más tampoco: se queda en el que llegó aunque al otro le falte menos de una', () => {
    const ls = [lee('s1', 'SOLO1', 1, 12), lee('x', 'X', 3, 12)];
    const c = acomodarCarga([vale('v1', ['X', 24], ['SOLO1', 12]), vale('v2', ['X', 10], ['SOLO2', 12])], ls);
    expect([...c.llegaron]).toEqual(['v1']);
    expect(porRenglon(c, ls)).toEqual({ 'v1.SOLO1.1': 12, 'v1.X.0': 36 });
  });

  it('⭐ un sobrante no hace llegar a un embarque, y se va con uno que sí llegó', () => {
    const ls = [lee('s2', 'SOLO2', 1, 12), lee('z', 'Z', 2, 10, 'v1')];
    const c = acomodarCarga([VIEJO, NUEVO], ls);
    expect([...c.llegaron]).toEqual(['v2']);
    expect(c.partes.find((p) => p.lectura === 'z')).toEqual({ lectura: 'z', vale: 'v2', renglon: null, unidades: 2 });
  });

  it('un sobrante no se mueve si su vale llegó, ni si no llegó ninguno', () => {
    const z = lee('z', 'Z', 2, 10, 'v2');
    expect(acomodarCarga([VIEJO, NUEVO], [lee('s2', 'SOLO2', 1, 12), lee('s1', 'SOLO1', 1, 12), z]).partes.find((p) => p.lectura === 'z')?.vale).toBe('v2');
    const nadie = acomodarCarga([VIEJO, NUEVO], [z]);
    expect(nadie.partes[0].vale).toBe('v2');
    expect(nadie.llegaron.size).toBe(0);
  });

  it('dos embarques con los mismos productos: lo que alcanza para el más viejo no hace llegar al otro', () => {
    const c = acomodarCarga([vale('v1', ['X', 36]), vale('v2', ['X', 36])], [lee('x', 'X', 3, 12)]);
    expect([...c.llegaron]).toEqual(['v1']);
  });

  it('⭐ sin nada que sólo él traiga, llegó el que queda completo, no el más viejo', () => {
    // Carga real del 31-oct: el viejo y el nuevo traen los mismos dos productos, y un tercero trae además uno de ellos.
    const viejo = vale('v1', ['P', 180], ['Q', 90]);
    const otro = vale('v2', ['P', 180], ['Q', 54]);
    const grande = vale('v3', ['Q', 216], ['SOLO3', 12]);
    const ls = [lee('s3', 'SOLO3', 1, 12), lee('p', 'P', 10, 18), lee('q', 'Q', 15, 18)];
    const c = acomodarCarga([viejo, otro, grande], ls);
    expect([...c.llegaron].sort()).toEqual(['v2', 'v3']);
    expect(porRenglon(c, ls)).toEqual({ 'v2.P.0': 180, 'v2.Q.1': 54, 'v3.Q.0': 216, 'v3.SOLO3.1': 12 });
  });

  it('⭐ lo recibido a mano en un vale se queda en él, aunque se acomode al final, y prueba que llegó', () => {
    const ls = [lee('s2', 'SOLO2', 1, 12), lee('x', 'X', 7, 12), escrito('m', 'X', 12, 'v1')];
    const c = acomodarCarga([VIEJO, NUEVO], ls);
    expect([...c.llegaron].sort()).toEqual(['v1', 'v2']);
    expect(porRenglon(c, ls)).toEqual({ 'v1.X.0': 36, 'v2.X.0': 60, 'v2.SOLO2.1': 12 });
    // Aunque no se lea nada más de él.
    const solo = [lee('s2', 'SOLO2', 1, 12), escrito('m', 'X', 36, 'v1')];
    expect(porRenglon(acomodarCarga([VIEJO, NUEVO], solo), solo)).toEqual({ 'v1.X.0': 36, 'v2.SOLO2.1': 12 });
    // Y no hace llegar a otro que quedaría completo con lo demás.
    const dos = [escrito('m', 'X', 12, 'v1'), lee('x', 'X', 1, 12)];
    expect([...acomodarCarga([vale('v1', ['X', 36]), vale('v2', ['X', 12])], dos).llegaron]).toEqual(['v1']);
  });
});

describe('acomodarCarga · dentro de un embarque', () => {
  const V = vale('v1', ['X', 216], ['X', 9]); // la caja en un renglón y el paquete en otro

  it('⭐ la caja y el paquete caen cada uno en su renglón aunque el paquete se lea primero', () => {
    const ls = [lee('paq', 'X', 1, 9), lee('caja', 'X', 1, 216)];
    expect(porRenglon(acomodarCarga([V], ls), ls)).toEqual({ 'v1.X.0': 216, 'v1.X.1': 9 });
  });

  it('si sólo llegó el paquete, llena su renglón y el de la caja queda faltando', () => {
    const ls = [lee('paq', 'X', 1, 9)];
    expect(porRenglon(acomodarCarga([V], ls), ls)).toEqual({ 'v1.X.1': 9 });
  });

  it('una caja que no cabe entera va al renglón corto, no a uno lleno', () => {
    const v = vale('v1', ['X', 24], ['X', 10]);
    const ls = [lee('a', 'X', 3, 12)];
    expect(porRenglon(acomodarCarga([v], ls), ls)).toEqual({ 'v1.X.0': 24, 'v1.X.1': 12 });
  });

  it('con factor decimal y con kilos no se pierde ni se inventa nada', () => {
    const v = vale('v1', ['Q', 220.1], ['K', 12.5]);
    const ls = [lee('q', 'Q', 10, 22.01), lee('k', 'K', 12.5)];
    expect(porRenglon(acomodarCarga([v], ls), ls)).toEqual({ 'v1.Q.0': 220.1, 'v1.K.1': 12.5 });
  });

  it('el SKU se compara sin espacios ni mayúsculas', () => {
    const ls = [lee('x', ' x ', 1, 12)];
    expect(acomodarCarga([vale('v1', ['X', 12])], ls).partes[0].renglon).toBe('v1.X.0');
  });
});

describe('acomodarCarga · nunca pierde ni inventa una lectura', () => {
  it('⭐ la suma de las partes es lo leído, en 300 cargas al azar, y acomodar otra vez da lo mismo', () => {
    let s = 7;
    const azar = (n: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; };
    for (let i = 0; i < 300; i++) {
      const vales = Array.from({ length: 1 + azar(5) }, (_, v) =>
        vale(`v${v}`, ...Array.from({ length: 1 + azar(4) }, (): [string, number] => [`P${azar(6)}`, 12 * (1 + azar(6))])));
      const ls = Array.from({ length: azar(12) }, (_, k) => lee(`l${k}`, `P${azar(8)}`, 1 + azar(9), [1, 6, 12][azar(3)], vales[azar(vales.length)].id));
      const c = acomodarCarga(vales, ls);
      for (const l of ls) expect(total(c, l.id)).toBe(l.unidades);
      expect(c.partes.every((p) => p.unidades > 0)).toBe(true);
      const otra = acomodarCarga(vales, ls.map((l) => ({ ...l, vale: c.partes.find((p) => p.lectura === l.id)?.vale ?? l.vale })));
      expect(otra).toEqual(c);
    }
  });

  it('en un vale donde no hay factor no se pone, y si no lo hay en ninguno se queda donde está', () => {
    const vales = [vale('v1', ['X', 24]), vale('v2', ['X', 24])];
    const soloEnV2: LecturaDeCarga = { id: 'x', sku: 'X', vale: 'v2', unidades: 1, factorEn: (v) => (v === 'v2' ? 12 : null) };
    expect(acomodarCarga(vales, [soloEnV2]).partes).toEqual([{ lectura: 'x', vale: 'v2', renglon: 'v2.X.0', unidades: 1 }]);
    const c = acomodarCarga(vales, [{ ...soloEnV2, factorEn: () => null }]);
    expect(c.partes).toEqual([{ lectura: 'x', vale: 'v2', renglon: null, unidades: 1 }]);
    expect(c.llegaron.size).toBe(0);
  });
});

describe('valeLlego', () => {
  it('con algo suyo contado sí; con puro sobrante o con nada, no', () => {
    expect(valeLlego([{ esperado: 12, recibido: 0 }, { esperado: 5, recibido: 1 }])).toBe(true);
    expect(valeLlego([{ esperado: 12, recibido: 0 }, { esperado: 0, recibido: 40 }])).toBe(false);
    expect(valeLlego([])).toBe(false);
  });
});

describe('diferenciasDeCarga', () => {
  const r = (o: Partial<RenglonContado>): RenglonContado => ({
    sku: 'X', nombre: 'PALETA X', unidad: 'PAQ', esperado: 0, recibido: 0, empaques: [{ unidad: 'CJA', factor: 12 }], discrepa: false, embarque: '0000001', ...o,
  });

  it('⭐ suma los embarques: lo que uno tiene de más y otro de menos no es una diferencia', () => {
    const d = diferenciasDeCarga([r({ esperado: 24, recibido: 36 }), r({ esperado: 24, recibido: 12, embarque: '0000002' })]);
    expect(d).toEqual({ diferencias: [], iguales: 1 });
  });

  it('faltante en empaques: 2 de 5 cajas, con sus embarques', () => {
    const d = diferenciasDeCarga([r({ esperado: 36, recibido: 24 }), r({ esperado: 24, recibido: 0, embarque: '0000002' })]);
    expect(d.diferencias).toEqual([{
      sku: 'X', nombre: 'PALETA X', tipo: 'faltante', unidad: 'PAQ', esperado: 60, contado: 24,
      empaque: { unidad: 'CJA', factor: 12 }, discrepa: false, embarques: ['0000001', '0000002'],
    }]);
  });

  it('si no sale entero en el empaque, o vino en dos, se dice en la unidad del renglón', () => {
    expect(diferenciasDeCarga([r({ esperado: 24, recibido: 13 })]).diferencias[0].empaque).toBeNull();
    expect(diferenciasDeCarga([r({ esperado: 24 }), r({ esperado: 36, empaques: [{ unidad: 'CJA', factor: 6 }] })]).diferencias[0].empaque).toBeNull();
  });

  it('faltantes primero; el producto que nadie traía es sobrante y no tiene empaque del embarque', () => {
    const d = diferenciasDeCarga([
      r({ sku: 'Z', nombre: 'A CHICLE', recibido: 40, empaques: [] }),
      r({ esperado: 24, recibido: 12, discrepa: true }),
    ]).diferencias;
    expect(d.map((x) => [x.sku, x.tipo, x.empaque, x.embarques])).toEqual([['X', 'faltante', { unidad: 'CJA', factor: 12 }, ['0000001']], ['Z', 'sobrante', null, []]]);
    expect(d[0].discrepa).toBe(true);
  });

  it('un renglón en cero de los dos lados no cuenta ni como igual', () => {
    expect(diferenciasDeCarga([r({})])).toEqual({ diferencias: [], iguales: 0 });
  });
});
