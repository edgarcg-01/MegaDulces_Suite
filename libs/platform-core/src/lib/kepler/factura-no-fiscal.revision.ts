import type { PoolClient } from 'pg';

import type { TicketDeLaFactura } from './factura-no-fiscal.escritor';

/**
 * `[CSU.39]` **Lo que está a punto de escribirse, revisado antes del `COMMIT`.** Lee las tablas temporales del escritor
 * (`_h` la factura, `_l` sus renglones, `_p` la póliza) y devuelve lo que no es lo planeado. La usan los ensayos en el
 * Kepler real, que terminan en ROLLBACK: el de CSU (`kepler-factura-no-fiscal-sink.ensayo.spec.ts`) y el de la preventa
 * (`[MCP.40.2.3]`, la factura que nace con el ticket).
 *
 * `[MCP.40.2.3]` Se mudó de finanzas a platform-core el 2026-12-05 junto con el escritor que revisa (ADR-056): la preventa
 * de comercial no puede importar finanzas. Finanzas la reexporta.
 */
export async function revisarEscrituraFacturaNoFiscal(
  c: PoolClient, w: TicketDeLaFactura & { folio: string; poliza: number },
): Promise<string[]> {
  const fallas: string[] = [];
  const h = (await c.query(
    `SELECT c4::int tipo, btrim(c6) folio, btrim(c39) ticket, btrim(c43) estado, btrim(c67) usuario, c16::float8 total FROM _h`)).rows;
  if (h.length !== 1) fallas.push(`la factura (_h) trae ${h.length} filas`);
  else {
    const x = h[0];
    if (x.tipo !== 12) fallas.push(`tipo ${x.tipo}, no 12`);
    if (x.folio !== w.folio) fallas.push(`folio ${x.folio}, no ${w.folio}`);
    if (x.ticket !== w.ticket) fallas.push(`liga al ticket ${x.ticket}, no ${w.ticket}`);
    if (x.estado !== 'N') fallas.push(`estado ${x.estado}, no N`);
    if (x.usuario !== 'SUITE') fallas.push(`capturista ${x.usuario}, no SUITE`);
  }
  const l = (await c.query(`SELECT c4::int tipo, btrim(c22) ticket, c24::float8 pend, c9::float8 cant FROM _l`)).rows;
  if (l.length !== w.plan.renglones.length) fallas.push(`renglones (_l): ${l.length}, se planearon ${w.plan.renglones.length}`);
  for (const r of l) {
    if (r.tipo !== 12 || r.ticket !== w.ticket || r.pend !== r.cant) fallas.push(`un renglón no es el planeado: ${JSON.stringify(r)}`);
  }
  const p = (await c.query(
    `SELECT count(*)::int n, count(DISTINCT c1)::int polizas, max(c1)::int poliza,
            round(sum(c5) FILTER (WHERE c4 = 'C'), 2)::float8 cargos, round(sum(c5) FILTER (WHERE c4 = 'A'), 2)::float8 abonos FROM _p`)).rows[0];
  if (p.n !== w.plan.poliza.renglones.length) fallas.push(`la póliza (_p) trae ${p.n} renglones, se planearon ${w.plan.poliza.renglones.length}`);
  if (p.polizas !== 1 || p.poliza !== w.poliza) fallas.push(`la póliza no es la ${w.poliza} (${p.polizas} números, máximo ${p.poliza})`);
  if (Math.round((p.cargos ?? 0) * 100) !== Math.round((p.abonos ?? 0) * 100)) fallas.push(`la póliza no cuadra: cargos ${p.cargos} · abonos ${p.abonos}`);
  if (h.length === 1 && Math.round((p.cargos ?? 0) * 100) !== Math.round(h[0].total * 100)) fallas.push(`la póliza carga ${p.cargos} y la factura es de ${h[0].total}`);
  return fallas;
}
