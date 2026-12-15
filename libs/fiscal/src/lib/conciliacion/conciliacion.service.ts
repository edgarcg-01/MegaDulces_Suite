import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Knex } from 'knex';
import { TenantKnexService, TenantContextService } from '@megadulces/platform-core';
import { FINANCE_FINDINGS_SINK_PORT, FinanceFindingsSinkPort, FinanceFindingInput, FinanceRuleInput } from '@megadulces/contracts';
import type { FiscalFacturaSinRepDto, FiscalProveedorRepDto } from '@megadulces/contracts';
import { RepPorReclamarService } from './rep-por-reclamar.service';

export interface ConciliacionFilters {
  rol?: string; from?: string; to?: string; emisor_rfc?: string;
  limit?: number; offset?: number;
}

/** Umbral de días tras el cual una PPD sin REP se considera vencida (REP debe
 *  emitirse a más tardar el día 5 del mes siguiente al pago). */
const DIAS_REP_VENCIDO = 40;

/**
 * FISCAL.5.1 — Conciliación PUE/PPD ↔ REP (complementos de pago).
 *
 * Sobre fiscal.cfdis + fiscal.cfdi_payment_links (deterministas, sin LLM):
 *  - saldo insoluto por factura PPD = total − Σ ImpPagado de sus REP.
 *  - PPD sin ningún REP (riesgo de no deducibilidad / IVA no acreditable).
 * Empuja hallazgos a la bandeja de Maat vía FINANCE_FINDINGS_SINK_PORT.
 */
@Injectable()
export class ConciliacionService {
  private readonly logger = new Logger(ConciliacionService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly repPorReclamar: RepPorReclamarService,
    @Optional() @Inject(FINANCE_FINDINGS_SINK_PORT) private readonly sink?: FinanceFindingsSinkPort,
  ) {}

  /** Facturas PPD con pagos parciales y saldo pendiente. */
  async saldoInsoluto(f: ConciliacionFilters) {
    const limit = Math.min(Number(f.limit) || 100, 1000);
    return this.tk.run(async (trx) =>
      this.ppdBase(trx, f).havingRaw('c.total - COALESCE(SUM(l.imp_pagado),0) > 0.01')
        .orderByRaw('c.total - COALESCE(SUM(l.imp_pagado),0) DESC').limit(limit).offset(Number(f.offset) || 0));
  }

  /** Facturas PPD sin ningún complemento de pago (REP). */
  async ppdSinRep(f: ConciliacionFilters) {
    const limit = Math.min(Number(f.limit) || 100, 1000);
    return this.tk.run(async (trx) =>
      this.ppdBase(trx, f).havingRaw('COUNT(l.id) = 0')
        .orderBy('c.fecha', 'asc').limit(limit).offset(Number(f.offset) || 0));
  }

  /** Resumen de conciliación del rango. */
  async stats(f: ConciliacionFilters) {
    return this.tk.run(async (trx) => {
      const inner = this.ppdBase(trx, f).as('t');
      const [row] = await trx
        .select(
          trx.raw('COUNT(*)::int as ppd_total'),
          trx.raw('COUNT(*) FILTER (WHERE t.num_pagos = 0)::int as ppd_sin_rep'),
          trx.raw('COUNT(*) FILTER (WHERE t.saldo > 0.01)::int as con_saldo'),
          trx.raw('COALESCE(SUM(t.saldo),0) as saldo_total'),
          trx.raw('COALESCE(SUM(t.total),0) as monto_total'),
        )
        .from(inner);
      return {
        ppd_total: Number(row?.ppd_total ?? 0),
        ppd_sin_rep: Number(row?.ppd_sin_rep ?? 0),
        con_saldo: Number(row?.con_saldo ?? 0),
        saldo_total: Number(row?.saldo_total ?? 0),
        monto_total: Number(row?.monto_total ?? 0),
      };
    });
  }

  /** Escaneo del tenant actual → hallazgos a Maat (PPD sin REP + saldo insoluto vencido). */
  scanCurrent() {
    return this.scanForTenant(this.tenantCtx.requireTenantId());
  }

  async scanForTenant(tenantId: string): Promise<{ pushed: number; inserted: number; skipped: number }> {
    if (!this.sink) { this.logger.debug('FINANCE_FINDINGS_SINK_PORT no ligado — scan no-op.'); return { pushed: 0, inserted: 0, skipped: 0 }; }

    // ⛔ `[CPAG.3]` Las RECIBIDAS sin ningún REP ya no salen de aquí: la regla vieja las daba por vencidas a 40 días de la
    // factura, pagadas o no. Van por la lista de `[PGP.259]` («REP por reclamar»), abajo, con la regla del pago en Kepler
    // y las dos fuentes del complemento: Maat marca las mismas vencidas que ve Contabilidad. Emitidas y saldo insoluto
    // siguen igual (D8, D9).
    const rows = await this.tk.run(tenantId, async (trx) =>
      this.ppdBase(trx, {})
        .havingRaw(`c.fecha < (now() - interval '${DIAS_REP_VENCIDO} days') AND (COUNT(l.id) = 0 OR c.total - COALESCE(SUM(l.imp_pagado),0) > 0.01)`)
        .havingRaw(`NOT (c.rol = 'recibidas' AND COUNT(l.id) = 0)`));
    // Si la lista de las recibidas falla (una fuente que falta, un tiempo agotado), se dice en el registro y las emitidas
    // y el saldo insoluto se empujan igual: una no tumba a las otras.
    let vencidas: FiscalProveedorRepDto[] = [];
    try {
      vencidas = (await this.repPorReclamar.listaDelTenant(tenantId)).proveedores;
    } catch (e: unknown) {
      this.logger.error(`conciliación tenant ${tenantId}: NO se leyeron los REP por reclamar de las recibidas (PGP.259): ${e instanceof Error ? e.message : String(e)}`);
    }

    const findings: FinanceFindingInput[] = [];
    const rules = new Map<string, FinanceRuleInput>();
    const rSinRep: FinanceRuleInput = { rule_key: 'ppd_sin_rep', nombre: 'Factura PPD sin complemento de pago (REP)', descripcion: 'Recibidas: CFDI PPD que Kepler ya pagó, sin complemento en la descarga del SAT ni en ContPAQi después del día 5 del mes siguiente al primer pago (la lista «REP por reclamar» de Conciliación); sin él no se acredita el IVA. Emitidas: CFDI PPD sin ningún REP a 40 días de la factura.', clase: 'riesgo' };
    const rSaldo: FinanceRuleInput = { rule_key: 'ppd_saldo_insoluto', nombre: 'Factura PPD con saldo insoluto', descripcion: 'CFDI PPD con pagos parciales pero saldo pendiente de liquidar/complementar.', clase: 'riesgo' };

    for (const p of vencidas) {
      for (const f of p.facturas) {
        if (f.estado !== 'vencida') continue;
        rules.set(rSinRep.rule_key, rSinRep);
        findings.push(this.hallazgoRepVencido(p, f));
      }
    }

    for (const r of rows as any[]) {
      const total = Number(r.total || 0), pagado = Number(r.pagado || 0), saldo = Number(r.saldo || 0);
      const sinRep = Number(r.num_pagos || 0) === 0;
      const rule = sinRep ? rSinRep : rSaldo;
      rules.set(rule.rule_key, rule);
      findings.push({
        rule_key: rule.rule_key,
        clase: 'riesgo',
        severity: sinRep ? 'warn' : 'info',
        score: sinRep ? 0.75 : 0.5,
        titulo: `${sinRep ? 'PPD sin REP' : 'PPD con saldo'} — ${r.emisor_nombre || r.emisor_rfc}`,
        resumen: `CFDI ${r.uuid} (${r.emisor_nombre || r.emisor_rfc}, ${this.money(total)}) PPD ${sinRep ? 'sin ningún complemento de pago' : `con saldo insoluto de ${this.money(saldo)} (pagado ${this.money(pagado)})`}. Emitido ${this.ymd(r.fecha)}.`,
        entity: { uuid: r.uuid, emisor_rfc: r.emisor_rfc, receptor_rfc: r.receptor_rfc, rol: r.rol },
        periodo: this.ym(r.fecha),
        importe: sinRep ? total : saldo,
        evidencia: { total, pagado, saldo, num_pagos: Number(r.num_pagos || 0), fecha: r.fecha, fuente: 'fiscal.cfdi_payment_links' },
        dedup_key: `${rule.rule_key}|${r.uuid}`,
      });
    }

    if (!findings.length) return { pushed: 0, inserted: 0, skipped: 0 };
    const res = await this.sink.pushFindings(tenantId, findings, Array.from(rules.values()));
    this.logger.log(`conciliación tenant ${tenantId}: ${findings.length} hallazgos → Maat (${res.inserted} nuevos, ${res.skipped} omitidos).`);
    return { pushed: findings.length, ...res };
  }

  /**
   * `[CPAG.3]` El hallazgo de una recibida pagada con su REP vencido. Misma `dedup_key` que la regla vieja
   * (`ppd_sin_rep|uuid`): la que ya estaba en Maat no se duplica. `importe` = el total de la factura, como antes.
   */
  private hallazgoRepVencido(p: FiscalProveedorRepDto, f: FiscalFacturaSinRepDto): FinanceFindingInput {
    const quien = p.emisor_nombre || p.emisor_rfc;
    const monto = Number(f.total || 0).toLocaleString('es-MX', { style: 'currency', currency: f.moneda || 'MXN', maximumFractionDigits: 2 });
    return {
      rule_key: 'ppd_sin_rep',
      clase: 'riesgo',
      severity: 'warn',
      score: 0.75,
      titulo: `REP vencido — ${quien}`,
      resumen: `CFDI ${f.serie_folio ?? f.uuid} (${quien}, ${monto} con impuestos) PPD pagada ${f.pago_fuente === 'contpaqi' ? 'según el egreso de ContPAQi' : 'en Kepler'} desde el ${f.primer_pago}${f.documentos ? ` (${f.documentos})` : ''}. El complemento de pago vencía el ${f.limite_rep}.${f.reclamada_el ? ` Se le reclamó el ${f.reclamada_el}.` : ''}`,
      entity: { uuid: f.uuid, emisor_rfc: p.emisor_rfc, rol: 'recibidas', documentos: f.documentos },
      periodo: f.fecha.slice(0, 7),
      importe: f.total,
      evidencia: {
        regla: 'PGP.259', total: f.total, iva: f.iva, moneda: f.moneda, primer_pago: f.primer_pago, pago_fuente: f.pago_fuente, limite_rep: f.limite_rep,
        reclamada_el: f.reclamada_el, fecha: f.fecha, fuentes: 'fiscal.cfdi_payment_links + analytics.v_rep_de_factura; pago: kepler_ods.kdxf o el egreso de analytics.v_contpaqi_cfdi_poliza',
      },
      dedup_key: `ppd_sin_rep|${f.uuid}`,
    };
  }

  /** Query base: cada factura PPD (I/E) con su pagado/saldo/num_pagos. */
  private ppdBase(trx: Knex, f: ConciliacionFilters) {
    return trx('fiscal.cfdis as c')
      .leftJoin('fiscal.cfdi_payment_links as l', (j) => {
        j.on('l.tenant_id', 'c.tenant_id').andOn('l.docto_uuid', 'c.uuid');
      })
      .where('c.metodo_pago', 'PPD')
      .whereIn('c.tipo_comprobante', ['I', 'E'])
      .modify((b) => {
        if (f.rol) b.where('c.rol', f.rol);
        if (f.from) b.where('c.fecha', '>=', f.from);
        if (f.to) b.where('c.fecha', '<=', `${f.to} 23:59:59`);
        if (f.emisor_rfc) b.where('c.emisor_rfc', f.emisor_rfc.toUpperCase());
      })
      .groupBy('c.id', 'c.uuid', 'c.emisor_rfc', 'c.emisor_nombre', 'c.receptor_rfc', 'c.rol', 'c.fecha', 'c.total', 'c.moneda')
      .select(
        'c.uuid', 'c.emisor_rfc', 'c.emisor_nombre', 'c.receptor_rfc', 'c.rol', 'c.fecha', 'c.total', 'c.moneda',
        trx.raw('COALESCE(SUM(l.imp_pagado),0) as pagado'),
        trx.raw('c.total - COALESCE(SUM(l.imp_pagado),0) as saldo'),
        trx.raw('COUNT(l.id)::int as num_pagos'),
      );
  }

  private ym(v: unknown): string | null {
    if (v == null) return null;
    if (typeof v === 'string') return v.slice(0, 7);
    if (v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}`;
    return null;
  }
  private ymd(v: unknown): string {
    if (v == null) return '?';
    if (typeof v === 'string') return v.slice(0, 10);
    if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
    return '?';
  }
  private money(n: number): string {
    return Number(n || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 });
  }
}
