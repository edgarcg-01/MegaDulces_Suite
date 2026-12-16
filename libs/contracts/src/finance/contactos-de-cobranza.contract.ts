/**
 * `[PGP.261]` **Los contactos de cobranza de los proveedores de un día de pago, en una sola lista** (anexo AV §9).
 *
 * El aviso de pago necesita a quién mandarlo. Hasta hoy el contacto se escribía pago por pago al avisar; para avisar a
 * todos los del día hace falta tenerlos antes. Es el MISMO directorio de la ficha del proveedor (`[PQ.3.32]`,
 * `finance.supplier_collection_contacts`), sólo su papel «cobranza»: lo que se guarda aquí se ve allá, y al revés.
 *
 * ⛔ Lo de Kepler (`kdxd`: correo y teléfonos del acreedor) se PROPONE, nunca se guarda solo: Kepler no dice de quién es.
 * ⛔ Se manda sólo el campo que cambió: si Compras corrigió el WhatsApp mientras tanto, guardar el correo no se lo borra.
 */
import { validarCampoContacto, type DatosContacto } from '../http/supplier-contacts.contract';
import { normalizarCorreo, normalizarWhatsApp, type ContactoCobranza } from './aviso-de-pago.contract';

export { validarCampoContacto };
export type { ContactoCobranza };

/** Los campos del contacto, en el orden en que se capturan. El correo primero: es el que sirve para avisar a todos juntos. */
export type CampoContacto = 'email' | 'whatsapp' | 'nombre';
export const CAMPOS_CONTACTO: readonly CampoContacto[] = ['email', 'whatsapp', 'nombre'];

/** Cuántos contactos se guardan en una petición: más que los proveedores de cualquier día. */
export const MAXIMO_CONTACTOS = 200;

/** Lo que trae la ficha del acreedor en Kepler, ya usable: un correo con forma de correo y teléfonos de 10 dígitos (`52` + 10). */
export interface PropuestaDeKepler {
  readonly correo: string | null;
  readonly telefonos: readonly string[];
}

export interface ProveedorPorAvisar {
  /** La clave del acreedor en Kepler: la llave del directorio. */
  readonly codigo: string;
  readonly nombre: string;
  /** Cuántos pagos de ese día son suyos. */
  readonly pagos: number;
  readonly contacto: ContactoCobranza | null;
  readonly kepler: PropuestaDeKepler;
}

/** `GET finance/payment-contacts/:date` */
export interface ContactosDelDia {
  /** `YYYY-MM-DD` */
  readonly fecha: string;
  readonly proveedores: readonly ProveedorPorAvisar[];
  /** Pagos sin clave de proveedor (gastos, compromisos): no tienen lugar en el directorio. Se cuentan y se nombran. */
  readonly sin_proveedor: { readonly pagos: number; readonly beneficiarios: readonly string[] };
  /** `false` = no se pudo leer la ficha de Kepler: no hay propuestas, que no es lo mismo que «Kepler no trae nada». */
  readonly kepler_medido: boolean;
}

/** Lo que cambió de un proveedor. Campo ausente = no se toca; vacío o `null` = se quita. */
export interface ContactoEditado {
  readonly codigo: string;
  readonly nombre?: string | null;
  readonly email?: string | null;
  readonly whatsapp?: string | null;
}

/** `PUT finance/payment-contacts` */
export interface GuardarContactosDeCobranza {
  readonly contactos: readonly ContactoEditado[];
}

/** Cada proveedor se guarda o se rechaza por su cuenta: uno mal escrito no detiene a los demás. */
export interface ContactosGuardados {
  /** Cómo quedó cada uno de los que se aceptaron (también si ya estaba igual). */
  readonly guardados: readonly { readonly codigo: string; readonly contacto: ContactoCobranza }[];
  readonly fallidos: readonly { readonly codigo: string; readonly motivo: string }[];
}

/** Valida lo que cambió de un proveedor. El primer campo malo da el porqué, el mismo texto en la pantalla y en la API. */
export function validarContactoEditado(c: ContactoEditado): { datos: DatosContacto } | { error: string; campo: CampoContacto } {
  const datos: { -readonly [K in keyof DatosContacto]: DatosContacto[K] } = {};
  for (const campo of CAMPOS_CONTACTO) {
    if (c[campo] === undefined) continue;
    const r = validarCampoContacto(campo, c[campo]);
    if ('error' in r) return { error: r.error, campo };
    datos[campo] = r.valor;
  }
  return { datos };
}

/**
 * La ficha de Kepler de un acreedor (una fila por sucursal) hecha propuesta: el correo que más se repite y los teléfonos
 * de 10 dígitos, sin repetir. Lo que no se puede usar tal cual (dos números en un campo, una extensión) no se propone.
 */
export function propuestaDeKepler(filas: readonly { correo: string | null; telefonos: readonly (string | null)[] }[]): PropuestaDeKepler {
  const veces = new Map<string, number>();
  const telefonos = new Set<string>();
  for (const f of filas) {
    const correo = normalizarCorreo(f.correo);
    if (correo) veces.set(correo, (veces.get(correo) ?? 0) + 1);
    for (const t of f.telefonos) {
      const w = normalizarWhatsApp(t);
      if (w) telefonos.add(w);
    }
  }
  const correo = [...veces].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  return { correo, telefonos: [...telefonos].slice(0, 3) };
}

/** ¿Hay a dónde mandarle? Un nombre solo no alcanza. */
export function tieneADonde(c: ContactoCobranza | null | undefined): boolean {
  return !!(c?.email || c?.whatsapp);
}

/** Primero los que no tienen a dónde, luego los que no tienen correo, luego los completos; dentro de cada grupo, por nombre. */
export function ordenarPorFaltante(proveedores: readonly ProveedorPorAvisar[]): ProveedorPorAvisar[] {
  const grupo = (p: ProveedorPorAvisar) => (!tieneADonde(p.contacto) ? 0 : !p.contacto?.email ? 1 : 2);
  return [...proveedores].sort((a, b) => grupo(a) - grupo(b) || a.nombre.localeCompare(b.nombre, 'es'));
}

/** La respuesta de la pantalla en una línea: a cuántos no hay a dónde avisarles. */
export function resumenDeContactos(proveedores: readonly Pick<ProveedorPorAvisar, 'contacto'>[]): string {
  const total = proveedores.length;
  const n = (k: number) => `${k} proveedor${k === 1 ? '' : 'es'}`;
  if (!total) return 'Ningún proveedor con pago por transferencia este día.';
  const sinNada = proveedores.filter((p) => !tieneADonde(p.contacto)).length;
  const soloWhats = proveedores.filter((p) => tieneADonde(p.contacto) && !p.contacto?.email).length;
  const cola = soloWhats ? ` ${soloWhats} ${soloWhats === 1 ? 'tiene' : 'tienen'} sólo WhatsApp.` : '';
  if (!sinNada) return `${total === 1 ? 'El proveedor' : `Los ${total} proveedores`} de este día ya ${total === 1 ? 'tiene' : 'tienen'} contacto.${cola}`;
  return `${sinNada} de ${n(total)} sin correo ni WhatsApp.${cola}`;
}
