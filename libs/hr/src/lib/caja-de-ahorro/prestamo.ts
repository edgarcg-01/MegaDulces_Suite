/**
 * `[CAH.1.4]` **El préstamo de caja de ahorro** — funciones PURAS: cotizar, calendario de abonos,
 * estado contra lo que el recibo cobró y liquidación anticipada. No toca base ni abre cuentas.
 *
 * ── De dónde sale el dinero (medido en prod el 2026-12-24, sólo lectura) ──────────────────────
 *
 * Lo que se presta es **el ahorro de los socios**: la empresa retiene el abono (`057`) en nómina y
 * lo manda al fondo, igual que el ahorro (`056`). La cuenta `1040640000` PRESTAMO CAJA DE AHORRO
 * se carga cada mes contra Santander por lo mismo que la nómina retuvo, y en los libros de la
 * empresa no hay ni un préstamo otorgado. Pero Caja General **sí adelantó efectivo** para prestar
 * (27-jun-2026, «PRESTAMO PARA PRESTAMOS CAJA DE AHORRO SEM 26»). Por eso:
 *
 *  · **Se presta hasta lo disponible**: el que llama dice cuánto hay en el fondo; aquí sólo se
 *    frena lo que pasa de ahí. Quién adelanta cuando falta no se decide aquí.
 *  · **Ningún préstamo pasa del cierre del ciclo**: en diciembre el fondo se reparte entero. En los
 *    recibos de 2025 y 2026 nadie abonó de un año al otro (0 y 1 persona en enero).
 *
 * ── Las reglas son las del formato, y llegan como DATO (ley 5) ───────────────────────────────
 *
 * El formato `FORMATO CAJA DE AHORRO.xlsx`, hoja PRESTAMO, celda por celda (hechos 111–113):
 *   · `BJ = IF(socio, plazo × 0.004, plazo × 0.008)` → 0.4 % semanal al socio, 0.8 % a quien no lo es.
 *   · `BK = importe × BJ` → interés **simple y por adelantado**, sobre el importe, no sobre saldos.
 *   · `BM = importe + interés + cobro del cheque` → lo que se debe.
 *   · el abono semanal es `BM / plazo`.
 * Las tasas viven en `hr.savings_loan_terms` con vigencia; Dirección las ratifica (D3). Este archivo
 * nunca trae una tasa escrita: las recibe en `TerminoDePrestamo`.
 *
 * ── Lo que corrige del formato ───────────────────────────────────────────────────────────────
 *   · El formato cuenta abonos **desde la semana 1 del año**, no desde que se otorga el préstamo:
 *     aquí el calendario empieza en `primerAbono`.
 *   · Su «pagos faltantes» es `(INTERES − abonado) / abono`: resta del interés, no del total. Aquí
 *     lo pendiente es `total − abonado`.
 *   · El abono no se supone por fecha: el abonado es lo que **el recibo cobró** (`057`).
 *
 * ── Lo que este archivo NO decide (preguntas abiertas a Dirección) ───────────────────────────
 *   · Si se bonifica el interés de las semanas que no corrieron al saldar antes: llega como
 *     `bonificarInteresNoCorrido`. El formato no lo resuelve.
 *   · Tope por persona, aval y si se puede tener más de un préstamo a la vez.
 *   · El importe del cobro del cheque: llega como dato.
 *
 * ── Dinero, tasas y fechas ───────────────────────────────────────────────────────────────────
 * Centavos en `bigint`. Una tasa viaja en **ppm** (millonésimas, `bigint`): `0.4 %` = 4,000 ppm.
 * `numeric(7,4)` de la base cabe exacto, sin flotantes. Fechas `YYYY-MM-DD`, comparadas como texto.
 * Los importes son retenciones netas del recibo: no llevan impuestos ni los causan.
 */

import { esFecha, type Fecha } from './padron';

export type CondicionDelSolicitante = 'socio' | 'no_socio';

/** Las bases que este archivo sabe convertir. `anual` existe en la tabla y aquí se rechaza: su
 *  conversión a semanas es una regla (¿52? ¿52.14?) que nadie decidió. */
export type BaseDeLaTasa = 'del_plazo' | 'semanal';

/** Un renglón de `hr.savings_loan_terms`, con la condición que la tabla todavía no tiene (C0). */
export interface TerminoDePrestamo {
  condicion: CondicionDelSolicitante;
  /** El plazo, en semanas de abono. */
  weeks: number;
  /** La tasa en por ciento, como texto exacto de la base: `'0.4000'`, `'4'`. */
  ratePct: string;
  rateBasis: BaseDeLaTasa | 'anual';
  validFrom: Fecha;
  /** `null` = sigue vigente. */
  validTo: Fecha | null;
}

export type MotivoDeRechazoDelPrestamo =
  | 'importe_invalido'
  | 'cobro_invalido'
  | 'fecha_invalida'
  | 'sin_termino_vigente'
  | 'dos_terminos_vigentes'
  | 'tasa_invalida'
  | 'base_no_soportada'
  | 'pasa_del_cierre'
  | 'sin_fondo';

export type ResultadoDelPrestamo<T> =
  | { ok: true; valor: T }
  | { ok: false; motivo: MotivoDeRechazoDelPrestamo; razon: string };

const rechazo = <T>(motivo: MotivoDeRechazoDelPrestamo, razon: string): ResultadoDelPrestamo<T> => ({ ok: false, motivo, razon });

const PPM_POR_UNO = 1_000_000n;

/** `'0.4000'` (por ciento) → 4000n ppm. Exacto hasta 4 decimales, como `numeric(7,4)`. `null` si no es una tasa. */
export function pctAPpm(pct: string): bigint | null {
  const t = String(pct ?? '').trim();
  const m = /^(\d{1,3})(?:\.(\d{1,4}))?$/.exec(t);
  if (!m) return null;
  const decimales = (m[2] ?? '').padEnd(4, '0');
  // 1 % = 10,000 ppm, así que el porcentaje con 4 decimales ya está en ppm.
  return BigInt(m[1]) * 10_000n + BigInt(decimales);
}

/** El sábado `n` semanas después. Las fechas son de calendario: se suman en UTC para no cruzar horario de verano. */
export function sumarSemanas(f: Fecha, n: number): Fecha {
  const [a, m, d] = f.split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1, d + 7 * n));
  return t.toISOString().slice(0, 10);
}

/** El término que vale para esa condición, plazo y fecha. Dos a la vez es un error de datos, no se elige uno. */
export function terminoVigente(
  terminos: readonly TerminoDePrestamo[], condicion: CondicionDelSolicitante, weeks: number, fecha: Fecha,
): ResultadoDelPrestamo<TerminoDePrestamo> {
  const vigentes = terminos.filter((t) => t.condicion === condicion && t.weeks === weeks
    && t.validFrom <= fecha && (t.validTo === null || fecha <= t.validTo));
  if (vigentes.length === 0) {
    return rechazo('sin_termino_vigente', `No hay una tasa vigente el ${fecha} para un préstamo de ${weeks} semanas a ${condicion === 'socio' ? 'un socio' : 'quien no es socio'}.`);
  }
  if (vigentes.length > 1) {
    return rechazo('dos_terminos_vigentes', `Hay ${vigentes.length} tasas vigentes a la vez para el mismo plazo y condición: se corrige el catálogo, no se elige una.`);
  }
  return { ok: true, valor: vigentes[0] };
}

/** La tasa de TODO el plazo, en ppm. */
export function tasaDelPlazoPpm(t: TerminoDePrestamo): ResultadoDelPrestamo<bigint> {
  const ppm = pctAPpm(t.ratePct);
  if (ppm === null) return rechazo('tasa_invalida', `La tasa «${t.ratePct}» no es un porcentaje.`);
  if (t.rateBasis === 'del_plazo') return { ok: true, valor: ppm };
  if (t.rateBasis === 'semanal') return { ok: true, valor: ppm * BigInt(t.weeks) };
  return rechazo('base_no_soportada', `La tasa está en base «${t.rateBasis}», y pasarla a semanas es una regla que no está decidida.`);
}

/** Redondeo al centavo, mitad hacia arriba, de `a × ppm / 1e6`. */
function porPpm(aMinor: bigint, ppm: bigint): bigint {
  return (aMinor * ppm + PPM_POR_UNO / 2n) / PPM_POR_UNO;
}

export interface Abono {
  /** Número de abono, desde 1. */
  n: number;
  /** El sábado de la semana de nómina en que se cobra. */
  sabado: Fecha;
  importeMinor: bigint;
}

export interface Cotizacion {
  condicion: CondicionDelSolicitante;
  weeks: number;
  tasaDelPlazoPpm: bigint;
  importeMinor: bigint;
  interesMinor: bigint;
  cobroChequeMinor: bigint;
  /** importe + interés + cobro del cheque: lo que se debe. */
  totalMinor: bigint;
  /** Los abonos: suman el total al centavo y dos de ellos nunca difieren en más de un centavo. */
  calendario: Abono[];
  ultimoAbono: Fecha;
}

/**
 * Lo que costaría un préstamo, y si se puede dar. Frena por regla, no por opinión: sin tasa vigente,
 * si el último abono cae después del cierre del ciclo, o si pide más de lo que hay en el fondo.
 */
export function cotizar(
  solicitud: {
    condicion: CondicionDelSolicitante;
    weeks: number;
    importeMinor: bigint;
    cobroChequeMinor: bigint;
    /** El día en que se otorga: decide qué tasa vale. */
    otorgadoEl: Fecha;
    /** El sábado de la primera nómina que cobra el abono. */
    primerAbono: Fecha;
  },
  contexto: {
    terminos: readonly TerminoDePrestamo[];
    /** El sábado de la última semana de descuento del ciclo. */
    cierreDelCiclo: Fecha;
    /**
     * Lo que hay en el fondo para prestar hoy, en centavos. `null` = este paso no lo revisa: al PEDIR
     * todavía no sale dinero, y el fondo se revisa al AUTORIZAR, que es cuando se compromete (`[CAH.1.4p]`).
     */
    disponibleMinor: bigint | null;
  },
): ResultadoDelPrestamo<Cotizacion> {
  const { condicion, weeks, importeMinor, cobroChequeMinor, otorgadoEl, primerAbono } = solicitud;
  if (typeof importeMinor !== 'bigint' || importeMinor <= 0n) return rechazo('importe_invalido', 'El importe del préstamo tiene que ser mayor que cero.');
  if (typeof cobroChequeMinor !== 'bigint' || cobroChequeMinor < 0n) return rechazo('cobro_invalido', 'El cobro del cheque no puede ser negativo.');
  if (!esFecha(otorgadoEl) || !esFecha(primerAbono) || !esFecha(contexto.cierreDelCiclo)) {
    return rechazo('fecha_invalida', 'Las fechas van como AAAA-MM-DD.');
  }
  if (primerAbono < otorgadoEl) return rechazo('fecha_invalida', 'El primer abono no puede ser antes de otorgar el préstamo.');

  const termino = terminoVigente(contexto.terminos, condicion, weeks, otorgadoEl);
  if (!termino.ok) return termino;
  const tasa = tasaDelPlazoPpm(termino.valor);
  if (!tasa.ok) return tasa;

  const ultimoAbono = sumarSemanas(primerAbono, weeks - 1);
  if (ultimoAbono > contexto.cierreDelCiclo) {
    return rechazo('pasa_del_cierre', `El último abono caería el ${ultimoAbono}, después del cierre del ciclo (${contexto.cierreDelCiclo}): en diciembre el fondo se reparte entero.`);
  }
  if (contexto.disponibleMinor !== null && importeMinor > contexto.disponibleMinor) {
    return rechazo('sin_fondo', 'El fondo no tiene esa cantidad disponible para prestar.');
  }

  const interesMinor = porPpm(importeMinor, tasa.valor);
  const totalMinor = importeMinor + interesMinor + cobroChequeMinor;
  const calendario = repartirAbonos(totalMinor, weeks, primerAbono);

  return {
    ok: true,
    valor: {
      condicion, weeks, tasaDelPlazoPpm: tasa.valor, importeMinor, interesMinor, cobroChequeMinor,
      totalMinor, calendario, ultimoAbono,
    },
  };
}

/**
 * El calendario de abonos de un total. `[CAH.1.4d]` Sale de `cotizar` para que el préstamo ya
 * guardado (total, plazo y primer abono fijados al pedir) rearme EXACTAMENTE el mismo calendario
 * sin volver a cotizar: las tasas pudieron cambiar desde entonces.
 *
 * Reparto exacto: todos llevan el cociente y los primeros `resto` llevan un centavo más. Así la
 * suma es el total al centavo, dos abonos nunca difieren en más de un centavo y ninguno sale
 * negativo (redondear cada uno hacia arriba y ajustar el último sí lo deja negativo con totales chicos).
 */
export function repartirAbonos(totalMinor: bigint, weeks: number, primerAbono: Fecha): Abono[] {
  const n = BigInt(weeks);
  const base = totalMinor / n;
  const resto = Number(totalMinor - base * n);
  const calendario: Abono[] = [];
  for (let i = 1; i <= weeks; i++) {
    calendario.push({ n: i, sabado: sumarSemanas(primerAbono, i - 1), importeMinor: base + (i <= resto ? 1n : 0n) });
  }
  return calendario;
}

/** Un abono que el recibo cobró (`057`), con el sábado de su semana. */
export interface AbonoCobrado {
  sabado: Fecha;
  importeMinor: bigint;
}

export interface EstadoDelPrestamo {
  totalMinor: bigint;
  /** Lo que el recibo cobró, nunca lo que se supone. */
  abonadoMinor: bigint;
  /** total − abonado, nunca negativo. */
  pendienteMinor: bigint;
  /** Lo cobrado de más (si el recibo descontó después de saldar). */
  sobrepagoMinor: bigint;
  /** Lo que el calendario esperaba cobrado hasta `al`. */
  esperadoMinor: bigint;
  /** esperado − abonado, si es positivo: lo que el recibo dejó de cobrar. */
  atrasoMinor: bigint;
  /** Abonos del calendario que faltan por cobrar después de `al`. */
  abonosRestantes: number;
  saldado: boolean;
}

/** Cómo va un préstamo a una fecha, contra lo que el recibo cobró de verdad. */
export function estadoDelPrestamo(c: Pick<Cotizacion, 'totalMinor' | 'calendario'>, cobrados: readonly AbonoCobrado[], al: Fecha): EstadoDelPrestamo {
  const abonadoMinor = cobrados.filter((a) => a.sabado <= al).reduce((s, a) => s + a.importeMinor, 0n);
  const esperadoMinor = c.calendario.filter((a) => a.sabado <= al).reduce((s, a) => s + a.importeMinor, 0n);
  const diferencia = c.totalMinor - abonadoMinor;
  const pendienteMinor = diferencia > 0n ? diferencia : 0n;
  return {
    totalMinor: c.totalMinor,
    abonadoMinor,
    pendienteMinor,
    sobrepagoMinor: diferencia < 0n ? -diferencia : 0n,
    esperadoMinor,
    atrasoMinor: esperadoMinor > abonadoMinor ? esperadoMinor - abonadoMinor : 0n,
    abonosRestantes: c.calendario.filter((a) => a.sabado > al).length,
    saldado: pendienteMinor === 0n,
  };
}

export interface Liquidacion {
  pendienteMinor: bigint;
  /** Interés de las semanas del calendario que todavía no corren, a prorrata, redondeado hacia abajo. */
  interesNoCorridoMinor: bigint;
  /** Lo que se bonifica: el interés no corrido sólo si la regla vigente lo dice. */
  bonificacionMinor: bigint;
  /** Lo que la persona paga hoy para saldar. */
  aPagarMinor: bigint;
}

/**
 * Saldar antes de tiempo. Si se bonifica el interés de las semanas que no corrieron es una regla de
 * Dirección que el formato no trae: llega como dato y aquí sólo se aplica.
 */
export function liquidarAnticipado(
  c: Cotizacion, cobrados: readonly AbonoCobrado[], al: Fecha, regla: { bonificarInteresNoCorrido: boolean },
): Liquidacion {
  const e = estadoDelPrestamo(c, cobrados, al);
  const interesNoCorridoMinor = (c.interesMinor * BigInt(e.abonosRestantes)) / BigInt(c.weeks);
  const bonificable = regla.bonificarInteresNoCorrido ? interesNoCorridoMinor : 0n;
  const bonificacionMinor = bonificable > e.pendienteMinor ? e.pendienteMinor : bonificable;
  return {
    pendienteMinor: e.pendienteMinor,
    interesNoCorridoMinor,
    bonificacionMinor,
    aPagarMinor: e.pendienteMinor - bonificacionMinor,
  };
}
