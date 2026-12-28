import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * `[ICR.8E.5]` Lo que el servidor contesta de QUIEN está en sesión no se guarda en el service worker: se llavea por
 * dirección, sin mirar a la persona. Al cambiar de cuenta se veían el nombre, el alcance y los permisos de la anterior,
 * hasta un día (La Piedad, 2026-12-08, y 8 Esquinas, 2026-12-27).
 */
type Grupo = { name: string; urls: string[]; cacheConfig: { strategy: string } };
const grupos = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', '..', 'ngsw-config.json'), 'utf8')).dataGroups as Grupo[];
/** Como lo lee ngsw: `**` cruza carpetas, `*` no, y `?` es literal. */
const casa = (patron: string, url: string): boolean =>
  new RegExp('^' + patron.split('**').map((p) => p.split('*').map((q) => q.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*') + '$').test(url);
const grupoDe = (url: string): Grupo | undefined => grupos.find((g) => g.urls.some((u) => casa(u, url)));

describe('[ICR.8E.5] lo de la persona en sesión no se guarda', () => {
  it.each(['access', 'context', 'scope', 'work', 'work?periodo=dia', 'work/zona?periodo=dia'])('/api/users/me/%s va siempre a la red', (ruta) => {
    expect(grupoDe(`/api/users/me/${ruta}`)?.name).toBeUndefined();
  });

  it('las listas de personas no se sirven de una copia mientras haya red', () => {
    for (const url of ['/api/users/zones', '/api/users/supervisors']) expect(grupoDe(url)?.cacheConfig.strategy).toBe('freshness');
  });

  it('⛔ control: el lector sí reconoce lo que está guardado', () => {
    expect(grupoDe('/api/stores/1')?.cacheConfig.strategy).toBe('performance');
    expect(casa('/api/users/**', '/api/users/me/access')).toBe(true);
  });
});
