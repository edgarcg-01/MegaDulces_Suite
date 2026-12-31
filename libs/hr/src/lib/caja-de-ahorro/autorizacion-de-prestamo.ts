/**
 * `[CAH.1.4a]` C1 — **Autorizar un préstamo de caja de ahorro.** Lo firma Finanzas (D4, firmada el
 * 2026-12-11): es la segunda de las tres personas que tocan el préstamo antes de que salga el dinero.
 *
 * Autorizar no entrega: compromete el dinero del fondo por un tiempo. Si no se entrega antes de que
 * venza, la autorización caduca y el dinero vuelve a estar disponible.
 *
 * ── Lo que este archivo decide y por qué ──────────────────────────────────────────────────────
 *  · **Quien pidió no autoriza.** La base lo vuelve a frenar (`tres_personas_ck` de `cah17`).
 *  · **Nunca más de lo que hay en el fondo** (R7). Lo que hay se mide con el LIBRO de la Suite, en
 *    el ciclo abierto: lo ahorrado, más lo que ya se abonó a préstamos desde que empezó el ciclo,
 *    menos lo que se prestó o está autorizado en ese ciclo. ⚠️ No es el estado de cuenta del fondo:
 *    la Suite no lo lee. Por eso la pantalla dice de dónde sale la cifra.
 *  · **El primer abono no puede haber pasado.** Si la nómina ya debía descontar y el dinero no ha
 *    salido, el calendario está mal: se cancela y se pide otro.
 *  · **La autorización vence** a los siete días o el día del primer abono, lo que llegue antes: el
 *    dinero tiene que estar en manos de la persona antes de que la nómina le descuente.
 *  · **Cuánto dura una autorización** (V-por decidir): siete días naturales. Constante declarada, no
 *    regla: cuando Dirección decida, es un dato con vigencia como la tasa y el tope.
 */

/** V-por decidir: cuántos días naturales vale una autorización antes de caducar sin entregarse. */
export const VIGENCIA_DE_AUTORIZACION_DIAS = 7;

export type MotivoDeNoAutorizar = 'no_por_autorizar' | 'autoriza_quien_pidio' | 'primer_abono_paso' | 'pasa_del_fondo';

/**
 * El día de hoy en México para un instante. ⚠️ México no tiene horario de verano desde octubre de
 * 2022: la hora del centro es UTC-6 todo el año. Si eso cambia, esta función y `inicioDelDiaMx` cambian.
 */
export function hoyMxDe(ahora: Date): string {
  return new Date(ahora.getTime() - 6 * 3_600_000).toISOString().slice(0, 10);
}

/** El primer instante de un día de México (`YYYY-MM-DD`), en UTC. */
export function inicioDelDiaMx(dia: string): Date {
  return new Date(`${dia}T06:00:00.000Z`);
}

/**
 * Desde qué sábado cuenta el ciclo abierto: el sábado siguiente al cierre del ciclo anterior. Sin
 * ciclo anterior, `null`: el ciclo cuenta desde que la Suite registra.
 */
export function inicioDelCiclo(cierres: readonly { lastDeductionOn: string }[], abierto: { lastDeductionOn: string }): string | null {
  const previo = cierres
    .map((c) => c.lastDeductionOn)
    .filter((d) => d < abierto.lastDeductionOn)
    .sort()
    .pop();
  if (!previo) return null;
  const d = new Date(`${previo}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}

export type ResultadoDeAutorizacion =
  | { ok: true; venceEl: Date }
  | { ok: false; motivo: MotivoDeNoAutorizar; razon: string };

/** Lo que el fondo tiene para prestar hoy, en centavos. Puede ser negativo: el libro lo dice como es. */
export function disponibleDelFondo(x: { ahorradoMinor: bigint; abonadoMinor: bigint; prestadoMinor: bigint }): bigint {
  return x.ahorradoMinor + x.abonadoMinor - x.prestadoMinor;
}

/** «$12,345.67», para las frases del dominio. La pantalla tiene su propio formato. */
function pesos(minor: bigint): string {
  const neg = minor < 0n;
  const v = neg ? -minor : minor;
  const enteros = (v / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}$${enteros}.${(v % 100n).toString().padStart(2, '0')}`;
}

/**
 * Revisa si `quien` puede autorizar el préstamo ahora. No escribe: dice hasta cuándo valdría.
 * El orden importa: primero el estado (lo que ya pasó), después quién, al final el dinero.
 */
export function revisarAutorizacion(
  p: { folio: string; estado: string; pedidoPor: string; importeMinor: bigint; primerAbono: string },
  ctx: { quien: string; ahora: Date; disponibleMinor: bigint },
): ResultadoDeAutorizacion {
  if (p.estado !== 'por_autorizar') {
    return { ok: false, motivo: 'no_por_autorizar', razon: `El préstamo ${p.folio} ya no está por autorizar.` };
  }
  if (p.pedidoPor === ctx.quien) {
    return { ok: false, motivo: 'autoriza_quien_pidio', razon: 'Quien pidió el préstamo no lo puede autorizar: lo autoriza otra persona.' };
  }
  if (p.primerAbono <= hoyMxDe(ctx.ahora)) {
    return {
      ok: false, motivo: 'primer_abono_paso',
      razon: `El primer abono era el ${p.primerAbono} y el dinero no ha salido. Cancela el préstamo y pide otro con otro calendario.`,
    };
  }
  if (p.importeMinor > ctx.disponibleMinor) {
    const hay = ctx.disponibleMinor > 0n ? `hay ${pesos(ctx.disponibleMinor)}` : 'no hay dinero disponible';
    return { ok: false, motivo: 'pasa_del_fondo', razon: `En el fondo ${hay}, y el préstamo es de ${pesos(p.importeMinor)}.` };
  }
  const aLosDias = new Date(ctx.ahora.getTime() + VIGENCIA_DE_AUTORIZACION_DIAS * 86_400_000);
  const alAbono = inicioDelDiaMx(p.primerAbono);
  return { ok: true, venceEl: aLosDias < alAbono ? aLosDias : alAbono };
}
