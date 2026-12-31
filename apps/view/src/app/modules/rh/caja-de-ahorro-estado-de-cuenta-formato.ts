import type {
  AvalDelEstadoDeCuentaHttp, EstadoDeCuentaHttp, MovimientoDelEstadoDeCuentaHttp, PrestamoDelEstadoDeCuentaHttp,
} from '@megadulces/contracts';
import { pesos, semanaEnPalabras } from './caja-de-ahorro-formato';
import { fechaLarga } from './caja-de-ahorro-reglas-formato';

/**
 * `[CAH.1.6]` — Cómo se dice el estado de cuenta a quien ahorra. Lo lee la persona en su teléfono, sin
 * capacitación: frases completas, sin folios internos de la Suite salvo el de su préstamo, y nada que
 * afirme más de lo que se sabe.
 *
 * ⛔ Tres maneras de mentir que aquí se cuidan:
 * - Decir «al corriente» a quien todavía no se le entrega el préstamo: no debe nada, pero tampoco ha pagado.
 * - Llamar «saldo» a lo registrado cuando la nómina de una semana ya se pagó y no se ha registrado: se dice
 *   hasta qué semana está y que la siguiente todavía no aparece.
 * - Esconderle al aval que el préstamo que respalda va atrasado: si no se paga, se le descuenta a él.
 */

/** Una fecha y hora del servidor (ISO) como día de México: «5 de diciembre de 2026». */
export function diaDe(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '—';
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
  return fechaLarga(ymd);
}

/** La cabeza del estado de cuenta: cuánto lleva y hasta cuándo está al día lo que se ve. */
export interface ResumenDelAhorro {
  readonly ahorrado: string;
  /** «Registrado hasta la semana del 5 al 11 de diciembre». */
  readonly hasta: string;
  /** La nómina ya trae semanas que aquí todavía no aparecen; `null` si está al día. */
  readonly pendiente: string | null;
  /** «Socio 12 desde el 1 de enero de 2026 · ahorra $250.00 por semana». */
  readonly socio: string;
}

export function resumenDelAhorro(e: EstadoDeCuentaHttp): ResumenDelAhorro {
  const hasta = e.registradoHasta
    ? `Registrado hasta la semana ${semanaEnPalabras(e.registradoHasta).replace(/^Del /, 'del ')}`
    : 'Todavía no hay semanas registradas';
  const pendiente = e.reciboHasta && (!e.registradoHasta || e.reciboHasta > e.registradoHasta)
    ? `La nómina de la semana ${semanaEnPalabras(e.reciboHasta).replace(/^Del /, 'del ')} ya se pagó, pero su ahorro todavía no se registra aquí.`
    : null;
  let socio = 'No está inscrito en la caja de ahorro';
  if (e.socio) {
    const partes = [`Socio ${e.socio.numero} desde el ${fechaLarga(e.socio.desde)}`];
    if (e.socio.bajaEl) partes.push(`dado de baja el ${fechaLarga(e.socio.bajaEl)}`);
    else if (e.socio.cuotaMinor) partes.push(`ahorra ${pesos(e.socio.cuotaMinor)} por semana`);
    socio = partes.join(' · ');
  }
  return { ahorrado: pesos(e.ahorradoMinor), hasta, pendiente, socio };
}

/** Un renglón de sus movimientos. */
export interface RenglonDelEstadoDeCuenta {
  readonly que: string;
  readonly cuando: string;
  readonly importe: string;
  readonly queda: string;
  /** Por qué se corrigió, o el folio del cierre o de la baja. */
  readonly nota: string | null;
  /** Una semana que después se corrigió: se ve tachada, y la corrección la resta. */
  readonly corregido: boolean;
  readonly resta: boolean;
}

const QUE: Record<MovimientoDelEstadoDeCuentaHttp['tipo'], string> = {
  ahorro: 'Ahorro de la semana',
  correccion: 'Corrección',
  reparto: 'Su parte del rendimiento del año',
  cierre: 'Entregado en el cierre del año',
  baja: 'Entregado al darse de baja',
  otro: 'Movimiento',
};

export function renglonDelEstadoDeCuenta(m: MovimientoDelEstadoDeCuentaHttp): RenglonDelEstadoDeCuenta {
  const cuando = m.semana ? semanaEnPalabras(m.semana) : diaDe(`${m.registradoEl}T12:00:00-06:00`);
  let nota: string | null = null;
  if (m.tipo === 'correccion') nota = m.motivo ? `Se corrigió: ${m.motivo}` : 'Se corrigió esta semana';
  else if (m.corregido) nota = 'Se corrigió después';
  else if (m.folio) nota = `Folio ${m.folio}`;
  return {
    que: QUE[m.tipo], cuando, importe: pesos(m.centavos), queda: pesos(m.acumuladoMinor), nota,
    corregido: m.corregido, resta: m.centavos.startsWith('-'),
  };
}

/** Un préstamo, en lo que la persona necesita saber. */
export interface PrestamoEnPalabras {
  readonly titulo: string;
  readonly estado: string;
  readonly cifras: readonly { readonly etiqueta: string; readonly valor: string }[];
  /** Lo que tiene que saber ya: va atrasado, o espera a alguien. */
  readonly aviso: string | null;
  readonly avisoGrave: boolean;
}

export function prestamoEnPalabras(p: PrestamoDelEstadoDeCuentaHttp): PrestamoEnPalabras {
  const titulo = `Préstamo ${p.folio}`;
  const aval = `${p.aval.nombre} (${p.aval.codigo})`;
  const comun = [
    { etiqueta: 'Te prestaron', valor: pesos(p.prestadoMinor) },
    { etiqueta: 'Pagas en total', valor: `${pesos(p.totalMinor)} en ${p.semanas} semanas de ${pesos(p.abonoMinor)}` },
  ];
  if (p.estado === 'por_autorizar' || p.estado === 'autorizado') {
    return {
      titulo, estado: p.estado === 'por_autorizar' ? 'Espera autorización' : 'Autorizado: falta que te lo entreguen',
      cifras: [...comun, { etiqueta: 'Tu aval', valor: aval }],
      aviso: 'Todavía no se te entrega: no se te descuenta nada hasta que lo recibas.', avisoGrave: false,
    };
  }
  if (p.estado === 'saldado') {
    return {
      titulo, estado: `Pagado${p.saldadoEl ? ` el ${diaDe(p.saldadoEl)}` : ''}`,
      cifras: comun, aviso: null, avisoGrave: false,
    };
  }
  const cifras = [
    { etiqueta: 'Te falta pagar', valor: pesos(p.faltaMinor) },
    { etiqueta: 'Llevas pagado', valor: pesos(p.pagadoMinor) },
    ...comun,
  ];
  if (p.proximoAbono) cifras.push({ etiqueta: 'Siguiente descuento', valor: `${pesos(p.proximoAbono.importeMinor)}, ${semanaEnPalabras(p.proximoAbono.sabado).toLowerCase()}` });
  cifras.push({ etiqueta: 'Tu aval', valor: aval });
  const atraso = p.atrasoMinor && p.atrasoMinor !== '0' ? p.atrasoMinor : null;
  return {
    titulo, estado: p.entregadoEl ? `Pagando · te lo entregaron el ${diaDe(p.entregadoEl)}` : 'Pagando',
    cifras,
    aviso: atraso ? `Vas atrasado ${pesos(atraso)}: lo que no se te descuente se le descuenta a tu aval.` : null,
    avisoGrave: !!atraso,
  };
}

/** De quién es aval: si esa persona no paga, la diferencia se le descuenta a quien lee. */
export function avalEnPalabras(a: AvalDelEstadoDeCuentaHttp): { readonly texto: string; readonly aviso: string | null } {
  const texto = `Eres aval de ${a.deudorNombre} (${a.deudorCodigo}), préstamo ${a.folio}: le faltan ${pesos(a.faltaMinor)} de ${pesos(a.totalMinor)}.`;
  const aviso = a.atrasoMinor !== '0'
    ? `Va atrasado ${pesos(a.atrasoMinor)}. Si no lo paga, se te descuenta a ti.`
    : null;
  return { texto, aviso };
}
