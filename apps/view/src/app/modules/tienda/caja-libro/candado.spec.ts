/**
 * `[PDV.R1]` El candado de respaldo (sin Web Locks, en http) y la detección del consecutivo tomado por otra pestaña.
 */
import { candadoDelNavegador, esConsecutivoTomado } from './libro-caja.service';

const pausa = () => new Promise((r) => setTimeout(r, 1));

describe('[PDV.R1] candado sin Web Locks', () => {
  it('corre en fila: nunca dos a la vez, aunque una falle', async () => {
    const candado = candadoDelNavegador(undefined);
    let adentro = 0;
    let maximo = 0;
    const tarea = (falla: boolean) => candado('x', async () => {
      adentro++; maximo = Math.max(maximo, adentro); await pausa(); adentro--;
      if (falla) throw new Error('falló');
      return 1;
    });
    const r = await Promise.allSettled([tarea(false), tarea(true), tarea(false), tarea(false)]);
    expect(maximo).toBe(1);
    expect(r.map((x) => x.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
  });

  it('con Web Locks, delega en el navegador', async () => {
    const pedidos: string[] = [];
    const locks = { request: (n: string, _o: unknown, fn: () => Promise<number>) => { pedidos.push(n); return fn(); } } as unknown as LockManager;
    expect(await candadoDelNavegador(locks)('caja-libro-anotar', async () => 7)).toBe(7);
    expect(pedidos).toEqual(['caja-libro-anotar']);
  });

  it('reconoce el consecutivo tomado (Dexie lo envuelve) y NEGATIVA: otro error no se reintenta', () => {
    expect(esConsecutivoTomado({ name: 'ConstraintError' })).toBe(true);
    expect(esConsecutivoTomado({ name: 'BulkError', inner: { name: 'ConstraintError' } })).toBe(true);
    expect(esConsecutivoTomado(new Error('Esta caja no está registrada'))).toBe(false);
    expect(esConsecutivoTomado(undefined)).toBe(false);
  });
});

describe('[PDV.R1b] por qué no contestó la central', () => {
  it('sin red el service worker contesta 504 (medido en prod): es «sin red», no una falla', async () => {
    const { causaSinRespuesta } = await import('./libro-caja.service');
    expect(causaSinRespuesta({ status: 504 }, true)).toBe('sin_red');
    expect(causaSinRespuesta({ status: 0 }, true)).toBe('sin_red');
    expect(causaSinRespuesta({ status: 500 }, false)).toBe('sin_red');
    expect(causaSinRespuesta({ status: 401 }, true)).toBe('sin_sesion');
    expect(causaSinRespuesta({ status: 403 }, true)).toBe('sin_permiso');
  });
  it('NEGATIVA: un 500 con red es una falla del servidor, no falta de conexión', async () => {
    const { causaSinRespuesta } = await import('./libro-caja.service');
    expect(causaSinRespuesta({ status: 500 }, true)).toBe('falla');
    expect(causaSinRespuesta({ status: 502 }, true)).toBe('falla');
  });
});
