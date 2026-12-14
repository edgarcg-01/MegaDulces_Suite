#!/usr/bin/env node
/**
 * `[OPS.CI.11]` — El caché remoto NO puede tumbar el build.
 *
 * ⛔ **La cifra:** el 2026-12-14, entre las 14:14 y las 14:52, `cloud.nx.app` devolvió **502** a
 * su propio endpoint de autorización. Nx no lo trata como «sigo sin caché»: imprime
 * `Nx Cloud: Workspace is unable to be authorized. Exiting run.` y **aborta la corrida entera**.
 * `Build & typecheck` es una de las dos compuertas que `sellar` exige (ADR-134 D5), así que
 * **cinco commits consecutivos quedaron sin sellar y producción se congeló** en `f31177aec`
 * mientras `main` seguía avanzando. Ningún `.ts` del repo tenía nada mal.
 *
 * ⭐ La lección: un servicio de CACHÉ es una optimización, y una optimización que puede detener
 * la entrega está mal cableada. El caché acelera o no acelera; nunca decide si el código compila.
 *
 * Qué hace: pregunta por el endpoint de autorización de Nx Cloud y, si el servicio no contesta
 * sano, escribe `NX_NO_CLOUD=true` en `$GITHUB_ENV` — que en Nx 23 gana sobre cualquier token
 * (`nx/dist/src/utils/nx-cloud-utils.js`: `process.env.NX_NO_CLOUD === 'true' || nxJson.neverConnectToCloud`).
 * El CI corre sin caché remoto, más lento, y **lo declara** (ADR-056): nunca degrada en silencio.
 *
 * ⛔ Por qué 401 y 403 también apagan la nube: desde afuera no se distingue «tu token venció» de
 * «mi base de usuarios está caída», y Nx muere igual en los dos casos. Apagar y DECIR el código
 * deja el problema a la vista sin congelar la entrega. Un 401 persistente se ve en la anotación.
 *
 * Uso:
 *   node scripts/nx-cloud-vivo.js                 # mide y escribe en $GITHUB_ENV
 *   node scripts/nx-cloud-vivo.js --self-test     # prueba negativa, sin red
 */

'use strict';
const fs = require('fs');

const URL_AUTH = 'https://cloud.nx.app/nx-cloud/myorganizations';

/**
 * ¿Se puede usar el caché remoto? Sano = el servicio contestó 2xx o 3xx.
 * Todo lo demás (no contestó, 4xx, 5xx) apaga la nube y se declara con su código.
 * @param {number|string|null} codigo código HTTP, o 0/null si no hubo respuesta
 * @returns {{ usarNube: boolean, motivo: string }}
 */
function decidir(codigo) {
  const c = Number(codigo);
  if (!Number.isFinite(c) || c === 0) {
    return { usarNube: false, motivo: 'no contestó (sin respuesta ni código)' };
  }
  if (c >= 200 && c < 400) return { usarNube: true, motivo: `el servicio responde (${c})` };
  if (c === 401 || c === 403) return { usarNube: false, motivo: `rechazó la credencial (${c})` };
  if (c >= 500) return { usarNube: false, motivo: `el servicio está caído (${c})` };
  return { usarNube: false, motivo: `respuesta inesperada (${c})` };
}

/** Pide el endpoint sin mandar ninguna credencial. Devuelve el código, o 0 si no contestó. */
async function medir(url = URL_AUTH, ms = 15000) {
  const corta = new AbortController();
  const t = setTimeout(() => corta.abort(), ms);
  try {
    const r = await fetch(url, { method: 'GET', signal: corta.signal, redirect: 'manual' });
    return r.status;
  } catch {
    return 0;
  } finally {
    clearTimeout(t);
  }
}

// ── prueba negativa: el instrumento tiene que poder decir que SÍ y que NO ──────────────
if (process.argv.includes('--self-test')) {
  const casos = [
    [200, true,  'ok'],
    [204, true,  'ok sin cuerpo'],
    [302, true,  'redirige, pero responde'],
    [399, true,  'el último sano'],
    [400, false, 'petición mala'],
    [401, false, 'credencial rechazada'],
    [403, false, 'prohibido'],
    [404, false, 'no existe'],
    [500, false, 'error del servidor'],
    [502, false, '⭐ EL CASO DEL 14-dic: el que congeló producción'],
    [503, false, 'no disponible'],
    [0,   false, 'no contestó'],
    [null, false, 'sin código'],
    ['',  false, 'código vacío'],
    ['abc', false, 'código que no es número'],
  ];
  let mal = 0;
  for (const [cod, esperado, que] of casos) {
    const { usarNube, motivo } = decidir(cod);
    const ok = usarNube === esperado;
    if (!ok) mal++;
    console.log(`  ${ok ? '✓' : '✗'} ${String(cod).padEnd(5)} → ${usarNube ? 'usa nube ' : 'SIN nube '} ${motivo.padEnd(38)} ${que}`);
  }
  // ⛔ El control del control: si `decidir` devolviera siempre lo mismo, los casos de arriba
  //    pasarían a medias y nadie lo vería. Exigimos que diga las DOS cosas.
  const dijoSi = casos.some(([c]) => decidir(c).usarNube);
  const dijoNo = casos.some(([c]) => !decidir(c).usarNube);
  if (!dijoSi || !dijoNo) { console.error('⛔ el instrumento no distingue: sólo sabe decir una cosa'); process.exit(1); }
  console.log(mal === 0 ? `\n✅ ${casos.length} de ${casos.length}, y distingue los dos lados` : `\n⛔ ${mal} casos mal`);
  process.exit(mal === 0 ? 0 : 1);
}

(async () => {
  const cod = await medir();
  const { usarNube, motivo } = decidir(cod);
  if (usarNube) {
    console.log(`caché remoto de Nx: ${motivo}`);
    process.exit(0);
  }
  if (process.env.GITHUB_ENV) fs.appendFileSync(process.env.GITHUB_ENV, 'NX_NO_CLOUD=true\n');
  const aviso = `El caché remoto ${motivo}. El CI corre SIN caché remoto —más lento— en vez de abortar la corrida. `
    + 'Si se repite, revisar el estado del servicio y el secret NX_CLOUD_ACCESS_TOKEN.';
  console.log(`::warning title=Nx Cloud no sirve el caché::${aviso}`);
  console.log(`caché remoto: CAÍDO — ${motivo}`);
  process.exit(0); // ⛔ nunca falla: este paso protege la corrida, no la juzga
})();
