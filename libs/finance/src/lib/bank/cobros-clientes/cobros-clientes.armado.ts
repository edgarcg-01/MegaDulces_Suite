import { cobroYaEnKepler, type CobroClienteDto, type CobrosClientesDto, type MotivoCobroAManoDto, type OpenInvoiceDto, type PagoPendienteDeClienteDto, type RegistroDeLaSuiteDto, type TestigoKeplerDto } from '@megadulces/contracts';

import type { FacturaQueCuadra } from '../../collection-deposits/facturas-que-cuadran';
import type { HechosCobrosClientes } from './cobros-clientes.query';
import {
  FACTURAS_MAXIMAS_POR_COBRO, MOTIVOS_QUE_REPARTE_LA_PERSONA, doctoDe, esFacturaFiscal, formaDePagoDelRenglon, proponerCobro, type EleccionDeReparto, type PropuestaCobro,
} from './propuesta-cobro';
import { saldoAlDia, testigoDeKepler, type CobroKepler } from './sombra-cobro';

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

/** `[CAU.8.12]` La propuesta de varios depósitos a la vez (la misma que `propuestaDelDeposito`), sin rearmar la cartera por cada uno. */
export function propuestasDeLosDepositos(hechos: HechosCobrosClientes, lineKeys: ReadonlySet<string>): Map<string, PropuestaCobro> {
  const porCuenta = facturasPorCuenta(hechos);
  return new Map(hechos.depositos.filter((d) => lineKeys.has(d.line_key)).map((d) => [d.line_key, propuestaDe(hechos, porCuenta, d)]));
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
      // `[CAU.4.1]` Lo que Crédito ya tecleó en Kepler se dice: no espera a nadie (medido el 2026-12-17, 26 de 31
      // «sin factura exacta» ya tenían su cobro). La misma regla que apaga «Repartir».
      const yaEsta = cobroDelDepositoEnKepler({ cuentas: p.cuentas, importe: p.importe, fecha_banco: d.fecha }, hechos.cobros);
      renglones.push({
        renglon_banco: d.line_key, fecha_banco: d.fecha, importe: p.importe, evidencia: p.evidencia, estado: 'a_mano',
        motivo: p.motivo, por: p.por, sucursal: una?.sucursal ?? null, cliente: una?.cliente ?? null,
        cliente_nombre: una ? nombreDe(una.sucursal, una.cliente) : null,
        cuentas: p.cuentas.map((c) => ({ ...c, nombre: nombreDe(c.sucursal, c.cliente) })),
        factura: null, forma_pago: null, testigo: yaEsta ? 'coincide' : null,
        cobro_kepler: yaEsta ? { ...yaEsta, facturas: [...yaEsta.facturas] } : null, registro: null, registrable: false, bloqueo: null,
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
export function pendientesPorCliente(
  renglones: readonly CobroClienteDto[],
  paraRepartir: (x: CobroClienteDto) => ReadonlyArray<{ sucursal: string; cliente: string; nombre: string | null }> = () => [],
): PagoPendienteDeClienteDto[] {
  const por = new Map<string, PagoPendienteDeClienteDto>();
  for (const x of renglones) {
    // `[CAU.4.5]` Lo que no cuadra con una sola factura también espera a Crédito: en cada cuenta donde se puede repartir.
    for (const k of x.estado === 'a_mano' ? paraRepartir(x) : []) {
      const llave = `${k.sucursal}|${k.cliente}`;
      const p = por.get(llave) ?? { sucursal: k.sucursal, cliente: k.cliente, cliente_nombre: k.nombre, depositos: 0, importe: 0, revisar: 0, registrables: 0, por_repartir: 0 };
      p.depositos++;
      p.importe = Math.round((p.importe + x.importe) * 100) / 100;
      p.por_repartir = (p.por_repartir ?? 0) + 1;
      por.set(llave, p);
    }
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

/** `[CAU.4.5]` Días antes del depósito desde los que un cobro de Kepler del mismo importe se toma como el suyo. */
const DIAS_COBRO_PREVIO = 3;
/** `[CAU.4.5]` Lo que el cliente redondea hacia arriba al pagar: menos de un peso. */
const CENTAVOS_DE_REDONDEO = 100;

/**
 * `[CAU.4.5]` Las facturas fiscales vivas de UNA cuenta, con lo que les queda hoy, de la más vieja a la más nueva: entre
 * ellas reparte la persona. Es el saldo que Kepler revisa al dar de alta, no el del día del depósito. Puro.
 */
export function facturasParaRepartir(hechos: HechosCobrosClientes, sucursal: string, cliente: string): OpenInvoiceDto[] {
  const c = cliente.trim().toUpperCase();
  return hechos.facturas
    .filter((f) => f.sucursal === sucursal && f.cliente.trim().toUpperCase() === c && esFacturaFiscal(f.doc_code) && Number(f.saldo) > 0.005)
    .map((f) => ({
      docto: doctoDe(f), folio: f.folio, date: f.fecha, due_date: f.vencimiento, amount: Number(f.importe), balance: Math.round(Number(f.saldo) * 100) / 100,
      ...(f.metodo_pago !== undefined ? { payment_method: f.metodo_pago } : {}),
    }))
    .sort((a, b) => (a.date + a.docto).localeCompare(b.date + b.docto));
}

/** `[CAU.4.5]` Las facturas vivas de la cuenta en la forma que lee `repartirCobro`. */
export function facturasDeLaCuenta(hechos: HechosCobrosClientes, sucursal: string, cliente: string): FacturaQueCuadra[] {
  const c = cliente.trim().toUpperCase();
  return hechos.facturas
    .filter((f) => f.sucursal === sucursal && f.cliente.trim().toUpperCase() === c && Number(f.saldo) > 0.005)
    .map((f) => ({
      doc_code: f.doc_code, folio: f.folio, importe: Number(f.importe), saldo: Number(f.saldo), fecha: f.fecha, vencimiento: f.vencimiento,
      ...(f.metodo_pago !== undefined ? { metodo_pago: f.metodo_pago } : {}),
    }));
}

/**
 * `[CAU.4.5]` Marca `splittable` en los renglones de UNA cuenta. Se ofrece repartir sólo si: el cliente está claro y el
 * motivo es de reparto (`MOTIVOS_QUE_REPARTE_LA_PERSONA`), la cuenta es una de las candidatas, la Suite no lo registró
 * ya, **Kepler no tiene un cobro de ese cliente por ese importe** desde unos días antes del depósito (Crédito ya lo
 * tecleó: medido el 2026-12-16, 53 de 63), la sucursal registra desde la Suite y el banco dice una forma de pago medida.
 * Puro. El servidor lo vuelve a decidir todo al registrar.
 */
export function conReparto(
  renglones: readonly CobroClienteDto[],
  hechos: HechosCobrosClientes,
  sucursal: string,
  cliente: string,
  activas: ReadonlySet<string>,
  formasMedidas: ReadonlySet<string>,
): CobroClienteDto[] {
  const c = cliente.trim().toUpperCase();
  const textos = new Map(hechos.depositos.map((d) => [d.line_key, d.textos]));
  return renglones.map((x) => ({
    ...x,
    splittable: cuentasParaRepartir(x, hechos, textos, activas, formasMedidas).some((k) => k.sucursal === sucursal && k.cliente === c),
  }));
}

/**
 * `[CAU.4.5]` Las cuentas entre cuyas facturas se puede repartir UN depósito. Ninguna si ya está hecho: lo registró la
 * Suite, o Kepler tiene un cobro del mismo importe desde 3 días antes en CUALQUIERA de sus cuentas (el código del banco
 * no trae sucursal: Crédito lo pudo cobrar en otra). De las demás, sólo las de una sucursal encendida cuyas facturas
 * fiscales vivas, fechadas hasta el depósito, alcanzan su importe: si no alcanzan, ningún reparto cuadra.
 * *Medido el 2026-12-16: sin esta regla, 73 renglones decían «por repartir», casi todos en cuentas sin una sola factura.*
 * Puro.
 */
export function cuentasParaRepartir(
  x: CobroClienteDto,
  hechos: HechosCobrosClientes,
  textos: ReadonlyMap<string, HechosCobrosClientes['depositos'][number]['textos']>,
  activas: ReadonlySet<string>,
  formasMedidas: ReadonlySet<string>,
): Array<{ sucursal: string; cliente: string; nombre: string | null }> {
  if (x.estado !== 'a_mano' || !x.motivo || !MOTIVOS_QUE_REPARTE_LA_PERSONA.has(x.motivo)) return [];
  if (x.registro?.estado === 'escrito' || x.registro?.estado === 'cedido') return [];
  const forma = formaDePagoDelRenglon(textos.get(x.renglon_banco) ?? []);
  if (!forma || !formasMedidas.has(forma)) return [];
  if (cobroDelDepositoEnKepler(x, hechos.cobros)) return [];
  const centavos = Math.round(x.importe * 100);
  return x.cuentas
    .filter((k) => activas.has(k.sucursal))
    .filter((k) => {
      const cl = k.cliente.trim().toUpperCase();
      const vivas = hechos.facturas.filter((f) => f.sucursal === k.sucursal && f.cliente.trim().toUpperCase() === cl
        && esFacturaFiscal(f.doc_code) && Number(f.saldo) > 0.005 && f.fecha <= x.fecha_banco);
      return Math.round(vivas.reduce((s, f) => s + Number(f.saldo), 0) * 100) >= centavos;
    })
    .map((k) => ({ sucursal: k.sucursal, cliente: k.cliente.trim().toUpperCase(), nombre: k.nombre ?? null }));
}

/**
 * `[CAU.4.6]` **El reparto que hace la Suite sola** (Edgar, 2026-12-18: «hagámoslo en automático»). Puro: devuelve la
 * elección que haría Crédito, o `null` si el depósito tiene que esperar a una persona. La elección la vuelve a revisar
 * `repartirCobro` en el servidor y Kepler al armar el alta, igual que la de la persona.
 *
 * Sólo reparte cuando no hay nada que decidir:
 *  - de las cuentas que el depósito reconoce, **una sola** tiene algo por cobrar hasta la fecha del depósito (cualquier
 *    documento con saldo, fiscal o no): con dos, el dinero puede ser de cualquiera. ⭐ No se pide «una sola cuenta»: el
 *    mismo código existe en las nueve sucursales (el maestro no está sincronizado), y medido el 2026-12-18 los 12
 *    depósitos «sin factura exacta» que esperaban a Crédito reconocían 9 cuentas cada uno; con esa regla no se
 *    repartía ninguno. Sólo cuentan las sucursales donde la Suite registra cobros (`activas`): CEDIS tiene remisiones
 *    abiertas de 349 clientes y **cero** cobros en Kepler en 120 días (medido el 2026-12-18), así que ningún depósito
 *    se aplica ahí, y con ella en la cuenta ningún código quedaba con una sola. Y esa cuenta es de las que se pueden repartir (`cuentasParaRepartir`: forma de pago medida,
 *    sucursal encendida, facturas que alcanzan, Kepler sin el cobro);
 *  - la Suite nunca lo intentó (lo rechazado o en duda espera a una persona);
 *  - ⛔ Kepler no tiene **ningún** cobro de **ninguna** de esas cuentas desde 3 días antes del depósito, de cualquier
 *    importe: si Crédito ya lo capturó partido en varios cobros, `cobroDelDepositoEnKepler` no lo ve (busca el importe
 *    exacto) y repartirlo otra vez aplicaría dos veces el mismo dinero.
 *
 * La regla de imputación: si una factura viva vale exactamente el depósito, ésa (la más vieja, si hay varias): el cliente
 * pagó esa factura. Si no, de la más vieja a la más nueva, y la última se paga en parte. Sólo facturas fiscales fechadas
 * hasta el depósito; hasta `FACTURAS_MAXIMAS_POR_COBRO`. Y todas timbradas `PPD`: con una viva PUE o sin timbre, no reparte.
 */
export function repartoAutomatico(
  x: CobroClienteDto,
  hechos: HechosCobrosClientes,
  textos: ReadonlyMap<string, HechosCobrosClientes['depositos'][number]['textos']>,
  activas: ReadonlySet<string>,
  formasMedidas: ReadonlySet<string>,
): EleccionDeReparto | null {
  if (x.registro) return null;
  const de = (k: { sucursal: string; cliente: string }) => (o: { sucursal: string; cliente: string }) =>
    o.sucursal === k.sucursal && o.cliente.trim().toUpperCase() === k.cliente.trim().toUpperCase();
  const conSaldo = x.cuentas.filter((k) => activas.has(k.sucursal)
    && hechos.facturas.some((f) => de(k)(f) && Number(f.saldo) > 0.005 && f.fecha <= x.fecha_banco));
  if (conSaldo.length !== 1) return null;
  const cuentas = cuentasParaRepartir(x, hechos, textos, activas, formasMedidas);
  if (cuentas.length !== 1 || !de(conSaldo[0])(cuentas[0])) return null;
  const { sucursal, cliente } = cuentas[0];
  const desde = sumarDiasIso(x.fecha_banco, -DIAS_COBRO_PREVIO);
  if (x.cuentas.some((k) => hechos.cobros.some((c) => de(k)(c) && c.fecha_pago.slice(0, 10) >= desde))) return null;

  const vivas = hechos.facturas
    .filter((f) => f.sucursal === sucursal && f.cliente.trim().toUpperCase() === cliente && esFacturaFiscal(f.doc_code)
      && Number(f.saldo) > 0.005 && f.fecha <= x.fecha_banco)
    .sort((a, b) => (a.fecha + doctoDe(a)).localeCompare(b.fecha + doctoDe(b)));
  // ⛔ Sólo una factura PPD lleva complemento de pago: Kepler no ofrece una PUE ni una sin timbre en el cobro CFDI. Y si
  // el cliente debe alguna de ésas, el dinero pudo ser para ella: decide Crédito (medido el 2026-12-18: 7 PUE y 14 sin
  // timbre vivas, en 5 y 11 clientes; el primer reparto automático se rechazó por una PUE).
  if (vivas.some((f) => f.metodo_pago !== 'PPD')) return null;
  const importe = Math.round(x.importe * 100);
  const exacta = vivas.find((f) => Math.round(Number(f.saldo) * 100) === importe);
  if (exacta) return { sucursal, cliente, facturas: [{ docto: doctoDe(exacta), monto: importe / 100 }] };

  let resta = importe;
  const facturas: EleccionDeReparto['facturas'] = [];
  for (const f of vivas) {
    if (resta <= 0) break;
    const monto = Math.min(Math.round(Number(f.saldo) * 100), resta);
    facturas.push({ docto: doctoDe(f), monto: monto / 100 });
    resta -= monto;
  }
  if (resta > 0 || !facturas.length || facturas.length > FACTURAS_MAXIMAS_POR_COBRO) return null;
  return { sucursal, cliente, facturas };
}

/**
 * `[CAU.4.6]` Los depósitos que la pasada sin clic reparte sola, con su elección, de lo más viejo a lo más nuevo: los de
 * una sucursal con su interruptor de reparto sin clic. Puro.
 */
export function candidatosRepartoSinClic(
  renglones: readonly CobroClienteDto[],
  hechos: HechosCobrosClientes,
  activas: ReadonlySet<string>,
  formasMedidas: ReadonlySet<string>,
  repartoSinClic: (sucursal: string) => boolean,
): Array<{ renglon: string; eleccion: EleccionDeReparto }> {
  const textos = new Map(hechos.depositos.map((d) => [d.line_key, d.textos]));
  return [...renglones]
    .sort((p, q) => p.fecha_banco.localeCompare(q.fecha_banco) || p.renglon_banco.localeCompare(q.renglon_banco))
    .map((x) => ({ renglon: x.renglon_banco, eleccion: repartoAutomatico(x, hechos, textos, activas, formasMedidas) }))
    .filter((c): c is { renglon: string; eleccion: EleccionDeReparto } => !!c.eleccion && repartoSinClic(c.eleccion.sucursal));
}

/**
 * `[CAU.4.5]` El cobro de Kepler que ya tiene un depósito a mano: de CUALQUIERA de sus cuentas (el código del banco no
 * trae sucursal), desde 3 días antes del depósito, por el mismo importe al centavo o **hasta un peso menos**: el cliente
 * redondea hacia arriba y Crédito captura lo que debían las facturas. *Medido el 2026-12-19: en 30 días, 3 depósitos
 * estaban cobrados en Kepler por 21, 36 y 42 centavos menos, y la Suite los ofrecía para repartir otra vez (un segundo
 * complemento de pago por el mismo dinero); ninguno de 1 a 5 pesos, y ninguno con dos cobros candidatos.* El exacto gana.
 * `null` si Kepler no lo tiene. La usan la bandeja (lo dice), el reparto (no lo ofrece) y el registro. Puro.
 */
export function cobroDelDepositoEnKepler(
  x: { cuentas: ReadonlyArray<{ sucursal: string; cliente: string }>; importe: number; fecha_banco: string },
  cobros: readonly CobroKepler[],
): CobroKepler | null {
  const llave = (s: string, cl: string) => `${s}|${cl.trim().toUpperCase()}`;
  const suyas = new Set(x.cuentas.map((k) => llave(k.sucursal, k.cliente)));
  const centavos = Math.round(x.importe * 100);
  const desde = sumarDiasIso(x.fecha_banco, -DIAS_COBRO_PREVIO);
  const candidatos = cobros.filter((k) => suyas.has(llave(k.sucursal, k.cliente)) && k.fecha_pago.slice(0, 10) >= desde);
  const faltan = (k: CobroKepler) => centavos - Math.round(Number(k.total) * 100);
  return candidatos.find((k) => faltan(k) === 0)
    ?? candidatos.find((k) => faltan(k) > 0 && faltan(k) < CENTAVOS_DE_REDONDEO) ?? null;
}

const sumarDiasIso = (dia: string, n: number): string => {
  const t = new Date(`${dia}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
