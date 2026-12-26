/**
 * [CPU.2] «Preferí la copia materializada, y DECLARÁ su edad» — el primitivo, compartido.
 *
 * ── POR QUÉ VIVE ACÁ ─────────────────────────────────────────────────────────────────────
 * Nació como método privado `unitTruthRel()` en `commercial-bi-almacen.service.ts` (WMS-BI.4.3) y
 * estaba bien hecho: elegía la MV si existía, caía a la vista viva si no, y publicaba la edad en la
 * respuesta en vez de dejar al consumidor suponer que era en vivo. El problema es el de siempre
 * (ADR-056): **vivía en UNA rebanada**. Medido el 2026-09-25, `commercial-analytics.service.ts`
 * tenía la vista viva CLAVADA A MANO en tres lugares (3524, 4380, 4905) con la MV ya poblada al
 * lado — 6,242 llamadas en 21 h a 1.55 s cada una = **9,694 s de CPU, el 16.4 % de todo el SQL de
 * producción**, re-derivando 180,272 filas que ya estaban materializadas.
 *
 * ⭐ El número que explica por qué duele tanto: un scan COMPLETO de la vista cuesta **1.32 s** y una
 * llamada FILTRADA por SKU cuesta **1.55 s**. Filtrar no ahorra nada — el filtro cae sobre
 * `btrim(columna)`, que ningún índice común atiende, así que cada llamada paga la derivación
 * entera. No es una caché que evita trabajo repetido: es la diferencia entre derivar una vez y
 * derivar 6,242 veces.
 *
 * ── LO QUE ESTE PRIMITIVO NO HACE ────────────────────────────────────────────────────────
 * ⚠️ NO vuelve fresco un dato viejo. Elegir la MV cambia el costo y **también la EDAD**; por eso
 * devuelve las dos cosas juntas y nunca la relación sola. Si la MV se refresca de noche, lo que se
 * publica es de anoche — la procedencia lo dice, no lo arregla. Arreglarlo es cadencia de refresco,
 * que es una decisión aparte y con su propia medición.
 */

/** De dónde salió el dato y de cuándo es. `refreshed_at: null` con `source: 'view'` = es en vivo. */
export interface MaterializedProvenance {
  source: 'mv' | 'view';
  /**
   * Hora de la última materialización: el sello de `analytics.mv_refresh_stamps` o el `now()` de la
   * propia MV, el más nuevo (ver `materializedAt`). `null` si se leyó la vista viva o no se pudo medir.
   */
  refreshed_at: string | null;
}

export interface MaterializedChoice {
  /** La relación a consultar, ya resuelta. Siempre calificada por esquema. */
  rel: string;
  provenance: MaterializedProvenance;
}

const IDENT = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/;
const COL = /^[a-z_][a-z0-9_]*$/;

/**
 * Caché de existencia, a nivel proceso.
 *
 * ⚠️ El `true` se cachea PARA SIEMPRE y el `false` con vencimiento, y la asimetría es a propósito:
 * una MV no desaparece sola, pero sí APARECE — cuando se aplica su migración en un entorno donde el
 * código ya está desplegado. La versión anterior (un `boolean | undefined` de instancia) cacheaba el
 * `false` de por vida, así que tras aplicar la migración había que REINICIAR la API para que dejara
 * de leer la vista lenta. Nadie iba a acordarse de eso.
 */
const existeCache = new Map<string, { ok: boolean; hasta: number }>();
const NO_EXISTE_TTL_MS = 60_000;

/** Para no repetir el mismo `warn` en cada request cuando falta la migración. */
const yaAvisado = new Set<string>();

/**
 * Elige entre la copia materializada y la vista viva, y devuelve con qué se quedó.
 *
 * @param trx   Transacción o conexión suelta de knex. Soporta las dos (ver abajo).
 * @param mv    Relación materializada, `esquema.nombre`.
 * @param view  Vista canónica de la que la MV es copia, `esquema.nombre`.
 * @param opts.refreshedAtCol  Columna con el sello de materialización. Default `refreshed_at`.
 * @param opts.logger  Para avisar UNA vez que falta la migración.
 */
export async function preferMaterialized(
  trx: any,
  mv: string,
  view: string,
  opts?: { refreshedAtCol?: string; logger?: { warn: (m: string) => void } },
): Promise<MaterializedChoice> {
  const col = opts?.refreshedAtCol ?? 'refreshed_at';
  if (!IDENT.test(mv) || !IDENT.test(view) || !COL.test(col)) {
    throw new Error(`preferMaterialized: identificador inválido (${mv} / ${view} / ${col})`);
  }

  const hit = existeCache.get(mv);
  let existe = hit && (hit.ok || hit.hasta > Date.now()) ? hit.ok : undefined;
  if (existe === undefined) {
    existe = !!(await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [mv]))?.rows?.[0]?.ok;
    existeCache.set(mv, { ok: existe, hasta: Date.now() + NO_EXISTE_TTL_MS });
  }

  if (!existe) {
    if (opts?.logger && !yaAvisado.has(mv)) {
      yaAvisado.add(mv);
      opts.logger.warn(
        `${mv} no existe: se lee la vista viva ${view} (correcta, pero paga la derivación completa `
        + `en cada llamada). Falta aplicar su migración.`);
    }
    return { rel: view, provenance: { source: 'view', refreshed_at: null } };
  }

  return { rel: mv, provenance: { source: 'mv', refreshed_at: await materializedAt(trx, mv, col) } };
}

/**
 * `[PQ.99.1]` El sello del último refresco bueno de una MV, SÓLO de `analytics.mv_refresh_stamps`.
 *
 * Para quien necesita la EDAD de una copia que no eligió con `preferMaterialized`: una vista que la lee
 * dentro de su propia definición (las temporadas leen `analytics.mv_sellout_monthly` así). No lee la columna
 * de la MV porque no todas la llevan (`mv_sellout_monthly` no) y porque esa lectura interpola el nombre.
 * Si la tabla de sellos no existe o no se deja leer: `null` = no medido, nunca fresco (ADR-056).
 * Sale en ISO-8601 UTC (`…Z`): el texto de `timestamptz` (`2026-12-17 06:24:11.1-06`) no lo lee igual
 * cualquier navegador.
 */
export async function selloDeRefresco(trx: any, mv: string): Promise<string | null> {
  if (!IDENT.test(mv)) throw new Error(`selloDeRefresco: identificador inválido (${mv})`);
  return leerProtegido(trx,
    `SELECT to_char(refreshed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS t
       FROM analytics.mv_refresh_stamps
      WHERE mv_name = ? ORDER BY refreshed_at DESC LIMIT 1`, [mv]);
}

/**
 * El sello de la última materialización: el más nuevo entre dos testigos.
 *
 *  1. **`analytics.mv_refresh_stamps`** (`[OPS.WAL.1]`): la hora en que ARRANCÓ el último refresco
 *     bueno, escrita por `AnalyticsRefreshService`. Arrancar es un poco antes que la foto, así que
 *     este sello puede decir «un poco más viejo», nunca «más nuevo».
 *  2. **La columna de la propia MV** (`refreshed_at` por defecto), para las que todavía la llevan.
 *
 * ⭐ Por qué el sello sale de las filas: un `now()` en cada fila hace que TODAS cambien en cada
 * refresco, y `REFRESH … CONCURRENTLY` reescribe la matvista entera aunque el dato no se haya movido.
 * Medido el 2026-12-08: `mv_unit_truth` escribía 126 MB de WAL por refresco con **0 de 251,372**
 * filas cambiadas de verdad; ella y `mv_logistics_guide_cost` eran el 45 % del WAL de la base.
 *
 * Se queda con el MÁS NUEVO porque los dos son cotas por debajo de la foto: un refresco hecho por un
 * camino que no sella (a mano, una migración) mueve la columna y no la tabla. Si ninguno se pudo leer,
 * `null` = no medido, nunca fresco (ADR-056, regla 2).
 *
 * ⚠️ `LIMIT 1`, NO `max()`, sobre la columna. Todas las filas de la MV traen el MISMO valor (es el
 * `now()` de la transacción del REFRESH), así que agregarlas sería escanear los 106 MB de
 * `mv_unit_truth` para obtener un dato que está en cualquier fila. `tableAt()` de `freshness.ts` NO
 * sirve acá por eso mismo: hace `max()`, que es correcto para una tabla que se escribe fila por fila y
 * desperdicio para una copia que se reescribe entera.
 */
async function materializedAt(trx: any, mv: string, col: string): Promise<string | null> {
  const sello = await leerProtegido(trx,
    `SELECT refreshed_at::text AS t FROM analytics.mv_refresh_stamps
      WHERE mv_name = ? ORDER BY refreshed_at DESC LIMIT 1`, [mv]);
  const columna = await leerProtegido(trx, `SELECT ${col}::text AS t FROM ${mv} LIMIT 1`);
  if (sello === null) return columna;
  if (columna === null) return sello;
  const s = Date.parse(sello);
  const c = Date.parse(columna);
  // Si alguno no se deja leer como fecha, no se adivina cuál es más nuevo: se usa el sello, que lo
  // escribe el refresco y no depende de la definición de la MV.
  if (Number.isNaN(s) || Number.isNaN(c)) return sello;
  return c > s ? columna : sello;
}

/**
 * Una lectura de una fila que, si revienta, devuelve `null` sin llevarse nada puesto.
 *
 * ── LA MEDICIÓN NO PUEDE TUMBAR LO QUE MIDE ────────────────────────────────────────────
 * `trx` llega de dos formas y hay que sobrevivir a ambas (misma lección que `tableAt`):
 *   (a) transacción del reporte → un error acá abortaría la transacción ENTERA. El SAVEPOINT lo
 *       contiene: se revierte solo el accesorio y el reporte sigue.
 *   (b) conexión suelta en autocommit → `SAVEPOINT` falla con 25P01 y tumbaba el endpoint.
 * Revienta, por ejemplo, si la tabla de sellos todavía no existe (migración sin aplicar) o si la MV ya
 * no lleva la columna: en los dos casos queda el otro testigo.
 */
async function leerProtegido(trx: any, sql: string, binds: unknown[] = []): Promise<string | null> {
  const leer = async (t: any) => (await t.raw(sql, binds))?.rows?.[0]?.t ?? null;
  if (!trx.isTransaction) {
    try { return await trx.transaction(leer); } catch { return null; }
  }
  await trx.raw('SAVEPOINT vp_materialized');
  try {
    const at = await leer(trx);
    await trx.raw('RELEASE SAVEPOINT vp_materialized');
    return at;
  } catch {
    await trx.raw('ROLLBACK TO SAVEPOINT vp_materialized').catch(() => undefined);
    return null; // no se pudo medir — nunca se reporta como fresco (ADR-056, regla 2)
  }
}
