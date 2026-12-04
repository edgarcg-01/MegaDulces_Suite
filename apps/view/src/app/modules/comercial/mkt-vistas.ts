import type { PromoNoActiva, VendedorActividad, VendedorSinVenta, VendedorVenta } from './mkt-ranking.service';

/**
 * `[MKT.58]` Las vistas de Promociones (maqueta aprobada el 2026-12-01): Activas · Vigentes · No activas ·
 * Vendedores. Aquí sólo se ACOMODA lo que decide el servidor (qué es vigente, qué es no activa, quién es
 * vendedor); ninguna regla de negocio vive en la pantalla.
 */
export type VistaPromos = 'activas' | 'vigentes' | 'no_activas' | 'vendedores';

/** Días entre una fecha `AAAA-MM-DD` y hoy (`hoy` también `AAAA-MM-DD`); `null` sin fecha. */
export function diasDesde(fecha: string | null | undefined, hoy: string): number | null {
  if (!fecha) return null;
  const a = Date.UTC(+fecha.slice(0, 4), +fecha.slice(5, 7) - 1, +fecha.slice(8, 10));
  const b = Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7) - 1, +hoy.slice(8, 10));
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/** «23 nov» (y el año si no es el de `hoy`). */
export function fechaCorta(fecha: string | null | undefined, hoy: string): string {
  if (!fecha) return '—';
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const txt = `${+fecha.slice(8, 10)} ${MES[+fecha.slice(5, 7) - 1]}`;
  return fecha.slice(0, 4) === hoy.slice(0, 4) ? txt : `${txt} ${fecha.slice(0, 4)}`;
}

/** Los tramos de las no activas, por su última venta. «Nunca» = sin venta en lo que guarda el ODS. */
export type Tramo = 'meses_1_3' | 'meses_3_6' | 'mas_6' | 'nunca';
export const TRAMOS: Array<{ id: Tramo; titulo: string; pista: string }> = [
  { id: 'meses_1_3', titulo: 'Última venta hace 1 a 3 meses', pista: 'pudo terminar hace poco' },
  { id: 'meses_3_6', titulo: 'Hace 3 a 6 meses', pista: '' },
  { id: 'mas_6', titulo: 'Hace más de 6 meses', pista: 'candidatas a darse de baja en Kepler' },
  { id: 'nunca', titulo: 'Nunca vendidas', pista: 'nueva o código muerto: Kepler no guarda su fecha de alta' },
];
export function tramoDe(p: Pick<PromoNoActiva, 'ultima_venta'>, hoy: string): Tramo {
  const d = diasDesde(p.ultima_venta, hoy);
  if (d === null) return 'nunca';
  if (d <= 92) return 'meses_1_3';
  if (d <= 183) return 'meses_3_6';
  return 'mas_6';
}

/** Un renglón del ranking de vendedores: el que vendió promociones (con su detalle) o el que no. */
export interface FilaVendedor {
  clave: string;
  nombre: string;
  detalle: string;
  canal: VendedorVenta['canal'];
  fuente: VendedorVenta['fuente'];
  promos: number;
  paquetes: number;
  tickets_promo: number;
  /** Todos sus tickets del periodo; `null` = la actividad aún no llega o no se pudo leer (no es 0). */
  tickets_total: number | null;
  /** tickets_promo ÷ tickets_total; `null` sin el total. */
  pct: number | null;
  /** El vendedor del ranking (para abrir su detalle); `null` = no vendió promociones. */
  venta: VendedorVenta | null;
}

/**
 * Une el ranking de vendedores (los que vendieron promociones) con la actividad de TODOS (por la misma
 * `clave` que arma el servidor). `con` = con promociones, en el orden del ranking; `sin` = vendieron
 * algo y ninguna promoción, de más a menos tickets. Sin actividad (`null`), `sin` queda vacío y los
 * totales de tickets salen `null`: se dice que falta, no se pinta un 0.
 */
export function unirVendedores(ranking: VendedorVenta[], actividad: VendedorActividad[] | null): { con: FilaVendedor[]; sin: FilaVendedor[] } {
  const act = new Map((actividad ?? []).map((a) => [a.clave, a]));
  const con: FilaVendedor[] = ranking.map((v) => {
    const total = actividad ? (act.get(v.clave)?.tickets ?? null) : null;
    return {
      clave: v.clave, nombre: v.nombre, detalle: v.detalle, canal: v.canal, fuente: v.fuente,
      promos: v.promos.length, paquetes: v.paquetes, tickets_promo: v.tickets,
      // Sin tope: ranking y actividad cuentan el ticket con la misma llave; si algún día no cuadran, se ve (no se esconde).
      tickets_total: total, pct: total ? v.tickets / total : null, venta: v,
    };
  });
  const enRanking = new Set(ranking.map((v) => v.clave));
  const sin: FilaVendedor[] = (actividad ?? []).filter((a) => !enRanking.has(a.clave)).map((a) => ({
    clave: a.clave, nombre: a.nombre, detalle: a.detalle, canal: a.canal, fuente: a.fuente,
    promos: 0, paquetes: 0, tickets_promo: 0, tickets_total: a.tickets, pct: 0, venta: null,
  })).sort((a, b) => (b.tickets_total ?? 0) - (a.tickets_total ?? 0) || a.nombre.localeCompare(b.nombre, 'es'));
  return { con, sin };
}

const CANAL_LLANO: Record<string, string> = { mostrador: 'mostrador', preventa: 'vecinal', ruta: 'ruta', mayoreo: 'telemarketing', credito: 'crédito' };

/**
 * `[MKT.58]` Qué pasó con un puesto de la plantilla de rutas que no salió en su canal, en llano. «Vendió fuera de su
 * canal» dice dónde y cuánto: no es lo mismo que no haber vendido (la ruta 20005 de la semana 48 vendió 69 tickets
 * en mostrador, mayoreo y crédito; llamarla «sin venta» habría sido falso).
 */
/**
 * `[MKT.58]` Qué decir cuando el grupo «Sin venta en su canal» está vacío. Sin plantilla en el canal NO es «todos
 * vendieron»: en la base local no hay rutas vecinales asignadas ni camionetas, y la pantalla decía que toda la
 * plantilla había vendido.
 */
export function vacioSinVenta(canal: string | null, plantilla: { vecinal: number; camionetas: number } | null | undefined, busqueda: string): string {
  if (busqueda.trim()) return `Nadie de la plantilla coincide con «${busqueda.trim()}».`;
  const n = !plantilla ? null : canal === 'preventa' ? plantilla.vecinal : canal === 'ruta' ? plantilla.camionetas : plantilla.vecinal + plantilla.camionetas;
  if (n === null) return 'Sin dato de la plantilla de rutas.';
  if (n === 0) return 'No hay plantilla de rutas para este canal en la Suite: aquí sólo aparece quien vendió.';
  return `Toda la plantilla de rutas vendió en su canal (${n} ${n === 1 ? 'puesto' : 'puestos'}).`;
}

/**
 * `[MKT.71]` Qué dice el renglón del objetivo global: con qué se mide hoy la promoción y cuánto suman sus renglones.
 * Con un filtro de canal, sucursal o zona el global no se parte: se dice que manda la suma de los renglones.
 */
export function explicarGlobal(
  p: { objetivo?: number | null; objetivo_fuente?: 'global' | 'renglones' | null; objetivo_renglones?: number | null; objetivo_global_semanal?: number | null },
  conFiltro: boolean,
): string {
  // API anterior (sin `objetivo_renglones`): sin global, el objetivo de la promoción ES la suma de sus renglones.
  const suma = p.objetivo_renglones !== undefined ? p.objetivo_renglones : (p.objetivo ?? null);
  const n = suma === null ? null : Math.round(suma).toLocaleString('es-MX');
  const tieneGlobal = p.objetivo_global_semanal !== null && p.objetivo_global_semanal !== undefined;
  if (!tieneGlobal) return n === null ? 'Sin global y sin objetivos en los renglones' : `Sin global: el avance se mide contra la suma de los renglones (${n})`;
  if (conFiltro) return n === null ? 'Con filtros el global no se reparte, y los renglones de este filtro no tienen objetivo' : `Con filtros el global no se reparte: manda la suma de los renglones (${n})`;
  return n === null ? 'Manda el global · los renglones no tienen objetivo' : `Manda el global · los renglones suman ${n}`;
}

export function motivoSinVenta(s: Pick<VendedorSinVenta, 'estado' | 'otros_canales' | 'tickets_otros' | 'canal'>): string {
  if (s.estado === 'sin_venta') return 'No registró ninguna venta en el periodo';
  const suyo = s.canal === 'ruta' ? 'por camioneta' : 'en vecinal';
  const donde = s.otros_canales.map((c) => CANAL_LLANO[c] ?? c).join(', ');
  const t = s.tickets_otros;
  return `No vendió ${suyo}; sí en ${donde} (${t.toLocaleString('es-MX')} ${t === 1 ? 'ticket' : 'tickets'})`;
}
