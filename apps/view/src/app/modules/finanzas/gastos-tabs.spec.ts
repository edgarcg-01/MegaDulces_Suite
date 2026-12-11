import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Permission } from '../../core/constants/permissions';
import { pestanaVisible, primeraPestanaVisible } from '../../shared/components/page-tabs/pestanas-de-area';
import { GASTOS_TABS } from './gastos-tabs';

/**
 * `[GX.80]` **Gastos: una entrada en el menú, cuatro pantallas en pestañas.**
 *
 * Lo que se cuida:
 *  · a qué pestaña lleva la entrada según quién eres (quien firma no cae en una pantalla vacía);
 *  · que con una sola pestaña no haya barra;
 *  · que mover las rutas al shell NO les quitó su guard;
 *  · que el menú ya no repite las cuatro como renglones sueltos.
 */
const con = (...ps: Permission[]) => (p: Permission) => ps.includes(p);
const visibles = (tiene: (p: Permission) => boolean) => GASTOS_TABS.filter((t) => pestanaVisible(t, tiene)).map((t) => t.label);

describe('[GX.80] las pestañas de Gastos', () => {
  it('son las pantallas del área, en este orden ([LE.6.19]: la hoja de zona se paga en Caja)', () => {
    expect(GASTOS_TABS.map((t) => t.route)).toEqual([
      '/finanzas/aprobacion-gastos', '/finanzas/mis-gastos', '/finanzas/gastos-tablero', '/finanzas/gastos',
      '/finanzas/expediente', '/finanzas/gastos-historial', '/finanzas/comisiones-logistica',
      // [PGP.253] Lo aplicado en Kepler que nadie pagó: al final, para no cambiar a dónde entra nadie.
      '/finanzas/gastos-por-pagar',
    ]);
  });

  /**
   * ⛔ `[GZ.5c]` El tablero existía desde `[GX.10]` y **no estaba en la barra**: la única
   * forma de entrar era escribir la URL (Edgar, 2026-12-03). Y tiene que ir DESPUÉS de
   * «Mis gastos», porque la entrada del menú lleva a la primera pestaña visible: ponerlo
   * antes cambiaría a dónde aterriza quien sólo consulta.
   */
  it('⛔ «Todos los gastos» está en la barra, y no cambia a dónde entra nadie', () => {
    const t = GASTOS_TABS.find((x) => x.route === '/finanzas/gastos-tablero');
    expect(t?.label).toBe('Todos los gastos');
    expect(t?.permission).toBe(Permission.FINANCE_EXPENSES_VER);
    const soloVer = con(Permission.FINANCE_EXPENSES_VER);
    expect(primeraPestanaVisible(GASTOS_TABS, soloVer)?.route).toBe('/finanzas/mis-gastos');
    // Quien sólo captura no lo ve: el tablero es de toda la empresa.
    expect(visibles(con(Permission.FINANCE_EXPENSES_CAPTURAR))).not.toContain('Todos los gastos');
  });

  it('quien firma entra a Aprobación y ve todas', () => {
    const firma = con(Permission.FINANCE_EXPENSES_COMPROBAR, Permission.FINANCE_EXPENSES_VER);
    expect(primeraPestanaVisible(GASTOS_TABS, firma)?.route).toBe('/finanzas/aprobacion-gastos');
    expect(visibles(firma)).toEqual(['Aprobación de gastos', 'Mis gastos', 'Todos los gastos', 'Pedir un gasto', 'Expediente', 'Historial', 'Comisiones de logística']);
  });

  /** `[LE.6.19]` La hoja de zona ya no es pestaña: se paga en Caja General › Reposición. */
  it('la hoja de zona no es una pestaña de Gastos', () => {
    expect(GASTOS_TABS.some((t) => t.route === '/finanzas/hoja-gastos')).toBe(false);
    expect(primeraPestanaVisible(GASTOS_TABS, con(Permission.FINANCE_HOJA_GASTOS_CERRAR))).toBeNull();
  });

  /** ⭐ Quien sólo captura entra a SUS gastos; `[PGP.122.10]` y a un toque, «Pedir un gasto». */
  it('⭐ quien sólo captura entra a Mis gastos y tiene «Pedir un gasto» al lado', () => {
    const captura = con(Permission.FINANCE_EXPENSES_CAPTURAR);
    expect(primeraPestanaVisible(GASTOS_TABS, captura)?.route).toBe('/finanzas/mis-gastos');
    expect(visibles(captura)).toEqual(['Mis gastos', 'Pedir un gasto']);
  });

  /** `[PGP.122.10]` La pestaña de pedir NO abre «Gastos» a quien no tiene ningún permiso de gastos. */
  it('⛔ «Pedir un gasto» sólo con algún permiso de gastos, y no cambia a dónde se entra', () => {
    expect(visibles(con(Permission.FINANCE_BANK_VER))).toEqual([]);
    expect(primeraPestanaVisible(GASTOS_TABS, con(Permission.FINANCE_EXPENSES_COMPROBAR))?.route).toBe('/finanzas/aprobacion-gastos');
  });

  it('con la llave del historial de todos (sin más), entra al Historial', () => {
    expect(primeraPestanaVisible(GASTOS_TABS, con(Permission.FINANCE_EXPENSES_HISTORIAL_TODOS))?.route).toBe('/finanzas/gastos-historial');
  });

  /** `[EMB.29]` Logística arma el vale de comisiones sin tener permisos de gastos. */
  it('quien gestiona embarques entra directo a Comisiones de logística', () => {
    const logistica = con(Permission.LOGISTICS_SHIPMENTS_GESTIONAR);
    expect(primeraPestanaVisible(GASTOS_TABS, logistica)?.route).toBe('/finanzas/comisiones-logistica');
    expect(visibles(logistica)).toEqual(['Comisiones de logística']);
  });

  /** ⛔ Sin ningún permiso de gastos, no hay a dónde llevarlo: la entrada no se pinta. */
  it('⛔ sin permisos de gastos no hay destino', () => {
    expect(primeraPestanaVisible(GASTOS_TABS, con(Permission.FINANCE_BANK_VER))).toBeNull();
  });
});

describe('[GX.80] las rutas viven en el shell, con su guard', () => {
  const rutas = readFileSync(join(__dirname, '..', '..', 'app.routes.ts'), 'utf8');
  const shell = rutas.match(/import\('\.\/modules\/finanzas\/gastos-area-shell\.component'\)[\s\S]*?\n {8}\],/);

  it('existe el shell y adentro están todas las pantallas', () => {
    expect(shell).not.toBeNull();
    // `[GZ.5c]` `gastos-tablero` entra a la lista: estaba FUERA del shell, así que se pintaba
    // sin barra de pestañas — un callejón sin salida al que sólo se llegaba por la URL.
    for (const p of ['aprobacion-gastos', 'gastos-historial', 'expediente', 'mis-gastos', 'gastos-tablero', 'gastos']) {
      expect(shell?.[0]).toContain("path: '" + p + "'");
    }
  });

  /** ⛔ Mover una ruta no puede abrirla: cada una conserva el permiso que tenía. */
  it('⛔ cada pantalla conserva su guard', () => {
    const s = shell?.[0] ?? '';
    expect(s).toMatch(/path: 'aprobacion-gastos',[\s\S]*?canActivate: \[permissionGuard\(Permission\.FINANCE_EXPENSES_COMPROBAR\)\]/);
    expect(s).toMatch(/path: 'expediente',[\s\S]*?canActivate: \[permissionGuard\(Permission\.FINANCE_EXPENSES_COMPROBAR\)\]/);
    expect(s).toMatch(/path: 'mis-gastos',[\s\S]*?canActivate: \[anyPermissionGuard\(Permission\.FINANCE_EXPENSES_VER, Permission\.FINANCE_EXPENSES_CAPTURAR\)\]/);
    expect(s).toMatch(/path: 'gastos-historial',[\s\S]*?canActivate: \[anyPermissionGuard\(Permission\.FINANCE_EXPENSES_VER, Permission\.FINANCE_EXPENSES_COMPROBAR, Permission\.FINANCE_EXPENSES_HISTORIAL_TODOS\)\]/);
    expect(s).toMatch(/path: 'comisiones-logistica',[\s\S]*?canActivate: \[anyPermissionGuard\(Permission\.FINANCE_EXPENSES_COMPROBAR, Permission\.LOGISTICS_SHIPMENTS_GESTIONAR\)\]/);
    // `[LE.6.19]` La ruta vieja de la hoja lleva a Caja General, donde ahora se paga.
    // `[PGP.122.10]` «Registrar o pedir» entró al shell y sigue SIN guard (GX.17: «para este tendrán acceso todos»).
    expect(s).toMatch(/path: 'gastos',\s*loadComponent: \(\) => import\('\.\/modules\/finanzas\/pages\/finanzas-gastos\.component'\)[\s\S]*?canActivate: \[\]/);
    expect(s).toMatch(/path: 'hoja-gastos',\s*redirectTo: '\/finanzas\/caja-general'/);
    expect(s).toMatch(/path: 'gastos-tablero',[\s\S]*?canActivate: \[permissionGuard\(Permission\.FINANCE_EXPENSES_VER\)\]/);
  });

  it('ninguna está fuera del shell (no hay rutas duplicadas)', () => {
    for (const p of ['aprobacion-gastos', 'gastos-historial', 'expediente', 'mis-gastos', 'gastos-tablero', 'gastos']) {
      expect(rutas.split("path: '" + p + "'").length - 1).toBe(1);
    }
  });

  /**
   * ⛔ `[GZ.5c]` Las rutas viejas del tablero apuntaban a `/finanzas/gastos`, que desde
   * `[GX.17]` es la pantalla de CAPTURA: un marcador de `solicitudes?etapa=…` aterrizaba en
   * otra pantalla y perdía sus parámetros en silencio. Van al tablero, que es lo que eran.
   */
  it('⛔ las rutas viejas del tablero llevan AL TABLERO, no a la captura', () => {
    // ⚠️ El destino se EXTRAE y se compara, no se busca con `toMatch`. La primera versión de
    // esta prueba usaba /path: 'X',[\s\S]*?createUrlTree\(\['…tablero'\]/ y **sobrevivió al
    // mutante**: con el destino cambiado a `/finanzas/gastos`, el comodín perezoso seguía
    // creciendo hasta machar el `gastos-tablero` de la ruta SIGUIENTE. Un regex que puede
    // cruzar el bloque que dice medir no mide ese bloque.
    const destino = (ruta: string): string | undefined =>
      rutas.match(new RegExp("path: '" + ruta + "',[^]{0,400}?createUrlTree\\(\\[([^\\]]*)\\]"))?.[1];
    expect(destino('solicitudes')).toBe("'/finanzas/gastos-tablero'");
    expect(destino('capturas-sin-folio')).toBe("'/finanzas/gastos-tablero'");
    // Y la bandeja llega puesta: sin esto el enlace aterriza en «Todas» y pierde su cola.
    expect(rutas).toContain("createUrlTree(['/finanzas/gastos-tablero'], { queryParams: { etapa: 'sin_folio' } })");
  });
});

describe('[GX.80] el menú lateral', () => {
  const layout = readFileSync(join(__dirname, '..', 'dashboard', 'layout', 'layout.component.ts'), 'utf8');

  it('tiene UNA entrada «Gastos» que lleva las pestañas', () => {
    // `[MOV]` agregó `movil: 1` a este renglón y la comparación letra por letra se puso roja
    // sin que el menú tuviera nada malo. Lo que GX.80 exige son las cuatro piezas —rótulo,
    // ícono, destino y pestañas—, no el orden ni que no haya ningún campo más.
    expect(layout).toMatch(
      /\{ label: 'Gastos', icon: 'pi pi-wallet', route: '\/finanzas\/mis-gastos', tabs: GASTOS_TABS\s*[,}]/,
    );
  });

  it('ya no repite las cuatro pantallas como renglones sueltos', () => {
    for (const t of GASTOS_TABS) expect(layout).not.toContain("label: '" + t.label + "'");
    // La única mención de cada ruta en el menú es la de la entrada «Gastos» (su destino por omisión).
    expect(layout.split("route: '/finanzas/mis-gastos'").length - 1).toBe(1);
    for (const r of ['/finanzas/aprobacion-gastos', '/finanzas/expediente', '/finanzas/gastos-historial']) {
      expect(layout).not.toContain("route: '" + r + "'");
    }
  });
});
