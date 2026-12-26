import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { VerificadorHuellaQuery, VerificadorPreciosDeQuery, huellasDeTexto, type VerificadorSnapshot } from '@megadulces/contracts';
import { PreciosAlDiaService, REARMAR_MS, REVISAR_FUENTE_MS, hayQueRearmar, queHacer, subLista } from './precios-al-dia.service';
import { PreciosAlDiaController } from './precios-al-dia.controller';

/**
 * `[PDV.AUT.5]` Precios al día por ticket, del lado del servidor: cuándo se mira la fuente, cuándo se rearma la lista y
 * qué viaja. El SQL de la huella de la fuente no se ejecuta aquí (el doble de Knex contesta lo que se le diga); su costo
 * se midió en prod el 2026-12-21 (49 ms, sucursal 04).
 */
const snap = (precioPaleta: number): VerificadorSnapshot => ({
  v: 6, total: 2, sucursal: '04', generado: '2026-12-21T16:00:00.000Z', pr: ['DULCES SA', 'AGUAS SA'],
  productos: [
    { c: '00610', b: [], n: 'PALETA', u: [{ u: 'PZA', p: precioPaleta, s: 6.47, f: 1 }], t: [16, 0], pv: 0 },
    { c: '01234', b: [], n: 'AGUA', u: [{ u: 'PZA', p: 12, s: 10.34, f: 1 }], t: [16, 0], pv: 1 },
  ],
});

/** Un doble de Knex que contesta la huella de la fuente que le pongas, y cuenta las veces. */
function servicio(fuentes: string[], snaps: VerificadorSnapshot[]) {
  let f = 0, s = 0;
  const db = { raw: vi.fn(async () => ({ rows: [{ h: fuentes[Math.min(f++, fuentes.length - 1)] }] })) };
  const kp = { getPreciosTodos: vi.fn(async () => snaps[Math.min(s++, snaps.length - 1)]) };
  return { svc: new PreciosAlDiaService(db as never, kp as never), db, kp };
}

describe('[PDV.AUT.5] precios al día — servidor', () => {
  it('queHacer: dentro de 20 s se usa la lista sin consultar; después se revisa la fuente', () => {
    expect(queHacer(undefined, 0)).toBe('revisar');
    expect(queHacer({ revisadoAt: 1000 }, 1000 + REVISAR_FUENTE_MS - 1)).toBe('usar');
    expect(queHacer({ revisadoAt: 1000 }, 1000 + REVISAR_FUENTE_MS)).toBe('revisar');
  });

  it('hayQueRearmar: fuente distinta o pasados 15 min; misma fuente reciente, no', () => {
    expect(hayQueRearmar(undefined, 'a', 0)).toBe(true);
    expect(hayQueRearmar({ fuente: 'a', armadoAt: 0 }, 'a', REARMAR_MS - 1)).toBe(false);
    expect(hayQueRearmar({ fuente: 'a', armadoAt: 0 }, 'b', 1)).toBe(true);
    expect(hayQueRearmar({ fuente: 'a', armadoAt: 0 }, 'a', REARMAR_MS)).toBe(true);
  });

  it('subLista: los pedidos, con su proveedor reindexado a un diccionario propio; los que no existen, en faltan', () => {
    const s = snap(7.5);
    const r = subLista({ snapshot: s, porClave: new Map(s.productos.map((p) => [p.c, p])) }, ['01234', '99999']);
    expect(r.productos.map((p) => [p.c, p.pv])).toEqual([['01234', 0]]);
    expect(r.pr).toEqual(['AGUAS SA']);
    expect(r.faltan).toEqual(['99999']);
  });

  it('cien preguntas al mismo tiempo arman la lista UNA vez', async () => {
    const { svc, kp, db } = servicio(['f1'], [snap(7.5)]);
    await Promise.all(Array.from({ length: 100 }, () => svc.vigente('04', 1000)));
    expect(kp.getPreciosTodos).toHaveBeenCalledTimes(1);
    expect(db.raw).toHaveBeenCalledTimes(1);
  });

  it('misma fuente: no se rearma; la fuente cambia: se rearma y la huella cambia', async () => {
    const { svc, kp } = servicio(['f1', 'f1', 'f2'], [snap(7.5), snap(8)]);
    const a = await svc.vigente('04', 0);
    const b = await svc.vigente('04', REVISAR_FUENTE_MS);
    expect(kp.getPreciosTodos).toHaveBeenCalledTimes(1);
    expect(b.huella).toBe(a.huella);
    const c = await svc.vigente('04', 2 * REVISAR_FUENTE_MS);
    expect(kp.getPreciosTodos).toHaveBeenCalledTimes(2);
    expect(c.huella).not.toBe(a.huella);
  });

  it('huella: la caja al día recibe «igual» sin las huellas; la caja atrasada recibe las huellas y sólo cambió la paleta', async () => {
    const { svc } = servicio(['f1', 'f2'], [snap(7.5), snap(8)]);
    const vieja = (await svc.huella('04', undefined)).huella;
    const alDia = await svc.huella('04', vieja);
    expect(alDia).toMatchObject({ igual: true });
    expect(alDia.h).toBeUndefined();
    const vieja1 = huellasDeTexto((await svc.huella('04', 'x')).h ?? '');
    await svc.vigente('04', Date.now() + REVISAR_FUENTE_MS + 1); // la fuente cambió: paleta a $8
    const nueva = await svc.huella('04', vieja);
    expect(nueva.igual).toBe(false);
    const h = huellasDeTexto(nueva.h ?? '');
    expect([...h].filter(([c, x]) => vieja1.get(c) !== x).map(([c]) => c)).toEqual(['00610']);
  });

  it('⛔ los parámetros decorados NO llevan el esquema Zod en design:paramtypes (Swagger no arranca)', () => {
    for (const [metodo, esquema] of [['getPreciosHuella', VerificadorHuellaQuery], ['getPreciosDe', VerificadorPreciosDeQuery]] as const) {
      const tipos = Reflect.getMetadata('design:paramtypes', PreciosAlDiaController.prototype, metodo);
      expect(Array.isArray(tipos) && tipos.length > 0, `sin design:paramtypes en ${metodo} esta prueba no mide nada`).toBe(true);
      expect(tipos).not.toContain(esquema);
    }
  });
});
