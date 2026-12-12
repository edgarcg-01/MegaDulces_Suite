import type { HrRelojEstadoDto, HrSemaforoReloj } from '@megadulces/contracts';

/**
 * Fase RH · `[RH.1.7b]` — cómo se dice el estado de un reloj. Traslado de la franja de relojes de Mega Talento
 * (`src/app/rh/asistencia-resumen/asistencia-resumen.ts`: `resumenRelojes`, `peorSemaforo`, `desdeCuando`,
 * `desfaseTexto`, `faltantesTexto`, `motivoReloj`), para que RH lea lo mismo que ya conoce.
 *
 * Regla heredada: la pantalla nunca parece al día cuando no lo está. Un reloj mudo NO quiere decir que la gente
 * faltó: es falta de DATO, y por eso se dice desde cuándo y por qué, no se cuentan faltas.
 *
 * Lo que NO se trasladó, a propósito: `origenAtrasado` («el sistema que lee los relojes no toca este equipo»). En
 * Mega Talento había dos lectores en cadena; en la Suite hay uno solo (ADR-084 D3), así que el atraso de la señal
 * ya es el de la cadena entera.
 */

/** El peor estado de todos: es el que le da color a la franja. Sin relojes no hay color que dar. */
export function peorSemaforo(relojes: HrRelojEstadoDto[]): HrSemaforoReloj | 'vacio' {
  if (!relojes.length) return 'vacio';
  if (relojes.some((r) => r.semaforo === 'mudo')) return 'mudo';
  if (relojes.some((r) => r.semaforo === 'atrasado')) return 'atrasado';
  if (relojes.some((r) => r.semaforo === 'pendiente')) return 'pendiente';
  return 'ok';
}

/** «3 al día · 1 atrasado · 1 sin señal · 1 en pausa»: el resumen de una línea del encabezado. */
export function resumenRelojes(relojes: HrRelojEstadoDto[]): string {
  if (!relojes.length) return 'sin relojes registrados';
  const n = (s: HrSemaforoReloj) => relojes.filter((r) => r.semaforo === s).length;
  const partes: string[] = [];
  const ok = n('ok'), atrasados = n('atrasado'), mudos = n('mudo'), pausa = n('pendiente');
  if (ok) partes.push(`${ok} al día`);
  if (atrasados) partes.push(`${atrasados} atrasado${atrasados > 1 ? 's' : ''}`);
  if (mudos) partes.push(`${mudos} sin señal`);
  if (pausa) partes.push(`${pausa} en pausa`);
  return partes.join(' · ');
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** «17 jul», en hora de México. */
function fechaCorta(iso: string): string {
  const [, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(iso)).split('-');
  return `${Number(d)} ${MESES[Number(m) - 1]}`;
}

/** «hace 40 s», «hace 1 h 12 m»; null pasando un día (ahí se dice la fecha). */
function haceTanto(s: number): string | null {
  if (s < 90) return `hace ${Math.max(0, Math.round(s))} s`;
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) {
    const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
    return `hace ${h} h${m ? ' ' + m + ' m' : ''}`;
  }
  return null;
}

/**
 * «hace 40 s», «hace 1 h 12 m», «sin señal desde el 17 jul», «nunca ha reportado», «en pausa».
 *
 * `[RH.13.1]` Con error del lector se cuenta desde la última LECTURA buena: «última lectura hace 4 h 30 m». Los
 * latidos con error sólo prueban que el lector vive; contar desde ellos decía «hace 2 min» de un reloj caído.
 */
export function desdeCuando(r: HrRelojEstadoDto): string {
  if (r.semaforo === 'pendiente') return 'en pausa';
  const porLectura = !!r.ultimoError && r.segundosSinLectura !== undefined;
  if (porLectura) {
    const s = r.segundosSinLectura;
    if (s == null) return 'nunca se ha leído';
    const hace = haceTanto(s);
    if (hace) return `última lectura ${hace}`;
    return r.ultimaLectura ? `sin lectura desde el ${fechaCorta(r.ultimaLectura)}` : `última lectura hace ${Math.floor(s / 86400)} días`;
  }
  const s = r.segundosSinSenal;
  if (s == null) return 'nunca ha reportado';
  const hace = haceTanto(s);
  if (hace) return hace;
  return r.ultimaSenal ? `sin señal desde el ${fechaCorta(r.ultimaSenal)}` : `hace ${Math.floor(s / 86400)} días`;
}

/**
 * La hora del reloj corrida más de 2 min. Es lo que convierte un retardo real en uno inventado: la tolerancia se
 * aplica sobre una hora que no es. Se corrige en el equipo, no en el sistema.
 */
export function desfaseTexto(r: HrRelojEstadoDto): string {
  const d = r.desfaseRelojSeg;
  if (d == null || Math.abs(d) <= 120) return '';
  return `hora corrida ${d > 0 ? '+' : '−'}${Math.round(Math.abs(d) / 60)} min`;
}

/** «27 nov» de un día puro 'YYYY-MM-DD'. Sin pasar por `Date`: un día no tiene zona y `new Date()` lo correría a ayer. */
function diaCorto(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return `${Number(d)} ${MESES[Number(m) - 1] ?? '?'}`;
}

const diasTexto = (n: number): string => `${Math.abs(n)} día${Math.abs(n) === 1 ? '' : 's'} ${n > 0 ? 'atrás' : 'adelante'}`;

/** «2 días atrás desde el 27 nov» (sigue) o «1 día atrás del 24 al 26 nov» (ya pasó). */
function tramoTexto(p: { dias: number; desde: string; hasta: string; vigente: boolean }): string {
  if (p.vigente) return `${diasTexto(p.dias)} desde el ${diaCorto(p.desde)}`;
  if (p.desde === p.hasta) return `${diasTexto(p.dias)} el ${diaCorto(p.desde)}`;
  // Mismo mes: «del 24 al 26 nov»; si cruza de mes, cada día con el suyo.
  const desde = p.desde.slice(0, 7) === p.hasta.slice(0, 7) ? String(Number(p.desde.slice(8, 10))) : diaCorto(p.desde);
  return `${diasTexto(p.dias)} del ${desde} al ${diaCorto(p.hasta)}`;
}

/**
 * `[RH.26.1]` El chip del reloj en la franja: la FECHA del equipo corrida días enteros (medida por la API con la hora de
 * llegada de sus checadas; la regla vive en `periodosFechaCorrida`). Vacío si no hay tramo o no se midió.
 */
export function fechaCorridaTexto(r: HrRelojEstadoDto): string {
  const p = r.fechaCorrida?.periodos ?? [];
  if (!p.length) return '';
  const vigente = p.find((x) => x.vigente);
  return vigente ? `fecha ${tramoTexto(vigente)}` : `fecha corrida: ${p.map(tramoTexto).join(' · ')}`;
}

/**
 * `[RH.26.1]` El aviso de Asistencia (caso Zamora Catedral, nov-2026): la fecha del reloj no cambió a medianoche y las
 * checadas quedaron en el día equivocado — un «domingo» con 13 personas que era un martes. La Suite NO mueve checadas
 * (son evidencia, `[RH.15.1]`): lo dice, para que RH no califique esos días como si fueran ciertos, y que se corrija en
 * el equipo. Una línea por reloj con tramos en los últimos 35 días; null si no hay ninguno.
 */
export function avisoFechaCorrida(relojes: HrRelojEstadoDto[]): { texto: string; vigente: boolean; corregida?: boolean } | null {
  const con = relojes.filter((r) => (r.fechaCorrida?.periodos ?? []).length);
  if (!con.length) return null;
  const vigente = con.some((r) => r.fechaCorrida!.periodos.some((p) => p.vigente));
  const partes = con.map((r) => `${r.alias || 'el reloj de este sitio'}: ${r.fechaCorrida!.periodos.map(tramoTexto).join(' y ')}`);
  // [RH.26.4] Con la corrección encendida en TODOS los relojes del aviso, sus checadas ya cuentan en su día real: ya no
  // se pide desconfiar de esos días; sólo, mientras siga corrida, que se arregle el equipo.
  if (con.every((r) => r.correccionFecha?.activa)) {
    const pide = vigente ? ' Que corrijan la fecha en el reloj.' : '';
    return { texto: `La fecha del reloj estuvo corrida — ${partes.join(' · ')}. Sus checadas ya cuentan en su día real.${pide}`, vigente, corregida: true };
  }
  const cola = vigente
    ? 'Las checadas de esos días aparecen en otro día: no las califiques como ciertas y que corrijan la fecha en el reloj.'
    : 'Las checadas de esos días aparecen en otro día: no las califiques como ciertas.';
  return { texto: `La fecha del reloj está corrida — ${partes.join(' · ')}. ${cola}`, vigente };
}

/**
 * `[RH.26.4]` El chip del reloj con la corrección de fecha encendida: cuántas checadas se leen hoy en su día real.
 * Vacío si no está encendida (o la API no lo manda).
 */
export function correccionFechaTexto(r: HrRelojEstadoDto): string {
  const c = r.correccionFecha;
  if (!c?.activa) return '';
  const n = c.tramos.reduce((s, t) => s + t.checadas, 0);
  return n ? `fecha corregida: ${n.toLocaleString('es-MX')} checadas` : 'fecha corregida';
}

/** `[RH.26.4]` Un tramo corregido, para el panel del reloj: «+2 días · 365 checadas del 25 nov al 8 dic». */
export function tramoCorregidoTexto(t: { dias: number; checadas: number; desde: string; hasta: string }): string {
  const dias = `${t.dias > 0 ? '+' : '−'}${Math.abs(t.dias)} día${Math.abs(t.dias) === 1 ? '' : 's'}`;
  const cuando = t.desde === t.hasta ? `el ${diaCorto(t.desde)}` : `del ${diaCorto(t.desde)} al ${diaCorto(t.hasta)}`;
  return `${dias} · ${t.checadas.toLocaleString('es-MX')} checada${t.checadas === 1 ? '' : 's'} ${cuando}`;
}

/** Lo que le falta a la base contra lo que el equipo dice tener. Vacío si no se sabe; «completo» si no falta nada. */
export function faltantesTexto(r: HrRelojEstadoDto): string {
  if (r.logsEnReloj == null || r.logsEnBase == null) return '';
  const falta = r.logsEnReloj - r.logsEnBase;
  if (falta <= 0) return 'completo';
  return `faltan ${falta.toLocaleString('es-MX')}`;
}

/**
 * Por qué este reloj no está en verde, dicho de forma accionable: hay que saber si es red, equipo o trabajo de RH.
 * Un «no responde» genérico no le sirve a nadie.
 */
export function motivoReloj(r: HrRelojEstadoDto): string {
  if (r.semaforo === 'pendiente') {
    return r.nota
      ? `en pausa — ${r.nota}. Sus checadas se guardan y se aplican al quitar la pausa`
      : 'en pausa — sus checadas se guardan y se aplican al quitar la pausa';
  }
  if (r.ultimoError) return r.ultimoError;
  if (r.semaforo === 'mudo') return 'nadie ha reportado este reloj: lector apagado, equipo apagado, o sin red';
  if (r.semaforo === 'atrasado') return 'sigue llegando dato, pero más lento de lo normal';
  return '';
}

/** El chip del encabezado de Asistencia: dice si lo que se ve es de hoy. */
export function chipEnVivo(peor: HrSemaforoReloj | 'vacio'): { texto: string; tono: 'ok' | 'warn' | 'bad' | 'mute'; titulo: string } {
  if (peor === 'mudo') return { texto: 'Sin señal', tono: 'bad', titulo: 'Hay relojes sin señal: lo que se ve no es de hoy.' };
  if (peor === 'atrasado') return { texto: 'Con retraso', tono: 'warn', titulo: 'El dato sigue llegando, pero con retraso.' };
  if (peor === 'vacio') return { texto: 'Sin reloj', tono: 'mute', titulo: 'Este sitio no tiene reloj dado de alta.' };
  return { texto: 'En vivo', tono: 'ok', titulo: 'Los relojes están reportando.' };
}
