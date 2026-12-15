import type { Env } from '@megadulces/platform-core';

import {
  KeplerNotaSinkAdapter, esReintentableNota, escrituraDeNotaEncendida, plantillaNotaDe, type EntregaNotaKepler,
} from './kepler-nota-sink.adapter';

/**
 * `[ECA.11]` R0 — Los candados del escritor de la nota del SAT (`X-D-55`), los que no piden base de datos. Lo que sí la
 * pide —escribir, compararlo contra lo que escribió Kepler y las negativas con candado— lo corre el ensayo en una copia
 * de la 00 (`database/scripts/eca11-ensayo-local.js`, 2026-12-13: 12 notas testigo, 0 diferencias) y el de `md` con
 * ROLLBACK (`ops/prod/ensayo-nota-kepler/`).
 */
const UUID = '1A2B3C4D-0000-4000-8000-00000000ABCD';
const CERRADO = 'postgres://nadie@127.0.0.1:1/x';
const entrega = (o: Partial<EntregaNotaKepler> = {}): EntregaNotaKepler => ({
  sucursal: '00', acreedor: 'CC022', timbrado: '2026-12-09', capturadoEn: { fecha: '2026-12-11', hora: '10:30' },
  concepto: 'D-004', aprobadoPor: 'prueba', facturaOriginal: null,
  nota: { uuid: UUID, rfcEmisor: 'AAA010101AAA', serie: 'NC', folio: '1', tipoRelacion: '01', vigente: true, moneda: 'MXN', total: 1080, iva: 0, ieps: 80 },
  facturas: [{ tipo: 20, subtipo: 1, folio: '0009469', aplicado: 1080 }], ...o,
});
const con = (env: Env) => {
  class Prueba extends KeplerNotaSinkAdapter { protected override get env(): Env { return env; } }
  return new Prueba();
};
const TODO: Env = { KEPLER_NOTA_ESCRITURA: 'encendida', KEPLER_PUSH_URL_00: CERRADO, KEPLER_NOTA_TEMPLATE_FOLIO_00: '0001566' };

describe('[ECA.11] R0 — los candados del escritor de la nota, apagado por default', () => {
  it('sólo «encendida» prende la escritura', () => {
    expect(escrituraDeNotaEncendida({})).toBe(false);
    expect(escrituraDeNotaEncendida({ KEPLER_NOTA_ESCRITURA: 'true' })).toBe(false);
    expect(escrituraDeNotaEncendida({ KEPLER_NOTA_ESCRITURA: ' encendida ' })).toBe(true);
  });

  it('la plantilla no tiene default: sin la variable no hay nota plantilla; la serie es 1 si no se dice', () => {
    const sin = plantillaNotaDe('00', {});
    expect(sin.ok).toBe(false);
    if (!sin.ok) expect(sin.motivo).toMatch(/KEPLER_NOTA_TEMPLATE_FOLIO_00/);
    expect(plantillaNotaDe('00', { KEPLER_NOTA_TEMPLATE_FOLIO_00: '0001566' })).toEqual({ ok: true, valor: { serie: '1', folio: '0001566' } });
    expect(plantillaNotaDe('00', { KEPLER_NOTA_TEMPLATE_FOLIO_00: '1566' }).ok).toBe(false);
    expect(plantillaNotaDe('00', { KEPLER_NOTA_TEMPLATE_FOLIO_00: '0001566', KEPLER_NOTA_TEMPLATE_SERIE_00: 'A' }).ok).toBe(false);
  });

  it('cada candado cerrado devuelve «apagado» sin tocar Kepler, y nombra cuál', async () => {
    const casos: [Env, RegExp][] = [
      [{ ...TODO, KEPLER_NOTA_ESCRITURA: 'apagada' }, /KEPLER_NOTA_ESCRITURA/],
      [{ ...TODO, KEPLER_PUSH_URL_00: undefined }, /00/],
      [{ ...TODO, KEPLER_NOTA_TEMPLATE_FOLIO_00: undefined }, /KEPLER_NOTA_TEMPLATE_FOLIO_00/],
    ];
    for (const [env, motivo] of casos) {
      const ad = con(env);
      const r = await ad.entregar(entrega());
      await ad.onModuleDestroy();
      expect(r.estado).toBe('apagado');
      if (r.estado === 'apagado') expect(r.motivo).toMatch(motivo);
    }
  });

  it('sin un UUID válido no hay idempotencia: se rechaza antes de conectar', async () => {
    const ad = con(TODO);
    const r = await ad.entregar(entrega({ nota: { ...entrega().nota, uuid: 'no-es-uuid' } }));
    await ad.onModuleDestroy();
    expect(r).toMatchObject({ estado: 'rechazado', reintentable: false });
  });

  it('con los candados abiertos llega a Kepler: si no responde, rechazado y reintentable (nunca «escrito»)', async () => {
    const ad = con(TODO);
    const r = await ad.entregar(entrega());
    await ad.onModuleDestroy();
    expect(r).toMatchObject({ estado: 'rechazado', reintentable: true });
  });

  it('los errores que se arreglan esperando se reintentan; los demás no', () => {
    expect(esReintentableNota({ code: '55P03' })).toBe(true);
    expect(esReintentableNota({ code: 'ECONNREFUSED' })).toBe(true);
    expect(esReintentableNota({ code: '23505' })).toBe(true);
    expect(esReintentableNota({ code: '42501' })).toBe(false);
    expect(esReintentableNota({ code: '22P02', message: 'invalid input' })).toBe(false);
  });
});
