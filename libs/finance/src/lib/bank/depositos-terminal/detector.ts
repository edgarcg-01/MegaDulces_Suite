/**
 * `[CB.102]` — **Los depósitos de terminal cuyo día de venta prueban, juntos, el banco y el POS.**
 *
 * Plan: [`FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md)
 * §2.2 («Ingeniería inversa») y DDT6 (Edgar, 2026-12-06: «empieza con el 22 %»). Función pura: recibe los depósitos de
 * terminal de la descarga, el arqueo del POS por turno y los cortes `U-D-23` de Kepler, y devuelve, para cada depósito
 * cuyo día quedó probado, a qué cortes se aplica y con cuánto. No escribe nada: escribir el `U-A-5` es de `[CB.103]`.
 *
 * ── La regla, tal como se midió (noviembre de 2026, `[CB.101.6]`) ──────────────────────────────────────────────
 * El arqueo (`kepler_ods.kdpv_folio_caja`) dice cuánto cobró con tarjeta cada caja cada día. Por clase no sirve —el
 * cajero escoge mal crédito o débito: el depósito iguala a su columna sólo en 8 %—, pero **crédito y débito SUMADOS**
 * (`c16 + c17`) sí. Para cada (sucursal, día D) se buscan las combinaciones de depósitos de las terminales de esa
 * sucursal llegados entre D+1 y D+5, **a lo más uno por (cuenta, terminal, clase)**, que suman al centavo la tarjeta
 * del día. **Si hay una sola, esos depósitos son de D.**
 *
 * *Medido: una sola combinación en 79 de 268 días → 166 de 743 depósitos (22 %); coincide con el día que la tienda
 * escribe en su cobro en 94 % (de los 8 desacuerdos, 6 son errores evidentes de la tienda); con la tarjeta de OTRA
 * sucursal, cero soluciones únicas. A $1 de tolerancia el placebo ya inventa: por eso es al centavo.*
 *
 * ── `[CB.102.3]` Antes que la combinación, el calendario (DDT5 cambiada por Edgar, 2026-12-12) ──────────────────
 * En las sucursales donde está encendida, un depósito que llega un día hábil cuyo día anterior también fue hábil es de
 * la venta de ese día anterior (`diaDeVentaPorCalendario`, 98 % contra dos testigos). Esos depósitos se escriben sin
 * buscar combinación, y salen de las candidatas de los demás días: el fin de semana se busca sólo entre lo que llegó
 * el lunes. El resto de los candados (la tienda ya lo tecleó, cajas abiertas, el corte que debe menos) aplica igual.
 *
 * ── Lo que no se escribe, y por qué (cada día detenido lleva su motivo) ───────────────────────────────────────
 *  - **Ninguna combinación cuadra** (7 de cada 10 días): el POS registró la tarjeta distinto de lo que depositó el
 *    banco. Ese día espera al detalle del banco (`[CB.101.5]`) o a la tienda; nunca se escribe por parecido.
 *  - **Cuadran dos o más**: no se sabe cuál es; elegir una sería adivinar.
 *  - **Un depósito cuadra con dos días**: no es de ninguno de los dos hasta que algo más lo diga.
 *  - **El día tiene cajas sin cerrar**, o **la descarga no llega a D+5**: la suma todavía puede cambiar, y la unicidad
 *    medida era sobre la ventana completa.
 *  - ⛔ **La tienda ya tecleó la tarjeta de parte del día** (un depósito ya tiene su `U-A-5`, solo o sumado con otros
 *    —`depositosYaCobrados`—, o un corte del día ya recibió un cobro que la tienda rotuló «tarjeta» —`diceTarjeta`—):
 *    la Suite cede ante el hecho capturado (§2.3 del plan) y no escribe NADA de ese día. `[CB.103.2]`: sólo la TARJETA;
 *    el efectivo, la Practicaja o una transferencia que la tienda sigue tecleando al corte no detienen el día.
 *  - **El corte del turno no está en Kepler, o debe menos de lo que se le aplicaría**: no se escribe contra otro corte.
 */
import { esSuDeposito, llaveDeTerminal, type DepositoKepler, type ToleranciaDeposito } from '../comisiones-kepler/comisiones-kepler.armador';

/** Los depósitos de un día de venta llegan entre D+1 y D+5 (fin de semana, puente, AMEX). Medido en `[CB.101.6]`. */
export const VENTANA_DIAS = 5;
/** Hasta cuántos centavos puede diferir la suma de los depósitos de la tarjeta del día. Medido a 1 ¢; a 100, el placebo inventa. */
export const CENTAVOS_DE_CUADRE = 1;
/**
 * Cuántas ramas recorre la búsqueda antes de rendirse. Pasarlo es un motivo declarado («demasiadas combinaciones»),
 * nunca un «no cuadra»: no haber terminado de buscar no es haber buscado.
 */
export const TOPE_RAMAS = 2_000_000;

/** Un depósito de la venta con tarjeta, ya reconocido en la descarga por `depositoDeTarjeta` (`[CB.62]`). */
export interface DepositoTerminal {
  id: string;
  /** La cuenta de tesorería (`kdm1.c45` del cobro). */
  cuenta: string;
  /** `YYYY-MM-DD`: el día en que el banco abonó. */
  fecha: string;
  importe: number;
  terminal: string;
  clase: string;
}

/** Un turno del arqueo del POS (`kdpv_folio_caja`): lo que una caja cobró con tarjeta ese día. */
export interface TurnoArqueo {
  sucursal: string;
  /** `c5`: el día de venta. */
  dia: string;
  /** `c2` (caja) y `c3` (folio): arman la referencia del corte, «Caja k-f». */
  caja: string;
  folio: string;
  /** `c16 + c17`, crédito y débito SUMADOS. */
  tarjeta: number;
  /** `c10` distinto de `1800-01-01`: el turno ya se cerró y su tarjeta no va a cambiar. */
  cerrado: boolean;
}

/** Un corte `U-D-23` de Kepler, con lo que debe hoy. */
export interface CorteKepler {
  sucursal: string;
  folio: string;
  /** `kdm1.c11` del corte: «Caja k-f». Es lo que el cobro pone en `kdm5.c14`. */
  referencia: string;
  saldo: number;
  /**
   * `[CB.103.2]` Si la TIENDA (no la Suite) ya le aplicó un `U-A-5` rotulado «tarjeta» (`diceTarjeta`), de cualquier
   * cuenta: entonces tecleó la tarjeta de ese día. El efectivo, la Practicaja y las transferencias que la tienda aplica
   * al corte —también desde las cuentas de terminal— NO cuentan.
   */
  conTarjeta: boolean;
}

export interface EntradaDepositosTerminal {
  depositos: readonly DepositoTerminal[];
  /** `llaveDeTerminal(cuenta, terminal)` → sucursal: `terminalesConocidas` de `[CB.62.33]`. */
  terminales: ReadonlyMap<string, { sucursal: string }>;
  turnos: readonly TurnoArqueo[];
  cortes: readonly CorteKepler[];
  /** Los depósitos que ya tienen su `U-A-5` en Kepler: `depositosYaCobrados` (`[CB.102.2]`). */
  cobrados: ReadonlySet<string>;
  /** Hasta qué día (inclusive) está la descarga de cada cuenta. */
  descargaHasta: ReadonlyMap<string, string>;
  /**
   * `[CB.102.3]` La regla de calendario y las sucursales donde está encendida. Sin ella (o fuera de esas sucursales),
   * el detector sólo prueba por combinación, como antes.
   */
  calendario?: {
    bancario: CalendarioBancario;
    sucursales: ReadonlySet<string>;
    /**
     * `[CB.102.4]` Los días en que cada terminal depositó (`diaDeDeposito`), de lo leído. Con él, el calendario sólo
     * decide un depósito si su terminal también depositó el día anterior. Lo arma `entradaDelDetector`.
     */
    diasConDeposito?: ReadonlySet<string>;
  } | null;
}

/**
 * `[CB.102.3]` Los días hábiles bancarios que alguien declaró, con su vigencia. Hoy salen de la versión vigente del
 * pronóstico de ingresos (`budget.income_forecasts.parametros.inhabiles`, de Finanzas): fuera de `desde`–`hasta` no se
 * sabe qué día fue inhábil y la regla no se aplica.
 */
export interface CalendarioBancario {
  desde: string;
  hasta: string;
  /** `YYYY-MM-DD` de lunes a viernes en que el banco no abona (feriados bancarios). */
  inhabiles: ReadonlySet<string>;
  /** De dónde salió (para la evidencia): el nombre de la versión. */
  fuente: string;
}

/** Lo que un cobro aplica a un corte: un renglón `kdm5`. */
export interface AplicacionACorte { corte: string; referencia: string; importe: number }

/** Con qué se probó el día: la única combinación banco–POS (`CB.102`) o el calendario del banco (`CB.102.3`). */
export type PruebaDelDia = 'combinacion' | 'calendario';

/** Un depósito con su día probado y su reparto entre los cortes de ese día. */
export interface CobroProbado {
  deposito: DepositoTerminal; sucursal: string; diaVenta: string; aplicaciones: AplicacionACorte[];
  /** `[CB.102.3]` Sin el campo, es por combinación (los cobros escritos antes de la regla de calendario). */
  prueba?: PruebaDelDia;
}

export type MotivoDia =
  | 'cajas_abiertas' | 'descarga_incompleta' | 'sin_combinacion' | 'varias_combinaciones' | 'demasiadas_combinaciones'
  | 'deposito_en_dos_dias' | 'la_tienda_ya_lo_tecleo' | 'corte_no_existe' | 'corte_debe_menos';

export interface DiaDetenido { sucursal: string; dia: string; motivo: MotivoDia; detalle: string; depositos: string[] }

export interface ResultadoDepositosTerminal {
  cobros: CobroProbado[];
  detenidos: DiaDetenido[];
  /** Depósitos de una terminal sin sucursal conocida: no entran a ninguna búsqueda. */
  sinSucursal: DepositoTerminal[];
}

const centavos = (n: number): number => Math.round(Number(n) * 100);
const pesos = (c: number): string => (c / 100).toFixed(2);
const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * `[CB.102.3]` **El día de venta por calendario.** El banco abona la tarjeta de cada día el siguiente día hábil: si el
 * día del depósito y el anterior son hábiles bancarios (lunes a viernes, sin feriado), la venta es del día anterior. Un
 * depósito de lunes o del día siguiente a un feriado junta varios días de venta: ahí devuelve `null` y el día se
 * busca por combinación.
 *
 * *Medido del 20-oct al 10-dic de 2026 (anexo DT §2.2): acierta en 545 de 552 depósitos contra el día del corte al que
 * la tienda aplicó su cobro (98.7 %) y en 123 de 126 contra el día que prueban el banco y el POS al centavo (97.6 %);
 * aprendida antes del 20-nov y juzgada después, 163 de 167. Cubre el 57 % de los depósitos. 6 de las 7 fallas son de
 * la 06: por eso se enciende por sucursal.*
 *
 * `[CB.102.4]` **Y la terminal tuvo que depositar el día anterior** (lo aplica `depositosConDiaProbado` con
 * `calendario.diasConDeposito`). Las fallas de
 * la 06 eran miércoles sin depósito el martes: el del miércoles traía el lunes. *Medido del 20-oct al 12-dic: con el
 * candado acierta 621 de 623 contra la tienda y 117 de 117 contra el POS (sin él, 629 de 636 y 123 de 126), y la 06
 * pasa de 49 de 55 a 49 de 50; cubre 694 depósitos en vez de 716.*
 */
export function diaDeVentaPorCalendario(fecha: string, cal: CalendarioBancario): string | null {
  const antes = masDias(fecha, -1);
  if (antes < cal.desde || fecha > cal.hasta) return null;
  return esHabilBancario(fecha, cal) && esHabilBancario(antes, cal) ? antes : null;
}

/** `[CB.102.4]` La llave de «esta terminal depositó ese día». */
export function diaDeDeposito(cuenta: string, terminal: string, fecha: string): string {
  return `${llaveDeTerminal(cuenta, terminal)}|${fecha}`;
}

export function esHabilBancario(f: string, cal: CalendarioBancario): boolean {
  const d = new Date(Date.parse(`${f}T12:00:00Z`)).getUTCDay();
  return d >= 1 && d <= 5 && !cal.inhabiles.has(f);
}

/** La referencia del corte de un turno, como Kepler la escribe en `kdm1.c11`: «Caja 2-314». */
export function referenciaDeCorte(caja: string | number, folio: string | number): string {
  return `Caja ${Number(caja)}-${Number(folio)}`;
}

/**
 * `[CB.102.2]` **La tolerancia del candado: $1 y ±7 días.** Medida en noviembre contra un testigo independiente (el
 * casamiento de la conciliación), sobre los 1,310 `U-A-5` de las cuentas de terminal:
 *  - con la de la comisión (10 ¢, ±3 días) el candado **no veía 22 de los 695 cobros de la tienda** —16 difieren del
 *    depósito entre 16 y 94 centavos, 3 van fechados 4 o 5 días después— y el detector escribía **2 cobros dobles**;
 *  - con $1 y ±7 días ve **692 de 695** y marca los mismos 2 depósitos sin cobro casado que ya marcaba; abrir más no
 *    ve ninguno más (los 3 restantes están a 23 y 31 días: casamientos por coincidencia de importe) y empieza a
 *    marcar de más (a $2, 7 sin cobro).
 */
export const TOLERANCIA_CANDADO: ToleranciaDeposito = { centavos: 100, dias: 7 };

/**
 * `[CB.102.2]` **El candado, del lado del detector: los depósitos que la tienda ya cobró en Kepler.** Un depósito está
 * cobrado si algún `U-A-5` es «su depósito» (`esSuDeposito`, el predicado de la comisión) con `TOLERANCIA_CANDADO`.
 * Alimenta `EntradaDepositosTerminal.cobrados`, y un día con uno solo cede entero (`la_tienda_ya_lo_tecleo`).
 *
 * ⛔ Conservador a propósito: un `U-A-5` que casa con dos depósitos marca a los dos. Ceder de más deja un día a la
 * vista; escribir doble sobrecobra el corte en silencio. El escritor (`[CB.103]`) repite esta búsqueda contra el
 * Kepler vivo, dentro de su transacción: el ODS puede venir atrasado.
 *
 * `[CB.103.2]` Con `sumado` marca también lo que la tienda cobró **sumado con otros depósitos** (`sumaQueLoCobra`). Sólo
 * se miran los cobros que traen su sucursal: sin ella el candado sumado es ruido (ver `CANDADO_SUMADO`).
 */
export function depositosYaCobrados(
  depositos: readonly DepositoTerminal[], cobros: readonly CobroDeLaTienda[],
  tolerancia: ToleranciaDeposito = TOLERANCIA_CANDADO,
  sumado?: { sucursalDe: (d: DepositoTerminal) => string | undefined },
): Set<string> {
  const out = new Set<string>();
  for (const d of depositos) {
    if (cobros.some((u) => esSuDeposito(u, d, tolerancia))) { out.add(d.id); continue; }
    if (!sumado) continue;
    const s = sumado.sucursalDe(d);
    if (!s) continue;
    const vecinos = vecinosDelDeposito(d, depositos, sumado.sucursalDe);
    if (vecinos.length && cobros.some((u) => u.sucursal === s && sumaQueLoCobra(d, vecinos, u))) out.add(d.id);
  }
  return out;
}

/** Un `U-A-5` de la tienda, para los candados. La sucursal hace falta sólo para el candado sumado. */
export interface CobroDeLaTienda extends Pick<DepositoKepler, 'cuenta' | 'importe' | 'fecha'> { sucursal?: string }

/**
 * `[CB.103.2]` **El candado sumado: la tienda a veces teclea UN `U-A-5` por la suma de 2 o 3 depósitos**, que el candado
 * de un depósito no ve. Es su cobro si iguala **al centavo** el depósito más 1 o 2 de sus vecinos (misma cuenta, MISMA
 * sucursal, a ±3 días), con la ventana de fechas del candado (±7 días).
 *
 * *Medido en noviembre, contra el Kepler del ODS:* explica **8 depósitos** que el candado de uno no veía. Placebo, con
 * los importes de los cobros corridos: casa ~0.6 % de los
 * depósitos por azar (5 de 811). ⛔ **Sin limitarlo a la sucursal es ruido**: una cuenta de terminal recibe los depósitos
 * de hasta 5 sucursales, y el mismo placebo casaba 210 de 811. Ceder por azar cuesta un día a la vista; no ver una suma,
 * un cobro doble.
 */
export const CANDADO_SUMADO = { centavos: 1, diasVecinos: 3, vecinosMax: 2 } as const;

const entreDias = (a: string, b: string): number => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

/** Los depósitos con los que la tienda pudo sumar a `d`: misma cuenta, misma sucursal, a ±3 días, distintos de él. */
export function vecinosDelDeposito(
  d: DepositoTerminal, depositos: readonly DepositoTerminal[], sucursalDe: (x: DepositoTerminal) => string | undefined,
): DepositoTerminal[] {
  const s = sucursalDe(d);
  if (!s) return [];
  return depositos.filter((x) => x.id !== d.id && x.cuenta === d.cuenta && sucursalDe(x) === s
    && Math.abs(entreDias(x.fecha, d.fecha)) <= CANDADO_SUMADO.diasVecinos);
}

/**
 * Si el cobro `u` es `d` más 1 o 2 de sus `vecinos` (al centavo; misma cuenta; a ±7 días de `d`), esos vecinos; si no,
 * `null`. ⛔ Los vecinos tienen que ser de la misma sucursal que `d` y que `u`: lo garantiza quien los arma
 * (`vecinosDelDeposito`, o el Kepler de la sucursal en el escritor).
 */
export function sumaQueLoCobra<V extends Pick<DepositoTerminal, 'id' | 'fecha' | 'importe'>>(
  d: Pick<DepositoTerminal, 'id' | 'cuenta' | 'fecha' | 'importe'>, vecinos: readonly V[], u: Pick<DepositoKepler, 'cuenta' | 'importe' | 'fecha'>,
): V[] | null {
  if (u.cuenta !== d.cuenta || Math.abs(entreDias(u.fecha, d.fecha)) > TOLERANCIA_CANDADO.dias) return null;
  const v = vecinos.filter((x) => x.id !== d.id && Math.abs(entreDias(x.fecha, d.fecha)) <= CANDADO_SUMADO.diasVecinos);
  const falta = centavos(u.importe) - centavos(d.importe);
  const casa = (c: number): boolean => Math.abs(falta - c) <= CANDADO_SUMADO.centavos;
  for (let i = 0; i < v.length; i++) {
    if (casa(centavos(v[i].importe))) return [v[i]];
    for (let j = i + 1; j < v.length; j++) if (casa(centavos(v[i].importe) + centavos(v[j].importe))) return [v[i], v[j]];
  }
  return null;
}

/**
 * `[CB.103.2]` **¿La tienda rotuló este cobro como tarjeta?** La referencia (`kdm1.c11`) del `U-A-5`, sin lo que no son
 * letras, dice TARJ… o una de sus erratas medidas (TRJETA, TAJETA, TARJTA).
 *
 * *Medido en noviembre, con un testigo independiente (el importe):* de los 763 `U-A-5` aplicados a cortes que el importe
 * prueba tarjeta, **723 lo dicen (95 %)**; lo que no detenía nada después de DDT1 dice PRACTICAJA, TRANSFERENCIA,
 * EFECTIVO, una ruta o un número. Atrapa el caso que ningún importe ve: en noviembre, una tienda tecleó la tarjeta de un
 * día con otros importes que los del banco (dos cobros «TARJETA» por ~$1.8 mil contra dos depósitos por ~$2.2 mil);
 * sin esta regla la Suite lo habría cobrado otra vez. Equivocarse aquí es ceder: nunca escribe de más.
 */
export function diceTarjeta(referencia: string | null | undefined): boolean {
  return /TARJ|TRJ|TAJET/.test(String(referencia ?? '').toUpperCase().replace(/[^A-Z]/g, ''));
}

export interface Busqueda { soluciones: DepositoTerminal[][]; agotada: boolean }

/**
 * Las combinaciones de `candidatos` —a lo más uno por (cuenta, terminal, clase)— cuya suma difiere de `meta` en no más
 * de `tolerancia` centavos. Se detiene al encontrar `tope` (para saber si es única basta con dos) o al pasar `topeRamas`
 * (entonces `agotada`: no se terminó de buscar).
 */
export function combinacionesQueCuadran(
  candidatos: readonly DepositoTerminal[], metaCentavos: number, tolerancia = CENTAVOS_DE_CUADRE, tope = 2, topeRamas = TOPE_RAMAS,
): Busqueda {
  const porGrupo = new Map<string, DepositoTerminal[]>();
  for (const d of candidatos) {
    const k = `${d.cuenta}|${d.terminal}|${d.clase}`;
    (porGrupo.get(k) ?? porGrupo.set(k, []).get(k)!).push(d);
  }
  const grupos = [...porGrupo.keys()].sort().map((k) => porGrupo.get(k)!.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  // Lo más que pueden sumar los grupos que faltan: si ni así se alcanza la meta, la rama no sirve.
  const maxResto = new Array<number>(grupos.length + 1).fill(0);
  for (let g = grupos.length - 1; g >= 0; g--) maxResto[g] = maxResto[g + 1] + Math.max(0, ...grupos[g].map((d) => centavos(d.importe)));
  const soluciones: DepositoTerminal[][] = [];
  let ramas = 0;
  let agotada = false;
  const elegidos: DepositoTerminal[] = [];
  const buscar = (g: number, suma: number): void => {
    if (agotada || soluciones.length >= tope) return;
    if (++ramas > topeRamas) { agotada = true; return; }
    if (suma > metaCentavos + tolerancia || suma + maxResto[g] < metaCentavos - tolerancia) return;
    if (g === grupos.length) {
      if (elegidos.length && Math.abs(suma - metaCentavos) <= tolerancia) soluciones.push([...elegidos]);
      return;
    }
    buscar(g + 1, suma);
    for (const d of grupos[g]) {
      elegidos.push(d);
      buscar(g + 1, suma + centavos(d.importe));
      elegidos.pop();
    }
  };
  buscar(0, 0);
  return { soluciones, agotada };
}

const porFechaCuentaClase = (a: DepositoTerminal, b: DepositoTerminal): number =>
  a.fecha.localeCompare(b.fecha) || a.cuenta.localeCompare(b.cuenta) || a.clase.localeCompare(b.clase) || a.id.localeCompare(b.id);
const porCajaFolio = (a: TurnoArqueo, b: TurnoArqueo): number => Number(a.caja) - Number(b.caja) || Number(a.folio) - Number(b.folio);

/**
 * Cuánto recibe cada corte del día, en centavos. Primero, cada corte con tarjeta recibe la tarjeta que cobró su caja,
 * **hasta donde le alcance el saldo**; lo que sobre va a los demás cortes del MISMO día con saldo. Nunca a otro día: el
 * día es lo probado, la caja no.
 *
 * ⭐ Por qué no basta la tarjeta de cada caja: la tienda aplica su efectivo y su tarjeta a una caja cualquiera del día
 * (`CB.101.4`, punto 5), así que el saldo de un corte suelto no es lo que cobró esa caja. Medido en el control de
 * noviembre: de 38 días con una sola combinación, en 31 el saldo de un corte no alcanzaba su tarjeta pero el del día sí.
 *
 * `null` si los cortes del día, juntos, deben menos que los depósitos.
 */
function capacidades(totalCentavos: number, delDia: readonly { turno: TurnoArqueo; corte: CorteKepler }[]): Map<string, number> | null {
  const cap = new Map<string, number>();
  const saldo = (c: CorteKepler): number => Math.max(0, centavos(c.saldo));
  let resto = totalCentavos;
  for (const x of delDia) {
    if (resto <= 0) break;
    const toma = Math.min(resto, centavos(x.turno.tarjeta), saldo(x.corte));
    if (toma > 0) { cap.set(x.corte.folio, (cap.get(x.corte.folio) ?? 0) + toma); resto -= toma; }
  }
  for (const x of delDia) {
    if (resto <= 0) break;
    const libre = saldo(x.corte) - (cap.get(x.corte.folio) ?? 0);
    const toma = Math.min(resto, libre);
    if (toma > 0) { cap.set(x.corte.folio, (cap.get(x.corte.folio) ?? 0) + toma); resto -= toma; }
  }
  return resto > 0 ? null : cap;
}

/** Reparte los depósitos, en orden y cada uno completo, entre las capacidades de los cortes. Un renglón por (depósito, corte). */
function repartir(
  depositos: readonly DepositoTerminal[], delDia: readonly { turno: TurnoArqueo; corte: CorteKepler }[], cap: ReadonlyMap<string, number>,
): Map<string, AplicacionACorte[]> {
  const cola = delDia.filter((x, i, xs) => (cap.get(x.corte.folio) ?? 0) > 0 && xs.findIndex((y) => y.corte.folio === x.corte.folio) === i)
    .map((x) => ({ corte: x.corte, c: cap.get(x.corte.folio)! }));
  const out = new Map<string, AplicacionACorte[]>();
  let j = 0;
  for (const d of depositos) {
    let falta = centavos(d.importe);
    const apl: AplicacionACorte[] = [];
    while (falta > 0 && j < cola.length) {
      const toma = Math.min(falta, cola[j].c);
      apl.push({ corte: cola[j].corte.folio, referencia: cola[j].corte.referencia, importe: toma / 100 });
      cola[j].c -= toma;
      falta -= toma;
      if (cola[j].c <= 0) j++;
    }
    out.set(d.id, apl);
  }
  return out;
}

/**
 * La regla de `[CB.101.6]`: qué depósitos tienen su día de venta probado por el banco y el POS a la vez, y cómo se
 * reparten entre los cortes de ese día. Todo lo demás sale como día detenido con su motivo, o no sale (el depósito
 * que ninguna búsqueda tocó sigue esperando).
 */
export function depositosConDiaProbado(
  e: EntradaDepositosTerminal, opciones: { tolerancia?: number; topeRamas?: number } = {},
): ResultadoDepositosTerminal {
  const tolerancia = opciones.tolerancia ?? CENTAVOS_DE_CUADRE;
  const topeRamas = opciones.topeRamas ?? TOPE_RAMAS;
  const sinSucursal: DepositoTerminal[] = [];
  const porSucursal = new Map<string, DepositoTerminal[]>();
  for (const d of e.depositos) {
    const s = e.terminales.get(llaveDeTerminal(d.cuenta, d.terminal))?.sucursal;
    if (!s) { sinSucursal.push(d); continue; }
    (porSucursal.get(s) ?? porSucursal.set(s, []).get(s)!).push(d);
  }
  // Las cuentas de terminal de cada sucursal: la descarga de TODAS tiene que llegar a D+5.
  const cuentasDe = new Map<string, Set<string>>();
  for (const [llave, { sucursal }] of e.terminales) {
    const cuenta = llave.slice(0, llave.lastIndexOf('|'));
    (cuentasDe.get(sucursal) ?? cuentasDe.set(sucursal, new Set()).get(sucursal)!).add(cuenta);
  }
  const turnosDe = new Map<string, TurnoArqueo[]>();
  for (const t of e.turnos) {
    const k = `${t.sucursal}|${t.dia}`;
    (turnosDe.get(k) ?? turnosDe.set(k, []).get(k)!).push(t);
  }
  const corteDe = new Map(e.cortes.map((c) => [`${c.sucursal}|${c.referencia}`, c]));

  const detenidos: DiaDetenido[] = [];
  const detener = (sucursal: string, dia: string, motivo: MotivoDia, detalle: string, depositos: readonly DepositoTerminal[] = []): void => {
    detenidos.push({ sucursal, dia, motivo, detalle, depositos: depositos.map((d) => d.id) });
  };
  const propuestas: { sucursal: string; dia: string; depositos: DepositoTerminal[]; turnos: TurnoArqueo[]; prueba: PruebaDelDia }[] = [];

  // [CB.102.3] Primero el calendario: el depósito cuyo día lo dice el calendario no entra a ninguna combinación.
  const porCalendario = new Map<string, DepositoTerminal[]>();
  const deCalendario = new Set<string>();
  if (e.calendario) {
    // [CB.102.4] Sin depósito de la terminal el día anterior, éste junta más de un día de venta: no se decide por calendario.
    const depositoEl = e.calendario.diasConDeposito;
    for (const [sucursal, ds] of porSucursal) {
      if (!e.calendario.sucursales.has(sucursal)) continue;
      for (const d of ds) {
        const dia = diaDeVentaPorCalendario(d.fecha, e.calendario.bancario);
        if (!dia || (depositoEl && !depositoEl.has(diaDeDeposito(d.cuenta, d.terminal, dia)))) continue;
        const k = `${sucursal}|${dia}`;
        (porCalendario.get(k) ?? porCalendario.set(k, []).get(k)!).push(d);
        deCalendario.add(d.id);
      }
    }
  }

  for (const k of [...new Set([...turnosDe.keys(), ...porCalendario.keys()])].sort()) {
    const turnos = turnosDe.get(k) ?? [];
    const [sucursal, dia] = k.split('|');
    const delCalendario = porCalendario.get(k);
    if (delCalendario) {
      if (!turnos.length) {
        detener(sucursal, dia, 'corte_no_existe', `el arqueo del POS no tiene turnos del ${dia}: no hay corte a cuál aplicar`, delCalendario);
      } else if (turnos.some((t) => !t.cerrado)) {
        detener(sucursal, dia, 'cajas_abiertas', `${turnos.filter((t) => !t.cerrado).length} turno(s) del día sin cerrar: su corte todavía puede cambiar`, delCalendario);
      } else {
        propuestas.push({ sucursal, dia, depositos: delCalendario.slice().sort(porFechaCuentaClase), turnos, prueba: 'calendario' });
      }
      continue;
    }
    const meta = turnos.reduce((s, t) => s + centavos(t.tarjeta), 0);
    if (meta <= 0) continue;
    if (!porSucursal.has(sucursal) && !cuentasDe.has(sucursal)) continue; // la sucursal no tiene terminal
    if (turnos.some((t) => !t.cerrado)) {
      detener(sucursal, dia, 'cajas_abiertas', `${turnos.filter((t) => !t.cerrado).length} turno(s) del día sin cerrar: su tarjeta todavía puede cambiar`);
      continue;
    }
    const hasta = masDias(dia, VENTANA_DIAS);
    const faltan = [...(cuentasDe.get(sucursal) ?? [])].filter((c) => (e.descargaHasta.get(c) ?? '') < hasta).sort();
    if (faltan.length) {
      detener(sucursal, dia, 'descarga_incompleta', `la descarga de ${faltan.join(', ')} no llega al ${hasta}`);
      continue;
    }
    const desde = masDias(dia, 1);
    const candidatos = (porSucursal.get(sucursal) ?? []).filter((d) => d.fecha >= desde && d.fecha <= hasta && !deCalendario.has(d.id));
    const b = combinacionesQueCuadran(candidatos, meta, tolerancia, 2, topeRamas);
    if (b.agotada) {
      detener(sucursal, dia, 'demasiadas_combinaciones', `${candidatos.length} depósitos candidatos: la búsqueda pasó de ${topeRamas} ramas sin terminar`, candidatos);
    } else if (!b.soluciones.length) {
      detener(sucursal, dia, 'sin_combinacion', `la tarjeta del día suma ${pesos(meta)} y ninguna combinación de los ${candidatos.length} depósitos la iguala`, candidatos);
    } else if (b.soluciones.length > 1) {
      detener(sucursal, dia, 'varias_combinaciones', `más de una combinación de depósitos suma ${pesos(meta)}: no se sabe cuál es`, candidatos);
    } else {
      propuestas.push({ sucursal, dia, depositos: b.soluciones[0].slice().sort(porFechaCuentaClase), turnos, prueba: 'combinacion' });
    }
  }

  // Un depósito que cuadra con dos días no es de ninguno.
  const reclamos = new Map<string, number>();
  for (const p of propuestas) for (const d of p.depositos) reclamos.set(d.id, (reclamos.get(d.id) ?? 0) + 1);

  const cobros: CobroProbado[] = [];
  for (const p of propuestas) {
    const { sucursal, dia, depositos } = p;
    const dobles = depositos.filter((d) => (reclamos.get(d.id) ?? 0) > 1);
    if (dobles.length) {
      detener(sucursal, dia, 'deposito_en_dos_dias', `${dobles.length} depósito(s) cuadran también con otro día`, depositos);
      continue;
    }
    const cortesDelDia = p.turnos.map((turno) => ({ turno, corte: corteDe.get(`${sucursal}|${referenciaDeCorte(turno.caja, turno.folio)}`) }));
    const tecleados = depositos.filter((d) => e.cobrados.has(d.id));
    const conTarjeta = cortesDelDia.filter((x) => x.corte?.conTarjeta);
    if (tecleados.length || conTarjeta.length) {
      detener(sucursal, dia, 'la_tienda_ya_lo_tecleo',
        tecleados.length
          ? `${tecleados.length} depósito(s) del día ya tienen su U-A-5 en Kepler, solo o sumado con otros`
          : `el corte ${conTarjeta[0].corte!.referencia} ya recibió un cobro que la tienda rotuló «tarjeta»`, depositos);
      continue;
    }
    // Los cortes con tarjeta primero (su tarjeta es lo que deben recibir), luego los demás del día, por caja y folio.
    const ordenados = cortesDelDia.slice().sort((a, b) => Number(centavos(b.turno.tarjeta) > 0) - Number(centavos(a.turno.tarjeta) > 0) || porCajaFolio(a.turno, b.turno));
    const sinCorte = ordenados.find((x) => !x.corte && centavos(x.turno.tarjeta) > 0);
    if (sinCorte) {
      detener(sucursal, dia, 'corte_no_existe', `el corte de la ${referenciaDeCorte(sinCorte.turno.caja, sinCorte.turno.folio)} no está en Kepler`, depositos);
      continue;
    }
    const delDia = ordenados.filter((x): x is { turno: TurnoArqueo; corte: CorteKepler } => !!x.corte);
    const total = depositos.reduce((s, d) => s + centavos(d.importe), 0);
    const cap = capacidades(total, delDia);
    if (!cap) {
      const saldoDia = delDia.reduce((s, x) => s + Math.max(0, centavos(x.corte.saldo)), 0);
      detener(sucursal, dia, 'corte_debe_menos', `los cortes del día deben ${pesos(saldoDia)} y los depósitos suman ${pesos(total)}`, depositos);
      continue;
    }
    const reparto = repartir(depositos, delDia, cap);
    for (const d of depositos) cobros.push({ deposito: d, sucursal, diaVenta: dia, aplicaciones: reparto.get(d.id)!, prueba: p.prueba });
  }
  return { cobros, detenidos, sinSucursal };
}
