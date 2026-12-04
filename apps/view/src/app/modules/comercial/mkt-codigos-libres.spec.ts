import { motivoOcupadoTexto, rangoTexto, ultimaVentaTexto, type CodigoLibreOcupado } from './mkt-codigos-libres';

/** `[MKT.68]` Cómo se dice un código libre u ocupado: la ruta se nombra, y nunca «vencido». */
describe('[MKT.68] textos de códigos libres y ocupados', () => {
  const base: CodigoLibreOcupado = {
    code: '83775', nombre: 'X = GRATIS', estado: 'ocupado', motivos: ['venta_reciente'], ultima_venta: '2026-12-02',
    dias_sin_venta: 2, canales_recientes: ['ruta'], promociones: [], parece_promocion: true,
  };

  it('la venta de ruta se nombra como ruta, y la vecinal como vecinal', () => {
    expect(motivoOcupadoTexto(base, 28)).toEqual(['Se vendió en los últimos 28 días (ruta)']);
    expect(motivoOcupadoTexto({ ...base, canales_recientes: ['mostrador', 'preventa'] }, 28)).toEqual(['Se vendió en los últimos 28 días (mostrador, vecinal)']);
  });

  it('otra promoción de la Suite se dice aparte', () => {
    const c = { ...base, motivos: ['venta_reciente', 'otra_promocion'] as CodigoLibreOcupado['motivos'],
      promociones: [{ agreement_id: 'a', folio: 'MKT-0003', vigencia_desde: '2026-12-20', vigencia_hasta: null }] };
    expect(motivoOcupadoTexto(c, 28)[1]).toBe('Está en otra promoción en estas fechas');
  });

  it('la última venta: hace N días con su fecha; sin venta, desde dónde ve la historia (nunca «vencido»)', () => {
    expect(ultimaVentaTexto({ ultima_venta: '2026-03-15', dias_sin_venta: 264 }, '2025-01-01')).toBe('hace 264 días · 15 mar 2026');
    expect(ultimaVentaTexto({ ultima_venta: null, dias_sin_venta: null }, '2025-01-01')).toBe('ninguna venta desde 1 ene 2025');
    expect(ultimaVentaTexto({ ultima_venta: '2026-12-04', dias_sin_venta: 0 }, '2025-01-01')).toBe('hoy');
  });

  it('hasta agotar se dice', () => {
    expect(rangoTexto('2026-12-20', null)).toBe('20 dic 2026 → hasta agotar');
  });
});
