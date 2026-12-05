import { esPapelContacto, type DatosContacto, type PapelContacto } from '@megadulces/contracts';

/**
 * `[PQ.3.32]` Los contactos del proveedor en su ficha — el dominio (C1), sin base: lo que se puede escribir y cómo se
 * recuerda lo que llega de otro lado (Visitas, Citas). Plan: anexo C §10.27 (DC65–DC68).
 */

export type TipoErrorContactos = 'invalida' | 'no_encontrada';

export class ContactosError extends Error {
  constructor(readonly tipo: TipoErrorContactos, mensaje: string) {
    super(mensaje);
    this.name = 'ContactosError';
  }
}

/** Lo guardado de un papel (o lo que queda). */
export interface ContactoGuardado {
  readonly nombre: string | null;
  readonly email: string | null;
  readonly whatsapp: string | null;
}

/** La clave de acreedor de Kepler como llega en la ruta: sin espacios, hasta 40. */
export function exigirCodigo(crudo: unknown): string {
  const c = typeof crudo === 'string' ? crudo.trim() : '';
  if (!c || c.length > 40) throw new ContactosError('invalida', 'Falta la clave del proveedor.');
  return c;
}

export function exigirPapel(crudo: unknown): PapelContacto {
  if (!esPapelContacto(crudo)) throw new ContactosError('invalida', 'Papel desconocido: ejecutivo, cobranza, mercadotecnia o gerente.');
  return crudo;
}

/** El mismo nombre aunque cambien mayúsculas, acentos o espacios («José  Pérez» = «jose perez»). */
export function mismoNombre(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (x: string | null | undefined) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return n(a) !== '' && n(a) === n(b);
}

/**
 * Lo que queda en la ficha cuando OTRO lugar recuerda a alguien de ese papel (Visitas al ofrecer horarios, DC58; Citas
 * al guardar la reunión, DC68). Sólo cuenta lo que se dijo con valor: un campo vacío no borra nada.
 *  - **Otra persona** (el nombre cambió): se reemplaza entera. Lo que no se dijo queda vacío: el correo y el WhatsApp
 *    que había eran de la anterior.
 *  - **La misma persona** (mismo nombre, o la ficha no tenía nombre): se completa con lo que se dijo, sin borrar lo demás.
 * `null` = no cambia nada (no se reescribe ni se mueve quién y cuándo).
 */
export function fusionarContacto(previo: ContactoGuardado | null, nuevo: DatosContacto): ContactoGuardado | null {
  const dicho = {
    nombre: nuevo.nombre?.trim() || null,
    email: nuevo.email?.trim() || null,
    whatsapp: nuevo.whatsapp?.trim() || null,
  };
  if (!dicho.nombre && !dicho.email && !dicho.whatsapp) return null;
  const p: ContactoGuardado = previo ?? { nombre: null, email: null, whatsapp: null };
  const otraPersona = !!dicho.nombre && !!p.nombre && !mismoNombre(p.nombre, dicho.nombre);
  const queda: ContactoGuardado = otraPersona
    ? { nombre: dicho.nombre, email: dicho.email, whatsapp: dicho.whatsapp }
    : { nombre: dicho.nombre ?? p.nombre, email: dicho.email ?? p.email, whatsapp: dicho.whatsapp ?? p.whatsapp };
  const igual = previo !== null && queda.nombre === p.nombre && queda.email === p.email && queda.whatsapp === p.whatsapp;
  return igual ? null : queda;
}
