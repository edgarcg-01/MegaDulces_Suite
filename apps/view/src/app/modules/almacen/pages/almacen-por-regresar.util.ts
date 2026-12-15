import type {
  Devolucion,
  DevolucionCerrarResponse,
  DevolucionEnPiso,
  DevolucionPorRegresar,
  DevolucionRenglon,
} from '@megadulces/contracts';
import { MX_TZ, toMxDateKey } from '../../../core/utils/mx-date';

/**
 * `[GP.16]` Los textos de «Por regresar», puros para poder probarlos. La pantalla no decide nada: el servidor
 * dice qué falta (`faltan`), si se puede cerrar (`puede_cerrar`) y por qué un pedido no se puede abrir aún
 * (`bloqueo_texto`); aquí sólo se pone en palabras lo que ya llegó.
 */

const OLA: Record<string, string> = { en_surtido: 'en surtido', surtida: 'surtida', cancelada: 'cancelada' };

const n = (v: number): string => v.toLocaleString('es-MX', { maximumFractionDigits: 3 });

/** Lo que el pedido tiene en el piso, una pieza por renglón corto. Vacío = no quedó nada registrado. */
export function piezasEnPiso(p: DevolucionEnPiso): string[] {
  const out: string[] = [];
  if (p.ola) out.push(`Ola ${p.ola.code} · ${OLA[p.ola.status] ?? p.ola.status}`);
  for (const c of p.carretas) out.push(`Carreta ${c}`);
  if (p.checado) {
    const b = p.checado.bultos;
    const que = p.checado.status === 'en_checado' ? 'Checándose' : 'Checado';
    out.push(b > 0 ? `${que} · ${b} ${b === 1 ? 'bulto' : 'bultos'}` : que);
  }
  if (p.posiciones.length) out.push(`${p.posiciones.length === 1 ? 'Posición' : 'Posiciones'} ${p.posiciones.join(', ')}`);
  if (p.unidad) {
    const a = p.unidad.arriba;
    out.push(a > 0 ? `En la unidad ${p.unidad.etiqueta} · ${a} ${a === 1 ? 'bulto arriba' : 'bultos arriba'}` : `Asignado a la unidad ${p.unidad.etiqueta}`);
  }
  return out;
}

/** El más viejo arriba: lo que lleva más tiempo en el piso estorba más. Sin fecha, al final. */
export function ordenarPorRegresar(lista: readonly DevolucionPorRegresar[]): DevolucionPorRegresar[] {
  const t = (d: string | null): number => (d ? Date.parse(d) : Number.POSITIVE_INFINITY);
  return [...lista].sort((a, b) => t(a.desde) - t(b.desde) || a.order_code.localeCompare(b.order_code));
}

/** Cuánto regresa: la cantidad con su unidad, o «Sin dato» cuando la tanda no dice cuánto le tocaba. */
export function textoCantidad(r: Pick<DevolucionRenglon, 'cantidad' | 'unidad'>): string {
  if (r.cantidad == null) return 'Sin dato';
  return `${n(r.cantidad)} ${r.unidad ?? ''}`.trim();
}

/** A dónde regresa. */
export function textoLugar(r: Pick<DevolucionRenglon, 'lugar'>): string {
  return r.lugar ? `Regresa a ${r.lugar}` : 'Sin lugar registrado: déjalo donde va';
}

/** Lo que ya se resolvió de un renglón, en una línea. */
export function textoResuelto(r: DevolucionRenglon): string {
  if (r.resultado === 'regresado') return r.resuelto_por ? `Regresado · ${r.resuelto_por}` : 'Regresado';
  if (r.resultado === 'faltante') return `Faltó${r.nota ? `: ${r.nota}` : ''}`;
  return '';
}

/** «Faltan 2 de 5 productos» / «Los 5 productos están resueltos». */
export function textoAvance(d: Pick<Devolucion, 'renglones'>): string {
  const total = d.renglones.length;
  const faltan = d.renglones.filter((r) => !r.resultado).length;
  if (total === 0) return 'No hay productos que regresar';
  if (faltan === 0) return total === 1 ? 'El producto está resuelto' : `Los ${total} productos están resueltos`;
  return `${faltan === 1 ? 'Falta 1' : `Faltan ${faltan}`} de ${total} ${total === 1 ? 'producto' : 'productos'}`;
}

/** Una nota de faltante vale si dice algo (3 letras o más, sin contar espacios): la misma regla que el servidor. */
export function notaValida(nota: string | null | undefined): boolean {
  return (nota ?? '').trim().length >= 3;
}

/** Lo que pasó al cerrar, en una frase: qué se liberó y de qué unidad se bajó. */
export function textoCierre(r: DevolucionCerrarResponse): string {
  const partes: string[] = [];
  const c = r.carretas_liberadas;
  if (c.length) partes.push(`${c.length === 1 ? 'la carreta' : 'las carretas'} ${c.join(', ')}`);
  if (r.posiciones_liberadas > 0) partes.push(r.posiciones_liberadas === 1 ? '1 lugar en posición' : `${r.posiciones_liberadas} lugares en posición`);
  const libero = partes.length ? ` Quedaron libres ${partes.join(' y ')}.` : '';
  const bajo = r.bajado_de ? ` Se bajó de la unidad ${r.bajado_de}.` : '';
  return `${r.devolucion.order_code} quedó regresado.${libero}${bajo}`;
}

/** Hora de México («10:42») si es de hoy; si no, día y hora («12 dic 10:42»). */
export function cuando(iso: string | null | undefined, hoy: string): string {
  if (!iso) return 'Sin dato';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sin dato';
  const hora = d.toLocaleTimeString('es-MX', { timeZone: MX_TZ, hour: '2-digit', minute: '2-digit', hour12: false });
  if (toMxDateKey(d) === hoy) return hora;
  const dia = d.toLocaleDateString('es-MX', { timeZone: MX_TZ, day: 'numeric', month: 'short' }).replace('.', '');
  return `${dia} ${hora}`;
}
