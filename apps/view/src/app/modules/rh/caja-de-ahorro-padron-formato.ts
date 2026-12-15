import type { PadronDelFondoHttp, SocioHttp } from '@megadulces/contracts';
import { pesos } from './caja-de-ahorro-formato';

/**
 * `[CAH.1.0a-d]` — Las decisiones de la pantalla del **padrón**, fuera del componente.
 *
 * Acá vive lo que se puede equivocar sin que se note mirando: a quién se le muestra qué, qué
 * número se propone, qué falta para poder guardar y cómo se dice un estado. Separado porque un
 * componente de Angular no se puede ejercer sin montarlo, y esto sí: cada función de abajo tiene
 * su caso en `caja-de-ahorro-padron-formato.spec.ts`.
 *
 * ⛔ Nada de esto consulta al servidor. El servidor manda: si acepta o rechaza, lo dice él. Lo de
 * acá es para no mandarle lo que ya se sabe que va a rechazar (ley 13: la fricción antes del
 * error), y para no pedir lo que el sistema ya sabe (hoja corta, regla 7).
 */

/** Lo que la persona teclea para inscribir a alguien. Todo en texto: es lo que da un formulario. */
export interface AltaDeSocio {
  readonly empleado: string;
  readonly memberNo: number | null;
  readonly desde: string;
  /** Pesos, tal como se teclean: «500», «500.50». Se convierte a centavos al enviar. */
  readonly cuota: string;
  readonly autoridad: string;
}

/**
 * ⭐⭐ El aviso que abre la pantalla. No es decoración: cada persona a la que el recibo le
 * descuenta sin estar inscrita recibe, al registrar la semana, una cuenta **inmutable** del libro
 * que nadie autorizó. Es lo único de esta pantalla que es trabajo urgente.
 *
 * Devuelve `null` cuando no hay ninguna: un aviso que siempre está no se lee.
 */
export function avisoDeNoSocios(p: PadronDelFondoHttp | null): string | null {
  const n = p?.descuentanSinSerSocios ?? 0;
  if (n <= 0) return null;
  return n === 1
    ? 'A 1 persona se le descuenta caja de ahorro y no está inscrita. Inscríbela antes de registrar la semana.'
    : `A ${n} personas se les descuenta caja de ahorro y no están inscritas. Inscríbelas antes de registrar la semana.`;
}

/**
 * El número de socio que se propone para el alta: el más alto que exista, más uno.
 *
 * ⛔ Mira **todos** los socios, incluidos los dados de baja: el número no se reutiliza nunca
 * (el índice único de la base no filtra por baja). Si se propusiera reusando el de alguien que
 * salió, el alta fallaría siempre y nadie entendería por qué.
 */
export function siguienteNumeroDeSocio(socios: readonly SocioHttp[]): number {
  let mayor = 0;
  for (const s of socios) if (s.memberNo > mayor) mayor = s.memberNo;
  return mayor + 1;
}

/** Quien ya salió del fondo no admite cambio de cuota ni de estado: su membresía está cerrada. */
export function sigueSiendoSocio(s: SocioHttp): boolean {
  return !s.leftOn;
}

/**
 * Qué socios se ven, en este orden: primero quien pide atención (suspendido), después el resto
 * por nombre. Las bajas **no se ven** salvo que se pidan: son historia, no trabajo.
 *
 * `busqueda` entiende el nombre, la clave de la persona y el número de socio.
 */
export function sociosVisibles(
  socios: readonly SocioHttp[], verBajas: boolean, busqueda: string,
): SocioHttp[] {
  const q = busqueda.trim().toLocaleLowerCase('es-MX');
  // � El NOMBRE se busca por parte; la clave de la persona y el n�mero de socio, EXACTOS.
  // Son identificadores: buscar �1� por parte devuelve a quien tiene la clave E12, que no es
  // ninguna de las dos cosas que se buscaban. Medido con su caso en el spec.
  const calza = (s: SocioHttp) => !q
    || s.nombre.toLocaleLowerCase('es-MX').includes(q)
    || s.employeeCode.toLocaleLowerCase('es-MX') === q
    || String(s.memberNo) === q;
  const peso = (s: SocioHttp) => (s.leftOn ? 2 : s.estado === 'suspendido' ? 0 : 1);
  return socios
    .filter((s) => (verBajas || sigueSiendoSocio(s)) && calza(s))
    .slice()
    .sort((a, b) => peso(a) - peso(b) || a.nombre.localeCompare(b.nombre, 'es-MX'));
}

/**
 * Qué le falta al alta para poder guardarse, en palabras de quien la captura.
 *
 * Devuelve `null` cuando no le falta nada. ⛔ El orden importa: se nombra **lo primero** que
 * falta, no una lista; una lista de cinco reclamos no se lee.
 */
export function queLeFaltaAlAlta(a: AltaDeSocio): string | null {
  if (!a.empleado.trim()) return 'Elige a la persona.';
  if (!a.memberNo || a.memberNo <= 0) return 'Escribe el número de socio.';
  if (!a.desde.trim()) return 'Escribe desde qué día es socia.';
  if (centavosDePesos(a.cuota) === null) return 'Escribe la cuota semanal.';
  if (!a.autoridad.trim()) return 'Escribe quién lo autorizó.';
  return null;
}

/**
 * Pesos tecleados → centavos, como texto. `null` cuando lo tecleado no es un importe que sirva.
 *
 * ⭐ Liberal al recibir (Postel): acepta «1,250.00», «$500» y espacios, porque es lo que sale de
 * copiar una celda. Estricto al emitir: lo que viaja son centavos enteros, sin signo ni adornos.
 * ⛔ Cero no vale: una cuota de cero no es una cuota, es no tener cuota.
 */
export function centavosDePesos(tecleado: string): string | null {
  const limpio = (tecleado ?? '').replace(/[$,\s]/g, '');
  if (!limpio || !/^\d+(\.\d{1,2})?$/.test(limpio)) return null;
  const [ent, dec = ''] = limpio.split('.');
  const centavos = BigInt(ent) * 100n + BigInt((dec + '00').slice(0, 2));
  return centavos > 0n ? String(centavos) : null;
}

/** La cuota de la fila, lista para mostrar. Dice su base: es una retención neta, sin impuestos. */
export function cuotaEnPalabras(s: SocioHttp): string {
  return s.cuotaMinor ? `${pesos(s.cuotaMinor)} por semana` : '—';
}

/**
 * Por qué una fila no deja cambiar nada, para decirlo en vez de mostrar un botón muerto.
 * `null` cuando sí se puede.
 */
export function porQueNoSePuedeCambiar(s: SocioHttp, tengoLaLlave: boolean): string | null {
  if (!tengoLaLlave) return 'No tienes permiso para cambiar el padrón.';
  if (s.leftOn) return 'Ya está dado de baja.';
  return null;
}
