import { cobroYaEnKepler, type CobroClienteDto, type CobrosClientesDto, type MotivoCobroAManoDto, type PagoPendienteDeClienteDto, type RegistroDeLaSuiteDto, type TestigoKeplerDto } from '@megadulces/contracts';

import type { FacturaQueCuadra } from '../../collection-deposits/facturas-que-cuadran';
import type { HechosCobrosClientes } from './cobros-clientes.query';
import { proponerCobro, type PropuestaCobro } from './propuesta-cobro';
import { saldoAlDia, testigoDeKepler } from './sombra-cobro';

/**
 * `[CAU.1.4]` — **La bandeja de cobros de clientes, armada de los hechos.** Puro: lo mismo que la sombra retroactiva,
 * ahora por rango y para la pantalla. Para cada depósito: la propuesta con el saldo que la factura tenía ese día, y, si
 * está lista, el testigo de Kepler. Los `sin_referencia` sólo se cuentan: son la mayoría y no hay nada que mostrarles.
 */
type PorCuenta = Map<string, HechosCobrosClientes['facturas']>;

function facturasPorCuenta(hechos: HechosCobrosClientes): PorCuenta {
  const porCuenta: PorCuenta = new Map();
  for (const f of hechos.facturas) {
    const k = `${f.sucursal}|${f.cliente}`;
    const lista = porCuenta.get(k);
    if (lista) lista.push(f); else porCuenta.set(k, [f]);
  }
  return porCuenta;
}

/** La propuesta de UN depósito, con el saldo que cada factura tenía ese día: la misma que pinta la bandeja. */
function propuestaDe(hechos: HechosCobrosClientes, porCuenta: PorCuenta, d: HechosCobrosClientes['depositos'][number]): PropuestaCobro {
  const facturasDe = (sucursal: string, cliente: string): FacturaQueCuadra[] => (porCuenta.get(`${sucursal}|${cliente}`) ?? [])
    .map((f) => ({ f, saldo: saldoAlDia(f, d.fecha) }))
    .filter((x): x is { f: (typeof x)['f']; saldo: number } => x.saldo !== null && x.saldo > 0.005)
    .map(({ f, saldo }) => ({ doc_code: f.doc_code, folio: f.folio, importe: f.importe, saldo, fecha: f.fecha, vencimiento: f.vencimiento }));
  return proponerCobro(d, hechos.clientes, facturasDe);
}

/** `[CAU.1.3]` La propuesta del depósito `lineKey`, para el alta: la decide el servidor, no la pantalla. */
export function propuestaDelDeposito(hechos: HechosCobrosClientes, lineKey: string): PropuestaCobro | null {
  const d = hechos.depositos.find((x) => x.line_key === lineKey);
  return d ? propuestaDe(hechos, facturasPorCuenta(hechos), d) : null;
}

export function armarCobrosClientes(hechos: HechosCobrosClientes, desde: string, hasta: string): CobrosClientesDto {
  const porCuenta = facturasPorCuenta(hechos);
  const nombres = new Map<string, string>();
  for (const c of hechos.clientes) if (c.nombre && !nombres.has(`${c.sucursal}|${c.codigo}`)) nombres.set(`${c.sucursal}|${c.codigo}`, c.nombre);
  const nombreDe = (sucursal: string, cliente: string): string | null => nombres.get(`${sucursal}|${cliente}`) ?? null;
  const usados = new Set<string>();
  const testigo: Record<TestigoKeplerDto, number> = { coincide: 0, otra_factura: 0, otro_cliente: 0, otra_forma_de_pago: 0, sin_cobro: 0 };
  const aMano: Partial<Record<MotivoCobroAManoDto, number>> = {};
  const renglones: CobroClienteDto[] = [];
  let listas = 0;

  for (const d of hechos.depositos) {
    const p = propuestaDe(hechos, porCuenta, d);

    if (p.estado === 'a_mano') {
      aMano[p.motivo] = (aMano[p.motivo] ?? 0) + 1;
      if (p.motivo === 'sin_referencia') continue;
      const una = p.cuentas.length === 1 ? p.cuentas[0] : null;
      renglones.push({
        renglon_banco: d.line_key, fecha_banco: d.fecha, importe: p.importe, evidencia: p.evidencia, estado: 'a_mano',
        motivo: p.motivo, por: p.por, sucursal: una?.sucursal ?? null, cliente: una?.cliente ?? null,
        cliente_nombre: una ? nombreDe(una.sucursal, una.cliente) : null,
        cuentas: p.cuentas.map((c) => ({ ...c, nombre: nombreDe(c.sucursal, c.cliente) })),
        factura: null, forma_pago: null, testigo: null, cobro_kepler: null, registro: null, registrable: false, bloqueo: null,
      });
      continue;
    }

    listas++;
    const t = testigoDeKepler({ sucursal: p.sucursal, cliente: p.cliente, factura: p.factura.folio, importe: p.importe, dia: d.fecha, forma_pago: p.forma_pago }, hechos.cobros, usados);
    testigo[t.testigo]++;
    renglones.push({
      renglon_banco: d.line_key, fecha_banco: d.fecha, importe: p.importe, evidencia: p.evidencia, estado: 'lista',
      motivo: null, por: p.por, sucursal: p.sucursal, cliente: p.cliente, cliente_nombre: nombreDe(p.sucursal, p.cliente),
      cuentas: [{ sucursal: p.sucursal, cliente: p.cliente, nombre: nombreDe(p.sucursal, p.cliente) }],
      factura: { folio: p.factura.folio, fecha: p.factura.fecha ?? '', saldo: p.factura.saldo }, forma_pago: p.forma_pago,
      testigo: t.testigo, cobro_kepler: t.cobro ? { ...t.cobro, facturas: [...t.cobro.facturas] } : null,
      registro: null, registrable: false, bloqueo: null,
    });
  }

  return {
    desde, hasta, depositos: hechos.depositos.length, renglones, registro_activo: [],
    resumen: { listas, a_mano: aMano, testigo }, cartera_al: hechos.cartera_al, sin_timbre: [],
  };
}

/**
 * `[CAU.1.3]` La bandeja con lo que la Suite ya hizo en Kepler (su bitácora, por renglón del banco) y si cada depósito se
 * puede registrar desde aquí. Puro: las sucursales activas las dice quien sabe del interruptor.
 *  - Se registra sólo lo `lista` que Kepler no tiene (`sin_cobro`) y que la Suite no registró ya (`escrito`/`cedido`).
 *  - `bloqueo` dice lo único que lo impide: la forma de pago sin medir antes que la sucursal (es lo que no se arregla
 *    encendiendo nada).
 */
export function conRegistro(
  b: CobrosClientesDto,
  registros: ReadonlyMap<string, RegistroDeLaSuiteDto>,
  activas: ReadonlySet<string>,
  formasMedidas: ReadonlySet<string>,
): CobrosClientesDto {
  const renglones = b.renglones.map((x): CobroClienteDto => {
    const registro = registros.get(x.renglon_banco) ?? null;
    const hecho = registro?.estado === 'escrito' || registro?.estado === 'cedido';
    const candidato = x.estado === 'lista' && x.testigo === 'sin_cobro' && !hecho && !!x.sucursal;
    const bloqueo = !candidato ? null
      : !x.forma_pago || !formasMedidas.has(x.forma_pago) ? 'forma_de_pago' as const
        : !activas.has(x.sucursal as string) ? 'sucursal_inactiva' as const : null;
    return { ...x, registro, registrable: candidato && !bloqueo, bloqueo };
  });
  return { ...b, renglones, registro_activo: [...activas].sort() };
}

/**
 * `[CAU.1.7]` Los renglones de UNA cuenta: donde es la propuesta (`lista`) o una de las candidatas (`a_mano`). Puro.
 * El código se compara como lo compara la propuesta (sin espacios, en mayúsculas).
 */
export function renglonesDeLaCuenta(renglones: readonly CobroClienteDto[], sucursal: string, cliente: string): CobroClienteDto[] {
  const c = cliente.trim().toUpperCase();
  const es = (s: string | null, k: string | null) => s === sucursal && (k ?? '').trim().toUpperCase() === c;
  return renglones.filter((x) => es(x.sucursal, x.cliente) || x.cuentas.some((k) => es(k.sucursal, k.cliente)));
}

const DISTINTO = new Set(['otra_factura', 'otro_cliente', 'otra_forma_de_pago']);

/**
 * `[CAU.1.7]` Los depósitos listos que Kepler no tiene igual, contados por cliente: lo que espera a Crédito. Primero
 * los que tienen algo que revisar, luego por importe. Puro.
 */
export function pendientesPorCliente(renglones: readonly CobroClienteDto[]): PagoPendienteDeClienteDto[] {
  const por = new Map<string, PagoPendienteDeClienteDto>();
  for (const x of renglones) {
    if (x.estado !== 'lista' || !x.sucursal || !x.cliente || cobroYaEnKepler(x)) continue;
    const k = `${x.sucursal}|${x.cliente.trim().toUpperCase()}`;
    const p = por.get(k) ?? { sucursal: x.sucursal, cliente: x.cliente.trim(), cliente_nombre: x.cliente_nombre, depositos: 0, importe: 0, revisar: 0, registrables: 0 };
    p.depositos++;
    p.importe = Math.round((p.importe + x.importe) * 100) / 100;
    const aMedias = x.registro?.estado === 'en_duda' || x.registro?.estado === 'escribiendo' || x.registro?.estado === 'rechazado';
    if (DISTINTO.has(x.testigo ?? '') || aMedias) p.revisar++;
    if (x.registrable) p.registrables++;
    por.set(k, p);
  }
  return [...por.values()].sort((a, b) => b.revisar - a.revisar || b.importe - a.importe);
}

/**
 * `[CAU.1.7]` Los depósitos que la pasada sin clic intenta: listos, registrables (sucursal con escritura y forma de pago
 * medida), de una sucursal con el interruptor sin clic, que Kepler no tiene y que la Suite NUNCA intentó (lo rechazado o
 * en duda espera a una persona). Lo más viejo primero. Puro.
 */
export function candidatosSinClic(renglones: readonly CobroClienteDto[], sinClic: (sucursal: string) => boolean): string[] {
  return renglones
    .filter((x) => x.estado === 'lista' && x.registrable && !x.registro && x.testigo === 'sin_cobro' && !!x.sucursal && sinClic(x.sucursal))
    .sort((p, q) => p.fecha_banco.localeCompare(q.fecha_banco) || p.renglon_banco.localeCompare(q.renglon_banco))
    .map((x) => x.renglon_banco);
}
