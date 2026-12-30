import type { PoolClient } from 'pg';
import { columnasKdc126, revisarEscrituraFacturaNoFiscal, tablaCuentasDe } from '@megadulces/platform-core';

import type { EscrituraTicket } from './kepler-ticket-preventa-sink.adapter';

/**
 * `[MCP.40.2.3]` — **Lo que el ticket de la preventa está a punto de escribir en Kepler, revisado antes del `COMMIT`.**
 * La usa el ensayo en el Kepler REAL (`kepler-ticket-preventa-sink.ensayo.ts`), que corre el escritor completo y termina en
 * ROLLBACK. Sólo LEE: las tablas temporales del escritor y el catálogo de Postgres.
 *
 * Revisa cuatro cosas que el ensayo local (`database/scripts/mcp40-ensayo-local.js`) no puede ver, porque ahí la estructura
 * de `md` se copió del ODS:
 *   1. lo armado es lo planeado (ticket, renglones, kárdex, cartera, el cierre que hará la factura, la factura y su póliza);
 *   2. **nada choca con una llave única del `md` real** (un folio que ya existe, una fila de cartera repetida…), leyendo los
 *      índices únicos que tiene cada tabla de verdad; una tabla sin llave única se DECLARA: el ensayo no podría ver un doble;
 *   3. **Kepler no tiene disparadores ni reglas** en las tablas que se tocan: el escritor suma el saldo a mano, y uno de ellos
 *      lo contaría dos veces; tampoco columnas de identidad que rechacen el `INSERT … SELECT *`;
 *   4. **los permisos que la escritura de verdad pide** y el ensayo no ejerce (termina antes del `INSERT`): se preguntan con
 *      `has_*_privilege`. Lo que sí ejerce (leer, bloquear, avanzar el contador) ya falló antes si faltaba.
 */
export interface RevisionTicket {
  /** Lo que haría fallar la escritura o escribiría algo distinto de lo planeado. Con una sola, NO se enciende. */
  fallas: string[];
  /** Lo que el ensayo no pudo comprobar, dicho (no es verde ni rojo). */
  avisos: string[];
  revisado: Record<string, unknown>;
}

export interface OpcionesRevisionTicket {
  /** El ensayo corrió contra una apertura ya cerrada (fuera del horario de la ruta): la suma a `c49` no tocaría su fila. */
  aperturaCerrada?: boolean;
}

const q = (id: string): string => `"${id.replace(/"/g, '""')}"`;
const cent = (n: unknown): number => Math.round(Number(n ?? 0) * 100);
const TEMPORAL = /^_[a-z0-9]{1,8}$/;
const TABLA_MD = /^[a-z0-9_]{1,40}$/;

/** Los índices únicos de `md.<tabla>`, con sus columnas llave (sin las `INCLUDE`). */
async function llavesUnicas(c: PoolClient, tabla: string): Promise<{ indice: string; cols: string[]; expresion: boolean; parcial: boolean }[]> {
  const r = await c.query(
    `SELECT i.indexrelid::regclass::text AS indice, i.indpred IS NOT NULL AS parcial, bool_or(k.attnum = 0) AS expresion,
            array_agg(a.attname::text ORDER BY k.ord) FILTER (WHERE a.attname IS NOT NULL) AS cols
       FROM pg_index i
       CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
       LEFT JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
      WHERE i.indrelid = to_regclass($1) AND i.indisunique AND k.ord <= i.indnkeyatts
      GROUP BY i.indexrelid, i.indpred`, [`md.${tabla}`]);
  return (r.rows as { indice: string; cols: string[] | null; expresion: boolean; parcial: boolean }[])
    .map((x) => ({ ...x, cols: x.cols ?? [] }));
}

/** ¿Alguna fila de las temporales choca con `md.<tabla>`, o entre ellas, en alguna llave única? */
async function choques(c: PoolClient, tabla: string, temporales: string[], fallas: string[], avisos: string[]): Promise<number> {
  if (!TABLA_MD.test(tabla) || temporales.some((t) => !TEMPORAL.test(t))) throw new Error(`Destino inválido: ${tabla} ← ${temporales.join(', ')}`);
  const llaves = await llavesUnicas(c, tabla);
  if (!llaves.length) {
    avisos.push(`md.${tabla} no tiene llave única: el ensayo no puede ver si la fila nueva duplica una que ya está`);
    return 0;
  }
  let revisadas = 0;
  for (const ll of llaves) {
    if (ll.expresion || ll.parcial || !ll.cols.length) {
      avisos.push(`md.${tabla}: el índice único ${ll.indice} ${ll.expresion ? 'usa una expresión' : 'es parcial'}; no se revisó`);
      continue;
    }
    const igual = ll.cols.map((k) => `m.${q(k)} = t.${q(k)}`).join(' AND ');
    for (const t of temporales) {
      const n = (await c.query(`SELECT count(*)::int n FROM ${t} t WHERE EXISTS (SELECT 1 FROM md.${q(tabla)} m WHERE ${igual})`)).rows[0].n;
      if (n) fallas.push(`${n} fila(s) de ${t} ya existen en md.${tabla} según ${ll.indice} (${ll.cols.join(', ')}): el INSERT rebotaría`);
    }
    if (temporales.length > 1) {
      const cols = ll.cols.map(q).join(', ');
      const n = (await c.query(
        `SELECT count(*)::int n FROM (SELECT ${cols} FROM (${temporales.map((t) => `SELECT ${cols} FROM ${t}`).join(' UNION ALL ')}) u
          GROUP BY ${cols} HAVING count(*) > 1) d`)).rows[0].n;
      if (n) fallas.push(`${temporales.join(' y ')} se repiten entre sí en ${ll.indice}: el INSERT rebotaría`);
    }
    revisadas++;
  }
  return revisadas;
}

export async function revisarEscrituraTicket(c: PoolClient, w: EscrituraTicket, o: OpcionesRevisionTicket = {}): Promise<RevisionTicket> {
  const fallas: string[] = [];
  const avisos: string[] = [];
  const { plan } = w;
  const total = plan.totales.total;
  const marca = String(plan.cabecera['c24'] ?? '').trim();

  // ── 1. Lo armado es lo planeado ────────────────────────────────────────────────────────
  const th = (await c.query(
    `SELECT btrim(c1) suc, btrim(c4::text) tipo, btrim(c5::text) caja, btrim(c6) folio, btrim(coalesce(c24, '')) marca,
            btrim(c43) estado, c42::text saldo, c16::text total, btrim(c67) usuario, btrim(c80::text) apertura FROM _th`)).rows;
  if (th.length !== 1) fallas.push(`el ticket (_th) trae ${th.length} filas`);
  const t0 = th[0] as Record<string, string> | undefined;
  if (t0) {
    if (t0.suc !== w.sucursal || Number(t0.tipo) !== 10 || Number(t0.caja) !== w.caja || t0.folio !== w.folio) {
      fallas.push(`la llave del ticket es ${t0.suc}-U-D-${t0.tipo}-${t0.caja}-${t0.folio}, no ${w.sucursal}-U-D-10-${w.caja}-${w.folio}`);
    }
    if (t0.marca !== marca || !/^PD-/.test(t0.marca)) fallas.push(`la marca del ticket (c24) es «${t0.marca}», no «${marca}»`);
    if (t0.estado !== 'N') fallas.push(`el ticket nace en estado ${t0.estado}, no N`);
    if (cent(t0.saldo) !== cent(total) || cent(t0.total) !== cent(total)) fallas.push(`el ticket dice saldo ${t0.saldo} y total ${t0.total}; el plan, ${total}`);
    if (t0.usuario !== 'SUITE') fallas.push(`capturista ${t0.usuario}, no SUITE`);
    if (Number(t0.apertura) !== w.apertura) fallas.push(`la apertura del ticket (c80) es ${t0.apertura}, no ${w.apertura}`);
  }
  const tl = (await c.query(
    `SELECT btrim(c7::text) renglon, btrim(c6) folio, btrim(c4::text) tipo, btrim(c5::text) caja, c24::text pend, c9::text cant, c13::text importe FROM _tl`,
  )).rows as Record<string, string>[];
  if (tl.length !== plan.renglones.length) fallas.push(`renglones (_tl): ${tl.length}, se planearon ${plan.renglones.length}`);
  for (const r of tl) {
    if (r.folio !== w.folio || Number(r.tipo) !== 10 || Number(r.caja) !== w.caja || Number(r.pend) !== Number(r.cant)) {
      fallas.push(`un renglón del ticket no es el planeado: ${JSON.stringify(r)}`);
    }
  }
  if (tl.length && cent(tl.reduce((s, r) => s + Number(r.importe), 0)) !== cent(total)) fallas.push(`los renglones suman ${tl.reduce((s, r) => s + Number(r.importe), 0)}, el ticket ${total}`);
  const tk = (await c.query(`SELECT btrim(c8) folio, btrim(c6::text) tipo, btrim(c7::text) caja FROM _tk`)).rows as Record<string, string>[];
  if (tk.length !== plan.kardex.length) fallas.push(`kárdex (_tk): ${tk.length}, se planearon ${plan.kardex.length}`);
  if (tk.some((k) => k.folio !== w.folio || Number(k.tipo) !== 10 || Number(k.caja) !== w.caja)) fallas.push(`un renglón del kárdex no apunta al ticket ${w.caja}-${w.folio}`);
  const tu = (await c.query(`SELECT btrim(c6) folio, c11::text total FROM _tu`)).rows as Record<string, string>[];
  if (tu.length !== 1 || tu[0].folio !== w.folio || cent(tu[0].total) !== cent(total)) fallas.push(`la cartera (_tu) no es la del ticket: ${JSON.stringify(tu)}`);

  // El cierre que hará la factura sobre el ticket recién insertado: si no coincide, su UPDATE tocaría 0 filas.
  const ci = w.factura.plan.cierreTicket;
  if (t0 && (t0.estado !== ci.esperado.c43 || cent(t0.saldo) !== cent(ci.esperado.c42))) {
    fallas.push(`la factura espera cerrar el ticket en ${ci.esperado.c43}/${ci.esperado.c42} y el ticket nace en ${t0.estado}/${t0.saldo}`);
  }
  for (const r of ci.renglones) {
    const x = tl.find((y) => Number(y.renglon) === r.renglon);
    if (!x || Number(x.pend) !== Number(r.esperado_c24)) fallas.push(`la factura espera el renglón ${r.renglon} con ${r.esperado_c24} pendiente; el ticket trae ${x?.pend ?? 'nada'}`);
  }

  // La factura y su póliza (la revisión de CSU, compartida).
  for (const f of await revisarEscrituraFacturaNoFiscal(c, {
    sucursal: w.sucursal, caja: w.caja, ticket: w.folio, folio: w.factura.folio, poliza: w.factura.poliza, plan: w.factura.plan,
  })) fallas.push(`factura: ${f}`);
  const h = (await c.query(`SELECT c16::text total FROM _h`)).rows as { total: string }[];
  if (h.length === 1 && cent(h[0].total) !== cent(total)) fallas.push(`la factura es de ${h[0].total} y el ticket de ${total}`);

  // ── 2. Nada choca con una llave única del md real ──────────────────────────────────────
  const destinos: [string, string[]][] = [
    ['kdm1', ['_th', '_h']], ['kdm2', ['_tl', '_l']], ['kdij', ['_tk']], ['kdue', ['_tu']], [w.factura.plan.tablaPoliza, ['_p']],
  ];
  const llavesRevisadas: Record<string, number> = {};
  for (const [tabla, temps] of destinos) llavesRevisadas[tabla] = await choques(c, tabla, temps, fallas, avisos);

  // ── 3. Sin disparadores, reglas ni identidad en lo que se toca ─────────────────────────
  const tablaCuentas = tablaCuentasDe(w.factura.plan.tablaPoliza);
  const tocadas = [...destinos.map(([t]) => t), 'kdil', 'kdik', 'kdpv_folio_caja', 'sqliov', tablaCuentas];
  const disp = (await c.query(
    `SELECT cl.relname tabla, t.tgname nombre FROM pg_trigger t JOIN pg_class cl ON cl.oid = t.tgrelid JOIN pg_namespace n ON n.oid = cl.relnamespace
      WHERE n.nspname = 'md' AND cl.relname = ANY($1::text[]) AND NOT t.tgisinternal
     UNION ALL
     SELECT tablename, rulename FROM pg_rules WHERE schemaname = 'md' AND tablename = ANY($1::text[])`, [tocadas])).rows as { tabla: string; nombre: string }[];
  for (const d of disp) fallas.push(`md.${d.tabla} tiene el disparador o regla «${d.nombre}»: el escritor suma saldos a mano y lo contaría dos veces`);
  const ident = (await c.query(
    `SELECT table_name tabla, column_name col, is_identity = 'YES' AND identity_generation = 'ALWAYS' AS siempre
       FROM information_schema.columns
      WHERE table_schema = 'md' AND table_name = ANY($1::text[]) AND (is_identity = 'YES' OR column_default LIKE 'nextval(%')`,
    [destinos.map(([t]) => t)])).rows as { tabla: string; col: string; siempre: boolean }[];
  for (const x of ident) {
    if (x.siempre) fallas.push(`md.${x.tabla}.${x.col} es GENERATED ALWAYS: el INSERT … SELECT * del clon rebotaría`);
    else avisos.push(`md.${x.tabla}.${x.col} toma su valor de una secuencia y el clon copia el de la plantilla`);
  }

  // ── 4. Los saldos, la apertura y los permisos ──────────────────────────────────────────
  for (const s of plan.saldos) {
    const n = (await c.query(
      `SELECT (SELECT count(*) FROM md.kdil WHERE c1 = $1 AND btrim(c3) = $2)::int l, (SELECT count(*) FROM md.kdik WHERE c1 = $1 AND btrim(c2) = $2)::int k`,
      [w.sucursal, s.sku])).rows[0];
    if (n.l !== 1 || n.k !== 1) fallas.push(`el saldo de ${s.sku}: kdil ${n.l} y kdik ${n.k} filas; el UPDATE espera 1 y 1`);
  }
  const ap = (await c.query(
    `SELECT count(*)::int n FROM md.kdpv_folio_caja WHERE btrim(c1) = $1 AND btrim(c2::text) = $2 AND c3::int = $3 AND c4::numeric = 1`,
    [w.sucursal, String(w.caja), w.apertura])).rows[0].n;
  if (ap !== 1) {
    const txt = `la apertura ${w.apertura} de la caja ${w.caja} no está abierta: la suma a c49 tocaría ${ap} filas`;
    if (o.aperturaCerrada) avisos.push(`${txt} (se ensayó a propósito contra una apertura cerrada: «caja abierta hoy» NO se ejerció)`);
    else fallas.push(txt);
  }

  const k = columnasKdc126(Number(String(w.factura.plan.poliza.fecha).slice(5, 7)));
  const poliza = `md.${w.factura.plan.tablaPoliza}`;
  const pide: [string, string, string | null][] = [
    ['md.kdm1', 'INSERT', null], ['md.kdm2', 'INSERT', null], ['md.kdij', 'INSERT', null], ['md.kdue', 'INSERT', null], [poliza, 'INSERT', null],
    ['md.kdm1', 'UPDATE', 'c42'], ['md.kdm1', 'UPDATE', 'c43'], ['md.kdm2', 'UPDATE', 'c24'],
    ['md.kdil', 'UPDATE', 'c9'], ['md.kdil', 'UPDATE', 'c7'], ['md.kdik', 'UPDATE', 'c6'], ['md.kdik', 'UPDATE', 'c9'],
    ['md.kdpv_folio_caja', 'UPDATE', 'c49'], ['md.sqliov', 'UPDATE', 'c4'],
    [`md.${tablaCuentas}`, 'SELECT', null], ...[...k.cargo, ...k.abono].map((col): [string, string, string] => [`md.${tablaCuentas}`, 'UPDATE', col]),
  ];
  const permisos: Record<string, boolean> = {};
  for (const [tabla, priv, col] of pide) {
    const ok = col
      ? (await c.query('SELECT has_column_privilege($1, $2, $3) ok', [tabla, col, priv])).rows[0].ok
      : (await c.query('SELECT has_table_privilege($1, $2) ok', [tabla, priv])).rows[0].ok;
    const nombre = `${priv} ${tabla}${col ? `(${col})` : ''}`;
    permisos[nombre] = ok;
    if (!ok) fallas.push(`sin permiso: ${nombre}`);
  }

  return {
    fallas,
    avisos,
    revisado: {
      ticket: `${w.sucursal}UD10${String(w.caja).padStart(2, '0')}-${w.folio}`, marca, apertura: w.apertura, total,
      renglones: tl.length, kardex: tk.length, cartera: tu.length,
      factura: `UD1201-${w.factura.folio}`, poliza: `${w.factura.plan.tablaPoliza} ${w.factura.poliza}`,
      llaves_unicas_revisadas: llavesRevisadas, permisos,
    },
  };
}
