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
  /**
   * `[CAH.1.4f]` Lo que el fondo le debe a la empresa cubre todo el ahorro de la semana: no sale nada
   * al banco, y la semana se registra descontándola entera de la deuda.
   */
  | 'se_descuenta_todo'
  /** La semana no tiene ahorro registrado (sólo préstamo, o todo deshecho): no hay nada que enviar. */
  | 'nada_que_enviar';

/** Una salida candidata y lo que el fondo le pagaría a la empresa si ésa fue el envío. */
export interface CandidatoDelEnvio extends SalidaDelBanco {
  /** Ahorro de la semana menos lo que salió: lo que se descuenta de la deuda del fondo. 0 = envío completo. */
  readonly reembolsoMinor: bigint;
}

export interface EnvioDeLaSemana {
  readonly sabado: string;
  readonly pagadoEl: string | null;
  readonly ahorroMinor: bigint;
  readonly prestamoMinor: bigint;
  readonly estado: EstadoDelEnvio;
  /** Las salidas candidatas, de la más cercana al pago a la más lejana. */
  readonly candidatos: readonly CandidatoDelEnvio[];
  /**
   * `[CAH.1.4f]` Lo que se descuenta del envío por la deuda del fondo, si la semana no lo ha mandado:
   * el ahorro o la deuda, lo que sea menor. Lo que hay que mandar es `ahorroMinor − reembolsoSugeridoMinor`.
   */
  readonly reembolsoSugeridoMinor: bigint;
  readonly envio: SemanaParaEnviar['envio'];
}

/** Días de `a` a `b` (fechas `AAAA-MM-DD`), sin zona horaria. */
function dias(a: string, b: string): number {
  const t = (x: string) => { const [y, m, d] = x.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/**
 * `[CAH.1.4f]` **Lo que se descuenta del envío de una semana por lo que el fondo le debe a la empresa**
 * (Edgar, 2026-12-29: el reembolso de los préstamos que la empresa adelantó se descuenta del envío
 * semanal). Todo lo que se pueda: el ahorro de la semana o la deuda, lo que sea menor.
 */
export function reembolsoSugerido(ahorroMinor: bigint, deudaDelFondoMinor: bigint): bigint {
  if (ahorroMinor <= 0n || deudaDelFondoMinor <= 0n) return 0n;
  return deudaDelFondoMinor < ahorroMinor ? deudaDelFondoMinor : ahorroMinor;
}

/**
 * Lo que se propone para cada semana.
 *
 * ⛔ Una salida ya unida a OTRA semana no es candidata de ninguna: un cheque paga una semana.
 * La misma salida sí puede ser candidata de dos semanas que no la tienen (dos semanas seguidas
 * del mismo importe con ventanas que se tocan): por eso cada una dice cuántas hay, y si una
 * salida aparece en dos semanas, las dos quedan en «varios candidatos» para que elija una persona.
 *
 * `[CAH.1.4f]` Con deuda del fondo, se buscan DOS importes exactos: el ahorro entero (el envío salió
 * antes de que hubiera deuda, o sin descontarla) y el ahorro menos lo que se descuenta. Cada semana
 * se mide contra la deuda de hoy, no contra la que quede después de las demás: la deuda baja sólo
 * cuando un envío se registra, y registrar vuelve a revisar que alcance.
 */
export function proponerEnvios(
  semanas: readonly SemanaParaEnviar[],
  salidas: readonly SalidaDelBanco[],
  diasDeVentana: number = DIAS_DE_VENTANA_DEL_ENVIO,
  deudaDelFondoMinor: bigint = 0n,
): EnvioDeLaSemana[] {
  const enVentana = (s: SemanaParaEnviar): CandidatoDelEnvio[] => {
    const r = reembolsoSugerido(s.ahorroMinor, deudaDelFondoMinor);
    const importes = new Set([s.ahorroMinor, s.ahorroMinor - r].filter((x) => x > 0n));
    return salidas
      .filter((x) => x.unidaA === null && s.pagadoEl !== null && importes.has(x.centavos))
      .filter((x) => { const d = dias(s.pagadoEl as string, x.fecha); return d >= 0 && d <= diasDeVentana; })
      .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id.localeCompare(b.id)))
      .map((x) => ({ ...x, reembolsoMinor: s.ahorroMinor - x.centavos }));
  };

  const candidatosPorSemana = new Map<string, CandidatoDelEnvio[]>();
  const vecesPropuesta = new Map<string, number>();
  for (const s of semanas) {
    if (s.envio || s.ahorroMinor <= 0n) continue;
    const c = enVentana(s);
    candidatosPorSemana.set(s.sabado, c);
    for (const x of c) vecesPropuesta.set(x.id, (vecesPropuesta.get(x.id) ?? 0) + 1);
  }

  return semanas.map((s): EnvioDeLaSemana => {
    const base = {
      sabado: s.sabado, pagadoEl: s.pagadoEl, ahorroMinor: s.ahorroMinor, prestamoMinor: s.prestamoMinor, envio: s.envio,
      reembolsoSugeridoMinor: s.envio ? 0n : reembolsoSugerido(s.ahorroMinor, deudaDelFondoMinor),
    };
    if (s.envio) return { ...base, estado: 'registrado', candidatos: [] };
    if (s.ahorroMinor <= 0n) return { ...base, estado: 'nada_que_enviar', candidatos: [] };
    const c = candidatosPorSemana.get(s.sabado) ?? [];
    if (c.length === 0) {
      return { ...base, estado: base.reembolsoSugeridoMinor === s.ahorroMinor ? 'se_descuenta_todo' : 'sin_envio', candidatos: [] };
    }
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
  | 'movimiento_ya_usado'
  /** `[CAH.1.4f]` Salió menos que el ahorro, y la diferencia es más de lo que el fondo le debe a la empresa. */
  | 'reembolso_mayor_que_la_deuda'
  /** `[CAH.1.4f]` Se quiso registrar sin transferencia, pero la deuda del fondo no cubre todo el ahorro. */
  | 'deuda_menor_que_el_ahorro';

/**
 * Por qué NO se puede unir esta salida a esta semana, o `null` si sí se puede.
 *
 * Unir la MISMA salida que ya tiene la semana no es un rechazo: es repetir, y el libro no duplica.
 *
 * `[CAH.1.4f]` Si salió MENOS que el ahorro, la diferencia es lo que el fondo le paga a la empresa, y
 * no puede pasar de lo que le debe. Sin deuda, salir menos sigue siendo «importe distinto». Salir MÁS
 * nunca se acepta: el fondo no recibe de más.
 */
export function motivoParaNoRegistrarEnvio(
  semana: SemanaParaEnviar,
  salida: { id: string; fecha: string; centavosSalida: bigint; centavosEntrada: bigint; unidaA: string | null },
  deudaDelFondoMinor: bigint = 0n,
): MotivoDeRechazoDelEnvio | null {
  if (semana.envio) return semana.envio.movimientoId === salida.id ? null : 'semana_ya_enviada';
  if (semana.ahorroMinor <= 0n) return 'semana_sin_ahorro_registrado';
  if (salida.centavosSalida <= 0n || salida.centavosEntrada > 0n) return 'movimiento_no_es_salida';
  if (salida.unidaA !== null && salida.unidaA !== semana.sabado) return 'movimiento_ya_usado';
  if (salida.centavosSalida > semana.ahorroMinor) return 'importe_distinto';
  if (salida.centavosSalida < semana.ahorroMinor) {
    if (deudaDelFondoMinor <= 0n) return 'importe_distinto';
    if (semana.ahorroMinor - salida.centavosSalida > deudaDelFondoMinor) return 'reembolso_mayor_que_la_deuda';
  }
  if (semana.pagadoEl && dias(semana.pagadoEl, salida.fecha) < 0) return 'antes_del_pago';
  return null;
}

/**
 * `[CAH.1.4f]` Por qué NO se puede registrar la semana sin transferencia (todo su ahorro descontado de
 * la deuda del fondo), o `null` si sí. Sólo cuando la deuda cubre TODO el ahorro: si cubre una parte,
 * la otra tiene que salir al banco y el envío se registra con su movimiento.
 */
export function motivoParaNoDescontarTodo(semana: SemanaParaEnviar, deudaDelFondoMinor: bigint): MotivoDeRechazoDelEnvio | null {
  if (semana.envio) return 'semana_ya_enviada';
  if (semana.ahorroMinor <= 0n) return 'semana_sin_ahorro_registrado';
  if (deudaDelFondoMinor < semana.ahorroMinor) return 'deuda_menor_que_el_ahorro';
  return null;
}
