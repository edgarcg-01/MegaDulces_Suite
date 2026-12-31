import { CAPTURISTA_SUITE, reservarFolioKepler, type ConsultaKepler } from '@megadulces/platform-core';

/**
 * `[PQ.112.6]` — **La orden de entrada `X-A-40` escrita en Kepler desde el vale `X-A-37`** (E4a, anexo R §9b, ficha de E4).
 *
 * La huella es la del testigo (vale 0001206 → orden 0001068 de la 01) y la de los dos ensayos verdes del 2026-12-16
 * (`ops/prod/ensayo-orden-entrada-kepler/ensayo.sql`, con ROLLBACK). Aquí está la misma huella en piezas que corre el
 * worker; el ensayo TS (`ensayo.ts`, mismo directorio de ops) las ejerce contra el Kepler vivo y deshace.
 *
 *  · cabecera: copia del vale; cambian `c4` 40, `c6` folio, `c31` 'Ord', `c36` 'A', `c37` 37, `c38`/`c39` la liga al vale,
 *    `c63` 'XA4001-', `c43` N, `c42` = `c16`, `c67` 'SUITE', `c68` hoy, `c69` la hora;
 *  · renglones: copia de los del vale que traen cantidad, numerados de corrido (`c7`); `c4`, `c6`, la liga `c19`–`c23` al renglón del vale, `c24` = `c9`, `c26` = `c13`;
 *  · kardex `kdij`: un renglón por renglón, con la existencia de antes;
 *  · existencia `kdil` (`c8` entradas, `c6` fecha) y costo `kdik` (`c5`, `c8`, `c16` costo de esta entrada, `c14` fecha);
 *  · el vale queda `F`, saldo 0, renglones `c24` 0.
 *
 * Lo que NO hace, a propósito (falla cerrada):
 *  · **DR31**: si lo recibido no es exactamente lo del vale en cada renglón, no escribe. La orden parcial no está medida (M12).
 *  · **El reinicio de periodo** (§3g): si el último movimiento del producto es de otro mes que la orden, Kepler podría
 *    reiniciar sus acumulados y esto no lo reproduce: no escribe nada de esa orden. La pasada lo apaga sólo en una
 *    sucursal medida sin reinicio (`kepler_push_switch.reinicia_acumulados = false`), y ahí revisa antes cada producto
 *    contra su kardex del ODS (`acumuladosQueNoCuadran`).
 *  · **La caducidad de la cabecera** (DR15): la columna está NO MEDIDA (M11); se copia la del vale tal cual.
 *  · Ninguna serie distinta de 1: el contador medido es `KFXA4001`.
 *
 * ⛔ Corre dentro de la transacción de quien llama (`BEGIN` hecho) y NO hace COMMIT ni ROLLBACK: lo decide quien llama.
 * Permisos que pide (`ops/prod/kepler-grants/pq1126_*.sql` y los previos): INSERT en `kdm1`, `kdm2`, `kdij`; UPDATE de
 * `kdm1.c42/c43`, `kdm2.c24`, `sqliov.c4`, `kdil.c6/c8`, `kdik.c5/c8/c14/c16`.
 */

/** La llave del vale en `md.kdm1`/`md.kdm2`: sucursal, serie, folio (`$1`, `$2`, `$3`). */
export const LLAVE_VALE_SQL = `c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 37::numeric AND c5 = $2::numeric AND c6 = $3`;

/** El contador medido de la orden de entrada (`sqliov` `KFXA4001.NN`). */
export const SERIE_ORDEN = 1;
const FOLIO = /^\d{7}$/;
const SUCURSAL = /^\d{2}$/;
/** Dos cantidades en `double precision` se comparan con esta holgura (millonésimas de la unidad base). */
const HOLGURA = 1e-6;

export interface ValeDeLaOrden {
  sucursal: string;
  serie: number;
  folio: string;
}

/** Lo recibido de un renglón del vale, en la unidad del vale (la base: 4,518 de 4,518, anexo R). */
export interface RecibidoDelVale {
  renglon: number;
  cantidad: number;
}

/** Un renglón del vale como lo lee el escritor. */
export interface RenglonDelVale {
  renglon: number;
  sku: string;
  cantidad: number;
  unidad: string;
  almacen: string;
}

export type Rechazo = { ok: false; motivo: string; reintentable: boolean };

/**
 * Los renglones del vale que traen algo. Kepler guarda también los que se dejaron en cero (con o sin producto) y NO los
 * pasa a la orden de entrada: numera los demás de corrido (medido en la 01 desde octubre de 2026: 50 renglones en cero
 * en 41 vales, ninguno en su orden; 492 órdenes numeradas de 1 a n sin hueco).
 */
export function renglonesConCantidad<T extends Pick<RenglonDelVale, 'cantidad'>>(vale: readonly T[]): T[] {
  return vale.filter((r) => r.cantidad !== 0);
}

/**
 * DR31: ¿lo recibido es exactamente lo del vale, renglón por renglón? Devuelve la lista de diferencias en llano (vacía si
 * cuadra). Un renglón del vale sin recibir, uno recibido que el vale no trae o uno repetido son diferencias. Un renglón en
 * cero que no se recibió no lo es: el vale no trae nada ahí.
 */
export function diferenciasConElVale(vale: readonly RenglonDelVale[], recibidos: readonly RecibidoDelVale[]): string[] {
  const out: string[] = [];
  const porRenglon = new Map<number, number>();
  for (const r of recibidos) {
    if (!Number.isInteger(r.renglon) || r.renglon < 1) { out.push(`renglón recibido inválido: ${String(r.renglon)}`); continue; }
    if (porRenglon.has(r.renglon)) { out.push(`el renglón ${r.renglon} viene dos veces en lo recibido`); continue; }
    if (!Number.isFinite(r.cantidad) || r.cantidad < 0) { out.push(`renglón ${r.renglon}: cantidad ilegible (${String(r.cantidad)})`); continue; }
    porRenglon.set(r.renglon, r.cantidad);
  }
  const delVale = new Set<number>();
  for (const v of vale) {
    delVale.add(v.renglon);
    const q = porRenglon.get(v.renglon);
    if (q == null && v.cantidad === 0) continue;
    if (q == null) { out.push(`${v.sku}: el vale trae ${v.cantidad} ${v.unidad} y no se recibió`); continue; }
    if (Math.abs(q - v.cantidad) > HOLGURA) out.push(`${v.sku}: el vale trae ${v.cantidad} ${v.unidad} y se recibieron ${q}`);
  }
  for (const r of porRenglon.keys()) if (!delVale.has(r)) out.push(`el renglón ${r} no está en el vale`);
  return out;
}

/** ¿El último movimiento (entrada, venta, costo) es de otro mes que la orden? Fechas `YYYY-MM-DD`; `null` = sin movimiento. */
export function reinicioPosible(ultimos: ReadonlyArray<string | null>, fechaOrden: string): boolean {
  const fechas = ultimos.filter((f): f is string => !!f && /^\d{4}-\d{2}-\d{2}/.test(f) && f.slice(0, 4) > '1900');
  if (!fechas.length) return false;
  const ultimo = fechas.reduce((a, b) => (a > b ? a : b));
  return ultimo.slice(0, 7) !== fechaOrden.slice(0, 7);
}

/** La orden de entrada que ya liga al vale (la escribió la Suite o Recepción a mano) y quién la capturó, o `undefined`. */
export async function ordenDelVale(c: ConsultaKepler, v: ValeDeLaOrden): Promise<{ folio: string; capturo: string } | undefined> {
  const r = await c.query(
    `SELECT c6, btrim(c67::text) AS c67 FROM md.kdm1 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 40::numeric
        AND c37 = 37::numeric AND c38 = $2::numeric AND c39 = $3 ORDER BY c6 LIMIT 1`, [v.sucursal, v.serie, v.folio]);
  const f = r.rows[0];
  return f ? { folio: String(f['c6']).trim(), capturo: String(f['c67'] ?? '') } : undefined;
}

/**
 * Los vales `X-A-37` que Recepción capturó en Kepler para una OC `X-A-35-1`: el vale liga a su OC por `c37` 35, `c38` la
 * serie y `c39` el folio (medido en el ODS el 2026-12-16: 663 de 671 vales de la 01 desde septiembre).
 */
export async function valesDeLaOc(c: ConsultaKepler, sucursal: string, ocFolio: string): Promise<Array<{ serie: number; folio: string; estado: string }>> {
  const r = await c.query(
    `SELECT c5::int AS serie, btrim(c6) AS folio, btrim(c43) AS estado FROM md.kdm1
      WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 37::numeric AND c39 = $2 AND c37 = 35::numeric AND c38 = 1::numeric
      ORDER BY c6`, [sucursal, ocFolio.trim()]);
  return r.rows.map((x) => ({ serie: Number(x['serie']), folio: String(x['folio']), estado: String(x['estado']) }));
}

/** Los renglones del vale (`kdm2`), para poner lo recibido por producto en su renglón antes de escribir (E4d). */
export async function renglonesDelVale(c: ConsultaKepler, v: ValeDeLaOrden): Promise<RenglonDelVale[]> {
  const r = await c.query(
    `SELECT c7::int AS renglon, btrim(c8) AS sku, c9::float8 AS cantidad, btrim(c11) AS unidad, btrim(c29::text) AS almacen
       FROM md.kdm2 WHERE ${LLAVE_VALE_SQL} ORDER BY c7`, [v.sucursal, v.serie, v.folio]);
  return r.rows.map((x) => ({
    renglon: Number(x['renglon'] ?? 0), sku: String(x['sku']), cantidad: Number(x['cantidad'] ?? 0), unidad: String(x['unidad']), almacen: String(x['almacen']),
  }));
}

interface Columna { nombre: string; tipo: string }

/** Las columnas de una tabla de `md`, en orden, con su tipo (para el `INSERT … SELECT` con cast, como el ensayo). */
async function columnas(c: ConsultaKepler, tabla: 'kdm1' | 'kdm2'): Promise<Columna[]> {
  const r = await c.query(
    `SELECT a.attname AS nombre, format_type(a.atttypid, a.atttypmod) AS tipo FROM pg_attribute a
      WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`, [`md.${tabla}`]);
  return r.rows.map((x) => ({ nombre: String(x['nombre']), tipo: String(x['tipo']) }));
}

const IDENT = /^[a-z][a-z0-9_]{0,30}$/;
const TIPO = /^[a-z][a-z0-9 ,()]*(\[\])?$/;

/**
 * El `SELECT` que copia una fila con columnas cambiadas. `cambios`: columna → expresión SQL fija o parámetro (`$n`). Las
 * demás se copian de `alias`. Cada valor lleva el cast al tipo de la columna. Exportada para probar que no se cuela nada.
 */
export function selectConCambios(cols: readonly Columna[], alias: string, cambios: Readonly<Record<string, string>>): { lista: string; valores: string } {
  if (!IDENT.test(alias)) throw new Error(`alias inválido: ${alias}`);
  for (const k of Object.keys(cambios)) if (!cols.some((c) => c.nombre === k)) throw new Error(`la columna ${k} no existe en la tabla`);
  const lista: string[] = [];
  const valores: string[] = [];
  for (const col of cols) {
    if (!IDENT.test(col.nombre)) throw new Error(`columna con nombre inesperado: ${col.nombre}`);
    if (!TIPO.test(col.tipo)) throw new Error(`tipo inesperado en ${col.nombre}: ${col.tipo}`);
    lista.push(col.nombre);
    valores.push(`(${cambios[col.nombre] ?? `${alias}.${col.nombre}`})::${col.tipo}`);
  }
  return { lista: lista.join(','), valores: valores.join(',') };
}

export interface ExistenciaDelRenglon {
  renglon: number;
  sku: string;
  cantidad: number;
  antes: number;
  despues: number;
  costoAntes: number | null;
  costoDespues: number | null;
}

export type ResultadoOrden =
  /** `yaExistia`: el vale ya tenía orden; `capturo` dice si fue la Suite (`SUITE`) o una persona en Kepler. */
  | { ok: true; folio: string; yaExistia: boolean; capturo: string; existencia: ExistenciaDelRenglon[] }
  | Rechazo;

const num = (x: unknown): number => Number(x ?? 0);

/**
 * Escribe la orden de entrada del vale con lo recibido. Si el vale ya tiene orden (un intento anterior llegó, o Recepción
 * la capturó a mano), no escribe y la devuelve (`yaExistia`). Lanza sólo si algo cambió entre leer y escribir (una fila
 * tocó un número distinto de filas): quien llama hace ROLLBACK.
 */
/** `frenoPorMes`: no escribir si el último movimiento de un producto es de otro mes (reinicio posible). Apagarlo es de
 * la pasada, sólo en una sucursal medida sin reinicio y después de revisar cada producto contra su kardex (anexo R §3g). */
export interface OpcionesDeLaOrden { frenoPorMes: boolean }

export async function escribirOrdenEntrada(
  c: ConsultaKepler, v: ValeDeLaOrden, recibidos: readonly RecibidoDelVale[], opciones: OpcionesDeLaOrden = { frenoPorMes: true },
): Promise<ResultadoOrden> {
  if (!SUCURSAL.test(v.sucursal) || !FOLIO.test(v.folio)) return { ok: false, motivo: `Vale inválido: ${v.sucursal} ${v.folio}`, reintentable: false };
  if (v.serie !== SERIE_ORDEN) return { ok: false, motivo: `El vale es de la serie ${v.serie}: sólo se escribe la serie ${SERIE_ORDEN} (contador medido)`, reintentable: false };
  const llave = [v.sucursal, v.serie, v.folio];

  // 1. El vale, tomado. Si ya tiene orden, no se escribe otra (idempotencia).
  const h = await c.query(
    `SELECT btrim(c43) AS c43, to_char(c9::date, 'YYYY-MM-DD') AS fecha FROM md.kdm1 WHERE ${LLAVE_VALE_SQL} FOR UPDATE NOWAIT`, llave);
  if (h.rowCount !== 1) return { ok: false, motivo: `El vale ${v.folio} no está capturado en Kepler: se espera a que Recepción lo capture`, reintentable: true };
  const previa = await ordenDelVale(c, v);
  if (previa) return { ok: true, folio: previa.folio, yaExistia: true, capturo: previa.capturo, existencia: [] };
  const estado = String(h.rows[0]['c43']);
  const fecha = String(h.rows[0]['fecha']);
  if (estado !== 'N') return { ok: false, motivo: `El vale ${v.folio} ya no está abierto (estado ${estado}) y no tiene orden de entrada: lo ve una persona`, reintentable: false };

  // 2. Sus renglones y el cuadre (DR31).
  const rr = await c.query(
    `SELECT c7::int AS renglon, btrim(c8) AS sku, c9::float8 AS cantidad, btrim(c11) AS unidad, btrim(c29::text) AS almacen
       FROM md.kdm2 WHERE ${LLAVE_VALE_SQL} ORDER BY c7 FOR UPDATE NOWAIT`, llave);
  const todos: RenglonDelVale[] = rr.rows.map((x) => ({
    renglon: num(x['renglon']), sku: String(x['sku']), cantidad: num(x['cantidad']), unidad: String(x['unidad']), almacen: String(x['almacen']),
  }));
  // Los que están en cero no van a la orden (así lo hace Kepler), y tocar el costo con ellos lo dejaría vacío.
  const vale = renglonesConCantidad(todos);
  if (!vale.length) return { ok: false, motivo: `El vale ${v.folio} no tiene renglones con cantidad`, reintentable: false };
  const dif = diferenciasConElVale(todos, recibidos);
  if (dif.length) return { ok: false, motivo: `Lo recibido no cuadra con el vale ${v.folio} (se captura a mano): ${dif.join('; ')}`, reintentable: false };

  // 3. Existencia y costo de cada renglón: una fila de cada una, y el freno por reinicio de periodo (§3g).
  const filas: Array<{ r: RenglonDelVale; enLaOrden: number; ilC1: string; ilC2: string; ikC1: string; antes: number; costo: number | null }> = [];
  for (const r of vale) {
    const il = await c.query(
      `SELECT c1::text AS c1, c2::text AS c2, (coalesce(c4,0) + coalesce(c8,0) - coalesce(c9,0))::float8 AS existencia,
              to_char(c6::date, 'YYYY-MM-DD') AS c6, to_char(c7::date, 'YYYY-MM-DD') AS c7
         FROM md.kdil WHERE c3 = $1 AND btrim(c2::text) = $2 AND btrim(c1::text) IN ($2, lpad($2, 2, '0'), $3) FOR UPDATE NOWAIT`,
      [r.sku, r.almacen, v.sucursal]);
    if (il.rowCount !== 1) return { ok: false, motivo: `${r.sku}: Kepler trae ${il.rowCount ?? 0} filas de existencia en el almacén ${r.almacen} (se esperaba 1): se captura a mano`, reintentable: false };
    const ik = await c.query(
      `SELECT c1::text AS c1, c16::float8 AS costo, to_char(c14::date, 'YYYY-MM-DD') AS c14 FROM md.kdik
        WHERE c2 = $1 AND btrim(c1::text) = btrim($2) FOR UPDATE NOWAIT`, [r.sku, il.rows[0]['c1']]);
    if (ik.rowCount !== 1) return { ok: false, motivo: `${r.sku}: Kepler trae ${ik.rowCount ?? 0} filas de costo (se esperaba 1): se captura a mano`, reintentable: false };
    const ultimos = [il.rows[0]['c6'], il.rows[0]['c7'], ik.rows[0]['c14']].map((x) => (x == null ? null : String(x)));
    if (opciones.frenoPorMes && reinicioPosible(ultimos, fecha)) {
      return { ok: false, motivo: `${r.sku}: su último movimiento es de otro mes que la orden (${fecha}); Kepler podría reiniciar sus acumulados y la Suite no lo reproduce: se captura a mano`, reintentable: false };
    }
    filas.push({ r, enLaOrden: filas.length + 1, ilC1: String(il.rows[0]['c1']), ilC2: String(il.rows[0]['c2']), ikC1: String(ik.rows[0]['c1']), antes: num(il.rows[0]['existencia']), costo: ik.rows[0]['costo'] == null ? null : num(ik.rows[0]['costo']) });
  }

  // 4. El folio, del contador (mismo candado y regla que Kepler).
  const f = await reservarFolioKepler(c, { sucursal: v.sucursal, grupo: 'X', naturaleza: 'A', tipo: 40, serie: SERIE_ORDEN });
  if (!f.ok) return { ok: false, motivo: f.motivo, reintentable: false };
  const folio = String(f.valor.folio).padStart(7, '0');

  // 5. Cabecera y renglones: copia del vale con lo que cambia.
  const c1 = selectConCambios(await columnas(c, 'kdm1'), 'v', {
    c4: '40', c6: '$4', c31: `'Ord'`, c36: `'A'`, c37: '37', c38: 'v.c5', c39: 'v.c6', c63: `'XA4001-'`,
    c43: `'N'`, c42: 'v.c16', c67: '$5', c68: 'current_date', c69: `to_char(clock_timestamp(), 'HH24:MI')`,
  });
  const i1 = await c.query(`INSERT INTO md.kdm1 (${c1.lista}) SELECT ${c1.valores} FROM md.kdm1 v WHERE ${LLAVE_VALE_SQL.replace(/\bc(\d+)\b/g, 'v.c$1')}`, [...llave, folio, CAPTURISTA_SUITE]);
  if (i1.rowCount !== 1) throw new Error(`La cabecera de la orden ${folio} insertó ${i1.rowCount ?? 0} filas`);
  const LLAVE_L = LLAVE_VALE_SQL.replace(/\bc(\d+)\b/g, 'l.c$1');
  const c2 = selectConCambios(await columnas(c, 'kdm2'), 'l', {
    c4: '40', c6: '$4', c7: 'row_number() OVER (ORDER BY l.c7)', c19: `'A'`, c20: '37', c21: 'l.c5', c22: 'l.c6', c23: 'l.c7', c24: 'l.c9', c26: 'l.c13',
  });
  const i2 = await c.query(`INSERT INTO md.kdm2 (${c2.lista}) SELECT ${c2.valores} FROM md.kdm2 l WHERE ${LLAVE_L} AND coalesce(l.c9, 0) <> 0`, [...llave, folio]);
  if (i2.rowCount !== vale.length) throw new Error(`Los renglones de la orden ${folio} insertaron ${i2.rowCount ?? 0} de ${vale.length}`);

  // 6. Kardex, existencia y costo, renglón por renglón.
  const LLAVE_ORDEN = `l.c1 = $1 AND l.c2 = 'X' AND l.c3 = 'A' AND l.c4 = 40::numeric AND l.c5 = $2::numeric AND l.c6 = $3 AND l.c7 = $4::numeric`;
  const existencia: ExistenciaDelRenglon[] = [];
  for (const x of filas) {
    const k = await c.query(
      `INSERT INTO md.kdij (c1,c2,c3,c4,c5,c6,c7,c8,c9,c10,c11,c12,c13,c14,c15,c16,c17,c18,c19,c20,c21,c22,c23,c24,c25,c26,c27,c28,c29,c30,
                            c31,c32,c33,c34,c35,c36,c37,c38,c39,c40,c41)
       SELECT l.c1, l.c29, l.c8, 'X', 'A', 40, $2, l.c6, l.c7, h.c9, l.c9, l.c11, l.c13, l.c13, h.c10, h.c12,
              $5, 0, l.c28, l.c36, l.c26, l.c26, '', '', 0, 0, 0, '', left(l.c7::text, 1), 'E',
              '', '', '', '', '', '', 'A', 37, l.c21, l.c22, l.c23
         FROM md.kdm2 l JOIN md.kdm1 h ON h.c1 = l.c1 AND h.c2 = l.c2 AND h.c3 = l.c3 AND h.c4 = l.c4 AND h.c5 = l.c5 AND h.c6 = l.c6
        WHERE ${LLAVE_ORDEN}`, [v.sucursal, SERIE_ORDEN, folio, x.enLaOrden, x.antes]);
    if (k.rowCount !== 1) throw new Error(`El kardex del renglón ${x.r.renglon} insertó ${k.rowCount ?? 0} filas`);
    const ul = await c.query(
      `UPDATE md.kdil SET c8 = coalesce(c8, 0) + $4, c6 = $5::timestamp WHERE c3 = $1 AND c2::text = $2 AND c1::text = $3`,
      [x.r.sku, x.ilC2, x.ilC1, x.r.cantidad, fecha]);
    if (ul.rowCount !== 1) throw new Error(`La existencia de ${x.r.sku} tocó ${ul.rowCount ?? 0} filas`);
    const uk = await c.query(
      `UPDATE md.kdik k SET c5 = coalesce(k.c5, 0) + l.c9, c8 = coalesce(k.c8, 0) + l.c26, c16 = l.c26 / nullif(l.c9, 0), c14 = $6::timestamp
         FROM md.kdm2 l WHERE k.c2 = $5 AND k.c1::text = $7 AND ${LLAVE_ORDEN}`,
      [v.sucursal, SERIE_ORDEN, folio, x.enLaOrden, x.r.sku, fecha, x.ikC1]);
    if (uk.rowCount !== 1) throw new Error(`El costo de ${x.r.sku} tocó ${uk.rowCount ?? 0} filas`);
    const d = await c.query(
      `SELECT (coalesce(il.c4,0) + coalesce(il.c8,0) - coalesce(il.c9,0))::float8 AS existencia, ik.c16::float8 AS costo
         FROM md.kdil il, md.kdik ik WHERE il.c3 = $1 AND il.c2::text = $2 AND il.c1::text = $3 AND ik.c2 = $1 AND ik.c1::text = $4`,
      [x.r.sku, x.ilC2, x.ilC1, x.ikC1]);
    const despues = num(d.rows[0]?.['existencia']);
    if (Math.abs(despues - x.antes - x.r.cantidad) > HOLGURA) throw new Error(`La existencia de ${x.r.sku} no cuadra: ${x.antes} + ${x.r.cantidad} ≠ ${despues}`);
    existencia.push({ renglon: x.r.renglon, sku: x.r.sku, cantidad: x.r.cantidad, antes: x.antes, despues, costoAntes: x.costo, costoDespues: d.rows[0]?.['costo'] == null ? null : num(d.rows[0]['costo']) });
  }

  // 7. El vale, saldado; sólo si sigue abierto.
  const uv = await c.query(`UPDATE md.kdm1 SET c43 = 'F', c42 = 0 WHERE ${LLAVE_VALE_SQL} AND btrim(c43) = 'N'`, llave);
  if (uv.rowCount !== 1) throw new Error(`El vale ${v.folio} ya no está abierto: alguien lo convirtió`);
  const ur = await c.query(`UPDATE md.kdm2 SET c24 = 0 WHERE ${LLAVE_VALE_SQL}`, llave);
  if (ur.rowCount !== todos.length) throw new Error(`Los renglones del vale ${v.folio} saldados: ${ur.rowCount ?? 0} de ${todos.length}`);

  return { ok: true, folio, yaExistia: false, capturo: CAPTURISTA_SUITE, existencia };
}
