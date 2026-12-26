import { leerDiasParaDepositar } from './referencias.query';
import { digitoVerificador, VENTANA_LLAVE_DIAS } from './efectivo-tienda.llave';

/**
 * `[CB.132.3]` — **Los días que la tienda puede depositar, y el número de cada uno.**
 *
 * Lo que estas pruebas cuidan, y que ninguna compuerta ve:
 *   - el cero de un corte que no cerró **no se publica como cero** (regla 19 de la hoja);
 *   - una lista de sucursales **vacía** no se confunde con «todas» (le enseñaría a una tienda el efectivo de las otras);
 *   - el número sale de `referenciaDeTienda()`, no de una fórmula copiada acá.
 */

type Fila = { sucursal: string; dia: string; efectivo: number; cortes: number; sin_cerrar: number };

/** Un doble de knex que devuelve las filas dadas y guarda los parámetros con los que se le preguntó. */
const db = (filas: Fila[]) => {
  const llamadas: unknown[][] = [];
  return {
    llamadas,
    raw: (_sql: string, binds: unknown[]) => {
      llamadas.push(binds);
      return Promise.resolve({ rows: filas });
    },
  };
};

describe('[CB.132.3] los días que la tienda puede depositar', () => {
  it('cada día trae el número de siete dígitos de SU tienda y SU día, con el verificador que cuadra', async () => {
    const r = await leerDiasParaDepositar(
      db([{ sucursal: '06', dia: '2026-12-24', efectivo: 174075.92, cortes: 3, sin_cerrar: 0 }]) as never,
      ['06'], '2026-12-26');

    expect(r.dias).toHaveLength(1);
    expect(r.dias[0].referencia).toBe('0612242');
    // Y el séptimo dígito es el que calcula la pieza compartida, no uno escrito a mano acá.
    expect(Number(r.dias[0].referencia[6])).toBe(digitoVerificador('061224'));
    expect(r.dias[0].efectivo_con_impuestos).toBe(174075.92);
    expect(r.arqueoHasta).toBe('2026-12-24');
  });

  it('⛔ un día cuyos cortes NO cerraron declara que no hay efectivo contado: nunca cero', async () => {
    const r = await leerDiasParaDepositar(
      db([{ sucursal: '06', dia: '2026-12-26', efectivo: 0, cortes: 4, sin_cerrar: 4 }]) as never,
      ['06'], '2026-12-26');

    expect(r.dias[0].efectivo_con_impuestos).toBeNull();
    expect(r.dias[0].efectivo_con_impuestos).not.toBe(0);
    expect(r.dias[0].cortes_sin_cerrar).toBe(4);
    // Un día sin efectivo contado no cuenta como la edad del dato: no hay arqueo que mostrar.
    expect(r.arqueoHasta).toBeNull();
  });

  it('un cero de un día YA cerrado sí es un cero: se publica', async () => {
    // Medido en prod (30 días, 2026-12-26): 40 cortes cerrados con el efectivo en cero. Existen.
    const r = await leerDiasParaDepositar(
      db([{ sucursal: '04', dia: '2026-12-20', efectivo: 0, cortes: 2, sin_cerrar: 0 }]) as never,
      ['04'], '2026-12-26');

    expect(r.dias[0].efectivo_con_impuestos).toBe(0);
    expect(r.arqueoHasta).toBe('2026-12-20');
  });

  it('un corte sin cerrar ENTRE cerrados deja ver lo contado y dice cuántos faltan', async () => {
    const r = await leerDiasParaDepositar(
      db([{ sucursal: '06', dia: '2026-12-20', efectivo: 74077.56, cortes: 3, sin_cerrar: 1 }]) as never,
      ['06'], '2026-12-26');

    expect(r.dias[0].efectivo_con_impuestos).toBe(74077.56);
    expect(r.dias[0].cortes_sin_cerrar).toBe(1);
    expect(r.dias[0].cortes).toBe(3);
  });

  it('⛔ una lista de sucursales VACÍA no lee nada: vacío es «ninguna», no «todas»', async () => {
    const d = db([{ sucursal: '01', dia: '2026-12-24', efectivo: 1, cortes: 1, sin_cerrar: 0 }]);
    const r = await leerDiasParaDepositar(d as never, [], '2026-12-26');

    expect(r.dias).toEqual([]);
    expect(r.sucursales).toEqual([]);
    expect(d.llamadas).toHaveLength(0); // ni siquiera preguntó
  });

  it('`null` sí es «todas»: pregunta sin recortar y devuelve cada sucursal que tuvo arqueo', async () => {
    const d = db([
      { sucursal: '01', dia: '2026-12-24', efectivo: 640106.54, cortes: 6, sin_cerrar: 0 },
      { sucursal: '08', dia: '2026-12-24', efectivo: 341998.47, cortes: 4, sin_cerrar: 0 },
    ]);
    const r = await leerDiasParaDepositar(d as never, null, '2026-12-26');

    expect(r.sucursales).toEqual(['01', '08']);
    expect(d.llamadas[0]).toContain(null); // el recorte viaja en null, no en una lista inventada
    expect(r.dias.map((x) => x.referencia)).toEqual(['0112243', '0812248']);
    // El verificador cambia con la TIENDA, no sólo con el día: el mismo 24 de diciembre da 3 y 8.
    expect(digitoVerificador('011224')).toBe(3);
    expect(digitoVerificador('081224')).toBe(8);
  });

  it('la ventana que se pide es la misma que lee la llave del banco (D2), no una propia', async () => {
    const d = db([]);
    await leerDiasParaDepositar(d as never, ['06'], '2026-12-26');

    expect(d.llamadas[0]).toContain(VENTANA_LLAVE_DIAS);
    expect(d.llamadas[0]).toContain('2026-12-26');
  });

  it('un día mal escrito no llega a la base', async () => {
    const d = db([]);
    await expect(leerDiasParaDepositar(d as never, ['06'], '26-12-2026')).rejects.toThrow('Día inválido');
    expect(d.llamadas).toHaveLength(0);
  });
});
