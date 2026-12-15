import {
  ETIQUETA_PAPEL_CONTACTO, PAPELES_CONTACTO, plazasDeCompra, sucursalesEnPalabras, sucursalesSinEjecutivo, tieneContacto,
  USO_PAPEL_CONTACTO, validarCampoContacto, warehouseName,
  type ContactoEnKepler, type ContactoProveedor, type ContactosDelProveedor, type GuardarContactoDto, type PapelContacto,
  type SucursalDeCompra,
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
  // `[PQ.3.33]` Se cuentan PAPELES, no personas: el ejecutivo puede venir más de una vez.
  const todos = new Set(d.contactos.map((c) => c.papel));
  const con = new Set(d.contactos.filter(hayContacto).map((c) => c.papel));
  if (!con.size) return 'Sin contactos todavía: la invitación de Citas no le llega a nadie del proveedor.';
  const conCorreo = new Set(d.contactos.filter((c) => hayContacto(c) && !!c.email).map((c) => c.papel)).size;
  const papeles = `${con.size} de ${todos.size} papeles con contacto`;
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

/**
 * Los de la ficha que se pueden agregar: con nombre, y ni su papel ni su nombre están ya en la reunión. `[PQ.3.33]` El
 * ejecutivo puede ser varios (DC69): a él sólo lo descarta su nombre.
 */
export function disponiblesDeLaFicha(contactos: readonly ContactoProveedor[], renglones: readonly RenglonProveedor[]): ContactoProveedor[] {
  return contactos.filter((c) => !!c.nombre
    && !renglones.some((r) => (c.papel !== 'ejecutivo' && r.contact_role === c.papel) || (!!r.name.trim() && mismo(r.name, c.nombre ?? ''))));
}

/**
 * Al elegir el proveedor de una reunión NUEVA: si todavía nadie del proveedor está escrito, va el ejecutivo de la ficha
 * (el que atiende a Compras y va a las citas). Si ya escribieron a alguien, no se toca. `null` = no cambia nada.
 * `[PQ.3.33]` Con varios ejecutivos no se adivina (la reunión no dice sucursal, DC71): quedan a un clic.
 */
export function propuestaInicial(contactos: readonly ContactoProveedor[], renglones: readonly RenglonProveedor[]): RenglonProveedor[] | null {
  if (renglones.some((r) => !vacio(r))) return null;
  const ejes = contactos.filter((c) => c.papel === 'ejecutivo' && !!c.nombre);
  return ejes.length === 1 ? [renglonDeLaFicha(ejes[0])] : null;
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

// ── `[PQ.3.33]` Varios ejecutivos, cada uno con sus sucursales (anexo C §10.28; DC69, DC70) ─────────────────────────────

type Ficha = Pick<ContactosDelProveedor, 'contactos' | 'cobertura'>;
const ejecutivosConDatos = (d: Ficha) => d.contactos.filter((c) => c.papel === 'ejecutivo' && hayContacto(c));

/** La lista para nombrar sucursales; sin ella (no se pudo leer), cada una por su nombre de siempre y sin plaza. */
function sucursalesConocidas(d: Ficha): readonly SucursalDeCompra[] {
  if (d.cobertura?.measured) return d.cobertura.sucursales;
  const codes = [...new Set(d.contactos.flatMap((c) => c.sucursales ?? []))].sort();
  return codes.map((code) => ({ code, nombre: warehouseName(code) || code, plaza: null }));
}

/**
 * «Atiende La Piedad y Zamora» bajo un ejecutivo. `null` = no se dice: uno solo y sin sucursales atiende todo, como
 * siempre. Con varios, el que no tiene sucursales dice «Sin sucursales asignadas».
 */
export function atiendeEnPalabras(c: ContactoProveedor, d: Ficha): string | null {
  if (c.papel !== 'ejecutivo' || !hayContacto(c)) return null;
  const suyas = c.sucursales ?? [];
  if (!suyas.length) return ejecutivosConDatos(d).length > 1 ? 'Sin sucursales asignadas' : null;
  return `Atiende ${sucursalesEnPalabras(suyas, sucursalesConocidas(d))}`;
}

/**
 * Qué quiere decir no marcar ninguna en el diálogo (`yo` = su id; `null` = uno nuevo): el único ejecutivo atiende
 * todas; con otro en la ficha, se queda sin sucursales. Así la casilla vacía no dice «ninguna» donde la ficha dice «todas».
 */
export function ningunaMarcada(d: Ficha, yo: string | null): string {
  const hayOtro = ejecutivosConDatos(d).some((c) => !yo || c.id !== yo);
  return hayOtro ? 'Ninguna marcada: queda sin sucursales asignadas.' : 'Ninguna marcada: atiende todas.';
}

/**
 * «Sin ejecutivo: CEDIS» debajo de los ejecutivos, en cuanto la ficha reparte sucursales (alguno tiene). `null` si no las
 * reparte, si todas tienen a alguien o si no se pudo leer la lista (no se afirma lo que no se sabe).
 */
export function sinEjecutivoEnPalabras(d: Ficha): string | null {
  if (!d.cobertura?.measured || !ejecutivosConDatos(d).some((c) => (c.sucursales?.length ?? 0) > 0)) return null;
  const faltan = sucursalesSinEjecutivo(d);
  return faltan.length ? `Sin ejecutivo: ${sucursalesEnPalabras(faltan.map((s) => s.code), d.cobertura.sucursales)}` : null;
}

/** «Agregar otro ejecutivo» sólo cuando la ficha ya admite varios y hay al menos uno (el primero se agrega en su renglón). */
export const puedeAgregarEjecutivo = (d: Ficha): boolean => !!d.cobertura?.admite_varios && ejecutivosConDatos(d).length > 0;

/** Una casilla del diálogo: la sucursal y, si la atiende OTRO ejecutivo, quién (DC70: una sucursal, un ejecutivo). */
export interface CasillaSucursal {
  readonly code: string;
  readonly nombre: string;
  readonly ocupadaPor: string | null;
}

/**
 * Una plaza del diálogo. `conCasilla` = tiene casilla propia para marcarla entera (más de una sucursal). `ocupadaPor` =
 * la atiende ENTERA otro mismo ejecutivo: se dice una vez, en la plaza, y no en cada sucursal (la prueba visual lo vio
 * repetido seis veces, y en el celular cada una en dos renglones).
 */
export interface GrupoSucursales {
  readonly plaza: string | null;
  readonly conCasilla: boolean;
  readonly ocupadaPor: string | null;
  readonly sucursales: readonly CasillaSucursal[];
}

/** Las casillas del diálogo de un ejecutivo (`yo` = su id; `null` = uno nuevo), agrupadas por plaza. Sin lista, ninguna. */
export function gruposDeSucursales(d: Ficha, yo: string | null): GrupoSucursales[] {
  if (!d.cobertura?.measured) return [];
  const todas = d.cobertura.sucursales;
  const otros = ejecutivosConDatos(d).filter((c) => !yo || c.id !== yo);
  return plazasDeCompra(todas).map((g) => {
    const conCasilla = !!g.plaza && g.sucursales.length > 1;
    const sucursales = g.sucursales.map((code) => {
      const de = otros.find((o) => (o.sucursales ?? []).includes(code));
      return { code, nombre: todas.find((s) => s.code === code)?.nombre ?? code, ocupadaPor: de ? (de.nombre ?? 'otro ejecutivo') : null };
    });
    const duenos = new Set(sucursales.map((s) => s.ocupadaPor));
    return { plaza: g.plaza, conCasilla, ocupadaPor: conCasilla && duenos.size === 1 ? [...duenos][0] : null, sucursales };
  });
}

const libres = (g: GrupoSucursales) => g.sucursales.filter((s) => !s.ocupadaPor).map((s) => s.code);

/** La casilla de la plaza: marcada si tiene todas las que puede, a medias si sólo algunas. */
export function estadoPlaza(g: GrupoSucursales, marcadas: readonly string[]): 'toda' | 'parte' | 'nada' {
  const l = libres(g);
  const n = l.filter((c) => marcadas.includes(c)).length;
  return !n ? 'nada' : n === l.length ? 'toda' : 'parte';
}

/** Marcar o desmarcar la plaza entera: sólo las sucursales libres; el resultado, en el orden de la lista. */
export function marcarPlaza(g: GrupoSucursales, marcadas: readonly string[], marcar: boolean, orden: readonly GrupoSucursales[]): string[] {
  const s = new Set(marcadas);
  for (const c of libres(g)) {
    if (marcar) s.add(c);
    else s.delete(c);
  }
  return orden.flatMap((x) => x.sucursales.map((y) => y.code)).filter((c) => s.has(c));
}

/** «La atiende Ana López» en la casilla ocupada (o en la plaza, si la atiende entera). */
export const atendidaPor = (s: Pick<CasillaSucursal, 'ocupadaPor'>): string | null => (s.ocupadaPor ? `la atiende ${s.ocupadaPor}` : null);

/** Lo que dice la casilla de una sucursal: nada si ya lo dice su plaza. */
export const notaDeCasilla = (g: GrupoSucursales, s: CasillaSucursal): string | null => (g.ocupadaPor ? null : atendidaPor(s));

/** El mismo porqué que la API cuando se agrega un ejecutivo sin nombre (con varios, el nombre los distingue). */
export const FALTA_NOMBRE_EJECUTIVO = 'Para agregar un ejecutivo escribe su nombre.';
