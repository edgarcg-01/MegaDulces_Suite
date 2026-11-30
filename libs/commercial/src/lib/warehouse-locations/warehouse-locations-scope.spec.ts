// Sin `import … from 'vitest'`: este proyecto usa `globals: true`, y ese import hace que el archivo
// NO CARGUE — con lo cual reporta 0 casos y se lee como verde. Lo cazó `check:spec-vivo` al empujar.
import { ForbiddenException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { ResolvedDimension } from '@megadulces/platform-core';
import { almacenDeUbicaciones, motivoSinEscritura } from './warehouse-locations-scope';

/**
 * `[UB.3b]` — **El 403 de ubicaciones tiene que decir QUÉ le falta a la persona.**
 *
 * ── El caso real que la prueba reproduce (prod, 2026-11-30) ─────────────────────────────────
 * `superuser` (rol `direccion`) tiene `ALMACEN_UBICACIONES_GESTIONAR` por override de persona
 * —`identity.user_permissions`, nota «jefe»— así que la pantalla le pinta los botones
 * (`puedeGestionar()` mira SÓLO el permiso fusionado). El alcance, que es otro eje, le dice lo
 * contrario: `identity.role_scopes` tiene para `direccion` la regla
 * `warehouse: mode = all, mode_write = none`. Resultado medido en `analytics.ui_usage`: el
 * 2026-10-29, **6 peticiones de escritura, 6 respuestas 4xx** (`POST /warehouse/locations` ×2,
 * `POST /bulk/preview` ×1, `GET /batches` ×3 — los tres que piden alcance de escritura), contra
 * **30 lecturas con 0 errores** el mismo día. Nadie volvió a intentarlo.
 *
 * El mensaje de entonces era «No puedes cambiar ubicaciones en <almacén>.»: verdadero, y sin
 * una sola pista de qué pedir ni a quién. Los tres motivos de abajo son los tres estados que
 * `ResolvedDimension` ya distingue y que ese texto aplanaba en uno.
 *
 * ⚠️ Prueba NEGATIVA incluida: con alcance suficiente NO se lanza nada (si no, un mensaje
 * bonito podría estar tapando un 403 que no debería existir).
 */

const dim = (p: Partial<ResolvedDimension>): ResolvedDimension => ({
  mode: 'all',
  values: [],
  modeWrite: 'none',
  valuesWrite: [],
  source: 'role',
  resolvable: true,
  ...p,
});

describe('[UB.3b] motivoSinEscritura', () => {
  it('rol que no escribe en ninguna sucursal (el caso `direccion` de prod): lo dice y dice qué pedir', () => {
    const m = motivoSinEscritura(dim({ mode: 'all', modeWrite: 'none' }), 'Padre Hidalgo');
    expect(m).toContain('Padre Hidalgo');
    expect(m).toMatch(/ninguna sucursal/i);
    expect(m).toMatch(/alcance de escritura/i);
  });

  it('`own` sin sucursal en la ficha: nombra el dato que falta, no lo confunde con un "no"', () => {
    const m = motivoSinEscritura(dim({ mode: 'own', modeWrite: 'own', valuesWrite: [], resolvable: false }), 'CEDIS');
    expect(m).toMatch(/no tiene sucursal asignada/i);
    // ⛔ No puede leerse como "tu rol no puede": son cosas distintas y se arreglan distinto.
    expect(m).not.toMatch(/ninguna sucursal/i);
  });

  it('puede escribir, pero en OTRA sucursal: nombra cuáles', () => {
    const una = motivoSinEscritura(dim({ mode: 'own', modeWrite: 'own', valuesWrite: ['05'] }), 'Padre Hidalgo');
    expect(una).toMatch(/la sucursal 05/);
    const dos = motivoSinEscritura(dim({ mode: 'listed', modeWrite: 'listed', valuesWrite: ['07', '08'] }), 'Padre Hidalgo');
    expect(dos).toMatch(/las sucursales 07, 08/);
  });

  it('sin dimensión resuelta no INVENTA un motivo: lo declara desconocido (ADR-056)', () => {
    const m = motivoSinEscritura(undefined, 'Yurécuaro');
    expect(m).toMatch(/no se pudo leer tu alcance/i);
  });

  it('los tres motivos son textos DISTINTOS (el mensaje viejo los daba iguales)', () => {
    const textos = new Set([
      motivoSinEscritura(dim({ modeWrite: 'none' }), 'X'),
      motivoSinEscritura(dim({ modeWrite: 'own', valuesWrite: [] }), 'X'),
      motivoSinEscritura(dim({ modeWrite: 'own', valuesWrite: ['05'] }), 'X'),
    ]);
    expect(textos.size).toBe(3);
  });
});

/** Un `Knex` de mentira: sólo lo que `almacenDeUbicaciones` le pide. */
function trxFalso(fila: Record<string, unknown> | undefined): Knex {
  const qb = {
    where: () => qb,
    whereNull: () => qb,
    first: async () => fila,
  };
  const fn = (() => qb) as unknown as Knex;
  (fn as unknown as { raw: (s: string) => string }).raw = (s: string) => s;
  return fn;
}

describe('[UB.3b] almacenDeUbicaciones propaga el motivo', () => {
  const wh = { id: 'w1', code: '01', name: 'Padre Hidalgo', kepler_code: '01', clave: '01' };
  const resuelto = { dims: { warehouse: dim({ mode: 'all', modeWrite: 'none' }) } };

  it('el 403 del rol sin escritura trae el motivo, no un "no puedes" pelado', async () => {
    const scope = { canWrite: () => false } as never;
    await expect(
      almacenDeUbicaciones(trxFalso(wh), scope, { visibles: null, resuelto } as never, 'w1', true),
    ).rejects.toThrow(/ninguna sucursal/i);
    await expect(
      almacenDeUbicaciones(trxFalso(wh), scope, { visibles: null, resuelto } as never, 'w1', true),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('control negativo: con alcance de escritura NO lanza y devuelve el almacén', async () => {
    const scope = { canWrite: () => true } as never;
    const r = await almacenDeUbicaciones(trxFalso(wh), scope, { visibles: null, resuelto } as never, 'w1', true);
    expect(r.code).toBe('01');
  });
});
