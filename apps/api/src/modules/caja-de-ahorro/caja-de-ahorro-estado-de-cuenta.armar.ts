/**
 * `[CAH.1.6]` Cómo se arma el estado de cuenta del ahorrador con lo que ya leen el libro y el cobro de
 * préstamos. Funciones PURAS: aquí vive lo que puede mentir sin verse (una semana deshecha que suma, un
 * préstamo «al corriente» que no se ha entregado, el préstamo de otra persona en su lista).
 */
import type {
  AvalDelEstadoDeCuentaHttp, LibroDelAhorradorHttp, MovimientoDelEstadoDeCuentaHttp, PrestamoDelEstadoDeCuentaHttp,
} from '@megadulces/contracts';
import { iso, type FilaPrestamo } from './caja-de-ahorro-prestamo.comun';
import type { Leido } from './caja-de-ahorro-prestamo-abonos.service';

/**
 * Los movimientos de su AHORRO, del más nuevo al más viejo. ⛔ Los de la cuenta del préstamo no van aquí:
 * su acumulado es otro, y lo cobrado del préstamo se dice en el préstamo.
 */
export function movimientosDelEstadoDeCuenta(l: LibroDelAhorradorHttp): {
  movimientos: MovimientoDelEstadoDeCuentaHttp[]; registradoHasta: string | null;
} {
  const deAhorro = l.movimientos.filter((m) => m.cuenta === 'ahorro');
  let registradoHasta: string | null = null;
  const movimientos = deAhorro.map((m): MovimientoDelEstadoDeCuentaHttp => {
    if (m.tipo === 'semana' && !m.deshechoPor && m.semana && (!registradoHasta || m.semana > registradoHasta)) registradoHasta = m.semana;
    return {
      tipo: m.tipo === 'semana' ? 'ahorro' : m.tipo === 'reversa' ? 'correccion' : m.tipo,
      semana: m.semana,
      folio: m.folioDeCierre ?? m.folioDeBaja ?? null,
      registradoEl: m.registradoEl,
      centavos: m.centavos,
      acumuladoMinor: m.acumuladoMinor,
      corregido: m.tipo !== 'reversa' && !!m.deshechoPor,
      motivo: m.tipo === 'reversa' ? m.motivo : null,
    };
  });
  return { movimientos: movimientos.reverse(), registradoHasta };
}

const abono = (f: FilaPrestamo): string => (BigInt(f.total_minor) / BigInt(f.weeks)).toString();

function base(f: FilaPrestamo): Omit<PrestamoDelEstadoDeCuentaHttp, 'estado' | 'pagadoMinor' | 'faltaMinor' | 'abonosRestantes' | 'proximoAbono' | 'atrasoMinor'> {
  return {
    folio: f.folio, prestadoMinor: f.principal_minor, totalMinor: f.total_minor,
    semanas: Number(f.weeks), abonoMinor: abono(f),
    aval: { codigo: f.guarantor_employee_code, nombre: f.guarantor_name },
    entregadoEl: iso(f.delivered_at ?? null), saldadoEl: iso(f.settled_at ?? null),
  };
}

/** Un préstamo entregado, con su cobro contra el recibo: lo pagado incluye lo cobrado de su ahorro. */
export function prestamoEnCobro(x: Pick<Leido, 'f' | 'c'>): PrestamoDelEstadoDeCuentaHttp {
  const { f, c } = x;
  return {
    ...base(f), estado: 'pagando',
    pagadoMinor: c.estado.abonadoMinor.toString(), faltaMinor: c.estado.pendienteMinor.toString(),
    abonosRestantes: c.estado.abonosRestantes,
    proximoAbono: c.proximoAbono ? { sabado: c.proximoAbono.sabado, importeMinor: c.proximoAbono.importeMinor.toString() } : null,
    atrasoMinor: c.estado.atrasoMinor.toString(),
  };
}

/**
 * Un préstamo sin cobro en curso. ⛔ Uno por autorizar o autorizado todavía no se le entrega: no tiene
 * «pagado» ni «falta» (se dice `null`, no cero), porque todavía no debe nada.
 */
export function prestamoSinCobro(f: FilaPrestamo): PrestamoDelEstadoDeCuentaHttp {
  if (f.status === 'saldado') {
    return { ...base(f), estado: 'saldado', pagadoMinor: f.total_minor, faltaMinor: '0', abonosRestantes: 0, proximoAbono: null, atrasoMinor: '0' };
  }
  if (f.status !== 'por_autorizar' && f.status !== 'autorizado') {
    throw new Error(`[CAH.1.6] un préstamo ${f.status} no va en el estado de cuenta`);
  }
  return { ...base(f), estado: f.status, pagadoMinor: null, faltaMinor: null, abonosRestantes: null, proximoAbono: null, atrasoMinor: null };
}

/** Un préstamo de otra persona del que es aval: sólo lo que lo compromete a él. */
export function comoAval(x: Pick<Leido, 'f' | 'c'>): AvalDelEstadoDeCuentaHttp {
  return {
    folio: x.f.folio, deudorCodigo: x.f.employee_code, deudorNombre: x.f.employee_name, totalMinor: x.f.total_minor,
    faltaMinor: x.c.estado.pendienteMinor.toString(), atrasoMinor: x.c.estado.atrasoMinor.toString(),
  };
}
