/**
 * `[CPAG.3]` Lo guardado de la vista se pone al día de hoy y se filtra por RFC sin volver a leer. El testigo es la regla
 * directa (`complementoDeLaFactura` sobre los mismos datos, con el día nuevo): poner al día no inventa nada.
 */
import {
  complementoAlDia, complementoDeLaFactura, complementosDeLaLectura,
  type FacturaConComplemento, type LecturaDeComplementos,
} from './complemento-de-pago.contract';

const fila = (o: Partial<FacturaConComplemento> = {}): FacturaConComplemento => ({
  uuid: 'u1', emisor_rfc: 'AAA010101AA1', emisor_nombre: 'Proveedor A', serie_folio: 'A-1', fecha: '2026-10-20',
  total: 11600, iva: 1600, liga: 'ligada', sucursal: '00', acreedor: 'CA001', documento: 'X-A-20-1 100',
  pagado: 11600, primer_pago: '2026-11-10', ultimo_pago: '2026-11-10',
  estado: 'en_plazo', fuente: null, vence: '2026-12-05', dias_de_atraso: null, ...o,
});

/** Lo que diría la regla directa ese día, con los mismos datos. */
const directo = (f: FacturaConComplemento, hoy: string) => complementoDeLaFactura({
  uuid: f.uuid, fecha: f.fecha, total: f.total, reps_sat: f.fuente === 'sat' || f.fuente === 'ambas' ? 1 : 0,
  reps_contpaqi: f.fuente === 'contpaqi' || f.fuente === 'ambas' ? 1 : 0, liga: f.liga, pagado: f.pagado,
  primer_pago: f.primer_pago, ultimo_pago: f.ultimo_pago,
}, hoy);

describe('[CPAG.3] complementoAlDia: la misma factura vista otro día', () => {
  it('⭐ en plazo el día 5 (leída ese día); el 6 ya vencida con 1 día de atraso, como la regla directa', () => {
    const leida = fila();
    expect(complementoAlDia(leida, '2026-12-05')).toMatchObject({ estado: 'en_plazo', dias_de_atraso: null });
    const al6 = complementoAlDia(leida, '2026-12-06');
    expect(al6).toMatchObject({ estado: 'vencido', vence: '2026-12-05', dias_de_atraso: 1 });
    expect(al6).toMatchObject(directo(leida, '2026-12-06'));
  });

  it('⭐ una vencida suma días de atraso con los días (control: leída con 10, tres días después lleva 13)', () => {
    const leida = fila({ estado: 'vencido', primer_pago: '2026-10-10', vence: '2026-11-05', dias_de_atraso: 10 });
    expect(complementoAlDia(leida, '2026-11-18').dias_de_atraso).toBe(13);
  });

  it('⛔ lo que no depende del día no cambia: con complemento, sin pagar y sin liga siguen igual el día que sea', () => {
    for (const f of [
      fila({ estado: 'con_complemento', fuente: 'sat', liga: null, pagado: null, vence: null }),
      fila({ estado: 'sin_pagar', pagado: 0, primer_pago: null, ultimo_pago: null, vence: null }),
      fila({ estado: 'sin_liga', liga: 'varios', pagado: null, primer_pago: null, ultimo_pago: null, vence: null, sucursal: null, acreedor: null, documento: null }),
    ]) {
      expect(complementoAlDia(f, '2027-06-30')).toBe(f);
      expect(directo(f, '2027-06-30').estado).toBe(f.estado);   // control: la regla directa también lo deja igual
    }
  });
});

describe('[CPAG.3] complementosDeLaLectura: la respuesta desde lo guardado', () => {
  const lectura: LecturaDeComplementos = {
    desde: '2025-12-13', hasta: '2026-12-05', calculado_en: '2026-12-05T17:00:00.000Z',
    facturas: [
      fila({ uuid: 'a1' }),
      fila({ uuid: 'b1', emisor_rfc: 'BBB010101BB1', emisor_nombre: 'Proveedor B', estado: 'vencido', primer_pago: '2026-10-01', vence: '2026-11-05', dias_de_atraso: 30, pagado: 5000, total: 5800, iva: 800 }),
      fila({ uuid: 'b2', emisor_rfc: 'BBB010101BB1', emisor_nombre: 'Proveedor B', estado: 'con_complemento', fuente: 'ambas', liga: null, pagado: null }),
    ],
    fuentes: { sat_hasta: '2026-12-04', contpaqi_hasta: '2026-12-05' },
    otra_moneda_por_rfc: { BBB010101BB1: 2, CCC010101CC1: 1 },
  };

  it('⭐ al día de hoy: la que estaba en plazo ya cuenta como vencida, en la tira y por proveedor', () => {
    const r = complementosDeLaLectura(lectura, '2026-12-08');
    expect(r.hoy).toBe('2026-12-08');
    expect(r.resumen.por_estado.vencido.facturas).toBe(2);
    expect(r.resumen.por_estado.en_plazo.facturas).toBe(0);
    expect(r.proveedores.find((p) => p.emisor_rfc === 'AAA010101AA1')).toMatchObject({ vencidas: 1, dias_mas_atrasada: 3 });
    // control: el mismo día de la lectura, sigue en plazo
    expect(complementosDeLaLectura(lectura, '2026-12-05').resumen.por_estado.en_plazo.facturas).toBe(1);
  });

  it('⭐ el filtro por RFC deja sólo ese proveedor y SUS facturas en otra moneda (control: sin filtro, todas)', () => {
    const r = complementosDeLaLectura(lectura, '2026-12-08', ' bbb010101bb1 ');
    expect(r.facturas.map((f) => f.uuid)).toEqual(['b1', 'b2']);
    expect(r.proveedores.map((p) => p.emisor_rfc)).toEqual(['BBB010101BB1']);
    expect(r.otra_moneda).toBe(2);
    expect(complementosDeLaLectura(lectura, '2026-12-08').otra_moneda).toBe(3);
  });

  it('dice cuándo se calculó, el rango que leyó, sus fuentes y si se está recalculando', () => {
    const r = complementosDeLaLectura(lectura, '2026-12-08', null, true);
    expect(r).toMatchObject({ desde: '2025-12-13', hasta: '2026-12-05', calculado_en: '2026-12-05T17:00:00.000Z', recalculando: true, fuentes: lectura.fuentes });
    expect(complementosDeLaLectura(lectura, '2026-12-08').recalculando).toBe(false);
  });
});
