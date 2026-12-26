import type { Knex } from 'knex';
import { MAX_POR_BUSQUEDA, type ColaDeDeposito } from '@megadulces/contracts';

import { versionVigente } from '../../budget/income-forecast.sql';
import { sqlCuentaDormida } from '../../payment-calendar/pago-por-el-banco.sql';
import { leerCodigosDeCliente, rfcQueIdentifica, type ClienteDeSucursal } from '../cobros-clientes/propuesta-cobro';
import { acreedoresDeLasCuentas, terminalesDeLaVentana } from '../comisiones-kepler/comisiones-kepler.query';
import { depositoDeTarjeta } from '../comisiones-kepler/comisiones-kepler.armador';
import { calendarioBancarioDe } from '../depositos-terminal/depositos-terminal.query';
import { diaDeDeposito } from '../depositos-terminal/detector';
import { roturasDeLaDescarga, type ArchivoParaCuadre, type RoturaDelCuadre, type SaldoDelBanco } from '../estado-de-cuenta/cuadre-de-la-descarga';
import { referenciaDelDepositante } from '../estado-de-cuenta/referencia-del-depositante';
import { colasPorCuenta, type ContextoDeLectura, type ReglaDeCola } from './identificacion';

/**
 * `[CSU.51]` R1 — **Lo que se lee para saber de quién es cada depósito.** Sólo lee: la descarga del banco, el documento de
 * Kepler con el que ya casó (`bank_recon_matches`) y su corte o su cliente, lo que dijo una persona, y los catálogos.
 * Todo de su tabla o vista principal (ley 1). Qué significa lo decide `identificacion.ts`.
 */
type Db = Knex | Knex.Transaction;

const t = (v: unknown): string => String(v ?? '').trim();
const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Días antes del rango que se leen para saber si la terminal depositó el día hábil anterior (`diasConDeposito`). */
const DIAS_DE_RESPALDO = 7;
/** De cuántos días sale la regla «a quién le toca esta cuenta», y cuánto vale antes de volver a medirla. */
export const DIAS_DE_HISTORIA = 60;
const VIDA_DE_LA_HISTORIA_MS = 60 * 60 * 1000;

export interface RenglonDelBanco {
  id: string;
  line_key: string;
  banco: string;
  cuenta: string;
  fecha: string;
  importe: number;
  concepto: string;
  referencia: string | null;
  contraparte: string | null;
  rfc: string | null;
  /** Su renglón del libro (`finance.bank_movements`). `null` si la cuenta todavía no usa la descarga. */
  movimiento: string | null;
}

/** El documento de Kepler con el que casó el depósito. */
export interface DocumentoDeKepler {
  documento: string;
  folio: string;
  sucursal: string;
  importe: number;
  /** `U-A-5`: los días de venta de los cortes que pagó, con lo aplicado a cada uno. */
  dias: { dia_venta: string; importe: number }[];
  /** `U-A-7`: de qué cliente es el cobro. */
  cliente: string | null;
}

/** Un renglón de `finance.bank_deposit_identifications` (una parte de una respuesta, o un turno). */
export interface RespuestaGuardada {
  statement_line_id: string;
  act_id: string;
  part_no: number;
  kind: 'tienda' | 'cliente' | 'no_es_venta' | 'turno';
  branch: string | null;
  sale_date: string | null;
  customer_code: string | null;
  category_code: string | null;
  queue: ColaDeDeposito | null;
  amount: number | null;
  note: string | null;
  created_by: string | null;
  created_by_name: string;
  created_at: string;
}

/** Hasta dónde llega el estado de cuenta subido de una cuenta. */
export interface CoberturaDeCuenta {
  /** `finance.bank_accounts.id`. Siempre viene de la base; las pruebas que no lo necesitan lo omiten. */
  id?: string;
  banco: string;
  cuenta: string;
  /** El último día que cubre lo subido, de cualquier fecha. `null` = nunca se ha subido. */
  hasta: string | null;
  /** El último día DEL RANGO que está cubierto. `null` = de esos días no hay archivo. */
  en_rango: string | null;
}

/** `[CSU.51]` R1.1 — Días del rango en que el saldo de una cuenta no sigue de un archivo al otro: le faltan movimientos. */
export interface HuecoDeCuenta {
  banco: string;
  cuenta: string;
  desde: string;
  hasta: string;
}

export interface HechosDelRango {
  desde: string;
  hasta: string;
  hoy: string;
  cobertura: CoberturaDeCuenta[];
  renglones: RenglonDelBanco[];
  /** Por `bank_movements.id`. Un depósito con dos documentos los trae los dos. */
  kepler: Map<string, DocumentoDeKepler[]>;
  /** Por `bank_statement_lines.id`, sólo lo vigente. */
  respuestas: Map<string, RespuestaGuardada[]>;
  contexto: ContextoDeLectura;
  /** `sucursal|clave` → nombre, de las cuentas de cliente que salen en estos depósitos. */
  nombres: Map<string, string | null>;
}

const CAMPOS_DE_RESPUESTA = `statement_line_id::text AS statement_line_id, act_id::text AS act_id, part_no, kind, branch, to_char(sale_date, 'YYYY-MM-DD') AS sale_date,
  customer_code, category_code, queue, amount::float8 AS amount, note, created_by::text AS created_by, created_by_name, created_at`;

const deFila = (r: RespuestaGuardada & { created_at: string | Date }): RespuestaGuardada =>
  ({ ...r, part_no: Number(r.part_no), amount: r.amount === null ? null : Number(r.amount), created_at: new Date(r.created_at).toISOString() });

/** Lo que una persona dijo de esos depósitos y sigue vigente. */
export async function leerVigentes(db: Db, tenantId: string, ids: readonly string[]): Promise<Map<string, RespuestaGuardada[]>> {
  const por = new Map<string, RespuestaGuardada[]>();
  if (!ids.length) return por;
  const { rows } = await db.raw(`
    SELECT ${CAMPOS_DE_RESPUESTA} FROM finance.bank_deposit_identifications
     WHERE tenant_id = ? AND statement_line_id = ANY(?::uuid[]) AND voided_at IS NULL ORDER BY statement_line_id, part_no`, [tenantId, [...ids]]);
  for (const r of rows as RespuestaGuardada[]) {
    const g = por.get(r.statement_line_id) ?? [];
    g.push(deFila(r));
    por.set(r.statement_line_id, g);
  }
  return por;
}

/**
 * Los últimos clics de una persona que se pueden deshacer, completos (todos sus depósitos, aunque sean de otro rango): lo que
 * contestó y lo que pasó. Un pase que alguien ya contestó no está aquí: deshacerlo no cambiaría nada.
 */
export async function leerUltimosClics(db: Db, tenantId: string, persona: string, cuantos: number): Promise<RespuestaGuardada[]> {
  const { rows } = await db.raw(`
    WITH vivas AS (
      SELECT i.* FROM finance.bank_deposit_identifications i
       WHERE i.tenant_id = ? AND i.created_by = ?::uuid AND i.voided_at IS NULL AND i.created_at > now() - interval '2 days'
         AND (i.kind <> 'turno' OR NOT EXISTS (
           SELECT 1 FROM finance.bank_deposit_identifications r
            WHERE r.tenant_id = i.tenant_id AND r.statement_line_id = i.statement_line_id AND r.voided_at IS NULL AND r.kind <> 'turno'))),
    clics AS (SELECT act_id AS clic, max(created_at) AS en FROM vivas GROUP BY act_id ORDER BY max(created_at) DESC LIMIT ?)
    SELECT ${CAMPOS_DE_RESPUESTA} FROM vivas JOIN clics ON clic = act_id ORDER BY en DESC, statement_line_id, part_no`,
  [tenantId, persona, cuantos]);
  return (rows as RespuestaGuardada[]).map(deFila);
}

/**
 * Hasta qué día llega el estado de cuenta de cada cuenta de banco activa: el fin del periodo de sus archivos, no su último
 * depósito (un día sin depósitos también está cubierto). Sin las dormidas (`[PGP.202]`), que nadie sube ni usa.
 */
export async function leerCobertura(db: Db, tenantId: string, desde: string, hasta: string): Promise<CoberturaDeCuenta[]> {
  return (await db.raw(`
    SELECT ba.id::text AS id, btrim(coalesce(ba.bank, '')) AS banco, btrim(ba.account_label) AS cuenta, to_char(max(f.date_to), 'YYYY-MM-DD') AS hasta,
           to_char(max(least(f.date_to, ?::date)) FILTER (WHERE f.date_from <= ?::date AND f.date_to >= ?::date), 'YYYY-MM-DD') AS en_rango
      FROM finance.bank_accounts ba
      LEFT JOIN finance.bank_statement_files f ON f.bank_account_id = ba.id AND f.tenant_id = ba.tenant_id
     WHERE ba.tenant_id = ? AND ba.kind = 'bank' AND ba.active
     GROUP BY ba.id HAVING NOT ${sqlCuentaDormida('ba')} ORDER BY 2, 3`, [hasta, hasta, desde, tenantId])).rows;
}

/**
 * `[CSU.51]` R1.1 — **Los días en medio que no se subieron.** «No te falta ninguno» sólo se puede decir si el estado de
 * cuenta va de punta a punta: con el 7 y el 9 subidos y el 8 no, los depósitos del 8 no están en la lista y nadie lo sabía
 * (Banamex, medido el 2026-12-17). Se juzga con el cuadre de Bancos (`roturasDeLaDescarga`, `[CB.73]`): un día sin archivo
 * en el que el saldo no se movió no es hueco; uno en el que sí se movió, sí.
 *
 * Lee los archivos que tocan el rango y, de cada cuenta, el último que terminó antes (de ahí sale el saldo con que debe
 * abrir el siguiente) y el primero que empieza después (sin él, un hueco al final del rango no se ve), y de los renglones
 * sólo los saldos que coinciden con el que abre un archivo encimado, en su semana: es lo único que el cuadre les pregunta.
 */
export async function leerHuecos(db: Db, tenantId: string, cuentas: readonly CoberturaDeCuenta[], desde: string, hasta: string): Promise<HuecoDeCuenta[]> {
  const deId = new Map(cuentas.flatMap((c) => (c.id && c.hasta ? [[c.id, c] as const] : [])));
  if (!deId.size) return [];
  const archivos = (await db.raw(`
    SELECT f.bank_account_id::text AS id, to_char(f.date_from, 'YYYY-MM-DD') AS desde, to_char(f.date_to, 'YYYY-MM-DD') AS hasta,
           f.opening_balance AS abre, f.closing_balance AS cierra, to_char(f.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS subido
      FROM finance.bank_statement_files f
     WHERE f.tenant_id = ? AND f.bank_account_id = ANY(?::uuid[])
       AND f.date_from <= coalesce((SELECT min(g.date_from) FROM finance.bank_statement_files g
                                     WHERE g.tenant_id = f.tenant_id AND g.bank_account_id = f.bank_account_id AND g.date_from > ?::date), ?::date)
       AND f.date_to >= coalesce((SELECT max(g.date_to) FROM finance.bank_statement_files g
                                   WHERE g.tenant_id = f.tenant_id AND g.bank_account_id = f.bank_account_id AND g.date_to < ?::date), ?::date)`,
  [tenantId, [...deId.keys()], hasta, hasta, desde, desde])).rows as (ArchivoParaCuadre & { id: string })[];
  if (!archivos.length) return [];
  const saldos = (await db.raw(`
    WITH a(id, desde, abre) AS (SELECT * FROM unnest(?::uuid[], ?::date[], ?::numeric[]))
    SELECT DISTINCT a.id::text AS id, to_char(l.movement_date, 'YYYY-MM-DD') AS fecha, l.running_balance AS saldo
      FROM a JOIN finance.bank_statement_lines l
        ON l.tenant_id = ? AND l.bank_account_id = a.id AND l.movement_date BETWEEN a.desde - 7 AND a.desde AND l.running_balance = a.abre`,
  [archivos.map((a) => a.id), archivos.map((a) => a.desde), archivos.map((a) => String(a.abre)), tenantId])).rows as (SaldoDelBanco & { id: string })[];
  const huecos: HuecoDeCuenta[] = [];
  for (const [id, c] of deId) {
    const roturas = roturasDeLaDescarga(archivos.filter((a) => a.id === id), saldos.filter((s) => s.id === id));
    for (const d of diasSinMovimientos(roturas, desde, hasta)) huecos.push({ banco: c.banco, cuenta: c.cuenta, ...d });
  }
  return huecos;
}

/**
 * De cada rotura, los días en que faltan movimientos, si caen en el rango: los de en medio de los dos archivos; si no hay
 * días en medio (un archivo encimado que abre en un saldo que la cuenta no tuvo), el día en que abre.
 */
export function diasSinMovimientos(roturas: readonly RoturaDelCuadre[], desde: string, hasta: string): { desde: string; hasta: string }[] {
  return roturas.flatMap((r) => {
    const de = masDias(r.despues_de, 1), a = r.antes_de > de ? masDias(r.antes_de, -1) : de;
    return de <= hasta && a >= desde ? [{ desde: de, hasta: a }] : [];
  });
}

/** Las sucursales que existen: las que tienen arqueo de caja en los últimos 90 días (del dato, no de una lista escrita). */
export async function leerSucursales(db: Db, hoy: string): Promise<string[]> {
  return ((await db.raw(`
    SELECT DISTINCT btrim(sucursal) AS s FROM kepler_ods.kdpv_folio_caja
     WHERE btrim(c1) = btrim(sucursal) AND c5::date BETWEEN ?::date AND ?::date ORDER BY 1`, [masDias(hoy, -90), hoy])).rows as { s: string }[])
    .map((r) => t(r.s)).filter(Boolean);
}

const NOMBRE_DE_CLIENTE = `nullif(btrim(regexp_replace(coalesce(c3, ''), '\\s+', ' ', 'g')), '')`;

/** Las cuentas de cliente con alguna de esas claves o RFC. Una clave existe en varias sucursales y no siempre es la misma persona. */
export async function leerClientes(db: Db, claves: readonly string[], rfcs: readonly string[] = []): Promise<(ClienteDeSucursal & { nombre: string | null })[]> {
  if (!claves.length && !rfcs.length) return [];
  return (await db.raw(`
    SELECT DISTINCT ON (sucursal, btrim(c2), nullif(btrim(c10), '')) btrim(sucursal) AS sucursal, btrim(c2) AS codigo, nullif(btrim(c10), '') AS rfc, ${NOMBRE_DE_CLIENTE} AS nombre
      FROM kepler_ods.kdud
     WHERE btrim(c2) <> '' AND (upper(btrim(c2)) = ANY(?::text[]) OR upper(regexp_replace(coalesce(c10, ''), '[^A-Za-z0-9&Ññ]', '', 'g')) = ANY(?::text[]))
     ORDER BY sucursal, btrim(c2), nullif(btrim(c10), ''), (nullif(btrim(c3), '') IS NULL)`, [[...claves].map((c) => c.toUpperCase()), [...rfcs]])).rows;
}

/** `sucursal|clave` → nombre. Una cuenta con dos fichas toma la que sí lo trae. */
export function nombresDe(clientes: readonly (ClienteDeSucursal & { nombre: string | null })[]): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const c of clientes) if (!m.get(`${c.sucursal}|${c.codigo}`)) m.set(`${c.sucursal}|${c.codigo}`, c.nombre);
  return m;
}

/** Buscar a un cliente por su clave o por su nombre, sin acentos. Las cuentas dadas de baja dicen «NO USAR» en el nombre. */
export async function buscarClientes(db: Db, q: string, tope = MAX_POR_BUSQUEDA): Promise<{ sucursal: string; cliente: string; nombre: string | null }[]> {
  const sinAcentos = (x: string) => `translate(upper(${x}), 'ÁÉÍÓÚÜ', 'AEIOUU')`;
  const palabras = q.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!palabras.length) return [];
  const literal = palabras.map((p) => `%${p.replace(/[\\%_]/g, '\\$&')}%`);
  return (await db.raw(`
    SELECT sucursal, cliente, nombre FROM (
      SELECT DISTINCT ON (sucursal, btrim(c2)) btrim(sucursal) AS sucursal, btrim(c2) AS cliente, ${NOMBRE_DE_CLIENTE} AS nombre
        FROM kepler_ods.kdud
       WHERE btrim(c2) <> '' AND upper(coalesce(c3, '')) NOT LIKE '%NO USAR%'
         AND ${literal.map(() => `${sinAcentos(`btrim(c2) || ' ' || coalesce(c3, '')`)} LIKE ?`).join(' AND ')}
       ORDER BY sucursal, btrim(c2), (nullif(btrim(c3), '') IS NULL)) x
     ORDER BY (upper(cliente) = ?) DESC, (upper(cliente) LIKE ?) DESC, nombre NULLS LAST, sucursal LIMIT ?`,
  [...literal, palabras[0], `${palabras[0].replace(/[\\%_]/g, '\\$&')}%`, tope])).rows;
}

export interface CorteDeCaja { suc: string; corte: string; caja: string; fecha: string }
export interface ArqueoDeCaja { suc: string; caja: string; dia: string }

async function leerCortes(db: Db, desde: string, hasta: string): Promise<CorteDeCaja[]> {
  return (await db.raw(`
    SELECT btrim(sucursal) AS suc, btrim(c6) AS corte, btrim(c11) AS caja, to_char(c9::date, 'YYYY-MM-DD') AS fecha FROM kepler_ods.kdm1
     WHERE c2 = 'U' AND c3 = 'D' AND c4::integer = 23 AND c5::integer = 1 AND btrim(c1) = btrim(sucursal) AND c9::date BETWEEN ?::date AND ?::date`,
  [masDias(desde, -35), masDias(hasta, 10)])).rows;
}

async function leerArqueos(db: Db, desde: string, hasta: string): Promise<ArqueoDeCaja[]> {
  return (await db.raw(`
    SELECT btrim(sucursal) AS suc, 'Caja ' || btrim(c2::text) || '-' || btrim(c3::text) AS caja, to_char(c5::date, 'YYYY-MM-DD') AS dia
      FROM kepler_ods.kdpv_folio_caja WHERE btrim(c1) = btrim(sucursal) AND c5::date BETWEEN ?::date AND ?::date`,
  [masDias(desde, -40), masDias(hasta, 12)])).rows;
}

/**
 * `sucursal|corte` → el día de la venta: el de la caja de ese corte (de tres días antes a uno después de su fecha) y, si el
 * arqueo no la tiene, la fecha del corte. ⛔ Se cruza aquí y no en la base: ahí el planeador cree que cada lista trae un renglón,
 * compara todas contra todas y tarda 2.4 s con un mes y 7.8 s con dos (medido en producción el 2026-12-16; así, 0.14 s).
 */
export function diaDeCadaCorte(cortes: readonly CorteDeCaja[], arqueos: readonly ArqueoDeCaja[]): Map<string, string> {
  const porCaja = new Map<string, string[]>();
  for (const a of arqueos) porCaja.set(`${a.suc}|${a.caja}`, [...(porCaja.get(`${a.suc}|${a.caja}`) ?? []), a.dia]);
  return new Map(cortes.map((c) => {
    const min = masDias(c.fecha, -3), max = masDias(c.fecha, 1);
    const suyos = (porCaja.get(`${c.suc}|${c.caja}`) ?? []).filter((d) => d >= min && d <= max).sort();
    return [`${c.suc}|${c.corte}`, suyos[0] ?? c.fecha];
  }));
}

export interface AplicadoAlCorte { suc: string; folio: string; corte: string; importe: number }
/** `sucursal|folio` del cobro → los días de venta que pagó, del más viejo al más nuevo. */
export type DiasPorCobro = Map<string, { dia_venta: string; importe: number }[]>;

/** Lo que cada cobro pagó de cada día: dos cortes del mismo día son uno solo. Un corte que no se encontró no inventa su día. */
export function diasDeVenta(aplicado: readonly AplicadoAlCorte[], diaDe: ReadonlyMap<string, string>): DiasPorCobro {
  const por: DiasPorCobro = new Map();
  for (const a of aplicado) {
    const dia = diaDe.get(`${a.suc}|${a.corte}`);
    if (!dia) continue;
    const k = `${a.suc}|${a.folio}`, del = por.get(k) ?? [], mismo = del.find((x) => x.dia_venta === dia);
    if (mismo) mismo.importe = Math.round((mismo.importe + Number(a.importe)) * 100) / 100;
    else del.push({ dia_venta: dia, importe: Number(a.importe) });
    por.set(k, del.sort((x, y) => x.dia_venta.localeCompare(y.dia_venta)));
  }
  return por;
}

/** El documento de Kepler de cada depósito ya casado, con los días de venta de sus cortes o con su cliente. */
async function leerKepler(db: Db, tenantId: string, movimientos: readonly string[], desde: string, hasta: string): Promise<Map<string, DocumentoDeKepler[]>> {
  const por = new Map<string, DocumentoDeKepler[]>();
  if (!movimientos.length) return por;
  const casados = (await db.raw(`
    SELECT bank_movement_id::text AS movimiento, btrim(coalesce(kepler_sucursal, '')) AS sucursal, btrim(coalesce(kepler_doc_tipo, '')) AS documento,
           btrim(coalesce(kepler_doc_folio, '')) AS folio, coalesce(kepler_amount, 0)::float8 AS importe
      FROM finance.bank_recon_matches WHERE tenant_id = ? AND bank_movement_id = ANY(?::uuid[]) ORDER BY 1, 5 DESC, 4`, [tenantId, [...movimientos]]))
    .rows as { movimiento: string; sucursal: string; documento: string; folio: string; importe: number }[];
  const llaves = (doc: string) => {
    const v = [...new Set(casados.filter((c) => c.documento === doc && c.sucursal && c.folio).map((c) => `${c.sucursal}|${c.folio}`))].map((k) => k.split('|'));
    return [v.map((x) => x[0]), v.map((x) => x[1])];
  };

  // U-A-5: el corte que pagó, y de qué día es la caja de ese corte.
  let dias: DiasPorCobro = new Map();
  const tiendas = llaves('U-A-5');
  if (tiendas[0].length) {
    const aplicado = (await db.raw(`
      SELECT d.suc, d.folio, btrim(k.c11::text) AS corte, sum(k.c13::numeric)::float8 AS importe
        FROM unnest(?::text[], ?::text[]) AS d(suc, folio)
        JOIN analytics.kepler_kdm5_vigente k ON k.sucursal = d.suc AND k.c2 = 'U' AND btrim(k.c1) = d.suc AND btrim(k.c3) = 'A'
             AND btrim((k.c4)::text) = '5' AND btrim((k.c5)::text) = '1' AND btrim(k.c6) = d.folio
       WHERE (btrim(k.c8) || '-' || btrim(k.c9::text) || '-' || btrim(k.c10::text)) = 'D-23-1'
       GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, tiendas)).rows as AplicadoAlCorte[];
    dias = diasDeVenta(aplicado, diaDeCadaCorte(await leerCortes(db, desde, hasta), await leerArqueos(db, desde, hasta)));
  }

  // U-A-7: el cliente del cobro.
  const clienteDe = new Map<string, string>();
  const cobros = llaves('U-A-7');
  if (cobros[0].length) {
    const { rows } = await db.raw(`
      SELECT p.suc, p.folio, btrim(h.c10) AS cliente FROM unnest(?::text[], ?::text[]) AS p(suc, folio)
        JOIN kepler_ods.kdm1 h ON h.c2 = 'U' AND h.c3 = 'A' AND btrim(h.sucursal) = p.suc AND btrim(h.c1) = p.suc AND (h.c4)::int = 7 AND (h.c5)::int = 1
                              AND btrim(h.c6) = p.folio
       WHERE btrim(coalesce(h.c10, '')) <> ''`, cobros);
    for (const r of rows as { suc: string; folio: string; cliente: string }[]) clienteDe.set(`${r.suc}|${r.folio}`, r.cliente);
  }

  for (const c of casados) {
    const k = `${c.sucursal}|${c.folio}`;
    const doc: DocumentoDeKepler = {
      documento: c.documento, folio: c.folio, sucursal: c.sucursal, importe: Number(c.importe),
      dias: c.documento === 'U-A-5' ? dias.get(k) ?? [] : [], cliente: c.documento === 'U-A-7' ? clienteDe.get(k) ?? null : null,
    };
    por.set(c.movimiento, [...(por.get(c.movimiento) ?? []), doc]);
  }
  return por;
}

const historiaGuardada = new Map<string, { en: number; reglas: Map<string, ReglaDeCola> }>();
/** Para las pruebas. */
export function olvidarHistoria(): void { historiaGuardada.clear(); }

/** A quién le toca cada cuenta, por lo que Kepler ya capturó de ella. Derivable: se guarda una hora en memoria, no en una tabla. */
async function leerColas(db: Db, tenantId: string, hoy: string): Promise<Map<string, ReglaDeCola>> {
  const llave = `${tenantId}|${hoy}`;
  const g = historiaGuardada.get(llave);
  if (g && Date.now() - g.en < VIDA_DE_LA_HISTORIA_MS) return g.reglas;
  const { rows } = await db.raw(`
    SELECT btrim(ba.account_label) AS cuenta, coalesce(l.concept, '') AS concepto, btrim(r.kepler_doc_tipo) AS documento
      FROM finance.bank_statement_lines l
      JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
      JOIN finance.bank_movements bm ON bm.tenant_id = l.tenant_id AND bm.client_uuid = 'banco:' || l.line_key AND bm.deleted_at IS NULL
      JOIN finance.bank_recon_matches r ON r.tenant_id = bm.tenant_id AND r.bank_movement_id = bm.id
     WHERE l.tenant_id = ? AND l.amount_in > 0 AND l.movement_date BETWEEN ?::date AND ?::date AND btrim(r.kepler_doc_tipo) IN ('U-A-5', 'U-A-7')`,
  [tenantId, masDias(hoy, -DIAS_DE_HISTORIA), hoy]);
  const reglas = colasPorCuenta(rows);
  historiaGuardada.clear();
  historiaGuardada.set(llave, { en: Date.now(), reglas });
  return reglas;
}

/** Todo lo de un rango de días (del banco). Se llama UNA vez por petición. `solo` deja fuera a los demás antes de buscar su documento. */
export async function leerHechosDelRango(
  db: Db, tenantId: string, rango: { desde: string; hasta: string }, hoy: string, solo: (r: RenglonDelBanco) => boolean = () => true,
): Promise<HechosDelRango> {
  const { desde, hasta } = rango;
  const leidos = ((await db.raw(`
    SELECT l.id::text AS id, l.line_key, btrim(coalesce(ba.bank, '')) AS banco, btrim(ba.account_label) AS cuenta, to_char(l.movement_date, 'YYYY-MM-DD') AS fecha,
           l.amount_in::float8 AS importe, coalesce(l.concept, '') AS concepto, l.reference AS referencia, l.counterparty_name AS contraparte,
           l.counterparty_rfc AS rfc, bm.id::text AS movimiento
      FROM finance.bank_statement_lines l
      JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
      LEFT JOIN finance.bank_movements bm ON bm.tenant_id = l.tenant_id AND bm.client_uuid = 'banco:' || l.line_key AND bm.deleted_at IS NULL
     WHERE l.tenant_id = ? AND l.amount_in > 0 AND ba.account_label IS NOT NULL AND l.movement_date BETWEEN ?::date AND ?::date
     ORDER BY l.movement_date DESC, ba.account_label, l.seq`, [tenantId, masDias(desde, -DIAS_DE_RESPALDO), hasta])).rows as RenglonDelBanco[])
    .map((r) => ({ ...r, importe: Number(r.importe) }));
  const renglones = leidos.filter((r) => r.fecha >= desde && solo(r));

  const diasConDeposito = new Set<string>();
  const cuentasDeTarjeta = new Set<string>();
  for (const r of leidos) {
    const tj = depositoDeTarjeta({ concepto: r.concepto, entra: r.importe, sale: 0 });
    if (!tj) continue;
    cuentasDeTarjeta.add(r.cuenta);
    diasConDeposito.add(diaDeDeposito(r.cuenta, tj.terminal, r.fecha));
  }
  const cuentas = [...cuentasDeTarjeta].sort();

  const kepler = await leerKepler(db, tenantId, renglones.flatMap((r) => (r.movimiento ? [r.movimiento] : [])), desde, hasta);
  const respuestas = await leerVigentes(db, tenantId, renglones.map((r) => r.id));

  const claves = new Set<string>(), rfcs = new Set<string>();
  for (const r of renglones) {
    const pegada = referenciaDelDepositante(r.concepto)?.texto;
    if (pegada) claves.add(pegada);
    for (const c of leerCodigosDeCliente([r.concepto, r.referencia, pegada])) claves.add(c.codigo);
    const rfc = rfcQueIdentifica(r.rfc);
    if (rfc) rfcs.add(rfc);
  }
  for (const docs of kepler.values()) for (const d of docs) if (d.cliente) claves.add(d.cliente);
  for (const rs of respuestas.values()) for (const r of rs) if (r.customer_code) claves.add(r.customer_code);
  const clientes = await leerClientes(db, [...claves], [...rfcs]);

  return {
    desde, hasta, hoy, renglones, kepler, respuestas,
    cobertura: await leerCobertura(db, tenantId, desde, hasta),
    nombres: nombresDe(clientes),
    contexto: {
      terminales: await terminalesDeLaVentana(db, tenantId, cuentas, hoy, await acreedoresDeLasCuentas(db, cuentas, hoy)),
      sucursales: new Set(await leerSucursales(db, hoy)),
      clientes,
      calendario: calendarioBancarioDe(await versionVigente(db as Knex.Transaction, tenantId)),
      diasConDeposito,
      colas: await leerColas(db, tenantId, hoy),
    },
  };
}

/** De qué día son esos depósitos: el rango que hay que leer para juzgarlos. `null` = ninguno existe. */
export async function rangoDeDepositos(db: Db, tenantId: string, ids: readonly string[]): Promise<{ desde: string; hasta: string } | null> {
  const r = (await db.raw(`
    SELECT to_char(min(movement_date), 'YYYY-MM-DD') AS desde, to_char(max(movement_date), 'YYYY-MM-DD') AS hasta
      FROM finance.bank_statement_lines WHERE tenant_id = ? AND amount_in > 0 AND id = ANY(?::uuid[])`, [tenantId, [...ids]])).rows[0];
  return r?.desde ? { desde: r.desde, hasta: r.hasta } : null;
}
