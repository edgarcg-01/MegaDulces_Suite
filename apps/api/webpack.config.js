const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');

/**
 * Fuerza `jsc.loose = false` en el swc-loader que inyecta nx.
 *
 * **Por qué hace falta un plugin y no alcanza `.swcrc`:** `@nx/webpack` pasa las
 * opciones de swc **inline** al loader (ver
 * `@nx/webpack/dist/src/plugins/nx-webpack-plugin/lib/compiler-loaders.js`), con
 * `loose: true` hardcodeado. Cuando swc-loader recibe opciones inline **ignora
 * el `.swcrc` por completo**, así que editar ese archivo no cambia nada. Se
 * comprobó: tras poner `"loose": false` en `.swcrc`, el bundle salía idéntico.
 *
 * **Qué rompía el modo loose:** con `legacyDecorator` (que Nest necesita para
 * DI y class-validator), SWC envuelve toda clase decorada en una función y
 * —sólo en loose— llama al padre con `_Padre.apply(this, arguments)`. Eso
 * funciona entre dos funciones ES5, pero explota si el padre es una clase
 * ES2015 real. Justo el caso de:
 *
 *     export class UpdateUserDto extends PartialType(UserWriteDto) { ... }
 *
 * `PartialType` viene de `@nestjs/swagger`, o sea de `node_modules`, que el
 * loader excluye → llega como clase nativa → `TypeError: Class constructor
 * PartialTypeClass cannot be invoked without 'new'` y **todo
 * `PUT /api/users/:id` respondía 500** en prod. `CreateUserDto` se salvaba de
 * casualidad: hereda de `UserWriteDto`, que SWC también degrada.
 *
 * Sin loose, SWC emite el super call con `Reflect.construct` y ambos casos
 * andan. El costo es un bundle marginalmente más grande.
 *
 * Se hace en `beforeCompile` y no en `apply` para no depender del orden en que
 * nx agrega su regla.
 */
class SwcSinLoose {
  apply(compiler) {
    const ajustar = () => {
      const rules = compiler.options?.module?.rules ?? [];
      for (const rule of rules) {
        if (!rule || typeof rule !== 'object') continue;
        const loader = typeof rule.loader === 'string' ? rule.loader : '';
        if (!loader.includes('swc-loader')) continue;
        rule.options = rule.options ?? {};
        rule.options.jsc = { ...(rule.options.jsc ?? {}), loose: false };
      }
    };
    compiler.hooks.beforeCompile.tap('SwcSinLoose', ajustar);
    compiler.hooks.watchRun.tap('SwcSinLoose', ajustar);
  }
}

module.exports = {
  externals: [
    // Función para marcar como externos todos los sub-paths conflictivos
    function ({ request }, callback) {
      // @duckdb/node-api (Presupuestos rollup, ADR-075) es ESM-only + nativo: external de tipo `import`
      // → webpack lo deja como import() en runtime (el bundle CJS carga ESM así) y lo detecta
      // generatePackageJson (para que el deploy instale su binario). NO va como 'commonjs' (require de
      // un ESM revienta) ni oculto (no lo instalaría el deploy).
      if (request === '@duckdb/node-api' || request.startsWith('@duckdb/node-api/')) {
        return callback(null, 'import ' + request);
      }
      const externals = [
        '@nestjs/websockets',
        '@nestjs/microservices',
        '@fastify/static',
        'class-transformer',
        'class-validator',
        'file-type',
        'knex',
        'pg',
        'pg-native',
        'socket.io',
      ];

      // Si el request coincide con el paquete o es un sub-path (ej. class-transformer/storage)
      if (externals.some((pkg) => request === pkg || request.startsWith(pkg + '/'))) {
        return callback(null, 'commonjs ' + request);
      }

      callback();
    },
  ],
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      // SWC: compila ~10-20x más rápido que tsc. Nest necesita metadata de
      // decoradores (DI + class-validator) → configurada en apps/api/.swcrc
      // (legacyDecorator + decoratorMetadata). Sin ese .swcrc, la DI de Nest
      // revienta en runtime ("can't resolve dependencies").
      //
      // ⚠️ `loose` en ese .swcrc tiene que quedarse en **false**. NO es
      // cosmético: en modo loose SWC emite atajos que no cumplen la spec, y ya
      // rompieron producción dos veces.
      //
      //  1. **Herencia de una clase NATIVA.** Con `legacyDecorator`, SWC
      //     envuelve toda clase decorada en una función y —en loose— llama al
      //     padre con `_Padre.apply(this, arguments)`. Si el padre es una clase
      //     ES2015 de verdad (`UpdateUserDto extends PartialType(UserWriteDto)`,
      //     donde `PartialType` viene de @nestjs/swagger y NO pasa por SWC),
      //     eso tira `Class constructor PartialTypeClass cannot be invoked
      //     without 'new'` y **todo PUT /api/users/:id devolvía 500**. Sin
      //     loose, SWC usa `Reflect.construct` y funciona. `CreateUserDto` se
      //     salvaba de casualidad: su padre también lo degrada SWC, así que el
      //     `.apply` entre dos funciones ES5 no se queja.
      //  2. **`[...new Set()]`**, que en loose se compila asumiendo array-like
      //     y devuelve el Set sin iterar → el 22P02 de `destKinds`.
      //
      // El costo es un bundle marginalmente más grande. Lo que compra es que el
      // JS emitido se comporte como el TS que escribimos.
      compiler: 'swc',
      main: './src/main.ts',
      tsConfig: './tsconfig.app.json',
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: true, // Vital para que Render sepa qué instalar

      // ⛔⛔ `[OPS.MEM.3]` EL QUE SE QUEDA SIN MEMORIA ES EL TYPE-CHECKER, NO EL BUNDLER
      // (medido 2026-12-03). El build de la api murió en CI con:
      //
      //     Mark-Compact 2044.0 (2085.9) MB → FATAL ERROR: heap out of memory
      //     RpcExitError: Process 173 exited [SIGABRT]
      //
      // Ese techo de ~2,086 MB NO es el `--max-old-space-size=4096` que el Dockerfile
      // pide: es el 2048 que nx le fija al fork del type-checker, y que PISA
      // NODE_OPTIONS. La cadena, en node_modules:
      //
      //   apply-base-config.js:49   options.memoryLimit ??= 2048
      //   apply-base-config.js:270  ForkTsCheckerWebpackPlugin({ memoryLimit })
      //   rpc-worker.js:38          execArgv = [--max-old-space-size=<memoryLimit>]
      //
      // De ahí sale el nombre `RpcExitError`. ⭐ O sea que la api se venía compilando
      // al 98 % de un techo que nadie eligió: el primer commit que agregara tipos la
      // tiraba, y le tocó a OBS.0.3 (8 exports nuevos en el barril de platform-core).
      //
      // ⚠️ 3072 y no 4096 a propósito: lo medido en uso es 2,044 MB, así que esto da
      // 50 % de aire y deja el PEOR caso 1 GB más abajo. En `md` el build compite con
      // producción por la misma RAM y ya mató a `pg-prod` dos veces (ver [OPS.MEM.1]
      // en el Dockerfile): acá el número que importa es el techo, no lo holgado.
      memoryLimit: 3072,
    }),
    // DESPUÉS de NxAppWebpackPlugin: le quita el `loose: true` que nx hardcodea
    // en el swc-loader. Ver el comentario de la clase.
    new SwcSinLoose(),
  ],
};