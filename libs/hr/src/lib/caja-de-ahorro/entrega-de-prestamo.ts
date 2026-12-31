/**
 * `[CAH.1.4b]` C1 — **Entregar un préstamo de caja de ahorro por transferencia, y ligarlo al banco.**
 * Lo hace Tesorería: es la tercera de las tres personas que tocan el préstamo antes de que salga el
 * dinero (pide, autoriza, entrega).
 *
 * ── Lo que este archivo decide y por qué ──────────────────────────────────────────────────────
 *  · ⭐ **Se marca al transferir, se liga después** (Edgar, 2026-12-27, opción A). Tesorería dice de
 *    qué cuenta de la empresa salió y con qué referencia del banco; desde ese momento el préstamo está
 *    entregado y el fondo ya no lo cuenta como disponible. El movimiento del estado de cuenta se liga
 *    cuando llega la descarga, que va de 2 a 15 días atrás según la cuenta. Esperarla para dar por
 *    entregado dejaba vencer la autorización con el dinero ya fuera.
 *  · **Entrega una tercera persona**: ni quien pidió ni quien autorizó. La base lo vuelve a frenar
 *    (`tres_personas_ck` de `cah17`).
 *  · **Sólo dentro de la vigencia de la autorización.** Vencida, se marca vencida y se pide otra vez.
 *  · **La liga no se adivina por el importe**: la escoge una persona entre los movimientos de la MISMA
 *    cuenta, de salida, por el MISMO importe y entre el día en que se autorizó y unos días después de
 *    marcar. El dominio revisa que el que escogió cumpla todo eso; la base, que no se use dos veces.
 *  · **Mientras no se liga, la pantalla dice por qué**: el estado de cuenta todavía no llega a esas
 *    fechas, o ya llegó y hay movimientos para escoger, o ya llegó y no aparece ninguno (alarma).
 */
import { hoyMxDe } from './autorizacion-de-prestamo';

/**
 * Cuántos días después de marcar la entrega se busca la transferencia en el estado de cuenta. El
 * banco fecha una transferencia el día que sale; cinco días cubren un fin de semana largo y que
 * Tesorería la marque un día después de hacerla.
 */
export const DIAS_PARA_HALLAR_LA_TRANSFERENCIA = 5;

/** El largo máximo de la referencia del banco. Una clave de rastreo SPEI tiene hasta 30. */
export const LARGO_MAXIMO_DE_REFERENCIA = 40;

export type MotivoDeNoEntregar =
  | 'no_autorizado' | 'autorizacion_vencida' | 'entrega_quien_pidio' | 'entrega_quien_autorizo'
  | 'cuenta_no_es_de_la_empresa' | 'sin_referencia' | 'referencia_larga';

export type ResultadoDeEntrega =
  | { ok: true; referencia: string }
  | { ok: false; motivo: MotivoDeNoEntregar; razon: string };

/**
 * La referencia como se guarda: sin espacios a los lados, con un solo espacio entre palabras y en
 * mayúsculas. Liberal con la forma (Postel), nunca con el contenido: no quita ni agrega caracteres.
 */
export function normalizarReferencia(x: unknown): string {
  return String(x ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}

/** Suma `n` días a un día `YYYY-MM-DD`. */
export function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Revisa si `quien` puede marcar ahora la transferencia del préstamo. No escribe.
 * El orden importa: primero el estado, después el tiempo, después quién, al final los datos.
 */
export function revisarEntrega(
  p: { folio: string; estado: string; pedidoPor: string; autorizadoPor: string | null; venceLaAutorizacion: Date | null },
  ctx: { quien: string; ahora: Date; cuentaId: string | null; cuentasDeLaEmpresa: readonly string[]; referencia: unknown },
): ResultadoDeEntrega {
  if (p.estado !== 'autorizado') {
    return { ok: false, motivo: 'no_autorizado', razon: `El préstamo ${p.folio} no está autorizado para entregarse.` };
  }
  if (!p.venceLaAutorizacion || ctx.ahora.getTime() > p.venceLaAutorizacion.getTime()) {
    return {
      ok: false, motivo: 'autorizacion_vencida',
      razon: `La autorización del préstamo ${p.folio} ya venció. Márcalo vencido y que se pida otra vez.`,
    };
  }
  if (p.pedidoPor === ctx.quien) {
    return { ok: false, motivo: 'entrega_quien_pidio', razon: 'Quien pidió el préstamo no lo entrega: lo entrega otra persona.' };
  }
  if (p.autorizadoPor === ctx.quien) {
    return { ok: false, motivo: 'entrega_quien_autorizo', razon: 'Quien autorizó el préstamo no lo entrega: lo entrega otra persona.' };
  }
  if (!ctx.cuentaId || !ctx.cuentasDeLaEmpresa.includes(ctx.cuentaId)) {
    return { ok: false, motivo: 'cuenta_no_es_de_la_empresa', razon: 'Escoge la cuenta de la empresa de la que salió la transferencia.' };
  }
  const referencia = normalizarReferencia(ctx.referencia);
  if (referencia.length < 4) {
    return { ok: false, motivo: 'sin_referencia', razon: 'Escribe la referencia que dio el banco al transferir.' };
  }
  if (referencia.length > LARGO_MAXIMO_DE_REFERENCIA) {
    return {
      ok: false, motivo: 'referencia_larga',
      razon: `La referencia tiene ${referencia.length} caracteres; el banco da hasta ${LARGO_MAXIMO_DE_REFERENCIA}. Revisa que no se haya pegado otro texto.`,
    };
  }
  return { ok: true, referencia };
}

export type MotivoDeNoLigar =
  | 'no_entregado' | 'no_es_transferencia' | 'ya_ligado' | 'otra_cuenta' | 'no_es_salida'
  | 'importe_distinto' | 'fuera_de_fechas' | 'movimiento_usado';

export type ResultadoDeLiga = { ok: true } | { ok: false; motivo: MotivoDeNoLigar; razon: string };

/** Entre qué días se busca la transferencia de un préstamo: del día que se autorizó a unos días después de marcarla. */
export function ventanaDeLaTransferencia(x: { autorizadoEl: Date; entregadoEl: Date }): { desde: string; hasta: string } {
  return { desde: hoyMxDe(x.autorizadoEl), hasta: sumarDias(hoyMxDe(x.entregadoEl), DIAS_PARA_HALLAR_LA_TRANSFERENCIA) };
}

/**
 * `[CAH.1.8]` Lo que salió por transferencia y se confirma con su movimiento del banco: un préstamo, la
 * liquidación de una baja o lo de un socio en el cierre. Las tres se revisan con la MISMA regla.
 */
export interface TransferenciaParaLigar {
  /** Cómo se reconoce: el folio del préstamo, `baja:<folio>` o `cierre:<folio>|<empleado>`. */
  clave: string;
  /** Qué es, para las frases: «el préstamo PCA-1», «la baja BCA-1», «lo de Ana en el cierre CCA-1». */
  enPalabras: string;
  /** ¿Ya se entregó? Sólo lo entregado tiene transferencia. */
  entregada: boolean;
  medio: string | null;
  cuentaId: string | null;
  importeMinor: bigint;
  /** Desde cuándo pudo salir el dinero (autorizado, registrada la baja, regresado el fondo). */
  desdeEl: Date | null;
  entregadoEl: Date | null;
  movimientoLigado: string | null;
}

/** Un movimiento del estado de cuenta y, si ya atestigua otra cosa, cuál (préstamo, baja, cierre o envío al fondo). */
export interface MovimientoParaLigar {
  id: string; cuentaId: string; fecha: string; salidaMinor: bigint; entradaMinor: bigint;
  usadoPor: { clave: string; enPalabras: string } | null;
}

const conMayuscula = (x: string): string => x.charAt(0).toUpperCase() + x.slice(1);

/**
 * Revisa que el movimiento del banco que escogió una persona sea esa transferencia. No escribe.
 * ⛔ Que el importe coincida no basta: también la cuenta, el sentido, las fechas y que no atestigüe otra cosa.
 */
export function revisarLigaDeTransferencia(t: TransferenciaParaLigar, m: MovimientoParaLigar): ResultadoDeLiga {
  const Que = conMayuscula(t.enPalabras);
  if (!t.entregada || !t.entregadoEl || !t.desdeEl) {
    return { ok: false, motivo: 'no_entregado', razon: `${Que} todavía no se entrega: no hay transferencia que ligar.` };
  }
  if (t.medio !== 'transferencia') {
    return { ok: false, motivo: 'no_es_transferencia', razon: `${Que} se entregó en efectivo: no se liga con el banco.` };
  }
  if (t.movimientoLigado) {
    return { ok: false, motivo: 'ya_ligado', razon: `${Que} ya tiene ligado su movimiento del banco.` };
  }
  if (m.usadoPor && m.usadoPor.clave !== t.clave) {
    return { ok: false, motivo: 'movimiento_usado', razon: `Ese movimiento ya es ${m.usadoPor.enPalabras}.` };
  }
  if (m.cuentaId !== t.cuentaId) {
    return { ok: false, motivo: 'otra_cuenta', razon: 'Ese movimiento es de otra cuenta: la transferencia se marcó desde otra.' };
  }
  if (m.salidaMinor <= 0n || m.entradaMinor !== 0n) {
    return { ok: false, motivo: 'no_es_salida', razon: 'Ese movimiento no es una salida de dinero.' };
  }
  if (m.salidaMinor !== t.importeMinor) {
    return { ok: false, motivo: 'importe_distinto', razon: `El importe de ese movimiento no es el de ${t.enPalabras}.` };
  }
  const v = ventanaDeLaTransferencia({ autorizadoEl: t.desdeEl, entregadoEl: t.entregadoEl });
  if (m.fecha < v.desde || m.fecha > v.hasta) {
    return {
      ok: false, motivo: 'fuera_de_fechas',
      razon: `Ese movimiento es del ${m.fecha}; la transferencia tuvo que salir entre el ${v.desde} y el ${v.hasta}.`,
    };
  }
  return { ok: true };
}

/**
 * Revisa que el movimiento del banco que escogió una persona sea la transferencia del préstamo.
 * No escribe. ⛔ Que el importe coincida no basta: también la cuenta, el sentido y las fechas.
 * `[CAH.1.8]` Es la regla de `revisarLigaDeTransferencia`, con el préstamo nombrado por su folio.
 */
export function revisarLiga(
  p: {
    folio: string; estado: string; medio: string | null; cuentaId: string | null; importeMinor: bigint;
    autorizadoEl: Date | null; entregadoEl: Date | null; movimientoLigado: string | null;
  },
  m: { id: string; cuentaId: string; fecha: string; salidaMinor: bigint; entradaMinor: bigint; ligadoA: string | null },
): ResultadoDeLiga {
  return revisarLigaDeTransferencia(
    { clave: p.folio, enPalabras: `el préstamo ${p.folio}`, entregada: p.estado === 'entregado', medio: p.medio, cuentaId: p.cuentaId,
      importeMinor: p.importeMinor, desdeEl: p.autorizadoEl, entregadoEl: p.entregadoEl, movimientoLigado: p.movimientoLigado },
    { id: m.id, cuentaId: m.cuentaId, fecha: m.fecha, salidaMinor: m.salidaMinor, entradaMinor: m.entradaMinor,
      usadoPor: m.ligadoA ? { clave: m.ligadoA, enPalabras: `la entrega del préstamo ${m.ligadoA}` } : null },
  );
}

export type EstadoDeLaLiga = 'ligada' | 'esperando_estado_de_cuenta' | 'por_ligar' | 'no_aparece';

/**
 * Qué pasa con la confirmación en el banco de una entrega por transferencia:
 *  · `ligada`: ya tiene su movimiento;
 *  · `esperando_estado_de_cuenta`: la descarga de esa cuenta todavía no llega al último día de la ventana;
 *  · `por_ligar`: hay movimientos que la pueden ser, y falta que una persona escoja;
 *  · `no_aparece`: la descarga ya cubre la ventana y no hay ninguno. ⛔ Es una alarma, no una espera.
 */
export function estadoDeLaLiga(x: {
  ligado: boolean; autorizadoEl: Date; entregadoEl: Date; estadoDeCuentaHasta: string | null; candidatos: number;
}): EstadoDeLaLiga {
  if (x.ligado) return 'ligada';
  if (x.candidatos > 0) return 'por_ligar';
  const v = ventanaDeLaTransferencia(x);
  if (!x.estadoDeCuentaHasta || x.estadoDeCuentaHasta < v.hasta) return 'esperando_estado_de_cuenta';
  return 'no_aparece';
}

export type MotivoDeNoVencer = 'no_autorizado' | 'no_ha_vencido';

/** Revisa si un préstamo autorizado ya se puede marcar vencido. La base lo vuelve a frenar. */
export function revisarVencimiento(
  p: { folio: string; estado: string; venceLaAutorizacion: Date | null },
  ahora: Date,
): { ok: true } | { ok: false; motivo: MotivoDeNoVencer; razon: string } {
  if (p.estado !== 'autorizado' || !p.venceLaAutorizacion) {
    return { ok: false, motivo: 'no_autorizado', razon: `El préstamo ${p.folio} no está autorizado: no hay autorización que venza.` };
  }
  if (ahora.getTime() <= p.venceLaAutorizacion.getTime()) {
    return { ok: false, motivo: 'no_ha_vencido', razon: `La autorización del préstamo ${p.folio} todavía vale: se puede entregar.` };
  }
  return { ok: true };
}
