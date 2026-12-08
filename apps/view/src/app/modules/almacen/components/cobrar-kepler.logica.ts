/**
 * `[MCP.40.3.1]` — La lógica pura de «Cobrar en Kepler» en Revisión de pedidos (anexo TK de MCP, ADR-132).
 *
 * Tres preguntas que la pantalla contesta sin tocar el DOM, para poder probarlas solas: qué se le dice a la cajera con la
 * vista previa del servidor, cómo se lee un renglón, y qué significa cada respuesta de cobrar.
 */
import type { PresaleKeplerTicketLine, PresaleKeplerTicketPreview, PresaleKeplerTicketResponse } from '@megadulces/contracts';

export type VistaCobro =
  /** El pedido ya tiene su ticket de Kepler ligado: no hay nada que cobrar aquí. */
  | { tipo: 'cobrado'; folio: string }
  /** La compuerta deja escribir ahora. */
  | { tipo: 'listo' }
  /** No se puede, y se dice TODO lo que falta. */
  | { tipo: 'no_se_puede'; motivos: string[] };

/**
 * El documento ligado manda sobre los motivos: con liga, el servidor también contesta `can_write: false`, y leerlo como
 * «no se puede» le diría a la cajera que falta algo cuando el pedido ya está cobrado.
 */
export function vistaDe(p: PresaleKeplerTicketPreview): VistaCobro {
  if (p.linked_document) return { tipo: 'cobrado', folio: p.linked_document };
  if (p.can_write) return { tipo: 'listo' };
  return { tipo: 'no_se_puede', motivos: p.reasons.length ? p.reasons : ['El servidor no dijo por qué. Vuelve a preguntar.'] };
}

const numero = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 });

/**
 * La cantidad del renglón con su unidad. `quantity` viene en la unidad base de Kepler; con presentación y factor se dice
 * en la presentación vendida (50 con factor 25 → «2 CJA»). Sin factor no se convierte: se dice la cantidad y que es la
 * unidad base, en vez de ponerle una unidad que no se conoce.
 */
export function cantidadDe(l: PresaleKeplerTicketLine): string {
  // [MCP.40.3.1b] El granel ya pesado dice las dos cantidades: lo que se cobra y lo que decía el pedido.
  if (l.ordered_quantity != null) return `${numero.format(l.quantity)} kg pesados (el pedido decía ${numero.format(l.ordered_quantity)} kg)`;
  if (l.needs_weight) return `${numero.format(l.quantity)} kg en el pedido, sin pesar`;
  const factor = Number(l.unit_factor);
  if (l.unit && factor > 0) return `${numero.format(l.quantity / factor)} ${l.unit}`;
  if (l.unit) return `${numero.format(l.quantity)} en unidad base (se vende por ${l.unit})`;
  return `${numero.format(l.quantity)} en unidad base`;
}

/**
 * `[MCP.40.3.1b]` El peso tecleado, en kg. Sólo dígitos y un punto: «20,86» no se adivina (la coma separa miles), se
 * pide otra vez. Los espacios de alrededor sí se perdonan. null = todavía no es un peso.
 */
export function pesoDe(texto: string | null | undefined): number | null {
  const s = String(texto ?? '').trim();
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

/**
 * Los pesos listos para mandar: uno por cada renglón a granel. `completos: false` = falta alguno o no se entiende, y
 * entonces no se manda ninguno (el servidor diría «falta el peso» igual, pero así no viaja un pedido a medio pesar).
 */
export function pesosDe(lines: readonly PresaleKeplerTicketLine[], capturas: Readonly<Record<string, string>>): { completos: boolean; weights: Array<{ line_id: string; kg: number }> } {
  const granel = lines.filter((l) => l.needs_weight && l.line_id);
  const weights: Array<{ line_id: string; kg: number }> = [];
  for (const l of granel) {
    const kg = pesoDe(capturas[l.line_id as string]);
    if (kg == null) return { completos: false, weights: [] };
    weights.push({ line_id: l.line_id as string, kg });
  }
  return { completos: true, weights };
}

/** Para saber si lo tecleado ya es lo que el servidor calculó. */
export const firmaDePesos = (w: ReadonlyArray<{ line_id: string; kg: number }>): string => w.map((x) => `${x.line_id}:${x.kg}`).join(',');

export interface ResultadoCobro {
  tono: 'ok' | 'mal';
  titulo: string;
  /** Renglones «etiqueta: valor» que se quedan en pantalla (los folios se copian a mano en la caja). */
  datos: Array<{ etiqueta: string; valor: string }>;
  motivos: string[];
}

export function resultadoDe(r: PresaleKeplerTicketResponse, dinero: (n: number) => string): ResultadoCobro {
  if (r.status === 'escrito') {
    return {
      tono: 'ok', titulo: 'Cobrado en Kepler', motivos: [],
      datos: [
        { etiqueta: 'Ticket', valor: r.folio_digital },
        { etiqueta: 'Factura no fiscal', valor: r.invoice },
        { etiqueta: 'Total con impuestos', valor: dinero(r.total_with_taxes) },
      ],
    };
  }
  if (r.status === 'ya_estaba') {
    return {
      tono: 'ok', titulo: 'Kepler ya tenía el ticket de este pedido', motivos: ['No se escribió otro: se ligó el que ya estaba.'],
      datos: [{ etiqueta: 'Ticket', valor: r.folio_digital }],
    };
  }
  return {
    tono: 'mal',
    titulo: r.status === 'apagado' ? 'Cobrar en Kepler está apagado' : 'No se cobró en Kepler',
    datos: [],
    motivos: r.reasons.length ? r.reasons : ['El servidor no dijo por qué.'],
  };
}

/**
 * Un error de red o del servidor al cobrar NO dice que no se escribió: el `COMMIT` pudo pasar y perderse la respuesta. Por
 * eso el texto nunca afirma «no se cobró» salvo en el 403 (rebota antes de llegar al escritor). El 409 trae el folio que
 * Kepler ya tiene y se muestra tal cual.
 */
export function errorDeCobro(e: unknown): string {
  const err = e as { status?: number; error?: { message?: string | string[] } } | null;
  const status = Number(err?.status ?? 0) || 0;
  const m = err?.error?.message;
  const texto = Array.isArray(m) ? m.join(' ') : (m ?? '');
  if (status === 403) return 'Tu usuario no tiene el permiso «Cobrar la preventa en Kepler». No se escribió nada.';
  if (status === 409 && texto) return texto;
  if (status === 0) return 'No hubo respuesta del servidor. Puede que el ticket sí se haya escrito: toca «Volver a preguntar» antes de intentar otra vez.';
  return `${texto || `El servidor contestó con un error (${status}).`} Puede que el ticket sí se haya escrito: toca «Volver a preguntar» antes de intentar otra vez.`;
}

/** Lo mismo para la vista previa, que no escribe: aquí sí se puede decir que no pasó nada. */
export function errorDeVistaPrevia(e: unknown): string {
  const err = e as { status?: number; error?: { message?: string | string[] } } | null;
  const status = Number(err?.status ?? 0) || 0;
  if (status === 403) return 'Tu usuario no tiene el permiso «Cobrar la preventa en Kepler».';
  if (status === 0) return 'No hubo respuesta del servidor.';
  const m = err?.error?.message;
  return (Array.isArray(m) ? m.join(' ') : m) || `El servidor contestó con un error (${status}).`;
}
