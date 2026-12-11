import type { Knex } from 'knex';
import type { GastoKeplerDelCargo, ParteDeGastoKepler } from '@megadulces/contracts';
import { llaveGasto } from './pago-salda-gasto';

/**
 * `[PGP.216.1]` **Un gasto `X-A-10` de Kepler tal como lo capturó Finanzas**: su cabecera (`kdm1`: acreedor, fecha, total
 * con IVA) y sus renglones (`kdm6`: concepto, cuenta, proyecto, departamento, importe). Es la mitad de la historia de la
 * que sale una plantilla; la otra mitad, qué gasto saldó cada pago, es `[CG.146]` (`pago-salda-gasto.ts`).
 *
 * ⛔ Un gasto CANCELADO (`kdm1.c43 = 'C'`) o cuya cabecera no está en el ODS no aparece en el mapa: quien lo pidió lo
 * declara («el gasto no está en el ODS o se canceló»), no lo lee como «sin renglones».
 *
 * Mapa de `kdm6` (el mismo que usan `[CB.112]` y `[PGP.122]`): `c12` concepto · `c8` cuenta · `c13` proyecto ·
 * `c16` departamento · `c11` importe sin IVA · `c7` orden.
 *
 * ⚠️ Deuda con nombre (ADR-056): `bank/compras-tarjeta/compras-tarjeta.query.ts` (`historia`, `[CB.111]`) lleva su copia
 * en línea de esta lectura y de la de `[CG.146]`; migrarla a estos dos primitivos es `[PGP.216.3]`. No se tocó aquí: es
 * un escritor encendido de otro frente, y cambiar su lectura cambia lo que escribe.
 */
export async function leerGastosDeKepler(
  db: Knex | Knex.Transaction,
  gastos: readonly { sucursal: string; folio: string }[],
): Promise<Map<string, GastoKeplerDelCargo>> {
  const limpios = [...new Map(gastos
    .map((g) => ({ sucursal: String(g.sucursal ?? '').trim(), folio: String(g.folio ?? '').trim() }))
    .filter((g) => g.sucursal && g.folio)
    .map((g) => [llaveGasto(g.sucursal, g.folio), g])).values()];
  const out = new Map<string, GastoKeplerDelCargo>();
  if (!limpios.length) return out;
  const sucs = limpios.map((g) => g.sucursal);
  const folios = limpios.map((g) => g.folio);
  const cabeceras = (await db.raw(`
    SELECT m.sucursal AS suc, btrim(m.c6) AS folio, btrim(m.c10) AS acreedor, to_char(m.c9, 'YYYY-MM-DD') AS fecha, m.c16::float8 AS total
      FROM kepler_ods.kdm1 m
      JOIN unnest(?::text[], ?::text[]) AS g(suc, folio) ON g.suc = m.sucursal AND g.folio = btrim(m.c6)
     WHERE m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10 AND btrim(coalesce(m.c43, '')) <> 'C'`, [sucs, folios])).rows as
    { suc: string; folio: string; acreedor: string; fecha: string; total: number }[];
  for (const h of cabeceras) {
    out.set(llaveGasto(h.suc, h.folio), { sucursal: h.suc, folio: h.folio, acreedor: h.acreedor ?? '', fecha: h.fecha, total: Number(h.total), partes: [] });
  }
  if (!out.size) return out;
  const renglones = (await db.raw(`
    SELECT d.sucursal AS suc, btrim(d.c6) AS folio, btrim(coalesce(d.c12, '')) AS concepto, btrim(coalesce(d.c8, '')) AS cuenta,
           btrim(coalesce(d.c13, '')) AS proyecto, btrim(coalesce(d.c16, '')) AS departamento, d.c11::float8 AS importe
      FROM kepler_ods.kdm6 d
      JOIN unnest(?::text[], ?::text[]) AS g(suc, folio) ON g.suc = d.sucursal AND g.folio = btrim(d.c6)
     WHERE d.c2 = 'X' AND d.c3 = 'A' AND d.c4 = 10
     ORDER BY d.sucursal, btrim(d.c6), d.c7`, [sucs, folios])).rows as (ParteDeGastoKepler & { suc: string; folio: string })[];
  for (const r of renglones) {
    const g = out.get(llaveGasto(r.suc, r.folio));
    if (g) g.partes.push({ concepto: r.concepto, cuenta: r.cuenta, proyecto: r.proyecto, departamento: r.departamento, importe: Number(r.importe) });
  }
  return out;
}
