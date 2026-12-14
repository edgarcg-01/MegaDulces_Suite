/**
 * `[PQ.3.32]` Los contactos del proveedor en su ficha, por papel (anexo C §10.27; DC65–DC68).
 *
 * UN directorio (ADR-056): `finance.supplier_collection_contacts`, que nació como la cobranza del aviso de pago
 * (`[PGP.193]`) y ganó el papel. Uno por papel y por proveedor (DC66), por clave de acreedor de Kepler, salvo el
 * ejecutivo: varios, cada uno con las sucursales que atiende (`[PQ.3.33]`, DC69–DC70). Lo leen y escriben la ficha de
 * Revisión, Visitas (el ejecutivo), el aviso de pago (la cobranza) y Citas (DC68).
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
 *
 * `[PQ.3.33]` El ejecutivo puede venir más de una vez (DC69), cada uno con su `id` y las sucursales que atiende (DC70).
 */
export interface ContactoProveedor {
  readonly papel: PapelContacto;
  /** `[PQ.3.33]` La fila del directorio; `null` = no hay fila. Con varios ejecutivos, así se corrige uno. */
  readonly id?: string | null;
  /**
   * `[PQ.3.33]` Sólo el ejecutivo: las sucursales de Kepler que atiende (`'00'`…`'08'`, en orden); `[]` = «sin plaza».
   * `null` en los demás papeles (no aplica). Opcional en el tipo: una respuesta de antes de PQ.3.33 no lo trae.
   */
  readonly sucursales?: readonly string[] | null;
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

/** `[PQ.3.33]` Una sucursal de Kepler que puede atender un ejecutivo, con su plaza (la zona de compra del almacén). */
export interface SucursalDeCompra {
  /** `'00'`…`'08'`. */
  readonly code: string;
  readonly nombre: string;
  /** La zona de compra del almacén (`commercial.warehouses.purchase_zone`); `null` = el almacén no tiene. */
  readonly plaza: string | null;
}

/**
 * `[PQ.3.33]` Las sucursales que un ejecutivo puede atender y si la ficha ya admite más de uno.
 * `measured: false` = no se pudo leer la lista de almacenes (nunca «no hay sucursales»).
 * `admite_varios: false` = la base todavía tiene la llave de uno por papel (la segunda migración de PQ.3.33 no se ha
 * aplicado): se corrige el que hay y sus sucursales, pero no se agrega otro.
 */
export interface CoberturaEjecutivos {
  readonly measured: boolean;
  readonly sucursales: readonly SucursalDeCompra[];
  readonly admite_varios: boolean;
}

/**
 * `GET /compras/proveedores/contactos/:codigo` — los papeles, siempre en el mismo orden: los ejecutivos primero (al
 * menos uno, aunque sea «sin contacto»; varios, por la primera sucursal que atienden y los «sin plaza» al final), luego
 * cobranza, Mercadotecnia y gerente.
 */
export interface ContactosDelProveedor {
  readonly supplier_code: string;
  readonly supplier_name: string | null;
  readonly contactos: readonly ContactoProveedor[];
  readonly kepler: ContactoEnKepler;
  /** `[PQ.3.33]` La API siempre lo manda; opcional en el tipo porque una respuesta de antes de PQ.3.33 no lo trae. */
  readonly cobertura?: CoberturaEjecutivos;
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

// ── `[PQ.3.33]` Varios ejecutivos, cada uno con sus sucursales (DC69, DC70) ──────────────────────────────────────────

/**
 * `POST /compras/proveedores/contactos/:codigo/ejecutivos` (agregar otro) y `PUT …/ejecutivos/:id` (corregir uno): el
 * ejecutivo COMPLETO, como en `GuardarContactoDto`, y sus sucursales. En el `PUT`, `sucursales` ausente = no se tocan;
 * `[]` = «sin plaza». Los tres datos vacíos = quitarlo (y suelta sus sucursales).
 */
export interface GuardarEjecutivoDto extends GuardarContactoDto {
  readonly sucursales?: readonly string[] | null;
}

/** Las plazas en el orden en que aparecen sus sucursales, cada una con sus sucursales. Sin plaza, aparte y al final. */
export function plazasDeCompra(sucursales: readonly SucursalDeCompra[]): { plaza: string | null; sucursales: string[] }[] {
  const out: { plaza: string | null; sucursales: string[] }[] = [];
  for (const s of sucursales) {
    const g = out.find((x) => x.plaza === s.plaza);
    if (g) g.sucursales.push(s.code);
    else out.push({ plaza: s.plaza, sucursales: [s.code] });
  }
  return [...out.filter((x) => x.plaza !== null), ...out.filter((x) => x.plaza === null)];
}

/** Las sucursales que ningún ejecutivo (con datos) atiende, en orden. */
export function sucursalesSinEjecutivo(d: Pick<ContactosDelProveedor, 'contactos' | 'cobertura'>): SucursalDeCompra[] {
  if (!d.cobertura?.measured) return [];
  const cubiertas = new Set(d.contactos.filter((c) => c.papel === 'ejecutivo' && tieneContacto(c)).flatMap((c) => c.sucursales ?? []));
  return d.cobertura.sucursales.filter((s) => !cubiertas.has(s.code));
}

/**
 * Las sucursales de un ejecutivo, normalizadas contra las que existen: sin repetir y en el orden de la lista. Lanza el
 * porqué si llega algo que no es una sucursal (el mismo texto para la pantalla y el 400 de la API).
 */
export function validarSucursales(crudo: unknown, validas: readonly SucursalDeCompra[]): string[] {
  if (crudo === null || crudo === undefined) return [];
  if (!Array.isArray(crudo)) throw new Error('Las sucursales van en una lista.');
  const pedidas = new Set(crudo.map((x) => String(x ?? '').trim()));
  const fuera = [...pedidas].filter((c) => !validas.some((s) => s.code === c));
  if (fuera.length) throw new Error('Una de las sucursales no existe o está dada de baja: vuelve a abrir la ficha.');
  return validas.filter((s) => pedidas.has(s.code)).map((s) => s.code);
}

/**
 * «Padre Hidalgo, La Piedad Abastos y 8 Esquinas» — o la plaza entera si las tiene todas: «La Piedad». Una plaza de una
 * sola sucursal se dice por su sucursal («CEDIS», no la zona de compra del almacén). La sucursal se nombra, nunca se
 * numera (vocabulario de pantalla).
 */
export function sucursalesEnPalabras(codes: readonly string[], todas: readonly SucursalDeCompra[]): string {
  if (!codes.length) return 'Sin plaza';
  const tiene = new Set(codes);
  const partes: string[] = [];
  for (const g of plazasDeCompra(todas)) {
    const suyas = g.sucursales.filter((c) => tiene.has(c));
    if (!suyas.length) continue;
    if (g.plaza && g.sucursales.length > 1 && suyas.length === g.sucursales.length) partes.push(g.plaza);
    else partes.push(...suyas.map((c) => todas.find((x) => x.code === c)?.nombre ?? c));
  }
  const conocidas = new Set(todas.map((s) => s.code));
  if (codes.some((c) => !conocidas.has(c))) partes.push('otra sucursal');
  return partes.length <= 1 ? (partes[0] ?? 'Sin plaza') : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}
