/**
 * La caducidad tecleada (Padre Hidalgo, 2026-12-24: «que me deje escribir la fecha»). El empaque la dice de dos maneras:
 * mes y año (`08/27`, `08/2027`) o día, mes y año (`15/08/27`). Se guarda el mes, que es lo que imprime la etiqueta.
 *
 * Con 4 números basta casi siempre. No se adivina: `1008` puede ser octubre de 2008 o el principio de `10/08/27`, así que
 * se espera a que termine; y lo que no es una fecha posible se dice, no se acomoda.
 */
export type FechaLeida =
  | { ok: true; mes: string }
  /** `sigue`: todavía puede ser una fecha si la persona termina de escribir. */
  | { ok: false; sigue: boolean; motivo: string };

const EJEMPLO = 'Escribe mes y año, por ejemplo 08/27.';
/** Un dulce no caduca a más de 10 años: eso es un número mal tecleado. */
const MAX_ANIOS = 10;

/** «8/» ya es «08», aunque todavía no siga nada: así se lee igual tecla por tecla que pegado de un golpe. */
const digitos = (t: string): string =>
  String(t ?? '').trim().replace(/(^|\D)(\d)(?=\D)/g, (_todo, antes: string, n: string) => `${antes}0${n}`).replace(/\D/g, '').slice(0, 8);

const esMes = (n: string): boolean => Number(n) >= 1 && Number(n) <= 12;
const esDia = (n: string): boolean => Number(n) >= 1 && Number(n) <= 31;

/** `hoy`: `AAAA-MM-DD` en la Ciudad de México. */
export function leerFecha(texto: string, hoy: string): FechaLeida {
  const d = digitos(texto);
  const [p1, p2, p3] = [d.slice(0, 2), d.slice(2, 4), d.slice(4)];
  let mes: string | null = null;
  let anio: string | null = null;
  if (d.length === 4 && esMes(p1)) {
    // 01–12 puede ser el mes de una fecha con día; 20, el principio de 2027.
    if (esMes(p2) || p2 === '20') return { ok: false, sigue: true, motivo: EJEMPLO };
    [mes, anio] = [p1, `20${p2}`];
  } else if (d.length === 6 && esMes(p1) && p2 === '20') {
    [mes, anio] = [p1, `20${p3}`];
  } else if (d.length === 6 && esDia(p1) && esMes(p2)) {
    if (p3 === '20') return { ok: false, sigue: true, motivo: EJEMPLO };
    [mes, anio] = [p2, `20${p3}`];
  } else if (d.length === 8 && esDia(p1) && esMes(p2) && p3.startsWith('20')) {
    [mes, anio] = [p2, p3];
  }
  if (!mes || !anio) {
    const puede = d.length < 4 || (d.length < 8 && esDia(p1) && (esMes(p2) || (esMes(p1) && p2 === '20')));
    return { ok: false, sigue: puede && d.length !== 0, motivo: EJEMPLO };
  }
  const leido = `${anio}-${mes}`;
  if (leido < hoy.slice(0, 7)) return { ok: false, sigue: false, motivo: `${mes}/${anio} ya pasó: revisa la fecha.` };
  if (Number(anio) > Number(hoy.slice(0, 4)) + MAX_ANIOS) return { ok: false, sigue: false, motivo: `${mes}/${anio} queda muy lejos: revisa el año.` };
  return { ok: true, mes: leido };
}

/** Lo que se ve mientras se teclea: las diagonales se ponen solas, y la que teclea la persona se queda. */
export function conDiagonales(texto: string): string {
  const d = digitos(texto);
  const cola = /\d\D+$/.test(String(texto ?? '')) && (d.length === 2 || d.length === 4) ? '/' : '';
  if (d.length <= 2) return d + cola;
  const mesYAnio = esMes(d.slice(0, 2)) && (d.length <= 4 || d.slice(2, 4) === '20');
  return (mesYAnio ? `${d.slice(0, 2)}/${d.slice(2)}` : [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/')) + cola;
}

/** `2027-08` → `08/27`, como se teclea. */
export function mesTecleado(mes: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})$/.exec(String(mes ?? ''));
  return m ? `${m[2]}/${m[1].slice(-2)}` : '';
}
