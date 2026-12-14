import type { CobroClienteDto, CobrosClientesDto, MotivoCobroAManoDto, TestigoKeplerDto } from '@megadulces/contracts';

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
  const testigo: Record<TestigoKeplerDto, number> = { coincide: 0, otra_factura: 0, otro_cliente: 0, sin_cobro: 0 };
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
        factura: null, forma_pago: null, testigo: null, cobro_kepler: null,
      });
      continue;
    }

    listas++;
    const t = testigoDeKepler({ sucursal: p.sucursal, cliente: p.cliente, factura: p.factura.folio, importe: p.importe, dia: d.fecha }, hechos.cobros, usados);
    testigo[t.testigo]++;
    renglones.push({
      renglon_banco: d.line_key, fecha_banco: d.fecha, importe: p.importe, evidencia: p.evidencia, estado: 'lista',
      motivo: null, por: p.por, sucursal: p.sucursal, cliente: p.cliente, cliente_nombre: nombreDe(p.sucursal, p.cliente),
      cuentas: [{ sucursal: p.sucursal, cliente: p.cliente, nombre: nombreDe(p.sucursal, p.cliente) }],
      factura: { folio: p.factura.folio, fecha: p.factura.fecha ?? '', saldo: p.factura.saldo }, forma_pago: p.forma_pago,
      testigo: t.testigo, cobro_kepler: t.cobro ? { ...t.cobro, facturas: [...t.cobro.facturas] } : null,
    });
  }

  return {
    desde, hasta, depositos: hechos.depositos.length, renglones,
    resumen: { listas, a_mano: aMano, testigo }, cartera_al: hechos.cartera_al,
  };
}
