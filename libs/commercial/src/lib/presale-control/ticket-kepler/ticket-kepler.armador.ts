import { redondear2, type PresaleKeplerPaymentMethod } from '@megadulces/contracts';

import { claveFicha } from '../../commercial-quotes/kepler-pedido-tlmk';

/**
 * `[MCP.40.1.1]` — **El pedido de preventa ya revisado, en las columnas del ticket de caja de Kepler (`U-D-10`).**
 *
 * Plan: [`FASE_MCP_ANEXO_TK_TICKET_EN_KEPLER_2026-12-05.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_MCP_ANEXO_TK_TICKET_EN_KEPLER_2026-12-05.md)
 * §3.1 y §3.1b; ADR-132. Capa C1: función pura, no toca ninguna base. Quien escribe (C2) lee del servidor de la
 * sucursal la ficha, el saldo y la plantilla, llama a esta función y CLONA la plantilla pisando sólo estas columnas
 * (el método de ADR-092/113/129).
 *
 * Cada regla está medida en los 754 tickets de la caja 4 de la 01 con vendedor de ruta (5-nov a 5-dic-2026) y en
 * la prueba en vivo del 2026-12-05 (ticket `0004012`):
 *
 *   `kdm1`  175 de 200 columnas iguales; las demás, aquí. `c16` = Σ `kdm2.c13`; `c14`/`c15` sobre el DOCUMENTO:
 *           (Σ importes con IVA) − esa suma ÷ 1.16, igual con 1.08 (742 de 754 al centavo, el resto a ±$0.02).
 *           Nace `c43` = `N` con `c42` = total y `c27` vacía (el corte la llena); `c80` = la apertura.
 *   `kdm2`  46 de 70 iguales. `c13` = round(`c9` × `c12`) (2,949 de 2,949) · `c24` = cantidad pendiente de facturar ·
 *           `c26` = cantidad × costo promedio del saldo · `c63` costo estándar · `c62` costo de la presentación ·
 *           `c55`/`c56`/`c57`/`c58` la presentación vendida · `c64` = 0 (descuento manual de la cajera).
 *   `kdij`  27 de 41 iguales. `c13` = `c21` = `kdm2.c26` · `c14` = `c22` = importe sin IVA (2,949 de 2,951) ·
 *           `c17` la existencia ANTES (la lee quien escribe, con candado) · `c29` primer dígito del renglón.
 *   `kdue`  20 de 31 iguales (755 de 755 en todo): `c11` = `c17` = total · `c13` IVA · `c14` IEPS · `c15` = Σ costo ·
 *           `c9` días de crédito · `c10` = fecha + días.
 *   saldo   la salida suma la cantidad a `kdil.c9` y `kdik.c6`, y el costo a `kdik.c9` (Kepler no tiene disparadores).
 *   caja    la venta acumulada de la apertura: `kdpv_folio_caja.c49` += total.
 *
 * ⭐ **Manda el pedido** (D3, Francisco 2026-12-05): cantidad, presentación e importe salen del renglón revisado.
 * El importe es `line_total`, que en 13,692 de 13,692 renglones de preventa (30 días) es lo que paga el cliente:
 * con IVA el pedido guarda el precio SIN IVA y el impuesto aparte; sin IVA, el precio final. El precio del ticket
 * (`c12`) sale de importe ÷ cantidad A DOS DECIMALES —la columna admite seis, pero ninguno de los 2,962 renglones de
 * la ruta trae más de dos— y se comprueba que `c13` = round(`c9` × `c12`); los 13,692 renglones caben.
 *
 * ⚠️ `c57` (precio de la presentación) es `c12` × factor redondeado, como el pedido lo cobra; Kepler lo captura desde
 * el precio sin redondear y difiere en centavos (508.20 contra 508.23 en el bulto de 15 kg). El importe no difiere.
 *
 * ⛔ Falla cerrada: un renglón que no se puede escribir como Kepler lo escribiría rechaza el ticket entero, con el
 * SKU y el porqué. Un ticket a medias es peor que ninguno.
 */

type Valor = string | number;

/** Las tasas que Kepler guarda en la ficha y en el renglón (`kdii.c18`/`c19`, `kdm2.c17`/`c18`), negativas = incluidas. */
export const IVA_MEDIDO: readonly number[] = [0, -16];
export const IEPS_MEDIDO: readonly number[] = [0, -8];
/** Vendedor de ruta vecinal en Kepler (`kduv`): `1V001`, `1V002`… (medido en la 01). */
const VENDEDOR_RUTA = /^\d+V\d{3}$/;
const FOLIO = /^\d{7}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;
const MARCA = /^PD-\d{4}-\d{5}$/;

/** Un renglón del pedido revisado (`commercial.order_lines`). */
export interface LineaPedidoTicket {
  sku: string;
  /** `quantity`: en la UNIDAD BASE de Kepler (medido: igual a `kdm2.c9` en los tickets ligados, p. ej. 50 kg = 2 CJA de 25). */
  cantidad: number;
  /** `qty_unit`: la presentación. null = la unidad base. */
  presentacion: string | null;
  /** `qty_factor`: unidades base por presentación. null = 1. */
  factor: number | null;
  /** `line_total`: lo que paga el cliente, con impuestos. */
  importe: number;
  /**
   * D10: a granel (vendido suelto en kg, factor 1) el peso real se confirma antes de cobrar (02927: el pedido decía 22 kg y
   * se pesaron 20.86). Sin confirmar, no se escribe. Un bulto de 15 kg no es granel: su peso es el factor.
   */
  pesoConfirmado?: boolean;
}

/** La ficha y el saldo del producto en el servidor de la sucursal, ya leídos por quien escribe. */
export interface FichaTicket {
  /** `kdii` nombre → `kdm2.c10`. */
  nombre: string;
  /** `kdii.c11` → `kdm2.c11`, `kdij.c12`. */
  unidadBase: string;
  /** `kdii.c18` y `c19` como los guarda Kepler (-16 / -8 / 0). */
  iva: number;
  ieps: number;
  /** `kdii.c77`: costo estándar por unidad base → `kdm2.c63`. */
  costoEstandar: number;
  /** Costo de la presentación en la ficha (`c77`/`c78`/`c79` según su escalón) → `kdm2.c62`. */
  costoPresentacion: number;
  /** Unidades base de la presentación según la ficha (`factorPresentacionFicha`). null = la ficha no la declara. */
  factorPresentacion: number | null;
  /** Precio de lista por unidad base, con impuestos → `kdm2.c66` (Kepler lo guarda sin redondear). */
  precioLista: number;
  /** Costo promedio del saldo: `(kdik.c7 + c8 − c9) / (c4 + c5 − c6)`. null = sin existencia (no se sabe a qué costo sale). */
  costoPromedio: number | null;
  /**
   * `[MCP.68]` `kdik.c16`: costo de la última entrada, por unidad base. Con existencia CERO Kepler saca la venta a este
   * costo (D-68.1; medido en prod el 2026-12-17: 105 de 133 salidas en 0 donde difiere del estándar) y a costo 0 si vale 0
   * (D-68.2: así salieron las 80 de 80). Ausente o null = no se leyó: se sigue frenando como antes.
   */
  costoUltimaEntrada?: number | null;
  /** Existencia antes del movimiento: `kdil.c4 + c8 − c9` (sin piso) → `kdij.c17`. */
  existencia: number;
}

/** El cliente en `kdud` y su condición de pago (se copia de su último ticket en la sucursal). */
export interface ClienteTicket {
  /** Clave de Kepler en esa sucursal → `kdm1.c10`, `kdm2.c25`, `kdij.c15`, `kdue.c2`. */
  clave: string;
  nombre: string;
  rfc: string;
  /** Domicilio como lo lleva el ticket: `c33` calle, `c34` colonia y ciudad, `c35` estado + código postal. */
  c33: string;
  c34: string;
  c35: string;
  /** `kdm1.c30` («Pago de contado» en 752 de 754). */
  condicion: string;
  /** `kdm1.c17` y `kdue.c9`: días de crédito (0 en 752 de 754). */
  diasCredito: number;
  /** `kdm1.c19` (0, o 2 con «8 días de factura»). */
  c19: string;
}

/** Lo que pone quien escribe, del Kepler vivo y del momento. */
export interface CapturaTicket {
  /** `kdm1.c5`: la caja (serie del ticket). */
  caja: number;
  /** `kdpv_folio_caja.c3` de la apertura ABIERTA de esa caja → `kdm1.c80`. */
  apertura: number;
  /** El folio reservado en `sqliov` (`KFUD10<caja>.<suc>`), con sus ceros. */
  folio: string;
  /** `YYYY-MM-DD` y `HH:MM` en hora de México. */
  fecha: string;
  hora: string;
  /** Quién captura (`kdm1.c67`). */
  usuario: string;
  /** El vendedor de la ruta (`kdm1.c12`): `1V001`. */
  vendedor: string;
  /** La marca de la Suite en `kdm1.c24` (vacía en los 754 tickets medidos): el folio del pedido `PD-`. */
  marca: string;
  /**
   * `[MCP.74]` Con qué pagó el cliente. Lo exige quien cobra (el servicio rechaza sin él); aquí, sin él, se cobra en
   * efectivo como antes de MCP.74, para el ensayo y las pruebas que ya existían.
   */
  medio?: PresaleKeplerPaymentMethod;
}

export interface PedidoTicket {
  lineas: LineaPedidoTicket[];
  /** `orders.basket_discount_amount`. Un descuento de canasta no está medido en el ticket: se rechaza. */
  descuentoCanasta: number;
}

/** Una salida de inventario: lo que el ticket le resta al saldo del almacén. */
export interface SalidaSaldo { sku: string; cantidad: number; importe: number; fecha: string }

export interface PlanTicket {
  /** Columnas que se pisan en el clon de la cabecera plantilla (`kdm1`). */
  cabecera: Record<string, Valor>;
  /** Por renglón (1…n), las columnas que se pisan en el clon del renglón plantilla (`kdm2`). */
  renglones: { renglon: number; columnas: Record<string, Valor> }[];
  /** Por renglón, las del clon del kárdex plantilla (`kdij`). */
  kardex: { renglon: number; columnas: Record<string, Valor> }[];
  /** Las del clon del renglón de cartera plantilla (`kdue`). */
  cartera: Record<string, Valor>;
  saldos: SalidaSaldo[];
  /** `kdpv_folio_caja.c49 += suma` en la apertura, que tiene que seguir abierta (`c4 = 1`). */
  apertura: { caja: number; apertura: number; suma: number };
  totales: { total: number; iva: number; ieps: number; costo: number };
  /** `[MCP.68]` Lo que no frena pero queda dicho en el registro del cobro: productos que salieron sin costo promedio. */
  avisos?: string[];
}

export type ResultadoTicket = { ok: true; plan: PlanTicket } | { ok: false; motivos: string[] };

const centavos = (n: number): number => Math.round((n + Number.EPSILON) * 100);
const pesos = (c: number): number => c / 100;
const r4 = (n: number): number => Math.round((n + Number.EPSILON) * 1e4) / 1e4;
/** Un número en una columna de TEXTO de Kepler, como él lo deja: sin ceros sobrantes (`'2.4'`, `'5'`, `'283.2'`). */
const texto = (n: number): string => String(n);

/** `[MCP.74]` Lo que llega en el cobro, leído: uno de los cuatro medios o null (falta o no se reconoce; no se adivina). */
export function medioDelCobro(valor: unknown): PresaleKeplerPaymentMethod | null {
  return typeof valor === 'string' && Object.prototype.hasOwnProperty.call(COLUMNA_DEL_MEDIO, valor) ? (valor as PresaleKeplerPaymentMethod) : null;
}

/** `[MCP.74]` La columna de `kdm1` de cada medio (D-74.1). */
const COLUMNA_DEL_MEDIO: Readonly<Record<PresaleKeplerPaymentMethod, 'c83' | 'c84' | 'c85' | 'c87'>> = {
  cash: 'c83', credit_card: 'c84', debit_card: 'c85', transfer: 'c87',
};

/**
 * `[MCP.74]` **Las seis columnas de pago del ticket y `c97`, como las escribe Kepler en el mostrador** (tickets `U-D-10` de
 * un solo medio, 30 días al 2026-12-16, sólo lectura):
 *  · la columna del medio lleva el total y las otras van `'0'`; `c86` va vacía (como en 4,501 de 4,580 tickets con tarjeta
 *    y en todos los de la Suite);
 *  · `c97` es «lo que entregó | el cambio»: con efectivo la Suite no sabe con cuánto pagó, así que va `total|0` como hasta
 *    hoy; sin efectivo, `0|0` (292 de 300, 299 de 300 y 76 de 84 tickets de cada medio).
 * ⭐ Se escriben SIEMPRE las seis: el ticket nace del clon de otro, y una columna sin pisar heredaría el pago del anterior.
 * null = el medio no es uno de los cuatro: no se escribe.
 */
export function columnasDelPago(medio: PresaleKeplerPaymentMethod, total: number): Record<string, string> | null {
  const columna = Object.prototype.hasOwnProperty.call(COLUMNA_DEL_MEDIO, medio) ? COLUMNA_DEL_MEDIO[medio] : null;
  if (!columna || !Number.isFinite(total) || total < 0) return null;
  const pago: Record<string, string> = { c83: '0', c84: '0', c85: '0', c86: '', c87: '0', c88: '0' };
  pago[columna] = texto(total);
  return { ...pago, c97: columna === 'c83' ? `${texto(total)}|0` : '0|0' };
}
const decimales = (n: number): number => (String(n).split('.')[1] ?? '').length;

/** `YYYY-MM-DD` + días, sin zona horaria de por medio. */
export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

/**
 * Los impuestos del documento como los calcula Kepler: por TASA, sobre la suma de los importes con esa tasa
 * (no renglón por renglón: así cuadran 746 de 754 contra 661).
 */
export function impuestosDelDocumento(renglones: { importe: number; iva: number; ieps: number }[]): { iva: number; ieps: number } {
  const porTasa = (campo: 'iva' | 'ieps'): number => {
    const sumas = new Map<number, number>();
    for (const r of renglones) {
      const t = Math.abs(r[campo]);
      if (t) sumas.set(t, (sumas.get(t) ?? 0) + centavos(r.importe));
    }
    let c = 0;
    for (const [t, s] of sumas) c += s - Math.round(s / (1 + t / 100));
    return pesos(c);
  };
  return { iva: porTasa('iva'), ieps: porTasa('ieps') };
}

/** Por qué la captura o el cliente no sirven (lista vacía = sirven). */
function motivosDeLaCaptura(cap: CapturaTicket, cli: ClienteTicket): string[] {
  const m: string[] = [];
  if (!Number.isInteger(cap.caja) || cap.caja < 1 || cap.caja > 9) m.push(`Caja inválida «${cap.caja}»`);
  if (!Number.isInteger(cap.apertura) || cap.apertura < 1) m.push(`Apertura de caja inválida «${cap.apertura}»: la caja tiene que estar abierta`);
  if (!FOLIO.test(cap.folio)) m.push(`Folio inválido «${cap.folio}»`);
  if (!FECHA.test(cap.fecha)) m.push(`Fecha inválida «${cap.fecha}»`);
  if (!HORA.test(cap.hora)) m.push(`Hora inválida «${cap.hora}»`);
  if (!cap.usuario.trim()) m.push('Falta quién captura');
  if (!VENDEDOR_RUTA.test(cap.vendedor)) m.push(`«${cap.vendedor}» no es un vendedor de ruta vecinal (1V001…)`);
  if (!MARCA.test(cap.marca)) m.push(`La marca «${cap.marca}» no es un folio de pedido PD-`);
  if (!cli.clave.trim() || cli.clave.trim().toUpperCase() === 'CONTADO') m.push('El ticket de la ruta va a nombre del cliente con su clave de Kepler, no a CONTADO');
  if (!Number.isInteger(cli.diasCredito) || cli.diasCredito < 0) m.push(`Días de crédito inválidos «${cli.diasCredito}»`);
  return m;
}

/** Las columnas de un renglón ya validado. */
interface Renglon {
  n: number; sku: string; ficha: FichaTicket; cantidad: number; presentacion: string; factor: number;
  importe: number; precio: number; costo: number;
  /** `[MCP.68]` De dónde salió el costo unitario. */
  origenCosto: OrigenCosto;
}

/** `[MCP.68]` `promedio` = el del saldo; `ultima_entrada` = existencia 0, se usa `kdik.c16` como hace Kepler. */
export type OrigenCosto = 'promedio' | 'ultima_entrada';

/**
 * `[MCP.68]` El costo unitario con el que sale un producto, como lo haría Kepler (D-68.1 y D-68.2, ficha en el anexo TK §20.1).
 * Con existencia (o negativa) es el promedio del saldo; con existencia CERO, el de la última entrada, aunque valga 0. null =
 * no se sabe: ni promedio ni última entrada legible. La Suite traduce, no decide (ley 7): no inventa un costo que Kepler no usa.
 */
export function costoDeSalida(costoPromedio: number | null, costoUltimaEntrada?: number | null): { costo: number; origen: OrigenCosto } | null {
  if (costoPromedio != null) return Number.isFinite(costoPromedio) && costoPromedio >= 0 ? { costo: costoPromedio, origen: 'promedio' } : null;
  if (costoUltimaEntrada == null || !Number.isFinite(costoUltimaEntrada) || costoUltimaEntrada < 0) return null;
  return { costo: costoUltimaEntrada, origen: 'ultima_entrada' };
}

/** `[MCP.68]` Los renglones que salieron sin costo promedio, dichos para el registro. Vacío = no agrega la llave al plan. */
function avisosDelCosto(renglones: readonly Renglon[]): { avisos?: string[] } {
  const avisos = renglones.filter((r) => r.origenCosto === 'ultima_entrada').map((r) => r.ficha.costoUltimaEntrada
    ? `${r.sku}: en Kepler estaba en 0; salió al costo de su última entrada ($${r.ficha.costoUltimaEntrada} por ${r.ficha.unidadBase})`
    : `${r.sku}: en Kepler estaba en 0 y su última entrada vale 0; salió a costo 0, como lo saca Kepler`);
  return avisos.length ? { avisos } : {};
}

/**
 * Por qué el costo promedio del saldo no sirve para el ticket; null = sirve. La misma regla para el armador y para la vista
 * previa (`[MCP.68]`): antes la previa decía «Listo para cobrar» y el rechazo salía después de confirmar.
 *
 * `[MCP.40.4.2]` El rótulo dice lo que de verdad pasa. Antes decía «sin existencia… no hay costo promedio» en los
 * tres casos, y era falso en el que más pesa: con existencia NEGATIVA el cociente sí da el costo, y da el correcto
 * —medido el 2026-12-14 en la 01, el 17081 en −101 da $43.1028 contra 43.10 · 43.10 · 43.13 en la 05, 06 y 07, y el
 * 92609 en −152 da $18.6400 contra 18.64 en cinco sucursales—. De los 959 SKU con existencia negativa de la 01, 541
 * dan costo positivo: ésos ya no se frenan. Los 723 en CERO sí siguen frenados, y ahí el rótulo era cierto.
 */
export function motivoDelCosto(sku: string, costoPromedio: number | null, costoUltimaEntrada?: number | null): string | null {
  if (costoPromedio == null && costoDeSalida(null, costoUltimaEntrada)) return null;
  if (costoPromedio == null) return `${sku}: sin existencia en Kepler (0) no se sabe a qué costo sale`;
  if (!Number.isFinite(costoPromedio) || costoPromedio < 0) {
    return `${sku}: el costo promedio de Kepler es «${costoPromedio}» y no puede usarse en el ticket`;
  }
  return null;
}

/**
 * `[MCP.70]` D-70.3: lo del renglón que se sabe SIN preguntarle a Kepler (cantidad, importe y que el precio salga a dos
 * decimales). La misma regla para el armador y para la vista previa: antes la previa decía «Listo para cobrar» y Kepler lo
 * rechazaba después de confirmar. null = sirve. Qué se cobra cuando el precio no sale exacto es regla de dinero (Edgar): aquí
 * sólo se avisa.
 */
export function motivoDelRenglonSinKepler(sku: string, cantidad: number, importe: number): string | null {
  if (!(cantidad > 0) || !Number.isFinite(cantidad)) return `${sku}: cantidad inválida «${cantidad}»`;
  if (decimales(cantidad) > 3) return `${sku}: Kepler guarda 3 decimales y la cantidad trae más («${cantidad}»)`;
  if (!(importe > 0) || !Number.isFinite(importe)) return `${sku}: importe inválido «${importe}»`;
  return motivoDelPrecio(sku, cantidad, importe);
}

/** El precio a dos decimales que guarda Kepler tiene que formar el importe (c13 = c9 × c12). null = lo forma. */
function motivoDelPrecio(sku: string, cantidad: number, importe: number, unidad = ''): string | null {
  const i = pesos(centavos(importe));
  const precio = redondear2(i / cantidad);
  if (pesos(centavos(cantidad * precio)) !== i) {
    return `${sku}: $${i} por ${cantidad}${unidad ? ` ${unidad}` : ''} no se forma con un precio a dos decimales, que es lo único que guarda Kepler (c13 = c9 × c12)`;
  }
  return null;
}

/** Valida un renglón del pedido contra su ficha y lo resuelve; o devuelve el porqué no. */
function resolverRenglon(l: LineaPedidoTicket, n: number, fichas: ReadonlyMap<string, FichaTicket>): Renglon | string {
  const sku = String(l.sku ?? '').trim();
  const f = fichas.get(claveFicha(sku, l.presentacion)) ?? fichas.get(sku);
  if (!f) return `${sku}: no hay ficha del producto en Kepler`;
  if (!(l.cantidad > 0) || !Number.isFinite(l.cantidad)) return `${sku}: cantidad inválida «${l.cantidad}»`;
  if (decimales(l.cantidad) > 3) return `${sku}: Kepler guarda 3 decimales y la cantidad trae más («${l.cantidad}»)`;
  if (!(l.importe > 0) || !Number.isFinite(l.importe)) return `${sku}: importe inválido «${l.importe}»`;
  if (!IVA_MEDIDO.includes(f.iva)) return `${sku}: IVA ${f.iva} no medido en los tickets de la ruta`;
  if (!IEPS_MEDIDO.includes(f.ieps)) return `${sku}: IEPS ${f.ieps} no medido en los tickets de la ruta`;
  if (f.iva && f.ieps) return `${sku}: IVA e IEPS a la vez no aparece en ningún renglón medido (0 de 2,949)`;
  const sinCosto = motivoDelCosto(sku, f.costoPromedio, f.costoUltimaEntrada);
  const salida = costoDeSalida(f.costoPromedio, f.costoUltimaEntrada);
  if (sinCosto != null || !salida) return sinCosto ?? sku;
  if (!Number.isFinite(f.existencia)) return `${sku}: existencia ilegible`;
  const base = f.unidadBase.trim().toUpperCase();
  const presentacion = (l.presentacion ?? '').trim().toUpperCase() || base;
  const factor = l.factor ?? 1;
  if (presentacion === base) {
    if (factor !== 1) return `${sku}: la unidad base ${base} lleva factor 1 y el pedido dice ${factor}`;
  } else if (f.factorPresentacion == null) {
    return `${sku}: la ficha no declara la presentación ${presentacion}`;
  } else if (Math.abs(f.factorPresentacion - factor) > 1e-9) {
    return `${sku}: la presentación ${presentacion} trae factor ${factor} en el pedido y ${f.factorPresentacion} en la ficha`;
  }
  if (presentacion === 'KG' && factor === 1 && !l.pesoConfirmado) {
    return `${sku}: producto a granel (kg): falta confirmar el peso real antes de cobrar`;
  }
  const importe = pesos(centavos(l.importe));
  const precio = redondear2(importe / l.cantidad);
  const sinPrecio = motivoDelPrecio(sku, l.cantidad, l.importe, base);
  if (sinPrecio) return sinPrecio;
  return { n, sku, ficha: f, cantidad: l.cantidad, presentacion, factor, importe, precio, costo: redondear2(l.cantidad * salida.costo), origenCosto: salida.origen };
}

/**
 * Arma el ticket. ⛔ Devuelve TODOS los motivos por los que no se puede (la cajera ve la lista entera, no uno por uno).
 */
export function armarTicket(
  pedido: PedidoTicket,
  fichas: ReadonlyMap<string, FichaTicket>,
  cliente: ClienteTicket,
  captura: CapturaTicket,
): ResultadoTicket {
  const motivos = motivosDeLaCaptura(captura, cliente);
  if (!pedido.lineas.length) motivos.push('El pedido no tiene renglones');
  if (Math.abs(pedido.descuentoCanasta ?? 0) >= 0.005) {
    motivos.push(`El pedido trae descuento de canasta ($${pedido.descuentoCanasta}) y su forma en el ticket no está medida`);
  }
  const renglones: Renglon[] = [];
  pedido.lineas.forEach((l, i) => {
    const r = resolverRenglon(l, i + 1, fichas);
    if (typeof r === 'string') motivos.push(r);
    else renglones.push(r);
  });
  // [MCP.74] Un medio que no es de los cuatro no se adivina.
  if (captura.medio !== undefined && !Object.prototype.hasOwnProperty.call(COLUMNA_DEL_MEDIO, captura.medio)) {
    motivos.push(`El medio de pago «${String(captura.medio)}» no es uno de los que se cobran en Kepler`);
  }
  if (motivos.length) return { ok: false, motivos };

  const { iva, ieps } = impuestosDelDocumento(renglones.map((r) => ({ importe: r.importe, iva: r.ficha.iva, ieps: r.ficha.ieps })));
  const total = pesos(renglones.reduce((s, r) => s + centavos(r.importe), 0));
  const pago = columnasDelPago(captura.medio ?? 'cash', total);
  if (!pago) return { ok: false, motivos: [`El total ${total} no se puede repartir en las columnas de pago`] };
  const costo = pesos(renglones.reduce((s, r) => s + centavos(r.costo), 0));
  const { fecha, hora, folio, vendedor } = captura;
  const clave = cliente.clave.trim();

  const cabecera: Record<string, Valor> = {
    c6: folio, c9: fecha, c18: fecha, c68: fecha,
    c10: clave, c12: vendedor, c14: iva, c15: ieps, c16: total,
    c17: texto(cliente.diasCredito), c19: cliente.c19, c22: cliente.rfc.trim(), c24: captura.marca, c27: '',
    c30: cliente.condicion, c32: cliente.nombre.trim(), c33: cliente.c33.trim(), c34: cliente.c34.trim(), c35: cliente.c35.trim(),
    c42: total, c43: 'N', c62: hora, c67: captura.usuario.trim(), c69: hora,
    c80: texto(captura.apertura),
    // [MCP.74] Las seis columnas de pago y c97, siempre (ver `columnasDelPago`).
    ...pago,
  };

  // `kdij.c17` es la existencia ANTES de cada movimiento: si el mismo producto va en dos renglones, el segundo parte de
  // lo que dejó el primero.
  const salido = new Map<string, number>();
  const filas = renglones.map((r) => {
    const existenciaAntes = r.ficha.existencia - (salido.get(r.sku) ?? 0);
    salido.set(r.sku, (salido.get(r.sku) ?? 0) + r.cantidad);
    const sinIva = pesos(Math.round(centavos(r.importe) / (1 + Math.abs(r.ficha.iva) / 100)));
    const precioPres = redondear2(r.precio * r.factor);
    return {
      renglon: { renglon: r.n, columnas: {
        c6: folio, c7: r.n, c8: r.sku, c9: r.cantidad, c10: r.ficha.nombre.trim(), c11: r.ficha.unidadBase.trim(),
        c12: r.precio, c13: r.importe, c17: texto(r.ficha.iva), c18: r.ficha.ieps, c24: r.cantidad,
        c25: clave, c26: r.costo, c27: vendedor, c32: fecha,
        c55: r.presentacion, c56: texto(r4(r.cantidad / r.factor)), c57: texto(precioPres), c58: texto(r.factor),
        c62: texto(redondear2(r.ficha.costoPresentacion)), c63: texto(redondear2(r.ficha.costoEstandar)), c64: '0',
        c65: texto(precioPres), c66: texto(r.ficha.precioLista),
      } as Record<string, Valor> },
      kardex: { renglon: r.n, columnas: {
        c3: r.sku, c8: folio, c9: r.n, c10: fecha, c11: r.cantidad, c12: r.ficha.unidadBase.trim(),
        c13: r.costo, c14: sinIva, c15: clave, c16: vendedor, c17: existenciaAntes,
        c21: r.costo, c22: sinIva, c29: String(r.n)[0],
      } as Record<string, Valor> },
      salida: { sku: r.sku, cantidad: r.cantidad, importe: r.costo, fecha },
    };
  });

  const cartera: Record<string, Valor> = {
    c2: clave, c6: folio, c7: fecha, c9: texto(cliente.diasCredito), c10: sumarDias(fecha, cliente.diasCredito),
    c11: total, c13: iva, c14: ieps, c15: costo, c17: total, c18: vendedor,
  };

  return {
    ok: true,
    plan: {
      cabecera,
      renglones: filas.map((x) => x.renglon),
      kardex: filas.map((x) => x.kardex),
      cartera,
      saldos: filas.map((x) => x.salida),
      apertura: { caja: captura.caja, apertura: captura.apertura, suma: total },
      totales: { total, iva, ieps, costo },
      ...avisosDelCosto(renglones),
    },
  };
}
