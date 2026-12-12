import { CATALOGO_UD12_MEDIDO } from './factura-no-fiscal.armador';
import { armarTicketsConNombre, clienteDto, type TicketConNombreCrudo } from './tickets-con-nombre';
import { armarTicketsSinFactura, type TicketSinFactura, type TicketSinFacturaCrudo } from './tickets-sin-factura';
import {
  avisoDeConfirmar, conNombrePorDia, evaluarSeleccion, simularTicket, sinLoQueYaEstaEnLaConversion, type FilaConversion, type TicketDelDia,
} from './tickets-sin-factura.pasada';

/**
 * `[CSU.46]` C3 — las reglas con que la pestaña «Tickets sin factura» muestra y convierte los tickets de un cliente con
 * nombre (anexo TF §8f, rebanada 4). Clientes, grupos e importes ilustrativos (el repo es público); la forma es la de Kepler.
 */
const DIA = '2026-12-09';
const HOY = '2026-12-10';
const CAT = { ...CATALOGO_UD12_MEDIDO };

const contado = (caja: number, folio: string, total: string): TicketSinFacturaCrudo => ({
  sucursal: '08', caja: String(caja), folio, fecha: DIA, estado: 'A', total, saldo: total, iva: '0', ieps: '0',
  renglones: [{ r: 1, q: 1, p: 1, i: total, s: '90001', k: '10.5' }],
  medios: [total, '0', '0', '', '0', '0'], cierres: [{ fecha: DIA, apertura: '78', folios: 1, folio: '0000347' }],
});
const conNombre = (folio: string, total: string, cliente: string, x: Partial<TicketConNombreCrudo> = {}): TicketConNombreCrudo => ({
  ...contado(4, folio, total), estado: 'N', cliente, nombre: `CLIENTE ${cliente}`,
  clientes: [{ clave: cliente, nombre: `FICHA ${cliente}`, rfc: 'XAXX010101000', grupo: '8VP01', cuentas: ['401-004'] }], ...x,
});

describe('[CSU.46] la simulación de un ticket con nombre abona a la cuenta de su grupo (D4), como el escritor', () => {
  const crudo = contado(4, '0000101', '116.00');
  const [t] = armarTicketsSinFactura([crudo], [], HOY);
  const cuentas = (s: ReturnType<typeof simularTicket>) => s.asientos.map((a) => `${a.cuenta} ${a.cargo_abono} ${a.importe}`);

  it('control: CONTADO (sin cliente) abona a la cuenta del catálogo, como siempre', () => {
    expect(t.clase).toBe('convertible');
    expect(cuentas(simularTicket(crudo, t, CAT, HOY))).toEqual(['115 C 116', '401-001 A 116']);
  });
  it('con cliente y cuenta de su grupo: la venta va a esa cuenta, el cargo y los impuestos no cambian', () => {
    const s = simularTicket(crudo, t, CAT, HOY, { clave: '20625', nombre: 'FICHA 20625', cuenta_ventas: '401-004' });
    expect(s.motivo).toBeNull();
    expect(cuentas(s)).toEqual(['115 C 116', '401-004 A 116']);
  });
  it('con cliente sin grupo (cuenta null): la del catálogo, que es lo que el escritor pone sin opción', () => {
    expect(cuentas(simularTicket(crudo, t, CAT, HOY, { clave: '20625', nombre: null, cuenta_ventas: null }))).toEqual(['115 C 116', '401-001 A 116']);
  });
  it('❌ una cuenta que el plan no acepta: no se simula, igual que al escribir', () => {
    expect(simularTicket(crudo, t, CAT, HOY, { clave: '20625', nombre: null, cuenta_ventas: 'VENTAS' }).motivo).toMatch(/Cuenta de ventas inválida/);
  });
});

describe('[CSU.46] cuántos de los convertibles de cada día son de un cliente con nombre', () => {
  const tickets: TicketSinFactura[] = [
    ...armarTicketsSinFactura([contado(1, '0000201', '50.00')], [], HOY),
    ...(armarTicketsConNombre([
      conNombre('0000202', '100.10', '20625'),
      conNombre('0000203', '200.20', '20876'),
      conNombre('0000204', '300.00', '20841', { clientes: [] }),
      conNombre('0000205', '400.00', '20650', { fecha: '2026-12-08' }),
    ], [], HOY) as unknown as TicketSinFactura[]),
  ];
  const dias = [
    { fecha: DIA, por_clase: {}, conversion: {} },
    { fecha: '2026-12-07', por_clase: {}, conversion: {} },
  ];

  it('control: las clases son las que se buscan', () => {
    expect(tickets.map((t) => `${t.folio}:${t.clase}`))
      .toEqual(['0000201:convertible', '0000202:convertible', '0000203:convertible', '0000204:sin_cliente', '0000205:convertible']);
  });
  it('el día suma sólo los convertibles con nombre (ni el CONTADO ni el sin ficha), a centavos', () => {
    const r = conNombrePorDia(dias, tickets);
    expect(r[0].con_nombre).toEqual({ tickets: 2, importe: 300.3 });
  });
  it('un día sin tickets con nombre no lleva la cifra (no es un cero dibujado), y uno que no está en la lista no se inventa', () => {
    const r = conNombrePorDia(dias, tickets);
    expect(r.map((d) => d.fecha)).toEqual([DIA, '2026-12-07']);
    expect('con_nombre' in r[1]).toBe(false);
  });
  it('no toca los días que recibe', () => {
    conNombrePorDia(dias, tickets);
    expect('con_nombre' in dias[0]).toBe(false);
  });
});

describe('[CSU.46] lo que dice «Convertir» al terminar', () => {
  const ON = { encendida: true, tope_dia: 3, motivos: [] };
  const ON_SIN_TOPE = { encendida: true, tope_dia: null, motivos: [] };
  const OFF = { encendida: false, tope_dia: 1, motivos: ['KEPLER_FACTURA_NO_FISCAL_ESCRITURA no está «encendida»', 'otro'] };
  const VIEJO_ON = 'La Suite los escribe en Kepler uno por uno, hasta 3 al día: el avance se ve en este día';
  const VIEJO_OFF = 'La escritura de 08 está apagada (KEPLER_FACTURA_NO_FISCAL_ESCRITURA no está «encendida» · otro): quedan en cola, y al encenderla la Suite los escribe en su siguiente revisión de la cola (a lo más una hora)';

  it('sólo CONTADO: el aviso de siempre, letra por letra (encendida, sin tope y apagada)', () => {
    expect(avisoDeConfirmar('08', ON, null, 5, 0)).toBe(VIEJO_ON);
    expect(avisoDeConfirmar('08', ON_SIN_TOPE, ON, 5, 0)).toBe('La Suite los escribe en Kepler uno por uno: el avance se ve en este día');
    expect(avisoDeConfirmar('08', OFF, ON, 5, 0)).toBe(VIEJO_OFF);
  });
  it('nada encolado: también el de siempre (no se inventa un aviso de tickets con nombre)', () => {
    expect(avisoDeConfirmar('08', ON, ON, 0, 0)).toBe(VIEJO_ON);
  });
  it('mezclados: el de CONTADO y el de los de cliente con nombre, cada uno con su interruptor', () => {
    expect(avisoDeConfirmar('08', ON, { encendida: true, tope_dia: 2 }, 3, 1))
      .toBe(`${VIEJO_ON}. Los de cliente con nombre se escriben uno por uno, hasta 2 al día`);
    expect(avisoDeConfirmar('08', ON, { encendida: false, tope_dia: 1 }, 3, 1))
      .toBe(`${VIEJO_ON}. Los de cliente con nombre quedan en cola hasta que se habilite su escritura en Kepler`);
  });
  it('sólo con nombre: no habla de los de CONTADO', () => {
    expect(avisoDeConfirmar('08', OFF, { encendida: true, tope_dia: null }, 0, 2)).toBe('Los de cliente con nombre se escriben uno por uno');
    expect(avisoDeConfirmar('08', ON, null, 0, 2)).toBe('Los de cliente con nombre quedan en cola hasta que se habilite su escritura en Kepler');
  });
});

describe('[CSU.46] Validar y Convertir con tickets con nombre', () => {
  const crudos = [
    conNombre('0000301', '116.00', '20625'),
    conNombre('0000302', '116.00', '20876', { clientes: [] }),
    conNombre('0000303', '116.00', '20841', { clientes: [{ clave: '20841', nombre: 'FICHA 20841', rfc: null, grupo: '8ZZ99', cuentas: [] }] }),
  ];
  const tickets = armarTicketsConNombre(crudos, [], HOY);
  const delDia: TicketDelDia[] = tickets.map((t, i) => ({
    t: t as unknown as TicketSinFactura, fila: null,
    simulacion: t.clase === 'convertible' ? simularTicket(crudos[i], t as unknown as TicketSinFactura, CAT, HOY, clienteDto(t.cliente)) : null,
  }));
  const el = (folio: string) => ({ caja: 4, folio });

  it('control: uno convertible, uno sin ficha del cliente y uno con grupo sin cuenta', () => {
    expect(tickets.map((t) => t.clase)).toEqual(['convertible', 'sin_cliente', 'sin_cuenta']);
  });
  it('el convertible está listo; los otros dicen por qué, en llano y sin nombres de tablas', () => {
    const r = evaluarSeleccion([el('0000301'), el('0000302'), el('0000303')], delDia, new Map(), '08');
    expect(r.listos.map((x) => x.t.folio)).toEqual(['0000301']);
    expect(r.veredictos.map((v) => v.motivo)).toEqual([
      null,
      'Su cliente no está una sola vez en el catálogo de clientes de la sucursal en Kepler: no hay a nombre de quién facturar',
      'El grupo de su cliente no dice a qué cuenta de ventas va la póliza en el catálogo de grupos de Kepler',
    ]);
    expect(r.veredictos.map((v) => v.motivo ?? '').join(' ')).not.toMatch(/kdud|kduj|kdm1/);
  });
  it('lo que muestra la pestaña del cliente: el nombre de su ficha, su RFC y la cuenta de su grupo', () => {
    expect(clienteDto(tickets[0].cliente)).toEqual({ clave: '20625', nombre: 'FICHA 20625', rfc: 'XAXX010101000', cuenta_ventas: '401-004' });
  });
  it('sin ficha: el nombre que trae el ticket, y RFC desconocido (no inventado)', () => {
    expect(clienteDto(tickets[1].cliente)).toEqual({
      clave: '20876', nombre: 'CLIENTE 20876', rfc: null, cuenta_ventas: null,
      causa: 'El cliente 20876 no tiene ficha en el catálogo de clientes de la sucursal en Kepler.',
    });
  });
});

describe('[CSU.46] «Se pueden convertir» no cuenta lo que ya está en la conversión (revisión de C3)', () => {
  const tickets = armarTicketsSinFactura(['0000401', '0000402', '0000403', '0000404', '0000405', '0000406'].map((f) => contado(4, f, '116.00')), [], HOY);
  const fila = (folio: string, status: FilaConversion['status'], cut_key: string | null = 'corte:4:2026-12-09:78:347'): FilaConversion => ({
    id: folio, sucursal: '08', caja: 4, ticket_folio: folio, ticket_date: DIA, cut_key, amount: '116.00', status, attempts: 0,
    updated_at: '2026-12-10T12:00:00.000Z', kepler_folio: null, kepler_poliza: null, kepler_poliza_table: null, note: null,
    written_at: null, confirmed_by_name: null, confirmed_at: null,
  });
  const filas = [
    fila('0000402', 'pendiente'), fila('0000403', 'apagado'), fila('0000404', 'escrito'),
    fila('0000405', 'rechazado'), fila('0000406', 'pendiente', null),
  ];

  it('control: los seis son convertibles para CSU.35 (ninguno tiene su factura en el ODS)', () => {
    expect(tickets.map((t) => t.clase)).toEqual(Array(6).fill('convertible'));
  });
  it('salen el que está en cola, el que espera el encendido y el escrito; siguen el nuevo, el que no se escribió y el que pide su corte', () => {
    expect(sinLoQueYaEstaEnLaConversion(tickets, filas).map((t) => t.folio)).toEqual(['0000401', '0000405', '0000406']);
  });
  it('sin bitácora no quita nada, y un ticket que no es convertible se queda aunque tenga renglón', () => {
    expect(sinLoQueYaEstaEnLaConversion(tickets, [])).toHaveLength(6);
    const noConv = [{ ...tickets[1], clase: 'no_cuadra' as const }];
    expect(sinLoQueYaEstaEnLaConversion(noConv, filas)).toHaveLength(1);
  });
});

describe('[CSU.46] la causa de un ticket con nombre que no se puede convertir, en llano', () => {
  const t = armarTicketsConNombre([
    conNombre('0000501', '116.00', '20876', { clientes: [] }),
    conNombre('0000502', '116.00', '20877', { clientes: [{ clave: '20877', nombre: 'A', rfc: null, grupo: '', cuentas: [] }, { clave: '20877', nombre: 'B', rfc: null, grupo: '', cuentas: [] }] }),
    conNombre('0000503', '116.00', '20841', { clientes: [{ clave: '20841', nombre: 'FICHA', rfc: null, grupo: '8ZZ99', cuentas: [] }] }),
    conNombre('0000504', '116.00', '20842', { clientes: [{ clave: '20842', nombre: 'FICHA', rfc: null, grupo: '8ZZ98', cuentas: ['401-004', '401-005'] }] }),
    conNombre('0000505', '116.00', '20843', { clientes: [{ clave: '20843', nombre: 'FICHA', rfc: null, grupo: '8ZZ97', cuentas: ['VENTAS'] }] }),
    conNombre('0000506', '116.00', '20625'),
  ], [], HOY);
  const causas = t.map((x) => clienteDto(x.cliente).causa ?? null);

  it('dice qué cliente o qué grupo se corrige en Kepler', () => {
    expect(causas).toEqual([
      'El cliente 20876 no tiene ficha en el catálogo de clientes de la sucursal en Kepler.',
      'El cliente 20877 tiene dos fichas en el catálogo de clientes de la sucursal en Kepler.',
      'El grupo 8ZZ99 de su cliente no está en el catálogo de grupos de la sucursal en Kepler: no se sabe a qué cuenta va la venta.',
      'El grupo 8ZZ98 de su cliente está dos veces en el catálogo de grupos de la sucursal en Kepler.',
      'El grupo 8ZZ97 de su cliente no trae una cuenta de ventas válida en Kepler («VENTAS»).',
      null,
    ]);
  });
  it('sin nombres de tablas ni de columnas', () => {
    expect(causas.join(' ')).not.toMatch(/kdud|kduj|kdm1|c10|c13/);
  });
  it('el que se puede convertir no lleva causa (no es un campo vacío dibujado)', () => {
    expect('causa' in clienteDto(t[5].cliente)).toBe(false);
  });
});
