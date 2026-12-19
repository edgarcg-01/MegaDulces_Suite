import type { CobroAllocationDto, OpenInvoiceDto } from '@megadulces/contracts';

/**
 * `[CAU.4.5]` Crédito › detalle del cliente › **repartir un depósito entre facturas**: la lógica, pura (se prueba sin
 * Angular). Lo escoge la persona (D3): la Suite no propone qué facturas, sólo hace la cuenta. Al marcar una factura su
 * monto se llena con lo que falta (hasta su saldo), así un abono que salda unas y deja parcial la última se reparte con
 * clics y sin teclear. El servidor lo vuelve a revisar todo (`repartirCobro`).
 */

export interface LineaDeReparto {
  f: OpenInvoiceDto;
  /** `null` = no marcada. */
  monto: number | null;
}

const c = (x: number): number => Math.round(Number(x) * 100);

export function iniciarReparto(facturas: readonly OpenInvoiceDto[]): LineaDeReparto[] {
  return facturas.map((f) => ({ f, monto: null }));
}

/** Lo que ya se repartió, en centavos, sin contar `salvo`. */
const repartido = (lineas: readonly LineaDeReparto[], salvo?: string): number =>
  lineas.reduce((t, l) => t + (l.monto !== null && l.f.docto !== salvo ? c(l.monto) : 0), 0);

/**
 * `[CAU.4.5]` Por qué Kepler no acepta esta factura en el cobro CFDI, o `null` si sí. Sólo una `PPD` lleva complemento
 * de pago; si el servidor no leyó el método, no se afirma nada. Se ve en la fila y no se puede marcar.
 */
export function sinComplemento(f: OpenInvoiceDto): string | null {
  if (f.payment_method === undefined || f.payment_method === 'PPD') return null;
  return f.payment_method ? `Timbrada ${f.payment_method}: se cobra en Kepler` : 'Sin timbre: se cobra en Kepler';
}

/** Marca o desmarca. Al marcar, el monto es lo que falta, sin pasar su saldo. Una factura sin complemento no se marca. */
export function marcarFactura(lineas: readonly LineaDeReparto[], docto: string, marcada: boolean, importe: number): LineaDeReparto[] {
  return lineas.map((l) => {
    if (l.f.docto !== docto) return l;
    if (!marcada) return { ...l, monto: null };
    if (sinComplemento(l.f)) return l;
    const falta = Math.max(0, c(importe) - repartido(lineas, docto));
    return { ...l, monto: Math.min(c(l.f.balance), falta) / 100 };
  });
}

/** La persona corrige un monto. Vacío desmarca. */
export function cambiarMonto(lineas: readonly LineaDeReparto[], docto: string, monto: number | null): LineaDeReparto[] {
  return lineas.map((l) => (l.f.docto === docto ? { ...l, monto: monto === null || !Number.isFinite(monto) ? null : Math.round(monto * 100) / 100 } : l));
}

export interface CuentaDelReparto {
  /** Centavos que faltan (positivo) o sobran (negativo). */
  falta: number;
  marcadas: number;
  /** La primera línea con un monto imposible, en palabras; `null` si todas están bien. */
  error: string | null;
  /** Se puede mandar: al menos una, montos válidos y la suma es el depósito al centavo. */
  listo: boolean;
  /** Lo que se lee arriba, en una línea. */
  texto: string;
}

const pesos = (centavos: number): string =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(centavos / 100);

export function cuentaDelReparto(lineas: readonly LineaDeReparto[], importe: number): CuentaDelReparto {
  const marcadas = lineas.filter((l) => l.monto !== null);
  const falta = c(importe) - repartido(lineas);
  const mala = marcadas.find((l) => c(l.monto as number) <= 0 || c(l.monto as number) > c(l.f.balance));
  const error = !mala ? null
    : c(mala.monto as number) <= 0 ? `La factura ${mala.f.folio} no lleva monto`
      : `A la factura ${mala.f.folio} le quedan ${pesos(c(mala.f.balance))}`;
  const listo = marcadas.length > 0 && !error && falta === 0;
  const texto = !marcadas.length ? `Marca las facturas que paga: ${pesos(c(importe))}`
    : falta > 0 ? `Faltan ${pesos(falta)} por repartir`
      : falta < 0 ? `Sobran ${pesos(-falta)}: el reparto pasa del depósito`
        : 'Cuadra con el depósito';
  return { falta, marcadas: marcadas.length, error, listo, texto };
}

/** Lo que va al servidor, en el orden de la lista (de la más vieja a la más nueva). */
export function repartoParaEnviar(lineas: readonly LineaDeReparto[], sucursal: string, cliente: string): CobroAllocationDto {
  return {
    branch: sucursal,
    customer: cliente,
    invoices: lineas.filter((l) => l.monto !== null).map((l) => ({ docto: l.f.docto, amount: l.monto as number })),
  };
}
