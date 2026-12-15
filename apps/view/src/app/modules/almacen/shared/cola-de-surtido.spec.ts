import { describe, expect, it } from 'vitest';
import { Almacen, ColaDeSurtido, esErrorDeRed, estadoMientrasEspera } from './cola-de-surtido';

/** Un almacenamiento en memoria que, como localStorage, sólo guarda texto. */
function memoria(): Almacen & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (k) => datos.get(k) ?? null,
    setItem: (k, v) => void datos.set(k, String(v)),
    removeItem: (k) => void datos.delete(k),
  };
}

const ANTES = { qty_picked: null, status: 'pendiente' };

describe('[GP.ST.16] ColaDeSurtido', () => {
  it('lo marcado sin señal queda guardado en el equipo, por surtido y por renglón', () => {
    const m = memoria();
    new ColaDeSurtido(m).poner('ola-1', 'l-1', { qty_picked: 5 }, ANTES, 100);
    // Otra instancia (la pestaña se cerró y se volvió a abrir) lo sigue viendo: D-T20.
    const otra = new ColaDeSurtido(m);
    expect(otra.de('ola-1')['l-1'].cuerpo.qty_picked).toBe(5);
    expect(otra.de('ola-2')).toEqual({});
  });

  it('dos marcas al mismo renglón: gana la última y el «antes» es el de la primera', () => {
    const c = new ColaDeSurtido(memoria());
    c.poner('ola-1', 'l-1', { qty_picked: 5 }, ANTES, 100);
    c.poner('ola-1', 'l-1', { qty_picked: 3, reason_code: 'no_habia' }, { qty_picked: 5, status: 'faltante' }, 200);
    const r = c.de('ola-1')['l-1'];
    expect(r.cuerpo).toEqual({ qty_picked: 3, reason_code: 'no_habia' });
    expect(r.antes).toEqual(ANTES);
    expect(Object.keys(c.de('ola-1'))).toHaveLength(1);
  });

  it('⭐ si lo volvió a marcar mientras el envío iba en camino, lo nuevo NO se borra', () => {
    const c = new ColaDeSurtido(memoria());
    const enviado = c.poner('ola-1', 'l-1', { qty_picked: 5 }, ANTES, 100);
    c.poner('ola-1', 'l-1', { qty_picked: 4 }, ANTES, 200); // mientras tanto
    expect(c.quitarSiNoCambio('ola-1', 'l-1', enviado)).toBe(false);
    expect(c.de('ola-1')['l-1'].cuerpo.qty_picked).toBe(4);
  });

  it('lo enviado sin cambios sí se quita, y sin pendientes no deja la llave', () => {
    const m = memoria();
    const c = new ColaDeSurtido(m);
    const enviado = c.poner('ola-1', 'l-1', { qty_picked: 5 }, ANTES, 100);
    expect(c.quitarSiNoCambio('ola-1', 'l-1', enviado)).toBe(true);
    expect(c.de('ola-1')).toEqual({});
    expect(m.datos.size).toBe(0);
  });

  it('borrar un surtido dice cuántos renglones no entraron', () => {
    const c = new ColaDeSurtido(memoria());
    c.poner('ola-1', 'l-1', { qty_picked: 5 }, ANTES, 100);
    c.poner('ola-1', 'l-2', { qty_picked: 0, status: 'agotado' }, ANTES, 100);
    expect(c.borrar('ola-1')).toBe(2);
    expect(c.de('ola-1')).toEqual({});
  });

  it('un valor roto en el equipo no truena: se lee como vacío', () => {
    const m = memoria();
    m.setItem('gp.surtir.cola.v1.ola-1', '{roto');
    expect(new ColaDeSurtido(m).de('ola-1')).toEqual({});
    m.setItem('gp.surtir.cola.v1.ola-1', '[1,2]');
    expect(new ColaDeSurtido(m).de('ola-1')).toEqual({});
  });

  it('sin almacenamiento (navegador bloqueado) no truena', () => {
    const c = new ColaDeSurtido(null);
    expect(c.poner('ola-1', 'l-1', { qty_picked: 1 }, ANTES, 1).cuerpo.qty_picked).toBe(1);
    expect(c.de('ola-1')).toEqual({});
    expect(c.borrar('ola-1')).toBe(0);
  });
});

describe('[GP.ST.16] estadoMientrasEspera — la misma regla del servidor', () => {
  it.each([
    [{ qty_picked: 10 }, 10, 'surtido'],
    [{ qty_picked: 4 }, 10, 'faltante'],
    [{ qty_picked: 0 }, 10, 'agotado'],
    [{ qty_picked: 0, status: 'danado' }, 10, 'danado'],
    [{ qty_picked: 10, status: 'faltante' }, 10, 'faltante'],
    [{ qty_picked: 4, status: 'inventado' }, 10, 'faltante'],
  ])('%o de %i → %s', (cuerpo, pedido, esperado) => {
    expect(estadoMientrasEspera(cuerpo, pedido)).toBe(esperado);
  });
});

describe('[GP.ST.16] esErrorDeRed', () => {
  it('sin respuesta, tiempo agotado o equipo sin señal: es de red', () => {
    expect(esErrorDeRed({ status: 0 }, true)).toBe(true);
    expect(esErrorDeRed({ name: 'TimeoutError' }, true)).toBe(true);
    expect(esErrorDeRed({ status: 500 }, false)).toBe(true);
  });

  it('el servidor contestó (500, 409, 400): no es de red, reenviar no lo arregla', () => {
    expect(esErrorDeRed({ status: 500 }, true)).toBe(false);
    expect(esErrorDeRed({ status: 409 }, true)).toBe(false);
    expect(esErrorDeRed({ status: 400 }, true)).toBe(false);
    expect(esErrorDeRed(null, true)).toBe(false);
    expect(esErrorDeRed(new Error('x'), true)).toBe(false);
  });
});
