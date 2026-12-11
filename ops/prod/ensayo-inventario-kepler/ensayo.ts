/* eslint-disable no-console */
/**
 * `[ICR.K8]` **El ajuste de inventario físico contra el Kepler vivo, desde `md`.** Corre el
 * `KeplerInventarioSinkAdapter` REAL —no una copia de su SQL—.
 *
 *   · `modo: "ensayo"`  → hace los INSERT dentro de la transacción, mide lo que pasó adentro
 *     (documentos, renglones, contadores, y si la existencia `kdil` y el kárdex `kdij` se movieron
 *     solos) y termina en ROLLBACK. Control con otra conexión: la marca del folio no existe.
 *   · `modo: "aplicar"` → el `confirmar` real (COMMIT). Antes se niega si ya hay un documento con la
 *     marca del folio en ese servidor (el adaptador NO es idempotente).
 *
 * Entrada por stdin (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor
 *   2. un JSON: { modo, sucursal, fecha, folio_suite, count_id, plantillas: {acta, entrada, salida},
 *                 lineas: [{ sku, nombre, contado, diferencia_contra_foto, unidad? }], muestra: [sku…] }
 *
 * `[ICR.SEG.7]` Si un renglón dice su `unidad`, tiene que ser la unidad base de la ficha de Kepler de esa sucursal
 * (`kdii.c11`); con UNA sola que no coincida no se escribe nada, ni en ensayo (Edgar: «cuida mucho las unidades»).
 *
 * Salida: una línea JSON. Códigos: 0 verde · 1 fallas · 2 ⛔ el ensayo dejó algo escrito.
 */
import * as readline from 'node:readline';
import type { PoolClient } from 'pg';

import { KeplerInventarioSinkAdapter, type MovimientoSaldo } from '../../../libs/commercial/src/lib/commercial-inventory/kepler-inventario-sink.adapter';

interface Cfg {
  modo: 'ensayo' | 'aplicar';
  sucursal: string;
  fecha: string;
  folio_suite: string;
  count_id: string;
  zona?: string;
  plantillas: { acta: string; entrada: string; salida: string };
  lineas: { sku: string; nombre: string; contado: number; diferencia_contra_foto: number; unidad?: string }[];
  muestra: string[];
}

const CONTADORES = ['KFNA4501', 'KFNA3001', 'KFND3001'];

async function existencia(c: { query: PoolClient['query'] }, suc: string, skus: string[]) {
  const r = await c.query(`SELECT btrim(c3) sku, (c4 + c8 - c9)::numeric q FROM md.kdil WHERE c1 = $1 AND btrim(c3) = ANY($2)`, [suc, skus]);
  return Object.fromEntries(r.rows.map((x: { sku: string; q: string }) => [x.sku, Number(x.q)]));
}
async function kardex(c: { query: PoolClient['query'] }, suc: string, skus: string[]) {
  try {
    const r = await c.query(`SELECT count(*)::int n FROM md.kdij WHERE c1 = $1 AND btrim(c3) = ANY($2)`, [suc, skus]);
    return Number(r.rows[0].n);
  } catch (e) { return `NO MEDIDO: ${(e as Error).message}`; }
}
async function contadores(c: { query: PoolClient['query'] }, suc: string) {
  const r = await c.query(`SELECT c1, c4 FROM md.sqliov WHERE c1 = ANY($1) AND c2 = 0 AND c3 = 0`, [CONTADORES.map((k) => `${k}.${suc}`)]);
  return Object.fromEntries(r.rows.map((x: { c1: string; c4: string }) => [String(x.c1).trim(), String(x.c4).trim()]));
}
async function marcados(c: { query: PoolClient['query'] }, suc: string, marca: string) {
  const r = await c.query(
    `SELECT c2||'-'||c3||'-'||btrim(c4::text) t, c6 folio FROM md.kdm1 WHERE c1 = $1 AND c2 = 'N' AND btrim(c24) = $2 ORDER BY 1`, [suc, marca]);
  return r.rows as { t: string; folio: string }[];
}

class AdaptadorEnsayo extends KeplerInventarioSinkAdapter {
  public dentro: Record<string, unknown> = {};
  constructor(private readonly cfg: Cfg) { super(); }
  protected override async confirmar(c: PoolClient, tablas: readonly string[], movs: readonly MovimientoSaldo[]): Promise<void> {
    const suc = this.cfg.sucursal;
    const movidos = movs.map((m) => m.sku);
    const antesEx = await existencia(c, suc, this.cfg.muestra);
    const antesKx = await kardex(c, suc, this.cfg.muestra);
    const antesTodos = await existencia(c, suc, movidos);
    const val = async () => Object.fromEntries((await c.query(
      `SELECT btrim(c2) sku, (c7 + c8 - c9)::numeric v, (c4 + c5 - c6)::numeric q FROM md.kdik WHERE c1 = $1 AND btrim(c2) = ANY($2)`, [suc, movidos])).rows
      .map((x: { sku: string; v: string; q: string }) => [x.sku, { v: Number(x.v), q: Number(x.q) }]));
    const antesVal = await val();
    await this.escribir(c, tablas, movs);
    const despuesTodos = await existencia(c, suc, movidos);
    const despuesVal = await val();
    // Control por SKU: la existencia cambia EXACTAMENTE en la diferencia; kdik.q cuadra con kdil.
    const dif = new Map(this.cfg.lineas.map((l) => [String(l.sku).trim(), Number(l.diferencia_contra_foto)]));
    const malos: unknown[] = [];
    let valorNeto = 0;
    for (const s of movidos) {
      const esperado = Math.round(((antesTodos[s] ?? 0) + (dif.get(s) ?? 0)) * 1000) / 1000;
      const real = Math.round((despuesTodos[s] ?? NaN) * 1000) / 1000;
      const kq = Math.round((despuesVal[s]?.q ?? NaN) * 1000) / 1000;
      if (real !== esperado || kq !== real) malos.push({ s, antes: antesTodos[s], dif: dif.get(s), esperado, real, kdik_q: kq });
      valorNeto += (despuesVal[s]?.v ?? 0) - (antesVal[s]?.v ?? 0);
    }
    const kxDoc = await c.query(
      `SELECT c5 nat, count(*)::int n, sum(c11)::numeric q, sum(c21)::numeric imp FROM md.kdij WHERE c1 = $1 AND c4 = 'N' AND btrim(c6::text) = '30'
          AND btrim(c19) IN (SELECT c6 FROM md.kdm1 WHERE c1 = $1 AND c2 = 'N' AND btrim(c24) = $2 AND btrim(c4::text) = '45') AND c10::date = $3::date GROUP BY 1`,
      [suc, this.cfg.folio_suite, this.cfg.fecha]);
    this.dentro.control_saldo = { productos_movidos: movidos.length, existencia_no_cuadra: malos.length, ejemplos: malos.slice(0, 10), valor_neto_a_costo: Math.round(valorNeto * 100) / 100 };
    this.dentro.kardex_del_ajuste = kxDoc.rows;
    const docs = await c.query(
      `SELECT m.c2||'-'||m.c3||'-'||btrim(m.c4::text) t, m.c6 folio, m.c9::date fecha, m.c43, btrim(m.c11) c11, m.c16::numeric total,
              (SELECT count(DISTINCT l.c7)::int FROM md.kdm2 l WHERE l.c1=m.c1 AND l.c2=m.c2 AND l.c3=m.c3 AND l.c4=m.c4 AND l.c5=m.c5 AND l.c6=m.c6) renglones,
              (SELECT sum(l.c9)::numeric FROM md.kdm2 l WHERE l.c1=m.c1 AND l.c2=m.c2 AND l.c3=m.c3 AND l.c4=m.c4 AND l.c5=m.c5 AND l.c6=m.c6) cantidad
         FROM md.kdm1 m WHERE m.c1 = $1 AND m.c2 = 'N' AND btrim(m.c24) = $2 ORDER BY 1`, [suc, this.cfg.folio_suite]);
    this.dentro = {
      ...this.dentro,
      documentos: docs.rows,
      contadores: await contadores(c, suc),
      existencia_antes: antesEx,
      existencia_despues: await existencia(c, suc, this.cfg.muestra),
      kardex_antes: antesKx,
      kardex_despues: await kardex(c, suc, this.cfg.muestra),
    };
    await c.query('ROLLBACK');
  }
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const ent: string[] = [];
  for await (const l of rl) ent.push(l);
  const url = (ent[0] ?? '').trim();
  const cfg = JSON.parse(ent.slice(1).join('\n')) as Cfg;
  if (!url || !/^\d{2}$/.test(cfg.sucursal) || !cfg.folio_suite?.startsWith('INV-')) throw new Error('Entrada incompleta');
  const s = cfg.sucursal;
  process.env[`KEPLER_PUSH_URL_${s}`] = url;
  process.env[`KEPLER_INV_ACTA_TEMPLATE_FOLIO_${s}`] = cfg.plantillas.acta;
  process.env[`KEPLER_INV_ENTRADA_TEMPLATE_FOLIO_${s}`] = cfg.plantillas.entrada;
  process.env[`KEPLER_INV_SALIDA_TEMPLATE_FOLIO_${s}`] = cfg.plantillas.salida;

  const { Client } = await import('pg');
  const k = new Client({ connectionString: url, statement_timeout: 30000 });
  await k.connect();
  const triggers = (await k.query(
    `SELECT c.relname tabla, t.tgname, p.proname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
       JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
      WHERE n.nspname='md' AND c.relname IN ('kdm1','kdm2') AND NOT t.tgisinternal`)).rows;
  // `[ICR.SEG.7]` La unidad del renglón contra la ficha de Kepler, ANTES de escribir.
  const conUnidad = cfg.lineas.filter((l) => l.unidad != null);
  if (conUnidad.length) {
    const fichas = await k.query(`SELECT btrim(c1) sku, btrim(c11) unidad FROM md.kdii WHERE btrim(c1) = ANY($1)`, [conUnidad.map((l) => String(l.sku).trim())]);
    const ficha = new Map<string, string>(fichas.rows.map((x: { sku: string; unidad: string }) => [x.sku, String(x.unidad ?? '').toUpperCase()]));
    const malas = conUnidad
      .filter((l) => ficha.get(String(l.sku).trim()) !== String(l.unidad).trim().toUpperCase())
      .map((l) => ({ sku: l.sku, suite: l.unidad, kepler: ficha.get(String(l.sku).trim()) ?? null }));
    if (malas.length) {
      console.log(JSON.stringify({ modo: cfg.modo, rechazado: 'la unidad del renglón no es la de la ficha de Kepler', malas }));
      await k.end(); process.exit(1);
    }
  }
  const previos = await marcados(k, s, cfg.folio_suite);
  const contAntes = await contadores(k, s);
  if (cfg.modo === 'aplicar' && previos.length) {
    console.log(JSON.stringify({ modo: cfg.modo, rechazado: 'ya hay documentos con la marca del folio en Kepler', previos }));
    await k.end(); process.exit(1);
  }

  const entrada = { count_id: cfg.count_id, folio_suite: cfg.folio_suite, sucursal: s, fecha: cfg.fecha, zona: cfg.zona ?? '', lineas: cfg.lineas, tope_dia: 1 };
  const t0 = Date.now();
  let r;
  let dentro: Record<string, unknown> = {};
  if (cfg.modo === 'ensayo') {
    const ad = new AdaptadorEnsayo(cfg);
    r = await ad.entregar(entrada);
    dentro = ad.dentro;
    await ad.onModuleDestroy();
  } else {
    const ad = new KeplerInventarioSinkAdapter();
    r = await ad.entregar(entrada);
    await ad.onModuleDestroy();
  }
  const ms = Date.now() - t0;
  const despues = await marcados(k, s, cfg.folio_suite);
  const contDespues = await contadores(k, s);
  const exDespues = await existencia(k, s, cfg.muestra);
  await k.end();

  const { diferencias, ...resto } = r as { diferencias?: unknown[] } & Record<string, unknown>;
  const fallas: string[] = [];
  if (r.estado !== 'entregada') fallas.push(`resultado ${r.estado}: ${r.motivo ?? ''}`);
  let codigo = 0;
  if (cfg.modo === 'ensayo') {
    if (despues.length) { fallas.push(`⛔ DESPUÉS del ROLLBACK hay ${despues.length} documento(s) con la marca`); codigo = 2; }
    if (JSON.stringify(contAntes) !== JSON.stringify(contDespues)) { fallas.push('⛔ los contadores cambiaron después del ROLLBACK'); codigo = 2; }
  } else if (r.estado === 'entregada' && despues.length < 2) fallas.push(`después del COMMIT sólo hay ${despues.length} documento(s) con la marca`);
  if (!codigo && fallas.length) codigo = 1;
  console.log(JSON.stringify({
    modo: cfg.modo, sucursal: s, ms, lineas_enviadas: cfg.lineas.length, triggers, previos,
    resultado: resto, diferencias_n: diferencias?.length ?? 0,
    dentro, contadores_antes: contAntes, contadores_despues: contDespues, marcados_despues: despues,
    existencia_muestra_despues: exDespues, fallas,
  }, null, 1));
  process.exit(codigo);
}

main().catch((e) => { console.error(e?.message ?? e); process.exit(1); });
