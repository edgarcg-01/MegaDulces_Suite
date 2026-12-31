import type { Knex } from 'knex';

import { sqlDiaDelCfdi } from '../../shared/dia-del-cfdi.sql';
import { cruzarConKepler, type PagoKeplerCapturado, type RenglonDescarga } from '../comisiones-kepler/comisiones-kepler.armador';
import {
  compraDeTarjeta, CONCEPTOS_DEL_FRENTE, facturasDeLasCompras, formaPagoDeLaCuenta, proponerCompra, repartirImporte, TOLERANCIA_FACTURA, votos,
  type CompraTarjeta, type ConfirmacionCompra, type FacturaDeLaCompra, type FacturaRecibida, type GastoAnterior, type ParteReparto,
  type PropuestaCompra,
} from './compras-tarjeta.armador';
import { leerAsignaciones } from './compras-tarjeta.asignaciones';
import { asignacionDelDia, usoDesde } from './compras-tarjeta.tarjetas';
import { facturasYaEscritas, leerFacturasDePeaje, leerUsosDeFacturas } from './compras-tarjeta.usos';

/**
 * `[CB.112]` C2 (lectura) — **Las compras con tarjeta de la ventana, cada una con lo que la Suite propone y lo
 * que le falta.** Lo consumen la pantalla de confirmación (`[CB.113]`) y el motor que escribe.
 *
 * Lee, en sólo lectura y dentro del alcance de tenant de quien llama:
 *  1. los renglones de compra de la descarga (`finance.bank_statement_lines`, «Compra - Disposicion por POS»);
 *  2. lo que Finanzas ya capturó: el `X-D-26` casado a cada renglón (`bank_recon_matches`), el gasto al que se
 *     aplicó (`kepler_kdm5_vigente`) y su reparto (`kdm6`). Es la HISTORIA de la que sale la propuesta —qué
 *     sucursal dice cada tarjeta, qué acreedor cada RFC y cómo se reparte— y es también el primer candado;
 *  3. el segundo candado: un `X-D-26` de la cuenta de la tarjeta por ese importe en el ODS, aunque todavía no esté
 *     casado (el mismo `cruzarConKepler` de las comisiones, ADR-056);
 *  4. las facturas recibidas de esos comercios (`fiscal.cfdis`: recibidas, de ingreso, no canceladas) y las de peaje, que
 *     factura la concesionaria con otro RFC;
 *  5. `[CB.114]` el tercer candado: los gastos vivos que YA usan esas facturas, aunque no estén pagados
 *     (`leerUsosDeFacturas`). Los dos primeros sólo miran pagos, y así nacieron gastos dobles.
 *
 * ⭐ **La historia es la de la tarjeta en la descarga**, porque el número de tarjeta sólo lo trae el banco. La
 * descarga de esa cuenta empezó en noviembre: la sombra midió que con dos semanas de historia el 46 % de las
 * compras sale sin un solo cambio, y con menos, el 33 %. La ventana de historia es de `DIAS_DE_HISTORIA`.
 */

type Db = Knex | Knex.Transaction;

/** Cuántos días de capturas de Finanzas se leen para proponer (como las plantillas de comisiones). */
export const DIAS_DE_HISTORIA = 120;
/** El renglón del banco de una compra con la tarjeta. */
export const CONCEPTO_DE_COMPRA = 'Compra - Disposicion por POS%';
/** Cuántos días DESPUÉS de la ventana se miran, sólo para saber si una compra comparte importe con la siguiente. */
const DIAS_DE_CONTEXTO = 7;
/** Hasta cuántos días después del cruce llega la factura de la caseta. */
const DIAS_FACTURA_DE_CASETA = 30;

/**
 * - `ya_en_kepler`: Finanzas (u otro) ya la capturó; no se escribe.
 * - `detenida`: el renglón no se deja leer (sin RFC, sin tarjeta…); se dice por qué.
 * - `fuera_del_frente`: lo que se propone no es combustible ni casetas; la sigue capturando Finanzas.
 * - `por_confirmar`: la Suite la armó y espera a una persona (DTJ5).
 * - `confirmada`: una persona la confirmó; la escribe el motor cuando su sucursal esté encendida.
 */
export type EstadoCompra = 'ya_en_kepler' | 'detenida' | 'fuera_del_frente' | 'por_confirmar' | 'confirmada';

export interface CompraPropuesta {
  /** El renglón de la descarga. */
  id: string;
  cuenta: string;
  banco: string;
  /** `bank_accounts.kind`: de ahí sale si la tarjeta es de débito (`formaPagoDeLaCuenta`). */
  tipo_cuenta: string | null;
  fecha_banco: string;
  importe: number;
  estado: EstadoCompra;
  /** Por qué está detenida, o el documento de Kepler que ya la tiene. */
  motivo: string | null;
  /** «X-D-26 0001234» y su sucursal, si ya está en Kepler. */
  kepler_pago: { sucursal: string | null; doc: string } | null;
  compra: CompraTarjeta | null;
  /** `[CB.118]` Qué era la tarjeta ese día, de qué sucursal y quién la traía, si alguien ya lo confirmó. */
  asignacion?: { uso: string; sucursal: string; nombre: string | null } | null;
  /**
   * La factura del comercio que casa con esta compra (mismo RFC, importe al centavo, ±3 días), **se proponga o no la
   * compra**. ⛔ Vivía sólo dentro de `propuesta`, y una compra que Kepler ya tiene no lleva propuesta: la factura se
   * calculaba y se tiraba. *Cifra del 2026-12-15: de 626 compras con tarjeta desde el 1-nov, 543 están «ya en Kepler»
   * y 406 de ésas tenían una factura identificada que la pantalla nunca recibió ($652,318.64).* `propuesta.factura`
   * es esta misma; se conserva porque el motor decide con ella.
   */
  factura: FacturaDeLaCompra;
  propuesta: PropuestaCompra | null;
  confirmacion: ConfirmacionCompra | null;
  /**
   * `[CB.113]` Las formas de reparto que ya se usan en la sucursal de la compra, escaladas a su importe y la más usada
   * primero: lo que la persona elige cuando la Suite no tiene reparto (o quiere otro). Vacío fuera de lo que espera.
   */
  opciones_reparto: OpcionReparto[];
}

/** Una forma de reparto ya usada, escalada al importe de la compra (`repartirImporte`: suma la compra al centavo). */
export interface OpcionReparto {
  partes: ParteReparto[];
  veces: number;
  /** La sucursal donde se usó esa forma. */
  sucursal: string;
  /** Cuántas formas distintas tiene esa sucursal en la historia: la pantalla dice «las N más usadas de M», nunca un tope mudo. */
  formas_en_sucursal: number;
}
/** Cuántas formas se ofrecen de la sucursal de la compra. */
export const OPCIONES_DE_REPARTO = 8;
/** Cuántas de cada OTRA sucursal: para que corregir la sucursal en la pantalla no se quede sin reparto que elegir. */
export const OPCIONES_DE_OTRA_SUCURSAL = 3;

export interface PropuestaComprasTarjeta {
  /** `false` = no se pudo medir (sin ODS en esta base): la lista vacía NO significa «nada pendiente». */
  medido: boolean;
  motivo: string | null;
  desde: string;
  hasta: string;
  compras: CompraPropuesta[];
  /** Cuántas y cuánto (con IVA: es lo que cobró el banco) por estado. */
  resumen: Record<EstadoCompra, { compras: number; importe_con_iva: number }>;
  /** Con cuántos gastos de Finanzas se armaron las propuestas. */
  historia: { gastos: number; desde: string };
}

const t = (v: unknown): string => String(v ?? '').trim();
const restarDias = (fecha: string, n: number): string => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const masDias = (fecha: string, n: number): string => restarDias(fecha, -n);
/**
 * Las formas de reparto de los gastos de UNA compra de cada sucursal (sólo combustible o casetas), la más usada primero.
 * Con la misma forma (concepto, proyecto y departamento por parte), las proporciones son las del gasto más reciente.
 */
function formasPorSucursal(anteriores: readonly GastoAnterior[]): Map<string, { partes: ParteReparto[]; veces: number; fecha: string }[]> {
  const porSuc = new Map<string, Map<string, { partes: ParteReparto[]; veces: number; fecha: string }>>();
  for (const g0 of anteriores) {
    if (!g0.partes.length || g0.partes.some((p) => !esDelFrente(p))) continue;
    // Un gasto que junta varias compras trae un renglón por compra con el mismo concepto y departamento: se juntan
    // sumando, o la «forma» partiría una compra en tantos pedazos como compras tuvo aquel gasto.
    const g = { ...g0, partes: juntarIguales(g0.partes) };
    const firma = g.partes.map((p) => `${t(p.concepto)}|${t(p.proyecto)}|${t(p.departamento)}`).sort().join('+');
    const m = porSuc.get(g.sucursal) ?? porSuc.set(g.sucursal, new Map()).get(g.sucursal)!;
    const e = m.get(firma);
    if (!e) m.set(firma, { partes: g.partes, veces: 1, fecha: g.fecha });
    else { e.veces++; if (g.fecha > e.fecha) { e.partes = g.partes; e.fecha = g.fecha; } }
  }
  return new Map([...porSuc].map(([s, m]) => [s, [...m.values()].sort((a, b) => b.veces - a.veces || (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))]));
}

/** Los renglones iguales (concepto, cuenta, texto, proyecto y departamento) en uno, con la suma de su importe. */
function juntarIguales(partes: readonly ParteReparto[]): ParteReparto[] {
  const m = new Map<string, ParteReparto>();
  for (const p of partes) {
    const k = [p.concepto, p.cuenta, p.texto, p.proyecto, p.departamento].map(t).join('|');
    const e = m.get(k);
    if (e) e.importe = Math.round((Number(e.importe) + Number(p.importe)) * 100) / 100;
    else m.set(k, { ...p, importe: Number(p.importe) });
  }
  return [...m.values()];
}

/** Las formas, escaladas al importe de la compra. Una forma que no se puede escalar no se ofrece. */
function opcionesDeReparto(formas: readonly { partes: ParteReparto[]; veces: number }[], importe: number, sucursal: string, tope = OPCIONES_DE_REPARTO): OpcionReparto[] {
  const out: OpcionReparto[] = [];
  for (const f of formas) {
    if (out.length >= tope) break;
    const importes = repartirImporte(f.partes.map((p) => Number(p.importe)), importe);
    if (!importes) continue;
    out.push({ partes: f.partes.map((p, i) => ({ ...p, importe: importes[i] })), veces: f.veces, sucursal, formas_en_sucursal: formas.length });
  }
  return out;
}

const esDelFrente = (p: Pick<ParteReparto, 'concepto' | 'cuenta' | 'texto'>): boolean =>
  CONCEPTOS_DEL_FRENTE.some((c) => c.concepto === t(p.concepto) && c.cuenta === t(p.cuenta) && c.texto === t(p.texto));

type Fila = RenglonDescarga & { line_key: string; banco: string; tipo_cuenta: string | null };

/** Los renglones de compra con tarjeta de un rango. */
export async function renglonesDeCompra(db: Db, tenantId: string, desde: string, hasta: string): Promise<Fila[]> {
  return ((await db.raw(`
    SELECT l.id::text AS id, l.line_key, ba.account_label AS cuenta, coalesce(ba.bank, '') AS banco, ba.kind AS tipo_cuenta, to_char(l.movement_date, 'YYYY-MM-DD') AS fecha,
           coalesce(l.seq, 0) AS seq, l.concept AS concepto, coalesce(l.amount_in, 0)::float AS entra, coalesce(l.amount_out, 0)::float AS sale
      FROM finance.bank_statement_lines l JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
     WHERE l.tenant_id = ? AND l.movement_date BETWEEN ?::date AND ?::date AND l.concept ILIKE ? AND ba.account_label IS NOT NULL`,
  [tenantId, desde, hasta, CONCEPTO_DE_COMPRA])).rows as Fila[]).map((r) => ({ ...r, seq: Number(r.seq), entra: Number(r.entra), sale: Number(r.sale) }));
}

/** El documento de Kepler casado a cada renglón (`client_uuid = 'banco:' || line_key`, la liga exacta del libro). */
export async function casados(db: Db, ids: readonly string[]): Promise<Map<string, { suc: string | null; tipo: string; folio: string }>> {
  if (!ids.length) return new Map();
  const filas = (await db.raw(`
    SELECT DISTINCT ON (l.id) l.id::text AS id, r.kepler_sucursal AS suc, btrim(r.kepler_doc_tipo) AS tipo, btrim(r.kepler_doc_folio) AS folio
      FROM finance.bank_statement_lines l
      JOIN finance.bank_movements bm ON bm.client_uuid = 'banco:' || l.line_key AND bm.deleted_at IS NULL
      JOIN finance.bank_recon_matches r ON r.bank_movement_id = bm.id
     WHERE l.id = ANY(?::uuid[])
     ORDER BY l.id, r.created_at`, [[...ids]])).rows as { id: string; suc: string | null; tipo: string; folio: string }[];
  return new Map(filas.map((f) => [f.id, { suc: f.suc, tipo: t(f.tipo), folio: t(f.folio) }]));
}

/** Los gastos (`X-A-10`) a los que se aplicó cada pago (`X-D-26`), por `sucursal|folio del pago`. */
export async function gastosDeLosPagos(db: Db, pagos: readonly { suc: string; pago: string }[]): Promise<Map<string, string[]>> {
  if (!pagos.length) return new Map();
  const filas = (await db.raw(`
    SELECT k.sucursal AS suc, btrim(k.c6) AS pago, array_agg(DISTINCT btrim(k.c11)) AS gastos
      FROM analytics.kepler_kdm5_vigente k
     WHERE k.c2 = 'X' AND k.c3 = 'D' AND btrim(k.c4::text) = '26' AND btrim(k.c8) = 'A' AND btrim(k.c9::text) = '10'
       AND (k.sucursal || '|' || btrim(k.c6)) = ANY(?::text[])
     GROUP BY 1, 2`, [pagos.map((p) => `${p.suc}|${p.pago}`)])).rows as { suc: string; pago: string; gastos: string[] | null }[];
  return new Map(filas.map((f) => [`${f.suc}|${f.pago}`, f.gastos ?? []]));
}

/**
 * Los gastos de Finanzas detrás de las compras ya capturadas, con su reparto: la historia de la propuesta.
 * Sólo los gastos de UNA compra (DTJ2): un gasto que junta varias no dice cómo se repartió cada una.
 */
async function historia(db: Db, compras: readonly CompraTarjeta[], casado: ReadonlyMap<string, { suc: string | null; tipo: string; folio: string }>): Promise<{ anteriores: GastoAnterior[]; votosSuc: { llave: string; valor: string }[]; votosAcr: { llave: string; valor: string }[]; gastos: GastoAnterior[] }> {
  const pagos = compras.flatMap((c) => {
    const m = casado.get(c.id);
    return m && m.tipo === 'X-D-26' && m.suc ? [{ compra: c, suc: m.suc, pago: m.folio }] : [];
  });
  if (!pagos.length) return { anteriores: [], votosSuc: [], votosAcr: [], gastos: [] };
  const gastoDe = new Map([...(await gastosDeLosPagos(db, pagos))].filter(([, g]) => g.length === 1).map(([k, g]) => [k, g[0]]));
  const conGasto = pagos.flatMap((p) => { const g = gastoDe.get(`${p.suc}|${p.pago}`); return g ? [{ ...p, gasto: g }] : []; });
  const comprasPorGasto = new Map<string, number>();
  for (const p of conGasto) comprasPorGasto.set(`${p.suc}|${p.gasto}`, (comprasPorGasto.get(`${p.suc}|${p.gasto}`) ?? 0) + 1);
  const unos = conGasto.filter((p) => comprasPorGasto.get(`${p.suc}|${p.gasto}`) === 1);
  // Votos de sucursal y acreedor: de TODAS las compras con gasto (un gasto de varias compras sigue diciendo de qué
  // sucursal es la tarjeta y qué acreedor tiene el comercio).
  const cabeceras = !conGasto.length ? [] : (await db.raw(`
    SELECT m.sucursal AS suc, btrim(m.c6) AS folio, btrim(m.c10) AS acreedor, to_char(m.c9, 'YYYY-MM-DD') AS fecha, m.c16::float AS total
      FROM kepler_ods.kdm1 m
      JOIN unnest(?::text[], ?::text[]) AS g(suc, folio) ON g.suc = m.sucursal AND g.folio = btrim(m.c6)
     WHERE m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10 AND m.c43 <> 'C'`, [conGasto.map((p) => p.suc), conGasto.map((p) => p.gasto)])).rows as { suc: string; folio: string; acreedor: string; fecha: string; total: number }[];
  const cabDe = new Map(cabeceras.map((h) => [`${h.suc}|${h.folio}`, h]));
  // Los renglones de TODOS los gastos con compras: la propuesta usa sólo los de una compra (`unos`, DTJ2); las formas que
  // se ofrecen para elegir (`[CB.113]`) usan también los agrupados, porque ahí importa la forma, no a qué compra va cada peso.
  const gastosUnicos = [...new Map(conGasto.map((p) => [`${p.suc}|${p.gasto}`, p])).values()];
  const renglones = !gastosUnicos.length ? [] : (await db.raw(`
    SELECT d.sucursal AS suc, btrim(d.c6) AS folio, btrim(d.c12) AS concepto, btrim(d.c8) AS cuenta, btrim(coalesce(d.c9, '')) AS texto,
           btrim(coalesce(d.c13, '')) AS proyecto, btrim(coalesce(d.c16, '')) AS departamento, d.c11::float AS importe
      FROM kepler_ods.kdm6 d
      JOIN unnest(?::text[], ?::text[]) AS g(suc, folio) ON g.suc = d.sucursal AND g.folio = btrim(d.c6)
     WHERE d.c2 = 'X' AND d.c3 = 'A' AND d.c4 = 10
     ORDER BY d.sucursal, d.c6, d.c7`, [gastosUnicos.map((p) => p.suc), gastosUnicos.map((p) => p.gasto)])).rows as (ParteReparto & { suc: string; folio: string })[];
  const partesDe = new Map<string, ParteReparto[]>();
  for (const r of renglones) {
    const k = `${r.suc}|${r.folio}`;
    const xs = partesDe.get(k) ?? partesDe.set(k, []).get(k)!;
    xs.push({ concepto: r.concepto, cuenta: r.cuenta, texto: r.texto, proyecto: r.proyecto, departamento: r.departamento, importe: Number(r.importe) });
  }
  const votosSuc: { llave: string; valor: string }[] = [];
  const votosAcr: { llave: string; valor: string }[] = [];
  for (const p of conGasto) {
    const h = cabDe.get(`${p.suc}|${p.gasto}`);
    if (!h) continue;
    votosSuc.push({ llave: p.compra.tarjeta, valor: p.suc });
    votosAcr.push({ llave: p.compra.rfc, valor: h.acreedor });
  }
  const anteriores: GastoAnterior[] = unos.flatMap((p) => {
    const h = cabDe.get(`${p.suc}|${p.gasto}`);
    const partes = partesDe.get(`${p.suc}|${p.gasto}`);
    return h && partes?.length ? [{ sucursal: p.suc, folio: p.gasto, fecha: h.fecha, tarjeta: p.compra.tarjeta, acreedor: h.acreedor, total: Number(h.total), partes }] : [];
  });
  const gastos: GastoAnterior[] = gastosUnicos.flatMap((p) => {
    const h = cabDe.get(`${p.suc}|${p.gasto}`);
    const partes = partesDe.get(`${p.suc}|${p.gasto}`);
    return h && partes?.length ? [{ sucursal: p.suc, folio: p.gasto, fecha: h.fecha, tarjeta: p.compra.tarjeta, acreedor: h.acreedor, total: Number(h.total), partes }] : [];
  });
  return { anteriores, votosSuc, votosAcr, gastos };
}

/**
 * Las compras con tarjeta de `[desde, hasta]`, cada una con su estado y su propuesta. `confirmaciones` las lee
 * quien llama de su bitácora (una por renglón); aquí sólo se cruzan.
 */
export async function leerComprasTarjeta(
  db: Db, tenantId: string, desde: string, hasta: string,
  confirmaciones: ReadonlyMap<string, ConfirmacionCompra> = new Map(),
): Promise<PropuestaComprasTarjeta> {
  const resumenVacio = (): PropuestaComprasTarjeta['resumen'] => ({
    ya_en_kepler: { compras: 0, importe_con_iva: 0 }, detenida: { compras: 0, importe_con_iva: 0 }, fuera_del_frente: { compras: 0, importe_con_iva: 0 },
    por_confirmar: { compras: 0, importe_con_iva: 0 }, confirmada: { compras: 0, importe_con_iva: 0 },
  });
  const desdeHistoria = restarDias(hasta, DIAS_DE_HISTORIA);
  const ods = (await db.raw(`SELECT to_regclass('kepler_ods.kdm1') AS kdm1, to_regclass('kepler_ods.kdm6') AS kdm6, to_regclass('analytics.kepler_kdm5_vigente') AS kdm5`)).rows[0];
  if (!ods?.kdm1 || !ods?.kdm6 || !ods?.kdm5) {
    return { medido: false, motivo: 'Sin el ODS de Kepler en esta base: no se puede saber qué está capturado.', desde, hasta, compras: [], resumen: resumenVacio(), historia: { gastos: 0, desde: desdeHistoria } };
  }

  // La historia y la ventana salen de la MISMA lectura (la ventana cae dentro de la historia).
  const conContexto = await renglonesDeCompra(db, tenantId, desdeHistoria < desde ? desdeHistoria : desde, masDias(hasta, DIAS_DE_CONTEXTO));
  const filas = conContexto.filter((f) => f.fecha <= hasta);
  const lecturas = filas.map((f) => ({ f, r: compraDeTarjeta(f) }));
  const comprasTodas = lecturas.flatMap((x) => (x.r?.ok ? [x.r.compra] : []));
  const casado = await casados(db, filas.map((f) => f.id));
  const { anteriores, votosSuc, votosAcr, gastos } = await historia(db, comprasTodas, casado);

  const enVentana = lecturas.filter((x) => x.f.fecha >= desde && x.f.fecha <= hasta && x.r);
  const comprasVentana = enVentana.flatMap((x) => (x.r?.ok ? [x.r.compra] : []));

  // Segundo candado: un X-D-26 de la cuenta de la tarjeta por ese importe en el ODS, aunque no esté casado todavía.
  const cuentas = [...new Set(comprasVentana.map((c) => c.cuenta))];
  const pagosOds: PagoKeplerCapturado[] = !cuentas.length ? [] : ((await db.raw(`
    SELECT sucursal, btrim(c6) AS folio, btrim(c45) AS cuenta, c16::float AS importe, to_char(c9, 'YYYY-MM-DD') AS fecha
      FROM kepler_ods.kdm1
     WHERE c2 = 'X' AND c3 = 'D' AND c4 = 26 AND c43 <> 'C' AND btrim(c45) = ANY(?) AND c9 BETWEEN ?::date - 3 AND ?::date + 3`,
  [cuentas, desde, hasta])).rows as PagoKeplerCapturado[]).map((r) => ({ ...r, importe: Number(r.importe) }));
  // Los pagos ya casados a OTRO renglón no pueden reclamar éste.
  const yaCasados = new Set([...casado.values()].filter((m) => m.tipo === 'X-D-26').map((m) => `${m.suc}|${m.folio}`));
  const libres = pagosOds.filter((p) => !yaCasados.has(`${p.sucursal}|${p.folio}`));
  const sinCasar = comprasVentana.filter((c) => !casado.has(c.id));
  const cruzado = cruzarConKepler(sinCasar.map((c) => ({ id: c.id, cuenta: c.cuenta, fecha: c.fechaBanco, seq: 0, importe: c.importe, tipo: 'comision' as const })), libres);

  // [CB.114] ⛔ La factura de una compra se decide con TODAS las compras del comercio, no sólo las de la ventana: si no, la
  // misma compra tendría «una» o «varias» según el rango que se mire. Las que ya escribió la Suite conservan la suya.
  const rfcs = [...new Set(comprasVentana.map((c) => c.rfc))];
  const comprasContexto = !comprasVentana.length ? [] : conContexto.flatMap((f) => { const r = compraDeTarjeta(f); return r?.ok ? [r.compra] : []; });
  const fechas = comprasContexto.map((c) => c.fechaCompra).sort();
  // ⚠️ `[PGP.230]` / anexo NF §3.3: esto es una lista de CANDIDATAS para casar compra ↔ factura, no la decisión de si la
  // factura sirve. «No cancelada» es un superconjunto de las que la norma acepta (una cancelada nunca registra un gasto:
  // `normaFiscalDelCfdi` la vuelve informativa, lo prueba `compras-tarjeta.motor.spec.ts`), y sacarla evita que una
  // factura cancelada y la que la sustituye vuelvan «varias» a una compra que tiene una sola. Lo termina de decidir la
  // norma al confirmar y al escribir (`leerFacturaRecibida` → `freno`).
  const facturas: FacturaRecibida[] = !rfcs.length ? [] : ((await db.raw(`
    SELECT c.uuid::text AS uuid, upper(btrim(c.emisor_rfc)) AS rfc, c.total::float AS total, ${sqlDiaDelCfdi('c')} AS fecha,
           btrim(coalesce(c.serie, '')) AS serie, btrim(coalesce(c.folio, '')) AS folio, btrim(coalesce(c.forma_pago, '')) AS forma_pago
      FROM fiscal.cfdis c
     WHERE c.tenant_id = ? AND c.rol = 'recibidas' AND c.tipo_comprobante = 'I' AND c.estatus_sat <> 'cancelado'
       AND upper(btrim(c.emisor_rfc)) = ANY(?) AND c.fecha >= ?::date - ?::int AND c.fecha < ?::date + ?::int + 1`,
  [tenantId, rfcs, fechas[0], TOLERANCIA_FACTURA.dias, fechas[fechas.length - 1], TOLERANCIA_FACTURA.dias])).rows as FacturaRecibida[]).map((f) => ({ ...f, total: Number(f.total) }));
  const peaje = !fechas.length ? [] : await leerFacturasDePeaje(db, tenantId, fechas[0], masDias(fechas[fechas.length - 1], DIAS_FACTURA_DE_CASETA));
  const enPeaje = new Set(peaje.map((f) => f.uuid));
  const todasLasFacturas = [...facturas.filter((f) => !enPeaje.has(f.uuid)), ...peaje];
  const facturaDe = facturasDeLasCompras(comprasContexto, todasLasFacturas, {
    fijas: await facturasYaEscritas(db, tenantId, comprasContexto.map((c) => c.id)),
    formaPago: formaPagoDeLaCuenta(enVentana.find((x) => x.f.tipo_cuenta)?.f.tipo_cuenta),
  });
  const sucursalDeTarjeta = votos(votosSuc);
  // [CB.118] Lo que Finanzas confirmó de cada tarjeta manda sobre lo deducido. Sin nada confirmado, todo queda como estaba.
  const asignaciones = await leerAsignaciones(db, tenantId);
  const vigentes = asignaciones.filter((a) => !a.anulada);
  const acreedorDeRfc = votos(votosAcr);

  // [CB.114] ¿Esas facturas ya tienen su gasto? Sólo de lo que todavía no está en Kepler: lo demás no se va a escribir.
  const porEscribir = comprasVentana.filter((c) => !casado.has(c.id) && !cruzado.get(c.id));
  const enJuego = porEscribir.flatMap((c) => { const f = facturaDe.get(c.id); return f?.estado === 'una' ? [f.factura] : f?.estado === 'varias' ? f.candidatas : []; });
  const acreedores = [...new Set(porEscribir.flatMap((c) => { const a = acreedorDeRfc.get(c.rfc)?.valor; return a ? [a] : []; }))];
  const { usos, sinPagar } = await leerUsosDeFacturas(db, tenantId, enJuego, acreedores);
  // Con sus cruces completos ([CB.116]): a la pantalla sólo va el de la compra, pero para abonarle a un gasto de casetas hay que
  // saber cuántos cruces hay por ese importe.
  const crucesDe = new Map(peaje.map((f) => [f.uuid, f.cruces]));
  const conUsos = (f: FacturaRecibida): FacturaRecibida => {
    const u = usos.get(f.uuid.toLowerCase());
    return u ? { ...f, usos: u, ...(crucesDe.has(f.uuid) ? { cruces: crucesDe.get(f.uuid) } : {}) } : f;
  };
  const facturasPorRfc = new Map<string, FacturaRecibida[]>();
  for (const f of todasLasFacturas) facturasPorRfc.set(f.rfc, [...(facturasPorRfc.get(f.rfc) ?? []), f]);

  const resumen = resumenVacio();
  const formas = formasPorSucursal(gastos);
  const compras: CompraPropuesta[] = enVentana.map(({ f, r }) => {
    const suya = r?.ok ? asignacionDelDia(vigentes, r.compra.cuenta, r.compra.tarjeta, r.compra.fechaCompra) : null;
    const base = { asignacion: suya && { uso: suya.uso, sucursal: suya.sucursal, nombre: suya.nombre }, id: f.id, cuenta: t(f.cuenta), banco: t(f.banco), tipo_cuenta: f.tipo_cuenta ?? null, fecha_banco: f.fecha, importe: Math.round(Number(f.sale) * 100) / 100 };
    let fila: CompraPropuesta;
    // ⛔ Un renglón que no se deja leer no tiene RFC ni fecha de compra: nada con qué casar una factura.
    if (!r || !r.ok) {
      fila = { ...base, estado: 'detenida', motivo: r && !r.ok ? r.motivo : 'el renglón no es una compra con tarjeta', kepler_pago: null, compra: null, factura: { estado: 'ninguna' }, propuesta: null, confirmacion: null, opciones_reparto: [] };
    } else {
      const m = casado.get(f.id);
      const x = cruzado.get(f.id);
      // La factura es un hecho de la compra, no una propuesta de escritura: va también en la que Kepler ya tiene.
      const factura = facturaDe.get(r.compra.id) ?? { estado: 'ninguna' as const };
      if (m) {
        fila = { ...base, estado: 'ya_en_kepler', motivo: `ya casada con ${m.tipo} ${m.folio}`, kepler_pago: { sucursal: m.suc, doc: `${m.tipo} ${m.folio}` }, compra: r.compra, factura, propuesta: null, confirmacion: null, opciones_reparto: [] };
      } else if (x) {
        fila = { ...base, estado: 'ya_en_kepler', motivo: `Kepler ya tiene el pago X-D-26 ${x.folio} de esa cuenta por ese importe (sin casar todavía)`, kepler_pago: { sucursal: x.sucursal, doc: `X-D-26 ${x.folio}` }, compra: r.compra, factura, propuesta: null, confirmacion: null, opciones_reparto: [] };
      } else {
        // ⛔ La historia NO incluye el gasto de esta misma compra (no lo tiene: no está capturada).
        const conSusUsos: FacturaDeLaCompra = factura.estado === 'una' ? { ...factura, factura: conUsos(factura.factura) }
          : factura.estado === 'varias' ? { ...factura, candidatas: factura.candidatas.map(conUsos) } : factura;
        // Las otras facturas de quien emite la suya: un gasto que nombra una de ésas es de otra compra.
        const emisor = factura.estado === 'una' ? factura.factura.rfc : r.compra.rfc;
        const propuesta = {
          ...proponerCompra(r.compra, { sucursalDeTarjeta, acreedorDeRfc, factura: conSusUsos, anteriores, tarjeta: suya && { sucursal: suya.sucursal, desde: usoDesde(vigentes, suya) }, sinPagar, facturas: facturasPorRfc.get(emisor) ?? [] }),
          // A la pantalla va la factura; los documentos que la usan ya están dichos en `gasto_previo`.
          factura,
        };
        const confirmacion = confirmaciones.get(f.id) ?? null;
        const fuera = !confirmacion && !!propuesta.reparto && propuesta.reparto.partes.some((p) => !esDelFrente(p));
        const estado = confirmacion ? 'confirmada' : fuera ? 'fuera_del_frente' : 'por_confirmar';
        const suc = propuesta.sucursal?.valor;
        // Las formas de la sucursal de la compra (8) y, de CADA otra sucursal, sus 3 más usadas, marcadas con la suya: la
        // pantalla muestra las de la que se elija. ⛔ Antes, con la sucursal conocida sólo iban las suyas, y al corregir la
        // sucursal la pantalla decía «no tiene reparto anterior» de una sucursal que sí lo tenía (segunda auditoría de CB.113).
        const opciones = estado === 'fuera_del_frente' ? []
          : [...formas].flatMap(([s, fs]) => opcionesDeReparto(fs, base.importe, s, s === suc ? OPCIONES_DE_REPARTO : OPCIONES_DE_OTRA_SUCURSAL));
        fila = { ...base, estado, motivo: null, kepler_pago: null, compra: r.compra, factura, propuesta, confirmacion, opciones_reparto: opciones };
      }
    }
    resumen[fila.estado].compras++;
    resumen[fila.estado].importe_con_iva = Math.round((resumen[fila.estado].importe_con_iva + fila.importe) * 100) / 100;
    return fila;
  });
  compras.sort((a, b) => (a.fecha_banco < b.fecha_banco ? 1 : a.fecha_banco > b.fecha_banco ? -1 : a.id < b.id ? -1 : 1));
  return { medido: true, motivo: null, desde, hasta, compras, resumen, historia: { gastos: anteriores.length, desde: desdeHistoria } };
}
