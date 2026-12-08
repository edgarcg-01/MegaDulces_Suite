import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// ⚠️ `Permission` sale de `platform-core`, que es de donde lo toma el controlador; los otros tres van por SUBPATH.
import { Permission } from '@megadulces/platform-core';
import { MODULE_GROUPS, AREA_PRESETS, resolveAreaPreset } from '@megadulces/contracts/authz/role-presets';
import { PERMISSION_META } from '@megadulces/contracts/authz/permission-meta';
import { AUTHZ_TREE } from '@megadulces/contracts/authz/authz-tree';
import { ComprasTarjetaController } from './compras-tarjeta.controller';

/**
 * `[CB.112]` — **Confirmar una compra con tarjeta es una facultad aparte de ver o gestionar Bancos.** Confirmar el
 * reparto hace que la Suite escriba en Kepler la solicitud, el gasto y el pago. Es el mismo corte de `[CB-TR.5]`, con
 * llave propia: confirmar un traspaso no decide a qué departamento va la gasolina.
 *
 * ⭐ Se lee la **metadata real** de `@RequirePermissions`, no el texto: un comentario que mencione la clave no la pone
 * verde. Y se prueba lo que queda CERRADO: que la llave no viaje en el grupo `finanzas` (primario de `contabilidad`,
 * secundario de `credito_cobranza`), donde «Aplicar plantilla» la repartiría sin que nadie lo decidiera.
 */

const permisosDe = (metodo: keyof ComprasTarjetaController): Permission[] =>
  (Reflect.getMetadata('permissions', ComprasTarjetaController.prototype[metodo] as object) ?? []) as Permission[];
const preset = (rol: string) => {
  const p = AREA_PRESETS.find((a) => a.role === rol);
  if (!p) throw new Error(`no existe el preset de área ${rol}`);
  return resolveAreaPreset(p);
};

describe('[CB.112] el controlador: ver es leer, confirmar escribe', () => {
  it('⭐ `confirmar` exige FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR, y no GESTIONAR ni la de traspasos', () => {
    expect(permisosDe('confirmar')).toEqual([Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR]);
    expect(permisosDe('confirmar')).not.toContain(Permission.FINANCE_BANK_GESTIONAR);
    expect(permisosDe('confirmar')).not.toContain(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR);
  });

  it('`estado` pide sólo ver Bancos', () => {
    expect(permisosDe('estado')).toEqual([Permission.FINANCE_BANK_VER]);
  });

  it('⛔ el escritor NO tiene puerta HTTP (D6): sólo un GET y el POST de confirmar', () => {
    const fuente = readFileSync(join(__dirname, 'compras-tarjeta.controller.ts'), 'utf8');
    expect(fuente.match(/@(Get|Post|Put|Patch|Delete)\(/g)).toEqual(['@Get(', '@Post(']);
    expect(fuente).toContain("@Post('confirmar')");
    // Ni importa al escritor ni llama a la pasada (el texto puede NOMBRARLA; lo que no puede es tenerla).
    expect(fuente).not.toMatch(/EscritorService|\.pasada\(/);
  });
});

describe('[CB.112] la clave nueva está bien colocada', () => {
  it('⛔ NO entra al MODULE_GROUP `finanzas`: ahí se otorgaría de paquete con GESTIONAR', () => {
    const grupo = MODULE_GROUPS['finanzas'] ?? [];
    expect(grupo).toContain(Permission.FINANCE_BANK_GESTIONAR); // control: el grupo existe y es el correcto
    expect(grupo).not.toContain(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR);
  });

  it('vive en su propio grupo, y en ninguno más', () => {
    const grupos = Object.entries(MODULE_GROUPS)
      .filter(([, perms]) => perms.includes(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR))
      .map(([g]) => g);
    expect(grupos).toEqual(['compras_tarjeta_kepler']);
  });

  it('⭐ la plantilla de Tesorería y la de Finanzas la traen', () => {
    expect(preset('tesoreria')).toContain(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR);
    expect(preset('finanzas')).toContain(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR);
  });

  it('⛔ la de Contabilidad, la de Crédito y Cobranza y la de Prevención NO (siguen viendo Bancos)', () => {
    for (const rol of ['contabilidad', 'credito_cobranza', 'prevencion_auditoria']) {
      expect(preset(rol)).toContain(Permission.FINANCE_BANK_VER);
      expect(preset(rol)).not.toContain(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR);
    }
  });

  it('está documentada: sin meta, la pantalla de roles la muestra como una clave cruda', () => {
    const meta = PERMISSION_META[Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR];
    expect(meta?.label).toBeTruthy();
    expect(meta?.description).toBeTruthy();
    expect(meta?.category).toBe('Finanzas');
  });

  it('cuelga del módulo Bancos como facultad, no como entrada', () => {
    const modulos = AUTHZ_TREE.flatMap((app) => app.projects ?? []).flatMap((p) => p.modules ?? []);
    const bancos = modulos.find((m) => m.id === 'bancos');
    expect(bancos?.manage).toContain(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR);
    expect(bancos?.view).not.toContain(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR);
  });
});
