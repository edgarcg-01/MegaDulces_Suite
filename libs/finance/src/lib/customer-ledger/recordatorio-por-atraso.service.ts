import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Knex } from 'knex';
import {
  DOMINIO_PUBLICO_SUITE, KNEX_NEW_DB, MiradaAlAviso, PgListenService, TenantContextService, TenantKnexService, latirCron,
} from '@megadulces/platform-core';
import { MAILER_PORT, referenciaDePagoDeCliente, type MailerPort } from '@megadulces/contracts';

import { CANAL_CARTERA } from './cartera-por-evento.service';
import { CustomerLedgerService } from './customer-ledger.service';
import { EstadoCuentaClienteDocument } from './estado-cuenta-cliente.document';
import {
  leerPolitica, mensajeRecordatorio, planearRecordatorios, yaEsHora,
  type CuentaVencida, type MotivoOmitido, type PoliticaRecordatorio,
} from './recordatorio-por-atraso.regla';

export const JOB_RECORDATORIO_POR_ATRASO = 'recordatorio_por_atraso';
const TABLA = 'finance.customer_payment_reminders';
/** Junta los avisos de la mañana en una pasada. */
const ESPERA_MS = 60_000;

/** Hoy y la hora, en la de México. */
function ahoraMx(): { hoy: string; hora: string } {
  const d = new Date();
  return {
    hoy: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(d),
    hora: new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(d),
  };
}

export interface PasadaRecordatorio {
  /** `true`: la pasada del día corrió completa (aunque no haya mandado nada): no se vuelve a intentar hoy. */
  hecha: boolean;
  nota: string;
  anotados: number;
  enviados: number;
  fallidos: number;
}

/**
 * `[CAU.5]` **El recordatorio por atraso: el estado de cuenta en PDF, por correo, al cliente con saldo vencido.**
 *
 *  · **Sin reloj (D5).** Escucha `cartera_sucia`, el mismo aviso que recalcula la cartera. La pasada del día corre con
 *    el primer aviso después de `CAU_RECORDATORIO_HORA_DESDE`, y sólo si el recálculo completo de hoy ya está en
 *    `analytics.receivables_refresh_runs` (si no, espera al siguiente aviso). Una vez hecha, no vuelve hasta mañana.
 *  · **Se anota antes de mandar (ley 6).** Los de hoy entran a `finance.customer_payment_reminders` en `pendiente` en una
 *    transacción; la llave por cuenta y día hace que repetir la pasada no duplique. Luego se mandan uno por uno, cada
 *    uno reclamado antes (`attempts`), y queda `enviado` o `fallido` con lo que contestó el servidor. Lo fallido no se
 *    reintenta solo.
 *  · **Nace apagado.** Sin la política completa en el secreto no sale nada (`leerPolitica`). Con
 *    `CAU_RECORDATORIO_ENSAYO_A`, todo sale a ese buzón y no al cliente.
 *  · `DISABLE_RECORDATORIO_POR_ATRASO=true` apaga el oyente. Sólo en el worker. Late en `analytics.cron_runs`.
 */
@Injectable()
export class RecordatorioPorAtrasoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecordatorioPorAtrasoService.name);
  private mirada: MiradaAlAviso | null = null;
  private baja: (() => void) | null = null;
  private avisos = 0;
  /** El día cuya pasada ya corrió completa. */
  private hechaEl: string | null = null;
  /**
   * Una pasada a la vez. La mirada no espera a la anterior y la clave cambia con cada aviso mientras la del día no esté
   * hecha: sin esto, dos pasadas se cruzaban y la segunda reclamaba un correo que la primera estaba mandando (medido el
   * 2026-12-17 en el ensayo: 51 envíos para 50 renglones).
   */
  private corriendo = false;

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly listen: PgListenService,
    private readonly ledger: CustomerLedgerService,
    private readonly doc: EstadoCuentaClienteDocument,
    @Optional() @Inject(MAILER_PORT) private readonly mailer?: MailerPort,
  ) {}

  /**
   * Lo que decide si la mirada corre: cambia con cada aviso sólo mientras la pasada de hoy no esté hecha y ya sea la
   * hora. Apagado, antes de la hora o ya hecha, es fija: los avisos del día no la despiertan.
   */
  clave(env: Record<string, string | undefined> = process.env): string {
    const pol = leerPolitica(env);
    if (!pol.ok) return 'apagado';
    const a = ahoraMx();
    if (!yaEsHora(a.hora, pol.politica)) return `${a.hoy}|antes`;
    return this.hechaEl === a.hoy ? `${a.hoy}|hecha` : `${a.hoy}|${this.avisos}`;
  }

  onModuleInit(): void {
    if (process.env.DISABLE_RECORDATORIO_POR_ATRASO === 'true') { this.logger.log('recordatorio por atraso APAGADO (DISABLE_RECORDATORIO_POR_ATRASO)'); return; }
    if (process.env.WORKER !== 'true') { this.logger.log(`no escucho ${CANAL_CARTERA} para el recordatorio: este proceso no es el worker`); return; }
    this.mirada = new MiradaAlAviso(
      ESPERA_MS,
      async () => this.clave(),
      async (cambio) => { if (cambio) await this.correr(); },
      (e) => this.logger.error(`recordatorio por atraso: la pasada falló: ${(e as Error)?.message}`),
    );
    try {
      this.baja = this.listen.escuchar(CANAL_CARTERA, () => { this.avisos++; this.mirada?.avisar(); });
      this.logger.log(`escuchando ${CANAL_CARTERA} (sin reloj): recordatorio por atraso`);
    } catch (e: unknown) {
      this.logger.error(`no se pudo escuchar ${CANAL_CARTERA}: ${(e as Error)?.message} — el recordatorio NO sale solo`);
    }
    this.mirada.avisar();
  }

  onModuleDestroy(): void {
    this.baja?.();
    this.mirada?.detener();
  }

  /** Una pasada por tenant activo; la del día queda hecha cuando todos la completan. */
  async correr(): Promise<void> {
    if (this.corriendo) return;
    this.corriendo = true;
    try {
      await this.correrUnaVez();
    } finally {
      this.corriendo = false;
    }
  }

  private async correrUnaVez(): Promise<void> {
    const hoy = ahoraMx().hoy;
    const tenants: string[] = await this.knex('public.tenants').where({ activo: true }).pluck('id');
    let todas = tenants.length > 0;
    for (const tenantId of tenants) {
      const t0 = Date.now();
      try {
        const r = await this.tenantCtx.run({ tenantId, roleName: 'system' }, () => this.pasada());
        todas = todas && r.hecha;
        this.logger.log(`recordatorio por atraso: ${r.nota}`);
        await latirCron(this.knex, {
          jobKey: JOB_RECORDATORIO_POR_ATRASO,
          label: 'Recordatorio por atraso: el estado de cuenta por correo a los clientes con saldo vencido',
          tenantId,
          rowsAffected: r.enviados,
          durationMs: Date.now() - t0,
          note: r.nota,
          ceroEsOk: 'apagado, antes de la hora, esperando el recálculo del día, o nadie que cumpla la política: la nota dice cuál',
          host: 'worker',
        });
      } catch (e: unknown) {
        todas = false;
        this.logger.error(`recordatorio por atraso (tenant ${tenantId}): la pasada falló: ${(e as Error)?.message}`);
      }
    }
    if (todas) this.hechaEl = hoy;
  }

  async pasada(env: Record<string, string | undefined> = process.env): Promise<PasadaRecordatorio> {
    const nada = (nota: string, hecha = false): PasadaRecordatorio => ({ hecha, nota, anotados: 0, enviados: 0, fallidos: 0 });
    const pol = leerPolitica(env);
    if (!pol.ok) return nada(pol.motivo);
    const a = ahoraMx();
    if (!yaEsHora(a.hora, pol.politica)) return nada(`antes de las ${pol.politica.horaDesde}`);
    if (!this.mailer?.isConfigured()) return nada('el correo de la Suite no está configurado (SMTP): no sale nada');
    const tenantId = this.tenantCtx.requireTenantId();

    const completo = await this.tk.run((trx) => trx.raw(
      `SELECT 1 FROM analytics.receivables_refresh_runs
        WHERE tenant_id = ? AND mode = 'completo' AND (created_at AT TIME ZONE 'America/Mexico_City')::date = ?::date LIMIT 1`,
      [tenantId, a.hoy]));
    if (!(completo as { rows: unknown[] }).rows.length) return nada('esperando el recálculo completo de la cartera de hoy');

    const { cuentas, nombres } = await this.cuentas(pol.politica.sucursales, a.hoy);
    const { anotados, omitidos } = await this.anotar(tenantId, cuentas, pol.politica, a.hoy);
    const { enviados, fallidos } = await this.mandar(tenantId, nombres, pol.politica, a.hoy);
    const omit = (Object.entries(omitidos) as [MotivoOmitido, number][]).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(' · ');
    const modo = pol.politica.ensayoA ? 'ENSAYO (al buzón interno) · ' : '';
    return {
      hecha: true, anotados, enviados, fallidos,
      nota: `${modo}${pol.politica.sucursales.join(',')}: ${anotados} anotados · ${enviados} enviados · ${fallidos} fallidos${omit ? ` · omitidos: ${omit}` : ''}`,
    };
  }

  /** Las cuentas de las sucursales encendidas con algo vencido: la lista de Cartera, los días y el correo de Kepler. */
  private async cuentas(sucursales: string[], hoy: string): Promise<{ cuentas: CuentaVencida[]; nombres: Map<string, string> }> {
    const cuentas: CuentaVencida[] = [];
    const nombres = new Map<string, string>();
    const k = (s: string, c: string) => `${s}|${c}`;
    const { dias, correos } = await this.tk.run(async (trx) => {
      const d = await trx.raw(
        `SELECT sucursal, cliente_code, max(?::date - vencimiento)::int AS dias
           FROM analytics.customer_receivables_current
          WHERE sucursal = ANY(?) AND cargo_abono = 'C' AND saldo_documento > 0.005 AND vencimiento < ?::date
          GROUP BY 1, 2`, [hoy, sucursales, hoy]);
      const c = await trx.raw(
        `SELECT sucursal, btrim(c2) AS cliente_code, c11 AS correo FROM kepler_ods.kdud
          WHERE sucursal = ANY(?) AND nullif(btrim(c11), '') IS NOT NULL`, [sucursales]);
      return {
        dias: new Map<string, number>((d.rows as Array<{ sucursal: string; cliente_code: string; dias: number }>).map((r) => [k(r.sucursal, r.cliente_code), Number(r.dias)])),
        correos: new Map<string, string>((c.rows as Array<{ sucursal: string; cliente_code: string; correo: string }>).map((r) => [k(r.sucursal, r.cliente_code), r.correo])),
      };
    });
    for (const s of sucursales) {
      const r = (await this.ledger.cartera({ sucursal: s, sort: 'vencido', limit: 5000 })) as {
        clientes: Array<{ sucursal: string; cliente_code: string; cliente_nombre: string; cuenta_kind: string; saldo: number; vencido: number; solo_resto_vencido: boolean }>;
      };
      for (const c of r.clientes ?? []) {
        if (!(Number(c.vencido) > 0.005)) continue;
        const llave = k(c.sucursal, c.cliente_code);
        nombres.set(llave, c.cliente_nombre || c.cliente_code);
        cuentas.push({
          sucursal: c.sucursal, cliente_code: c.cliente_code, correo: correos.get(llave) ?? null,
          vencido: Number(c.vencido), saldo: Number(c.saldo), dias: dias.get(llave) ?? 0,
          cliente_final: c.cuenta_kind === 'cliente_final', solo_resto: !!c.solo_resto_vencido,
        });
      }
    }
    return { cuentas, nombres };
  }

  /** La bandeja: los de hoy entran en `pendiente`, en una transacción; la llave por cuenta y día no deja duplicar. */
  private async anotar(tenantId: string, cuentas: CuentaVencida[], politica: PoliticaRecordatorio, hoy: string) {
    return this.tk.run(async (trx) => {
      const ensayo = !!politica.ensayoA;
      const ult = await trx.raw(
        `SELECT sucursal, cliente_code, max(reminder_date)::text AS dia FROM ${TABLA}
          WHERE tenant_id = ? AND status = 'enviado' AND rehearsal = ? GROUP BY 1, 2`, [tenantId, ensayo]);
      const ultimos = new Map<string, string>((ult.rows as Array<{ sucursal: string; cliente_code: string; dia: string }>).map((r) => [`${r.sucursal}|${r.cliente_code}`, r.dia]));
      const ya = await trx.raw(`SELECT count(*)::int AS n FROM ${TABLA} WHERE tenant_id = ? AND reminder_date = ?::date`, [tenantId, hoy]);
      const plan = planearRecordatorios(cuentas, politica, ultimos, hoy, Number(ya.rows[0]?.n ?? 0));
      let anotados = 0;
      for (const m of plan.mandar) {
        const r = await trx.raw(
          `INSERT INTO ${TABLA} (tenant_id, sucursal, cliente_code, reminder_date, email, customer_email, rehearsal, overdue_amount, max_days_overdue)
           VALUES (?, ?, ?, ?::date, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, sucursal, cliente_code, reminder_date) DO NOTHING`,
          [tenantId, m.sucursal, m.cliente_code, hoy, m.para.join(', '), m.correos_cliente.join(', '), m.ensayo, m.vencido, m.dias]);
        anotados += Number((r as { rowCount?: number }).rowCount ?? 0);
      }
      return { anotados, omitidos: plan.omitidos };
    });
  }

  /**
   * Los pendientes de hoy, uno por uno: se reclama, se arma el PDF, se manda y se anota qué pasó. El reclamo pasa
   * `attempts` de 0 a 1 y sólo gana una vez: cada renglón sale a lo más una vez, aunque dos procesos lo intenten. Uno
   * reclamado que no llegó a `enviado` ni a `fallido` (el proceso murió a la mitad) queda `pendiente` con `attempts` 1
   * y no se reintenta solo: no se sabe si el correo salió.
   */
  private async mandar(tenantId: string, nombres: Map<string, string>, politica: PoliticaRecordatorio, hoy: string) {
    const pendientes = await this.tk.run((trx) => trx(TABLA)
      .where({ tenant_id: tenantId, status: 'pendiente', attempts: 0 }).andWhereRaw('reminder_date = ?::date', [hoy])
      .orderBy('max_days_overdue', 'desc')
      .select('id', 'sucursal', 'cliente_code', 'email', 'overdue_amount', 'max_days_overdue', 'attempts')) as Array<{
        id: string; sucursal: string; cliente_code: string; email: string; overdue_amount: string; max_days_overdue: number; attempts: number;
      }>;
    let enviados = 0;
    let fallidos = 0;
    for (const p of pendientes) {
      const reclamado = await this.tk.run((trx) => trx(TABLA)
        .where({ tenant_id: tenantId, id: p.id, status: 'pendiente', attempts: 0 })
        .update({ attempts: 1, updated_at: trx.fn.now() }));
      if (!reclamado) continue;
      let error: string | null = null;
      try {
        const { pdf, nombre } = await this.doc.render(p.sucursal, p.cliente_code, DOMINIO_PUBLICO_SUITE);
        const m = mensajeRecordatorio({
          nombre: nombres.get(`${p.sucursal}|${p.cliente_code}`) ?? p.cliente_code, cliente_code: p.cliente_code,
          vencido: Number(p.overdue_amount), dias: p.max_days_overdue, referencia: referenciaDePagoDeCliente(p.sucursal, p.cliente_code),
        });
        const r = await this.mailer!.send({
          to: p.email.split(',').map((s) => s.trim()).filter(Boolean),
          subject: m.asunto, text: m.texto, html: m.html,
          fromName: 'Crédito y Cobranza · Mega Dulces', replyTo: politica.responderA ?? undefined,
          adjuntos: [{ nombre, contenido: pdf, tipo: 'application/pdf' }],
        });
        if (!r.ok) error = r.error || 'el servidor de correo no lo aceptó';
      } catch (e: unknown) {
        error = (e as Error)?.message || 'no se pudo armar el estado de cuenta';
      }
      await this.tk.run((trx) => trx(TABLA).where({ tenant_id: tenantId, id: p.id }).update(error
        ? { status: 'fallido', error: error.slice(0, 500), updated_at: trx.fn.now() }
        : { status: 'enviado', sent_at: trx.fn.now(), error: null, updated_at: trx.fn.now() }));
      if (error) fallidos++; else enviados++;
    }
    return { enviados, fallidos };
  }
}
