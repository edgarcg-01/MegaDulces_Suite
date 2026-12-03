import {
  alcanceDeGastos,
  aplicarAlcanceDeGastos,
  puedeVerSucursal,
  VER_TODOS_LOS_GASTOS,
} from './alcance-de-gastos';


/** Un `ResolvedScope` con sólo la dimensión que esta pieza mira. */
function scope(warehouse: { mode: string; values?: string[] }): any {
  return {
    tenantId: 't', userId: 'u', roleName: 'r',
    dims: {
      warehouse: { mode: warehouse.mode, values: warehouse.values ?? [], modeWrite: 'none', valuesWrite: [] },
    },
  };
}

/** Doble de query builder: registra qué se le pidió, sin tocar base. */
function qbFalso() {
  const llamadas: string[] = [];
  const qb: any = {
    llamadas,
    whereRaw(sql: string) { llamadas.push(`whereRaw(${sql})`); return qb; },
    whereIn(col: string, vals: string[]) { llamadas.push(`whereIn(${col},[${vals.join('|')}])`); return qb; },
  };
  return qb;
}

describe('[GZ.2] alcance de gastos — qué sucursales ve cada persona', () => {
  it('encargado de tienda (`own` resuelto a su sucursal) ve SÓLO la suya', () => {
    const a = alcanceDeGastos(scope({ mode: 'own', values: ['06'] }));
    expect(a.modo).toBe('algunas');
    expect(a.sucursales).toEqual(['06']);
    expect(a.porque).toContain('06');
  });

  it('supervisor con override `listed` ve sus sucursales, ordenadas y sin repetir', () => {
    const a = alcanceDeGastos(scope({ mode: 'listed', values: ['08', '07', '08', ' 07 '] }));
    expect(a.sucursales).toEqual(['07', '08']);
  });

  it('finanzas (`all`) ve todas, y NO enumera el universo', () => {
    const a = alcanceDeGastos(scope({ mode: 'all' }));
    expect(a.modo).toBe('todas');
    expect(a.sucursales).toEqual([]);
  });

  it('la llave VER_ALL gana sobre un alcance atado a una sucursal', () => {
    const a = alcanceDeGastos(scope({ mode: 'own', values: ['01'] }), {
      permissions: { [VER_TODOS_LOS_GASTOS]: true },
    });
    expect(a.modo).toBe('todas');
  });

  // ── Las negativas: lo que tiene que quedar CERRADO ──────────────────────────
  it('⛔ sin alcance resuelto NO ve nada (fail-closed, no "ve todo")', () => {
    expect(alcanceDeGastos(null).modo).toBe('ninguna');
    expect(alcanceDeGastos(undefined).modo).toBe('ninguna');
  });

  it('⛔ `own` sobre una ficha SIN sucursal no abre la red entera', () => {
    const a = alcanceDeGastos(scope({ mode: 'own', values: [] }));
    expect(a.modo).toBe('ninguna');
    expect(a.porque).toContain('ficha');
  });

  it('⛔ `none` es ninguna, y `permissions` en false no vale como true', () => {
    expect(alcanceDeGastos(scope({ mode: 'none' })).modo).toBe('ninguna');
    expect(
      alcanceDeGastos(scope({ mode: 'none' }), { permissions: { [VER_TODOS_LOS_GASTOS]: false } }).modo,
    ).toBe('ninguna');
  });

  it('⛔ la 06 NO puede abrir un folio de la 08 aunque se lo sepa', () => {
    const a = alcanceDeGastos(scope({ mode: 'own', values: ['06'] }));
    expect(puedeVerSucursal(a, '06')).toBe(true);
    expect(puedeVerSucursal(a, '08')).toBe(false);
    expect(puedeVerSucursal(a, null)).toBe(false);
    expect(puedeVerSucursal(a, '')).toBe(false);
  });

  it('⛔ quien no alcanza NINGUNA sucursal no puede abrir ninguna, ni la suya', () => {
    // Este caso lo agregó un mutante que sobrevivió: la negativa de arriba usa un alcance
    // `algunas`, así que `ninguna → true` en `puedeVerSucursal` pasaba las 10 pruebas.
    const a = alcanceDeGastos(scope({ mode: 'none' }));
    expect(a.modo).toBe('ninguna');
    for (const s of ['00', '01', '06', '08', '', null]) {
      expect(puedeVerSucursal(a, s)).toBe(false);
    }
  });

  it('⛔ "ninguna" filtra con WHERE false — no devuelve la tabla entera', () => {
    const qb = qbFalso();
    aplicarAlcanceDeGastos(qb, alcanceDeGastos(null), 'p.sucursal');
    expect(qb.llamadas).toEqual(['whereRaw(false)']);
  });

  it('"algunas" filtra por IN sobre la columna pedida; "todas" no toca el query', () => {
    const conFiltro = qbFalso();
    aplicarAlcanceDeGastos(conFiltro, alcanceDeGastos(scope({ mode: 'listed', values: ['07', '08'] })), 'p.sucursal');
    expect(conFiltro.llamadas).toEqual(['whereIn(p.sucursal,[07|08])']);

    const sinFiltro = qbFalso();
    aplicarAlcanceDeGastos(sinFiltro, alcanceDeGastos(scope({ mode: 'all' })), 'p.sucursal');
    expect(sinFiltro.llamadas).toEqual([]);
  });
});
