import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * `[VTK.20]` **Cada patrón de caché del service worker apunta a una ruta que la API sí sirve.**
 *
 * Auditado el 2026-11-16: `ngsw-config.json` traía `/api/route-tickets`, `/api/route-tickets?**` y
 * `/api/commercial/pricing/**`. Ninguno corresponde a un controlador (los tickets viven en
 * `commercial/route-tickets` y los precios en `commercial/price-lists`), así que esas reglas no hacían
 * nada y daban a entender que esos datos se guardaban para usarse sin señal. Se quitaron, no se
 * alinearon: alinearlas habría guardado precios hasta un día sin decir de cuándo son (estrategia
 * `performance`), que es una decisión de negocio pendiente, no un arreglo.
 *
 * La prueba lee los controladores de Nest del repo (`@Controller` + `@Get/@Post…`) y exige que cada
 * patrón `/api/...` cubra al menos una ruta real.
 */

const RAIZ = resolve(__dirname, '../../../../..');

function controladores(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) controladores(p, out);
    else if (e.name.endsWith('.controller.ts')) out.push(p);
  }
  return out;
}

/** Todas las rutas completas (`base/metodo`) que declaran los controladores. */
function rutasDeLaApi(): string[] {
  const rutas: string[] = [];
  const archivos = [...controladores(join(RAIZ, 'libs')), ...controladores(join(RAIZ, 'apps/api/src'))];
  for (const f of archivos) {
    const texto = readFileSync(f, 'utf8');
    // Cada @Controller abre un tramo; los decoradores de método que siguen son suyos.
    const tramos = texto.split(/@Controller\(/).slice(1);
    for (const tramo of tramos) {
      const base = (/^\s*(?:['"`]([^'"`]*)['"`]|\{[^}]*path:\s*['"`]([^'"`]*)['"`])?/.exec(tramo) ?? [])
        .slice(1).find((x) => x !== undefined) ?? '';
      rutas.push(base);
      for (const m of tramo.matchAll(/@(?:Get|Post|Put|Patch|Delete|All)\(\s*(?:['"`]([^'"`]*)['"`])?/g)) {
        rutas.push([base, m[1] ?? ''].filter(Boolean).join('/'));
      }
    }
  }
  return rutas.map((r) => r.replace(/^\/+|\/+$/g, ''));
}

/** `/api/commercial/orders/**` → `commercial/orders` (lo que el patrón exige como prefijo). */
function prefijo(patron: string): string {
  return patron.replace(/^\/api\//, '').replace(/[?/]?\*\*$/, '').replace(/\?.*$/, '').replace(/\/+$/, '');
}

function cubre(patron: string, rutas: string[]): boolean {
  const p = prefijo(patron);
  return rutas.some((r) => r === p || r.startsWith(p + '/'));
}

const config = JSON.parse(readFileSync(join(RAIZ, 'apps/vendor/ngsw-config.json'), 'utf8')) as {
  dataGroups?: { name: string; urls: string[] }[];
};
const patrones = (config.dataGroups ?? []).flatMap((g) => g.urls).filter((u) => u.startsWith('/api/'));

describe('[VTK.20] ngsw-config.json de vendor: cada caché de la API apunta a una ruta real', () => {
  const rutas = rutasDeLaApi();

  it('el lector de controladores encuentra las rutas conocidas (control)', () => {
    expect(rutas).toContain('commercial/route-tickets/procesar');
    expect(rutas).toContain('commercial/vendor-routes/home');
    expect(rutas).toContain('commercial/price-lists/:id/prices');
    expect(patrones.length).toBeGreaterThan(0);
  });

  it.each(patrones)('%s cubre al menos una ruta de la API', (patron) => {
    expect(cubre(patron, rutas)).toBe(true);
  });

  it('⛔ [negativa] los patrones que se quitaron no cubren nada', () => {
    for (const muerto of ['/api/route-tickets', '/api/route-tickets?**', '/api/commercial/pricing/**']) {
      expect(cubre(muerto, rutas)).toBe(false);
    }
  });
});
