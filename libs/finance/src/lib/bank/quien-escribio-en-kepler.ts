import type { Knex } from 'knex';

/**
 * `[CB.120.1]` **Quién escribió en Kepler el documento que el Cuadre 3 vías casa con el banco: la Suite o una persona.**
 *
 * Edgar, 2026-12-07: *«hoy la fuente de información para finanzas es /finanzas/bancos?view=cuadre … toda escritura se
 * debe ver reflejada aquí»*. El Cuadre ya decía SI un movimiento del banco está en Kepler; no decía QUIÉN lo puso ahí, y
 * con la Suite escribiendo traspasos, comisiones, IVA y pagos, eso es la mitad de la historia: medido en diciembre
 * (sólo lectura, hasta el 7-dic), de 880 documentos de Kepler en cuentas de banco, **444 los escribió la Suite** (436
 * casados con su renglón del banco) y **436 una persona**.
 *
 * El dato es la cabecera del documento: `kepler_ods.kdm1.c67` es quien lo capturó, y cada escritor de la Suite firma
 * `SUITE` (la misma convención que ya lee Reabastecimiento). Se llega desde la llave del pool del Cuadre
 * (`sucursal|doc_tipo|folio|clave_banco`) por `analytics.bank_movement_legs`, que conserva la llave física de Kepler
 * (`src_sucursal`, `src_c1`…`src_c6`) y tiene índice por las dos puntas.
 *
 * ⛔ **Lo que no se pudo leer se declara, no se adivina** (ADR-056): sin pierna o sin cabecera, el documento no tiene
 * autoría (`null`) — nunca «persona» por omisión, que sería acusar a alguien de teclear lo que no se midió.
 * ⚠️ Kepler **sobrescribe** `c67` con quien cancela: un documento cancelado dice quién lo canceló, no quién lo capturó.
 */
export type QuienEscribio = 'suite' | 'persona';

/** La autoría de un documento de Kepler: quién y cuándo se capturó (`kdm1.c68`, `YYYY-MM-DD`). */
export interface Autoria {
  quien: QuienEscribio;
  capturado: string | null;
}

/** El capturista de la cabecera → quién. Vacío = no se sabe (`null`), nunca «persona». */
export function quienEscribio(capturista: string | null | undefined): QuienEscribio | null {
  const c = String(capturista ?? '').trim().toUpperCase();
  if (!c) return null;
  return c === 'SUITE' ? 'suite' : 'persona';
}

/** La llave del pool de Kepler del Cuadre (`sucursal|doc_tipo|folio|clave_banco`) en sus cuatro partes; `null` si no lo es. */
export function partirLlave(llave: string | null | undefined): [string, string, string, string] | null {
  const p = String(llave ?? '').split('|');
  if (p.length !== 4 || p.some((x) => x.trim() === '')) return null;
  return [p[0], p[1], p[2], p[3]];
}

/** Lo que devuelve la consulta, un renglón por llave pedida. */
interface RenglonAutoria {
  llave: string;
  capturista: string | null;
  capturado: string | null;
}

/**
 * La autoría de cada documento, por su llave del pool del Cuadre. Una sola consulta para todas las llaves; las que no
 * tienen pierna, o cuya pierna no encuentra cabecera, no aparecen en el mapa (= no medido).
 */
export async function leerQuienEscribio(
  db: Knex | Knex.Transaction,
  tenantId: string,
  llaves: readonly (string | null | undefined)[],
): Promise<Map<string, Autoria>> {
  const out = new Map<string, Autoria>();
  const partes = Array.from(new Set(llaves.filter((k): k is string => !!k)))
    .map((k) => ({ k, p: partirLlave(k) }))
    .filter((x): x is { k: string; p: [string, string, string, string] } => x.p !== null);
  if (!partes.length) return out;
  // La llave se arma con los valores tal como llegan de la vista (sin `btrim`): así es como el Cuadre arma la suya.
  const r = await db.raw(
    `WITH q AS (
       SELECT * FROM unnest(?::text[], ?::text[], ?::text[], ?::text[]) AS q(sucursal, doc_tipo, folio, clave)
     )
     SELECT q.sucursal || '|' || q.doc_tipo || '|' || q.folio || '|' || q.clave AS llave,
            nullif(btrim(h.c67), '') AS capturista,
            to_char(h.c68, 'YYYY-MM-DD') AS capturado
       FROM q
       JOIN LATERAL (
         SELECT g.src_sucursal, g.src_c1, g.src_c2, g.src_c3, g.src_c4, g.src_c5, g.src_c6
           FROM analytics.bank_movement_legs g
          WHERE g.tenant_id = ? AND g.sucursal = q.sucursal AND g.doc_tipo = q.doc_tipo
            AND g.folio = q.folio AND g.clave_banco = q.clave
          ORDER BY g.id
          LIMIT 1
       ) lg ON true
       JOIN kepler_ods.kdm1 h
         ON h.sucursal = lg.src_sucursal AND h.c1 = lg.src_c1 AND h.c2 = lg.src_c2 AND h.c3 = lg.src_c3
        AND h.c4 = lg.src_c4 AND h.c5 = lg.src_c5 AND h.c6 = lg.src_c6`,
    [partes.map((x) => x.p[0]), partes.map((x) => x.p[1]), partes.map((x) => x.p[2]), partes.map((x) => x.p[3]), tenantId],
  );
  for (const f of (r.rows ?? []) as RenglonAutoria[]) {
    const quien = quienEscribio(f.capturista);
    if (quien && !out.has(f.llave)) out.set(f.llave, { quien, capturado: f.capturado ?? null });
  }
  return out;
}

/** Cuántos de los documentos los escribió la Suite, cuántos una persona y de cuántos no se pudo leer. */
export interface ConteoDeAutoria {
  suite: number;
  persona: number;
  sin_dato: number;
}

/** Cuenta la autoría de los renglones que tienen documento en Kepler. Puro, para probarlo solo. */
export function contarAutoria(renglones: readonly { kepler: boolean; kepler_escribio: QuienEscribio | null }[]): ConteoDeAutoria {
  const c: ConteoDeAutoria = { suite: 0, persona: 0, sin_dato: 0 };
  for (const r of renglones) {
    if (!r.kepler) continue;
    if (r.kepler_escribio === 'suite') c.suite++;
    else if (r.kepler_escribio === 'persona') c.persona++;
    else c.sin_dato++;
  }
  return c;
}
