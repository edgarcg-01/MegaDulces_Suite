import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { PROVEEDORES_LABEL, PROVEEDORES_TABS } from './proveedores-tabs';
import {
  ORDEN_COMPRA_LABEL, ORDEN_COMPRA_TABS, ORDEN_ENTRADA_LABEL, ORDEN_ENTRADA_TABS, PEDIDO_LABEL, PEDIDO_TABS,
  VALE_ENTRADA_LABEL, VALE_ENTRADA_TABS,
} from './cadena-compra-tabs';
import { ALERTAS_ABASTO_LABEL, ALERTAS_ABASTO_TABS } from './alertas-abasto-tabs';
import { PAGO_PROVEEDOR_LABEL, PAGO_PROVEEDOR_TABS } from './pago-proveedor-tabs';
import { COSTOS_COMPRA_LABEL, COSTOS_COMPRA_TABS } from './costos-compra-tabs';
import { PARAMETROS_COMPRA_LABEL, PARAMETROS_COMPRA_TABS } from './parametros-compra-tabs';
import { CATALOGO_TABS } from './catalogo-tabs';
import { primeraPestanaVisible } from '../../shared/components/page-tabs/pestanas-de-area';
import { Permission } from '../../core/constants/permissions';
import type { PageTab } from '../../shared/components/page-tabs/page-tabs.component';

/**
 * `[PQ.3.23]` El apartado «Proveedores» de Compras (DC32, anexo C §9).
 *
 * Tres cosas que se rompen sin que nada truene:
 *  1. `[AUD-A5]` Que otra pestaña del menú de Compras se siga llamando «Proveedores»: la de Parámetros de compra
 *     se llamaba así, y dos lugares del mismo menú con un nombre llevan a la persona al equivocado.
 *  2. `[PF.12.1]` Que una pestaña abra un marcador vacío («Contenido por desarrollar»): sólo es pestaña lo que existe.
 *  3. Que alguna de las tres llaves del calendario (DC7) se quede sin la entrada del menú.
 */
const TODAS_LAS_PESTANAS: Array<[string, readonly PageTab[]]> = [
  [PEDIDO_LABEL, PEDIDO_TABS],
  [ORDEN_COMPRA_LABEL, ORDEN_COMPRA_TABS],
  [VALE_ENTRADA_LABEL, VALE_ENTRADA_TABS],
  [ORDEN_ENTRADA_LABEL, ORDEN_ENTRADA_TABS],
  [ALERTAS_ABASTO_LABEL, ALERTAS_ABASTO_TABS],
  [PAGO_PROVEEDOR_LABEL, PAGO_PROVEEDOR_TABS],
  [COSTOS_COMPRA_LABEL, COSTOS_COMPRA_TABS],
  [PARAMETROS_COMPRA_LABEL, PARAMETROS_COMPRA_TABS],
  ['Catálogo', CATALOGO_TABS],
  [PROVEEDORES_LABEL, PROVEEDORES_TABS],
];

/**
 * Las rutas de Compras que hoy son marcadores vacíos, leídas de `app.routes.ts` (no de una lista a mano): las que
 * abren `compras-catalogo-apartado.component.ts` con `data: { catalogoApartado }`. Se parte el archivo en un tramo
 * por `path:` para que la marca de una ruta no se le cuelgue a la anterior.
 */
const RUTAS = readFileSync(join(__dirname, '..', '..', 'app.routes.ts'), 'utf8');
const MARCADORES = RUTAS.split(/(?=path: ')/)
  .filter((tramo) => /catalogoApartado: '/.test(tramo))
  .map((tramo) => '/compras/' + (/path: '([^']+)'/.exec(tramo) as RegExpExecArray)[1]);

describe('[PQ.3.23] el apartado Proveedores de Compras', () => {
  it('⛔ NEGATIVA — ninguna pestaña del menú de Compras se llama «Proveedores» (es el nombre del apartado)', () => {
    // Con la pestaña de Parámetros de compra otra vez como «Proveedores», esta línea se cae.
    for (const [, tabs] of TODAS_LAS_PESTANAS) {
      expect(tabs.map((t) => t.label)).not.toContain(PROVEEDORES_LABEL);
    }
  });

  it('⛔ NEGATIVA — ninguna pestaña del apartado abre un marcador vacío (sólo es pestaña lo que existe)', () => {
    for (const t of PROVEEDORES_TABS) expect(MARCADORES).not.toContain(t.route);
  });

  it('CONTROL — la lectura de marcadores encuentra los cuatro de hoy, para que la negativa no mida el vacío', () => {
    // Incluye el de «Listas de precios de proveedores»: el apartado que se muda aquí cuando tenga pantalla (PQ.155).
    expect([...MARCADORES].sort()).toEqual([
      '/compras/catalogo/incidencias', '/compras/catalogo/listas-precios', '/compras/catalogo/resumen', '/compras/catalogo/solicitudes',
    ]);
  });

  it('el Calendario es la primera pestaña y la ve quien tenga CUALQUIERA de las tres llaves (DC7)', () => {
    expect(PROVEEDORES_TABS[0].route).toBe('/compras/calendario');
    const llaves = [Permission.COMPRAS_CALENDARIO_VER, Permission.COMPRAS_CALENDARIO_GESTIONAR, Permission.COMPRAS_CALENDARIO_CICLO];
    for (const llave of llaves) {
      expect(primeraPestanaVisible(PROVEEDORES_TABS, (p) => p === llave)?.route).toBe('/compras/calendario');
    }
    // Sin ninguna de las tres, la entrada no se pinta.
    expect(primeraPestanaVisible(PROVEEDORES_TABS, (p) => p === Permission.COMPRAS_PEDIDO_VER)).toBeNull();
  });

  it('[PQ.3.8] Citas es la segunda pestaña y quien sólo tiene sus llaves (Mercadotecnia, Tesorería, Dirección) entra por ahí', () => {
    // `[PQ.3.10]` Acuerdos y `[PQ.3.9]` Revisión entran DESPUÉS de Citas, con sus mismas llaves: quien sólo tiene ésas
    // sigue entrando por Citas. El orden es el de DC32: Calendario · Citas · Revisión · Acuerdos.
    expect(PROVEEDORES_TABS.map((t) => t.route)).toEqual(['/compras/calendario', '/compras/citas', '/compras/revision', '/compras/acuerdos']);
    for (const llave of [Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR]) {
      expect(primeraPestanaVisible(PROVEEDORES_TABS, (p) => p === llave)?.route).toBe('/compras/citas');
    }
    // Con las del Calendario y las de Citas, el apartado abre en el Calendario (el orden de la lista manda).
    expect(primeraPestanaVisible(PROVEEDORES_TABS, (p) => p === Permission.COMPRAS_CITAS_AGENDAR || p === Permission.COMPRAS_CALENDARIO_VER)?.route)
      .toBe('/compras/calendario');
    // Las llaves existen (una mal escrita haría pasar la prueba contra undefined).
    expect(Permission.COMPRAS_CITAS_VER).toBe('COMPRAS_CITAS_VER');
    expect(Permission.COMPRAS_CITAS_AGENDAR).toBe('COMPRAS_CITAS_AGENDAR');
  });

  it('[PQ.3.8] la ruta de Citas existe y su guardia pide las MISMAS llaves que la pestaña (sin rebote)', () => {
    const tramo = RUTAS.split(/(?=path: ')/).find((t) => t.startsWith("path: 'citas'"));
    expect(tramo, 'no hay ruta «citas» en app.routes.ts').toBeTruthy();
    expect(tramo).toContain('compras-citas.component');
    const guardia = /anyPermissionGuard\(([^)]*)\)/.exec(tramo as string)?.[1] ?? '';
    const llaves = guardia.split(',').map((x) => x.trim().replace('Permission.', '')).filter(Boolean).sort();
    expect(llaves).toEqual([...(PROVEEDORES_TABS[1].anyOf ?? [])].map(String).sort());
  });

  it('[PQ.3.10] Acuerdos: con las MISMAS llaves que Citas (DC44, sin llaves nuevas) y su ruta pide las mismas (sin rebote)', () => {
    const tab = PROVEEDORES_TABS.find((x) => x.route === '/compras/acuerdos');
    expect(tab?.label).toBe('Acuerdos');
    expect([...(tab?.anyOf ?? [])].map(String).sort()).toEqual([...(PROVEEDORES_TABS[1].anyOf ?? [])].map(String).sort());
    // Hay otra ruta «acuerdos» (Mercadotecnia, /comercial/acuerdos): se toma la que carga la pantalla de Compras.
    const tramo = RUTAS.split(/(?=path: ')/).find((x) => x.startsWith("path: 'acuerdos'") && x.includes('compras-acuerdos.component'));
    expect(tramo, 'no hay ruta «acuerdos» en app.routes.ts').toBeTruthy();
    expect(tramo).toContain('compras-acuerdos.component');
    const guardia = /anyPermissionGuard\(([^)]*)\)/.exec(tramo as string)?.[1] ?? '';
    const llaves = guardia.split(',').map((x) => x.trim().replace('Permission.', '')).filter(Boolean).sort();
    expect(llaves).toEqual([...(tab?.anyOf ?? [])].map(String).sort());
  });

  it('[PQ.3.9] Revisión: con las MISMAS llaves que Citas (sin llaves nuevas) y su ruta pide las mismas (sin rebote)', () => {
    const tab = PROVEEDORES_TABS.find((x) => x.route === '/compras/revision');
    expect(tab?.label).toBe('Revisión');
    expect([...(tab?.anyOf ?? [])].map(String).sort()).toEqual([...(PROVEEDORES_TABS[1].anyOf ?? [])].map(String).sort());
    const tramo = RUTAS.split(/(?=path: ')/).find((x) => x.startsWith("path: 'revision'") && x.includes('compras-revision.component'));
    expect(tramo, 'no hay ruta «revision» en app.routes.ts').toBeTruthy();
    const guardia = /anyPermissionGuard\(([^)]*)\)/.exec(tramo as string)?.[1] ?? '';
    const llaves = guardia.split(',').map((x) => x.trim().replace('Permission.', '')).filter(Boolean).sort();
    expect(llaves).toEqual([...(tab?.anyOf ?? [])].map(String).sort());
  });

  it('el Calendario vive en UN solo apartado y la pestaña de Parámetros conserva su ruta', () => {
    const todas = TODAS_LAS_PESTANAS.flatMap(([, tabs]) => tabs.map((t) => t.route));
    expect(todas.filter((r) => r === '/compras/calendario')).toHaveLength(1);
    expect(PARAMETROS_COMPRA_TABS.find((t) => t.route === '/compras/proveedores')?.label).toBe('Por proveedor');
  });
});
