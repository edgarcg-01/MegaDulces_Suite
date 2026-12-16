import type { CobroClienteDto } from '@megadulces/contracts';

import { conReparto, cuentasParaRepartir, pendientesPorCliente } from './cobros-clientes.armado';
import type { HechosCobrosClientes } from './cobros-clientes.query';

/**
 * `[CAU.4.5]` En qué cuentas se puede repartir un depósito, y que la lista de Crédito lo cuente. Los casos salen de lo
 * medido en prod el 2026-12-16: el código del banco no trae sucursal, así que el depósito cae en las nueve cuentas del
 * mismo código; Crédito lo cobró en una y en las otras no había facturas. Datos inventados.
 */

const TEXTO = 'DEPOSITO EFECTIVO PRACTIC/******1234 C1001 5678 FOLIO:4321';
const fac = (sucursal: string, folio: string, saldo: number, fecha = '2026-11-20'): HechosCobrosClientes['facturas'][number] => ({
  sucursal, cliente: 'C1001', folio, doc_code: 'UD0801', importe: saldo, saldo, fecha, vencimiento: '2026-12-05', aplicaciones: null,
});
const hechos = (o: Partial<HechosCobrosClientes> = {}): HechosCobrosClientes => ({
  depositos: [{ line_key: 'A', fecha: '2026-12-10', importe: 10000, textos: [TEXTO], rfc_ordenante: null }],
  clientes: [],
  facturas: [fac('08', '0000101', 6000), fac('08', '0000102', 7300.5)],
  cobros: [],
  cartera_al: null,
  ...o,
});
const renglon = (o: Partial<CobroClienteDto> = {}): CobroClienteDto => ({
  renglon_banco: 'A', fecha_banco: '2026-12-10', importe: 10000, evidencia: 'C1001', estado: 'a_mano', motivo: 'sin_factura_exacta', por: 'codigo',
  sucursal: null, cliente: null, cliente_nombre: null,
  cuentas: [{ sucursal: '06', cliente: 'C1001', nombre: 'ABARROTES PRUEBA' }, { sucursal: '08', cliente: 'c1001 ', nombre: 'ABARROTES PRUEBA' }],
  factura: null, forma_pago: null, testigo: null, cobro_kepler: null, registro: null, registrable: false, bloqueo: null, ...o,
});
const ACTIVAS = new Set(['06', '08']);
const MEDIDAS = new Set(['01', '03']);
const textos = (h: HechosCobrosClientes) => new Map(h.depositos.map((d) => [d.line_key, d.textos]));
const cuentas = (r: CobroClienteDto, h = hechos(), activas = ACTIVAS) => cuentasParaRepartir(r, h, textos(h), activas, MEDIDAS).map((k) => `${k.sucursal}|${k.cliente}`);

describe('[CAU.4.5] cuentasParaRepartir', () => {
  it('sólo la cuenta cuyas facturas vivas alcanzan el depósito; la del mismo código sin facturas no', () => {
    expect(cuentas(renglon())).toEqual(['08|C1001']);
  });

  it('⛔ si las facturas vivas no alcanzan el importe, ningún reparto cuadra: no se ofrece', () => {
    expect(cuentas(renglon(), hechos({ facturas: [fac('08', '0000101', 6000), fac('08', '0000102', 3999.99)] }))).toEqual([]);
    expect(cuentas(renglon(), hechos({ facturas: [fac('08', '0000101', 6000), fac('08', '0000102', 4000)] }))).toEqual(['08|C1001']);
  });

  it('⛔ la factura fechada después del depósito no cuenta (el diálogo tampoco la ofrece)', () => {
    expect(cuentas(renglon(), hechos({ facturas: [fac('08', '0000101', 6000), fac('08', '0000102', 7300.5, '2026-12-11')] }))).toEqual([]);
  });

  it('⛔ si Crédito ya lo cobró en Kepler en OTRA cuenta del mismo código, no se ofrece en ninguna', () => {
    const cobro = { sucursal: '06', folio: '0001200', cliente: 'C1001', total: 10000, fecha_pago: '2026-12-10', forma_pago: '01', facturas: [] };
    expect(cuentas(renglon(), hechos({ cobros: [cobro] }))).toEqual([]);
    // en una cuenta que no es del depósito, no cuenta
    expect(cuentas(renglon(), hechos({ cobros: [{ ...cobro, sucursal: '03' }] }))).toEqual(['08|C1001']);
  });

  it('la sucursal apagada no se ofrece', () => {
    expect(cuentas(renglon(), hechos(), new Set(['06']))).toEqual([]);
  });

  it('conReparto marca sólo la cuenta que sí se puede repartir', () => {
    expect(conReparto([renglon()], hechos(), '06', 'C1001', ACTIVAS, MEDIDAS)[0].splittable).toBe(false);
    expect(conReparto([renglon()], hechos(), '08', 'C1001', ACTIVAS, MEDIDAS)[0].splittable).toBe(true);
  });
});

describe('[CAU.4.5] pendientesPorCliente cuenta lo que hay por repartir', () => {
  it('el depósito sale en la lista de Crédito bajo la cuenta donde se reparte, con su nombre', () => {
    const h = hechos();
    const lista = pendientesPorCliente([renglon()], (x) => cuentasParaRepartir(x, h, textos(h), ACTIVAS, MEDIDAS));
    expect(lista).toEqual([{ sucursal: '08', cliente: 'C1001', cliente_nombre: 'ABARROTES PRUEBA', depositos: 1, importe: 10000, revisar: 0, registrables: 0, por_repartir: 1 }]);
  });

  it('sin la regla de reparto, lo a mano no entra (como antes)', () => {
    expect(pendientesPorCliente([renglon()])).toEqual([]);
  });
});
