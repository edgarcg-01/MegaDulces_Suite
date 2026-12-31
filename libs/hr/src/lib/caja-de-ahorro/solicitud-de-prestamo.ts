/**
 * `[CAH.1.4p]` C1 — **Pedir un préstamo de caja de ahorro.** Puro: no lee la base ni el reloj.
 *
 * Pedir NO entrega dinero: deja el préstamo «por autorizar» con su cálculo fijado. Por eso aquí se
 * revisa todo lo que se puede saber al pedir, y lo que compromete dinero se revisa al AUTORIZAR:
 *  · **El fondo** (R7: no prestar más de lo que hay) y **la semana anterior registrada** (R9) se
 *    revisan al autorizar, que es cuando el dinero queda comprometido.
 *
 * ── Lo que se revisa al pedir (decisiones de Edgar, 2026-12-24 y 2026-12-26) ──────────────────
 *  · Quien pide trabaja hoy aquí (nómina, `status` A/R). Si es socio, su tasa es la de socio; si
 *    no, la de no socio, que sólo existe si Dirección la dio de alta.
 *  · Un socio suspendido (incapacidad) no pide: su recibo no descuenta, y el abono sale del recibo.
 *  · **El aval** trabaja hoy aquí, se escoge por su número de empleado y no es el deudor.
 *  · El importe no pasa del **tope por persona** vigente (lo fija Dirección).
 *  · El plazo tiene tasa vigente para su condición, y el último abono no pasa del **cierre del ciclo**.
 *  · El primer abono cae en sábado (la semana de nómina se nombra por su sábado) y después de hoy.
 *
 * ⚠️ Deuda con nombre (ley 5): **cuántos préstamos a la vez** (V7) no lo ha decidido Dirección. Mientras
 * no lo decida, se presta **uno a la vez por persona** (`PRESTAMOS_A_LA_VEZ`): es lo que deja menos
 * dinero en riesgo. Cuando decida, pasa a ser una regla con vigencia, como el tope.
 * ⚠️ El **cargo por préstamo** (V5, el «cobro del cheque» del formato) lo decide Tesorería; ya no hay
 * cheque. Llega como dato (`cargoMinor`); mientras no lo fije, el servicio manda cero y la pantalla
 * lo dice.
 */

import { esFecha, type Fecha } from './padron';
import { cotizar, sumarSemanas, type CondicionDelSolicitante, type Cotizacion } from './prestamo';
import { esSabado, vigenteEl, type CierreDelCiclo, type TasaRegistrada, type TopeRegistrado } from './reglas-del-prestamo';

/** V7 sin decidir: uno a la vez. Deuda con nombre, ver arriba. */
export const PRESTAMOS_A_LA_VEZ = 1;

/** Una persona como la ve la solicitud: lo que dice la nómina y lo que dice el padrón, hoy. */
export interface PersonaDeLaSolicitud {
  employeeCode: string;
  nombre: string;
  /** Vigente en la nómina hoy (`status` A o R). */
  activaEnNomina: boolean;
  /** `null` = no es socia. Si lo es, su id en el padrón y si hoy está suspendida. */
  socio: { memberId: string; suspendido: boolean } | null;
}

export type MotivoDeRechazoDeLaSolicitud =
  | 'deudor_inactivo'
  | 'deudor_suspendido'
  | 'aval_inactivo'
  | 'aval_es_deudor'
  | 'ya_tiene_prestamo'
  | 'paga_prestamo_de_fuera'
  | 'sin_tope'
  | 'pasa_del_tope'
  | 'sin_cierre'
  | 'plazo_invalido'
  | 'primer_abono_no_es_sabado'
  | 'primer_abono_pasado'
  | 'importe_invalido'
  | 'cobro_invalido'
  | 'fecha_invalida'
  | 'sin_termino_vigente'
  | 'dos_terminos_vigentes'
  | 'tasa_invalida'
  | 'base_no_soportada'
  | 'pasa_del_cierre'
  | 'sin_fondo';

export type ResultadoDeLaSolicitud<T> =
  | { ok: true; valor: T }
  | { ok: false; motivo: MotivoDeRechazoDeLaSolicitud; razon: string };

const mal = <T>(motivo: MotivoDeRechazoDeLaSolicitud, razon: string): ResultadoDeLaSolicitud<T> => ({ ok: false, motivo, razon });

export interface SolicitudRevisada {
  condicion: CondicionDelSolicitante;
  memberId: string | null;
  terminoId: string;
  topeId: string;
  cierre: CierreDelCiclo;
  cotizacion: Cotizacion;
}

/** El primer abono que se propone: el sábado que cae entre 7 y 13 días después de hoy. */
export function primerAbonoPropuesto(hoy: Fecha): Fecha {
  // Días al próximo sábado (0 si hoy lo es), más una semana: deja tiempo para autorizar y entregar.
  const [a, m, d] = hoy.split('-').map(Number);
  const faltan = (6 - new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 7) % 7;
  return addDias(hoy, faltan + 7);
}

function addDias(f: Fecha, n: number): Fecha {
  const [a, m, d] = f.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

/** El ciclo abierto el día `hoy`: el de cierre más próximo que no ha pasado. */
export function cicloAbierto(cierres: readonly CierreDelCiclo[], hoy: Fecha): CierreDelCiclo | null {
  return cierres
    .filter((c) => c.lastDeductionOn >= hoy)
    .reduce<CierreDelCiclo | null>((m, c) => (m === null || c.lastDeductionOn < m.lastDeductionOn ? c : m), null);
}

/** Los plazos que hoy se pueden pedir para una condición, de menor a mayor. */
export function plazosVigentes(tasas: readonly TasaRegistrada[], condicion: CondicionDelSolicitante, hoy: Fecha): number[] {
  return [...new Set(tasas
    .filter((t) => t.condicion === condicion && t.validFrom <= hoy && (t.validTo === null || hoy <= t.validTo))
    .map((t) => t.weeks))].sort((a, b) => a - b);
}

/**
 * Revisa una solicitud y, si se puede pedir, devuelve su cálculo y las reglas con que se fija.
 * No revisa el fondo: eso es al autorizar (ver arriba).
 */
export function revisarSolicitud(
  s: {
    deudor: PersonaDeLaSolicitud;
    /**
     * Quien avala. `null` sólo para COTIZAR: lo que cuesta no depende del aval, y así se ve el costo
     * de cada plazo antes de escogerlo. Pedir sin aval lo frena el servicio, que nunca manda `null`.
     */
    aval: PersonaDeLaSolicitud | null;
    /** Préstamos del deudor por autorizar, autorizados o entregados sin saldar. */
    prestamosVivosDelDeudor: number;
    /**
     * `[CAH.1.4d]` El sábado en que el recibo le descontó préstamo (`057`) sin un préstamo de la Suite
     * que lo explique (`pagaUnPrestamoDeFuera`), o `null`. Es un préstamo de antes, todavía vivo.
     */
    pagaPrestamoDeFueraDesde?: Fecha | null;
    importeMinor: bigint;
    semanas: number;
    primerAbono: Fecha;
    hoy: Fecha;
  },
  ctx: {
    tasas: readonly TasaRegistrada[];
    topes: readonly TopeRegistrado[];
    cierres: readonly CierreDelCiclo[];
    cargoMinor: bigint;
  },
): ResultadoDeLaSolicitud<SolicitudRevisada> {
  const { deudor, aval, hoy } = s;
  if (!esFecha(hoy)) return mal('fecha_invalida', 'La fecha de hoy no es AAAA-MM-DD.');
  if (!deudor.activaEnNomina) return mal('deudor_inactivo', `${deudor.nombre} no está vigente en la nómina: no se le puede descontar el abono.`);
  if (deudor.socio?.suspendido) return mal('deudor_suspendido', `${deudor.nombre} está suspendida en la caja de ahorro: su recibo no descuenta, y el abono sale del recibo.`);
  if (aval && aval.employeeCode.trim() === deudor.employeeCode.trim()) return mal('aval_es_deudor', 'El aval tiene que ser otra persona.');
  if (aval && !aval.activaEnNomina) return mal('aval_inactivo', `${aval.nombre} no está vigente en la nómina: no puede ser aval.`);
  if (s.prestamosVivosDelDeudor >= PRESTAMOS_A_LA_VEZ) {
    return mal('ya_tiene_prestamo', `${deudor.nombre} ya tiene un préstamo sin saldar. Mientras Dirección no decida otra cosa, es uno a la vez.`);
  }
  // `[CAH.1.4d]` Uno a la vez vale también para el préstamo que se dio FUERA de la Suite: si el recibo
  // lo sigue descontando, los dos abonos caerían en el mismo concepto `057` y no se podrían separar.
  if (s.pagaPrestamoDeFueraDesde) {
    return mal('paga_prestamo_de_fuera', `El recibo de la semana del ${s.pagaPrestamoDeFueraDesde} todavía le descuenta préstamo a ${deudor.nombre}, y no es de un préstamo de la Suite que se esté cobrando (puede ser uno de antes, o uno ya saldado que Nóminas no ha dejado de descontar). Es uno a la vez: se pide cuando ese descuento termine.`);
  }
  if (!Number.isInteger(s.semanas) || s.semanas <= 0) return mal('plazo_invalido', 'El plazo va en semanas, como número entero.');
  if (typeof s.importeMinor !== 'bigint' || s.importeMinor <= 0n) return mal('importe_invalido', 'El importe tiene que ser mayor que cero.');
  if (!esFecha(s.primerAbono)) return mal('fecha_invalida', 'El primer abono va como AAAA-MM-DD.');
  if (!esSabado(s.primerAbono)) return mal('primer_abono_no_es_sabado', 'El primer abono es el sábado de una semana de nómina.');
  if (s.primerAbono <= hoy) return mal('primer_abono_pasado', 'El primer abono tiene que ser después de hoy.');

  const tope = vigenteEl(hoy, ctx.topes);
  if (!tope) return mal('sin_tope', 'Dirección no ha fijado el tope por persona: sin tope no se presta.');
  if (s.importeMinor > tope.maxAmountMinor) return mal('pasa_del_tope', 'El importe pasa del tope por persona.');

  const cierre = cicloAbierto(ctx.cierres, hoy);
  if (!cierre) return mal('sin_cierre', 'Finanzas no ha fijado el cierre del ciclo: sin cierre no se presta.');

  const condicion: CondicionDelSolicitante = deudor.socio ? 'socio' : 'no_socio';
  const tasasDeLaCondicion = ctx.tasas.filter((t) => t.condicion === condicion && t.weeks === s.semanas);
  const c = cotizar(
    { condicion, weeks: s.semanas, importeMinor: s.importeMinor, cobroChequeMinor: ctx.cargoMinor, otorgadoEl: hoy, primerAbono: s.primerAbono },
    { terminos: ctx.tasas, cierreDelCiclo: cierre.lastDeductionOn, disponibleMinor: null },
  );
  if (!c.ok) return c;
  const termino = vigenteEl(hoy, tasasDeLaCondicion);
  if (!termino) return mal('sin_termino_vigente', `No hay una tasa vigente para ${s.semanas} semanas.`);

  return {
    ok: true,
    valor: { condicion, memberId: deudor.socio?.memberId ?? null, terminoId: termino.id, topeId: tope.id, cierre, cotizacion: c.valor },
  };
}
