import { ivaProporcional } from '../../payment-calendar/kepler-pago/pago-kepler.armador';
import type { PolizaKepler } from '../../shared/kepler-contable';
import { CAPTURISTA_SUITE, type PlanComisionesKepler, type RenglonDescarga } from '../comisiones-kepler/comisiones-kepler.armador';

/**
 * `[CB.111]` — **Las compras con la tarjeta empresarial (gasolina y casetas), de la descarga del banco al idioma
 * de Kepler, sin tocar Kepler.**
 *
 * Plan: [`FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md).
 * Capa C1: funciones puras. Quien escribe (C2) lee lo vivo —la historia de la tarjeta, el catálogo, las facturas,
 * la plantilla del acreedor— y le pasa aquí los datos; esto devuelve QUÉ se propone, QUÉ documentos van o POR QUÉ no.
 *
 * ── Lo que Finanzas captura hoy a mano (medido en `kepler_ods` el 2026-12-07, 202 gastos de una sola compra) ──
 *   · una solicitud `X-A-15` que espeja al gasto (80 de 80: mismo total y acreedor; `Sol`, estado `F`);
 *   · un gasto `X-A-10` al **acreedor del comercio**: `c14` (IVA) en **cero** —los renglones de combustible y
 *     casetas van sin desglose de IVA en 465 de 471—, `c16` el total, y un renglón `kdm6` por parte del reparto
 *     (cuenta, texto, concepto, proyecto, departamento) cuya suma es el total (202 de 202);
 *   · su póliza `D`: abono al acreedor (201 o 203, el de su último gasto) por el total, y un cargo por parte;
 *   · un pago `X-D-26` con referencia «TARJETA» desde la cuenta de la tarjeta (202 de 202), con la fecha del renglón
 *     del banco (182 de 202) y póliza `E` 201/102 — **siempre 201, aunque el gasto abone 203** (136 de 240). Es lo
 *     que hace Kepler; se copia y se reporta a Contabilidad, no se corrige aquí.
 *
 * ⛔⛔ **El reparto entre departamentos NO se deriva** (`[CB.110.1]`): lo decide la unidad y el viaje, que ninguna
 * fuente trae, y lo mejor acierta el 71 %. **DTJ5 (Edgar, 2026-12-07):** la Suite arma la compra entera y PROPONE el
 * último reparto de esa tarjeta y ese comercio; una persona lo confirma o lo cambia, y sólo entonces se arma el
 * plan. Este armador **nunca** convierte una propuesta en un plan: el plan sale únicamente de una confirmación.
 *
 * ⛔ Fuera de este armador (se declaran, no se adivinan):
 *  - las compras que no son combustible ni casetas (internet, mobiliario, mantenimiento): llevan IVA y otra cuenta,
 *    y las sigue capturando Finanzas (`fuera_del_frente`);
 *  - el candado contra lo que Finanzas ya capturó: es el de las comisiones (`cruzarConKepler`), y lo corre C2;
 *  - cuántos días espera una compra a su factura antes de pedir confirmación «sin factura»: DTJ1, política de C2;
 *  - folios, números de póliza y acumulados: los resuelve el escritor de `[CB.62]`, igual que en comisiones.
 */

/** El renglón que el banco imprime por cada compra con la tarjeta (407 de 407 en noviembre). */
const ES_COMPRA = /^COMPRA - DISPOSICION POR POS\b/i;
const IMPORTE_DEL_CONCEPTO = /\bpor \(([\d,]+\.\d{2})\)/i;
const COMERCIO = /\bmxn en (.+?)\s*\|/i;
const FECHA_DEL_CONCEPTO = /\|\s*(\d{1,2})([a-z]{3})(\d{4})\b/i;
const RFC = /\bRFC\s+([A-ZÑ&]{3,4})\s?(\d{6})\s?([A-Z0-9]{3})\b/i;
// «… RFC XXX 000000XX0 Tarjeta <16 dígitos> | Recibo # …» (496 de 504 renglones; los otros 8 no traen RFC ni tarjeta).
const TARJETA = /\bTarjeta\s+\d{8,15}(\d{4})\b/i;
const MESES: Record<string, string> = { ene: '01', feb: '02', mar: '03', abr: '04', may: '05', jun: '06', jul: '07', ago: '08', sep: '09', oct: '10', nov: '11', dic: '12' };

const DIA = 86_400_000;
const cent = (n: number): number => Math.round(Number(n) * 100);
const t = (v: unknown): string => String(v ?? '').trim();
const ddmmaaaa = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const diasEntre = (a: string, b: string): number => (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DIA;

/** Una compra con la tarjeta, leída de su renglón. ⛔ De la tarjeta se guardan los últimos 4 dígitos, nunca el número. */
export interface CompraTarjeta {
  /** El renglón de la descarga (`finance.bank_statement_lines`). */
  id: string;
  /** `account_label` de la cuenta = `kdm1.c45` del pago. */
  cuenta: string;
  /** `YYYY-MM-DD`: el día en que el banco la cargó. */
  fechaBanco: string;
  /** `YYYY-MM-DD`: el día de la compra que trae el concepto («10nov2026»), o el del banco si no lo trae. */
  fechaCompra: string;
  /** Con qué se supo `fechaCompra`: el comentario del gasto dice cuál, para no afirmar un día que nadie leyó. */
  fechaDe: 'concepto' | 'banco';
  importe: number;
  /** El RFC del comercio, como lo imprime el banco. */
  rfc: string;
  /** Últimos 4 dígitos de la tarjeta. */
  tarjeta: string;
  /** El nombre del comercio en el concepto (sólo para mostrar y para el comentario). */
  comercio: string;
}

export type LecturaCompra = { ok: true; compra: CompraTarjeta } | { ok: false; id: string; motivo: string };

/**
 * Lee la compra de su renglón. `null` si el renglón no es una compra con la tarjeta; `ok: false` si lo es pero le
 * falta algo para resolverla (medido: el RFC falta en 7 de 407). Fail-closed: nada se completa con un supuesto.
 *
 * ⭐ La fecha del concepto es la de la compra y el banco la carga al día siguiente (199 de 199). Sólo se acepta un día
 * entre 0 y 7 antes del cargo; otra cosa es un renglón raro, y entonces se usa el día del banco y se declara.
 */
export function compraDeTarjeta(r: Pick<RenglonDescarga, 'id' | 'cuenta' | 'fecha' | 'concepto' | 'entra' | 'sale'>): LecturaCompra | null {
  const c = String(r.concepto ?? '').replace(/\s+/g, ' ').trim();
  if (!ES_COMPRA.test(c)) return null;
  const no = (motivo: string): LecturaCompra => ({ ok: false, id: r.id, motivo });
  if (!(r.sale > 0) || r.entra > 0) return no('el renglón no es un cargo: una devolución no se escribe como compra');
  const imp = IMPORTE_DEL_CONCEPTO.exec(c);
  if (imp && Math.abs(cent(Number(imp[1].replace(/,/g, ''))) - cent(r.sale)) > 0) {
    return no(`el concepto dice ${imp[1]} y el banco cargó ${r.sale.toFixed(2)}`);
  }
  const rfc = RFC.exec(c);
  if (!rfc) return no('el renglón no trae el RFC del comercio');
  const tj = TARJETA.exec(c);
  if (!tj) return no('el renglón no trae la tarjeta');
  let fechaCompra = r.fecha;
  let fechaDe: CompraTarjeta['fechaDe'] = 'banco';
  const f = FECHA_DEL_CONCEPTO.exec(c);
  const mes = f ? MESES[f[2].toLowerCase()] : undefined;
  if (f && mes) {
    const dia = `${f[3]}-${mes}-${f[1].padStart(2, '0')}`;
    const d = diasEntre(r.fecha, dia);
    if (Number.isFinite(d) && new Date(`${dia}T00:00:00Z`).toISOString().slice(0, 10) === dia && d >= 0 && d <= 7) {
      fechaCompra = dia;
      fechaDe = 'concepto';
    }
  }
  return {
    ok: true,
    compra: {
      id: r.id, cuenta: t(r.cuenta), fechaBanco: r.fecha, fechaCompra, fechaDe, importe: cent(r.sale) / 100,
      rfc: `${rfc[1]}${rfc[2]}${rfc[3]}`.toUpperCase(), tarjeta: tj[1], comercio: t(COMERCIO.exec(c)?.[1]).toUpperCase(),
    },
  };
}

/** El valor más votado, con cuánta evidencia lo dice. */
export interface Voto { valor: string; evidencia: number; de: number }

/**
 * La moda de cada llave, con su evidencia. **Un empate en la cima no propone nada**: el empate es la señal.
 * Sirve para proponer, nunca para escribir sin confirmación. Medido dejando fuera el caso (2026-12-07, 340
 * compras): la tarjeta acierta la sucursal **95.8 %** y el RFC acierta el acreedor **97.6 %**; ni la unanimidad
 * llega a cero errores (tarjeta→sucursal unánime con 3 o más casos: 6 de 232 mal), por eso la persona confirma.
 */
export function votos(historia: readonly { llave: string; valor: string }[]): Map<string, Voto> {
  const cuenta = new Map<string, Map<string, number>>();
  for (const h of historia) {
    const k = t(h.llave), v = t(h.valor);
    if (!k || !v) continue;
    const m = cuenta.get(k) ?? cuenta.set(k, new Map()).get(k)!;
    m.set(v, (m.get(v) ?? 0) + 1);
  }
  const out = new Map<string, Voto>();
  for (const [k, m] of cuenta) {
    const orden = [...m.entries()].sort((a, b) => b[1] - a[1]);
    if (orden.length > 1 && orden[0][1] === orden[1][1]) continue;
    out.set(k, { valor: orden[0][0], evidencia: orden[0][1], de: [...m.values()].reduce((s, n) => s + n, 0) });
  }
  return out;
}

/** Una factura recibida (`fiscal.cfdis`, rol recibidas, no cancelada). */
export interface FacturaRecibida { uuid: string; rfc: string; total: number; fecha: string; serie?: string; folio?: string }

/**
 * Cuánto pueden diferir la compra y su factura. Medido sobre las 400 compras con RFC de noviembre: al centavo y ±3
 * días, **298 tienen una sola candidata**, 32 dos o más y 70 ninguna; abrir a ±$1 y ±10 días no gana unívocas
 * (268) y dobla las ambiguas (65), porque muchas cargas son de importe redondo.
 */
export const TOLERANCIA_FACTURA = { centavos: 1, dias: 3 } as const;

export type FacturaDeLaCompra =
  | { estado: 'una'; factura: FacturaRecibida }
  | { estado: 'ninguna' }
  | { estado: 'varias'; candidatas: FacturaRecibida[] };

/**
 * La factura de cada compra, **uno a uno**: mismo emisor (el RFC del concepto), importe al centavo, ±3 días de la
 * compra. Una factura que podría ser de dos compras no es de ninguna: las dos quedan «varias» y la persona elige.
 */
export function facturasDeLasCompras(compras: readonly CompraTarjeta[], facturas: readonly FacturaRecibida[]): Map<string, FacturaDeLaCompra> {
  const cand = new Map<string, FacturaRecibida[]>();
  const reclamada = new Map<string, number>();
  for (const c of compras) {
    const xs = facturas.filter((f) => t(f.rfc).toUpperCase() === c.rfc && Math.abs(cent(f.total) - cent(c.importe)) <= TOLERANCIA_FACTURA.centavos
      && Math.abs(diasEntre(t(f.fecha).slice(0, 10), c.fechaCompra)) <= TOLERANCIA_FACTURA.dias);
    cand.set(c.id, xs);
    for (const f of xs) reclamada.set(f.uuid, (reclamada.get(f.uuid) ?? 0) + 1);
  }
  const out = new Map<string, FacturaDeLaCompra>();
  for (const c of compras) {
    const xs = cand.get(c.id) ?? [];
    if (!xs.length) out.set(c.id, { estado: 'ninguna' });
    else if (xs.length === 1 && reclamada.get(xs[0].uuid) === 1) out.set(c.id, { estado: 'una', factura: xs[0] });
    else out.set(c.id, { estado: 'varias', candidatas: xs });
  }
  return out;
}

/**
 * Los conceptos de gasto que este frente escribe: combustible y casetas, que Kepler lleva sin desglose de IVA.
 * Medido en los renglones de las compras con tarjeta de noviembre (cuenta | concepto | texto, sin IVA / con IVA):
 * 078 201/4 · 514 150/0 · 121 61/0 · 123 32/0 · 122 15/0 · 147 5/2 · 038 1/0. Cada concepto trae siempre la misma
 * cuenta y el mismo texto. Lo demás que se paga con la tarjeta (internet, mobiliario, aceites, hotel) lleva IVA y
 * otra cuenta: no es de este frente.
 */
export interface ConceptoDelFrente { concepto: string; cuenta: string; texto: string }
export const CONCEPTOS_DEL_FRENTE: readonly ConceptoDelFrente[] = [
  { concepto: '078', cuenta: '611-006', texto: 'COMBUSTIBLES VENTAS.' },
  { concepto: '514', cuenta: '514-002', texto: 'COMBUSTIBLE TRASPASO MERCANCIA' },
  { concepto: '121', cuenta: '514-002', texto: 'COMBUSTIBLE ARRASTRE COMPRAS.' },
  { concepto: '123', cuenta: '602-004', texto: 'CASETAS ENTREGA MERCANCIA.' },
  { concepto: '122', cuenta: '514-003', texto: 'CASETAS ARRASTRE COMPRAS.' },
  { concepto: '147', cuenta: '602-004', texto: 'CASETAS ADMINISTRACION.' },
  { concepto: '038', cuenta: '602-003', texto: 'COMBUSTIBLE LOGISTICOS ADMINIS' },
];

/** Una parte del reparto del gasto: un renglón `kdm6` y un cargo de la póliza. */
export interface ParteReparto { concepto: string; cuenta: string; texto: string; proyecto: string; departamento: string; importe: number }

/** Un gasto que Finanzas ya capturó por una compra con la tarjeta, con su reparto. Lo lee C2. */
export interface GastoAnterior {
  sucursal: string;
  folio: string;
  /** `YYYY-MM-DD` del gasto. */
  fecha: string;
  tarjeta: string;
  acreedor: string;
  total: number;
  partes: ParteReparto[];
}

/**
 * Reparte un importe en partes proporcionales a `pesos`, al centavo: la suma da exacto el importe y el centavo que
 * sobra va a las partes con mayor residuo (la primera, en empate). `null` si los pesos no suman algo positivo.
 */
export function repartirImporte(pesos: readonly number[], importe: number): number[] | null {
  const total = pesos.reduce((s, p) => s + (p > 0 ? p : 0), 0);
  if (!(total > 0) || pesos.some((p) => !(p > 0))) return null;
  const objetivo = cent(importe);
  const crudos = pesos.map((p) => (objetivo * p) / total);
  const base = crudos.map((x) => Math.floor(x));
  let falta = objetivo - base.reduce((s, x) => s + x, 0);
  const orden = crudos.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of orden) { if (falta <= 0) break; base[i]++; falta--; }
  return base.map((c) => c / 100);
}

/** El reparto que se propone y de qué gasto salió (para que la persona vea en qué se basa). */
export interface RepartoPropuesto { partes: ParteReparto[]; de: { sucursal: string; folio: string; fecha: string } }

/**
 * **DTJ5:** el último reparto que Finanzas le dio a esa tarjeta y ese comercio, llevado al importe de esta compra en
 * las mismas proporciones. `null` si la pareja no tiene historia: entonces la persona lo elige desde cero.
 */
export function repartoPropuesto(compra: Pick<CompraTarjeta, 'tarjeta' | 'importe'>, acreedor: string, anteriores: readonly GastoAnterior[]): RepartoPropuesto | null {
  const ultimo = anteriores
    .filter((g) => g.tarjeta === compra.tarjeta && g.acreedor === acreedor && g.partes.length > 0)
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.folio < b.folio ? 1 : -1))[0];
  if (!ultimo) return null;
  const importes = repartirImporte(ultimo.partes.map((p) => p.importe), compra.importe);
  if (!importes) return null;
  return { partes: ultimo.partes.map((p, i) => ({ ...p, importe: importes[i] })), de: { sucursal: ultimo.sucursal, folio: ultimo.folio, fecha: ultimo.fecha } };
}

/** Lo que la Suite propone de una compra, y lo que falta que una persona decida. */
export interface PropuestaCompra {
  compra: CompraTarjeta;
  sucursal: Voto | null;
  acreedor: Voto | null;
  factura: FacturaDeLaCompra;
  reparto: RepartoPropuesto | null;
  /** En palabras: lo que la persona tiene que elegir porque la Suite no lo sabe. Vacío = sólo confirmar. */
  pendientes: string[];
}

/**
 * Arma la propuesta: sucursal por la tarjeta, acreedor por el RFC, factura uno a uno y el último reparto de la
 * pareja. Lo que no se sabe queda en `pendientes`, con su porqué; nada se rellena.
 */
export function proponerCompra(
  compra: CompraTarjeta,
  ctx: { sucursalDeTarjeta: ReadonlyMap<string, Voto>; acreedorDeRfc: ReadonlyMap<string, Voto>; factura: FacturaDeLaCompra; anteriores: readonly GastoAnterior[] },
): PropuestaCompra {
  const pendientes: string[] = [];
  const sucursal = ctx.sucursalDeTarjeta.get(compra.tarjeta) ?? null;
  if (!sucursal) pendientes.push(`la tarjeta ••${compra.tarjeta} no tiene historia que diga su sucursal: elegirla`);
  const acreedor = ctx.acreedorDeRfc.get(compra.rfc) ?? null;
  if (!acreedor) pendientes.push('el RFC del comercio no tiene acreedor en Kepler: darlo de alta o elegirlo');
  if (ctx.factura.estado === 'varias') pendientes.push(`hay ${ctx.factura.candidatas.length} facturas posibles: elegir la de esta compra`);
  if (ctx.factura.estado === 'ninguna') pendientes.push('la factura del comercio no ha llegado: esperarla o confirmar «sin factura»');
  const reparto = acreedor ? repartoPropuesto(compra, acreedor.valor, ctx.anteriores) : null;
  if (!reparto) pendientes.push('esta tarjeta y este comercio no tienen un reparto anterior: repartir el gasto');
  else if (reparto.partes.some((p) => !esDelFrente(p))) pendientes.push('el reparto anterior no es de combustible ni casetas: esta compra la captura Finanzas');
  return { compra, sucursal, acreedor, factura: ctx.factura, reparto, pendientes };
}

const esDelFrente = (p: Pick<ParteReparto, 'concepto' | 'cuenta' | 'texto'>): boolean =>
  CONCEPTOS_DEL_FRENTE.some((c) => c.concepto === t(p.concepto) && c.cuenta === t(p.cuenta) && c.texto === t(p.texto));

/** Lo que una persona confirmó de una compra (DTJ5). Sin esto no hay plan. */
export interface ConfirmacionCompra {
  /** El `id` de la compra (renglón de la descarga) que confirma. */
  compra: string;
  sucursal: string;
  acreedor: string;
  partes: ParteReparto[];
  /** La factura que ampara la compra, o la declaración expresa de que no la tiene. */
  factura: { uuid: string } | 'sin_factura';
  /** La unidad, si la persona la sabe (texto libre, va al comentario `c24`). Opcional: no se pide teclear nada. */
  unidad?: string;
  confirmadaPor: string;
  /** ISO 8601. */
  confirmadaEn: string;
}

/**
 * Lo que Kepler ya tiene del acreedor del comercio, de sus últimos documentos capturados a mano. Lo lee C2 en
 * vivo, con la MODA (como en comisiones: estos campos son texto tecleado y están llenos de dedazos).
 */
export interface PlantillaCompraTarjeta {
  /** `kdm1.c10`: el acreedor del comercio (`G…`). */
  acreedor: string;
  /** `kdm1.c32`–`c35` del pago: nombre y domicilio del acreedor. */
  nombre: string;
  domicilio: [string, string, string];
  /** El abono del acreedor en la póliza del gasto, como lo trae su último gasto: `201` o `203`. */
  cuentaAcreedor: string;
  /** `kdm1.c30` del gasto (área). */
  areaGasto: string;
  /** `kdm1.c48` del gasto y del pago: texto libre que Finanzas pone; se copia, no se interpreta. */
  textoGasto: string;
  textoPago: string;
  /** `kdm1.c90` del gasto (por tarjeta acierta 182 de 197). Semántica NO MEDIDA: se copia, no se interpreta. */
  claseGasto: string;
  /** `kdm1.c12` del pago (catálogo `kdxv`; por sucursal: 182 de 200). */
  conceptoPago: string;
  /** `kdm1.c85` del pago: el banco de la cuenta (los 3 primeros dígitos de la CLABE; 197 de 202). */
  bancoPago: string;
}

export type ResultadoCompra = { ok: true; plan: PlanComisionesKepler } | { ok: false; fueraDelFrente: boolean; motivos: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Arma solicitud, gasto y pago de UNA compra (DTJ2: una compra = un gasto) a partir de su **confirmación**, o dice
 * por qué no. Fail-closed: un motivo basta. La forma de cada documento es la que Finanzas captura hoy (ver arriba),
 * en el mismo tipo de plan que las comisiones, para que la escriba el mismo escritor (`[CB.62]`, ADR-056).
 */
export function armarCompraTarjeta(compra: CompraTarjeta, conf: ConfirmacionCompra, p: PlantillaCompraTarjeta): ResultadoCompra {
  const motivos: string[] = [];
  if (conf.compra !== compra.id) motivos.push(`La confirmación es de la compra ${conf.compra} y no de ${compra.id}`);
  if (!t(conf.confirmadaPor)) motivos.push('La confirmación no dice quién la dio');
  if (!Number.isFinite(Date.parse(conf.confirmadaEn))) motivos.push(`La confirmación no tiene fecha válida «${conf.confirmadaEn}»`);
  if (!/^\d{2}$/.test(conf.sucursal)) motivos.push(`Sucursal Kepler inválida «${conf.sucursal}»`);
  if (!/^G/.test(t(conf.acreedor))) motivos.push(`El acreedor «${conf.acreedor || '(vacío)'}» no es un acreedor de gasto (G…)`);
  if (t(p.acreedor) !== t(conf.acreedor)) motivos.push(`La plantilla es del acreedor ${p.acreedor} y la compra se confirmó a ${conf.acreedor}`);
  for (const k of ['nombre', 'conceptoPago', 'claseGasto', 'bancoPago'] as const) {
    if (!t(p[k])) motivos.push(`La plantilla del acreedor no trae ${k}: no se copia de otro`);
  }
  if (!['201', '203'].includes(t(p.cuentaAcreedor))) motivos.push(`La cuenta del acreedor «${p.cuentaAcreedor || '(vacía)'}» no es 201 ni 203`);
  if (!t(compra.cuenta)) motivos.push('La compra no trae la cuenta de la tarjeta');
  if (conf.factura !== 'sin_factura' && !UUID.test(t(conf.factura?.uuid))) motivos.push(`La factura «${t((conf.factura as { uuid?: string })?.uuid) || '(vacía)'}» no es un UUID`);
  if (t(conf.unidad).length > 60) motivos.push('La unidad pasa de 60 caracteres (el comentario de Kepler)');
  if (!conf.partes?.length) motivos.push('El reparto no tiene partes');
  let fuera = false;
  for (const [i, x] of (conf.partes ?? []).entries()) {
    if (!esDelFrente(x)) { fuera = true; motivos.push(`La parte ${i + 1} (${t(x.cuenta)} · ${t(x.concepto)}) no es combustible ni casetas: la captura Finanzas`); }
    if (!t(x.proyecto) || !t(x.departamento)) motivos.push(`La parte ${i + 1} no trae proyecto y departamento`);
    if (!(cent(x.importe) > 0)) motivos.push(`La parte ${i + 1} no tiene importe positivo`);
  }
  const suma = (conf.partes ?? []).reduce((s, x) => s + cent(x.importe), 0);
  if (conf.partes?.length && suma !== cent(compra.importe)) motivos.push(`El reparto suma ${(suma / 100).toFixed(2)} y la compra es de ${compra.importe.toFixed(2)}`);
  if (motivos.length) return { ok: false, fueraDelFrente: fuera, motivos };

  const total = cent(compra.importe) / 100;
  const ref = conf.factura === 'sin_factura' ? 'SIN FACTURA' : conf.factura.uuid.replace(/-/g, '').slice(-8).toLowerCase();
  const comentario = (t(conf.unidad) || `TARJETA ${compra.tarjeta} ${compra.fechaDe === 'concepto' ? 'COMPRA' : 'CARGO'} ${ddmmaaaa(compra.fechaCompra)}`).toUpperCase().slice(0, 60);
  const cabecera: Record<string, string | number> = {
    c9: compra.fechaCompra, c18: compra.fechaCompra, c7: 'PESOS', c10: p.acreedor, c11: ref, c14: 0, c16: total, c22: compra.rfc,
    c24: comentario, c30: t(p.areaGasto), c32: p.nombre, c48: t(p.textoGasto), c67: CAPTURISTA_SUITE,
  };
  const renglones = conf.partes.map((x, i) => ({
    c7: i + 1, c8: t(x.cuenta), c9: t(x.texto), c10: 'C', c11: cent(x.importe) / 100, c12: t(x.concepto), c13: t(x.proyecto), c16: t(x.departamento),
  }));
  const asiento = (c3: string, c4: 'C' | 'A', importe: number, c6: string, c7: string, extra: Record<string, string | number> = {}): Record<string, string | number> =>
    ({ c3, c4, c5: importe, c9: importe, c6, c7, ...extra });
  const polizaGasto: PolizaKepler = {
    tipo: 'D', fecha: compra.fechaCompra,
    renglones: [
      asiento(t(p.cuentaAcreedor), 'A', total, p.nombre, ref),
      ...renglones.map((r) => asiento(String(r.c8), 'C', Number(r.c11), String(r.c9), ref, { c13: String(r.c16), c20: String(r.c12), c21: String(r.c13) })),
    ].map((r, i) => ({ c10: i + 1, ...r })),
  };
  const { c81, c82 } = ivaProporcional([{ aplicado: total, iva: 0, ieps: 0, total }]);
  const REF_PAGO = 'TARJETA';
  return {
    ok: true,
    plan: {
      solicitud: { kdm1: { ...cabecera, c31: 'Sol', c43: 'F' }, kdm6: renglones },
      gasto: {
        kdm1: { ...cabecera, c31: 'Gas', c36: 'A', c37: 15, c38: 1, c42: total, c43: 'N', c90: t(p.claseGasto) },
        kdm6: renglones.map((r) => ({ ...r })),
        kdxe: { c2: p.acreedor, c3: 'A', c4: 10, c5: 1, c7: compra.fechaCompra, c8: 'PESOS', c10: compra.fechaCompra, c11: total, c13: 0, c16: ref, c17: total, c20: 0, c28: 'X', c29: 'A' },
        poliza: polizaGasto,
      },
      pagos: [{
        cargo: compra.id,
        kdm1: {
          c9: compra.fechaBanco, c7: 'PESOS', c10: p.acreedor, c11: REF_PAGO, c12: t(p.conceptoPago), c16: total, c42: total, c43: 'N', c31: 'Tra',
          c45: t(compra.cuenta), c48: t(p.textoPago), c85: t(p.bancoPago), c32: p.nombre, c33: t(p.domicilio[0]), c34: t(p.domicilio[1]), c35: t(p.domicilio[2]),
          c67: CAPTURISTA_SUITE, c81, c82,
        },
        kdxe: { c2: p.acreedor, c3: 'D', c4: 26, c5: 1, c7: compra.fechaBanco, c8: 'PESOS', c11: total, c16: REF_PAGO, c17: total, c18: t(p.conceptoPago), c20: 0, c22: t(compra.cuenta), c28: 'X', c29: 'C' },
        kdxf: { c1: conf.sucursal, c2: p.acreedor, c3: compra.fechaBanco, c4: 26, c5: 1, c7: 10, c8: 1, c10: total, c11: total },
        poliza: {
          tipo: 'E', fecha: compra.fechaBanco,
          renglones: [asiento('201', 'C', total, p.nombre, REF_PAGO), asiento('102', 'A', total, p.nombre, REF_PAGO)].map((r, i) => ({ c10: i + 1, ...r })),
        },
      }],
      total,
      iva: 0,
    },
  };
}
