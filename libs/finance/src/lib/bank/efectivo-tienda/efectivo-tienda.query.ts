import type { Knex } from 'knex';

import { leerClientes } from '../depositos-por-identificar/depositos-por-identificar.query';
import { esDepositoDeEfectivo, llaveDelRenglon, llavePegadaAlFolio } from './efectivo-tienda.llave';

/**
 * `[CB.132.1]` — **Lo que la pestaña «Efectivo de tienda» lee de la base.** Sólo lee, y sólo de una tabla o vista principal
 * (regla 1): los renglones de la descarga del banco, el arqueo del POS (`kepler_ods.kdpv_folio_caja`), los cobros
 * `U-A-5` y los cortes `U-D-23` del ODS, y sus aplicaciones vigentes (`analytics.kepler_kdm5_vigente`).
 *
 * Los dos testigos (el arqueo del día y el cobro que tecleó la tienda) se leen **sólo para los renglones que traen llave**:
 * mientras las tiendas no depositen con la referencia, la lectura es una sola consulta a la descarga.
 */

type Db = Knex | Knex.Transaction;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const t = (v: unknown): string => String(v ?? '').trim();

/** Los días a cada lado del depósito en que se busca el cobro de la tienda (la misma ventana de la medición de CB-EF §1). */
export const VENTANA_COBRO_DIAS = 3;

/** El capturista y el prefijo de referencia con los que firma la Suite: un cobro suyo no es testigo de la tienda. */
const SUITE = 'SUITE';

export interface RenglonEfectivo {
  id: string;
  movimiento: string | null;
  banco: string;
  cuenta: string;
  fecha: string;
  importe: number;
  concepto: string;
  referencia: string;
}

/** Un cobro `U-A-5` que tecleó la tienda, con la cuenta de la Suite de su clave y los días de venta de sus cortes. */
export interface CobroDeTienda {
  sucursal: string;
  folio: string;
  cuenta: string;
  importe: number;
  fecha: string;
  dias_venta: string[];
}

export interface HechosEfectivoTienda {
  desde: string;
  hasta: string;
  descargaHasta: string | null;
  /** Las sucursales que existen: las que tienen arqueo de POS en los últimos 90 días (del dato, no de una lista escrita). */
  sucursales: Set<string>;
  renglones: RenglonEfectivo[];
  /** `[CB.132.5]` De las llaves pegadas al folio, las que también son la clave de un cliente: ésas no se eligen. */
  clavesDeCliente?: ReadonlySet<string>;
  /** `sucursal|dia` → el efectivo del arqueo de ese día (suma de `c15`). Sólo los días de las llaves. */
  arqueo: Map<string, number>;
  /** Los cobros de la tienda que pueden ser testigo de un renglón con llave. */
  cobros: CobroDeTienda[];
}

export async function leerHechosEfectivoTienda(db: Db, tenantId: string, rango: { desde: string; hasta: string }): Promise<HechosEfectivoTienda> {
  const { desde, hasta } = rango;
  if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) throw new Error(`Rango inválido: ${desde} a ${hasta}`);

  // 1) Los renglones de depósito en efectivo de la descarga, con la liga a su movimiento del libro.
  const crudos = (await db.raw(`
    SELECT l.id::text AS id, bm.id::text AS movimiento, btrim(coalesce(ba.bank, '')) AS banco, btrim(ba.account_label) AS cuenta,
           to_char(l.movement_date, 'YYYY-MM-DD') AS fecha, l.amount_in::float AS importe, coalesce(l.concept, '') AS concepto,
           coalesce(l.reference, '') AS referencia
      FROM finance.bank_statement_lines l
      JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
      LEFT JOIN finance.bank_movements bm ON bm.tenant_id = l.tenant_id AND bm.client_uuid = 'banco:' || l.line_key AND bm.deleted_at IS NULL
     WHERE l.tenant_id = ? AND l.movement_date BETWEEN ?::date AND ?::date AND l.amount_in > 0 AND ba.account_label IS NOT NULL
       AND l.concept ~* '(EFECTIVO|EFVO|PRACTIC)'
     ORDER BY l.movement_date, l.id`, [tenantId, desde, hasta])).rows as RenglonEfectivo[];
  const renglones = crudos.filter((r) => esDepositoDeEfectivo(r.concepto)).map((r) => ({ ...r, importe: Number(r.importe) }));

  const descargaHasta = ((await db.raw(`
    SELECT to_char(max(l.movement_date), 'YYYY-MM-DD') AS hasta FROM finance.bank_statement_lines l
     WHERE l.tenant_id = ? AND l.movement_date BETWEEN ?::date AND ?::date`, [tenantId, desde, hasta])).rows[0]?.hasta as string | null) ?? null;

  // 2) Las sucursales que existen: las que tienen arqueo en los últimos 90 días antes del rango.
  const sucursales = new Set(((await db.raw(`
    SELECT DISTINCT btrim(sucursal) AS s FROM kepler_ods.kdpv_folio_caja
     WHERE btrim(c1) = btrim(sucursal) AND c5::date BETWEEN ?::date AND ?::date`, [masDias(desde, -90), hasta])).rows as { s: string }[])
    .map((r) => t(r.s)).filter(Boolean));

  // 2b) Las llaves pegadas al folio de BBVA que también podrían ser un cliente. Sin ninguna, no se consulta nada.
  const dudosas = new Set(renglones.flatMap((r) => {
    const p = llavePegadaAlFolio(r.concepto);
    return p && llaveDelRenglon(r, sucursales, () => false) ? [p.clave] : [];
  }));
  const clavesDeCliente = new Set((await leerClientes(db, [...dudosas])).map((c) => c.codigo.toUpperCase()));

  const vacio = { desde, hasta, descargaHasta, sucursales, renglones, clavesDeCliente, arqueo: new Map<string, number>(), cobros: [] as CobroDeTienda[] };
  const conLlave = renglones
    .map((r) => ({ r, llave: llaveDelRenglon(r, sucursales, (clave) => clavesDeCliente.has(clave)) }))
    .filter((x): x is { r: RenglonEfectivo; llave: NonNullable<typeof x.llave> } => x.llave !== null);
  if (!conLlave.length) return vacio;

  // 3) El efectivo del arqueo de cada día de las llaves.
  const pares = [...new Set(conLlave.map((x) => `${x.llave.sucursal}|${x.llave.dia_venta}`))].map((k) => k.split('|'));
  const arqueo = new Map<string, number>(((await db.raw(`
    SELECT btrim(a.sucursal) AS sucursal, to_char(a.c5::date, 'YYYY-MM-DD') AS dia, sum(coalesce(a.c15, 0)::numeric)::float AS efectivo
      FROM kepler_ods.kdpv_folio_caja a
      JOIN unnest(?::text[], ?::date[]) AS p(suc, dia) ON p.suc = btrim(a.sucursal) AND p.dia = a.c5::date
     WHERE btrim(a.c1) = btrim(a.sucursal)
     GROUP BY 1, 2`, [pares.map((p) => p[0]), pares.map((p) => p[1])])).rows as { sucursal: string; dia: string; efectivo: number }[])
    .map((r) => [`${t(r.sucursal)}|${r.dia}`, Number(r.efectivo)]));

  // 4) La clave de Kepler de cada cuenta con llave: la misma resolución que los cobros de terminal y los traspasos.
  const cuentas = [...new Set(conLlave.map((x) => x.r.cuenta))].sort();
  const claveDe = new Map<string, string>(((await db.raw(`
    WITH kb AS (
      SELECT DISTINCT ON (btrim(c1)) btrim(c1) AS clave FROM kepler_ods.kdb1
       WHERE btrim(coalesce(c1, '')) <> '' AND btrim(c5) LIKE '102%' ORDER BY btrim(c1), sucursal)
    SELECT e.etiqueta, (SELECT kb.clave FROM kb WHERE kb.clave = e.etiqueta OR (length(e.etiqueta) >= 3 AND kb.clave LIKE '%' || e.etiqueta)
                         ORDER BY (kb.clave = e.etiqueta) DESC, length(kb.clave) LIMIT 1) AS clave
      FROM unnest(?::text[]) AS e(etiqueta)`, [cuentas])).rows as { etiqueta: string; clave: string | null }[])
    .filter((r) => r.clave).map((r) => [t(r.etiqueta), t(r.clave)]));
  const etiquetaDe = new Map([...claveDe].map(([e, c]) => [c, e]));
  if (!etiquetaDe.size) return { ...vacio, arqueo };

  // 5) Los cobros que tecleó la tienda en esas claves y fechas (sin cancelar, sin los de la Suite).
  const fechas = conLlave.map((x) => x.r.fecha).sort();
  const cobros = (await db.raw(`
    SELECT btrim(h.sucursal) AS sucursal, btrim(h.c6) AS folio, btrim(h.c45) AS clave, h.c16::float AS importe,
           to_char(h.c9::date, 'YYYY-MM-DD') AS fecha
      FROM kepler_ods.kdm1 h
     WHERE btrim(coalesce(h.c45, '')) <> '' AND btrim(h.c45) = ANY(?) AND h.c2 = 'U' AND h.c3 = 'A' AND h.c4::integer = 5
       AND h.c5::integer = 1 AND btrim(h.c1) = btrim(h.sucursal) AND btrim(coalesce(h.c43, '')) <> 'C'
       AND btrim(coalesce(h.c67, '')) <> ? AND upper(btrim(coalesce(h.c11, ''))) NOT LIKE ?
       AND h.c9::date BETWEEN ?::date AND ?::date`,
  [[...etiquetaDe.keys()], SUITE, `${SUITE}-%`, masDias(fechas[0], -VENTANA_COBRO_DIAS), masDias(fechas[fechas.length - 1], VENTANA_COBRO_DIAS)]))
    .rows as { sucursal: string; folio: string; clave: string; importe: number; fecha: string }[];
  const centavos = new Set(conLlave.map((x) => Math.round(x.r.importe * 100)));
  const posibles = cobros.filter((c) => centavos.has(Math.round(Number(c.importe) * 100)));
  if (!posibles.length) return { ...vacio, arqueo };

  // 6) Los días de venta de los cortes a los que cada cobro se aplicó: el del arqueo (por la referencia «Caja c2-c3» del
  //    corte); si el arqueo no lo tiene, la fecha del corte.
  const dias = (await db.raw(`
    SELECT btrim(k.sucursal) AS sucursal, btrim(k.c6) AS folio,
           coalesce((SELECT to_char(min(a.c5::date), 'YYYY-MM-DD') FROM kepler_ods.kdpv_folio_caja a
                      WHERE btrim(a.sucursal) = btrim(h.sucursal) AND btrim(a.c1) = btrim(a.sucursal)
                        AND 'Caja ' || btrim(a.c2::text) || '-' || btrim(a.c3::text) = btrim(h.c11)
                        AND a.c5::date BETWEEN h.c9::date - 3 AND h.c9::date + 1),
                    to_char(h.c9::date, 'YYYY-MM-DD')) AS dia
      FROM analytics.kepler_kdm5_vigente k
      JOIN unnest(?::text[], ?::text[]) AS p(suc, folio) ON p.suc = btrim(k.sucursal) AND p.folio = btrim(k.c6)
      JOIN kepler_ods.kdm1 h ON btrim(h.sucursal) = btrim(k.sucursal) AND h.c2 = 'U' AND h.c3 = 'D' AND h.c4::integer = 23
                            AND h.c5::integer = 1 AND btrim(h.c1) = btrim(h.sucursal) AND btrim(h.c6) = btrim(k.c11)
                            AND h.c9::date BETWEEN ?::date AND ?::date
     WHERE k.c2 = 'U' AND k.c3 = 'A' AND k.c4::integer = 5 AND btrim(k.c8) = 'D' AND btrim(k.c9::text) = '23' AND btrim(k.c10::text) = '1'`,
  [posibles.map((c) => t(c.sucursal)), posibles.map((c) => t(c.folio)),
    masDias(fechas[0], -(VENTANA_COBRO_DIAS + 30)), masDias(fechas[fechas.length - 1], VENTANA_COBRO_DIAS + 1)]))
    .rows as { sucursal: string; folio: string; dia: string }[];
  const diasDe = new Map<string, Set<string>>();
  for (const d of dias) {
    const k = `${t(d.sucursal)}|${t(d.folio)}`;
    if (!diasDe.has(k)) diasDe.set(k, new Set());
    diasDe.get(k)!.add(d.dia);
  }

  return {
    ...vacio,
    arqueo,
    cobros: posibles.map((c) => ({
      sucursal: t(c.sucursal), folio: t(c.folio), cuenta: etiquetaDe.get(t(c.clave)) ?? '', importe: Number(c.importe), fecha: c.fecha,
      dias_venta: [...(diasDe.get(`${t(c.sucursal)}|${t(c.folio)}`) ?? [])].sort(),
    })),
  };
}
