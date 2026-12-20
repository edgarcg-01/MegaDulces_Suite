import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  APLICACION_ROUTE, ORDEN_COMPRA_TABS, ORDEN_ENTRADA_TABS, PEDIDO_TABS, VALE_ENTRADA_TABS,
} from './cadena-compra-tabs';
import { areaDeLaUrl, urlEnPestanas } from '../../shared/components/page-tabs/pestanas-de-area';
import { Permission } from '../../core/constants/permissions';
import { primeraPestanaVisible } from '../../shared/components/page-tabs/pestanas-de-area';

/**
 * `[NAV.7]` La cadena de compra en cinco apartados.
 *
 * Lo que se rompe sin que nada truene:
 *  1. Que al mover una pestaña de apartado cambie su llave: alguien gana o pierde una pantalla en silencio.
 *  2. Que el menú encienda dos apartados a la vez: las rutas de Vale y de Orden de entrada son prefijo una de otra.
 *  3. Que el menú deje de seguir el orden del documento en Kepler.
 */

/**
 * Testigo: las pestañas de «Seguimiento de compra» y «Control de entradas» tal como estaban en `main` antes de
 * NAV.7 (ruta → llave), copiadas de `seguimiento-compra-tabs.ts` y `entradas-control-tabs.ts`, que se retiraron.
 * No se derivan de las constantes nuevas: si se derivaran, la prueba aprobaría cualquier cambio de llave.
 */
const ANTES: Record<string, Permission> = {
  '/compras/oc-abiertas': Permission.COMPRAS_PEDIDO_VER,
  '/compras/kepler-escritura': Permission.COMPRAS_REQUISICIONES_VER,
  '/compras/requisiciones': Permission.COMPRAS_REQUISICIONES_VER,
  '/compras/entradas': Permission.COMPRAS_ENTRADAS_GESTIONAR,
  '/compras/entradas/control': Permission.COMPRAS_ENTRADAS_VER,
  '/compras/entradas/control/ordenes': Permission.COMPRAS_ENTRADAS_VER,
  '/compras/entradas/control/gemelas': Permission.COMPRAS_ENTRADAS_VER,
  '/compras/entradas/control/sin-oc': Permission.COMPRAS_ENTRADAS_VER,
  '/compras/entradas/control/ajustes': Permission.COMPRAS_ENTRADAS_VALIDAR,
  '/compras/reclamos': Permission.COMPRAS_HALLAZGOS_VER,
};

const CADENA = [PEDIDO_TABS, ORDEN_COMPRA_TABS, VALE_ENTRADA_TABS, ORDEN_ENTRADA_TABS];

describe('[NAV.7] la cadena de compra', () => {
  it('cada pestaña de los dos apartados viejos sigue en UNO solo de los nuevos, con la MISMA llave', () => {
    const nuevas = CADENA.flat();
    for (const [ruta, llave] of Object.entries(ANTES)) {
      const aqui = nuevas.filter((t) => t.route === ruta);
      expect(aqui.length).toBe(1);
      expect(aqui[0].permission).toBe(llave);
    }
  });

  it('lo único nuevo es «Armar pedido» y, desde [PQ.112.5], las dos del vale con la llave del aviso (DN2)', () => {
    const nuevas = CADENA.flat().filter((t) => !(t.route in ANTES));
    expect(nuevas.map((t) => [t.route, t.permission])).toEqual([
      ['/compras/pedido', Permission.COMPRAS_PEDIDO_VER],
      ['/compras/vale-entrada', Permission.COMPRAS_AVISO_ENTREGA],
      ['/compras/vale-entrada/confirmadas', Permission.COMPRAS_AVISO_ENTREGA],
    ]);
  });

  it('Aplicación no es pestaña de ningún apartado: es su propio renglón (RE.47)', () => {
    expect(CADENA.flat().map((t) => t.route)).not.toContain(APLICACION_ROUTE);
  });

  it('CONTROL — el choque existe: «Capturas duplicadas» cae en Vale Y en Orden de entrada si se mira por prefijo', () => {
    // Sin esto, la prueba de abajo podría pasar porque ya no hay choque que resolver.
    expect(urlEnPestanas('/compras/entradas/control/gemelas', VALE_ENTRADA_TABS)).toBe(true);
    expect(urlEnPestanas('/compras/entradas/control/gemelas', ORDEN_ENTRADA_TABS)).toBe(true);
    expect(urlEnPestanas('/compras/entradas/control/ordenes', VALE_ENTRADA_TABS)).toBe(true);
  });

  it('⛔ el menú enciende UN apartado: el de la ruta más larga que contiene la URL', () => {
    const casos: Array<[string, unknown]> = [
      ['/compras/pedido', PEDIDO_TABS],
      ['/compras/requisiciones/7f3a', PEDIDO_TABS],
      ['/compras/oc-abiertas?folio=1', ORDEN_COMPRA_TABS],
      ['/compras/entradas', VALE_ENTRADA_TABS],
      ['/compras/entradas/control/gemelas', VALE_ENTRADA_TABS],
      ['/compras/vale-entrada', VALE_ENTRADA_TABS],
      ['/compras/vale-entrada/confirmadas?sucursal=01', VALE_ENTRADA_TABS],
      ['/compras/entradas/control', ORDEN_ENTRADA_TABS],
      ['/compras/entradas/control/ordenes', ORDEN_ENTRADA_TABS],
      ['/compras/entradas/control/ajustes', ORDEN_ENTRADA_TABS],
      ['/compras/reclamos', ORDEN_ENTRADA_TABS],
      [APLICACION_ROUTE, null],
    ];
    for (const [url, esperado] of casos) expect([url, areaDeLaUrl(url, CADENA)]).toEqual([url, esperado]);
  });

  it('el menú de Compras sigue el orden del documento: pedido → OC → vale → orden de entrada → aplicación', () => {
    const lay = readFileSync(join(__dirname, '..', 'dashboard', 'layout', 'layout.component.ts'), 'utf8');
    const ini = lay.indexOf("title: 'Cadena de compra'");
    expect(ini, 'el layout no tiene el grupo «Cadena de compra»').toBeGreaterThan(0);
    const fin = lay.indexOf('title:', ini + 1);
    expect(fin, 'el recorte no halló el grupo siguiente').toBeGreaterThan(ini);
    const grupo = lay.slice(ini, fin);
    const orden = ['PEDIDO_LABEL', 'ORDEN_COMPRA_LABEL', 'VALE_ENTRADA_LABEL', 'ORDEN_ENTRADA_LABEL', 'APLICACION_LABEL']
      .map((s) => grupo.indexOf(`label: ${s}`));
    expect(orden.every((i) => i > 0)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
    // Vale y Orden de entrada, con `exact`: sin él, el enlace del menú se enciende en las pantallas del otro.
    for (const s of ['VALE_ENTRADA_TABS', 'ORDEN_ENTRADA_TABS']) {
      expect(new RegExp(`tabs: ${s}, exact: true`).test(grupo)).toBe(true);
    }
  });
});

/**
 * `[PQ.112.5]` N2.3 (Edgar, 2026-12-19): el menú «Vale de entrada» abre en «Por registrar» para quien tiene la llave
 * del aviso, desde la piloto del lunes 21. El menú lleva a la PRIMERA pestaña que la persona ve, así que lo que se
 * prueba es esa primera pestaña según las llaves de cada quien. Las llaves vienen del papel, no de la constante.
 */
describe('[PQ.112.5] N2.3 el menú «Vale de entrada» abre en «Por registrar»', () => {
  const con = (...llaves: Permission[]) => (p: Permission) => llaves.includes(p);

  it('con la llave del aviso y la de captura, abre en Por registrar', () => {
    const t = primeraPestanaVisible(VALE_ENTRADA_TABS, con(Permission.COMPRAS_AVISO_ENTREGA, Permission.COMPRAS_ENTRADAS_GESTIONAR, Permission.COMPRAS_ENTRADAS_VER));
    expect(t?.route).toBe('/compras/vale-entrada');
  });

  it('sin la llave del aviso, sigue abriendo en Captura de facturas', () => {
    const t = primeraPestanaVisible(VALE_ENTRADA_TABS, con(Permission.COMPRAS_ENTRADAS_GESTIONAR, Permission.COMPRAS_ENTRADAS_VER));
    expect(t?.route).toBe('/compras/entradas');
  });

  it('quien sólo observa sigue cayendo en Capturas duplicadas (RE.48)', () => {
    const t = primeraPestanaVisible(VALE_ENTRADA_TABS, con(Permission.COMPRAS_ENTRADAS_VER));
    expect(t?.route).toBe('/compras/entradas/control/gemelas');
  });
});
