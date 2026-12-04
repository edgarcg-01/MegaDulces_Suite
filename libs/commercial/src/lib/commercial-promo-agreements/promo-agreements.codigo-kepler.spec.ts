import { BadRequestException } from '@nestjs/common';
import { armarCodigoKepler, esCodigoValido, leerCodigoKepler, SQL_HISTORIA_KEPLER } from './promo-agreements.codigo-kepler';
import { PromoAgreementsService } from './promo-agreements.service';

/**
 * `[MKT.55]` Validar el código de Kepler de una promoción: qué es hoy, con qué nombres se vendió y su
 * última venta. Los nombres de los casos son de ejemplo (el repo es público).
 */
const HOY = '2026-11-26';
const fila = (nombre: string, plaza: string, primera: string, ultima: string, tickets = 5) => ({ nombre, plaza, primera, ultima, tickets });

describe('[MKT.55] qué es un código de Kepler', () => {
  it('⭐ un código reutilizado: el nombre de hoy, los de antes (más reciente primero) y el aviso', () => {
    const r = armarCodigoKepler({
      code: '95489', hoy: HOY,
      ficha: { nombre: '3 PROD MARCA A = GRATIS 1 BLS BOLSA VERDE', centavo_en_todas: true },
      historia: [
        fila('3 PROD MARCA A = GRATIS 1 PAQ BOLSA VERDE /10', '01', '2026-07-14', '2026-08-06', 400),
        fila('3 PROD MARCA A = GRATIS 1 BLS CEREAL', '01', '2026-08-06', '2026-08-10', 100),
        fila('3 PROD MARCA A = GRATIS 1 BLS BOLSA VERDE', '01', '2026-08-10', '2026-11-20', 150),
        fila('3 PROD MARCA A = GRATIS 1 BLS BOLSA VERDE', '06', '2026-08-12', '2026-11-18', 20),
      ],
    });
    expect(r).toMatchObject({ existe: true, es_promocion: true, ultima_venta: '2026-11-20', dias_sin_venta: 6 });
    // Del más reciente al más viejo; el de hoy marcado `actual`, con las dos plazas sumadas.
    expect(r.historial.map((h) => [h.nombre, h.actual, h.tickets, h.plazas, h.primera, h.ultima])).toEqual([
      ['3 PROD MARCA A = GRATIS 1 BLS BOLSA VERDE', true, 170, ['01', '06'], '2026-08-10', '2026-11-20'],
      ['3 PROD MARCA A = GRATIS 1 BLS CEREAL', false, 100, ['01'], '2026-08-06', '2026-08-10'],
      ['3 PROD MARCA A = GRATIS 1 PAQ BOLSA VERDE /10', false, 400, ['01'], '2026-07-14', '2026-08-06'],
    ]);
    expect(r.avisos.map((a) => a.tipo)).toEqual(['reutilizado']);
    expect(r.avisos[0].texto).toContain('otras 2 promociones');
  });

  it('[negativa] no existe en Kepler: aviso, sin inventar nombre ni historia', () => {
    const r = armarCodigoKepler({ code: '99999', hoy: HOY, ficha: null, historia: [] });
    expect(r).toMatchObject({ existe: false, nombre_hoy: null, es_promocion: false, ultima_venta: null });
    expect(r.avisos.map((a) => a.tipo)).toEqual(['no_existe']);
  });

  it('[negativa] un producto (con precio y sin «= GRATIS») no es promoción: se avisa', () => {
    const r = armarCodigoKepler({ code: '12345', hoy: HOY, ficha: { nombre: 'GALLETA SURTIDA 1 KG', centavo_en_todas: false }, historia: [fila('GALLETA SURTIDA 1 KG', '01', '2026-11-01', '2026-11-25')] });
    expect(r.es_promocion).toBe(false);
    expect(r.avisos.map((a) => a.tipo)).toEqual(['no_es_promocion']);
  });

  it('$0.01 en todas las plazas es promoción aunque el nombre no diga «= GRATIS» (la regla de contracts)', () => {
    const r = armarCodigoKepler({ code: '00500', hoy: HOY, ficha: { nombre: '3X2 EN CHOCOLATE', centavo_en_todas: true }, historia: [] });
    expect(r.es_promocion).toBe(true);
    expect(r.avisos.map((a) => a.tipo)).toEqual(['nunca_vendido']);
  });

  it('sin venta en más de 28 días: «sin venta desde», nunca «vencida» (Kepler no guarda vigencia)', () => {
    const r = armarCodigoKepler({ code: '00041', hoy: HOY, ficha: { nombre: '$120 MARCA B = GRATIS 1', centavo_en_todas: true }, historia: [fila('$120 MARCA B = GRATIS 1', '02', '2026-10-05', '2026-10-20')] });
    expect(r.dias_sin_venta).toBe(37);
    const a = r.avisos.find((x) => x.tipo === 'sin_venta_reciente')!;
    expect(a.texto).toContain('Sin venta desde');
    expect(a.texto).toContain('Kepler no guarda si ya venció');
    expect(a.texto).not.toMatch(/está vencida|se venció el/i);
  });

  it('[negativa] 28 días justos no avisa', () => {
    const r = armarCodigoKepler({ code: '00041', hoy: HOY, ficha: { nombre: 'X = GRATIS 1', centavo_en_todas: true }, historia: [fila('X = GRATIS 1', '02', '2026-10-01', '2026-10-29')] });
    expect(r.avisos).toEqual([]);
  });

  it('el código: letras y números, hasta 20', () => {
    expect(esCodigoValido('00917')).toBe(true);
    expect(esCodigoValido('')).toBe(false);
    expect(esCodigoValido("00917' OR 1=1")).toBe(false);
    expect(esCodigoValido('A'.repeat(21))).toBe(false);
  });
});

describe('[MKT.55] lectura y servicio', () => {
  it('lee la ficha y la historia con el código como parámetro (nunca pegado al SQL) y desde 2025-01-01', async () => {
    const llamadas: Array<{ sql: string; p: unknown[] }> = [];
    const trx = { raw: (sql: string, p: unknown[]) => { llamadas.push({ sql, p }); return Promise.resolve({ rows: /ficha/.test(sql) ? [{ nombre: 'X = GRATIS 1', centavo_en_todas: true }] : [] }); } };
    const r = await leerCodigoKepler(trx as never, '00917', HOY);
    expect(r.existe).toBe(true);
    expect(llamadas.map((x) => x.p)).toEqual([['00917'], ['00917', '2025-01-01']]);
    expect(SQL_HISTORIA_KEPLER).toContain("coalesce(nullif(btrim(h.c43), ''), '') <> 'C'");
  });

  it('[negativa] el servicio rechaza un código mal formado con 400 antes de tocar la base', async () => {
    let tocada = false;
    const svc = new PromoAgreementsService({ run: () => { tocada = true; return Promise.resolve(null); } } as never, {} as never, {} as never, undefined as never);
    await expect(svc.consultarCodigoKepler('00917; drop')).rejects.toBeInstanceOf(BadRequestException);
    expect(tocada).toBe(false);
  });
});
