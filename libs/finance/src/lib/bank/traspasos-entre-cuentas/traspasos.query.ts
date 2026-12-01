import type { Knex } from 'knex';

import { identidadDeCuenta } from './citas';
import {
  DIAS_LIGA_KEPLER, VENTANA_PAREO_DIAS, detectarTraspasos, resumir,
  type CuentaPropia, type Deteccion, type RenglonBanco, type TraspasoKepler,
} from './detector';

/**
 * `[CB.93]` — **La lectura del detector de traspasos**: lo que el detector necesita, de las tablas que ya existen.
 *
 *  · los renglones de la descarga del banco (`finance.bank_statement_lines`) del rango, más un día a cada lado para
 *    que el pareo cruce el borde (la entrada de un SPEI de la tarde cae al día siguiente);
 *  · las cuentas de banco (`finance.bank_accounts`), con su CLABE y su clave de tesorería de Kepler (`kepler_ods.kdb1`,
 *    la misma resolución por etiqueta que `analytics.kepler_bank_movements`) y hasta dónde llega su descarga;
 *  · los `N-A-26` de Kepler, de `analytics.kepler_bank_movements` (la pierna de ORIGEN: trae destino, importe, fecha,
 *    día de captura, sin cancelados ni réplicas);
 *  · `[CB.99]` ANTES de la descarga de cada cuenta, el libro de Tesorería (`finance.bank_movements`, sin lo que la
 *    descarga ya sincronizó: `sync_source <> 'banco'`), con la marca `TE`/`TI` o la categoría de traspaso. Una sola
 *    fuente por cuenta y día: desde el primer día de su descarga, la descarga; antes, el libro (medido: la 1604 tiene
 *    libro hasta el 10-nov y descarga desde el 3-nov — esa semana manda la descarga).
 *
 * ⛔ Sólo lee. Ningún importer, ninguna tabla nueva: todo sale de lo que ya se carga (regla 1).
 */
export interface RangoTraspasos {
  /** `YYYY-MM-DD`, incluido. */
  desde: string;
  /** `YYYY-MM-DD`, incluido. */
  hasta: string;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const masDias = (fecha: string, n: number) => new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Lo que el detector recibe. Aparte de la detección para que la prueba contra prod corra el placebo con el mismo código. */
export interface EntradaDeTraspasos {
  renglones: RenglonBanco[];
  cuentas: CuentaPropia[];
  kepler: TraspasoKepler[];
}

/** Los traspasos del rango, con su estado contra Kepler. Reporta sólo el rango pedido. */
export async function leerTraspasos(trx: Knex | Knex.Transaction, tenantId: string, rango: RangoTraspasos): Promise<Deteccion> {
  const e = await leerEntradaDeTraspasos(trx, tenantId, rango);
  return detectarEnRango(e, rango);
}

/** La detección sobre una entrada ya leída, recortada al rango (el día de más a cada lado sólo sirvió para el pareo). */
export function detectarEnRango(e: EntradaDeTraspasos, rango: RangoTraspasos): Deteccion {
  const d = detectarTraspasos(e.renglones, e.cuentas, e.kepler);
  const dentro = (f: string) => f >= rango.desde && f <= rango.hasta;
  return resumir({
    traspasos: d.traspasos.filter((t) => dentro(t.fecha)),
    sueltas: d.sueltas.filter((s) => dentro(s.fecha)),
    solo_en_kepler: d.solo_en_kepler.filter((k) => dentro(k.fecha)),
  }, d.resumen.renglones_leidos, d.resumen.piernas, d.resumen.genericas_sin_pareja);
}

export async function leerEntradaDeTraspasos(trx: Knex | Knex.Transaction, tenantId: string, rango: RangoTraspasos): Promise<EntradaDeTraspasos> {
  if (!FECHA.test(rango.desde) || !FECHA.test(rango.hasta) || rango.desde > rango.hasta) {
    throw new Error(`Rango inválido: ${rango.desde} a ${rango.hasta}`);
  }
  const desde = masDias(rango.desde, -VENTANA_PAREO_DIAS);
  const hasta = masDias(rango.hasta, VENTANA_PAREO_DIAS);

  const cuentasRaw = (await trx.raw(`
    WITH kb AS (
      SELECT DISTINCT ON (btrim(c1)) btrim(c1) AS clave, btrim(c3) AS clabe
        FROM kepler_ods.kdb1
       WHERE btrim(coalesce(c1, '')) <> '' AND btrim(c5) LIKE '102%' AND upper(btrim(coalesce(c3, ''))) <> 'EFECTIVO'
       ORDER BY btrim(c1), sucursal
    )
    SELECT ba.id::text AS id, ba.account_label AS etiqueta, ba.contpaqi_cuenta_nombre AS nombre, ba.bank AS banco,
           k.clave, k.clabe,
           to_char(d.desde, 'YYYY-MM-DD') AS desde, to_char(d.hasta, 'YYYY-MM-DD') AS hasta,
           (SELECT array_agg(DISTINCT to_char(bm.movement_date, 'YYYY-MM') ORDER BY to_char(bm.movement_date, 'YYYY-MM'))
              FROM finance.bank_movements bm
             WHERE bm.bank_account_id = ba.id AND bm.deleted_at IS NULL AND coalesce(bm.sync_source, '') <> 'banco'
               AND bm.movement_date BETWEEN ?::date AND ?::date
               AND (d.desde IS NULL OR bm.movement_date < d.desde)) AS meses_libro
      FROM finance.bank_accounts ba
      LEFT JOIN LATERAL (
        -- La misma resolución que analytics.kepler_bank_movements: la clave igual a la etiqueta, o la que termina en ella.
        SELECT kb.clave, kb.clabe FROM kb
         WHERE kb.clave = ba.account_label
            OR (length(ba.account_label) >= 3 AND kb.clave LIKE '%' || ba.account_label)
         ORDER BY (kb.clave = ba.account_label) DESC, length(kb.clave) LIMIT 1) k ON true
      LEFT JOIN LATERAL (
        SELECT min(sl.movement_date) AS desde, max(sl.movement_date) AS hasta
          FROM finance.bank_statement_lines sl WHERE sl.bank_account_id = ba.id) d ON true
     WHERE ba.tenant_id = ? AND ba.kind = 'bank' AND ba.active`, [desde, hasta, tenantId])).rows as {
    id: string; etiqueta: string; nombre: string | null; banco: string | null; clave: string | null; clabe: string | null;
    desde: string | null; hasta: string | null; meses_libro: string[] | null;
  }[];
  const cuentas: CuentaPropia[] = cuentasRaw.map((c) => ({
    id: c.id, etiqueta: String(c.etiqueta ?? '').trim(), banco: c.banco ? String(c.banco).trim().toUpperCase() : null,
    nombre_contpaqi: c.nombre ?? null,
    clave_kepler: c.clave ?? null, identidad: identidadDeCuenta(c.id, c.nombre, c.clabe),
    descarga_desde: c.desde, descarga_hasta: c.hasta, meses_libro: c.meses_libro ?? [],
  }));

  const renglones: RenglonBanco[] = ((await trx.raw(`
    SELECT sl.id::text AS id, sl.bank_account_id::text AS cuenta_id, to_char(sl.movement_date, 'YYYY-MM-DD') AS fecha,
           sl.movement_time AS hora, sl.concept AS concepto,
           coalesce(sl.amount_in, 0)::float8 AS entra, coalesce(sl.amount_out, 0)::float8 AS sale,
           sl.reference AS referencia, sl.tracking_key AS rastreo, sl.counterparty_account AS contraparte
      FROM finance.bank_statement_lines sl
      JOIN finance.bank_accounts ba ON ba.id = sl.bank_account_id AND ba.kind = 'bank' AND ba.active
     WHERE sl.tenant_id = ? AND sl.movement_date BETWEEN ?::date AND ?::date`, [tenantId, desde, hasta])).rows as RenglonBanco[])
    .map((r) => ({ ...r, entra: Number(r.entra), sale: Number(r.sale), fuente: 'descarga' as const }));

  // [CB.99] El libro de Tesorería, sólo antes del primer día de la descarga de cada cuenta. Lo que puede ser traspaso:
  // la marca TE/TI, la categoría, o un concepto de transferencia (la pareja que no se marcó también tiene que poder
  // entrar por la 2ª pasada del detector).
  const libro = ((await trx.raw(`
    SELECT bm.id::text AS id, bm.bank_account_id::text AS cuenta_id, to_char(bm.movement_date, 'YYYY-MM-DD') AS fecha,
           NULL::text AS hora, bm.concept AS concepto,
           coalesce(bm.amount_in, 0)::float8 AS entra, coalesce(bm.amount_out, 0)::float8 AS sale,
           NULL::text AS referencia, NULL::text AS rastreo, NULL::text AS contraparte,
           (upper(coalesce(bm.raw_type, '')) IN ('TE', 'TI') OR mc.code = 'traspaso_entre_cuentas') AS marcado_traspaso
      FROM finance.bank_movements bm
      JOIN finance.bank_accounts ba ON ba.id = bm.bank_account_id AND ba.kind = 'bank' AND ba.active
      LEFT JOIN finance.movement_categories mc ON mc.id = bm.category_id
      LEFT JOIN LATERAL (SELECT min(sl.movement_date) AS desde FROM finance.bank_statement_lines sl
                          WHERE sl.bank_account_id = ba.id) d ON true
     WHERE bm.tenant_id = ? AND bm.deleted_at IS NULL AND coalesce(bm.sync_source, '') <> 'banco'
       AND bm.movement_date BETWEEN ?::date AND ?::date
       AND (d.desde IS NULL OR bm.movement_date < d.desde)
       AND (upper(coalesce(bm.raw_type, '')) IN ('TE', 'TI') OR mc.code = 'traspaso_entre_cuentas'
            OR bm.concept ~* '(TRASPAS|TRSAPAS|TRASAPAS|CUENTAS{0,1} PROPIA|RECURSOS|SPEI|ENLACE|TRANSFER|INTERBANCARIO)')`,
  [tenantId, desde, hasta])).rows as RenglonBanco[])
    .map((r) => ({ ...r, entra: Number(r.entra), sale: Number(r.sale), fuente: 'libro' as const, marcado_traspaso: !!r.marcado_traspaso }));
  renglones.push(...libro);

  // Kepler: el rango del pareo más la tolerancia de la liga, para que un documento fechado al borde encuentre su par.
  const kepler = ((await trx.raw(`
    SELECT kbm.sucursal, kbm.folio, to_char(kbm.fecha_valor, 'YYYY-MM-DD') AS fecha,
           to_char(kbm.fecha_captura, 'YYYY-MM-DD') AS capturado,
           kbm.clave_banco AS origen, kbm.contra_clave AS destino, kbm.importe::float8 AS importe
      FROM analytics.kepler_bank_movements kbm
     WHERE kbm.tenant_id = ? AND kbm.doc_tipo = 'N-A-26' AND kbm.pierna = 'origen'
       AND kbm.fecha_valor BETWEEN ?::date AND ?::date`,
  [tenantId, masDias(desde, -DIAS_LIGA_KEPLER), masDias(hasta, DIAS_LIGA_KEPLER)])).rows as TraspasoKepler[])
    .map((k) => ({ ...k, importe: Number(k.importe) }));

  return { renglones, cuentas, kepler };
}

/**
 * `[CB.98]` Los meses del rango que la Suite no ve de cada cuenta: sin libro de Tesorería y fuera de su descarga. Ahí sus
 * traspasos quedan con una sola pierna; subir el estado de cuenta de ese mes los cierra. Medido el 2026-12-01: la 2169 no
 * tiene mayo, la 1604 abril y mayo, la 3660 abril, junio, septiembre y octubre.
 */
export function mesesSinBanco(cuentas: readonly CuentaPropia[], desde: string, hasta: string): { cuenta: string; meses: string[] }[] {
  const meses: string[] = [];
  for (let m = desde.slice(0, 7); m <= hasta.slice(0, 7);) {
    meses.push(m);
    const [a, b] = m.split('-').map(Number);
    m = b === 12 ? `${a + 1}-01` : `${a}-${String(b + 1).padStart(2, '0')}`;
  }
  const out: { cuenta: string; meses: string[] }[] = [];
  for (const c of cuentas) {
    const descarga = (m: string) => !!c.descarga_desde && !!c.descarga_hasta && c.descarga_desde.slice(0, 7) <= m && m <= c.descarga_hasta.slice(0, 7);
    const faltan = meses.filter((m) => !(c.meses_libro ?? []).includes(m) && !descarga(m));
    if (faltan.length) out.push({ cuenta: c.etiqueta, meses: faltan });
  }
  return out.sort((a, b) => (a.cuenta < b.cuenta ? -1 : 1));
}
