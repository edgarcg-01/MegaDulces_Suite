import type { Knex } from 'knex';
import { fichaDeLaSucursal, unidadesDeLaFicha } from '../catalogo-del-telefono';
import type { FilaDeEscalera } from '../presentaciones/presentaciones.lectura';

/** La escalera de unidades de la ficha de Kepler, por sucursal (ODS). La misma que usan el seguimiento y el teléfono. */
export const ESCALERA_DE_KEPLER = 'analytics.v_kepler_unit_ladder';

/**
 * `[ICR.AJ.U1]` **La unidad base de Kepler de cada SKU, en la sucursal del folio**: la nativa de su ficha
 * (`u1_label`, normalizada con `unidadCanonica`), con las mismas funciones puras que el seguimiento y el teléfono.
 * Medido el 2026-12-11 en Abastos: coincide con `kdii.c11` de Kepler 02 en los 1,582 productos que tienen ficha.
 * Sin la vista o sin ficha de esa sucursal, el SKU no viene en el mapa: quien llama lo declara, no lo inventa.
 */
export async function unidadBaseDeLaFicha(
  trx: Knex | Knex.Transaction,
  skus: readonly (string | null | undefined)[],
  sucursal: string | null | undefined,
): Promise<Map<string, string>> {
  const res = new Map<string, string>();
  const suc = String(sucursal ?? '').trim();
  const claves = [...new Set(skus.map((s) => String(s ?? '').trim()).filter(Boolean))];
  if (!claves.length || !suc) return res;
  const { rows: hay } = await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS hay`, [ESCALERA_DE_KEPLER]);
  if (hay?.[0]?.hay !== true) return res;
  const { rows } = (await trx.raw(
    `SELECT sku, sucursal, u1_label, u2_label, u3_label, f2_cap, f3_cap, f2_costo, f3_costo
       FROM ${ESCALERA_DE_KEPLER} WHERE sku = ANY(?::text[]) AND btrim(sucursal) = ?`,
    [claves, suc],
  )) as { rows: (FilaDeEscalera & { sku: string })[] };
  const porSku = new Map<string, FilaDeEscalera[]>();
  for (const r of rows) porSku.set(String(r.sku).trim(), [...(porSku.get(String(r.sku).trim()) ?? []), r]);
  for (const sku of claves) {
    const base = unidadesDeLaFicha(fichaDeLaSucursal(porSku.get(sku) ?? [], suc))?.find((u) => u.nativa)?.unit;
    if (base) res.set(sku, base);
  }
  return res;
}
