/**
 * `[CSU.46]` Rebanada 2 (C1) del anexo TF §8f: lo que el plan de la `UD1201` aprendió de las conversiones de tickets
 * de un cliente con nombre. Las cifras se midieron contra prod el 2026-12-11 (conversiones a mano desde el 1-oct, sin las
 * que escribió la Suite) y están en el comentario de cada regla en `factura-no-fiscal.armador.ts`.
 *
 * Los nombres son de mentira: el repo es público.
 */
import {
  CATALOGO_UD12_MEDIDO, LARGO_CONCEPTO_POLIZA, columnasCabecera, planFacturaNoFiscal, polizaDeLaFactura,
  type CapturaFactura, type MaestroDelCliente, type TicketParaConvertir,
} from './factura-no-fiscal.armador';

const TICKET: TicketParaConvertir = {
  sucursal: '08', caja: 4, folio: '0011073', fecha: '2026-12-09', estado: 'N', total: 116, iva: 16, ieps: 0, saldo: 116,
  cliente: 'CLIENTE 20625 DEL TICKET', descuento: '0',
  renglones: [{ renglon: 1, sku: '17086', cantidad: 1, pendiente: 1, costo: 50 }],
};
const MAESTRO: MaestroDelCliente = { calle: 'CALLE 1', ciudad: 'MORELIA', estado: 'MICHOACAN', cp: '58000', nombre: 'CLIENTE 20625' };
const CAP: CapturaFactura = { folio: '0000900', usuario: 'SUITE', fechaCaptura: '2026-12-11', hora: '10:00' };

const plan = (t: Partial<TicketParaConvertir> = {}, d: MaestroDelCliente = MAESTRO) => {
  const r = planFacturaNoFiscal({ ...TICKET, ...t }, CATALOGO_UD12_MEDIDO, d, CAP, { cuentaVentas: '401-001' });
  if (!r.ok) throw new Error(r.motivo);
  return r.plan;
};

describe('[CSU.46] c19: la factura copia el descuento del ticket', () => {
  it('con descuento (un 2 del maestro o un 30 tecleado en caja) no se pisa: el clon lleva el del ticket', () => {
    expect(plan({ descuento: '2' }).cabecera).not.toHaveProperty('c19');
    expect(plan({ descuento: '30' }).cabecera).not.toHaveProperty('c19');
    expect(plan({ descuento: '0' }).cabecera).not.toHaveProperty('c19');
  });

  it('vacío (los tickets CONTADO hasta agosto) va 0, y sin dato también, como antes de CSU.46', () => {
    expect(plan({ descuento: '' }).cabecera['c19']).toBe('0');
    expect(plan({ descuento: '  ' }).cabecera['c19']).toBe('0');
    expect(plan({ descuento: undefined }).cabecera['c19']).toBe('0');
  });
});

describe('[CSU.46] c86: el sexto medio de pago va vacío, como los otros cinco', () => {
  it('c83 a c88, todos vacíos', () => {
    const c = plan().cabecera;
    expect(['c83', 'c84', 'c85', 'c86', 'c87', 'c88'].map((k) => c[k])).toEqual(['', '', '', '', '', '']);
  });
});

describe('[CSU.46] c92 va vacía aunque el ticket traiga un valor', () => {
  it('el plan la escribe vacía, y el clon del ticket no la copia', () => {
    const p = plan();
    expect(p.cabecera['c92']).toBe('');
    expect({ c92: '0', ...p.cabecera }['c92']).toBe('');
  });
});

describe('[CSU.46] el maestro del cliente: Kepler lo relee al convertir', () => {
  it('con nombre, la factura (c32) y su póliza (c6) llevan el del maestro, no el del ticket', () => {
    const p = plan();
    expect(p.cabecera['c32']).toBe('CLIENTE 20625');
    expect(new Set(p.poliza.renglones.map((x) => x['c6']))).toEqual(new Set(['CLIENTE 20625']));
  });

  it('sin nombre (CONTADO) no se pisa c32 y la póliza lleva el del ticket', () => {
    const { nombre: _n, ...contado } = MAESTRO;
    const p = plan({ cliente: 'PUBLICO EN GENERAL' }, contado);
    expect(p.cabecera).not.toHaveProperty('c32');
    expect(p.poliza.renglones[0]['c6']).toBe('PUBLICO EN GENERAL');
  });

  it('un nombre del maestro en blanco no borra el del ticket', () => {
    const p = plan({}, { ...MAESTRO, nombre: '   ' });
    expect(p.cabecera).not.toHaveProperty('c32');
    expect(p.poliza.renglones[0]['c6']).toBe('CLIENTE 20625 DEL TICKET');
  });

  it('la dirección es la del maestro: calle, ciudad, y estado con código postal en c35', () => {
    expect(plan().cabecera).toMatchObject({ c33: 'CALLE 1', c34: 'MORELIA', c35: 'MICHOACAN 58000' });
  });
});

describe('[CSU.46] c27: la apertura no se pisa', () => {
  it('el plan no trae c27: el clon copia la del ticket tal como está al convertir (vacía antes del corte)', () => {
    expect(plan().cabecera).not.toHaveProperty('c27');
    expect(columnasCabecera(TICKET, MAESTRO, CAP)).not.toHaveProperty('c27');
  });
});

describe('[CSU.46] el concepto de la póliza, a 40 caracteres', () => {
  // 39 letras, un espacio en la 40 y 5 más: 45, como el nombre más largo medido en una factura.
  const LARGO = `${'A'.repeat(19)} ${'B'.repeat(19)} CCCCC`;

  it('se corta a 40 y no deja el espacio del corte', () => {
    expect(LARGO).toHaveLength(45);
    expect(LARGO_CONCEPTO_POLIZA).toBe(40);
    const c6 = polizaDeLaFactura({ ...TICKET, cliente: LARGO }, CATALOGO_UD12_MEDIDO, '0000900').renglones[0]['c6'];
    expect(c6).toBe(`${'A'.repeat(19)} ${'B'.repeat(19)}`);
    expect(String(c6)).toHaveLength(39);
  });

  it('uno de 40 exactos entra completo; la factura (c32) no se corta', () => {
    const cuarenta = 'N'.repeat(40);
    expect(polizaDeLaFactura({ ...TICKET, cliente: cuarenta }, CATALOGO_UD12_MEDIDO, '0000900').renglones[0]['c6']).toBe(cuarenta);
    expect(plan({}, { ...MAESTRO, nombre: LARGO }).cabecera['c32']).toBe(LARGO);
  });
});
