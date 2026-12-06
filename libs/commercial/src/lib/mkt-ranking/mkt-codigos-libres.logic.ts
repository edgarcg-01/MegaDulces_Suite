import { mecanicaDePromocion } from '@megadulces/contracts';
import { rangosSeCruzan } from '../commercial-promo-agreements/promo-agreements.ciclo';

/**
 * `[MKT.68]` ¿Qué código de promoción de Kepler está LIBRE para la promoción que se está armando?
 *
 * Mercadotecnia reutiliza los códigos de Kepler («buscan cuál está libre»): Kepler no guarda vigencia,
 * así que «libre» no se lee en ningún lado, se DERIVA de dos hechos:
 *  · VENTA RECIENTE: el código se vendió en los últimos `ventanaDias` días en CUALQUIER canal —mostrador,
 *    vecinal, mayoreo y también la RUTA de las camionetas, que la historia de Kepler (`kdm2`) no trae—.
 *    Un código que sólo se vende en ruta saldría «libre» si se mirara únicamente Kepler.
 *  · OTRA PROMOCIÓN DE LA SUITE: el código ya está anotado en otra promoción (no cancelada) cuyas fechas
 *    se pisan con las de ésta (`rangosSeCruzan`, la misma regla que el aviso de «Agregar código»).
 * Cualquiera de los dos lo vuelve OCUPADO. «Vencido» nunca se afirma (ADR-056): se dice la última venta.
 */

export const VENTANA_LIBRE_DIAS = 28;

export type MotivoOcupado = 'venta_reciente' | 'otra_promocion';

export interface CodigoUniverso { code: string; nombre: string }
export interface VentaReciente { ultima: string; canales: string[] }
export interface CodigoLigado {
  code: string;
  agreement_id: string;
  folio: string | null;
  vigencia_desde: string;
  vigencia_hasta: string | null;
}

export interface CodigoLibreOcupado {
  code: string;
  nombre: string;
  estado: 'libre' | 'ocupado';
  motivos: MotivoOcupado[];
  /** La venta más reciente que se conoce (reciente de cualquier canal, o la histórica de Kepler). */
  ultima_venta: string | null;
  dias_sin_venta: number | null;
  /** Canales donde se vendió dentro de la ventana (vacío si no se vendió). */
  canales_recientes: string[];
  /** Las otras promociones de la Suite cuyas fechas se pisan. */
  promociones: Array<{ agreement_id: string; folio: string | null; vigencia_desde: string; vigencia_hasta: string | null }>;
  /**
   * `false` cuando su nombre no tiene ninguna mecánica de promoción (`mecanicaDePromocion` = `sin_clasificar`):
   * cumple la regla de código simbólico ($0.01) pero es otra cosa («VENTAS AL 8% IEPS», «PARA GENERAR VENTAS NC»).
   * Se muestra marcado y al final de los libres: reutilizarlo sería pisar un código contable.
   */
  parece_promocion: boolean;
}

const DIA = 86_400_000;
const dias = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / DIA);
export const restarDias = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) - n * DIA).toISOString().slice(0, 10);

/**
 * La regla, pura. `recientes` trae SÓLO la venta dentro de la ventana; `historicas`, la última venta de
 * Kepler sin límite de fecha (puede faltar: entonces se dice «sin venta conocida»).
 * Orden: libres primero, los que llevan MÁS tiempo sin venderse arriba (menos riesgo de pisar una promoción
 * viva), luego los nunca vendidos (pueden ser recién dados de alta para otra promoción) y al final los que no
 * parecen promoción; después los ocupados, el de venta más reciente arriba.
 */
export function clasificarCodigos(p: {
  universo: CodigoUniverso[];
  recientes: ReadonlyMap<string, VentaReciente>;
  historicas: ReadonlyMap<string, string>;
  ligados: CodigoLigado[];
  /** Las fechas de la promoción que se está armando; `hasta` nulo = hasta agotar. */
  ventana: { desde: string; hasta: string | null };
  /** La promoción misma: sus propios códigos no la ocupan. */
  excluir?: string | null;
  hoy: string;
}): CodigoLibreOcupado[] {
  const ligadosPor = new Map<string, CodigoLigado[]>();
  for (const l of p.ligados) {
    if (p.excluir && l.agreement_id === p.excluir) continue;
    if (!rangosSeCruzan({ desde: l.vigencia_desde, hasta: l.vigencia_hasta }, p.ventana)) continue;
    const k = l.code.trim().toUpperCase();
    ligadosPor.set(k, [...(ligadosPor.get(k) ?? []), l]);
  }
  const filas = p.universo.map((u): CodigoLibreOcupado => {
    const rec = p.recientes.get(u.code);
    const hist = p.historicas.get(u.code) ?? null;
    const ultima = [rec?.ultima ?? null, hist].filter((x): x is string => !!x).sort().pop() ?? null;
    const promos = (ligadosPor.get(u.code.trim().toUpperCase()) ?? [])
      .map((l) => ({ agreement_id: l.agreement_id, folio: l.folio, vigencia_desde: l.vigencia_desde, vigencia_hasta: l.vigencia_hasta }))
      .sort((a, b) => a.vigencia_desde.localeCompare(b.vigencia_desde));
    const motivos: MotivoOcupado[] = [];
    if (rec) motivos.push('venta_reciente');
    if (promos.length) motivos.push('otra_promocion');
    return {
      code: u.code, nombre: u.nombre,
      estado: motivos.length ? 'ocupado' : 'libre',
      motivos,
      ultima_venta: ultima,
      dias_sin_venta: ultima ? Math.max(0, dias(ultima, p.hoy)) : null,
      canales_recientes: rec ? [...new Set(rec.canales)].sort() : [],
      promociones: promos,
      parece_promocion: mecanicaDePromocion(u.nombre) !== 'sin_clasificar',
    };
  });
  const rango = (f: CodigoLibreOcupado) => (f.estado === 'libre' ? (!f.parece_promocion ? 2 : f.ultima_venta ? 0 : 1) : 3);
  return filas.sort((a, b) => rango(a) - rango(b)
    || (a.estado === 'libre'
      ? (a.ultima_venta ?? '').localeCompare(b.ultima_venta ?? '')
      : (b.ultima_venta ?? '').localeCompare(a.ultima_venta ?? ''))
    || a.code.localeCompare(b.code));
}
