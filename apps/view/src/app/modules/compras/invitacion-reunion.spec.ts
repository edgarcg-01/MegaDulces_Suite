import { describe, expect, it } from 'vitest';
import type { ResultadoInvitacion } from '@megadulces/contracts';
import { avisoDeInvitacion, faltanEnPalabras, invitacionEnPalabras } from './invitacion-reunion';

/** `[PQ.3.12]` La invitación por correo, en palabras (sin Angular). */
const r = (o: Partial<ResultadoInvitacion> = {}): ResultadoInvitacion => ({
  motivo: 'agendada', estado: 'sent', a: [{ nombre: 'Ana', lado: 'internal' }, { nombre: 'Luis', lado: 'supplier' }], faltan: [],
  por_que: null, cuando: '2026-12-02T23:30:00Z', por: 'Ana Compras', ...o,
});

describe('[PQ.3.12] la invitación en palabras', () => {
  it('salió: a cuántas personas, cuándo (día de México) y por qué cambio', () => {
    // 23:30 UTC del 2 de diciembre son las 17:30 del miércoles 2 en México (cortar el ISO daría lo mismo aquí; a las 01:00 UTC no).
    expect(invitacionEnPalabras(r())).toBe('La invitación se mandó el miércoles 2 de diciembre (al agendarla, Ana Compras) a 2 personas.');
    expect(invitacionEnPalabras(r({ a: [{ nombre: 'Ana', lado: 'internal' }], motivo: 'reprogramada', por: null })))
      .toBe('La invitación se mandó el miércoles 2 de diciembre (al cambiarla) a 1 persona.');
    expect(invitacionEnPalabras(r({ motivo: 'cancelada' }))).toMatch(/^El aviso de cancelación se mandó/);
  });

  it('no salió: con su porqué (el que arma la API); no contestó: puede que haya salido; nunca: se dice', () => {
    expect(invitacionEnPalabras(r({ estado: 'failed', por_que: 'el correo de la Suite no tiene su contraseña de aplicación de Google (lo arregla Sistemas)' })))
      .toBe('La invitación no salió el miércoles 2 de diciembre (al agendarla, Ana Compras): el correo de la Suite no tiene su contraseña de aplicación de Google (lo arregla Sistemas).');
    expect(invitacionEnPalabras(r({ estado: 'timeout', por_que: 'el servidor de correo no contestó a tiempo: puede que haya salido' })))
      .toMatch(/no se confirmó .*puede que haya salido\.$/);
    expect(invitacionEnPalabras(null)).toBe('Todavía no se ha mandado ninguna invitación de esta reunión.');
  });

  it('el aviso al guardar: lo que pasó con la invitación, o nada si no hubo', () => {
    expect(avisoDeInvitacion(r())).toBe(' La invitación salió a 2 personas.');
    expect(avisoDeInvitacion(r({ estado: 'off', por_que: 'el correo de la Suite está apagado (sin configurar): no se intentó' })))
      .toBe(' La invitación no salió: el correo de la Suite está apagado (sin configurar): no se intentó.');
    expect(avisoDeInvitacion(r({ motivo: 'cancelada', a: [{ nombre: 'Ana', lado: 'internal' }] }))).toBe(' El aviso de cancelación salió a 1 persona.');
    expect(avisoDeInvitacion(null)).toBe('');
    expect(avisoDeInvitacion(undefined)).toBe('');
  });

  it('a quién no le llega, por nombre, el del proveedor marcado; nadie, null', () => {
    expect(faltanEnPalabras([{ nombre: 'Beto', lado: 'internal' }])).toBe('No le llega a Beto: no tiene correo registrado.');
    expect(faltanEnPalabras([{ nombre: 'Beto', lado: 'internal' }, { nombre: 'Luis', lado: 'supplier' }]))
      .toBe('No le llega a Beto y Luis (del proveedor): no tienen correo registrado.');
    expect(faltanEnPalabras([])).toBeNull();
  });
});
