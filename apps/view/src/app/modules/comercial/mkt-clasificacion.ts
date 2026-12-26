/**
 * `[PAM.1.1]` R1.2 — El acuerdo nace en el calendario: la clasificación en la pantalla, como funciones PURAS.
 *
 * De dónde nace (plan del proveedor, campaña u oportunidad), qué activación es, qué mueve y con qué medios se
 * anuncia. La regla de verdad vive en el servidor (`promo-agreements.clasificacion.ts`); aquí sólo se arma lo que
 * se manda y se dice qué falta antes de mandarlo, con las mismas palabras.
 *
 * Archivo aparte de `mkt-acuerdos-ciclo.ts` para no cambiar lo que esas pruebas ya fijan: el cuerpo del alta se
 * arma con `armarAlta` y se le suma `armarClasificacion`.
 */
import type { TemporadaResumen } from '@megadulces/contracts';
import type {
  AcuerdoResumen,
  CampanaOpcion,
  CatalogosMkt,
  ClasificacionAcuerdo,
  ClasificacionDto,
  Mueve,
  Origen,
} from './promo-agreements.service';
import { esDia } from './mkt-calendario';

export const ETIQUETA_ORIGEN: Record<Origen, string> = {
  plan_proveedor: 'Plan del proveedor',
  campana: 'Campaña',
  oportunidad: 'Oportunidad',
};

/** D24 y D36: lo que mueve, dicho para quien lo elige. */
export const ETIQUETA_MUEVE: Record<Mueve, string> = {
  push: 'Push, al canal',
  pull: 'Pull, al consumidor',
  piso: 'Piso de venta',
  push_y_pull: 'Push y pull',
};

/** Para la columna de la tabla, donde no cabe la frase. */
export const ETIQUETA_MUEVE_CORTA: Record<Mueve, string> = {
  push: 'Push',
  pull: 'Pull',
  piso: 'Piso',
  push_y_pull: 'Push y pull',
};

export const ORIGENES: readonly Origen[] = ['plan_proveedor', 'campana', 'oportunidad'];
export const MUEVES: readonly Mueve[] = ['push', 'pull', 'piso', 'push_y_pull'];
export const LARGO_NOTA_OPORTUNIDAD = 300;

/** El bloque «En el plan del año» mientras se llena. */
export interface FormaClasificacion {
  origin: Origen | null;
  campaign_id: string | null;
  opportunity_reason_id: string | null;
  opportunity_note: string;
  activity_id: string | null;
  moves: Mueve | null;
  /** La persona cambió el «mueve» a mano: elegir otra activación ya no lo pisa. */
  moves_a_mano: boolean;
  media_ids: string[];
  media_none: boolean;
}

/** Vacío; si se abrió desde una campaña del calendario, nace de esa campaña. */
export function clasificacionVacia(campanaId: string | null = null): FormaClasificacion {
  return {
    origin: campanaId ? 'campana' : null,
    campaign_id: campanaId,
    opportunity_reason_id: null,
    opportunity_note: '',
    activity_id: null,
    moves: null,
    moves_a_mano: false,
    media_ids: [],
    media_none: false,
  };
}

/** Lo guardado de vuelta a la forma (al continuar un borrador). `null` = sin clasificar. */
export function clasificacionDe(c: ClasificacionAcuerdo | null | undefined): FormaClasificacion {
  if (!c) return clasificacionVacia();
  return {
    origin: c.origin,
    campaign_id: c.campaign?.id ?? null,
    opportunity_reason_id: c.opportunity_reason?.id ?? null,
    opportunity_note: c.opportunity_note ?? '',
    activity_id: c.activity?.id ?? null,
    moves: c.moves,
    // Lo guardado se respeta: elegir otra activación no lo cambia sin que la persona lo vea.
    moves_a_mano: true,
    media_ids: c.media.map((m) => m.id),
    media_none: c.media_none,
  };
}

/** Elegir la activación propone su «mueve» (D24), salvo que la persona ya lo haya cambiado. */
export function elegirActividad(f: FormaClasificacion, cat: CatalogosMkt | null, id: string | null): FormaClasificacion {
  const act = cat?.activities.find((a) => a.id === id) ?? null;
  return {
    ...f,
    activity_id: id,
    moves: f.moves_a_mano && f.moves ? f.moves : act?.moves_default ?? f.moves ?? null,
  };
}

/** Cambiar de dónde nace limpia lo que ya no aplica: la campaña en una oportunidad, el motivo fuera de ella. */
export function elegirOrigen(f: FormaClasificacion, origin: Origen): FormaClasificacion {
  return {
    ...f,
    origin,
    campaign_id: origin === 'oportunidad' ? null : f.campaign_id,
    opportunity_reason_id: origin === 'oportunidad' ? f.opportunity_reason_id : null,
    opportunity_note: origin === 'oportunidad' ? f.opportunity_note : '',
  };
}

/** Marcar «sin medios» quita los medios; marcar un medio quita «sin medios». */
export function alternarMedio(f: FormaClasificacion, id: string): FormaClasificacion {
  const ya = f.media_ids.includes(id);
  return { ...f, media_none: false, media_ids: ya ? f.media_ids.filter((x) => x !== id) : [...f.media_ids, id] };
}
export function alternarSinMedios(f: FormaClasificacion): FormaClasificacion {
  return { ...f, media_none: !f.media_none, media_ids: f.media_none ? f.media_ids : [] };
}

/**
 * Las campañas que se ofrecen: en el alta, no las cerradas (salvo la que el borrador ya tenía); en «Clasificar»,
 * todas, porque lo de antes pudo correr en una campaña que ya terminó.
 */
export function campanasElegibles(
  campanas: readonly CampanaOpcion[],
  modo: 'alta' | 'clasificar',
  actual: string | null = null,
): CampanaOpcion[] {
  return campanas.filter((c) => modo === 'clasificar' || c.status !== 'cerrada' || c.id === actual);
}

/** Lo que falta en el bloque, en las palabras de la pantalla. El servidor revisa lo mismo (400). */
export function faltantesClasificacion(f: FormaClasificacion): string[] {
  const faltan: string[] = [];
  if (!f.origin) faltan.push('de dónde nace');
  if (f.origin === 'campana' && !f.campaign_id) faltan.push('la campaña');
  if (f.origin === 'oportunidad' && !f.opportunity_reason_id) faltan.push('el motivo de la oportunidad');
  if (f.opportunity_note.trim().length > LARGO_NOTA_OPORTUNIDAD) faltan.push(`una nota de ${LARGO_NOTA_OPORTUNIDAD} letras o menos`);
  if (!f.activity_id) faltan.push('la activación');
  if (!f.moves) faltan.push('qué mueve');
  if (!f.media_none && !f.media_ids.length) faltan.push('los medios (o «sin medios»)');
  return faltan;
}

/** El cuerpo que se manda: lo que no aplica a su origen va vacío. */
export function armarClasificacion(f: FormaClasificacion): ClasificacionDto {
  const op = f.origin === 'oportunidad';
  return {
    origin: f.origin,
    campaign_id: op ? null : f.campaign_id,
    opportunity_reason_id: op ? f.opportunity_reason_id : null,
    opportunity_note: op ? f.opportunity_note.trim() || null : null,
    activity_id: f.activity_id,
    moves: f.moves,
    media_ids: f.media_none ? [] : [...f.media_ids],
    media_none: f.media_none,
  };
}

// ─── Lectura (expediente y calendario) ────────────────────────────────────────────────────

/** «Campaña · Tianguis», «Oportunidad · Caducidad» o «Plan del proveedor». */
export function naceDeTexto(c: ClasificacionAcuerdo): string {
  if (c.origin === 'campana') return `Campaña · ${c.campaign?.name ?? 'sin nombre'}`;
  if (c.origin === 'oportunidad') return `Oportunidad · ${c.opportunity_reason?.label ?? 'sin motivo'}`;
  return c.campaign ? `Plan del proveedor · en ${c.campaign.name ?? 'una campaña'}` : 'Plan del proveedor';
}

/** «Flyer del TOP · WhatsApp» o «Sin medios». */
export function mediosTexto(c: ClasificacionAcuerdo): string {
  return c.media_none || !c.media.length ? 'Sin medios' : c.media.map((m) => m.label).join(' · ');
}

/**
 * La temporada no se guarda: sale de las fechas del acuerdo («la toma de sus fechas»). Un acuerdo que cruza dos,
 * las dice las dos. Se cruza contra la ventana de venta al mayoreo, la misma que pinta el calendario. Un «hasta
 * agotar» se toma desde su arranque.
 */
export function temporadasDeAcuerdo(
  a: { vigencia_desde: string | null; vigencia_hasta: string | null },
  temporadas: readonly TemporadaResumen[],
): string[] {
  if (!esDia(a.vigencia_desde)) return [];
  const desde = a.vigencia_desde;
  const hasta = esDia(a.vigencia_hasta) ? a.vigencia_hasta : desde;
  const nombres = new Set<string>();
  for (const t of temporadas) {
    for (const f of t.fechas) {
      if (esDia(f.sale_from) && esDia(f.sale_to) && f.sale_from <= hasta && f.sale_to >= desde) nombres.add(t.name);
    }
  }
  return [...nombres];
}

/**
 * Los acuerdos sin clasificar (lo capturado antes del 4 de enero). Cuenta lo que el servidor dijo que no tiene
 * clasificación (`null`); si el servidor no la manda (`undefined`), no se cuenta como sin clasificar: no se sabe.
 * Los cancelados no se piden clasificar.
 */
export function sinClasificar(lista: readonly AcuerdoResumen[]): AcuerdoResumen[] {
  return lista.filter((a) => a.clasificacion === null && a.status !== 'cancelado');
}

/** ¿El servidor ya manda la clasificación? Si no, la cifra se declara sin dato, nunca en cero. */
export function servidorMandaClasificacion(lista: readonly AcuerdoResumen[]): boolean {
  return lista.some((a) => a.clasificacion !== undefined);
}

// ─── Las campañas en el calendario ───────────────────────────────────────────────────────

/**
 * Las campañas con fechas, en la forma de una temporada, para que el calendario las acomode en los mismos carriles
 * (no se enciman con las temporadas). Las que no tienen las dos fechas no se dibujan: van en «Sin fechas».
 */
export function campanasComoTemporadas(campanas: readonly CampanaOpcion[]): TemporadaResumen[] {
  return campanas
    .filter((c) => esDia(c.start_date) && esDia(c.end_date))
    .map((c) => ({
      id: `camp:${c.id}`,
      key: `camp:${c.name}`,
      name: c.name,
      fechas: [{ id: c.id, sale_from: c.start_date as string, sale_to: c.end_date as string, status: 'confirmada' }],
    })) as unknown as TemporadaResumen[];
}

export const esClaveDeCampana = (clave: string): boolean => clave.startsWith('camp:');

/** Las campañas sin las dos fechas: se listan debajo del mes, nunca se inventa dónde caen. */
export function campanasSinFechas(campanas: readonly CampanaOpcion[]): CampanaOpcion[] {
  return campanas.filter((c) => !(esDia(c.start_date) && esDia(c.end_date)) && c.status !== 'cerrada');
}

/** Las campañas con fechas que tocan el mes, para su renglón bajo el calendario. */
export function campanasDelMes(campanas: readonly CampanaOpcion[], ini: string, fin: string): CampanaOpcion[] {
  return campanas
    .filter((c) => esDia(c.start_date) && esDia(c.end_date) && (c.start_date as string) <= fin && (c.end_date as string) >= ini)
    .sort((x, y) => ((x.start_date as string) < (y.start_date as string) ? -1 : 1));
}

/** Cuántos acuerdos ya nacen de (o corren en) cada campaña. */
export function acuerdosPorCampana(lista: readonly AcuerdoResumen[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of lista) {
    const id = a.clasificacion?.campaign?.id;
    if (id && a.status !== 'cancelado') m.set(id, (m.get(id) ?? 0) + 1);
  }
  return m;
}
