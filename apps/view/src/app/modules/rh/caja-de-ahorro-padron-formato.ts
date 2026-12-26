import type { PadronDelFondoHttp, PersonaDeNominaHttp, PorInscribirHttp, SocioHttp, VentanaDelReciboHttp } from '@megadulces/contracts';
import { pesos } from './caja-de-ahorro-formato';

/**
 * `[CAH.1.0a-d]` — Las decisiones de la pantalla del **padrón**, fuera del componente.
 *
 * Acá vive lo que se puede equivocar sin que se note mirando: a quién se le muestra qué, qué
 * se propone en el alta, qué falta para poder guardar y cómo se dice un estado. Separado porque un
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
  const n = p?.porInscribir?.length ?? 0;
  if (n <= 0) return null;
  // ⛔ El número siempre dice de qué periodo es (ley 12). Hasta el 2026-12-14 contaba toda la
  // historia del recibo, con gente que ya no trabaja aquí.
  const cuando = p?.ventana ? ` ${periodoEnPalabras(p.ventana)},` : '';
  return n === 1
    ? `A 1 persona se le descontó caja de ahorro${cuando} y no está inscrita. Inscríbela antes de registrar la semana.`
    : `A ${n} personas se les descontó caja de ahorro${cuando} y no están inscritas. Inscríbelas antes de registrar la semana.`;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «2026-11-14» → «14 de noviembre» (o «14 de noviembre de 2026»). Se lee el texto, no un Date: sin zona que lo corra un día. */
function diaEnPalabras(iso: string, conAnio: boolean): string {
  const [a, m, d] = iso.split('-').map(Number);
  return `${d} de ${MESES[m - 1]}${conAnio ? ` de ${a}` : ''}`;
}

/**
 * El periodo de la ventana como lo dice una persona: «entre el 14 de noviembre y el 11 de
 * diciembre». Si cruza de año, las dos puntas llevan su año; si no, ninguna.
 */
export function periodoEnPalabras(v: VentanaDelReciboHttp): string {
  const otroAnio = v.desde.slice(0, 4) !== v.hasta.slice(0, 4);
  return `entre el ${diaEnPalabras(v.desde, otroAnio)} y el ${diaEnPalabras(v.hasta, otroAnio)}`;
}

/** «2026-12-11» → «11 dic»: la semana de la fila, corta, para una columna. */
export function semanaCorta(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MESES[m - 1].slice(0, 3)}`;
}

/**
 * Centavos → pesos listos para el campo del alta: «20000» → «200.00». Vacío si no hay importe.
 * Es la vuelta exacta de `centavosDePesos`: lo que se propone se guarda tal cual.
 */
export function pesosParaTeclear(minor: string | null): string {
  if (!minor || !/^\d+$/.test(minor)) return '';
  const c = BigInt(minor);
  return `${c / 100n}.${String(c % 100n).padStart(2, '0')}`;
}

/** Lo que RH tecleó en su última alta de la sesión y se le repite en la siguiente. */
export interface LoUltimoTecleado {
  readonly desde: string;
  readonly autoridad: string;
}

/**
 * ⭐ El alta que se propone desde la lista «por inscribir»: la persona y su cuota ya los sabe el
 * sistema (la clave y lo que el recibo le viene descontando), así que no se vuelven a pedir.
 * La fecha y la autoridad se repiten de la última alta de la sesión, porque RH inscribe a varias
 * con el mismo acuerdo; en la primera van vacías. ⛔ El sistema NO inventa la fecha desde la que
 * es socia: la decide RH con el fondo, y el primer descuento del recibo no la prueba.
 */
export function altaDesdeLaLista(fila: PorInscribirHttp, ultimo: LoUltimoTecleado): AltaDeSocio {
  return {
    empleado: fila.employeeCode,
    desde: ultimo.desde,
    cuota: pesosParaTeclear(fila.ultimoDescuentoMinor),
    autoridad: ultimo.autoridad,
  };
}

/**
 * `[CAH.1.0e]` ⭐⭐ De quién se escoge al inscribir: **la nómina vigente que no es socia** (Edgar,
 * 2026-12-23: «se parte de la lista de nómina para poder inscribirse»; las inscripciones las
 * recaba Servicios al Personal). Antes había que teclear la clave a ciegas.
 *
 * Por nombre y sin repetir a nadie. Si la API todavía no manda la lista (anterior a `[CAH.1.0e]`),
 * se ofrece al menos a quien ya trae descuento, para que el alta no quede sin a quién escoger.
 */
export function personasParaInscribir(p: PadronDelFondoHttp | null): PersonaDeNominaHttp[] {
  const base: readonly PersonaDeNominaHttp[] = p?.nominaSinInscribir
    ?? (p?.porInscribir ?? []).map((f) => ({ employeeCode: f.employeeCode, nombre: f.nombre }));
  const vistas = new Set<string>();
  return base
    .filter((x) => (vistas.has(x.employeeCode) ? false : (vistas.add(x.employeeCode), true)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es-MX') || a.employeeCode.localeCompare(b.employeeCode));
}

/**
 * La cuota que se propone al escoger a alguien: su último descuento si ya ahorra (los 95 que
 * Edgar pidió proponer, 2026-12-23); vacío si es nueva, porque esa cuota la dice su inscripción.
 */
export function cuotaPropuestaPara(empleado: string, p: PadronDelFondoHttp | null): string {
  const fila = (p?.porInscribir ?? []).find((f) => f.employeeCode === empleado);
  return fila ? pesosParaTeclear(fila.ultimoDescuentoMinor) : '';
}

/**
 * `[CAH.1.0e]` La cuota al cambiar de persona en el alta. ⛔ Lo que PROPUSO el sistema para la persona
 * anterior no es de la nueva: se reemplaza por la propuesta de la nueva (o se vacía si no tiene). Lo
 * que la persona TECLEÓ —distinto de lo propuesto— no se pisa. Lo cazó la auditoría del 2026-12-23:
 * escoger a A (200.00) y cambiar a B dejaba 200.00 como cuota de B.
 */
export function cuotaAlCambiarDePersona(actual: string, propuestaAnterior: string, propuestaNueva: string): string {
  const tecleado = actual.trim();
  return !tecleado || tecleado === propuestaAnterior.trim() ? propuestaNueva : actual;
}

/**
 * A dónde va el foco al abrir el alta: al primer campo que falta, en el orden del formulario; si
 * no falta ninguno, al botón «Inscribir», para que baste Enter. Son los `id` de la plantilla.
 */
export function primerCampoVacio(a: AltaDeSocio): string {
  if (!a.empleado.trim()) return 'pd-emp';
  if (!a.desde.trim()) return 'pd-desde';
  if (centavosDePesos(a.cuota) === null) return 'pd-cuo';
  if (!a.autoridad.trim()) return 'pd-aut';
  return 'pd-inscribir';
}

/** La lista «por inscribir», filtrada por la misma búsqueda que los socios: nombre por parte, clave exacta. */
export function porInscribirVisibles(p: PadronDelFondoHttp | null, busqueda: string): PorInscribirHttp[] {
  const q = busqueda.trim().toLocaleLowerCase('es-MX');
  const lista = p?.porInscribir ?? [];
  return lista.filter((f) => !q
    || f.nombre.toLocaleLowerCase('es-MX').includes(q)
    || f.employeeCode.toLocaleLowerCase('es-MX') === q);
}

/**
 * ⭐ El número de socio NO se propone ni se teclea: lo asigna el servidor al inscribir (Edgar,
 * 2026-12-15). En el libro sólo servía para decir «es socio», y eso ya lo dice el padrón.
 */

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
  // ⭐ El NOMBRE se busca por parte; la clave de la persona y el número de socio, EXACTOS.
  // Son identificadores: buscar «1» por parte devuelve a quien tiene la clave E12, que no es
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
