import type {
  HrCandidatoDeLaSuiteDto, HrCasoDeLaColaDto, HrCasoResueltoDto, HrMotivoRechazoPuente, HrPersonaBuscadaDto,
} from '@megadulces/contracts';
import { fechaEnPalabras } from './cheques-nomina-formato';

/**
 * `[NE.4.1]` Las reglas de la pantalla «Nómina sin persona», sin Angular: lo que dice cada motivo,
 * en qué orden se atiende, con qué se busca a la persona y cuándo se puede ligar.
 */

/** Lo mínimo que puede decir la firma. El servidor exige lo mismo (`HrNominaColaService.NOTA_MINIMA`). */
export const NOTA_MINIMA = 4;

/** Por qué no se ligó sola, en palabras de RH. */
export function motivoEnPalabras(m: HrMotivoRechazoPuente): string {
  switch (m) {
    case 'sin-candidato': return 'Nadie se llama así en la Suite';
    case 'ambiguo': return 'Varias personas se llaman así';
    case 'solo-baja': return 'En la Suite está de baja';
    case 'juicio': return 'Hay que revisarlo';
    case 'choque': return 'Su código ya es de otra persona';
    default: return 'Hay que revisarlo';
  }
}

/** El estado de una persona de la Suite, en palabras. Lo desconocido no se adivina. */
export function estadoDePersona(status: string | null | undefined): string {
  switch (status) {
    case 'active': return 'Activa';
    case 'invited': return 'Sin acceso a la Suite';
    case 'terminated': return 'De baja';
    default: return '—';
  }
}

/** `2026-12-15 00:00:00` o `2026-12-15` → `YYYY-MM-DD`; `null` si no es fecha. */
export function soloFecha(f: string | null | undefined): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(f ?? ''));
  return m ? m[1] : null;
}

/** «15 de diciembre», o «—» si no hay fecha. */
export function fechaCorta(f: string | null | undefined): string {
  const d = soloFecha(f);
  return d ? fechaEnPalabras(d, false) : '—';
}

/**
 * ¿Cobró en la semana del último pago? Es lo urgente: a quien cobra cada viernes la prenómina lo
 * necesita ya. `ultimoPagoDeNomina` es el pago más reciente que vio el puente.
 */
export function cobroEnLaUltimaSemana(ultimoPago: string | null | undefined, ultimoPagoDeNomina: string | null | undefined): boolean {
  const a = soloFecha(ultimoPago);
  const b = soloFecha(ultimoPagoDeNomina);
  if (!a || !b) return false;
  const dias = (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000;
  return dias >= 0 && dias < 7;
}

/**
 * El orden de la bandeja: quien cobró más reciente primero (es a quien la nómina de esta semana
 * necesita), luego quien cobra más seguido, luego por nombre. Sin fecha, al final.
 */
export function ordenarCasos<T extends Pick<HrCasoDeLaColaDto, 'ultimoPago' | 'pagos' | 'nombreNomina' | 'codigo'>>(casos: readonly T[]): T[] {
  return [...casos].sort((a, b) => {
    const fa = soloFecha(a.ultimoPago) ?? '';
    const fb = soloFecha(b.ultimoPago) ?? '';
    if (fa !== fb) return fb.localeCompare(fa);
    if (a.pagos !== b.pagos) return b.pagos - a.pagos;
    return (a.nombreNomina || a.codigo).localeCompare(b.nombreNomina || b.codigo, 'es');
  });
}

/** Lo ligado, lo más nuevo primero. */
export function ordenarResueltos(r: readonly HrCasoResueltoDto[]): HrCasoResueltoDto[] {
  return [...r].sort((a, b) =>
    (b.ligadoEl ?? '').localeCompare(a.ligadoEl ?? '') || (a.nombreNomina || a.codigo).localeCompare(b.nombreNomina || b.codigo, 'es'));
}

/**
 * Con qué se busca a la persona en la Suite, en el orden en que se intenta. NomiPAQ escribe los
 * apellidos primero (medido en prod el 2026-12-16), así que se prueba con los dos apellidos y, si no
 * sale nadie, con el primero. Lo que el sistema ya sabe no se le pide a quien atiende la cola.
 */
export function busquedasPropuestas(nombreNomina: string | null | undefined): string[] {
  const t = String(nombreNomina ?? '').trim().split(/\s+/).filter((x) => x.length >= 2);
  if (!t.length) return [];
  const out = t.length >= 3 ? [`${t[0]} ${t[1]}`, t[0]] : [t[0]];
  return [...new Set(out)];
}

/** Las palabras del nombre de nómina, para buscar con un clic por cualquiera de ellas. */
export function palabrasDelNombre(nombreNomina: string | null | undefined): string[] {
  return [...new Set(String(nombreNomina ?? '').trim().split(/\s+/).filter((x) => x.length >= 2))];
}

/** Una persona elegible para ligar, venga de los candidatos del puente o del buscador. */
export interface PersonaElegible {
  userId: string;
  nombre: string;
  status: string;
  /** Códigos de nómina que ya tiene ligados (sólo se sabe de los candidatos del puente). */
  codigosYaLigados: string[];
  /** De dónde salió: del puente (que la descartó por algo) o de la búsqueda. */
  origen: 'candidato' | 'busqueda';
}

/** Junta candidatos y resultados de la búsqueda, sin repetir a nadie; los candidatos primero. */
export function personasElegibles(
  candidatos: readonly HrCandidatoDeLaSuiteDto[],
  encontradas: readonly HrPersonaBuscadaDto[] | null,
): PersonaElegible[] {
  const out: PersonaElegible[] = candidatos.map((c) => ({
    userId: c.userId, nombre: c.nombre, status: c.status, codigosYaLigados: c.codigosYaLigados, origen: 'candidato' as const,
  }));
  const vistos = new Set(out.map((p) => p.userId));
  for (const p of encontradas ?? []) {
    if (vistos.has(p.user_id)) continue;
    vistos.add(p.user_id);
    out.push({ userId: p.user_id, nombre: p.nombre, status: p.status ?? '', codigosYaLigados: [], origen: 'busqueda' });
  }
  return out;
}

/**
 * A quién se propone ya marcado (regla 7: se propone hecho, la persona decide). Sólo cuando no hay
 * duda que resolver: un único candidato del puente (p. ej. la persona que está de baja). Con varios,
 * o sólo con resultados de búsqueda, no se marca a nadie.
 */
export function propuesta(caso: Pick<HrCasoDeLaColaDto, 'candidatos'>): string | null {
  return caso.candidatos.length === 1 ? caso.candidatos[0].userId : null;
}

/** ¿Se puede mandar? Persona elegida, firma suficiente y, si corrige, distinta de la actual. */
export function puedeLigar(p: { userId: string | null; nota: string; actual?: string | null }): boolean {
  if (!p.userId) return false;
  if ((p.nota ?? '').trim().length < NOTA_MINIMA) return false;
  if (p.actual && p.actual === p.userId) return false;
  return true;
}

/** El siguiente pendiente después de `codigo`, en el orden de la bandeja; el primero si era el último. */
export function siguientePendiente<T extends { codigo: string }>(antes: readonly T[], codigo: string): T | null {
  const i = antes.findIndex((c) => c.codigo === codigo);
  const resto = antes.filter((c) => c.codigo !== codigo);
  if (!resto.length) return null;
  return i >= 0 && i < resto.length ? resto[i] : resto[0];
}
