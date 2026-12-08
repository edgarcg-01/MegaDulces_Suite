import { frenoDelRegistro, type CfdiParaNorma } from '@megadulces/contracts/finance/norma-fiscal-cfdi';
import { armarSolicitudKepler } from '../../expense-proofs/solicitud-kepler/solicitud-kepler.armador';
import { CONCEPTOS_DEL_FRENTE, entregasDeLaCompra, type CompraTarjeta, type FacturaRecibida, type ParteReparto } from './compras-tarjeta.armador';
import {
  antesDeEscribir, confirmacionAutomatica, confirmacionDeFila, cuerpoAConfirmacion, dialQueCierra, dtoDeFila, escrituraAutomaticaDeCompras,
  escrituraDeComprasEncendida, porQueNoSeEscribeSola, QUIEN_AUTOMATICO,
  type FilaCompraKepler,
} from './compras-tarjeta.motor';
import type { CompraPropuesta } from './compras-tarjeta.query';

// Datos inventados: el repo es público.
const UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-0123456789ab';
const LINEA = '11111111-2222-4333-8444-555555555555';
const [VENTAS, TRASPASO] = CONCEPTOS_DEL_FRENTE;
const parte = (c: typeof VENTAS, importe: number, o: Partial<ParteReparto> = {}): ParteReparto => ({ ...c, proyecto: '9-50-26-02', departamento: '1-09-50-00', importe, ...o });
const compra = (o: Partial<CompraTarjeta> = {}): CompraTarjeta => ({
  id: LINEA, cuenta: '4166', fechaBanco: '2026-11-11', fechaCompra: '2026-11-10', fechaDe: 'concepto', importe: 1699.55,
  rfc: 'GDC010101AB1', tarjeta: '1234', comercio: 'GASOLINERA DEL CENTRO', ...o,
});
const FACTURA: FacturaRecibida = { uuid: UUID, rfc: 'GDC010101AB1', total: 1699.55, fecha: '2026-11-10', serie: 'B', folio: '10233' };
const fila = (o: Partial<FilaCompraKepler> = {}): FilaCompraKepler => ({
  id: 'f1', statement_line_id: LINEA, account_label: '4166', bank_date: '2026-11-11', purchase_date: '2026-11-10', amount: '1699.55',
  kepler_branch: '00', creditor: 'G0042', parts: [parte(TRASPASO, 1000), parte(VENTAS, 699.55)], invoice_uuid: UUID, without_invoice: false,
  unit: null, confirmed_by: null, confirmed_by_name: 'persona-de-finanzas', confirmed_at: '2026-12-07T18:00:00.000Z', status: 'confirmada',
  kepler_solicitud: null, kepler_gasto: null, kepler_pagos: [], attempts: 0, next_at: null, note: null, written_at: null,
  updated_at: '2026-12-07T18:00:00.000Z', ...o,
});
const propuesta = (o: Partial<CompraPropuesta> = {}): CompraPropuesta => ({
  id: LINEA, cuenta: '4166', banco: 'BANBAJIO', fecha_banco: '2026-11-11', importe: 1699.55, estado: 'confirmada', motivo: null,
  kepler_pago: null, compra: compra(), propuesta: null, confirmacion: null, opciones_reparto: [], ...o,
});
const cuerpo = (o: Record<string, unknown> = {}) => ({
  statement_line_id: LINEA, kepler_branch: '00', creditor: 'g0042', parts: [parte(TRASPASO, 1000), parte(VENTAS, 699.55)],
  invoice_uuid: UUID.toUpperCase(), ...o,
});

describe('[CB.112] la norma fiscal decide la factura, no un filtro escrito a mano (anexo NF §3.3)', () => {
  const cfdi = (o: Partial<CfdiParaNorma> = {}): CfdiParaNorma => ({
    uuid: UUID, rol: 'recibidas', fecha: '2026-11-10', estatus_sat: 'vigente', metodo_pago: 'PUE', forma_pago: '04',
    receptor_uso_cfdi: 'G03', receptor_regimen: '612', emisor_regimen: '601', emisor_rfc: 'GDC010101AB1', tipo_comprobante: 'I', ...o,
  });
  it('CONTROL: una recibida vigente, G03, al régimen de la empresa, PUE del mes anterior → se puede registrar como gasto', () => {
    expect(frenoDelRegistro(cfdi(), 'gasto', '2026-12-07')).toBeNull();
  });
  it('⭐ una CANCELADA nunca registra un gasto: «no cancelada» en las candidatas de la propuesta no pierde ninguna que sirva', () => {
    for (const otra of [{}, { receptor_uso_cfdi: 'S01' }, { metodo_pago: 'PPD' }, { fecha: '2026-12-01' }] as Partial<CfdiParaNorma>[]) {
      expect(frenoDelRegistro(cfdi({ ...otra, estatus_sat: 'cancelado' }), 'gasto', '2026-12-07')).not.toBeNull();
    }
  });
  it('⛔ S01 sí la frena aunque esté vigente: eso lo decide la norma al confirmar, no las candidatas', () => {
    expect(frenoDelRegistro(cfdi({ receptor_uso_cfdi: 'S01' }), 'gasto', '2026-12-07')?.veredicto).toBe('requiere_autorizacion');
  });
});

describe('[CB.112] DTJ5 «sin intervención»: sólo la propuesta COMPLETA se escribe sola', () => {
  const completa = (o: Partial<NonNullable<CompraPropuesta['propuesta']>> = {}): CompraPropuesta => propuesta({
    estado: 'por_confirmar',
    propuesta: {
      compra: compra(), sucursal: { valor: '00', evidencia: 5, de: 5 }, acreedor: { valor: 'G0042', evidencia: 5, de: 5 },
      factura: { estado: 'una', factura: FACTURA }, pendientes: [],
      reparto: { partes: [parte(TRASPASO, 1000), parte(VENTAS, 699.55)], de: { sucursal: '00', folio: '0000001', fecha: '2026-11-01' }, base: 'tarjeta_y_comercio', evidencia: 3, de_total: 3 },
      ...o,
    },
  });
  it('el dial nace apagado: sólo «encendida» exacta', () => {
    expect(escrituraAutomaticaDeCompras({})).toBe(false);
    expect(escrituraAutomaticaDeCompras({ KEPLER_COMPRAS_TARJETA_AUTO: 'encendida' })).toBe(true);
  });
  it('CONTROL: la propuesta completa, con su factura sin freno → se confirma sola, como «SUITE (automático)»', () => {
    const r = confirmacionAutomatica(completa(), FACTURA, '2026-12-07T18:00:00.000Z');
    expect(r).toEqual({ ok: true, conf: {
      compra: LINEA, sucursal: '00', acreedor: 'G0042', partes: [parte(TRASPASO, 1000), parte(VENTAS, 699.55)], factura: { uuid: UUID },
      confirmadaPor: QUIEN_AUTOMATICO, confirmadaEn: '2026-12-07T18:00:00.000Z',
    } });
    // y lo que confirma, lo acepta la misma entrega que una persona
    expect(r.ok && entregasDeLaCompra(compra(), r.conf, { factura: FACTURA, banco: 'BANBAJIO', capturadaEn: { fecha: '2026-12-07', hora: '18:00' } }).ok).toBe(true);
  });
  it('⛔ con UN pendiente no se escribe sola: la Suite no adivina', () => {
    expect(confirmacionAutomatica(completa({ pendientes: ['la factura del comercio no ha llegado'] }), FACTURA, 'x'))
      .toEqual({ ok: false, motivo: 'la factura del comercio no ha llegado' });
  });
  it('⛔ sin sucursal, sin acreedor, sin reparto o con varias facturas: incompleta', () => {
    for (const o of [{ sucursal: null }, { acreedor: null }, { reparto: null }, { factura: { estado: 'varias' as const, candidatas: [] } }]) {
      expect(confirmacionAutomatica(completa(o as never), FACTURA, 'x').ok).toBe(false);
    }
  });
  it('⛔ la factura que frena la norma, la que no se pudo leer o una distinta a la propuesta: no', () => {
    expect(confirmacionAutomatica(completa(), { ...FACTURA, freno: 'Es S01' }, 'x')).toEqual({ ok: false, motivo: 'la factura no sirve para registrar el gasto: Es S01' });
    expect(confirmacionAutomatica(completa(), null, 'x').ok).toBe(false);
    expect(confirmacionAutomatica(completa(), { ...FACTURA, uuid: 'bbbbbbbb-bbbb-4ccc-8ddd-0123456789ab' }, 'x').ok).toBe(false);
  });
  it('⛔ lo que ya está en Kepler, detenido o fuera del frente no se confirma solo', () => {
    for (const estado of ['ya_en_kepler', 'detenida', 'fuera_del_frente', 'confirmada'] as const) {
      expect(confirmacionAutomatica({ ...completa(), estado }, FACTURA, 'x').ok).toBe(false);
    }
  });
});

describe('[CB.113] porQueNoSeEscribeSola — la pantalla dice lo que la pasada va a dejar, antes de que corra', () => {
  const completa = (o: Partial<CompraPropuesta> = {}): CompraPropuesta => propuesta({
    estado: 'por_confirmar',
    propuesta: {
      compra: compra(), sucursal: { valor: '00', evidencia: 5, de: 5 }, acreedor: { valor: 'G0042', evidencia: 5, de: 5 },
      factura: { estado: 'una', factura: FACTURA }, pendientes: [],
      reparto: { partes: [parte(TRASPASO, 1000), parte(VENTAS, 699.55)], de: { sucursal: '00', folio: '0000001', fecha: '2026-11-01' }, base: 'tarjeta_y_comercio', evidencia: 3, de_total: 3 },
    },
    ...o,
  });
  const ctx = (o: Partial<Parameters<typeof porQueNoSeEscribeSola>[2]> = {}) => ({
    automatico: true, interruptores: new Map([['00', { encendida: true, tope_dia: 100 }], ['01', { encendida: false, tope_dia: 100 }]]),
    cuentas: new Map([['4166', '2026-11-01']]), hoy: '2026-12-07', ...o,
  });
  it('CONTROL: completa, dial encendido, su sucursal y su cuenta encendidas, reciente y con factura sin freno → se escribe sola (null)', () => {
    expect(porQueNoSeEscribeSola(completa(), FACTURA, ctx())).toBeNull();
  });
  it('⛔ cada dial que cierra, dicho por su nombre (la misma decisión que autoconfirmar)', () => {
    expect(porQueNoSeEscribeSola(completa(), FACTURA, ctx({ automatico: false }))).toBe('apagada');
    const en01 = completa();
    en01.propuesta = { ...en01.propuesta!, sucursal: { valor: '01', evidencia: 5, de: 5 } };
    expect(porQueNoSeEscribeSola(en01, FACTURA, ctx())).toBe('sucursal_apagada');
    expect(porQueNoSeEscribeSola(completa({ cuenta: '9999' }), FACTURA, ctx())).toBe('cuenta_de_finanzas');
    expect(porQueNoSeEscribeSola(completa({ fecha_banco: '2026-10-31' }), FACTURA, ctx())).toBe('antes_del_cambio');
    expect(porQueNoSeEscribeSola(completa(), FACTURA, ctx({ cuentas: new Map([['4166', '2026-09-01']]), hoy: '2027-01-20' }))).toBe('vieja');
    expect(porQueNoSeEscribeSola(completa(), { ...FACTURA, freno: 'Es S01' }, ctx())).toBe('factura_frenada');
  });
  it('⛔ la que no pasa la entrega (la factura no se pudo leer) no se cuenta como «lista»', () => {
    expect(porQueNoSeEscribeSola(completa(), null, ctx())).toBe('no_pasa');
  });
  it('la incompleta con sus diales abiertos no lleva porqué: la pantalla la resuelve por sus pendientes; lo confirmado o en Kepler, tampoco', () => {
    const conPendiente = completa();
    conPendiente.propuesta = { ...conPendiente.propuesta!, pendientes: ['la factura del comercio no ha llegado'] };
    expect(porQueNoSeEscribeSola(conPendiente, FACTURA, ctx({ automatico: false }))).toBeNull();
    expect(porQueNoSeEscribeSola(completa({ estado: 'ya_en_kepler' }), FACTURA, ctx({ automatico: false }))).toBeNull();
  });
  it('⛔ los diales se miran también en la INCOMPLETA: lo que captura Finanzas no se le pide a una persona (segunda auditoría)', () => {
    const conPendiente = (o: Partial<CompraPropuesta> = {}, suc: string | null = '00'): CompraPropuesta => {
      const c = completa(o);
      c.propuesta = { ...c.propuesta!, sucursal: suc ? { valor: suc, evidencia: 5, de: 5 } : null, pendientes: ['la factura del comercio no ha llegado'] };
      return c;
    };
    expect(porQueNoSeEscribeSola(conPendiente({ cuenta: '9999' }), null, ctx())).toBe('cuenta_de_finanzas');
    expect(porQueNoSeEscribeSola(conPendiente({ fecha_banco: '2026-10-31' }), null, ctx())).toBe('antes_del_cambio');
    expect(porQueNoSeEscribeSola(conPendiente({}, '01'), null, ctx())).toBe('sucursal_apagada');
    // sin sucursal conocida no hay dial que mirar: la persona la elige (y la pantalla sólo ofrece las encendidas)
    expect(porQueNoSeEscribeSola(conPendiente({}, null), null, ctx())).toBeNull();
  });
});

describe('[CB.112] el dial global nace apagado', () => {
  it('sólo «encendida» exacta enciende', () => {
    expect(escrituraDeComprasEncendida({})).toBe(false);
    expect(escrituraDeComprasEncendida({ KEPLER_COMPRAS_TARJETA: 'true' })).toBe(false);
    expect(escrituraDeComprasEncendida({ KEPLER_COMPRAS_TARJETA: ' encendida ' })).toBe(true);
  });
});

describe('[CB.112] cuerpoAConfirmacion — la FORMA de lo que manda la pantalla', () => {
  it('normaliza: acreedor en mayúsculas, UUID en minúsculas, importes a centavos, quién y cuándo', () => {
    const r = cuerpoAConfirmacion(cuerpo({ unit: '  torton 12 ' }), { nombre: 'persona-de-finanzas' }, '2026-12-07T18:00:00.000Z');
    expect(r).toEqual({
      ok: true,
      conf: {
        compra: LINEA, sucursal: '00', acreedor: 'G0042', partes: [parte(TRASPASO, 1000), parte(VENTAS, 699.55)],
        factura: { uuid: UUID }, unidad: 'torton 12', confirmadaPor: 'persona-de-finanzas', confirmadaEn: '2026-12-07T18:00:00.000Z',
      },
    });
  });

  it('«sin factura» se declara expresamente y no lleva UUID', () => {
    const r = cuerpoAConfirmacion(cuerpo({ invoice_uuid: null, without_invoice: true }), { nombre: 'x' }, '2026-12-07T18:00:00.000Z');
    expect(r.ok && r.conf.factura).toBe('sin_factura');
  });

  it('⛔ sin renglón, sin reparto, sin factura y sin decir «sin factura», sin quién: motivos, no una confirmación', () => {
    const r = cuerpoAConfirmacion({ statement_line_id: 'l1', parts: [], invoice_uuid: null }, { nombre: ' ' }, 'x');
    expect(r).toEqual({ ok: false, motivos: [
      'statement_line_id: el renglón del banco (UUID)',
      'parts: el reparto, al menos una parte',
      'invoice_uuid: la factura que ampara la compra, o without_invoice: true',
      'No se sabe quién confirma',
    ] });
  });

  it('⛔ una factura Y «sin factura» a la vez no se aceptan', () => {
    const r = cuerpoAConfirmacion(cuerpo({ without_invoice: true }), { nombre: 'x' }, 'x');
    expect(!r.ok && r.motivos).toEqual(['Se mandó una factura y también «sin factura»: una de las dos']);
  });

  it('⛔ una parte sin importe no se redondea a cero', () => {
    const r = cuerpoAConfirmacion(cuerpo({ parts: [{ ...parte(VENTAS, 1), importe: 'mucho' }] }), { nombre: 'x' }, 'x');
    expect(!r.ok && r.motivos).toEqual(['La parte 1 no trae importe']);
  });
});

describe('[CB.112] de la bitácora a la confirmación, y de vuelta a la entrega', () => {
  it('confirmacionDeFila lee el jsonb aunque llegue como texto y devuelve lo que pide entregasDeLaCompra', () => {
    const f = fila({ parts: JSON.stringify([parte(TRASPASO, 1000), parte(VENTAS, 699.55)]), unit: 'TORTON 12' });
    const c = confirmacionDeFila(f);
    expect(c).toEqual({
      compra: LINEA, sucursal: '00', acreedor: 'G0042', partes: [parte(TRASPASO, 1000), parte(VENTAS, 699.55)], factura: { uuid: UUID },
      unidad: 'TORTON 12', confirmadaPor: 'persona-de-finanzas', confirmadaEn: '2026-12-07T18:00:00.000Z',
    });
    expect(confirmacionDeFila(fila({ without_invoice: true, invoice_uuid: null })).factura).toBe('sin_factura');
  });

  it('⭐ lo que sale de la bitácora lo acepta el armador REAL de la solicitud (no sólo mi prueba)', () => {
    const r = entregasDeLaCompra(compra(), confirmacionDeFila(fila()), { factura: FACTURA, banco: 'BANBAJIO', capturadaEn: { fecha: '2026-12-07', hora: '18:00' } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const a = armarSolicitudKepler(r.entregas.solicitud);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.plan.kdm1).toMatchObject({ c1: '00', c9: '2026-11-10', c10: 'G0042', c11: 'B10233', c16: 1699.55, c43: 'A', c90: '04', c48: 'PERSONA-DE-FINANZAS' });
    expect(String(a.plan.kdm1['c26'])).toMatch(/^SUITE SG-[0-9A-F]{8}$/);
    expect(a.plan.kdm6.map((x) => [x['c12'], x['c11']])).toEqual([['514', 1000], ['078', 699.55]]);
  });

  it('⭐ «sin factura» también: el armador acepta la solicitud sin renglón AMPARA', () => {
    const r = entregasDeLaCompra(compra(), confirmacionDeFila(fila({ without_invoice: true, invoice_uuid: null })), { factura: null, banco: 'BANBAJIO', capturadaEn: { fecha: '2026-12-07', hora: '18:00' } });
    const a = r.ok ? armarSolicitudKepler(r.entregas.solicitud) : null;
    expect(a?.ok && [a.plan.kdm1['c11'], a.plan.kdm1['c25']]).toEqual(['SIN FACTURA', '']);
  });

  it('⚠️ un reparto con el proyecto de OTRO año lo rechaza el armador (en enero, la historia de diciembre dirá «26»)', () => {
    const r = entregasDeLaCompra(compra(), confirmacionDeFila(fila({ parts: [parte(TRASPASO, 1000, { proyecto: '9-50-25-02' }), parte(VENTAS, 699.55)] })),
      { factura: FACTURA, banco: 'BANBAJIO', capturadaEn: { fecha: '2026-12-07', hora: '18:00' } });
    const a = r.ok ? armarSolicitudKepler(r.entregas.solicitud) : null;
    expect(a && !a.ok && a.motivos.join(' ')).toMatch(/proyecto 9-50-25-02 es de 2025/);
  });

  it('dtoDeFila: la pantalla recibe el reparto y los pagos como arreglos aunque lleguen como texto', () => {
    const d = dtoDeFila(fila({ kepler_pagos: '["0000123"]', status: 'escrito', kepler_solicitud: '0000001', kepler_gasto: '0000002' }));
    expect([d.estado, d.solicitud, d.gasto, d.pagos, d.partes.length]).toEqual(['escrito', '0000001', '0000002', ['0000123'], 2]);
  });
});

describe('[CB.112] dialQueCierra — la sucursal y la cuenta (DTJ3)', () => {
  const sw = new Map([['00', { encendida: true, tope_dia: 10 }], ['01', { encendida: false, tope_dia: 10 }]]);
  const cuentas = new Map([['4166', '2026-11-01']]);
  it('pasa: sucursal encendida, cuenta con fecha y la compra posterior', () => {
    expect(dialQueCierra(fila(), sw, cuentas)).toBeNull();
  });
  it('⛔ sucursal apagada o sin renglón', () => {
    expect(dialQueCierra(fila({ kepler_branch: '01' }), sw, cuentas)).toMatch(/sucursal 01 está apagado/);
    expect(dialQueCierra(fila({ kepler_branch: '05' }), sw, cuentas)).toMatch(/sucursal 05 está apagado/);
  });
  it('⛔ la cuenta sin fecha la sigue capturando Finanzas; una compra anterior a la fecha es atraso de Finanzas', () => {
    expect(dialQueCierra(fila({ account_label: '9999' }), sw, cuentas)).toMatch(/9999 todavía la captura Finanzas/);
    expect(dialQueCierra(fila({ bank_date: '2026-10-31' }), sw, cuentas)).toMatch(/anterior al cambio de manos.*2026-11-01.*atraso de Finanzas/);
  });
});

describe('[CB.112] antesDeEscribir — la relectura decide si se sigue', () => {
  it('sigue: la compra está y el importe es el confirmado', () => {
    expect(antesDeEscribir(fila(), propuesta())).toBeNull();
  });
  it('⛔ el renglón ya no se lee como compra: rechazo', () => {
    expect(antesDeEscribir(fila(), undefined)?.estado).toBe('rechazado');
    expect(antesDeEscribir(fila(), propuesta({ compra: null, estado: 'detenida' }))?.estado).toBe('rechazado');
  });
  it('⭐ Kepler ya la tenía y la Suite no empezó: se CEDE (la capturó Finanzas), no se escribe encima', () => {
    const r = antesDeEscribir(fila(), propuesta({ estado: 'ya_en_kepler', motivo: 'ya casada con X-D-26 0000999' }));
    expect(r).toEqual({ estado: 'cedido', nota: expect.stringContaining('X-D-26 0000999') });
  });
  it('⛔ la Suite escribió su gasto y Kepler tiene un pago que la bitácora no registró: EN DUDA, se busca antes', () => {
    const r = antesDeEscribir(fila({ kepler_solicitud: '0000001', kepler_gasto: '0000002' }), propuesta({ estado: 'ya_en_kepler', motivo: 'Kepler ya tiene el pago X-D-26 0000777' }));
    expect(r?.estado).toBe('en_duda');
  });
  it('CONTROL: la Suite escribió su gasto y no hay pago en Kepler → sigue (se escribe sólo el pago)', () => {
    expect(antesDeEscribir(fila({ kepler_solicitud: '0000001', kepler_gasto: '0000002' }), propuesta())).toBeNull();
  });
  it('⛔ el banco dice otro importe que el confirmado: rechazo, ni por un centavo', () => {
    expect(antesDeEscribir(fila(), propuesta({ importe: 1699.56 }))?.estado).toBe('rechazado');
  });
});
