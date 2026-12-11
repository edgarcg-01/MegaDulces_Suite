import { formatearDinero, type BandejaDeSemanasHttp, type SemanaEnLaBandejaHttp } from '@megadulces/contracts';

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
