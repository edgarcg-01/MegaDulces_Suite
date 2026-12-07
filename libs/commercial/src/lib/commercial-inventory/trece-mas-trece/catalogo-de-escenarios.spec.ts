/**
 * `[ICR.13+13.O7]` El catálogo de escenarios, SIN base: que la lista sea la que dice ser.
 *
 * El catálogo es código (E1) y sus IDs se citan como evidencia (E2). Aquí se fija lo que no puede moverse sin
 * que alguien lo decida: cuántos hay, que ningún ID ni ninguna marca se repita, que armar dos veces dé lo mismo,
 * que cada falla siembre algo, y que la repetición de Yurécuaro siembre a las tasas que declara.
 */
import { catalogo, COMBINABLES, lugaresDe, marcaDe, seleccionar, TASAS_DE_YURECUARO, type Entrada } from './catalogo-de-escenarios.arnes-it';

const todas = catalogo();
const de = (f: string): Entrada[] => todas.filter((e) => e.familia === f);
const una = (id: string): Entrada => {
  const e = todas.find((x) => x.id === id);
  if (!e) throw new Error(`el catálogo no tiene ${id}`);
  return e;
};

describe('[ICR.13+13.O7] el catálogo de escenarios (sin base)', () => {
  it('tiene las cuatro familias, con los tamaños que se fijaron', () => {
    expect({ F: de('F').length, N: de('N').length, C: de('C').length, Y: de('Y').length, total: todas.length }).toEqual({ F: 35, N: 228, C: 120, Y: 2, total: 385 });
  });

  it('ningún ID se repite, y todos tienen la forma familia-número', () => {
    const ids = todas.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of todas) expect(e.id, e.titulo).toMatch(e.familia === 'F' ? /^F-\d\d[a-z]?$/ : e.familia === 'Y' ? /^Y-\d$/ : new RegExp(`^${e.familia}-\\d{3}$`));
  });

  it('el ID no se renumera: los extremos de cada familia siguen siendo los mismos escenarios', () => {
    expect(['F-00', 'F-34', 'N-001', 'N-224', 'N-228', 'C-001', 'C-120', 'Y-1', 'Y-2'].map((id) => `${id} ${una(id).semilla}`)).toEqual([
      'F-00 cat13|F|00', 'F-34 cat13|F|34', 'N-001 cat13|N|T1P0G0|1', 'N-224 cat13|N|T5P3G3|1', 'N-228 cat13|N|T6P3G3|1', 'C-001 cat13|C|1', 'C-120 cat13|C|120', 'Y-1 cat13|Y|1', 'Y-2 cat13|Y|2',
    ]);
  });

  it('ninguna marca se repite (es el código del almacén y de Kepler en la base) y toda semilla tiene 8 caracteres o más', () => {
    const marcas = todas.map((e) => marcaDe(e.id, e.semilla));
    expect(new Set(marcas).size).toBe(marcas.length);
    // El servicio rechaza una semilla corta: «sample_seed debe tener al menos 8 caracteres».
    expect(todas.filter((e) => e.semilla.length < 8).map((e) => e.id)).toEqual([]);
  });

  it('armar es una función pura: dos veces da el mismo escenario', () => {
    const distintos = todas.filter((e) => e.corrida !== 'pesado').filter((e) => JSON.stringify(e.armar()) !== JSON.stringify(e.armar()));
    expect(distintos.map((e) => e.id)).toEqual([]);
    const y2 = una('Y-2');
    expect(JSON.stringify(y2.armar()) === JSON.stringify(y2.armar())).toBe(true);
  });

  it('cada falla simple siembra algo: su escenario no es el de su control', () => {
    const loSembrado = (e: Entrada) => {
      const x = e.armar();
      return JSON.stringify({ conducta: x.conducta, recuento: x.recuento ?? null, fallas: x.fallas ?? null, kepler: x.almacen.kepler, recontadores: x.recontadores });
    };
    const iguales = de('F')
      .filter((e) => e.id !== 'F-00' && e.id !== 'F-00b')
      .filter((e) => loSembrado(e) === loSembrado(una(e.armar().contadores === 1 ? 'F-00' : 'F-00b')));
    expect(iguales.map((e) => e.id)).toEqual([]);
    // Y los controles no siembran nada.
    for (const id of ['F-00', 'F-00b']) expect(una(id).siembra).toEqual([]);
  });

  it('las fallas simples siembran en lugares que el piso base SÍ tiene', () => {
    const fuera: string[] = [];
    for (const e of de('F')) {
      const x = e.armar();
      const lugares = new Set(lugaresDe(x.almacen).map((l) => l.lugar));
      for (const l of [...Object.keys(x.conducta?.fijo ?? {}), ...Object.keys(x.fallas?.repetidas ?? {}), ...Object.keys(x.fallas?.reenviadas ?? {}), ...(x.fallas?.tardias ?? [])]) if (!lugares.has(l)) fuera.push(`${e.id}: ${l}`);
    }
    expect(fuera).toEqual([]);
  });

  it('las combinadas llevan de dos a cuatro fallas de la lista, y entre todas las usan todas', () => {
    const usadas = new Set<string>();
    for (const e of de('C')) {
      expect(e.siembra.length, e.id).toBeGreaterThanOrEqual(2);
      expect(e.siembra.length, e.id).toBeLessThanOrEqual(4);
      for (const s of e.siembra) {
        expect(COMBINABLES as readonly string[], `${e.id}: ${s}`).toContain(s);
        usadas.add(s);
      }
    }
    expect([...usadas].sort()).toEqual([...COMBINABLES].sort());
  });

  it('«siempre» corre las fallas simples, una muestra fija de las demás y la repetición chica', () => {
    const s = seleccionar(todas, {});
    const cuenta = (f: string) => s.filter((e) => e.familia === f).length;
    expect({ F: cuenta('F'), N: cuenta('N'), C: cuenta('C'), Y: cuenta('Y') }).toEqual({ F: 35, N: 20, C: 10, Y: 1 });
    expect(seleccionar(todas, { completo: true }).length).toBe(384);
    expect(seleccionar(todas, { completo: true, pesado: true }).length).toBe(385);
  });

  it('las partes reparten el catálogo completo sin perder ni repetir, y la familia F va entera en la primera', () => {
    const n = 4;
    const partes = [1, 2, 3, 4].map((i) => seleccionar(todas, { completo: true, parte: `${i}/${n}` }));
    const juntas = partes.flat().map((e) => e.id).sort();
    expect(juntas).toEqual(seleccionar(todas, { completo: true }).map((e) => e.id).sort());
    expect(partes[0].filter((e) => e.familia === 'F').length).toBe(35);
    for (const p of partes.slice(1)) expect(p.filter((e) => e.familia === 'F').length).toBe(0);
    expect(() => seleccionar(todas, { parte: '5/4' })).toThrow(/SIM13_PARTE/);
  });

  it('`SIM13_SOLO` escoge por ID o por prefijo', () => {
    expect(seleccionar(todas, { solo: 'F-06, C-017' }).map((e) => e.id)).toEqual(['F-06', 'C-017']);
    expect(seleccionar(todas, { solo: 'Y-' }).map((e) => e.id)).toEqual(['Y-1', 'Y-2']);
  });

  it('la repetición de Yurécuaro siembra cada falla a la tasa que declara (tamaño real, ±40 %)', () => {
    const x = una('Y-2').armar();
    const R = TASAS_DE_YURECUARO;
    const equivocados = new Set([...Object.keys(x.fallas?.anaquelEquivocado ?? {}), ...Object.values(x.fallas?.anaquelEquivocado ?? {})]);
    const lugares = lugaresDe(x.almacen).filter((l) => !equivocados.has(l.anaquel));
    const fijo = x.conducta?.fijo ?? {};
    const n = { se_brinca: 0, anota_mal: 0, anota_mal_por_una: 0, cajas_por_piezas: 0, cero_tecleado: 0, captura_doble: Object.keys(x.fallas?.repetidas ?? {}).length, captura_tardia: (x.fallas?.tardias ?? []).length };
    for (const l of lugares) {
      const q = fijo[l.lugar];
      if (q === undefined) throw new Error(`Y-2 no fijó lo que se teclea en ${l.lugar}`);
      if (q === null) n.se_brinca++;
      else if (q === l.piezas) continue;
      else if (q === 0) n.cero_tecleado++;
      else if (Math.abs(q - l.piezas) === 1) n.anota_mal_por_una++;
      else if (q === Math.round(l.piezas / 12)) n.cajas_por_piezas++;
      else n.anota_mal++;
    }
    const fuera: string[] = [];
    for (const [k, veces] of Object.entries(n)) {
      const esperado = R[k as keyof typeof n] * lugares.length;
      if (veces < esperado * 0.6 || veces > esperado * 1.4) fuera.push(`${k}: ${veces} de ${lugares.length} lugares; a su tasa serían ${Math.round(esperado)}`);
    }
    expect(fuera).toEqual([]);
    // Dos anaqueles de 56 se contaron mirando otro.
    expect(Object.keys(x.fallas?.anaquelEquivocado ?? {}).length).toBe(2);
    // Kepler: 8 % de renglones en negativo que nadie tiene en el piso.
    expect(Object.entries(x.almacen.kepler).filter(([s, q]) => s.startsWith('G') && q < 0).length).toBe(Math.round(2300 * R.kepler_negativo));
  });
});
