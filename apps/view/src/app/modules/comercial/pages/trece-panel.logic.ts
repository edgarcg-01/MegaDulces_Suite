import type { CondicionActa13, Estado13 } from '../components/trece-mas-trece.api';

/**
 * ⭐ `[ICR.13+13.O6.C3]` Las reglas y los textos del panel del supervisor del 13+13, aparte del componente para
 * probarlos sin DOM. La pregunta de la pantalla: *«¿qué detiene el acta ahora?»*.
 *
 * ⛔ Nada de aquí recibe ni produce cantidades, teórico ni diferencias: `estado` no las trae (C2-5) y este archivo
 * no tiene de dónde inventarlas. Lo no medido se dice «NO MEDIDA», nunca se pinta como cumplido.
 */

export type TonoDelActa = 'cumple' | 'falta' | 'no_medida';

export interface VeredictoDelActa {
  tono: TonoDelActa;
  /** La frase principal, en palabras. */
  titulo: string;
  /** El detalle que publica el servidor para esa condición; `null` cuando cumple. */
  detalle: string | null;
  /** La condición que detiene el acta (1–5); `null` cuando cumple. */
  numero: number | null;
}

/**
 * El veredicto del acta: «cumple» sólo si el servidor dice que cumple y las cinco están medidas; si no, **la
 * primera** condición que la detiene, en el orden del acta (la 1 abierta deja sin medir a la 2 y a la 5: decir la 1
 * es decir la causa, no el síntoma).
 */
export function veredictoDelActa(acta: Pick<Estado13['acta'], 'cumple' | 'condiciones'> | null | undefined): VeredictoDelActa {
  const condiciones = [...(acta?.condiciones ?? [])].sort((a, b) => a.numero - b.numero);
  if (!acta || condiciones.length === 0) {
    return { tono: 'no_medida', titulo: 'NO MEDIDA: el servidor no publicó las condiciones del acta.', detalle: null, numero: null };
  }
  const primera = condiciones.find((c) => !c.medida || !c.cumple);
  if (acta.cumple && !primera) {
    return { tono: 'cumple', titulo: 'El acta cumple sus 5 condiciones.', detalle: null, numero: null };
  }
  if (!primera) {
    // El servidor dijo que no cumple y ninguna condición lo explica: se declara, no se adivina.
    return { tono: 'no_medida', titulo: 'NO MEDIDA: el acta no cumple y ninguna condición dice por qué.', detalle: null, numero: null };
  }
  return primera.medida
    ? { tono: 'falta', titulo: `Falta: ${primera.nombre}`, detalle: primera.detalle, numero: primera.numero }
    : { tono: 'no_medida', titulo: `NO MEDIDA: ${primera.nombre}`, detalle: primera.detalle, numero: primera.numero };
}

/** El estado de una condición, en palabras (nunca sólo color). */
export function textoDeCondicion(c: Pick<CondicionActa13, 'medida' | 'cumple'>): 'Cumple' | 'Falta' | 'NO MEDIDA' {
  if (!c.medida) return 'NO MEDIDA';
  return c.cumple ? 'Cumple' : 'Falta';
}

/** El orden en que el supervisor lee las tareas: las de producto primero (ahí se juega la exactitud), el barrido al final. */
const ORDEN_DE_TIPOS = ['tercer_conteo', 'dirigido', 'busqueda', 'muestra', 'escalamiento', 'recuento_completo', 'anaquel', 'barrido'] as const;

const NOMBRE_DE_TIPO: Record<string, string> = {
  tercer_conteo: 'Terceros conteos',
  dirigido: 'Recuentos dirigidos',
  busqueda: 'Búsquedas',
  muestra: 'Muestras',
  escalamiento: 'Recuentos de escalados',
  recuento_completo: 'Recuentos completos',
  anaquel: 'Recuentos de anaquel',
  barrido: 'Barridos',
};

/** El nombre de un tipo de tarea para el supervisor. Un tipo que el servidor agregue después se dice tal cual, no se esconde. */
export function nombreDeTipo(tipo: string): string {
  return NOMBRE_DE_TIPO[tipo] ?? tipo;
}

export interface LineaDeTareas {
  tipo: string;
  nombre: string;
  pendiente: number;
  tomada: number;
  hecha: number;
  /** Lo que todavía espera (pendiente + tomada). */
  espera: number;
}

/** Las tareas por tipo, en el orden de lectura; las que ya no esperan nada van después, y los tipos sin tareas no salen. */
export function lineasDeTareas(tareas: Estado13['tareas'] | null | undefined): LineaDeTareas[] {
  const pos = (t: string) => {
    const i = (ORDEN_DE_TIPOS as readonly string[]).indexOf(t);
    return i < 0 ? ORDEN_DE_TIPOS.length : i;
  };
  return (tareas ?? [])
    .filter((t) => t.pendiente + t.tomada + t.hecha > 0)
    .map((t) => ({ tipo: t.tipo, nombre: nombreDeTipo(t.tipo), pendiente: t.pendiente, tomada: t.tomada, hecha: t.hecha, espera: t.pendiente + t.tomada }))
    .sort((a, b) => Number(b.espera > 0) - Number(a.espera > 0) || pos(a.tipo) - pos(b.tipo));
}

/** Cuántas tareas esperan en total (pendientes + tomadas). */
export function totalQueEspera(tareas: Estado13['tareas'] | null | undefined): number {
  return (tareas ?? []).reduce((s, t) => s + t.pendiente + t.tomada, 0);
}

/** ¿Hay un tercer conteo esperando a que lo tome alguien? Es lo único que el supervisor hace con sus manos. */
export function hayTercerConteoPendiente(tareas: Estado13['tareas'] | null | undefined): boolean {
  return (tareas ?? []).some((t) => t.tipo === 'tercer_conteo' && t.pendiente > 0);
}

/** Minutos enteros desde una hora del servidor; `null` si no hay hora o no se puede leer (se dice «sin hora», no 0). */
export function minutosDesde(iso: string | null | undefined, ahora: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((ahora - t) / 60000));
}

export interface TomadaVieja {
  tarea_id: string;
  tipo: string;
  nombreTipo: string;
  quien: string;
  user_id: string;
  minutos: number | null;
}

/** Límite para «tomada hace mucho»: una tarea de recuento no lleva más de 15 minutos (§5 de la especificación). */
export const MINUTOS_DE_TOMADA_VIEJA = 15;

/**
 * Las tareas tomadas hace más de `limite` minutos, la más vieja primero. ⛔ Una tomada **sin hora** también sale (al
 * final): no se sabe cuánto lleva, y esconderla diría que no lleva nada.
 */
export function tomadasViejas(tomadas: Estado13['tomadas'] | null | undefined, ahora: number, limite = MINUTOS_DE_TOMADA_VIEJA): TomadaVieja[] {
  return (tomadas ?? [])
    .map((t) => ({ tarea_id: t.tarea_id, tipo: t.tipo, nombreTipo: nombreDeTipo(t.tipo), quien: t.nombre || 'Sin nombre', user_id: t.user_id, minutos: minutosDesde(t.desde, ahora) }))
    .filter((t) => t.minutos === null || t.minutos > limite)
    .sort((a, b) => (a.minutos === null ? 1 : 0) - (b.minutos === null ? 1 : 0) || (b.minutos ?? 0) - (a.minutos ?? 0));
}

const NOMBRE_DE_VEREDICTO: Record<string, string> = {
  en_curso: 'En revisión',
  aprobado: 'Aprobado',
  escalado: 'Escalado',
  recuento_completo: 'Recuento completo',
};

/** El veredicto de la muestra de un contador, en palabras. */
export function nombreDeVeredicto(v: string): string {
  return NOMBRE_DE_VEREDICTO[v] ?? v;
}

/** ¿La persona en sesión es supervisor de ESTE folio? Decide si se le ofrece «Hacer un tercer conteo» y «Soltar». */
export function esSupervisorDelFolio(supervisores: Estado13['supervisores'] | null | undefined, userId: string | null | undefined): boolean {
  return !!userId && (supervisores ?? []).some((s) => s.user_id === userId);
}

/** El motor en palabras: al día, o lo que no cuadra. ⛔ Fuera de día, el estado de las tareas NO está medido. */
export function textoDelMotor(m: Estado13['motor'] | null | undefined): { al_dia: boolean; texto: string } {
  if (!m) return { al_dia: false, texto: 'NO MEDIDO: el servidor no dijo si el motor está al día.' };
  if (m.al_dia) return { al_dia: true, texto: 'El motor está al día con todo lo capturado.' };
  return { al_dia: false, texto: `NO MEDIDO: el motor no está al día (faltan ${m.faltan} tareas, sobran ${m.sobran}). Lo que se ve abajo puede no estar completo.` };
}

/** `[ICR.13+13.SOLTAR]` Los motivos para soltar un anaquel: los mismos que ofrece el detalle del folio. */
export const MOTIVOS_PARA_SOLTAR = ['Ya no puede seguir', 'Se fue a otra tarea', 'Terminó su turno'] as const;

/** La llave de un anaquel EN una vuelta (el mismo anaquel puede estar tomado en la vuelta 1 y luego en la 2). */
export function llaveDeAnaquel(a: { aisle_id: string | null; pass: number }): string {
  return `${a.aisle_id ?? 'sin-anaquel'}:${a.pass}`;
}

/**
 * `[ICR.13+13.SOLTAR]` Qué hace AHORA un contador que no ha terminado. ⛔ Antes decía «contando» a quien se le soltó el
 * anaquel y no tenía otro: lo que se afirma sale del tablero. Sin tablero no se afirma nada («sin terminar»).
 */
export function queHaceElContador(userId: string, racks: { code: string; holder: { user_id: string } | null }[] | null): string {
  if (!racks) return 'sin terminar';
  const suyos = racks.filter((r) => r.holder?.user_id === userId).map((r) => r.code);
  return suyos.length ? `contando ${suyos.join(', ')}` : 'sin anaquel';
}

/** `[ICR.PB.4]` Un anaquel del tablero con lo del preconteo (el servidor lo manda desde PB.4; una API vieja, no). */
export interface AnaquelConSello {
  aisle_id: string | null;
  code: string;
  pass: number;
  precontado?: boolean;
  sello?: 'intacto' | 'roto' | null;
  /** `[ICR.PB.4]` true = quien mira lo contó en el preconteo: no se le ofrece revisar su sello (SELLO_PROPIO). */
  contado_por_mi?: boolean;
}

/** `[ICR.PB.4]` El folio está en preconteo: abierto y sin corte (el servidor nunca escribe 'open' por otra vía). */
export function estaEnPreconteo(status: string | null | undefined): boolean {
  return status === 'open';
}

/**
 * `[ICR.PB.4]` Los anaqueles preconteados cuyo sello nadie ha revisado: mientras haya uno, la condición 1 del acta no se
 * cumple. Ordenados por código, para recorrerlos en el pasillo.
 */
export function sellosPorRevisar<T extends AnaquelConSello>(racks: readonly T[] | null | undefined): T[] {
  return (racks ?? []).filter((r) => r.precontado === true && !r.sello && !!r.aisle_id).sort((a, b) => a.code.localeCompare(b.code));
}

/** `[ICR.PB.4]` El aviso después de cortar, en palabras. */
export function textoDelCorte(c: { expected_items: number; anaqueles_preconteados: number; anaqueles_a_medias: number; freeze_movements: boolean }): string {
  const partes = [
    `${c.expected_items} productos en la foto de Kepler`,
    c.freeze_movements ? 'tienda congelada' : 'tienda SIN congelar',
    c.anaqueles_preconteados === 1 ? '1 sello por revisar' : `${c.anaqueles_preconteados} sellos por revisar`,
  ];
  if (c.anaqueles_a_medias) partes.push(`${c.anaqueles_a_medias} anaquel(es) a medias: se terminan como cualquier otro`);
  return partes.join(' · ');
}

/**
 * `[ICR.13+13.RC]` ¿A esta persona se le puede ordenar recontar todo lo suyo? Devuelve cuántos renglones contó, o `null`.
 * Quién es elegible lo decide el servidor (el motor: terminó, contó `hasta` o menos y le queda algo sin revisar); aquí sólo
 * se lee. ⛔ En un folio abierto con la regla vieja (`automatico`) nadie es elegible: ahí se recuenta solo.
 */
export function renglonesSiSePuedeRecontar(rc: Estado13['recuento_completo'] | null | undefined, userId: string): number | null {
  if (!rc || rc.automatico) return null;
  return rc.elegibles.find((x) => x.user_id === userId)?.renglones ?? null;
}
