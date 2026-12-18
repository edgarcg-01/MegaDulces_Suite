import type { EstadoServidorAlta } from '@megadulces/contracts';

/**
 * `[ALC.7.15]` — **El vocabulario de la bandeja de escrituras a Kepler.**
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md` §7.3 (I3) y §7.6 (R2).
 *
 * Estas tres piezas viven aparte del servicio **para poder probarlas sin base ni Kepler**: son
 * reglas puras, y una traducción de estados que se equivoca en silencio es exactamente el defecto
 * que la bandeja existe para evitar.
 *
 * ⛔ Los nombres NO son nuevos: son los de `finance.expense_request_kepler_attempts`
 * (`[PGP.122.6]`, 991 intentos vivos en prod al 2026-12-10). Las dos tablas se unifican en
 * `[ALC.7.16]`; inventar aquí un vocabulario propio obligaría a traducir dos veces.
 */

/** Qué disparó el intento. Mismos valores que el `trigger` de la tabla. */
export type DisparoEscrituraAlta = 'alta' | 'cron' | 'reintento' | 'cambio' | 'baja';

/**
 * Del vocabulario del sink al de la bandeja.
 *
 * ⚠️ `omitida → apagado` no es una licencia: los dos significan **«no se intentó, y por qué»**
 * (`[ALC.7.1b]` para el concentrador sin dirección; el interruptor apagado en el gasto). Lo que
 * importa es que **ninguno de los dos cuenta como escrito**, y por eso ninguno sale de la bandeja.
 * `en_duda` no se mapea: no lo produce el sink, lo pone el reintento cuando el proceso murió sin
 * saber si Kepler alcanzó a escribir.
 */
export const RESULTADO_EN_BANDEJA: Record<EstadoServidorAlta, 'escrito' | 'ya_estaba' | 'apagado' | 'rechazado'> = {
  escrita: 'escrito',
  ya_estaba: 'ya_estaba',
  rechazada: 'rechazado',
  omitida: 'apagado',
};

/** Los dos resultados que dejan la ficha puesta: los únicos que sacan a un servidor de la bandeja. */
export const RESULTADOS_QUE_QUEDAN: readonly string[] = ['escrito', 'ya_estaba'];

/**
 * La marca idempotente de un alta, única por solicitud (el folio ya lo es). Es lo que hace que
 * repetir no duplique: el escritor la busca en Kepler **antes** de escribir, y la Suite la tiene
 * bajo índice único `(tenant_id, kepler_request_mark)`.
 *
 * `SUITE AC-<folio>`, en el mismo molde que `SUITE SG-<8>` del vale de gasto.
 */
export function marcaAlta(folio: string): string {
  const f = String(folio ?? '').trim();
  if (!f) throw new Error('[ALC.7.15] Una solicitud sin folio no puede tener marca: sin marca, repetir duplicaría.');
  return `SUITE AC-${f}`;
}

/**
 * Las nueve sucursales donde se factura: las que definen si la ficha está completa.
 * ⛔ `SC` (el concentrador) NO está aquí a propósito — se registra en la bitácora, pero su
 * `omitida` no deja el alta incompleta (`[ALC.7.1b]`). Diez se registran, nueve se exigen.
 */
export const SUCURSALES_QUE_EXIGEN: readonly string[] = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];

/** Las sucursales (sin el concentrador) donde la ficha todavía NO quedó: lo que va a la bandeja. */
export function sucursalesPendientes(servidores: readonly { servidor: string; estado: EstadoServidorAlta }[]): string[] {
  const quedo = new Set(
    servidores.filter((s) => RESULTADOS_QUE_QUEDAN.includes(RESULTADO_EN_BANDEJA[s.estado])).map((s) => s.servidor),
  );
  return SUCURSALES_QUE_EXIGEN.filter((s) => !quedo.has(s));
}

/**
 * `[ALC.7.17]` **Las bases que acaban de demostrar que están vivas**: las que respondieron algo,
 * aunque sea que la ficha ya estaba. Una base que rechazó por no tener conexión no entra.
 *
 * Se usa para el reintento por EVENTO: el alta que termina bien es la prueba más fresca de qué
 * servidores contestan hoy.
 */
export function basesVivas(servidores: readonly { servidor: string; estado: EstadoServidorAlta }[]): string[] {
  return servidores
    .filter((s) => RESULTADOS_QUE_QUEDAN.includes(RESULTADO_EN_BANDEJA[s.estado]))
    .map((s) => s.servidor);
}

/**
 * `[ALC.7.17]` **Si reintentar ahora puede cambiar algo.**
 *
 * ⛔ Reintentar contra una base que acaba de fallar no es gratis: ocupa el candado de escritura de
 * la solicitud, suma un intento a la bandeja y vuelve a fallar. Sólo vale la pena si **al menos una**
 * de las sucursales que le faltan es de las que acaban de contestar.
 *
 * Devolver `false` no es «ya está»: es «todavía no, y por eso no se gasta el intento».
 */
export function valeLaPenaReintentar(pendientes: readonly string[], vivas: readonly string[]): boolean {
  if (!pendientes.length) return false;
  const viva = new Set(vivas);
  return pendientes.some((s) => viva.has(s));
}

/**
 * `[ALC.7.29]` **Una solicitud ya ligada que la Suite dio de alta y quedó a medias se completa.**
 *
 * Medido en prod el 2026-12-17: `AC-ALC-00171` se escribió en la 07 y la 08, las otras siete bases
 * lo rechazaron por falta de permiso, y la 08 la ligó a los tres minutos porque su Kepler ya tenía la
 * ficha. Ligada, ni el botón ni el reintento por evento la volvían a tocar: la clave `25075` quedó
 * en dos de nueve bases sin que nada lo dijera.
 *
 * Sólo cuando lo que se ligó **es lo que la Suite escribió** (`erp_customer_code` = la clave que la
 * Suite reservó): una ligada a una ficha que alguien capturó en Kepler a mano no es de la Suite y no
 * se le escribe nada. Y sólo si de verdad falta alguna de las nueve sucursales.
 */
export function seCompletaLigada(s: {
  estado: string;
  erp_customer_code: string | null;
  kepler: { clave: string; escrita_el: string | null; servidores: readonly { servidor: string; estado: EstadoServidorAlta }[] } | null;
}): boolean {
  if (s.estado !== 'ligada' || !s.kepler) return false;
  const clave = String(s.kepler.clave ?? '').trim();
  if (!clave || s.kepler.escrita_el) return false;
  if (String(s.erp_customer_code ?? '').trim() !== clave) return false;
  return sucursalesPendientes(s.kepler.servidores).length > 0;
}
