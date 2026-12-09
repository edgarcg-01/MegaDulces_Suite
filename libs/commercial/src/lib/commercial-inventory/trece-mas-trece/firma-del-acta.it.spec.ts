/**
 * ⭐⭐ `[ICR.13+13.F]` **La firma del acta 13+13, contra una base real** (D-FIRMA, Edgar 2026-12-08: «capitán y/o
 * Dirección», con la sesión, una sola firma).
 *
 * Regla 13 del proyecto: un endpoint que ESCRIBE no está probado hasta que una prueba lo ejerció contra una base
 * real. Aquí el folio sale del simulador de piso (servicios reales, una transacción por acción) y la firma se ejerce
 * con `Recuento13Service.firmarActa`, el mismo método que llama `POST /inventory-counts/:id/trece/acta/firmar`.
 *
 * Los folios:
 *  - K2 (respuesta conocida, el acta CUMPLE) dos veces: una la firma el capitán y otra Dirección (la clave).
 *  - K3 (el que se equivoca siempre, el acta NO cumple por la exactitud): el rojo de verdad, con datos, no un
 *    acta rota a mano (regla 12: el control negativo).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), en una base DESECHABLE que se borra al terminar.
 * ⚠️ No se ejercen los guards (`RolesGuard`, `NoContadorDelFolioGuard`): la clave llega como el booleano que el
 * controlador saca de `request.user.permissions`.
 */
import type { Knex } from 'knex';
import { TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import { generarAlmacen, type Almacen } from './piso';
import { CODIGOS_FIRMA_13, Recuento13Service } from './recuento13.service';
import { correrEscenario, TENANT, type Escenario, type ResultadoDelPiso } from './simulador-de-piso.arnes-it';

const URL = process.env.TP_IT_DB ?? '';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.13+13.F] NO MEDIDO: sin TP_IT_DB la firma del acta no se ejerce.');

// El mismo K2 del simulador (`simulador-de-piso.it.spec.ts`): ahí se fija que su acta cumple las cinco condiciones.
const A = 'P00001';
const B = 'P00002';
const C = 'P00003';
const D = 'P00004';
const E = 'P00005';
const G = 'P00006';
const F = 'F00001';
const ALMACEN_K2: Almacen = {
  anaqueles: [
    { id: 'A001', niveles: [{ nivel: '1', productos: { [A]: 10, [B]: 10, [D]: 10 } }, { nivel: '2', productos: {} }] },
    { id: 'A002', niveles: [{ nivel: '1', productos: { [C]: 12 } }, { nivel: '2', productos: { [G]: 5 } }, { nivel: '3', productos: { [E]: 8 } }] },
  ],
  kepler: { [A]: 10, [B]: 10, [C]: 20, [D]: 14, [E]: 8, [G]: 5, [F]: 7 },
};
/** Misma semilla (misma muestra), otro id: otro almacén, otras personas, otro folio. */
const k2 = (id: string): Escenario => ({
  id,
  semilla: 'k2-respuesta-conocida',
  almacen: ALMACEN_K2,
  contadores: 1,
  recontadores: 1,
  conducta: { fijo: { [`A001|1|${B}`]: 14, [`A001|1|${D}`]: 18, [`A002|2|${G}`]: null } },
});
// El mismo K3 del simulador: ahí se fija que su acta NO cumple (condición 3, la exactitud).
const K3: Escenario = {
  id: 'K3F',
  semilla: 'k3-el-que-se-equivoca',
  almacen: generarAlmacen('almacen-k3', { anaqueles: 4, niveles: 3, productos: 70, vacios: 0, enDos: 0, keplerDifiere: 0, fantasmas: 0, minimo: 10 }),
  contadores: 2,
  recontadores: 2,
  conducta: { errorPorContador: { c1: 1 } },
};

/** El servicio con la sesión de una persona del folio, igual que lo arma el simulador. */
function servicio(knex: Knex, userId: string): Recuento13Service {
  const ctx = { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId, username: 'sim13_firma' }) };
  const tk = new TenantKnexService(knex as never, ctx as never);
  const conteo = new InventoryCountService(tk as never, ctx as never, { emitFolioEvent: () => undefined } as never);
  return new Recuento13Service(tk as never, ctx as never, conteo);
}

/** El código con que el servicio rechaza (el que la pantalla lee), o «NO RECHAZÓ». */
async function codigo(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'NO RECHAZÓ';
  } catch (e) {
    const r = (e as { getResponse?: () => unknown }).getResponse?.() as { code?: string } | undefined;
    return r?.code ?? `SIN CÓDIGO: ${(e as Error).message}`;
  }
}

suite('[ICR.13+13.F] La firma del acta 13+13 (servicio real, base desechable)', () => {
  let base: BaseDesechable;
  const fijarCapitan = (r: ResultadoDelPiso, p: string) =>
    base.knex('commercial.inventory_counts').where({ id: r.contexto.folio }).update({ captain_user_id: r.contexto.usuario[p] });
  const leerFolio = (r: ResultadoDelPiso) => base.knex('commercial.inventory_counts').where({ id: r.contexto.folio }).first('status');
  const actas = (r: ResultadoDelPiso) => base.knex('commercial.inventory_count_coverage_acts').where({ count_id: r.contexto.folio }).select('signed_by', 'pass', 'gate');

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'firma');
  }, 180_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  describe('K2 · firma el capitán', () => {
    let r: ResultadoDelPiso;
    beforeAll(async () => {
      r = await correrEscenario(base.knex, k2('K2F-cap'));
      await fijarCapitan(r, 'cap');
    }, 180_000);

    it('punto de partida: el acta cumple, el folio se sigue contando y no hay firma', async () => {
      expect(r.acta.cumple).toBe(true);
      expect(['counting', 'review']).toContain((await leerFolio(r)).status);
      expect(await actas(r)).toEqual([]);
    });

    it('quien no es el capitán ni tiene la clave ve por qué no puede firmar, y el servidor lo rechaza', async () => {
      const s = servicio(base.knex, r.contexto.usuario['sup1']);
      const firma = (await s.estado(r.contexto.folio, false)).firma;
      expect(firma).toMatchObject({ firmada: false, puede_firmar: false, capitan: 'SIM cap' });
      expect(firma.motivo).toBe('El acta la firma el capitán (SIM cap) o Dirección.');
      expect(await codigo(s.firmarActa(r.contexto.folio, false))).toBe(CODIGOS_FIRMA_13.noPuede);
      expect(await actas(r)).toEqual([]);
    });

    it('el capitán puede firmar, firma, y el folio deja de contarse', async () => {
      const s = servicio(base.knex, r.contexto.usuario['cap']);
      expect((await s.estado(r.contexto.folio, false)).firma).toMatchObject({ puede_firmar: true, motivo: null });
      const firma = await s.firmarActa(r.contexto.folio, false);
      expect(firma).toMatchObject({ firmada: true, firmado_por: 'SIM cap', como: 'capitan', puede_firmar: false, motivo: null });
      expect(firma.firmado_en).toBeTruthy();
      expect((await leerFolio(r)).status).toBe('ready_to_reconcile');
      const filas = await actas(r);
      expect(filas).toHaveLength(1);
      expect(filas[0].signed_by).toBe(r.contexto.usuario['cap']);
      expect(filas[0].pass).toBe(1);
      expect(filas[0].gate).toMatchObject({ metodo: 'trece_mas_trece', como: 'capitan', acta: { cumple: true } });
    });

    it('una segunda firma se rechaza, también con la clave', async () => {
      expect(await codigo(servicio(base.knex, r.contexto.usuario['cap']).firmarActa(r.contexto.folio, false))).toBe(CODIGOS_FIRMA_13.yaFirmada);
      expect(await codigo(servicio(base.knex, r.contexto.usuario['edgar']).firmarActa(r.contexto.folio, true))).toBe(CODIGOS_FIRMA_13.yaFirmada);
      expect(await actas(r)).toHaveLength(1);
    });

    it('con el acta firmada ya no se recuenta: el servidor lo rechaza', async () => {
      const s = servicio(base.knex, r.contexto.usuario['r1']);
      expect(await codigo(s.hacer(r.contexto.folio, '00000000-0000-4000-8000-000000000000', { cantidad: 1 } as never))).toBe('FOLIO_NO_SE_CUENTA');
    });

    it('el estado sigue leyéndose y dice quién firmó', async () => {
      const e = await servicio(base.knex, r.contexto.usuario['sup1']).estado(r.contexto.folio, false);
      expect(e.firma).toMatchObject({ firmada: true, firmado_por: 'SIM cap', como: 'capitan' });
    });
  });

  describe('K2 · firma Dirección (la clave), sin ser el capitán', () => {
    let r: ResultadoDelPiso;
    beforeAll(async () => {
      r = await correrEscenario(base.knex, k2('K2F-dir'));
      await fijarCapitan(r, 'cap');
    }, 180_000);

    it('con la clave puede firmar y la firma dice «direccion»', async () => {
      expect(r.acta.cumple).toBe(true);
      const s = servicio(base.knex, r.contexto.usuario['edgar']);
      expect((await s.estado(r.contexto.folio, true)).firma).toMatchObject({ puede_firmar: true, motivo: null });
      const firma = await s.firmarActa(r.contexto.folio, true);
      expect(firma).toMatchObject({ firmada: true, firmado_por: 'SIM edgar', como: 'direccion' });
      expect((await leerFolio(r)).status).toBe('ready_to_reconcile');
      expect((await actas(r))[0].signed_by).toBe(r.contexto.usuario['edgar']);
    });
  });

  describe('K3 · el acta NO cumple (el rojo, con datos)', () => {
    let r: ResultadoDelPiso;
    beforeAll(async () => {
      r = await correrEscenario(base.knex, K3);
      await fijarCapitan(r, 'cap');
    }, 180_000);

    it('ni el capitán ni Dirección la firman, y el folio se sigue contando', async () => {
      expect(r.acta.cumple).toBe(false);
      const cap = servicio(base.knex, r.contexto.usuario['cap']);
      const firma = (await cap.estado(r.contexto.folio, false)).firma;
      expect(firma).toMatchObject({ firmada: false, puede_firmar: false, motivo: 'El acta todavía no cumple sus 5 condiciones.' });
      expect(await codigo(cap.firmarActa(r.contexto.folio, false))).toBe(CODIGOS_FIRMA_13.noCumple);
      expect(await codigo(servicio(base.knex, r.contexto.usuario['edgar']).firmarActa(r.contexto.folio, true))).toBe(CODIGOS_FIRMA_13.noCumple);
      expect(['counting', 'review']).toContain((await leerFolio(r)).status);
      expect(await actas(r)).toEqual([]);
    });

    // ⭐ `[ICR.13+13.F.S]` Firmar con salvedades (Edgar, 2026-12-08): sólo Dirección, con motivo, y el acta queda tal cual.
    const MOTIVO = 'Se cierra sin los recuentos pendientes; lo no recontado se queda como Kepler.';

    it('salvedades: Dirección ve que puede firmarlas; el capitán no', async () => {
      const dir = (await servicio(base.knex, r.contexto.usuario['edgar']).estado(r.contexto.folio, true)).firma;
      expect(dir).toMatchObject({ firmada: false, puede_firmar: false, puede_firmar_con_salvedades: true, con_salvedades: false, salvedades: null });
      const cap = (await servicio(base.knex, r.contexto.usuario['cap']).estado(r.contexto.folio, false)).firma;
      expect(cap).toMatchObject({ puede_firmar: false, puede_firmar_con_salvedades: false });
    });

    it('salvedades: el capitán sin la clave no las firma, aunque escriba el motivo (403)', async () => {
      expect(await codigo(servicio(base.knex, r.contexto.usuario['cap']).firmarActa(r.contexto.folio, false, MOTIVO))).toBe(CODIGOS_FIRMA_13.salvedadesSoloDireccion);
      expect(await actas(r)).toEqual([]);
    });

    it('salvedades: sin motivo suficiente no se firma (400), y los espacios no cuentan', async () => {
      const dir = servicio(base.knex, r.contexto.usuario['edgar']);
      expect(await codigo(dir.firmarActa(r.contexto.folio, true, 'corto'))).toBe(CODIGOS_FIRMA_13.salvedadesSinMotivo);
      expect(await codigo(dir.firmarActa(r.contexto.folio, true, '   corto      '))).toBe(CODIGOS_FIRMA_13.salvedadesSinMotivo);
      // Sólo espacios = no escribió nada: es la firma de siempre, que no cumple.
      expect(await codigo(dir.firmarActa(r.contexto.folio, true, '            '))).toBe(CODIGOS_FIRMA_13.noCumple);
      expect(['counting', 'review']).toContain((await leerFolio(r)).status);
      expect(await actas(r)).toEqual([]);
    });

    it('salvedades: Dirección firma; el acta guarda que NO cumple, el motivo y sus cinco condiciones, y el folio deja de contarse', async () => {
      const firma = await servicio(base.knex, r.contexto.usuario['edgar']).firmarActa(r.contexto.folio, true, `  ${MOTIVO}  `);
      expect(firma).toMatchObject({ firmada: true, firmado_por: 'SIM edgar', como: 'direccion', con_salvedades: true, salvedades: MOTIVO, puede_firmar_con_salvedades: false });
      expect((await leerFolio(r)).status).toBe('ready_to_reconcile');
      const filas = await base.knex('commercial.inventory_count_coverage_acts').where({ count_id: r.contexto.folio })
        .select('method', 'cumple', 'forced_reason', 'exactitud_medida', 'exactitud_meta', 'conditions', 'gate');
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ method: 'trece_mas_trece', cumple: false, forced_reason: MOTIVO });
      expect(filas[0].conditions).toHaveLength(5);
      expect((filas[0].conditions as { cumple: boolean }[]).some((c) => !c.cumple)).toBe(true); // lo que faltaba queda dicho
      expect(filas[0].gate).toMatchObject({ metodo: 'trece_mas_trece', como: 'direccion', con_salvedades: true, salvedades: MOTIVO, acta: { cumple: false } });
      // Ya firmada: ni con salvedades otra vez.
      expect(await codigo(servicio(base.knex, r.contexto.usuario['edgar']).firmarActa(r.contexto.folio, true, MOTIVO))).toBe(CODIGOS_FIRMA_13.yaFirmada);
    });

    it('la base niega un acta 13+13 que no cumple sin motivo (regla 12: el candado se rompe a propósito)', async () => {
      const otro = await correrEscenario(base.knex, k2('K2F-neg')); // el K2 es chico: aquí sólo importa tener un folio
      const fila = (cumple: boolean, forced: string | null) => ({
        tenant_id: TENANT, count_id: otro.contexto.folio, pass: 1, signed_by: otro.contexto.usuario['edgar'], read_at: base.knex.fn.now(),
        gate: JSON.stringify({}), method: 'trece_mas_trece', cumple, forced_reason: forced, exactitud_medida: true, exactitud_inferior: 0.97, exactitud_meta: 0.95,
        conditions: JSON.stringify([1, 2, 3, 4, 5].map((numero) => ({ numero, medida: true, cumple: numero !== 3 }))),
      });
      await expect(base.knex('commercial.inventory_count_coverage_acts').insert(fila(false, null))).rejects.toThrow(/ck_inv_acts_forzada/);
      await expect(base.knex('commercial.inventory_count_coverage_acts').insert(fila(false, 'corto'))).rejects.toThrow(/ck_inv_acts_forzada/);
      await expect(base.knex('commercial.inventory_count_coverage_acts').insert(fila(true, null))).rejects.toThrow(/ck_inv_acts_cumple/);
    }, 180_000);
  });

  describe('K2 · la firma que cumple también deja el acta en sus columnas', () => {
    let r: ResultadoDelPiso;
    beforeAll(async () => {
      r = await correrEscenario(base.knex, k2('K2F-col'));
      await fijarCapitan(r, 'cap');
    }, 180_000);

    it('cumple = true, sin motivo, cinco condiciones; y unas salvedades enviadas sobre un acta que cumple se ignoran', async () => {
      const firma = await servicio(base.knex, r.contexto.usuario['edgar']).firmarActa(r.contexto.folio, true, 'Esto no debe guardarse como salvedad.');
      expect(firma).toMatchObject({ firmada: true, como: 'direccion', con_salvedades: false, salvedades: null });
      const f = await base.knex('commercial.inventory_count_coverage_acts').where({ count_id: r.contexto.folio })
        .first('method', 'cumple', 'forced_reason', 'exactitud_medida', 'conditions');
      expect(f).toMatchObject({ method: 'trece_mas_trece', cumple: true, forced_reason: null, exactitud_medida: true });
      expect(f.conditions).toHaveLength(5);
    });
  });
});
