import { esPapelContacto, type DatosContacto, type PapelContacto } from '@megadulces/contracts';

/**
 * `[PQ.3.32]` Los contactos del proveedor en su ficha — el dominio (C1), sin base: lo que se puede escribir y cómo se
 * recuerda lo que llega de otro lado (Visitas, Citas). Plan: anexo C §10.27 (DC65–DC68).
 */

export type TipoErrorContactos = 'invalida' | 'no_encontrada' | 'conflicto';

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

// ── `[PQ.3.33]` Varios ejecutivos, cada uno con sus sucursales (anexo C §10.28; DC69–DC72) ───────────────────────────

/** Un ejecutivo como lo guarda la base: su fila y las sucursales que atiende hoy. */
export interface EjecutivoGuardado extends ContactoGuardado {
  readonly id: string;
  readonly sucursales: readonly string[];
}

const conDatos = (c: ContactoGuardado) => !!(c.nombre || c.email || c.whatsapp);

/**
 * Lo que pasa en la ficha cuando OTRO lugar (Visitas, Citas) recuerda a un ejecutivo:
 *  - `completar`: es alguien que ya está (mismo nombre; o hay uno solo y no se dijo nombre o el suyo estaba vacío). Con
 *    la regla de `fusionarContacto`: se completa sin borrar.
 *  - `agregar`: no hay ninguno. `reusar` = la fila de un ejecutivo que alguien quitó (sin datos), para no dejar filas
 *    vacías.
 *  - `reemplazar`: hay UNO solo y es otra persona: la reemplaza, como hasta PQ.3.32 (DC58, DC66), y suelta sus
 *    sucursales (eran de la anterior).
 *  - `nada`: no se dijo nada, nada cambia, o hay varios y no es ninguno de ellos (no se sabe a cuál). Que entre «sin
 *    plaza» es DC72, la segunda rebanada (PQ.3.33.1), junto con lo que Visitas y Citas ofrecen.
 */
export type DecisionEjecutivo =
  | { readonly accion: 'nada' }
  | { readonly accion: 'completar'; readonly id: string; readonly queda: ContactoGuardado }
  | { readonly accion: 'agregar'; readonly reusar: string | null; readonly queda: ContactoGuardado }
  | { readonly accion: 'reemplazar'; readonly id: string; readonly queda: ContactoGuardado };

const NADA: DecisionEjecutivo = { accion: 'nada' };

export function recordarEjecutivo(previos: readonly EjecutivoGuardado[], nuevo: DatosContacto): DecisionEjecutivo {
  const nombre = nuevo.nombre?.trim() || null;
  const llenos = previos.filter(conDatos);
  const mismo = nombre ? llenos.find((p) => mismoNombre(p.nombre, nombre)) : undefined;
  if (mismo) {
    const queda = fusionarContacto(mismo, nuevo);
    return queda ? { accion: 'completar', id: mismo.id, queda } : NADA;
  }
  if (!llenos.length) {
    const queda = fusionarContacto(null, nuevo);
    return queda ? { accion: 'agregar', reusar: previos.find((p) => !conDatos(p))?.id ?? null, queda } : NADA;
  }
  if (llenos.length > 1) return NADA;
  const unico = llenos[0];
  const queda = fusionarContacto(unico, nuevo);
  if (!queda) return NADA;
  const otraPersona = !!nombre && !!unico.nombre && !mismoNombre(unico.nombre, nombre);
  return { accion: otraPersona ? 'reemplazar' : 'completar', id: unico.id, queda };
}

/**
 * Una sucursal, un ejecutivo por proveedor (DC70): las que se piden para `yo` y ya atiende OTRO ejecutivo (con datos).
 * Se rechazan nombrando a quién: pasarla de uno a otro es quitársela primero (nada se reasigna en silencio).
 */
export function choquesDeSucursal(
  yo: string | null, pedidas: readonly string[], ejecutivos: readonly EjecutivoGuardado[],
): { sucursal: string; de: string }[] {
  const out: { sucursal: string; de: string }[] = [];
  for (const s of pedidas) {
    const otro = ejecutivos.find((e) => e.id !== yo && conDatos(e) && e.sucursales.includes(s));
    if (otro) out.push({ sucursal: s, de: otro.nombre ?? otro.email ?? 'otro ejecutivo' });
  }
  return out;
}

/**
 * «Ana López ya atiende Morelia Madero: quítasela primero.» / «… ya atiende Morelia Madero y Morelia Abastos:
 * quítaselas primero.» La sucursal se nombra, nunca se numera (vocabulario de pantalla).
 */
export function mensajeChoques(choques: readonly { sucursal: string; de: string }[], nombres: ReadonlyMap<string, string>): string {
  const porQuien = new Map<string, string[]>();
  for (const c of choques) porQuien.set(c.de, [...(porQuien.get(c.de) ?? []), nombres.get(c.sucursal) ?? 'una de esas sucursales']);
  return [...porQuien].map(([de, ss]) => ss.length === 1
    ? `${de} ya atiende ${ss[0]}: quítasela primero.`
    : `${de} ya atiende ${ss.slice(0, -1).join(', ')} y ${ss[ss.length - 1]}: quítaselas primero.`).join(' ');
}

/**
 * El orden de los ejecutivos en la ficha: por la primera sucursal que atienden (en el orden de la lista), los «sin plaza»
 * al final, y a la par por nombre. Los que alguien quitó (sin datos) no se listan si hay otro con datos.
 */
export function ordenarEjecutivos<T extends EjecutivoGuardado>(xs: readonly T[], orden: readonly string[]): T[] {
  const llenos = xs.filter(conDatos);
  const lista = llenos.length ? llenos : xs.slice(0, 1);
  const primera = (e: T) => {
    const i = Math.min(...e.sucursales.map((s) => { const k = orden.indexOf(s); return k < 0 ? orden.length : k; }));
    return Number.isFinite(i) ? i : orden.length + 1;
  };
  return [...lista].sort((a, b) => primera(a) - primera(b) || String(a.nombre ?? '').localeCompare(String(b.nombre ?? ''), 'es') || a.id.localeCompare(b.id));
}
