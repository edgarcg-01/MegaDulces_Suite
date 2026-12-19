import { BadRequestException, ConflictException, GoneException, NotFoundException } from '@nestjs/common';
import { PosFacturaPublicaController, PosFacturaPublicaService, tenantDeLaFacturaPublica } from './pos-factura-publica.controller';
import {
  datosDelUltimoCfdi, esCodigoFactura, hayPedido, huellaDeCodigo, insertarPedido, MENSAJE_SIN_TICKET, rfcProbados, ticketPorHuella, venceDe,
  type TicketDelCodigo,
} from './pos-factura-publica';
import { estadoDelCpSat, regimenesSat, usosCfdiSat } from '../customer-onboarding/catalogos-sat';

/**
 * `[PDV.VAL]` R1b y R1c — La página pública del ticket por el código del QR: la puerta (sin sesión, con límites propios)
 * y lo que decide. Lo que las consultas hacen con la base lo prueba `pos-factura-publica.it.spec.ts`.
 */
vi.mock('./pos-factura-publica', async (orig) => ({
  ...(await orig<typeof import('./pos-factura-publica')>()),
  ticketPorHuella: vi.fn(), hayPedido: vi.fn(), datosDelUltimoCfdi: vi.fn(), rfcProbados: vi.fn(), insertarPedido: vi.fn(),
}));
vi.mock('../customer-onboarding/catalogos-sat', async (orig) => ({
  ...(await orig<typeof import('../customer-onboarding/catalogos-sat')>()),
  regimenesSat: vi.fn(), usosCfdiSat: vi.fn(), estadoDelCpSat: vi.fn(),
}));

const MEGA = '00000000-0000-0000-0000-00000000d01c';
const CODIGO = 'AbCdEfGhIjKlMnOpQrStUv';
/** RFC sintéticos con su dígito verificador correcto (no son de nadie). */
const RFC_MORAL = 'AAA010101AA1';
const HOY = new Date('2026-12-18T18:00:00-06:00');

const ticket = (o: Partial<TicketDelCodigo> = {}): TicketDelCodigo => ({
  event_id: 'ev-1', device_id: 'dv-1', folio: 'P-000001', cliente_rfc: null, warehouse_code: '06', fecha: '2026-12-18',
  total_con_impuestos: 384.28, practica: true, ...o,
});
const DATOS = { rfc: RFC_MORAL, razon_social: 'ABARROTES DE PRUEBA', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000' };

function servicio() {
  const tenants: string[] = [];
  const tk = { run: async (t: string, f: (trx: unknown) => unknown) => { tenants.push(t); return f({}); } };
  return { s: new PosFacturaPublicaService(tk as never), tenants };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ticketPorHuella).mockResolvedValue(ticket());
  vi.mocked(hayPedido).mockResolvedValue(false);
  vi.mocked(rfcProbados).mockResolvedValue(1);
  vi.mocked(insertarPedido).mockResolvedValue(true);
  vi.mocked(datosDelUltimoCfdi).mockResolvedValue(null);
  vi.mocked(regimenesSat).mockResolvedValue([{ clave: '601', descripcion: 'General de Ley Personas Morales', persona_fisica: false, persona_moral: true }]);
  vi.mocked(usosCfdiSat).mockResolvedValue([{ clave: 'G03', descripcion: 'Gastos en general', regimenes: ['601', '612'] }]);
  vi.mocked(estadoDelCpSat).mockResolvedValue('MICHOACAN');
});

describe('[PDV.VAL] R1b la puerta pública', () => {
  it('no pide sesión, y cada ruta tiene su propio límite (10 consultas y 3 envíos por minuto, como la liga de depósitos)', () => {
    const c = PosFacturaPublicaController.prototype.consultar as object;
    const p = PosFacturaPublicaController.prototype.pedir as object;
    expect(Reflect.getMetadata('isPublic', c)).toBe(true);
    expect(Reflect.getMetadata('isPublic', p)).toBe(true);
    expect(Reflect.getMetadata('THROTTLER:LIMITmedium', c)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:LIMITmedium', p)).toBe(3);
  });

  it('el tenant lo fija el servidor: su variable, luego DEFAULT_TENANT_ID, luego Mega Dulces', () => {
    expect(tenantDeLaFacturaPublica({ FACTURA_PUBLICA_TENANT_ID: 'a', DEFAULT_TENANT_ID: 'b' })).toBe('a');
    expect(tenantDeLaFacturaPublica({ DEFAULT_TENANT_ID: 'b' })).toBe('b');
    expect(tenantDeLaFacturaPublica({})).toBe(MEGA);
  });

  it('la huella es la misma que calcula la caja (SHA-256 en hexadecimal, vector del estándar)', () => {
    expect(huellaDeCodigo('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(esCodigoFactura(CODIGO)).toBe(true);
    for (const t of ['', 'P-000001', CODIGO + 'x', CODIGO.slice(1), null, 7]) expect(esCodigoFactura(t), String(t)).toBe(false);
  });

  it('el plazo es el día del ticket y el siguiente, hasta las 23:59 de México (D4 b)', () => {
    expect(venceDe('2026-12-18').toISOString()).toBe('2026-12-20T05:59:59.999Z');
    expect(venceDe('2026-12-31').toISOString()).toBe('2027-01-02T05:59:59.999Z');
  });
});

describe('[PDV.VAL] R1b lo que responde la consulta', () => {
  it('NEGATIVA: un código con otra forma no llega a la base y da el mismo mensaje que uno que no existe (S1, S2)', async () => {
    const { s, tenants } = servicio();
    await expect(s.consultar('P-000001', HOY)).rejects.toThrow(new NotFoundException(MENSAJE_SIN_TICKET));
    expect(tenants).toEqual([]);
    vi.mocked(ticketPorHuella).mockResolvedValue(null);
    await expect(s.consultar(CODIGO, HOY)).rejects.toThrow(new NotFoundException(MENSAJE_SIN_TICKET));
  });

  it('busca por la HUELLA del código, nunca por el código, con el tenant del servidor', async () => {
    const { s, tenants } = servicio();
    await s.consultar(CODIGO, HOY);
    expect(tenants[0]).toBe(MEGA);
    expect(vi.mocked(ticketPorHuella).mock.calls[0][2]).toBe(huellaDeCodigo(CODIGO));
  });

  it('sólo lo que trae el papel, y si se puede pedir: nunca el folio, la caja ni el cliente (S4)', async () => {
    const { s } = servicio();
    vi.mocked(ticketPorHuella).mockResolvedValue(ticket({ cliente_rfc: RFC_MORAL }));
    const r = await s.consultar(CODIGO, HOY);
    expect(Object.keys(r).sort()).toEqual(['cliente_en_ticket', 'estado', 'fecha', 'solicitud', 'sucursal', 'total_con_impuestos']);
    expect(r).toMatchObject({ fecha: '2026-12-18', total_con_impuestos: 384.28, estado: 'practica', solicitud: 'disponible', cliente_en_ticket: true });
    expect(r.sucursal).not.toBe('06');
    expect(JSON.stringify(r)).not.toContain(RFC_MORAL);
  });

  it('dice si ya tiene solicitud o si venció; el RFC genérico no cuenta como cliente', async () => {
    const { s } = servicio();
    vi.mocked(ticketPorHuella).mockResolvedValue(ticket({ cliente_rfc: 'XAXX010101000', practica: false }));
    expect(await s.consultar(CODIGO, new Date('2026-12-21T10:00:00-06:00'))).toMatchObject({ solicitud: 'vencida', cliente_en_ticket: false, estado: 'por_confirmar' });
    vi.mocked(hayPedido).mockResolvedValue(true);
    expect((await s.consultar(CODIGO, HOY)).solicitud).toBe('ya_tiene');
  });
});

describe('[PDV.VAL] R1c el pedido', () => {
  it('NEGATIVA: sin aceptar el aviso de privacidad no se guarda nada (S9)', async () => {
    const { s } = servicio();
    await expect(s.pedir(CODIGO, { aviso_aceptado: false, rfc: RFC_MORAL }, HOY)).rejects.toThrow(BadRequestException);
    expect(insertarPedido).not.toHaveBeenCalled();
  });

  it('NEGATIVA: pasado el día siguiente ya no se pide aquí (D4 b); un ticket con pedido no recibe otro (S5)', async () => {
    const { s } = servicio();
    await expect(s.pedir(CODIGO, { aviso_aceptado: true, rfc: RFC_MORAL }, new Date('2026-12-20T00:00:01-06:00'))).rejects.toThrow(GoneException);
    vi.mocked(hayPedido).mockResolvedValue(true);
    await expect(s.pedir(CODIGO, { aviso_aceptado: true, rfc: RFC_MORAL }, HOY)).rejects.toThrow(ConflictException);
    vi.mocked(hayPedido).mockResolvedValue(false);
    vi.mocked(insertarPedido).mockResolvedValue(false);
    await expect(s.pedir(CODIGO, { aviso_aceptado: true }, HOY)).rejects.toThrow(BadRequestException);
  });

  it('cero campos: a nombre del cliente que la cajera puso, con su último CFDI; la respuesta no repite sus datos (S4)', async () => {
    const { s } = servicio();
    vi.mocked(ticketPorHuella).mockResolvedValue(ticket({ cliente_rfc: RFC_MORAL }));
    vi.mocked(datosDelUltimoCfdi).mockResolvedValue(DATOS);
    const r = await s.pedir(CODIGO, { aviso_aceptado: true }, HOY);
    expect(r).toEqual({ estado: 'recibido', a_nombre_de: 'cliente_del_ticket', practica: true });
    expect(vi.mocked(insertarPedido).mock.calls[0][2]).toMatchObject({ ...DATOS, origen: 'cliente_del_ticket', tokenSha: huellaDeCodigo(CODIGO) });
    expect(JSON.stringify(r)).not.toMatch(/ABARROTES|59000|601/);
  });

  it('sólo el RFC de quien ya facturó: con su último CFDI; de quien no, «faltan datos» y no se guarda', async () => {
    const { s } = servicio();
    vi.mocked(datosDelUltimoCfdi).mockResolvedValue(DATOS);
    expect(await s.pedir(CODIGO, { aviso_aceptado: true, rfc: RFC_MORAL.toLowerCase() }, HOY)).toEqual({ estado: 'recibido', a_nombre_de: 'rfc_conocido', practica: true });
    vi.mocked(insertarPedido).mockClear();
    vi.mocked(datosDelUltimoCfdi).mockResolvedValue(null);
    expect(await s.pedir(CODIGO, { aviso_aceptado: true, rfc: RFC_MORAL }, HOY)).toEqual({ estado: 'faltan_datos' });
    expect(insertarPedido).not.toHaveBeenCalled();
  });

  it('NEGATIVA: el cuarto RFC distinto con el mismo código se rechaza (S3)', async () => {
    const { s } = servicio();
    vi.mocked(rfcProbados).mockResolvedValue(4);
    await expect(s.pedir(CODIGO, { aviso_aceptado: true, rfc: RFC_MORAL }, HOY)).rejects.toMatchObject({ status: 429 });
    expect(insertarPedido).not.toHaveBeenCalled();
  });

  it('NEGATIVA: los datos escritos pasan por las reglas de Alta de clientes (S8)', async () => {
    const { s } = servicio();
    const b = { aviso_aceptado: true, rfc: RFC_MORAL, razon_social: 'Abarrotes de prueba', regimen_fiscal: '601', uso_cfdi: 'g03', codigo_postal: '59000' };
    await expect(s.pedir(CODIGO, { ...b, rfc: 'AAA010101AA0' }, HOY)).rejects.toThrow(/último carácter/);
    await expect(s.pedir(CODIGO, { ...b, rfc: 'XAXX010101000' }, HOY)).rejects.toThrow(/público en general/);
    await expect(s.pedir(CODIGO, { ...b, regimen_fiscal: '612' }, HOY)).rejects.toThrow(/régimen/);
    await expect(s.pedir(CODIGO, { ...b, uso_cfdi: 'S01' }, HOY)).rejects.toThrow(/uso de CFDI/);
    vi.mocked(estadoDelCpSat).mockResolvedValueOnce(null);
    await expect(s.pedir(CODIGO, b, HOY)).rejects.toThrow(/código postal/);
    await expect(s.pedir(CODIGO, { ...b, correo: 'no-es-correo' }, HOY)).rejects.toThrow(/correo/);
    expect(insertarPedido).not.toHaveBeenCalled();
    expect(await s.pedir(CODIGO, b, HOY)).toEqual({ estado: 'recibido', a_nombre_de: 'datos_escritos', practica: true });
    expect(vi.mocked(insertarPedido).mock.calls[0][2]).toMatchObject({ razon_social: 'ABARROTES DE PRUEBA', uso_cfdi: 'G03', origen: 'capturado' });
  });
});
