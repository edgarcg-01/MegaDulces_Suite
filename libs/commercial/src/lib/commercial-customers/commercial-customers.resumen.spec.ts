import { CommercialCustomersService } from './commercial-customers.service';

/**
 * `[AUD-UI.10]` El resumen de la cartera, contra una base fingida.
 *
 * Lo que se ejerce es que **el resumen no sale de una página**: que cuente sobre todas las fichas,
 * que cada cifra diga su universo y que el monto diga su moneda. El SQL se prueba contra base real;
 * acá se prueba la decisión.
 *
 * El testigo son las cifras de prod del 2026-12-12: 2,050 fichas vivas, 1,922 con ruta, 182 con
 * tienda y $315,000 de límites. La pantalla publicaba 200 · 198 · 17 · $20,000, que es lo que da
 * leer las primeras 200 filas por nombre.
 */

/** Lo que la consulta agregada devolvería sobre TODAS las fichas (el testigo de prod). */
const TODO_EL_UNIVERSO = {
  fichas: 2050,
  activas: 2050,
  con_ruta: 1922,
  con_tienda: 182,
  credito: '315000.00',
};

function servicioCon(fila: Record<string, unknown>, espia?: { pageSize?: number }) {
  const trx: any = () => {
    const q: any = {
      whereNull: () => q,
      select: (...cols: unknown[]) => {
        // Si alguien metiera un limit/offset acá, lo veríamos en el espía.
        espia && (espia.pageSize = (q as any).__limit);
        return Promise.resolve([fila]);
      },
      limit: (n: number) => { (q as any).__limit = n; return q; },
      offset: () => q,
      whereRaw: () => q,
      leftJoin: () => q,
      groupByRaw: () => q,
      orderBy: () => Promise.resolve([]),
    };
    return q;
  };
  trx.raw = (sql: string) => sql;
  const tk = { run: (fn: (t: unknown) => unknown) => fn(trx) };
  return new CommercialCustomersService(tk as never, { get: () => null } as never, null as never);
}

describe('[AUD-UI.10] el resumen de la cartera se cuenta sobre TODAS las fichas', () => {
  it('devuelve las cifras del universo completo, no las de una página', async () => {
    const r = await servicioCon(TODO_EL_UNIVERSO).resumenDeCartera();
    expect(r.fichas).toBe(2050);
    expect(r.activas).toBe(2050);
    expect(r.con_ruta.valor).toBe(1922);
    expect(r.con_tienda.valor).toBe(182);
  });

  it('⛔ el crédito es el de la cartera entera, no el de las 200 filas que alcanza el listado', async () => {
    const r = await servicioCon(TODO_EL_UNIVERSO).resumenDeCartera();
    expect(r.credito_asignado).toBe(315000);
    // La cifra que la pantalla publicaba antes. Si el resumen vuelve a salir de una página, cae.
    expect(r.credito_asignado).not.toBe(20000);
  });

  it('cada cifra viaja con el universo sobre el que se contó', async () => {
    const r = await servicioCon(TODO_EL_UNIVERSO).resumenDeCartera();
    expect(r.con_ruta.de).toBe(2050);
    expect(r.con_tienda.de).toBe(2050);
    // Sin esto, «182» no se puede leer: no se sabe si es de 200 o de 2,050.
    expect(r.con_ruta.de).toBe(r.activas);
  });

  it('el monto dice su moneda, y no se supone (ley 2)', async () => {
    const r = await servicioCon(TODO_EL_UNIVERSO).resumenDeCartera();
    expect(r.credito_moneda).toBe('MXN');
  });

  it('dice cuándo se contó, para que la pantalla pueda declarar la edad del dato', async () => {
    const r = await servicioCon(TODO_EL_UNIVERSO).resumenDeCartera();
    expect(Number.isNaN(Date.parse(r.medido_en))).toBe(false);
  });

  it('la consulta NO lleva limit: un tope de filas volvería a recortar el universo', async () => {
    const espia: { pageSize?: number } = {};
    await servicioCon(TODO_EL_UNIVERSO, espia).resumenDeCartera();
    expect(espia.pageSize).toBeUndefined();
  });

  it('una cartera vacía da ceros medidos, no indefinidos', async () => {
    const vacia = { fichas: 0, activas: 0, con_ruta: 0, con_tienda: 0, credito: '0' };
    const r = await servicioCon(vacia).resumenDeCartera();
    expect(r.activas).toBe(0);
    expect(r.credito_asignado).toBe(0);
    expect(r.con_ruta.de).toBe(0);
  });
});
