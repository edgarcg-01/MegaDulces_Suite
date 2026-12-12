import {
  formatearDinero,
  type BandejaDeSemanasHttp, type ReversoDeSemanaHttp, type SemanaEnLaBandejaHttp,
} from '@megadulces/contracts';

/**
 * `[CAH.1.2]` — Cómo se dicen en pantalla la semana, el dinero y lo que falta.
 *
 * Funciones puras, aparte del componente, porque son lo único de esta pantalla que puede estar
 * mal sin que se vea: una semana mal nombrada se lee como correcta.
 */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** El día del mes y el mes de una fecha `AAAA-MM-DD`, sin pasar por la zona horaria del equipo. */
function partes(fecha: string): { d: number; m: number; a: number } {
  const [a, m, d] = fecha.split('-').map(Number);
  return { d, m: m - 1, a };
}

/**
 * La semana en palabras: «Del 17 al 23 de octubre».
 *
 * Corre de sábado a viernes, que es como la paga la nómina. Si cruza de mes o de año, los dos
 * extremos dicen el suyo («Del 26 de diciembre al 1 de enero»), porque si no la frase miente.
 */
export function semanaEnPalabras(sabado: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sabado)) return sabado;
  const ini = partes(sabado);
  const t = Date.UTC(ini.a, ini.m, ini.d) + 6 * 86400000;
  const f = new Date(t);
  const fin = { d: f.getUTCDate(), m: f.getUTCMonth(), a: f.getUTCFullYear() };
  if (ini.m === fin.m && ini.a === fin.a) return `Del ${ini.d} al ${fin.d} de ${MESES[fin.m]}`;
  if (ini.a === fin.a) return `Del ${ini.d} de ${MESES[ini.m]} al ${fin.d} de ${MESES[fin.m]}`;
  return `Del ${ini.d} de ${MESES[ini.m]} de ${ini.a} al ${fin.d} de ${MESES[fin.m]} de ${fin.a}`;
}

/** Centavos en texto → pesos con su signo de moneda. Un valor ilegible se dice, no se pinta en cero. */
export function pesos(centavos: string | null | undefined): string {
  if (centavos === null || centavos === undefined || centavos === '') return '—';
  try { return formatearDinero(BigInt(centavos)); } catch { return '—'; }
}

/** Una semana cuenta como pendiente si todavía le falta entrar algo y no está detenida. */
export function estaPendiente(s: SemanaEnLaBandejaHttp): boolean {
  return s.estado === 'lista' || s.estado === 'parcial';
}

/**
 * ⛔⛔ El aviso que impide leer un cero donde no hubo medición.
 *
 * Si el recibo dejó de llegar, las semanas posteriores **no existen** en la bandeja — y una
 * bandeja corta se lee como «ya no falta nada». Devuelve `null` cuando el dato está al día.
 *
 * El umbral es de **dos semanas**: la nómina de una semana tarda en cerrarse, así que una semana
 * de retraso es normal y avisar de ella sería ruido.
 */
export function avisoDeDatoViejo(b: BandejaDeSemanasHttp | null, hoy: Date = new Date()): string | null {
  if (!b || !b.ultimaSemanaConDato) return null;
  const u = partes(b.ultimaSemanaConDato);
  const dias = Math.floor((Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - Date.UTC(u.a, u.m, u.d)) / 86400000);
  if (dias < 21) return null;
  const semanas = Math.floor((dias - 7) / 7);
  return `El último recibo es de la semana ${semanaEnPalabras(b.ultimaSemanaConDato).toLowerCase()}. ` +
    `Faltan alrededor de ${semanas} semanas por llegar: avisa a quien carga la nómina.`;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// `[CAH.1.3]` — quién puede hacer qué con el reverso.
//
// ⛔⛔ **La base exige dos PERSONAS distintas, no dos permisos** (`cashbook_autoriza_quien_
// `registra`). Un botón de firmar que aparece para quien pidió la reversa falla **siempre** para
// esa persona: no es un botón, es un callejón. Por eso la comparación vive acá, en una función
// pura que se puede probar, y no adentro de la plantilla.
//
// ⭐ El servidor sigue siendo el guardia: esto sólo evita ofrecer lo que ya se sabe que no se
// puede. Cuando acá no alcanza para saberlo, se deja intentar y manda el servidor.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Dos nombres de usuario son el mismo si sólo difieren en espacios o mayúsculas. */
function mismoUsuario(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.trim().toLocaleLowerCase('es-MX') === b.trim().toLocaleLowerCase('es-MX');
}

/** Hay algo que pedir: asientos vivos sin solicitud. Sin la llave no se ofrece. */
export function puedePedirse(r: ReversoDeSemanaHttp | null, tengoLaLlave: boolean): boolean {
  return !!r && tengoLaLlave && r.porPedir > 0;
}

/**
 * Hay algo que firmar y no lo pedí yo.
 *
 * ⭐ Con `pedidaPor` en nulo **se deja intentar**: no se sabe quién pidió, y esconder el botón
 * por las dudas dejaría la semana sin forma de deshacerse. El rechazo de la base se lee.
 */
export function puedeFirmarse(
  r: ReversoDeSemanaHttp | null, tengoLaLlave: boolean, yo: string | null | undefined,
): boolean {
  if (!r || !tengoLaLlave || r.porAutorizar < 1) return false;
  return !mismoUsuario(r.pedidaPor, yo);
}

/**
 * Por qué no aparece el botón de firmar, cuando la razón le importa a quien mira.
 *
 * Devuelve `null` cuando no hay nada que explicar: o se puede firmar, o la persona ni siquiera
 * tiene la llave y entonces el acto no es suyo y no se le menciona.
 */
export function porQueNoFirmo(
  r: ReversoDeSemanaHttp | null, tengoLaLlave: boolean, yo: string | null | undefined,
): string | null {
  if (!r || !tengoLaLlave || r.porAutorizar < 1) return null;
  if (mismoUsuario(r.pedidaPor, yo)) return 'Tú la pediste: la tiene que firmar otra persona.';
  return null;
}

/**
 * Qué dice la pantalla del reverso, en una frase, para cada estado.
 *
 * ⛔ `mixta` no se promedia ni se esconde: alguien revirtió un movimiento suelto en el libro, y
 * decir «registrada» o «deshecha» sería falso en los dos sentidos.
 */
export function reversoEnUnaFrase(r: ReversoDeSemanaHttp | null): string {
  if (!r) return '';
  const mov = (n: number) => `${n} ${n === 1 ? 'movimiento' : 'movimientos'}`;
  switch (r.estado) {
    case 'sin_asentar':
      return 'Esta semana todavía no está en el libro, así que no hay nada que deshacer.';
    case 'revertida':
      return `Ya se deshizo entera: ${mov(r.yaRevertidos)} por ${pesos(r.centavosRevertidos)} volvieron atrás.`;
    case 'reversa_pedida':
      return `${mov(r.porAutorizar)} por ${pesos(r.centavosPorRevertir)} esperan una segunda firma para volver atrás.`;
    case 'mixta':
      return `Esta semana está a medias: ${mov(r.yaRevertidos)} ya se deshicieron y ${mov(r.porPedir + r.porAutorizar)} siguen en el libro.`;
    default:
      return `${mov(r.porPedir)} por ${pesos(r.centavosPorRevertir)} están en el libro y se pueden deshacer.`;
  }
}
