import {
  ETIQUETA_PAPEL_CONTACTO, PAPELES_CONTACTO, tieneContacto, USO_PAPEL_CONTACTO, validarCampoContacto,
  type ContactoEnKepler, type ContactoProveedor, type ContactosDelProveedor, type GuardarContactoDto, type PapelContacto,
} from '@megadulces/contracts';
import { ligaWhatsApp } from '@megadulces/contracts/finance/aviso-de-pago';
import { fechaMx } from './acuerdos-proveedores';
import { diaCorto } from './citas-proveedores';

/**
 * `[PQ.3.32]` Los contactos del proveedor en su ficha — lo que la pantalla pone en palabras (anexo C §10.27; DC65–DC67).
 * Funciones puras: se prueban sin Angular (`contactos-proveedor.spec.ts`).
 */

export const etiquetaPapel = (p: PapelContacto) => ETIQUETA_PAPEL_CONTACTO[p];
export const usoPapel = (p: PapelContacto) => USO_PAPEL_CONTACTO[p];
export const hayContacto = tieneContacto;

/** `523312345678` → `33 1234 5678` (sin la lada de país, como se dicta). Lo que no tiene esa forma, tal cual. */
export function whatsappLegible(n: string | null): string {
  if (!n) return '';
  const d = n.replace(/\D/g, '');
  const diez = d.length === 12 && d.startsWith('52') ? d.slice(2) : d.length === 10 ? d : null;
  return diez ? `${diez.slice(0, 2)} ${diez.slice(2, 6)} ${diez.slice(6)}` : n;
}

/** El enlace para escribirle por WhatsApp, con un saludo por su nombre (el número ya viene normalizado). */
export function enlaceWhatsApp(c: Pick<ContactoProveedor, 'nombre' | 'whatsapp'>): string {
  return ligaWhatsApp(c.whatsapp, c.nombre ? `Hola, ${c.nombre}. ` : 'Hola. ');
}

/** «Lo corrigió Ana López el jue 4 dic.» — o «Lo quitó …» si la fila quedó sin datos. */
export function quienYCuando(c: Pick<ContactoProveedor, 'nombre' | 'email' | 'whatsapp' | 'actualizado_por' | 'actualizado'>): string | null {
  if (!c.actualizado_por) return null;
  const verbo = hayContacto(c) ? 'Lo corrigió' : 'Lo quitó';
  return c.actualizado ? `${verbo} ${c.actualizado_por} el ${diaCorto(fechaMx(c.actualizado))}.` : `${verbo} ${c.actualizado_por}.`;
}

/**
 * La línea de arriba: cuántos papeles tienen a alguien y, porque de eso depende que la invitación de Citas le llegue al
 * proveedor (PQ.3.12), cuántos tienen correo.
 */
export function respuestaContactos(d: Pick<ContactosDelProveedor, 'contactos'>): string {
  const con = d.contactos.filter(hayContacto);
  if (!con.length) return 'Sin contactos todavía: la invitación de Citas no le llega a nadie del proveedor.';
  const conCorreo = con.filter((c) => !!c.email).length;
  const papeles = `${con.length} de ${d.contactos.length} papeles con contacto`;
  if (!conCorreo) return `${papeles}; ninguno con correo: la invitación de Citas no le llega a nadie del proveedor.`;
  return `${papeles}; ${conCorreo} con correo.`;
}

/** Lo que trae Kepler, en una línea (o por qué no se sabe). */
export function keplerEnPalabras(k: ContactoEnKepler): string {
  if (!k.measured) return k.note;
  if (!k.correo && !k.telefonos.length) return 'Kepler no trae correo ni teléfono de este proveedor.';
  const partes = [k.correo ? `correo ${k.correo}` : null, k.telefonos.length ? `tel. ${k.telefonos.join(', ')}` : null].filter(Boolean);
  return `En Kepler: ${partes.join(' · ')}.`;
}

/** El formulario del diálogo: lo que falta corregir antes de guardar (el MISMO texto que daría la API). */
export function faltaEnContacto(f: GuardarContactoDto): string | null {
  for (const k of ['nombre', 'email', 'whatsapp'] as const) {
    const r = validarCampoContacto(k, f[k]);
    if ('error' in r) return r.error;
  }
  return null;
}

/** El formulario arranca con lo que hay (el WhatsApp como se dicta, no con el 52). */
export function formularioDe(c: Pick<ContactoProveedor, 'nombre' | 'email' | 'whatsapp'>): { nombre: string; email: string; whatsapp: string } {
  return { nombre: c.nombre ?? '', email: c.email ?? '', whatsapp: whatsappLegible(c.whatsapp) };
}

// ── `[PQ.3.32.2]` Citas propone a la gente del proveedor desde la ficha (DC68) ───────────────────────────────────────

/** Un renglón del proveedor en el formulario de Citas (lo que importa para proponer). */
export interface RenglonProveedor {
  id: string | null;
  name: string;
  job_title: string;
  email: string;
  contact_role: PapelContacto | null;
}

const vacio = (r: RenglonProveedor) => !r.id && !r.name.trim() && !r.job_title.trim() && !r.email.trim() && !r.contact_role;
const mismo = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Un contacto de la ficha como renglón de la reunión: con su papel (así lo que se corrija ahí se recuerda en la ficha). */
export const renglonDeLaFicha = (c: ContactoProveedor): RenglonProveedor =>
  ({ id: null, name: c.nombre ?? '', job_title: '', email: c.email ?? '', contact_role: c.papel });

/** Los de la ficha que se pueden agregar: con nombre, y ni su papel ni su nombre están ya en la reunión. */
export function disponiblesDeLaFicha(contactos: readonly ContactoProveedor[], renglones: readonly RenglonProveedor[]): ContactoProveedor[] {
  return contactos.filter((c) => !!c.nombre
    && !renglones.some((r) => r.contact_role === c.papel || (!!r.name.trim() && mismo(r.name, c.nombre ?? ''))));
}

/**
 * Al elegir el proveedor de una reunión NUEVA: si todavía nadie del proveedor está escrito, va el ejecutivo de la ficha
 * (el que atiende a Compras y va a las citas). Si ya escribieron a alguien, no se toca. `null` = no cambia nada.
 */
export function propuestaInicial(contactos: readonly ContactoProveedor[], renglones: readonly RenglonProveedor[]): RenglonProveedor[] | null {
  if (renglones.some((r) => !vacio(r))) return null;
  const eje = contactos.find((c) => c.papel === 'ejecutivo' && !!c.nombre);
  return eje ? [renglonDeLaFicha(eje)] : null;
}

/** Agregar uno de la ficha: ocupa el renglón vacío si lo hay. */
export function agregarDeLaFicha(renglones: readonly RenglonProveedor[], c: ContactoProveedor): RenglonProveedor[] {
  const llenos = renglones.filter((r) => !vacio(r));
  return [...llenos, renglonDeLaFicha(c)];
}

/** «Ejecutivo de ventas · Ana López» para el botón que lo agrega. */
export const botonDeLaFicha = (c: ContactoProveedor) => `${etiquetaPapel(c.papel)}: ${c.nombre ?? ''}${c.email ? '' : ' (sin correo)'}`;

/** Las opciones del papel en un renglón de la reunión. */
export const OPCIONES_PAPEL: readonly { label: string; value: PapelContacto | null }[] = [
  { label: 'Sin papel', value: null },
  ...PAPELES_CONTACTO.map((p) => ({ label: ETIQUETA_PAPEL_CONTACTO[p], value: p })),
];

/** Lo que se dice al guardar. */
export function avisoGuardado(papel: PapelContacto, f: GuardarContactoDto): string {
  const vacio = !String(f.nombre ?? '').trim() && !String(f.email ?? '').trim() && !String(f.whatsapp ?? '').trim();
  return vacio ? `${etiquetaPapel(papel)}: contacto quitado.` : `${etiquetaPapel(papel)}: guardado.`;
}
