import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService, todayMx } from '@megadulces/platform-core';
import {
  MAX_BYTES_ESTIMADO, type IncomeForecastActivated, type IncomeForecastDraft, type IncomeForecastStatus,
  type IncomeForecastVersionRow, type IncomeForecastVersionsResponse, type IncomeUploadDay, type IncomeUploadProblem,
  type IncomeUploadResult,
} from '@megadulces/contracts';
import { esHabil } from '../payment-calendar/capacity-from-income';
import { inhabilesDe, versionVigente, type IngresoVersion } from './income-forecast.sql';
import { corta, leerLibro, masDias } from './income-upload';

const T = 'budget.income_forecasts';
const D = 'budget.income_forecast_days';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

type Cambio = { at: string; status: IncomeForecastStatus; by: string | null; note: string | null };
type Fila = IncomeForecastVersionRow & { metodo: string; parametros: Record<string, unknown>; base_forecast_id: string | null; sha: string | null };

/** «ene–abr 2027», o «dic 2026–abr 2027» si cruza de año. */
export function periodo(desde: string, hasta: string): string {
  const [a, b] = [desde, hasta].map((f) => ({ mes: MESES[Number(f.slice(5, 7)) - 1], anio: f.slice(0, 4) }));
  if (a.anio !== b.anio) return `${a.mes} ${a.anio}–${b.mes} ${b.anio}`;
  return a.mes === b.mes ? `${a.mes} ${a.anio}` : `${a.mes}–${b.mes} ${a.anio}`;
}

/**
 * ¿El archivo pega con lo que ya cubre la vigente? Entre los dos no puede quedar un día sin estimado: sin estimado no hay
 * tope, y sin tope ese día no se libera ningún pago.
 */
export function huecoContraLaVigente(desde: string, hasta: string, base: Pick<IngresoVersion, 'desde' | 'hasta'> | null): string | null {
  if (!base) return null;
  if (desde > masDias(base.hasta, 1)) {
    return `El estimado vigente llega al ${corta(base.hasta)} y el archivo empieza el ${corta(desde)}: falta del ${corta(masDias(base.hasta, 1))} al ${corta(masDias(desde, -1))}`;
  }
  if (hasta < masDias(base.desde, -1)) {
    return `El archivo termina el ${corta(hasta)} y el estimado vigente empieza el ${corta(base.desde)}: falta lo de en medio`;
  }
  return null;
}

/**
 * `[PU.22]` **Las versiones del estimado de ingresos: subir, revisar, poner vigente, regresar.**
 *
 * La ley 3 en un solo lugar: éste es el único código que mueve `status`, y cada cambio queda en `status_history`. Todo
 * pasa bajo un candado por tenant (`pg_advisory_xact_lock`), así que dos personas a la vez o un doble clic se forman: el
 * segundo encuentra lo que dejó el primero.
 *
 * ⛔ **La versión nueva conserva los días que el archivo no trae.** Los depósitos de terminal (`[CB.102.3]`) leen
 * `desde`, `hasta` y los inhábiles de la vigente: una versión que empezara en enero los dejaría sin calendario para lo
 * anterior. La mezcla se hace al SUBIR, para que Dirección apruebe exactamente lo que revisó; si la vigente cambia
 * después, el borrador ya no se puede poner vigente y lo dice.
 */
@Injectable()
export class IncomeForecastVersionsService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  /** Sustituible en pruebas: «hoy» en México. */
  protected hoy(): string { return todayMx(); }

  async listar(quien: string): Promise<IncomeForecastVersionsResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const filas = await this.filas(trx, tenantId);
      const b = filas.find((f) => f.status === 'draft');
      return {
        borrador: b ? await this.borrador(trx, tenantId, b, quien) : null,
        versiones: filas.filter((f) => f.status !== 'draft').map(publica),
        ultimo_descarte: b ? null : await this.ultimoDescarte(trx, tenantId, filas.find((f) => f.status === 'active') ?? null),
        sin_tope: await this.sinTope(trx, tenantId),
      };
    });
  }

  async subir(body: { file_base64?: string; file_name?: string; note?: string }, quien: string): Promise<IncomeUploadResult> {
    const archivo = Buffer.from(String(body?.file_base64 ?? '').replace(/^data:[^,]*,/, ''), 'base64');
    if (!archivo.length) throw new BadRequestException('No llegó ningún archivo');
    if (archivo.length > MAX_BYTES_ESTIMADO) throw new BadRequestException('El archivo pesa más de 1.4 MB. Sube un Excel con sólo la hoja del estimado');
    const lectura = await leerLibro(archivo, this.hoy());
    if (!lectura.ok) throw rechazado(lectura.problemas);

    const sha = createHash('sha256').update(archivo).digest('hex');
    const nombreArchivo = String(body.file_name ?? '').trim().slice(0, 200) || 'sin nombre.xlsx';
    const nota = String(body.note ?? '').trim().slice(0, 1000);
    const tenantId = this.tenantCtx.requireTenantId();

    return this.tk.run(async (trx) => {
      await this.candado(trx, tenantId);
      const filas = await this.filas(trx, tenantId);
      const abierto = filas.find((f) => f.status === 'draft');
      if (abierto?.sha === sha) return { borrador: await this.borrador(trx, tenantId, abierto, quien), ya_existia: true };
      if (abierto) {
        throw new ConflictException(`Ya hay un borrador por revisar: «${abierto.archivo?.nombre ?? abierto.nombre}», de ${abierto.created_by ?? 'alguien'}. Descártalo antes de subir otro`);
      }
      const base = await versionVigente(trx, tenantId);
      if (base && filas.some((f) => f.id === base.id && f.sha === sha)) throw new ConflictException('Ese mismo archivo ya es el estimado vigente');
      const hueco = huecoContraLaVigente(lectura.desde, lectura.hasta, base);
      if (hueco) throw rechazado([{ fila: null, motivo: hueco }]);

      const desde = base && base.desde < lectura.desde ? base.desde : lectura.desde;
      const hasta = base && base.hasta > lectura.hasta ? base.hasta : lectura.hasta;
      const deLaBase = inhabilesDe(base).filter((f) => f < lectura.desde || f > lectura.hasta);
      const n = Number((await trx(T).where({ tenant_id: tenantId }).count({ n: '*' }).first())?.['n'] ?? 0) + 1;
      const metodo = `Subido en «${nombreArchivo}»: del ${corta(lectura.desde)} al ${corta(lectura.hasta)}.` +
        (nota ? ` ${nota}` : '') + (base && (desde < lectura.desde || hasta > lectura.hasta) ? ` Los demás días siguen igual que en «${base.nombre}».` : '');
      const [v] = await trx(T).insert({
        tenant_id: tenantId, nombre: `Estimado ${periodo(lectura.desde, lectura.hasta)} (versión ${n})`, desde, hasta, metodo,
        parametros: JSON.stringify({ inhabiles: [...deLaBase, ...lectura.inhabiles].sort(), avisos: lectura.avisos }),
        es_vigente: false, status: 'draft', status_history: JSON.stringify([cambio('draft', quien, nota || null)]),
        source_file_name: nombreArchivo, source_file_sha256: sha, source_from: lectura.desde, source_to: lectura.hasta,
        base_forecast_id: base?.id ?? null, created_by: quien, updated_by: quien,
      }).returning('id') as { id: string }[];

      await trx(D).insert(lectura.dias.flatMap((d) => (['bancos', 'caja_general'] as const).map((canal) => ({
        tenant_id: tenantId, forecast_id: v.id, fecha: d.fecha, canal, monto: d.estimado[canal], cap_amount: d.tope[canal],
        created_by: quien, updated_by: quien,
      }))));
      if (base) {
        await trx.raw(
          `INSERT INTO ${D} (tenant_id, forecast_id, fecha, canal, monto, cap_amount, created_by, updated_by)
           SELECT tenant_id, ?::uuid, fecha, canal, monto, cap_amount, ?, ? FROM ${D}
            WHERE tenant_id = ? AND forecast_id = ?::uuid AND fecha NOT BETWEEN ?::date AND ?::date`,
          [v.id, quien, quien, tenantId, base.id, lectura.desde, lectura.hasta]);
      }
      await this.comprobar(trx, tenantId, v.id, lectura.dias, base);

      const fila = (await this.filas(trx, tenantId)).find((f) => f.id === v.id);
      if (!fila) throw new Error('[PU.22] el borrador recién guardado no se puede leer');
      return { borrador: await this.borrador(trx, tenantId, fila, quien), ya_existia: false };
    });
  }

  /** Pone vigente un borrador, o regresa a una versión reemplazada (pide el porqué). */
  async activar(id: string, motivo: string | undefined, quien: string): Promise<IncomeForecastActivated> {
    const tenantId = this.tenantCtx.requireTenantId();
    const nota = String(motivo ?? '').trim().slice(0, 500) || null;
    return this.tk.run(async (trx) => {
      await this.candado(trx, tenantId);
      const filas = await this.filas(trx, tenantId);
      const v = await this.una(trx, tenantId, id, filas);
      const vigente = filas.find((f) => f.status === 'active') ?? null;
      if (v.status === 'active') return { version: publica(v), ya_estaba: true, reemplazo_a: null };
      if (v.status === 'draft') {
        if (v.created_by && v.created_by === quien) throw new ForbiddenException('Lo subiste tú: lo tiene que poner vigente otra persona');
        const no = bloqueo(v, vigente);
        if (no) throw new ConflictException(no);
      } else if (!nota) {
        throw new BadRequestException('Escribe por qué se regresa a una versión anterior');
      }
      if (vigente) await this.mover(trx, tenantId, vigente.id, 'replaced', quien, `La reemplazó «${v.nombre}»`);
      await this.mover(trx, tenantId, v.id, 'active', quien, nota);
      const despues = (await this.filas(trx, tenantId)).find((f) => f.id === v.id);
      if (!despues || despues.status !== 'active') throw new Error('[PU.22] la versión no quedó vigente');
      return { version: publica(despues), ya_estaba: false, reemplazo_a: vigente?.nombre ?? null };
    });
  }

  async descartar(id: string, motivo: string | undefined, quien: string): Promise<{ id: string; status: 'discarded' }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const nota = String(motivo ?? '').trim().slice(0, 500);
    if (!nota) throw new BadRequestException('Escribe por qué se descarta');
    return this.tk.run(async (trx) => {
      await this.candado(trx, tenantId);
      const v = await this.una(trx, tenantId, id, await this.filas(trx, tenantId));
      if (v.status !== 'draft') throw new ConflictException('Sólo se descarta un borrador: esta versión ya estuvo vigente');
      await this.mover(trx, tenantId, v.id, 'discarded', quien, nota);
      return { id: v.id, status: 'discarded' as const };
    });
  }

  // ── adentro ──────────────────────────────────────────────────────────────────────────────────────────────

  private async candado(trx: Knex.Transaction, tenantId: string): Promise<void> {
    await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))`, [T, tenantId]);
  }

  private async mover(trx: Knex.Transaction, tenantId: string, id: string, status: IncomeForecastStatus, quien: string, nota: string | null): Promise<void> {
    const n = await trx(T).where({ tenant_id: tenantId, id }).update({
      status, es_vigente: status === 'active', updated_by: quien, updated_at: trx.fn.now(),
      status_history: trx.raw('status_history || ?::jsonb', [JSON.stringify([cambio(status, quien, nota)])]),
    });
    if (n !== 1) throw new Error(`[PU.22] el cambio de estado tocó ${n} renglones`);
  }

  private async una(trx: Knex.Transaction, tenantId: string, id: string, filas: Fila[]): Promise<Fila> {
    if (!UUID.test(id)) throw new NotFoundException('No existe esa versión del estimado');
    const v = filas.find((f) => f.id === id);
    if (v) return v;
    const d = await trx(T).where({ tenant_id: tenantId, id, status: 'discarded' }).first('id');
    if (d) throw new ConflictException('Ese borrador ya se descartó: vuelve a subir el archivo');
    throw new NotFoundException('No existe esa versión del estimado');
  }

  /** Todas menos las descartadas. Primero el borrador, luego la vigente, luego las anteriores de nueva a vieja. */
  private async filas(trx: Knex.Transaction, tenantId: string): Promise<Fila[]> {
    const { rows } = await trx.raw(
      `SELECT v.id, v.nombre, v.status, v.metodo, v.parametros, v.status_history, v.base_forecast_id,
              to_char(v.desde, 'YYYY-MM-DD') AS desde, to_char(v.hasta, 'YYYY-MM-DD') AS hasta,
              v.source_file_name, v.source_file_sha256, to_char(v.source_from, 'YYYY-MM-DD') AS source_from,
              to_char(v.source_to, 'YYYY-MM-DD') AS source_to, v.created_by, v.created_at,
              coalesce(t.total, 0) AS total, coalesce(t.tope, 0) AS tope
         FROM ${T} v
         LEFT JOIN LATERAL (
           SELECT sum(d.monto) AS total, sum(coalesce(d.cap_amount, d.monto)) AS tope FROM ${D} d
            WHERE d.tenant_id = v.tenant_id AND d.forecast_id = v.id
              AND (v.source_from IS NULL OR d.fecha BETWEEN v.source_from AND v.source_to)) t ON true
        WHERE v.tenant_id = ? AND v.status <> 'discarded'
        ORDER BY (v.status = 'draft') DESC, v.es_vigente DESC, v.created_at DESC`, [tenantId]);
    return (rows as Record<string, unknown>[]).map((r) => {
      const h = (Array.isArray(r['status_history']) ? r['status_history'] : []) as Cambio[];
      const u = h[h.length - 1];
      return {
        id: String(r['id']), nombre: String(r['nombre']), status: r['status'] as IncomeForecastStatus,
        desde: String(r['desde']), hasta: String(r['hasta']),
        archivo: r['source_from'] ? { nombre: String(r['source_file_name'] ?? ''), desde: String(r['source_from']), hasta: String(r['source_to']) } : null,
        total: Number(r['total']), total_tope: Number(r['tope']),
        created_by: (r['created_by'] as string | null) ?? null, created_at: new Date(r['created_at'] as string).toISOString(),
        ultimo_cambio: u ? { by: u.by ?? null, at: new Date(u.at).toISOString(), note: u.note ?? null } : null,
        metodo: String(r['metodo'] ?? ''), parametros: (r['parametros'] as Record<string, unknown>) ?? {},
        base_forecast_id: (r['base_forecast_id'] as string | null) ?? null, sha: (r['source_file_sha256'] as string | null) ?? null,
      };
    });
  }

  /** Sólo si nadie ha puesto otra vigente después: de ahí en adelante ya es historia. */
  private async ultimoDescarte(trx: Knex.Transaction, tenantId: string, vigente: Fila | null): Promise<IncomeForecastVersionsResponse['ultimo_descarte']> {
    const d = await trx(T).where({ tenant_id: tenantId, status: 'discarded' }).orderBy('updated_at', 'desc').first('source_file_name', 'status_history') as
      { source_file_name: string | null; status_history: Cambio[] } | undefined;
    const u = d?.status_history[d.status_history.length - 1];
    if (!d || !u || (vigente?.ultimo_cambio && u.at < vigente.ultimo_cambio.at)) return null;
    return { archivo: d.source_file_name ?? 'sin nombre.xlsx', by: u.by, at: u.at, note: u.note };
  }

  /** Sin tope no se libera ningún pago ese día: se cuentan los hábiles que la vigente ya cubre y nadie ha confirmado. */
  private async sinTope(trx: Knex.Transaction, tenantId: string): Promise<IncomeForecastVersionsResponse['sin_tope']> {
    const v = await versionVigente(trx, tenantId);
    const desde = v && v.desde > this.hoy() ? v.desde : this.hoy();
    if (!v || v.hasta < desde) return null;
    const con = new Set((await trx('budget.daily_capacity').where({ tenant_id: tenantId }).whereBetween('capacity_date', [desde, v.hasta])
      .select(trx.raw(`to_char(capacity_date, 'YYYY-MM-DD') AS f`)) as { f: string }[]).map((r) => r.f));
    const inh = new Set(inhabilesDe(v));
    const faltan: string[] = [];
    for (let f = desde; f <= v.hasta; f = masDias(f, 1)) {
      if (!con.has(f) && esHabil({ fecha: f, dia_semana: new Date(`${f}T12:00:00Z`).getUTCDay() }, inh)) faltan.push(f);
    }
    return faltan.length ? { dias: faltan.length, desde: faltan[0], hasta: faltan[faltan.length - 1] } : null;
  }

  private async borrador(trx: Knex.Transaction, tenantId: string, v: Fila, quien: string): Promise<IncomeForecastDraft> {
    const inh = new Set(inhabilesDe({ parametros: v.parametros } as IngresoVersion));
    const { rows } = await trx.raw(
      `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha,
              sum(monto) FILTER (WHERE canal = 'bancos') AS eb, sum(monto) FILTER (WHERE canal = 'caja_general') AS ec,
              sum(cap_amount) FILTER (WHERE canal = 'bancos') AS tb, sum(cap_amount) FILTER (WHERE canal = 'caja_general') AS tc
         FROM ${D} WHERE tenant_id = ? AND forecast_id = ?::uuid AND fecha BETWEEN ?::date AND ?::date GROUP BY 1 ORDER BY 1`,
      [tenantId, v.id, v.archivo?.desde ?? v.desde, v.archivo?.hasta ?? v.hasta]);
    const dias: IncomeUploadDay[] = (rows as Record<string, unknown>[]).map((r) => ({
      fecha: String(r['fecha']), inhabil: inh.has(String(r['fecha'])),
      estimado: { bancos: Number(r['eb'] ?? 0), caja_general: Number(r['ec'] ?? 0) },
      tope: { bancos: Number(r['tb'] ?? 0), caja_general: Number(r['tc'] ?? 0) },
    }));
    const vigente = await versionVigente(trx, tenantId);
    let conserva: IncomeForecastDraft['conserva'] = null;
    if (v.base_forecast_id && v.archivo) {
      // Dos tramos y no «del primero al último»: si el archivo corrige sólo febrero, lo que se conserva queda a los dos lados.
      const { rows: tr } = await trx.raw(
        `SELECT count(DISTINCT d.fecha)::int AS n, to_char(min(d.fecha), 'YYYY-MM-DD') AS desde, to_char(max(d.fecha), 'YYYY-MM-DD') AS hasta,
                (SELECT b.nombre FROM ${T} b WHERE b.tenant_id = ? AND b.id = ?::uuid) AS version
           FROM ${D} d WHERE d.tenant_id = ? AND d.forecast_id = ?::uuid AND d.fecha NOT BETWEEN ?::date AND ?::date
          GROUP BY (d.fecha > ?::date) ORDER BY 2`,
        [tenantId, v.base_forecast_id, tenantId, v.id, v.archivo.desde, v.archivo.hasta, v.archivo.hasta]) as { rows: { n: number; desde: string; hasta: string; version: string | null }[] };
      if (tr.length) conserva = { version: tr[0].version ?? '', dias: tr.reduce((s, c) => s + c.n, 0), tramos: tr.map((c) => ({ desde: c.desde, hasta: c.hasta })) };
    }
    const avisos = v.parametros['avisos'];
    return {
      ...publica(v), metodo: v.metodo, dias, conserva,
      avisos: Array.isArray(avisos) ? avisos.filter((a): a is string => typeof a === 'string') : [],
      bloqueado_porque: bloqueo(v, vigente),
      lo_subiste_tu: !!v.created_by && v.created_by === quien,
    };
  }

  /**
   * Ley 4: lo guardado se vuelve a leer de la base y tiene que dar lo del archivo, día por día, más los renglones que se
   * conservan. Si no, se deshace todo.
   */
  private async comprobar(trx: Knex.Transaction, tenantId: string, id: string, dias: IncomeUploadDay[], base: IngresoVersion | null): Promise<void> {
    const cent = (x: number) => Math.round(x * 100);
    const { rows } = await trx.raw(
      `SELECT to_char(fecha, 'YYYY-MM-DD') || '|' || canal AS k, monto, cap_amount FROM ${D} WHERE tenant_id = ? AND forecast_id = ?::uuid`, [tenantId, id]);
    const hay = new Map((rows as { k: string; monto: string; cap_amount: string | null }[]).map((r) => [r.k, r]));
    for (const d of dias) {
      for (const canal of ['bancos', 'caja_general'] as const) {
        const r = hay.get(`${d.fecha}|${canal}`);
        if (!r || cent(Number(r.monto)) !== cent(d.estimado[canal]) || cent(Number(r.cap_amount)) !== cent(d.tope[canal])) {
          throw new Error(`[PU.22] ${d.fecha} ${canal} no se guardó como venía en el archivo`);
        }
      }
    }
    let deLaBase = 0;
    if (base) {
      const { rows: [c] } = await trx.raw(
        `SELECT count(*)::int AS n FROM ${D} WHERE tenant_id = ? AND forecast_id = ?::uuid AND fecha NOT BETWEEN ?::date AND ?::date`,
        [tenantId, base.id, dias[0].fecha, dias[dias.length - 1].fecha]);
      deLaBase = Number(c.n);
    }
    if (hay.size !== dias.length * 2 + deLaBase) throw new Error(`[PU.22] se guardaron ${hay.size} renglones y tenían que ser ${dias.length * 2 + deLaBase}`);
  }
}

const cambio = (status: IncomeForecastStatus, by: string, note: string | null): Cambio => ({ at: new Date().toISOString(), status, by, note });

/** Un borrador se armó sobre una vigente: si ya es otra, lo que se conserva dejó de ser lo vigente. */
function bloqueo(v: Pick<Fila, 'base_forecast_id'>, vigente: { id: string; nombre: string } | null): string | null {
  return (v.base_forecast_id ?? null) === (vigente?.id ?? null) ? null
    : `El estimado vigente cambió después de subir este archivo (ahora es «${vigente?.nombre ?? 'ninguno'}»). Descarta el borrador y vuelve a subirlo`;
}

function publica(f: Fila): IncomeForecastVersionRow {
  const { metodo: _m, parametros: _p, base_forecast_id: _b, sha: _s, ...v } = f;
  return v;
}

function rechazado(problemas: IncomeUploadProblem[]): BadRequestException {
  return new BadRequestException({
    message: problemas.length === 1 ? 'El archivo tiene un error y no se guardó' : `El archivo tiene ${problemas.length} errores y no se guardó`,
    problemas,
  });
}
