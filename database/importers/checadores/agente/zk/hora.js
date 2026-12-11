// database/importers/checadores/agente/zk/hora.js
//
// `[RH.26.3]` LA HORA DEL RELOJ: leerla, decidir si se corrige y ponerla.
//
// Caso que lo pidió: el reloj de Zamora Catedral perdió la fecha DOS veces de noche (23→24 y 26→27 de noviembre) y
// siguió así: medido en prod el 2026-12-09, 48 h atrás todos los días del 1 al 9 de diciembre. El lector ya leía su
// hora (`leerHoraReloj`) y lo único que hacía con ella era escribir en su log «se corrige en el equipo». Nadie lo leía,
// y cada checada se guardaba con la fecha de dos días antes.
//
// Ahora el vigía de cada reloj (`reloj.js` → `revisarHora`) la revisa cada 10 min y, si va más de `UMBRAL_SEG`
// corrida, le pone la hora del servidor y la RELEE: lo que se registra es lo que el equipo dice después, no lo que se
// le mandó. Lo que no corrige: las checadas que ya se guardaron con la fecha corrida.

const { COMMANDS } = require('node-zklib/constants');

/** Arriba de esto se corrige. Igual que el aviso que ya existía en la lectura completa (`reloj.js`). */
const UMBRAL_SEG = 120;

/**
 * Si el SERVIDOR dice una fecha anterior a ésta, su hora no es confiable y no se toca ningún reloj: corregir con
 * una hora mala descompondría a los doce relojes a la vez. Es la fecha de este cambio; el servidor nunca debería
 * volver atrás de ella.
 */
const PISO_SERVIDOR_MS = new Date(2026, 11, 1).getTime();

/** CMD_ACK_OK del protocolo ZK: el equipo aceptó la orden. */
const ACK_OK = 2000;

/**
 * La fecha codificada del protocolo ZK (4 bytes, sin zona: es la hora LOCAL del equipo). El contenedor corre con
 * `TZ=America/Mexico_City` (`ops/relojes/Dockerfile`), así que los componentes locales de `Date` son los de la tienda.
 */
function decodificarHoraZk(n) {
  let t = n;
  const seg = t % 60; t = (t - seg) / 60;
  const min = t % 60; t = (t - min) / 60;
  const hor = t % 24; t = (t - hor) / 24;
  const dia = (t % 31) + 1; t = (t - (dia - 1)) / 31;
  const mes = t % 12; t = (t - mes) / 12;
  return new Date(t + 2000, mes, dia, hor, min, seg);
}

/** Lo inverso de `decodificarHoraZk`. */
function codificarHoraZk(fecha) {
  const anio = fecha.getFullYear();
  if (!Number.isFinite(anio) || anio < 2000 || anio > 2099) throw new Error(`fecha fuera de lo que el reloj guarda: ${fecha}`);
  const dias = ((anio - 2000) * 12 + fecha.getMonth()) * 31 + (fecha.getDate() - 1);
  return dias * 86400 + (fecha.getHours() * 60 + fecha.getMinutes()) * 60 + fecha.getSeconds();
}

/** «2 días atrasado», «6 min adelantado». Para el log: la persona que lo lea no convierte segundos. */
function describirDesfase(seg) {
  const a = Math.abs(seg);
  const sentido = seg < 0 ? 'atrasado' : 'adelantado';
  if (a >= 86400) { const d = Math.round(a / 3600 / 24 * 10) / 10; return `${d} ${d === 1 ? 'día' : 'días'} ${sentido}`; }
  if (a >= 3600) return `${Math.round(a / 360) / 10} h ${sentido}`;
  if (a >= 60) return `${Math.round(a / 60)} min ${sentido}`;
  return `${a} s ${sentido}`;
}

/**
 * La regla: ¿se le pone la hora a este reloj?
 *   sin_dato               no se pudo leer su hora: no se corrige a ciegas
 *   servidor_no_confiable  la hora del servidor es anterior al piso: no se toca nada
 *   nada                   va dentro del umbral
 *   corregir               va más corrido que el umbral (para atrás o para adelante, minutos o años)
 */
function decidirAjusteHora(horaReloj, ahora, umbralSeg = UMBRAL_SEG) {
  if (!(horaReloj instanceof Date) || !Number.isFinite(horaReloj.getTime())) return { accion: 'sin_dato', desfaseSeg: null };
  if (!(ahora instanceof Date) || !(ahora.getTime() >= PISO_SERVIDOR_MS)) return { accion: 'servidor_no_confiable', desfaseSeg: null };
  const desfaseSeg = Math.round((horaReloj.getTime() - ahora.getTime()) / 1000);
  return { accion: Math.abs(desfaseSeg) > umbralSeg ? 'corregir' : 'nada', desfaseSeg };
}

/**
 * Hora del RELOJ (no la del servidor). CMD_GET_TIME devuelve 4 bytes con la fecha codificada; los primeros 8 bytes
 * de la respuesta son la cabecera de comando (la librería ya quitó los 16 de TCP).
 *
 * Esto es el paso que nadie revisa y el que más daño hace: si el reloj está 6 minutos adelantado, la tolerancia de
 * `horarios_sucursal.tolerancia_min` se aplica sobre una hora falsa y RH ve retardos que no existen.
 */
async function leerHoraReloj(zk) {
  const buf = await zk.executeCmd(COMMANDS.CMD_GET_TIME, '');
  if (!Buffer.isBuffer(buf) || buf.length < 12) throw new Error('respuesta de hora inesperada');
  return decodificarHoraZk(buf.readUInt32LE(8));
}

/** Le pone `fecha` al reloj (CMD_SET_TIME). Lanza si el equipo no contesta «aceptado». */
async function ponerHoraReloj(zk, fecha) {
  const datos = Buffer.alloc(4);
  datos.writeUInt32LE(codificarHoraZk(fecha), 0);
  const r = await zk.executeCmd(COMMANDS.CMD_SET_TIME, datos);
  const codigo = Buffer.isBuffer(r) && r.length >= 2 ? r.readUInt16LE(0) : null;
  if (codigo !== ACK_OK) throw new Error(`el reloj no aceptó la hora (contestó ${codigo ?? 'nada'})`);
}

module.exports = {
  UMBRAL_SEG, PISO_SERVIDOR_MS,
  decodificarHoraZk, codificarHoraZk, describirDesfase, decidirAjusteHora, leerHoraReloj, ponerHoraReloj,
};
