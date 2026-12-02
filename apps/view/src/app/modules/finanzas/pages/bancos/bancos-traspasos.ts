import { EVIDENCIA_EN_PALABRAS, alcanzaParaEscribir, type TraspasoConEscrituraDto, type TraspasosKeplerDto } from '@megadulces/contracts';

import type { MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CB.97]` Bancos › Contra Kepler › **Traspasos**: la lógica de la vista, pura (se prueba sin Angular).
 * Diseño: FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md §3a.
 */

export type FiltroTraspasos = 'todos' | 'por_escribir' | 'escritos' | 'en_kepler';

/** Dónde está el traspaso, en palabras: la columna «Kepler» de la lista y el encabezado del panel. */
export function estadoEnPalabras(t: TraspasoConEscrituraDto): { texto: string; tono: 'ok' | 'warn' | 'bad' | 'muted' } {
  const e = t.escritura;
  if (e?.estado === 'escrito') return { texto: `Escrito por la Suite · ${e.folio}`, tono: 'ok' };
  if (e?.estado === 'ligado') return { texto: `Ya estaba en Kepler · ${e.folio}`, tono: 'ok' };
  if (t.estado === 'en_kepler') return { texto: `En Kepler · ${t.kepler?.folio ?? ''}`.trim(), tono: 'ok' };
  if (e?.estado === 'rechazado') return { texto: `Kepler lo rechazó: ${e.nota ?? 'sin motivo'}`, tono: 'bad' };
  if (e?.estado === 'en_duda') return { texto: 'En duda: la siguiente pasada lo busca en Kepler', tono: 'warn' };
  if (e?.estado === 'escribiendo') return { texto: 'Escribiéndose', tono: 'muted' };
  if (e?.estado === 'confirmado') return { texto: 'Confirmado: lo escribe la siguiente pasada', tono: 'muted' };
  switch (t.estado) {
    case 'falta_en_kepler': return { texto: 'Falta en Kepler: lo escribe la Suite', tono: 'warn' };
    case 'por_confirmar': return { texto: 'Por confirmar', tono: 'warn' };
    case 'kepler_con_otra_cuenta': return { texto: `Kepler lo tiene con otra cuenta (${t.kepler_distinto?.folio ?? '—'})`, tono: 'bad' };
    case 'cuenta_sin_kepler': return { texto: 'Una cuenta no existe en Kepler', tono: 'bad' };
    default: return { texto: 'En Kepler', tono: 'ok' };
  }
}

/** La evidencia en una frase corta para la fila; el detalle va al panel. */
export function evidenciaCorta(t: TraspasoConEscrituraDto): string {
  if (!t.evidencias.length) return 'sólo coinciden importe y día';
  return t.evidencias.map((e) => EVIDENCIA_EN_PALABRAS[e]).join(' · ');
}

/** Lo que pide la decisión de una persona: confirmar, o corregir Kepler. */
export function paraDecidir(d: TraspasosKeplerDto): { porConfirmar: TraspasoConEscrituraDto[]; otraCuenta: TraspasoConEscrituraDto[] } {
  const ordenar = (xs: TraspasoConEscrituraDto[]) => [...xs].sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
  return {
    porConfirmar: ordenar(d.traspasos.filter((t) => t.estado === 'por_confirmar' && !t.escritura)),
    otraCuenta: ordenar(d.traspasos.filter((t) => t.estado === 'kepler_con_otra_cuenta')),
  };
}

const enKepler = (t: TraspasoConEscrituraDto) => t.estado === 'en_kepler' || t.escritura?.estado === 'escrito' || t.escritura?.estado === 'ligado';
const porEscribir = (t: TraspasoConEscrituraDto) => !enKepler(t)
  && (t.estado === 'falta_en_kepler' || t.escritura?.estado === 'confirmado' || t.escritura?.estado === 'rechazado' || t.escritura?.estado === 'en_duda');

/** La lista: filtro + búsqueda (cuenta, importe, folio, texto del banco; varias palabras = todas), lo más nuevo primero. */
export function filasDeTraspasos(d: TraspasosKeplerDto, filtro: FiltroTraspasos, busqueda: string): TraspasoConEscrituraDto[] {
  const tokens = String(busqueda ?? '').toLowerCase().replace(/[$,]/g, '').split(/\s+/).filter(Boolean);
  const texto = (t: TraspasoConEscrituraDto) => [
    t.origen.etiqueta, t.destino.etiqueta, t.importe.toFixed(2), String(Math.round(t.importe)), t.kepler?.folio, t.escritura?.folio,
    t.origen.concepto, t.destino.concepto, t.fecha,
  ].filter(Boolean).join(' ').toLowerCase();
  return d.traspasos
    .filter((t) => filtro === 'todos'
      || (filtro === 'en_kepler' && enKepler(t))
      || (filtro === 'escritos' && t.escritura?.estado === 'escrito')
      || (filtro === 'por_escribir' && porEscribir(t)))
    .filter((t) => !tokens.length || tokens.every((x) => texto(t).includes(x)))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0) || (a.clave < b.clave ? -1 : 1));
}

/** La respuesta (Q.1): cuántos de los del periodo ya están en Kepler, y cuánto falta. */
export function respuesta(d: TraspasosKeplerDto): { enKepler: number; total: number; faltan: number; importeFaltan: number } {
  const faltan = d.traspasos.filter((t) => !enKepler(t) && t.estado !== 'kepler_con_otra_cuenta');
  return {
    enKepler: d.traspasos.filter(enKepler).length,
    total: d.traspasos.length,
    faltan: faltan.length,
    importeFaltan: Math.round(faltan.reduce((s, t) => s + t.importe * 100, 0)) / 100,
  };
}

/** La franja de cifras: cada una filtra la lista (drill = el filtro). */
export function cifrasDeTraspasos(d: TraspasosKeplerDto): MetricStripItem[] {
  const escritos = d.traspasos.filter((t) => t.escritura?.estado === 'escrito').length;
  const pe = d.traspasos.filter(porEscribir).length;
  return [
    { label: 'Escritos por la Suite', value: escritos, format: 'number', sub: 'con su PDF de soporte', drill: 'escritos', drillLabel: 'Ver los traspasos que escribió la Suite' },
    { label: 'Por escribir', value: pe, format: 'number', tone: pe && !d.configuracion.encendida ? 'warn' : 'default',
      sub: d.configuracion.encendida ? 'en la siguiente pasada' : 'la escritura está apagada', drill: 'por_escribir', drillLabel: 'Ver los traspasos por escribir' },
    { label: 'Ya en Kepler', value: d.traspasos.filter(enKepler).length, format: 'number', tone: 'muted', sub: 'con su folio', drill: 'en_kepler', drillLabel: 'Ver los que ya están en Kepler' },
    { label: 'Piernas sin pareja', value: d.resumen.sueltas, format: 'number', tone: 'muted', sub: 'con su motivo', drill: 'sueltas', drillLabel: 'Ver las piernas sin pareja' },
  ];
}

/** La línea que dice si la Suite está escribiendo: lo que el servidor sabe, sin suponer. */
export function lineaDeEscritura(d: TraspasosKeplerDto): string {
  if (d.configuracion.encendida) return 'La Suite los escribe sola en Kepler con cada carga del banco, cada uno con su PDF de soporte.';
  return `La escritura en Kepler todavía está apagada (la enciende Sistemas): ${d.configuracion.motivos.join(' · ')}. Mientras, aquí se ve qué falta.`;
}

/** ¿Se puede confirmar? Sólo un «por confirmar» sin nada en la bitácora; nunca uno cuya evidencia ya alcanza. */
export function confirmable(t: TraspasoConEscrituraDto): boolean {
  return t.estado === 'por_confirmar' && !t.escritura && !alcanzaParaEscribir(t.evidencias);
}

/** Nombre del mes para «Meses que la Suite no ve». */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function mesEnPalabras(m: string): string {
  const [a, n] = m.split('-').map(Number);
  return `${MESES[(n || 1) - 1]} ${a}`;
}
