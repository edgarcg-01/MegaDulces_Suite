// [PAS.1.1] [PAS.1.2] [PAS.2.2] El agente de la Suite (ADR-137): Claude Code dentro de la Suite, que sólo lee.
//
// Corre en su propio pod (`ops/k3s/45-agente.deployment.yaml`). Al arrancar, el pod baja el repo tal como está
// en `prod-release` a /repo e instala ops/agente/package-lock.json. Este proceso:
//
//   GET  /salud      → { ok, ocupadas, maximo, commit }            (sin token: sólo dice si vive)
//   POST /preguntas  → { pregunta, quien }  con  Authorization: Bearer <AGENTE_TOKEN>
//                      responde en streaming (text/event-stream): `paso`, `respuesta`, `error`
//
// ⛔ Lo usa sólo la API de la Suite (la llave `agente.preguntar`, PAS.2.1) y, para probar, el propio `md`; la
//    NetworkPolicy `agente-quien-entra` no deja entrar a nadie más.
// ⛔ Cuántas preguntas a la vez: AGENTE_MAX_A_LA_VEZ (2). Cada una levanta un proceso de Claude Code y `md`
//    comparte CPU con la base; la tercera recibe 429 en vez de encolarse sin límite.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import pg from 'pg';
import {
  PERMITIDAS, NEGADAS, SERVIDOR_MCP, HERRAMIENTA_SQL, MAX_CARACTERES_PREGUNTA, INSTRUCCIONES,
  decidir, envolverConsulta, formatearFilas, autorizado,
} from './reglas.mjs';

const env = process.env;
const REPO = env.AGENTE_REPO ?? '/repo';
const MEMORIA = env.AGENTE_MEMORIA ?? '/memoria';
const RAICES = [REPO, MEMORIA];
const PUERTO = Number(env.PORT ?? 8080);
const TOKEN = env.AGENTE_TOKEN ?? '';
const MODELO = env.AGENTE_MODELO ?? 'claude-opus-5-5';
const MAXIMO = Number(env.AGENTE_MAX_A_LA_VEZ ?? 2);
const TIEMPO_MAXIMO_MS = Number(env.AGENTE_TIEMPO_MAXIMO_MS ?? 15 * 60_000);
const COMMIT = (() => { try { return readFileSync(`${REPO}/.commit`, 'utf8').trim(); } catch { return 'desconocido'; } })();

function bitacora(evento, datos = {}) {
  // Una línea JSON por evento: `kubectl logs deploy/agente`. ⛔ Ni la pregunta ni la respuesta: sólo quién,
  // cuánto y cuánto costó (la bitácora con contenido es PAS.4.3, en la base, con su dueño).
  process.stdout.write(JSON.stringify({ t: new Date().toISOString(), evento, ...datos }) + '\n');
}

if (!TOKEN) { bitacora('sin_token', { aviso: 'AGENTE_TOKEN vacío: /preguntas rechaza todo' }); }

// ── La base: el rol `suite_agente` (sólo lectura, tenant puesto, 3 conexiones como máximo) ──────────────────
const pool = new pg.Pool({
  host: env.PGHOST ?? 'pg-prod-pod',
  port: Number(env.PGPORT ?? 5432),
  database: env.SUITE_AGENTE_DB_NAME ?? 'railway',
  user: env.SUITE_AGENTE_DB_USER,
  password: env.SUITE_AGENTE_DB_PASSWORD,
  max: 2,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
  application_name: 'suite-agente',
});
pool.on('error', (e) => bitacora('pool_error', { error: e.message }));

async function consultar(sql) {
  const texto = envolverConsulta(sql);
  const c = await pool.connect();
  try {
    await c.query('BEGIN READ ONLY');
    await c.query("SET LOCAL statement_timeout = '45s'");
    // `values: []` fuerza el protocolo extendido: Postgres rechaza ahí más de una sentencia.
    const r = await c.query({ text: texto, values: [] });
    await c.query('ROLLBACK');
    return r.rows;
  } catch (e) {
    // Si ni el ROLLBACK pasa, la conexión vuelve sucia al pool y nadie se entera: se anota y se sigue,
    // porque el error que importa es el de la consulta, no el de limpiar después de ella.
    await c.query('ROLLBACK').catch((err) => bitacora('rollback_fallido', { error: String(err?.message ?? err).slice(0, 200) }));
    throw e;
  } finally {
    c.release();
  }
}

const servidorSuite = createSdkMcpServer({
  name: SERVIDOR_MCP,
  version: '1.0.0',
  tools: [
    tool(
      HERRAMIENTA_SQL,
      'Corre UN SELECT de sólo lectura contra la base de producción de la Suite (pg-prod, base railway), ya con el '
        + 'tenant mega_dulces puesto (RLS). Devuelve hasta 200 filas en JSON y avisa si hay más. Para totales usa '
        + 'COUNT/SUM en la consulta. Los schemas: commercial, analytics, finance, fiscal, logistics, trade, identity, '
        + 'kepler_ods (el ERP), cashbook, hr y otros; mira docs/ARQUITECTURA_DATOS.md y docs/VERDAD_ABSOLUTA.md.',
      { sql: z.string().describe('Una sola consulta SELECT (o WITH … SELECT), sin «;» en medio.') },
      async ({ sql }) => {
        const inicio = Date.now();
        try {
          const filas = await consultar(sql);
          bitacora('consulta', { filas: filas.length, ms: Date.now() - inicio });
          return { content: [{ type: 'text', text: formatearFilas(filas) }] };
        } catch (e) {
          bitacora('consulta_error', { ms: Date.now() - inicio, error: String(e.message).slice(0, 200) });
          return { content: [{ type: 'text', text: `La consulta falló: ${e.message}` }], isError: true };
        }
      },
      // ⛔ `alwaysLoad`: sin él la herramienta llega DIFERIDA detrás de `ToolSearch`, que la guardia niega,
      //    y el agente nunca pudo consultar prod (medido el 2026-12-17 en la primera pregunta real: lo dijo
      //    y declaró «sin medir» en vez de inventar). Se carga siempre en vez de abrir `ToolSearch`.
      { annotations: { readOnlyHint: true, openWorldHint: false }, alwaysLoad: true },
    ),
  ],
});

// La guardia: corre ANTES de cada herramienta, sea cual sea (sin `matcher`).
const guardia = async (entrada) => {
  if (entrada.hook_event_name !== 'PreToolUse') return {};
  const motivo = decidir(RAICES, entrada.tool_name, entrada.tool_input ?? {});
  if (!motivo) return {};
  bitacora('negada', { herramienta: entrada.tool_name, motivo: motivo.slice(0, 200) });
  return {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: motivo },
  };
};

// Al proceso de Claude Code sólo le llega lo que necesita: ni la clave de la base ni el token del agente.
const envDelAgente = {
  PATH: env.PATH,
  HOME: env.HOME,
  TMPDIR: env.TMPDIR ?? '/tmp',
  ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
  DISABLE_AUTOUPDATER: '1',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
};

/** Una línea legible de lo que el agente está haciendo, para la pantalla («leyendo …», «consultando prod»). */
function describirPaso(bloque) {
  const e = bloque.input ?? {};
  if (bloque.name === 'Read') return `leyendo ${String(e.file_path ?? '').replace(`${REPO}/`, '')}`;
  if (bloque.name === 'Grep') return `buscando «${e.pattern ?? ''}»${e.path ? ` en ${e.path}` : ''}`;
  if (bloque.name === 'Glob') return `buscando archivos ${e.pattern ?? ''}`;
  if (bloque.name?.endsWith(HERRAMIENTA_SQL)) return 'consultando producción';
  return bloque.name;
}

let ocupadas = 0;

async function responder(req, res) {
  let cuerpo = '';
  for await (const parte of req) {
    cuerpo += parte;
    if (cuerpo.length > MAX_CARACTERES_PREGUNTA * 4) { res.writeHead(413).end(); return; }
  }
  let pregunta; let quien;
  try { ({ pregunta, quien } = JSON.parse(cuerpo)); } catch { res.writeHead(400).end('JSON inválido'); return; }
  pregunta = String(pregunta ?? '').trim();
  quien = String(quien ?? 'desconocido').slice(0, 80);
  if (!pregunta || pregunta.length > MAX_CARACTERES_PREGUNTA) {
    res.writeHead(400).end(`La pregunta va de 1 a ${MAX_CARACTERES_PREGUNTA} caracteres.`); return;
  }
  if (ocupadas >= MAXIMO) { res.writeHead(429).end('El agente está atendiendo otras preguntas; intenta en un momento.'); return; }

  ocupadas += 1;
  const inicio = Date.now();
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), TIEMPO_MAXIMO_MS);
  req.on('close', () => { if (!res.writableEnded) corte.abort(); });
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
  const enviar = (evento, datos) => res.write(`event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`);
  bitacora('pregunta', { quien, caracteres: pregunta.length });

  try {
    for await (const m of query({
      prompt: pregunta,
      options: {
        cwd: REPO,
        model: MODELO,
        settingSources: ['project'],
        systemPrompt: { type: 'preset', preset: 'claude_code', append: INSTRUCCIONES },
        allowedTools: [...PERMITIDAS],
        disallowedTools: [...NEGADAS],
        permissionMode: 'dontAsk',
        mcpServers: { [SERVIDOR_MCP]: servidorSuite },
        hooks: { PreToolUse: [{ hooks: [guardia] }] },
        maxTurns: 80,
        abortController: corte,
        env: envDelAgente,
      },
    })) {
      if (m.type === 'assistant') {
        for (const b of m.message?.content ?? []) {
          if (b.type === 'tool_use') enviar('paso', { texto: describirPaso(b) });
        }
      } else if (m.type === 'result') {
        // ⛔ `subtype: 'success'` NO basta: un error de la API (p. ej. un filtro de seguridad que rechaza la
        //    pregunta) llega como `success` con `is_error: true` y el texto del error en `result`. Medido el
        //    2026-12-17: sin esto, la pantalla habría mostrado el error como si fuera la respuesta.
        const bien = m.subtype === 'success' && !m.is_error;
        const datos = {
          ok: bien,
          respuesta: bien ? m.result : null,
          motivo: bien ? null : (m.is_error && typeof m.result === 'string' ? m.result.slice(0, 500) : m.subtype),
          costo_usd: m.total_cost_usd ?? null,
          vueltas: m.num_turns ?? null,
          ms: Date.now() - inicio,
          commit: COMMIT,
        };
        enviar('respuesta', datos);
        bitacora('respuesta', { quien, ok: datos.ok, motivo: datos.motivo, costo_usd: datos.costo_usd, vueltas: datos.vueltas, ms: datos.ms });
      }
    }
  } catch (e) {
    const motivo = corte.signal.aborted ? 'cortada (tiempo máximo o el cliente se fue)' : String(e.message).slice(0, 300);
    bitacora('error', { quien, motivo, ms: Date.now() - inicio });
    if (!res.writableEnded) enviar('error', { motivo });
  } finally {
    clearTimeout(reloj);
    ocupadas -= 1;
    if (!res.writableEnded) res.end();
  }
}

const servidor = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/salud') {
    res.writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ ok: true, ocupadas, maximo: MAXIMO, commit: COMMIT, modelo: MODELO }));
    return;
  }
  if (req.method === 'POST' && req.url === '/preguntas') {
    if (!autorizado(req.headers.authorization, TOKEN)) { res.writeHead(401).end(); return; }
    responder(req, res).catch((e) => { bitacora('error_fatal', { error: e.message }); if (!res.writableEnded) res.end(); });
    return;
  }
  res.writeHead(404).end();
});

servidor.listen(PUERTO, () => bitacora('arriba', { puerto: PUERTO, commit: COMMIT, modelo: MODELO, maximo: MAXIMO }));

for (const s of ['SIGTERM', 'SIGINT']) {
  process.on(s, () => { servidor.close(); pool.end().finally(() => process.exit(0)); });
}
