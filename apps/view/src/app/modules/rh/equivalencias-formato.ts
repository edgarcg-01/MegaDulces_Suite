/**
 * `[NE.4.2]` Cómo se dice en pantalla el mapa de claves de NomiPAQ (qué clave le toca a cada tipo de
 * incidencia de la Suite). Puro: lo usa el panel «Equivalencias con NomiPAQ» de la prenómina.
 */
import type { HrClavePrenominaDto, HrMapaPrenominaDto, HrReglaDelMapaDto } from '@megadulces/contracts';
import { fechaEnPalabras } from './cheques-nomina-formato';

/** El valor del selector para «no va a NomiPAQ»: `p-select` no distingue bien un `null` de «sin elegir». */
export const NO_SE_MANDA = '__no_se_manda__';

/** «FINJ · Falta injustificada», «FINJ» si NomiPAQ no la nombra, o «No va a NomiPAQ». */
export function claveEnPalabras(clave: string | null, nombre: string | null): string {
  if (clave === null) return 'No va a NomiPAQ';
  return nombre ? `${clave} · ${nombre}` : clave;
}

/** «Propuesta de la Suite» o «Confirmada por Ana el martes 15 de diciembre». */
export function estadoDeReglaEnPalabras(r: Pick<HrReglaDelMapaDto, 'estado' | 'confirmadoPor' | 'confirmadoEl'>): string {
  if (r.estado === 'propuesto') return 'Propuesta de la Suite';
  const quien = r.confirmadoPor ? ` por ${r.confirmadoPor}` : '';
  const cuando = r.confirmadoEl ? ` el ${fechaEnPalabras(r.confirmadoEl)}` : '';
  return `Confirmada${quien}${cuando}`;
}

/** Las opciones del selector: primero «No va a NomiPAQ», luego cada clave que se ha tecleado. */
export function opcionesDeClave(claves: HrMapaPrenominaDto['claves']): Array<{ label: string; value: string }> {
  return [
    { label: 'No va a NomiPAQ', value: NO_SE_MANDA },
    ...claves.map((c) => ({ label: claveEnPalabras(c.clave, c.nombre), value: c.clave })),
  ];
}

/** Del valor del selector a la clave que viaja: `null` = no se manda. */
export const claveDeOpcion = (v: string | null): string | null => (v === null || v === NO_SE_MANDA ? null : v);

/** La línea de arriba del panel. */
export function resumenDelMapa(m: Pick<HrMapaPrenominaDto, 'propuestos' | 'confirmados' | 'sinRegla'>): string {
  const total = m.propuestos + m.confirmados;
  const base = m.propuestos === 0
    ? `Las ${total} equivalencias están confirmadas por RH.`
    : `Faltan ${m.propuestos} por confirmar de ${total}.`;
  const sin = m.sinRegla.length;
  return sin ? `${base} ${sin === 1 ? 'Un tipo no tiene' : `${sin} tipos no tienen`} equivalente.` : base;
}

/** Lo que RH necesita para decidir: cómo le fue a esa clave en la semana a la vista. `null` si no aparece. */
export function evidenciaEnPalabras(clave: string | null, porClave: readonly HrClavePrenominaDto[]): string | null {
  if (clave === null) return null;
  const c = porClave.find((x) => x.clave === clave);
  if (!c) return 'En la semana: no aparece en ninguna de las dos.';
  const partes = [
    c.coincide ? `${c.coincide} coinciden` : null,
    c.soloNomipaq ? `${c.soloNomipaq} sólo en NomiPAQ` : null,
    c.soloSuite ? `${c.soloSuite} sólo en la Suite` : null,
  ].filter((p): p is string => p !== null);
  return `En la semana: ${partes.join(' · ') || 'sin días'}.`;
}

/**
 * Desde cuándo vale lo que se guarda, según el caso (lo decide `decidirRegla` en el servidor):
 * una propuesta corregida y un alta cuentan desde el principio; una firmada cambia de hoy en adelante.
 */
export function consecuenciaDelCambio(regla: Pick<HrReglaDelMapaDto, 'estado'> | null): string {
  if (regla?.estado === 'confirmado') return 'Vale desde hoy; las semanas pasadas no cambian.';
  return 'Cuenta también para las semanas pasadas.';
}

/** El rótulo de la nota: quién la escribió. */
export const autorDeLaNota = (r: Pick<HrReglaDelMapaDto, 'notaDeRh'>): string => (r.notaDeRh ? 'Motivo de RH:' : 'La Suite propuso:');

/**
 * El mapa con la regla que devolvió el servidor ya puesta: la lista no se vuelve a pedir ni se
 * borra mientras RH avanza (el servidor manda la regla vigente tal como quedó).
 */
export function conReglaDecidida(m: HrMapaPrenominaDto, regla: HrReglaDelMapaDto): HrMapaPrenominaDto {
  const reglas = m.reglas.some((r) => r.suiteKind === regla.suiteKind)
    ? m.reglas.map((r) => (r.suiteKind === regla.suiteKind ? regla : r))
    : [...m.reglas, regla];
  return {
    ...m,
    reglas,
    sinRegla: m.sinRegla.filter((s) => s.suiteKind !== regla.suiteKind),
    propuestos: reglas.filter((r) => r.estado === 'propuesto').length,
    confirmados: reglas.filter((r) => r.estado === 'confirmado').length,
  };
}
