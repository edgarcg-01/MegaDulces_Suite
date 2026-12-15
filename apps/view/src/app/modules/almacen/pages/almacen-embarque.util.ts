import {
  ESTIBAS_MAX,
  leerCodigoPosicion,
  type BultoContenidoPedido,
  type EmbarqueAcomodoResultado,
  type EmbarqueCarga,
  type EmbarqueEscaneoResultado,
  type EmbarqueUnidad,
} from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';

/**
 * `[GP.15]` Lo que la pantalla de embarque decide sin servidor: cómo se dice la respuesta a un escaneo, qué se
 * leyó en el campo y cómo se busca una unidad. Ninguna regla de la carga vive aquí: ésas las decide el servidor.
 */

/** `bien` = se contó; `aviso` = no pasa nada malo pero no se contó; `mal` = no se contó y pide algo. */
export type Tono = 'bien' | 'aviso' | 'mal';

export function tonoDeEscaneo(r: EmbarqueEscaneoResultado): Tono {
  if (r === 'cargado') return 'bien';
  if (r === 'ya_cargado') return 'aviso';
  return 'mal';
}

export function tonoDeAcomodo(r: EmbarqueAcomodoResultado): Tono {
  if (r === 'acomodado' || r === 'movido') return 'bien';
  if (r === 'ya_estaba') return 'aviso';
  return 'mal';
}

export const ICONO_TONO: Record<Tono, string> = { bien: 'pi-check-circle', aviso: 'pi-info-circle', mal: 'pi-times-circle' };
export const PALABRA_TONO: Record<Tono, string> = { bien: 'Listo', aviso: 'Sin cambio', mal: 'No se contó' };

/** En «Acomodar», el mismo campo recibe la posición (E03) o el bulto. */
export type LecturaCampo = { tipo: 'posicion'; code: string } | { tipo: 'bulto'; codigo: string } | { tipo: 'vacio' };

export function leerCampo(raw: string | null | undefined): LecturaCampo {
  const s = String(raw ?? '').trim();
  if (!s) return { tipo: 'vacio' };
  const pos = leerCodigoPosicion(s);
  return pos ? { tipo: 'posicion', code: pos } : { tipo: 'bulto', codigo: s.replace(/\s+/g, '') };
}

/** Los botones de estiba: del 1 al número de la unidad. Sin estibas dadas de alta, ninguno (nunca se inventan). */
export function estibasDe(n: number | null | undefined): number[] {
  const k = Number(n);
  if (!Number.isInteger(k) || k < 1) return [];
  return Array.from({ length: Math.min(k, ESTIBAS_MAX) }, (_, i) => i + 1);
}

/** «7 de 12 bultos arriba». */
export function textoAvance(c: Pick<EmbarqueCarga, 'cargados' | 'total_bultos'>): string {
  return `${c.cargados} de ${c.total_bultos} ${c.total_bultos === 1 ? 'bulto' : 'bultos'} arriba`;
}

/** «Faltan 5 bultos» / «Todo arriba» / «Sin pedidos asignados». */
export function textoPendiente(c: Pick<EmbarqueCarga, 'cargados' | 'total_bultos' | 'pedidos'>): string {
  if (!c.pedidos.length) return 'Sin pedidos asignados';
  const faltan = c.total_bultos - c.cargados;
  if (faltan <= 0) return 'Todo arriba';
  return `${faltan === 1 ? 'Falta 1 bulto' : `Faltan ${faltan} bultos`}`;
}

/** Busca la unidad por número económico, placa o clave, sin importar acentos ni mayúsculas. */
export function filtrarUnidades(unidades: readonly EmbarqueUnidad[], q: string): EmbarqueUnidad[] {
  return unidades.filter((u) => coincideBusqueda(q, u.etiqueta, u.placa, u.economico, u.kepler_code));
}

/** La estiba que queda elegida al cambiar de unidad: la misma si existe en la nueva; si sólo hay una, ésa. */
export function estibaInicial(actual: number | null, estibas: number | null): number | null {
  const lista = estibasDe(estibas);
  if (actual != null && lista.includes(actual)) return actual;
  return lista.length === 1 ? 1 : null;
}

/** Qué pide el campo de escaneo según el modo (y, al acomodar, si ya hay posición). */
export function textoDelCampo(modo: 'cargar' | 'acomodar' | 'ver', posicion: string | null): string {
  if (modo === 'cargar') return 'Escanea la etiqueta del bulto';
  if (modo === 'ver') return 'Escanea un bulto para ver qué lleva';
  return posicion ? 'Escanea el bulto, u otra posición' : 'Escanea la posición (E01…)';
}

/** `[GP.ST.11]` Dónde está el bulto ahora: arriba de una unidad gana a la posición (subir lo saca de ahí). */
export function dondeEstaBulto(p: Pick<BultoContenidoPedido, 'posicion' | 'subido_a' | 'estiba'>): string {
  if (p.subido_a) return p.estiba != null ? `Arriba de ${p.subido_a}, estiba ${p.estiba}` : `Arriba de ${p.subido_a}`;
  if (p.posicion) return `En ${p.posicion}`;
  return 'Sin acomodar ni subir';
}
