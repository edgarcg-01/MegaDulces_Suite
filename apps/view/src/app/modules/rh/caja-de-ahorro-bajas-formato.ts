import type { BajaHttp, BandejaDeBajasHttp } from '@megadulces/contracts';
import { pesos } from './caja-de-ahorro-formato';
import { fechaLarga } from './caja-de-ahorro-reglas-formato';
import type { MetricStripItem } from '../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CAH.1.1c]` Lo que la pantalla «Bajas por entregar» calcula sin red: cómo se dice cada liquidación,
 * por qué todavía no se entrega y la tira de cifras. El servidor revisa todo otra vez: aquí se previene
 * el clic inútil, no se decide.
 */

const cero = (c: string | null | undefined) => !c || BigInt(c) === 0n;

/** Lo que se le transfiere, en centavos, o `null` si todavía no se puede calcular. */
export function aEntregar(b: BajaHttp): string | null {
  return b.liquidacion?.aEntregarMinor ?? null;
}

/** Si al entregar sale dinero (pide cuenta y referencia) o sólo se registra. */
export function saleDinero(b: BajaHttp): boolean {
  return !!b.liquidacion && !cero(b.liquidacion.aEntregarMinor);
}

/**
 * La liquidación en una frase, en el orden en que se hace: su ahorro, lo que paga de su préstamo, lo
 * que se le transfiere y lo que falta (con quién lo cubre).
 */
export function liquidacionEnPalabras(b: BajaHttp): string {
  const l = b.liquidacion;
  if (!l) return 'Todavía no se puede calcular: ' + (b.bloqueo?.razon ?? 'falta información.');
  const partes = [`Ahorró ${pesos(l.ahorroMinor)}, sin intereses.`];
  if (b.prestamo && !cero(l.compensadoMinor)) {
    partes.push(`De ahí se cobran ${pesos(l.compensadoMinor)} de su préstamo ${b.prestamo.folio}${cero(l.faltaMinor) ? ', que queda saldado' : ''}.`);
  }
  partes.push(cero(l.aEntregarMinor) ? 'No se le transfiere nada.' : `Se le transfieren ${pesos(l.aEntregarMinor)} a su cuenta de nómina.`);
  if (b.prestamo && !cero(l.faltaMinor)) {
    partes.push(`Faltan ${pesos(l.faltaMinor)}: los descuenta Nóminas de su finiquito y, si no alcanza, al aval, ${b.prestamo.avalNombre} (${b.prestamo.avalCodigo}).`);
  }
  return partes.join(' ');
}

/** Por qué no se puede entregar desde aquí, o `null` si ya se puede. */
export function porQueNoSeEntregaLaBaja(b: BajaHttp): string | null {
  // `[CAH.1.7]` Con su efectivo en la caja, se entrega desde la caja de efectivo, no desde aquí.
  if (b.efectivoEnLaCaja) return 'Su efectivo está en la caja: entrégalo desde la caja de efectivo de Entregar préstamos.';
  if (b.bloqueo) return b.bloqueo.razon;
  if (!b.liquidacion) return 'Todavía no se puede calcular su liquidación.';
  if (!b.puedoEntregar) return 'Tú registraste esta baja: la entrega otra persona de Tesorería.';
  return null;
}

/** El texto del botón: lo que de verdad pasa al darle clic. */
export function accionDeLaBaja(b: BajaHttp): string {
  return saleDinero(b) ? 'Entregar' : 'Registrar liquidación';
}

/** Cómo quedó una liquidación entregada o cancelada, para la lista de los últimos días. */
export function desenlaceDeLaBaja(b: BajaHttp): string {
  if (b.estado === 'cancelado') return `Cancelada${b.canceladaPor ? ` por ${b.canceladaPor}` : ''}: ${b.motivoDeCancelacion ?? 'sin motivo'}. No salió dinero.`;
  if (b.medio === 'transferencia') {
    // [CAH.1.8] Se confirma con el estado de cuenta en «Entregar préstamos», con la misma regla que el préstamo.
    return `Transferida desde ${b.cuentaNombre ?? 'una cuenta de la empresa'}, referencia ${b.referencia ?? '—'}. `
      + (b.confirmadaEnElBanco
        ? `Confirmada en el banco el ${fechaLarga(b.confirmadaEnElBanco)}.`
        : 'Falta confirmarla con el estado de cuenta, en Entregar préstamos.');
  }
  if (b.medio === 'efectivo') {
    return `En efectivo desde la caja de la caja de ahorro, con testigo ${b.testigo ?? 'que ya no existe'}${b.motivoDelEfectivo ? `: ${b.motivoDelEfectivo}` : ''}.`;
  }
  return 'No salió dinero: su ahorro pagó su préstamo.';
}

export function cifrasDeBajas(b: BandejaDeBajasHttp | null): MetricStripItem[] {
  if (!b) return [];
  const listas = b.porEntregar.filter((x) => !porQueNoSeEntregaLaBaja({ ...x, puedoEntregar: true }));
  const esperan = b.porEntregar.length - listas.length;
  const total = b.porEntregar.reduce((s, x) => s + (x.liquidacion ? BigInt(x.liquidacion.aEntregarMinor) : 0n), 0n);
  const faltan = b.porEntregar.filter((x) => x.liquidacion && !cero(x.liquidacion.faltaMinor)).length;
  return [
    { label: 'Por entregar', value: b.porEntregar.length, format: 'number',
      sub: b.porEntregar.length ? `${listas.length} ${listas.length === 1 ? 'lista' : 'listas'} · ${esperan} ${esperan === 1 ? 'espera' : 'esperan'}` : 'nada pendiente' },
    { label: 'Se les transfiere', value: pesos(total.toString()), format: 'text',
      sub: 'desde la cuenta de la empresa; el fondo lo devuelve en el envío' },
    { label: 'Con deuda que su ahorro no cubre', value: faltan, format: 'number', tone: faltan ? 'warn' : 'default',
      sub: faltan ? 'avisar a Nóminas: finiquito y aval' : 'ninguna' },
  ];
}

/** «Baja del 26 de noviembre de 2022». */
export function bajaEnPalabras(b: BajaHttp): string {
  return `Baja del ${fechaLarga(b.leftOn)}`;
}
