import { describe, expect, it } from 'vitest';
import { clasificarCodigos, type CodigoLigado, type VentaReciente } from './mkt-codigos-libres.logic';

/** `[MKT.68]` Libre / ocupado: venta reciente en CUALQUIER canal (ruta incluida) u otra promoción con fechas que se pisan. */
describe('[MKT.68] clasificarCodigos', () => {
  const hoy = '2026-12-04';
  const universo = [
    { code: '00917', nombre: 'BARRA = GRATIS' },
    { code: '04023', nombre: 'MINI = GRATIS' },
    { code: '95489', nombre: 'PALETA = GRATIS' },
    { code: '11111', nombre: 'NUEVO = GRATIS' },
    { code: '22222', nombre: 'VIEJO = GRATIS' },
  ];
  const ventana = { desde: '2026-12-08', hasta: '2026-12-31' };
  const base = { universo, historicas: new Map<string, string>(), ligados: [] as CodigoLigado[], ventana, hoy };

  it('un código que SÓLO se vende en ruta (camionetas) está ocupado, aunque Kepler no lo vea', () => {
    const recientes = new Map<string, VentaReciente>([['00917', { ultima: '2026-12-02', canales: ['ruta'] }]]);
    const f = clasificarCodigos({ ...base, recientes, historicas: new Map([['00917', '2026-08-01']]) }).find((x) => x.code === '00917')!;
    expect(f.estado).toBe('ocupado');
    expect(f.motivos).toEqual(['venta_reciente']);
    expect(f.canales_recientes).toEqual(['ruta']);
    expect(f.ultima_venta).toBe('2026-12-02');
    expect(f.dias_sin_venta).toBe(2);
  });

  it('otra promoción de la Suite con fechas que se pisan lo ocupa; la misma promoción (excluir) no', () => {
    const ligados: CodigoLigado[] = [
      { code: '04023', agreement_id: 'A', folio: 'MKT-0003', vigencia_desde: '2026-12-20', vigencia_hasta: null },
      { code: '95489', agreement_id: 'B', folio: 'MKT-0001', vigencia_desde: '2026-11-01', vigencia_hasta: '2026-11-30' },
      { code: '11111', agreement_id: 'YO', folio: 'MKT-0009', vigencia_desde: '2026-12-08', vigencia_hasta: '2026-12-31' },
    ];
    const r = clasificarCodigos({ ...base, recientes: new Map(), ligados, excluir: 'YO' });
    const de = (c: string) => r.find((x) => x.code === c)!;
    expect(de('04023').estado).toBe('ocupado');
    expect(de('04023').promociones.map((p) => p.folio)).toEqual(['MKT-0003']);
    expect(de('95489').estado).toBe('libre'); // terminó antes del 8-dic: no se pisa
    expect(de('11111').estado).toBe('libre'); // es la propia promoción
  });

  it('libre sin venta reciente: dice su última venta histórica, nunca «vencido»', () => {
    const r = clasificarCodigos({ ...base, recientes: new Map(), historicas: new Map([['22222', '2026-03-15']]) });
    const f = r.find((x) => x.code === '22222')!;
    expect(f.estado).toBe('libre');
    expect(f.ultima_venta).toBe('2026-03-15');
    expect(f.dias_sin_venta).toBe(264);
  });

  it('un código simbólico que no es promoción («VENTAS AL 8% IEPS») se marca y va al final de los libres', () => {
    const u = [...universo, { code: '00006', nombre: 'VENTAS AL 8% IEPS' }];
    const r = clasificarCodigos({ ...base, universo: u, recientes: new Map(), historicas: new Map([['00006', '2026-01-10'], ['22222', '2026-03-15']]) });
    const f = r.find((x) => x.code === '00006')!;
    expect(f.estado).toBe('libre');
    expect(f.parece_promocion).toBe(false);
    expect(r.filter((x) => x.estado === 'libre').at(-1)!.code).toBe('00006');
    expect(r.find((x) => x.code === '22222')!.parece_promocion).toBe(true);
  });

  it('orden: libres con venta vieja primero, luego nunca vendidos, al final los ocupados (el más reciente arriba)', () => {
    const recientes = new Map<string, VentaReciente>([
      ['00917', { ultima: '2026-12-01', canales: ['mostrador'] }],
      ['04023', { ultima: '2026-12-03', canales: ['preventa', 'mostrador'] }],
    ]);
    const historicas = new Map([['22222', '2026-03-15'], ['95489', '2026-10-01']]);
    const r = clasificarCodigos({ ...base, recientes, historicas });
    expect(r.map((x) => x.code)).toEqual(['22222', '95489', '11111', '04023', '00917']);
    expect(r.find((x) => x.code === '04023')!.canales_recientes).toEqual(['mostrador', 'preventa']);
  });
});
