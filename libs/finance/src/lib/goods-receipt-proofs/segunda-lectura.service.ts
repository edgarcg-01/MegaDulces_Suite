import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Knex } from 'knex';
import {
  AnthropicService, KNEX_NEW_DB, ObjectStorageService, TenantKnexService,
  type AnthropicMessagesParams, type ErrorHttpAnthropic,
} from '@megadulces/platform-core';
import { sqlEvidenciaCuadra } from '@megadulces/contracts';
import { base64De, tipoLeible } from '../supplier-payment-proofs/relectura.engine';
import {
  ESQUEMA_SEGUNDA_LECTURA, INSTRUCCION_SEGUNDA_LECTURA, SYSTEM_SEGUNDA_LECTURA,
  hojaParaReleer, leerConfigSegundaLectura, lecturaDesdeModelo, notaPasada, parcheSegundaLectura,
  pasadaVacia, resultadoSegundaLectura, veredictoPasada,
  type CamposSegundaLectura, type ConfigSegundaLectura, type FilaParaReleer, type ParcheSegundaLectura,
  type ResultadoPasada, type SegundaLecturaGuardada,
} from './segunda-lectura';

/**
 * `[RE.95]` — **La segunda lectura corre sola.** Cada 15 minutos, en el worker (el `api` corre con `DISABLE_CRONS`),
 * toma las evidencias `recibido` cuyo total leído NO cuadra con Kepler y que todavía no tienen segunda lectura, baja
 * su hoja de factura del bucket y se la da a un modelo más capaz, a ciegas. Las reglas viven en `segunda-lectura.ts`;
 * aquí sólo está la plomería. Mismo molde que `[AT.1]` (`pagos-autopilot.service.ts`): reloj, lote, tope y latido.
 *
 * ⛔ No valida ni rechaza nada, ni toca una evidencia que una persona ya decidió (sólo `status = 'recibido'`).
 * ⛔ Corre bajo el tenant de Mega Dulces con `tk.run(tenant, …)`: `finance.goods_receipt_proofs` tiene RLS, y un
 *    `@Cron` sin `app.tenant_id` no falla — devuelve CERO filas, que se leería como «la cola está vacía».
 * ⛔ Nunca registra el archivo (ni en logs ni en errores): `sinBase64`.
 *
 * Interruptor: `RE_SEGUNDA_LECTURA=apagada`. Tope y lote: `RE_SEGUNDA_LECTURA_TOPE_DIARIO`, `RE_SEGUNDA_LECTURA_LOTE`.
 * Latido: `analytics.cron_runs` / `facturas_segunda_lectura` (umbral en `CRON_JOBS` de `db-health`).
 */

const MEGA = '00000000-0000-0000-0000-00000000d01c';
export const JOB_SEGUNDA_LECTURA = 'facturas_segunda_lectura';
/** Un PDF de varias hojas escaneadas + razonamiento adaptativo; la primera llamada con un esquema nuevo lo compila. */
export const TIMEOUT_MS = 120_000;
/** Lo más viejo que se relee: una evidencia `recibido` de hace más de 90 días ya no la está mirando nadie. */
export const VENTANA_DIAS = 90;

const sinBase64 = (t: string): string => t.replace(/[A-Za-z0-9+/=]{100,}/g, '[base64 omitido]');

type Tokens = { entrada: number; salida: number };

/** Lo que vuelve de UNA llamada al modelo. `fallida` con `definitiva` se guarda; si no, se reintenta en otra pasada. */
export type LlamadaSegundaLectura =
  | { estado: 'leida'; campos: CamposSegundaLectura; tokens: Tokens | null; modelo: string }
  | { estado: 'ilegible' | 'rechazada' | 'incompleta'; motivo: string; tokens: Tokens | null; modelo: string }
  | { estado: 'fallida'; motivo: string; definitiva: boolean; tokens: Tokens | null };

/** Las piezas de una pasada: separadas para probar la pasada sin base, sin bucket y sin modelo. */
export interface PiezasPasada {
  cfg: ConfigSegundaLectura;
  /** Llamadas al modelo hechas hoy (hora de México), para el tope. */
  tomadasHoy(): Promise<number>;
  candidatas(n: number): Promise<FilaParaReleer[]>;
  /** El archivo como data URI; `null` si no se pudo bajar. */
  bajar(key: string): Promise<string | null>;
  leer(base64: string, mediaType: string): Promise<LlamadaSegundaLectura>;
  /** `true` si la fila cambió (la guarda: sólo si todavía no tenía segunda lectura). */
  guardar(fila: FilaParaReleer, parche: ParcheSegundaLectura): Promise<boolean>;
  /** Si la tabla ya tiene las columnas de las señales del proveedor (`[RE.25]`). */
  conSenalesDeProveedor: boolean;
  ahora(): string;
}

const num = (v: unknown): number | null => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

const MOTIVOS: Record<string, string> = {
  corrige: 'La segunda lectura cuadra con Kepler: la primera leyó mal el total y quedó corregida.',
  confirma: 'La segunda lectura leyó lo mismo que la primera: la diferencia contra Kepler está en el papel.',
  difiere: 'La segunda lectura no coincide ni con la primera ni con Kepler: hay que verificar el total a ojo.',
  sin_total: 'La segunda lectura no encontró el total en la factura o remisión del proveedor.',
};

/** Una pasada. Nunca lanza: lo que falla queda en `errores` y la pasada sigue con la evidencia siguiente. */
export async function correrPasada(p: PiezasPasada): Promise<ResultadoPasada> {
  const t0 = Date.now();
  const r = pasadaVacia();
  r.tope = p.cfg.topeDiario;
  const sumar = (t: Tokens | null) => { if (t) { r.tokens.entrada += t.entrada; r.tokens.salida += t.salida; } };
  try {
    r.hoy = await p.tomadasHoy();
    const cupo = Math.max(0, Math.min(p.cfg.lote, p.cfg.topeDiario - r.hoy));
    if (!cupo) return r;
    const filas = await p.candidatas(cupo);
    for (const fila of filas) {
      r.revisadas += 1;
      try {
        const kepler = num(fila.receipt_monto) ?? 0;
        const base: SegundaLecturaGuardada = {
          v: 1, at: p.ahora(), modelo: p.cfg.modelo, effort: p.cfg.effort, cobrada: false,
          estado: 'sin_archivo', resultado: null, total: null, subtotal: null, primera_total: num(fila.ocr_monto),
          uuid: null, evidencia: null, origen: null, hoja: null, tokens: null, motivo: null,
        };
        const anotar = (g: SegundaLecturaGuardada) => p.guardar(fila, parcheSegundaLectura(fila, g, null, { conSenalesDeProveedor: p.conSenalesDeProveedor }));

        const hoja = hojaParaReleer(fila.files);
        if (!hoja) {
          r.sin_releer.sin_hoja += 1;
          await anotar({ ...base, motivo: 'No hay hoja de factura o remisión del proveedor en el almacén de archivos.' });
          continue;
        }
        const uri = await p.bajar(hoja.key);
        // Un archivo que no baja puede ser una caída del almacén: no se anota, se reintenta en la pasada siguiente.
        if (!uri) { r.sin_releer.reintentar += 1; continue; }
        const tipo = tipoLeible(uri);
        if (!tipo) {
          r.sin_releer.tipo_no_leible += 1;
          await anotar({ ...base, hoja: hoja.name, motivo: 'El archivo no es un PDF ni una imagen que el modelo sepa leer.' });
          continue;
        }

        const ll = await p.leer(base64De(uri), tipo);
        sumar(ll.tokens);
        if (ll.tokens) r.cobradas += 1;
        if (ll.estado === 'fallida') {
          if (!ll.definitiva) { r.sin_releer.reintentar += 1; continue; }
          r.sin_releer.fallida += 1;
          await anotar({ ...base, estado: 'fallida', cobrada: !!ll.tokens, tokens: ll.tokens, hoja: hoja.name, motivo: ll.motivo });
          continue;
        }
        if (ll.estado !== 'leida') {
          r.sin_releer[ll.estado] += 1;
          await anotar({ ...base, estado: ll.estado, modelo: ll.modelo, cobrada: true, tokens: ll.tokens, hoja: hoja.name, motivo: ll.motivo });
          continue;
        }
        const c = ll.campos;
        const resultado = resultadoSegundaLectura({ primeraTotal: base.primera_total, kepler }, c);
        const guardada: SegundaLecturaGuardada = {
          ...base, estado: 'leida', resultado, modelo: ll.modelo, cobrada: true, tokens: ll.tokens, hoja: hoja.name,
          total: c.total, subtotal: c.subtotal, uuid: c.uuid, evidencia: c.evidencia, origen: c.origen,
          motivo: MOTIVOS[resultado] ?? null,
        };
        const cambio = await p.guardar(fila, parcheSegundaLectura(fila, guardada, c, { conSenalesDeProveedor: p.conSenalesDeProveedor }));
        if (cambio) { r.releidas += 1; r.por_resultado[resultado] += 1; }
      } catch (e) {
        r.errores.push(`${fila.id}: ${sinBase64((e as Error)?.message ?? String(e)).slice(0, 200)}`);
      }
    }
  } catch (e) {
    r.errores.push(sinBase64((e as Error)?.message ?? String(e)).slice(0, 300));
  } finally {
    r.ms = Date.now() - t0;
  }
  return r;
}

interface RespuestaMensajes {
  model?: unknown;
  usage?: { input_tokens?: unknown; output_tokens?: unknown; cache_read_input_tokens?: unknown; cache_creation_input_tokens?: unknown } | null;
  stop_reason?: unknown;
  stop_details?: { category?: unknown } | null;
  content?: unknown;
}

function tokensDe(u: RespuestaMensajes['usage']): Tokens | null {
  if (!u) return null;
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return { entrada: n(u.input_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens), salida: n(u.output_tokens) };
}

@Injectable()
export class SegundaLecturaFacturasService {
  private readonly logger = new Logger(SegundaLecturaFacturasService.name);
  private running = false;

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tk: TenantKnexService,
    private readonly storage: ObjectStorageService,
    private readonly anthropic: AnthropicService,
  ) {}

  /** Cada 15 minutos, desfasado de los relojes en punto. ⚠️ `timeZone` explícito: sin él usa UTC. */
  @Cron('0 7,22,37,52 * * * *', { timeZone: 'America/Mexico_City' })
  async scheduled(): Promise<void> {
    const cfg = leerConfigSegundaLectura();
    if (!cfg.habilitada) return;
    if (this.running) { this.logger.warn('Skip: una pasada sigue en curso'); return; }
    await this.run(cfg).catch((e) => this.logger.error(`segunda lectura: ${(e as Error)?.message ?? e}`));
  }

  async run(cfg: ConfigSegundaLectura = leerConfigSegundaLectura()): Promise<ResultadoPasada> {
    for (const a of cfg.advertencias) this.logger.warn(a);
    let r = pasadaVacia();
    if (!this.anthropic.hasApiKey) {
      r.errores.push('falta ANTHROPIC_API_KEY en este proceso: no hay segunda lectura');
      await this.latir(r);
      return r;
    }
    this.running = true;
    try {
      const conSenalesDeProveedor = await this.tieneColumna('prov_score');
      r = await correrPasada({
        cfg, conSenalesDeProveedor,
        ahora: () => new Date().toISOString(),
        tomadasHoy: () => this.tomadasHoy(),
        candidatas: (n) => this.candidatas(n),
        bajar: (key) => this.storage.getDataUri(key).catch(() => null),
        leer: (b64, tipo) => this.leer(b64, tipo, cfg),
        guardar: (fila, parche) => this.guardar(fila, parche),
      });
    } finally {
      this.running = false;
    }
    await this.latir(r);
    if (r.revisadas || r.errores.length) this.logger.log(`segunda lectura: ${notaPasada(r)}`);
    return r;
  }

  /** Llamadas al modelo de hoy (hora de México). Filtra primero por `updated_at`, que se escribe con cada lectura. */
  private async tomadasHoy(): Promise<number> {
    return this.tk.run(MEGA, async (trx) => {
      const inicio = trx.raw(`date_trunc('day', now() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City'`);
      const row = (await trx('finance.goods_receipt_proofs')
        .where('updated_at', '>=', inicio)
        .whereRaw(`ocr_raw -> 'segunda_lectura' ->> 'cobrada' = 'true'`)
        .whereRaw(`(ocr_raw -> 'segunda_lectura' ->> 'at')::timestamptz >= ?`, [inicio])
        .first(trx.raw('count(*)::int AS n'))) as { n?: number } | undefined;
      return Number(row?.n ?? 0);
    });
  }

  /**
   * Las que tocan: `recibido`, con total leído que NO cuadra con Kepler (`sqlEvidenciaCuadra`, la misma regla que la
   * lista y el panel) y sin segunda lectura. Las más nuevas primero: lo que se acaba de subir es lo que se está
   * revisando; el rezago se drena con lo que deja el tope.
   */
  private async candidatas(n: number): Promise<FilaParaReleer[]> {
    return this.tk.run(MEGA, (trx) => trx('finance.goods_receipt_proofs')
      .where({ status: 'recibido' })
      .whereRaw(`${sqlEvidenciaCuadra()} IS FALSE`)
      // ⛔ Sin el operador `?` de jsonb: knex lo toma por un parámetro (CLAUDE.md, convenciones).
      .whereRaw(`ocr_raw -> 'segunda_lectura' IS NULL`)
      .whereRaw(`created_at >= now() - make_interval(days => ?)`, [VENTANA_DIAS])
      .orderBy('created_at', 'desc')
      .limit(n)
      .select('id', 'files', 'ocr_raw', 'proveedor_nombre', 'proveedor_rfc',
        trx.raw('receipt_monto::numeric AS receipt_monto'), trx.raw('ocr_monto::numeric AS ocr_monto'),
        trx.raw('ocr_subtotal::numeric AS ocr_subtotal')) as unknown as Promise<FilaParaReleer[]>);
  }

  /** Escribe el parche SÓLO si la fila sigue sin segunda lectura: dos pasadas no pisan la misma. */
  private async guardar(fila: FilaParaReleer, parche: ParcheSegundaLectura): Promise<boolean> {
    return this.tk.run(MEGA, async (trx) => {
      const n = await trx('finance.goods_receipt_proofs')
        .where({ id: fila.id })
        .whereRaw(`ocr_raw -> 'segunda_lectura' IS NULL`)
        .update({ ...parche.columnas, ocr_raw: JSON.stringify(parche.ocr_raw), updated_at: trx.fn.now() });
      return Number(n) > 0;
    });
  }

  private async tieneColumna(col: string): Promise<boolean> {
    const r = await this.knex('information_schema.columns')
      .where({ table_schema: 'finance', table_name: 'goods_receipt_proofs', column_name: col }).first('column_name');
    return !!r;
  }

  /**
   * UNA llamada. Structured outputs (los modelos 5.5 rechazan el `tool_choice` forzado), sin `thinking` (Opus 5.5
   * piensa siempre; la profundidad la da `effort`), y `refusal` / `max_tokens` como lectura fallida, nunca como datos.
   */
  async leer(base64: string, mediaType: string, cfg: ConfigSegundaLectura): Promise<LlamadaSegundaLectura> {
    const doc = mediaType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } }
      : { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } };
    const params: AnthropicMessagesParams = {
      model: cfg.modelo,
      maxTokens: cfg.maxTokens,
      system: SYSTEM_SEGUNDA_LECTURA,
      messages: [{ role: 'user', content: [doc, { type: 'text', text: INSTRUCCION_SEGUNDA_LECTURA }] }],
      outputFormat: { type: 'json_schema', schema: ESQUEMA_SEGUNDA_LECTURA },
    };
    if (cfg.effort) params.effort = cfg.effort;
    let resp: RespuestaMensajes;
    try {
      resp = (await this.anthropic.messages(params, { cachePrefix: true, timeoutMs: TIMEOUT_MS })) as RespuestaMensajes;
    } catch (e) {
      const status = (e as Partial<ErrorHttpAnthropic>)?.status;
      // 400/413: la misma petición va a fallar igual mañana (archivo dañado o demasiado grande): se anota.
      // 429, 529, 5xx, tiempo o red: se reintenta en la pasada siguiente.
      return { estado: 'fallida', motivo: `La IA no respondió: ${sinBase64((e as Error)?.message ?? 'sin respuesta').slice(0, 200)}`, definitiva: status === 400 || status === 413, tokens: null };
    }
    const modelo = typeof resp?.model === 'string' && resp.model ? resp.model : cfg.modelo;
    const tokens = tokensDe(resp?.usage);
    if (resp?.stop_reason === 'refusal') {
      const cat = resp.stop_details?.category;
      return { estado: 'rechazada', motivo: `El modelo no quiso leerlo (${typeof cat === 'string' ? cat : 'sin categoría'}).`, tokens, modelo };
    }
    if (resp?.stop_reason === 'max_tokens') return { estado: 'incompleta', motivo: 'La respuesta de la IA se cortó por largo.', tokens, modelo };
    const texto = Array.isArray(resp?.content)
      ? (resp.content as Array<{ type?: unknown; text?: unknown }>).filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text as string).join('')
      : '';
    let crudo: unknown = null;
    try { crudo = JSON.parse(texto); } catch { crudo = null; }
    const campos = lecturaDesdeModelo(crudo);
    if (!campos) return { estado: 'fallida', motivo: 'La respuesta de la IA no tiene la forma del esquema.', definitiva: true, tokens };
    if (campos.legible === 'no') return { estado: 'ilegible', motivo: 'La IA no pudo leer el documento.', tokens, modelo };
    return { estado: 'leida', campos, tokens, modelo };
  }

  /** Latido de ENTREGA (ADR-053). Nunca rompe al que late. */
  private async latir(r: ResultadoPasada): Promise<void> {
    try {
      await this.knex('analytics.cron_runs')
        .insert({
          tenant_id: MEGA,
          job_key: JOB_SEGUNDA_LECTURA,
          label: 'Facturas de compra: segunda lectura con IA',
          last_start: this.knex.fn.now(),
          last_finish: this.knex.fn.now(),
          status: veredictoPasada(r),
          rows_affected: r.releidas,
          duration_ms: r.ms,
          note: notaPasada(r),
          error: r.errores.length ? r.errores.join(' | ').slice(0, 500) : null,
          host: process.env.WORKER === 'true' ? 'worker' : 'api',
          updated_at: this.knex.fn.now(),
        })
        .onConflict(['tenant_id', 'job_key'])
        .merge(['label', 'last_start', 'last_finish', 'status', 'rows_affected', 'duration_ms', 'note', 'error', 'host', 'updated_at']);
    } catch (e) {
      this.logger.warn(`latido ${JOB_SEGUNDA_LECTURA}: ${(e as Error)?.message ?? e}`);
    }
  }
}
