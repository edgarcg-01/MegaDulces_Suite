import type { CobroClienteDto, RegistroDeLaSuiteDto } from '@megadulces/contracts';

import type { FacturaQueCuadra } from '../../collection-deposits/facturas-que-cuadran';
import { conReparto, facturasDeLaCuenta, facturasParaRepartir } from './cobros-clientes.armado';
import type { HechosCobrosClientes } from './cobros-clientes.query';
import { repartirCobro, type PropuestaCobro } from './propuesta-cobro';
import { registrarCobroCliente, type BitacoraAltas, type FilaAlta, type KeplerAltas, type NuevaAlta } from './registrar-cobro.motor';

/** `[CAU.4.5]` Crédito reparte, la Suite timbra: qué se ofrece repartir, y el alta con varias facturas. Datos inventados. */

const fac = (folio: string, saldo: number, o: Partial<HechosCobrosClientes['facturas'][number]> = {}): HechosCobrosClientes['facturas'][number] => ({
  sucursal: '06', cliente: 'C1001', folio, doc_code: 'UD0801', importe: saldo, saldo, fecha: '2026-11-20', vencimiento: '2026-12-05', aplicaciones: null, ...o,
});
const TEXTO_EFECTIVO = 'DEPOSITO EFECTIVO PRACTIC/******1234 C1001 5678 FOLIO:4321';

const hechos = (o: Partial<HechosCobrosClientes> = {}): HechosCobrosClientes => ({
  depositos: [{ line_key: 'A', fecha: '2026-12-10', importe: 10000, textos: [TEXTO_EFECTIVO], rfc_ordenante: null }],
  clientes: [],
  facturas: [
    fac('0000102', 7300.5, { fecha: '2026-11-25' }),
    fac('0000101', 6000),
    fac('0000901', 900, { doc_code: 'UD1201' }),           // no fiscal: no se ofrece
    fac('0000103', 0, {}),                                 // saldada: no se ofrece
    fac('0000301', 5000, { sucursal: '08' }),              // la misma clave en otra base
  ],
  cobros: [],
  cartera_al: null,
  ...o,
});

const renglon = (o: Partial<CobroClienteDto> = {}): CobroClienteDto => ({
  renglon_banco: 'A', fecha_banco: '2026-12-10', importe: 10000, evidencia: 'C1001', estado: 'a_mano', motivo: 'sin_factura_exacta', por: 'codigo',
  sucursal: null, cliente: null, cliente_nombre: null, cuentas: [{ sucursal: '06', cliente: 'C1001', nombre: null }, { sucursal: '08', cliente: 'C1001', nombre: null }],
  factura: null, forma_pago: null, testigo: null, cobro_kepler: null, registro: null, registrable: false, bloqueo: null, ...o,
});
const ACTIVAS = new Set(['06']);
const MEDIDAS = new Set(['01', '03']);
const splittable = (r: CobroClienteDto, h = hechos(), activas = ACTIVAS) => conReparto([r], h, '06', 'C1001', activas, MEDIDAS)[0].splittable;

describe('[CAU.4.5] facturasParaRepartir', () => {
  it('sólo las fiscales vivas de ESTA cuenta, de la más vieja a la más nueva, con su docto como lo pide Kepler', () => {
    expect(facturasParaRepartir(hechos(), '06', 'c1001 ').map((f) => [f.docto, f.balance])).toEqual([['UD0801-0000101', 6000], ['UD0801-0000102', 7300.5]]);
  });
});

describe('[CAU.4.5] conReparto — cuándo se ofrece repartir', () => {
  it('cliente claro, sin factura exacta, Kepler sin su cobro, la sucursal encendida y el banco dice efectivo', () => {
    expect(splittable(renglon())).toBe(true);
  });

  it('⛔ si Kepler ya tiene un cobro de ese cliente por ese importe (Crédito lo tecleó), no se ofrece', () => {
    const cobro = { sucursal: '06', folio: '0001200', cliente: 'C1001', total: 10000, fecha_pago: '2026-12-10', forma_pago: '01', facturas: [] };
    expect(splittable(renglon(), hechos({ cobros: [cobro] }))).toBe(false);
    // por unos centavos menos (el cliente redondeó) también es el mismo dinero (Edgar, 2026-12-19)
    expect(splittable(renglon(), hechos({ cobros: [{ ...cobro, total: 9999.99 }] }))).toBe(false);
    // de otro cliente, de un peso o más de diferencia o de antes del depósito, no cuenta
    expect(splittable(renglon(), hechos({ cobros: [{ ...cobro, cliente: 'C2002' }] }))).toBe(true);
    expect(splittable(renglon(), hechos({ cobros: [{ ...cobro, total: 9999 }] }))).toBe(true);
    expect(splittable(renglon(), hechos({ cobros: [{ ...cobro, fecha_pago: '2026-12-01' }] }))).toBe(true);
  });

  it('⛔ lo que la Suite ya registró, otra cuenta, otro motivo, la sucursal apagada o sin forma de pago, no se ofrece', () => {
    const hecho: RegistroDeLaSuiteDto = { estado: 'escrito', folio: '0000700', nota: null };
    expect(splittable(renglon({ registro: hecho }))).toBe(false);
    expect(splittable(renglon({ cuentas: [{ sucursal: '08', cliente: 'C1001', nombre: null }] }))).toBe(false);
    expect(splittable(renglon({ motivo: 'rfc_no_identifica' }))).toBe(false);
    expect(splittable(renglon({ estado: 'lista', motivo: null }))).toBe(false);
    expect(splittable(renglon(), hechos(), new Set())).toBe(false);
    expect(splittable(renglon(), hechos({ depositos: [{ line_key: 'A', fecha: '2026-12-10', importe: 10000, textos: ['DEPOSITO C1001'], rfc_ordenante: null }] }))).toBe(false);
  });

  it('un rechazo anterior de la Suite se puede volver a repartir', () => {
    expect(splittable(renglon({ registro: { estado: 'rechazado', folio: null, nota: 'Kepler no lo aceptó' } }))).toBe(true);
  });
});

describe('[CAU.4.5] el alta con varias facturas', () => {
  const AHORA = { hoy: '2026-12-16', hora: '10:05', iso: '2026-12-16T16:05:00.000Z' };
  const base: PropuestaCobro = {
    estado: 'a_mano', line_key: 'A', motivo: 'sin_factura_exacta', importe: 10000, por: 'codigo', evidencia: 'C1001',
    cuentas: [{ sucursal: '06', cliente: 'C1001' }],
  };

  it('una sola alta con las dos facturas; la bitácora guarda las dos y el depósito entero', async () => {
    const vivas: FacturaQueCuadra[] = facturasDeLaCuenta(hechos(), '06', 'C1001');
    const r = repartirCobro(base, [TEXTO_EFECTIVO], { sucursal: '06', cliente: 'C1001', facturas: [{ docto: 'UD0801-0000101', monto: 6000 }, { docto: 'UD0801-0000102', monto: 4000 }] }, vivas);
    if (!r.ok) throw new Error(r.motivo);

    const reclamos: NuevaAlta[] = [];
    const filas = new Map<string, FilaAlta>();
    const bitacora: BitacoraAltas = {
      leer: async (id) => filas.get(id) ?? null,
      reclamar: async (n) => { reclamos.push(n); filas.set(n.statement_line_id, { statement_line_id: n.statement_line_id, status: 'escribiendo', attempts: 1, kepler_folio: null, kepler_uuid: null, note: null, updated_at: AHORA.iso }); return true; },
      guardar: async (id, c) => { filas.set(id, { ...filas.get(id)!, ...c }); },
    };
    const altas: Array<{ docto: string; monto: number }[]> = [];
    const kepler: KeplerAltas = {
      encendida: () => ({ encendida: true, motivo: null }),
      vivos: async () => [],
      alta: async (p) => { altas.push(p.pagos); return { preparada: true, resultado: { estado: 'alta', folio: '0000760', uuid: 'U-1' } }; },
    };
    const res = await registrarCobroCliente(
      { statement_line_id: 'S1', fecha: '2026-12-15', hora: '09:00', propuesta: r.propuesta, banco: '4166', formas: { '01': 'Efectivo' } },
      { bitacora, kepler, ahora: AHORA }, { ensayo: false },
    );
    expect(res).toMatchObject({ estado: 'escrito', folio: '0000760' });
    expect(altas).toEqual([[{ docto: 'UD0801-0000101', monto: 6000 }, { docto: 'UD0801-0000102', monto: 4000 }]]);
    expect(reclamos[0]).toMatchObject({ invoice_docto: 'UD0801-0000101, UD0801-0000102', amount: 10000, customer_code: 'C1001', kepler_branch: '06' });
    expect((reclamos[0].evidence as { version: string }).version).toBe('CAU.4.5');
  });
});
