/**
 * `[GZ.2]` — **El alcance de Gastos: qué sucursales ve cada persona.**
 *
 * ⛔ No inventa un modelo de alcance: traduce el que ya existe. La plataforma resuelve el
 * alcance de datos en `ScopeService` (ADR-050, Fase ID) y Gastos no es un caso especial —
 * usa su dimensión `warehouse`, cuya llave canónica es el código de sucursal de 2 dígitos
 * (`'00'`…`'08'`), **exactamente** lo que guarda `finance.expense_proofs.sucursal`.
 *
 * ── Por qué hace falta esta pieza y no se llama a `ScopeService` a secas ─────────────────
 * Porque Gastos tiene una llave propia que manda sobre el alcance geográfico:
 * `FINANCE_EXPENSES_VER_ALL` («ver los gastos de TODOS los departamentos»). Quien la tiene
 * ve la empresa entera aunque su ficha lo ate a una sucursal. Sin esta traducción, migrar
 * Gastos a `ScopeService` le **quitaría** vista a quien hoy la tiene, que es el peor modo de
 * fallar: silencioso y a favor de la pantalla (se ve "bien", con menos filas).
 *
 * ── Lo medido en prod el 2026-12-02 (sólo lectura, `system_identifier 7688376744939610156`)
 *  · `identity.role_scopes`, dimensión `warehouse`: `encargado_tienda` y `cajero` son **`own`**
 *    — y los 10 encargados y los 28 cajeros activos tienen `warehouse_code`, así que `own`
 *    resuelve. `finanzas`, `finanzas_operativo`, `contabilidad`, `tesoreria` y `direccion`
 *    son **`all`**. Modos en los 61 roles: 33 `own` · 24 `all` · 3 `none` · 1 `listed`.
 *  · `identity.user_scopes` (override por persona): **58 vivos** en `warehouse` (48 `listed`,
 *    10 `all`) — así se expresa hoy "este supervisor cubre estas 3 tiendas". No hay que
 *    inventar dónde guardar la zona: una zona es una lista de sucursales.
 *  · `FINANCE_EXPENSES_VER_ALL` medido **por valor** (no por existencia de la clave) está en
 *    `true` sólo en `superadmin`, `direccion`, `tesoreria` y `auditor_externo`.
 *
 * ⚠️ **`sucursales` NO se usa para enumerar cuando el modo es `todas`.** `ScopeService` no
 * enumera el universo en la ruta caliente, y hacerlo acá convertiría "ve todo" en una lista
 * congelada que se queda vieja en cuanto Compras da de alta una sucursal.
 */
export type ModoDeAlcance = 'todas' | 'algunas' | 'ninguna';

/**
 * Lo único que esta pieza mira del `ResolvedScope` de `ScopeService`: la dimensión
 * `warehouse`. Se declara estructuralmente, **no** se importa el tipo del barrel de
 * `@megadulces/platform-core`: ese barrel arrastra los módulos de Nest, y con ellos un spec
 * que sólo prueba reglas puras deja de poder correr sin levantar medio contenedor. Un
 * `ResolvedScope` real encaja acá sin castear nada.
 */
export interface AlcanceResuelto {
  dims?: {
    warehouse?: { mode?: string | null; values?: readonly string[] | null } | null;
  } | null;
}

export interface AlcanceDeGastos {
  modo: ModoDeAlcance;
  /** Códigos de 2 dígitos. Vacío cuando el modo es `todas` o `ninguna` — ver la nota de arriba. */
  sucursales: string[];
  /** Por qué quedó así. Va a la pantalla y al log: un alcance mudo es imposible de auditar. */
  porque: string;
}

/** Lo que esta pieza necesita saber del usuario. Nada más: no recibe el request entero. */
export interface UsuarioDeGastos {
  permissions?: Record<string, boolean> | null;
}

/** La llave que gana sobre el alcance geográfico. */
export const VER_TODOS_LOS_GASTOS = 'FINANCE_EXPENSES_VER_ALL';

/**
 * Traduce el alcance resuelto de la plataforma al alcance de Gastos.
 *
 * `scope` ausente (el endpoint todavía no lo resuelve) → **`ninguna`**, no `todas`: el
 * default de un eje de alcance es fail-CLOSED. Es la lección de `[ID.2]`, donde el patrón
 * `user?.warehouse_code || query.warehouse_code` dejaba ver la red entera a quien no tenía
 * sucursal asignada (83 de 117 usuarios en prod).
 */
export function alcanceDeGastos(
  scope: AlcanceResuelto | null | undefined,
  user?: UsuarioDeGastos | null,
): AlcanceDeGastos {
  if (user?.permissions?.[VER_TODOS_LOS_GASTOS] === true) {
    return { modo: 'todas', sucursales: [], porque: 'Tiene la llave «ver los gastos de todos los departamentos»' };
  }
  if (!scope) {
    return { modo: 'ninguna', sucursales: [], porque: 'No se resolvió el alcance de esta persona' };
  }

  const dim = scope.dims?.warehouse;
  if (!dim || dim.mode === 'none') {
    return { modo: 'ninguna', sucursales: [], porque: 'Su rol no tiene ninguna sucursal asignada' };
  }
  if (dim.mode === 'all') {
    return { modo: 'todas', sucursales: [], porque: 'Su rol alcanza todas las sucursales' };
  }

  // `listed` y `own` llegan acá ya resueltos a valores por `ScopeService`.
  const sucursales = [...new Set((dim.values ?? []).map((v) => String(v).trim()).filter(Boolean))].sort();
  if (!sucursales.length) {
    // `own` sobre una ficha sin `warehouse_code`: la regla existe pero no se puede resolver.
    return { modo: 'ninguna', sucursales: [], porque: 'Su ficha no tiene sucursal, y su alcance es «la propia»' };
  }
  return {
    modo: 'algunas',
    sucursales,
    porque: sucursales.length === 1 ? `Su sucursal: ${sucursales[0]}` : `Sus sucursales: ${sucursales.join(', ')}`,
  };
}

/**
 * Lo mínimo que esta pieza le pide a un query builder. Igual que con `AlcanceResuelto`, se
 * declara estructuralmente en vez de importar `Knex`: un `Knex.QueryBuilder` encaja, y el
 * spec puede probar el filtro con un doble de tres líneas en vez de una base de datos.
 */
export interface FiltrableporSucursal {
  whereRaw(sql: string): unknown;
  whereIn(columna: string, valores: readonly string[]): unknown;
}

/**
 * Agrega el filtro al query. `ninguna` devuelve `WHERE false` y NO lanza: una lista vacía es
 * una respuesta legítima y un 403 rompe la pantalla entera (mismo criterio que `applyTo`).
 *
 * @param columna columna calificada, p. ej. `'p.sucursal'`
 */
export function aplicarAlcanceDeGastos<T extends FiltrableporSucursal>(
  qb: T,
  alcance: AlcanceDeGastos,
  columna: string,
): T {
  if (alcance.modo === 'todas') return qb;
  if (alcance.modo === 'ninguna') return qb.whereRaw('false') as T;
  return qb.whereIn(columna, alcance.sucursales) as T;
}

/**
 * ¿Puede ver ESTA sucursal? Es lo que separa «no aparece en mi lista» de «no puedo abrirla
 * aunque me sepa el folio»: sin este candado, el filtro de la lista es decoración.
 */
export function puedeVerSucursal(alcance: AlcanceDeGastos, sucursal: string | null | undefined): boolean {
  if (alcance.modo === 'todas') return true;
  if (alcance.modo === 'ninguna') return false;
  const s = String(sucursal ?? '').trim();
  return s.length > 0 && alcance.sucursales.includes(s);
}
