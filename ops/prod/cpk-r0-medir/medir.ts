/**
 * `[CPK.0.2]` **Lo que hay en vivo en Kepler sobre las cuatro tablas del precio, medido desde `md` en sólo lectura.**
 * Fase CPK (`docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §2.8, N2). Lo necesita R2 antes de
 * escribir: tipos y longitudes (¿cabe el motivo en `kdpv_bitacora_precios.c9`?), llaves, disparadores y su código,
 * qué puede escribir `kepler_push` columna por columna, y si las tablas salen en la replicación hacia el ODS.
 *
 * ⛔ Sólo lee el catálogo de Postgres (`pg_catalog`): ningún renglón de las tablas. La sesión se abre en sólo lectura
 * y con tiempo máximo por consulta. No usa `information_schema`, que esconde las columnas de las tablas sobre las que
 * el usuario no tiene permiso.
 *
 * Entrada por stdin, una línea por servidor (la conexión nunca va en la línea de comandos):
 *   `<nombre> <url de kepler_push>`      p. ej. `01 postgres://…` · `00 …` · `concentrador …`
 * Salida por stdout: un JSON con lo medido en cada servidor y la comparación entre ellos. Nada de lo que imprime lleva
 * la conexión; un servidor que no contesta queda con su error y los demás se miden igual.
 */
import * as readline from 'node:readline';

export const ESQUEMA = 'md';
export const TABLAS = ['kdii', 'kdpv_prov_prod', 'kdpv_prod_util', 'kdpv_bitacora_precios'];

/** Cada consulta corre sola: si una no existe en la versión del servidor, queda su error y las demás siguen. */
const CONSULTAS: Record<string, string> = {
  servidor: `SELECT current_setting('server_version') AS version, current_user AS usuario, current_database() AS base,
                    current_setting('transaction_read_only') AS solo_lectura,
                    to_regclass('md.kdlogmov') IS NOT NULL AS existe_kdlogmov`,
  tablas: `SELECT c.relname AS tabla, c.relkind AS clase, c.reltuples::bigint AS filas_estimadas,
                  c.relreplident AS identidad_de_replica, c.relrowsecurity AS rls
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = $1 AND c.relname = ANY($2::text[]) ORDER BY 1`,
  columnas: `SELECT c.relname AS tabla, a.attnum AS n, a.attname AS columna, format_type(a.atttypid, a.atttypmod) AS tipo,
                    a.attnotnull AS no_nulo, pg_get_expr(d.adbin, d.adrelid) AS por_omision,
                    has_column_privilege(c.oid, a.attnum, 'UPDATE') AS puede_update,
                    has_column_privilege(c.oid, a.attnum, 'INSERT') AS puede_insert
               FROM pg_attribute a
               JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
               LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
              WHERE n.nspname = $1 AND c.relname = ANY($2::text[]) AND a.attnum > 0 AND NOT a.attisdropped
              ORDER BY 1, 2`,
  restricciones: `SELECT c.relname AS tabla, k.conname AS nombre, k.contype AS tipo, pg_get_constraintdef(k.oid) AS definicion
                    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                   WHERE n.nspname = $1 AND c.relname = ANY($2::text[]) ORDER BY 1, 2`,
  indices: `SELECT c.relname AS tabla, i.relname AS nombre, x.indisunique AS unico, x.indisprimary AS primario,
                   pg_get_indexdef(x.indexrelid) AS definicion
              FROM pg_index x
              JOIN pg_class c ON c.oid = x.indrelid JOIN pg_class i ON i.oid = x.indexrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = $1 AND c.relname = ANY($2::text[]) ORDER BY 1, 2`,
  disparadores: `SELECT c.relname AS tabla, t.tgname AS nombre, t.tgenabled AS habilitado, pg_get_triggerdef(t.oid) AS definicion,
                        pn.nspname || '.' || p.proname AS funcion, l.lanname AS lenguaje, md5(p.prosrc) AS md5_fuente,
                        p.prosrc AS fuente
                   FROM pg_trigger t
                   JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                   JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_namespace pn ON pn.oid = p.pronamespace
                   JOIN pg_language l ON l.oid = p.prolang
                  WHERE n.nspname = $1 AND c.relname = ANY($2::text[]) AND NOT t.tgisinternal ORDER BY 1, 2`,
  reglas: `SELECT tablename AS tabla, rulename AS nombre, definition AS definicion
             FROM pg_rules WHERE schemaname = $1 AND tablename = ANY($2::text[]) ORDER BY 1, 2`,
  publicaciones: `SELECT tablename AS tabla, pubname AS publicacion
                    FROM pg_publication_tables WHERE schemaname = $1 AND tablename = ANY($2::text[]) ORDER BY 1, 2`,
  permisos: `SELECT c.relname AS tabla, has_table_privilege(c.oid, 'SELECT') AS "select", has_table_privilege(c.oid, 'INSERT') AS "insert",
                    has_table_privilege(c.oid, 'UPDATE') AS "update", has_table_privilege(c.oid, 'DELETE') AS "delete"
               FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = $1 AND c.relname = ANY($2::text[]) ORDER BY 1`,
};

type Fila = Record<string, unknown>;
export type Medida = { error: string } | { [consulta: string]: Fila[] | { error: string } };

/** El motivo de un error de conexión: un `ECONNREFUSED` de Node 20 llega como `AggregateError` con el mensaje vacío. */
function porQue(e: unknown): string {
  const x = e as { message?: string; code?: string; errors?: Array<{ message?: string; code?: string }> };
  return x.message || x.code || (x.errors ?? []).map((y) => y.code || y.message).filter(Boolean).join(', ') || String(e);
}

/** Lee un servidor. Nunca devuelve ni imprime la URL. */
async function medirServidor(url: string): Promise<Medida> {
  const { Client } = await import('pg');
  const k = new Client({ connectionString: url, connectionTimeoutMillis: 10_000, application_name: 'cpk-r0-medir' });
  try {
    await k.connect();
  } catch (e) {
    return { error: `no se pudo conectar: ${porQue(e)}` };
  }
  const salida: Record<string, Fila[] | { error: string }> = {};
  try {
    await k.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');
    await k.query("SET statement_timeout = '15s'");
    for (const [nombre, sql] of Object.entries(CONSULTAS)) {
      try {
        const r = nombre === 'servidor' ? await k.query(sql) : await k.query(sql, [ESQUEMA, TABLAS]);
        salida[nombre] = r.rows as Fila[];
      } catch (e) {
        salida[nombre] = { error: (e as Error).message };
      }
    }
  } finally {
    await k.end().catch(() => undefined);
  }
  return salida;
}

const filas = (m: Medida, consulta: string): Fila[] | null => {
  const v = (m as Record<string, unknown>)[consulta];
  return Array.isArray(v) ? (v as Fila[]) : null;
};

/**
 * Agrupa los servidores por la «huella» de cada aspecto de cada tabla (columnas con tipo y nulos, llaves, índices,
 * disparadores por su definición —momento, evento y condición— y el md5 de su código, permisos de `kepler_push`).
 * `iguales`: `false` con más de un grupo, es una diferencia entre servidores; `null` si no hay diferencia a la vista pero
 * falta el dato de algún servidor (no se sabe); `true` sólo si todos contestaron y coinciden.
 */
export function compararServidores(medidas: Record<string, Medida>): Fila[] {
  const aspectos: Array<[string, string, (f: Fila) => string]> = [
    ['columnas', 'columnas', (f) => `${f.columna}:${f.tipo}:${f.no_nulo ? 'not null' : 'null'}`],
    ['restricciones', 'llaves', (f) => `${f.nombre}:${f.definicion}`],
    ['indices', 'indices', (f) => `${f.definicion}`],
    ['disparadores', 'disparadores', (f) => `${f.nombre}:${f.habilitado}:${f.definicion}:${f.md5_fuente}`],
    ['permisos', 'permisos de la tabla', (f) => `select=${f.select} insert=${f.insert} update=${f.update} delete=${f.delete}`],
    ['columnas', 'columnas que kepler_push puede actualizar', (f) => (f.puede_update ? String(f.columna) : '')],
    ['publicaciones', 'replicación', (f) => `${f.publicacion}`],
  ];
  const resultado: Fila[] = [];
  for (const tabla of TABLAS) {
    for (const [consulta, aspecto, huella] of aspectos) {
      const grupos = new Map<string, string[]>();
      const sinDato: string[] = [];
      for (const [servidor, m] of Object.entries(medidas)) {
        const fs = filas(m, consulta);
        if (!fs) { sinDato.push(servidor); continue; }
        const h = fs.filter((f) => f.tabla === tabla).map(huella).filter(Boolean).sort().join(' | ');
        grupos.set(h, [...(grupos.get(h) ?? []), servidor]);
      }
      resultado.push({
        tabla, aspecto, iguales: grupos.size > 1 ? false : sinDato.length || !grupos.size ? null : true,
        grupos: [...grupos.entries()].map(([h, servidores]) => ({ servidores, huella: h || '(nada)' })),
        sin_dato: sinDato,
      });
    }
  }
  return resultado;
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const servidores: Array<[string, string]> = [];
  for await (const linea of rl) {
    const t = linea.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.search(/\s/);
    if (i > 0) { servidores.push([t.slice(0, i), t.slice(i).trim()]); continue; }
    // Una URL sin nombre no se repite en la salida: lleva la clave.
    if (t.includes('://')) { console.error('Línea sin nombre: se ignora (se esperaba «<nombre> <url>»)'); continue; }
    servidores.push([t, '']);
  }
  if (!servidores.length) throw new Error('No llegó ningún servidor por la entrada (una línea «<nombre> <url>» por servidor)');

  const medidas: Record<string, Medida> = {};
  for (const [nombre, url] of servidores) {
    const m: Medida = url ? await medirServidor(url) : { error: 'no llegó su dirección' };
    medidas[nombre] = m;
    if ('error' in m && typeof m.error === 'string') console.error(`${nombre}: ${m.error}`);
    else {
      const disp = filas(m, 'disparadores');
      const cols = filas(m, 'columnas');
      console.error(`${nombre}: medido · ${cols ? cols.length : '¿?'} columnas · ${disp ? disp.length : '¿?'} disparadores`);
    }
  }
  const comparacion = compararServidores(medidas);
  const distintos = comparacion.filter((c) => c.iguales === false).length;
  const iguales = comparacion.filter((c) => c.iguales === true).length;
  const sinDato = comparacion.filter((c) => (c.sin_dato as string[]).length).length;
  console.error(`comparación: ${comparacion.length} aspectos · ${iguales} iguales en todos · ${distintos} distintos entre servidores · ${sinDato} con algún servidor sin dato`);
  console.log(JSON.stringify({ medido_en: new Date().toISOString(), esquema: ESQUEMA, tablas: TABLAS, servidores: medidas, comparacion }, null, 1));
  if (Object.values(medidas).every((m) => typeof m.error === 'string')) {
    console.error('ERROR: no se midió ningún servidor');
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((e) => { console.error(`ERROR: ${(e as Error).message}`); process.exit(1); });
}
