import type { BandejaDeEnviosHttp, EnvioDeLaSemanaHttp, SalidaCandidataHttp } from '@megadulces/contracts';
import { pesos } from './caja-de-ahorro-formato';

/**
 * `[CAH.1.1b]` R2 — Cómo se dice en pantalla el envío semanal al fondo.
 *
 * Puro y aparte del componente: es lo que puede estar mal sin que se vea. Un «sin envío» que en
 * realidad es «el estado de cuenta no ha llegado» manda a Tesorería a buscar un cheque que no
 * falta; y un préstamo dicho como diferencia afirma algo que nadie decidió (D1, abierta).
 */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «2026-12-14» → «14 de diciembre». Sin pasar por la zona horaria del equipo. */
export function diaEnPalabras(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
  const [, m, d] = iso.split('-').map(Number);
  return `${d} de ${MESES[m - 1]}`;
}

/** `iso` más `n` días, como `AAAA-MM-DD`. */
export function masDias(iso: string, n: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d) + n * 86400000).toISOString().slice(0, 10);
}

/**
 * ⛔ El estado de cuenta cargado no alcanza a cubrir los días en que el envío pudo salir.
 * Sin fecha de pago o sin estado de cuenta, tampoco se puede decir que falte el envío.
 */
export function faltaElEstadoDeCuenta(e: EnvioDeLaSemanaHttp, b: Pick<BandejaDeEnviosHttp, 'estadoDeCuentaHasta' | 'diasDeVentana'>): boolean {
  if (!b.estadoDeCuentaHasta || !e.pagadoEl) return true;
  return masDias(e.pagadoEl, b.diasDeVentana) > b.estadoDeCuentaHasta;
}

/** Centavos de un texto, o 0 si falta o no se lee: un campo ausente no descuenta nada. */
function centavos(x: string | null | undefined): bigint {
  try { return x ? BigInt(x) : 0n; } catch { return 0n; }
}

/**
 * `[CAH.1.4f]` **Lo que se manda al fondo esta semana, si se descuenta la deuda del fondo** (Edgar,
 * 2026-12-29: la empresa se cobra los préstamos que adelantó descontándolos del envío). Una línea para
 * Tesorería ANTES de transferir; `null` si no hay descuento, si ya se envió o si no sale nada.
 */
export function descuentoDeLaSemana(e: EnvioDeLaSemanaHttp): string | null {
  const r = centavos(e.reembolsoSugeridoMinor);
  const a = centavos(e.ahorroMinor);
  if (e.envio || r <= 0n || r >= a) return null;
  return `Se manda ${pesos((a - r).toString())}: el ahorro de ${pesos(e.ahorroMinor)} menos ${pesos(r.toString())} que el fondo le debe a la empresa por préstamos.`;
}

/** Lo que dice la columna «Envío al fondo» de la fila. `undefined` = la semana no está registrada. */
export function envioDeLaFila(e: EnvioDeLaSemanaHttp | undefined, b: BandejaDeEnviosHttp | null): string {
  if (!e || !b) return '—';
  switch (e.estado) {
    case 'registrado': return e.envio?.reversaPedida ? 'Enviado · deshacer pedido' : 'Enviado';
    case 'propuesto': return 'Por confirmar';
    case 'varios_candidatos': return 'Elegir salida';
    case 'se_descuenta_todo': return 'Sin transferencia';
    case 'nada_que_enviar': return 'Nada que enviar';
    default: return faltaElEstadoDeCuenta(e, b) ? 'Falta estado de cuenta' : 'Sin envío';
  }
}

/** Le falta algo a la semana: lo cuenta la cifra de arriba. Sin estado de cuenta no es trabajo de nadie. */
export function esperaSuEnvio(e: EnvioDeLaSemanaHttp, b: BandejaDeEnviosHttp): boolean {
  if (e.estado === 'propuesto' || e.estado === 'varios_candidatos' || e.estado === 'se_descuenta_todo') return true;
  return e.estado === 'sin_envio' && !faltaElEstadoDeCuenta(e, b);
}

/** La frase del envío en el detalle de la semana. Una línea, con las palabras de Tesorería. */
export function envioEnUnaFrase(e: EnvioDeLaSemanaHttp, b: BandejaDeEnviosHttp): string {
  const monto = pesos(e.ahorroMinor);
  const r = centavos(e.reembolsoSugeridoMinor);
  const neto = pesos((centavos(e.ahorroMinor) - r).toString());
  switch (e.estado) {
    case 'registrado': {
      if (!e.envio) return 'Envío registrado.';
      const descontado = centavos(e.envio.reembolsoMinor);
      // `[CAH.1.4f]` Sin movimiento: no salió nada del banco, todo se descontó de la deuda del fondo.
      if (!e.envio.movimientoId) {
        return `No salió nada del banco: los ${pesos(e.envio.centavos)} se descontaron de lo que el fondo le debía a la empresa.`;
      }
      const salio = e.envio.salidaMinor ?? e.envio.centavos;
      const base = `Salió el ${diaEnPalabras(e.envio.fecha)} de ${e.envio.cuentaBanco ?? 'la cuenta del banco'}: ${pesos(salio)}.`;
      return descontado > 0n
        ? `${base} Los otros ${pesos(descontado.toString())} se descontaron de lo que el fondo le debía a la empresa.`
        : base;
    }
    case 'propuesto': {
      const c = e.candidatos[0];
      const rc = centavos(c?.reembolsoMinor);
      return rc > 0n
        ? `En el banco hay una salida de ${pesos(c.centavos)}: el ahorro de ${monto} menos ${pesos(rc.toString())} que el fondo le debe a la empresa. Confírmala si fue el envío de esta semana.`
        : `En el banco hay una salida de ${monto}. Confírmala si fue el envío de esta semana.`;
    }
    case 'varios_candidatos':
      return e.candidatos.some((c) => centavos(c.reembolsoMinor) > 0n)
        ? `En el banco hay ${e.candidatos.length} salidas que pueden ser el envío de esta semana. Elige cuál fue.`
        : `En el banco hay ${e.candidatos.length} salidas de ${monto}. Elige cuál fue el envío de esta semana.`;
    case 'se_descuenta_todo':
      return `El fondo le debe a la empresa más que el ahorro de la semana (${monto}): no se manda nada y todo se descuenta de esa deuda. Regístrala sin transferencia.`;
    case 'nada_que_enviar':
      return 'Esta semana no tiene ahorro que enviar al fondo.';
    default:
      if (faltaElEstadoDeCuenta(e, b)) {
        return b.estadoDeCuentaHasta
          ? `El estado de cuenta llega hasta el ${diaEnPalabras(b.estadoDeCuentaHasta)}: falta el que cubre el envío de esta semana.`
          : 'No hay estado de cuenta cargado.';
      }
      return r > 0n
        ? `No hay en el banco una salida de ${neto} ni de ${monto} entre el ${diaEnPalabras(e.pagadoEl)} y el ${diaEnPalabras(masDias(e.pagadoEl as string, b.diasDeVentana))}.`
        : `No hay en el banco una salida de ${monto} entre el ${diaEnPalabras(e.pagadoEl)} y el ${diaEnPalabras(masDias(e.pagadoEl as string, b.diasDeVentana))}.`;
  }
}

/**
 * ⛔ Lo abonado al préstamo no se busca en el banco: a quién se le debe no está decidido. Se dice
 * su importe y que no tiene envío conocido; nunca se presenta como algo que falta.
 */
export function prestamoDeLaSemana(e: EnvioDeLaSemanaHttp): string | null {
  try { if (BigInt(e.prestamoMinor) <= 0n) return null; } catch { return null; }
  return `Abonos al préstamo: ${pesos(e.prestamoMinor)}, sin envío conocido.`;
}

/** Una salida candidata, como se lee en la lista: fecha, cuenta, concepto e importe. */
export function salidaEnPalabras(c: SalidaCandidataHttp): string {
  const base = `${diaEnPalabras(c.fecha)} · ${c.cuentaBanco || 'Cuenta del banco'} · ${c.concepto || 'Sin concepto'} · ${pesos(c.centavos)}`;
  const r = centavos(c.reembolsoMinor);
  return r > 0n ? `${base} · descuenta ${pesos(r.toString())} de la deuda del fondo` : base;
}

/** La salida que se propone hecha: sólo cuando hay exactamente una (regla 7). Con varias, elige la persona. */
export function salidaPropuesta(e: EnvioDeLaSemanaHttp | null | undefined): string | null {
  return e?.estado === 'propuesto' && e.candidatos.length === 1 ? e.candidatos[0].movimientoId : null;
}

function mismoUsuario(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.trim().toLocaleLowerCase('es-MX') === b.trim().toLocaleLowerCase('es-MX');
}

/** Se puede pedir deshacer el envío: está registrado, nadie lo pidió y tengo la llave. */
export function puedePedirDeshacerEnvio(e: EnvioDeLaSemanaHttp | null | undefined, tengoLaLlave: boolean): boolean {
  return !!e?.envio && tengoLaLlave && !e.envio.reversaPedida;
}

/**
 * Se puede firmar: hay un pedido y no lo hice yo. Con `pedidaPor` nulo se deja intentar: esconder
 * el botón por las dudas dejaría el envío sin forma de deshacerse, y el rechazo de la base se lee.
 */
export function puedeFirmarDeshacerEnvio(e: EnvioDeLaSemanaHttp | null | undefined, tengoLaLlave: boolean, yo: string | null | undefined): boolean {
  return !!e?.envio?.reversaPedida && tengoLaLlave && !mismoUsuario(e.envio.pedidaPor, yo);
}

/** Por qué no aparece «Firmar», cuando le importa a quien mira. */
export function porQueNoFirmoElEnvio(e: EnvioDeLaSemanaHttp | null | undefined, tengoLaLlave: boolean, yo: string | null | undefined): string | null {
  if (!e?.envio?.reversaPedida || !tengoLaLlave) return null;
  return mismoUsuario(e.envio.pedidaPor, yo) ? 'Tú lo pediste: lo tiene que firmar otra persona.' : null;
}
