/**
 * `[GX.116]` **Editar un vale mientras nadie lo aprueba.**
 *
 * Pedido del usuario (2026-12-11), con el «sí» de Edgar: *«que aquellos que suban sus gastos puedan editarlo si aún no
 * los aprueban; si ya los aprobaron, que ya no se pueda modificar»*. Hasta hoy, corregir un dato era rechazar y
 * «Capturar de nuevo».
 *
 * **Qué se edita** (D1): sólo lo que aporta la persona — el concepto (`comentarios`), la forma de pago y su detalle, y
 * los archivos (quitar o agregar). Lo que viene de la solicitud de Kepler (importe, proveedor, fecha, sucursal) no se
 * edita aquí (ley 1): si está mal, se corrige en Kepler, o se borra el vale (GX.115) y se captura de nuevo.
 *
 * **Quién** (D3): sólo el dueño del vale (`esDuenoDelVale`). Quien aprueba no edita: devuelve o rechaza.
 *
 * **Cuándo**: con las mismas puertas que borrar (GX.115) — sólo en `recibida` («Espera firma»), no borrado, no nacido
 * como solicitud en la Suite, sin gasto en Kepler y sin pago de viaje que lo use.
 *
 * **Con su porqué** (D5), en una frase, y cada edición queda en la bitácora `finance.expense_proof_edits`.
 *
 * **Sin aprobar a ciegas** (D2): «Aprobar» manda cuántas ediciones vio quien firma; si el vale se editó después, el
 * servidor no firma y lo dice ({@link firmaConVersionVieja}).
 *
 * Sin dependencias del servidor: lo leen el servidor (que valida) y la pantalla (que ofrece el botón).
 */

import { formaPago } from './forma-pago.contract';
import { normalizarMotivo } from './borrar-vale.contract';

/** El único estado en que se edita: nadie lo ha firmado todavía. */
export const ESTADO_QUE_SE_EDITA = 'recibida';

/** El porqué de la edición, en una frase: la misma vara que borrar, reabrir y la evidencia adicional. */
export const MOTIVO_EDICION_MINIMO = 10;

/** Los campos que la persona aporta y puede corregir. Todo lo demás del vale no se toca desde aquí. */
export const CAMPOS_EDITABLES = ['comentarios', 'forma_pago', 'forma_pago_detalle', 'files'] as const;
export type CampoEditable = (typeof CAMPOS_EDITABLES)[number];

/** Cómo se llama cada campo en voz alta (lo que lee quien aprueba en «Editado»). */
export const CAMPO_EDITADO_LABEL: Record<CampoEditable, string> = {
  comentarios: 'Concepto',
  forma_pago: 'Forma de pago',
  forma_pago_detalle: 'Detalle del pago',
  files: 'Archivos',
};

/** Las escrituras a Kepler que impiden editar: en curso, en duda o hechas. */
const ESCRITURA_KEPLER_VIVA: readonly string[] = ['writing', 'in_doubt', 'written', 'seen_in_ods'];

/** Lo que el servidor sabe del vale para decidir si se edita. */
export interface ValeQueSeEdita {
  status: string | null;
  deleted_at?: string | Date | null;
  origen?: string | null;
  kepler_expense_status?: string | null;
  /** ¿Un pago de viaje de Logística lo usa? Lo averigua el servidor. */
  ligado_a_pago_de_viaje?: boolean;
}

/**
 * Lo que impide editar este vale por su estado, en palabras para la persona. `null` = se puede.
 * No mira quién pide ni qué cambia: eso va aparte, para que la pantalla decida si ofrece el botón.
 */
export function porQueNoSeEdita(v: ValeQueSeEdita | null | undefined): string | null {
  if (!v) return 'No encuentro ese vale.';
  if (v.deleted_at != null && String(v.deleted_at).trim() !== '') return 'Este vale está borrado: restáuralo primero.';
  if (String(v.status ?? '').trim() !== ESTADO_QUE_SE_EDITA) {
    return 'Ya lo revisaron: no se puede modificar. Si algo está mal, pide a quien lo revisó que lo rechace y captúralo de nuevo.';
  }
  if (String(v.origen ?? '').trim() === 'solicitud') {
    return 'Esta solicitud nació en la Suite y se escribe en Kepler: no se edita aquí.';
  }
  if (ESCRITURA_KEPLER_VIVA.includes(String(v.kepler_expense_status ?? '').trim())) {
    return 'Su gasto ya está en Kepler (o se está escribiendo): no se puede modificar.';
  }
  if (v.ligado_a_pago_de_viaje) return 'Un pago de viaje de Logística usa este vale: no se puede modificar.';
  return null;
}

/** ¿El botón «Editar» se ofrece para este vale? Mismo juicio que el servidor, sin el motivo. */
export function sePuedeEditarElVale(v: ValeQueSeEdita | null | undefined): boolean {
  return porQueNoSeEdita(v) === null;
}

/** El porqué, normalizado y juzgado. `null` = alcanza. */
export function faltaMotivoDeEdicion(motivo: string | null | undefined): string | null {
  return normalizarMotivo(motivo).length < MOTIVO_EDICION_MINIMO
    ? `Escribe en una frase por qué lo corriges (al menos ${MOTIVO_EDICION_MINIMO} letras): lo lee quien lo aprueba.`
    : null;
}

/**
 * Lo que manda la pantalla. Un campo ausente no cambia. Cualquier otra llave (importe, proveedor…) es un error: el
 * servidor la rechaza con {@link camposQueNoSeEditan} en vez de ignorarla callado.
 */
export interface EdicionDeVale {
  comentarios?: string | null;
  forma_pago?: string | null;
  forma_pago_detalle?: string | null;
  files?: ArchivoDelVale[] | null;
  motivo?: string | null;
}

/** Un archivo del vale, visto sólo como lo que esta regla necesita. */
export interface ArchivoDelVale {
  url: string;
  role: string;
  live?: boolean | null;
}

/** Las llaves del cuerpo que no son editables (ni `motivo`). Vacío = todo bien. */
export function camposQueNoSeEditan(cuerpo: Record<string, unknown> | null | undefined): string[] {
  const validas = new Set<string>([...CAMPOS_EDITABLES, 'motivo']);
  return Object.keys(cuerpo ?? {}).filter((k) => !validas.has(k));
}

/** Una línea de «lo que cambió», ya en palabras. */
export interface CambioDelVale {
  campo: CampoEditable;
  antes: string;
  despues: string;
}

/** Lo que guarda el vale de los campos editables (como sale de la base). */
export interface CamposDelVale {
  comentarios?: string | null;
  forma_pago?: string | null;
  forma_pago_detalle?: string | null;
  files?: readonly ArchivoDelVale[] | string | null;
}

function archivos(v: CamposDelVale['files']): readonly ArchivoDelVale[] {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch { return []; }
  }
  return [];
}

function texto(v: string | null | undefined): string {
  return String(v ?? '').trim().replace(/\s+/g, ' ');
}

function nombreForma(id: string | null | undefined): string {
  const t = texto(id);
  if (!t) return 'sin forma de pago';
  return formaPago(t)?.label ?? t;
}

function cuantos(n: number): string {
  return n === 1 ? '1 archivo' : `${n} archivos`;
}

/**
 * Lo que cambió entre lo guardado y lo nuevo, campo por campo, en palabras. Vacío = no cambió nada (el servidor lo
 * rechaza: una edición sin cambios sólo ensucia la bitácora y frena la firma de quien aprueba).
 */
export function cambiosDelVale(antes: CamposDelVale, despues: CamposDelVale): CambioDelVale[] {
  const c: CambioDelVale[] = [];
  if (texto(antes.comentarios) !== texto(despues.comentarios)) {
    c.push({ campo: 'comentarios', antes: texto(antes.comentarios) || 'sin concepto', despues: texto(despues.comentarios) || 'sin concepto' });
  }
  if (texto(antes.forma_pago) !== texto(despues.forma_pago)) {
    c.push({ campo: 'forma_pago', antes: nombreForma(antes.forma_pago), despues: nombreForma(despues.forma_pago) });
  }
  if (texto(antes.forma_pago_detalle) !== texto(despues.forma_pago_detalle)) {
    c.push({ campo: 'forma_pago_detalle', antes: texto(antes.forma_pago_detalle) || 'sin detalle', despues: texto(despues.forma_pago_detalle) || 'sin detalle' });
  }
  const a = archivos(antes.files).map((f) => f.url);
  const d = archivos(despues.files).map((f) => f.url);
  const quito = a.filter((u) => !d.includes(u)).length;
  const agrego = d.filter((u) => !a.includes(u)).length;
  if (quito || agrego) {
    const partes = [quito ? `quitó ${quito}` : '', agrego ? `agregó ${agrego}` : ''].filter(Boolean).join(', ');
    c.push({ campo: 'files', antes: cuantos(a.length), despues: `${cuantos(d.length)} (${partes})` });
  }
  return c;
}

/**
 * D2: ¿quien firma vio una versión vieja del vale? `vistas` = cuántas ediciones tenía cuando lo abrió (lo manda la
 * pantalla); `actuales` = cuántas tiene ahora (lo cuenta el servidor bajo el candado de fila). Sin `vistas` (otra
 * pantalla, o un servidor viejo) no se frena: no se afirma lo que no se midió.
 */
export function firmaConVersionVieja(vistas: number | null | undefined, actuales: number): boolean {
  if (vistas === null || vistas === undefined || !Number.isFinite(Number(vistas))) return false;
  return actuales > Number(vistas);
}

/** La frase del 409 de la firma con versión vieja. Dice qué pasó y qué hacer. */
export const MENSAJE_EDITADO_MIENTRAS_LO_VEIAS =
  'No se aprobó: quien lo capturó lo editó mientras lo veías. Revisa lo nuevo y vuelve a aprobar.';

/** La última edición, como la ve quien aprueba (y el dueño) en el panel del vale. */
export interface EdicionRegistrada {
  created_at: string;
  created_by: string | null;
  reason: string;
  cambios: CambioDelVale[];
}

/** `POST /finance/expenses/proofs/:id/editar` devuelve el estado y cuántas ediciones lleva. */
export interface ResultadoDeEdicion {
  id: string;
  status: string;
  ediciones: number;
}
