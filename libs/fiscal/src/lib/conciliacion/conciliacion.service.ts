import { BadRequestException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Knex } from 'knex';
import { TenantCacheService, TenantKnexService, TenantContextService, todayMx } from '@megadulces/platform-core';
import { FINANCE_FINDINGS_SINK_PORT, FinanceFindingsSinkPort, FinanceFindingInput, FinanceRuleInput } from '@megadulces/contracts';
import { complementosDeLaLectura, type ComplementosDePago, type FacturaConComplemento, type LecturaDeComplementos } from '@megadulces/contracts/finance/complemento-de-pago';
import { leerComplementos, leerLecturaDeComplementos } from './complementos.sql';

export interface ConciliacionFilters {
  rol?: string; from?: string; to?: string; emisor_rfc?: string;
  limit?: number; offset?: number;
  /** `[CPAG.3]` «Actualizar» de la vista: recalcula ahora en vez de servir lo guardado. */
  fresh?: string;
}

/**
 * Umbral de la regla VIEJA (FISCAL.5.1): días desde la factura. Desde `[CPAG.3]` (2026-12-13) sólo la usan las
 * EMITIDAS (pasan a la fase CC, D8) y el saldo insoluto (D9, se mide en `[CPAG.6]`). Las RECIBIDAS sin complemento van
 * por la regla de `[CPAG.2]`: pagadas en Kepler y vencidas desde el día 6 del mes siguiente al primer pago.
 */
const DIAS_REP_VENCIDO = 40;

/**
 * `[CPAG.3]` Cuánto hacia atrás se leen las PPD recibidas (día del CFDI) cuando no se da rango: lo mismo en la pantalla
 * y en el escaneo de Maat, para que digan lo mismo. Es el alcance de la lectura, no una regla del SAT.
 */
export const VENTANA_COMPLEMENTOS_DIAS = 365;
/** El rango más largo que se acepta en la pantalla (cada consulta liga contra Kepler: no es gratis). */
const RANGO_MAXIMO_DIAS = 731;

/**
 * `[CPAG.3]` **Lo guardado de la vista.** Leer y ligar tarda segundos (medido en prod el 2026-12-13: ~2 s dentro de
 * la base, sin contar la red) y la regla de Edgar pide menos de 500 ms al cargar. Se guarda lo caro
 * (`LecturaDeComplementos`) y cada petición lo pone al día de hoy. Con más de {@link FRESCO_MS} se responde lo guardado
 * y se recalcula por detrás; «Actualizar» recalcula en el momento. Vive {@link GUARDADO_MS} para que la primera
 * consulta de la mañana (o del lunes) no espere: dice su edad y se recalcula sola.
 */
const FRESCO_MS = 10 * 60_000;
const GUARDADO_MS = 72 * 3_600_000;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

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

  /** `[CPAG.3]` Las llaves que este proceso ya está recalculando por detrás (no se lanzan dos a la vez). */
  private readonly recalculando = new Set<string>();

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    @Optional() @Inject(FINANCE_FINDINGS_SINK_PORT) private readonly sink?: FinanceFindingsSinkPort,
    // Global (TenantCacheModule). Sin él (pruebas que arman el servicio a mano) se lee cada vez, como antes.
    @Optional() private readonly cache?: TenantCacheService,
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

  /**
   * `[CPAG.3]` **Las PPD recibidas del rango con el estado real de su complemento** (`[CPAG.2]`), por proveedor. Sin
   * rango: los últimos {@link VENTANA_COMPLEMENTOS_DIAS} días. Sólo lectura.
   */
  async complementos(f: ConciliacionFilters): Promise<ComplementosDePago> {
    const hoy = todayMx();
    this.rangoComplementos(f, hoy);   // valida el rango antes de tocar lo guardado
    const tenantId = this.tenantCtx.requireTenantId();
    const rfc = f.emisor_rfc || null;
    // Sin rango, la ventana que corre con los días: una sola llave, y lo guardado dice qué rango leyó.
    const porOmision = !f.from && !f.to;
    const llave = `cpag:complementos:v1:${porOmision ? 'ventana' : `${f.from ?? ''}|${f.to ?? ''}`}`;
    const leer = (): Promise<LecturaDeComplementos> => {
      const dia = todayMx();
      return this.tk.run(tenantId, async (trx) => leerLecturaDeComplementos(trx, tenantId, this.rangoComplementos(f, dia), dia));
    };
    if (!this.cache) return complementosDeLaLectura(await leer(), hoy, rfc);

    let lectura: LecturaDeComplementos;
    if (f.fresh === '1' || f.fresh === 'true') {
      lectura = await leer();
      await this.cache.set(llave, GUARDADO_MS, lectura);
    } else {
      lectura = await this.cache.getOrSet(llave, GUARDADO_MS, leer);
    }
    const viejo = Date.now() - Date.parse(lectura.calculado_en) > FRESCO_MS;
    return complementosDeLaLectura(lectura, hoy, rfc, viejo && this.recalcularPorDetras(`${tenantId}|${llave}`, llave, leer));
  }

  /**
   * `[CPAG.3]` Recalcula lo guardado sin hacer esperar a nadie; un fallo se registra y lo guardado sigue sirviendo
   * (con su edad a la vista). Devuelve si hay un recálculo en curso.
   */
  private recalcularPorDetras(marca: string, llave: string, leer: () => Promise<LecturaDeComplementos>): boolean {
    if (this.recalculando.has(marca)) return true;
    this.recalculando.add(marca);
    void leer()
      .then((l) => this.cache?.set(llave, GUARDADO_MS, l))
      .catch((e: unknown) => this.logger.error(`[CPAG.3] no se recalcularon los complementos (${llave}): ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => this.recalculando.delete(marca));
    return true;
  }

  private rangoComplementos(f: ConciliacionFilters, hoy: string): { desde: string; hasta: string } {
    for (const v of [f.from, f.to]) if (v && !FECHA.test(v)) throw new BadRequestException(`Fecha inválida: «${v}» (se espera AAAA-MM-DD).`);
    const hasta = f.to || hoy;
    const desde = f.from || sumarDias(hasta, -VENTANA_COMPLEMENTOS_DIAS);
    if (desde > hasta) throw new BadRequestException('«Desde» va después de «hasta».');
    if (sumarDias(desde, RANGO_MAXIMO_DIAS) < hasta) throw new BadRequestException(`El rango no puede pasar de ${RANGO_MAXIMO_DIAS} días.`);
    return { desde, hasta };
  }

  /** Escaneo del tenant actual → hallazgos a Maat (PPD sin REP + saldo insoluto vencido). */
  scanCurrent() {
    return this.scanForTenant(this.tenantCtx.requireTenantId());
  }

  async scanForTenant(tenantId: string): Promise<{ pushed: number; inserted: number; skipped: number }> {
    if (!this.sink) { this.logger.debug('FINANCE_FINDINGS_SINK_PORT no ligado — scan no-op.'); return { pushed: 0, inserted: 0, skipped: 0 }; }

    // ⛔ `[CPAG.3]` Las RECIBIDAS sin ningún REP ya no salen de aquí (la regla vieja las daba por vencidas a 40 días de
    // la factura, pagadas o no): van por la regla de `[CPAG.2]`, abajo. Emitidas y saldo insoluto siguen igual (D8, D9).
    const rows = await this.tk.run(tenantId, async (trx) =>
      this.ppdBase(trx, {})
        .havingRaw(`c.fecha < (now() - interval '${DIAS_REP_VENCIDO} days') AND (COUNT(l.id) = 0 OR c.total - COALESCE(SUM(l.imp_pagado),0) > 0.01)`)
        .havingRaw(`NOT (c.rol = 'recibidas' AND COUNT(l.id) = 0)`));
    const hoy = todayMx();
    // Si la lectura de las recibidas falla (sin la vista del RFC, o un tiempo agotado), se dice en el registro y las
    // emitidas y el saldo insoluto se empujan igual: una no tumba a las otras.
    let recibidas: FacturaConComplemento[] = [];
    try {
      recibidas = (await this.tk.run(tenantId, async (trx) =>
        leerComplementos(trx, tenantId, { desde: sumarDias(hoy, -VENTANA_COMPLEMENTOS_DIAS), hasta: hoy }, hoy))).facturas;
    } catch (e: unknown) {
      this.logger.error(`conciliación tenant ${tenantId}: NO se leyeron los complementos de las recibidas (CPAG.2): ${e instanceof Error ? e.message : String(e)}`);
    }

    const findings: FinanceFindingInput[] = [];
    const rules = new Map<string, FinanceRuleInput>();
    const rSinRep: FinanceRuleInput = { rule_key: 'ppd_sin_rep', nombre: 'Factura PPD sin complemento de pago (REP)', descripcion: 'Recibidas (CPAG.2): CFDI PPD pagado en Kepler sin complemento en la descarga del SAT ni en ContPAQi después del día 5 del mes siguiente al primer pago; sin él no se acredita el IVA de lo pagado. Emitidas: CFDI PPD sin ningún REP a 40 días de la factura.', clase: 'riesgo' };
    const rSaldo: FinanceRuleInput = { rule_key: 'ppd_saldo_insoluto', nombre: 'Factura PPD con saldo insoluto', descripcion: 'CFDI PPD con pagos parciales pero saldo pendiente de liquidar/complementar.', clase: 'riesgo' };

    for (const f of recibidas) {
      if (f.estado !== 'vencido') continue;
      rules.set(rSinRep.rule_key, rSinRep);
      findings.push(this.hallazgoComplementoVencido(f));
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
   * `[CPAG.3]` El hallazgo de una recibida pagada con el complemento vencido. Misma `dedup_key` que la regla vieja
   * (`ppd_sin_rep|uuid`): la que ya estaba en Maat no se duplica. `importe` = lo pagado (lo que espera su complemento).
   */
  private hallazgoComplementoVencido(f: FacturaConComplemento): FinanceFindingInput {
    const quien = f.emisor_nombre || f.emisor_rfc;
    return {
      rule_key: 'ppd_sin_rep',
      clase: 'riesgo',
      severity: 'warn',
      score: 0.75,
      titulo: `Complemento vencido — ${quien}`,
      resumen: `CFDI ${f.serie_folio ?? f.uuid} (${quien}, ${this.money(f.total)}) PPD pagada en Kepler (${f.sucursal} ${f.documento}, clave ${f.acreedor}) con ${this.money(f.pagado ?? 0)} desde el ${f.primer_pago}. El complemento vencía el ${f.vence}: ${f.dias_de_atraso} días de atraso.`,
      entity: { uuid: f.uuid, emisor_rfc: f.emisor_rfc, rol: 'recibidas', sucursal: f.sucursal, acreedor: f.acreedor, documento: f.documento },
      periodo: this.ym(f.fecha),
      importe: f.pagado ?? 0,
      evidencia: {
        regla: 'CPAG.2', total: f.total, pagado: f.pagado, primer_pago: f.primer_pago, ultimo_pago: f.ultimo_pago, vence: f.vence,
        dias_de_atraso: f.dias_de_atraso, fecha: f.fecha, fuentes: 'fiscal.cfdi_payment_links + analytics.v_rep_de_factura; pago: kepler_ods.kdxf',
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
