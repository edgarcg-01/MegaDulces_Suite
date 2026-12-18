/**
 * `[NE.4.4]` Lo que la pantalla «Sueldo pactado» dice con palabras y cómo lee lo que se teclea.
 * Funciones puras: el dinero viaja en centavos como texto (`…Minor`) y aquí se convierte.
 */
import type { HrImportesSueldoDto, HrSueldosDto } from '@megadulces/contracts';

const MXN = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

/** Centavos (texto) a pesos con signo: «$2,500.00». Lo que no es un número se declara, no se pinta como cero. */
export function pesos(minor: string | null | undefined): string {
  if (minor === null || minor === undefined || !/^-?\d+$/.test(String(minor))) return 'sin dato';
  const c = BigInt(String(minor));
  const neg = c < 0n;
  const a = neg ? -c : c;
  const entero = a / 100n;
  const cent = (a % 100n).toString().padStart(2, '0');
  const txt = MXN.format(Number(entero)).replace(/\.00$/, '') + '.' + cent;
  return neg ? '-' + txt : txt;
}

/**
 * Lo que se teclea en pesos («2,500», «$2500.5», «2 500.50») a centavos en texto. Liberal con la
 * FORMA (comas, signo de pesos, espacios); estricto con el SIGNIFICADO: más de dos decimales o algo
 * que no es un número devuelve `null` y la pantalla lo dice, nunca redondea.
 */
export function aCentavos(texto: string | null | undefined): string | null {
  const t = String(texto ?? '').replace(/[\s$,]/g, '');
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(t)) return null;
  const [e, d = ''] = t.split('.');
  return (BigInt(e) * 100n + BigInt((d + '00').slice(0, 2))).toString();
}

/** Centavos (texto) a lo que se pone en el campo para editar: «2500.50». */
export function aCampo(minor: string | null | undefined): string {
  if (!minor || !/^\d+$/.test(minor)) return '';
  const c = BigInt(minor);
  const cent = (c % 100n).toString().padStart(2, '0');
  return `${c / 100n}.${cent}`;
}

/** La frase de arriba: cuántos tienen sueldo y cuántos esperan su persona. */
export function lecturaDeSueldos(d: HrSueldosDto | null | undefined): string {
  if (!d) return '';
  const { conSueldo, sinPersona } = d.resumen;
  if (conSueldo === 0 && sinPersona === 0) return 'Todavía no hay sueldos en la Suite: esperan la carga única del Access.';
  const a = `${conSueldo} ${conSueldo === 1 ? 'persona tiene' : 'personas tienen'} sueldo vigente`;
  if (sinPersona === 0) return `${a}.`;
  return `${a}; ${sinPersona} ${sinPersona === 1 ? 'sueldo del Access espera' : 'sueldos del Access esperan'} su persona en la Suite.`;
}

/** Los importes que pide el formulario, en el orden en que se muestran. */
export const CAMPOS_DE_SUELDO: ReadonlyArray<{ campo: keyof HrImportesSueldoDto; rotulo: string }> = [
  { campo: 'weeklyPayMinor', rotulo: 'Pactado a la semana' },
  { campo: 'bankMinor', rotulo: 'Por banco' },
  { campo: 'baseMinor', rotulo: 'Sueldo base' },
  { campo: 'pantryMinor', rotulo: 'Despensa' },
  { campo: 'punctualityMinor', rotulo: 'Bono de puntualidad' },
  { campo: 'attendanceMinor', rotulo: 'Bono de asistencia' },
];

/**
 * `[NE.4.4]` R4c — Lo que sale en efectivo: pactado − banco (D4, «como hoy»). `null` si el banco pasa
 * de lo pactado, que la base también rechaza.
 */
export function efectivoDe(i: Pick<HrImportesSueldoDto, 'weeklyPayMinor' | 'bankMinor'>): string | null {
  const e = BigInt(i.weeklyPayMinor) - BigInt(i.bankMinor ?? '0');
  return e < 0n ? null : e.toString();
}

/** Lee los campos tecleados. Devuelve los importes o el rótulo del primero que no se entiende. */
export function leerFormulario(campos: Record<keyof HrImportesSueldoDto, string>): { ok: true; importes: HrImportesSueldoDto } | { ok: false; rotulo: string } {
  const out: Partial<HrImportesSueldoDto> = {};
  for (const { campo, rotulo } of CAMPOS_DE_SUELDO) {
    const vacio = String(campos[campo] ?? '').trim() === '';
    const c = vacio && campo !== 'weeklyPayMinor' ? '0' : aCentavos(campos[campo]);
    if (c === null || (campo === 'weeklyPayMinor' && c === '0')) return { ok: false, rotulo };
    out[campo] = c;
  }
  if (efectivoDe(out as HrImportesSueldoDto) === null) return { ok: false, rotulo: 'Por banco' };
  return { ok: true, importes: out as HrImportesSueldoDto };
}
