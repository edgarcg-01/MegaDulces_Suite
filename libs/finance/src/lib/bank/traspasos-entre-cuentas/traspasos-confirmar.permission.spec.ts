import 'reflect-metadata';
// ⚠️ `Permission` sale de `platform-core`, que es de donde lo toma el controlador — y los otros tres van
// por SUBPATH, no por el barrel raíz: `@megadulces/contracts` no los re-exporta a propósito.
import { Permission } from '@megadulces/platform-core';
import { MODULE_GROUPS, AREA_PRESETS, resolveAreaPreset } from '@megadulces/contracts/authz/role-presets';
import { PERMISSION_META } from '@megadulces/contracts/authz/permission-meta';
import { AUTHZ_TREE } from '@megadulces/contracts/authz/authz-tree';
import { TraspasosKeplerController } from './traspasos-kepler.controller';

/**
 * `[CB-TR.5]` — **Mirar los libros ≠ escribir en el ERP.**
 *
 * `POST finance/bank/traspasos/confirmar` exigía `FINANCE_BANK_GESTIONAR`, la misma llave que subir un
 * estado de cuenta o reclasificar un movimiento. Y confirmar no es eso: hace que la Suite escriba un
 * `N-A-26` en Kepler, con su póliza en el mes del movimiento.
 *
 * ⭐ **Lo que lo volvió urgente, medido en prod el 2026-12-05** (sólo lectura, por las tres vías —rol base,
 * `identity.user_roles` y el override de `identity.user_permissions`—, con una clave inventada de control
 * que dio 0): `FINANCE_BANK_VER` y `FINANCE_BANK_GESTIONAR` los tenían **las mismas 37 filas** de
 * `identity.users` (35 sin borrar). `solo VER` = 0. O sea: **cualquiera que podía abrir Bancos podía
 * escribir un documento en el ERP**, y entre ellos `marketing` (5) y `gerente_compras` (5).
 *
 * ── Qué se prueba, y por qué así ───────────────────────────────────────────────────────────────────
 *
 * ⭐ Se lee la **metadata real** que escribe `@RequirePermissions` (`SetMetadata('permissions', …)`), no el
 *    texto del archivo: un smoke por texto se pone verde con un comentario que mencione la clave.
 *
 * ⛔ Y se prueba lo que queda CERRADO: que `confirmar` ya no acepte `GESTIONAR`, y —lo que de verdad
 *    costaba— que la llave **no viaje dentro del grupo `finanzas`**. Ese grupo es el primario de
 *    `contabilidad` y el secundario de `credito_cobranza`: con la llave adentro, apretar «Aplicar
 *    plantilla» en `/admin/roles` se la habría dado a las dos **sin que nadie lo decidiera**, deshaciendo
 *    en un clic lo que la migración `20261205094306` reparte a mano.
 */

const permisosDe = (metodo: keyof TraspasosKeplerController): Permission[] =>
  (Reflect.getMetadata('permissions', TraspasosKeplerController.prototype[metodo] as object) ?? []) as Permission[];

const preset = (rol: string) => {
  const p = AREA_PRESETS.find((a) => a.role === rol);
  if (!p) throw new Error(`no existe el preset de área ${rol}`);
  return resolveAreaPreset(p);
};

describe('[CB-TR.5] confirmar un traspaso es una facultad aparte de gestionar Bancos', () => {
  it('⭐ `confirmar` exige FINANCE_BANK_TRASPASO_CONFIRMAR', () => {
    expect(permisosDe('confirmar')).toEqual([Permission.FINANCE_BANK_TRASPASO_CONFIRMAR]);
  });

  it('⛔ `confirmar` NO acepta FINANCE_BANK_GESTIONAR: gestionar nuestros libros no escribe en Kepler', () => {
    expect(permisosDe('confirmar')).not.toContain(Permission.FINANCE_BANK_GESTIONAR);
  });

  it('ver SIGUE siendo FINANCE_BANK_VER — nadie pierde la pantalla, sólo el acto de escribir', () => {
    expect(permisosDe('estado')).toEqual([Permission.FINANCE_BANK_VER]);
    expect(permisosDe('soporte')).toEqual([Permission.FINANCE_BANK_VER]);
  });

  it('ver y confirmar son llaves DISTINTAS — si alguien las vuelve a igualar, esto se pone rojo', () => {
    expect(permisosDe('confirmar')).not.toEqual(permisosDe('estado'));
  });
});

describe('[CB-TR.5] la clave nueva está bien colocada', () => {
  it('⛔ NO entra al MODULE_GROUP `finanzas`: ahí se otorgaría de paquete con GESTIONAR', () => {
    const grupo = MODULE_GROUPS['finanzas'] ?? [];
    expect(grupo).toContain(Permission.FINANCE_BANK_GESTIONAR); // control: el grupo existe y es el correcto
    expect(grupo).not.toContain(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR);
  });

  it('vive en su propio grupo, y en ninguno más', () => {
    const grupos = Object.entries(MODULE_GROUPS)
      .filter(([, perms]) => perms.includes(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR))
      .map(([g]) => g);
    expect(grupos).toEqual(['traspasos_kepler']);
  });

  it('⭐ la plantilla de Tesorería y la de Finanzas SÍ la traen: son quienes hacen este trabajo', () => {
    expect(preset('tesoreria')).toContain(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR);
    expect(preset('finanzas')).toContain(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR);
  });

  it('⛔ la de Contabilidad y la de Crédito y Cobranza NO: llevan el grupo `finanzas` y la heredarían', () => {
    for (const rol of ['contabilidad', 'credito_cobranza']) {
      // control: las dos siguen viendo y gestionando Bancos — lo único que pierden es escribir en Kepler
      expect(preset(rol)).toContain(Permission.FINANCE_BANK_VER);
      expect(preset(rol)).toContain(Permission.FINANCE_BANK_GESTIONAR);
      expect(preset(rol)).not.toContain(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR);
    }
  });

  it('⛔ Prevención y Auditoría tampoco: audita lo que otros escriben', () => {
    expect(preset('prevencion_auditoria')).toContain(Permission.FINANCE_BANK_VER);
    expect(preset('prevencion_auditoria')).not.toContain(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR);
  });

  it('está documentada: sin meta, la pantalla de roles la muestra como una clave cruda', () => {
    const meta = PERMISSION_META[Permission.FINANCE_BANK_TRASPASO_CONFIRMAR];
    expect(meta?.label).toBeTruthy();
    expect(meta?.description).toBeTruthy();
    expect(meta?.category).toBe('Finanzas');
  });

  it('cuelga del módulo Bancos como facultad, no como entrada: no se firma lo que no se puede ver', () => {
    const modulos = AUTHZ_TREE.flatMap((app) => app.projects ?? []).flatMap((p) => p.modules ?? []);
    const bancos = modulos.find((m) => m.id === 'bancos');
    expect(bancos).toBeDefined();
    expect(bancos?.manage).toContain(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR);
    expect(bancos?.view).not.toContain(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR);
  });
});
