import type { Knex } from 'knex';
import { textoDelFrenoDelRegistro } from '@megadulces/contracts/finance/norma-fiscal-cfdi';

import { leerFrenosDelRegistro } from '../../shared/norma-fiscal-del-registro.sql';
import type { EntregaGastoKepler, ResultadoEscrituraGasto } from '../../expense-proofs/comprobacion-kepler/kepler-gasto-sink.adapter';
import type { EntregaSolicitudKepler, ResultadoEscrituraSolicitud } from '../../expense-proofs/solicitud-kepler/kepler-solicitud-gasto-sink.adapter';
import type { EntregaPagoKepler, ResultadoPagoKepler } from '../../payment-calendar/kepler-pago/kepler-pago-sink.adapter';
import { ESTADO_DECLARADO, TOPE_INTENTOS, escaleraSql, notaDeDiaDeclarado } from '../comisiones-kepler/comisiones-kepler.reintento';
import { entregasDeLaCompra, marcaDeLaCompra, pagoDelCargo, type ConfirmacionCompra, type FacturaRecibida, type ParteReparto } from './compras-tarjeta.armador';
import { crucesDelXml, gastoPorPagar, QUIEN_SOLO_PAGO, type GastoPorPagar } from './compras-tarjeta.facturas';
import type { CompraPropuesta, PropuestaComprasTarjeta } from './compras-tarjeta.query';
import { leerRepartoDelGasto, leerUsosDeFacturas, TABLA_ESCRITURAS } from './compras-tarjeta.usos';

/**
 * `[CB.112]` C2 — **La pasada: la Suite escribe en Kepler las compras con tarjeta que una persona confirmó.**
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md` §4. DTJ5 (Edgar, 2026-12-07): la Suite arma
 * la compra entera y una persona confirma el reparto; **sin confirmación no hay renglón y no se escribe nada**.
 *
 * ⛔ **Este motor NO escribe en Kepler.** Encadena a los tres escritores que ya saben hacerlo —los mismos de las
 * comisiones (`[CB.62.4]`)—, cada uno con sus candados, su plantilla por servidor y su `GRANT`:
 *   1. la solicitud `X-A-15` (nace en `A`; busca su marca en el Kepler vivo antes de escribir otra);
 *   2. el gasto `X-A-10` con su póliza D, que deja la solicitud en `F` (si la solicitud ya tiene gasto, lo devuelve);
 *   3. el pago `X-D-26` «TARJETA» de la cuenta de la tarjeta, aplicado contra la CxP del gasto. ⭐ **No puede pagar dos
 *      veces**: el escritor exige que el saldo vivo del gasto alcance (`kdxe.c20 >= aplicado` en el mismo UPDATE), y
 *      una compra es UN gasto por su total (DTJ2).
 *
 * Lo que este motor aporta es lo único que los tres no saben: **qué compras van** (las confirmadas), **desde dónde
 * seguir** (los folios de la bitácora) y **cuándo no** (los diales). Todo lo que decide es puro o pasa por `dep`, para
 * probarlo contra Postgres real sin Kepler (`database/tests/test-newdb-cb112-compras-tarjeta.js`).
 *
 * ── Los diales, y los cinco tienen que estar abiertos ──────────────────────────────────────────────────────────────
 *   1. `KEPLER_COMPRAS_TARJETA=encendida` (apagado por default): el freno de este proceso. Apagado, no lee nada;
 *   2. los interruptores de los tres escritores (`KEPLER_GASTO_SOLICITUD`, `KEPLER_GASTO_COMPROBACION`,
 *      `KEPLER_PAGO_ESCRITURA`) — los revisa cada uno en su `entregar`;
 *   3. el renglón `compras_tarjeta` de `commercial.kepler_push_switch`, por sucursal, con su tope del día;
 *   4. ⭐ **DTJ3: `finance.bank_accounts.compras_tarjeta_kepler_desde`, por CUENTA y con fecha.** Una cuenta sin fecha
 *      la sigue capturando Finanzas; una compra anterior a la fecha es atraso de Finanzas y no se escribe;
 *   5. los `GRANT` en el Kepler de la sucursal (los mismos tres documentos que comisiones).
 *
 * ── Los candados contra duplicados ───────────────────────────────────────────────────────────────────────────────
 * ⛔⛔ `[CB.114]` La factura de la compra se lee con **los gastos vivos que ya la usan** (vales de la Suite, esta bitácora y
 * lo capturado en Kepler), y `entregasDeLaCompra` se niega si escribirla pasaría de su total. Antes sólo se miraban los
 * PAGOS: *221 de 285 compras quedaron con dos gastos por la misma factura (2026-12-31)*.
 * `[CB.116]` Si ese gasto es seguro el de la compra y nadie lo ha pagado (`gastoPorPagar`), la Suite registra **sólo su pago**:
 * el renglón nace con la solicitud y el gasto que ya estaban y `confirmed_by_name = QUIEN_SOLO_PAGO`.
 * La propuesta se vuelve a leer **dentro de la pasada** (nunca la de la pantalla): una compra que Finanzas capturó
 * mientras tanto sale `ya_en_kepler` y se **cede**. Encima, cada escritor relee el Kepler vivo. ⚠️ Lo que queda
 * abierto y se declara: la ventana del retraso del ODS contra una persona capturando ESA compra en ESE minuto. La
 * cierra DTJ3, igual que D3 en comisiones: la cuenta pasa a la Suite y Finanzas deja de capturarla.
 */

type Db = Knex | Knex.Transaction;

export const TABLA = TABLA_ESCRITURAS;
/** El tipo del renglón de `commercial.kepler_push_switch`. */
export const TIPO_INTERRUPTOR = 'compras_tarjeta';
/** El canal por el que una confirmación despierta a la pasada (además de cada carga del banco). */
export const CANAL_COMPRAS_TARJETA = 'compras_tarjeta';
/** Cuántas compras escribe una pasada como máximo. */
export const TOPE_POR_PASADA = 100;

export type EstadoEscrituraCompra =
  | 'confirmada' | 'escribiendo' | 'escrito' | 'en_duda' | 'rechazado' | 'reintento' | 'declarado' | 'cedido';
/** Desde estos estados la pasada vuelve a intentar sola. `en_duda` y `escribiendo` no están, a propósito. */
export const ESTADOS_RETOMABLES: readonly EstadoEscrituraCompra[] = ['confirmada', 'reintento', 'rechazado'];
/** Desde estos estados una persona puede volver a confirmar (corregir el reparto): nada se escribió todavía. */
export const ESTADOS_CORREGIBLES: readonly EstadoEscrituraCompra[] = ['confirmada', 'rechazado', 'declarado'];

/** El freno global. Nace apagado: sin él no se lee ni se intenta nada. */
export function escrituraDeComprasEncendida(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env['KEPLER_COMPRAS_TARJETA'] ?? '').trim() === 'encendida';
}

// ── La bitácora ────────────────────────────────────────────────────────────────────────────────────────────────

/** Un renglón de la bitácora, como lo lee el motor. ⛔ Las fechas llegan como TEXTO (`to_char`), nunca como `Date`. */
export interface FilaCompraKepler {
  id: string;
  statement_line_id: string;
  account_label: string;
  bank_date: string;
  purchase_date: string;
  amount: string | number;
  kepler_branch: string;
  creditor: string;
  parts: ParteReparto[] | string;
  invoice_uuid: string | null;
  without_invoice: boolean;
  unit: string | null;
  confirmed_by: string | null;
  confirmed_by_name: string;
  confirmed_at: string;
  status: EstadoEscrituraCompra;
  kepler_solicitud: string | null;
  kepler_gasto: string | null;
  kepler_pagos: string[] | string;
  attempts: number;
  next_at: string | null;
  note: string | null;
  written_at: string | null;
  updated_at: string;
}

const ISO = (col: string): string => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const COLUMNAS = (db: Db): (string | Knex.Raw)[] => [
  'id', 'statement_line_id', 'account_label', 'amount', 'kepler_branch', 'creditor', 'parts', 'invoice_uuid', 'without_invoice', 'unit',
  'confirmed_by', 'confirmed_by_name', 'status', 'kepler_solicitud', 'kepler_gasto', 'kepler_pagos', 'attempts', 'note',
  db.raw(`to_char(bank_date, 'YYYY-MM-DD') AS bank_date`), db.raw(`to_char(purchase_date, 'YYYY-MM-DD') AS purchase_date`),
  db.raw(`${ISO('confirmed_at')} AS confirmed_at`), db.raw(`${ISO('next_at')} AS next_at`), db.raw(`${ISO('written_at')} AS written_at`),
  db.raw(`${ISO('updated_at')} AS updated_at`),
];

export async function tablaExiste(db: Db): Promise<boolean> {
  return !!(await db.raw(`SELECT to_regclass(?) AS r`, [TABLA])).rows[0]?.r;
}

export async function leerBitacora(db: Db, tenantId: string, f: { ids?: readonly string[]; desde?: string; hasta?: string } = {}): Promise<FilaCompraKepler[]> {
  const q = db(TABLA).where({ tenant_id: tenantId }).select(COLUMNAS(db));
  if (f.ids) q.whereIn('statement_line_id', f.ids as string[]);
  if (f.desde) q.andWhere('bank_date', '>=', f.desde);
  if (f.hasta) q.andWhere('bank_date', '<=', f.hasta);
  return (await q) as FilaCompraKepler[];
}

const json = <T>(v: T | string | null | undefined, vacio: T): T => (v == null ? vacio : typeof v === 'string' ? (JSON.parse(v) as T) : v);
const t = (v: unknown): string => String(v ?? '').trim();
const cent = (n: unknown): number => Math.round(Number(n) * 100);

/** Lo que la persona confirmó, tal como lo pide `entregasDeLaCompra`. Puro. */
export function confirmacionDeFila(f: FilaCompraKepler): ConfirmacionCompra {
  return {
    compra: f.statement_line_id,
    sucursal: t(f.kepler_branch),
    acreedor: t(f.creditor),
    partes: json<ParteReparto[]>(f.parts, []).map((p) => ({ ...p, importe: Number(p.importe) })),
    factura: f.without_invoice ? 'sin_factura' : { uuid: t(f.invoice_uuid) },
    ...(f.unit ? { unidad: f.unit } : {}),
    confirmadaPor: f.confirmed_by_name,
    confirmadaEn: f.confirmed_at,
  };
}

/** La fila para la pantalla: qué se confirmó y qué pasó. */
export interface EscrituraCompraDto {
  id: string;
  estado: EstadoEscrituraCompra;
  sucursal: string;
  acreedor: string;
  partes: ParteReparto[];
  factura: string | null;
  sin_factura: boolean;
  unidad: string | null;
  confirmado_por: string;
  confirmado_en: string;
  solicitud: string | null;
  gasto: string | null;
  pagos: string[];
  intentos: number;
  proximo_intento: string | null;
  nota: string | null;
  escrito_en: string | null;
}

export function dtoDeFila(f: FilaCompraKepler): EscrituraCompraDto {
  return {
    id: f.id, estado: f.status, sucursal: t(f.kepler_branch), acreedor: t(f.creditor), partes: json<ParteReparto[]>(f.parts, []),
    factura: f.invoice_uuid, sin_factura: !!f.without_invoice, unidad: f.unit, confirmado_por: f.confirmed_by_name, confirmado_en: f.confirmed_at,
    solicitud: f.kepler_solicitud, gasto: f.kepler_gasto, pagos: json<string[]>(f.kepler_pagos, []), intentos: Number(f.attempts),
    proximo_intento: f.next_at, nota: f.note, escrito_en: f.written_at,
  };
}

// ── La confirmación (DTJ5) ─────────────────────────────────────────────────────────────────────────────────────

/** Lo que manda la pantalla. Los campos del reparto son los de Kepler (`concepto`, `proyecto`…), términos de dominio. */
export interface ConfirmarCompraBody {
  /** El renglón de la descarga (`bank_statement_lines.id`). */
  statement_line_id: string;
  kepler_branch: string;
  creditor: string;
  parts: ParteReparto[];
  /** La factura que ampara la compra. `null` sólo con `without_invoice: true`. */
  invoice_uuid: string | null;
  without_invoice?: boolean;
  unit?: string | null;
}

export type ResultadoConfirmar = { ok: true; escritura: EscrituraCompraDto } | { ok: false; motivos: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * La forma del cuerpo, antes de ir a la base. Sólo la FORMA: lo de negocio (que el reparto sume, que la factura sea
 * del comercio, que el concepto sea del frente) lo decide `entregasDeLaCompra`, la misma pieza que usa el escritor.
 * Puro.
 */
export function cuerpoAConfirmacion(
  b: Partial<ConfirmarCompraBody> | null | undefined, quien: { nombre: string }, ahora: string,
): { ok: true; conf: ConfirmacionCompra } | { ok: false; motivos: string[] } {
  const no: string[] = [];
  if (!b || typeof b !== 'object') return { ok: false, motivos: ['Falta el cuerpo de la confirmación'] };
  if (!UUID.test(t(b.statement_line_id))) no.push('statement_line_id: el renglón del banco (UUID)');
  if (!Array.isArray(b.parts) || !b.parts.length) no.push('parts: el reparto, al menos una parte');
  const sin = b.without_invoice === true;
  if (sin && b.invoice_uuid) no.push('Se mandó una factura y también «sin factura»: una de las dos');
  if (!sin && !t(b.invoice_uuid)) no.push('invoice_uuid: la factura que ampara la compra, o without_invoice: true');
  if (b.unit != null && typeof b.unit !== 'string') no.push('unit: texto');
  if (!t(quien.nombre)) no.push('No se sabe quién confirma');
  for (const [i, p] of (Array.isArray(b.parts) ? b.parts : []).entries()) {
    if (!p || typeof p !== 'object') { no.push(`La parte ${i + 1} no es un objeto`); continue; }
    if (!Number.isFinite(Number(p.importe))) no.push(`La parte ${i + 1} no trae importe`);
  }
  if (no.length) return { ok: false, motivos: no };
  const partes = (b.parts as ParteReparto[]).map((p) => ({
    concepto: t(p.concepto), cuenta: t(p.cuenta), texto: t(p.texto), proyecto: t(p.proyecto), departamento: t(p.departamento),
    importe: Math.round(Number(p.importe) * 100) / 100,
  }));
  const unidad = t(b.unit);
  return {
    ok: true,
    conf: {
      compra: t(b.statement_line_id), sucursal: t(b.kepler_branch), acreedor: t(b.creditor).toUpperCase(), partes,
      factura: sin ? 'sin_factura' : { uuid: t(b.invoice_uuid).toLowerCase() },
      ...(unidad ? { unidad } : {}),
      confirmadaPor: t(quien.nombre), confirmadaEn: ahora,
    },
  };
}

export interface DependenciasCompras {
  tenantId: string;
  /** Una transacción con el tenant puesto (`TenantKnexService.run`). */
  run<T>(fn: (trx: Db) => Promise<T>): Promise<T>;
  /** La lectura de la ventana (`leerComprasTarjeta`). Inyectable: la prueba contra Postgres no tiene el ODS. */
  leerCompras(trx: Db, desde: string, hasta: string, confirmaciones: ReadonlyMap<string, ConfirmacionCompra>): Promise<PropuestaComprasTarjeta>;
  /**
   * La factura recibida con ese UUID (`leerFacturaRecibida`). `usosYaLeidos`: los gastos que ya la usan, si se acaban de leer
   * en la MISMA transacción (la pantalla). ⛔ Al confirmar y al escribir no se pasan: ahí se leen en el momento.
   */
  leerFactura(trx: Db, uuid: string, usosYaLeidos?: FacturaRecibida['usos']): Promise<FacturaRecibida | null>;
  /** `[CB.116]` El reparto de un gasto que ya está en Kepler. Por omisión, el del ODS. */
  leerReparto?(trx: Db, sucursal: string, gasto: string, importe: number): Promise<ParteReparto[]>;
  /** ISO. Inyectable para la prueba. */
  ahora?: () => string;
}

/**
 * `POST finance/bank/compras-tarjeta/confirmar` — una persona confirma el reparto de una compra; la escribe la
 * siguiente pasada (que la confirmación misma despierta por `CANAL_COMPRAS_TARJETA`).
 *
 * ⛔ No confía en lo que mandó el navegador: vuelve a leer la compra, exige que siga sin capturar, y corre sobre la
 * confirmación **la misma `entregasDeLaCompra` que correrá el escritor**. Una confirmación que no podría escribirse
 * no se guarda: se devuelve con sus motivos, para que la persona la corrija ahí mismo y no días después.
 */
export async function confirmar(
  dep: DependenciasCompras, body: Partial<ConfirmarCompraBody> | null | undefined,
  quien: { id: string | null; nombre: string }, hoy: string, hora: string,
): Promise<ResultadoConfirmar> {
  const ahora = (dep.ahora ?? (() => new Date().toISOString()))();
  const forma = cuerpoAConfirmacion(body, quien, ahora);
  if (!forma.ok) return forma;
  const conf = forma.conf;
  return dep.run(async (trx) => {
    if (!(await tablaExiste(trx))) return { ok: false as const, motivos: [`No existe ${TABLA}: falta la migración de [CB.112]`] };
    const renglon = (await trx.raw(
      `SELECT to_char(movement_date, 'YYYY-MM-DD') AS fecha FROM finance.bank_statement_lines WHERE tenant_id = ? AND id = ?::uuid`,
      [dep.tenantId, conf.compra])).rows[0] as { fecha: string } | undefined;
    if (!renglon) return { ok: false as const, motivos: ['Ese renglón no está en la descarga del banco: recarga la pantalla'] };

    const p = await dep.leerCompras(trx, renglon.fecha, renglon.fecha, new Map());
    if (!p.medido) return { ok: false as const, motivos: [p.motivo ?? 'No se pudo leer la compra'] };
    const c = p.compras.find((x) => x.id === conf.compra);
    if (!c || !c.compra) return { ok: false as const, motivos: [c?.motivo ? `La compra no se deja leer: ${c.motivo}` : 'Ese renglón no es una compra con tarjeta'] };
    if (c.estado === 'ya_en_kepler') return { ok: false as const, motivos: [`Kepler ya tiene esta compra (${c.motivo}): no se confirma`] };

    const previo = (await trx(TABLA).where({ tenant_id: dep.tenantId, statement_line_id: conf.compra }).forUpdate()
      .select('status', 'kepler_solicitud'))[0] as { status: EstadoEscrituraCompra; kepler_solicitud: string | null } | undefined;
    if (previo && (!ESTADOS_CORREGIBLES.includes(previo.status) || previo.kepler_solicitud)) {
      return { ok: false as const, motivos: [`Esta compra ya se empezó a escribir en Kepler (está «${previo.status}»): ya no se corrige`] };
    }

    const factura = conf.factura === 'sin_factura' ? null : await dep.leerFactura(trx, conf.factura.uuid);
    const ent = entregasDeLaCompra(c.compra, conf, contextoDeEntrega(c, factura, hoy, hora));
    if (!ent.ok) return { ok: false as const, motivos: ent.motivos };

    const campos = camposDeConfirmacion(c, conf, quien.id, ahora,
      previo ? 'Corregida por una persona: la escribe la siguiente pasada' : 'Confirmada por una persona: la escribe la siguiente pasada');
    await trx(TABLA).insert({ tenant_id: dep.tenantId, statement_line_id: conf.compra, ...campos, created_by: quien.id })
      .onConflict(['tenant_id', 'statement_line_id']).merge({ ...campos, updated_at: trx.fn.now() });
    // Dentro de la transacción: Postgres entrega el aviso sólo si la confirmación quedó.
    await trx.raw('SELECT pg_notify(?, ?)', [CANAL_COMPRAS_TARJETA, JSON.stringify({ tenant: dep.tenantId, compra: conf.compra })]);
    const [fila] = await leerBitacora(trx, dep.tenantId, { ids: [conf.compra] });
    return { ok: true as const, escritura: dtoDeFila(fila) };
  });
}

/** El contexto de `entregasDeLaCompra`, armado en UN lugar: ningún camino que escribe puede olvidar el tipo de cuenta. */
function contextoDeEntrega(c: CompraPropuesta, factura: FacturaRecibida | null, fecha: string, hora: string, gastoYaEscrito = false): Parameters<typeof entregasDeLaCompra>[2] {
  return { factura, banco: c.banco, tipoCuenta: c.tipo_cuenta, capturadaEn: { fecha, hora }, gastoYaEscrito };
}

/** Lo que se guarda de una confirmación, la dé una persona o la Suite. Una sola forma para los dos caminos. */
function camposDeConfirmacion(c: CompraPropuesta, conf: ConfirmacionCompra, quienId: string | null, ahora: string, nota: string): Record<string, unknown> {
  const compra = c.compra as NonNullable<CompraPropuesta['compra']>;
  return {
    account_label: compra.cuenta, bank_date: compra.fechaBanco, purchase_date: compra.fechaCompra, amount: c.importe,
    kepler_branch: conf.sucursal, creditor: conf.acreedor, parts: JSON.stringify(conf.partes),
    invoice_uuid: conf.factura === 'sin_factura' ? null : conf.factura.uuid, without_invoice: conf.factura === 'sin_factura',
    unit: conf.unidad ?? null, confirmed_by: quienId, confirmed_by_name: conf.confirmadaPor, confirmed_at: ahora,
    status: 'confirmada', attempts: 0, next_at: null, note: nota, updated_by: quienId,
  };
}

// ── La escritura sin intervención (DTJ5, Edgar 2026-12-07) ─────────────────────────────────────────────────────

/**
 * ⭐ **DTJ5 cambió el 2026-12-07** (Edgar: *«que se escriba sola y la gente solo revisa que esté bien»* y *«sin
 * intervención»*): la compra cuya propuesta está COMPLETA se escribe sola, sin que nadie la confirme antes. Nace
 * apagado, aparte del freno global, para poder volver a «confirmar antes» sin tocar código.
 *
 * ⚠️ Lo que eso significa, dicho cuando se decidió: el reparto propuesto acierta exacto en ≈ 48 % de las compras (la
 * sombra de `[CB.112]`); el dinero, la cuenta y la factura cuadran siempre, pero el costo por departamento puede quedar
 * mal y sólo lo ve quien revisa. Por eso la Suite marca lo que escribió sola (`QUIEN_AUTOMATICO`).
 */
export function escrituraAutomaticaDeCompras(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env['KEPLER_COMPRAS_TARJETA_AUTO'] ?? '').trim() === 'encendida';
}

/** Quién «confirma» lo que la Suite escribe sola: va a `c48` de la solicitud y a la bitácora, para revisarlo. */
export const QUIEN_AUTOMATICO = 'SUITE (automático)';
/** Cuántos días hacia atrás mira la escritura automática, además del corte de DTJ3 de cada cuenta. */
export const DIAS_AUTOMATICO = 60;

/**
 * ¿Esta compra se puede escribir sola? Sólo si la propuesta de la Suite está COMPLETA: sucursal, acreedor, una sola
 * factura sin freno de la norma, un reparto, y ni un pendiente. ⛔ Lo que la Suite no sabe (tarjeta sin historia,
 * comercio sin acreedor, varias facturas, la factura que no ha llegado) NO se escribe solo: se adivinaría. Puro.
 */
export function confirmacionAutomatica(
  c: CompraPropuesta, factura: FacturaRecibida | null, ahora: string,
): { ok: true; conf: ConfirmacionCompra } | { ok: false; motivo: string } {
  if (c.estado !== 'por_confirmar' || !c.compra || !c.propuesta) return { ok: false, motivo: `la compra está «${c.estado}»` };
  const p = c.propuesta;
  if (p.pendientes.length) return { ok: false, motivo: p.pendientes.join(' · ') };
  if (!p.sucursal || !p.acreedor || !p.reparto || p.factura.estado !== 'una') return { ok: false, motivo: 'la propuesta está incompleta' };
  if (!factura) return { ok: false, motivo: 'la factura propuesta no está en las facturas recibidas' };
  if (t(factura.uuid).toLowerCase() !== t(p.factura.factura.uuid).toLowerCase()) return { ok: false, motivo: 'la factura leída no es la propuesta' };
  if (t(factura.freno)) return { ok: false, motivo: `la factura no sirve para registrar el gasto: ${t(factura.freno)}` };
  return {
    ok: true,
    conf: {
      compra: c.id, sucursal: p.sucursal.valor, acreedor: p.acreedor.valor, partes: p.reparto.partes,
      factura: { uuid: t(factura.uuid).toLowerCase() }, confirmadaPor: QUIEN_AUTOMATICO, confirmadaEn: ahora,
    },
  };
}

const masDias = (fecha: string, n: number): string => new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * DTJ5: la Suite confirma SOLA cada compra por confirmar cuya propuesta está completa, dentro de los diales (sucursal
 * encendida, cuenta con fecha de cambio de manos). Lo que no puede, lo cuenta como «espera a una persona». Una compra
 * que ya tiene renglón en la bitácora —la confirmó una persona, o la Suite antes— no se toca: gana lo que ya está.
 */
async function autoconfirmar(
  dep: DependenciasPasada, r: ResultadoPasadaCompras, interruptores: ReadonlyMap<string, Interruptor>,
  cuentas: ReadonlyMap<string, string>, hoy: string, hora: string, ahora: () => string,
): Promise<void> {
  const limite = masDias(hoy, -DIAS_AUTOMATICO);
  const primera = [...cuentas.values()].sort()[0] ?? hoy;
  const desde = primera > limite ? primera : limite;
  const p = await dep.run((trx) => dep.leerCompras(trx, desde, hoy, new Map()));
  if (!p.medido) { r.fallas.push(`Sin escritura automática: ${p.motivo ?? 'no se pudo leer la propuesta'}`); return; }
  const enBitacora = new Map((await dep.run((trx) => leerBitacora(trx, dep.tenantId, { desde, hasta: hoy }))).map((f) => [f.statement_line_id, f]));
  for (const c of p.compras) {
    if (c.estado !== 'por_confirmar' || !c.compra) continue;
    const previa = enBitacora.get(c.id);
    // [CB.116] Su gasto ya está en Kepler y sólo falta el pago. También la que alguien confirmó y quedó detenida justo por eso.
    if (c.propuesta?.pago_de_gasto && (!previa || nadaEscrito(previa))) {
      await pasarASoloPago(dep, r, c, c.propuesta.pago_de_gasto, previa, interruptores, cuentas, ahora);
      continue;
    }
    if (previa) continue;
    const suc = t(c.propuesta?.sucursal?.valor);
    const etiqueta = `${suc || 's/suc'} ${c.fecha_banco} $${c.importe.toFixed(2)}`;
    if (suc && dialQueCierra({ kepler_branch: suc, account_label: c.cuenta, bank_date: c.fecha_banco }, interruptores, cuentas)) { r.esperando++; continue; }
    const pf = c.propuesta?.factura;
    const factura = pf?.estado === 'una' ? await dep.run((trx) => dep.leerFactura(trx, pf.factura.uuid)) : null;
    const a = confirmacionAutomatica(c, factura, ahora());
    if (!a.ok) { r.esperan_persona++; continue; }
    // La MISMA validación que una confirmación de persona y que el escritor: lo que no podría escribirse no entra.
    const ent = entregasDeLaCompra(c.compra, a.conf, contextoDeEntrega(c, factura, hoy, hora));
    if (!ent.ok) { r.esperan_persona++; r.fallas.push(`${etiqueta}: no se escribe sola — ${ent.motivos.join(' · ')}`); continue; }
    const campos = camposDeConfirmacion(c, a.conf, null, ahora(),
      'Escrita sola: la propuesta de la Suite, completa y sin cambios (DTJ5, Edgar 2026-12-07: «sin intervención»). Revisar el reparto');
    const ins = await dep.run((trx) => trx(TABLA).insert({ tenant_id: dep.tenantId, statement_line_id: c.id, ...campos, created_by: null })
      .onConflict(['tenant_id', 'statement_line_id']).ignore().returning('id'));
    if ((ins as unknown[]).length) r.automaticas++;
  }
}

/** ¿Un renglón de la bitácora del que todavía no se escribió nada en Kepler y que se puede corregir? */
const nadaEscrito = (f: FilaCompraKepler): boolean => ESTADOS_CORREGIBLES.includes(f.status) && !f.kepler_solicitud && !f.kepler_gasto;

/**
 * `[CB.116]` La compra cuyo gasto ya está en Kepler sin pagar entra a la bitácora **con ese gasto**, y la pasada sólo le
 * registra el pago. Todo se vuelve a leer en el momento: si el gasto ya no es el mismo, espera a una persona.
 */
async function pasarASoloPago(
  dep: DependenciasPasada, r: ResultadoPasadaCompras, c: CompraPropuesta, g: GastoPorPagar, previa: FilaCompraKepler | undefined,
  interruptores: ReadonlyMap<string, Interruptor>, cuentas: ReadonlyMap<string, string>, ahora: () => string,
): Promise<void> {
  if (dialQueCierra({ kepler_branch: g.sucursal, account_label: c.cuenta, bank_date: c.fecha_banco }, interruptores, cuentas)) { r.esperando++; return; }
  const pf = c.propuesta?.factura;
  const acreedor = t(c.propuesta?.acreedor?.valor);
  const factura = pf?.estado === 'una' ? await dep.run((trx) => dep.leerFactura(trx, pf.factura.uuid)) : null;
  if (!factura || t(factura.freno) || !mismoGasto(gastoPorPagar(c.compra!, acreedor, factura, marcaDeLaCompra(c.id)), g)) { r.esperan_persona++; return; }
  const partes = await dep.run((trx) => (dep.leerReparto ?? leerRepartoDelGasto)(trx, g.sucursal, g.gasto, c.importe));
  if (!partes.length) { r.esperan_persona++; r.fallas.push(`${g.sucursal} ${c.fecha_banco} $${c.importe.toFixed(2)}: el gasto ${g.gasto} no trae renglones: no se registra su pago solo`); return; }
  const conf: ConfirmacionCompra = {
    compra: c.id, sucursal: g.sucursal, acreedor, partes, factura: { uuid: t(factura.uuid).toLowerCase() }, confirmadaPor: QUIEN_SOLO_PAGO, confirmadaEn: ahora(),
  };
  const campos = {
    ...camposDeConfirmacion(c, conf, null, ahora(), `El gasto ${g.gasto} ya estaba en Kepler: la Suite sólo registra su pago${previa ? ` (la había confirmado ${previa.confirmed_by_name})` : ''}`),
    kepler_solicitud: g.solicitud, kepler_gasto: g.gasto,
  };
  const n = await dep.run(async (trx) => (previa
    ? Number(await trx(TABLA).where({ tenant_id: dep.tenantId, id: previa.id, status: previa.status, attempts: previa.attempts }).whereNull('kepler_solicitud').whereNull('kepler_gasto')
      .update({ ...campos, updated_at: trx.fn.now() }))
    : ((await trx(TABLA).insert({ tenant_id: dep.tenantId, statement_line_id: c.id, ...campos, created_by: null })
      .onConflict(['tenant_id', 'statement_line_id']).ignore().returning('id')) as unknown[]).length));
  if (n) r.automaticas++;
}

const mismoGasto = (a: GastoPorPagar | null, b: Pick<GastoPorPagar, 'sucursal' | 'gasto'>): boolean => !!a && a.gasto === t(b.gasto) && a.sucursal === t(b.sucursal);

// ── La pasada ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface EscritoresKepler {
  solicitudes: { entregar(e: EntregaSolicitudKepler): Promise<ResultadoEscrituraSolicitud> };
  gastos: { entregar(e: EntregaGastoKepler): Promise<ResultadoEscrituraGasto> };
  pagos: { entregar(e: EntregaPagoKepler): Promise<ResultadoPagoKepler> };
}

export interface DependenciasPasada extends DependenciasCompras {
  /** `escrituraDeComprasEncendida(process.env)`. */
  encendida: boolean;
  /** `escrituraAutomaticaDeCompras(process.env)`: la propuesta completa se escribe sin confirmación (DTJ5). */
  automatico?: boolean;
  escritores: EscritoresKepler;
}

export interface ResultadoPasadaCompras {
  apagado: boolean;
  motivos: string[];
  candidatos: number;
  escritos: number;
  cedidos: number;
  rechazados: number;
  en_duda: number;
  declarados: number;
  /** Las que esperan un dial (sucursal apagada, cuenta sin fecha, tope): no cuentan como intento. */
  esperando: number;
  /** `[DTJ5]` Las que la Suite confirmó sola en esta pasada (su propuesta estaba completa). */
  automaticas: number;
  /** `[DTJ5]` Las que NO se pueden escribir solas: la Suite no sabe algo y no lo adivina. Esperan a una persona. */
  esperan_persona: number;
  /** Lo que no se escribió, con su porqué (para el registro del worker). */
  fallas: string[];
}

interface Interruptor { encendida: boolean; tope_dia: number | null }

/**
 * ¿Por qué ESTA compra todavía no se puede escribir, aunque esté confirmada? Los diales 3 y 4, puros.
 * `null` = pasa. ⛔ Una compra anterior al cambio de manos es atraso de Finanzas: no es trabajo de la Suite.
 */
export function dialQueCierra(
  f: Pick<FilaCompraKepler, 'kepler_branch' | 'account_label' | 'bank_date'>,
  interruptores: ReadonlyMap<string, Interruptor>, desdeDeCuenta: ReadonlyMap<string, string>,
): string | null {
  if (!interruptores.get(t(f.kepler_branch))?.encendida) return `El interruptor ${TIPO_INTERRUPTOR} de la sucursal ${t(f.kepler_branch)} está apagado`;
  const desde = desdeDeCuenta.get(t(f.account_label));
  if (!desde) return `La cuenta ${t(f.account_label)} todavía la captura Finanzas: no tiene fecha de cambio de manos (DTJ3)`;
  if (t(f.bank_date) < desde) return `La compra es del ${t(f.bank_date)}, anterior al cambio de manos de la cuenta ${t(f.account_label)} (${desde}): es atraso de Finanzas`;
  return null;
}

/**
 * ¿Qué hacer con una compra confirmada que la relectura ve distinta? Puro. `null` = seguir.
 *  - ya no aparece en la descarga → rechazar (algo cambió en el banco; lo ve una persona);
 *  - Kepler ya la tiene y la Suite no empezó → **ceder**: la capturó Finanzas;
 *  - `[CB.116]` la Suite sólo iba a registrar el pago y Kepler ya lo tiene → **ceder**: alguien lo pagó antes;
 *  - Kepler tiene un pago de esa compra y la Suite ya escribió su gasto pero no registró el pago → **en duda**: puede
 *    ser el pago de la Suite cuya respuesta se perdió, o uno de Finanzas. Se busca antes de tocar nada;
 *  - el importe del banco ya no es el que se confirmó → rechazar.
 */
export function antesDeEscribir(f: FilaCompraKepler, c: CompraPropuesta | undefined): { estado: 'rechazado' | 'cedido' | 'en_duda'; nota: string } | null {
  if (!c || !c.compra) return { estado: 'rechazado', nota: 'El renglón del banco ya no se lee como una compra con tarjeta: lo revisa quien atienda Bancos' };
  const pagos = json<string[]>(f.kepler_pagos, []);
  if (c.estado === 'ya_en_kepler' && f.confirmed_by_name === QUIEN_SOLO_PAGO) return { estado: 'cedido', nota: `El gasto ${f.kepler_gasto} ya tiene su pago en Kepler (${c.motivo}): no se registra otro` };
  if (c.estado === 'ya_en_kepler' && !f.kepler_solicitud) return { estado: 'cedido', nota: `Kepler ya tenía la compra antes de que la Suite empezara (${c.motivo}): no se escribe` };
  if (c.estado === 'ya_en_kepler' && f.kepler_gasto && !pagos.length) {
    return { estado: 'en_duda', nota: `La Suite escribió el gasto ${f.kepler_gasto} y Kepler ya tiene un pago de esta compra que la bitácora no registró (${c.motivo}): buscarlo antes de reintentar` };
  }
  if (cent(c.importe) !== cent(f.amount)) return { estado: 'rechazado', nota: `El banco dice ${Number(c.importe).toFixed(2)} y se confirmó ${Number(f.amount).toFixed(2)}: la confirmación no es de este cargo` };
  return null;
}

/**
 * La pasada: escribe en Kepler las compras confirmadas, de la más vieja a la más nueva. Idempotente.
 *
 * Por cada compra: (a) relee y decide si sigue; (b) **reclama** el renglón con un UPDATE optimista (estado e intentos
 * que leyó); (c) encadena solicitud → gasto → pago, **desde donde se quedó** la vez anterior, y anota cada folio en
 * cuanto existe —si el pago falla, el gasto ya está en Kepler y tiene que quedar dicho, o el reintento lo escribe dos
 * veces—; (d) lo que falla vuelve con cita (`next_at`, la escalera de comisiones) y, agotada, se **declara** con dueño.
 */
export async function correrPasada(dep: DependenciasPasada, hoy: string, hora: string): Promise<ResultadoPasadaCompras> {
  const ahora = dep.ahora ?? (() => new Date().toISOString());
  const r: ResultadoPasadaCompras = { apagado: false, motivos: [], candidatos: 0, escritos: 0, cedidos: 0, rechazados: 0, en_duda: 0, declarados: 0, esperando: 0, automaticas: 0, esperan_persona: 0, fallas: [] };
  if (!dep.encendida) { r.apagado = true; r.motivos.push('La escritura de compras con tarjeta a Kepler está apagada (KEPLER_COMPRAS_TARJETA)'); return r; }

  const leido = await dep.run(async (trx) => {
    if (!(await tablaExiste(trx))) throw new Error(`No existe ${TABLA}: falta la migración de [CB.112]`);
    const interruptores = new Map(((await trx('commercial.kepler_push_switch').where({ tenant_id: dep.tenantId, tipo: TIPO_INTERRUPTOR })
      .select('sucursal', 'encendida', 'tope_dia')) as { sucursal: string; encendida: boolean; tope_dia: number | null }[])
      .map((x) => [t(x.sucursal), { encendida: !!x.encendida, tope_dia: x.tope_dia ?? null }]));
    const cuentas = new Map(((await trx('finance.bank_accounts').where({ tenant_id: dep.tenantId }).whereNotNull('compras_tarjeta_kepler_desde')
      .select('account_label', trx.raw(`to_char(compras_tarjeta_kepler_desde, 'YYYY-MM-DD') AS desde`))) as { account_label: string; desde: string }[])
      .map((x) => [t(x.account_label), x.desde]));
    // Agotó la escalera: se DECLARA con dueño, en vez de reintentarse para siempre o quedarse mudo.
    const agotadas = (await trx(TABLA).where({ tenant_id: dep.tenantId }).whereIn('status', ESTADOS_RETOMABLES as string[])
      .where('attempts', '>=', TOPE_INTENTOS).select('id', 'attempts', 'note')) as { id: string; attempts: number; note: string | null }[];
    for (const a of agotadas) {
      await trx(TABLA).where({ id: a.id }).update({ status: ESTADO_DECLARADO, next_at: null, note: notaDeDiaDeclarado(a.note ?? 'Sin motivo registrado', a.attempts), updated_at: trx.fn.now() });
    }
    const cola = (await trx(TABLA).where({ tenant_id: dep.tenantId }).whereIn('status', ESTADOS_RETOMABLES as string[])
      .where('attempts', '<', TOPE_INTENTOS)
      .where((w: Knex.QueryBuilder) => w.whereNull('next_at').orWhere('next_at', '<=', trx.fn.now()))
      .orderBy([{ column: 'bank_date' }, { column: 'id' }]).limit(TOPE_POR_PASADA).select(COLUMNAS(trx))) as FilaCompraKepler[];
    return { interruptores, cuentas, agotadas: agotadas.length, cola };
  });
  r.declarados = leido.agotadas;
  if (![...leido.interruptores.values()].some((x) => x.encendida)) { r.apagado = true; r.motivos.push(`Ninguna sucursal tiene encendido el interruptor ${TIPO_INTERRUPTOR}`); }
  if (!leido.cuentas.size) { r.apagado = true; r.motivos.push('Ninguna cuenta tiene fecha de cambio de manos (DTJ3): todas las sigue capturando Finanzas'); }
  if (r.apagado) return r;

  // ⭐ DTJ5 «sin intervención»: antes de la cola, la Suite confirma SOLA lo que su propuesta ya sabe entero. Pasa por la
  // misma `entregasDeLaCompra` que una confirmación de persona, y entra a la misma bitácora: desde ahí es una compra
  // confirmada más, con los mismos candados.
  if (dep.automatico) {
    await autoconfirmar(dep, r, leido.interruptores, leido.cuentas, hoy, hora, ahora);
    if (r.automaticas) leido.cola = await dep.run(async (trx) => (await trx(TABLA).where({ tenant_id: dep.tenantId })
      .whereIn('status', ESTADOS_RETOMABLES as string[]).where('attempts', '<', TOPE_INTENTOS)
      .where((w: Knex.QueryBuilder) => w.whereNull('next_at').orWhere('next_at', '<=', trx.fn.now()))
      .orderBy([{ column: 'bank_date' }, { column: 'id' }]).limit(TOPE_POR_PASADA).select(COLUMNAS(trx))) as FilaCompraKepler[]);
  }
  if (!leido.cola.length) return r;

  // Las que esperan un dial no se leen ni se reclaman: no son un intento.
  const listas: FilaCompraKepler[] = [];
  for (const f of leido.cola) {
    const cierra = dialQueCierra(f, leido.interruptores, leido.cuentas);
    if (cierra) { r.esperando++; continue; }
    listas.push(f);
  }
  r.candidatos = listas.length;
  if (!listas.length) return r;

  const fechas = listas.map((f) => f.bank_date).sort();
  const confirmaciones = new Map(listas.map((f) => [f.statement_line_id, confirmacionDeFila(f)]));
  const p = await dep.run((trx) => dep.leerCompras(trx, fechas[0], fechas[fechas.length - 1], confirmaciones));
  if (!p.medido) { r.fallas.push(p.motivo ?? 'No se pudo leer la propuesta'); return r; }
  const compraDe = new Map(p.compras.map((c) => [c.id, c]));

  /**
   * Guarda lo que pasó. La cita sale de la MISMA escalera que comisiones, sobre los intentos de la fila (ADR-056).
   *
   * ⛔ `sumarIntento`: lo que se rechaza ANTES del reclamo (la relectura, la entrega) no pasó por el `attempts + 1`
   * del reclamo, y hay que sumarlo acá. Y en un `UPDATE` el lado derecho lee el valor VIEJO de la columna: la
   * escalera tiene que mirar `attempts + 1`, o con 0 intentos su `CASE` da NULL, la cita queda vacía y la compra se
   * reintenta en cada pasada para siempre.
   */
  const anotar = (id: string, campos: Record<string, unknown>, sumarIntento = false): Promise<unknown> => dep.run((trx) => {
    const estado = campos['status'] as EstadoEscrituraCompra | undefined;
    const intentos = sumarIntento ? '(attempts + 1)' : 'attempts';
    const cita = estado && (estado === 'reintento' || estado === 'rechazado') && !('next_at' in campos)
      ? { next_at: trx.raw(`now() + make_interval(mins => ${escaleraSql(intentos)})`) } : {};
    return trx(TABLA).where({ tenant_id: dep.tenantId, id }).update({
      ...campos, ...cita, ...(sumarIntento ? { attempts: trx.raw('attempts + 1') } : {}),
      ...(campos['kepler_pagos'] ? { kepler_pagos: JSON.stringify(campos['kepler_pagos']) } : {}), updated_at: trx.fn.now(),
    });
  });
  const etiqueta = (f: FilaCompraKepler): string => `${t(f.kepler_branch)} ${f.bank_date} $${Number(f.amount).toFixed(2)}`;

  for (const f of listas) {
    const c = compraDe.get(f.statement_line_id);
    const freno = antesDeEscribir(f, c);
    if (freno) {
      await anotar(f.id, { status: freno.estado, note: freno.nota }, freno.estado === 'rechazado');
      if (freno.estado === 'cedido') r.cedidos++; else if (freno.estado === 'en_duda') r.en_duda++; else { r.rechazados++; r.fallas.push(`${etiqueta(f)}: ${freno.nota}`); }
      continue;
    }
    const sw = leido.interruptores.get(t(f.kepler_branch)) as Interruptor;
    if (sw.tope_dia !== null) {
      const hechas = await dep.run(async (trx) => Number((await trx(TABLA).where({ tenant_id: dep.tenantId, kepler_branch: t(f.kepler_branch), status: 'escrito' })
        .whereRaw(`(written_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [hoy]).count<{ n: string }[]>('* as n'))[0]?.n ?? 0));
      if (hechas >= sw.tope_dia) { r.esperando++; r.fallas.push(`${etiqueta(f)}: la sucursal ya escribió ${hechas} de ${sw.tope_dia} compras hoy`); continue; }
    }
    const conf = confirmacionDeFila(f);
    const factura = conf.factura === 'sin_factura' ? null : await dep.run((trx) => dep.leerFactura(trx, (conf.factura as { uuid: string }).uuid));
    // [CB.116] Sólo el pago: el gasto que ya estaba tiene que seguir vivo, sin pagar y por el mismo importe. ⛔ Y nunca escribe
    // una solicitud ni un gasto: sus dos folios vienen en el renglón, y sin ellos no hay nada que pagar.
    const soloPago = f.confirmed_by_name === QUIEN_SOLO_PAGO;
    if (soloPago && !mismoGasto(factura && gastoPorPagar(c!.compra!, conf.acreedor, factura, marcaDeLaCompra(c!.id)), { sucursal: conf.sucursal, gasto: t(f.kepler_gasto) })) {
      const pagado = factura?.usos?.find((u) => u.pago && u.gasto === t(f.kepler_gasto) && u.sucursal === conf.sucursal);
      const nota = pagado ? `El gasto ${f.kepler_gasto} ya tiene su pago en Kepler (${pagado.pago}): no se registra otro`
        : `El gasto ${f.kepler_gasto ?? '(sin folio)'} ya no está como se leyó (cancelado, con otro importe, o hay otro por la misma factura): no se registra su pago solo`;
      await anotar(f.id, { status: pagado ? 'cedido' : 'rechazado', note: nota }, !pagado);
      if (pagado) r.cedidos++; else { r.rechazados++; r.fallas.push(`${etiqueta(f)}: ${nota}`); }
      continue;
    }
    const ent = soloPago ? null : entregasDeLaCompra((c as CompraPropuesta).compra!, conf, contextoDeEntrega(c as CompraPropuesta, factura, hoy, hora, !!f.kepler_gasto));
    if (ent && !ent.ok) {
      const nota = ent.motivos.join(' · ');
      // El reclamo no ocurrió: se suma el intento acá, para que la escalera avance y el motivo no se repita cada minuto.
      await anotar(f.id, { status: 'rechazado', note: nota }, true);
      r.rechazados++; r.fallas.push(`${etiqueta(f)}: ${nota}`);
      continue;
    }
    const e = ent?.ok ? ent.entregas : null;

    // (b) Reclamar: nadie más la está escribiendo (el estado y los intentos que leí siguen ahí).
    const reclamada = await dep.run(async (trx) => (await trx(TABLA)
      .where({ tenant_id: dep.tenantId, id: f.id, status: f.status, attempts: f.attempts })
      .update({ status: 'escribiendo', attempts: trx.raw('attempts + 1'), next_at: null, updated_at: trx.fn.now() })) === 1);
    if (!reclamada) continue;
    let solicitud: string | null = f.kepler_solicitud;
    // Lo que no se escribió por un dial cerrado de un escritor no gasta el intento: vuelve a los que tenía.
    const devolver = (nota: string): Promise<unknown> => anotar(f.id, {
      status: solicitud ? 'reintento' : 'confirmada', attempts: Math.max(0, Number(f.attempts)), next_at: null, note: nota,
    });
    try {
      // (c.1) La solicitud X-A-15. Si su marca ya está en el Kepler vivo, el escritor devuelve ese folio.
      if (!solicitud && e) {
        // `tope_alcance: 'acreedor'`: el tope del interruptor cuenta las solicitudes a ESE comercio, no las de toda la
        // Suite (los vales de PGP y las comisiones llevan la misma marca, `[CB.62.29]`).
        const rs = await dep.escritores.solicitudes.entregar({ ...e.solicitud, tope_dia: sw.tope_dia, tope_alcance: 'acreedor' });
        if (rs.estado === 'apagado') { await devolver(`Solicitud: ${rs.motivo}`); r.esperando++; continue; }
        if (rs.estado === 'en_duda') { await anotar(f.id, { status: 'en_duda', note: `Solicitud en duda: ${rs.motivo}` }); r.en_duda++; continue; }
        if (rs.estado === 'rechazado') { await anotar(f.id, { status: 'rechazado', note: `Solicitud: ${rs.motivo}` }); r.rechazados++; r.fallas.push(`${etiqueta(f)}: solicitud: ${rs.motivo}`); continue; }
        solicitud = rs.folio;
        await anotar(f.id, { kepler_solicitud: solicitud });
      }

      // (c.2) El gasto X-A-10: clona la solicitud, hace su póliza D y la deja en F. Si ya tiene gasto, lo devuelve.
      let gasto: string | null = f.kepler_gasto;
      if (!gasto && e && solicitud) {
        const rg = await dep.escritores.gastos.entregar({
          sucursal: e.sucursal, solicitud, fecha: e.gasto.fecha, capturadoEn: e.solicitud.capturadaEn,
          vale: `CB112 ${f.id.slice(0, 8)}`, tope_dia: sw.tope_dia, esperado: e.gasto.esperado,
        });
        if (rg.estado === 'apagado') { await devolver(`Gasto: ${rg.motivo}`); r.esperando++; continue; }
        if (rg.estado === 'en_duda') { await anotar(f.id, { status: 'en_duda', note: `Gasto en duda: ${rg.motivo}` }); r.en_duda++; continue; }
        if (rg.estado === 'rechazado') { await anotar(f.id, { status: 'reintento', note: `Solicitud ${solicitud} escrita; el gasto falló: ${rg.motivo}` }); r.rechazados++; r.fallas.push(`${etiqueta(f)}: gasto: ${rg.motivo}`); continue; }
        gasto = rg.folio;
        await anotar(f.id, { kepler_gasto: gasto });
      }

      // (c.3) El pago X-D-26, aplicado contra la CxP del gasto. ⭐ No puede pagar dos veces: el escritor exige saldo.
      if (!gasto) throw new Error('la compra llegó al pago sin gasto');
      const pago = e ? e.pagos[0] : pagoDelCargo((c as CompraPropuesta).compra!, (c as CompraPropuesta).banco);
      const rp = await dep.escritores.pagos.entregar({
        sucursal: conf.sucursal, fecha: pago.fecha, hora, referencia: pago.referencia, acreedor: conf.acreedor, importe: pago.importe,
        origen: { bank: pago.banco, account_label: pago.cuenta }, destino: null,
        facturas: [{ tipo: 10, subtipo: 1, folio: gasto, aplicado: pago.importe }],
      });
      if (rp.estado === 'rechazado') {
        await anotar(f.id, { status: 'reintento', note: `Gasto ${gasto} ${soloPago ? 'ya estaba en Kepler' : 'escrito'}; el pago falló: ${rp.motivo}` });
        r.rechazados++; r.fallas.push(`${etiqueta(f)}: pago: ${rp.motivo}`);
        continue;
      }
      await anotar(f.id, { status: 'escrito', kepler_pagos: rp.kepler.folios, written_at: ahora(), next_at: null,
        // DTJ5: lo que escribió sola lo dice también al final, para que quien revisa lo encuentre.
        note: soloPago ? `La Suite registró sólo el pago ${rp.kepler.folios.join(', ')}: el gasto ${gasto} ya estaba en Kepler` : `Escrita por la Suite${f.confirmed_by_name === QUIEN_AUTOMATICO ? ' sin confirmación de una persona (DTJ5): revisar el reparto' : ''}: solicitud ${solicitud}, gasto ${gasto}, pago ${rp.kepler.folios.join(', ')}` });
      r.escritos++;
    } catch (err) {
      // Un escritor que revienta sin decir qué pasó: el COMMIT pudo salir. No se reintenta sin buscar.
      await anotar(f.id, { status: 'en_duda', note: `Falló sin decir qué pasó (${(err as Error)?.message ?? err}): buscar en Kepler antes de reintentar` });
      r.en_duda++;
    }
  }
  return r;
}

// ── La lectura para la pantalla ────────────────────────────────────────────────────────────────────────────────

export interface ConfiguracionComprasTarjeta {
  /** El freno global (`KEPLER_COMPRAS_TARJETA`). */
  encendida: boolean;
  /** DTJ5: la propuesta completa se escribe sola (`KEPLER_COMPRAS_TARJETA_AUTO`). */
  automatico: boolean;
  sucursales_encendidas: string[];
  /** Las cuentas que ya pasaron a la Suite (DTJ3), con su fecha. */
  cuentas: { cuenta: string; desde: string }[];
}

export type CompraConEscritura = CompraPropuesta & { escritura: EscrituraCompraDto | null; no_se_escribe_sola: PorQueNoSeEscribeSola | null };

export interface EstadoComprasTarjeta extends Omit<PropuestaComprasTarjeta, 'compras'> {
  compras: CompraConEscritura[];
  configuracion: ConfiguracionComprasTarjeta;
  /** Cuántas hay en la bitácora de la ventana, por estado. */
  escrituras: Partial<Record<EstadoEscrituraCompra, number>>;
}

/** `GET finance/bank/compras-tarjeta` — la propuesta cruzada con la bitácora y los diales. Sólo lee. */
/**
 * `[CB.113]` Por qué una compra sin confirmar no se escribiría sola en la siguiente pasada. `null` = sí se escribe sola
 * (o, si le falta algo, se escribe cuando una persona lo resuelva). Es la misma decisión que `autoconfirmar` y que
 * `dialQueCierra`, dicha antes de que corra, para que la pantalla no cuente como trabajo de una persona —ni prometa
 * escribir— lo que la pasada va a dejar. Puro.
 *
 * Los diales se miran PRIMERO y también en la incompleta (la segunda auditoría: una compra sin factura en una cuenta que
 * captura Finanzas se le pedía a una persona, se confirmaba y se quedaba esperando un dial para siempre):
 *  - `cuenta_de_finanzas` · `antes_del_cambio` · `sucursal_apagada` (si la sucursal se sabe): la deja a Finanzas;
 * y sólo en la completa:
 *  - `apagada`: la escritura sola está apagada → la confirma una persona (se resuelve en la pantalla);
 *  - `vieja`: más de `DIAS_AUTOMATICO` días → la confirma una persona;
 *  - `factura_frenada`: la norma fiscal no deja usar su factura (se decide en Facturas fuera de norma);
 *  - `no_pasa`: no pasa la entrega que hace el escritor.
 */
export type PorQueNoSeEscribeSola = 'apagada' | 'sucursal_apagada' | 'cuenta_de_finanzas' | 'antes_del_cambio' | 'vieja' | 'factura_frenada' | 'no_pasa';

export function porQueNoSeEscribeSola(
  c: CompraPropuesta, factura: FacturaRecibida | null,
  ctx: { automatico: boolean; interruptores: ReadonlyMap<string, Interruptor>; cuentas: ReadonlyMap<string, string>; hoy: string },
): PorQueNoSeEscribeSola | null {
  if (c.estado !== 'por_confirmar' || !c.compra || !c.propuesta) return null;
  const desde = ctx.cuentas.get(t(c.cuenta));
  if (!desde) return 'cuenta_de_finanzas';
  if (c.fecha_banco < desde) return 'antes_del_cambio';
  // [CB.116] El pago va a la sucursal donde ya está el gasto, que puede no ser la de la tarjeta.
  const soloPago = c.propuesta.pago_de_gasto ?? null;
  const suc = soloPago?.sucursal ?? t(c.propuesta.sucursal?.valor);
  if (suc && !ctx.interruptores.get(suc)?.encendida) return 'sucursal_apagada';
  if (soloPago) return !ctx.automatico ? 'apagada' : c.fecha_banco < masDias(ctx.hoy, -DIAS_AUTOMATICO) ? 'vieja' : !factura ? 'no_pasa' : t(factura.freno) ? 'factura_frenada' : null;
  if (c.propuesta.pendientes.length) return null;
  if (!ctx.automatico) return 'apagada';
  if (c.fecha_banco < masDias(ctx.hoy, -DIAS_AUTOMATICO)) return 'vieja';
  if (factura && t(factura.freno)) return 'factura_frenada';
  const a = confirmacionAutomatica(c, factura, `${ctx.hoy}T12:00:00.000Z`);
  if (!a.ok) return 'no_pasa';
  const e = entregasDeLaCompra(c.compra, a.conf, contextoDeEntrega(c, factura, ctx.hoy, '12:00'));
  return e.ok ? null : 'no_pasa';
}

export async function leerEstado(
  dep: DependenciasCompras & { encendida: boolean; automatico?: boolean }, desde: string, hasta: string, hoy: string = hasta,
): Promise<EstadoComprasTarjeta> {
  return dep.run(async (trx) => {
    const existe = await tablaExiste(trx);
    const filas = existe ? await leerBitacora(trx, dep.tenantId, { desde, hasta }) : [];
    // Sólo las que siguen esperando cuentan como confirmación viva: una cedida ya no es de la Suite.
    const vivas = filas.filter((f) => f.status !== 'cedido');
    const p = await dep.leerCompras(trx, desde, hasta, new Map(vivas.map((f) => [f.statement_line_id, confirmacionDeFila(f)])));
    const interruptores = new Map(((await trx('commercial.kepler_push_switch').where({ tenant_id: dep.tenantId, tipo: TIPO_INTERRUPTOR })
      .select('sucursal', 'encendida', 'tope_dia')) as { sucursal: string; encendida: boolean; tope_dia: number | null }[])
      .map((x) => [t(x.sucursal), { encendida: !!x.encendida, tope_dia: x.tope_dia ?? null }]));
    const cuentas = existe ? ((await trx('finance.bank_accounts').where({ tenant_id: dep.tenantId }).whereNotNull('compras_tarjeta_kepler_desde')
      .select('account_label as cuenta', trx.raw(`to_char(compras_tarjeta_kepler_desde, 'YYYY-MM-DD') AS desde`))) as { cuenta: string; desde: string }[]) : [];
    const ctx = {
      automatico: !!dep.automatico && dep.encendida, interruptores, cuentas: new Map(cuentas.map((x) => [t(x.cuenta), x.desde])), hoy,
    };
    const porRenglon = new Map(filas.map((f) => [f.statement_line_id, f]));
    const escrituras: Partial<Record<EstadoEscrituraCompra, number>> = {};
    for (const f of filas) escrituras[f.status] = (escrituras[f.status] ?? 0) + 1;
    const compras: CompraConEscritura[] = [];
    for (const c of p.compras) {
      let porQue: PorQueNoSeEscribeSola | null = null;
      if (c.estado === 'por_confirmar' && c.propuesta && !porRenglon.has(c.id)) {
        // La factura sólo se lee para la completa (o la que sólo espera su pago): a la incompleta sólo se le miran los diales.
        const pf = c.propuesta.factura;
        const factura = pf.estado === 'una' && (!c.propuesta.pendientes.length || c.propuesta.pago_de_gasto) ? await dep.leerFactura(trx, pf.factura.uuid, pf.factura.usos ?? []) : null;
        porQue = porQueNoSeEscribeSola(c, factura, ctx);
        // [CB.116] Sin renglones que leer, la pasada no registra su pago: no se dice «en camino», se queda con una persona.
        const g = c.propuesta.pago_de_gasto;
        if (!porQue && g && !(await (dep.leerReparto ?? leerRepartoDelGasto)(trx, g.sucursal, g.gasto, c.importe)).length) porQue = 'no_pasa';
      }
      compras.push({ ...c, escritura: porRenglon.has(c.id) ? dtoDeFila(porRenglon.get(c.id) as FilaCompraKepler) : null, no_se_escribe_sola: porQue });
    }
    return {
      ...p,
      compras,
      configuracion: {
        encendida: dep.encendida, automatico: !!dep.automatico,
        sucursales_encendidas: [...interruptores].filter(([, x]) => x.encendida).map(([s]) => s).sort(), cuentas,
      },
      escrituras,
    };
  });
}

/**
 * La factura recibida de ingreso con ese UUID, **con lo que la norma fiscal dice de ella** (`freno`), sus cruces si es de
 * peaje y `[CB.114]` **los gastos vivos que ya la usan** (`usos`), leídos en el momento.
 *
 * ⛔ Si sirve para registrar el gasto no se decide aquí con un `estatus_sat <> …` escrito a mano (`[PGP.230]`): lo
 * decide `normaFiscalDelCfdi` por `leerFrenosDelRegistro` (uso «gasto», con las decisiones de Contabilidad), y
 * `entregasDeLaCompra` se niega si trae freno. Una cancelada, por eso, se LEE y se dice por qué no sirve, en vez de
 * desaparecer como «no está en las facturas recibidas».
 *
 * `fiscal.cfdis` guarda las recibidas en MAYÚSCULAS y la Suite en minúsculas: igualdad con las dos variantes, que usa
 * el índice `(tenant_id, uuid)` (con `lower(uuid)` recorría las 455 mil facturas, `[PGP.123]`).
 */
export async function leerFacturaRecibida(
  db: Db, tenantId: string, uuid: string, diaDelCfdi: string, hoy: string, usosYaLeidos?: FacturaRecibida['usos'],
): Promise<FacturaRecibida | null> {
  const u = t(uuid).toLowerCase();
  if (!UUID.test(u)) return null;
  const r = (await db.raw(`
    SELECT c.uuid::text AS uuid, upper(btrim(c.emisor_rfc)) AS rfc, c.total::float AS total, ${diaDelCfdi} AS fecha,
           btrim(coalesce(c.serie, '')) AS serie, btrim(coalesce(c.folio, '')) AS folio, btrim(coalesce(c.forma_pago, '')) AS forma_pago, c.xml
      FROM fiscal.cfdis c
     WHERE c.tenant_id = ? AND c.uuid = ANY(?::text[]) AND c.rol = 'recibidas' AND c.tipo_comprobante = 'I'`,
  [tenantId, [u, u.toUpperCase()]])).rows as (FacturaRecibida & { xml: string | null })[];
  if (r.length !== 1) return null;
  const { xml, ...f } = r[0];
  const cruces = crucesDelXml(xml);
  const usos = usosYaLeidos ?? (await leerUsosDeFacturas(db, tenantId, [f], null)).usos.get(u) ?? [];
  const freno = (await leerFrenosDelRegistro(db, tenantId, [u], 'gasto', hoy)).get(u) ?? null;
  return {
    ...f, total: Number(f.total), freno: freno ? textoDelFrenoDelRegistro(freno) : null,
    ...(cruces.length ? { cruces } : {}), usos,
  };
}
