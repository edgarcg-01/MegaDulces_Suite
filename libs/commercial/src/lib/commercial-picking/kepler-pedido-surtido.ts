import { redondear2 } from '@megadulces/contracts';

import { cabeceraKepler } from '../commercial-quotes/kepler-pedido-tlmk';
import { llavePedido, TABLAS_KEPLER, type Sentencia, type Tablas } from './kepler-pedido-checado';

/**
 * `[GP.12.1]` `[GP.12.2]` — **Pasar a SURTIDO un pedido `U-D-40` de Telemarketing en Kepler, como lo pasa Kepler, cuando
 * la Suite lo surtió.**
 *
 * Plan: `FASE_GP_PLAN_IMPLEMENTACION.md` §2.1, §2.2 y §5; ficha: `FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md` §11.1. Mismo
 * patrón que CHECADO (`kepler-pedido-checado.ts`, ADR-117): la regla y las sentencias son puras y se prueban solas; el
 * adaptador sólo lee, decide con esto y escribe.
 *
 * ── Lo que escribe Kepler en AUTORIZADO→SURTIDO (§2.2, foto del 2026-11-19) ───────────────────────────────
 *  · Cabecera (`kdm1`): `c11` = SURTIDO, `c69` = hora de la captura; `c13`–`c16` y `c42` se recalculan si se quitó algo.
 *    (También `c67`, `c100`, `c30`, `c88`, `c83`/`c84`: ver «lo que se deja fuera».)
 *  · Renglones (`kdm2`): `c52` (surtida) en todos; los renglones en cero salen y los demás se renumeran (`c7`).
 *
 * ── Dos modos, dos interruptores (D27) ────────────────────────────────────────────────────────────────────
 *  · `completo` (R1, interruptor `surtido_pedido`): todo se surtió como se pidió. `c52` = `c56` (la cantidad vigente,
 *    en la presentación `c55`, sin convertir; es lo que hoy copia «Estatus Surtido»: 45,320 de 45,551). No recalcula
 *    ni borra nada: no mueve dinero.
 *  · `diferencias` (R2, interruptor `surtido_pedido_diferencias`): algunas claves no se surtieron NADA. Sus renglones
 *    se borran, los demás se renumeran sin huecos y la cabecera se recalcula con `cabeceraKepler` →
 *    `totalesCotizacion` (GP.12.0d: 509 de 509 al centavo). Los que quedan llevan `c52` = `c56`.
 *
 * ── Lo que esto deja fuera a propósito (fail-closed: lo no medido no se imita) ─────────────────────────────
 *  · Un renglón surtido EN PARTE (0 < surtido < pedido). §2.1.3 dice que Kepler recalcula `c56`/`c9`/`c13` del renglón
 *    al bajar una cantidad, pero los permisos medidos de SURTIDO (GP.12.0e) no incluyen `kdm2.c56`, `c9` ni `c13`: qué
 *    hace Kepler con esas columnas al SURTIR con faltante parcial no se ha visto. Se rechaza con su porqué.
 *  · `c67`, `c100` (quién captura, responsable): P-GP.11, sin puente persona → clave de Kepler (D-K3).
 *  · `c30`, `c88`, `c83`/`c84`, `kdm2.c59`, `c62`/`c63`: sin decodificar (§2.2). Se quedan como están.
 */

/** Un renglón de `kdm2` como lo lee el adaptador (todo como texto: los tipos reales de Kepler no se suponen). */
export interface RenglonSurtidoEnKepler {
  /** `c7`, número de renglón. */
  renglon: string;
  /** `c8`, clave del producto. */
  sku: string;
  /** `c9` cantidad en unidad base · `c12` precio por unidad base · `c13` importe. */
  c9: string | null;
  c12: string | null;
  c13: string | null;
  /** `c17` IVA · `c18` IEPS (negativos = incluidos). */
  c17: string | null;
  c18: string | null;
  /** `c56` cantidad vigente en la presentación `c55` · `c58` factor. */
  c56: string | null;
  c58: string | null;
}

/** La cabecera de `kdm1` como la lee el adaptador. */
export interface PedidoSurtidoEnKepler {
  /** `c11`, en mayúsculas y sin espacios. */
  estatus: string;
  /** `c43`: `N` abierto. */
  estado: string;
  /** `c13` descuento sin impuestos · `c14` IVA · `c15` IEPS · `c16` total · `c19` % del cliente · `c42` saldo. */
  c13: string | null;
  c14: string | null;
  c15: string | null;
  c16: string | null;
  c19: string | null;
  c42: string | null;
  renglones: RenglonSurtidoEnKepler[];
}

/** Lo que la Suite surtió de una clave del pedido, en la unidad BASE (`c9`), congelado al arrancar (`wave_order_lines`). */
export interface ClaveSurtida {
  sku: string;
  /** Lo que pedía Kepler al arrancar el surtido (Σ `c9` de la clave). */
  pedido: number;
  /** Lo que le tocó a este pedido al cerrar (`wave_allocations.qty_allocated`). */
  surtido: number;
}

export type ModoSurtido = 'completo' | 'diferencias';

export interface EntradaSurtido {
  pedido: PedidoSurtidoEnKepler | null;
  /** Coincidencias por sucursal + serie + folio. */
  coincidencias: number;
  modo: ModoSurtido;
  esperado: ClaveSurtida[];
}

export type DecisionSurtido =
  | { ok: true; plan: CambiosSurtido }
  | { ok: false; ya_estaba: boolean; motivo: string };

/** Lo que cambia en Kepler, ya calculado. */
export interface CambiosSurtido {
  /** Renglones (`c7`) que se borran: claves que no se surtieron. Vacío en `completo`. */
  borrar: string[];
  /** Renumeración (`c7` viejo → nuevo), en orden ascendente; sólo los que cambian. */
  renumerar: Array<{ de: string; a: string }>;
  /** Renglones que quedan (reciben `c52` = `c56`). */
  quedan: number;
  /** Cabecera recalculada (sólo `diferencias`). */
  cabecera: { c13: number; c14: number; c15: number; c16: number; c42: number } | null;
}

const mil = (n: number) => Math.round(n * 1000);
/** Número de una columna de Kepler leída como texto; `null` si no es número. */
export function num(v: string | null | undefined): number | null {
  const t = String(v ?? '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}
const iguales2 = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * ¿Se puede escribir? Sólo lo medido; lo demás se rechaza con su porqué. En `diferencias` además arma el plan: qué se
 * borra, cómo se renumera y la cabecera nueva.
 */
export function decidirSurtido(e: EntradaSurtido): DecisionSurtido {
  const no = (motivo: string, ya_estaba = false): DecisionSurtido => ({ ok: false, ya_estaba, motivo });
  if (e.coincidencias === 0 || !e.pedido) return no('Kepler no tiene ese pedido en esa sucursal');
  if (e.coincidencias > 1) return no(`Kepler tiene ${e.coincidencias} pedidos con esa llave: no se sabe cuál escribir`);
  const p = e.pedido;
  if (p.estatus === 'SURTIDO') return no('Kepler ya lo trae SURTIDO', true);
  if (p.estado !== 'N') return no(`El pedido está en estado ${p.estado || '(vacío)'} en Kepler: sólo se escribe uno abierto (N)`);
  if (p.estatus !== 'AUTORIZADO') return no(`El pedido está ${p.estatus || 'sin estatus'} en Kepler: sólo se pasa a SURTIDO uno AUTORIZADO`);
  if (!p.renglones.length) return no('El pedido no tiene renglones en Kepler');
  if (!e.esperado.length) return no('La Suite no tiene lo surtido de este pedido');

  // Cada renglón, con sus cantidades legibles y en positivo: un renglón en cero no se copia ni se borra a ciegas.
  for (const r of p.renglones) {
    const c56 = num(r.c56);
    if (c56 === null || c56 <= 0 || (num(r.c9) ?? 0) <= 0) return no(`El renglón ${r.renglon} (${r.sku}) no tiene cantidad en Kepler`);
  }

  // El pedido de Kepler HOY tiene que ser el que se surtió: mismas claves y misma cantidad base por clave.
  const enKepler = new Map<string, { base: number; renglones: RenglonSurtidoEnKepler[] }>();
  for (const r of p.renglones) {
    const k = r.sku.trim();
    const g = enKepler.get(k) ?? { base: 0, renglones: [] };
    g.base += mil(num(r.c9) ?? 0);
    g.renglones.push(r);
    enKepler.set(k, g);
  }
  const esperado = new Map(e.esperado.map((x) => [x.sku.trim(), x]));
  const cambios: string[] = [];
  for (const [sku, g] of enKepler) {
    const x = esperado.get(sku);
    if (!x) cambios.push(`clave ${sku} agregada`);
    else if (g.base !== mil(x.pedido)) cambios.push(`clave ${sku}: se surtió contra ${x.pedido} y Kepler pide ${g.base / 1000}`);
  }
  for (const sku of esperado.keys()) if (!enKepler.has(sku)) cambios.push(`clave ${sku} ya no está`);
  if (cambios.length) return no(`El pedido cambió en Kepler después de surtirlo (${cambios.slice(0, 3).join('; ')}${cambios.length > 3 ? '…' : ''})`);

  const parciales = e.esperado.filter((x) => mil(x.surtido) > 0 && mil(x.surtido) < mil(x.pedido));
  const sobrados = e.esperado.filter((x) => mil(x.surtido) > mil(x.pedido) || mil(x.surtido) < 0);
  if (sobrados.length) return no(`Lo surtido no cabe en lo pedido (${sobrados.map((x) => x.sku).join(', ')})`);
  const ceros = e.esperado.filter((x) => mil(x.surtido) === 0);

  if (e.modo === 'completo') {
    if (parciales.length || ceros.length) return no('El surtido salió con diferencias: no es un SURTIDO completo');
    return { ok: true, plan: { borrar: [], renumerar: [], quedan: p.renglones.length, cabecera: null } };
  }

  // ── diferencias (R2) ──
  if (parciales.length) {
    // NO MEDIDO qué hace Kepler con c56/c9/c13 de un renglón surtido en parte (ver arriba): no se imita.
    return no(`${parciales.length === 1 ? 'Una clave se surtió' : `${parciales.length} claves se surtieron`} en parte (${parciales.slice(0, 3).map((x) => x.sku).join(', ')}): se captura en Kepler`);
  }
  if (!ceros.length) return no('El surtido no tiene diferencias: va por el SURTIDO completo');
  if (ceros.length === e.esperado.length) return no('No se surtió nada: un pedido vacío no se pasa a SURTIDO (se cancela en Kepler)');

  // La cuenta medida tiene que explicar el pedido de HOY antes de recalcularlo: si no, no se recalcula a ciegas.
  const pct = num(p.c19) ?? 0;
  const malos: string[] = [];
  const renglonesNum = p.renglones.map((r) => {
    const c9 = num(r.c9)!, c12 = num(r.c12), c13 = num(r.c13), c56 = num(r.c56)!, c58 = num(r.c58);
    if (c12 === null || c13 === null || c58 === null || c58 <= 0) malos.push(`renglón ${r.renglon} sin precio, importe o factor`);
    else {
      if (mil(c9) !== mil(c56 * c58)) malos.push(`renglón ${r.renglon}: la cantidad no cuadra con su presentación`);
      if (!iguales2(c13, redondear2(c9 * c12))) malos.push(`renglón ${r.renglon}: el importe no es cantidad por precio`);
    }
    return { r, c13: c13 ?? 0, c17: num(r.c17) ?? NaN, c18: num(r.c18) ?? NaN };
  });
  if (renglonesNum.some((x) => !Number.isFinite(x.c17) || !Number.isFinite(x.c18))) malos.push('un renglón no trae su IVA o IEPS');
  if (malos.length) return no(`El pedido en Kepler no cuadra (${malos.slice(0, 3).join('; ')}): se captura en Kepler`);
  const hoy = cabeceraKepler(renglonesNum, pct);
  const leida = { c13: num(p.c13), c14: num(p.c14), c15: num(p.c15), c16: num(p.c16), c42: num(p.c42) };
  if (leida.c16 === null || leida.c14 === null || leida.c15 === null || leida.c13 === null || leida.c42 === null) {
    return no('El pedido en Kepler no trae su total, IVA, IEPS, descuento o saldo: se captura en Kepler');
  }
  if (!iguales2(hoy.c16, leida.c16) || !iguales2(hoy.c14, leida.c14) || !iguales2(hoy.c15, leida.c15) || !iguales2(hoy.c13, leida.c13)) {
    return no(`El total del pedido en Kepler (${leida.c16.toFixed(2)}) no cuadra con sus renglones (${hoy.c16.toFixed(2)}): se captura en Kepler`);
  }
  if (!iguales2(leida.c42, leida.c16)) // NO MEDIDO cómo recalcula Kepler c42 cuando no es igual a c16: no se adivina.
    return no(`El saldo del pedido en Kepler (${leida.c42.toFixed(2)}) no es su total (${leida.c16.toFixed(2)}): se captura en Kepler`);

  const sinSurtir = new Set(ceros.map((x) => x.sku.trim()));
  const borrar = p.renglones.filter((r) => sinSurtir.has(r.sku.trim()));
  const quedan = renglonesNum.filter((x) => !sinSurtir.has(x.r.sku.trim()));
  // Renumerar: en orden ascendente, desde el primer número que ya usaba el pedido. Cada destino es ≤ su origen y los
  // anteriores ya se movieron, así que nunca choca con otro renglón aunque `c7` sea parte de una llave única.
  const numeros = p.renglones.map((r) => num(r.renglon));
  if (numeros.some((n) => n === null || !Number.isInteger(n))) return no('Un renglón del pedido en Kepler no trae su número: se captura en Kepler');
  const base = Math.min(...(numeros as number[]));
  const ordenados = [...quedan].sort((a, b) => num(a.r.renglon)! - num(b.r.renglon)!);
  const renumerar = ordenados
    .map((x, i) => ({ de: x.r.renglon.trim(), a: String(base + i) }))
    .filter((x) => Number(x.de) !== Number(x.a));
  const c = cabeceraKepler(quedan, pct);
  return {
    ok: true,
    plan: {
      borrar: borrar.map((r) => r.renglon.trim()),
      renumerar,
      quedan: quedan.length,
      cabecera: { c13: c.c13, c14: c.c14, c15: c.c15, c16: c.c16, c42: c.c16 },
    },
  };
}

export interface PlanSurtido {
  sucursal: string;
  serie: number;
  folio: string;
  /** `c69` (`HH:MM`, hora de México). */
  hora: string;
  cambios: CambiosSurtido;
}

const ESTATUS_LEIDO = `upper(btrim(c11::text)) = 'AUTORIZADO' AND btrim(c43) = 'N'`;

/**
 * Las sentencias, en orden. La cabecera repite en el `WHERE` lo que se leyó (AUTORIZADO, abierto): si alguien lo tocó
 * en Kepler entre la lectura y la escritura, afecta 0 filas y todo se deshace. Repetirla tras un éxito también da 0.
 * Orden en `diferencias`: cabecera → borrar → renumerar (ascendente) → `c52` de los que quedan.
 */
export function sentenciasSurtido(p: PlanSurtido, t: Tablas = TABLAS_KEPLER): Sentencia[] {
  const llave = [p.sucursal, String(p.serie), p.folio];
  const cab = p.cambios.cabecera;
  const out: Sentencia[] = [];
  if (!cab) {
    out.push({
      que: 'cabecera del pedido',
      sql: `UPDATE ${t.kdm1} SET c11 = 'SURTIDO', c69 = $4 WHERE ${llavePedido(1)} AND ${ESTATUS_LEIDO}`,
      params: [...llave, p.hora],
      esperadas: 1,
    });
  } else {
    out.push({
      que: 'cabecera del pedido (con el importe recalculado)',
      sql: `UPDATE ${t.kdm1} SET c11 = 'SURTIDO', c69 = $4, c13 = $5, c14 = $6, c15 = $7, c16 = $8, c42 = $9
             WHERE ${llavePedido(1)} AND ${ESTATUS_LEIDO}`,
      params: [...llave, p.hora, ...[cab.c13, cab.c14, cab.c15, cab.c16, cab.c42].map((n) => n.toFixed(2))],
      esperadas: 1,
    });
    for (const r of p.cambios.borrar) {
      out.push({
        que: `renglón ${r} sin surtir`,
        sql: `DELETE FROM ${t.kdm2} WHERE ${llavePedido(1)} AND btrim(c7::text) = $4`,
        params: [...llave, r],
        esperadas: 1,
      });
    }
    for (const x of p.cambios.renumerar) {
      out.push({
        que: `renumerar el renglón ${x.de} → ${x.a}`,
        sql: `UPDATE ${t.kdm2} SET c7 = $5 WHERE ${llavePedido(1)} AND btrim(c7::text) = $4`,
        params: [...llave, x.de, x.a],
        esperadas: 1,
      });
    }
  }
  out.push({
    que: 'renglones del pedido',
    sql: `UPDATE ${t.kdm2} SET c52 = c56 WHERE ${llavePedido(1)}`,
    params: llave,
    esperadas: p.cambios.quedan,
  });
  return out;
}

/** Los permisos que `kepler_push` necesita (GP.12.0e: `gp120e_estatus_pedido.sql`; DELETE en kdm2 por D40). */
export function permisosSurtido(modo: ModoSurtido): string[] {
  const col = (tabla: string, c: string) => `has_column_privilege(current_user, '${tabla}', '${c}', 'UPDATE')`;
  const r1 = [col('md.kdm1', 'c11'), col('md.kdm1', 'c69'), col('md.kdm2', 'c52')];
  if (modo === 'completo') return r1;
  return [
    ...r1,
    ...['c13', 'c14', 'c15', 'c16', 'c42'].map((c) => col('md.kdm1', c)),
    col('md.kdm2', 'c7'),
    `has_table_privilege(current_user, 'md.kdm2', 'DELETE')`,
  ];
}
