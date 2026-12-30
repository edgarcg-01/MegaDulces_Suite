/**
 * `[CAH.1.5]` **El cierre del ciclo de la caja de ahorro**: cuánto rindió el fondo, cuánto le toca a
 * cada socio y cuánto se le entrega.
 *
 * Puro: no lee la base ni el reloj. Todo en centavos (`bigint`), sin impuestos.
 *
 * ── Lo que manda la forma ────────────────────────────────────────────────────────────────────
 *  · **Lo que se reparte lo manda el banco** (Edgar, 2026-12-29), como la hoja RETIRO del Excel
 *    («DIFERENCIAS» = saldo del banco − lo ahorrado; no es una tasa pactada). Finanzas captura el
 *    saldo del estado de cuenta del fondo al corte; la Suite pone al lado cuánto explican los
 *    préstamos (interés y cargos) y declara la diferencia (intereses del banco menos comisiones).
 *  · **Lo que el fondo tiene** no es sólo su banco: también lo que la empresa le retuvo y no le ha
 *    mandado, menos lo que él le debe a la empresa por lo que ella adelantó, más lo que los socios le
 *    deben de préstamos. ⛔ Pero lo que un socio debe MÁS ALLÁ de su propio ahorro no es dinero que el
 *    fondo tenga hoy: no se reparte hasta que se cobre (finiquito, aval).
 *  · **El reparto es a prorrata** de lo ahorrado (hoja ENTREGA: % de participación = su ahorro entre
 *    el total), al centavo, por el método del residuo mayor: la suma de las partes es el rendimiento
 *    exacto, sin un centavo que nadie sepa explicar.
 *  · **A cada socio:** su ahorro más su parte, menos lo que deba de préstamo (hoja ENTREGA:
 *    `G = H − lo que debe`). Lo que no alcance sigue como en la baja: finiquito, y después aval.
 */
import type { Fecha } from './padron';
import { liquidarBaja } from './baja-del-socio';

/** Lo que el fondo tiene y lo que debe al corte, en centavos. */
export interface CuentasDelCorte {
  /** El saldo del estado de cuenta del fondo al corte, como lo capturó Finanzas. */
  readonly saldoDelBancoMinor: bigint;
  /** Lo que la empresa retuvo de la nómina y todavía no le manda al fondo. */
  readonly retenidoNoEnviadoMinor: bigint;
  /** Lo que el fondo le debe a la empresa por los préstamos y bajas que ella adelantó. */
  readonly fondoDebeALaEmpresaMinor: bigint;
  /** El interés y los cargos de los préstamos del ciclo: lo que la Suite sabe explicar. */
  readonly explicadoPorPrestamosMinor: bigint;
}

/** Un socio al corte. */
export interface SocioAlCorte {
  readonly empleado: string;
  readonly nombre: string;
  /** Lo que su cuenta de ahorro tiene. */
  readonly ahorroMinor: bigint;
  /** Lo que debe de su préstamo vivo (0 si no tiene). */
  readonly pendienteMinor: bigint;
}

export interface RendimientoDelCiclo {
  /** Lo que el fondo tiene: banco + retenido − lo que debe a la empresa + lo que le deben (cobrable). */
  readonly tieneMinor: bigint;
  /** Lo que el fondo les debe a los socios: la suma de su ahorro. */
  readonly ahorradoMinor: bigint;
  /** Lo que los socios deben más allá de su ahorro: no se reparte hasta cobrarse. */
  readonly noRepartibleMinor: bigint;
  /** Lo que se reparte: lo que tiene menos lo ahorrado. */
  readonly rendimientoMinor: bigint;
  /** Lo que explican los préstamos (interés y cargos). */
  readonly explicadoMinor: bigint;
  /** Lo que el banco da de más o cobra (rendimiento + lo no repartible − lo explicado). */
  readonly diferenciaMinor: bigint;
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);

/**
 * Cuánto rindió el fondo. Lo que un socio debe y su propio ahorro cubre se cobra en el cierre, así
 * que cuenta como del fondo; lo que debe de más, no: queda como deuda suya.
 */
export function rendimientoDelCiclo(c: CuentasDelCorte, socios: readonly SocioAlCorte[]): RendimientoDelCiclo {
  for (const [k, v] of Object.entries(c)) {
    if (k !== 'saldoDelBancoMinor' && (v as bigint) < 0n) throw new Error(`${k} no puede ser negativo (${v}).`);
  }
  if (c.saldoDelBancoMinor < 0n) throw new Error(`El saldo del banco del fondo no puede ser negativo (${c.saldoDelBancoMinor}).`);
  let ahorrado = 0n;
  let cobrable = 0n;
  let noRepartible = 0n;
  for (const s of socios) {
    if (s.ahorroMinor < 0n) throw new Error(`La cuenta de ahorro de ${s.empleado} está en negativo (${s.ahorroMinor}).`);
    if (s.pendienteMinor < 0n) throw new Error(`Lo pendiente de ${s.empleado} no puede ser negativo (${s.pendienteMinor}).`);
    ahorrado += s.ahorroMinor;
    cobrable += min(s.pendienteMinor, s.ahorroMinor);
    noRepartible += max(0n, s.pendienteMinor - s.ahorroMinor);
  }
  const tiene = c.saldoDelBancoMinor + c.retenidoNoEnviadoMinor - c.fondoDebeALaEmpresaMinor + cobrable;
  const rendimiento = tiene - ahorrado;
  return {
    tieneMinor: tiene,
    ahorradoMinor: ahorrado,
    noRepartibleMinor: noRepartible,
    rendimientoMinor: rendimiento,
    explicadoMinor: c.explicadoPorPrestamosMinor,
    diferenciaMinor: rendimiento + noRepartible - c.explicadoPorPrestamosMinor,
  };
}

/**
 * El rendimiento repartido a prorrata de lo ahorrado, al centavo. Residuo mayor: cada quien recibe el
 * piso de su parte exacta y los centavos que sobran van, uno por cabeza, a quien tuvo el residuo más
 * grande (empate: el número de empleado menor, para que el resultado no dependa del orden de llegada).
 * Quien no tiene ahorro no recibe nada. La suma es exactamente el rendimiento.
 */
export function repartirRendimiento(rendimientoMinor: bigint, socios: readonly SocioAlCorte[]): Map<string, bigint> {
  if (rendimientoMinor < 0n) throw new Error(`Un rendimiento negativo (${rendimientoMinor}) no se reparte: lo decide Finanzas.`);
  const total = socios.reduce((s, x) => s + x.ahorroMinor, 0n);
  const partes = new Map<string, bigint>(socios.map((s) => [s.empleado, 0n]));
  if (total === 0n || rendimientoMinor === 0n) return partes;
  const residuos: { empleado: string; residuo: bigint }[] = [];
  let repartido = 0n;
  for (const s of socios) {
    const exacto = rendimientoMinor * s.ahorroMinor;
    const piso = exacto / total;
    partes.set(s.empleado, piso);
    repartido += piso;
    if (s.ahorroMinor > 0n) residuos.push({ empleado: s.empleado, residuo: exacto % total });
  }
  residuos.sort((a, b) => (a.residuo === b.residuo ? (a.empleado < b.empleado ? -1 : 1) : a.residuo > b.residuo ? -1 : 1));
  let sobra = rendimientoMinor - repartido;
  for (let i = 0; sobra > 0n; i++, sobra--) {
    const r = residuos[i % residuos.length];
    partes.set(r.empleado, (partes.get(r.empleado) ?? 0n) + 1n);
  }
  return partes;
}

/** Lo que se le entrega a un socio en el cierre. */
export interface EntregaDelCierre {
  readonly empleado: string;
  readonly nombre: string;
  readonly ahorroMinor: bigint;
  /** Su parte del rendimiento. */
  readonly parteMinor: bigint;
  readonly pendienteMinor: bigint;
  /** Lo que se cobra de su ahorro y su parte para el préstamo. */
  readonly compensadoMinor: bigint;
  /** Lo que se le transfiere. */
  readonly aEntregarMinor: bigint;
  /** Lo que no alcanzó: finiquito, y después aval. */
  readonly faltaMinor: bigint;
}

export interface CierreCalculado {
  readonly rendimiento: RendimientoDelCiclo;
  readonly entregas: readonly EntregaDelCierre[];
  /** Lo que se les transfiere a todos. */
  readonly aEntregarMinor: bigint;
  /** Lo que se cobra de préstamos en el cierre. */
  readonly compensadoMinor: bigint;
  /**
   * Lo que el fondo tiene que regresar a la cuenta de la empresa: lo que se entrega, más lo que le
   * debe a la empresa, menos lo que la empresa le retuvo y no le mandó (ella ya lo tiene).
   */
  readonly regresoMinor: bigint;
}

/** El cierre completo: rendimiento, reparto y lo que se le entrega a cada quien. */
export function calcularCierre(c: CuentasDelCorte, socios: readonly SocioAlCorte[]): CierreCalculado {
  const vistos = new Set<string>();
  for (const s of socios) {
    if (vistos.has(s.empleado)) throw new Error(`${s.empleado} viene dos veces en el corte.`);
    vistos.add(s.empleado);
  }
  const rendimiento = rendimientoDelCiclo(c, socios);
  const partes = repartirRendimiento(rendimiento.rendimientoMinor, socios);
  const entregas = [...socios]
    .sort((a, b) => (a.empleado < b.empleado ? -1 : a.empleado > b.empleado ? 1 : 0))
    .map((s): EntregaDelCierre => {
      const parte = partes.get(s.empleado) ?? 0n;
      const l = liquidarBaja(s.ahorroMinor + parte, s.pendienteMinor);
      return {
        empleado: s.empleado, nombre: s.nombre, ahorroMinor: s.ahorroMinor, parteMinor: parte, pendienteMinor: s.pendienteMinor,
        compensadoMinor: l.compensadoMinor, aEntregarMinor: l.aEntregarMinor, faltaMinor: l.faltaMinor,
      };
    });
  const aEntregar = entregas.reduce((t, e) => t + e.aEntregarMinor, 0n);
  const compensado = entregas.reduce((t, e) => t + e.compensadoMinor, 0n);
  return {
    rendimiento, entregas, aEntregarMinor: aEntregar, compensadoMinor: compensado,
    regresoMinor: aEntregar + c.fondoDebeALaEmpresaMinor - c.retenidoNoEnviadoMinor,
  };
}

export type MotivoParaNoCerrar =
  | 'ciclo_sin_terminar'
  | 'semanas_sin_registrar'
  | 'bajas_por_entregar'
  | 'prestamos_por_entregar'
  | 'prestamos_por_aclarar'
  | 'sin_socios'
  | 'rendimiento_negativo'
  | 'regreso_negativo';

export interface SituacionDelCierre {
  /** Hoy, en la zona de la empresa. */
  readonly hoy: Fecha;
  /** El sábado de la última semana con descuento del ciclo. */
  readonly ultimaSemanaDelCiclo: Fecha;
  /** Semanas del ciclo cuyo recibo trae ahorro o préstamo y todavía no se registran en el libro. */
  readonly semanasSinRegistrar: readonly Fecha[];
  /** Folios de bajas por entregar. */
  readonly bajasPorEntregar: readonly string[];
  /** Folios de préstamos pedidos o autorizados y sin entregar. */
  readonly prestamosPorEntregar: readonly string[];
  /**
   * Folios de préstamos cuyo saldo no se puede saber todavía: semanas del recibo por aclarar, o una
   * persona con dos préstamos vivos. Opcional: sin el dato, no frena.
   */
  readonly prestamosPorAclarar?: readonly string[];
}

const lista = (xs: readonly string[]) => (xs.length <= 3 ? xs.join(', ') : `${xs.slice(0, 3).join(', ')} y ${xs.length - 3} más`);

/**
 * Por qué todavía no se puede abrir o autorizar el cierre, o `null` si ya se puede. Lo que frena es
 * lo que haría repartir un importe que no es: una semana del ciclo sin registrar, una baja que
 * todavía no se entrega (su ahorro no reparte), o un préstamo que puede salir después del corte.
 */
export function motivoParaNoCerrar(s: SituacionDelCierre, cierre: CierreCalculado | null): { motivo: MotivoParaNoCerrar; razon: string } | null {
  const pagoDeLaUltima = new Date(Date.parse(`${s.ultimaSemanaDelCiclo}T12:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10);
  if (s.hoy < pagoDeLaUltima) {
    return { motivo: 'ciclo_sin_terminar', razon: `El ciclo termina con la nómina del ${pagoDeLaUltima}: hasta entonces todavía se ahorra.` };
  }
  if (s.semanasSinRegistrar.length) {
    return { motivo: 'semanas_sin_registrar', razon: `Faltan por registrar ${s.semanasSinRegistrar.length === 1 ? 'la semana' : 'las semanas'} ${lista(s.semanasSinRegistrar)}: sin ellas el ahorro de cada quien no está completo.` };
  }
  if (s.bajasPorEntregar.length) {
    return { motivo: 'bajas_por_entregar', razon: `Primero se entregan las bajas ${lista(s.bajasPorEntregar)}: quien se fue no entra al reparto.` };
  }
  if (s.prestamosPorEntregar.length) {
    return { motivo: 'prestamos_por_entregar', razon: `Los préstamos ${lista(s.prestamosPorEntregar)} están pedidos o autorizados: se entregan o se cancelan antes del cierre.` };
  }
  if (s.prestamosPorAclarar?.length) {
    return { motivo: 'prestamos_por_aclarar', razon: `No se sabe todavía cuánto se debe de ${s.prestamosPorAclarar.length === 1 ? 'el préstamo' : 'los préstamos'} ${lista(s.prestamosPorAclarar)}: hay semanas del recibo por aclarar o dos préstamos vivos de la misma persona. Se aclaran en Cobro de préstamos.` };
  }
  if (!cierre) return null;
  if (!cierre.entregas.some((e) => e.ahorroMinor > 0n)) {
    return { motivo: 'sin_socios', razon: 'Ningún socio tiene ahorro: no hay nada que repartir.' };
  }
  if (cierre.rendimiento.rendimientoMinor < 0n) {
    return { motivo: 'rendimiento_negativo', razon: 'Con ese saldo del banco el fondo tiene menos de lo que ahorraron los socios: revisa el saldo capturado; si es correcto, lo decide Finanzas.' };
  }
  if (cierre.regresoMinor < 0n) {
    return { motivo: 'regreso_negativo', razon: 'La empresa retuvo más de lo que hay que entregar: el fondo no tiene nada que regresar y el cierre no cuadra así.' };
  }
  return null;
}
