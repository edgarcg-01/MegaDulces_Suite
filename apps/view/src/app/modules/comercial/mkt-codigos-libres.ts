/**
 * `[MKT.68]` Códigos de promoción de Kepler LIBRES u OCUPADOS para las fechas de una promoción.
 * La regla vive en el servidor (`libs/commercial/.../mkt-codigos-libres.logic.ts`); aquí sólo el tipo de la
 * respuesta y cómo se dice cada renglón. Nunca «vencido»: Kepler no guarda vigencia.
 */

export type MotivoOcupado = 'venta_reciente' | 'otra_promocion';

export interface CodigoLibreOcupado {
  code: string;
  nombre: string;
  estado: 'libre' | 'ocupado';
  motivos: MotivoOcupado[];
  ultima_venta: string | null;
  dias_sin_venta: number | null;
  canales_recientes: string[];
  promociones: Array<{ agreement_id: string; folio: string | null; vigencia_desde: string; vigencia_hasta: string | null }>;
  /** `false`: cumple la regla de código simbólico pero su nombre no es de promoción («VENTAS AL 8% IEPS»). */
  parece_promocion: boolean;
}

export interface CodigosLibres {
  hoy: string;
  ventana: { desde: string; hasta: string | null };
  ventana_dias: number;
  desde_venta: string;
  historia_desde: string;
  libres: number;
  ocupados: number;
  codigos: CodigoLibreOcupado[];
  consultado_at: string;
}

const CANAL: Record<string, string> = { mostrador: 'mostrador', preventa: 'vecinal', ruta: 'ruta', mayoreo: 'mayoreo' };
export const canalTexto = (c: string) => CANAL[c] ?? c;

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function fechaCorta(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${MES[m - 1]} ${y}`;
}

/**
 * «hace 3 días · 1 dic 2026», «hoy», o «ninguna venta desde 1 ene 2025» (hasta donde ve la historia). «Sin venta
 * desde…» se leía como si la última venta hubiera sido ese día: se dice «ninguna», como en [MKT.55].
 */
export function ultimaVentaTexto(c: Pick<CodigoLibreOcupado, 'ultima_venta' | 'dias_sin_venta'>, historiaDesde: string): string {
  if (!c.ultima_venta || c.dias_sin_venta === null) return `ninguna venta desde ${fechaCorta(historiaDesde)}`;
  if (c.dias_sin_venta === 0) return 'hoy';
  const hace = c.dias_sin_venta === 1 ? 'ayer' : `hace ${c.dias_sin_venta.toLocaleString('es-MX')} días`;
  return `${hace} · ${fechaCorta(c.ultima_venta)}`;
}

/** Por qué está ocupado, en llano: la venta reciente (con sus canales) y/o la otra promoción. */
export function motivoOcupadoTexto(c: CodigoLibreOcupado, ventanaDias: number): string[] {
  const out: string[] = [];
  if (c.motivos.includes('venta_reciente')) {
    const canales = c.canales_recientes.map(canalTexto).join(', ');
    out.push(`Se vendió en los últimos ${ventanaDias} días${canales ? ` (${canales})` : ''}`);
  }
  if (c.motivos.includes('otra_promocion')) {
    const n = c.promociones.length;
    out.push(n === 1 ? 'Está en otra promoción en estas fechas' : `Está en otras ${n} promociones en estas fechas`);
  }
  return out;
}

export function rangoTexto(desde: string, hasta: string | null): string {
  return `${fechaCorta(desde)} → ${hasta ? fechaCorta(hasta) : 'hasta agotar'}`;
}
