/**
 * `[ICR.Z1.16]` Las reglas puras de la ayuda por niveles (decisión 22): partir la mitad superior,
 * elegir el tramo con más pendientes, y el dueño único de cada nivel.
 */
import {
  elegirTramo,
  nivelEsDeOtroPuro,
  nivelesPorCerrarPuro,
  partirMitadSuperior,
  tramosDelAnaquel,
  type FilaDeDueno,
  type NivelMin,
  type Tramo,
} from './inventory-level-help.service';
import type { NivelDelRack } from './niveles-del-rack';

const nv = (i: number, estado: NivelDelRack['estado'] = 'pendiente'): NivelDelRack => ({ bin_id: `b${i}`, code: `TC06${i}`, nivel: i, estado });
const min = (i: number): NivelMin => ({ bin_id: `b${i}`, code: `TC06${i}`, nivel: i });
const fila = (i: number, owner: string, closed = false): FilaDeDueno => ({
  bin_id: `b${i}`, owner_user_id: owner, owner_nombre: owner, given_by_user_id: 'laura', since: '2026-12-02T10:00:00Z', closed_at: closed ? '2026-12-02T11:00:00Z' : null,
});
const tramo = (code: string, n: number, dueno = 'laura', pass = 1, walk: number | null = 1): Tramo => ({
  rack_state_id: code, aisle_id: code, code, pass, walk_sequence: walk, dueno: { user_id: dueno, nombre: dueno },
  pendientes: Array.from({ length: n }, (_, i) => min(i + 1)),
});

describe('[ICR.Z1.16] partirMitadSuperior', () => {
  it('5 pendientes → cede 4 y 5, se queda 1 a 3 (el ejemplo de la decisión)', () => {
    const r = partirMitadSuperior([1, 2, 3, 4, 5].map(min));
    expect(r?.cede.map((x) => x.nivel)).toEqual([4, 5]);
    expect(r?.queda.map((x) => x.nivel)).toEqual([1, 2, 3]);
  });
  it('sin importar el orden de entrada; 2 pendientes → 1 y 1; 3 → cede 1', () => {
    expect(partirMitadSuperior([min(5), min(2)])?.cede.map((x) => x.nivel)).toEqual([5]);
    expect(partirMitadSuperior([min(3), min(1), min(2)])?.cede.map((x) => x.nivel)).toEqual([3]);
  });
  it('⛔ con menos de 2 no se parte', () => {
    expect(partirMitadSuperior([min(1)])).toBeNull();
    expect(partirMitadSuperior([])).toBeNull();
  });
  it('un nivel sin número va al final (arriba)', () => {
    const r = partirMitadSuperior([{ bin_id: 'x', code: 'TC06X', nivel: null }, min(1)]);
    expect(r?.cede.map((x) => x.code)).toEqual(['TC06X']);
  });
});

describe('[ICR.Z1.16] elegirTramo', () => {
  it('el de más pendientes; nunca uno propio; mínimo 2', () => {
    expect(elegirTramo([tramo('TC06', 3), tramo('TC07', 5)], 'pedro')?.code).toBe('TC07');
    expect(elegirTramo([tramo('TC06', 3), tramo('TC07', 5, 'pedro')], 'pedro')?.code).toBe('TC06');
    expect(elegirTramo([tramo('TC06', 1), tramo('TC07', 1)], 'pedro')).toBeNull();
  });
  it('desempate: vuelta más baja, luego recorrido, luego etiqueta', () => {
    expect(elegirTramo([tramo('TC09', 3, 'a', 2), tramo('TC08', 3, 'b', 1)], 'x')?.code).toBe('TC08');
    expect(elegirTramo([tramo('TC09', 3, 'a', 1, 2), tramo('TC08', 3, 'b', 1, 5)], 'x')?.code).toBe('TC09');
    expect(elegirTramo([tramo('TC09', 3, 'a', 1, null), tramo('TC08', 3, 'b', 1, null)], 'x')?.code).toBe('TC08');
  });
});

describe('[ICR.Z1.16] tramosDelAnaquel', () => {
  const rack = { rack_state_id: 's', aisle_id: 'r', code: 'TC06', pass: 1, walk_sequence: 1, holder: { user_id: 'laura', nombre: 'Laura' } };
  it('sin partir: todos los pendientes son de quien tiene el anaquel; contados y vacíos no cuentan', () => {
    const t = tramosDelAnaquel(rack, [nv(1, 'contado'), nv(2, 'vacio'), nv(3), nv(4)], []);
    expect(t.map((x) => [x.dueno.user_id, x.pendientes.map((p) => p.nivel)])).toEqual([['laura', [3, 4]]]);
  });
  it('partido: cada pendiente a su dueño; una fila cerrada ya no es de nadie por contar', () => {
    const t = tramosDelAnaquel(rack, [nv(1), nv(2), nv(3), nv(4), nv(5)], [fila(4, 'pedro'), fila(5, 'pedro', true)]);
    expect(t.map((x) => [x.dueno.user_id, x.pendientes.map((p) => p.nivel)])).toEqual([['laura', [1, 2, 3]], ['pedro', [4]]]);
  });
});

describe('[ICR.Z1.16] dueño único', () => {
  const filas = [fila(4, 'pedro'), fila(5, 'pedro')];
  it('el nivel con fila es de su dueño; sin fila, de quien tiene el anaquel', () => {
    expect(nivelEsDeOtroPuro('b4', filas, 'laura', 'laura')).toBe('pedro');
    expect(nivelEsDeOtroPuro('b2', filas, 'laura', 'pedro')).toBe('laura');
    expect(nivelEsDeOtroPuro('b4', filas, 'laura', 'pedro')).toBeNull();
    expect(nivelEsDeOtroPuro('b2', filas, 'laura', 'laura')).toBeNull();
  });
  it('⛔ CONTROL: un anaquel sin partir no restringe nada aquí', () => {
    expect(nivelEsDeOtroPuro('b4', [], 'laura', 'pedro')).toBeNull();
  });
  it('lo que cada quien tiene que cerrar: lo suyo abierto', () => {
    const niveles = [1, 2, 3, 4, 5].map(min);
    expect(nivelesPorCerrarPuro(niveles, filas, 'laura', 'laura').map((x) => x.nivel)).toEqual([1, 2, 3]);
    expect(nivelesPorCerrarPuro(niveles, filas, 'laura', 'pedro').map((x) => x.nivel)).toEqual([4, 5]);
    expect(nivelesPorCerrarPuro(niveles, [fila(4, 'pedro', true), fila(5, 'pedro')], 'laura', 'pedro').map((x) => x.nivel)).toEqual([5]);
    expect(nivelesPorCerrarPuro(niveles, [], 'laura', 'laura')).toHaveLength(5);
  });
});
