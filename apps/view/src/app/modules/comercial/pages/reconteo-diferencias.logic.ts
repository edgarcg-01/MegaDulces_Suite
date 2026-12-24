import type { Diferencias13, Estado13, MotivoPrevencion13, ProductoDePrevencion13 } from '../components/trece-mas-trece.api';
import { nombreDeUnidad } from './conteo-niveles';

/**
 * ⭐ `[ICR.RD3c]` Lo que la pantalla del supervisor del 13+13 dice del conteo y reconteo de diferencias (D30–D34').
 *
 * ⛔ Vocabulario: en esta app «hora de corte» es el momento en que se toma lo que dice Kepler (al abrir, o al cortar el
 * preconteo). El cierre del reconteo de diferencias (D33) es otro acto: en pantalla se dice «cerrar el recuento», nunca
 * «hora de corte» (regla 17 de la hoja: una palabra por concepto).
 */

/** Los motivos en el orden en que se leen: primero lo que el reconteo probó, al final lo que no alcanzó a recontarse. */
export const MOTIVOS_DE_PREVENCION: readonly { motivo: MotivoPrevencion13; texto: string }[] = [
  { motivo: 'reconteo_no_cuadra', texto: 'El recuento tampoco cuadró' },
  { motivo: 'no_se_encontro', texto: 'Kepler lo tiene y nadie lo encontró' },
  { motivo: 'sobrante', texto: 'Sobrante: Kepler no lo tenía' },
  { motivo: 'sin_equivalencia', texto: 'Se recontó en una unidad sin equivalencia' },
  { motivo: 'corte', texto: 'No se recontó antes de cerrar el recuento' },
];

/** Los renglones de «Pasa a Prevención»: sólo los motivos con productos. Suman `prevencion.total`. */
export function renglonesDePrevencion(d: Diferencias13 | null | undefined): { motivo: MotivoPrevencion13; texto: string; productos: number }[] {
  if (!d) return [];
  return MOTIVOS_DE_PREVENCION.map((m) => ({ ...m, productos: d.prevencion.por_motivo[m.motivo] ?? 0 })).filter((r) => r.productos > 0);
}

/**
 * (D32) La calidad del conteo de una persona, en palabras: «Recuento: coincidió en 3 de 4 ubicaciones». `null` si no le
 * recontaron ninguna (no se afirma calidad sin reconteo: ni «0 de 0» ni 100 %).
 */
export function textoDeCalidad(d: Diferencias13 | null | undefined, userId: string): string | null {
  const q = d?.calidad.find((c) => c.user_id === userId);
  if (!q || q.revisados <= 0) return null;
  return `Recuento: coincidió en ${q.aciertos} de ${q.revisados} ${q.revisados === 1 ? 'ubicación' : 'ubicaciones'}`;
}

/**
 * Se ofrece «Cerrar recuento» cuando el servidor dice que quien mira puede y el acta todavía no cumple. Con el acta que
 * cumple ya no hay reconteo vivo: no hay nada que mandar a Prevención por falta de tiempo, y lo siguiente es firmar.
 * Depende del estado del acta, no de si quien mira firma.
 */
export function seOfreceCerrarReconteo(d: Diferencias13 | null | undefined, actaCumple: boolean, firmada: boolean): boolean {
  return !!d && d.puede_cortar && !d.corte && !actaCumple && !firmada;
}

/**
 * `[ICR.RD.M9]` Cuánto avanzó el recuento de diferencias, por ubicación (una tarea `diferencia` es una ubicación).
 * ⛔ No se mezcla con Prevención, que cuenta productos: «41 recontadas, 33 cuadraron» pediría el resultado por ubicación,
 * que el estado no trae. `null` si el folio no tiene recuentos de diferencias.
 */
export function avanceDelRecuento(e: Pick<Estado13, 'tareas' | 'tomadas'> | null | undefined): { recontadas: number; faltan: number; recontando: string[] } | null {
  const t = e?.tareas.find((x) => x.tipo === 'diferencia');
  if (!t || t.pendiente + t.tomada + t.hecha === 0) return null;
  const recontando = (e?.tomadas ?? []).filter((x) => x.tipo === 'diferencia').map((x) => x.nombre || 'Sin nombre');
  return { recontadas: t.hecha, faltan: t.pendiente + t.tomada, recontando };
}

const ubicaciones = (n: number) => `${n} ${n === 1 ? 'ubicación' : 'ubicaciones'}`;
const quienes = (xs: string[]) => (xs.length <= 2 ? xs.join(' y ') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

/**
 * `[ICR.RD.M9]` La línea del avance: «41 recontadas · Carla está recontando una». Lo que falta no se repite: el veredicto
 * del acta ya lo dice justo arriba («14 ubicaciones por recontar»).
 */
export function textoDelAvance(a: { recontadas: number; faltan: number; recontando: string[] }): string {
  const partes = [`${a.recontadas} ${a.recontadas === 1 ? 'recontada' : 'recontadas'}`];
  if (a.recontando.length === 1) partes.push(`${a.recontando[0]} está recontando una`);
  else if (a.recontando.length > 1) partes.push(`${quienes(a.recontando)} están recontando`);
  return partes.join(' · ');
}

/**
 * `[ICR.RD.M8]` La confirmación de «Cerrar el recuento», con su cifra (ley 13). Al cerrar, también la ubicación que alguien
 * tiene en pantalla se cancela y pasa a Prevención (`aplicarCorte` cancela pendientes y tomadas).
 */
export function textoDeCerrarRecuento(a: { recontadas: number; faltan: number; recontando: string[] } | null): string {
  if (!a) return 'Lo que falta recontar pasa a Prevención y se queda como dice Kepler. No se deshace.';
  if (!a.faltan) return 'No queda nada por recontar: desde ahora no se abre ningún recuento. No se deshace.';
  const pasan = a.faltan === 1 ? '1 ubicación sin recontar pasa a Prevención y se queda' : `${ubicaciones(a.faltan)} sin recontar pasan a Prevención y se quedan`;
  const en = a.recontando.length === 1 ? ` ${a.recontando[0]} está recontando una ahora: también pasa.`
    : a.recontando.length > 1 ? ` ${quienes(a.recontando)} están recontando ahora: lo suyo también pasa.` : '';
  return `${pasan} como dice Kepler.${en} No se deshace.`;
}

/**
 * `[ICR.RD.M10]` Quién tiene la calidad más baja, para señalarla. Sólo con dos o más personas recontadas, y sólo si hay
 * una sola más baja (un empate no señala a nadie). La meta todavía no existe: no se dice «bajo la meta».
 */
export function laCalidadMasBaja(d: Diferencias13 | null | undefined): string | null {
  const qs = (d?.calidad ?? []).filter((q) => q.revisados > 0);
  if (qs.length < 2) return null;
  const r = (q: { aciertos: number; revisados: number }) => q.aciertos / q.revisados;
  const min = Math.min(...qs.map(r));
  const bajos = qs.filter((q) => r(q) === min);
  return bajos.length === 1 && min < Math.max(...qs.map(r)) ? bajos[0].user_id : null;
}

/** Un número como se lee: sin ceros de más, con separador de miles (12, 1,250, 2.5). */
function numero(n: number): string {
  return n.toLocaleString('es-MX', { maximumFractionDigits: 3 });
}

/**
 * ⭐ `[ICR.RD7]` Dónde está un producto de Prevención: «SKU 30555 · TE07 · nivel 5». Sin lugar, lo dice: nadie lo
 * anotó en ningún lugar (lo que Kepler tiene y nadie encontró).
 */
export function dondeDePrevencion(p: Pick<ProductoDePrevencion13, 'sku' | 'lugares'>): string {
  const sku = p.sku ? `SKU ${p.sku}` : 'Sin SKU';
  return p.lugares.length ? `${sku} · ${p.lugares.join(', ')}` : `${sku} · nadie lo anotó`;
}

/**
 * ⭐ `[ICR.RD7]` Lo contado contra Kepler, en palabras: «Contó 12 · recontó 7 · Kepler 10 paquetes». La unidad va una
 * vez, al final, porque las tres cantidades están en la misma; lo recontado sin equivalencia lleva la suya. `null`
 * mientras el servidor no manda cantidades (alguien todavía puede contar). Sin la unidad, se dice: un número sin unidad
 * no se compara con lo que hay en el anaquel.
 */
export function cantidadesDePrevencion(p: Pick<ProductoDePrevencion13, 'contado' | 'recontado' | 'kepler' | 'unidad' | 'tal_cual'>): string | null {
  if (p.contado === null && p.recontado === null && p.kepler === null) return null;
  // Con lo recontado en otra unidad, cada número lleva la suya; si no, la unidad va una vez, al final.
  const cadaUno = !!p.tal_cual?.length;
  const en = (n: number) => (cadaUno && p.unidad ? `${numero(n)} ${nombreDeUnidad(p.unidad, n)}` : numero(n));
  const partes: string[] = [];
  if (p.contado !== null) partes.push(`Contó ${en(p.contado)}`);
  if (p.tal_cual?.length) partes.push(`recontó ${p.tal_cual.map((t) => `${numero(t.cantidad)} ${nombreDeUnidad(t.unidad, t.cantidad)}`).join(' y ')}`);
  else if (p.recontado !== null) partes.push(`recontó ${en(p.recontado)}`);
  if (p.kepler !== null) partes.push(`Kepler ${en(p.kepler)}`);
  if (!p.unidad) return `${partes.join(' · ')} (unidad sin dato)`;
  return cadaUno ? partes.join(' · ') : `${partes.join(' · ')} ${nombreDeUnidad(p.unidad, p.kepler ?? p.recontado ?? p.contado)}`;
}

/** ⭐ `[ICR.RD7]` Cuántos productos se ven de un motivo antes de «Ver los N». Todos se alcanzan con un toque. */
export const PRODUCTOS_A_LA_VISTA = 10;
