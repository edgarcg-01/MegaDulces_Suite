import type { CondicionActa13, Estado13, Excepcion13 } from '../components/trece-mas-trece.api';
import { listaDeNiveles } from './conteo-ayuda';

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
  // `[ICR.RD14]` Lo informativo no detiene el acta ni cuenta como condición.
  const condiciones = (acta?.condiciones ?? []).filter((c) => !c.informativa).sort((a, b) => a.numero - b.numero);
  if (!acta || condiciones.length === 0) {
    return { tono: 'no_medida', titulo: 'NO MEDIDA: el servidor no publicó las condiciones del acta.', detalle: null, numero: null };
  }
  const primera = condiciones.find((c) => !c.medida || !c.cumple);
  if (acta.cumple && !primera) {
    // `[ICR.RD3c]` Las que publica el servidor: 5 en el 13+13 de siempre, 3 en el de diferencias.
    // Lo informativo medido se lee aquí mismo, donde se firma: quien firma ve con qué exactitud cierra.
    const reporte = acta.condiciones.filter((c) => c.informativa && c.medida).map((c) => `${c.nombre} ${c.detalle}`).join(' · ');
    return { tono: 'cumple', titulo: `El acta cumple sus ${condiciones.length} condiciones.`, detalle: reporte || null, numero: null };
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
export function textoDeCondicion(c: Pick<CondicionActa13, 'medida' | 'cumple' | 'informativa'>): 'Cumple' | 'Falta' | 'NO MEDIDA' | 'Reporte' {
  if (!c.medida) return 'NO MEDIDA';
  if (c.informativa) return 'Reporte';
  return c.cumple ? 'Cumple' : 'Falta';
}

/** El orden en que el supervisor lee las tareas: las de producto primero (ahí se juega la exactitud), el barrido al final. */
const ORDEN_DE_TIPOS = ['diferencia', 'tercer_conteo', 'dirigido', 'busqueda', 'muestra', 'escalamiento', 'recuento_completo', 'anaquel', 'barrido'] as const;

const NOMBRE_DE_TIPO: Record<string, string> = {
  tercer_conteo: 'Terceros conteos',
  dirigido: 'Recuentos dirigidos',
  busqueda: 'Búsquedas',
  muestra: 'Muestras',
  escalamiento: 'Recuentos de escalados',
  recuento_completo: 'Recuentos completos',
  anaquel: 'Recuentos de anaquel',
  barrido: 'Barridos',
  // `[ICR.RD3c]` El reconteo ciego de una ubicación con diferencia (flujo de diferencias, D30).
  diferencia: 'Recuentos de diferencias',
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
 * ⭐ `[ICR.13+13.E8]` `[ICR.13+13.COMIDA]` Lo que el tablero dice que cada persona trae en la mano FUERA del anaquel que
 * tiene tomado: los niveles vivos de un anaquel partido (la ayuda), los recuentos tomados y cuándo cerró algo por última
 * vez. El servidor lo manda desde E8; una API anterior no, y entonces no se afirma «ayudando» ni «libre».
 */
export interface EnLaMano {
  niveles: readonly { user_id: string; aisle_id: string; code: string; pass: number; bin_id: string; bin_code: string; nivel: number | null }[];
  recuentos: readonly { user_id: string; tomados: number }[];
  cierres: readonly { user_id: string; ultimo: string }[];
}

/** `[ICR.13+13.E8]` `en_la_mano` del tablero, o `null` si no vino completo (sin tablero, o una API anterior). */
export function enLaManoDelTablero(b: unknown): EnLaMano | null {
  const m = (b as { en_la_mano?: Partial<EnLaMano> } | null | undefined)?.en_la_mano;
  return m && Array.isArray(m.niveles) && Array.isArray(m.recuentos) && Array.isArray(m.cierres) ? (m as EnLaMano) : null;
}

/** Un anaquel del tablero, con lo que estas reglas leen. */
export interface AnaquelConDueno {
  aisle_id?: string | null;
  pass?: number;
  code: string;
  holder: { user_id: string } | null;
}

/**
 * Lo que la persona tiene en la mano, en palabras: «contando TD06», «ayudando en TE04 · nivel 3», «recontando». Vacío =
 * nada. ⛔ `[ICR.13+13.E8]` Los niveles de SU anaquel no son ayuda (ya dice «contando»): ayuda es un nivel vivo en un
 * anaquel que tiene otra persona. Varios niveles del mismo anaquel se resumen («niveles 3 y 4»).
 */
function loQueTrae(userId: string, racks: readonly AnaquelConDueno[], mano: EnLaMano | null | undefined): string[] {
  const suyos = racks.filter((r) => r.holder?.user_id === userId);
  const partes = suyos.length ? [`contando ${suyos.map((r) => r.code).join(', ')}`] : [];
  const ayuda = new Map<string, EnLaMano['niveles'][number][]>();
  for (const n of mano?.niveles ?? []) {
    if (n.user_id !== userId || suyos.some((r) => r.aisle_id === n.aisle_id && r.pass === n.pass)) continue;
    const k = `${n.aisle_id}:${n.pass}`;
    ayuda.set(k, [...(ayuda.get(k) ?? []), n]);
  }
  for (const ns of ayuda.values()) {
    partes.push(`ayudando en ${ns[0].code} · ${listaDeNiveles(ns.map((n) => ({ bin_id: n.bin_id, code: n.bin_code, nivel: n.nivel })))}`);
  }
  if ((mano?.recuentos.find((x) => x.user_id === userId)?.tomados ?? 0) > 0) partes.push('recontando');
  return partes;
}

/**
 * `[ICR.13+13.SOLTAR]` Qué hace AHORA un contador que no ha terminado. ⛔ Antes decía «contando» a quien se le soltó el
 * anaquel y no tenía otro: lo que se afirma sale del tablero. Sin tablero no se afirma nada («sin terminar»).
 * ⛔ `[ICR.13+13.E8]` Y decía «sin anaquel» a quien la cola mandó a ayudar a otra persona: con `mano` dice dónde ayuda.
 */
export function queHaceElContador(userId: string, racks: readonly AnaquelConDueno[] | null, mano?: EnLaMano | null): string {
  if (!racks) return 'sin terminar';
  const partes = loQueTrae(userId, racks, mano);
  return partes.length ? partes.join(' · ') : 'sin anaquel';
}

/** `[ICR.13+13.COMIDA]` Qué hace AHORA un recontador: «recontando», o nada (vacío) si no trae nada o no se sabe. */
export function queHaceElRecontador(userId: string, racks: readonly AnaquelConDueno[] | null, mano: EnLaMano | null): string {
  return racks && mano ? loQueTrae(userId, racks, mano).join(' · ') : '';
}

/**
 * `[ICR.13+13.COMIDA]` ¿No trae NADA en la mano? Ni anaquel tomado, ni nivel vivo, ni recuento tomado. `null` = no se
 * sabe (sin tablero, o una API sin `en_la_mano`): entonces no se afirma que esté libre.
 */
export function estaLibre(userId: string, racks: readonly AnaquelConDueno[] | null, mano: EnLaMano | null): boolean | null {
  if (!racks || !mano) return null;
  return loQueTrae(userId, racks, mano).length === 0;
}

/** `[ICR.13+13.COMIDA]` La última vez que la persona cerró algo (anaquel, sus niveles o un recuento); `null` = nunca o no se sabe. */
export function ultimoCierre(userId: string, mano: EnLaMano | null): string | null {
  return mano?.cierres.find((c) => c.user_id === userId)?.ultimo ?? null;
}

/** `[ICR.13+13.COMIDA]` El texto de la fila de quien puede ir a comer (sustituye a «sin anaquel»). */
export const TEXTO_PUEDE_IR_A_COMER = 'libre · puede ir a comer';

/**
 * `[ICR.13+13.COMIDA]` ¿Sigue en el folio? El contador sin terminar, o el que terminó lo suyo y desde entonces recuenta
 * lo ajeno (`[ICR.13+13.E9]`): trae algo en la mano o cerró algo DESPUÉS de terminar. Quien terminó y no ha vuelto a
 * hacer nada no se cuenta: puede haberse ido.
 */
export function sigueEnElFolio(p: { user_id: string; termino?: string | null }, racks: readonly AnaquelConDueno[] | null, mano: EnLaMano | null): boolean {
  if (!p.termino) return true;
  if (estaLibre(p.user_id, racks, mano) === false) return true;
  const u = ultimoCierre(p.user_id, mano);
  return u !== null && Date.parse(u) > Date.parse(p.termino);
}

/**
 * ⭐ `[ICR.13+13.COMIDA]` ¿Es buen momento para mandarla a comer? Las tres a la vez:
 *  · libre: nada tomado. Con algo tomado lo deja bloqueado (nadie más lo cuenta) y el acta espera;
 *  · sigue en el folio (`sigueEnElFolio`);
 *  · ya cerró algo: al arrancar el conteo nadie ha pedido anaquel, y eso no es «libre», es «no ha empezado».
 */
export function puedeIrAComer(p: { user_id: string; termino?: string | null }, racks: readonly AnaquelConDueno[] | null, mano: EnLaMano | null): boolean {
  return estaLibre(p.user_id, racks, mano) === true && ultimoCierre(p.user_id, mano) !== null && sigueEnElFolio(p, racks, mano);
}

/** `[ICR.13+13.COMIDA]` A la vez, no más de una de cada tres personas fuera, para que el folio siga avanzando. Al menos una. */
export function topeALaVez(enElPiso: number): number {
  return Math.max(1, Math.floor(enElPiso / 3));
}

/** `[ICR.13+13.COMIDA]` Una persona del folio, como la lee la línea de la comida. */
export interface PersonaDelPiso {
  user_id: string;
  nombre: string;
  /** `sigueEnElFolio` (contadores) o `true` (recontadores). */
  en_el_piso: boolean;
  /** `puedeIrAComer`. */
  comida: boolean;
  /** `ultimoCierre`. */
  ultimo: string | null;
}

/**
 * ⭐ `[ICR.13+13.COMIDA]` La línea de arriba de «Personas», sólo si alguien puede ir a comer: «Buen momento para mandar a
 * comer a: Claudia, David · no más de 2 a la vez». Primero quien acaba de cerrar: el momento ideal es justo al cerrar.
 * El tope es de una de cada tres de quienes siguen en el folio. ⛔ No resta a quien ya salió: el sistema no sabe quién
 * está fuera, así que el tope se dice y el supervisor lo cuenta. `null` = nadie libre: no se pinta nada.
 */
export function textoDeComida(personas: readonly PersonaDelPiso[]): string | null {
  // Quien es contador y recontador a la vez sale dos veces en la lista: se cuenta una.
  const unicas = new Map<string, PersonaDelPiso>();
  for (const p of personas) {
    const ya = unicas.get(p.user_id);
    unicas.set(p.user_id, ya ? { ...ya, en_el_piso: ya.en_el_piso || p.en_el_piso, comida: ya.comida || p.comida } : p);
  }
  const todas = [...unicas.values()];
  const libres = todas.filter((p) => p.comida).sort((a, b) => (b.ultimo ?? '').localeCompare(a.ultimo ?? ''));
  if (!libres.length) return null;
  const tope = topeALaVez(todas.filter((p) => p.en_el_piso).length);
  return `Buen momento para mandar a comer a: ${libres.map((p) => p.nombre).join(', ')} · no más de ${tope} a la vez`;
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

const contar = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;

/** `[ICR.PB.4]` El aviso después de cortar: sólo lo que quedó, en palabras (sin explicar cómo funciona). */
export function textoDelCorte(c: { expected_items: number; anaqueles_preconteados: number; anaqueles_a_medias: number; freeze_movements: boolean }): string {
  const partes = [
    `${contar(c.expected_items, 'producto', 'productos')} por contar`,
    c.freeze_movements ? 'tienda congelada' : 'la tienda sigue vendiendo',
    contar(c.anaqueles_preconteados, 'sello por revisar', 'sellos por revisar'),
  ];
  if (c.anaqueles_a_medias) partes.push(contar(c.anaqueles_a_medias, 'anaquel a medias', 'anaqueles a medias'));
  return partes.join(' · ');
}

/** `[ICR.PB.4]` Lo del tablero que dice cómo va el preconteo (el servidor lo manda desde la segunda auditoría). */
export interface TableroDelPreconteo {
  racks: readonly { pass: number; status: string; de_la_reserva?: boolean }[];
  reserva?: { medida: boolean; tipos: readonly string[] };
}

/**
 * `[ICR.PB.4]` El avance del preconteo: los anaqueles de la bodega que se precuenta (`de_la_reserva`, con la misma regla
 * con que la cola los reparte), de la vuelta 1. ⛔ No sale de `resumen`: ése cuenta TODOS los anaqueles de la tienda, y
 * en preconteo «85 sin tomar» habla de lo que se cuenta después del corte. Sin el campo (API vieja), no medido.
 */
export function avanceDelPreconteo(b: TableroDelPreconteo | null | undefined): { medido: boolean; sin_reserva: boolean; cerrados: number; contandose: number; total: number } {
  if (!b?.reserva?.medida) return { medido: false, sin_reserva: false, cerrados: 0, contandose: 0, total: 0 };
  const de = b.racks.filter((r) => r.pass === 1 && r.de_la_reserva === true);
  return {
    medido: true,
    sin_reserva: b.reserva.tipos.length === 0,
    cerrados: de.filter((r) => r.status === 'done').length,
    contandose: de.filter((r) => r.status === 'taken').length,
    total: de.length,
  };
}

/** `[ICR.PB.4]` El avance del preconteo en una línea. Sin reserva se dice, porque entonces nadie puede contar. */
export function textoDelPreconteo(a: ReturnType<typeof avanceDelPreconteo>): { texto: string; alerta: boolean } {
  if (!a.medido) return { texto: 'No se pudo leer cuántos anaqueles de bodega van.', alerta: true };
  if (a.sin_reserva) return { texto: 'Nadie tiene la bodega reservada: nadie puede precontar. Resérvala en el folio.', alerta: true };
  if (!a.total) return { texto: 'Ningún anaquel es sólo de bodega: no hay nada que precontar.', alerta: true };
  const base = `${a.cerrados} de ${contar(a.total, 'anaquel de bodega cerrado', 'anaqueles de bodega cerrados')}`;
  return { texto: a.contandose ? `${base} · ${a.contandose} contándose` : base, alerta: false };
}

/**
 * `[ICR.PB.4]` (segunda auditoría, rojo 1) **A dónde va un anaquel con el sello roto.** Lo contado se borra y el anaquel
 * vuelve a la cola, pero la cola sólo se lo da a quien tiene la bodega reservada, y quien la preconteó ya terminó y no
 * recibe más (D-PB7): si nadie más la tiene, **nadie lo puede contar**. Eso se dice, con su salida: quitar la reserva.
 * `reservados` = `null` cuando no se pudo leer la reserva: no se afirma a dónde va.
 */
export type DestinoDelSelloRoto = 'cola' | 'reserva' | 'sin_dueno' | 'solo_quien_la_conto' | 'no_medido';
export function destinoDelSelloRoto(
  reservados: readonly string[] | null,
  contadores: readonly { user_id: string; termino: string | null }[],
  /** `[ICR.PB.7]` En el recuento de diferencias quien hizo la bodega sigue contando: con uno solo reservado, es quien la contó. */
  diferencias = false,
): DestinoDelSelloRoto {
  if (reservados === null) return 'no_medido';
  if (!reservados.length) return 'cola';
  // Quien no está entre los contadores no se da por terminado: no se afirma «sin dueño» sin saberlo.
  const sigue = reservados.some((u) => !contadores.find((c) => c.user_id === u)?.termino);
  if (sigue && diferencias && reservados.length === 1) return 'solo_quien_la_conto';
  return sigue ? 'reserva' : 'sin_dueno';
}

export function textoDelSelloRoto(d: DestinoDelSelloRoto, code: string): string {
  switch (d) {
    case 'cola': return `Se borra lo contado en ${code} y vuelve a la cola: lo toma quien pida anaquel.`;
    case 'reserva': return `Se borra lo contado en ${code} y lo recuenta quien tiene la bodega reservada.`;
    case 'sin_dueno': return `Se borra lo contado en ${code}, y nadie lo puede contar: quien tiene la bodega ya terminó. Quita la reserva.`;
    case 'solo_quien_la_conto': return `Se borra lo contado en ${code}, y nadie lo puede contar: la bodega sólo la tiene quien ya la contó. Quita la reserva.`;
    default: return `Se borra lo contado en ${code}.`;
  }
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

// ── `[ICR.13+13.E14]` La excepción a «quien contó algo no lo recuenta» ─────────────────────────────────────────────
// Edgar, 2026-12-08: «si no existe más gente disponible, hacer la excepción» y «yo autorizo la excepción». El panel dice qué
// recuento no tiene quién lo haga y, al supervisor del folio o al capitán, le deja autorizar a una persona que lo contó.

const NOMBRE_DE_UNA_TAREA: Record<string, string> = {
  tercer_conteo: 'Tercer conteo',
  dirigido: 'Recuento dirigido',
  busqueda: 'Búsqueda',
  muestra: 'Muestra',
  escalamiento: 'Recuento de escalado',
  recuento_completo: 'Recuento completo',
  anaquel: 'Recuento de anaquel',
  barrido: 'Barrido',
  diferencia: 'Recuento de diferencia',
};

/** El nombre de UNA tarea (en singular). Un tipo que el servidor agregue después se dice tal cual. */
export function nombreDeUnaTarea(tipo: string): string {
  return NOMBRE_DE_UNA_TAREA[tipo] ?? tipo;
}

export interface AtoradaDelPanel {
  tarea_id: string;
  /** «Recuento dirigido · Chocolate grande · TE048»: qué es y dónde, sin ids. */
  titulo: string;
  candidatos: { user_id: string; nombre: string }[];
  /** A quién ya se le autorizó, por nombre; vacío si a nadie. */
  autorizados: string;
}

/** Los recuentos sin quién los haga, en el orden de la fila. Lo que no tiene nombre lo dice. */
export function atoradasDelPanel(atoradas: Estado13['atoradas'] | null | undefined): AtoradaDelPanel[] {
  return (atoradas ?? []).map((a) => ({
    tarea_id: a.tarea_id,
    titulo: [nombreDeUnaTarea(a.tipo), a.que].filter(Boolean).join(' · '),
    candidatos: a.candidatos.map((c) => ({ user_id: c.user_id, nombre: c.nombre || 'Sin nombre' })),
    autorizados: a.autorizados.map((c) => c.nombre || 'Sin nombre').join(', '),
  }));
}

/** Una excepción autorizada, en una línea: quién recuenta qué, quién lo autorizó y por qué (la hora la pone la plantilla). */
export function textoDeExcepcion(x: Pick<Excepcion13, 'nombre' | 'tipo' | 'que' | 'por_nombre' | 'motivo'>): string {
  const que = [nombreDeUnaTarea(x.tipo), x.que].filter(Boolean).join(' · ');
  return `${x.nombre || 'Sin nombre'} recuenta lo que contó (${que}). Autorizó ${x.por_nombre || 'sin nombre'}: ${x.motivo}`;
}

/** `[ICR.FL.SUP]` Minutos sin capturar para señalar un anaquel. Edgar no ha fijado otro número (anunciado el 2026-12-20). */
export const MINUTOS_DE_ANAQUEL_DETENIDO = 10;

/**
 * `[ICR.FL.SUP]` Los anaqueles tomados que llevan más de `limite` minutos sin una captura. Quien no ha capturado nada se mide
 * desde que lo tomó; sin ninguna de las dos horas no se afirma que esté detenido (se ve en la lista de anaqueles).
 */
export function anaquelesDetenidos<T extends { minutos_sin_capturar: number | null; minutos_tomado: number | null }>(
  tomados: readonly T[], limite = MINUTOS_DE_ANAQUEL_DETENIDO,
): T[] {
  const lleva = (a: T): number => a.minutos_sin_capturar ?? a.minutos_tomado ?? 0;
  return tomados.filter((a) => lleva(a) > limite).sort((a, b) => lleva(b) - lleva(a));
}

/** `[ICR.FL.SUP]` El acta en una línea: «firmada», «lista para firmar» o «falta 1 de 2». Lo informativo no cuenta. */
export function resumenDelActa(acta: Pick<Estado13['acta'], 'cumple' | 'condiciones'> | null | undefined, firmada: boolean): string {
  if (firmada) return 'firmada';
  if (!acta) return 'no medida';
  if (acta.cumple) return 'lista para firmar';
  const piden = acta.condiciones.filter((c) => !c.informativa);
  const faltan = piden.filter((c) => !(c.medida && c.cumple)).length;
  return `${faltan === 1 ? 'falta' : 'faltan'} ${faltan} de ${piden.length}`;
}

/**
 * `[ICR.FL.M4]` «TA: 2 · TB: 1», el pasillo con más gente primero. El pasillo es el código del anaquel sin su número
 * («TA01» → «TA»); un código con otra forma no se adivina: va como «otros». Sin nadie contando, `null`.
 */
export function textoPorPasillo(tomados: readonly { code: string; holder: { user_id: string } | null }[]): string | null {
  const gente = new Map<string, Set<string>>();
  for (const a of tomados) {
    if (!a.holder) continue;
    const p = /^([A-Z]+)\d+$/i.exec(a.code)?.[1]?.toUpperCase() ?? 'otros';
    gente.set(p, (gente.get(p) ?? new Set<string>()).add(a.holder.user_id));
  }
  if (!gente.size) return null;
  return [...gente].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0])).map(([p, g]) => `${p}: ${g.size}`).join(' · ');
}

const LLAVE_DEL_CORTE = 't13-corte:';
/** `[ICR.FL.S6]` El resumen del corte, guardado en este equipo. Sin almacenamiento disponible, sólo vive en la pantalla. */
export function guardarResumenDelCorte(countId: string, texto: string): string {
  try { localStorage.setItem(LLAVE_DEL_CORTE + countId, texto); } catch { /* sin almacenamiento: queda en la pantalla */ }
  return texto;
}
export function leerResumenDelCorte(countId: string): string | null {
  try { return localStorage.getItem(LLAVE_DEL_CORTE + countId); } catch { return null; }
}

/**
 * `[ICR.8E.15]` Lo que hay que mirar antes de que la gente se vaya, en frases. Primero los anaqueles repetidos (se
 * revisan en el lugar) y luego las marcas que no aparecieron. ⛔ Sin cantidades: sólo cuántos productos.
 */
export function antesDeQueSeVayan(p: { marcas: readonly { marca: string; esperados: number; faltan: number; completa: boolean }[]; iguales: readonly { a: string; b: string; productos: number }[] } | null | undefined): { que: string; detalle: string }[] {
  if (!p) return [];
  return [
    ...p.iguales.map((x) => ({ que: `${x.a} y ${x.b}`, detalle: `salieron iguales: ${x.productos} productos con la misma cantidad. Revisa que sean dos mercancías.` })),
    ...p.marcas.map((m) => ({ que: m.marca, detalle: m.completa ? `no apareció ninguno de sus ${m.esperados} productos.` : `faltan ${m.faltan} de sus ${m.esperados} productos.` })),
  ];
}
