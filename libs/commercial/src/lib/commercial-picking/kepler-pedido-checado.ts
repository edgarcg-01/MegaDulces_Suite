/**
 * `[GP.12.4]` — **Pasar a CHECADO un pedido `U-D-40` en Kepler, como lo pasa Kepler, cuando la Suite lo checó.**
 *
 * Plan: `FASE_GP_PLAN_IMPLEMENTACION.md` §5 (E3) y §2.2 (lo que Kepler escribe en cada etapa, medido el 2026-11-19).
 * ADR-117: la Suite actualiza el estatus en su lugar, con el patrón de `[PQ.110]` (`kepler-oc-cancelacion.ts`): la
 * regla y las sentencias, sin base de datos, se prueban solas; el adaptador sólo lee, decide con esto y escribe.
 *
 * ── Lo que escribe Kepler en SURTIDO→CHECADO (§2.2) ─────────────────────────────────────────────────────────
 *  · Cabecera (`kdm1`): `c11` = CHECADO, `c69` = hora de la captura; `c83`/`c84` se vacían; `c102` (responsable) en 2
 *    de 5; `c13`–`c16` y `c42` se recalculan si algo cambió.
 *  · Renglones (`kdm2`): `c53` (checada); si algo cambió, salen, entran y se renumeran renglones.
 *
 * ── Primer tiempo (D27): sólo lo que no mueve cantidades ni dinero ─────────────────────────────────────────
 * La Suite escribe sólo un checado que cuadró renglón por renglón: `c53` = `c52` (la checada es la surtida, en la misma
 * unidad `c55`, sin convertir nada) y la cabecera NO se recalcula (no cambió nada). Lo que salió con diferencias no
 * llega aquí.
 *
 * ── Lo que esto deja fuera a propósito (fail-closed: lo no decodificado no se imita) ─────────────────────────
 *  · `c83`/`c84`: Kepler los vacía, pero no se sabe si a `''` o a NULL (§2.2, «sin decodificar»). Se quedan como están.
 *  · `c102` (responsable): falta el puente persona de la Suite → clave de Kepler (P-GP.11). Kepler mismo lo dejó vacío
 *    en 3 de 5. Se queda como está.
 */

/** Lo que el adaptador lee de Kepler, ya plano. */
export interface PedidoEnKepler {
  /** `kdm1.c11`, en mayúsculas y sin espacios. */
  estatus: string;
  /** `kdm1.c43`: `N` abierto, `A` embarcado, `F` cerrado, `C` cancelado. */
  estado: string;
  /** Renglones en `kdm2`. */
  renglones: number;
  /** Renglones con `c52` (surtida) vacía o no numérica: no hay qué copiar a `c53`. */
  sin_surtida: number;
}

export interface EntradaChecado {
  pedido: PedidoEnKepler | null;
  /** Coincidencias por sucursal + serie + folio (más de una = la llave no es única). */
  coincidencias: number;
  /** Renglones que tenía el checado en la Suite al terminar. */
  renglones_suite: number;
}

export type DecisionChecado =
  | { ok: true }
  /** `ya_estaba` = Kepler ya lo trae CHECADO (lo escribió la Suite en un intento cuya respuesta se perdió, o alguien a mano). */
  | { ok: false; ya_estaba: boolean; motivo: string };

/** ¿Se puede escribir? Sólo el caso medido; lo demás se rechaza con su porqué. */
export function decidirChecado(e: EntradaChecado): DecisionChecado {
  if (e.coincidencias === 0 || !e.pedido) return { ok: false, ya_estaba: false, motivo: 'Kepler no tiene ese pedido en esa sucursal' };
  if (e.coincidencias > 1) return { ok: false, ya_estaba: false, motivo: `Kepler tiene ${e.coincidencias} pedidos con esa llave: no se sabe cuál escribir` };
  const p = e.pedido;
  if (p.estatus === 'CHECADO') return { ok: false, ya_estaba: true, motivo: 'Kepler ya lo trae CHECADO' };
  if (p.estado !== 'N') return { ok: false, ya_estaba: false, motivo: `El pedido está en estado ${p.estado || '(vacío)'} en Kepler: sólo se escribe uno abierto (N)` };
  if (p.estatus !== 'SURTIDO') return { ok: false, ya_estaba: false, motivo: `El pedido está ${p.estatus || 'sin estatus'} en Kepler: sólo se pasa a CHECADO uno SURTIDO` };
  if (p.renglones <= 0) return { ok: false, ya_estaba: false, motivo: 'El pedido no tiene renglones en Kepler' };
  if (p.renglones !== e.renglones_suite) {
    return { ok: false, ya_estaba: false, motivo: `Kepler tiene ${p.renglones} renglones y el checado ${e.renglones_suite}: el pedido cambió después de surtirlo` };
  }
  if (p.sin_surtida > 0) return { ok: false, ya_estaba: false, motivo: `${p.sin_surtida} renglón(es) sin cantidad surtida en Kepler: no hay qué checar` };
  return { ok: true };
}

export interface PlanChecado {
  sucursal: string;
  serie: number;
  folio: string;
  renglones: number;
  /** `c69` (`HH:MM`, hora de México). */
  hora: string;
}

export interface Sentencia {
  que: string;
  sql: string;
  params: unknown[];
  /** Filas que DEBE afectar. Si afecta otras, todo se deshace. */
  esperadas: number;
}

/** Nombres de tabla: los reales en el adaptador, copias temporales en el ensayo. */
export interface Tablas { kdm1: string; kdm2: string }
export const TABLAS_KEPLER: Tablas = { kdm1: 'md.kdm1', kdm2: 'md.kdm2' };

/** Llave de un pedido `U-D-40`, con los mismos `btrim` que las lecturas del ODS. */
export const llavePedido = (base: number) =>
  `btrim(c1) = $${base} AND c2 = 'U' AND c3 = 'D' AND btrim(c4::text) = '40' AND btrim(c5::text) = $${base + 1} AND btrim(c6) = $${base + 2}`;

/**
 * Las sentencias, en orden. La cabecera repite en el `WHERE` lo que se leyó (SURTIDO, abierto): si alguien lo tocó en
 * Kepler entre la lectura y la escritura, afecta 0 filas y todo se deshace en vez de pisar su cambio. Repetirla tras un
 * éxito también da 0 (ya es CHECADO): no escribe dos veces.
 */
export function sentenciasChecado(p: PlanChecado, t: Tablas = TABLAS_KEPLER): Sentencia[] {
  const llave = [p.sucursal, String(p.serie), p.folio];
  return [
    {
      que: 'cabecera del pedido',
      sql: `UPDATE ${t.kdm1} SET c11 = 'CHECADO', c69 = $4
             WHERE ${llavePedido(1)} AND upper(btrim(c11::text)) = 'SURTIDO' AND btrim(c43) = 'N'`,
      params: [...llave, p.hora],
      esperadas: 1,
    },
    {
      que: 'renglones del pedido',
      sql: `UPDATE ${t.kdm2} SET c53 = c52 WHERE ${llavePedido(1)}`,
      params: llave,
      esperadas: p.renglones,
    },
  ];
}

/** Los permisos que `kepler_push` necesita (GP.12.0e: `gp120e_estatus_pedido.sql`). */
export function permisosChecado(): string[] {
  const col = (tabla: string, c: string) => `has_column_privilege(current_user, '${tabla}', '${c}', 'UPDATE')`;
  return [col('md.kdm1', 'c11'), col('md.kdm1', 'c69'), col('md.kdm2', 'c53')];
}

/** Lo que la bandeja guarda tras un intento. */
export interface ResultadoEscritura {
  estado: 'escrito' | 'rechazado';
  motivo?: string;
  /** El rechazo puede pasar solo (Kepler no contesta, alguien tiene abierto el pedido): se reintenta. */
  reintentable?: boolean;
  /** Kepler ya lo traía CHECADO. */
  ya_estaba?: boolean;
}

export const INTENTOS_MAX = 5;

export function camposDelResultado(r: ResultadoEscritura, intentos: number, ahora: string): { status: string; note: string | null; written_at: string | null } {
  if (r.estado === 'escrito') return { status: 'escrito', note: null, written_at: ahora };
  // Kepler ya lo trae CHECADO: no se sabe si lo escribió la Suite o alguien a mano. No se repite; se revisa.
  if (r.ya_estaba) return { status: 'en_duda', note: r.motivo ?? 'Kepler ya lo traía CHECADO', written_at: null };
  if (r.reintentable && intentos < INTENTOS_MAX) return { status: 'pendiente', note: r.motivo ?? null, written_at: null };
  return { status: 'rechazado', note: r.motivo ?? null, written_at: null };
}
