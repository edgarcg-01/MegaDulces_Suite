/**
 * `[CAH.2.4]` — **Cuánto lleva cada socio en el libro, y si cuadra.** Módulo PURO: recibe lo que la
 * base ya sumó y decide los tres controles de la ley 4. No toca la base ni el reloj.
 *
 * ── Qué es y qué NO es esta cifra ──────────────────────────────────────────────────────────────
 * Es lo **registrado en el libro de la Suite**: cada semana que Tesorería registró, menos las que se
 * deshicieron. ⛔ NO es el saldo del fondo de la persona:
 *   · el libro ve entrar el descuento, pero todavía no ve la entrega (`[CAH.1.1c]`) ni el
 *     rendimiento del fondo (hecho 114);
 *   · la cuenta del préstamo sólo junta ABONOS (`057`): el otorgamiento no se registra todavía
 *     (`[CAH.1.4]`), así que su número es «abonado», jamás «debe» (hecho 107);
 *   · el fondo está debiendo todo lo retenido porque el envío al banco tampoco se registra todavía
 *     (`[CAH.1.1b]`).
 * Por eso ningún campo se llama «saldo» (ley 12: ningún rótulo dice algo distinto de lo que muestra).
 *
 * ── Los tres controles (ley 4) ─────────────────────────────────────────────────────────────────
 *   1. **La cuenta contra sus asientos**: lo que dice la cuenta de cada persona contra la suma de
 *      sus asientos vivos. Si difieren, alguien escribió en la cuenta por fuera del acto.
 *   2. **La suma cero**: lo de todas las personas más el fondo. Sólo vale mientras el fondo no tenga
 *      otro movimiento que las semanas y sus reversas; si lo tiene, se DECLARA que no aplica, no se
 *      pinta verde.
 *   3. **El testigo externo**: lo registrado contra lo que el recibo descontó en esas mismas semanas.
 *      Si el recibo cambió después de registrar, sale aquí con la diferencia.
 */

export interface PersonaDelLibro {
  employeeCode: string;
  nombre: string;
  /** Lo que dice la cuenta `AHORRO:` (centavos). */
  ahorroEnCuenta: bigint;
  /** Lo que dice la cuenta `PRESTAMO_AHORRO:` (centavos; positivo = lo abonado mientras no haya otorgamiento). */
  prestamoEnCuenta: bigint;
  /** La suma de los asientos vivos de ahorro (`056`). */
  ahorroEnAsientos: bigint;
  /** La suma de los asientos vivos de préstamo (`057`). */
  prestamoEnAsientos: bigint;
  /** `[CAH.1.1c]` Lo que su liquidación de baja movió en su cuenta de ahorro (negativo: salió). */
  ahorroEnBaja?: bigint;
  /** `[CAH.1.1c]` Lo que su liquidación cobró de su ahorro para su préstamo. */
  prestamoEnBaja?: bigint;
  /** `[CAH.1.5]` Lo que el cierre del ciclo movió en su cuenta de ahorro: su parte (+) y lo que se le entregó o se cobró (−). */
  ahorroEnCierre?: bigint;
  /** `[CAH.1.5]` Lo que el cierre cobró de su ahorro y su parte para su préstamo. */
  prestamoEnCierre?: bigint;
  /** Lo que el recibo descontó (056 + 057) en las semanas y conceptos que tienen asiento vivo. */
  enRecibo: bigint;
  semanas: number;
  ultimaSemana: string | null;
}

export interface Control {
  /** `null` = no aplica, y `explicacion` dice por qué. Nunca se pinta verde lo que no se midió. */
  cuadra: boolean | null;
  diferencia: bigint;
  explicacion: string;
}

export interface PersonaCuadrada extends PersonaDelLibro {
  cuadraConAsientos: boolean;
  cuadraConRecibo: boolean;
  /** Lo registrado menos lo que el recibo descontó. Positivo = el libro tiene de más. */
  diferenciaConRecibo: bigint;
}

export interface CuadreDelLibro {
  personas: PersonaCuadrada[];
  ahorrado: bigint;
  abonadoAlPrestamo: bigint;
  /** Lo que la empresa retuvo de la nómina y el libro no ve enviado al banco. */
  retenidoNoEnviado: bigint;
  /** `[CAH.1.1b]` Lo que el libro ve enviado al fondo por el banco (envíos vivos). */
  enviadoAlFondo: bigint;
  controles: { cuentasContraAsientos: Control; sumaCero: Control; reciboContraLibro: Control };
}

const pesos = (c: bigint): string => {
  const neg = c < 0n;
  const s = (neg ? -c : c).toString().padStart(3, '0');
  return `${neg ? '-' : ''}$${s.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${s.slice(-2)}`;
};

/**
 * Decide los tres controles.
 *
 * @param fondoEnCuenta lo que dice `FONDO_CAJA_AHORRO` (negativo = lo que se le debe al fondo).
 * @param movimientosAjenosDelFondo cuántas líneas del fondo NO son una semana, un envío ni la reversa de uno.
 * @param movidoEnCierre `[CAH.1.5]` lo que el reparto (−) y las entregas del cierre (+) movieron en el fondo.
 * @param regresoDelFondo `[CAH.1.5]` el saldo de `FONDO_CAJA_AHORRO_REGRESO`.
 * @param enviadoAlFondo `[CAH.1.1b]` lo que los envíos vivos sacaron por el banco. ⭐ Sin contarlo, el
 *   primer envío volvería «no aplica» la suma cero: el fondo dejaría de ser el espejo de las
 *   personas justo cuando por fin se puede comparar contra el banco.
 */
export function cuadrarLibro(
  personas: readonly PersonaDelLibro[], fondoEnCuenta: bigint, movimientosAjenosDelFondo: number,
  enviadoAlFondo = 0n,
  pagadoEnBajas = 0n,
  movidoEnCierre = 0n,
  regresoDelFondo = 0n,
): CuadreDelLibro {
  let ahorrado = 0n, abonado = 0n, difAsientos = 0n, difRecibo = 0n, enAsientos = 0n;
  let noCuadranAsientos = 0, noCuadranRecibo = 0;

  const cuadradas: PersonaCuadrada[] = personas.map((p) => {
    const cuenta = p.ahorroEnCuenta + p.prestamoEnCuenta;
    const asientos = p.ahorroEnAsientos + p.prestamoEnAsientos;
    // La liquidación de baja también es un acto: la cuenta cuadra contra sus semanas MÁS su baja. El
    // recibo, en cambio, sólo se compara contra las semanas, que es lo que él descontó.
    // `[CAH.1.5]` El cierre del ciclo, igual: su parte, lo entregado y lo cobrado son actos.
    const enBaja = (p.ahorroEnBaja ?? 0n) + (p.prestamoEnBaja ?? 0n) + (p.ahorroEnCierre ?? 0n) + (p.prestamoEnCierre ?? 0n);
    const conAsientos = p.ahorroEnCuenta === p.ahorroEnAsientos + (p.ahorroEnBaja ?? 0n) + (p.ahorroEnCierre ?? 0n)
      && p.prestamoEnCuenta === p.prestamoEnAsientos + (p.prestamoEnBaja ?? 0n) + (p.prestamoEnCierre ?? 0n);
    const diferenciaConRecibo = asientos - p.enRecibo;
    ahorrado += p.ahorroEnCuenta;
    abonado += p.prestamoEnCuenta;
    enAsientos += asientos + enBaja;
    difAsientos += cuenta - asientos - enBaja;
    difRecibo += diferenciaConRecibo;
    if (!conAsientos) noCuadranAsientos += 1;
    if (diferenciaConRecibo !== 0n) noCuadranRecibo += 1;
    return { ...p, cuadraConAsientos: conAsientos, cuadraConRecibo: diferenciaConRecibo === 0n, diferenciaConRecibo };
  });

  const enCuentas = ahorrado + abonado;
  // El fondo queda en «lo que se le debe» más «lo que ya salió»: fondo = −personas + enviado.
  const fondo = fondoEnCuenta - enviadoAlFondo;
  const sumaCero: Control = movimientosAjenosDelFondo > 0
    ? {
      cuadra: null, diferencia: enCuentas + fondo,
      explicacion: `no aplica: el fondo tiene ${movimientosAjenosDelFondo} movimiento(s) que no son semanas ni envíos de caja de ahorro, así que ya no tiene por qué ser el espejo de las personas`,
    }
    : {
      cuadra: enCuentas + fondo === 0n, diferencia: enCuentas + fondo,
      explicacion: enCuentas + fondo === 0n
        ? `lo de las personas (${pesos(enCuentas)}) es exactamente lo que el fondo debe más lo que ya se le envió`
        : `lo de las personas (${pesos(enCuentas)}) y lo que el fondo debe más lo enviado (${pesos(-fondo)}) difieren en ${pesos(enCuentas + fondo)}`,
    };

  return {
    personas: cuadradas,
    ahorrado,
    abonadoAlPrestamo: abonado,
    // `[CAH.1.1c]` Lo pagado en bajas también movió el fondo; lo retenido sin enviar es sólo semanas − envíos.
    // `[CAH.1.5]` Y el cierre: el reparto y lo entregado movieron el fondo, y lo que el fondo regresó a la
    // empresa (`FONDO_CAJA_AHORRO_REGRESO`, negativo mientras no se entrega) también lo tiene ella.
    retenidoNoEnviado: -(fondoEnCuenta - pagadoEnBajas - movidoEnCierre) - regresoDelFondo,
    enviadoAlFondo,
    controles: {
      cuentasContraAsientos: {
        cuadra: noCuadranAsientos === 0, diferencia: difAsientos,
        explicacion: noCuadranAsientos === 0
          ? `las cuentas de las personas suman lo mismo que sus asientos vivos (${pesos(enAsientos)})`
          : `${noCuadranAsientos} persona(s) tienen en su cuenta otra cosa que la suma de sus asientos: alguien escribió por fuera del acto`,
      },
      sumaCero,
      reciboContraLibro: {
        cuadra: noCuadranRecibo === 0, diferencia: difRecibo,
        explicacion: noCuadranRecibo === 0
          ? 'cada semana registrada coincide con lo que el recibo descontó'
          : `${noCuadranRecibo} persona(s) tienen registrado otro importe que el que el recibo descontó esas semanas: el recibo cambió después de registrar`,
      },
    },
  };
}
