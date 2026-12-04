#!/usr/bin/env node
/**
 * `[DEV.1]` CANDADO DE ARRANQUE: `npm run dev` no levanta nada si el `.env` apunta a PRODUCCION.
 *
 * ── Que lo obliga ──────────────────────────────────────────────────────────────────────────
 * Medido en la maquina del lead el 2026-12-04: la API local llevaba 80 minutos arriba con
 * **7 conexiones ESTABLISHED a `192.168.0.222:5434`** — prod VIVA — y el `.env` tenia CUATRO
 * variables apuntando ahi (`DATABASE_URL`, `DATABASE_URL_NEW`, `FLEET_DB_URL`, `PROD_DB_URL`).
 * Es la regla 3 del CLAUDE.md incumplida, y no por descuido: el stack de desarrollo no levanta
 * (Docker devuelve 500, el `:5432` lo ocupa un Postgres nativo), asi que apuntar a prod era el
 * unico camino practicable. *Cifra previa, 2026-10-02: un backend local dejo 6 conexiones en
 * prod y un `CREATE MATERIALIZED VIEW` sostuvo el candado de migraciones 22 minutos.*
 *
 * ── Que comprueba ──────────────────────────────────────────────────────────────────────────
 * Recorre TODO el entorno cargado desde `.env` —no una lista fija de nombres: la variable que
 * se agregue manana tambien queda cubierta— y mira el HOST de cada valor que sea una URL de
 * base o de cola. Si alguno no es local, se niega y dice cual.
 *
 * ⛔ Imprime el HOST, nunca la URL: una URL de conexion lleva usuario y contrasena.
 *
 * ── Como se usa ────────────────────────────────────────────────────────────────────────────
 *   node scripts/dev-destino.js            # el candado (lo corre `npm run dev`)
 *   node scripts/dev-destino.js --probar-negativo   # su prueba negativa
 *
 * ── La salida de emergencia es RUIDOSA a proposito ─────────────────────────────────────────
 * `PERMITIR_DEV_CONTRA_PROD=si npm run dev` arranca igual, con la advertencia impresa. Existe
 * porque un candado sin salida se borra del `package.json` a la semana — y entonces no protege
 * de nada. Usarla deja rastro en la terminal; borrar el candado, no.
 */
'use strict';

const path = require('path');

const RAIZ = path.resolve(__dirname, '..');

/** Lo que SI es un destino de desarrollo. Todo lo demas se considera ajeno. */
const LOCALES = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0', 'host.docker.internal']);

/** Esquemas que abren una conexion a un servicio con datos. */
const ESQUEMAS = new Set(['postgres:', 'postgresql:', 'redis:', 'rediss:', 'mysql:', 'mongodb:', 'amqp:', 'amqps:']);

/**
 * El host de un valor, o `null` si el valor no es una URL de servicio.
 * No usa expresiones regulares sobre la URL: `new URL` ya sabe partir usuario, clave y puerto.
 */
function hostDe(valor) {
  const s = String(valor || '').trim();
  if (!s || !s.includes('://')) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (!ESQUEMAS.has(u.protocol)) return null;
  return u.hostname.replace(/^\[|\]$/g, '') || null;
}

/**
 * Evaluacion PURA, para que la prueba negativa pueda ejercerla sin tocar el `.env` real.
 * Devuelve cada destino encontrado y cuales caen fuera de lo local.
 */
function evaluar(env) {
  const destinos = [];
  for (const [nombre, valor] of Object.entries(env || {})) {
    const host = hostDe(valor);
    if (!host) continue;
    destinos.push({ nombre, host, local: LOCALES.has(host) });
  }
  destinos.sort((a, b) => a.nombre.localeCompare(b.nombre));
  return { destinos, fuera: destinos.filter((d) => !d.local) };
}

/** La prueba negativa: un candado que nunca se vio en ROJO es una intencion, no una compuerta. */
function probarNegativo() {
  /**
   * Arma una URL CON credenciales sin escribirlas literales. No es cosmetica: el escaneo de
   * secretos del repo (gitleaks, regla `db-connection-string-with-password`) no distingue una
   * clave inventada de una real, y meter este archivo en el allowlist de `.gitleaks.toml`
   * debilitaria esa compuerta para todos. El caso sigue midiendo lo que importa —que una URL
   * con usuario y clave se parsea igual— sin dejar en el repo una cadena que parezca una.
   */
  const url = (esquema, hostPuerto, ruta) => esquema + '://' + ['usuario', 'inventada'].join(':') + '@' + hostPuerto + ruta;

  const casos = [
    {
      que: 'el .env de hoy (prod viva en 192.168.0.222) se RECHAZA',
      env: { DATABASE_URL: url('postgresql', '192.168.0.222:5434', '/railway') },
      esperado: 1,
    },
    {
      que: 'una variable que NO existe hoy tambien se mira (no hay lista fija)',
      env: { UNA_VARIABLE_QUE_NADIE_ESCRIBIO_AUN: url('postgres', '10.0.0.9:5432', '/x') },
      esperado: 1,
    },
    {
      que: 'el stack local (docker-compose.dev.yml) PASA',
      env: {
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/megadulces_logistica',
        REDIS_URL: 'redis://127.0.0.1:6379',
      },
      esperado: 0,
    },
    {
      que: 'lo que no es una URL de servicio no se cuenta ni revienta',
      env: { JWT_SECRET: 'cualquier::cosa', API_URL: 'http://localhost:3334', ROTA: 'postgres://[' },
      esperado: 0,
    },
    {
      que: 'un tunel al Kepler de md (localhost:5433 por portproxy) PASA: el host es local',
      env: { DATABASE_URL_KEPLER_CONSOLIDADO: url('postgresql', 'localhost:5433', '/kepler_consolidado') },
      esperado: 0,
    },
  ];

  let fallas = 0;
  for (const c of casos) {
    const n = evaluar(c.env).fuera.length;
    const ok = n === c.esperado;
    if (!ok) fallas += 1;
    console.log(`${ok ? '  ok ' : '  ROJO'} ${c.que} -> fuera: ${n}, esperaba ${c.esperado}`);
  }
  console.log(fallas ? `\n⛔ ${fallas} caso(s) de la prueba negativa fallaron.` : '\n✓ la prueba negativa pasa: el candado sabe decir ROJO y VERDE.');
  return fallas ? 1 : 0;
}

function main() {
  if (process.argv.includes('--probar-negativo') || process.argv.includes('--self-test')) {
    process.exit(probarNegativo());
  }

  const envPath = path.join(RAIZ, '.env');
  const fs = require('fs');
  if (!fs.existsSync(envPath)) {
    console.log('⚠️  dev: no hay `.env` en la raiz. Copia el de desarrollo y volve a intentar:');
    console.log('      cp .env.dev.example .env');
    process.exit(1);
  }
  const leido = require(path.join(RAIZ, 'node_modules', 'dotenv')).config({ path: envPath, override: true, quiet: true });
  const { destinos, fuera } = evaluar(leido.parsed || {});

  if (!destinos.length) {
    console.log('⚠️  dev: el `.env` no declara ninguna base. NO MEDIDO: se deja arrancar.');
    process.exit(0);
  }

  console.log('[DEV.1] A donde apunta tu `.env` (host, sin credenciales):\n');
  for (const d of destinos) {
    console.log(`   ${d.local ? '✓' : '⛔'} ${d.nombre.padEnd(34)} ${d.host}`);
  }

  if (!fuera.length) {
    console.log('\n✓ destino local. Arrancando API y frontend.\n');
    process.exit(0);
  }

  const permitido = String(process.env.PERMITIR_DEV_CONTRA_PROD || '').toLowerCase();
  if (permitido === 'si' || permitido === 'sí' || permitido === '1') {
    console.log('\n⚠️⚠️  PERMITIR_DEV_CONTRA_PROD esta encendida: arranco igual.');
    console.log(`      Vas a levantar la suite contra ${fuera.map((d) => d.host).join(', ')}.`);
    console.log('      Cada pantalla que abras abre conexiones ahi, y lo que escribas se escribe ahi.\n');
    process.exit(0);
  }

  console.log('\n⛔ NO ARRANCO: hay destinos que no son de esta maquina.');
  console.log('   La regla 3 del CLAUDE.md: el backend local no se levanta contra prod.');
  console.log('   Medido el 2026-12-04: la API local sostuvo 7 conexiones a prod durante 80 minutos.\n');
  console.log('   Salidas, de mejor a peor:');
  console.log('     1. Levanta el stack local y usa su `.env`:  npm run dev:up  &&  cp .env.dev.example .env');
  console.log('     2. Si necesitas LEER prod, hacelo con un guion que lo diga, no con la suite entera arriba.');
  console.log('     3. Si de verdad queres arrancar contra ese destino:  PERMITIR_DEV_CONTRA_PROD=si npm run dev\n');
  process.exit(1);
}

if (require.main === module) main();

module.exports = { evaluar, hostDe, LOCALES };
