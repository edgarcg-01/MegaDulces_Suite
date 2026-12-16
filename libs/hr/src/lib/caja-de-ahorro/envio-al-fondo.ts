/**
 * `[CAH.1.1b]` R1 — **El envío semanal al fondo**: qué salida del banco corresponde a cada semana.
 *
 * Puro: no lee la base ni el reloj. La API le pasa las semanas registradas en el libro y las
 * salidas del estado de cuenta; esto dice qué se propone y por qué algo no se puede registrar.
 *
 * ── Lo medido que manda la forma (prod, 2026-12-16, sólo lectura) ──────────────────────────
 *  · Desde febrero de 2026 lo que sale al fondo es **exactamente el ahorro (056) de la semana**,
 *    no ahorro más préstamo. Por eso se compara contra el ahorro. ⚠️ Lo del préstamo (057) no
 *    sale al fondo salvo excepciones, y a quién se le debe es la **D1, abierta**: hasta que se
 *    firme, se dice «sin envío conocido», nunca diferencia.
 *  · Desde noviembre la salida es un **cheque cobrado en efectivo** cuyo concepto no dice caja de
 *    ahorro: sólo el importe y la fecha lo identifican. Por eso **se propone, no se une solo**
 *    (D2, firmada): con dos salidas del mismo importe en la ventana, la elige Tesorería.
 *  · La salida llega el mismo día del pago o hasta cinco días después. La ventana es más ancha
 *    (`DIAS_DE_VENTANA_DEL_ENVIO`) porque sólo PROPONE: registrar no exige la ventana, sólo que la
 *    salida no sea anterior al pago.
 *
 * ⛔ Nada aquí compara importes por parecido: es igualdad exacta en centavos. Un envío que difiere
 * un centavo no se propone; se dice que no hay envío con ese importe.
 */

/**
 * Cuántos días después del pago se buscan salidas para PROPONER. ⚠️ Es un número escrito en el
 * código (ley 5): no decide dinero —registrar no lo exige—, sólo hasta dónde mira la propuesta.
 * Medido: la salida más tardía de 2026 llegó cinco días después del pago.
 */
export const DIAS_DE_VENTANA_DEL_ENVIO = 10;

/** Una semana registrada en el libro, con lo que retuvo y su envío si ya lo tiene. */
export interface SemanaParaEnviar {
  /** El sábado que nombra la semana. */
  readonly sabado: string;
  /** El día en que se pagó el recibo (la fecha valor de sus asientos). `null` si no se sabe. */
  readonly pagadoEl: string | null;
  /** El ahorro (056) registrado y vivo de la semana, en centavos. */
  readonly ahorroMinor: bigint;
  /** Lo abonado al préstamo (057) registrado y vivo, en centavos. Se informa; no se envía (D1). */
  readonly prestamoMinor: bigint;
  /** El envío vivo de la semana, si ya se registró. */
  readonly envio: { readonly movimientoId: string; readonly centavos: bigint } | null;
}

/** Una salida del estado de cuenta. */
export interface SalidaDelBanco {
  readonly id: string;
  readonly fecha: string;
  readonly concepto: string;
  /** Lo que salió, en centavos (positivo). */
  readonly centavos: bigint;
  /** El sábado de la semana a la que ya se unió, si ya se unió a una. */
  readonly unidaA: string | null;
}

export type EstadoDelEnvio =
  /** Ya tiene su envío registrado. */
  | 'registrado'
  /** Hay exactamente una salida del importe en la ventana: se propone. */
  | 'propuesto'
  /** Hay dos o más: Tesorería elige (D2). */
  | 'varios_candidatos'
  /** No hay ninguna salida de ese importe en la ventana. */
  | 'sin_envio'
  /** La semana no tiene ahorro registrado (sólo préstamo, o todo deshecho): no hay nada que enviar. */
  | 'nada_que_enviar';

export interface EnvioDeLaSemana {
  readonly sabado: string;
  readonly pagadoEl: string | null;
  readonly ahorroMinor: bigint;
  readonly prestamoMinor: bigint;
  readonly estado: EstadoDelEnvio;
  /** Las salidas candidatas, de la más cercana al pago a la más lejana. */
  readonly candidatos: readonly SalidaDelBanco[];
  readonly envio: SemanaParaEnviar['envio'];
}

/** Días de `a` a `b` (fechas `AAAA-MM-DD`), sin zona horaria. */
function dias(a: string, b: string): number {
  const t = (x: string) => { const [y, m, d] = x.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/**
 * Lo que se propone para cada semana.
 *
 * ⛔ Una salida ya unida a OTRA semana no es candidata de ninguna: un cheque paga una semana.
 * La misma salida sí puede ser candidata de dos semanas que no la tienen (dos semanas seguidas
 * del mismo importe con ventanas que se tocan): por eso cada una dice cuántas hay, y si una
 * salida aparece en dos semanas, las dos quedan en «varios candidatos» para que elija una persona.
 */
export function proponerEnvios(
  semanas: readonly SemanaParaEnviar[],
  salidas: readonly SalidaDelBanco[],
  diasDeVentana: number = DIAS_DE_VENTANA_DEL_ENVIO,
): EnvioDeLaSemana[] {
  const enVentana = (s: SemanaParaEnviar) => salidas
    .filter((x) => x.unidaA === null && s.pagadoEl !== null && x.centavos === s.ahorroMinor)
    .filter((x) => { const d = dias(s.pagadoEl as string, x.fecha); return d >= 0 && d <= diasDeVentana; })
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id.localeCompare(b.id)));

  const candidatosPorSemana = new Map<string, SalidaDelBanco[]>();
  const vecesPropuesta = new Map<string, number>();
  for (const s of semanas) {
    if (s.envio || s.ahorroMinor <= 0n) continue;
    const c = enVentana(s);
    candidatosPorSemana.set(s.sabado, c);
    for (const x of c) vecesPropuesta.set(x.id, (vecesPropuesta.get(x.id) ?? 0) + 1);
  }

  return semanas.map((s): EnvioDeLaSemana => {
    const base = { sabado: s.sabado, pagadoEl: s.pagadoEl, ahorroMinor: s.ahorroMinor, prestamoMinor: s.prestamoMinor, envio: s.envio };
    if (s.envio) return { ...base, estado: 'registrado', candidatos: [] };
    if (s.ahorroMinor <= 0n) return { ...base, estado: 'nada_que_enviar', candidatos: [] };
    const c = candidatosPorSemana.get(s.sabado) ?? [];
    if (c.length === 0) return { ...base, estado: 'sin_envio', candidatos: [] };
    const compartida = c.some((x) => (vecesPropuesta.get(x.id) ?? 0) > 1);
    return { ...base, estado: c.length === 1 && !compartida ? 'propuesto' : 'varios_candidatos', candidatos: c };
  });
}

export type MotivoDeRechazoDelEnvio =
  | 'semana_sin_ahorro_registrado'
  | 'semana_ya_enviada'
  | 'movimiento_no_es_salida'
  | 'importe_distinto'
  | 'antes_del_pago'
  | 'movimiento_ya_usado';

/**
 * Por qué NO se puede unir esta salida a esta semana, o `null` si sí se puede.
 *
 * Unir la MISMA salida que ya tiene la semana no es un rechazo: es repetir, y el libro no duplica.
 */
export function motivoParaNoRegistrarEnvio(
  semana: SemanaParaEnviar,
  salida: { id: string; fecha: string; centavosSalida: bigint; centavosEntrada: bigint; unidaA: string | null },
): MotivoDeRechazoDelEnvio | null {
  if (semana.envio) return semana.envio.movimientoId === salida.id ? null : 'semana_ya_enviada';
  if (semana.ahorroMinor <= 0n) return 'semana_sin_ahorro_registrado';
  if (salida.centavosSalida <= 0n || salida.centavosEntrada > 0n) return 'movimiento_no_es_salida';
  if (salida.unidaA !== null && salida.unidaA !== semana.sabado) return 'movimiento_ya_usado';
  if (salida.centavosSalida !== semana.ahorroMinor) return 'importe_distinto';
  if (semana.pagadoEl && dias(semana.pagadoEl, salida.fecha) < 0) return 'antes_del_pago';
  return null;
}
