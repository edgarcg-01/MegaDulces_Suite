/**
 * `[NP.7.F.3]` La foto con un ROSTRO se borra el mismo día y se pide otra (D6, opción A de §10b.3 punto 7).
 *
 * Plan: `FASE_NP7_ANEXO_FICHA_COMO_CODIGO_2026-11-05.md` (fila NP.7.F.3) y `FASE_NP7_ALTA_DESDE_FOTOS.md` §10 punto 5:
 * es una de las cuatro condiciones para encender la IA. Cierra la deuda (a) de `lector-worker.service.ts`.
 *
 * Dos caminos llegan aquí y comparten TODO lo que sigue (regla 16: una sola regla):
 *  · **el lector**: una lectura con `rostro_visible: true` (el barrido del worker, cada 5 min);
 *  · **una persona de Catálogo**: «Tiene un rostro» en la bandeja (`RevisionService.marcarRostro`). Es el control de
 *    lo que el lector no ve: los márgenes de la foto (el rostro se juzga sobre el RECORTE que viaja, 54.2 % del área
 *    de una foto 3:4) y las fotos cuya lectura no quedó `ok` (su rostro es NO MEDIDO). Opción (ii) de NP.7.F.3.
 *
 * Qué pasa con una foto con rostro, en este orden:
 *  1. En la base, en UNA transacción por ficha (con candado de fila): sale de `photos` y de `sheet.fotos_anteriores`
 *     de TODAS las fichas del tenant que tengan esos mismos bytes (`sha256`), queda un renglón en
 *     `sheet.rostros_borrados` con `borrada_en: null`, y si la ficha estaba en revisión o publicada vuelve a
 *     `recapturar` con su renglón en `sheet.revisiones` (el mismo registro que «Pedir otra foto»). La propuesta y la
 *     auditoría de la IA se vacían: eran de otras fotos.
 *  2. Ya confirmada la transacción, el objeto se borra del almacén y se anota `borrada_en`. Si el almacén falla, el
 *     renglón queda con `borrada_en: null` y su error, y el barrido lo reintenta cada 5 min; pasada una hora sin
 *     borrarse, el latido del worker sale en ROJO (nunca se calla).
 *
 * ⛔ **Sólo se borra bajo `levantamiento/`.** El bucket lo comparten los comprobantes de gastos, pagos y depósitos
 *    (NP.7.0.9): una llave fuera del prefijo sale de la ficha pero NO se borra, y queda como falla con nombre.
 * ⛔ **Una mano, una pierna o un zapato NO son rostro** (Francisco, 2026-11-05): `persona_visible` sin rostro no
 *    entra aquí. Un rostro impreso en el empaque (personaje, celebridad) es parte del producto: el lector lo
 *    devuelve como `rostro_visible: false` y tampoco entra.
 * ⚠️ **Con la opción A la foto con rostro YA viajó a Anthropic antes de saberse**: borrarla no deshace eso. Se
 *    declara (D6), no se esconde.
 * ⚠️ La lectura (texto, sin imagen) se queda en `ai_raw.lecturas`: es el registro de que el rostro se vio, y lo que
 *    evita volver a pagar la misma foto.
 */
import type { Knex } from 'knex';
import { ESTADOS_EN_REVISION, esDetalle, type FotoFicha } from '../levantamiento.rules';

/** El único prefijo que esta limpieza puede borrar (las llaves del levantamiento: `levantamiento/<tenant>/…`). */
export const PREFIJO_BORRABLE = 'levantamiento/';
/** Pasado esto sin borrarse del almacén, el latido del worker sale en rojo. */
export const MINUTOS_PARA_ALARMA = 60;
/** Estados en que la ficha vuelve a captura al perder una foto: lo que espera a Catálogo y lo ya publicado. */
export const ESTADOS_QUE_VUELVEN: readonly string[] = [...ESTADOS_EN_REVISION, 'publicada'];

/**
 * Quién firma lo que hace el barrido (en `sheet.revisiones` y `updated_by_username`). No dice «el lector»: el barrido
 * también purga las copias (mismos bytes, otra ficha) de una foto que marcó una persona.
 */
export const QUIEN_AUTOMATICO = 'Borrado automático de rostros';

/** `barrido` = el worker (lo que dijo el lector, o una copia de lo que marcó una persona); `manual` = «Tiene un rostro». */
export type OrigenRostro = 'barrido' | 'manual';

/** Un renglón de `sheet.rostros_borrados`: lo que se quitó de la ficha y si ya se borró del almacén. */
export interface RostroBorrado {
  sha256: string | null;
  storage_key: string | null;
  cara: string;
  origen: OrigenRostro;
  /** Usuario de la Suite que lo marcó; `null` si fue el barrido. */
  por: string | null;
  marcada_en: string;
  /** Cuándo se confirmó el borrado en el almacén. `null` = sigue pendiente (el barrido lo reintenta). */
  borrada_en: string | null;
  /** El último error al borrar (o por qué no se borra: fuera de `levantamiento/`). */
  error: string | null;
  intentos: number;
}

/** Lo que el purgado necesita de una ficha (leída con candado de fila). */
export interface FichaParaPurga {
  id: string;
  status: string;
  photos: FotoFicha[];
  sheet: Record<string, unknown>;
  ai_raw: Record<string, unknown> | null;
}

export interface ResultadoPurga {
  photos: FotoFicha[];
  sheet: Record<string, unknown>;
  status: string;
  ai_raw: Record<string, unknown> | null;
  /** Los renglones nuevos de `sheet.rostros_borrados` (uno por objeto del almacén). */
  borrados: RostroBorrado[];
  /** `true` si la ficha pasó a `recapturar` por esta purga. */
  volvio_a_captura: boolean;
}

export interface QuienMarca {
  userId: string;
  username: string | null;
}

/** ¿Esta llave la puede borrar la limpieza? Sólo bajo `levantamiento/` y sin saltos de carpeta. */
export function esLlaveBorrable(key: string | null | undefined): key is string {
  return typeof key === 'string' && key.startsWith(PREFIJO_BORRABLE) && !key.split('/').includes('..');
}

const DE_CARA: Record<string, string> = {
  frente: 'del frente', reverso: 'del reverso', lateral_izq: 'del lado izquierdo', lateral_der: 'del lado derecho', base: 'de la base',
  tabla_nutricional: 'de la tabla nutrimental', informacion: 'de la información', codigo_barras: 'del código de barras',
};

/** Lo que se le dice a quien levantó (queda en `sheet.revisiones`, como la nota de «Pedir otra foto»). */
export function notaDeRostro(caras: readonly string[]): string {
  const nombres = [...new Set(caras.map((c) => (esDetalle(c) ? 'de un detalle' : DE_CARA[c] ?? `de «${c}»`)))];
  const lista = nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
  return `Se borró la foto ${lista} porque salía la cara de una persona. Tómala otra vez sin que salga nadie.`;
}

const arreglo = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/**
 * La purga de UNA ficha, pura: qué fotos salen (las que cumplen `esObjetivo`), en qué estado queda y qué se anota.
 * `null` si la ficha no tiene ninguna de esas fotos (no se escribe nada).
 */
export function purgarFicha(
  f: FichaParaPurga, esObjetivo: (foto: FotoFicha) => boolean, ctx: { origen: OrigenRostro; por: QuienMarca | null; ahora: string },
): ResultadoPurga | null {
  const actuales = arreglo<FotoFicha>(f.photos);
  const anteriores = arreglo<FotoFicha>(f.sheet?.['fotos_anteriores']);
  const salenActuales = actuales.filter(esObjetivo);
  const salenAnteriores = anteriores.filter(esObjetivo);
  if (!salenActuales.length && !salenAnteriores.length) return null;

  const borrados: RostroBorrado[] = [...salenActuales, ...salenAnteriores]
    .filter((x) => !!x.storage_key)
    .map((x) => ({
      sha256: x.sha256 ?? null, storage_key: x.storage_key, cara: x.cara, origen: ctx.origen, por: ctx.por?.username ?? null,
      marcada_en: ctx.ahora, borrada_en: null,
      error: esLlaveBorrable(x.storage_key) ? null : `fuera de ${PREFIJO_BORRABLE}: no se borra del almacén, revisarla a mano`,
      intentos: 0,
    }));

  const volvio = salenActuales.length > 0 && ESTADOS_QUE_VUELVEN.includes(f.status);
  const sheet: Record<string, unknown> = { ...f.sheet };
  if (salenAnteriores.length) sheet['fotos_anteriores'] = anteriores.filter((x) => !esObjetivo(x));
  sheet['rostros_borrados'] = [...arreglo<RostroBorrado>(f.sheet?.['rostros_borrados']), ...borrados];
  if (volvio) {
    sheet['revisiones'] = [...arreglo<unknown>(f.sheet?.['revisiones']), {
      decision: 'recapturar', by: ctx.por?.userId ?? null, by_username: ctx.por?.username ?? QUIEN_AUTOMATICO, at: ctx.ahora,
      note: notaDeRostro(salenActuales.map((x) => x.cara)), motivo: 'rostro',
    }];
  }
  // La propuesta y la auditoría se armaron con las fotos de antes: ya no corresponden (como al guardar una lectura nueva).
  const ai_raw = salenActuales.length && f.ai_raw ? { ...f.ai_raw, propuesta: null, auditoria: null } : f.ai_raw;
  return {
    photos: salenActuales.length ? actuales.filter((x) => !esObjetivo(x)) : actuales,
    sheet, status: volvio ? 'recapturar' : f.status, ai_raw, borrados, volvio_a_captura: volvio,
  };
}

// ── SQL (exportado: la prueba unitaria revisa qué columnas toca cada escritura) ──────────────────────────────

const ARREGLO_DE = (expr: string) => `CASE WHEN jsonb_typeof(${expr}) = 'array' THEN ${expr} ELSE '[]'::jsonb END`;
const LECTURAS = `CASE WHEN jsonb_typeof(s.ai_raw->'lecturas') = 'object' THEN s.ai_raw->'lecturas' ELSE '{}'::jsonb END`;

/**
 * Las fichas del tenant que todavía guardan una foto con rostro, y cuáles son esos `sha256`. Una foto «tiene rostro»
 * si alguna lectura del tenant lo dice (los bytes son los mismos en cualquier ficha) o si una persona ya la marcó
 * (`sheet.rostros_borrados`, que puede venir de OTRA ficha con los mismos bytes). Incluye borradas y fotos anteriores:
 * el objeto sigue en el almacén aunque la ficha ya no se vea. Bindings: tenant ×3.
 */
export const FICHAS_CON_ROSTRO_SQL = `
WITH con_rostro AS (
  SELECT l.sha256
    FROM catalog.product_sheets s
   CROSS JOIN LATERAL jsonb_each(${LECTURAS}) AS l(sha256, lectura)
   WHERE s.tenant_id = ? AND s.origin = 'levantamiento'
     AND l.lectura #>> '{lectura,rostro_visible}' = 'true'
  UNION
  SELECT b->>'sha256'
    FROM catalog.product_sheets s
   CROSS JOIN LATERAL jsonb_array_elements(${ARREGLO_DE(`s.sheet->'rostros_borrados'`)}) AS b
   WHERE s.tenant_id = ? AND s.origin = 'levantamiento' AND coalesce(b->>'sha256', '') <> ''
)
SELECT s.id, array_agg(DISTINCT f->>'sha256') AS shas
  FROM catalog.product_sheets s
 CROSS JOIN LATERAL jsonb_array_elements(${ARREGLO_DE('s.photos')} || ${ARREGLO_DE(`s.sheet->'fotos_anteriores'`)}) AS f
 WHERE s.tenant_id = ? AND s.origin = 'levantamiento'
   AND f->>'sha256' IN (SELECT sha256 FROM con_rostro)
 GROUP BY s.id
 ORDER BY s.id`;

/** Fichas del tenant con alguno de esos `sha256` en `photos` o en `sheet.fotos_anteriores`. Bindings: tenant, sha256[]. */
export const FICHAS_CON_SHAS_SQL = `
SELECT DISTINCT s.id
  FROM catalog.product_sheets s
 CROSS JOIN LATERAL jsonb_array_elements(${ARREGLO_DE('s.photos')} || ${ARREGLO_DE(`s.sheet->'fotos_anteriores'`)}) AS f
 WHERE s.tenant_id = ? AND s.origin = 'levantamiento' AND f->>'sha256' = ANY(?::text[])
 ORDER BY s.id`;

/** Una ficha con candado de fila, para purgarla. Bindings: id, tenant. */
export const FICHA_PARA_PURGA_SQL = `
SELECT id, status, photos, sheet, ai_raw
  FROM catalog.product_sheets
 WHERE id = ? AND tenant_id = ? AND origin = 'levantamiento'
   FOR UPDATE`;

/**
 * Escribe la purga: SÓLO `photos`, `sheet`, `status`, `ai_raw` y la auditoría de la fila. Bindings: photos, sheet,
 * status, ai_raw, usuario (o null = el lector), nombre, id, tenant.
 */
export const ESCRIBIR_PURGA_SQL = `
UPDATE catalog.product_sheets
   SET photos = ?::jsonb, sheet = ?::jsonb, status = ?, ai_raw = ?::jsonb,
       updated_at = now(), updated_by = ?::uuid, updated_by_username = ?
 WHERE id = ? AND tenant_id = ? AND origin = 'levantamiento'`;

/** Los renglones de `sheet.rostros_borrados` que siguen sin borrarse del almacén. Bindings: tenant. */
export const BORRADOS_PENDIENTES_SQL = `
SELECT s.id, (b.orden - 1)::int AS i, b.v->>'storage_key' AS storage_key, b.v->>'marcada_en' AS marcada_en,
       coalesce((b.v->>'intentos')::int, 0) AS intentos
  FROM catalog.product_sheets s
 CROSS JOIN LATERAL jsonb_array_elements(${ARREGLO_DE(`s.sheet->'rostros_borrados'`)}) WITH ORDINALITY AS b(v, orden)
 WHERE s.tenant_id = ? AND s.origin = 'levantamiento'
   AND coalesce(b.v->>'storage_key', '') <> '' AND (b.v->>'borrada_en') IS NULL
 ORDER BY b.v->>'marcada_en', s.id, b.orden`;

/**
 * Anota el resultado de UN intento de borrado en su renglón (por posición, verificando que la llave sea la misma).
 * Toca sólo `sheet`. Bindings: i, borrada_en (o null), i, error (o null), i, i, id, tenant, i, storage_key.
 * ⚠️ `jsonb_set(x, ruta, NULL)` devuelve NULL (y `sheet` es NOT NULL): un valor nulo va como `'null'::jsonb`. Lo
 * encontró la prueba contra Postgres real; el doble en memoria no podía verlo.
 */
export const ANOTAR_BORRADO_SQL = `
UPDATE catalog.product_sheets
   SET sheet = jsonb_set(jsonb_set(jsonb_set(sheet,
         ARRAY['rostros_borrados', ?::text, 'borrada_en'], coalesce(to_jsonb(?::text), 'null'::jsonb), true),
         ARRAY['rostros_borrados', ?::text, 'error'], coalesce(to_jsonb(?::text), 'null'::jsonb), true),
         ARRAY['rostros_borrados', ?::text, 'intentos'],
         to_jsonb(coalesce((sheet #>> ARRAY['rostros_borrados', ?::text, 'intentos'])::int, 0) + 1), true)
 WHERE id = ? AND tenant_id = ? AND sheet #>> ARRAY['rostros_borrados', ?::text, 'storage_key'] = ?`;

export const SQL_ROSTROS = {
  FICHAS_CON_ROSTRO_SQL, FICHAS_CON_SHAS_SQL, FICHA_PARA_PURGA_SQL, ESCRIBIR_PURGA_SQL, BORRADOS_PENDIENTES_SQL, ANOTAR_BORRADO_SQL,
} as const;

export interface BorradoPendiente {
  id: string;
  i: number;
  storage_key: string;
  marcada_en: string | null;
  intentos: number;
}

const json = (v: unknown): Record<string, unknown> | null => {
  if (v == null) return null;
  if (typeof v === 'string') { try { return JSON.parse(v) as Record<string, unknown>; } catch { return null; } }
  return v as Record<string, unknown>;
};

/** Acceso a datos de la purga (separado: la prueba unitaria lo sustituye y la de integración lo ejerce). */
export class RepoRostros {
  async fichasConRostro(trx: Knex.Transaction, tenant: string): Promise<Array<{ id: string; shas: string[] }>> {
    const { rows } = await trx.raw(FICHAS_CON_ROSTRO_SQL, [tenant, tenant, tenant]);
    return ((rows ?? []) as Array<{ id: string; shas: string[] | null }>).map((r) => ({ id: String(r.id), shas: (r.shas ?? []).filter(Boolean) }));
  }

  async fichasConShas(trx: Knex.Transaction, tenant: string, shas: string[]): Promise<string[]> {
    if (!shas.length) return [];
    const { rows } = await trx.raw(FICHAS_CON_SHAS_SQL, [tenant, shas]);
    return ((rows ?? []) as Array<{ id: string }>).map((r) => String(r.id));
  }

  async fichaParaPurga(trx: Knex.Transaction, tenant: string, id: string): Promise<FichaParaPurga | null> {
    const { rows } = await trx.raw(FICHA_PARA_PURGA_SQL, [id, tenant]);
    const r = (rows ?? [])[0] as Record<string, unknown> | undefined;
    if (!r) return null;
    const photos = r['photos'];
    return {
      id: String(r['id']), status: String(r['status']),
      photos: (Array.isArray(photos) ? photos : (json(photos) as unknown as FotoFicha[] | null) ?? []) as FotoFicha[],
      sheet: json(r['sheet']) ?? {}, ai_raw: json(r['ai_raw']),
    };
  }

  async escribirPurga(trx: Knex.Transaction, tenant: string, id: string, p: ResultadoPurga, por: QuienMarca | null): Promise<boolean> {
    const r = await trx.raw(ESCRIBIR_PURGA_SQL, [
      JSON.stringify(p.photos), JSON.stringify(p.sheet), p.status, p.ai_raw == null ? null : JSON.stringify(p.ai_raw),
      por?.userId ?? null, por?.username ?? QUIEN_AUTOMATICO, id, tenant,
    ]);
    return Number(r?.rowCount ?? 0) === 1;
  }

  async pendientes(trx: Knex.Transaction, tenant: string): Promise<BorradoPendiente[]> {
    const { rows } = await trx.raw(BORRADOS_PENDIENTES_SQL, [tenant]);
    return ((rows ?? []) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r['id']), i: Number(r['i']), storage_key: String(r['storage_key']),
      marcada_en: (r['marcada_en'] as string | null) ?? null, intentos: Number(r['intentos'] ?? 0),
    }));
  }

  async anotar(trx: Knex.Transaction, tenant: string, p: BorradoPendiente, borradaEn: string | null, error: string | null): Promise<boolean> {
    const i = String(p.i);
    const r = await trx.raw(ANOTAR_BORRADO_SQL, [i, borradaEn, i, error, i, i, p.id, tenant, i, p.storage_key]);
    return Number(r?.rowCount ?? 0) === 1;
  }
}

/** El almacén, en lo que la purga necesita: borrar y SABER si se borró. */
export interface AlmacenBorrable {
  removeChecked(key: string): Promise<{ ok: true } | { ok: false; error: string }>;
}

export interface ResumenPurga {
  /** Fichas a las que se les quitó al menos una foto. */
  fichas: number;
  /** Fichas que volvieron a `recapturar`. */
  a_captura: number;
  /** Objetos borrados del almacén en esta pasada (confirmados). */
  borrados: number;
  /** Renglones que siguen sin borrarse al terminar (por error o por estar fuera del prefijo). */
  pendientes: number;
  /** De ésos, los que llevan más de `MINUTOS_PARA_ALARMA` (o están fuera del prefijo): el latido sale en rojo. */
  vencidos: number;
  errores: string[];
}

/**
 * Las dos mitades de la purga, sobre una función `enTenant` que abre una transacción corta con el tenant puesto
 * (`catalog.product_sheets` tiene RLS FORZADA). La usan el worker (barrido) y la bandeja (marca manual).
 */
export class PurgaRostros {
  constructor(
    private readonly enTenant: <T>(fn: (trx: Knex.Transaction) => Promise<T>) => Promise<T>,
    private readonly almacen: AlmacenBorrable,
    private readonly repo: RepoRostros = new RepoRostros(),
    private readonly ahora: () => Date = () => new Date(),
  ) {}

  /**
   * Quita de cada ficha las fotos que cumplen `esObjetivo`, cada ficha en SU transacción con candado de fila.
   * Devuelve cuántas fichas cambiaron y cuántas volvieron a captura.
   */
  async purgar(
    tenant: string, ids: readonly string[], esObjetivo: (foto: FotoFicha) => boolean, origen: OrigenRostro, por: QuienMarca | null,
  ): Promise<{ fichas: number; a_captura: number; borrados: RostroBorrado[] }> {
    let fichas = 0;
    let aCaptura = 0;
    const todos: RostroBorrado[] = [];
    for (const id of ids) {
      const r = await this.enTenant(async (trx) => {
        const f = await this.repo.fichaParaPurga(trx, tenant, id);
        if (!f) return null;
        const p = purgarFicha(f, esObjetivo, { origen, por, ahora: this.ahora().toISOString() });
        if (!p) return null;
        return (await this.repo.escribirPurga(trx, tenant, id, p, por)) ? p : null;
      });
      if (!r) continue;
      fichas++;
      if (r.volvio_a_captura) aCaptura++;
      todos.push(...r.borrados);
    }
    return { fichas, a_captura: aCaptura, borrados: todos };
  }

  /**
   * Borra del almacén lo que sigue pendiente (sólo bajo `levantamiento/`) y anota cada intento. Nunca lanza: lo que
   * falla queda pendiente, con su error, para la próxima pasada.
   */
  async borrarPendientes(tenant: string): Promise<Pick<ResumenPurga, 'borrados' | 'pendientes' | 'vencidos' | 'errores'> & { llaves_borradas: string[] }> {
    const pendientes = await this.enTenant((trx) => this.repo.pendientes(trx, tenant));
    let borrados = 0;
    const llaves: string[] = [];
    const errores: string[] = [];
    const siguen: BorradoPendiente[] = [];
    for (const p of pendientes) {
      if (!esLlaveBorrable(p.storage_key)) {
        // Fuera del prefijo: nunca se borra. Sigue pendiente a propósito (y cuenta como vencido): una persona la revisa.
        siguen.push(p);
        continue;
      }
      const r = await this.almacen.removeChecked(p.storage_key).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
      const borradaEn = r.ok ? this.ahora().toISOString() : null;
      const error = r.ok ? null : r.error.slice(0, 300);
      await this.enTenant((trx) => this.repo.anotar(trx, tenant, p, borradaEn, error)).catch((e: unknown) => {
        errores.push(`no se pudo anotar el borrado de ${p.storage_key}: ${e instanceof Error ? e.message : String(e)}`);
      });
      if (r.ok) { borrados++; llaves.push(p.storage_key); }
      else { siguen.push(p); errores.push(`no se pudo borrar ${p.storage_key}: ${error}`); }
    }
    const limite = this.ahora().getTime() - MINUTOS_PARA_ALARMA * 60_000;
    const vencidos = siguen.filter((p) => !esLlaveBorrable(p.storage_key) || !p.marcada_en || new Date(p.marcada_en).getTime() < limite).length;
    return { borrados, pendientes: siguen.length, vencidos, errores, llaves_borradas: llaves };
  }

  /** El barrido completo del worker: purga lo que las lecturas (o una marca) dicen que tiene rostro y borra lo pendiente. */
  async barrer(tenant: string): Promise<ResumenPurga> {
    const conRostro = await this.enTenant((trx) => this.repo.fichasConRostro(trx, tenant));
    const shas = new Set(conRostro.flatMap((x) => x.shas));
    const { fichas, a_captura } = await this.purgar(tenant, conRostro.map((x) => x.id), (f) => !!f.sha256 && shas.has(f.sha256), 'barrido', null);
    const { borrados, pendientes, vencidos, errores } = await this.borrarPendientes(tenant);
    return { fichas, a_captura, borrados, pendientes, vencidos, errores };
  }
}
