import { createHash } from 'node:crypto';

import type { DatosSolicitudKepler } from '../../expense-proofs/solicitud-kepler/solicitud-kepler.armador';
import type { RenglonDescarga } from '../comisiones-kepler/comisiones-kepler.armador';
import type { PagoDeCargo } from '../comisiones-kepler/comisiones-kepler.escritor';
import {
  cruceDeLaCompra, gastoPorPagar, gastoPrevioDe, gastosParecidos, textoDelGastoPrevio, TOLERANCIA_FACTURA,
  type CruceDeCaseta, type DocumentoDeKepler, type FacturaDeLaCompra, type GastoPorPagar, type UsoDeFactura,
} from './compras-tarjeta.facturas';

// La regla de las facturas vive en su archivo (`[CB.114]`); quien ya la importaba de aquí la sigue encontrando.
export { facturasDeLasCompras, TOLERANCIA_FACTURA, type FacturaDeLaCompra } from './compras-tarjeta.facturas';

/**
 * `[CB.111]` `[CB.112]` — **Las compras con la tarjeta empresarial (gasolina y casetas), de la descarga del banco a
 * las entregas que ya saben escribir en Kepler, sin tocar Kepler.**
 *
 * Plan: [`FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md).
 * Funciones puras. Quien escribe (C2) lee lo vivo —la historia de la tarjeta, las facturas, la confirmación— y le
 * pasa aquí los datos; esto devuelve QUÉ se propone, QUÉ se le entrega a cada escritor o POR QUÉ no.
 *
 * ── Lo que Finanzas captura hoy a mano (medido en `kepler_ods` el 2026-12-07, 202 gastos de una sola compra) ──
 *   · una solicitud `X-A-15` que espeja al gasto (80 de 80: mismo total y acreedor);
 *   · un gasto `X-A-10` al **acreedor del comercio**, **sin IVA** —los renglones de combustible y casetas van sin
 *     desglose en 465 de 471—, con un renglón por parte del reparto (concepto, proyecto, departamento) que suma el
 *     total (202 de 202);
 *   · un pago `X-D-26` con referencia «TARJETA» desde la cuenta de la tarjeta (202 de 202), con la fecha del cargo
 *     (182 de 202). Su póliza carga 201 aunque el gasto abone 203 (136 de 240): lo hace Kepler, se reporta.
 *
 * ── Por qué NO se escribe con un plan propio (ADR-056, la lección de `[CB.62.4]`) ─────────────────────────────
 * Las comisiones armaron primero `kdm1`, `kdxe` y pólizas a mano, y su plan no ponía el `kdm5` de 2,194 de 2,194
 * pagos. Los tres documentos ya tienen escritor medido contra el Kepler vivo —`KeplerSolicitudGastoSinkAdapter`,
 * `KeplerGastoSinkAdapter` y `KeplerPagoSinkAdapter`—, y ellos sacan del catálogo del servidor lo que es suyo: la
 * cuenta del concepto (`kdco`), el nombre y RFC del acreedor, el concepto de pago, la póliza y los acumulados. Así
 * que aquí se arma sólo lo que nadie más sabe: **qué compra va, a qué sucursal y acreedor, con qué reparto y qué
 * factura**, en la forma de sus tres entregas (`entregasDeLaCompra`).
 *
 * ⛔⛔ **El reparto entre departamentos NO se deriva** (`[CB.110.1]`): lo decide la unidad y el viaje, que ninguna
 * fuente trae. **DTJ5 (Edgar, 2026-12-07):** la Suite arma la compra entera y PROPONE el reparto más frecuente de
 * esa tarjeta y ese comercio (`repartoPropuesto`); una persona lo confirma o lo cambia. **Nada se entrega sin esa
 * confirmación**: `entregasDeLaCompra` sólo recibe una `ConfirmacionCompra`, nunca una propuesta.
 *
 * ⛔ Fuera de aquí (se declaran, no se adivinan):
 *  - las compras que no son combustible ni casetas (internet, mobiliario, mantenimiento): llevan IVA y otra cuenta,
 *    y las sigue capturando Finanzas (`fueraDelFrente`);
 *  - el candado contra lo que Finanzas ya capturó: es el de las comisiones (`cruzarConKepler`), y lo corre C2;
 *  - cuántos días espera una compra a su factura antes de pedir confirmación «sin factura»: DTJ1, política de C2.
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
export interface FacturaRecibida {
  uuid: string; rfc: string; total: number; fecha: string; serie?: string; folio?: string;
  /**
   * `[CB.112]` Lo que la norma fiscal dice que DETIENE registrar un gasto con esta factura (`leerFrenosDelRegistro`,
   * uso «gasto»: cancelada, emitida, S01 o régimen sin la firma de Contabilidad), en llano; `null` o ausente = se
   * puede. ⛔ Si una factura sirve no lo decide este archivo: lo decide `normaFiscalDelCfdi` (anexo NF §3).
   */
  freno?: string | null;
  /** La forma de pago SAT de la factura («28» débito, «04» crédito, «01» efectivo, «99» por definir). */
  forma_pago?: string | null;
  /** `[CB.114]` Los cruces de una factura de peaje (la concesionaria junta varios). Sólo de lectura: no viaja a la pantalla. */
  cruces?: readonly CruceDeCaseta[];
  /** `[CB.114]` El cruce de esa factura que es esta compra. */
  cruce?: CruceDeCaseta;
  /** `[CB.114]` Los gastos vivos que ya usan esta factura (`leerUsosDeFacturas`). Sólo de lectura: no viaja a la pantalla. */
  usos?: readonly UsoDeFactura[];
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

/**
 * El reparto que se propone, de qué gasto salió y con cuánta evidencia (para que la persona vea en qué se basa).
 * `base` dice de dónde salió: de los gastos de esa tarjeta con ese comercio, o —si la pareja no tiene historia— de
 * los de la tarjeta con cualquier comercio.
 */
export interface RepartoPropuesto {
  partes: ParteReparto[];
  de: { sucursal: string; folio: string; fecha: string };
  base: 'tarjeta_y_comercio' | 'tarjeta';
  /** Cuántos gastos anteriores repartieron igual, de cuántos de esa base. */
  evidencia: number;
  de_total: number;
}

/** La forma de un reparto: qué conceptos, proyectos y departamentos, sin importes. */
const formaDelReparto = (partes: readonly Pick<ParteReparto, 'concepto' | 'proyecto' | 'departamento'>[]): string =>
  partes.map((p) => `${t(p.concepto)}|${t(p.proyecto)}|${t(p.departamento)}`).sort().join(' + ');
const masReciente = (a: GastoAnterior, b: GastoAnterior): number => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.folio < b.folio ? 1 : a.folio > b.folio ? -1 : 0);

/** La forma más frecuente de esos gastos (empate: la más reciente) y el gasto más reciente que la tiene. */
function formaMasFrecuente(gastos: readonly GastoAnterior[]): { gasto: GastoAnterior; evidencia: number; de: number } | null {
  if (!gastos.length) return null;
  const formas = new Map<string, { n: number; gasto: GastoAnterior }>();
  for (const g of [...gastos].sort(masReciente)) {
    const f = formaDelReparto(g.partes);
    const e = formas.get(f);
    if (e) e.n++; else formas.set(f, { n: 1, gasto: g });
  }
  const [mejor] = [...formas.values()].sort((a, b) => b.n - a.n || masReciente(a.gasto, b.gasto));
  return { gasto: mejor.gasto, evidencia: mejor.n, de: gastos.length };
}

/**
 * **DTJ5:** el reparto que Finanzas le da MÁS SEGUIDO a esa tarjeta con ese comercio (si la pareja no tiene historia,
 * a esa tarjeta con cualquier comercio), con las proporciones de su gasto más reciente, llevado al importe de esta
 * compra. `null` si la tarjeta no tiene historia: entonces la persona lo reparte desde cero.
 *
 * ⭐ **Lo más frecuente, no lo más reciente** — la misma lección de las comisiones (`[CB.62.4]`). Medido en la sombra
 * de `[CB.112]` (2026-12-07, 103 compras desde el 15-nov, sólo con lo que Kepler tenía antes de cada una): el último
 * reparto de la pareja acierta la forma en **47**; el más frecuente, en **51**; y con el respaldo de la tarjeta, en
 * **53** (propone en 93 en vez de 86). Abrir a la sucursal × comercio no gana un acierto más y baja la precisión.
 */
export function repartoPropuesto(compra: Pick<CompraTarjeta, 'tarjeta' | 'importe'>, acreedor: string | null, anteriores: readonly GastoAnterior[]): RepartoPropuesto | null {
  const deLaTarjeta = anteriores.filter((g) => g.tarjeta === compra.tarjeta && g.partes.length > 0);
  const deLaPareja = acreedor ? deLaTarjeta.filter((g) => g.acreedor === acreedor) : [];
  const pareja = formaMasFrecuente(deLaPareja);
  const elegido = pareja ?? formaMasFrecuente(deLaTarjeta);
  if (!elegido) return null;
  const importes = repartirImporte(elegido.gasto.partes.map((p) => p.importe), compra.importe);
  if (!importes) return null;
  return {
    partes: elegido.gasto.partes.map((p, i) => ({ ...p, importe: importes[i] })),
    de: { sucursal: elegido.gasto.sucursal, folio: elegido.gasto.folio, fecha: elegido.gasto.fecha },
    base: pareja ? 'tarjeta_y_comercio' : 'tarjeta',
    evidencia: elegido.evidencia,
    de_total: elegido.de,
  };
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
  /**
   * `[CB.114]` La factura de la compra YA tiene su gasto en Kepler: cuál, y qué falta. `null` = no. ⛔ No es algo que se
   * elija: confirmarla escribiría el gasto dos veces, así que la pantalla no la ofrece y el servidor no la acepta.
   */
  gasto_previo: string | null;
  /** `[CB.116]` De ese gasto sólo falta el pago, y lo registra la Suite sola. `null` = no, o no es seguro que sea el suyo. */
  pago_de_gasto: GastoPorPagar | null;
}

/**
 * Arma la propuesta: sucursal por la tarjeta, acreedor por el RFC, factura uno a uno y el reparto más frecuente de la
 * pareja. Lo que no se sabe queda en `pendientes`, con su porqué; nada se rellena.
 */
export function proponerCompra(
  compra: CompraTarjeta,
  ctx: {
    sucursalDeTarjeta: ReadonlyMap<string, Voto>; acreedorDeRfc: ReadonlyMap<string, Voto>; factura: FacturaDeLaCompra; anteriores: readonly GastoAnterior[];
    /** `[CB.114]` Los gastos de Kepler sin pagar que podrían ser el de esta compra, y las facturas del periodo para descartarlos. */
    sinPagar?: readonly DocumentoDeKepler[]; facturas?: readonly FacturaRecibida[];
    /**
     * `[CB.118]` La sucursal que Finanzas confirmó de esta tarjeta para el día de la compra; manda sobre la deducida. `desde`:
     * si antes fue de otra unidad o sucursal, el día en que cambió. Sin confirmar (`null`), todo se deduce de la historia.
     */
    tarjeta?: { sucursal: string; desde: string | null } | null;
  },
): PropuestaCompra {
  const pendientes: string[] = [];
  const confirmada = ctx.tarjeta ?? null;
  const sucursal = confirmada ? { valor: confirmada.sucursal, evidencia: 1, de: 1 } : ctx.sucursalDeTarjeta.get(compra.tarjeta) ?? null;
  // ⛔ El reparto lleva proyecto y departamento de SU sucursal y de SU unidad: el de otra no se copia.
  const anteriores = !confirmada ? ctx.anteriores
    : ctx.anteriores.filter((g) => g.sucursal === confirmada.sucursal && (!confirmada.desde || g.tarjeta !== compra.tarjeta || g.fecha >= confirmada.desde));
  if (!sucursal) pendientes.push(`la tarjeta ••${compra.tarjeta} no tiene historia que diga su sucursal: elegirla`);
  const acreedor = ctx.acreedorDeRfc.get(compra.rfc) ?? null;
  if (!acreedor) pendientes.push('el RFC del comercio no tiene acreedor en Kepler: darlo de alta o elegirlo');
  if (ctx.factura.estado === 'varias') pendientes.push(`hay ${ctx.factura.candidatas.length} facturas posibles: elegir la de esta compra`);
  if (ctx.factura.estado === 'ninguna') pendientes.push('la factura del comercio no ha llegado: esperarla o confirmar «sin factura»');
  const reparto = repartoPropuesto(compra, acreedor?.valor ?? null, anteriores);
  if (!reparto) pendientes.push('esta tarjeta no tiene un reparto anterior: repartir el gasto');
  else if (reparto.partes.some((p) => !esDelFrente(p))) pendientes.push('el reparto anterior no es de combustible ni casetas: esta compra la captura Finanzas');
  // [CB.114] ⛔ Lo primero de todo: ¿su gasto ya existe? Con varias posibles, sólo si TODAS lo tienen.
  const posibles = ctx.factura.estado === 'una' ? [ctx.factura.factura] : ctx.factura.estado === 'varias' ? ctx.factura.candidatas : [];
  const previos = posibles.map((f) => ({ f, usos: gastoPrevioDe(compra, acreedor?.valor ?? null, f, marcaDeLaCompra(compra.id)) }));
  const usada = previos.length && previos.every((x) => x.usos) ? previos[0] : null;
  const gasto_previo = usada ? textoDelGastoPrevio(usada.f, usada.usos as UsoDeFactura[]) : null;
  const pago_de_gasto = ctx.factura.estado === 'una' && gasto_previo
    ? gastoPorPagar(compra, acreedor?.valor ?? null, ctx.factura.factura, marcaDeLaCompra(compra.id)) : null;
  if (gasto_previo) pendientes.unshift(gasto_previo);
  else {
    const parecidos = gastosParecidos(compra, acreedor?.valor ?? null, posibles.length === 1 ? posibles[0] : null, ctx.sinPagar ?? [], ctx.facturas ?? []);
    if (parecidos.length) {
      pendientes.push(`en Kepler hay ${parecidos.length === 1 ? 'un gasto' : `${parecidos.length} gastos`} sin pagar de este acreedor por el mismo importe (${
        parecidos.slice(0, 3).map((d) => `${d.sucursal}-${d.folio} del ${ddmmaaaa(d.fecha)}`).join(', ')}${parecidos.length > 3 ? '…' : ''}): revisar que no sea el de esta compra`);
    }
  }
  return { compra, sucursal, acreedor, factura: ctx.factura, reparto, pendientes, gasto_previo, pago_de_gasto };
}

const esDelFrente = (p: Pick<ParteReparto, 'concepto' | 'cuenta' | 'texto'>): boolean =>
  CONCEPTOS_DEL_FRENTE.some((c) => c.concepto === t(p.concepto) && c.cuenta === t(p.cuenta) && c.texto === t(p.texto));

/** Lo que una persona confirmó de una compra (DTJ5). Sin esto no hay entregas. */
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
  /** Quién confirmó: va a `c48` de la solicitud (quién la pide), como el usuario de la Suite en los vales de PGP. */
  confirmadaPor: string;
  /** ISO 8601. */
  confirmadaEn: string;
}

/** Las tres entregas de una compra, en el orden en que se escriben (DTJ2: una compra = un gasto). */
export interface EntregasDeLaCompra {
  /** La compra (renglón de la descarga): la llave de la bitácora y del vale. */
  llave: string;
  sucursal: string;
  /** Lo que se le entrega a `KeplerSolicitudGastoSinkAdapter` (le falta sólo `tope_dia`). */
  solicitud: DatosSolicitudKepler;
  /** Lo que el escritor del gasto necesita además del folio de la solicitud que acaba de nacer. */
  gasto: { fecha: string; esperado: { total: number; acreedor: string; fecha: string } };
  /** UN pago, por el cargo del banco, aplicado al gasto. */
  pagos: PagoDeCargo[];
  total: number;
  iva: 0;
}

/** El pago X-D-26 de una compra: el cargo del banco, entero, el día del banco. El mismo si el gasto lo escribió la Suite o ya estaba. */
export function pagoDelCargo(compra: CompraTarjeta, banco: string): PagoDeCargo {
  return { cargoId: compra.id, fecha: compra.fechaBanco, importe: cent(compra.importe) / 100, referencia: REFERENCIA_PAGO_TARJETA, cuenta: t(compra.cuenta), banco: t(banco) };
}

export type ResultadoEntregasCompra = { ok: true; entregas: EntregasDeLaCompra } | { ok: false; fueraDelFrente: boolean; motivos: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `c11` de Kepler: varchar(20) (medido: el más largo de los gastos desde septiembre mide 20). */
const LARGO_REFERENCIA = 20;
/** `c24` de Kepler: 60 caracteres. */
const LARGO_COMENTARIO = 60;
/** `c48`: quién solicita (≤ 50, el contrato del escritor de la solicitud). */
const LARGO_SOLICITA = 50;
/** `c11` del pago, como lo captura Finanzas (197 de 202). */
export const REFERENCIA_PAGO_TARJETA = 'TARJETA';
/** `c11` del gasto cuando la persona confirmó que la compra no tiene factura. */
export const REFERENCIA_SIN_FACTURA = 'SIN FACTURA';
/**
 * La forma de pago de la solicitud en el catálogo de la Suite: **tarjeta**. El código que va a `c90` lo precisa
 * `formaPagoDeLaCuenta` (`[CB.114]`): sin tipo de cuenta queda el del catálogo, `04`. ⚠️ Finanzas pone hoy
 * «01» efectivo (130 de 202) o «07» vales (64), y ninguna de las dos es verdad para una compra con tarjeta; la
 * Suite no copia lo que afirma algo falso.
 */
export const FORMA_PAGO_TARJETA = 'tarjeta';

/**
 * `[CB.114]` La forma de pago SAT de lo que se paga con la tarjeta de una cuenta, según el tipo de cuenta
 * (`finance.bank_accounts.kind`): la de una cuenta de banco es de **débito, «28»**. `null` = no se sabe, y no se escribe.
 *
 * ⛔ Hasta el 2026-12-31 la Suite puso «04» (tarjeta de CRÉDITO en el catálogo del SAT) en todo lo que escribió, y 565 de
 * las 566 facturas que casaban con una sola compra decían «28». Contabilidad pide que cuadre débito con débito.
 * Las tarjetas de crédito (DTJ9) entrarán con su propio tipo de cuenta, no con una lista de cuentas aquí.
 */
export function formaPagoDeLaCuenta(kind: string | null | undefined): '28' | null {
  return t(kind) === 'bank' ? '28' : null;
}

/**
 * La marca de la Suite (`c26`) de una compra, con la forma que exige el escritor de la solicitud
 * (`^SUITE SG-[0-9A-F]{8}$`). Determinista a partir del renglón del banco: la misma compra pide siempre la misma
 * marca, y el escritor la busca en el Kepler vivo antes de escribir otra. El prefijo `cb111|` la separa de las
 * marcas de comisiones (`cb62|…`), aunque compartan el formato.
 */
export function marcaDeLaCompra(compraId: string): string {
  return `SUITE SG-${createHash('sha256').update(`cb111|${String(compraId).trim()}`).digest('hex').slice(0, 8).toUpperCase()}`;
}

/** La referencia del gasto (`c11`): la serie y el folio de la factura, o el final de su UUID si no trae folio. */
export function referenciaDeLaFactura(f: Pick<FacturaRecibida, 'uuid' | 'serie' | 'folio'> | null): string {
  if (!f) return REFERENCIA_SIN_FACTURA;
  const folio = `${t(f.serie)}${t(f.folio)}`.replace(/\s+/g, '');
  return (folio || t(f.uuid).replace(/-/g, '').slice(-8).toLowerCase()).slice(0, LARGO_REFERENCIA);
}

/**
 * Traduce una compra **confirmada** a sus tres entregas, o dice por qué no. Fail-closed: un motivo basta.
 *
 * `factura` es la de `fiscal.cfdis` con el UUID que se confirmó (C2 la lee); si no aparece, o no es del mismo
 * comercio y del mismo importe, la compra no se entrega: un UUID equivocado ligaría el gasto a la factura de otro.
 */
export function entregasDeLaCompra(
  compra: CompraTarjeta,
  conf: ConfirmacionCompra,
  ctx: {
    factura: FacturaRecibida | null; banco: string; capturadaEn: { fecha: string; hora: string };
    /** `[CB.114]` `bank_accounts.kind` de la cuenta de la tarjeta. Quien escribe lo manda siempre (`contextoDeEntrega`). */
    tipoCuenta?: string | null;
    /** `[CB.114]` La Suite ya escribió el gasto de ESTA compra y sólo le falta el pago: no hay gasto que duplicar. */
    gastoYaEscrito?: boolean;
  },
): ResultadoEntregasCompra {
  const motivos: string[] = [];
  const codigoFormaPago = ctx.tipoCuenta === undefined ? null : formaPagoDeLaCuenta(ctx.tipoCuenta);
  if (ctx.tipoCuenta !== undefined && !codigoFormaPago) motivos.push(`La cuenta ${compra.cuenta} es de tipo «${ctx.tipoCuenta ?? '(sin tipo)'}»: no se sabe si su tarjeta es de débito o de crédito`);
  if (conf.compra !== compra.id) motivos.push(`La confirmación es de la compra ${conf.compra} y no de ${compra.id}`);
  if (!t(conf.confirmadaPor)) motivos.push('La confirmación no dice quién la dio');
  if (!Number.isFinite(Date.parse(conf.confirmadaEn))) motivos.push(`La confirmación no tiene fecha válida «${conf.confirmadaEn}»`);
  if (!/^\d{2}$/.test(conf.sucursal)) motivos.push(`Sucursal Kepler inválida «${conf.sucursal}»`);
  if (!/^G/.test(t(conf.acreedor))) motivos.push(`El acreedor «${conf.acreedor || '(vacío)'}» no es un acreedor de gasto (G…)`);
  if (!t(compra.cuenta)) motivos.push('La compra no trae la cuenta de la tarjeta');
  if (!t(ctx.banco)) motivos.push('La cuenta de la tarjeta no dice su banco: el escritor del pago no podría resolverla');
  if (conf.factura === 'sin_factura') {
    if (ctx.factura) motivos.push('Se confirmó «sin factura» y sin embargo llegó una factura: la confirmación no es de esta compra');
  } else {
    const uuid = t(conf.factura?.uuid);
    const f = ctx.factura;
    if (!UUID.test(uuid)) motivos.push(`La factura «${uuid || '(vacía)'}» no es un UUID`);
    else if (!f || t(f.uuid).toLowerCase() !== uuid.toLowerCase()) motivos.push(`La factura ${uuid} no está en las facturas recibidas`);
    else {
      // [CB.114] Una caseta la factura la concesionaria: otro RFC y varios cruces. Vale si UNO de ellos es esta compra.
      if (f.cruces?.length) {
        if (!cruceDeLaCompra(compra, f)) motivos.push(`La factura ${uuid} no trae un cruce de esa caseta, de ese día y por ${compra.importe.toFixed(2)}`);
      } else {
        if (t(f.rfc).toUpperCase() !== compra.rfc) motivos.push(`La factura ${uuid} es de otro emisor que el comercio de la compra`);
        if (Math.abs(cent(f.total) - cent(compra.importe)) > TOLERANCIA_FACTURA.centavos) motivos.push(`La factura ${uuid} es por ${Number(f.total).toFixed(2)} y la compra por ${compra.importe.toFixed(2)}`);
      }
      // ⛔⛔ [CB.114] El candado contra el gasto doble. Va aquí porque por aquí pasan los tres caminos que escriben: la
      // Suite sola, la persona que confirma y la relectura de la pasada.
      const usos = ctx.gastoYaEscrito ? null : gastoPrevioDe(compra, t(conf.acreedor), f, marcaDeLaCompra(compra.id));
      if (usos) motivos.push(`No se escribe otro gasto: ${textoDelGastoPrevio(f, usos)}`);
      if (!/^\d{4}-\d{2}-\d{2}/.test(t(f.fecha))) motivos.push(`La factura ${uuid} no trae fecha: sin ella no hay renglón AMPARA`);
      // La norma fiscal la decide `normaFiscalDelCfdi` (quien lee la factura la trae en `freno`), no este archivo.
      if (t(f.freno)) motivos.push(`La factura ${uuid} no se puede usar para registrar el gasto: ${t(f.freno)}`);
    }
  }
  if (t(conf.unidad).length > LARGO_COMENTARIO) motivos.push(`La unidad pasa de ${LARGO_COMENTARIO} caracteres (el comentario de Kepler)`);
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

  const pago = pagoDelCargo(compra, ctx.banco);
  const total = pago.importe;
  const factura = conf.factura === 'sin_factura' ? null : ctx.factura;
  const comentario = (t(conf.unidad) || `TARJETA ${compra.tarjeta} ${compra.fechaDe === 'concepto' ? 'COMPRA' : 'CARGO'} ${ddmmaaaa(compra.fechaCompra)}`).toUpperCase().slice(0, LARGO_COMENTARIO);
  const solicitud: DatosSolicitudKepler = {
    sucursal: conf.sucursal,
    acreedor: t(conf.acreedor),
    fechaSolicitud: compra.fechaCompra,
    fechaPago: compra.fechaCompra,
    // La cuenta y el texto del renglón los pone el escritor desde `kdco` del servidor: `esDelFrente` ya verificó
    // que el concepto es uno de los siete y que su cuenta y su texto son los medidos.
    renglones: conf.partes.map((x) => ({ concepto: t(x.concepto), proyecto: t(x.proyecto), departamento: t(x.departamento), importe: cent(x.importe) / 100, descripcion: null })),
    iva: 0,
    comprobante: factura
      ? { tipo: 'cfdi', folio: referenciaDeLaFactura(factura), fecha: t(factura.fecha).slice(0, 10), uuid: t(factura.uuid).toLowerCase() }
      : { tipo: 'ticket', folio: REFERENCIA_SIN_FACTURA, fecha: null, uuid: null },
    // ⛔ Sin factura se DECLARA (la regla DS15 del escritor exige la fecha del documento): la persona confirmó
    // expresamente «sin factura», y entonces `c25` queda vacío en vez de afirmar un ticket que nadie vio.
    sinDocumentoQueAmpare: !factura,
    comentario,
    solicita: t(conf.confirmadaPor).slice(0, LARGO_SOLICITA),
    formaPago: FORMA_PAGO_TARJETA,
    ...(codigoFormaPago ? { codigoFormaPago } : {}),
    marca: marcaDeLaCompra(compra.id),
    // Nace autorizada; el escritor del gasto la deja en `F` con saldo 0, como en comisiones y en PGP.
    estado: 'A',
    capturadaEn: ctx.capturadaEn,
  };
  return {
    ok: true,
    entregas: {
      llave: compra.id,
      sucursal: conf.sucursal,
      solicitud,
      gasto: { fecha: compra.fechaCompra, esperado: { total, acreedor: t(conf.acreedor), fecha: compra.fechaCompra } },
      pagos: [pago],
      total,
      iva: 0,
    },
  };
}
