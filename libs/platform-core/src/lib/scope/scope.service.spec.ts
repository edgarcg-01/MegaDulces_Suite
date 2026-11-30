/**
 * `[COT.20]` — Una regla de usuario CON ÁREA le gana al god-mode, sólo en esa área.
 *
 * Caso real (prod, 2026-10-30): los jefes de zona tienen `superadmin` como rol principal y
 * cotizaban en las 8 sucursales; deben cotizar sólo en las de su zona (área `televenta`).
 */
// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver [CG.38.1]).
import { ScopeService } from './scope.service';

type Fila = Record<string, any>;

/** Un knex falso: filtra por igualdad (`where`) y por lista (`whereIn`); el resto se encadena. */
function fakeKnex(tablas: Record<string, Fila[]>) {
  return (tabla: string) => {
    const filtros: Array<(f: Fila) => boolean> = [];
    const builder: any = {
      where: (o: Fila) => {
        filtros.push((f) => Object.entries(o).every(([k, v]) => f[k] === v));
        return builder;
      },
      whereIn: (col: string, vals: unknown[]) => {
        filtros.push((f) => vals.includes(f[col]));
        return builder;
      },
      whereRaw: (_sql: string, [rol]: string[]) => {
        filtros.push((f) => String(f.role_name).toLowerCase() === rol);
        return builder;
      },
      select: () => builder,
      first: async () => filas()[0],
      then: (ok: (v: Fila[]) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(filas()).then(ok, ko),
    };
    const filas = () => (tablas[tabla] ?? []).filter((f) => filtros.every((p) => p(f)));
    return builder;
  };
}

const T = 't';
const regla = (o: Fila) => ({ tenant_id: T, dimension: 'warehouse', mode_write: null, nota: null, ...o });

function servicio(tablas: Record<string, Fila[]>) {
  return new ScopeService(fakeKnex(tablas) as any, { get: () => null } as any);
}

describe('[COT.20] ScopeService.forUser — god-mode y reglas de usuario por área', () => {
  const jefeZona = {
    'identity.users': [{ tenant_id: T, id: 'ivette', role_name: 'superadmin', warehouse_code: '01' }],
    'identity.user_scopes': [
      regla({ user_id: 'ivette', area: '*', mode: 'listed', values: ['01', '02', '03', '04'] }),
      regla({ user_id: 'ivette', area: 'televenta', mode: 'listed', values: ['01', '02', '03', '04'] }),
    ],
  };

  it('un superadmin con regla en el área queda limitado a esas sucursales EN esa área', async () => {
    const s = await servicio(jefeZona).forUser(T, 'ivette', 'superadmin', 'televenta');
    expect(s.dims.warehouse).toMatchObject({ mode: 'listed', modeWrite: 'listed', valuesWrite: ['01', '02', '03', '04'], source: 'user' });
    expect(s.dims.zone.mode).toBe('all'); // las otras dimensiones siguen en god-mode
  });

  it('su regla `*` NO lo limita: en otras áreas sigue viendo todo', async () => {
    const s = await servicio(jefeZona).forUser(T, 'ivette', 'superadmin', 'compras');
    expect(s.dims.warehouse).toMatchObject({ mode: 'all', modeWrite: 'all', source: 'platform_admin' });
    const sinArea = await servicio(jefeZona).forUser(T, 'ivette', 'superadmin');
    expect(sinArea.dims.warehouse.source).toBe('platform_admin');
  });

  it('un superadmin sin regla en el área sigue en god-mode (superoot)', async () => {
    const s = await servicio({ 'identity.users': [{ tenant_id: T, id: 'root', role_name: 'superadmin' }] }).forUser(
      T, 'root', 'superadmin', 'televenta',
    );
    expect(s.dims.warehouse).toMatchObject({ mode: 'all', modeWrite: 'all', source: 'platform_admin' });
  });

  it('direccion: la regla de rol en televenta le da escritura aunque `*` diga none', async () => {
    const s = await servicio({
      'identity.users': [{ tenant_id: T, id: 'su', role_name: 'direccion' }],
      'identity.role_scopes': [
        regla({ role_name: 'direccion', area: '*', mode: 'all', mode_write: 'none', values: null }),
        regla({ role_name: 'direccion', area: 'televenta', mode: 'all', mode_write: 'all', values: null }),
      ],
    }).forUser(T, 'su', 'direccion', 'televenta');
    expect(s.dims.warehouse).toMatchObject({ mode: 'all', modeWrite: 'all', source: 'role' });
  });

  it('prueba negativa: sin la regla de televenta, direccion no escribe en ninguna (el bug)', async () => {
    const s = await servicio({
      'identity.users': [{ tenant_id: T, id: 'su', role_name: 'direccion' }],
      'identity.role_scopes': [regla({ role_name: 'direccion', area: '*', mode: 'all', mode_write: 'none', values: null })],
    }).forUser(T, 'su', 'direccion', 'televenta');
    expect(s.dims.warehouse.modeWrite).toBe('none');
  });
});

/**
 * `[UB.3b]` — **¿El alcance frena al encargado de tienda en Ubicaciones, o es que nadie entra?**
 *
 * La pregunta que contesta esta suite es de producto, no de código: el módulo de Ubicaciones
 * (fase UB) tiene el permiso `ALMACEN_UBICACIONES_GESTIONAR` repartido a 10 encargados de tienda
 * —uno por sucursal, los 10 con `warehouse_code`— y en 61 días **ninguno escribió ni una vez**,
 * con 7 de 9 almacenes sin catálogo. Dos explicaciones posibles y opuestas: el alcance los
 * rechaza (defecto de código) o no abren la pantalla (adopción).
 *
 * Las filas de abajo son LAS DE PROD, copiadas tal cual el 2026-11-30 (`identity.role_scopes`,
 * área `'*'`, dimensión `warehouse`):
 *   · `encargado_tienda`  → `mode = own`,    `mode_write = NULL` (hereda `own`)
 *   · `encargado_bodega`  → `mode = listed`, `values = ['00']`,  `mode_write = NULL`
 *   · `direccion`         → `mode = all`,    `mode_write = none`
 *
 * Corriéndolas contra el resolvedor de verdad: al encargado el alcance **SÍ lo deja escribir en
 * su sucursal**. El cero es de adopción. Lo que se mide acá es el eslabón que faltaba —que
 * `own` + `users.warehouse_code` produce `valuesWrite` y no una lista vacía—, porque si fuera
 * vacía el módulo tendría un defecto que explicaría los 7 almacenes en blanco.
 */
describe('[UB.3b] Ubicaciones: ¿el alcance de ESCRITURA deja pasar al encargado de tienda?', () => {
  const conRol = (rol: string, reglas: Fila[], ficha: Fila = {}) => ({
    'identity.users': [{ tenant_id: T, id: 'u', role_name: rol, ...ficha }],
    'identity.role_scopes': reglas,
  });

  it('encargado_tienda con sucursal en su ficha ESCRIBE en la suya y en ninguna otra', async () => {
    const svc = servicio(conRol('encargado_tienda', [regla({ role_name: 'encargado_tienda', area: '*', mode: 'own', values: null })], { warehouse_code: '04' }));
    const s = await svc.forUser(T, 'u', 'encargado_tienda', 'almacen');
    expect(s.dims.warehouse).toMatchObject({ modeWrite: 'own', valuesWrite: ['04'], resolvable: true });
    expect(svc.canWrite(s, 'warehouse', '04')).toBe(true);
    // Control negativo: la sucursal de al lado sigue cerrada (si diera `true`, el alcance no filtra nada).
    expect(svc.canWrite(s, 'warehouse', '01')).toBe(false);
  });

  it('el mismo rol SIN sucursal en la ficha no escribe en ninguna, y se declara NO resoluble', async () => {
    const svc = servicio(conRol('encargado_tienda', [regla({ role_name: 'encargado_tienda', area: '*', mode: 'own', values: null })]));
    const s = await svc.forUser(T, 'u', 'encargado_tienda', 'almacen');
    expect(s.dims.warehouse).toMatchObject({ modeWrite: 'own', valuesWrite: [], resolvable: false });
    expect(svc.canWrite(s, 'warehouse', '04')).toBe(false);
  });

  it('encargado_bodega escribe SÓLO en 00 (CEDIS), aunque su ficha diga otra cosa', async () => {
    const svc = servicio(conRol('encargado_bodega', [regla({ role_name: 'encargado_bodega', area: '*', mode: 'listed', values: ['00'] })], { warehouse_code: '01' }));
    const s = await svc.forUser(T, 'u', 'encargado_bodega', 'almacen');
    expect(svc.canWrite(s, 'warehouse', '00')).toBe(true);
    expect(svc.canWrite(s, 'warehouse', '01')).toBe(false);
  });

  it('direccion en Almacén: ve toda la red y no escribe en ninguna (los 6 de 6 en 4xx del 2026-10-29)', async () => {
    const svc = servicio(conRol('direccion', [regla({ role_name: 'direccion', area: '*', mode: 'all', mode_write: 'none', values: null })]));
    const s = await svc.forUser(T, 'u', 'direccion', 'almacen');
    expect(svc.canRead(s, 'warehouse', '01')).toBe(true);
    expect(svc.canWrite(s, 'warehouse', '01')).toBe(false);
  });
});
