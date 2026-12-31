#!/usr/bin/env node
'use strict';
/**
 * `[MCP.97]` Una clave que Kepler REUSA se vuelve a encender, y el vendedor la ve. Contra una base real,
 * en una transacción que se revierte, por el camino real (`applyRawUpsert` → `normalizeProductsFromOds`).
 *
 * El defecto: la migración `20260826180000` apagó los 517 productos borrados; el paso 0 los desborraba
 * sin encenderlos y el paso 2 le ponía el nombre nuevo a una clave reusada sin tocar `activo`. El producto
 * se vendía en caja y la app del vendedor no lo ofrecía, porque `soloLoQueElVendedorOfrece` excluye los
 * inactivos —y eso está bien; el error era que siguieran inactivos—.
 *
 * ⛔ La señal NO es cómo se llamaba ANTES. Medido en prod el 2026-12-31 (sólo lectura): de los 21
 * productos apagados que el hop-2 renombró en 90 días, sólo 2 venían de «****» o «DESCONTINUADO»; los
 * otros 19 venían de un nombre vivo y normal. Pedir el nombre viejo muerto enciende 2 de 21; pedir el
 * nombre NUEVO no-marcador enciende 20 y deja fuera exactamente al que debe (el 99340, al que Kepler
 * renombra A «INHABILITADO»). Los marcadores también están medidos, no supuestos: `DESCONTINUADO` 157
 * claves, `INHABILITADO` 42, asteriscos o vacío 32, `NO USAR` 3, `CANCELADO` 1.
 *
 *   A. ⭐ Clave reusada desde un nombre VIVO (el caso del SKU 08038): se enciende.
 *   B. Clave muerta («****», «* DESCONTINUADO») que vuelve con nombre y precio: se enciende.
 *   C. ⛔ Kepler la renombra A un marcador (INHABILITADO, NO USAR, CANCELADO): NO se enciende.
 *   D. Mismo nombre, precio de promo, o sigue «****» en Kepler: NO se enciende.
 *   E. Borrada e inactiva que Kepler trae viva: revive Y encendida (paso 0).
 *   F. ⭐ NUNCA APAGA: a una encendida que Kepler renombra a INHABILITADO no se le toca `activo`.
 *   G. NEGATIVA: con `normalize: false` no se enciende ninguna.
 *
 * Sin base: NO MEDIDO, nunca ✔.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
const URL = process.env.DATABASE_URL_NEW;
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-clave-revivida', { url: URL });
const { Client } = require('pg');
const { dentroDeLaPrueba } = require('./_lib/transaccion-de-prueba');
const { applyRawUpsert } = require('../../services/feeds-ingest/apply-handlers');

const M = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m, extra ? `— ${extra}` : ''); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };
const salir = () => { console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`); process.exit(fail ? 1 : (pass ? 0 : 2)); };

const TXT = ['sucursal', 'c1', 'c2', 'c3', 'c7', 'c11'];
const KDII = { table: 'kdii', pk: ['c1'], columns: TXT.map((name) => ({ name, type: 'text' })).concat(['c84', 'c90'].map((name) => ({ name, type: 'numeric' }))) };
const art = (sucursal, c1, c2, x = {}) => ({ sucursal, c1, c2, c3: 'L697', c7: null, c11: 'PZA', c84: x.c84 ?? null, c90: x.c90 ?? 10 });

(async () => {
  console.log('\n[MCP.97] una clave que Kepler reusa se vuelve a encender\n');
  if (!URL) { noMedido('falta DATABASE_URL_NEW'); return salir(); }
  const c = new Client({ connectionString: URL });
  try { await c.connect(); } catch (e) { noMedido(`sin base (${String(e.message).slice(0, 80)})`); return salir(); }
  const db = dentroDeLaPrueba(c);
  const q = async (sql, p) => (await c.query(sql, p)).rows;
  const callado = async (fn) => { const l = console.log; const e = console.error; console.log = () => {}; console.error = () => {}; try { return await fn(); } finally { console.log = l; console.error = e; } };
  // una sola fila viva por SKU: nombre y si está encendida
  const vivo = async (sku) => (await q(`SELECT nombre, activo FROM catalog.products
                                         WHERE tenant_id=$1 AND sku=$2 AND deleted_at IS NULL`, [M, sku]))[0] || null;

  await c.query('BEGIN');
  try {
    // ── Escenario (lo que ya exista en la base se usa tal cual) ──────────────────────────────
    for (const s of ['kepler_ods', 'catalog', 'analytics']) await c.query(`CREATE SCHEMA IF NOT EXISTS ${s}`);
    await c.query(`CREATE TABLE IF NOT EXISTS kepler_ods.kdii (sucursal text NOT NULL, c1 text NOT NULL, c2 text, c3 text, c7 text, c11 text,
                     c84 numeric, c90 numeric, PRIMARY KEY (sucursal, c1))`);
    await c.query('ALTER TABLE kepler_ods.kdii ADD COLUMN IF NOT EXISTS c95 text');
    await c.query(`CREATE TABLE IF NOT EXISTS catalog.brands (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL,
                     nombre varchar NOT NULL, code varchar, deleted_at timestamptz)`);
    await c.query(`CREATE TABLE IF NOT EXISTS catalog.products (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL,
                     brand_id uuid NOT NULL, sku varchar, nombre varchar NOT NULL, barcode varchar, source varchar,
                     is_promo boolean NOT NULL DEFAULT false, factor_sale integer, created_at timestamptz DEFAULT now(),
                     updated_at timestamptz DEFAULT now(), deleted_at timestamptz, UNIQUE (tenant_id, brand_id, nombre))`);
    // En prod `activo` es una columna PLANA (no generada), según la migración 20260826180000.
    await c.query('ALTER TABLE catalog.products ADD COLUMN IF NOT EXISTS activo boolean NOT NULL DEFAULT true');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [M]);
    await c.query(`INSERT INTO catalog.brands (tenant_id, nombre, code) SELECT $1, 'SIN LÍNEA', 'SIN-LINEA'
                    WHERE NOT EXISTS (SELECT 1 FROM catalog.brands WHERE tenant_id=$1 AND code='SIN-LINEA')`, [M]);
    const [{ id: B }] = await q(`INSERT INTO catalog.brands (tenant_id, nombre, code) VALUES ($1, 'Marca MCP.97', 'L697') RETURNING id`, [M]);
    const prod = (sku, nombre, x = {}) => c.query(`INSERT INTO catalog.products (tenant_id, brand_id, sku, nombre, activo, deleted_at)
                                                   VALUES ($1,$2,$3,$4,$5,$6)`,
      [M, B, sku, nombre, x.activo ?? false, x.borrado ? new Date() : null]);

    await prod('T697-A', 'NUCITA GOLO CHIPS 480GR/ 24');     // A · apagada con nombre VIVO (caso 08038)
    await prod('T697-B1', '****');                           // B · apagada, clave muerta
    await prod('T697-B2', '* DESCONTINUADO');                // B · apagada, clave muerta
    await prod('T697-C1', 'SERVILLETAS REYMA / 500');        // C · se renombra A INHABILITADO (caso 99340)
    await prod('T697-C2', 'ALGO VIEJO MCP97');               // C · se renombra A NO USAR
    await prod('T697-C3', 'OTRO VIEJO MCP97');               // C · se renombra A CANCELADO
    await prod('T697-D1', 'IGUAL MCP97');                    // D · Kepler le manda el MISMO nombre
    await prod('T697-D2', 'PROMO VIEJA MCP97');              // D · precio de promo
    await prod('T697-D3', 'ASTERISCOS MCP97');               // D · sigue «****» en Kepler
    await prod('T697-E', 'E BORRADA MCP97', { borrado: true }); // E · borrada Y apagada
    await prod('T697-F', 'F ENCENDIDA MCP97', { activo: true }); // F · encendida, Kepler la mata
    await prod('T697-G', 'G NEGATIVA MCP97');                // G · negativa

    // ── A. ⭐ clave reusada desde un nombre VIVO — lo que la regla del nombre viejo NO atrapaba ──
    await callado(() => applyRawUpsert(db, M, [art('01', 'T697-A', 'GOMITAS PELABLES DURAZNO 800G / 12 HUBIN')], KDII));
    const a = await vivo('T697-A');
    ok(a && a.activo === true && a.nombre === 'GOMITAS PELABLES DURAZNO 800G / 12 HUBIN',
      '⭐ clave reusada desde un nombre VIVO: se enciende y toma el nombre de hoy', JSON.stringify(a));

    // ── B. clave muerta que vuelve ───────────────────────────────────────────────────────────
    await callado(() => applyRawUpsert(db, M, [art('01', 'T697-B1', 'PAL FIESTA NAVIDEÑA MCP97'),
                                               art('01', 'T697-B2', 'ACEITE AVE 850ML MCP97')], KDII));
    ok((await vivo('T697-B1'))?.activo === true, '«****» que vuelve con nombre y precio: se enciende');
    ok((await vivo('T697-B2'))?.activo === true, '«* DESCONTINUADO» que vuelve: se enciende');

    // ── C. ⛔ Kepler la renombra A un marcador: la clave se está apagando, no reviviendo ──────
    await callado(() => applyRawUpsert(db, M, [art('01', 'T697-C1', 'INHABILITADO'),
                                               art('01', 'T697-C2', 'NO USAR'),
                                               art('01', 'T697-C3', 'CANCELADO')], KDII));
    ok((await vivo('T697-C1'))?.activo === false, '⛔ renombrada A «INHABILITADO»: NO se enciende (el caso del 99340)');
    ok((await vivo('T697-C2'))?.activo === false, '⛔ renombrada A «NO USAR»: NO se enciende');
    ok((await vivo('T697-C3'))?.activo === false, '⛔ renombrada A «CANCELADO»: NO se enciende');

    // ── D. no hay reuso, o Kepler no la publica viva ─────────────────────────────────────────
    await callado(() => applyRawUpsert(db, M, [art('01', 'T697-D1', 'IGUAL MCP97'),
                                               art('01', 'T697-D2', 'PROMO NUEVA MCP97', { c90: 0.01 }),
                                               art('01', 'T697-D3', '****')], KDII));
    ok((await vivo('T697-D1'))?.activo === false, 'Kepler le manda el MISMO nombre: NO se enciende (no hubo reuso)');
    ok((await vivo('T697-D2'))?.activo === false, 'precio de promo (0.01): NO se enciende');
    ok((await vivo('T697-D3'))?.activo === false, 'sigue «****» en Kepler: NO se enciende');

    // ── E. borrada e inactiva que Kepler trae viva: paso 0 ───────────────────────────────────
    await callado(() => applyRawUpsert(db, M, [art('01', 'T697-E', 'E REVIVIDA MCP97')], KDII));
    const e0 = await vivo('T697-E');
    ok(e0 && e0.activo === true, 'borrada e inactiva que Kepler trae viva: revive Y encendida', JSON.stringify(e0));

    // ── F. ⭐ nunca apaga ────────────────────────────────────────────────────────────────────
    await callado(() => applyRawUpsert(db, M, [art('01', 'T697-F', 'INHABILITADO MCP97')], KDII));
    ok((await vivo('T697-F'))?.activo === true,
      '⭐ NUNCA APAGA: a una encendida que Kepler renombra a un marcador no se le toca «activo»');

    // ── G. negativa ──────────────────────────────────────────────────────────────────────────
    await callado(() => applyRawUpsert(db, M, [art('01', 'T697-G', 'G RENOMBRADA MCP97')], { ...KDII, normalize: false }));
    ok((await vivo('T697-G'))?.activo === false, 'NEGATIVA: con la normalización apagada no se enciende ninguna');
  } catch (e) {
    fail++; console.log('  ✗ error:', e.message);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.end().catch(() => {});
  }
  salir();
})();
