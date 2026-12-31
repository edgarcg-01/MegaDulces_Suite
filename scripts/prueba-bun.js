#!/usr/bin/env node
/**
 * `[BUN.1]` Corre las pruebas de un proyecto con `bun test`. Lo llama el target `test` de su project.json.
 *
 *     node scripts/prueba-bun.js libs/hr              toda la suite
 *     npx nx test hr -- src/lib/nomina                sólo lo que coincida
 *
 * Vive en un solo lugar porque dos opciones no se pueden olvidar en ningún proyecto:
 *   · `--no-env-file`: Bun carga solo el archivo de entorno, y en algunas máquinas apunta a producción.
 *   · `--parallel`: cada archivo corre aislado, como en Vitest. Sin eso comparten módulos y estado.
 *
 * Si una prueba falla con «Export named 'X' not found», `X` es un tipo importado sin `import type`: Bun compila
 * archivo por archivo y no puede saberlo. Se corrige el import, no la prueba.
 *
 * Las pruebas contra Postgres real siguen en Node con Vitest (`npx vitest run --root libs/…`), y son las que
 * frenan el sello: por eso el vitest.config.ts de cada proyecto se conserva.
 */
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..');
const [proyecto, ...filtros] = process.argv.slice(2);
if (!proyecto || !existsSync(path.join(raiz, proyecto, 'project.json'))) {
  console.error(`Falta el proyecto, o no existe: «${proyecto ?? ''}». Ejemplo: node scripts/prueba-bun.js libs/hr`);
  process.exit(1);
}
const bun = path.join(raiz, 'node_modules/bun/bin/bun.exe'); // npm le pone ese nombre también en Linux y Mac
if (!existsSync(bun)) {
  console.error('Bun no está instalado en node_modules. Corre «npm install» en la raíz del repo.');
  process.exit(1);
}

const procesos = Math.max(1, Math.min(3, os.availableParallelism() - 1));
const r = spawnSync(
  bun,
  ['--no-env-file', '--no-install', 'test', `--parallel=${procesos}`, ...(filtros.length ? filtros : ['./src'])],
  { cwd: path.join(raiz, proyecto), stdio: 'inherit' },
);
if (r.error) console.error(r.error.message);
process.exit(r.status ?? 1);
