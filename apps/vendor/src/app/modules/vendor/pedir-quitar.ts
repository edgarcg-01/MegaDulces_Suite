/**
 * `[MCP.56]` «Pedir quitar»: con el surtido ya empezado, el vendedor ya no corrige el pedido (D1 de MCP.18), pero sí
 * puede PEDIR que se quite un producto, con su motivo. Lo quita el surtidor; si ya terminó, la caja al revisar. Reglas puras;
 * el servidor decide lo mismo (\`bloqueoParaPedirQuitar\`) y es quien manda.
 */
import { MOTIVOS_PEDIR_QUITAR, etiquetaDeMotivo, type PresaleSellerOrder } from '@megadulces/contracts';
import type { PresaleSellerSearchOrder } from '@megadulces/contracts';
import type { LineaDelPedido } from './articulos-pedido';

/** Quién lo va a quitar: el surtidor mientras surte; si ya terminó, la caja al revisar. */
export function quienQuita(p: Pick<PresaleSellerOrder, 'finished'>): string {
  return p.finished ? 'La caja lo quita al revisar' : 'El surtidor lo quita';
}

/** ¿Este pedido admite peticiones? Tuyo, agendado, ya en surtido y sin revisar, cobrar ni entregar. */
export function puedePedirQuitar(p: PresaleSellerOrder): boolean {
  const mio = (p as Partial<PresaleSellerSearchOrder>).is_mine !== false;
  return mio && p.status === 'confirmed' && !!p.started && !p.reviewed && !p.review && !p.charge && !p.delivered_at
    && !p.report?.order_cancelled;
}

/** La petición de un renglón vivo del pedido, en palabras; \`null\` = no la hay (o el renglón ya no existe). */
export function peticionDe(lineas: readonly LineaDelPedido[] | null | undefined, clave: string): { motivo: string; nota: string | null } | null {
  const l = (lineas ?? []).find((x) => x.id === clave);
  if (!l?.removal_requested_at || !l.removal_reason) return null;
  return {
    motivo: etiquetaDeMotivo(MOTIVOS_PEDIR_QUITAR, l.removal_reason) ?? l.removal_reason,
    nota: String(l.removal_reason_note ?? '').trim() || null,
  };
}

/** ¿El renglón \`clave\` sigue vivo en el pedido? Sólo a esos se les puede pedir quitar. */
export function esRenglonVivo(lineas: readonly LineaDelPedido[] | null | undefined, clave: string): boolean {
  return (lineas ?? []).some((x) => x.id === clave);
}

/** El renglón con la petición puesta (\`motivo\`) o retirada (\`null\`), como la devolvió el servidor. */
export function conPeticion(
  lineas: readonly LineaDelPedido[],
  clave: string,
  peticion: { at: string; reason: string; reason_note: string | null } | null,
): LineaDelPedido[] {
  return lineas.map((l) => (l.id !== clave ? l : {
    ...l,
    removal_requested_at: peticion?.at ?? null,
    removal_reason: peticion?.reason ?? null,
    removal_reason_note: peticion?.reason_note ?? null,
  }));
}
