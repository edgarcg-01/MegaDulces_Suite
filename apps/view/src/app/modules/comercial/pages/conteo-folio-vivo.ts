/**
 * `[ICR.PB.4]` ¿El folio todavía admite capturas? Conteo y revisión, y también **`open`**: un 13+13 en preconteo está
 * abierto y la bodega reservada SE CUENTA. ⛔ Antes «Contar» trataba `open` como folio cerrado y descartaba las
 * capturas rechazadas de quien precontaba («ya no admite conteos»). Ningún otro folio nace `open`.
 */
const ADMITEN_CONTEO: ReadonlySet<string> = new Set(['open', 'counting', 'review']);

export function folioAdmiteConteo(estado: string): boolean {
  return ADMITEN_CONTEO.has(estado);
}
