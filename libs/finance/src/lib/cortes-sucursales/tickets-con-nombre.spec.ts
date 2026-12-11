/**
 * `[CSU.46]` Pruebas de los tickets de clientes con nombre sin factura (anexo TF §8f, rebanada 1, C0).
 *
 * Casos REALES de Morelia Abastos (`08`), los 7 tickets del 2026-12-09 que abrieron la auditoría (medidos en prod, sólo
 * lectura, el 2026-12-10): cobrados, con su corte de caja cerrado, de clientes con nombre, y ninguna factura los cubrió.
 *  · Seis pagados todo en efectivo → convertibles.
 *  · `UD1002-0008313` ($2,695.64): $500 en efectivo y $2,195.64 con otro medio (`c84`) → «no_efectivo», como un CONTADO
 *    con tarjeta. (La primera lectura de la auditoría lo contó como efectivo; se corrigió el 2026-12-10.)
 * La caja, el folio, el total, el desglose de pago y el corte (caja-turno y folio del corte) son los de Kepler. Los
 * renglones (uno por ticket), el nombre y el grupo de cada cliente son ilustrativos: el repo es público, y la regla de la
 * cuenta se arbitra contra prod con `database/scripts/csu46-tickets-con-nombre-prod.js`, no aquí.
 */
import { armarTicketsConNombre, clienteDelTicket, type ClienteKeplerCrudo, type TicketConNombreCrudo } from './tickets-con-nombre';
import { SQL_TICKETS_CON_NOMBRE_SIN_FACTURA, SQL_TICKETS_SIN_FACTURA, sqlTicketsSinFactura } from './tickets-sin-factura';

const DIA = '2026-12-09';
const HOY = '2026-12-10';
/** Un grupo de mostrador y su cuenta en `kduj` (ilustrativo: la forma es la de Kepler). */
const VP: ClienteKeplerCrudo = { rfc: 'XAXX010101000', grupo: '8VP01', cuentas: ['401-001'] };
const ficha = (clave: string, x: ClienteKeplerCrudo = VP): ClienteKeplerCrudo[] => [{ clave, nombre: `CLIENTE ${clave}`, ...x }];
/** Los cortes de ese día en la 08 (caja-turno → folio del corte). */
const corte = (apertura: string, folio: string) => [{ fecha: DIA, apertura, folios: 1, folio }];
const efectivo = (total: string) => [total, '0', '0', '', '0', '0'];

const ticket = (caja: number, folio: string, total: string, cliente: string, x: Partial<TicketConNombreCrudo> = {}): TicketConNombreCrudo => ({
  sucursal: '08', caja: String(caja), folio, fecha: DIA, estado: 'N', total, saldo: total, iva: '0', ieps: '0',
  renglones: [{ r: 1, q: 1, p: 1, i: total, s: '90001', k: '10.5' }],
  medios: efectivo(total),
  cierres: caja === 2 ? corte('63', '0000344') : caja === 4 ? corte('78', '0000347') : corte('54', '0000345'),
  cliente, nombre: `CLIENTE ${cliente}`, clientes: ficha(cliente), ...x,
});

const LOS_SIETE: TicketConNombreCrudo[] = [
  ticket(2, '0008313', '2695.64', '20623', { medios: ['500', '2195.64', '0', '', '0', '0'] }),
  ticket(4, '0011073', '2916.86', '20625'),
  ticket(4, '0011135', '1142.75', '20876'),
  ticket(4, '0011136', '2701.27', '20876'),
  ticket(4, '0011137', '1500.15', '20876'),
  ticket(4, '0011173', '23786.06', '20841'),
  ticket(5, '0006287', '4191.08', '20650'),
];

describe('[CSU.46] los 7 tickets con nombre de la 08 del 9-dic', () => {
  const t = armarTicketsConNombre(LOS_SIETE, [], HOY);

  it('los seis pagados en efectivo, con su corte cerrado y ninguna factura → convertibles, cada uno con su cliente y su cuenta', () => {
    const conv = t.filter((x) => x.clase === 'convertible');
    expect(conv.map((x) => x.documento)).toEqual([
      'UD1004-0011073', 'UD1004-0011135', 'UD1004-0011136', 'UD1004-0011137', 'UD1004-0011173', 'UD1005-0006287',
    ]);
    expect(conv.find((x) => x.folio === '0011173')).toMatchObject({
      total: 23786.06, corte: { clave: `corte:4:${DIA}:78:0000347`, folio: '0000347' },
      cliente: { clave: '20841', nombre_ticket: 'CLIENTE 20841', rfc: 'XAXX010101000', grupo: '8VP01', cuenta_ventas: '401-001', falta: null, motivo: null },
    });
  });

  it('UD1002-0008313: $500 en efectivo y $2,195.64 con otro medio → no_efectivo (la corrección del 10-dic), aunque su cliente esté bien', () => {
    expect(t[0]).toMatchObject({ documento: 'UD1002-0008313', clase: 'no_efectivo', cliente: { clave: '20623', falta: null } });
  });

  it('una factura viva que nace del ticket (cabecera) lo cubre → ya facturado, como en CONTADO', () => {
    const [x] = armarTicketsConNombre([LOS_SIETE[1]], [{ por: 'c', ticket: '08|4|0011073', renglon: null }], HOY);
    expect(x.clase).toBe('ya_facturado');
  });

  it('el mismo ticket con su corte todavía abierto espera (sin_corte), como en CONTADO', () => {
    const [x] = armarTicketsConNombre([{ ...LOS_SIETE[1], cierres: [] }], [], HOY);
    expect(x.clase).toBe('sin_corte');
  });
});

describe('[CSU.46] el cliente aparta lo que se convertiría', () => {
  const uno = (x: Partial<TicketConNombreCrudo>) => armarTicketsConNombre([ticket(4, '0011073', '2916.86', '20625', x)], [], HOY)[0];

  it('el cliente que no está en el catálogo de clientes de la sucursal (kdud) → sin_cliente, nombrando la clave', () => {
    const x = uno({ clientes: [] });
    expect(x.clase).toBe('sin_cliente');
    expect(x.cliente).toMatchObject({ clave: '20625', falta: 'cliente', cuenta_ventas: null });
    expect(x.cliente.motivo).toContain('20625');
    expect(x.cliente.motivo).toContain('kdud');
  });

  it('sin ficha que leer (null) también es sin_cliente, nunca «convertible»', () => {
    expect(uno({ clientes: null }).clase).toBe('sin_cliente');
  });

  it('el ticket sin cliente (c10 vacío) → sin_cliente', () => {
    const x = uno({ cliente: '  ', clientes: [] });
    expect(x.clase).toBe('sin_cliente');
    expect(x.cliente.motivo).toContain('kdm1.c10');
  });

  it('el cliente dos veces en kdud (la consulta corta en 2) → sin_cliente: no se adivina cuál', () => {
    expect(uno({ clientes: [...ficha('20625'), ...ficha('20625')] }).clase).toBe('sin_cliente');
  });

  it('el grupo que no está en el catálogo de grupos (kduj) → sin_cuenta, nombrando el grupo', () => {
    const x = uno({ clientes: ficha('20625', { ...VP, grupo: '8ZZ99', cuentas: null }) });
    expect(x.clase).toBe('sin_cuenta');
    expect(x.cliente).toMatchObject({ grupo: '8ZZ99', falta: 'cuenta', cuenta_ventas: null });
    expect(x.cliente.motivo).toBe(
      'El grupo 8ZZ99 del cliente no está en el catálogo de grupos de la sucursal (kduj): no se sabe a qué cuenta de ventas va',
    );
    // Un grupo que kduj no tiene (null) y uno que kduj tiene sin filas ([]) son lo mismo.
    expect(uno({ clientes: ficha('20625', { ...VP, grupo: '8ZZ99', cuentas: [] }) }).cliente.motivo).toBe(x.cliente.motivo);
  });

  it('el grupo en kduj sin cuenta, o con una que no es cuenta → sin_cuenta', () => {
    expect(uno({ clientes: ficha('20625', { ...VP, cuentas: [''] }) }).clase).toBe('sin_cuenta');
    expect(uno({ clientes: ficha('20625', { ...VP, cuentas: [null] }) }).clase).toBe('sin_cuenta');
    const mala = uno({ clientes: ficha('20625', { ...VP, cuentas: ['VENTAS'] }) });
    expect(mala.clase).toBe('sin_cuenta');
    expect(mala.cliente.motivo).toBe('El grupo 8VP01 no trae una cuenta de ventas válida en el catálogo de grupos (kduj): «VENTAS»');
  });

  it('el grupo dos veces en kduj → sin_cuenta: no se adivina cuál', () => {
    expect(uno({ clientes: ficha('20625', { ...VP, cuentas: ['401-001', '401-004'] }) }).clase).toBe('sin_cuenta');
  });

  it('sin grupo → convertible, con la cuenta del catálogo de la UD1201 (cuenta_ventas null: la pone el plan)', () => {
    const x = uno({ clientes: ficha('20625', { rfc: 'XAXX010101000', grupo: '  ', cuentas: null }) });
    expect(x.clase).toBe('convertible');
    expect(x.cliente).toMatchObject({ grupo: null, cuenta_ventas: null, falta: null });
  });

  it('cada grupo va a SU cuenta: la de kduj, no una escrita aquí (401-003, 401-004)', () => {
    expect(uno({ clientes: ficha('20625', { grupo: '8M001', cuentas: ['401-003'] }) }).cliente.cuenta_ventas).toBe('401-003');
    expect(uno({ clientes: ficha('20625', { grupo: '8V001', cuentas: [' 401-004 '] }) }).cliente.cuenta_ventas).toBe('401-004');
  });

  it('el RFC real no aparta nada (D1: todos los clientes)', () => {
    const x = uno({ clientes: ficha('20625', { ...VP, rfc: 'AAA010101AAA' }) });
    expect(x).toMatchObject({ clase: 'convertible', cliente: { rfc: 'AAA010101AAA' } });
  });

  it('el cliente sólo aparta lo que se convertiría: no_efectivo, ya facturado y sin_corte se quedan en su clase', () => {
    const malo = { clientes: [] as ClienteKeplerCrudo[] };
    expect(armarTicketsConNombre([{ ...LOS_SIETE[0], ...malo }], [], HOY)[0].clase).toBe('no_efectivo');
    expect(armarTicketsConNombre([{ ...LOS_SIETE[1], ...malo }], [{ por: 'c', ticket: '08|4|0011073', renglon: null }], HOY)[0].clase).toBe('ya_facturado');
    expect(armarTicketsConNombre([{ ...LOS_SIETE[1], ...malo, cierres: [] }], [], HOY)[0].clase).toBe('sin_corte');
  });

  it('las fichas pueden llegar como texto json, y el texto vacío es «sin ficha»', () => {
    expect(uno({ clientes: JSON.stringify(ficha('20625')) }).clase).toBe('convertible');
    expect(uno({ clientes: '' }).clase).toBe('sin_cliente');
  });

  it('el nombre del ticket (c32) y el del catálogo (c3) se guardan aparte: la póliza copia el del ticket', () => {
    const c = clienteDelTicket({ cliente: '20625', nombre: ' NOMBRE EN EL TICKET ', clientes: [{ clave: '20625', nombre: 'NOMBRE EN KDUD', grupo: '' }] });
    expect(c).toMatchObject({ nombre_ticket: 'NOMBRE EN EL TICKET', nombre: 'NOMBRE EN KDUD' });
  });
});

describe('[CSU.46] la consulta con nombre', () => {
  it('es la misma consulta de la pestaña: sólo cambia el filtro de cliente, con un solo `?`', () => {
    expect((SQL_TICKETS_CON_NOMBRE_SIN_FACTURA.match(/\?/g) ?? []).length).toBe(1);
    expect(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA).toContain("AND k.c10 <> 'CONTADO'");
    expect(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA).not.toContain("k.c10 = 'CONTADO'");
    expect(sqlTicketsSinFactura('contado')).toBe(SQL_TICKETS_SIN_FACTURA);
  });

  it("⛔ el filtro c43 IN ('A','N') NO se amplía: los 122 en R están cubiertos al 100 % por una factura viva (11-dic)", () => {
    expect(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA).toContain("AND k.c43 IN ('A', 'N') AND k.c42 > 0");
  });

  it('trae el cliente del ticket y su ficha en kdud con las cuentas de su grupo en kduj, sin duplicar el ticket', () => {
    expect(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA).toContain('btrim(k.c10) AS cliente, btrim(k.c32) AS nombre');
    expect(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA).toMatch(/FROM kepler_ods\.kdud x WHERE x\.sucursal = t\.sucursal AND btrim\(x\.c2\) = t\.cliente LIMIT 2/);
    expect(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA).toMatch(/kepler_ods\.kduj j\s+WHERE j\.sucursal = d\.sucursal AND btrim\(j\.c1\) = btrim\(d\.c13\)/);
    // Un grupo vacío no busca en kduj: una fila de kduj con c1 vacío le daría una cuenta que no es suya.
    expect(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA).toContain("AND btrim(d.c13) <> ''");
    expect(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA).not.toMatch(/JOIN kepler_ods\.kdud/);
  });

  it('la de CONTADO no lee clientes', () => {
    expect(SQL_TICKETS_SIN_FACTURA).not.toMatch(/kdud|kduj|AS cliente/);
  });

  it('no usa el operador jsonb `?` (choca con los `?` de knex)', () => {
    expect(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA).not.toMatch(/\?\|| \? '|\?&/);
  });
});
