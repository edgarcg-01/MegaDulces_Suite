import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Env } from '@megadulces/platform-core';

import {
  ARCHIVO_DE_PERMISOS, cancelacionDeGastoEncendida, KeplerGastoCancelacionAdapter, permisosDeLaCancelacion,
  type EntregaCancelacionGasto,
} from './kepler-gasto-cancelacion.adapter';

/**
 * `[PGP.265]` R1 C2 — Los candados del adaptador que cancela en Kepler el gasto X-A-10 de la Suite, los que no piden
 * base de datos: apagado por default, nada llega a SQL sin validarse, sin Kepler se reintenta, y los permisos que usa.
 *
 * La cancelación de verdad (G.7 escribe, el adaptador cancela, R0 al centavo) es la prueba contra Postgres real del CI:
 * `database/tests/test-newdb-kepler-gasto-cancelacion.js`. El ensayo contra el Kepler vivo (sentencias reales y
 * ROLLBACK) corre desde `md`, empaquetado: `ops/prod/ensayo-cancelar-gasto/` (README, «R1»).
 */
const CERRADO = 'postgres://nadie@127.0.0.1:1/x';
const entrega = (extra: Partial<EntregaCancelacionGasto> = {}, vale: Partial<EntregaCancelacionGasto['vale']> = {}): EntregaCancelacionGasto => ({
  sucursal: '05',
  vale: { folio: '0000051', solicitud: '0000120', tablaPoliza: 'kdc22611', poliza: 4, marca: 'SUITE SG-0A0A0A0A', dueno: 'ana', ...vale },
  autoriza: 'beto', hoy: '2026-11-13', hora: '19:00', pagosEnLaSuite: [], sinIva: null, ...extra,
});
const con = (env: Env) => {
  class A extends KeplerGastoCancelacionAdapter { protected override get env(): Env { return env; } }
  return new A();
};

describe('[PGP.265] R1 C2 los candados de la cancelación del gasto — apagado por default', () => {
  it('sólo «encendida» prende la cancelación', () => {
    expect(cancelacionDeGastoEncendida({})).toBe(false);
    expect(cancelacionDeGastoEncendida({ KEPLER_GASTO_CANCELACION: 'true' })).toBe(false);
    expect(cancelacionDeGastoEncendida({ KEPLER_GASTO_COMPROBACION: 'encendida' })).toBe(false);
    expect(cancelacionDeGastoEncendida({ KEPLER_GASTO_CANCELACION: ' encendida ' })).toBe(true);
  });

  it('⛔ NEGATIVA — con el interruptor o el servidor cerrados NO abre conexión y dice cuál', async () => {
    const casos: Array<[Env, string, RegExp]> = [
      [{ KEPLER_PUSH_URL_05: CERRADO }, '05', /KEPLER_GASTO_CANCELACION/],
      [{ KEPLER_GASTO_CANCELACION: 'apagada', KEPLER_PUSH_URL_05: CERRADO }, '05', /KEPLER_GASTO_CANCELACION/],
      [{ KEPLER_GASTO_CANCELACION: 'encendida' }, '05', /KEPLER_PUSH_URL_05/],
      [{ KEPLER_GASTO_CANCELACION: 'encendida', KEPLER_PUSH_URL_05: CERRADO }, '08', /KEPLER_PUSH_URL_08/],
    ];
    for (const [env, suc, rx] of casos) {
      const r = await con(env).cancelar(entrega({ sucursal: suc }));
      expect(r.estado, suc).toBe('apagado');
      expect(r.estado === 'apagado' && r.motivo).toMatch(rx);
    }
  });

  it('⛔ NEGATIVA — lo que va a un nombre de tabla o a un candado se valida ANTES de conectarse (no reintentable)', async () => {
    const ad = con({ KEPLER_GASTO_CANCELACION: 'encendida', KEPLER_PUSH_URL_05: CERRADO });
    const casos: Array<[EntregaCancelacionGasto, RegExp]> = [
      [entrega({}, { folio: null }), /no guarda el folio de un gasto/],
      [entrega({}, { folio: '51' }), /no guarda el folio de un gasto/],
      [entrega({}, { solicitud: '120' }), /folio de su solicitud/],
      [entrega({}, { tablaPoliza: 'kdc22611; DROP TABLE md.kdm1' }), /póliza del gasto/],
      [entrega({}, { tablaPoliza: null }), /póliza del gasto/],
      [entrega({ hoy: '13/11/2026' }), /fecha o la hora/],
      [entrega({ hora: '7pm' }), /fecha o la hora/],
      [entrega({ autoriza: ' ' }), /quién autoriza/],
    ];
    for (const [e, rx] of casos) {
      // Contra un puerto cerrado: si se conectara, saldría reintentable.
      expect(await ad.cancelar(e)).toEqual({ estado: 'rechazado', motivo: expect.stringMatching(rx), reintentable: false });
    }
    await ad.onModuleDestroy();
  });

  it('sin Kepler (puerto cerrado): rechazado y reintentable — no se pierde, se reintenta', async () => {
    const ad = con({ KEPLER_GASTO_CANCELACION: 'encendida', KEPLER_PUSH_URL_05: CERRADO });
    const r = await ad.cancelar(entrega());
    await ad.onModuleDestroy();
    expect(r).toMatchObject({ estado: 'rechazado', reintentable: true });
  });
});

describe('[PGP.265] R1 C2 los permisos que usa la cancelación', () => {
  it('doce, uno por renglón, sobre la tabla de pólizas del vale', () => {
    const ps = permisosDeLaCancelacion('kdc22611');
    expect(ps).toHaveLength(12);
    expect(ps.map((p) => p.que)).toContain('UPDATE (c11, c17, c20) md.kdxe');
    expect(ps.map((p) => p.que)).toContain('UPDATE (c5, c6, c9, c19) md.kdc22611');
    // ⛔ Nada de insertar ni de tocar el contador: cancelar no crea documentos.
    expect(ps.some((p) => /INSERT|sqliov/.test(p.que))).toBe(false);
  });
  it('⛔ NEGATIVA — una tabla que no es de pólizas no llega a SQL', () => {
    for (const t of ['kdc2261', 'kdm1', "kdc22611'; --", 'KDC22611']) expect(() => permisosDeLaCancelacion(t), t).toThrow(/inválida/);
  });
  it('el archivo que los da existe, y da lo que la cancelación agrega', () => {
    const raiz = path.resolve(__dirname, '..', '..', '..', '..', '..', '..');
    const sql = fs.readFileSync(path.join(raiz, ARCHIVO_DE_PERMISOS), 'utf8');
    expect(sql).toMatch(/^GRANT UPDATE \(c11, c17\) ON md\.kdxe TO kepler_push;/m);
    expect(sql).toMatch(/GRANT SELECT, UPDATE \(c5, c6, c9, c19\) ON md\.%I TO kepler_push/);
  });
});
