import 'reflect-metadata';
// `Permission` sale de `platform-core`, que es de donde lo toma el controlador; los demás van por SUBPATH: el barrel
// raíz de `@megadulces/contracts` no los re-exporta (lección de `budget-approve.permission.spec.ts`).
import { ANY_PERMISSIONS_KEY, Permission, PERMISSIONS_KEY, SIN_GOD_MODE_KEY } from '@megadulces/platform-core';
import { MODULE_GROUPS } from '@megadulces/contracts/authz/role-presets';
import { PERMISSION_META } from '@megadulces/contracts/authz/permission-meta';
import { AUTHZ_TREE } from '@megadulces/contracts/authz/authz-tree';
import { ProductPriceChangesController } from './product-price-changes.controller';

/**
 * `[CPK.1.3]` — **Proponer ≠ aprobar, en el costo y el precio** (D4, validada por Edgar el 2026-12-20).
 *
 * Se lee la metadata REAL que escriben los decoradores (lo que gobierna a `RolesGuard`), no el texto del archivo. Y se
 * prueba lo que tiene que quedar CERRADO: que aprobar no acepte la clave de proponer, que las escrituras no entren por
 * god-mode y que ninguna de las dos claves se reparta «de paquete» en un `MODULE_GROUP`.
 */

type Metodo = keyof ProductPriceChangesController;
const meta = (clave: string, m: Metodo): unknown =>
  Reflect.getMetadata(clave, ProductPriceChangesController.prototype[m] as object);
const todas = (m: Metodo): Permission[] => (meta(PERMISSIONS_KEY, m) ?? []) as Permission[];
const alguna = (m: Metodo): Permission[] => (meta(ANY_PERMISSIONS_KEY, m) ?? []) as Permission[];
const P = Permission.COMMERCIAL_PRICE_CHANGE_PROPONER;
const A = Permission.COMMERCIAL_PRICE_CHANGE_APROBAR;

describe('[CPK.1.3] cada acto con su clave', () => {
  it('⭐ proponer exige PROPONER, y sólo ésa', () => {
    expect(todas('proponer')).toEqual([P]);
    expect(alguna('proponer')).toEqual([]);
  });

  it('[CPK.1.4] subir la evidencia exige PROPONER: quien sólo aprueba no sube archivos', () => {
    expect(todas('subirEvidencia')).toEqual([P]);
    expect(alguna('subirEvidencia')).toEqual([]);
  });

  it('⭐ aprobar y rechazar exigen APROBAR; ⛔ no aceptan PROPONER', () => {
    for (const m of ['aprobar', 'rechazar'] as Metodo[]) {
      expect(todas(m)).toEqual([A]);
      expect(alguna(m)).toEqual([]);
      expect(todas(m)).not.toContain(P);
    }
  });

  it('leer, la vista previa y cancelar aceptan cualquiera de las dos', () => {
    for (const m of ['listar', 'estado', 'vistaPrevia', 'detalle', 'cancelar'] as Metodo[]) {
      expect(alguna(m).sort()).toEqual([A, P].sort());
      expect(todas(m)).toEqual([]);
    }
  });

  it('⛔ las escrituras no entran por god-mode (D4 nombra quién propone y quién aprueba); leer sí', () => {
    for (const m of ['proponer', 'subirEvidencia', 'aprobar', 'rechazar', 'cancelar'] as Metodo[]) expect(meta(SIN_GOD_MODE_KEY, m)).toBe(true);
    for (const m of ['listar', 'estado', 'vistaPrevia', 'detalle'] as Metodo[]) expect(meta(SIN_GOD_MODE_KEY, m)).toBeFalsy();
  });

  it('las dos claves son distintas: si alguien las iguala, esto se pone rojo', () => {
    expect(P).not.toBe(A);
    expect(todas('proponer')).not.toEqual(todas('aprobar'));
  });
});

describe('[CPK.1.3] las claves nuevas están bien colocadas', () => {
  it('⛔ ninguna entra a un MODULE_GROUP: repartirlas es una decisión por migración, no un paquete', () => {
    const enGrupo = Object.entries(MODULE_GROUPS).filter(([, ps]) => ps.includes(P) || ps.includes(A)).map(([g]) => g);
    expect(enGrupo).toEqual([]);
  });

  it('están documentadas para la pantalla de roles, en Compras', () => {
    for (const k of [P, A]) {
      expect(PERMISSION_META[k]?.label).toBeTruthy();
      expect(PERMISSION_META[k]?.description).toBeTruthy();
      expect(PERMISSION_META[k]?.category).toBe('Compras');
    }
  });

  // `[CPK.1.4]` La pantalla vive como pestaña del Catálogo de Compras: el nodo sigue sin ruta para no volverse puerta
  // de entrada (aterrizaje) de los cinco roles que reciben las claves.
  it('tienen casa en el árbol, en Compras, y sin ruta: la pantalla es una pestaña del Catálogo', () => {
    const compras = AUTHZ_TREE.flatMap((app) => app.projects).find((p) => p.id === 'compras');
    const modulo = compras?.modules.find((m) => m.id === 'compras-cambios-precio');
    expect(modulo?.manage).toEqual([P, A]);
    expect(modulo?.route).toBe('');
  });
});
