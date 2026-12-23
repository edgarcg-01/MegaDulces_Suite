import { dictamenDeRecoleccion, DIAS_ESPERA_CFDI, llaveDeTicket, MOTIVO_RECOLECCION_LABEL, normalizarFolioFiscal, normalizarOrdenDeCompra } from './recoleccion.contract';
import type { CfdiEncontrado, RecoleccionCapturada, YaRegistrados } from './recoleccion.contract';

// [CML.P1] Una recolección se paga sólo con su comprobante y una tarifa fijada. Datos inventados.

const FOLIO = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const FOLIO_N = FOLIO.toUpperCase();
const HOY = '2026-11-25';
const factura = (o: Partial<RecoleccionCapturada> = {}): RecoleccionCapturada =>
  ({ fecha: '2026-11-20', tipo: 'factura', cfdi_uuid: FOLIO, foto: 'k/foto.jpg', ...o });
const CFDI: CfdiEncontrado = { fecha: '2026-11-20T10:00:00Z', receptor_es_nuestro: true };
const NADA: YaRegistrados = { folios_fiscales: new Set(), tickets: new Set(), ordenes_compra: new Set() };
const motivo = (d: ReturnType<typeof dictamenDeRecoleccion>) => d.retencion?.motivo ?? null;

describe('[CML.P1] dictamenDeRecoleccion', () => {
  it('factura válida, en el SAT, a nombre de la empresa y con tarifa: se paga la tarifa', () => {
    expect(dictamenDeRecoleccion(factura(), NADA, CFDI, 150, HOY)).toEqual({ se_paga: true, importe: 150, retencion: null });
  });

  it('sin documento: se retiene a la bandeja, nunca se paga solo', () => {
    const d = dictamenDeRecoleccion(factura({ tipo: 'sin_documento' }), NADA, CFDI, 150, HOY);
    expect(d).toMatchObject({ se_paga: false, importe: 0 });
    expect(d.retencion).toMatchObject({ motivo: 'sin_documento', en_bandeja: true });
  });

  it('sin foto: se retiene', () => {
    expect(motivo(dictamenDeRecoleccion(factura({ foto: null }), NADA, CFDI, 150, HOY))).toBe('sin_foto');
  });

  it('PRUEBA NEGATIVA: el mismo folio fiscal en otra recolección no se paga dos veces (con espacios o minúsculas)', () => {
    const usados: YaRegistrados = { ...NADA, folios_fiscales: new Set([FOLIO_N]) };
    expect(motivo(dictamenDeRecoleccion(factura({ cfdi_uuid: ` ${FOLIO} ` }), usados, CFDI, 150, HOY))).toBe('folio_repetido');
  });

  it('folio con forma inválida: se retiene', () => {
    expect(motivo(dictamenDeRecoleccion(factura({ cfdi_uuid: 'F-12345' }), NADA, CFDI, 150, HOY))).toBe('folio_invalido');
    expect(motivo(dictamenDeRecoleccion(factura({ cfdi_uuid: null }), NADA, CFDI, 150, HOY))).toBe('folio_invalido');
  });

  it('la factura todavía no llega del SAT: espera sin ir a la bandeja; pasado el plazo, va a la bandeja', () => {
    const espera = dictamenDeRecoleccion(factura(), NADA, null, 150, '2026-11-22');
    expect(espera.retencion).toMatchObject({ motivo: 'esperando_factura', en_bandeja: false });
    const tarde = dictamenDeRecoleccion(factura(), NADA, null, 150, `2026-11-${20 + DIAS_ESPERA_CFDI + 1}`);
    expect(tarde.retencion).toMatchObject({ motivo: 'factura_no_llega', en_bandeja: true });
  });

  it('el día límite todavía espera', () => {
    expect(motivo(dictamenDeRecoleccion(factura(), NADA, null, 150, `2026-11-${20 + DIAS_ESPERA_CFDI}`))).toBe('esperando_factura');
  });

  it('factura a nombre de otro: se retiene', () => {
    expect(motivo(dictamenDeRecoleccion(factura(), NADA, { ...CFDI, receptor_es_nuestro: false }, 150, HOY))).toBe('factura_de_otro');
  });

  it('fecha de la factura lejos de la recolección: se retiene; dentro de la tolerancia, se paga', () => {
    expect(motivo(dictamenDeRecoleccion(factura(), NADA, { ...CFDI, fecha: '2026-11-10T10:00:00Z' }, 150, HOY))).toBe('fecha_no_coincide');
    expect(dictamenDeRecoleccion(factura(), NADA, { ...CFDI, fecha: '2026-11-23T10:00:00Z' }, 150, HOY).se_paga).toBe(true);
  });

  it('ticket: necesita la orden de compra; con ella y tarifa, se paga sin buscar en el SAT', () => {
    const t = factura({ tipo: 'ticket', cfdi_uuid: null, ticket: { rfc: 'COS050101AAA', folio: 'T-889', total: 412.5 } });
    expect(motivo(dictamenDeRecoleccion({ ...t, orden_compra: '  ' }, NADA, null, 150, HOY))).toBe('sin_orden_de_compra');
    expect(dictamenDeRecoleccion({ ...t, orden_compra: 'OC-1234' }, NADA, null, 150, HOY)).toMatchObject({ se_paga: true, importe: 150 });
  });

  it('PRUEBA NEGATIVA: sin tarifa fijada no se inventa un monto, aunque el documento esté bien', () => {
    expect(motivo(dictamenDeRecoleccion(factura(), NADA, CFDI, null, HOY))).toBe('tarifa_sin_fijar');
    expect(motivo(dictamenDeRecoleccion(factura(), NADA, CFDI, 0, HOY))).toBe('tarifa_sin_fijar');
  });

  it('el documento se revisa antes que la tarifa: sin documento dice eso, no «tarifa sin fijar»', () => {
    expect(motivo(dictamenDeRecoleccion(factura({ tipo: 'sin_documento' }), NADA, null, null, HOY))).toBe('sin_documento');
  });

  it('normalizarFolioFiscal acepta espacios y minúsculas, y rechaza lo que no es UUID', () => {
    expect(normalizarFolioFiscal(` ${FOLIO} `)).toBe(FOLIO_N);
    expect(normalizarFolioFiscal('123')).toBeNull();
  });

  it('cada motivo tiene rótulo', () => {
    expect(Object.values(MOTIVO_RECOLECCION_LABEL).every((s) => s.length > 0)).toBe(true);
  });
});

describe('[CML.P1] OCR propone, la regla decide: tickets y órdenes repetidos', () => {
  const ticket = (o: Partial<RecoleccionCapturada> = {}): RecoleccionCapturada => ({
    fecha: '2026-11-20', tipo: 'ticket', foto: 'k/t.jpg', orden_compra: 'OC-1234',
    ticket: { rfc: 'COS050101AAA', comercio: 'COSTCO', folio: 'T-889', total: 412.5 }, ...o,
  });
  const NADA: YaRegistrados = { folios_fiscales: new Set(), tickets: new Set(), ordenes_compra: new Set() };
  const m = (d: ReturnType<typeof dictamenDeRecoleccion>) => d.retencion?.motivo ?? null;

  it('ticket completo, sin repetir y con tarifa: se paga', () => {
    expect(dictamenDeRecoleccion(ticket(), NADA, null, 150, '2026-11-25')).toMatchObject({ se_paga: true, importe: 150 });
  });

  it('PRUEBA NEGATIVA: el mismo ticket en otra recolección no se paga dos veces, aunque cambien espacios, guiones o acentos', () => {
    const ya = { ...NADA, tickets: new Set([llaveDeTicket(ticket()) as string]) };
    const otra = ticket({ orden_compra: 'OC-9999', ticket: { rfc: ' cos050101-aaa ', folio: 't 889', total: 412.50 } });
    expect(m(dictamenDeRecoleccion(otra, ya, null, 150, '2026-11-25'))).toBe('ticket_repetido');
  });

  it('PRUEBA NEGATIVA: la misma orden de compra en otra recolección no se paga dos veces', () => {
    const ya = { ...NADA, ordenes_compra: new Set([normalizarOrdenDeCompra('oc 1234') as string]) };
    expect(m(dictamenDeRecoleccion(ticket(), ya, null, 150, '2026-11-25'))).toBe('orden_repetida');
  });

  it('si el OCR no leyó el folio o el total y nadie lo tecleó, no hay llave: se retiene', () => {
    expect(m(dictamenDeRecoleccion(ticket({ ticket: { rfc: 'COS050101AAA', folio: null, total: 412.5 } }), NADA, null, 150, '2026-11-25'))).toBe('ticket_incompleto');
    expect(m(dictamenDeRecoleccion(ticket({ ticket: { rfc: 'COS050101AAA', folio: 'T-889', total: null } }), NADA, null, 150, '2026-11-25'))).toBe('ticket_incompleto');
    expect(m(dictamenDeRecoleccion(ticket({ ticket: null }), NADA, null, 150, '2026-11-25'))).toBe('ticket_incompleto');
  });

  it('sin RFC legible, el comercio sirve de emisor', () => {
    expect(llaveDeTicket(ticket({ ticket: { rfc: null, comercio: 'Costco Morelia', folio: 'T-889', total: 412.5 } }))).toBe('COSTCOMORELIA|T889|2026-11-20|41250');
  });

  it('otro total u otra fecha es otro ticket', () => {
    const base = llaveDeTicket(ticket());
    expect(llaveDeTicket(ticket({ ticket: { rfc: 'COS050101AAA', folio: 'T-889', total: 412.51 } }))).not.toBe(base);
    expect(llaveDeTicket(ticket({ fecha: '2026-11-21' }))).not.toBe(base);
  });

  it('un folio fiscal inventado por el OCR (RE.58) no está en las facturas recibidas: se retiene, no se paga', () => {
    const inventado: RecoleccionCapturada = { fecha: '2026-11-20', tipo: 'factura', foto: 'k/f.jpg', cfdi_uuid: 'F32A11C2-0AE3-4DFF-9993-55E3690649E9' };
    const d = dictamenDeRecoleccion(inventado, NADA, null, 150, '2026-11-30');
    expect(d.se_paga).toBe(false);
    expect(m(d)).toBe('factura_no_llega');
  });
});
