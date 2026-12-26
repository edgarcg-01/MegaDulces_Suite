/* eslint-disable no-console */
/**
 * `[GP.12.0e]` `[TLS.R1]` **Ensayo de surtido, checado y embarcado de un pedido TELEMARK contra Kepler, desde `md`,
 * sin escribir nada en `md.*`.**
 *
 * Corre los adaptadores REALES de GP.12 (`KeplerPedidoSurtidoAdapter`, `…ChecadoAdapter`, `…EmbarcadoAdapter`): leen el
 * pedido con candado en `md.kdm1`/`md.kdm2`, deciden con la regla y preguntan los permisos de `kepler_push` a las tablas
 * REALES. Las sentencias corren sobre COPIAS TEMPORALES de la cabecera y los renglones (`_h`/`_l`, decisión D-K2 del
 * anexo ST mientras no exista la copia de `md_01`), y el `COMMIT` se convierte en `ROLLBACK`. Las copias no llevan los
 * disparadores de Kepler: nada se timbra (pedido de Edgar, 2026-12-18). Mismo esqueleto que
 * `kepler-pedido-*.ensayo.spec.ts` y mismo empaquetado que `ops/prod/ensayo-autorizacion-kepler`: ver `README.md`.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor
 *   2. JSON: { sucursal, etapa, serie?, folio? }   (etapa: "surtido" | "checado" | "embarcado")
 *      Sin folio, toma el TELEMARK abierto más reciente en el estatus que la etapa necesita.
 */
import * as readline from 'node:readline';
import type { Client as PgClient, Pool, PoolClient } from 'pg';

import { KeplerPedidoSurtidoAdapter } from '../../../libs/commercial/src/lib/commercial-picking/kepler-pedido-surtido.adapter';
import { KeplerPedidoChecadoAdapter } from '../../../libs/commercial/src/lib/commercial-picking/kepler-pedido-checado.adapter';
import { KeplerPedidoEmbarcadoAdapter } from '../../../libs/commercial/src/lib/commercial-picking/kepler-pedido-embarcado.adapter';
import { num, type ClaveSurtida, type ModoSurtido, type PlanSurtido } from '../../../libs/commercial/src/lib/commercial-picking/kepler-pedido-surtido';
import type { PlanChecado, Tablas } from '../../../libs/commercial/src/lib/commercial-picking/kepler-pedido-checado';
import type { PlanEmbarcado } from '../../../libs/commercial/src/lib/commercial-picking/kepler-pedido-embarcado';

type Env = Readonly<Record<string, string | undefined>>;
type Etapa = 'surtido' | 'checado' | 'embarcado';

/** Qué estatus necesita cada etapa, a cuál lo lleva y qué columna del renglón copia de cuál. */
const ETAPAS: Record<Etapa, { necesita: string; queda: string; destino: string; origen: string }> = {
  surtido: { necesita: 'AUTORIZADO', queda: 'SURTIDO', destino: 'c52', origen: 'c56' },
  checado: { necesita: 'SURTIDO', queda: 'CHECADO', destino: 'c53', origen: 'c52' },
  embarcado: { necesita: 'CHECADO', queda: 'EMBARCADO', destino: 'c54', origen: 'c53' },
};

const COPIAS: Tablas = { kdm1: '_h', kdm2: '_l' };
const DONDE = `btrim(c1) = $1 AND c2 = 'U' AND c3 = 'D' AND btrim(c4::text) = '40' AND btrim(c5::text) = $2 AND btrim(c6) = $3`;

/** Lo que el ensayo anota de la conexión: cada sentencia con sus filas, cómo quedaron las copias y si se deshizo. */
interface Bitacora {
  sentencias: string[];
  tras: { c11: string; c69: string; c43: string; renglones: number; iguales: number } | null;
  deshecho: boolean;
}

/**
 * La conexión real, envuelta: anota cada sentencia y cambia el `COMMIT` por `ROLLBACK`, leyendo antes cómo quedaron
 * las copias. Así el adaptador corre entero, sin una línea suya cambiada.
 */
function envolver(pool: Pool, b: Bitacora, etapa: Etapa): Pool {
  const { destino, origen } = ETAPAS[etapa];
  return new Proxy(pool, {
    get: (obj, prop) => {
      if (prop !== 'connect') return Reflect.get(obj, prop);
      return async () => {
        const c = await obj.connect();
        return new Proxy(c, {
          get: (cli, p) => {
            if (p !== 'query') return Reflect.get(cli, p);
            return async (text: string, params?: unknown[]) => {
              if (typeof text === 'string' && text.trim().toUpperCase() === 'COMMIT') {
                try {
                  const h = (await cli.query(`SELECT upper(btrim(c11::text)) c11, btrim(c69::text) c69, btrim(c43) c43 FROM _h`)).rows[0];
                  const l = (await cli.query(
                    `SELECT count(*)::int n, count(*) FILTER (WHERE ${destino}::text IS NOT DISTINCT FROM ${origen}::text)::int iguales FROM _l`)).rows[0];
                  b.tras = { c11: h?.c11, c69: h?.c69, c43: h?.c43, renglones: l?.n, iguales: l?.iguales };
                } catch { /* sin copias: el adaptador no llegó a crearlas */ }
                b.deshecho = true;
                b.sentencias.push('COMMIT → ROLLBACK');
                return cli.query('ROLLBACK');
              }
              const r = await cli.query(text, params);
              b.sentencias.push(`${String(text).replace(/\s+/g, ' ').trim().slice(0, 100)} → ${r.rowCount ?? 0}`);
              return r;
            };
          },
        });
      };
    },
  }) as Pool;
}

/** Copias temporales de la cabecera y los renglones del pedido. Sin disparadores: nada de Kepler se ejecuta en ellas. */
async function copiar(c: PoolClient, p: { sucursal: string; serie: number; folio: string }): Promise<void> {
  const llave = [p.sucursal, String(p.serie), p.folio];
  await c.query(`CREATE TEMP TABLE _h ON COMMIT DROP AS SELECT * FROM md.kdm1 WHERE ${DONDE}`, llave);
  await c.query(`CREATE TEMP TABLE _l ON COMMIT DROP AS SELECT * FROM md.kdm2 WHERE ${DONDE}`, llave);
}

class SurtidoEnsayo extends KeplerPedidoSurtidoAdapter {
  constructor(private readonly envE: Env, readonly b: Bitacora) { super(); }
  protected override get env(): Env { return this.envE; }
  protected override poolDe(url: string): Pool { return envolver(super.poolDe(url), this.b, 'surtido'); }
  protected override async confirmar(c: PoolClient, plan: PlanSurtido, modo: ModoSurtido): Promise<string | null> {
    await copiar(c, plan);
    return super.confirmar(c, plan, modo, COPIAS);
  }
}

class ChecadoEnsayo extends KeplerPedidoChecadoAdapter {
  constructor(private readonly envE: Env, readonly b: Bitacora) { super(); }
  protected override get env(): Env { return this.envE; }
  protected override poolDe(url: string): Pool { return envolver(super.poolDe(url), this.b, 'checado'); }
  protected override async confirmar(c: PoolClient, plan: PlanChecado): Promise<string | null> {
    await copiar(c, plan);
    return super.confirmar(c, plan, COPIAS);
  }
}

class EmbarcadoEnsayo extends KeplerPedidoEmbarcadoAdapter {
  constructor(private readonly envE: Env, readonly b: Bitacora) { super(); }
  protected override get env(): Env { return this.envE; }
  protected override poolDe(url: string): Pool { return envolver(super.poolDe(url), this.b, 'embarcado'); }
  protected override async confirmar(c: PoolClient, plan: PlanEmbarcado): Promise<string | null> {
    await copiar(c, plan);
    return super.confirmar(c, plan, COPIAS);
  }
}

/** Foto del pedido REAL: estatus de la cabecera y una huella de las columnas que el ensayo podría tocar. */
async function foto(k: PgClient, suc: string, serie: string, folio: string) {
  const h = (await k.query(
    `SELECT upper(btrim(c11::text)) c11, btrim(c69::text) c69, btrim(c43) c43, btrim(coalesce(c27,'')) canal,
            md5(concat_ws('|', c11, c69, c43, c13, c14, c15, c16, c42)) huella
       FROM md.kdm1 WHERE ${DONDE}`, [suc, serie, folio])).rows[0] ?? null;
  const l = (await k.query(
    `SELECT count(*)::int renglones,
            md5(coalesce(string_agg(concat_ws('|', c7, c8, c52, c53, c54), ',' ORDER BY c7::text), '')) huella
       FROM md.kdm2 WHERE ${DONDE}`, [suc, serie, folio])).rows[0];
  return { cabecera: h, renglones: l };
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const p = JSON.parse(json) as { sucursal: string; etapa: Etapa; serie?: number; folio?: string };
  if (!ETAPAS[p.etapa]) throw new Error(`etapa debe ser surtido, checado o embarcado (llegó «${p.etapa}»)`);
  const { necesita, queda } = ETAPAS[p.etapa];

  const { Client } = await import('pg');
  const k = new Client({ connectionString: url, statement_timeout: 30000 });
  await k.connect();
  let serie = p.serie != null ? String(p.serie) : '';
  let folio = p.folio ?? '';
  if (!folio) {
    const r = (await k.query(
      `SELECT btrim(c5::text) serie, btrim(c6) folio FROM md.kdm1
        WHERE btrim(c1) = $1 AND c2 = 'U' AND c3 = 'D' AND btrim(c4::text) = '40' AND btrim(c27) = 'TELEMARK'
          AND upper(btrim(c11::text)) = $2 AND btrim(c43) = 'N'
        ORDER BY c9 DESC LIMIT 1`, [p.sucursal, necesita])).rows[0];
    if (!r) { await k.end(); console.log(`NO MEDIDO: la ${p.sucursal} no tiene un TELEMARK abierto en ${necesita}`); return; }
    ({ serie, folio } = r);
  }

  const renglones = (await k.query(
    `SELECT btrim(c8::text) sku, btrim(c9::text) c9 FROM md.kdm2 WHERE ${DONDE}`, [p.sucursal, serie, folio])).rows as Array<{ sku: string; c9: string }>;
  const antes = await foto(k, p.sucursal, serie, folio);
  console.log(`PEDIDO: ${p.sucursal} UD40${serie.padStart(2, '0')}-${folio} · etapa ${p.etapa} (${necesita} → ${queda})`);
  console.log(`ANTES: ${JSON.stringify(antes)}`);

  const b: Bitacora = { sentencias: [], tras: null, deshecho: false };
  const env: Env = { [`KEPLER_PUSH_URL_${p.sucursal}`]: url };
  const base = { sucursal: p.sucursal, serie: Number(serie), folio, hora: '00:00' };
  let ad: SurtidoEnsayo | ChecadoEnsayo | EmbarcadoEnsayo;
  let resultado: unknown;
  if (p.etapa === 'surtido') {
    // Surtido completo: lo surtido es igual a lo pedido, por clave (lo mismo que el ensayo de vitest).
    const por = new Map<string, number>();
    for (const x of renglones) por.set(x.sku, (por.get(x.sku) ?? 0) + (num(x.c9) ?? 0));
    const esperado: ClaveSurtida[] = [...por].map(([sku, n]) => ({ sku, pedido: n, surtido: n }));
    ad = new SurtidoEnsayo(env, b);
    resultado = await ad.escribir({ ...base, modo: 'completo', esperado });
  } else if (p.etapa === 'checado') {
    ad = new ChecadoEnsayo(env, b);
    resultado = await ad.escribir({ ...base, renglones: renglones.length });
  } else {
    ad = new EmbarcadoEnsayo(env, b);
    resultado = await ad.escribir({ ...base, renglones: renglones.length });
  }
  console.log(JSON.stringify({ resultado, deshecho: b.deshecho, tras_en_las_copias: b.tras, sentencias: b.sentencias }, null, 1));
  await ad.onModuleDestroy();

  // El control, con la conexión aparte: el pedido REAL quedó idéntico.
  const despues = await foto(k, p.sucursal, serie, folio);
  await k.end();
  const igual = antes.cabecera?.huella === despues.cabecera?.huella && antes.renglones.huella === despues.renglones.huella;
  console.log(`CONTROL: estatus antes = ${antes.cabecera?.c11} · después = ${despues.cabecera?.c11} · huellas ${igual ? 'IGUALES (no se escribió nada)' : '⛔ CAMBIARON'}`);
  if (!igual) process.exit(2);
}

main().catch((err) => { console.error(`ERROR: ${(err as Error).message}`); process.exit(1); });
