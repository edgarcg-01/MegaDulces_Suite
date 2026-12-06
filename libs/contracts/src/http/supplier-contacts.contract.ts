/**
 * `[PQ.3.32]` Los contactos del proveedor en su ficha, por papel (anexo C §10.27; DC65–DC68).
 *
 * UN directorio (ADR-056): `finance.supplier_collection_contacts`, que nació como la cobranza del aviso de pago
 * (`[PGP.193]`) y ganó el papel. Uno por papel y por proveedor (DC66), por clave de acreedor de Kepler. Lo leen y
 * escriben la ficha de Revisión, Visitas (el ejecutivo), el aviso de pago (la cobranza) y Citas (DC68).
 *
 * Lo de Kepler (`kdxd.c11` «Correo» y `c7`–`c9` «Tel 1–3», rótulos de la forma `cxpcatpropag`) se LEE en vivo y se
 * muestra como referencia: Kepler no dice de quién son.
 */
import { normalizarCorreo, normalizarWhatsApp } from '../finance/aviso-de-pago.contract';

/** DC65: los cuatro papeles, en el orden en que se muestran. */
export type PapelContacto = 'ejecutivo' | 'cobranza' | 'mercadotecnia' | 'gerente';
export const PAPELES_CONTACTO: readonly PapelContacto[] = ['ejecutivo', 'cobranza', 'mercadotecnia', 'gerente'];

export const ETIQUETA_PAPEL_CONTACTO: Readonly<Record<PapelContacto, string>> = {
  ejecutivo: 'Ejecutivo de ventas',
  cobranza: 'Cobranza',
  mercadotecnia: 'Mercadotecnia',
  gerente: 'Gerente',
};

/** Para qué sirve cada papel, en una línea (la ayuda de la ficha). */
export const USO_PAPEL_CONTACTO: Readonly<Record<PapelContacto, string>> = {
  ejecutivo: 'Atiende a Compras: va a las citas y recibe las visitas por WhatsApp.',
  cobranza: 'Recibe el aviso de pago para hacer el complemento.',
  mercadotecnia: 'Los acuerdos y las citas de Mercadotecnia.',
  gerente: 'Para escalar con el proveedor.',
};

/** Los topes: los mismos que los CHECK de la base. */
export const LIMITES_CONTACTO = { nombre: 120, correo: 200 } as const;

export function esPapelContacto(x: unknown): x is PapelContacto {
  return typeof x === 'string' && (PAPELES_CONTACTO as readonly string[]).includes(x);
}

/**
 * Un papel de la ficha. Sin nadie: los datos en `null` (se dice «Sin contacto», no se esconde). `guardado` dice si hay
 * fila: con fila y sin datos, alguien lo quitó (y `actualizado_por` dice quién).
 */
export interface ContactoProveedor {
  readonly papel: PapelContacto;
  readonly guardado: boolean;
  readonly nombre: string | null;
  /** En minúsculas, con forma de correo. */
  readonly email: string | null;
  /** Normalizado: `52` + 10 dígitos. */
  readonly whatsapp: string | null;
  /** Quién lo corrigió por última vez: el nombre del usuario (o el que dejó el aviso de pago). */
  readonly actualizado_por: string | null;
  /** ISO UTC. */
  readonly actualizado: string | null;
}

/** Lo que trae la ficha del acreedor en Kepler. `measured: false` = no se pudo leer (nunca «no hay»). */
export interface ContactoEnKepler {
  readonly measured: boolean;
  /** `kdxd.c11`, rótulo «Correo». */
  readonly correo: string | null;
  /** `kdxd.c7`–`c9`, rótulos «Tel 1–3», sin repetir entre sucursales. De quién, Kepler no lo dice. */
  readonly telefonos: readonly string[];
  readonly note: string;
}

/** `GET /compras/proveedores/contactos/:codigo` — los cuatro papeles, siempre en el mismo orden. */
export interface ContactosDelProveedor {
  readonly supplier_code: string;
  readonly supplier_name: string | null;
  readonly contactos: readonly ContactoProveedor[];
  readonly kepler: ContactoEnKepler;
}

/**
 * `PUT /compras/proveedores/contactos/:codigo/:papel` — lo que queda guardado para ese papel. Es la ficha COMPLETA del
 * papel: un campo vacío o ausente se guarda vacío (para quitar un dato se borra el campo). Los tres vacíos = quitar el
 * contacto de ese papel: la fila se queda con quién y cuándo (nada se borra) y la ficha dice «Sin contacto».
 */
export interface GuardarContactoDto {
  readonly nombre?: string | null;
  readonly email?: string | null;
  readonly whatsapp?: string | null;
}

/** Lo que el dominio acepta, ya normalizado. `undefined` = «no lo toques» (sólo en `recordar`, nunca en la ficha). */
export interface DatosContacto {
  readonly nombre?: string | null;
  readonly email?: string | null;
  readonly whatsapp?: string | null;
}

/**
 * Valida y normaliza un campo. Vacío → `null`. Con algo escrito que no tiene forma → el porqué (para la pantalla y el
 * 400 de la API, el mismo texto).
 */
export function validarCampoContacto(campo: 'nombre' | 'email' | 'whatsapp', crudo: string | null | undefined): { valor: string | null } | { error: string } {
  const t = String(crudo ?? '').trim();
  if (!t) return { valor: null };
  if (campo === 'nombre') {
    return t.length > LIMITES_CONTACTO.nombre ? { error: `El nombre pasa de ${LIMITES_CONTACTO.nombre} letras.` } : { valor: t.replace(/\s+/g, ' ') };
  }
  if (campo === 'email') {
    const c = normalizarCorreo(t);
    if (!c) return { error: 'El correo no tiene forma de correo (nombre@dominio.com).' };
    return c.length > LIMITES_CONTACTO.correo ? { error: `El correo pasa de ${LIMITES_CONTACTO.correo} letras.` } : { valor: c };
  }
  const w = normalizarWhatsApp(t);
  return w ? { valor: w } : { error: 'El WhatsApp debe ser un número de México de 10 dígitos.' };
}

/** La ficha completa de un papel desde la pantalla, normalizada. Lanza el primer porqué. Los tres vacíos = quitarlo. */
export function validarGuardarContacto(dto: GuardarContactoDto | null | undefined): { nombre: string | null; email: string | null; whatsapp: string | null } {
  const out: Record<'nombre' | 'email' | 'whatsapp', string | null> = { nombre: null, email: null, whatsapp: null };
  for (const k of ['nombre', 'email', 'whatsapp'] as const) {
    const r = validarCampoContacto(k, dto?.[k]);
    if ('error' in r) throw new Error(r.error);
    out[k] = r.valor;
  }
  return out;
}

/** ¿El papel tiene a alguien? (una fila con los tres vacíos es un contacto quitado). */
export function tieneContacto(c: Pick<ContactoProveedor, 'nombre' | 'email' | 'whatsapp'>): boolean {
  return !!(c.nombre || c.email || c.whatsapp);
}
