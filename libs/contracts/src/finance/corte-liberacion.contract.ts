/**
 * `[PGP.257]` **Liberar a mano una factura «por confirmar»** — una por una, con su motivo, y sin que la misma deuda
 * se pueda pagar dos veces.
 *
 * El pedido (Francisco, 2026-12-08): *«vamos desbloqueando manualmente como van apareciendo para evitar pagos
 * dobles»*. Decisiones: un botón en la lista de «por confirmar» (no una regla más) y lo usan Tesorería y Finanzas
 * (`FINANCE_CORTE_LIBERAR`, repartida a `tesoreria`, `finanzas` y `finanzas_operativo`).
 *
 * ── El caso que lo pidió (medido en prod, sólo lectura) ───────────────────────────────────────────
 * Bolsas de los Altos, Padre Hidalgo `0000456` (ref `10-3901`, $247,035.89, vence 29-sep): Oficinas tiene SU copia
 * `0009302` (ref `10-456`: serie de Padre Hidalgo y su folio), por el mismo importe y TAMBIÉN sin pagar. Es una sola
 * deuda en dos bases: liberar la de la sucursal sin más pondría las dos en el Calendario. Por eso liberar una
 * **bloquea sus copias de Oficinas sin pagar** (y el servidor lo hace cumplir al agendar, no sólo la pantalla).
 *
 * ── La regla ──────────────────────────────────────────────────────────────────────────────────
 *  1. Se libera con un motivo de 10 a 500 letras; queda quién, cuándo y la evidencia que vio.
 *  2. Las copias de Oficinas (mismo acreedor, importe o pendiente ±$1, que no son la factura de OTRA sucursal
 *     según `esDeOtraFactura`) que siguen con saldo quedan bloqueadas: sólo se paga una de las dos.
 *  3. ⛔ No se libera si una de esas copias ya está en un pago vivo del Calendario: se está pagando por ahí.
 *  4. Si hay señal de que Oficinas ya la pagó (un pago suyo por ese importe, una copia ya saldada o algo aplicado
 *     que no es de un documento cancelado), liberarla exige confirmar que se revisó y que es de otra factura.
 */
import type { FacturaDeSucursal } from './corte-suelta.contract';

/** Lo que mide el motivo, ya sin espacios de más. */
export const LARGO_MOTIVO_LIBERACION = Object.freeze({ min: 10, max: 500 });

/** La llave de una obligación de Kepler en la lista (`oblig:<sucursal>|<tipo>|<subtipo>|<folio>`), por partes. */
export interface LlaveDeObligacion {
  sucursal: string;
  tipo: string;
  subtipo: string;
  folio: string;
}

/** Lee `oblig:01|20|1|0000456`; cualquier otra forma, `null`. */
export function leerLlaveDeObligacion(entityRef: string | null | undefined): LlaveDeObligacion | null {
  const m = /^oblig:([0-9]{2})\|([0-9]{1,3})\|([0-9]{1,3})\|([^|\s]{1,20})$/.exec((entityRef ?? '').trim());
  return m ? { sucursal: m[1], tipo: m[2], subtipo: m[3], folio: m[4] } : null;
}

/** Una factura de Oficinas por el importe (o lo pendiente) de la factura de sucursal, del mismo acreedor. */
export interface CopiaEnOficinas {
  entity_ref: string;
  folio: string;
  referencia: string | null;
  importe: number;
  /** Lo que Kepler guarda que se debe (`kdxe.c20`). */
  saldo: number;
  /** Su referencia dice que es la factura de OTRA sucursal (`esDeOtraFactura`): no cuenta como copia. */
  de_otra_factura: boolean;
  /** Si ya está en un pago vivo del Calendario (pendiente o pagado), el día de ese pago (AAAA-MM-DD). */
  en_calendario: string | null;
}

/** Un pago o anticipo de Oficinas al mismo acreedor por el importe o lo pendiente (±$1). */
export interface PagoOficinasDelCorte {
  folio: string;
  tipo: number;
  importe: number;
  fecha: string | null;
}

/** Lo aplicado a la factura en su sucursal que no es un pago o anticipo de la propia sucursal. */
export interface NotaAplicada {
  tipo: number | null;
  folio: string;
  aplicado: number;
  /** El documento se canceló en Kepler: su aplicación ya no baja la deuda (`[PGP.237]`). */
  cancelada: boolean;
}

/** `[PGP.257]` Quién liberó una factura y qué copias bloqueó. */
export interface CorteLiberacionRow {
  entity_ref: string;
  /** Las copias de Oficinas que esta liberación bloquea (`entity_ref`): sólo se paga una. */
  bloquea: string[];
  motivo: string;
  por: string;
  /** ISO. */
  cuando: string;
}

/** `GET /payment-calendar/corte-evidencia?entity_ref=` — por qué una factura sigue «por confirmar». */
export interface CorteEvidenciaHttp {
  entity_ref: string;
  sucursal: string;
  proveedor: string;
  folio: string;
  referencia: string | null;
  importe: number;
  pendiente: number;
  vencimiento: string | null;
  copias: CopiaEnOficinas[];
  pagos_en_oficinas: PagoOficinasDelCorte[];
  notas: NotaAplicada[];
  /** Si ya está liberada, quién y cuándo. */
  liberada: CorteLiberacionRow | null;
}

/** `POST /payment-calendar/corte-liberaciones`. */
export interface LiberarCorteBody {
  entity_ref: string;
  reason: string;
  /** Obligatorio cuando `pideConfirmarOtraFactura`: se revisó la evidencia y esta factura sigue sin pagarse. */
  confirmo_sin_pagar?: boolean;
}

/** Regla 2: las copias de Oficinas que quedan bloqueadas al liberar (copia de verdad y con saldo). */
export function copiasABloquear(e: Pick<CorteEvidenciaHttp, 'copias'>): CopiaEnOficinas[] {
  return (e.copias ?? []).filter((c) => !c.de_otra_factura && Number(c.saldo) > 0.005);
}

/** Regla 4: ¿hay señal de que Oficinas ya la pagó? Entonces liberar exige confirmarlo. */
export function pideConfirmarOtraFactura(e: Pick<CorteEvidenciaHttp, 'copias' | 'pagos_en_oficinas' | 'notas'>): boolean {
  return (e.pagos_en_oficinas ?? []).length > 0
    || (e.copias ?? []).some((c) => !c.de_otra_factura && Number(c.saldo) <= 0.005)
    || (e.notas ?? []).some((n) => !n.cancelada);
}

/** El motivo, limpio; vale si mide de 10 a 500 letras. */
export function limpiarMotivo(m: string | null | undefined): string {
  return String(m ?? '').replace(/\s+/g, ' ').trim();
}
export function motivoValido(m: string | null | undefined): boolean {
  const t = limpiarMotivo(m);
  return t.length >= LARGO_MOTIVO_LIBERACION.min && t.length <= LARGO_MOTIVO_LIBERACION.max;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** `2026-12-08` (o un ISO completo, tomado en México) → «8 dic», como lo dice el resto de la pantalla. */
export function diaYMes(iso: string | null | undefined): string {
  const t = String(iso ?? '');
  let dia = t.slice(0, 10);
  if (t.length > 10) {
    const d = new Date(t);
    if (!Number.isNaN(d.getTime())) dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(d);
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia);
  return m ? `${Number(m[3])} ${MESES[Number(m[2]) - 1]}` : t;
}

/**
 * Por qué NO se puede desbloquear (`null` = se puede). Lo dicen la pantalla y el servidor con las mismas palabras. En
 * pantalla se dice «desbloquear», la palabra de quien lo pidió: «liberar» ya es autorizar el día en ese mismo panel.
 */
export function motivoNoLiberable(e: Pick<CorteEvidenciaHttp, 'pendiente' | 'copias' | 'liberada'>): string | null {
  if (e.liberada) return `Ya la desbloqueó ${e.liberada.por} el ${diaYMes(e.liberada.cuando)}.`;
  if (!(Number(e.pendiente) > 0.005)) return 'Kepler ya no la debe: no hay nada que pagar.';
  const enPago = copiasABloquear(e).find((c) => !!c.en_calendario);
  if (enPago) {
    return `Su copia de Oficinas ${enPago.folio} ya está en el pago del ${diaYMes(enPago.en_calendario)}: se está pagando por ahí. `
      + 'Quítala de ese pago antes de desbloquear ésta.';
  }
  return null;
}

/**
 * Lo que la persona confirma cuando hay señal de que Oficinas ya la pagó: nombra lo que de verdad hay (el pago, la copia
 * pagada, la nota), no una lista genérica.
 */
export function textoConfirmacion(e: Pick<CorteEvidenciaHttp, 'copias' | 'pagos_en_oficinas' | 'notas'>): string {
  const partes: string[] = [];
  const pagos = (e.pagos_en_oficinas ?? []).map((p) => p.folio);
  const pagadas = (e.copias ?? []).filter((c) => !c.de_otra_factura && Number(c.saldo) <= 0.005).map((c) => c.folio);
  const notas = (e.notas ?? []).filter((n) => !n.cancelada).map((n) => n.folio);
  if (pagos.length) partes.push(`${pagos.length === 1 ? 'el pago' : 'los pagos'} de Oficinas ${pagos.join(', ')}`);
  if (pagadas.length) partes.push(`${pagadas.length === 1 ? 'la copia pagada' : 'las copias pagadas'} ${pagadas.join(', ')}`);
  if (notas.length) partes.push(`${notas.length === 1 ? 'la nota' : 'las notas'} ${notas.join(', ')}`);
  const cuantas = pagos.length + pagadas.length + notas.length;
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0] ?? '';
  return `Revisé lo de arriba: esta factura sigue sin pagarse (${lista} ${cuantas === 1 ? 'es' : 'son'} de otra).`;
}

/** La pantalla: la liberación que bloquea esta obligación (es la copia de Oficinas de una factura liberada), o `null`. */
export function liberacionQueLaBloquea(entityRef: string | null | undefined, liberaciones: readonly CorteLiberacionRow[] | null): CorteLiberacionRow | null {
  const ref = (entityRef ?? '').trim();
  if (!ref || !liberaciones?.length) return null;
  return liberaciones.find((l) => l.bloquea.includes(ref)) ?? null;
}

/** La factura de sucursal de una liberación, para decirla en palabras («Padre Hidalgo 0000456»). */
export function facturaDeLaLlave(entityRef: string): FacturaDeSucursal | null {
  const k = leerLlaveDeObligacion(entityRef);
  return k ? { sucursal: k.sucursal, folio: k.folio } : null;
}
