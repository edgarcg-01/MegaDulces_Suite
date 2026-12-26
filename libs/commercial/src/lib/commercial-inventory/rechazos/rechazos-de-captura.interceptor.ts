import { type CallHandler, type ExecutionContext, HttpException, Injectable, Logger, type NestInterceptor } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { type Observable, catchError, from, switchMap, throwError } from 'rxjs';

/** `[ICR.R6a]` Una fila por captura rechazada (bitácora: se agrega, no se edita). */
export const TABLA_RECHAZOS = 'commercial.inventory_capture_rejections';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Rechazo { status_code: number; code: string | null; message: string | null }

/** Lo que se guarda de un error: sólo los 4xx que decidió el servidor. Un 5xx no es un rechazo (ya va al log). Puro. */
export function rechazoDe(e: unknown): Rechazo | null {
  if (!(e instanceof HttpException)) return null;
  const status = e.getStatus();
  if (status < 400 || status > 499) return null;
  const r = e.getResponse() as string | { code?: unknown; message?: unknown };
  const texto = typeof r === 'string' ? r : Array.isArray(r?.message) ? r.message.join(' · ') : r?.message;
  const code = typeof r === 'object' && typeof r?.code === 'string' ? r.code.slice(0, 64) : null;
  return { status_code: status, code, message: typeof texto === 'string' && texto ? texto.slice(0, 300) : null };
}

/**
 * ⭐ `[ICR.R6a]` Guarda por qué se rechazó una captura y relanza el MISMO error: el teléfono no nota nada. Si guardarlo
 * falla (o la tabla no está), se registra y se relanza igual. ⛔ No ve lo que rechaza un guard (sesión vencida, sin
 * permiso, sin asignación): eso ocurre antes de llegar aquí.
 */
@Injectable()
export class RechazosDeCapturaInterceptor implements NestInterceptor {
  private readonly logger = new Logger(RechazosDeCapturaInterceptor.name);

  constructor(private readonly tk: TenantKnexService, private readonly tenantCtx: TenantContextService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<{ params?: { id?: string }; body?: { scan_uuid?: unknown; aisle_id?: unknown } }>();
    return next.handle().pipe(
      catchError((e: unknown) => from(this.guardar(String(req.params?.id ?? ''), req.body ?? {}, e)).pipe(switchMap(() => throwError(() => e)))),
    );
  }

  /** Nunca rechaza: un fallo al guardar no cambia la respuesta de la captura. */
  async guardar(countId: string, body: { scan_uuid?: unknown; aisle_id?: unknown }, e: unknown): Promise<void> {
    const r = rechazoDe(e);
    const uid = this.tenantCtx.get()?.userId;
    if (!r || !uid || !UUID.test(countId)) return;
    const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v) ? v : null);
    try {
      await this.tk.run(async (trx) => {
        const { rows } = (await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [TABLA_RECHAZOS])) as { rows: { ok: boolean }[] };
        if (!rows[0]?.ok) return;
        await trx(TABLA_RECHAZOS).insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          count_id: countId, user_id: uid, scan_uuid: uuid(body.scan_uuid), aisle_id: uuid(body.aisle_id),
          ...r, created_by: uid, updated_by: uid,
        });
      });
    } catch (err) {
      this.logger.warn(`[ICR.R6a] no se pudo guardar el rechazo ${r.status_code} ${r.code ?? ''}: ${(err as Error)?.message}`);
    }
  }
}
