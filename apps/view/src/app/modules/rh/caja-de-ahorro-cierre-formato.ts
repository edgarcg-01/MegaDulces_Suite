/**
 * `[CAH.1.5]` Lo que la pantalla «Cierre del ciclo» dice en palabras. Puro: se prueba sin la pantalla.
 */
import type { CierreHttp, RenglonDelCierreHttp, VistaDelCierreHttp } from '@megadulces/contracts';
import { pesos } from './caja-de-ahorro-formato';
import { aCentavos } from './sueldo-formato';
import { faltaEnLaReferencia } from './caja-de-ahorro-entregar-formato';
import { fechaLarga } from './caja-de-ahorro-reglas-formato';


export type AccionDelCierre = 'abrir' | 'autorizar' | 'regreso' | 'entregar' | null;

export interface LoQueSigue {
  /** El estado en una frase. */
  readonly estado: string;
  /** Lo que toca ahora y a quién. */
  readonly texto: string;
  /** La acción principal que puede hacer ESTA persona, o `null`. */
  readonly accion: AccionDelCierre;
  readonly tono: 'ok' | 'espera' | 'alarma';
}

/** El estado del cierre y lo que sigue, para quien mira con sus llaves. */
export function loQueSigue(v: VistaDelCierreHttp | null, llaves: { entregar: boolean; autorizar: boolean }): LoQueSigue {
  if (!v) return { estado: '', texto: '', accion: null, tono: 'espera' };
  if (!v.ciclo) return { estado: 'Sin ciclo por cerrar', texto: v.bloqueo?.razon ?? 'No hay un ciclo registrado.', accion: null, tono: 'espera' };
  const c = v.cierre;
  if (!c) {
    if (v.bloqueo) return { estado: 'Todavía no se puede cerrar', texto: v.bloqueo.razon, accion: null, tono: 'espera' };
    return {
      estado: 'Listo para cerrar',
      texto: llaves.entregar
        ? 'Captura el saldo del estado de cuenta del fondo al corte: con él la Suite calcula cuánto rindió y cuánto le toca a cada socio.'
        : 'Lo abre Tesorería con el saldo del estado de cuenta del fondo.',
      accion: llaves.entregar ? 'abrir' : null, tono: 'ok',
    };
  }
  switch (c.estado) {
    case 'por_autorizar':
      if (c.cambioDesdeQueSeAbrio) {
        return {
          estado: `${c.folio} por autorizar, pero ya no es lo de hoy`,
          texto: 'Desde que se abrió cambió lo que el fondo tiene o debe (una semana, un préstamo o un envío). Se cancela y se abre otro con los números de hoy.',
          accion: null, tono: 'alarma',
        };
      }
      return {
        estado: `${c.folio} por autorizar`,
        texto: llaves.autorizar && c.puedoAutorizar
          ? 'Revisa el rendimiento y lo de cada socio. Al autorizar se asienta el reparto y ya no se cancela.'
          : llaves.autorizar ? 'Tú lo abriste: lo autoriza otra persona de Finanzas.' : 'Lo autoriza Finanzas.',
        accion: llaves.autorizar && c.puedoAutorizar ? 'autorizar' : null, tono: 'espera',
      };
    case 'autorizado':
      return {
        estado: `${c.folio} autorizado: espera el regreso del fondo`,
        texto: `El fondo tiene que regresar ${pesos(c.regresoMinor)} a la cuenta de la empresa. Cuando llegue, regístralo con su referencia.`,
        accion: llaves.entregar ? 'regreso' : null, tono: 'espera',
      };
    case 'regresado':
      return {
        estado: `${c.folio}: ${c.porEntregar} ${c.porEntregar === 1 ? 'socio' : 'socios'} por entregar`,
        texto: c.puedoEntregar || !llaves.entregar
          ? 'El fondo ya regresó el dinero. Transfiere a cada socio y márcalo en su renglón.'
          : 'Tú autorizaste este cierre: la entrega la hace otra persona de Tesorería.',
        accion: llaves.entregar && c.puedoEntregar ? 'entregar' : null, tono: 'espera',
      };
    case 'entregado':
      return { estado: `${c.folio} entregado`, texto: `Se entregó a todos los socios el ${fechaLarga(c.terminadoEl)}.`, accion: null, tono: 'ok' };
    default:
      return { estado: `${c.folio} cancelado`, texto: c.motivoDeCancelacion ?? '', accion: null, tono: 'espera' };
  }
}

export interface PasoDeLaCuenta { readonly id: string; readonly etiqueta: string; readonly signo: '' | '+' | '−' | '='; readonly minor: string; readonly fuerte?: boolean }

/**
 * La cuenta del rendimiento, renglón por renglón, como se hace a mano: lo que el fondo tiene menos lo
 * ahorrado. Sin cierre, lo que ya se sabe antes del banco.
 */
export function cuentaDelRendimiento(v: VistaDelCierreHttp | null): PasoDeLaCuenta[] {
  if (!v) return [];
  const c = v.cierre;
  if (!c) {
    const a = v.antesDelBanco;
    return [
      { id: 'retenido', etiqueta: 'Lo que la empresa retuvo y no ha enviado al fondo', signo: '+', minor: a.retenidoMinor },
      { id: 'deuda', etiqueta: 'Lo que el fondo le debe a la empresa (préstamos y bajas que adelantó)', signo: '−', minor: a.deudaDelFondoMinor },
      { id: 'cobrable', etiqueta: 'Lo que los socios deben de préstamo y su ahorro cubre', signo: '+', minor: a.cobrableMinor },
      { id: 'ahorrado', etiqueta: 'Lo que ahorraron los socios', signo: '−', minor: a.ahorradoMinor },
    ];
  }
  const r = c.rendimiento;
  return [
    { id: 'banco', etiqueta: `Estado de cuenta del fondo al ${fechaLarga(c.fechaDelEstadoDeCuenta)}`, signo: '', minor: r.saldoDelBancoMinor },
    { id: 'retenido', etiqueta: 'Lo que la empresa retuvo y no ha enviado al fondo', signo: '+', minor: r.retenidoMinor },
    { id: 'deuda', etiqueta: 'Lo que el fondo le debe a la empresa', signo: '−', minor: r.deudaDelFondoMinor },
    { id: 'cobrable', etiqueta: 'Lo que los socios deben de préstamo y su ahorro cubre', signo: '+', minor: r.cobrableMinor },
    { id: 'tiene', etiqueta: 'Lo que el fondo tiene', signo: '=', minor: r.tieneMinor },
    { id: 'ahorrado', etiqueta: 'Lo que ahorraron los socios', signo: '−', minor: r.ahorradoMinor },
    { id: 'rendimiento', etiqueta: 'Rendimiento que se reparte', signo: '=', minor: r.rendimientoMinor, fuerte: true },
  ];
}

/** De dónde sale el rendimiento: lo que explican los préstamos y lo que puso o cobró el banco. */
export function rendimientoExplicado(c: CierreHttp | null): string {
  if (!c) return '';
  const r = c.rendimiento;
  const dif = BigInt(r.diferenciaMinor);
  const partes = [`Los préstamos del ciclo explican ${pesos(r.explicadoMinor)} (interés y cargos).`];
  partes.push(dif === 0n ? 'El banco no puso ni cobró nada más.'
    : dif > 0n ? `El banco puso ${pesos(r.diferenciaMinor)} más (sus intereses, menos comisiones).`
    : `Faltan ${pesos((-dif).toString())} que el banco cobró o que todavía no se cobran.`);
  if (BigInt(r.noRepartibleMinor) > 0n) {
    partes.push(`${pesos(r.noRepartibleMinor)} que los socios deben más allá de su ahorro no se reparten hasta cobrarse (finiquito y aval).`);
  }
  return partes.join(' ');
}

/** Lo de un socio en una frase. */
export function renglonEnPalabras(r: RenglonDelCierreHttp): string {
  const partes = [`Ahorró ${pesos(r.ahorroMinor)} y le tocan ${pesos(r.parteMinor)}.`];
  if (r.prestamo && BigInt(r.compensadoMinor) > 0n) partes.push(`Paga ${pesos(r.compensadoMinor)} de su préstamo ${r.prestamo.folio}.`);
  if (r.prestamo && BigInt(r.faltaMinor) > 0n) {
    partes.push(`Faltan ${pesos(r.faltaMinor)}: Nóminas, y después su aval ${r.prestamo.avalNombre} (${r.prestamo.avalCodigo}).`);
  }
  return partes.join(' ');
}

export function saleDineroAlSocio(r: RenglonDelCierreHttp): boolean {
  return BigInt(r.aEntregarMinor) > 0n;
}

/** El botón del renglón: con dinero, «Entregar»; sin dinero, se registra. */
export function accionDelRenglon(r: RenglonDelCierreHttp): string {
  return saleDineroAlSocio(r) ? 'Entregar' : 'Registrar';
}

/** Cómo se le entregó, en una frase. */
export function entregaEnPalabras(r: RenglonDelCierreHttp): string {
  if (r.estado !== 'entregado') return '';
  if (r.medio === 'efectivo') return `En efectivo desde la caja de la caja de ahorro, con testigo ${r.testigo ?? 'que ya no existe'}`;
  if (r.medio !== 'transferencia') return 'Sin dinero: su ahorro y su parte pagaron su préstamo';
  // [CAH.1.8] Se confirma con el estado de cuenta en «Entregar préstamos», con la misma regla que el préstamo.
  return `Transferencia desde ${r.cuentaNombre ?? 'una cuenta que ya no existe'}, referencia ${r.referencia ?? '—'}; `
    + (r.confirmadaEnElBanco
      ? `confirmada en el banco el ${fechaLarga(r.confirmadaEnElBanco)}`
      : 'falta confirmarla con el estado de cuenta, en Entregar préstamos');
}

/** Qué falta para abrir, o `null`. */
export function faltaParaAbrir(saldo: string, fecha: string, referencia: string, ultimaSemana: string | null, hoy: string): string | null {
  const c = aCentavos(saldo);
  const ref = referencia.trim();
  if (c === null) return 'Escribe el saldo del estado de cuenta, en pesos y centavos.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return 'Escribe la fecha del estado de cuenta.';
  if (ultimaSemana && fecha < ultimaSemana) return `La fecha tiene que ser después de la última semana del ciclo (${fechaLarga(ultimaSemana)}).`;
  if (fecha > hoy) return 'La fecha no puede ser después de hoy.';
  if (ref.length < 4) return 'Escribe de qué estado de cuenta sale (banco, cuenta y periodo).';
  return null;
}

/** Qué falta para registrar el regreso, o `null`. Lo que llegó tiene que ser exactamente lo esperado. */
export function faltaParaRegreso(importe: string, esperadoMinor: string, cuenta: string | null, referencia: string): string | null {
  if (BigInt(esperadoMinor) === 0n) return null;
  const c = aCentavos(importe);
  const ref = faltaEnLaReferencia(referencia);   // se calcula siempre: el orden de los mensajes no depende del corto
  if (c === null) return 'Escribe cuánto llegó a la cuenta de la empresa.';
  if (c !== esperadoMinor) return `Llegaron ${pesos(c)} y tenían que llegar ${pesos(esperadoMinor)}: no se registra. Revisa con el fondo.`;
  if (!cuenta) return 'Escoge a qué cuenta de la empresa llegó.';
  return ref;
}
