/**
 * `[MCP.40.3.1b]` — **El peso real del granel (D10).** Anexo TK de MCP, ADR-132.
 *
 * Un renglón vendido suelto en kg (presentación `KG`, factor 1) se cobra por lo que pesó, no por lo que se pidió: en el
 * 02927 el pedido decía 22 kg y se pesaron 20.86. La cajera teclea el peso en «Cobrar en Kepler»; aquí se valida y se
 * rehace el renglón.
 *
 * ⭐ El precio NO cambia (D3: manda el del pedido): es el precio por kg con impuestos que ya traía el renglón, a dos
 * decimales —lo único que guarda Kepler (`c13 = c9 × c12`)—, por el peso real.
 *
 * ⛔ Falla cerrada: un peso que no se entiende no se adivina. Y un peso fuera de [la mitad, el doble] de lo pedido se
 * rechaza: 208.6 por 20.86 cobraría diez veces, y 2.086 la décima parte. Lo que de verdad cambió tanto se corrige en la
 * revisión del pedido o se cobra en Kepler.
 */
import { redondear2 } from '@megadulces/contracts';

/** Lo mínimo del renglón que hace falta para aplicar el peso. */
export interface LineaConPeso {
  /** `order_lines.id`. */
  id: string;
  sku: string;
  cantidad: number;
  presentacion: string | null;
  factor: number | null;
  importe: number;
  pesoConfirmado?: boolean;
  /** La cantidad que traía el pedido antes de aplicar el peso (sólo en los renglones pesados). */
  cantidadPedida?: number;
}

export interface PesoCapturado { line_id: string; kg: number }

/** ¿Se vende suelto en kg? Un bulto de 15 kg no es granel: su peso es el factor. */
export function esGranel(l: { presentacion: string | null; factor: number | null }): boolean {
  return (l.presentacion ?? '').trim().toUpperCase() === 'KG' && (l.factor ?? 1) === 1;
}

const decimales = (n: number): number => { const s = String(n); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };

/**
 * Lee los pesos de la petición: del cuerpo (`[{ line_id, kg }]`) o del parámetro de la vista previa
 * (`"<line_id>:20.86,<line_id>:5"`). Devuelve lo que entendió y, aparte, lo que no: nunca descarta en silencio.
 */
export function leerPesos(crudo: unknown): { pesos: PesoCapturado[]; motivos: string[] } {
  const pesos: PesoCapturado[] = [];
  const motivos: string[] = [];
  if (crudo == null || crudo === '') return { pesos, motivos };
  let pares: Array<{ id: unknown; kg: unknown }>;
  if (typeof crudo === 'string') {
    pares = crudo.split(',').map((p) => p.trim()).filter(Boolean).map((p) => { const i = p.lastIndexOf(':'); return { id: i < 0 ? '' : p.slice(0, i), kg: i < 0 ? p : p.slice(i + 1) }; });
  } else if (Array.isArray(crudo)) {
    pares = crudo.map((p) => ({ id: (p as { line_id?: unknown } | null)?.line_id, kg: (p as { kg?: unknown } | null)?.kg }));
  } else {
    return { pesos, motivos: ['Los pesos no vienen en una forma que se entienda'] };
  }
  const vistos = new Set<string>();
  for (const p of pares) {
    const id = String(p.id ?? '').trim();
    const texto = typeof p.kg === 'number' ? String(p.kg) : String(p.kg ?? '').trim();
    if (!id) { motivos.push(`Un peso viene sin su renglón («${texto}»)`); continue; }
    if (vistos.has(id)) { motivos.push('Un renglón trae dos pesos'); continue; }
    vistos.add(id);
    // Sólo dígitos y un punto: «20,86» no se adivina (en México la coma separa miles).
    if (!/^\d+(\.\d+)?$/.test(texto)) { motivos.push(`Peso ilegible: «${texto}». Escríbelo en kg con punto decimal, como 20.86`); continue; }
    pesos.push({ line_id: id, kg: Number(texto) });
  }
  return { pesos, motivos };
}

/**
 * Aplica los pesos a los renglones. Los que no son granel no se tocan; un peso para un renglón que no es granel, o de otro
 * pedido, es un motivo (no se ignora). Devuelve renglones NUEVOS: no cambia los que recibe.
 */
export function aplicarPesos<T extends LineaConPeso>(lineas: readonly T[], pesos: readonly PesoCapturado[]): { lineas: T[]; motivos: string[] } {
  const motivos: string[] = [];
  const porId = new Map(lineas.map((l) => [l.id, l]));
  const kgDe = new Map<string, number>();
  for (const p of pesos) {
    const l = porId.get(p.line_id);
    if (!l) { motivos.push('Un peso es de un renglón que no está en este pedido'); continue; }
    if (!esGranel(l)) { motivos.push(`${l.sku}: no se vende suelto en kg, no lleva peso`); continue; }
    if (!(p.kg > 0) || !Number.isFinite(p.kg)) { motivos.push(`${l.sku}: el peso tiene que ser mayor que cero`); continue; }
    if (decimales(p.kg) > 3) { motivos.push(`${l.sku}: Kepler guarda 3 decimales y el peso trae más (${p.kg} kg)`); continue; }
    if (p.kg > l.cantidad * 2 || p.kg < l.cantidad / 2) {
      motivos.push(`${l.sku}: ${p.kg} kg queda fuera de la mitad y el doble de lo pedido (${l.cantidad} kg). Revisa el peso; si de verdad cambió tanto, corrige el pedido en la revisión o cóbralo en Kepler`);
      continue;
    }
    kgDe.set(l.id, p.kg);
  }
  const salida = lineas.map((l) => {
    const kg = kgDe.get(l.id);
    if (kg == null) return l;
    const precio = redondear2(l.importe / l.cantidad);
    return { ...l, cantidad: kg, importe: redondear2(kg * precio), pesoConfirmado: true, cantidadPedida: l.cantidad };
  });
  return { lineas: salida, motivos };
}
