import type { DepositoSinClienteDto } from '@megadulces/contracts';

import type { FacturaQueCuadra } from '../../collection-deposits/facturas-que-cuadran';
import type { CuentaDelRenglon } from './asignar-cliente.query';
import { propuestasDeLosDepositos } from './cobros-clientes.armado';
import type { FacturaDeCartera, HechosCobrosClientes } from './cobros-clientes.query';
import {
  doctoDe, esFacturaFiscal, repartirCobro, type EleccionDeReparto, type PropuestaCobro, type ResultadoReparto,
} from './propuesta-cobro';
import { saldoAlDia, type CobroKepler } from './sombra-cobro';

/**
 * `[CAU.8.12]` — **Cobros › Asignar cliente.** Un depósito sin clave ni RFC (`sin_referencia`) no dice de quién es:
 * hoy la Suite sólo lo cuenta y Crédito lo captura a mano en Kepler, unos 34 por día hábil (medido en diciembre). Aquí
 * la persona elige el cliente y el servidor sigue con el mismo reparto de siempre (`repartirCobro`): cada factura de esa
 * cuenta, fiscal, PPD, viva y con saldo; la suma al centavo; la forma de pago la dice el banco.
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CAU_COBRANZA_AUTOMATICA.md §8.12 (D-A1 a D-A4).
 * Todo puro: lo que se lee de la base lo trae quien llama.
 */

/** Lo que guarda la marca de la cuenta (D-A4): desde qué día sus depósitos sin clave entran a «Sin cliente». */
export interface CuentaQueRecibeCobros {
  /** `finance.bank_accounts.credit_collections_since`, `YYYY-MM-DD`. `null` = la cuenta no recibe cobros de crédito. */
  desde: string | null;
}

/**
 * `[CAU.8.12]` D-A1: ¿entra el depósito a «Sin cliente»? Sólo si no trae clave ni RFC, su cuenta recibe cobros de
 * crédito desde antes del día del depósito, la conciliación de Bancos no lo ligó a otro documento (una venta de contado,
 * por ejemplo) y la Suite no lo registró ya.
 */
export function entraASinCliente(x: {
  propuesta: PropuestaCobro;
  fecha: string;
  cuenta: CuentaQueRecibeCobros | null;
  ligadoPorLaConciliacion: boolean;
  registradoPorLaSuite: boolean;
}): boolean {
  if (x.propuesta.estado !== 'a_mano' || x.propuesta.motivo !== 'sin_referencia') return false;
  if (!x.cuenta?.desde || x.fecha < x.cuenta.desde) return false;
  return !x.ligadoPorLaConciliacion && !x.registradoPorLaSuite;
}

/**
 * `[CAU.8.12]` Lo que el servidor revisa antes de aceptar un cliente asignado, aparte del reparto: que lo pidió una
 * persona (D-A2: nunca solo) y que el depósito pasa D-A1 en el servidor, no sólo en la pantalla. `null` = se puede
 * seguir con `asignarCliente`. La bitácora por renglón cuida que dos personas a la vez no escriban dos veces.
 */
export function porQueNoSeAsigna(x: {
  base: PropuestaCobro;
  fecha: string;
  origen: 'clic' | 'sin_clic';
  cuenta: CuentaDelRenglon | null;
}): string | null {
  if (x.origen !== 'clic') return 'Un depósito sin cliente sólo se registra con el clic de una persona';
  if (x.cuenta?.ligado) return 'La conciliación de Bancos ya ligó este depósito a un documento de Kepler: no es un cobro por asignar';
  if (!entraASinCliente({ propuesta: x.base, fecha: x.fecha, cuenta: x.cuenta, ligadoPorLaConciliacion: false, registradoPorLaSuite: false })) {
    return 'La cuenta de este depósito no recibe cobros de crédito: márcala primero o captúralo en Kepler';
  }
  return null;
}

/**
 * `[CAU.8.12]` El reparto con el cliente que eligió la persona. La única diferencia con `repartirCobro` es de dónde sale
 * la cuenta: el depósito no la dice, la dice Crédito. Todo lo demás (factura por factura, la suma, la forma de pago) lo
 * rehace `repartirCobro`. El servidor lo llama sólo después de comprobar D-A1 con `entraASinCliente`.
 */
export function asignarCliente(
  base: PropuestaCobro,
  textos: Array<string | null | undefined>,
  eleccion: EleccionDeReparto,
  facturasDeLaCuenta: readonly FacturaQueCuadra[],
): ResultadoReparto {
  if (base.estado !== 'a_mano' || base.motivo !== 'sin_referencia') {
    return { ok: false, motivo: 'Este depósito ya dice de qué cliente es: se registra desde su renglón, no asignándolo' };
  }
  const sucursal = String(eleccion?.sucursal ?? '').trim();
  const cliente = String(eleccion?.cliente ?? '').trim();
  if (!/^\d{2}$/.test(sucursal) || !cliente) return { ok: false, motivo: 'Escoge la sucursal y el cliente' };
  const r = repartirCobro(
    { ...base, motivo: 'sin_factura_exacta', cuentas: [{ sucursal, cliente }], por: 'persona', evidencia: 'Asignado por Crédito' },
    textos, { ...eleccion, sucursal, cliente }, facturasDeLaCuenta,
  );
  return r;
}

/** `[CAU.8.12]` Lo que la Suite propone por importe: una sola factura viva que cuadra al centavo, o por qué no. */
export type PropuestaPorImporte =
  | { estado: 'una'; sucursal: string; cliente: string; docto: string; saldo: number; se_puede_registrar: boolean; por_que_no: string | null }
  | { estado: 'ninguna' }
  | { estado: 'varias'; cuantas: number };

/**
 * `[CAU.8.12]` La factura viva que cuadra sola con el depósito, en la cartera de todas las sucursales, con el saldo que
 * tenía el día del depósito (`saldoAlDia`). Medido en diciembre: de los depósitos sin clave que Crédito cobró a mano,
 * 3 de cada 10 tenían una sola; la Suite habría propuesto al cliente correcto en 95 de cada 100. Por eso D-A2: se
 * propone, nunca se registra sola. Con dos o más no se escoge: la persona busca.
 */
export function propuestaPorImporte(deposito: { importe: number; fecha: string }, facturas: readonly FacturaDeCartera[]): PropuestaPorImporte {
  const centavos = Math.round(Number(deposito.importe) * 100);
  if (!(centavos > 0)) return { estado: 'ninguna' };
  const cuadran = facturas.filter((f) => {
    const s = saldoAlDia(f, deposito.fecha);
    return s !== null && Math.round(s * 100) === centavos;
  });
  if (!cuadran.length) return { estado: 'ninguna' };
  if (cuadran.length > 1) return { estado: 'varias', cuantas: cuadran.length };
  const f = cuadran[0];
  const fiscal = esFacturaFiscal(f.doc_code);
  const ppd = f.metodo_pago === undefined || f.metodo_pago === 'PPD';
  const viva = Number(f.saldo) > 0.005;
  const por_que_no = !viva ? 'La factura ya se saldó en Kepler después del depósito'
    : !fiscal ? 'La factura no es fiscal: su cobro se captura en Kepler'
      : !ppd ? `La factura ${f.metodo_pago ? `se timbró ${f.metodo_pago}` : 'no tiene timbre'}: no lleva complemento de pago`
        : null;
  return {
    estado: 'una', sucursal: f.sucursal, cliente: f.cliente.trim(), docto: doctoDe(f), saldo: Number(f.saldo),
    se_puede_registrar: por_que_no === null, por_que_no,
  };
}

/** Desde cuántos días antes del depósito un cobro de Kepler del mismo importe puede ser ese depósito. */
const DIAS_ANTES = 1;
/** Hasta cuántos días después: Crédito lo captura, en la mitad de los casos, a los dos días (medido en diciembre). */
const DIAS_DESPUES = 5;

/**
 * `[CAU.8.12]` Los cobros de Kepler (de cualquier cliente) por el mismo importe, al centavo, entre un día antes y cinco
 * después del depósito. Sin cliente no se puede afirmar que sea ese depósito: se avisa en el renglón («Kepler ya tiene
 * un cobro igual») y, si la persona elige ese mismo cliente, el registro se niega (`cobroDelDepositoEnKepler`).
 */
export function cobrosIgualesEnKepler(deposito: { importe: number; fecha: string }, cobros: readonly CobroKepler[]): CobroKepler[] {
  const centavos = Math.round(Number(deposito.importe) * 100);
  const desde = sumarDias(deposito.fecha, -DIAS_ANTES);
  const hasta = sumarDias(deposito.fecha, DIAS_DESPUES);
  return cobros.filter((k) => {
    const dia = String(k.fecha_pago ?? '').slice(0, 10);
    return Math.round(Number(k.total) * 100) === centavos && dia >= desde && dia <= hasta;
  });
}

/**
 * `[CAU.8.12]` El grupo «Sin cliente»: los depósitos del rango que pasan D-A1, cada uno con lo que la Suite propone por
 * importe y los cobros iguales que Kepler ya tiene. Primero los que tienen propuesta que se puede registrar (un clic),
 * después los demás; dentro, lo más nuevo arriba.
 */
export function armarSinCliente(
  hechos: HechosCobrosClientes,
  cuentas: ReadonlyMap<string, CuentaDelRenglon>,
  registrados: ReadonlySet<string>,
): DepositoSinClienteDto[] {
  const propuestas = propuestasDeLosDepositos(hechos, new Set(cuentas.keys()));
  const nombres = new Map<string, string>();
  for (const c of hechos.clientes) if (c.nombre && !nombres.has(`${c.sucursal}|${c.codigo}`)) nombres.set(`${c.sucursal}|${c.codigo}`, c.nombre);
  const nombreDe = (sucursal: string, cliente: string): string | null => nombres.get(`${sucursal}|${cliente.trim()}`) ?? null;
  const renglones: DepositoSinClienteDto[] = [];
  for (const d of hechos.depositos) {
    const cuenta = cuentas.get(d.line_key);
    const propuesta = propuestas.get(d.line_key);
    if (!cuenta || !propuesta) continue;
    if (!entraASinCliente({ propuesta, fecha: d.fecha, cuenta, ligadoPorLaConciliacion: cuenta.ligado, registradoPorLaSuite: registrados.has(d.line_key) })) continue;
    const p = propuestaPorImporte(d, hechos.facturas);
    renglones.push({
      renglon_banco: d.line_key, fecha_banco: d.fecha, importe: Number(d.importe), textos: d.textos.filter((t): t is string => !!t), cuenta: cuenta.cuenta,
      propuesta: p.estado === 'una' ? { ...p, cliente_nombre: nombreDe(p.sucursal, p.cliente) } : p,
      cobros_iguales: cobrosIgualesEnKepler(d, hechos.cobros).map((k) => ({
        sucursal: k.sucursal, folio: k.folio, cliente: k.cliente.trim(), cliente_nombre: nombreDe(k.sucursal, k.cliente), total: Number(k.total), fecha: k.fecha_pago.slice(0, 10),
      })),
    });
  }
  const primero = (r: DepositoSinClienteDto): number => (r.propuesta.estado === 'una' && r.propuesta.se_puede_registrar && !r.cobros_iguales.length ? 0 : 1);
  return renglones.sort((a, b) => primero(a) - primero(b) || b.fecha_banco.localeCompare(a.fecha_banco) || a.renglon_banco.localeCompare(b.renglon_banco));
}

const sumarDias = (dia: string, n: number): string => {
  const t = new Date(`${dia}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
