import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { MAILER_PORT, armarAvisoAutomatico, destinatariosDelAviso } from '@megadulces/contracts';
import type { MailerPort, PedidoAutorizadoSolo, PersonaDeCredito } from '@megadulces/contracts';
import { TenantKnexService } from '@megadulces/platform-core';

/**
 * `[GP.A.3.c]` **Avisarle a Crédito y cobranza cada pedido que la Suite autorizó sola.**
 *
 * ── Por qué este servicio existe, en una línea ─────────────────────────────────────────────────────
 * Un pedido que pasa solo y que nadie mira **es peor que uno que no pasó**: el crédito se movió y el
 * área que responde por él no se enteró. El aviso es la mitad del motor automático, no un adorno.
 *
 * ── Dos canales, y el principal NO es el correo ────────────────────────────────────────────────────
 * ⭐ Medido en prod el 2026-12-03: de las **13 personas** que pueden autorizar pedidos, **11 no tienen
 * correo capturado** — y **las dos de `credito_cobranza` son dos de esas 11**. Un aviso sólo por correo
 * entregaría **cero** a quien le toca, y el tablero lo pintaría como entregado. Entonces:
 *
 *  1. **La pantalla** (`GET …/automaticos`) — la entrega que SIEMPRE ocurre: la fila existe desde que
 *     se autorizó, no depende de que nadie tenga correo ni de que el SMTP esté arriba, y no se evapora
 *     si en ese segundo nadie tenía la pantalla abierta (el defecto que fundó `[VEC.4]`).
 *  2. **El correo** — a quien sí tiene, más los de `AVISO_AUTORIZACION_CORREOS` (parámetro
 *     configurable: así se le avisa a Crédito y cobranza HOY, sin esperar a que alguien capture los 11).
 *
 * ⛔ **Lo que no se pudo entregar se escribe, no se calla** (ADR-053): `aviso_resultado` guarda a
 * cuántos salió, a quién no se le pudo mandar por no tener correo, y el error del SMTP si lo hubo.
 * «Sin destinatarios» queda como `omitido`, nunca como enviado.
 *
 * ⛔ **Nunca lanza.** Un aviso que falla no puede tumbar el carril que autorizó el pedido: el pedido ya
 * pasó, y perder el aviso es malo pero perder la pasada es peor.
 */
@Injectable()
export class AvisoAutorizacionAutomaticaService {
  private readonly logger = new Logger(AvisoAutorizacionAutomaticaService.name);

  constructor(
    private readonly tk: TenantKnexService,
    @Optional() @Inject(MAILER_PORT) private readonly mailer?: MailerPort,
  ) {}

  /** Los correos sueltos del parámetro, ya partidos. Vacío = sólo la gente con correo capturado. */
  protected get correosExtra(): string[] {
    return String(process.env['AVISO_AUTORIZACION_CORREOS'] ?? '').split(/[;,]/).map((s) => s.trim()).filter(Boolean);
  }

  /** La liga a la pantalla, para que el correo no termine en «búscalo tú». */
  protected get liga(): string | undefined {
    const base = String(process.env['SUITE_PUBLIC_URL'] ?? '').replace(/\/+$/, '');
    return base ? `${base}/finanzas/por-autorizar` : undefined;
  }

  /**
   * Manda el aviso de lo que todavía no se avisó. Devuelve cuántos pedidos cubrió.
   *
   * Se llama **después** de una pasada del carril, pero no depende de ella: si el correo se cayó, la
   * pasada siguiente recoge lo pendiente sola, porque el pendiente está en la base (`avisado_at IS NULL`)
   * y no en la memoria del proceso.
   */
  async avisarPendientes(): Promise<number> {
    try {
      const pedidos = await this.tk.run((trx) => this.sinAvisar(trx));
      if (!pedidos.length) return 0;
      const resultado = await this.entregar(pedidos);
      await this.tk.run((trx) => trx.raw(MARCAR_AVISADOS, [JSON.stringify(resultado), pedidos.map((p) => p.id)]));
      return pedidos.length;
    } catch (e: unknown) {
      this.logger.error(`[GP.A.3.c] el aviso a Crédito y cobranza falló: ${(e as Error)?.message} — se reintenta en la próxima pasada`);
      return 0;
    }
  }

  /** El correo. Devuelve lo que PASÓ, no lo que se quiso: va tal cual a `aviso_resultado`. */
  private async entregar(pedidos: PedidoAutorizadoSolo[]): Promise<Record<string, unknown>> {
    const gente = await this.tk.run((trx) => this.quienPuedeAutorizar(trx));
    const { correos, sin_correo } = destinatariosDelAviso(gente, this.correosExtra);
    const base = { pedidos: pedidos.length, sin_correo, pantalla: 'entregado' as const };

    if (!this.mailer?.isConfigured()) {
      return { ...base, correo: 'omitido', motivo: 'el correo saliente está apagado (falta SMTP_HOST/USER/PASS)' };
    }
    if (!correos.length) {
      return { ...base, correo: 'omitido', motivo: `nadie de los que pueden autorizar tiene correo capturado (${sin_correo.length} persona(s)) y AVISO_AUTORIZACION_CORREOS está vacío` };
    }
    const { asunto, texto, html } = armarAvisoAutomatico(pedidos, this.liga);
    const r = await this.mailer.send({ to: correos, subject: asunto, text: texto, html });
    if (!r.ok) {
      this.logger.warn(`[GP.A.3.c] el correo NO salió (${r.error}); la banda de la pantalla sigue siendo la entrega`);
      return { ...base, correo: 'fallo', motivo: r.error ?? 'sin motivo', destinatarios: correos };
    }
    this.logger.log(`[GP.A.3.c] avisados ${pedidos.length} pedido(s) automático(s) a ${correos.length} correo(s)`);
    return { ...base, correo: 'enviado', destinatarios: correos };
  }

  /** Lo que la banda de la pantalla pinta: lo que pasó solo y nadie acusó todavía. */
  async sinVer(limite = 50): Promise<PedidoAutorizadoSolo[]> {
    const lim = Math.min(Math.max(Number(limite) || 50, 1), 200);
    return this.tk.run(async (trx) => this.leer(trx, 'a.visto_at IS NULL', lim));
  }

  /**
   * El acuse. **Marca todo lo que esa persona tenía sin ver**, no un renglón: lo que acusa es «ya los
   * miré», y pedir un clic por pedido sería hacerle contar lo que ya contó el sistema.
   */
  async marcarVisto(usuario: string, ids?: string[]): Promise<{ vistos: number }> {
    const n = await this.tk.run(async (trx) => {
      const q = trx('finance.order_authorizations')
        .where({ automatica: true })
        .whereNull('visto_at')
        .update({ visto_at: trx.fn.now(), visto_by: usuario, updated_by: usuario, updated_at: trx.fn.now() });
      if (ids?.length) q.whereIn('id', ids);
      return q;
    });
    return { vistos: Number(n) || 0 };
  }

  /** Quién puede autorizar pedidos. ⛔ El permiso llega por TRES vías; las tres se miran. */
  private async quienPuedeAutorizar(trx: Knex.Transaction): Promise<PersonaDeCredito[]> {
    const { rows } = await trx.raw(QUIEN_PUEDE_SQL);
    return (rows as Array<Record<string, unknown>>).map((r) => ({
      username: String(r['username']),
      nombre: r['nombre'] == null ? null : String(r['nombre']),
      email: r['email'] == null ? null : String(r['email']),
    }));
  }

  private async sinAvisar(trx: Knex.Transaction): Promise<PedidoAutorizadoSolo[]> {
    return this.leer(trx, 'a.avisado_at IS NULL', 100);
  }

  private async leer(trx: Knex.Transaction, filtro: string, limite: number): Promise<PedidoAutorizadoSolo[]> {
    const { rows } = await trx.raw(LEER_SQL.replace('__FILTRO__', filtro), [limite]);
    return (rows as Array<Record<string, unknown>>).map((r) => ({
      id: String(r['id']),
      sucursal: String(r['sucursal']),
      serie: Number(r['serie']),
      folio: String(r['folio']),
      cliente: String(r['cliente']),
      cliente_nombre: r['cliente_nombre'] == null ? null : String(r['cliente_nombre']).trim(),
      importe_con_iva: Number(r['importe_con_iva']),
      cuando: new Date(r['cuando'] as string).toISOString(),
      limite: r['limite'] == null ? null : Number(r['limite']),
      comprometido: r['comprometido'] == null ? null : Number(r['comprometido']),
      estado: String(r['estado']),
      avisado_at: r['avisado_at'] == null ? null : new Date(r['avisado_at'] as string).toISOString(),
      visto_at: r['visto_at'] == null ? null : new Date(r['visto_at'] as string).toISOString(),
      visto_by: r['visto_by'] == null ? null : String(r['visto_by']),
    }));
  }
}

/**
 * ⛔ Sólo lo que de verdad PASÓ en Kepler (`escrito` / `ya_estaba`). Un intento que el ERP rechazó no se
 * avisa como autorizado: el pedido sigue detenido y decir lo contrario es el peor aviso posible.
 *
 * El nombre del cliente y el límite **se derivan al leer** del mismo `kdud` que vio la regla, en vez de
 * copiarse a la bitácora: una copia envejecería y el aviso diría una cosa y el ERP otra (`[VEC.4]`).
 * Lo que sí sale de `regla` es la **foto del momento de decidir** — contra ese límite pasó, no contra
 * el de hoy.
 */
export const LEER_SQL = `
  SELECT a.id, a.sucursal, a.serie, a.folio, a.cliente_code AS cliente, a.importe AS importe_con_iva,
         a.created_at AS cuando, a.estado, a.avisado_at, a.visto_at, a.visto_by,
         u.c3 AS cliente_nombre,
         (a.regla #>> '{numeros,limite}')::numeric AS limite,
         coalesce((a.regla #>> '{numeros,por_cobrar_kepler}')::numeric, 0)
           + coalesce((a.regla #>> '{numeros,otros_pedidos}')::numeric, 0) AS comprometido
    FROM finance.order_authorizations a
    LEFT JOIN LATERAL (SELECT k.c3 FROM kepler_ods.kdud k
                        WHERE k.sucursal = a.sucursal AND btrim(k.c2) = a.cliente_code LIMIT 1) u ON true
   WHERE a.automatica = true AND a.accion = 'autorizar' AND a.estado IN ('escrito', 'ya_estaba')
     AND __FILTRO__
   ORDER BY a.created_at DESC
   LIMIT ?`;

/** Se marca DESPUÉS de intentar, con lo que pasó. Nunca antes: eso sería marcar la intención. */
export const MARCAR_AVISADOS = `
  UPDATE finance.order_authorizations
     SET avisado_at = now(), aviso_resultado = ?::jsonb, updated_at = now()
   WHERE id = ANY(?) AND avisado_at IS NULL`;

/**
 * ⛔ El permiso llega por **tres vías** y las tres cuentan: el rol de la ficha (`users.role_name`), los
 * roles extra (`user_roles`) y el permiso puesto a la persona (`user_permissions`, que además puede
 * **quitarlo**). Mirar sólo `users.role_name` deja gente fuera del aviso sin que nada lo diga.
 *
 * ⛔ `permissions -> 'CLAVE'` y NO el operador `?` de JSONB: knex no lo escapa (42P18).
 */
export const QUIEN_PUEDE_SQL = `
  WITH puede_rol AS (
    SELECT lower(role_name) AS rn FROM identity.role_permissions
     WHERE tenant_id = public.current_tenant_id()
       AND (permissions -> 'FINANCE_PEDIDOS_AUTORIZAR')::text = 'true'
  ), roles AS (
    SELECT u.id, lower(u.role_name) AS rn FROM identity.users u WHERE u.tenant_id = public.current_tenant_id()
    UNION
    SELECT ur.user_id, lower(ur.role_name) FROM identity.user_roles ur WHERE ur.tenant_id = public.current_tenant_id()
  ), ov AS (
    SELECT user_id, allow FROM identity.user_permissions
     WHERE tenant_id = public.current_tenant_id() AND permission_key = 'FINANCE_PEDIDOS_AUTORIZAR'
  )
  SELECT DISTINCT u.username, u.nombre, u.email
    FROM identity.users u
    LEFT JOIN roles r ON r.id = u.id
    LEFT JOIN ov ON ov.user_id = u.id
   WHERE u.tenant_id = public.current_tenant_id() AND u.deleted_at IS NULL
     AND coalesce(ov.allow, EXISTS (SELECT 1 FROM puede_rol p WHERE p.rn = r.rn)) = true
   ORDER BY u.username`;
