/**
 * `[CAH.1.4d]` C1 — **Los abonos de un préstamo por nómina: lo esperado contra lo que el recibo cobró.**
 * Funciones PURAS: no tocan base.
 *
 * ── Lo que este archivo decide y por qué ──────────────────────────────────────────────────────
 *  · ⭐ **El abono es lo que el recibo COBRÓ** (concepto `057`), nunca lo que el calendario supone.
 *    El calendario sólo dice qué se esperaba; la diferencia se muestra, no se rellena.
 *  · **Se cuenta desde el primer abono.** Un `057` del recibo ANTES del primer abono no es de este
 *    préstamo: casi siempre es un préstamo anterior, dado fuera de la Suite, que la persona sigue
 *    pagando. Se separa y se avisa; sumarlo saldaría este préstamo con dinero de otro.
 *  · **Una semana con conflicto en el recibo no se cuenta** (dos importes, dos recibos que no son
 *    copia): se declara. Contarla podría sumar un peso dos veces; no contarla sólo puede dejar el
 *    préstamo como pendiente de más, que es el error que se ve y se corrige.
 *  · **Saldar** es un acto de una persona (lo pide la ley 3: cada cambio dice quién), y sólo se
 *    puede cuando lo cobrado por el recibo ya cubre el total.
 *  · **Lo que la Suite le pasa a Nóminas** es el abono del calendario de esa semana. La Suite no
 *    escribe en ContPAQi (ADR-040): Nóminas lo captura y el recibo lo confirma.
 *  · ⚠️ Lo que NO decide: cómo se cobra un atraso (¿se suma al siguiente abono?, ¿se descuenta al
 *    aval?). Se muestra cuánto es; la regla la pone Dirección.
 */
import { repartirAbonos, sumarSemanas, estadoDelPrestamo, type Abono, type EstadoDelPrestamo } from './prestamo';
import type { Fecha } from './padron';

/** Cuántas semanas antes del primer abono se miran en el recibo, para avisar de un `057` que no es de este préstamo. */
export const SEMANAS_QUE_SE_MIRAN_ANTES_DEL_PRIMER_ABONO = 4;

/** Cuántas semanas de dato del recibo miran si alguien sigue pagando un préstamo de fuera de la Suite. */
export const SEMANAS_PARA_VER_UN_PRESTAMO_ANTERIOR = 2;

/** Un préstamo ya entregado, como lo guarda su documento. */
export interface PrestamoEnCobro {
  folio: string;
  estado: 'entregado' | 'saldado';
  totalMinor: bigint;
  weeks: number;
  primerAbono: Fecha;
  /** `[CAH.1.1c]` Lo que se cobró de su ahorro al darse de baja, y el sábado de esa semana. */
  compensado?: { sabado: Fecha; importeMinor: bigint } | null;
}

/** Una semana del recibo para el concepto `057` de UNA persona. `cobradoMinor: null` = la semana trae un conflicto. */
export interface SemanaDelRecibo {
  sabado: Fecha;
  cobradoMinor: bigint | null;
  conflicto: string | null;
}

export type SenalDelAbono = 'completo' | 'no_cobrado' | 'de_menos' | 'de_mas' | 'fuera_de_calendario' | 'conflicto' | 'sin_dato';

export interface SemanaDeAbono {
  sabado: Fecha;
  /** El número del abono en el calendario; `null` si la semana no está en él (un cobro tardío). */
  n: number | null;
  esperadoMinor: bigint;
  /** Lo que el recibo cobró; `null` si no hay dato todavía o la semana trae conflicto. */
  cobradoMinor: bigint | null;
  senal: SenalDelAbono;
  conflicto: string | null;
}

export interface CobroDelPrestamo {
  estado: EstadoDelPrestamo;
  semanas: SemanaDeAbono[];
  /** Cobros `057` antes del primer abono: no son de este préstamo. */
  antesDelPrimerAbono: { sabado: Fecha; cobradoMinor: bigint }[];
  semanasConConflicto: number;
  /** La semana en que lo cobrado alcanzó el total, o `null`. */
  saldadoEnLaSemana: Fecha | null;
  /** El siguiente abono del calendario después del último dato, o `null` si ya no queda. */
  proximoAbono: Abono | null;
  /** `[CAH.1.1c]` Lo cobrado de su ahorro al darse de baja: cuenta como cobrado, fuera del recibo. */
  compensadoConAhorro: { sabado: Fecha; importeMinor: bigint } | null;
}

/**
 * Cómo va un préstamo contra el recibo. `ultimaSemanaConDato` es hasta dónde llegó la carga de
 * nómina: una semana después de ella no es «no cobrado», es «sin dato».
 */
export function cobroDelPrestamo(p: PrestamoEnCobro, recibo: readonly SemanaDelRecibo[], ultimaSemanaConDato: Fecha | null): CobroDelPrestamo {
  const calendario = repartirAbonos(p.totalMinor, p.weeks, p.primerAbono);
  const porSemana = new Map(calendario.map((a) => [a.sabado, a]));
  const delRecibo = new Map<Fecha, SemanaDelRecibo>();
  const antesDelPrimerAbono: { sabado: Fecha; cobradoMinor: bigint }[] = [];
  for (const s of recibo) {
    if (s.sabado < p.primerAbono) {
      if (s.cobradoMinor !== null && s.cobradoMinor > 0n) antesDelPrimerAbono.push({ sabado: s.sabado, cobradoMinor: s.cobradoMinor });
      continue;
    }
    delRecibo.set(s.sabado, s);
  }
  // Sin dato, el corte es la semana anterior al primer abono: nada se esperaba todavía.
  const al = ultimaSemanaConDato ?? sumarSemanas(p.primerAbono, -1);

  const sabados = [...new Set([...porSemana.keys(), ...delRecibo.keys()])].sort();
  const semanas: SemanaDeAbono[] = [];
  const cobrados: { sabado: Fecha; importeMinor: bigint }[] = [];
  let acumulado = 0n;
  let saldadoEnLaSemana: Fecha | null = null;
  for (const sabado of sabados) {
    const a = porSemana.get(sabado);
    const r = delRecibo.get(sabado);
    const esperadoMinor = a?.importeMinor ?? 0n;
    if (r && r.cobradoMinor === null) {
      semanas.push({ sabado, n: a?.n ?? null, esperadoMinor, cobradoMinor: null, senal: 'conflicto', conflicto: r.conflicto });
      continue;
    }
    if (sabado > al && !r) {
      semanas.push({ sabado, n: a?.n ?? null, esperadoMinor, cobradoMinor: null, senal: 'sin_dato', conflicto: null });
      continue;
    }
    const cobradoMinor = r?.cobradoMinor ?? 0n;
    if (cobradoMinor > 0n) {
      cobrados.push({ sabado, importeMinor: cobradoMinor });
      acumulado += cobradoMinor;
      if (saldadoEnLaSemana === null && acumulado >= p.totalMinor) saldadoEnLaSemana = sabado;
    }
    const senal: SenalDelAbono = !a ? 'fuera_de_calendario'
      : cobradoMinor === 0n ? 'no_cobrado'
      : cobradoMinor < esperadoMinor ? 'de_menos'
      : cobradoMinor > esperadoMinor ? 'de_mas' : 'completo';
    semanas.push({ sabado, n: a?.n ?? null, esperadoMinor, cobradoMinor, senal, conflicto: null });
  }

  // `[CAH.1.1c]` Lo cobrado del ahorro en la baja cuenta como un cobro más, en su semana; y la semana
  // en que se saldó se vuelve a buscar en orden, porque el recibo puede traer semanas después.
  const compensado = p.compensado && p.compensado.importeMinor > 0n ? p.compensado : null;
  if (compensado) {
    cobrados.push({ sabado: compensado.sabado, importeMinor: compensado.importeMinor });
    let acc = 0n;
    saldadoEnLaSemana = null;
    for (const x of [...cobrados].sort((a, b) => a.sabado.localeCompare(b.sabado))) {
      acc += x.importeMinor;
      if (acc >= p.totalMinor) { saldadoEnLaSemana = x.sabado; break; }
    }
  }

  // `estadoDelPrestamo` filtra por fecha: el corte es el último dato, o la última semana con un cobro
  // si alguna llegó después, para que lo que se ve cobrado en las semanas sea lo que suma el estado.
  const corte = cobrados.reduce((m, x) => (x.sabado > m ? x.sabado : m), al);
  const estado = estadoDelPrestamo({ totalMinor: p.totalMinor, calendario }, cobrados, corte);
  const proximoAbono = calendario.find((x) => x.sabado > al) ?? null;
  return {
    estado,
    semanas,
    antesDelPrimerAbono,
    semanasConConflicto: semanas.filter((s) => s.senal === 'conflicto').length,
    saldadoEnLaSemana,
    proximoAbono: estado.saldado ? null : proximoAbono,
    compensadoConAhorro: compensado,
  };
}

export type MotivoParaNoSaldar = 'no_entregado' | 'tiene_pendiente';
export type RevisionDeSaldar =
  | { ok: true; semana: Fecha }
  | { ok: false; motivo: MotivoParaNoSaldar; razon: string };

const pesos = (c: bigint): string => {
  const n = c < 0n ? -c : c;
  const entero = (n / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `$${entero}.${(n % 100n).toString().padStart(2, '0')}`;
};

/** Si un préstamo se puede dar por saldado: entregado, y lo cobrado por el recibo ya cubre el total. */
export function revisarSaldar(p: { folio: string; estado: string }, c: CobroDelPrestamo): RevisionDeSaldar {
  if (p.estado !== 'entregado') {
    return { ok: false, motivo: 'no_entregado', razon: `El préstamo ${p.folio} no está entregado: sólo se salda un préstamo que se está cobrando.` };
  }
  if (!c.estado.saldado || c.saldadoEnLaSemana === null) {
    return {
      ok: false, motivo: 'tiene_pendiente',
      razon: `Al préstamo ${p.folio} le faltan ${pesos(c.estado.pendienteMinor)} según el recibo: no se da por saldado hasta que el recibo cubra el total.`,
    };
  }
  return { ok: true, semana: c.saldadoEnLaSemana };
}

/**
 * Si el recibo le sigue descontando préstamo (`057`) a alguien SIN un préstamo de la Suite que lo
 * explique: es un préstamo dado fuera de la Suite y todavía vivo. Mira las últimas semanas con dato
 * y devuelve el sábado más reciente que lo muestra, o `null`.
 */
export function pagaUnPrestamoDeFuera(
  recibo: readonly SemanaDelRecibo[],
  ultimaSemanaConDato: Fecha | null,
  prestamosDeLaSuite: readonly { primerAbono: Fecha; estado: string }[],
): Fecha | null {
  if (!ultimaSemanaConDato) return null;
  const desde = sumarSemanas(ultimaSemanaConDato, -(SEMANAS_PARA_VER_UN_PRESTAMO_ANTERIOR - 1));
  const sinExplicar = recibo.filter((s) => s.sabado >= desde && s.sabado <= ultimaSemanaConDato
    && (s.cobradoMinor === null || s.cobradoMinor > 0n)
    && !prestamosDeLaSuite.some((x) => x.estado === 'entregado' && s.sabado >= x.primerAbono));
  return sinExplicar.reduce<Fecha | null>((m, s) => (m === null || s.sabado > m ? s.sabado : m), null);
}

/** Lo que Nóminas captura una semana: el abono del calendario de cada préstamo que se está cobrando. */
export function abonoDeLaSemana(p: PrestamoEnCobro, c: CobroDelPrestamo, sabado: Fecha): Abono | null {
  if (p.estado !== 'entregado' || c.estado.saldado) return null;
  return repartirAbonos(p.totalMinor, p.weeks, p.primerAbono).find((a) => a.sabado === sabado) ?? null;
}
