import {
  complementoDeLaFactura, complementosPorProveedor, fuenteDelComplemento, ivaDeLoPagado, ligaDelCfdi, ligasDeLasFacturasPpd, resumenComplementos,
  textoEstadoComplemento, venceElComplemento, ESTADOS_COMPLEMENTO,
  type DocumentoKepler, type FacturaConComplemento, type FacturaPpdParaComplemento,
} from './complemento-de-pago.contract';
import type { CfdiRecibido } from './cfdi-factura.contract';

const fac = (o: Partial<FacturaPpdParaComplemento> = {}): FacturaPpdParaComplemento => ({
  uuid: 'u1', fecha: '2026-10-20', total: 11600, reps_sat: 0, reps_contpaqi: 0,
  liga: 'ligada', pagado: 11600, primer_pago: '2026-11-10', ultimo_pago: '2026-11-10', ...o,
});

const fila = (o: Partial<FacturaConComplemento> = {}): FacturaConComplemento => ({
  uuid: 'u1', emisor_rfc: 'AAA010101AA1', emisor_nombre: 'Proveedor A', serie_folio: 'A-1', fecha: '2026-10-20',
  total: 11600, iva: 1600, liga: 'ligada', sucursal: '00', acreedor: 'CA001', documento: 'X-A-20-1 100',
  pagado: 11600, primer_pago: '2026-10-10', ultimo_pago: '2026-10-10',
  estado: 'vencido', fuente: null, vence: '2026-11-05', dias_de_atraso: 10, ...o,
});

describe('[CPAG.2] D3: el complemento vence el día 5 del mes siguiente al pago', () => {
  it('a mitad de año, el 5 del mes siguiente', () => {
    expect(venceElComplemento('2026-11-24')).toBe('2026-12-05');
    expect(venceElComplemento('2026-01-31')).toBe('2026-02-05');
  });
  it('⭐ un pago de diciembre vence el 5 de enero del año siguiente', () => {
    expect(venceElComplemento('2026-12-01')).toBe('2027-01-05');
    expect(venceElComplemento('2026-12-31T23:00:00')).toBe('2027-01-05');
  });
});

describe('[CPAG.2] el estado del complemento de una factura PPD recibida', () => {
  it('⭐ el día 5 todavía está en plazo; el 6 ya está vencida', () => {
    expect(complementoDeLaFactura(fac(), '2026-12-05')).toEqual({ estado: 'en_plazo', fuente: null, vence: '2026-12-05', dias_de_atraso: null });
    expect(complementoDeLaFactura(fac(), '2026-12-06')).toEqual({ estado: 'vencido', fuente: null, vence: '2026-12-05', dias_de_atraso: 1 });
    expect(complementoDeLaFactura(fac(), '2027-01-04').dias_de_atraso).toBe(30);
  });
  it('⭐ con varios pagos y ningún complemento manda el PRIMER pago (control: con el último seguiría en plazo)', () => {
    const r = complementoDeLaFactura(fac({ primer_pago: '2026-10-15', ultimo_pago: '2026-11-20' }), '2026-11-10');
    expect(r).toMatchObject({ estado: 'vencido', vence: '2026-11-05', dias_de_atraso: 5 });
    expect(complementoDeLaFactura(fac({ primer_pago: '2026-11-20', ultimo_pago: '2026-11-20' }), '2026-11-10').estado).toBe('en_plazo');
  });
  it('⛔ sin pagar no se debe complemento, aunque la factura sea vieja (la regla vieja la daba por vencida)', () => {
    expect(complementoDeLaFactura(fac({ fecha: '2026-01-05', pagado: 0, primer_pago: null, ultimo_pago: null }), '2026-12-13'))
      .toEqual({ estado: 'sin_pagar', fuente: null, vence: null, dias_de_atraso: null });
    // Un centavo de redondeo no es un pago; un peso sí.
    expect(complementoDeLaFactura(fac({ pagado: 0.001 }), '2026-12-13').estado).toBe('sin_pagar');
    expect(complementoDeLaFactura(fac({ pagado: 1 }), '2026-12-13').estado).toBe('vencido');
  });
  it('⛔ lo pagado sin fecha de pago no inventa un plazo', () => {
    expect(complementoDeLaFactura(fac({ primer_pago: null }), '2026-12-13').estado).toBe('sin_pagar');
  });
  it('⭐ D6: sin liga a Kepler va aparte, no como vencida', () => {
    // null = no se buscó la liga: sin complemento, tampoco se sabe si se pagó.
    for (const liga of ['varios', 'sin_documento', 'sin_rfc', null] as const) {
      expect(complementoDeLaFactura(fac({ liga }), '2026-12-13')).toEqual({ estado: 'sin_liga', fuente: null, vence: null, dias_de_atraso: null });
    }
  });
  it('⭐ D2: el complemento de cualquiera de las dos fuentes cuenta, y se dice de cuál', () => {
    expect(complementoDeLaFactura(fac({ reps_sat: 1 }), '2026-12-13')).toMatchObject({ estado: 'con_complemento', fuente: 'sat', dias_de_atraso: null });
    expect(complementoDeLaFactura(fac({ reps_contpaqi: 2 }), '2026-12-13')).toMatchObject({ estado: 'con_complemento', fuente: 'contpaqi' });
    expect(complementoDeLaFactura(fac({ reps_sat: 1, reps_contpaqi: 1 }), '2026-12-13').fuente).toBe('ambas');
  });
  it('el complemento manda: aunque no se ligue a Kepler o no esté pagada, ya no se pide', () => {
    expect(complementoDeLaFactura(fac({ liga: 'varios', reps_contpaqi: 1 }), '2026-12-13').estado).toBe('con_complemento');
    expect(complementoDeLaFactura(fac({ pagado: 0, primer_pago: null, reps_sat: 1 }), '2026-12-13')).toMatchObject({ estado: 'con_complemento', vence: null });
  });
  it('fuenteDelComplemento sin ninguno es null', () => {
    expect(fuenteDelComplemento(0, 0)).toBeNull();
  });
});

describe('[CPAG.2] la liga del CFDI con Kepler, desde el CFDI (uno a uno de [PGP.108])', () => {
  it('ligada sólo si es el único de UN documento', () => {
    expect(ligaDelCfdi(true, 1, 1)).toBe('ligada');
    expect(ligaDelCfdi(true, 0, 2)).toBe('varios');
    expect(ligaDelCfdi(true, 0, 1)).toBe('varios');   // candidato de un documento que tiene otros CFDI posibles
    expect(ligaDelCfdi(true, 0, 0)).toBe('sin_documento');
    expect(ligaDelCfdi(false, 0, 0)).toBe('sin_rfc');
  });
});

describe('[CPAG.2] la liga de cada PPD con su documento de Kepler (la regla de [PGP.108], por RFC)', () => {
  const R = 'CCC010101CC1';
  const doc = (llave: string, importe: number, fecha: string, o: Partial<DocumentoKepler> = {}): DocumentoKepler =>
    ({ llave, sucursal: '00', acreedor: 'CC001', documento: `X-A-20-1 ${llave}`, rfc: R, importe, fecha, ...o });
  const cfdi = (uuid: string, total: number, fecha: string, metodo = 'PPD', rfc = R): CfdiRecibido =>
    ({ uuid, emisor_rfc: rfc, total, fecha, metodo_pago: metodo, forma_pago: '99', iva: null, ieps: null, retenido: null });

  it('⭐ un documento y un CFDI que casan: ligada, con su documento', () => {
    const r = ligasDeLasFacturasPpd([{ uuid: 'P1', emisor_rfc: R }], new Set([R]), [doc('d1', 1000, '2026-10-01')], [cfdi('P1', 1000.5, '2026-10-20')]);
    expect(r.get('P1')).toEqual({ liga: 'ligada', documento: doc('d1', 1000, '2026-10-01') });
  });
  it('⛔ uno a uno: una PUE del mismo monto y fecha le quita la liga a la PPD (varios)', () => {
    const r = ligasDeLasFacturasPpd([{ uuid: 'P1', emisor_rfc: R }], new Set([R]), [doc('d1', 1000, '2026-10-01')],
      [cfdi('P1', 1000, '2026-10-20'), cfdi('Q1', 1000, '2026-10-21', 'PUE')]);
    expect(r.get('P1')).toEqual({ liga: 'varios', documento: null });
  });
  it('⛔ uno a uno: dos documentos con el mismo CFDI como único candidato, ninguno se liga', () => {
    const r = ligasDeLasFacturasPpd([{ uuid: 'P1', emisor_rfc: R }], new Set([R]),
      [doc('d1', 1000, '2026-10-01'), doc('d2', 1000, '2026-10-05', { sucursal: '07' })], [cfdi('P1', 1000, '2026-10-03')]);
    expect(r.get('P1')?.liga).toBe('varios');
  });
  it('fuera de ±$1 o de ±45 días no casa: sin documento', () => {
    const r = ligasDeLasFacturasPpd([{ uuid: 'P1', emisor_rfc: R }, { uuid: 'P2', emisor_rfc: R }], new Set([R]),
      [doc('d1', 1000, '2026-10-01')], [cfdi('P1', 1001.5, '2026-10-02'), cfdi('P2', 1000, '2026-11-16')]);
    expect(r.get('P1')?.liga).toBe('sin_documento');
    expect(r.get('P2')?.liga).toBe('sin_documento');
  });
  it('⛔ el documento de otro RFC no la liga; sin el RFC en Kepler es sin_rfc', () => {
    const otro = 'DDD010101DD1';
    const r = ligasDeLasFacturasPpd([{ uuid: 'P1', emisor_rfc: R }, { uuid: 'P2', emisor_rfc: otro }], new Set([R]),
      [doc('d1', 1000, '2026-10-01', { rfc: otro })], [cfdi('P1', 1000, '2026-10-02'), cfdi('P2', 1000, '2026-10-02', 'PPD', otro)]);
    expect(r.get('P1')?.liga).toBe('sin_documento');
    expect(r.get('P2')?.liga).toBe('sin_rfc');
  });
  it('el RFC se compara sin espacios ni minúsculas', () => {
    const r = ligasDeLasFacturasPpd([{ uuid: 'P1', emisor_rfc: ` ${R.toLowerCase()} ` }], new Set([R]), [doc('d1', 1000, '2026-10-01', { rfc: R.toLowerCase() })], [cfdi('P1', 1000, '2026-10-02')]);
    expect(r.get('P1')?.liga).toBe('ligada');
  });
});

describe('[CPAG.3] por proveedor: a quién pedírselo', () => {
  it('⭐ junta por RFC las claves y sucursales de Kepler; el que más dinero tiene vencido, primero', () => {
    const r = complementosPorProveedor([
      // a1 pagada completa (IVA 16); a2 pagada en parte (184 de 232: 32 × 184/232 = 25.38).
      fila({ uuid: 'a1', sucursal: '07', acreedor: 'CJ003', emisor_rfc: 'BBB010101BB1', pagado: 116, total: 116, iva: 16, dias_de_atraso: 40 }),
      fila({ uuid: 'a2', sucursal: '00', acreedor: 'CJ003', emisor_rfc: 'BBB010101BB1', pagado: 184, total: 232, iva: 32, dias_de_atraso: 5 }),
      fila({ uuid: 'b1', emisor_rfc: 'AAA010101AA1', pagado: 1000, total: 1160, iva: 160 }),
      fila({ uuid: 'b2', emisor_rfc: 'AAA010101AA1', estado: 'en_plazo', pagado: 50, dias_de_atraso: null }),
    ]);
    expect(r.map((p) => p.emisor_rfc)).toEqual(['AAA010101AA1', 'BBB010101BB1']);
    expect(r[1]).toMatchObject({ acreedores: ['CJ003'], sucursales: ['00', '07'], vencidas: 2, pagado_vencido: 300, iva_vencido: 41.38, dias_mas_atrasada: 40, en_plazo: 0 });
    expect(r[0]).toMatchObject({ vencidas: 1, pagado_vencido: 1000, en_plazo: 1, pagado_en_plazo: 50 });
  });
  it('⛔ lo que no se pide no aparece: sin pagar, sin liga y con complemento', () => {
    expect(complementosPorProveedor([fila({ estado: 'sin_pagar' }), fila({ estado: 'sin_liga' }), fila({ estado: 'con_complemento' })])).toEqual([]);
  });
  it('⛔ si una vencida no trae IVA, el IVA del proveedor no se adivina', () => {
    const [p] = complementosPorProveedor([fila(), fila({ uuid: 'u2', iva: null })]);
    expect(p.iva_vencido).toBeNull();
    expect(p.vencidas).toBe(2);
  });
  it('sólo en plazo: sin IVA vencido ni días de atraso', () => {
    const [p] = complementosPorProveedor([fila({ estado: 'en_plazo', dias_de_atraso: null })]);
    expect(p).toMatchObject({ vencidas: 0, iva_vencido: null, dias_mas_atrasada: null, en_plazo: 1 });
  });
});

describe('[CPAG.3] el IVA de lo pagado y el resumen', () => {
  it('IVA en proporción a lo pagado, sin pasar del total', () => {
    expect(ivaDeLoPagado({ iva: 1600, total: 11600, pagado: 5800 })).toBe(800);
    expect(ivaDeLoPagado({ iva: 1600, total: 11600, pagado: 12000 })).toBe(1600);
    expect(ivaDeLoPagado({ iva: null, total: 11600, pagado: 5800 })).toBeNull();
    expect(ivaDeLoPagado({ iva: 1600, total: 0, pagado: 5800 })).toBeNull();
  });
  it('el resumen trae todos los estados, en cero si no hay', () => {
    const r = resumenComplementos([fila(), fila({ uuid: 'u2', estado: 'sin_pagar', pagado: 0 })]);
    expect(Object.keys(r.por_estado)).toEqual([...ESTADOS_COMPLEMENTO]);
    expect(r.por_estado.vencido).toEqual({ facturas: 1, total: 11600, pagado: 11600 });
    expect(r.por_estado.sin_pagar).toEqual({ facturas: 1, total: 11600, pagado: 0 });
    expect(r.por_estado.con_complemento).toEqual({ facturas: 0, total: 0, pagado: 0 });
  });
  it('cada estado tiene su texto, y el de vencido pide la acción', () => {
    for (const e of ESTADOS_COMPLEMENTO) expect(textoEstadoComplemento(e).length).toBeGreaterThan(5);
    expect(textoEstadoComplemento('vencido')).toMatch(/pide/);
  });
});
