/**
 * `[PGP.260]` R1 — **Un pago ya pagado que el banco devolvió.** Hasta aquí un pago ejecutado sólo podía «Avisar»: si el
 * SPEI regresaba, la Suite lo seguía dando por pagado, seguía restándolo de su factura (`[PGP.206]`: su `X-D-26`
 * cancelado ya no está en Kepler) y la factura no se podía volver a programar. Caso del 8-dic (sucursal 08): la
 * devolución «DEV.SPEICUENTA CANCELADA REFERENCIA: 081226» llegó el mismo día; Tesorería canceló el `X-D-26` en Kepler y
 * la Suite no la dejaba tomar.
 *
 * **D1 (propuesta de Francisco, validada por Edgar el 2026-12-14): lo prueba la devolución en el banco; sin ella, se
 * niega.** La devolución tiene que ser DE ESTA SALIDA, uno a uno:
 *  · misma cuenta, mismo importe, de 0 a 3 días después de la salida (la ventana de `sqlLibroNoDevuelta`);
 *  · si trae referencia (Banorte «REFERENCIA: n», Santander y Bajío «DEVUELTO<banco>/n»), entre las salidas del mismo
 *    importe de esa cuenta en los 3 días anteriores a la devolución sólo la de este pago la lleva en su concepto;
 *  · si no la trae, la de este pago es la ÚNICA salida de ese importe en esa ventana;
 *  · y ningún otro pago ya la usó para marcarse rebotado. Marcado, esa devolución es de ESA salida también para las demás
 *    reglas (`sqlNoEsDeOtraSalida`): el reenvío del mismo día y mismo importe deja de leerse como devuelto.
 * Medido en prod el 2026-12-14 (sólo lectura, libro desde el 1-sep): 11 de 29 devoluciones tienen dos salidas o más del
 * mismo importe en su ventana. Con la referencia, las 4 de Santander con dos candidatas quedan en una. La «referencia» de
 * Banorte es la FECHA (`081226` = 8-dic-26): sola no separa dos SPEI del mismo día, por eso también exige una sola. Y
 * el pago partido del 25-nov, que la regla de importe daba por devuelto, aquí se niega: la referencia de la devolución
 * es de otra salida.
 *
 * **D2: el `X-D-26` que la Suite escribió ya está cancelado en Kepler** — TODOS, si el pago se escribió en varios (P7). Sin
 * documento ligado, sus facturas no tienen en Kepler un pago vivo. La Suite no escribe en Kepler hasta R2.
 *
 * **R1.1: si el importe volvió a salir y no regresó, no se marca** (2026-12-15). El primer pago que se iba a marcar ya se
 * había reenviado el mismo día desde otra cuenta: marcarlo dejaba libre una factura pagada. Es la regla con la que «Mover»
 * se niega (`[PGP.199]`), preguntada antes de marcar y antes que Kepler: pedir que se cancele el `X-D-26` de un pago reenviado deja su factura debiéndose.
 * Medido en prod (sólo lectura): de 43 salidas devueltas desde el 1-sep, 39 tienen otra salida de ese importe que no regresó
 * (cota alta: incluye traspasos redondos). Por eso el importe solo no liga nada: se dice y decide una persona.
 *
 * **Lo que la Suite todavía no sabe regresar, se niega** (revisión del PR, 2026-12-14): un cargo de contrato (al moverlo,
 * `cerrarCargosCobrados` lo volvería a ligar con la misma salida devuelta) y un gasto que ya ejerció su partida del
 * presupuesto (no hay movimiento inverso, y el pago movido la ejercería otra vez).
 *
 * **R1.3 (Francisco, 2026-12-23): se mandó a otra cuenta y quien lo recibió lo devolvió.** El banco lo registra como un
 * abono cualquiera, días después: ninguna regla lo puede afirmar sola. Sólo cuando no hay devolución del banco, la Suite
 * enseña los abonos de ese importe exacto en esa cuenta y una persona dice cuál es, con su motivo. Todo lo demás se niega
 * igual (Kepler, reenvío, contrato, presupuesto, partido), y el pago movido va sin la cuenta destino equivocada.
 *
 * **R1.4 (Edgar, 2026-12-29): también el que se marcó pagado con su comprobante.** No tiene salida ligada, porque el banco la
 * devolvió antes de que se ligara: se busca al preguntar (`salida-del-comprobante.ts`) y todo lo demás se pide igual.
 *
 * Funciones puras: las consultas viven en `pago-rebotado.sql.ts` y la transición en `PaymentCalendarService.fail`.
 */

import type { SalidaQueLoPago } from './salio-antes-de-cambiar';

/** El evento de la bitácora; su `detail.banco.devolucion.id` hace la devolución de UNA sola salida y de UN solo pago. */
export const EVENTO_REBOTADO = 'rebotado';

/** Una salida o una devolución del estado de cuenta (`finance.bank_movements`). Fecha `YYYY-MM-DD`. */
export interface MovimientoDelBanco {
  id: string;
  fecha: string;
  importe: number;
  concepto: string | null;
}

/** Una devolución candidata: misma cuenta, mismo importe, de 0 a 3 días después de la salida. */
export interface DevolucionCandidata extends MovimientoDelBanco {
  /** El pago que ya se marcó rebotado con esta devolución, o null. */
  reclamada_por: string | null;
}

/** Hasta cuántos días después de la salida se ofrece un abono como el dinero que regresó. */
export const DIAS_DEL_DEPOSITO = 60;

/** R1.3: un abono de ese importe en esa cuenta, que una persona puede elegir. `contraparte`: quién lo mandó, según la descarga. */
export interface DepositoCandidato extends MovimientoDelBanco { contraparte: string | null }

/** El abono elegido, leído como la devolución de la salida; null si ya no es uno de los que se ofrecen. Pura. */
export function devolucionPorDeposito(automatica: DevolucionDelPago, depositos: readonly DepositoCandidato[], id: string): DevolucionDelPago | null {
  if (automatica.estado !== 'sin_devolucion') return null;
  const d = depositos.find((x) => x.id === id);
  return d ? { estado: 'devuelta', devolucion: { ...d, reclamada_por: null }, referencia: null, causa: null } : null;
}

export type DevolucionDelPago =
  | { estado: 'devuelta'; devolucion: DevolucionCandidata; referencia: string | null; causa: string | null }
  | { estado: 'sin_devolucion' }
  | { estado: 'ambigua'; devolucion: DevolucionCandidata; salidas: number }
  | { estado: 'de_otra_salida'; devolucion: DevolucionCandidata; referencia: string }
  | { estado: 'ya_usada'; devolucion: DevolucionCandidata; pago: string };

/** Lo que Kepler tiene del pago que la Suite escribió (`kepler_payment_*`). */
export type KeplerDelPago =
  | { estado: 'sin_documento' }
  | { estado: 'escribiendo' }
  | { estado: 'cancelado'; documento: string }
  | { estado: 'vivo'; documento: string }
  | { estado: 'no_se_ve'; documento: string }
  /** Sin documento ligado, pero Kepler tiene un pago vivo de sus facturas (alguien lo capturó a mano). */
  | { estado: 'sin_ligar'; documento: string };

/** Lo que se sabe del pago para decidir. */
export interface PagoParaRebotar {
  status: string;
  /** Lo probó una salida del banco (`paid_bank_movement_id`) o, R1.4, se encontró la de su comprobante. */
  probado_por_el_banco: boolean;
  /** R1.4: se marcó con su comprobante y no se sabe cuál fue su salida; por qué, en palabras de Tesorería. */
  sin_salida_del_comprobante?: string | null;
  /** Salió en varias transferencias (`detail.banco.grupo` de su bitácora). */
  partido: boolean;
  /** Lo cobra el banco por un contrato de cargo (`financial_commitments.contract_line_id`). */
  de_contrato: boolean;
  /** Es un gasto con partida del presupuesto: pagarlo la ejerció. */
  ejercio_presupuesto: boolean;
}

const DIA_MS = 86_400_000;
const sumarDias = (fecha: string, dias: number): string =>
  new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10);

/**
 * El número que la devolución dice de la salida original: Banorte «REFERENCIA: 081226», Santander y Bajío
 * «SPEI DEVUELTOSANTANDER/0038000000 …». Null si no trae (BBVA «DEV. DEPOSITO ELECTRONICO», capturas a mano).
 */
export function referenciaDeLaDevolucion(concepto: string | null): string | null {
  const c = (concepto ?? '').toUpperCase();
  return /REFERENCIA:? *(\d{4,})/.exec(c)?.[1] ?? /DEVUELTO *[A-Z ]*\/(\d{4,})/.exec(c)?.[1] ?? null;
}

/** La causa que escribe Banorte entre «DEV.SPEI» y «REFERENCIA» («CUENTA CANCELADA»), o null. */
export function causaDeLaDevolucion(concepto: string | null): string | null {
  const m = /DEV[. ]{1,2}SPEI *(.*?) *(IN)?REFERENCIA/i.exec(concepto ?? '');
  const causa = m?.[1]?.trim();
  return causa ? causa : null;
}

/** La devolución dice que la cuenta destino ya no existe: moverlo a la misma cuenta volvería a rebotar. */
export function esCuentaCancelada(concepto: string | null): boolean {
  return /CUENTA CANCELADA/i.test(concepto ?? '');
}

/**
 * ¿Cuál de las devoluciones es de ESTA salida? `devoluciones`: las candidatas (misma cuenta, mismo importe, de 0 a 3
 * días después). `salidas`: las salidas de esa cuenta por ese importe de 3 días antes a 3 días después de la de este
 * pago, ella incluida.
 */
export function devolucionDelPago(
  salida: MovimientoDelBanco, devoluciones: DevolucionCandidata[], salidas: MovimientoDelBanco[],
): DevolucionDelPago {
  const enVentana = devoluciones
    .filter((d) => d.importe === salida.importe && d.fecha >= salida.fecha && d.fecha <= sumarDias(salida.fecha, 3))
    .sort((a, b) => (a.fecha === b.fecha ? a.id.localeCompare(b.id) : a.fecha.localeCompare(b.fecha)));
  if (!enVentana.length) return { estado: 'sin_devolucion' };
  const libres = enVentana.filter((d) => !d.reclamada_por);
  if (!libres.length) return { estado: 'ya_usada', devolucion: enVentana[0], pago: enVentana[0].reclamada_por! };

  const lectura = libres.map((d) => {
    const candidatas = salidas.filter((s) => s.importe === d.importe && s.fecha >= sumarDias(d.fecha, -3) && s.fecha <= d.fecha);
    if (!candidatas.some((s) => s.id === salida.id)) candidatas.push(salida);
    const referencia = referenciaDeLaDevolucion(d.concepto);
    const quedan = referencia ? candidatas.filter((s) => (s.concepto ?? '').toUpperCase().includes(referencia)) : candidatas;
    return { d, referencia, quedan, esDeEsta: quedan.length === 1 && quedan[0].id === salida.id };
  });
  // Dos que apuntan sólo a esta salida (la que cargó el banco y la que se capturó a mano en el libro) son el mismo
  // regreso: se toma la que trae referencia (la del banco, que también dice la causa), y si ninguna, la primera.
  const todasDeEsta = lectura.filter((l) => l.esDeEsta);
  const deEsta = todasDeEsta.find((l) => l.referencia) ?? todasDeEsta[0];
  if (deEsta) return { estado: 'devuelta', devolucion: deEsta.d, referencia: deEsta.referencia, causa: causaDeLaDevolucion(deEsta.d.concepto) };
  const primera = lectura[0];
  if (primera.referencia && !primera.quedan.some((s) => s.id === salida.id)) {
    return { estado: 'de_otra_salida', devolucion: primera.d, referencia: primera.referencia };
  }
  return { estado: 'ambigua', devolucion: primera.d, salidas: primera.quedan.length };
}

/** `XD2601` → tipo 26, serie 1 (como lo arma `ligar` del worker). Null si no es un prefijo de pago de Kepler. */
export function tipoYSerieDelPrefijo(prefijo: string | null): { tipo: number; serie: number } | null {
  const m = /^XD(\d{2})(\d{2})$/.exec((prefijo ?? '').trim());
  return m ? { tipo: Number(m[1]), serie: Number(m[2]) } : null;
}

const pesos = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** «8 de diciembre», como lo lee Tesorería (la fecha llega `YYYY-MM-DD`). */
const dia = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * Por qué NO se puede marcar rebotado, en palabras de Tesorería, o null si sí. El orden es el de lo que la persona
 * puede resolver: primero lo que no depende de ella, al final Kepler, que sí.
 */
export function motivoParaNoRebotar(
  pago: PagoParaRebotar, devolucion: DevolucionDelPago, kepler: KeplerDelPago, otraSalida: SalidaQueLoPago | null = null,
): string | null {
  if (pago.status !== 'executed') return 'Sólo un pago ya pagado se marca aquí como devuelto por el banco.';
  if (!pago.probado_por_el_banco) {
    return pago.sin_salida_del_comprobante ?? 'A este pago no lo probó una salida del banco ni un comprobante: la Suite no tiene contra qué buscar la devolución.';
  }
  if (pago.partido) return 'Este pago salió en varias transferencias y aquí sólo se marca el de una sola: pide a Sistemas que lo revise.';
  if (pago.de_contrato) return 'Es un cargo de contrato, que cobra el banco: su devolución todavía no se marca aquí. Pide a Sistemas que lo revise.';
  if (pago.ejercio_presupuesto) return 'Este pago ya ejerció su partida del presupuesto y la Suite todavía no sabe regresarla: pide a Sistemas que lo revise.';
  switch (devolucion.estado) {
    case 'sin_devolucion':
      return 'El banco no muestra una devolución de esta salida (misma cuenta, mismo importe, hasta 3 días después). Si el dinero ya regresó, espera a que se cargue el estado de cuenta.';
    case 'ya_usada':
      return `La devolución del ${dia(devolucion.devolucion.fecha)} ya se usó para marcar otro pago como rebotado.`;
    case 'de_otra_salida':
      return `La devolución del ${dia(devolucion.devolucion.fecha)} trae la referencia ${devolucion.referencia} y la salida de este pago no la lleva: es de otra salida.`;
    case 'ambigua':
      return `Hay ${devolucion.salidas > 1 ? devolucion.salidas : 'varias'} salidas de ${pesos(devolucion.devolucion.importe)} en esa cuenta y la devolución del ${dia(devolucion.devolucion.fecha)} no dice cuál regresó.`;
    case 'devuelta':
      break;
  }
  if (otraSalida) {
    const loDeKepler = kepler.estado === 'vivo' ? `; su X-D-26 ${kepler.documento} sigue vivo en Kepler: no lo canceles sin volver a capturarlo con la cuenta de la que salió`
      : kepler.estado === 'cancelado' ? `; su X-D-26 ya se canceló, así que falta volver a capturar el pago en Kepler` : '';
    return `El banco lo devolvió, pero ese importe volvió a salir el ${dia(otraSalida.fecha)} (${otraSalida.cuenta}, ${pesos(Number(otraSalida.importe))}) y no regresó. `
      + `Si es el reenvío, la factura ya está pagada: no lo marques${loDeKepler}. Si esa salida es de otro pago, pide a Sistemas que lo revise.`;
  }
  switch (kepler.estado) {
    case 'escribiendo':
      return 'La Suite está escribiendo este pago en Kepler o no supo si quedó: revisa Kepler y vuelve a intentar en unos minutos.';
    case 'vivo':
      return `En Kepler sigue vivo el X-D-26 ${kepler.documento}. Cancélalo primero en Kepler; la Suite lo ve en unos minutos.`;
    case 'no_se_ve':
      return `La Suite no encuentra el X-D-26 ${kepler.documento} en Kepler: no puede confirmar que esté cancelado.`;
    case 'sin_ligar':
      return `Kepler tiene vivo un pago de estas facturas que la Suite no ligó: ${kepler.documento}. Si es el de este pago, cancélalo primero en Kepler; si es de otro, pide a Sistemas que lo revise.`;
    case 'sin_documento':
    case 'cancelado':
      return null;
  }
}
