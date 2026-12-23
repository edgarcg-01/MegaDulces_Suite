import { GuardaConCaducidad } from './en-curso.guarda';

/**
 * `[PQ.97]` C2 — Lo guardado de «En curso» (D10). Reloj a mano: cada caso dice qué minuto es.
 * Los cálculos devuelven un número que dice cuántas veces se calculó, para ver si se volvió a calcular o no.
 */
const MIN = 60_000;

function reloj(inicio = 0) {
  let t = inicio;
  return { ahora: () => t, avanzar: (ms: number) => { t += ms; } };
}

describe('GuardaConCaducidad', () => {
  it('guarda lo calculado y lo vuelve a calcular cuando caduca', async () => {
    const r = reloj();
    const g = new GuardaConCaducidad<number>(10 * MIN, 8, r.ahora);
    let veces = 0;
    const calc = async () => ({ valor: ++veces, guardar: true });
    expect((await g.obtener('a', calc)).valor).toBe(1);
    r.avanzar(9 * MIN);
    expect((await g.obtener('a', calc)).valor).toBe(1); // minuto 9: sigue guardado
    r.avanzar(1 * MIN);
    expect((await g.obtener('a', calc)).valor).toBe(2); // minuto 10: caducó
    expect(veces).toBe(2);
  });

  it('dice cuándo se calculó lo que entrega (la pantalla muestra su edad)', async () => {
    const r = reloj(5 * MIN);
    const g = new GuardaConCaducidad<string>(10 * MIN, 8, r.ahora);
    await g.obtener('a', async () => ({ valor: 'x', guardar: true }));
    r.avanzar(3 * MIN);
    expect((await g.obtener('a', async () => ({ valor: 'y', guardar: true }))).at).toBe(5 * MIN);
  });

  it('dos consultas al mismo tiempo calculan una sola vez', async () => {
    const g = new GuardaConCaducidad<number>(10 * MIN, 8, reloj().ahora);
    let veces = 0;
    let soltar!: () => void;
    const espera = new Promise<void>((res) => { soltar = res; });
    const calc = async () => { veces++; await espera; return { valor: 7, guardar: true }; };
    const p1 = g.obtener('a', calc);
    const p2 = g.obtener('a', calc);
    soltar();
    expect([(await p1).valor, (await p2).valor]).toEqual([7, 7]);
    expect(veces).toBe(1);
  });

  it('un cálculo que falla no se guarda: los que esperaban reciben el error y la siguiente consulta calcula otra vez', async () => {
    const g = new GuardaConCaducidad<number>(10 * MIN, 8, reloj().ahora);
    let veces = 0;
    const malo = async () => { veces++; throw new Error('se cayó la fuente'); };
    const p1 = g.obtener('a', malo);
    const p2 = g.obtener('a', malo);
    await expect(p1).rejects.toThrow('se cayó la fuente');
    await expect(p2).rejects.toThrow('se cayó la fuente');
    expect(veces).toBe(1);
    expect(g.tamano).toBe(0);
    expect((await g.obtener('a', async () => ({ valor: 3, guardar: true }))).valor).toBe(3);
  });

  it('un cálculo que truena sin promesa tampoco queda atorado como «en camino»', async () => {
    const g = new GuardaConCaducidad<number>(10 * MIN, 8, reloj().ahora);
    const truena = (() => { throw new Error('sin promesa'); }) as unknown as () => Promise<{ valor: number; guardar: boolean }>;
    await expect(g.obtener('a', truena)).rejects.toThrow('sin promesa');
    expect((await g.obtener('a', async () => ({ valor: 4, guardar: true }))).valor).toBe(4);
  });

  it('«no lo guardes» contesta lo calculado y la siguiente consulta calcula otra vez', async () => {
    const g = new GuardaConCaducidad<number>(10 * MIN, 8, reloj().ahora);
    let veces = 0;
    const calc = async () => ({ valor: ++veces, guardar: false });
    expect((await g.obtener('a', calc)).valor).toBe(1);
    expect((await g.obtener('a', calc)).valor).toBe(2);
    expect(g.tamano).toBe(0);
  });

  it('al guardar una llave nueva del mismo grupo borra la vieja; la de otro grupo se queda', async () => {
    const g = new GuardaConCaducidad<string>(10 * MIN, 8, reloj().ahora);
    const v = (valor: string) => async () => ({ valor, guardar: true });
    await g.obtener('t1:nav:dia1', v('vieja'), 't1:nav:');
    await g.obtener('t1:sv:dia1', v('otra temporada'), 't1:sv:');
    await g.obtener('t1:nav:dia2', v('nueva'), 't1:nav:');
    expect(g.tamano).toBe(2);
    let recalculo = false;
    await g.obtener('t1:nav:dia1', async () => { recalculo = true; return { valor: 'otra vez', guardar: false }; }, 't1:nav:');
    expect(recalculo).toBe(true);
    expect((await g.obtener('t1:sv:dia1', v('no debe calcular'))).valor).toBe('otra temporada');
  });

  it('nunca pasa del tope: sale la más vieja', async () => {
    const g = new GuardaConCaducidad<string>(10 * MIN, 2, reloj().ahora);
    const v = (valor: string) => async () => ({ valor, guardar: true });
    await g.obtener('a', v('a'));
    await g.obtener('b', v('b'));
    await g.obtener('c', v('c'));
    expect(g.tamano).toBe(2);
    expect((await g.obtener('b', v('b2'))).valor).toBe('b');
    expect((await g.obtener('a', v('a2'))).valor).toBe('a2');
  });
});
