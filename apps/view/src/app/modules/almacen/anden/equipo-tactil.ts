/**
 * El equipo de mano del andén (la PDA, un teléfono): se opera con el dedo y no tiene mouse. Ahí la pantalla trae sus propias
 * teclas: el teclado de Android tapa más de la mitad y no deja ver qué producto se está recibiendo (medido en la N60, 2026-12-29).
 */
export function esEquipoDeMano(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
}
