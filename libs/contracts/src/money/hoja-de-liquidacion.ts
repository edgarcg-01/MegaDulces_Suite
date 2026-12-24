/**
 * `[MCP.79]` R2 — Lo que la vendedora declara al entregar, por medio, y su HOJA de liquidación.
 *
 * Al entregar, la vendedora dice cómo le pagó el cliente: efectivo y transferencia (columnas de MCP.6) y,
 * desde aquí, tarjeta, venta a crédito (nota firmada) y cheque. La hoja suma eso por guía para que llegue
 * a la caja sabiendo cuánto entrega de cada cosa: son los mismos renglones que cuenta la cajera (R1).
 *
 * Vive en `contracts` para que la app de la vendedora, la pantalla de la caja y el servidor validen y
 * sumen con la MISMA función (dos copias de una suma ya divergieron en este repo). Funciones puras, en
 * centavos para no arrastrar errores de punto flotante.
 */

/** Lo que la vendedora puede declarar además de efectivo y transferencia. Son llaves de `MEDIOS_LIQUIDACION`. */
export const MEDIOS_EN_ENTREGA = ['tarjeta', 'creditos', 'cheques'] as const;
export type MedioEnEntrega = (typeof MEDIOS_EN_ENTREGA)[number];
export type MediosDeclarados = Partial<Record<MedioEnEntrega, number>>;

/** El mismo tope que los importes de la entrega (`MAX_IMPORTE` del servicio). */
export const MAX_IMPORTE_ENTREGA = 9_999_999.99;

const cent = (n: number): number => Math.round(n * 100);
const FORMA = /^\s*\d+(\.\d{1,2})?\s*$/;

/** Un importe escrito por una persona: número, o texto con hasta dos decimales. `null` = no es un importe. */
export function importeEstricto(raw: unknown): number | null {
  const ok = (typeof raw === 'number' && Number.isFinite(raw)) || (typeof raw === 'string' && FORMA.test(raw));
  if (!ok) return null;
  const n = Number(raw);
  return n >= 0 && n <= MAX_IMPORTE_ENTREGA ? cent(n) / 100 : null;
}

/**
 * Valida lo que la vendedora declaró por medio. `permitidos` = los medios de la regla (la caja los
 * configura): un medio apagado no se acepta. Los ceros se quitan; vacío = `{}`.
 */
export function validarMediosDeclarados(
  raw: unknown, permitidos: readonly string[],
): { medios: MediosDeclarados; error: null } | { medios: null; error: string } {
  if (raw === undefined || raw === null) return { medios: {}, error: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { medios: null, error: 'Los medios de pago no tienen forma de lista' };
  const medios: MediosDeclarados = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(MEDIOS_EN_ENTREGA as readonly string[]).includes(k) || !permitidos.includes(k)) {
      return { medios: null, error: `«${k}» no es un medio que se reciba en la ruta` };
    }
    const n = importeEstricto(v);
    if (n === null) return { medios: null, error: `Revisa el importe de ${MEDIO_EN_ENTREGA_TXT[k as MedioEnEntrega]}` };
    if (n > 0) medios[k as MedioEnEntrega] = n;
  }
  return { medios, error: null };
}

/** Suma de lo declarado por medio (sin efectivo ni transferencia). */
export function sumaMedios(m: MediosDeclarados | null | undefined): number {
  return Object.values(m ?? {}).reduce((s, v) => s + cent(Number(v) || 0), 0) / 100;
}

export const MEDIO_EN_ENTREGA_TXT: Record<MedioEnEntrega, string> = {
  tarjeta: 'Tarjeta',
  creditos: 'Crédito',
  cheques: 'Cheque',
};

/** El renglón que la hoja necesita; es un subconjunto de `LoadGuideOrderRow`. */
export interface RenglonHojaLiquidacion {
  status: 'cargado' | 'entregado' | 'no_entregado' | 'regreso';
  cash_amount: number | null;
  transfer_amount: number | null;
  declared_media?: MediosDeclarados | null;
  /** Total del ticket de Kepler; `null` = el ODS no lo trae. */
  document_total: number | null;
  /** Total del pedido (para lo que regresa sin ticket). */
  total: number;
  order_cancelled?: boolean;
}

export interface HojaLiquidacion {
  /** Pedidos entregados y los que faltan por entregar (en camino, no cancelados). */
  entregados: number;
  por_entregar: number;
  efectivo: number;
  transferencia: { total: number; pedidos: number };
  medios: Record<MedioEnEntrega, { total: number; pedidos: number }>;
  /** Efectivo + transferencia + medios. */
  cobrado: number;
  /** Σ de los tickets de Kepler de lo entregado, y cuántos no traen total. */
  tickets: number;
  tickets_sin_total: number;
  /** Cobrado − tickets. `null` si algún ticket no trae total: no se puede afirmar (ADR-056). */
  diferencia: number | null;
  /** Lo que vuelve a la caja sin entregarse (no entregado, regreso o cancelado). */
  regresa: { pedidos: number; total: number };
}

/** `[MCP.83]` Suma de los gastos de ruta, en centavos por dentro. */
export function sumaGastos(gastos: ReadonlyArray<{ amount: number }> | null | undefined): number {
  return (gastos ?? []).reduce((s, g) => s + cent(Number(g.amount) || 0), 0) / 100;
}

/** `[MCP.83]` La hoja menos lo que gastó en la ruta. */
export interface HojaConGastos extends HojaLiquidacion {
  gastos: { total: number; cuantos: number };
  /** Efectivo − gastos: los billetes que lleva a la caja. Negativo = puso de su bolsa. */
  efectivo_a_entregar: number;
}

export function hojaConGastos(
  renglones: readonly RenglonHojaLiquidacion[], gastos: ReadonlyArray<{ amount: number }> | null | undefined,
): HojaConGastos {
  const h = hojaDeLiquidacion(renglones);
  const total = sumaGastos(gastos);
  return { ...h, gastos: { total, cuantos: gastos?.length ?? 0 }, efectivo_a_entregar: (cent(h.efectivo) - cent(total)) / 100 };
}

/** La hoja de una guía: lo que la vendedora entrega en caja, por medio. */
export function hojaDeLiquidacion(renglones: readonly RenglonHojaLiquidacion[]): HojaLiquidacion {
  let entregados = 0, porEntregar = 0, efectivo = 0, transf = 0, nTransf = 0, tickets = 0, sinTotal = 0, nRegresa = 0, regresa = 0;
  const medios = Object.fromEntries(MEDIOS_EN_ENTREGA.map((m) => [m, { total: 0, pedidos: 0 }])) as Record<MedioEnEntrega, { total: number; pedidos: number }>;
  for (const r of renglones) {
    if (r.status === 'entregado') {
      entregados++;
      efectivo += cent(Number(r.cash_amount) || 0);
      const t = cent(Number(r.transfer_amount) || 0);
      if (t > 0) { transf += t; nTransf++; }
      for (const m of MEDIOS_EN_ENTREGA) {
        const v = cent(Number(r.declared_media?.[m]) || 0);
        if (v > 0) { medios[m].total += v; medios[m].pedidos++; }
      }
      if (r.document_total === null || r.document_total === undefined) sinTotal++;
      else tickets += cent(Number(r.document_total));
    } else if (r.status === 'cargado' && !r.order_cancelled) {
      porEntregar++;
    } else {
      nRegresa++;
      regresa += cent(Number(r.document_total ?? r.total) || 0);
    }
  }
  for (const m of MEDIOS_EN_ENTREGA) medios[m].total /= 100;
  const cobrado = efectivo + transf + MEDIOS_EN_ENTREGA.reduce((s, m) => s + cent(medios[m].total), 0);
  return {
    entregados, por_entregar: porEntregar,
    efectivo: efectivo / 100,
    transferencia: { total: transf / 100, pedidos: nTransf },
    medios,
    cobrado: cobrado / 100,
    tickets: tickets / 100,
    tickets_sin_total: sinTotal,
    diferencia: sinTotal > 0 ? null : (cobrado - tickets) / 100,
    regresa: { pedidos: nRegresa, total: regresa / 100 },
  };
}
