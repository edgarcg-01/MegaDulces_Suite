import { abreviaturaDeUnidad, esLoQueTrae, factorDeLoQueTrae, quienTraeAQuien, unidadesFueraDeLaFicha } from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';
import type { FollowUpListSummary, FollowUpRow, FollowUpUnit, FollowUpUnitDoubt, MyFollowUpTask, Persona, Siembra } from './seguimiento.api';

/**
 * ⭐ `[ICR.SEG.4]` Lo que las dos pantallas del seguimiento dicen, en funciones puras (C3).
 *
 * Una sola regla para las dos: la cantidad va en la unidad base de la ficha de Kepler, con su abreviatura del
 * vocabulario; lo que no se pudo medir es «—», nunca cero; todo monto es sin IVA.
 */

const NUM = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 });
const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const PESOS2 = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DIA = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' });
const HORA = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Mexico_City' });

export const SIN_DATO = '—';

/**
 * ⛔ `[ICR.SEG.8]` **La unidad «500» de la ficha de Kepler es medio kilo.** Medido en `analytics.v_kepler_unit_ladder` el
 * 2026-12-11: 82 productos la tienen de base; en los 29 que además tienen KG, el KG vale exactamente 2 de «500», y
 * ninguno tiene nombre de líquido. El vocabulario compartido la lee como «u.»: el teléfono decía «Unidades», elegida de
 * entrada, y quien contaba kilos guardaba la mitad. Aquí se nombra por lo que es; el vocabulario compartido no se toca
 * (lo usan otras pantallas: queda declarado en el tracker).
 */
export function esMedioKilo(rotulo: string | null | undefined): boolean {
  return String(rotulo ?? '').trim() === '500';
}

/** «12 pz»; sin número, «—»; sin unidad, el número solo. */
export function cantidad(n: number | null | undefined, unidadBase: string | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return SIN_DATO;
  if (esMedioKilo(unidadBase)) return `${NUM.format(Number(n))} ${Number(n) === 1 ? 'medio kilo' : 'medios kilos'}`;
  const abr = abreviaturaDeUnidad(unidadBase);
  return abr ? `${NUM.format(Number(n))} ${abr}` : NUM.format(Number(n));
}

/** Con signo: «+3 pz», «−2 pz», «0 pz». */
export function cantidadConSigno(n: number | null | undefined, unidadBase: string | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return SIN_DATO;
  const v = Number(n);
  const texto = cantidad(Math.abs(v), unidadBase);
  return v > 0 ? `+${texto}` : v < 0 ? `−${texto}` : texto;
}

export function dinero(n: number | null | undefined, centavos = false): string {
  if (n == null || !Number.isFinite(Number(n))) return SIN_DATO;
  const v = Number(n);
  const t = (centavos ? PESOS2 : PESOS).format(Math.abs(v));
  return v < 0 ? `−${t}` : t;
}

export function diaCorto(iso: string | null | undefined): string {
  if (!iso) return SIN_DATO;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? SIN_DATO : DIA.format(d).replace('.', '');
}

export function diaYHora(iso: string | null | undefined): string {
  if (!iso) return SIN_DATO;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? SIN_DATO : HORA.format(d).replace('.', '');
}

/** La «UxC»: cuántas unidades base trae la unidad mayor de la ficha (`24 pz`); `—` si sólo hay la base. */
export function uxc(r: Pick<FollowUpRow, 'units' | 'unit_base'>): string {
  const mayor = [...(r.units ?? [])].sort((a, b) => b.factor - a.factor)[0];
  if (!mayor || !(mayor.factor > 1)) return SIN_DATO;
  return cantidad(mayor.factor, r.unit_base);
}

// ── Prevención: la tabla ────────────────────────────────────────────────────────────────────

export type Filtro = 'todos' | 'mal_conteo' | 'diferencia' | 'por_contar' | 'equivalencia' | 'cancelado';

const viva = (r: FollowUpRow) => r.status !== 'cancelada';
const contada = (r: FollowUpRow) => !!r.recount;
/** `[ICR.SEG.32]` Contado en una unidad que Kepler no conoce: espera que Prevención diga cuánto trae. Una API anterior no lo manda. */
export const faltaEquivalencia = (r: FollowUpRow): boolean => viva(r) && !contada(r) && !!r.unit_doubts?.length;

/**
 * En qué filtro cae el renglón. Un renglón contado sin veredicto (no se pudo leer Kepler) no es «por contar».
 *
 * ⛔⛔ **Lo cancelado se ve** (DS23, y el Cruce 1 de la auditoría: toda cifra publicada se tiene que poder
 * recorrer). Hasta el 2026-12-28 un renglón cancelado y sin contar devolvía `null` aquí y desaparecía de la
 * tabla y de las cuentas. Medido en prod ese día sobre La Piedad: el servidor mandaba **135 renglones**, el
 * encabezado publicaba «22 a buscar y 113 a recontar»… y la pantalla decía **«Contados 0 de 0»** y «Ningún
 * producto con este filtro». 135 productos de trabajo perdido, invisibles, sin que nada lo dijera.
 */
export function grupoDe(r: FollowUpRow): Exclude<Filtro, 'todos'> | null {
  if (faltaEquivalencia(r)) return 'equivalencia';
  if (!contada(r)) return viva(r) ? 'por_contar' : 'cancelado';
  return r.finding === 'mal_conteo' ? 'mal_conteo' : r.finding === 'diferencia' ? 'diferencia' : null;
}

export function filtrar(rows: FollowUpRow[], f: Filtro): FollowUpRow[] {
  if (f === 'todos') return rows;
  return rows.filter((r) => grupoDe(r) === f);
}

/** `equivalencia` sólo viene cuando hay: casi ninguna lista la tiene. */
export function conteos(rows: FollowUpRow[]): Record<Exclude<Filtro, 'equivalencia'>, number> & { equivalencia?: number } {
  const c: ReturnType<typeof conteos> = { todos: 0, mal_conteo: 0, diferencia: 0, por_contar: 0, cancelado: 0 };
  for (const r of rows) {
    c.todos++;
    const g = grupoDe(r);
    if (g) c[g] = (c[g] ?? 0) + 1;
  }
  return c;
}

/** «Contados 5 de 138: 3 fueron mal conteo y 2 son diferencia. Faltan 133 · vence el 16 dic». */
export function resumen(list: FollowUpListSummary, rows: FollowUpRow[]): string {
  const c = conteos(rows);
  // ⛔ Lo cancelado NO es «contado». Desde que los cancelados se ven (2026-12-28), restarlos acá es lo que
  // impide que La Piedad publique «Contados 135 de 135» cuando no se contó ni uno.
  // `[ICR.SEG.32]` Lo que espera una equivalencia tampoco: su cantidad todavía no se sabe.
  const enEspera = c.equivalencia ?? 0;
  const hechos = c.todos - c.por_contar - c.cancelado - enEspera;
  const partes = [`Contados ${NUM.format(hechos)} de ${NUM.format(c.todos)}`];
  if (hechos) {
    const sinDato = hechos - c.mal_conteo - c.diferencia;
    const detalle = [
      c.mal_conteo ? `${NUM.format(c.mal_conteo)} ${c.mal_conteo === 1 ? 'fue' : 'fueron'} mal conteo` : '',
      c.diferencia ? `${NUM.format(c.diferencia)} ${c.diferencia === 1 ? 'es' : 'son'} diferencia` : '',
      sinDato ? `${NUM.format(sinDato)} sin dato de Kepler` : '',
    ].filter(Boolean);
    partes[0] += `: ${unirConY(detalle)}`;
  }
  if (enEspera) partes.push(`${NUM.format(enEspera)} ${enEspera === 1 ? 'espera' : 'esperan'} que Prevención confirme cuánto trae su unidad`);
  if (c.cancelado) partes.push(`${NUM.format(c.cancelado)} ${c.cancelado === 1 ? 'quedó cancelado' : 'quedaron cancelados'} sin contar`);
  let cola: string;
  if (list.status === 'terminada') cola = list.close_reason === 'vencio_el_plazo' ? `Venció el ${diaCorto(list.due_at)}` : 'Terminada';
  else if (list.expired) cola = `Faltan ${NUM.format(c.por_contar)} · venció el ${diaCorto(list.due_at)}`;
  else cola = c.por_contar ? `Faltan ${NUM.format(c.por_contar)} · vence el ${diaCorto(list.due_at)}` : `Vence el ${diaCorto(list.due_at)}`;
  return `${partes.join('. ')}. ${cola}`;
}

function unirConY(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? '';
  return `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

/** El resultado de un renglón en palabras: qué dice el recuento contra Kepler y qué fue. */
export function resultado(r: FollowUpRow, fichasLeidas = false): { texto: string; detalle: string | null; icono: string } {
  if (faltaEquivalencia(r)) return { texto: 'Falta la equivalencia', detalle: preguntaDeLaDuda(r.unit_doubts![0]), icono: 'pi-question-circle' };
  if (!r.recount) {
    if (r.status === 'cancelada') return { texto: 'Cancelado', detalle: r.cancel_reason, icono: 'pi-ban' };
    if (sinFichaPorContar(r, fichasLeidas)) return { texto: 'Por contar', detalle: 'Sin ficha en Kepler', icono: 'pi-clock' };
    return { texto: 'Por contar', detalle: r.owner?.name ?? 'Sin persona', icono: 'pi-clock' };
  }
  const fue = r.finding === 'mal_conteo' ? 'Mal conteo' : r.finding === 'diferencia' ? 'Diferencia' : null;
  if (r.verdict === 'cuadra') return { texto: 'Cuadra', detalle: fue, icono: 'pi-check' };
  if (r.verdict === 'no_cuadra') return { texto: 'No cuadra', detalle: fue, icono: 'pi-times' };
  return { texto: 'Sin dato de Kepler', detalle: fue, icono: 'pi-minus' };
}

/**
 * `[ICR.SEG.5]` ¿Puede Prevención rectificar este producto? La misma regla que el servidor (que es quien manda y
 * contesta 409 si no): hay recuento, no cuadra contra Kepler al recontar, la rectificación se midió y no es cero, tiene
 * ficha de Kepler, no está rectificado ya y quien rectifica no fue quien recontó.
 */
export function rectificable(r: FollowUpRow, uid: string | null | undefined): boolean {
  if (r.rectified || !r.recount || r.verdict !== 'no_cuadra') return false;
  if (r.rectification == null || r.rectification === 0 || r.recount.kepler_at_recount == null || !r.unit_base) return false;
  return !uid || r.recount.counted_by.user_id !== uid;
}

/**
 * `[ICR.SEG.27]` ¿Falta por contar y la sucursal no puede contarlo? Sin ficha de Kepler, el teléfono lo rechaza. Es lo único que
 * se saca de la lista; el servidor lo vuelve a revisar y manda. `fichasLeidas` (`FollowUpList.kepler_items_read`): si no se leyó
 * ninguna, no se dice de ningún producto que le falte la suya.
 */
export function sinFichaPorContar(r: FollowUpRow, fichasLeidas: boolean): boolean {
  return fichasLeidas && viva(r) && !r.recount && !r.unit_base;
}

/**
 * `[ICR.SEG.28]` ¿Se puede pedir que se cuente otra vez? Ya está contado, no está rectificado y la lista sigue abierta. El servidor lo
 * vuelve a revisar y manda.
 */
export function sePuedeVolverAContar(r: FollowUpRow, list: Pick<FollowUpListSummary, 'status'> | null | undefined): boolean {
  // `[ICR.SEG.32]` También lo que espera una equivalencia: si la unidad está mal puesta, no hay número que la arregle.
  return list?.status === 'abierta' && !r.rectified && ((r.status === 'hecha' && !!r.recount) || faltaEquivalencia(r));
}

/** Por qué no se ofrece rectificar, en una frase; `null` si sí se puede o ya está rectificado. */
export function porQueNoSeRectifica(r: FollowUpRow, uid: string | null | undefined, fichasLeidas = false): string | null {
  if (r.rectified || rectificable(r, uid)) return null;
  if (!r.recount && !viva(r)) return 'No se contó: no hay qué rectificar.';
  if (sinFichaPorContar(r, fichasLeidas)) return 'No tiene ficha en Kepler: no hay contra qué rectificar.';
  if (faltaEquivalencia(r)) return 'Primero confirma cuánto trae la unidad en que se contó.';
  if (!r.recount) return 'Se rectifica cuando la sucursal lo recuente.';
  if (r.verdict === 'cuadra') return 'Cuadra con Kepler: no hay qué rectificar.';
  if (r.recount.kepler_at_recount == null || r.rectification == null) return 'No se leyó lo que Kepler tenía al recontar: no se puede medir.';
  if (!r.unit_base) return 'No tiene ficha de Kepler en la sucursal.';
  if (r.rectification === 0) return 'La rectificación es cero.';
  return 'Lo recontaste tú: lo rectifica otra persona de Prevención.';
}

/** Qué pasó con la rectificación guardada, en palabras: entrada o salida, y si ya salió a Kepler. */
export function textoDeRectificada(x: NonNullable<FollowUpRow['rectified']>): { texto: string; detalle: string; deshacer: boolean } {
  const doc = x.document === 'N-A-30' ? 'Entrada' : x.document === 'N-D-30' ? 'Salida' : x.document;
  const deshacer = x.batch_status === 'generado';
  const detalle = deshacer ? 'por escribir en Kepler' : x.kepler_folio ? `en Kepler, folio ${x.kepler_folio}` : 'ya salió a Kepler';
  return { texto: `Rectificada · ${doc}`, detalle, deshacer };
}

/** La búsqueda de la tabla: nombre o SKU, cada palabra en cualquier orden y sin importar acentos. */
export function coincide(r: FollowUpRow, q: string): boolean {
  return coincideBusqueda(q, r.name, r.sku);
}

// ── Prevención: las personas ────────────────────────────────────────────────────────────────

export interface EstadoDePersona {
  user_id: string;
  name: string;
  hechas: number;
  pendientes: number;
  /** Cuándo contó por última vez; `null` si no ha contado. */
  ultima: string | null;
}

/** Cada persona designada: cuántas lleva, cuántas tiene y cuándo contó por última vez. */
export function personas(list: FollowUpListSummary, rows: FollowUpRow[]): EstadoDePersona[] {
  return list.assignees.map((p: Persona) => {
    const mias = rows.filter((r) => r.recount?.counted_by.user_id === p.user_id);
    const ultima = mias.map((r) => r.recount?.counted_at ?? '').filter(Boolean).sort().pop() ?? null;
    return {
      user_id: p.user_id,
      name: p.name ?? 'Sin nombre',
      hechas: mias.length,
      pendientes: rows.filter((r) => grupoDe(r) === 'por_contar' && r.owner?.user_id === p.user_id).length,
      ultima,
    };
  });
}

/** «Ana · 4 de 69 · contó a las 10:40» / «… · sin contar todavía». */
export function lineaDePersona(p: EstadoDePersona): string {
  const total = p.hechas + p.pendientes;
  const cuando = p.ultima ? `contó por última vez el ${diaYHora(p.ultima)}` : 'sin contar todavía';
  return `${p.name} · ${NUM.format(p.hechas)} de ${NUM.format(total)} · ${cuando}`;
}

/** Lo que dice la siembra, en palabras de Prevención (sin nombres internos). */
export function textoDeSiembra(s: Siembra): { listo: boolean; texto: string; reglas: boolean } {
  if (s.estado !== 'sin_sembrar') {
    return s.estado === 'sembrada'
      ? { listo: true, texto: `Lista creada: ${NUM.format(s.buscar + s.recontar)} productos, vence el ${diaCorto(s.vence)}.`, reglas: false }
      : { listo: true, texto: 'La lista ya existía.', reglas: false };
  }
  if (/^Direcci[oó]n no ha contestado/.test(s.motivo)) return { listo: false, texto: 'Dirección no ha fijado las reglas del seguimiento.', reglas: true };
  if (/no est[aá] cerrado/.test(s.motivo)) return { listo: false, texto: 'El inventario todavía no está cerrado.', reglas: false };
  return { listo: false, texto: 'Este inventario no se cerró con el método 13+13: no tiene lista.', reglas: false };
}

// ── La sucursal: capturar ───────────────────────────────────────────────────────────────────

const NOMBRES: Record<string, [string, string]> = {
  pz: ['pieza', 'piezas'], paq: ['paquete', 'paquetes'], cj: ['caja', 'cajas'], kg: ['kg', 'kg'],
  bto: ['bulto', 'bultos'], cub: ['cubeta', 'cubetas'], 'u.': ['unidad', 'unidades'],
};

/** El nombre de la unidad para el teléfono («cajas»); un rótulo desconocido, en minúsculas. */
export function nombreDeUnidad(rotulo: string | null | undefined, plural = true): string {
  if (esMedioKilo(rotulo)) return plural ? 'medios kilos' : 'medio kilo';
  const abr = abreviaturaDeUnidad(rotulo);
  const n = NOMBRES[abr];
  return n ? n[plural ? 1 : 0] : abr;
}

const MASCULINOS = new Set(['paquetes', 'kg', 'bultos', 'medios kilos']);
const FEMENINOS = new Set(['piezas', 'cajas', 'cubetas', 'unidades']);

/** «¿Cuántas cajas encontraste?», «¿Cuántos kg encontraste?»; una unidad sin nombre conocido no se adivina de género. */
export function preguntaDeCantidad(rotulo: string | null | undefined): string {
  const n = nombreDeUnidad(rotulo);
  if (MASCULINOS.has(n)) return `¿Cuántos ${n} encontraste?`;
  if (FEMENINOS.has(n)) return `¿Cuántas ${n} encontraste?`;
  return `¿Cuánto encontraste, en ${n}?`;
}

/**
 * `[ICR.SEG.13]` Con una parte ya puesta («1 caja»), la pregunta no supone la unidad que sigue: lo demás pueden ser piezas
 * o paquetes (Edgar, 2026-12-18: «jamás debemos dejar al usuario bloqueado a una sola unidad de medida»). La unidad la
 * dicen el botón elegido y la cuenta («1 caja + 2 paquetes = 352 piezas»).
 */
export const PREGUNTA_DE_LO_DEMAS = '¿Y cuánto más encontraste?';

/**
 * `[ICR.SEG.13]` El rótulo corto del botón de unidad (Edgar, 2026-12-18): «PZA», «PAQ», «CJA». El medio kilo, «½ KG»: su
 * código («500») se leía como «unidades» y se guardaba la mitad (`[ICR.SEG.8]`). El nombre completo con su equivalencia
 * («Cajas de 320 pz») queda para el lector de pantalla.
 */
export function rotuloCorto(unidad: string | null | undefined): string {
  if (esMedioKilo(unidad)) return '½ KG';
  return String(unidad ?? '').trim().toUpperCase();
}

export interface OpcionDeUnidad { unit: string; factor: number; texto: string }

/** Las unidades en que se puede contar, de menor a mayor: «Piezas», «Cajas de 24 pz». */
export function unidadesParaContar(t: Pick<MyFollowUpTask, 'units' | 'unit_base'>): OpcionDeUnidad[] {
  return [...(t.units ?? [])]
    .filter((u: FollowUpUnit) => u.factor > 0)
    .sort((a, b) => a.factor - b.factor)
    .map((u) => {
      const nombre = nombreDeUnidad(u.unit);
      const cap = nombre.charAt(0).toUpperCase() + nombre.slice(1);
      return { unit: u.unit, factor: u.factor, texto: u.factor === 1 ? cap : `${cap} de ${cantidad(u.factor, t.unit_base)}` };
    });
}

// ── `[ICR.SEG.32]` La unidad que se encontró y la ficha de Kepler no trae (DS27) ──────────────────────────────

/** Las que se ofrecen además de las de la ficha, detrás de «Más unidades». Sin ficha no se puede contar: ninguna. */
export function unidadesDeMas(t: Pick<MyFollowUpTask, 'units' | 'unit_base'>): string[] {
  const ficha = unidadesParaContar(t);
  return ficha.length && t.unit_base ? unidadesFueraDeLaFicha([t.unit_base, ...ficha.map((u) => u.unit)]) : [];
}

/** «el paquete», «la caja». */
function conArticulo(unidad: string): string {
  return `${FEMENINOS.has(nombreDeUnidad(unidad)) ? 'la' : 'el'} ${nombreDeUnidad(unidad, false)}`;
}

/** «cuántas piezas trae el paquete», «cuántos kg pesa la caja». */
export function cuantoTrae(mayor: string, menor: string): string {
  const n = nombreDeUnidad(menor);
  const verbo = `${n === 'kg' ? 'pesa' : 'trae'} ${conArticulo(mayor)}`;
  if (MASCULINOS.has(n)) return `cuántos ${n} ${verbo}`;
  if (FEMENINOS.has(n)) return `cuántas ${n} ${verbo}`;
  return `cuánto ${verbo}, en ${n}`;
}

export function cuantoTraeLaUnidad(base: string, unidad: string): string {
  const q = quienTraeAQuien(base, unidad);
  return cuantoTrae(q.mayor, q.menor);
}

/** La respuesta tecleada a esa pregunta. Vacío = no sabe, y se vale. */
export function leerLoQueTrae(base: string, unidad: string, texto: string | null | undefined): { valor: number | null; error: string | null } {
  const l = leerNumero(texto ?? '');
  if (l.error || l.valor === null) return l;
  return esLoQueTrae(base, unidad, l.valor) ? l : { valor: null, error: `Ese número no puede ser: revisa ${cuantoTraeLaUnidad(base, unidad)}.` };
}

/** Prevención: «¿Cuántas piezas trae el paquete?». */
export function preguntaDeLaDuda(d: FollowUpUnitDoubt): string {
  return `¿${mayuscula(cuantoTrae(d.holder_unit, d.held_unit))}?`;
}

/** «La sucursal dice 12» · «La sucursal dice 10 o 12» · «En la sucursal no supieron». */
export function dichoDeLaDuda(d: FollowUpUnitDoubt): string {
  return d.said.length ? `La sucursal dice ${[...d.said].sort((a, b) => a - b).map((n) => NUM.format(n)).join(' o ')}.` : 'En la sucursal no supieron.';
}

/** Lo contado de un producto que espera su equivalencia, por lugar y como lo encontraron: «TA014: 3 paquetes + 5 piezas». */
export function loContadoPorLugar(r: Pick<FollowUpRow, 'place_counts'>): { bin: string; dicho: string; quien: string | null; cuando: string | null }[] {
  return (r.place_counts ?? []).map((l) => ({ bin: l.bin_code ?? 'Sin ubicación', dicho: textoDePartes(l.parts), quien: l.counted_by.name, cuando: l.counted_at }));
}

/**
 * Lo que va a valer el producto si Prevención confirma ese número, en su unidad base. `null` = el número no sirve o todavía falta
 * otra unidad.
 */
export function totalConLaEquivalencia(r: Pick<FollowUpRow, 'unit_base' | 'place_counts'>, unidad: string, trae: number | null): number | null {
  const factor = r.unit_base && trae !== null ? factorDeLoQueTrae(r.unit_base, unidad, trae) : null;
  if (factor === null) return null;
  const partes = (r.place_counts ?? []).flatMap((l) => l.parts).map((p) => ({ ...p, factor: p.factor ?? (p.unit === unidad ? factor : null) }));
  if (!partes.length || partes.some((p) => p.factor === null)) return null;
  return +partes.reduce((s, p) => s + p.quantity * (p.factor as number), 0).toFixed(3);
}

export function mayuscula(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** La unidad que se propone: la base de la ficha; si no está entre las que se pueden contar, la menor. */
export function unidadInicial(t: Pick<MyFollowUpTask, 'units' | 'unit_base'>): string | null {
  const ops = unidadesParaContar(t);
  return ops.find((o) => o.unit === t.unit_base)?.unit ?? ops[0]?.unit ?? null;
}

/** Lo tecleado: un número de cero en adelante. Acepta coma decimal. */
export function leerNumero(texto: string): { valor: number | null; error: string | null } {
  const t = (texto ?? '').trim().replace(',', '.');
  if (!t) return { valor: null, error: null };
  if (!/^\d+(\.\d+)?$/.test(t)) return { valor: null, error: 'Escribe sólo el número, sin signos.' };
  const v = Number(t);
  return Number.isFinite(v) ? { valor: v, error: null } : { valor: null, error: 'Escribe sólo el número, sin signos.' };
}

/** «Son 48 piezas»: lo tecleado en la unidad base, para que la persona confirme antes de guardar. */
export function totalEnBase(valor: number | null, unidad: string | null, t: Pick<MyFollowUpTask, 'units' | 'unit_base'>): string | null {
  if (valor == null || !unidad) return null;
  const u = (t.units ?? []).find((x) => x.unit === unidad);
  if (!u || u.factor === 1) return null;
  return `Son ${NUM.format(valor * u.factor)} ${nombreDeUnidad(t.unit_base, valor * u.factor !== 1)}`;
}

// ── `[ICR.SEG.13]` Varias unidades en una captura («1 caja + 2 paquetes») ─────────────────────────────────────

/** Una parte de lo contado, en la unidad de la ficha (`CJA`). */
export interface ParteContada { unit: string; quantity: number }

/** Agrega una parte; si la unidad ya estaba se suma a esa (el servidor rechaza la unidad repetida). Sin cantidad, nada. */
export function agregarParte(partes: readonly ParteContada[], unit: string | null, quantity: number | null): ParteContada[] {
  if (!unit || quantity == null || !Number.isFinite(quantity) || quantity <= 0) return [...partes];
  const i = partes.findIndex((p) => p.unit === unit);
  if (i < 0) return [...partes, { unit, quantity }];
  return partes.map((p, j) => (j === i ? { unit, quantity: +(p.quantity + quantity).toFixed(3) } : p));
}

/** «1 caja + 2 paquetes», con los nombres del teléfono (el medio kilo, por su nombre). */
export function textoDePartes(partes: readonly ParteContada[]): string {
  return partes.map((p) => `${NUM.format(p.quantity)} ${nombreDeUnidad(p.unit, p.quantity !== 1)}`).join(' + ');
}

/**
 * «1 caja + 2 paquetes = 352 piezas»: la suma con los factores de la ficha, para que la persona confirme antes de guardar.
 * Una unidad que la ficha no tiene no se suma con un factor inventado: se dice lo tecleado, sin total.
 */
export function cuentaDeLasPartes(partes: readonly ParteContada[], t: Pick<MyFollowUpTask, 'units' | 'unit_base'>): string | null {
  if (!partes.length) return null;
  const texto = textoDePartes(partes);
  const total = enBase(partes, t);
  return total === null ? texto : `${texto} = ${enPalabras(total, t.unit_base)}`;
}

/** La suma de las partes en la unidad base; `null` si a una le falta su factor (no se inventa). */
export function enBase(partes: readonly ParteContada[], t: Pick<MyFollowUpTask, 'units' | 'unit_base'>): number | null {
  const factores = partes.map((p) => (t.units ?? []).find((u) => u.unit === p.unit)?.factor ?? null);
  if (factores.some((f) => f == null) || !t.unit_base) return null;
  return +partes.reduce((s, p, i) => s + p.quantity * (factores[i] as number), 0).toFixed(3);
}

/** «352 piezas», «1 pieza». */
export function enPalabras(n: number, unidad: string | null): string {
  return `${NUM.format(n)} ${nombreDeUnidad(unidad, n !== 1)}`;
}

/** La unidad que sigue: la primera de la ficha que todavía no se usó. */
export function siguienteUnidad(opciones: readonly { unit: string }[], partes: readonly ParteContada[]): string | null {
  return opciones.find((o) => !partes.some((p) => p.unit === o.unit))?.unit ?? null;
}

/** Lo que se pide: «Búscalo» si el inventario no lo encontró, «Recuéntalo» si lo contó distinto a Kepler. */
export function tituloDeTarea(t: Pick<MyFollowUpTask, 'kind'>): string {
  return t.kind === 'buscar' ? 'Búscalo' : 'Recuéntalo';
}

/**
 * `[ICR.SEG.11]` Un renglón de «Qué pasó» sin la clave interna del cierre del 13+13 (`[13+13 · CX] `): la clave
 * es del motor, la frase que le sigue ya dice lo que pasó. Las notas con palabras (`[Cuadre a cero]`) se quedan.
 */
export function lineaDeHistoria(linea: string): string {
  const l = (linea ?? '').replace(/^\[13\+13 · [A-Z0-9]+\]\s*/, '');
  // La nota que escribe el servidor al recontar: «2026-12-14 contó 2 CJA (60 PZA) en TA033, por <uuid>». En pantalla, el
  // día corto y la unidad del vocabulario; sin el uuid de quién (la ficha ya dice «Quién», con su nombre).
  // `[ICR.SEG.13]` Con varias unidades, lo tecleado son partes: «contó 1 CJA + 2 PAQ (352 PZA)».
  // `[ICR.SEG.32]` Sin equivalencia todavía, en vez de la suma dice que falta.
  const r = l.match(/^(\d{4}-\d{2}-\d{2}) contó ([\d.]+ \S+(?: \+ [\d.]+ \S+)*) \((?:([\d.]+) (\S+)|falta la equivalencia)\)( en \S+)?, por [0-9a-f-]{36}$/i);
  // `[ICR.SEG.28]` La de «Volver a contar», con el mismo día corto. Sólo esa frase: una nota ajena no se toca.
  const v = r ? null : l.match(/^(\d{4}-\d{2}-\d{2}) (.+ pidió volver a contarlo: .+|.+ confirmó que 1 .+ trae .+)$/);
  if (v) return `${diaCorto(v[1] + 'T12:00:00')}: ${v[2]}`;
  // `[ICR.SEG.29]` La de los negativos trae dos días: el que se mandó y desde cuándo tuvo salida.
  const g = r ? null : l.match(/^(\d{4}-\d{2}-\d{2}) (.+ mandó a contarlo: .+ desde el )(\d{4}-\d{2}-\d{2})(\..*)$/);
  if (g) return `${diaCorto(g[1] + 'T12:00:00')}: ${g[2]}${diaCorto(g[3] + 'T12:00:00')}${g[4]}`;
  if (!r) return l;
  const tecleado = r[2]
    .split(' + ')
    .map((p) => {
      const [n, u] = p.split(' ');
      return cantidad(Number(n), u);
    })
    .join(' + ');
  const base = r[3] ? cantidad(Number(r[3]), r[4]) : 'falta la equivalencia';
  return `${diaCorto(r[1] + 'T12:00:00')}: contó ${tecleado}${base !== tecleado ? ` (${base})` : ''}${r[5] ?? ''}`;
}

/**
 * `[ICR.SEG.12]` Lo que dice la pantalla vacía: terminó su lista, la lista terminó sin ella, o no tiene nada.
 *
 * ⭐ **Corregidos el 2026-12-28 (`[ICR.SEG.20]`), con la autonomía que Edgar autorizó ese día.** Hablaban en «tuyo» y el
 * último promete que «Prevención te los asigna»: con DS20 la lista **ya no se designa a nadie**, es de la sucursal y
 * la trabaja cualquiera, así que el rótulo manda a esperar a alguien que no va a llegar (ley 12). Cambiarlos obliga
 * a tocar dos pruebas que ya existían en `main`
 * (`almacen-seguimiento-recorrido.component.spec.ts:185` y `almacen-seguimiento-recorrido.mas.spec.ts:99`), y eso
 * **pide el «sí» de Edgar** (ley 16): no se hizo en la sesión que implementa. No impide contar; sólo desorienta.
 */
export function vacioDeLaLista(hecho: boolean, terminada: boolean): { titulo: string; pista: string } {
  if (terminada) return { titulo: 'La lista terminó.', pista: 'Lo que no se contó lo revisa Prevención.' };
  if (hecho) return { titulo: 'No queda nada por contar.', pista: 'Prevención revisa lo que contó la sucursal.' };
  return { titulo: 'No hay productos por contar.', pista: 'Aparecen aquí cuando Prevención abre la lista de un inventario de tu sucursal.' };
}

/** `[ICR.SEG.12]` La captura ya estaba guardada (la respuesta anterior no llegó): se dice, y la persona sigue. */
export function yaEstabaGuardado(nombre: string): string {
  return `${nombre} ya estaba guardado; si te equivocaste, avisa a Prevención`;
}

/** El código de ubicación como lo escribe la etiqueta (sin espacios, en mayúsculas). */
export function leerUbicacion(texto: string): string | null {
  const t = (texto ?? '').trim().toUpperCase().replace(/\s+/g, '');
  return t || null;
}

// ── El aviso del pulso (DS22 y DS23, Edgar 2026-12-27) ───────────────────────────────────────────────
//
// ⛔ El caso: la lista de La Piedad venció con 135 productos y CERO capturas. La encargada entró a la
// Suite cinco días seguidos, vio la tarjeta y nunca hizo clic; nadie en Prevención tenía dónde verlo,
// y al vencer la lista se cerró sola y los 135 desaparecieron de la pantalla. Designar no es avisar.

/** Lo que Prevención lee de un vistazo sobre una lista. `tono` elige el color; `rojo` es «esto no arrancó». */
export interface AvisoDelPulso {
  tono: 'rojo' | 'ambar' | 'neutro';
  texto: string;
  /** Quién responde, ya con nombre. Vacío cuando la sucursal no tiene encargado anotado. */
  responde: string;
}

/** Cómo se dice quién responde. Sin encargado anotado se declara: no se inventa un responsable. */
export function quienResponde(list: Pick<FollowUpListSummary, 'owners'>): string {
  const n = (list.owners ?? []).map((o) => o.name).filter((x): x is string => !!x);
  if (!n.length) return 'Esta sucursal no tiene encargado anotado.';
  if (n.length === 1) return `Responde ${n[0]}.`;
  return `Responden ${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}.`;
}

/**
 * El aviso de la lista elegida. `null` cuando no hay nada que avisar (va en curso o ya terminó).
 * ⭐ Los días vencida nunca se pintan como cero: si no vence todavía, no hay aviso.
 */
export function avisoDelPulso(list: Pick<FollowUpListSummary, 'owners' | 'pulse' | 'days_overdue' | 'captured'>,
                              porContar: number): AvisoDelPulso | null {
  // Sin pulso no se afirma nada: una API vieja no es una lista en curso.
  if (!list.pulse) return null;
  const d = list.days_overdue ?? null;
  const hace = d === null ? 'Ya venció' : d === 0 ? 'Venció hoy' : d === 1 ? 'Venció ayer' : `Venció hace ${d} días`;
  const responde = quienResponde(list);
  switch (list.pulse) {
    case 'vencida_sin_empezar':
      return { tono: 'rojo', texto: `${hace} y nadie ha contado un solo producto. Siguen pendientes ${NUM.format(porContar)}.`, responde };
    case 'vencida_a_medias':
      return { tono: 'ambar', texto: `${hace} con ${NUM.format(porContar)} sin contar. Lo contado se conserva.`, responde };
    case 'sin_empezar':
      return { tono: 'ambar', texto: 'Todavía nadie ha contado un producto de esta lista.', responde };
    default:
      return null;
  }
}

/**
 * La cola de cada opción del selector de Prevención: así se ve de un vistazo CUÁL no arrancó,
 * sin tener que abrirla una por una. Era lo que faltaba para que La Piedad se notara.
 */
export function colaDeLaOpcion(list: Pick<FollowUpListSummary, 'status' | 'pulse'>): string {
  if (list.status === 'terminada') return ' · terminada';
  if (list.pulse === 'vencida_sin_empezar') return ' · VENCIDA, nadie contó';
  if (list.pulse === 'vencida_a_medias') return ' · vencida';
  if (list.pulse === 'sin_empezar') return ' · sin empezar';
  return '';
}

// ── El orden de la tabla ───────────────────────────────────────────────────────────────────────

/**
 * ⛔ `[ICR.SEG.19]` **Sólo se ordena por lo que es comparable entre productos.**
 *
 * «Sistema», «Conteo», «Encontró» y la cantidad de «Diferencia» van en la unidad base de CADA
 * producto, y esa unidad cambia de fila en fila: medido en prod el 2026-12-30, una misma lista
 * mezcla `paq`, `pz` y `kg`. Ordenar ese número crudo pone 327 piezas arriba de 65.91 kilos arriba
 * de 53 paquetes — un ranking sin significado, que además se ve igual de creíble que uno bueno.
 * Por eso esas columnas NO son ordenables y la pantalla dice por qué.
 *
 * Lo que sí compara entre productos: el texto, y el dinero (sin IVA, un solo peso para todos).
 */
export type Orden = 'producto' | 'diferencia' | 'rectificacion' | 'resultado';
export type Direccion = 'asc' | 'desc';

/**
 * ⭐ Lo NO MEDIDO va primero en cualquier orden, nunca al final (ley 12).
 *
 * Un `variance_value` en `null` es «no se pudo medir», no un cero: mandarlo al fondo de una lista
 * de 4,314 productos lo esconde, que es la forma barata de que una cifra sin medir pase por buena.
 * El servidor ya lo hace así con su orden por omisión; esto lo conserva al reordenar en pantalla.
 */
const noMedido = (v: number | null | undefined) => v === null || v === undefined;

function llaveDeTexto(r: FollowUpRow, campo: Orden): string {
  if (campo === 'producto') return (r.name || r.sku || '').toLocaleLowerCase('es-MX');
  return resultado(r).texto.toLocaleLowerCase('es-MX');
}

function llaveDeDinero(r: FollowUpRow, campo: Orden): number | null {
  return campo === 'diferencia' ? r.variance_value : r.rectification_value;
}

/**
 * Ordena una copia; nunca toca el arreglo que recibe (lo lee un `computed`).
 * `item_id` desempata para que dos corridas den el mismo orden y la tabla no «baile».
 */
export function ordenar(rows: FollowUpRow[], campo: Orden | null, dir: Direccion): FollowUpRow[] {
  if (!campo) return rows;
  const signo = dir === 'asc' ? 1 : -1;
  const porTexto = campo === 'producto' || campo === 'resultado';
  return [...rows].sort((a, b) => {
    if (porTexto) {
      const t = llaveDeTexto(a, campo).localeCompare(llaveDeTexto(b, campo), 'es-MX');
      return t !== 0 ? t * signo : a.item_id.localeCompare(b.item_id);
    }
    const x = llaveDeDinero(a, campo);
    const y = llaveDeDinero(b, campo);
    // Lo no medido va primero, mire a donde mire el orden.
    if (noMedido(x) !== noMedido(y)) return noMedido(x) ? -1 : 1;
    if (noMedido(x)) return a.item_id.localeCompare(b.item_id);
    const d = (x as number) - (y as number);
    return d !== 0 ? d * signo : a.item_id.localeCompare(b.item_id);
  });
}

// ── Los filtros que no son el segmentado ───────────────────────────────────────────────────────

/** `null` en cualquiera = «no filtra por eso». */
export interface FiltrosExtra {
  /** `user_id` de quien recontó, o de quien la tiene asignada si nadie la contó. */
  persona: string | null;
  /** `close_class`: con qué motivo cerró el inventario ese producto. */
  motivo: string | null;
  /** Si Prevención ya lo mandó a Kepler. */
  kepler: 'enviado' | 'pendiente' | null;
  /** Piso en pesos, sin IVA, sobre el VALOR ABSOLUTO de la diferencia. */
  montoMinimo: number | null;
}

export const SIN_EXTRAS: FiltrosExtra = { persona: null, motivo: null, kepler: null, montoMinimo: null };

export function hayExtras(f: FiltrosExtra): boolean {
  return f.persona !== null || f.motivo !== null || f.kepler !== null || f.montoMinimo !== null;
}

/** Quién respondió por esta fila: el que la recontó, y si nadie la contó, el que la tiene. */
export function personaDe(r: FollowUpRow): Persona | null {
  return r.recount?.counted_by ?? r.owner ?? null;
}

export function aplicaExtras(r: FollowUpRow, f: FiltrosExtra): boolean {
  if (f.persona !== null && personaDe(r)?.user_id !== f.persona) return false;
  if (f.motivo !== null && (r.close_class ?? '') !== f.motivo) return false;
  if (f.kepler !== null && (f.kepler === 'enviado') !== !!r.rectified) return false;
  if (f.montoMinimo !== null) {
    // ⛔ Lo no medido NO se descarta por un piso de dinero: no es un cero, es un desconocido.
    if (noMedido(r.variance_value)) return true;
    if (Math.abs(r.variance_value as number) < f.montoMinimo) return false;
  }
  return true;
}

export interface OpcionDeFiltro { value: string; label: string; count: number }

/** Las personas que de verdad aparecen en esta lista, con cuántas filas tiene cada una. */
export function personasParaFiltro(rows: FollowUpRow[]): OpcionDeFiltro[] {
  const m = new Map<string, OpcionDeFiltro>();
  for (const r of rows) {
    const p = personaDe(r);
    if (!p) continue;
    const y = m.get(p.user_id);
    if (y) y.count++;
    else m.set(p.user_id, { value: p.user_id, label: p.name || 'Sin nombre', count: 1 });
  }
  return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, 'es-MX'));
}

/** Los motivos de cierre presentes. Uno que no está en la lista no se ofrece: un filtro vacío es ruido. */
export function motivosParaFiltro(rows: FollowUpRow[]): OpcionDeFiltro[] {
  const m = new Map<string, OpcionDeFiltro>();
  for (const r of rows) {
    const c = r.close_class;
    if (!c) continue;
    const y = m.get(c);
    if (y) y.count++;
    else m.set(c, { value: c, label: c, count: 1 });
  }
  return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, 'es-MX'));
}

/** Cuántas filas tiene cada lado del filtro de Kepler; si un lado es 0, no se ofrece. */
export function keplerParaFiltro(rows: FollowUpRow[]): OpcionDeFiltro[] {
  let enviado = 0;
  for (const r of rows) if (r.rectified) enviado++;
  const salida: OpcionDeFiltro[] = [];
  if (enviado) salida.push({ value: 'enviado', label: 'Ya en Kepler', count: enviado });
  if (rows.length - enviado) salida.push({ value: 'pendiente', label: 'Sin mandar a Kepler', count: rows.length - enviado });
  return salida;
}
