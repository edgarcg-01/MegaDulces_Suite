import { CustomerMaestroService } from './customer-maestro.service';

/**
 * `[ALC.7.14]` — la puerta al maestro. Lo que estas pruebas vigilan:
 *  · que **sin texto** devuelva filas (una lista que sólo aparece al buscar no existe);
 *  · que el **tope y el total** viajen siempre, para que la pantalla pueda decir que cortó;
 *  · que una clave sin evento en el libro salga **activo**, no con un guion;
 *  · que **no elija** un nombre cuando las bases no coinciden: publica cuántos hay;
 *  · que una clave inexistente devuelva `null` y no una ficha vacía.
 */

type Fila = Record<string, unknown>;

/** Una base fingida: guarda cada SQL que recibe, para poder afirmar sobre lo que se consultó. */
function baseFingida(filas: Fila[], total = filas.length) {
  const sqls: string[] = [];
  const valores: unknown[][] = [];
  const trx = {
    raw: (sql: string, v?: unknown[]) => {
      sqls.push(sql.replace(/\s+/g, ' ').trim());
      valores.push(v ?? []);
      return Promise.resolve({ rows: /count\(\*\)/.test(sql) ? [{ n: total }] : filas });
    },
  };
  const tk = { run: (fn: (t: unknown) => Promise<unknown>) => fn(trx) };
  return { servicio: new CustomerMaestroService(tk as never), sqls, valores };
}

const FILA_ACTIVA: Fila = {
  clave: '25001',
  nombre: 'Abarrotes del centro',
  rfc: 'AAA010101AAA',
  telefono: '4521234567',
  bases: 9,
  sucursales: ['00', '01', '02', '03', '04', '05', '06', '07', '08'],
  nombres_distintos: 1,
  rfcs_distintos: 1,
  estado: null,
  motivo: null,
  desde: null,
  kepler_estado: null,
  customer_id: null,
  fichas_en_la_suite: 0,
};

describe('[ALC.7.14] buscar en el maestro', () => {
  it('sin texto devuelve filas igual: una lista que sólo aparece al buscar no existe', async () => {
    const { servicio, sqls, valores } = baseFingida([FILA_ACTIVA], 3177);
    const r = await servicio.buscar(undefined);
    expect(r.items).toHaveLength(1);
    // Buscaba «ningún WHERE», y eso dejó de poder medirse: la fuente trae un LATERAL que lleva el
    // suyo propio. Se afirma lo mismo con precisión — ningún filtro de búsqueda, ningún valor
    // atado — en vez de aflojar la prueba.
    expect(sqls.some((s) => /ILIKE/.test(s))).toBe(false);
    expect(sqls.some((s) => /\) q WHERE/.test(s))).toBe(false);
    expect(valores.every((v) => v.length === 0)).toBe(true);
  });

  it('declara el total y el tope, y avisa cuando cortó', async () => {
    const { servicio } = baseFingida([FILA_ACTIVA], 3177);
    const r = await servicio.buscar('abarrotes');
    expect(r.total).toBe(3177);
    expect(r.por_pagina).toBe(CustomerMaestroService.POR_PAGINA);
    expect(r.pagina).toBe(1);
    expect(r.hay_mas).toBe(true);
  });

  it('no avisa de más filas cuando entran todas', async () => {
    const { servicio } = baseFingida([FILA_ACTIVA], 1);
    const r = await servicio.buscar('25001');
    expect(r.hay_mas).toBe(false);
  });

  it('busca por clave, nombre y RFC, y además por la clave exacta normalizada', async () => {
    const { servicio, valores } = baseFingida([FILA_ACTIVA], 1);
    await servicio.buscar('  25001  ');
    const v = valores[0];
    expect(v).toEqual(['%25001%', '%25001%', '%25001%', '25001']);
  });

  it('el filtro de sólo bajas no pide texto para funcionar', async () => {
    const { servicio, sqls } = baseFingida([], 0);
    await servicio.buscar(undefined, true);
    expect(sqls[0]).toContain("estado = 'baja'");
  });

  it('las bajas salen primero: son el trabajo, no el archivo', async () => {
    const { servicio, sqls } = baseFingida([FILA_ACTIVA], 1);
    await servicio.buscar('');
    expect(sqls.some((s) => /ORDER BY \(estado = 'baja'\) DESC/.test(s))).toBe(true);
  });
  it('la página 2 salta las de la 1, y sigue diciendo el total',
 async () => {
    const { servicio, sqls } = baseFingida([FILA_ACTIVA], 3177);
    const r = await servicio.buscar(undefined, false, 2, 50);
    expect(r.pagina).toBe(2);
    expect(sqls.some((s) => /LIMIT 50 OFFSET 50/.test(s))).toBe(true);
    expect(r.total).toBe(3177);
    expect(r.hay_mas).toBe(true);
  });

  it('la última página NO dice que hay más',
 async () => {
    const { servicio } = baseFingida([FILA_ACTIVA], 51);
    const r = await servicio.buscar(undefined, false, 2, 50);
    expect(r.hay_mas).toBe(false);
  });

  it('⛔ publica cuántas fichas tiene la clave en la Suite: 9 tienen dos',
 async () => {
    const { servicio } = baseFingida([{ ...FILA_ACTIVA, fichas_en_la_suite: 2 }], 1);
    const f = await servicio.ficha(String(FILA_ACTIVA.clave));
    expect(f?.fichas_en_la_suite).toBe(2);
  });
});

describe('[ALC.7.14] la ficha de una clave', () => {
  it('una clave sin ningún evento está ACTIVA, no sin dato', async () => {
    const { servicio } = baseFingida([FILA_ACTIVA], 1);
    const f = await servicio.ficha('25001');
    expect(f?.estado).toBe('activo');
    expect(f?.motivo).toBeNull();
  });

  it('una clave dada de baja trae su motivo y desde cuándo', async () => {
    const { servicio } = baseFingida(
      [{ ...FILA_ACTIVA, estado: 'baja', motivo: 'cerró el local', desde: '2026-12-11T10:00:00.000Z' }],
      1,
    );
    const f = await servicio.ficha('25001');
    expect(f?.estado).toBe('baja');
    expect(f?.motivo).toBe('cerró el local');
    expect(f?.desde).toBe('2026-12-11T10:00:00.000Z');
  });

  it('cuando las bases no coinciden lo PUBLICA, no elige en silencio', async () => {
    const { servicio } = baseFingida([{ ...FILA_ACTIVA, nombres_distintos: 3, rfcs_distintos: 2 }], 1);
    const f = await servicio.ficha('25001');
    expect(f?.nombres_distintos).toBe(3);
    expect(f?.rfcs_distintos).toBe(2);
  });

  it('una clave que no existe devuelve null, no una ficha vacía', async () => {
    const { servicio } = baseFingida([], 0);
    expect(await servicio.ficha('99999')).toBeNull();
  });

  it('normaliza la clave antes de buscarla: espacios y minúsculas no la pierden', async () => {
    const { servicio, valores } = baseFingida([FILA_ACTIVA], 1);
    await servicio.ficha('  c1026 ');
    expect(valores[0]).toEqual(['C1026']);
  });

  it('una ficha que vive sólo en Kepler no inventa un id de la Suite', async () => {
    const { servicio } = baseFingida([FILA_ACTIVA], 1);
    const f = await servicio.ficha('25001');
    expect(f?.customer_id).toBeNull();
    expect(f?.bases).toBe(9);
    expect(f?.sucursales).toHaveLength(9);
  });
});
