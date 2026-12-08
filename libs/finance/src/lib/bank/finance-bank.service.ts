import { Injectable, BadRequestException, Logger, Inject, Optional } from '@nestjs/common';
import * as crypto from 'node:crypto';
import * as ExcelJS from 'exceljs';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService, applySmartSearch, todayMx } from '@megadulces/platform-core';
import { FINANCE_FINDINGS_SINK_PORT, FinanceFindingsSinkPort, FinanceFindingInput, FinanceRuleInput, warehouseName } from '@megadulces/contracts';
import { BancosGateway } from './bancos.gateway';
import { buildClaimIndex, claimFueraDeAlcance, claimKeyExacta, claimVerdict, type ClaimRow } from './recon-claim-key';
import { elegirEnLaSemana } from './recon-pase-semana';
import { PASE_GRUPO_ACREEDOR, paseDelGrupo } from './recon-pase-grupo';
import { huellaPareos, planEscritura, type PareoFila } from './recon-escritura';
import { llaveDocumento, pareosPorIdentidad, type DocumentoDelMotor, type IdentidadConocida, type MovimientoDelMotor } from './recon-identidad';
import { aplicarMotorDeCategoria } from './estado-de-cuenta/motor-de-categoria.aplicar';
import { coberturaDeCategoria, grupoDeLaFila, leerFila, NOMBRE_DE_GRUPO, type FilaDeCobertura } from './estado-de-cuenta/cobertura-de-categoria';
import { NOMBRE_DE_ORIGEN } from './estado-de-cuenta/origen-del-renglon';
import { leerHechosDelPeriodo } from './estado-de-cuenta/hechos-del-periodo.query';
import { compileRules, classifyWith, normKey } from './classify-rules';
import { avisarBancos } from './aviso-bancos';
import { leerDescargaDelPeriodo } from './estado-de-cuenta/descarga-en-movimientos.query';
import { refrescarEncabezadosDelBanco } from './estado-de-cuenta/encabezado-del-banco';
import { traspasosSinPareja, type MovimientoDeTraspaso } from './traspasos-sin-pareja';
import { bancoCubreElMes, parearPorImporte, type RenglonDelBanco } from './banco-del-cuadre';
import { leerBancoDelCuadre, type BancoDelCuadre } from './estado-de-cuenta/banco-del-cuadre.query';
import { contarAutoria, leerQuienEscribio, type Autoria, type QuienEscribio } from './quien-escribio-en-kepler';

/**
 * CB.2 — Conciliación bancaria (ADR-033). Servicio de lectura + reclasificación
 * sobre `finance.bank_*`. Reemplaza el workbook Excel: cuentas, catálogo de
 * categorías, estados de cuenta por periodo, movimientos (filtrables) y el
 * tablero CONCENTRADO (pivote cuenta × grupo). NO escribe a Kepler.
 *
 * finance.* tiene RLS forzado → todo va por TenantKnexService.run() (el tenant
 * lo pone el contexto; los WHERE no repiten tenant_id).
 */

const n = (v: any) => Number(v) || 0;

/** `[CB.69]` Un TI/TE del periodo tal como lo lee `diagnostico` (knex devuelve `numeric` como string). */
interface FilaTraspaso {
  id: string | number; fecha: string; account_label: string | null; alias: string; concept: string | null;
  entra: string | number; sale: string | number;
}

/**
 * `[CB.62.7]` El documento de Kepler **como lo tiene el pool del motor**: los cinco campos que la pieza pura
 * `recon-identidad.ts` necesita, más la clave del banco, que es lo que va a `bank_recon_matches.kepler_cuenta`.
 * Está acá y no allá porque esa pieza no debe saber qué columnas guarda esta tabla.
 */
type DocumentoDelPool = DocumentoDelMotor & { clave: string | null };

/** `[CB.62.7]` Un pago que la Suite escribió y anotó: de qué cargo del banco salió, sin adivinar. */
interface FilaConocida {
  movimiento: string; sucursal: string | null; folio: string | null;
  importe: string | number | null; dia_venta: string;
}

/**
 * [CP.8.89] Qué parte del DINERO del banco de un periodo ya tiene su póliza en ContPAQi. [CB.86] Sale del mismo pareo
 * que el cuadre (`compararContpaqi` → `casado`): contra el banco de cada cuenta (la descarga donde cuadra, CB.85) y con
 * ±$1, como el detalle. Antes era una consulta aparte, al centavo y contra el libro, y su cruce con el detalle fallaba en el
 * mes abierto (51.1 % contra 52.1 % en nov-2026). Medido el 2026-10-29: ene–sep 2026 entre 99.8 % y 100.0 %.
 */

/** [CP.8.89] Debajo de este % del dinero del banco con póliza, ContPAQi va atrasado (captura pendiente). */
const CASADO_MIN_PCT = 99;

/** Días de atraso a partir de los cuales la captura de una fuente se marca pendiente (CB.32). */
const ATRASO_DIAS = 3;

/**
 * [CB.82] Hasta qué día se puede comparar cada cuenta del cuadre.
 *
 * El estado de cuenta entra por cargas (el libro CUENTAS, o la descarga del banco de una cuenta que
 * «usa el banco») y Kepler y ContPAQi capturan todos los días. Comparar el mes entero de cada una
 * enfrenta días que el banco todavía no cargó contra días que las otras sí tienen, y esa diferencia
 * se pintaba como descuadre. Medido en prod el 2026-11-17 sobre nov-2026: el libro llegaba al 10-nov
 * (una sola carga, ese día), ContPAQi al 13 y Kepler al 17; $9.8 M de ContPAQi y $10.1 M de Kepler
 * eran posteriores al 10. BBVA 6721 salía con −$2,165,287 «vs ContPAQi»: cuatro pagos a proveedores
 * del 10 y 11-nov que el banco no traía.
 *
 * ⭐ El corte es POR CUENTA, y el día de una cuenta es el último de su LOTE de carga (el mismo
 * archivo): todas las cuentas del libro comparten el 10-nov aunque una de poco movimiento termine
 * el 6, y una cuenta que pase a la descarga diaria (CB.80) tiene su propio día. Un corte global
 * tomaría el máximo y volvería a comparar el libro contra días que no trae.
 *
 * Sólo se recorta cuando el lote va ATRASADO (≥ ATRASO_DIAS contra el día esperado). Un mes cerrado
 * cuyo último movimiento cae el 30 porque el 31 fue domingo no se recorta: ahí las pólizas de fin
 * de mes de ContPAQi (que agrupan) quedarían fuera sin razón. Agosto, septiembre y octubre de 2026
 * llegan al último día del mes: no cambian.
 */
export interface VentanaCuadre {
  desde: string;
  /** Día hasta el que se espera captura: hoy en el mes en curso, fin de mes en uno cerrado. */
  esperado: string;
  /** account_label → último día comparado. Sólo las cuentas cuyo banco va atrasado; el resto, mes entero. */
  cortes: Record<string, string>;
  /** El día de corte si todas las cuentas recortadas comparten uno (una sola carga); si no, `null`. */
  hasta: string | null;
  /** El corte más viejo y sus días de atraso: lo peor que hay que cargar. */
  corte_min: string | null;
  dias_atras: number | null;
  /**
   * El día de corte se cargó ESE MISMO día, así que puede venir incompleto (nov-2026: el libro se
   * importó el 10-nov a las 14:09 y BBVA 6721 no trae dos pagos de ese día que Kepler y ContPAQi sí).
   * No se recorta un día más porque el lado del banco es el total del estado de cuenta: se declara.
   */
  dia_parcial: boolean;
  /** [CB.85] El mes ya terminó. En el mes en curso el banco nunca «cubre el mes» para ContPAQi. */
  mes_cerrado: boolean;
  /**
   * [CB.85] De dónde sale el «Banco» de cada cuenta: las que usan la descarga del banco (su cuadre por saldos va de punta a
   * punta, CB.73), y por qué las que tienen descarga siguen con el libro. Las que no aparecen usan el libro de Tesorería.
   */
  banco?: { descarga: Record<string, { desde: string; hasta: string }>; libro_motivo: Record<string, string> };
}

/** [CB.82] ¿La fecha cae después del último día que trae el banco para esa cuenta? */
function despuesDelCorte(cortes: Record<string, string>, accountLabel: string | null | undefined, fecha: unknown): boolean {
  const c = accountLabel ? cortes[accountLabel] : undefined;
  return !!c && ymdLocal(fecha) > c;
}

/**
 * Lo que queda fuera de la comparación. Kepler: lo posterior al último día del banco de su cuenta ([CB.82]).
 * ContPAQi: lo que no tiene pareja en el banco cargado mientras el banco no cubre el mes ([CB.85]).
 */
export interface FueraDeVentana { in: number; out: number; movs: number }

/**
 * `YYYY-MM-DD` de una columna `date`. node-postgres la entrega como `Date` armada en la hora
 * LOCAL del proceso: se lee por componentes locales, nunca con `toISOString()` (voltea el día en MX).
 */
function ymdLocal(v: unknown): string {
  if (v instanceof Date && !isNaN(v.getTime())) {
    const p2 = (x: number) => String(x).padStart(2, '0');
    return `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`;
  }
  return String(v ?? '').slice(0, 10);
}

/**
 * CB.46 — Cuántos meses separan la fecha del movimiento del periodo de SU estado de cuenta.
 * Requiere `bm` y `st` en el FROM. Se calcula en meses y no en días porque el error que hay
 * que aislar es de AÑO mal capturado, y en días se confunde con el desfase normal del corte.
 *
 * Medido en prod (2026-09-24), los 84 movimientos fuera de su periodo se parten en poblaciones
 * distintas, y tratarlas igual sería un error en cualquiera de los dos sentidos:
 *   -1 mes → 61 movimientos ($728,026). Son cierre de mes que el banco liquida en el corte
 *            siguiente: 34 caen en el último día del mes anterior y 13 más en el último día
 *            HÁBIL (30-may-2026 fue sábado). Legítimos.
 *   +12 y -21,840 meses → 23 movimientos ($1,579,507) con el año mal escrito
 *            (`2027-08-06` en el corte de ago-2026; año `0206` en feb-2026). Rotos.
 * Por eso el umbral es |desvío| > 1, y no "distinto del periodo".
 *
 * ⚠️ Queda un tercer grupo SIN resolver y por eso no se filtra acá: 14 movimientos de CAJA
 * GENERAL ($43,285) fechados el 19-ago dentro del corte de sep-2026 y con el concepto en NULL.
 * No son desfase de corte ni typo de año — son captura suelta, y quién la hace es una pregunta
 * para el área, no algo que este umbral pueda adivinar.
 */
const MESES_DE_DESVIO = `(EXTRACT(YEAR FROM bm.movement_date)::int * 12 + EXTRACT(MONTH FROM bm.movement_date)::int)
  - (split_part(st.period,'-',1)::int * 12 + split_part(st.period,'-',2)::int) AS fecha_desvio_meses`;
/** Un desvío de más de un mes no es desfase de corte: es la fecha mal capturada. */
const fechaFueraDePeriodo = (m: any) => Math.abs(Number(m?.fecha_desvio_meses) || 0) > 1;

// Tokens significativos de un nombre de beneficiario (para el 3er pase del matcher
// por nombre). Quita ruido societario (SA/DE/CV/SAPI…), acentos y palabras cortas.
// Ruido societario + palabras operativas GENÉRICAS: un concepto que solo tiene estas
// (p.ej. "Nomina 01", "Gasto", "Abono") NO debe casar por nombre — no identifica una
// contraparte. Solo casan conceptos con un nombre propio (proveedor/persona) real.
const STOP_TOKENS = new Set(['SA', 'DE', 'CV', 'SAPI', 'SAB', 'SC', 'SRL', 'RL', 'SOFOM', 'ENR', 'SOF', 'THE', 'DEL', 'LA', 'EL', 'LOS', 'LAS', 'Y', 'PAGO', 'SPEI', 'TRANSFERENCIA',
  'NOMINA', 'GASTO', 'GASTOS', 'ABONO', 'PRESTAMO', 'RETIRO', 'DEPOSITO', 'COMPRA', 'VENTA', 'COMISION', 'CONSUMO', 'CONSUMOS', 'REEMBOLSO', 'ANTICIPO', 'VIATICOS', 'TRASPASO', 'INTERES', 'INTERESES', 'CAPITAL', 'SUELDO', 'FINIQUITO', 'FACTURA', 'DOMICILIACION', 'SERVICIO', 'SERVICIOS']);
const nameTokens = (s: any): Set<string> => {
  const t = normKey(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]/g, ' ');
  return new Set(t.split(/\s+/).filter((w) => w.length >= 4 && !STOP_TOKENS.has(w)));
};
const nameScore = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.min(a.size, b.size);
};
const money = (v: any): number => {
  if (typeof v === 'number') return v;
  const t = String(v ?? '').replace(/[$,\s]/g, '').trim();
  const num = Number(t);
  return Number.isFinite(num) ? num : 0;
};
function cellVal(row: ExcelJS.Row, i?: number): any {
  if (!i) return null;
  const v = row.getCell(i).value as any;
  return v && typeof v === 'object' && v.result !== undefined ? v.result : v;
}
// Meses en español (abreviado o completo) → número. Banorte teclea "05/Ago./2026".
const ES_MONTH: Record<string, string> = {
  ENE: '01', FEB: '02', MAR: '03', ABR: '04', MAY: '05', JUN: '06',
  JUL: '07', AGO: '08', SEP: '09', SET: '09', OCT: '10', NOV: '11', DIC: '12',
};
function excelDate(v: any): string | null {
  let iso: string | null = null;
  if (v instanceof Date && !isNaN(v.getTime())) iso = v.toISOString().slice(0, 10);
  else {
    const s = String(v ?? '').trim();
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // dd/mm/yyyy
    if (m) iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    else {
      // CB.23.1 — dd/Mmm./yyyy con mes en español (p.ej. "05/Ago./2026", cuentas Banorte).
      // El parser viejo solo aceptaba dd/mm/yyyy numérico → perdía silenciosamente estas filas.
      m = s.match(/^(\d{1,2})\/([A-Za-z]{3,})\.?\/(\d{4})$/);
      if (m) { const mm = ES_MONTH[m[2].slice(0, 3).toUpperCase()]; if (mm) iso = `${m[3]}-${mm}-${m[1].padStart(2, '0')}`; }
    }
  }
  if (!iso) return null;
  // Guard contra fechas basura capturadas en el Sheet (visto: año 0206 en vez de 2026).
  const yr = Number(iso.slice(0, 4));
  return yr >= 2000 && yr <= 2100 ? iso : null;
}

// CB.6 — el motor de clasificación por reglas vive en ./classify-rules (CB.61 lo separó).
export { compileRules, classifyWith, type ClassifyRuleRow, type CompiledRule } from './classify-rules';

export interface ListMovementsQuery {
  period?: string;
  account_id?: string;
  category_id?: string;
  group_key?: string;
  uncategorized?: string;   // 'true' → solo sin categoría
  recon_status?: string;
  search?: string;
  limit?: number;
  offset?: number;
  /** `[CB.64]` 'solo_descarga' → sólo lo que trae la descarga y el libro no · 'no_trae' → sólo lo del libro que la descarga no trae. */
  contra_descarga?: string;
  /**
   * `[BFU.4.5.6]` Sólo los renglones de esa área (código de `identity.departments` o grupo declarado: `otros`,
   * `por_asignar`, `quien_captura`, `en_plazo`, `sin_motivo`), decidida por `leerFila` igual que la cifra por área.
   */
  area?: string;
  /** `[BFU.4.5.6]` 'true' → sólo lo que falta ligar (no explicado según `explicarRenglon`). */
  por_ligar?: string;
  /** `[BFU.4.5.12]` 'entra' → sólo depósitos · 'sale' → sólo retiros. */
  direccion?: string;
  /** `[BFU.4.5.12]` Sólo las entradas de ese origen (`claveDeEntrada`: `venta_tienda`, `cobranza`, `sin_documento:terminal`…). */
  origen?: string;
  /** `[BFU.4.5.12]` Sólo la venta de tienda de esa sucursal (código de Kepler del corte). */
  sucursal_venta?: string;
  /** `[BFU.4.5.14]` 'true' → sin lo que se movió entre tus cuentas (el grupo `traspaso` de las dos direcciones). */
  de_fuera?: string;
  /**
   * `[CB.62.18]` Movimientos del libro por su `id`, separados por coma. Es el acceso directo: quien ya SABE cuáles
   * son —porque la Suite los escribió y lo anotó— los abre en vez de buscarlos por importe entre 5,457 renglones.
   *
   * ⛔ Con este filtro **no se exige periodo**, y es a propósito: un id identifica el movimiento por sí solo, y
   * exigir el periodo haría que el enlace muriera en silencio cuando el cargo es de otro mes que el seleccionado.
   */
  movement_ids?: string;
}

/** `[CB.62.18]` Cuántos movimientos puede pedir el acceso directo de una vez. Un día de comisiones trae 2–12. */
export const TOPE_MOVIMIENTOS_POR_ID = 200;

/** `[CB.62.18]` Los ids del acceso directo, ya validados: lo que no es un UUID no viaja a la consulta. */
export function idsDeMovimiento(crudo: string | undefined | null, tope: number = TOPE_MOVIMIENTOS_POR_ID): string[] {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return Array.from(new Set(String(crudo ?? '').split(',').map((s) => s.trim()).filter((s) => uuid.test(s)))).slice(0, tope);
}

@Injectable()
export class FinanceBankService {
  private readonly logger = new Logger(FinanceBankService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    @Optional() @Inject(FINANCE_FINDINGS_SINK_PORT) private readonly findingsSink?: FinanceFindingsSinkPort,
    @Optional() private readonly bancos?: BancosGateway,
  ) {}

  /** Empuja un cambio de Bancos a la room del tenant por WS (best-effort; nunca bloquea). */
  private emitBancos(tenantId: string, ev: { action: 'imported' | 'sheet_synced' | 'matched'; period: string | null; detail?: string | null; count?: number | null; actor?: string | null }): void {
    try {
      this.bancos?.emitChange(tenantId, {
        action: ev.action, period: ev.period, detail: ev.detail ?? null, count: ev.count ?? null, actor: ev.actor ?? null,
      });
    } catch (e: any) { this.logger.warn(`WS emit ${ev.action} falló: ${e?.message || e}`); }
  }

  /**
   * Cuentas de banco/factoraje. La CAJA GENERAL (kind='cash') se EXCLUYE: vive en su
   * propia página (/finanzas/caja, fuente viva Doctos) — Bancos solo lleva cuentas
   * bancarias fiscales. Una sola fuente para la caja. (La fila sigue en el catálogo
   * para el memo de la conciliación; solo se oculta de las vistas de Bancos.)
   */
  async accounts() {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      return trx('finance.bank_accounts')
        .whereRaw(`coalesce(kind,'bank') <> 'cash'`)
        // [CB.78] El enlace con ContPAQi viaja con la cuenta: se edita en Configuración › Cuentas de banco (vivía
        // escondido en la pestaña Factoraje, que ahora es sólo factoraje).
        .select('id', 'bank', 'account_label', 'alias', 'kind', 'kepler_link', 'active', 'contpaqi_cuenta', 'contpaqi_cuenta_nombre')
        .orderBy([{ column: 'kind' }, { column: 'bank' }, { column: 'account_label' }]);
    });
  }

  // ── CP.2 (Fase CP, ADR-040) — Enlace + comparación con la contabilidad ContPAQi ──

  /** Patrón de nombre de banco en ContPAQi por código de cuenta CB. */
  private static readonly CPQ_BANK_RX: Record<string, RegExp> = {
    SANTANDER: /santander|stder|stdr/i,
    BBVA: /bbva|bancomer/i,
    BANORTE: /banorte/i,
    BBAJIO: /bajio/i,
    BANAMEX: /banamex/i,
  };

  /**
   * Auto-enlaza cada cuenta de banco (finance.bank_accounts) con su cuenta contable de
   * ContPAQi `102xxxxxxx` (analytics.contpaqi_bank_movements) — por familia de banco +
   * account_label contenido en el nombre. Persiste contpaqi_cuenta. Idempotente. GESTIONAR.
   */
  async linkContpaqi() {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      // Solo cuentas BANCARIAS son enlazables al 102xxx de ContPAQi (CAJA/FACTORAJE no aplican).
      const accounts = await trx('finance.bank_accounts').where('kind', 'bank')
        .select('id', 'bank', 'account_label', 'kind', 'contpaqi_cuenta', 'contpaqi_cuenta_nombre');
      const cpq = await trx('analytics.contpaqi_bank_movements')
        .where('tenant_id', tenantId)
        .select('cuenta', 'cuenta_nombre').count('* as movs')
        .groupBy('cuenta', 'cuenta_nombre');
      const results: any[] = [];
      for (const a of accounts) {
        const rx = FinanceBankService.CPQ_BANK_RX[a.bank];
        let best: any = null;
        if (rx && a.kind === 'bank') {
          const label = String(a.account_label).trim();
          best = cpq
            .filter((c: any) => rx.test(c.cuenta_nombre || '') && String(c.cuenta_nombre).replace(/\D/g, '').includes(label))
            .sort((x: any, y: any) => Number(y.movs) - Number(x.movs))[0] || null;
        }
        // Solo ESCRIBE cuando el auto-match encuentra cuenta. Nunca pone en NULL un
        // enlace existente — así los enlaces MANUALES (p.ej. Santander 1604↔CH 50730160,
        // que no comparten número) sobreviven a re-correr el auto-enlace. Idempotente.
        if (best) {
          await trx('finance.bank_accounts').where('id', a.id).update({
            contpaqi_cuenta: best.cuenta,
            contpaqi_cuenta_nombre: String(best.cuenta_nombre).trim(),
            updated_at: trx.fn.now(),
          });
          results.push({ bank: a.bank, account_label: a.account_label, contpaqi_cuenta: best.cuenta, contpaqi_cuenta_nombre: String(best.cuenta_nombre).trim() });
        } else {
          results.push({ bank: a.bank, account_label: a.account_label, contpaqi_cuenta: a.contpaqi_cuenta ?? null, contpaqi_cuenta_nombre: a.contpaqi_cuenta_nombre ?? null });
        }
      }
      const linked = results.filter((r) => r.contpaqi_cuenta).length;
      this.logger.log(`ContPAQi link: ${linked}/${accounts.length} cuentas enlazadas`);
      return { linked, total: accounts.length, results };
    });
  }

  /**
   * Catálogo de cuentas contables de banco en ContPAQi (102xxx) para el selector de enlace
   * manual. Marca `taken` la que ya está enlazada a alguna cuenta y por quién. GESTIONAR.
   */
  async contpaqiBankAccounts() {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const cpq = await trx('analytics.contpaqi_bank_movements')
        .where('tenant_id', tenantId)
        .select('cuenta', 'cuenta_nombre').count('* as movs')
        .groupBy('cuenta', 'cuenta_nombre').orderBy('cuenta_nombre');
      const links = await trx('finance.bank_accounts').whereNotNull('contpaqi_cuenta')
        .select('bank', 'account_label', 'contpaqi_cuenta');
      const takenBy = new Map(links.map((l: any) => [l.contpaqi_cuenta, `${l.bank} ${l.account_label}`]));
      return cpq.map((c: any) => ({
        cuenta: c.cuenta, cuenta_nombre: String(c.cuenta_nombre).trim(), movs: Number(c.movs),
        taken: takenBy.has(c.cuenta), taken_by: takenBy.get(c.cuenta) ?? null,
      }));
    });
  }

  /**
   * Enlace manual de una cuenta de banco a una cuenta contable ContPAQi (cuando el auto-match
   * no la casa por distinta convención de número, p.ej. Santander 1604 ↔ CH 50730160). Pasar
   * `contpaqi_cuenta=null` desenlaza. GESTIONAR.
   */
  async manualLinkContpaqi(bankAccountId: string, contpaqiCuenta: string | null) {
    if (!bankAccountId) throw new BadRequestException('bank_account_id requerido');
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const acct = await trx('finance.bank_accounts').where('id', bankAccountId).first();
      if (!acct) throw new BadRequestException('cuenta de banco no encontrada');
      let nombre: string | null = null;
      if (contpaqiCuenta) {
        const row = await trx('analytics.contpaqi_bank_movements')
          .where('tenant_id', tenantId).andWhere('cuenta', contpaqiCuenta)
          .select('cuenta_nombre').first();
        if (!row) throw new BadRequestException(`cuenta ContPAQi ${contpaqiCuenta} no existe`);
        nombre = String(row.cuenta_nombre).trim();
      }
      await trx('finance.bank_accounts').where('id', bankAccountId).update({
        contpaqi_cuenta: contpaqiCuenta, contpaqi_cuenta_nombre: nombre, updated_at: trx.fn.now(),
      });
      this.logger.log(`ContPAQi manual link: ${acct.bank} ${acct.account_label} -> ${contpaqiCuenta ?? 'NULL'}`);
      return { bank_account_id: bankAccountId, contpaqi_cuenta: contpaqiCuenta, contpaqi_cuenta_nombre: nombre };
    });
  }

  /**
   * Comparación por cuenta: el estado de cuenta del periodo (Excel/finance) vs los LIBROS de
   * ContPAQi (analytics.contpaqi_bank_movements) — la 3ª columna de verdad (contabilidad, no
   * proxy). Ancla en todas las cuentas; Excel = 0 si no hay estado de cuenta. Requiere linkContpaqi.
   */
  /**
   * [CB.82] `cortes` sólo lo manda el cuadre 3 vías: recorta ContPAQi de cada cuenta al último día
   * que trae su banco (ver `VentanaCuadre`). La ruta `/contpaqi-compare` sigue comparando el mes entero.
   */
  async contpaqiCompare(period?: string) {
    return this.compararContpaqi(period, null);
  }

  /**
   * El cuerpo de `contpaqiCompare`. Sin `cuadre` (la ruta /contpaqi-compare) suma el mes de siempre. Con `cuadre` (el
   * Cuadre 3 vías) aplica la ventana de cada cuenta:
   *  - [CB.85] el «Banco» de una cuenta cuya descarga cuadra (CB.73) es la suma de sus renglones (`leerBancoDelCuadre`);
   *    las demás siguen con el total del libro, exactamente como antes;
   *  - [CB.85] mientras el banco no cubre el mes (el mes en curso, o uno cerrado cuyo banco va atrasado) ContPAQi entra
   *    sólo con lo que casa 1:1 con el banco cargado, y lo demás va a `contpaqi_sin_pareja`. Su fecha no es la del banco
   *    (VERDAD_ABSOLUTA §38.2): la regla de [CB.82] —por fecha, más lo posterior que case— quedó refutada (§38.5).
   */
  private async compararContpaqi(period: string | undefined, cuadre: { ventana: VentanaCuadre; banco: BancoDelCuadre } | null) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    return this.tk.run(async (trx) => {
      // Solo cuentas BANCARIAS: el ledger ContPAQi (contpaqi_bank_movements) solo tiene 102xxx.
      // CAJA (efectivo, ~101) y FACTORAJE (financiamiento, ~210) no viven ahí → incluirlas
      // metía un Δ fantasma igual a todo su monto Excel. Se concilian en sus propios flujos.
      const accounts = await trx('finance.bank_accounts')
        .where('kind', 'bank')
        .select('id', 'bank', 'account_label', 'alias', 'kind', 'contpaqi_cuenta', 'contpaqi_cuenta_nombre');
      const stmts = await trx('finance.bank_statements').where('period', period)
        .select('bank_account_id', 'total_in', 'total_out');
      const stByAcct = new Map(stmts.map((s: any) => [s.bank_account_id, s]));
      const acum = new Map<string, { cuenta: string; dep: number; ret: number; movs: number }>();
      const sinPareja = { in: 0, out: 0, movs: 0 };
      /** contpaqi_cuenta → lo que no casó, por dirección. */
      const sinParejaDe = new Map<string, { in: number; out: number; movs: number }>();
      const suma = (cuenta: string, flujo: string, importe: number, movs: number) => {
        const a = acum.get(cuenta) ?? { cuenta, dep: 0, ret: 0, movs: 0 };
        if (flujo === 'deposito') a.dep += importe; else if (flujo === 'retiro') a.ret += importe;
        a.movs += movs; acum.set(cuenta, a);
      };
      // Las cuentas cuyo banco NO cubre el mes: ContPAQi va por pareja. Sin `cuadre`, ninguna.
      const porPareja = new Map<string, { id: string; account_label: string }>();
      if (cuadre) {
        for (const a of accounts as { id: string; account_label: string | null; contpaqi_cuenta: string | null }[]) {
          if (a.account_label && a.contpaqi_cuenta && !this.cubreElMes(cuadre.ventana, a.account_label)) porPareja.set(a.contpaqi_cuenta, { id: a.id, account_label: a.account_label });
        }
      }
      // El mes contable de siempre para las que sí lo cubren (y para la ruta /contpaqi-compare).
      const agregado = await trx('analytics.contpaqi_bank_movements')
        .where('tenant_id', tenantId).andWhere('anio_mes', period)
        .modify((q: Knex.QueryBuilder) => { if (porPareja.size) q.whereNotIn('cuenta', Array.from(porPareja.keys())); })
        .groupBy('cuenta').select('cuenta')
        .select(trx.raw(`COALESCE(SUM(importe) FILTER (WHERE flujo='deposito'),0) AS dep`))
        .select(trx.raw(`COALESCE(SUM(importe) FILTER (WHERE flujo='retiro'),0) AS ret`))
        .select(trx.raw('COUNT(*)::int AS movs')) as { cuenta: string; dep: string; ret: string; movs: number }[];
      for (const r of agregado) { suma(r.cuenta, 'deposito', n(r.dep), Number(r.movs) || 0); suma(r.cuenta, 'retiro', n(r.ret), 0); }
      // [CB.86] El % casado (CP.8.89) sale del MISMO pareo que el cuadre: contra el banco de la cuenta (la descarga donde
      // cuadra) y con ±$1. Antes era una consulta aparte, al centavo y contra el libro, y su cruce con el detalle (±$1)
      // fallaba en el mes abierto: 51.1 % contra 52.1 % en nov-2026 (test-newdb-bank-threeway-cobertura).
      const casado = { banco_c: 0, casado_c: 0, sin_poliza_movs: 0 };
      if (cuadre) {
        const enlazadas = new Map<string, { id: string; account_label: string }>();
        for (const a of accounts as { id: string; account_label: string | null; contpaqi_cuenta: string | null }[]) {
          if (a.account_label && a.contpaqi_cuenta) enlazadas.set(a.contpaqi_cuenta, { id: a.id, account_label: a.account_label });
        }
        const ctas = Array.from(enlazadas.keys());
        const polizas = ctas.length ? (await trx('analytics.contpaqi_bank_movements')
          .where('tenant_id', tenantId).andWhere('anio_mes', period).whereIn('cuenta', ctas).whereIn('flujo', ['deposito', 'retiro'])
          .select('cuenta', 'flujo', 'importe')
          .orderBy([{ column: 'fecha' }, { column: 'id_movimiento' }]) as { cuenta: string; flujo: string; importe: string }[])
          .map((p) => ({ cuenta: p.cuenta, flujo: p.flujo, dir: (p.flujo === 'deposito' ? 'in' : 'out') as 'in' | 'out', importe: n(p.importe) })) : [];
        const libroDe = await this.bancoDelLibro(trx, period, Array.from(enlazadas.values()).filter((c) => !cuadre.banco.descarga.has(c.account_label)).map((c) => c.id));
        const cent = (v: number) => Math.round(v * 100);
        for (const [cta, c] of enlazadas) {
          const banco: RenglonDelBanco[] = cuadre.banco.descarga.get(c.account_label)?.renglones ?? libroDe.get(c.id) ?? [];
          const pol = polizas.filter((p) => p.cuenta === cta);
          const par = parearPorImporte(banco, pol);
          banco.forEach((b, i) => { casado.banco_c += cent(b.importe); if (par.has(i)) casado.casado_c += cent(b.importe); else casado.sin_poliza_movs++; });
          if (!porPareja.has(cta)) continue;
          // Banco que no cubre el mes: entra sólo lo que casó (el mismo pareo), lo demás va aparte.
          const tomadas = new Set(par.values());
          if (!acum.has(cta)) acum.set(cta, { cuenta: cta, dep: 0, ret: 0, movs: 0 });
          const sp = { in: 0, out: 0, movs: 0 };
          pol.forEach((p, i) => {
            if (tomadas.has(i)) suma(cta, p.flujo, p.importe, 1);
            else { sp[p.dir] += p.importe; sp.movs++; }
          });
          sinParejaDe.set(cta, sp);
          sinPareja.in += sp.in; sinPareja.out += sp.out; sinPareja.movs += sp.movs;
        }
      }
      const cpq = Array.from(acum.values());
      const cpqByCuenta = new Map(cpq.map((c) => [c.cuenta, c]));
      const r2 = (v: number) => Math.round(v * 100) / 100;
      const sumaDir = (rs: readonly RenglonDelBanco[], dir: 'in' | 'out') => rs.reduce((t, x) => t + (x.dir === dir ? x.importe : 0), 0);
      const rows = accounts.map((a: any) => {
        const st: any = stByAcct.get(a.id);
        const c: any = a.contpaqi_cuenta ? cpqByCuenta.get(a.contpaqi_cuenta) : null;
        // [CB.85] La cuenta que usa la descarga suma sus renglones; las demás, el total del libro de siempre.
        const desc = cuadre?.banco.descarga.get(a.account_label);
        const exIn = desc ? r2(sumaDir(desc.renglones, 'in')) : n(st?.total_in);
        const exOut = desc ? r2(sumaDir(desc.renglones, 'out')) : n(st?.total_out);
        // r2: la suma por día se acumula en JS y arrastraría ruido de coma flotante.
        const cpIn = c ? r2(c.dep) : 0, cpOut = c ? r2(c.ret) : 0;
        const sp = a.contpaqi_cuenta ? sinParejaDe.get(a.contpaqi_cuenta) : undefined;
        return {
          id: a.id, bank: a.bank, account_label: a.account_label, alias: a.alias, kind: a.kind,
          contpaqi_cuenta: a.contpaqi_cuenta, contpaqi_cuenta_nombre: a.contpaqi_cuenta_nombre, linked: !!a.contpaqi_cuenta,
          excel_in: exIn, excel_out: exOut, contpaqi_in: cpIn, contpaqi_out: cpOut,
          delta_in: r2(exIn - cpIn), delta_out: r2(exOut - cpOut), contpaqi_movs: c ? Number(c.movs) : 0,
          /** [CB.85] Pólizas del mes sin pareja en el banco cargado (sólo si el banco no cubre el mes). */
          contpaqi_sin_pareja_in: sp ? r2(sp.in) : 0, contpaqi_sin_pareja_out: sp ? r2(sp.out) : 0,
        };
      });
      const tot = rows.reduce((s: any, r: any) => ({
        excel_in: s.excel_in + r.excel_in, excel_out: s.excel_out + r.excel_out,
        contpaqi_in: s.contpaqi_in + r.contpaqi_in, contpaqi_out: s.contpaqi_out + r.contpaqi_out,
      }), { excel_in: 0, excel_out: 0, contpaqi_in: 0, contpaqi_out: 0 });
      return {
        period, linked: rows.filter((r: any) => r.linked).length, rows,
        totals: { ...tot, delta_in: r2(tot.excel_in - tot.contpaqi_in), delta_out: r2(tot.excel_out - tot.contpaqi_out) },
        /** [CB.85] ContPAQi sin pareja en el banco cargado, de las cuentas cuyo banco no cubre el mes. */
        contpaqi_sin_pareja: { in: r2(sinPareja.in), out: r2(sinPareja.out), movs: sinPareja.movs },
        /** [CB.86] El dinero del banco de las cuentas enlazadas y cuánto tiene su póliza (centavos). Sólo con `cuadre`. */
        casado,
      };
    });
  }

  /**
   * CP.2 drill — ¿DÓNDE está el descuadre de una cuenta? Enfrenta movimiento a movimiento el
   * estado de cuenta del banco (finance.bank_movements) contra las pólizas de ContPAQi
   * (analytics.contpaqi_bank_movements) para el periodo, casa por importe exacto dentro de cada
   * dirección (depósito/retiro) y devuelve los HUÉRFANOS de cada lado:
   *   • banco sin póliza  → la contabilidad no registró ese movimiento (o va en otra cuenta).
   *   • póliza sin banco   → la contabilidad registró algo que el banco no movió (o mes distinto).
   * La suma de huérfanos explica el Δ. Requiere la cuenta enlazada (contpaqi_cuenta).
   */
  async contpaqiAccountDetail(period?: string, accountId?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    if (!accountId) throw new BadRequestException('account_id requerido');
    return this.tk.run(async (trx) => {
      const acct = await trx('finance.bank_accounts').where('id', accountId).first();
      if (!acct) throw new BadRequestException('cuenta de banco no encontrada');

      const bankRows = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('st.period', period).andWhere('bm.bank_account_id', accountId).whereNull('bm.deleted_at')
        .select('bm.id', 'bm.movement_date', 'bm.amount_in', 'bm.amount_out', 'bm.concept',
          'bm.raw_type', 'bm.raw_code', 'mc.name as category_name')
        .orderBy([{ column: 'bm.movement_date' }, { column: 'bm.id' }]);

      const cpqRows = acct.contpaqi_cuenta
        ? await trx('analytics.contpaqi_bank_movements')
            .where({ tenant_id: tenantId, anio_mes: period, cuenta: acct.contpaqi_cuenta })
            .select('id_movimiento', 'fecha', 'flujo', 'importe', 'poliza_tipo', 'poliza_folio', 'concepto')
            .orderBy([{ column: 'fecha' }, { column: 'poliza_folio' }])
        : [];

      const r2 = (v: number) => Math.round(v * 100) / 100;
      const cents = (v: any) => Math.round(n(v) * 100);

      // Reconciliación greedy por importe con tolerancia ±$1 (CB.36). Los centavos de
      // captura (Excel vs ContPAQi) NO son descuadre: antes casaba por centavos EXACTOS →
      // el mismo pago (banco $X.50 vs libro $X.45) salía en ambas columnas "solo aquí".
      // Exacto primero, luego el candidato más cercano dentro de ±$1.
      const AMT_TOL = 100;
      const reconcile = (
        bankSide: any[], cpqSide: any[],
        bankAmt: (r: any) => number,
      ) => {
        const cpqByAmt = new Map<number, any[]>();
        for (const c of cpqSide) {
          const k = cents(c.importe);
          (cpqByAmt.get(k) ?? cpqByAmt.set(k, []).get(k)!).push(c);
        }
        const bankOnly: any[] = []; let matched = 0, matchedAmt = 0;
        for (const b of bankSide) {
          const t = cents(bankAmt(b));
          let hit = false;
          for (let d = 0; d <= AMT_TOL && !hit; d++) {
            for (const cand of d === 0 ? [t] : [t - d, t + d]) {
              const bucket = cpqByAmt.get(cand);
              if (bucket && bucket.length) { bucket.shift(); hit = true; break; }
            }
          }
          if (hit) { matched++; matchedAmt += bankAmt(b); }
          else {
            bankOnly.push({
              id: b.id, fecha: b.movement_date, importe: r2(bankAmt(b)),
              concepto: b.concept || null, tipo: b.raw_type || null, codigo: b.raw_code || null, categoria: b.category_name || null,
            });
          }
        }
        const cpqOnly: any[] = [];
        for (const arr of cpqByAmt.values()) for (const c of arr) cpqOnly.push({
          id: c.id_movimiento, fecha: c.fecha, importe: r2(n(c.importe)),
          concepto: c.concepto || null, poliza_tipo: c.poliza_tipo, poliza_folio: c.poliza_folio,
        });
        cpqOnly.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
        const bankTotal = r2(bankSide.reduce((s, r) => s + bankAmt(r), 0));
        const cpqTotal = r2(cpqSide.reduce((s, r) => s + n(r.importe), 0));
        return {
          bank_total: bankTotal, contpaqi_total: cpqTotal, delta: r2(bankTotal - cpqTotal),
          matched_count: matched, matched_amount: r2(matchedAmt),
          bank_only: bankOnly, contpaqi_only: cpqOnly,
          bank_only_amount: r2(bankOnly.reduce((s, r) => s + r.importe, 0)),
          contpaqi_only_amount: r2(cpqOnly.reduce((s, r) => s + r.importe, 0)),
        };
      };

      const depBank = bankRows.filter((b: any) => n(b.amount_in) > 0);
      const retBank = bankRows.filter((b: any) => n(b.amount_out) > 0);
      const depCpq = cpqRows.filter((c: any) => c.flujo === 'deposito');
      const retCpq = cpqRows.filter((c: any) => c.flujo === 'retiro');

      const deposits = reconcile(depBank, depCpq, (r) => n(r.amount_in));
      const withdrawals = reconcile(retBank, retCpq, (r) => n(r.amount_out));

      return {
        period,
        account: {
          id: acct.id, bank: acct.bank, account_label: acct.account_label, alias: acct.alias,
          contpaqi_cuenta: acct.contpaqi_cuenta, contpaqi_cuenta_nombre: acct.contpaqi_cuenta_nombre,
          linked: !!acct.contpaqi_cuenta,
        },
        deposits, withdrawals,
      };
    });
  }

  /**
   * CP.2 factoraje — El "FACTORAJE" del Excel NO es una cuenta de banco 102 ni un préstamo SOFOM:
   * son "compras con factoraje" a PROVEEDORES (factoraje a proveedores / reverse factoring). Por eso
   * se cuadra por PROVEEDOR, no contra una cuenta: agrupa las compras factoradas del Excel por
   * proveedor y las contrasta contra ese proveedor en ContPAQi — su CxP (212xxx) y su costo (50xxx),
   * casando por nombre. Es CONTEXTO honesto ("¿la compra factorada está en libros?"), no un cuadre
   * $0: los montos difieren por IVA/bruto-neto/timing. Requiere movimientos en la cuenta kind=factoraje.
   */
  async factorajeCompare(period?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    return this.tk.run(async (trx) => {
      const r2 = (v: number) => Math.round(v * 100) / 100;

      // Excel: movimientos de la cuenta de factoraje, agrupados por proveedor (concepto).
      const excelRows = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .where('st.period', period).andWhere('ba.kind', 'factoraje').whereNull('bm.deleted_at')
        .select('bm.concept', 'bm.amount_in', 'bm.amount_out');
      const byProv = new Map<string, { proveedor: string; excel_in: number; excel_out: number; movs: number }>();
      for (const r of excelRows as any[]) {
        const nombre = String(r.concept || '(sin proveedor)').trim();
        const k = normKey(nombre);
        const acc = byProv.get(k) ?? { proveedor: nombre, excel_in: 0, excel_out: 0, movs: 0 };
        acc.excel_in += n(r.amount_in); acc.excel_out += n(r.amount_out); acc.movs++;
        byProv.set(k, acc);
      }

      // Identidad de las CxP de proveedor (212x) — de TODOS los periodos, para identificar al
      // proveedor aunque su CxP no tenga movimiento en el mes (p.ej. Bolsas empieza a mover en mayo).
      const cxpIdent = await trx('analytics.contpaqi_ledger_monthly')
        .where('tenant_id', tenantId).andWhere('cuenta', 'like', '212%')
        .distinct('cuenta', 'cuenta_nombre');
      const cxpRich = (cxpIdent as any[]).map((c) => ({ cuenta: c.cuenta, nombre: String(c.cuenta_nombre).trim(), tokens: nameTokens(c.cuenta_nombre) }));

      // Movimiento del periodo (CxP 212x + costo 50x) para poblar los montos.
      const periodMov = await trx('analytics.contpaqi_ledger_monthly')
        .where({ tenant_id: tenantId, anio_mes: period })
        .andWhere((q: any) => q.where('cuenta', 'like', '212%').orWhere('cuenta', 'like', '50%'))
        .select('cuenta', 'cuenta_nombre', 'saldo_ini', 'cargos', 'abonos');
      const movByCuenta = new Map<string, any>((periodMov as any[]).map((m) => [m.cuenta, m]));
      const costoRich = (periodMov as any[]).filter((m) => String(m.cuenta).startsWith('50')).map((m) => ({ ...m, tokens: nameTokens(m.cuenta_nombre) }));

      const rows = Array.from(byProv.values()).map((p) => {
        const tk = nameTokens(p.proveedor);
        let cxp: any = null, cxpScore = 0;
        for (const c of cxpRich) { const sc = nameScore(tk, c.tokens); if (sc >= 0.6 && sc > cxpScore) { cxpScore = sc; cxp = c; } }
        const mov = cxp ? movByCuenta.get(cxp.cuenta) : null;
        let costoCargos = 0, costoCtas = 0;
        for (const c of costoRich) { if (nameScore(tk, c.tokens) >= 0.6) { costoCargos += n(c.cargos); costoCtas++; } }
        return {
          proveedor: p.proveedor, excel_in: r2(p.excel_in), excel_out: r2(p.excel_out), movs: p.movs,
          cxp_cuenta: cxp?.cuenta ?? null, cxp_nombre: cxp ? cxp.nombre : null,
          cxp_saldo_ini: mov ? r2(n(mov.saldo_ini)) : 0, cxp_cargos: mov ? r2(n(mov.cargos)) : 0, cxp_abonos: mov ? r2(n(mov.abonos)) : 0,
          costo_cargos: r2(costoCargos), costo_cuentas: costoCtas,
          match_score: r2(cxpScore), matched: !!cxp || costoCtas > 0,
        };
      }).sort((a, b) => b.excel_out - a.excel_out);

      const tot = rows.reduce((s, r) => ({
        excel_in: s.excel_in + r.excel_in, excel_out: s.excel_out + r.excel_out,
        costo_cargos: s.costo_cargos + r.costo_cargos,
      }), { excel_in: 0, excel_out: 0, costo_cargos: 0 });

      return {
        period, proveedores: rows.length, matched: rows.filter((r) => r.matched).length, rows,
        totals: { excel_in: r2(tot.excel_in), excel_out: r2(tot.excel_out), costo_cargos: r2(tot.costo_cargos) },
      };
    });
  }

  /** Catálogo de categorías limpias (alineado a Kepler). */
  async categories() {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      return trx('finance.movement_categories')
        .select('id', 'code', 'name', 'flow', 'kepler_account', 'group_key', 'kepler_note', 'sort_order', 'active')
        .orderBy('sort_order');
    });
  }

  /** Periodos con estados de cuenta cargados (más reciente primero). */
  async periods(): Promise<string[]> {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const rows = await trx('finance.bank_statements').distinct('period').orderBy('period', 'desc');
      return rows.map((r: any) => r.period);
    });
  }

  /** Estados de cuenta de un periodo (por cuenta) con totales. */
  async statements(period?: string) {
    this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    return this.tk.run(async (trx) => {
      const rows = await trx('finance.bank_statements as st')
        .join('finance.bank_accounts as ba', 'ba.id', 'st.bank_account_id')
        .where('st.period', period)
        .select('st.id', 'st.bank_account_id', 'ba.bank', 'ba.account_label', 'ba.alias', 'ba.kind',
          'st.opening_balance', 'st.closing_balance', 'st.total_in', 'st.total_out',
          'st.source_file', 'st.status', 'st.imported_at')
        .orderBy([{ column: 'ba.kind' }, { column: 'ba.bank' }, { column: 'ba.account_label' }]);
      return rows.map((r: any) => ({
        ...r,
        opening_balance: n(r.opening_balance), closing_balance: n(r.closing_balance),
        total_in: n(r.total_in), total_out: n(r.total_out),
      }));
    });
  }

  /**
   * Movimientos filtrados (grid). Pagina; devuelve total para el contador. Del más nuevo al más viejo (CB.64: lo que
   * se viene a ver es lo de hoy; antes salían primero los del día 1 y el tope de 500 dejaba fuera los últimos días).
   *
   * `[CB.64]` Con `period`, la descarga del banco entra a la MISMA lista (Edgar, 2026-11-12: «una sola interfaz»):
   * cada renglón del libro dice si la descarga lo trae (`en_descarga`), y los renglones de la descarga que el libro no
   * tiene vienen como filas con `fuente: 'descarga'` y su `motivo`. No tienen categoría ni conciliación (no están en
   * `bank_movements`), así que un filtro de categoría, grupo, «sin clasificar» o conciliación los deja fuera.
   */
  async movements(q: ListMovementsQuery) {
    this.tenantCtx.requireTenantId();
    // [CB.62.18] El acceso directo: ids concretos del libro. Se resuelve antes que nada porque cambia dos reglas
    // —no pide periodo y no mezcla la descarga— y porque un id mal formado no debe llegar a la consulta.
    const porId = idsDeMovimiento(q.movement_ids);
    if (String(q.movement_ids ?? '').trim() && !porId.length) throw new BadRequestException('movement_ids no trae ningún id válido');
    if (!porId.length && !q.period && !q.account_id) throw new BadRequestException('period o account_id requerido');
    const limit = Math.min(1000, Math.max(1, Number(q.limit) || 200));
    const offset = Math.max(0, Number(q.offset) || 0);
    return this.tk.run(async (trx) => {
      // [CB.62.18] Con ids no hace falta leer la descarga entera: lo pedido son movimientos del LIBRO, por nombre.
      const descarga = q.period && !porId.length ? await leerDescargaDelPeriodo(trx, q.period, q.account_id || undefined) : null;
      // [CB.65] Lo de la descarga trae su categoría (la del clasificador, la misma que se escribe al «usar el banco»):
      // los filtros de categoría y de grupo la alcanzan. «Sin clasificar» y conciliación siguen siendo del libro:
      // son trabajo sobre el libro, y un renglón de la descarga no se reclasifica ni se concilia aquí.
      type Cat = { id: string; code: string; name: string; group_key: string | null };
      const catDe = new Map<string, Cat>(descarga?.solo.size
        ? (await trx('finance.movement_categories').select('id', 'code', 'name', 'group_key')).map((c: Cat) => [c.code, c]) : []);
      const catDeDescarga = (id: string): Cat | null => {
        const c = descarga?.categoria.get(id)?.codigo;
        return c && c !== 'sin_clasificar' ? catDe.get(c) ?? null : null;
      };
      // [CB.90] Sin categoría = grupo «sin_clasificar», igual que la leyenda la pinta y que el resto del servicio la suma
      // (`COALESCE(mc.group_key,'sin_clasificar')`). Antes el grupo comparaba `group_key` crudo: lo sin categoría tiene
      // NULL, así que «Sin clasificar» nunca traía nada (medido en prod el 2026-11-23: 86 renglones de noviembre sin
      // categoría, la ventana decía «0 movimientos»).
      const grupoDeDescarga = (id: string) => catDeDescarga(id)?.group_key ?? 'sin_clasificar';
      const idsDescarga = Array.from(descarga?.solo.keys() ?? []).filter((id) =>
        (!q.category_id || catDeDescarga(id)?.id === q.category_id) && (!q.group_key || grupoDeDescarga(id) === q.group_key));
      // [BFU.4.5.6] Por área / lo que falta ligar: los renglones que `leerFila` pone ahí, con los MISMOS hechos y la misma
      // regla que la cifra «quién explica cada peso» — el número y la lista que abre no pueden contar distinto. Sólo hay
      // área en el universo del motor (la descarga del banco ya en el libro): lo que la descarga trae y el libro no, no entra.
      // [BFU.4.5.12] Y por dirección (entradas / salidas), por origen de la entrada y por sucursal del corte: el grupo lo
      // decide `grupoDeLaFila`, la misma pieza que arma la cifra. [BFU.4.5.14] En las salidas el área es la del grupo
      // (lo que fue a otra cuenta tuya es `traspaso`, no el área que lo atiende), y `de_fuera` quita ese grupo.
      let idsDelArea: string[] | null = null;
      const direccion = q.direccion === 'entra' || q.direccion === 'sale' ? q.direccion : null;
      const deFuera = q.de_fuera === 'true';
      if (q.area || q.por_ligar === 'true' || direccion || q.origen || q.sucursal_venta || deFuera) {
        if (!q.period) throw new BadRequestException('el filtro por área, dirección u origen necesita el periodo');
        const hoy = todayMx();
        idsDelArea = (await leerHechosDelPeriodo(trx, q.period)).filter((h) => {
          const l = leerFila(h, hoy), g = grupoDeLaFila(h, hoy);
          return (!q.area || (direccion === 'sale' ? g.grupo : l.area) === q.area) && (q.por_ligar !== 'true' || l.explicado === false)
            && (!deFuera || (g.direccion !== null && g.grupo !== 'traspaso'))
            && (!direccion || g.direccion === direccion)
            && (!q.origen || (g.direccion === 'entra' && g.grupo === q.origen))
            && (!q.sucursal_venta || h.sucursal_doc === q.sucursal_venta);
        }).map((h) => h.id);
      }
      const soloDelLibro = q.uncategorized === 'true' || !!q.recon_status || idsDelArea !== null;
      const conLibro = q.contra_descarga !== 'solo_descarga';
      const conDescarga = idsDescarga.length > 0 && !soloDelLibro && q.contra_descarga !== 'no_trae';
      const base = () => {
        const b = trx('finance.bank_movements as bm')
          .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
          .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
          .leftJoin('finance.bank_statements as st', 'st.id', 'bm.statement_id');
        b.whereNull('bm.deleted_at'); // CB.23.3 — oculta filas barridas del Sheet
        b.whereRaw(`coalesce(ba.kind,'bank') <> 'cash'`); // CG — la caja general vive en su página, no en Bancos
        // [CB.62.18] El id manda sobre el periodo: lo pedido es ESTE movimiento, no «éste si cae en el mes abierto».
        if (porId.length) { b.whereIn('bm.id', porId); return b; }
        if (q.period) b.where('st.period', q.period);
        if (q.account_id) b.where('bm.bank_account_id', q.account_id);
        if (q.category_id) b.where('bm.category_id', q.category_id);
        if (q.group_key) b.whereRaw(`COALESCE(mc.group_key, 'sin_clasificar') = ?`, [q.group_key]); // [CB.90]
        if (q.uncategorized === 'true') b.whereNull('bm.category_id');
        if (q.recon_status) b.where('bm.recon_status', q.recon_status);
        if (q.search) {
          // `[BU.2.2]` Motor único: concepto, código crudo y sucursal, palabra por palabra.
          applySmartSearch(b, q.search, { columns: ['bm.concept', 'bm.raw_code', 'bm.sucursal'] });
        }
        if (q.contra_descarga === 'no_trae') b.whereIn('bm.id', Array.from(descarga?.no_trae ?? []));
        if (idsDelArea) b.whereIn('bm.id', idsDelArea); // [BFU.4.5.6] vacío = ningún renglón (knex lo vuelve un falso)
        return b;
      };
      // [CB.64] Los renglones de la descarga que el libro no tiene, con los mismos filtros que aplican (cuenta y búsqueda).
      const baseDescarga = () => {
        const b = trx('finance.bank_statement_lines as sl')
          .join('finance.bank_accounts as ba', 'ba.id', 'sl.bank_account_id')
          .join('finance.bank_statement_files as f', 'f.id', 'sl.file_id')
          .whereIn('sl.id', idsDescarga);
        if (q.account_id) b.where('sl.bank_account_id', q.account_id);
        if (q.search) applySmartSearch(b, q.search, { columns: ['sl.concept', 'sl.reference'] });
        return b;
      };
      const contar = async (b: Knex.QueryBuilder) => Number((await b.count({ count: '*' }))[0].count);
      const total = (conLibro ? await contar(base()) : 0) + (conDescarga ? await contar(baseDescarga()) : 0);
      // El folio REAL conciliado (leftJoin solo en las filas, no en el count: runMatch
      // parea 1:1, así que a lo más hay un match por movimiento). Esto distingue la
      // "regla contable" (mc.kepler_account) del cruce verificado (rm.kepler_doc_folio).
      const delLibro = () => base()
        // CB.27 — un movimiento puede tener N matches (pase agrupado 1:N); DISTINCT ON deja
        // uno representativo (el de mayor monto) para no duplicar filas del grid.
        .leftJoin(trx.raw(`(SELECT DISTINCT ON (bank_movement_id) bank_movement_id, kepler_doc_tipo, kepler_doc_folio
             FROM finance.bank_recon_matches ORDER BY bank_movement_id, kepler_amount DESC NULLS LAST) as rm`),
          'rm.bank_movement_id', 'bm.id')
        .select('bm.id', 'bm.movement_date', 'ba.bank', 'ba.account_label', 'bm.bank_account_id',
          'bm.category_id', 'mc.code as category_code', 'mc.name as category_name', 'mc.group_key',
          'mc.kepler_account', 'bm.raw_type', 'bm.raw_code', 'bm.sucursal', 'bm.concept',
          'bm.amount_in', 'bm.amount_out', 'bm.running_balance', 'bm.recon_status',
          'rm.kepler_doc_tipo', 'rm.kepler_doc_folio', 'bm.sync_source',
          trx.raw("'libro'::text as fuente"), trx.raw('null::text as referencia'),
          trx.raw('null::timestamptz as subido_en'), trx.raw('null::text as subido_por'));
      // Las columnas que la descarga no tiene van como `null` sin tipo: en el UNION toman el tipo del libro.
      const deDescarga = () => baseDescarga()
        .select('sl.id', 'sl.movement_date', 'ba.bank', 'ba.account_label', 'sl.bank_account_id',
          trx.raw('null as category_id'), trx.raw('null as category_code'), trx.raw('null as category_name'), trx.raw('null as group_key'),
          trx.raw('null as kepler_account'), trx.raw('null as raw_type'), trx.raw('null as raw_code'), trx.raw('null as sucursal'), 'sl.concept',
          'sl.amount_in', 'sl.amount_out', 'sl.running_balance', trx.raw('null as recon_status'),
          trx.raw('null as kepler_doc_tipo'), trx.raw('null as kepler_doc_folio'), trx.raw('null as sync_source'),
          trx.raw("'descarga' as fuente"), 'sl.reference as referencia', 'f.created_at as subido_en', 'f.created_by as subido_por');
      const fuente = conLibro && conDescarga ? trx.queryBuilder().from(trx.raw('(? union all ?) as u', [delLibro(), deDescarga()]))
        : conLibro ? trx.queryBuilder().from(delLibro().as('u'))
        : conDescarga ? trx.queryBuilder().from(deDescarga().as('u'))
        : null;
      const rows = fuente
        ? await fuente.select('*').orderBy([{ column: 'movement_date', order: 'desc' }, { column: 'id', order: 'desc' }]).limit(limit).offset(offset)
        : [];
      const enDescarga = (r: { id: string; fuente: string; sync_source?: string | null }) =>
        r.fuente === 'descarga' || !descarga ? null
        : r.sync_source === 'banco' ? 'es_descarga'
        : descarga.trae.has(r.id) ? 'trae'
        : descarga.no_trae.has(r.id) ? 'no_trae'
        : null;
      return {
        total,
        // La fila sale de un `select('*')` sobre la unión libro + descarga, así que además de las
        // columnas que esta función toca arrastra las del esquema que el llamador reexpide con el
        // spread. Se nombran las que se leen y el resto queda `unknown`: tipado real, sin `any`.
        rows: rows.map((r: {
          id: string;
          fuente: string;
          sync_source?: string | null;
          amount_in: unknown;
          amount_out: unknown;
          running_balance: unknown;
          [columna: string]: unknown;
        }) => {
          const cat = r.fuente === 'descarga' ? catDeDescarga(r.id) : null;
          return {
            ...r,
            ...(r.fuente === 'descarga' ? {
              category_id: cat?.id ?? null, category_code: cat?.code ?? null, category_name: cat?.name ?? null, group_key: cat?.group_key ?? null,
              // [CB.65] Quién le puso la categoría: el texto del banco, un depósito sin otra señal, o una regla del libro.
              categoria_por: descarga?.categoria.get(r.id)?.por ?? null,
            } : {}),
            amount_in: n(r.amount_in), amount_out: n(r.amount_out),
            running_balance: r.running_balance === null ? null : n(r.running_balance),
            en_descarga: enDescarga(r),
            motivo: r.fuente === 'descarga' ? descarga?.solo.get(r.id) ?? null : null,
          };
        }),
        // [CB.64] Del mes y de la cuenta a la vista; null = el periodo no tiene descarga (no se afirma nada).
        descarga: descarga?.resumen ?? null,
      };
    });
  }

  /**
   * CB.15.2 — Flujo de UN movimiento ("de dónde viene"). Para un PAGO: su cadena
   * compra→recepción→factura→pago (analytics.expense_doc_chain) + mini-cuadre banco
   * vs Kepler 102 de ese proveedor en el mes. Para un DEPÓSITO (cobranza): cómo lo
   * tiene Kepler (partido en pólizas UA0501). El match por beneficiario reusa el mismo
   * scoring de nombres del matcher (tokens significativos ≥0.5) → contexto honesto, NO
   * un cruce 1:1 exacto (eso se declara en la nota).
   */
  async movementFlow(id: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!id) throw new BadRequestException('id requerido');
    return this.tk.run(async (trx) => {
      const m = await trx('finance.bank_movements as bm')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .leftJoin('finance.bank_recon_matches as rm', 'rm.bank_movement_id', 'bm.id')
        .where('bm.id', id).whereNull('bm.deleted_at')
        .select('bm.id', 'bm.movement_date', 'ba.bank', 'ba.account_label', 'bm.concept',
          'bm.raw_type', 'bm.raw_code', 'bm.sucursal', 'bm.amount_in', 'bm.amount_out', 'bm.recon_status',
          'mc.name as category_name', 'mc.group_key', 'mc.kepler_account',
          'rm.kepler_doc_tipo', 'rm.kepler_doc_folio', 'st.period')
        .first();
      if (!m) throw new BadRequestException('movimiento no encontrado');

      const period: string = m.period;
      const fmt = (v: number) => Number(v || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
      const esRetiro = n(m.amount_out) > 0;
      const movement = {
        id: m.id, fecha: m.movement_date, bank: m.bank, account_label: m.account_label,
        concept: m.concept, raw_type: m.raw_type, raw_code: m.raw_code, sucursal: m.sucursal,
        categoria: m.category_name, grupo: m.group_key, kepler_account: m.kepler_account,
        es_retiro: esRetiro, monto: esRetiro ? n(m.amount_out) : n(m.amount_in),
        recon_status: m.recon_status,
        kepler_folio: m.kepler_doc_folio ? `${m.kepler_doc_tipo || ''} ${m.kepler_doc_folio}`.trim() : null,
      };

      const tok = nameTokens(m.concept);
      const strongest = tok.size ? Array.from(tok).sort((a, b) => b.length - a.length)[0] : null;
      // Match por SOLAPAMIENTO de tokens como substring (no set-equality): exige ≥2
      // tokens del movimiento presentes en la contraparte (o ≥1 si solo hay 1 token
      // significativo). Cacha "Tlmk"⊂"TLMKT" y plaza (Morelia) juntos → incluye "TLMKT
      // Morelia", excluye "RD Morelia" (solo comparte plaza). Más preciso que nameScore
      // para el cross-naming banco(vendedor)↔Kepler(plaza), y preserva proveedores (Mondelez).
      const normCp = (s: any) => normKey(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
      const need = Math.min(2, tok.size);
      const matchCp = (contraparte: any): boolean => {
        if (!tok.size) return false;
        const c = normCp(contraparte);
        let hits = 0;
        for (const t of tok) if (c.includes(t)) hits++;
        return hits >= need;
      };
      const [yy, mm] = period.split('-').map(Number);
      const ini = `${period}-01`;
      const fin = mm >= 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;

      // DEPÓSITO (cobranza): cómo Kepler lo tiene (repartido por venta).
      if (!esRetiro) {
        let cobranza = { kepler_movs: 0, kepler_suma: 0 };
        let docs: any[] = [];
        if (strongest) {
          const rows = await trx('analytics.bank_postings')
            .where({ tenant_id: tenantId, anio_mes: period, cargo_abono: 'C' })
            .whereILike('contraparte', `%${strongest}%`)
            .select('doc_tipo', 'folio', 'fecha', 'importe', 'contraparte', 'forma')
            .orderBy([{ column: 'fecha' }, { column: 'folio' }]);
          const match = (rows as any[]).filter((r) => matchCp(r.contraparte));
          cobranza = { kepler_movs: match.length, kepler_suma: Math.round(match.reduce((s, r) => s + n(r.importe), 0) * 100) / 100 };
          docs = match.slice(0, 500).map((r) => ({ doc_tipo: r.doc_tipo, folio: r.folio, fecha: r.fecha, importe: n(r.importe), contraparte: r.contraparte, forma: r.forma }));
        }
        return { period, movement, tipo: 'deposito', proveedor: null, cadena: [], cobranza, docs,
          nota: cobranza.kepler_movs
            ? `Es cobranza. El banco lo registra como UN depósito; en Kepler está repartido en ${cobranza.kepler_movs} pólizas de cobranza (ventas cobradas) este mes (suman ${fmt(cobranza.kepler_suma)}). Abajo están los folios individuales. Por eso no hay una línea con este monto exacto en Kepler — se cuadra por total, no 1 a 1.`
            : 'Es cobranza (un depósito). Los depósitos no se concilian 1 a 1 contra el 102: el banco los agrupa distinto que Kepler. Se cuadran por total.' };
      }

      // PAGO: cadena del proveedor en el mes + mini-cuadre banco vs Kepler.
      let cadena: any[] = [];
      let proveedor: any = null;
      let docs: any[] = [];
      if (strongest) {
        const chainRows = await trx('analytics.expense_doc_chain')
          .where('tenant_id', tenantId)
          .whereILike('beneficiario', `%${strongest}%`)
          .whereRaw('factura_fecha >= ? AND factura_fecha < ?', [ini, fin])
          .select('factura_folio', 'factura_fecha', 'orden_folio', 'recepcion_folio', 'pago_folio', 'pago_fecha', 'beneficiario', 'total', 'lead_days', 'pago_days', 'match_confidence')
          .orderBy('total', 'desc').limit(20);
        cadena = (chainRows as any[]).filter((r) => nameScore(tok, nameTokens(r.beneficiario)) >= 0.5)
          .slice(0, 12).map((r) => ({ ...r, total: n(r.total) }));

        const bankRows = await trx('finance.bank_movements as bm')
          .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
          .where('st.period', period).where('bm.amount_out', '>', 0).whereNull('bm.deleted_at')
          .whereILike('bm.concept', `%${strongest}%`)
          .select('bm.concept', 'bm.amount_out');
        const bankMatch = (bankRows as any[]).filter((r) => matchCp(r.concept));
        const keplerRows = await trx('analytics.bank_postings')
          .where({ tenant_id: tenantId, anio_mes: period, cargo_abono: 'A' })
          .whereILike('contraparte', `%${strongest}%`)
          .select('doc_tipo', 'folio', 'fecha', 'contraparte', 'importe', 'forma')
          .orderBy([{ column: 'fecha' }, { column: 'folio' }]);
        const keplerMatch = (keplerRows as any[]).filter((r) => matchCp(r.contraparte));
        proveedor = {
          nombre: cadena[0]?.beneficiario || keplerMatch[0]?.contraparte || m.concept,
          banco_total_mes: Math.round(bankMatch.reduce((s, r) => s + n(r.amount_out), 0) * 100) / 100,
          banco_movs: bankMatch.length,
          kepler_total_mes: Math.round(keplerMatch.reduce((s, r) => s + n(r.importe), 0) * 100) / 100,
          kepler_movs: keplerMatch.length,
        };
        docs = keplerMatch.slice(0, 500).map((r) => ({ doc_tipo: r.doc_tipo, folio: r.folio, fecha: r.fecha, importe: n(r.importe), contraparte: r.contraparte, forma: r.forma }));
      }
      return { period, movement, tipo: 'pago', proveedor, cadena, cobranza: null, docs,
        nota: cadena.length
          ? 'La cadena de abajo son las compras a este proveedor en el mes (orden → recepción → factura → pago) según Kepler: de ahí viene el pago. Abajo también están los folios de pago del 102. Es el contexto del proveedor, no un cruce 1 a 1 exacto con este retiro.'
          : 'No se encontró cadena de compra para este beneficiario en el mes. Puede ser un gasto o servicio (no compra de mercancía), o el nombre no coincide con el catálogo de proveedores. Abajo, si hay, los folios de pago del 102.' };
    });
  }

  /**
   * Tablero CONCENTRADO: pivote cuenta × grupo (ingreso/compra/gasto/factoraje/
   * financiero/traspaso/devolucion/sin_clasificar) con depósitos/retiros, más
   * fila de totales. Es la vista que reemplaza la hoja CONCENTRADO del Excel.
   */
  async concentrado(period?: string) {
    this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    return this.tk.run(async (trx) => {
      const rows = await trx('finance.bank_movements as bm')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('st.period', period).whereNull('bm.deleted_at')
        .whereRaw(`coalesce(ba.kind,'bank') <> 'cash'`) // CG — la caja general vive en su página, no en el Concentrado
        // Agrupa por la columna cruda (nullable); el COALESCE del SELECT deriva de
        // ella y Postgres lo acepta. NO agrupar por el COALESCE con binding: el
        // literal del SELECT y el $ del GROUP BY no matchean → 42803 (visto en prod).
        .groupBy('ba.id', 'ba.bank', 'ba.account_label', 'ba.alias', 'ba.kind', 'mc.group_key')
        .select('ba.id as account_id', 'ba.bank', 'ba.account_label', 'ba.alias', 'ba.kind',
          trx.raw(`COALESCE(mc.group_key, 'sin_clasificar') AS group_key`),
          trx.raw('SUM(bm.amount_in)::numeric AS deposits'),
          trx.raw('SUM(bm.amount_out)::numeric AS withdrawals'),
          trx.raw('COUNT(*)::int AS movs'));

      const byAccount = new Map<string, any>();
      const groupTotals: Record<string, { deposits: number; withdrawals: number; movs: number }> = {};
      for (const r of rows as any[]) {
        const acc = byAccount.get(r.account_id) || {
          account_id: r.account_id, bank: r.bank, account_label: r.account_label, alias: r.alias, kind: r.kind,
          groups: {}, deposits: 0, withdrawals: 0, movs: 0,
        };
        const dep = n(r.deposits), wd = n(r.withdrawals), mv = Number(r.movs) || 0;
        acc.groups[r.group_key] = { deposits: dep, withdrawals: wd, movs: mv };
        acc.deposits += dep; acc.withdrawals += wd; acc.movs += mv;
        byAccount.set(r.account_id, acc);
        const g = groupTotals[r.group_key] || { deposits: 0, withdrawals: 0, movs: 0 };
        g.deposits += dep; g.withdrawals += wd; g.movs += mv;
        groupTotals[r.group_key] = g;
      }
      const accounts = Array.from(byAccount.values()).sort((a, b) =>
        a.kind.localeCompare(b.kind) || a.bank.localeCompare(b.bank) || a.account_label.localeCompare(b.account_label));
      const grand = {
        deposits: accounts.reduce((s, a) => s + a.deposits, 0),
        withdrawals: accounts.reduce((s, a) => s + a.withdrawals, 0),
        movs: accounts.reduce((s, a) => s + a.movs, 0),
      };
      return { period, accounts, groupTotals, grand };
    });
  }

  /** Reclasifica un movimiento (asigna categoría). null/'' → deja sin clasificar. */
  async reclassify(id: string, categoryId: string | null, actor?: string) {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      let catId: string | null = null;
      if (categoryId) {
        const cat = await trx('finance.movement_categories').where({ id: categoryId }).first('id');
        if (!cat) throw new BadRequestException('categoría inválida');
        catId = cat.id;
      }
      const [row] = await trx('finance.bank_movements').where({ id })
        .update({ category_id: catId, classified_by: 'manual', updated_at: trx.fn.now() })
        .returning(['id', 'category_id']);
      if (!row) throw new BadRequestException('movimiento no encontrado');
      this.logger.log(`movimiento ${id} reclasificado → ${catId || 'sin_clasificar'} por ${actor || '?'}`);
      return row;
    });
  }

  // ── CB.6 — Admin: catálogo (cuentas + categorías) y reglas de clasificación ──

  /** Alta de cuenta de banco/caja/factoraje. */
  async createAccount(body: any, actor?: string) {
    this.tenantCtx.requireTenantId();
    const bank = String(body?.bank || '').trim();
    const account_label = String(body?.account_label || '').trim();
    if (!bank || !account_label) throw new BadRequestException('bank y account_label requeridos');
    const kind = ['bank', 'cash', 'factoraje'].includes(body?.kind) ? body.kind : 'bank';
    return this.tk.run(async (trx) => {
      const [row] = await trx('finance.bank_accounts')
        .insert({ bank, account_label, alias: body?.alias?.trim() || null, kind, kepler_link: body?.kepler_link?.trim() || null })
        .onConflict(['tenant_id', 'bank', 'account_label']).merge(['alias', 'kind', 'kepler_link', 'updated_at'])
        .returning('*');
      this.logger.log(`cuenta ${bank} ${account_label} guardada por ${actor || '?'}`);
      return row;
    });
  }

  /** Edita una cuenta (alias/kepler_link/kind/active). */
  async updateAccount(id: string, body: any) {
    this.tenantCtx.requireTenantId();
    const patch: any = { updated_at: undefined };
    if (body?.alias !== undefined) patch.alias = body.alias?.trim() || null;
    if (body?.kepler_link !== undefined) patch.kepler_link = body.kepler_link?.trim() || null;
    if (body?.kind !== undefined && ['bank', 'cash', 'factoraje'].includes(body.kind)) patch.kind = body.kind;
    if (body?.active !== undefined) patch.active = !!body.active;
    return this.tk.run(async (trx) => {
      const [row] = await trx('finance.bank_accounts').where({ id })
        .update({ ...patch, updated_at: trx.fn.now() }).returning('*');
      if (!row) throw new BadRequestException('cuenta no encontrada');
      return row;
    });
  }

  /** Alta de categoría del catálogo limpio. */
  async createCategory(body: any, actor?: string) {
    this.tenantCtx.requireTenantId();
    const code = String(body?.code || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const name = String(body?.name || '').trim();
    const group_key = String(body?.group_key || '').trim();
    const flow = ['in', 'out', 'both', 'none'].includes(body?.flow) ? body.flow : 'out';
    if (!code || !name || !group_key) throw new BadRequestException('code, name y group_key requeridos');
    return this.tk.run(async (trx) => {
      const maxSort = Number((await trx('finance.movement_categories').max('sort_order as m').first())?.m || 0);
      const [row] = await trx('finance.movement_categories')
        .insert({ code, name, flow, group_key, kepler_account: body?.kepler_account?.trim() || null,
          kepler_note: body?.kepler_note?.trim() || null, sort_order: maxSort + 10 })
        .onConflict(['tenant_id', 'code'])
        .merge(['name', 'flow', 'group_key', 'kepler_account', 'kepler_note', 'updated_at'])
        .returning('*');
      this.logger.log(`categoría ${code} guardada por ${actor || '?'}`);
      return row;
    });
  }

  /** Edita una categoría (name/kepler_account/group_key/flow/active). */
  async updateCategory(id: string, body: any) {
    this.tenantCtx.requireTenantId();
    const patch: any = {};
    if (body?.name !== undefined) patch.name = String(body.name).trim();
    if (body?.kepler_account !== undefined) patch.kepler_account = body.kepler_account?.trim() || null;
    if (body?.kepler_note !== undefined) patch.kepler_note = body.kepler_note?.trim() || null;
    if (body?.group_key !== undefined) patch.group_key = String(body.group_key).trim();
    if (body?.flow !== undefined && ['in', 'out', 'both', 'none'].includes(body.flow)) patch.flow = body.flow;
    if (body?.active !== undefined) patch.active = !!body.active;
    if (!Object.keys(patch).length) throw new BadRequestException('nada que actualizar');
    return this.tk.run(async (trx) => {
      const [row] = await trx('finance.movement_categories').where({ id })
        .update({ ...patch, updated_at: trx.fn.now() }).returning('*');
      if (!row) throw new BadRequestException('categoría no encontrada');
      return row;
    });
  }

  /** Lista las reglas de clasificación (por prioridad). */
  async rules() {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      return trx('finance.bank_classify_rules as r')
        .leftJoin('finance.movement_categories as mc', function () {
          this.on('mc.code', 'r.category_code');
        })
        .select('r.id', 'r.priority', 'r.match_type', 'r.match_code', 'r.match_concept',
          'r.category_code', 'mc.name as category_name', 'mc.group_key', 'r.note', 'r.active')
        .orderBy('r.priority');
    });
  }

  /** Valida que los patrones sean regex legales y la categoría exista. */
  private async validateRule(trx: any, body: any) {
    for (const key of ['match_type', 'match_code', 'match_concept']) {
      const p = body?.[key];
      if (p) { try { new RegExp(p, 'i'); } catch { throw new BadRequestException(`regex inválida en ${key}`); } }
    }
    const category_code = String(body?.category_code || '').trim();
    if (!category_code) throw new BadRequestException('category_code requerido');
    const cat = await trx('finance.movement_categories').where({ code: category_code }).first('code');
    if (!cat) throw new BadRequestException(`categoría "${category_code}" no existe`);
    if (!body?.match_type && !body?.match_code && !body?.match_concept)
      throw new BadRequestException('al menos un matcher (tipo/código/concepto) requerido');
    return category_code;
  }

  /** Alta de regla de clasificación. */
  async createRule(body: any, actor?: string) {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const category_code = await this.validateRule(trx, body);
      let priority = Number(body?.priority);
      if (!Number.isFinite(priority)) priority = Number((await trx('finance.bank_classify_rules').max('priority as m').first())?.m || 0) + 10;
      const [row] = await trx('finance.bank_classify_rules')
        .insert({ priority, match_type: body?.match_type?.trim() || null, match_code: body?.match_code?.trim() || null,
          match_concept: body?.match_concept?.trim() || null, category_code, note: body?.note?.trim() || null })
        .onConflict(['tenant_id', 'priority'])
        .merge(['match_type', 'match_code', 'match_concept', 'category_code', 'note', 'active', 'updated_at'])
        .returning('*');
      this.logger.log(`regla p${priority} → ${category_code} guardada por ${actor || '?'}`);
      return row;
    });
  }

  /** Edita una regla. */
  async updateRule(id: string, body: any) {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const patch: any = {};
      if (body?.category_code !== undefined || body?.match_type !== undefined || body?.match_code !== undefined || body?.match_concept !== undefined) {
        const current = await trx('finance.bank_classify_rules').where({ id }).first();
        if (!current) throw new BadRequestException('regla no encontrada');
        const merged = { ...current, ...body };
        patch.category_code = await this.validateRule(trx, merged);
        patch.match_type = merged.match_type?.trim() || null;
        patch.match_code = merged.match_code?.trim() || null;
        patch.match_concept = merged.match_concept?.trim() || null;
      }
      if (body?.priority !== undefined && Number.isFinite(Number(body.priority))) patch.priority = Number(body.priority);
      if (body?.note !== undefined) patch.note = body.note?.trim() || null;
      if (body?.active !== undefined) patch.active = !!body.active;
      if (!Object.keys(patch).length) throw new BadRequestException('nada que actualizar');
      const [row] = await trx('finance.bank_classify_rules').where({ id })
        .update({ ...patch, updated_at: trx.fn.now() }).returning('*');
      if (!row) throw new BadRequestException('regla no encontrada');
      return row;
    });
  }

  /** Elimina una regla. */
  async deleteRule(id: string) {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const n = await trx('finance.bank_classify_rules').where({ id }).del();
      if (!n) throw new BadRequestException('regla no encontrada');
      return { deleted: n };
    });
  }

  /**
   * CB.6 — Re-aplica las reglas a los movimientos ya importados (tras editarlas).
   * Respeta el override manual: NO toca filas con classified_by='manual'. Opcional
   * `period` para acotar. Devuelve cuántas cambiaron de categoría.
   */
  async reclassifyAll(period?: string) {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const compiled = compileRules(
        await trx('finance.bank_classify_rules').where({ active: true })
          .select('priority', 'match_type', 'match_code', 'match_concept', 'category_code'));
      const catMap = new Map<string, string>(
        (await trx('finance.movement_categories').select('id', 'code')).map((r: any) => [r.code, r.id]));

      const q = trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('bm.classified_by', 'rule').whereNull('bm.deleted_at');
      if (period) q.where('st.period', period);
      const movs = await q.select('bm.id', 'bm.raw_type', 'bm.raw_code', 'bm.concept', 'bm.category_id');

      let changed = 0; const updates: Record<string, string[]> = {};
      for (const m of movs as any[]) {
        const code = classifyWith(compiled, m.raw_type, m.raw_code, m.concept);
        const newCat = code === 'sin_clasificar' ? null : (catMap.get(code) || null);
        if ((newCat || null) !== (m.category_id || null)) {
          const key = newCat || '__null__';
          (updates[key] ||= []).push(m.id);
          changed++;
        }
      }
      for (const [key, ids] of Object.entries(updates)) {
        const catId = key === '__null__' ? null : key;
        for (let i = 0; i < ids.length; i += 500)
          await trx('finance.bank_movements').whereIn('id', ids.slice(i, i + 500))
            .update({ category_id: catId, updated_at: trx.fn.now() });
      }
      this.logger.log(`reclassifyAll ${period || 'todos'}: ${changed}/${movs.length} recategorizados`);
      return { scanned: movs.length, changed };
    });
  }

  /**
   * CB.4.2 — Diferencias de conciliación: lo que NO casó, rankeado por monto (accionable).
   * Requiere haber corrido runMatch (usa recon_status + bank_recon_matches).
   */
  async differences(period?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    const [ty, tm] = period.split('-').map(Number);
    const tIni = `${period}-01`;
    const tFin = tm >= 12 ? `${ty + 1}-01-01` : `${ty}-${String(tm + 1).padStart(2, '0')}-01`;
    return this.tk.run(async (trx) => {
      // Retiros del banco sin casar (TODOS, con su categoría) — rankeados por monto.
      const bank = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('st.period', period).where('bm.amount_out', '>', 0).where('bm.recon_status', 'unmatched').whereNull('bm.deleted_at')
        .select('bm.id', 'bm.movement_date', 'bm.amount_out', 'bm.concept', 'bm.raw_code', 'bm.raw_type',
          'mc.name as category_name', 'mc.group_key', 'mc.kepler_account')
        .orderBy('bm.amount_out', 'desc');

      // Pagos de Kepler sin casar. CB.36 — DEBE leer de la MISMA fuente que casó el matcher.
      // Cuando hay feed de tesorería (kdm1), el matcher (runMatchTreasury) referencia sus docs
      // con doc_tipo "X-D-26"; bank_postings (102) los tiene como "XD2601" → el join por
      // (doc_tipo,folio) NUNCA empataba y TODA la lista salía como "sin conciliar" aunque el
      // banco ya estuviera casado (bug reportado: De La Rosa "no concilia por centavos" — en
      // realidad el match sí existía, pero la lista miraba la fuente equivocada). Sin tesorería,
      // fallback al 102 contable (matching legacy).
      const hasTes = await trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).whereNotNull('account_label')
        .andWhere('fecha_efectiva', '>=', tIni).andWhere('fecha_efectiva', '<', tFin).first('doc_tipo');
      const kepler = hasTes
        ? await trx('analytics.kepler_bank_movements as k')
            .where('k.tenant_id', tenantId).where('k.signo', '<', 0).whereNotNull('k.account_label')
            // Excluir caja (kind='cash', CG): es lista de pagos de BANCO sin casar; una salida de
            // caja jamás casa contra un movimiento bancario → saldría siempre como "sin conciliar".
            .whereNotIn('k.account_label', trx('finance.bank_accounts')
              .where({ tenant_id: tenantId, kind: 'cash' }).whereNotNull('account_label').select('account_label'))
            .andWhere('k.fecha_efectiva', '>=', tIni).andWhere('k.fecha_efectiva', '<', tFin)
            .whereNotExists(function () {
              this.select(trx.raw('1')).from('finance.bank_recon_matches as m')
                .whereRaw('m.kepler_doc_tipo = k.doc_tipo AND m.kepler_doc_folio = k.folio');
            })
            .select('k.doc_tipo', 'k.folio', trx.raw('k.fecha_efectiva AS fecha'), 'k.importe',
              trx.raw('COALESCE(k.beneficiario, k.concepto) AS contraparte'))
            .orderBy('k.importe', 'desc')
        : await trx('analytics.bank_postings as p')
            .where({ 'p.tenant_id': tenantId, 'p.anio_mes': period, 'p.cargo_abono': 'A' })
            .whereNotExists(function () {
              this.select(trx.raw('1')).from('finance.bank_recon_matches as m')
                .whereRaw('m.kepler_doc_tipo = p.doc_tipo AND m.kepler_doc_folio = p.folio');
            })
            .select('p.doc_tipo', 'p.folio', 'p.fecha', 'p.importe', 'p.contraparte')
            .orderBy('p.importe', 'desc');

      const bankRows = bank.map((r: any) => ({ ...r, amount_out: n(r.amount_out) }));
      const keplerRows = kepler.map((r: any) => ({ ...r, importe: n(r.importe) }));
      return {
        period,
        bank_unmatched: bankRows,
        kepler_unmatched: keplerRows,
        bank_total: { count: bankRows.length, amount: bankRows.reduce((s: number, r: any) => s + r.amount_out, 0) },
        kepler_total: { count: keplerRows.length, amount: keplerRows.reduce((s: number, r: any) => s + r.importe, 0) },
      };
    });
  }

  /**
   * CB.8 — Cuadre de saldos: el chequeo de integridad más fuerte del estado de
   * cuenta. Por cuenta: saldo_inicial + depósitos − retiros == saldo_final.
   * Δ ≠ 0 ⇒ falta capturar un movimiento o el saldo está mal tecleado. Más el
   * check TI=TE (traspasos internos: lo que sale de una cuenta entra en otra →
   * depósitos de traspaso ≈ retiros de traspaso en la red).
   */
  async balances(period?: string) {
    this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    return this.tk.run(async (trx) => {
      const rows = await trx('finance.bank_statements as st')
        .join('finance.bank_accounts as ba', 'ba.id', 'st.bank_account_id')
        .where('st.period', period)
        .select('st.id', 'ba.id as account_id', 'ba.bank', 'ba.account_label', 'ba.kind',
          'st.opening_balance', 'st.closing_balance', 'st.total_in', 'st.total_out',
          trx.raw("to_char(ba.statement_source_since, 'YYYY-MM-DD') as banco_desde"))
        .orderBy([{ column: 'ba.kind' }, { column: 'ba.bank' }, { column: 'ba.account_label' }]);

      // [BFU.0.1] De dónde sale el saldo de cada cuenta y hasta qué día llega. «Cuadra» sólo comprueba que
      // inicial + depósitos − retiros = final DE ESA FUENTE: con el libro, el libro contra sí mismo. Medido el
      // 2026-11-19: las 16 cuentas «cuadraban» con el libro al 10-nov y BBVA 6721 decía $0 de retiros en un mes en
      // que su banco traía $3.2 M. Sin la fuente y el día, «cuadra» afirmaba lo que no se midió.
      const finMes = `${period}-${String(new Date(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0).getDate()).padStart(2, '0')}`;
      type FilaDeSaldo = { id: string; account_id: string; banco_desde: string | null };
      const filas = rows as unknown as FilaDeSaldo[];
      const ids = filas.map((r) => r.id);
      const hastaPorEstado = new Map<string, string>(ids.length ? ((await trx('finance.bank_movements')
        .whereIn('statement_id', ids).whereNull('deleted_at').groupBy('statement_id')
        .select('statement_id', trx.raw("to_char(max(movement_date), 'YYYY-MM-DD') as hasta"))) as { statement_id: string; hasta: string }[])
        .map((x) => [x.statement_id, x.hasta]) : []);
      const cuentaIds = filas.map((r) => r.account_id);
      const bancoHasta = new Map<string, string>(cuentaIds.length ? ((await trx('finance.bank_statement_lines')
        .whereIn('bank_account_id', cuentaIds).whereBetween('movement_date', [`${period}-01`, finMes]).groupBy('bank_account_id')
        .select('bank_account_id', trx.raw("to_char(max(movement_date), 'YYYY-MM-DD') as hasta"))) as { bank_account_id: string; hasta: string }[])
        .map((x) => [x.bank_account_id, x.hasta]) : []);

      const accounts = (rows as any[]).map((r) => {
        const opening = n(r.opening_balance), closing = n(r.closing_balance);
        const computed = Math.round((opening + n(r.total_in) - n(r.total_out)) * 100) / 100;
        const delta = Math.round((computed - closing) * 100) / 100;
        const fuente: 'banco' | 'libro' = r.banco_desde && r.banco_desde <= finMes ? 'banco' : 'libro';
        return {
          statement_id: r.id, bank: r.bank, account_label: r.account_label, kind: r.kind,
          opening, total_in: n(r.total_in), total_out: n(r.total_out),
          computed_closing: computed, closing, delta,
          cuadra: Math.abs(delta) < 1 && (opening !== 0 || closing !== 0),
          sin_saldo: opening === 0 && closing === 0,
          /** [BFU.0.1] `banco` desde `banco_desde` (la cuenta ya usa la descarga); si no, el libro de Tesorería. */
          fuente, banco_desde: (r.banco_desde as string | null) ?? null,
          /** Último día con movimiento de esta cuenta en el periodo, en la fuente que se muestra. */
          hasta: hastaPorEstado.get(r.id) ?? null,
          /** Último día del periodo que trae la descarga del banco, la use o no la cuenta. */
          banco_hasta: bancoHasta.get(r.account_id) ?? null,
        };
      });

      // TI=TE: traspasos internos deben netear en la red (depósitos ≈ retiros). CB.13.1 —
      // el cuadre se mide SOLO sobre los marcadores reales de traspaso interno (raw_type
      // TI/TE), no sobre toda la categoría 'traspaso': movimientos S (Spei) o G que caen
      // mal clasificados ahí contaminaban el neto con un descuadre falso (era misclasificación,
      // no un lado faltante — los TI/TE reales netean exacto a 0).
      const tr = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).whereIn('bm.raw_type', ['TI', 'TE']).whereNull('bm.deleted_at')
        .select(trx.raw('SUM(bm.amount_in)::numeric AS entra'), trx.raw('SUM(bm.amount_out)::numeric AS sale'))
        .first();
      const traspasos = { entra: n((tr as any)?.entra), sale: n((tr as any)?.sale), delta: Math.round((n((tr as any)?.entra) - n((tr as any)?.sale)) * 100) / 100 };

      const totals = accounts.reduce((t, a) => ({
        opening: t.opening + a.opening, total_in: t.total_in + a.total_in, total_out: t.total_out + a.total_out,
        closing: t.closing + a.closing, descuadre: t.descuadre + (a.cuadra || a.sin_saldo ? 0 : Math.abs(a.delta)),
      }), { opening: 0, total_in: 0, total_out: 0, closing: 0, descuadre: 0 });

      return { period, accounts, traspasos, totals,
        cuentas_descuadradas: accounts.filter((a) => !a.cuadra && !a.sin_saldo).length,
        cuentas_sin_saldo: accounts.filter((a) => a.sin_saldo).length };
    });
  }

  /**
   * CB.9 — Diagnóstico "¿por qué no cuadra y qué falta?". Agregador legible que
   * consolida todas las fuentes de descuadre en una lista accionable (cada ítem:
   * qué es, monto, y qué falta hacer). Reúsa balances + conteos (desde CB.71 ya no
   * reconciliation: el Cierre no cruza contra Kepler, eso es Conciliación);
   * no lee data nueva. Es la pestaña que traduce lo técnico a "esto te falta".
   */
  /** Fecha (Date o 'YYYY-MM-DD') → 'DD/MM' con componentes locales (sin voltear a UTC). */
  private dm(v: any): string {
    if (v instanceof Date && !isNaN(v.getTime())) return `${String(v.getDate()).padStart(2, '0')}/${String(v.getMonth() + 1).padStart(2, '0')}`;
    const m = String(v ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}` : String(v ?? '');
  }

  async diagnostico(period?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    const money = (v: number) => Number(v || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

    // Totales de la tabla (ingresos/egresos) + sin_clasificar + cuentas sin estado de cuenta.
    const { totales, sinClas, sinClasBuckets, cuentasSinEstado, matchedCount, keplerPostingsCount,
      reconAmt, cobertura, ultimoImport, sinEvaluar, filasCobertura, totalBanco, nombresDeArea } = await this.tk.run(async (trx) => {
      const t = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).whereNull('bm.deleted_at')
        .select(trx.raw('SUM(bm.amount_in)::numeric AS ingresos'), trx.raw('SUM(bm.amount_out)::numeric AS egresos'), trx.raw('COUNT(*)::int AS movs'),
          // [CB.68] Hasta dónde ve el cierre: texto, no Date, para que la zona del servidor no lo corra un día.
          trx.raw(`to_char(MAX(bm.movement_date), 'YYYY-MM-DD') AS hasta`))
        .first();
      const sc =await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).whereNull('bm.category_id').whereNull('bm.deleted_at')
        .select(trx.raw('COUNT(*)::int AS n'), trx.raw('SUM(bm.amount_in + bm.amount_out)::numeric AS monto')).first();
      // Los grupos que más pesan del sin_clasificar (código + concepto) → qué regla agregar.
      const scb = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).whereNull('bm.category_id').whereNull('bm.deleted_at')
        .groupByRaw(`COALESCE(NULLIF(bm.raw_code,''),'—'), LEFT(UPPER(COALESCE(bm.concept,'')), 28)`)
        .select(trx.raw(`COALESCE(NULLIF(bm.raw_code,''),'—') AS code`),
          trx.raw(`LEFT(UPPER(COALESCE(bm.concept,'')), 28) AS concepto`),
          trx.raw('COUNT(*)::int AS n'), trx.raw('SUM(bm.amount_in + bm.amount_out)::numeric AS monto'))
        .orderByRaw('SUM(bm.amount_in + bm.amount_out) DESC').limit(6);
      // Cuentas bancarias activas sin estado de cuenta cargado este periodo. Excluye la
      // CAJA GENERAL (kind='cash') — no es cuenta de banco y vive en su propia página.
      const missing = await trx('finance.bank_accounts as ba')
        .where('ba.active', true)
        .whereRaw(`coalesce(ba.kind,'bank') <> 'cash'`)
        .whereNotExists(function () { this.select(trx.raw('1')).from('finance.bank_statements as st').whereRaw('st.bank_account_id = ba.id AND st.period = ?', [period]); })
        // [CB.68] Con su alias («BB 3660»), el mismo nombre que usa el aviso de descargas y la hoja del libro.
        .select('ba.bank', 'ba.account_label', 'ba.kind', trx.raw(`coalesce(ba.alias, ba.bank || ' ' || ba.account_label) AS alias`));
      // ¿Ya corrió la conciliación por-transacción? Si 0 casados, la evidencia dirá
      // "sin casar en Kepler" en TODO → engañoso (parece que falta en Kepler cuando
      // en realidad no se ha pareado). Avisamos que corra "Conciliar" primero.
      const mc = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).where('bm.recon_status', 'matched').whereNull('bm.deleted_at')
        .count({ n: '*' }).first();
      // ¿Hay pólizas del 102 de Kepler cargadas para el periodo? (feed analytics.bank_postings,
      // sin RLS → tenant explícito). Sin ellas el matching NO puede correr en absoluto.
      const kp = await trx('analytics.bank_postings')
        .where({ tenant_id: tenantId, anio_mes: period }).count({ n: '*' }).first();

      // CB.46 — Estado PERSISTIDO de la conciliación. El chip del encabezado leía sólo el
      // resultado del POST de ESTA sesión (un signal en memoria), así que al abrir la pantalla
      // decía "sin correr" aunque la DB tuviera miles de movimientos casados — e invitaba a
      // re-disparar una escritura que no hacía falta. Se reconstruye con el MISMO par que
      // devuelve runMatch (monto casado / monto de retiros) para que el número no cambie
      // según de dónde venga.
      // [CB.52] ⛔ **El chip decía «Conciliado 160%».** Un porcentaje que pasa de 100 no es una
      // cifra alta: es un numerador que no cabe en su denominador. Medido en prod el 2026-10-15,
      // periodo 2026-10, justo después de conciliar:
      //
      //   numerador   $51,208,666.76  = 948 retiros ($27.76M) + **812 depósitos** ($23.45M)
      //   denominador $32,068,777.39  = **sólo los retiros**
      //   → 159.7 %, que la pantalla redondea a 160 %
      //
      // La causa es un resto del motor viejo: `runMatch` sobre el 102 casaba SÓLO retiros, así
      // que medir contra `SUM(amount_out)` era correcto. Desde `[CB.27]` el motor de tesorería
      // casa **las dos direcciones**, el numerador creció y el denominador se quedó donde estaba.
      //
      // ⭐ Y el arreglo no es sumar `amount_in` al denominador y listo: el numerador son importes
      // de KEPLER y el denominador importes del BANCO, dos columnas distintas que no tienen por
      // qué sumar igual (de hecho no lo hacen: por eso existe la conciliación). Una cobertura se
      // mide con **la misma columna arriba y abajo** — el monto bancario de lo casado sobre el
      // monto bancario de todo. Así no puede pasar de 100 % por construcción.
      const reconAmt: any = await trx('finance.bank_recon_matches as rm')
        .join('finance.bank_movements as bm', 'bm.id', 'rm.bank_movement_id')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).whereNull('bm.deleted_at')
        .select(
          // Lo que Kepler dice que vale lo casado. Se CONSERVA porque es informativo (y es lo que
          // devolvía antes), pero ya no es el numerador del porcentaje.
          trx.raw('COALESCE(SUM(rm.kepler_amount),0)::numeric AS monto'),
          trx.raw('MAX(rm.created_at) AS ultimo')).first();
      // Numerador y denominador, los dos en importe de BANCO y sobre el mismo universo.
      // `DISTINCT` en el numerador: un movimiento puede tener N pareos (pase agrupado / lote) y
      // sin él contaría su importe una vez por pareo — el mismo error, una capa más abajo.
      /**
       * `[CB.52]` Los dos lados de la cobertura, en importe de BANCO. Se declara en vez de
       * dejarlo en `any`: knex devuelve `numeric` como string y leerlo sin forma es cómo el
       * numerador terminó midiéndose contra otro universo que el denominador.
       */
      interface CoberturaRow { total: string | number | null; casado: string | number | null }
      const cobertura = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).whereNull('bm.deleted_at')
        .select(
          trx.raw(`COALESCE(SUM(bm.amount_in + bm.amount_out),0)::numeric AS total`),
          trx.raw(`COALESCE(SUM(bm.amount_in + bm.amount_out) FILTER (
             WHERE EXISTS (SELECT 1 FROM finance.bank_recon_matches rm WHERE rm.bank_movement_id = bm.id)
           ),0)::numeric AS casado`)).first<CoberturaRow>();
      // Un match viejo sobre un estado de cuenta re-importado ya no describe lo que hay en
      // pantalla: los movimientos nuevos entran como `pending` y nadie vuelve a conciliar.
      // Medido en prod: los 9 periodos se re-importaron DESPUÉS de su último match.
      const ultimoImport: any = await trx('finance.bank_statements')
        .where('period', period).select(trx.raw('MAX(imported_at) AS ultimo')).first();
      // [CB.79] Movimientos que el motor todavía no evaluó (siguen en `pending`): el mismo universo que el motor, sin
      // factoraje ni renglones en cero. Reemplaza a «último import > último pareo» para decir si la conciliación está
      // al día: desde CB.74 una corrida que no encuentra nada nuevo ya no crea pareos, y la fecha dejaba de moverse.
      const sinEv = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('st.period', period).whereNull('bm.deleted_at').where('bm.recon_status', 'pending')
        .whereRaw(`COALESCE(mc.group_key,'sin_clasificar') <> 'factoraje'`)
        .whereRaw('(bm.amount_in > 0 OR bm.amount_out > 0)')
        .count({ n: '*' }).first() as { n: string | number } | undefined;

      // [BFU.7.6] La cobertura del motor de categoría sobre la descarga del banco: por estado, motivo, responsable y día
      // (el día, para recalcular «todavía no» al leer). El total sale de OTRA consulta, para contrastar el agrupado.
      // Medido en prod (2026-11-23, nov): 18 ms y 12 ms de ejecución.
      // [BFU.4.5.2] + el área dueña de la categoría (BFU.4.5.1) y la dirección del dinero, para repartir por área.
      // [BFU.4.5.6] + los hechos para decidir si está EXPLICADO, renglón por renglón: la MISMA consulta que usa el filtro
      // por área de la lista de movimientos (`leerHechosDelPeriodo`), para que la cifra y la lista no cuenten distinto.
      const filasCob: FilaDeCobertura[] = await leerHechosDelPeriodo(trx, period);
      const nombresDeArea = new Map<string, string>((await trx('identity.departments').whereNull('deleted_at').select('code', 'name'))
        .map((d: { code: string; name: string }) => [d.code, d.name]));
      const totBanco = await trx('finance.bank_movements as bm')
        .whereNull('bm.deleted_at').where('bm.sync_source', 'banco')
        .whereIn('bm.statement_id', trx('finance.bank_statements').where('period', period).select('id'))
        .count({ n: '*' }).first() as { n: string | number } | undefined;

      return { totales: t, sinClas: sc, sinClasBuckets: scb, cuentasSinEstado: missing,
        matchedCount: n((mc as any)?.n), keplerPostingsCount: n((kp as any)?.n),
        reconAmt, cobertura, ultimoImport, sinEvaluar: n(sinEv?.n), filasCobertura: filasCob, totalBanco: n(totBanco?.n), nombresDeArea };
    });

    const bal = await this.balances(period);
    // [CB.71] Ya no se llama a `reconciliation()`: el diagnóstico sólo leía `recon.accounts`, vacío por diseño
    // desde CB.13, y `recon.cash` para un aviso que daba a entender que el Cierre cruza contra Kepler (no lo hace:
    // eso es la pestaña Conciliación). Costaba ~420 ms de SQL por carga (la vista de Caja General sola, 230–300 ms),
    // medido en prod el 2026-11-14 sobre 2026-10 y 2026-11.

    const ingresos = n((totales as any)?.ingresos), egresos = n((totales as any)?.egresos);
    const items: any[] = [];

    // 1. Movimientos sin clasificar (+ evidencia: los grupos que más pesan = qué regla agregar).
    if (n((sinClas as any)?.n) > 0) {
      // [CB.70] Un renglón sin código ni concepto decía «Cód — · "(sin concepto)…"» (11 de 31 en nov-2026, $278,842).
      const evidencia = (sinClasBuckets as Array<{ code: string; concepto: string | null; n: number | string; monto: number | string }>).map((b) => {
        const concepto = String(b.concepto || '').trim();
        return {
          label: b.code === '—' && !concepto ? 'Sin código ni concepto en el libro'
            : `${b.code === '—' ? 'Sin código' : `Código ${b.code}`} · «${concepto || 'sin concepto'}…»`,
          count: Number(b.n), monto: n(b.monto),
        };
      });
      items.push({ tipo: 'sin_clasificar', severidad: 'warn', importe: n((sinClas as any)?.monto),
        titulo: `${(sinClas as any).n} movimientos sin clasificar`,
        detalle: `Hay ${money(n((sinClas as any)?.monto))} sin categoría asignada. No entran a ningún grupo del cuadre. Los grupos de abajo son los que más pesan.`,
        // [CB.70] Decía «la clasificación no se edita aquí… en Kepler»: corregir en Kepler no le pone categoría al
        // movimiento. Ahora se categoriza en el detalle del movimiento, con la pieza y el permiso del puente (CP.8.80).
        accion: 'Abre «Ver sin clasificar» y, en el detalle de cada egreso, usa «Categorizar»: con la casilla quedan también todos los que empiecen con el mismo nombre, ahora y en los próximos estados de cuenta. Lo hacen Tesorería, Finanzas y Contabilidad (permiso «Categorizar egresos en el Puente ContPAQi»). Si no sabes qué es, en Kepler búscalo por monto y fecha en el auxiliar del 102: la contracuenta te dice su naturaleza. Los depósitos todavía no se categorizan en la suite: se corrigen con su código en el libro CUENTAS.',
        evidencia });
    }
    // 2. Cuentas cuyo saldo no cuadra (+ evidencia: el renglón donde el saldo salta).
    for (const a of bal.accounts.filter((x: any) => !x.cuadra && !x.sin_saldo)) {
      items.push({ tipo: 'saldo_no_cuadra', severidad: Math.abs(a.delta) >= 100000 ? 'bad' : 'warn', importe: Math.abs(a.delta),
        titulo: `${a.bank} ${a.account_label}: el saldo no cierra`,
        detalle: `Inicial ${money(a.opening)} + ingresos ${money(a.total_in)} − egresos ${money(a.total_out)} = ${money(a.computed_closing)}, pero el saldo final es ${money(a.closing)} (Δ ${money(a.delta)}).`,
        accion: 'Falta capturar un movimiento en esta cuenta, o el saldo está mal tecleado. Revisa el/los renglón(es) de abajo: ahí el saldo del estado de cuenta salta más de lo que explica el movimiento.',
        _statementId: a.statement_id, _opening: a.opening });
    }
    // 2b. [CB.77] Cuentas de banco cuyo saldo NO se puede verificar (sin saldo inicial ni final). Antes no generaban
    // pendiente y el Cierre decía «Todo cuadra: las N cuentas cierran su saldo» contándolas. Medido en prod el
    // 2026-11-17: SANTANDER 5565 sin saldo de septiembre a noviembre, sin ninguna descarga. La caja no entra: su hoja
    // nunca trae saldo y sería un pendiente que nadie puede cerrar.
    for (const a of bal.accounts.filter((x: any) => x.sin_saldo && x.kind === 'bank')) {
      items.push({ tipo: 'saldo_sin_verificar', severidad: 'warn', importe: 0,
        titulo: `${a.bank} ${a.account_label}: no se puede verificar su saldo`,
        detalle: `Su estado de cuenta de ${period} no trae saldo inicial ni final, así que no se sabe si cierra: no cuenta como cuadrada.`,
        accion: 'Sube la descarga del banco de esta cuenta en Estados de cuenta: trae el saldo de cada renglón. Si viene en el libro, su hoja necesita la columna SALDO.' });
    }
    // 3. Cuentas sin estado de cuenta cargado (CAJA GENERAL, etc.).
    for (const c of cuentasSinEstado as any[]) {
      items.push({ tipo: 'cuenta_sin_cargar', severidad: 'warn', importe: 0,
        // [CB.68] La acción decía «Sube su estado de cuenta» y el botón abre el libro CUENTAS: volver a subir el
        // mismo libro la vuelve a dejar fuera si su hoja se llama distinto. Así lleva BB 3660 de septiembre a
        // noviembre de 2026 (la hoja es «BB 366», CB.60). Se dice la causa que más pasa y se nombra Configuración,
        // que es como se llama en pantalla (decía «Admin»). La nota de CAJA GENERAL se fue: la consulta ya excluye la caja.
        titulo: `${c.alias}: sin movimientos en ${period}`,
        detalle: `La cuenta está activa pero no tiene movimientos cargados en ${period}: ni el libro CUENTAS ni la descarga del banco los metieron al cierre.`,
        accion: `Sube su descarga del banco en Estados de cuenta y pásala con «Usar el banco»: el libro CUENTAS ya no se carga (BFU.5.1, 2026-11-19). Si la cuenta ya no se usa, desactívala en Configuración (el engrane).` });
    }
    // 4. Traspasos internos que no netean (TI=TE).
    if (Math.abs(bal.traspasos.delta) >= 1000) {
      // CB.47 — el hallazgo decía «falta el otro lado» sin decir CUÁL, así que no era accionable:
      // en abr-2026 son 42 patas por $8.7M y nadie iba a encontrarlas a mano entre 5,221
      // movimientos. Ahora nombra los huérfanos más grandes y, sobre todo, la causa dominante
      // medida: el estado de cuenta de la cuenta ORIGEN no está cargado ese mes.
      // [CB.69] Los huérfanos, emparejados 1 a 1 y en el MISMO universo que la diferencia (los TI/TE del periodo,
      // igual que `balances().traspasos`). La consulta vieja dejaba reusar una salida como espejo de dos entradas y
      // la buscaba entre cualquier movimiento: en nov-2026 la diferencia era $150,000 y nombraba $55,000.
      let movsTraspaso: MovimientoDeTraspaso[] | null = null;
      try {
        movsTraspaso = await this.tk.run(async (trx) => (await trx('finance.bank_movements as bm')
          .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
          .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
          .where('st.period', period).whereNull('bm.deleted_at').whereIn('bm.raw_type', ['TI', 'TE'])
          .select('bm.id', trx.raw(`to_char(bm.movement_date, 'YYYY-MM-DD') AS fecha`), 'ba.account_label', 'bm.concept',
            trx.raw(`coalesce(ba.alias, ba.bank || ' ' || ba.account_label) AS alias`),
            trx.raw('bm.amount_in::numeric AS entra'), trx.raw('bm.amount_out::numeric AS sale')))
          .map((r: FilaTraspaso) => ({ id: String(r.id), fecha: r.fecha, cuenta: String(r.account_label ?? ''), alias: r.alias,
            entra: n(r.entra), sale: n(r.sale), concepto: r.concept ?? null })));
      } catch (e) {
        this.logger.warn(`[CB.69] diagnostico ${period}: no se pudieron leer los traspasos: ${(e as Error).message}`);
      }
      const pares = movsTraspaso ? traspasosSinPareja(movsTraspaso) : null;
      const TOPE = 8;
      const evidencia = (pares?.sueltos ?? []).slice(0, TOPE).map((h) => ({
        label: `${this.dm(h.fecha)} · ${h.alias} · ${h.entra > 0 ? 'entró' : 'salió'} · ${(h.concepto || '—').slice(0, 34)}`,
        monto: h.entra + h.sale,
      }));
      const resto = (pares?.sueltos ?? []).slice(TOPE);
      if (resto.length) evidencia.push({ label: `y ${resto.length} más`, monto: resto.reduce((t, h) => t + h.entra + h.sale, 0) });
      const explicaTodo = !!pares && Math.abs(pares.explicado - bal.traspasos.delta) < 1;
      // Las cuentas sin estado de cuenta ya están calculadas arriba: si hay alguna, es la
      // explicación más probable y conviene decirla en la acción, no dejarla para adivinar.
      // [CB.68] Sólo cuentas de banco (FACTORAJE no explica un traspaso), por su alias.
      const faltantes = (cuentasSinEstado as Array<{ kind: string | null; alias: string | null }>)
        .filter((a) => (a.kind ?? 'bank') === 'bank').map((a) => a.alias).filter(Boolean);
      const cuantos = pares?.sueltos.length ?? 0;
      items.push({ tipo: 'traspaso_descuadre', severidad: 'warn', importe: Math.abs(bal.traspasos.delta),
        titulo: 'Los traspasos internos no netean',
        detalle: `Entró ${money(bal.traspasos.entra)} y salió ${money(bal.traspasos.sale)} en traspasos entre cuentas propias: una diferencia de ${money(bal.traspasos.delta)}. Deberían ser iguales: lo que sale de una cuenta nuestra entra en otra. `
          + (!pares ? 'No se pudieron leer los traspasos del periodo para decir cuáles son.'
            : explicaTodo ? `${cuantos === 1 ? 'El movimiento de abajo no tiene' : `Los ${cuantos} movimientos de abajo no tienen`} su otra pata y ${cuantos === 1 ? 'es' : 'suman'} exactamente esa diferencia.`
              : `Los ${cuantos} movimientos sin su otra pata suman ${money(pares.explicado)}; los otros ${money(bal.traspasos.delta - pares.explicado)} no se pudieron atribuir a un movimiento.`),
        evidencia,
        accion: faltantes.length
          ? `En este periodo no está cargada ${faltantes.join(', ')}. Si el concepto nombra esa cuenta (el banco a veces la acorta: «366» por «BB 3660»), al cargarla el traspaso encuentra su pareja. Si nombra otra, búscalo por importe y fecha en esa cuenta: puede faltar en el libro o caer en otro mes.`
          : 'Todas las cuentas están cargadas, así que la otra pata falta dentro del libro o cae en otro mes: búscala por importe y fecha en la cuenta que nombra el concepto.' });
    }
    // [CB.71] Aquí vivía «5. Diferencias vs Kepler (P&L)» (`kepler_pnl`), atado a `recon.accounts`, que CB.13 vació
    // a propósito: nunca emitió un renglón. El cruce contra Kepler es la pestaña Conciliación.

    // Evidencia con renglones concretos (dónde salta el saldo). Un solo tk.run.
    const needsEvidence = items.some((it) => it._statementId);
    if (needsEvidence) {
      await this.tk.run(async (trx) => {
        for (const it of items) {
          // Saldo: recorrer el estado de cuenta y ubicar dónde el saldo salta más que el neto.
          if (it._statementId) {
            const movs = await trx('finance.bank_movements')
              .where({ statement_id: it._statementId }).whereNotNull('running_balance').whereNull('deleted_at')
              .select('movement_date', 'concept', 'amount_in', 'amount_out', 'running_balance')
              .orderBy([{ column: 'movement_date' }, { column: 'id' }]);
            let cum = n(it._opening), prevRes = 0; const breaks: any[] = [];
            for (const m of movs as any[]) {
              cum = Math.round((cum + n(m.amount_in) - n(m.amount_out)) * 100) / 100;
              const res = Math.round((n(m.running_balance) - cum) * 100) / 100;
              const step = Math.round((res - prevRes) * 100) / 100;
              if (Math.abs(step) >= 1) breaks.push({ label: `${this.dm(m.movement_date)} · ${(m.concept || '—').slice(0, 40)}`, monto: step });
              prevRes = res;
            }
            breaks.sort((x, y) => Math.abs(y.monto) - Math.abs(x.monto));
            it.evidencia = breaks.slice(0, 3);
          }
        }
      });
    }
    for (const it of items) { delete it._statementId; delete it._opening; }

    items.sort((x, y) => (y.importe || 0) - (x.importe || 0));
    const cuadra = items.length === 0;
    const conciliacionCorrida = n(matchedCount) > 0;
    const sinPostingsKepler = n(keplerPostingsCount) === 0;

    // CB.46 — el veredicto de conciliación que la pantalla puede mostrar SIN volver a escribir.
    // `stale` no es cosmético: un match anterior al último import describe un universo que ya
    // cambió, y su porcentaje se lee como si describiera lo que hay hoy. Se declara; no se
    // convierte en verde ni en cero.
    const ultimoMatch: string | null = (reconAmt as any)?.ultimo ?? null;
    const ultimoImportAt: string | null = (ultimoImport as any)?.ultimo ?? null;
    // [CB.52] La cobertura, con la MISMA columna arriba y abajo (importe de banco, las dos
    // direcciones). `matched_amount` sigue siendo lo que Kepler dice que vale lo casado —
    // informativo y distinto a propósito — pero ya no divide a nadie.
    const reconBankAmount = n(cobertura?.total);
    const reconBankMatched = n(cobertura?.casado);
    const reconMatchedAmount = n((reconAmt as any)?.monto);
    const reconEstado = !conciliacionCorrida ? null : {
      matched_amount: Math.round(reconMatchedAmount * 100) / 100,
      bank_amount: Math.round(reconBankAmount * 100) / 100,
      bank_matched_amount: Math.round(reconBankMatched * 100) / 100,
      pct: reconBankAmount ? Math.round((reconBankMatched / reconBankAmount) * 100) : 0,
      last_match_at: ultimoMatch,
      last_import_at: ultimoImportAt,
      // [CB.79] Al día = el motor ya evaluó todo lo que hay. Lo que falta lo concilia solo el aviso (también los
      // periodos viejos con movimientos sin evaluar), así que esto se resuelve sin que nadie apriete nada.
      stale: sinEvaluar > 0,
      sin_evaluar: sinEvaluar,
    };
    // [CB.71] Aquí vivían dos avisos `aviso_conciliar` («faltan las pólizas del 102» / «corre Conciliar»), atados a
    // `recon.accounts` (vacío desde CB.13): nunca se mostraron. Hablaban de la evidencia `kepler_pnl`, que tampoco existía.
    const totalDescuadre = bal.totals.descuadre;
    return {
      period,
      ingresos, egresos, neto: Math.round((ingresos - egresos) * 100) / 100,
      movimientos: n((totales as any)?.movs),
      movimientos_hasta: (totales as { hasta?: string | null } | undefined)?.hasta ?? null,
      cuadra,
      cuentas_ok: bal.accounts.filter((a: any) => a.cuadra).length,
      cuentas_total: bal.accounts.length,
      total_descuadre: totalDescuadre,
      // [CB.71] Se fue `tiene_balanza_kepler`: sólo servía a la nota «sin balanza, el cruce contable no se evalúa»,
      // que hacía creer que CON balanza el Cierre sí cruzaba contra Kepler. Nunca lo hizo (CB.13).
      conciliacion_corrida: conciliacionCorrida,
      kepler_postings_cargados: !sinPostingsKepler,
      // CB.46 — el conteo sin clasificar del MISMO universo que `movimientos` (incluye la caja).
      // El chip del encabezado lo derivaba del Concentrado, que excluye `kind='cash'` a propósito:
      // numerador sin caja contra denominador con caja inflaba la clasificación 5-13 pp todos
      // los meses (medido en prod: mayo decía 99%, real 86%).
      sin_clasificar_n: n((sinClas as any)?.n),
      sin_clasificar_monto: n((sinClas as any)?.monto),
      // [BFU.7.6] El motor de categoría sobre la descarga del banco: con categoría + por resolver (motivo y responsable)
      // + sin motivo = sus renglones, contrastado contra un conteo aparte. «Todavía no» se recalcula con la fecha de hoy.
      // [BFU.4.5.6] + quién explica cada peso, por área, con el nombre del departamento (o del grupo declarado).
      cobertura_categoria: (() => {
        const c = coberturaDeCategoria(filasCobertura, todayMx(), totalBanco);
        const nombreDeArea = (k: string) => nombresDeArea.get(k) ?? NOMBRE_DE_GRUPO[k] ?? k;
        for (const a of c.por_area) a.nombre = nombreDeArea(a.area);
        // [BFU.4.5.12] Las entradas se nombran por su origen; la venta de tienda, por sucursal; las salidas, por área.
        for (const g of c.entradas?.grupos ?? []) {
          g.nombre = NOMBRE_DE_ORIGEN[g.area] ?? g.area;
          for (const x of g.sucursales ?? []) x.nombre = warehouseName(x.sucursal) || 'Sin sucursal';
        }
        for (const g of c.salidas?.grupos ?? []) g.nombre = nombreDeArea(g.area);
        return c;
      })(),
      recon_estado: reconEstado,
      items,
    };
  }

  /**
   * CB.7 — Empuja las diferencias de conciliación a la bandeja unificada de Maat
   * (finance.findings) vía FINANCE_FINDINGS_SINK_PORT (@Optional, best-effort).
   * Determinista, sin LLM. Tres reglas:
   *  - banco_retiro_sin_kepler (riesgo): retiro material sin pago 102 en Kepler.
   *  - banco_sin_clasificar (error_captura): monto sin categoría en el periodo.
   *  - banco_pnl_descuadre (riesgo): categoría de gasto vs mayor Kepler fuera de tol.
   * Requiere haber corrido runMatch (usa recon_status). El triage/feedback vive en
   * /finanzas/hallazgos (dedup estable → re-sync actualiza, no duplica).
   */
  async syncFindings(period?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    if (!this.findingsSink) { this.logger.debug('sink de hallazgos no ligado — syncFindings no-op.'); return { pushed: 0, inserted: 0, skipped: 0 }; }

    const RETIRO_MIN = 50000;   // solo retiros materiales sin casar → hallazgo (evita ruido de comisiones)
    const money = (v: number) => Number(v || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

    // Retiros del banco sin casar, materiales (con su cuenta/categoría).
    const unmatched = await this.tk.run(async (trx) =>
      trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('st.period', period).where('bm.recon_status', 'unmatched').where('bm.amount_out', '>=', RETIRO_MIN).whereNull('bm.deleted_at')
        .whereRaw(`COALESCE(mc.group_key,'sin_clasificar') NOT IN ('traspaso','ingreso','devolucion')`)
        .select('bm.id', 'bm.movement_date', 'bm.amount_out', 'bm.concept',
          'mc.name as category_name', 'ba.bank', 'ba.account_label')
        .orderBy('bm.amount_out', 'desc'));

    const rc = await this.reconciliation(period);

    const rules: FinanceRuleInput[] = [
      { rule_key: 'banco_retiro_sin_kepler', nombre: 'Retiro bancario sin pago en Kepler', clase: 'riesgo',
        descripcion: 'Retiro material del banco que no casó con ningún pago del 102 en Kepler (monto+fecha). Puede ser timing, pago no contabilizado o salida no soportada.' },
      { rule_key: 'banco_sin_clasificar', nombre: 'Movimientos bancarios sin clasificar', clase: 'error_captura',
        descripcion: 'Monto del estado de cuenta sin categoría asignada en el periodo — pendiente de resolver en la vista de Movimientos.' },
      { rule_key: 'banco_saldo_no_cuadra', nombre: 'Saldo de cuenta no cuadra', clase: 'error_captura',
        descripcion: 'saldo_inicial + depósitos − retiros ≠ saldo_final del estado de cuenta: falta capturar un movimiento o el saldo está mal tecleado.' },
    ];

    const findings: FinanceFindingInput[] = [];

    for (const m of unmatched as any[]) {
      const importe = n(m.amount_out);
      findings.push({
        rule_key: 'banco_retiro_sin_kepler', clase: 'riesgo',
        severity: importe >= 500000 ? 'critical' : 'warn', score: importe >= 500000 ? 0.9 : 0.65,
        titulo: `Retiro sin conciliar ${money(importe)} — ${m.concept || m.bank}`,
        resumen: `Retiro de ${money(importe)} el ${m.movement_date} en ${m.bank} ${m.account_label} (${m.category_name || 'sin clasificar'}) no casó con ningún pago del 102 en Kepler.`,
        entity: { bank_movement_id: m.id, bank: m.bank, account_label: m.account_label, categoria: m.category_name },
        periodo: period, importe,
        evidencia: { movement_date: m.movement_date, concept: m.concept, fuente: 'finance.bank_movements' },
        dedup_key: `banco_retiro_sin_kepler|${m.id}`,
      });
    }

    if (rc.sin_clasificar > 0) {
      findings.push({
        rule_key: 'banco_sin_clasificar', clase: 'error_captura', severity: 'warn', score: 0.5,
        titulo: `${money(rc.sin_clasificar)} sin clasificar en ${period}`,
        resumen: `Hay ${money(rc.sin_clasificar)} en movimientos bancarios sin categoría en ${period}. Resuélvelos en Movimientos para afinar el cuadre.`,
        entity: { periodo: period }, periodo: period, importe: rc.sin_clasificar,
        evidencia: { fuente: 'finance.bank_movements', regla: 'sin category_id' },
        dedup_key: `banco_sin_clasificar|${period}`,
      });
    }

    // CB.13 — banco_pnl_descuadre ELIMINADO: se alimentaba del P&L categoría→mayor
    // adivinado (removido). Generaba hallazgos falsos. La conciliación real es el
    // retiro-sin-casar (arriba) del matching por-transacción.

    // Cuadre de saldos (CB.8): una cuenta cuyo saldo no cierra = movimiento faltante o mal tecleado.
    const bal = await this.balances(period);
    for (const a of bal.accounts as any[]) {
      if (a.cuadra || a.sin_saldo) continue;
      findings.push({
        rule_key: 'banco_saldo_no_cuadra', clase: 'error_captura', severity: Math.abs(a.delta) >= 100000 ? 'critical' : 'warn', score: 0.7,
        titulo: `Saldo no cuadra ${a.bank} ${a.account_label} — Δ ${money(a.delta)}`,
        resumen: `${a.bank} ${a.account_label}: inicial ${money(a.opening)} + depósitos ${money(a.total_in)} − retiros ${money(a.total_out)} = ${money(a.computed_closing)}, pero el saldo final es ${money(a.closing)} (Δ ${money(a.delta)}). Falta un movimiento o el saldo está mal capturado.`,
        entity: { bank: a.bank, account_label: a.account_label, statement_id: a.statement_id }, periodo: period, importe: Math.abs(n(a.delta)),
        evidencia: { opening: a.opening, total_in: a.total_in, total_out: a.total_out, computed_closing: a.computed_closing, closing: a.closing, fuente: 'finance.bank_statements' },
        dedup_key: `banco_saldo_no_cuadra|${period}|${a.statement_id}`,
      });
    }

    if (!findings.length) return { pushed: 0, inserted: 0, skipped: 0 };
    const res = await this.findingsSink.pushFindings(tenantId, findings, rules);
    this.logger.log(`syncFindings ${period}: ${findings.length} → Maat (${res.inserted} nuevos, ${res.skipped} omitidos).`);
    return { pushed: findings.length, ...res };
  }

  /**
   * Colapsa las filas de match por la llave única (bank_movement_id, kepler_doc_tipo,
   * kepler_doc_folio) sumando kepler_amount. El pase agrupado (1 pago = N líneas del
   * 102) puede emitir varias líneas del MISMO folio → sin colapsar, duplican la llave
   * única de finance.bank_recon_matches → duplicate key → 500. Aquí quedan en una fila.
   */
  private collapseMatches(matches: any[]): any[] {
    const m = new Map<string, any>();
    for (const r of matches) {
      // Descarta filas inválidas (sin tenant/movimiento) — nunca deben llegar al insert:
      // una fila sin tenant_id genera "default values" → viola RLS.
      if (!r || !r.tenant_id || !r.bank_movement_id) continue;
      // [CB.51] La sucursal entra a la llave: dos documentos de plazas distintas que comparten
      // `doc_tipo`+`folio` son documentos DISTINTOS y no deben fundirse en una fila sumando sus
      // importes. Exige que el índice único viejo de 4 columnas ya no exista (mig 20261014120000);
      // el de 5 que dejó `[CC.13]` es el que respalda esto.
      const k = `${r.bank_movement_id}|${r.kepler_doc_tipo ?? ''}|${r.kepler_doc_folio ?? ''}|${r.kepler_sucursal ?? ''}`;
      const prev = m.get(k);
      if (prev) { prev.kepler_amount = Number(prev.kepler_amount || 0) + Number(r.kepler_amount || 0); }
      else m.set(k, { ...r });
    }
    // Array.from, NO spread: webpack baja `[...map.values()]` a `[map.values()]` (un
    // iterador, no los elementos) → insert([iterador]) → "default values" → RLS. Ver
    // feedback_webpack_set_spread_downlevel.
    return Array.from(m.values());
  }

  /**
   * CB.27 — Matching v2 por banco contra el feed de tesorería (analytics.kepler_bank_movements).
   * Escala per-cuenta (account_label): casa cada movimiento del banco (retiro Y depósito) contra
   * el documento Kepler de LA MISMA cuenta, misma dirección, por monto+fecha. Muy superior al 102
   * lumped: menos candidatos por banco → exacto confiable, y ahora TAMBIÉN casa depósitos/cobranza
   * (pase agrupado 1 depósito = N cobros). Escribe finance.bank_recon_matches + recon_status.
   */
  async runMatchTreasury(period?: string, opts?: { dryRun?: boolean }): Promise<Record<string, unknown>> {
    // [CB.51] `dryRun` corre el motor entero y NO escribe: devuelve `diff` con el antes/después
    // y la lista nominal de los que perderían su pareo.
    const dryRun = !!opts?.dryRun;
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    const cents = (x: number) => Math.round((Number(x) || 0) * 100);
    const days = (a: any, b: any) => Math.abs(Math.round((new Date(a).getTime() - new Date(b).getTime()) / 86400000));
    const [yy, mm] = period.split('-').map(Number);
    const ini = `${period}-01`;
    const fin = mm >= 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
    // CB.46 — el pool de Kepler se abre ±45 días fuera del mes. Antes los DOS lados estaban
    // cortados al mes calendario, así que los pases que anunciaban «±10d» y «sin tope de
    // fecha» no podían salir del periodo: un cobro capturado el 12-ago cuyo depósito entró
    // el 24-jul no tenía candidato POSIBLE. Ver el bloque de pases cruzados abajo.
    const OVERLAP_DAYS = 45;
    const shift = (s: string, k: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
    const iniWide = shift(ini, -OVERLAP_DAYS), finWide = shift(fin, OVERLAP_DAYS);
    // ⚠️ `pg` devuelve las columnas `date` como Date, y `String(date).slice(0,10)` da
    // "Tue Sep 01" — comparado contra '2026-09-01' ordena por la letra y miente siempre.
    // Ya pasó acá (el `dentro` de abajo quedaba en false y mataba los pases 1-4 enteros).
    const ymd = (v: any): string => {
      if (!v) return '';
      if (typeof v === 'string') return v.slice(0, 10);
      const d = new Date(v);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const subsetSum = (arr: number[], target: number, maxN: number): number[] | null => {
      let out: number[] | null = null;
      const dfs = (start: number, rem: number, picked: number[]): void => {
        if (out) return;
        if (rem === 0 && picked.length >= 2) { out = picked.slice(); return; }
        if (picked.length === maxN || rem < 0) return;
        for (let i = start; i < arr.length; i++) { if (arr[i] > rem) continue; picked.push(i); dfs(i + 1, rem - arr[i], picked); picked.pop(); if (out) return; }
      };
      dfs(0, target, []);
      return out;
    };

    const result = await this.tk.run(async (trx) => {
      // Lado banco: movimientos del periodo (retiros Y depósitos) con account_label. Excluye
      // factoraje (no vive en tesorería). dir 'out'=retiro / 'in'=depósito.
      const bankMovs = (await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('st.period', period).whereNull('bm.deleted_at')
        .whereRaw(`COALESCE(mc.group_key,'sin_clasificar') <> 'factoraje'`)
        .whereRaw('(bm.amount_in > 0 OR bm.amount_out > 0)')
        .select('bm.id', 'bm.movement_date', 'bm.amount_in', 'bm.amount_out', 'bm.concept', 'ba.account_label', 'bm.recon_status')
        // [CB.74] Orden FIJO: el motor es greedy y el que llega primero se queda con el documento. Sin `ORDER BY`
        // el orden era el físico, que cambiaba justo porque cada corrida reescribía las filas.
        .orderBy([{ column: 'bm.movement_date' }, { column: 'bm.id' }]))
        .map((b: any) => ({ id: b.id, date: b.movement_date, concept: b.concept, label: b.account_label, estado: b.recon_status as string | null,
          dir: n(b.amount_out) > 0 ? 'out' : 'in', amount: n(b.amount_out) > 0 ? n(b.amount_out) : n(b.amount_in) }));

      // [CB.51] Qué tenía casado la corrida anterior. Se lee ANTES de los pases porque el pase 7
      // lo necesita (no dejar peor a nadie) y el `diff` del antes/después también.
      const antesIds = new Set<string>(await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).whereNull('bm.deleted_at').where('bm.recon_status', 'matched')
        .pluck('bm.id') as string[]);

      // CB.48 — La fecha REAL del pago, cuando el complemento de pago SAT la tiene.
      //
      // `kdm1.c9` (fecha valor) es el día en que se TECLEÓ el cobro, no el día en que entró el
      // dinero: en la sucursal 01 es idéntica a `c68` (fecha de captura) en el 97.8% de los
      // casos. CB.44 concluyó que eso sólo se arregla con disciplina de captura y declaró
      // $6,858,008.40 de cobranza 2026 imposibles de conciliar por fecha. **Eso era falso**: la
      // fecha real SÍ se captura, en el complemento (`kepler_ods.kdfe33pagm1.c7`), y el motor
      // estaba leyendo el campo equivocado. Medido: 532 de 544 cobros de la 01 y 101 de 101 de
      // la 06 mueven la fecha, 6.8 días de promedio — $8,501,864 que pasan a tener candidato.
      //
      // Se carga por separado y no dentro de `kepler_bank_movements` a propósito: esa vista ya
      // hace un seq scan de kdm1 de ~7 s y la consumen 15 lugares; ésta son 2,583 filas.
      // CB.49 — la fecha efectiva ya viene RESUELTA en la vista, igual que para las otras
      // pestañas. Antes esto cargaba el complemento por su cuenta y lo resolvía en JS: funcionaba
      // acá y dejaba al Cuadre viendo otra cosa — el mismo cobro salía casado en la base y «En
      // ContPAQi» en pantalla. El resolvedor vive en un solo lugar (ADR-056) y nadie puede
      // olvidarse de aplicarlo.
      let compUsados = 0, compDiasMovidos = 0;

      // Lado Kepler tesorería: por cuenta + dirección (signo>0=entra, signo<0=sale).
      const kepAll = (await trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).whereNotNull('account_label')
        .andWhere('fecha_efectiva', '>=', iniWide).andWhere('fecha_efectiva', '<', finWide).whereRaw('signo <> 0')
        .select('sucursal', 'doc_tipo', 'folio', 'clave_banco', 'account_label', 'importe', 'signo',
          'fecha_efectiva', 'fecha_valor', 'fecha_pago_sat', 'fecha_captura', 'beneficiario', 'entidad_code')
        // [CB.74] Orden fijo también del lado Kepler: en un empate (mismo importe, misma distancia) gana el primero.
        .orderBy([{ column: 'fecha_efectiva' }, { column: 'sucursal' }, { column: 'doc_tipo' }, { column: 'folio' },
          { column: 'clave_banco' }, { column: 'account_label' }, { column: 'importe' }, { column: 'signo' }]))
        .map((p: any) => {
          // Se mide cuánto aportó el complemento para poder mostrarlo en el resultado: un cambio
          // que mueve el número tiene que poder enseñarlo.
          if (p.fecha_pago_sat && ymd(p.fecha_pago_sat) !== ymd(p.fecha_valor)) {
            compUsados++;
            compDiasMovidos += Math.abs(Math.round((new Date(ymd(p.fecha_valor)).getTime() - new Date(ymd(p.fecha_pago_sat)).getTime()) / 86400000));
          }
          return { sucursal: p.sucursal, doc_tipo: p.doc_tipo, folio: p.folio, clave: p.clave_banco, label: p.account_label,
            importe: n(p.importe), fecha: p.fecha_efectiva, fecha_poliza: p.fecha_valor,
            fuente_fecha: p.fecha_pago_sat ? 'complemento_sat' : 'poliza',
            fcap: p.fecha_captura, benef: p.beneficiario,
            // [BFU.7.12] El acreedor de Kepler: con él el pase 4 distingue el grupo de UN acreedor del grupo casual.
            entidad: p.entidad_code ?? null,
            dir: Number(p.signo) > 0 ? 'in' : 'out', used: false,
            // `dentro` se evalúa con la fecha EFECTIVA: un cobro tecleado en agosto cuyo pago
            // fue el 31-jul pertenece a julio, y con la fecha de la póliza quedaba fuera de los
            // pases 1-4 del mes que le toca.
            dentro: ymd(p.fecha_efectiva) >= ini && ymd(p.fecha_efectiva) < fin };
        });

      // Anti doble-cobro entre periodos: el `used` sólo vive dentro de UNA corrida, y el
      // borrado de matches previos es por `bank_movement_id` del periodo. Sin esto, un doc
      // de Kepler ya casado por la corrida de otro mes se volvería a casar acá y el mismo
      // dinero contaría dos veces. Quien corre primero se lo queda; se declara en el result.
      //
      // [CB.51] ⛔ **La llave era `(doc_tipo, folio)` y eso NO identifica un documento.**
      // Venía del motor viejo (`runMatch` sobre `analytics.bank_postings`), donde el 102 es un
      // ledger CONCENTRADOR y el folio sí es único. Acá la bolsa es tesorería (`kdm1`), donde el
      // folio **reinicia por sucursal y por año**: `X-D-26|0000119` es la comisión de $126.68 de
      // la sucursal 08 en septiembre **y** un pago de $2,070.00 de Caja General en enero. Casado
      // el de enero, el de septiembre llegaba marcado `used` y no tenía oportunidad de casar.
      //
      // Medido en prod (2026-10-14): **1,336 documentos de jul-sep** entraban bloqueados; de
      // ésos **331 ($4,919,101) son falsos demostrables** — basta la clave de banco para
      // distinguirlos. Es la misma familia de trampa que `[CC.13]` ya había diagnosticado para
      // el cruce banco↔cobro: *el folio no identifica un documento por sí solo*.
      //
      // ⚠️ Esa migración agregó `kepler_sucursal` + su índice único de 5 columnas dando por
      // hecho que «sí se escribe». **No se escribe**: medido, 0 de 20,926 filas la tienen. La
      // llave larga era un no-op. Acá se empieza a escribir (ver `emit`), así que la llave se
      // va poniendo exacta sola a medida que cada periodo se re-concilia.
      // [CB.60] ⛔ Un movimiento BORRADO no aparta nada. Al borrar un renglón su pareo se queda en
      // `bank_recon_matches` (la re-conciliación sólo limpia los movimientos vivos del periodo), y
      // sin este filtro seguía bloqueando su documento de Kepler para siempre. Medido el 2026-11-09:
      // 1,029 pareos de movimientos borrados ($25M), casi todos del «11 NOVIEMBRE.xlsx» subido como
      // octubre y borrado el 5-nov; corriendo el motor sobre la descarga del banco de noviembre, los
      // pareos exactos pasan de 78 a 135 ($284K → $2.34M) y el control con importes movidos casa 0
      // exactos. Sobre el libro real de ago-oct, +3/+2/+3 pareos y ninguno perdido.
      // ── `[CB.62.17]` La bitácora de lo que la Suite ESCRIBIÓ, antes del candado ──────────────────
      // Se carga acá, y no junto al pase 0, porque el candado de abajo la necesita: un documento cuya
      // identidad conocemos no se deja apartar por la CONJETURA de otra corrida. Medido el 2026-12-01:
      // tres pagos del 30-nov quedaron sin fijar porque la corrida de diciembre se los llevó por
      // tolerancia (confianza 0.5, importes que ni siquiera coincidían).
      const conocidas = ((await trx.raw(
        `SELECT bm.id AS movimiento, d.sucursal, btrim(pg->>'folio') AS folio,
                l.amount_out AS importe, d.dia_venta::text AS dia_venta
           FROM finance.bank_commission_kepler_days d
           CROSS JOIN LATERAL jsonb_array_elements(d.pagos) AS pg
           JOIN finance.bank_statement_lines l ON l.id = (pg->>'cargo')::uuid
           JOIN finance.bank_movements bm ON bm.client_uuid = 'banco:' || l.line_key AND bm.deleted_at IS NULL
           JOIN finance.bank_statements st ON st.id = bm.statement_id
          WHERE d.tenant_id = ? AND d.estado = 'escrito' AND st.period = ?`,
        [tenantId, period])).rows as FilaConocida[])
        .map((r) => ({ movimiento: r.movimiento, sucursal: r.sucursal, doc_tipo: 'X-D-26',
          folio: String(r.folio ?? '').trim(), importe: n(r.importe), dia_venta: r.dia_venta })) as IdentidadConocida[];
      /** Las llaves `sucursal|doc_tipo|folio` de los documentos que esta corrida sabe de dónde salieron. */
      const llavesConocidas = new Set<string>(conocidas.map((c) => llaveDocumento(c)));

      const claimedRows = await trx('finance.bank_recon_matches as m')
        .join('finance.bank_movements as bm', 'bm.id', 'm.bank_movement_id')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('m.tenant_id', tenantId).andWhereNot('st.period', period).whereNull('bm.deleted_at')
        // [CB.62.17] `match_type` viaja con la reclamación: un `inferred` es una conjetura y no
        // aparta un documento cuya identidad esta corrida conoce.
        .distinct('m.kepler_sucursal as suc', 'm.kepler_doc_tipo as dt', 'm.kepler_doc_folio as folio',
          'm.kepler_cuenta as cuenta', 'st.period as period', 'm.match_type as tipo');
      // Llave exacta (sucursal conocida) y llave parcial (filas históricas sin sucursal). La
      // parcial se CONSERVA a propósito: tirarla abriría el doble-cobro que el candado existe
      // para cerrar. Lo que sí se hace es DECLARAR cuánto bloquea (ADR-056), para que el residuo
      // tenga nombre y monto en vez de desaparecer.
      // [BFU.7.5] Cada reclamación lleva el periodo de su corrida: sólo aparta documentos que esa corrida alcanzaba
      // (mes ±OVERLAP_DAYS). Un pareo de enero sin sucursal ya no aparta el cheque de noviembre con el mismo folio.
      const claims = buildClaimIndex(claimedRows as ClaimRow[], OVERLAP_DAYS);
      let yaCasadosOtroPeriodo = 0, bloqueadosPorLlaveParcial = 0, montoLlaveParcial = 0;
      let liberadosPorAlcance = 0, montoLiberadoPorAlcance = 0;
      // [CB.62.17] Los documentos que se liberaron porque la identidad le gana a la conjetura ajena.
      // Se guardan con su llave completa: si el pase 0 los fija, hay que BORRAR el pareo falso del
      // otro periodo — si no, el mismo documento quedaría reclamado dos veces y el dinero se contaría
      // dos veces, que es justo lo que el candado existe para impedir.
      const liberadosPorIdentidad: Array<{ suc: string | null; dt: string; folio: string; cuenta: string | null; importe: number }> = [];
      for (const p of kepAll) {
        const identidadConocida = llavesConocidas.has(llaveDocumento(p));
        const via = claimVerdict(claims, p, { identidadConocida });
        if (identidadConocida && !via && claimVerdict(claims, p)) {
          liberadosPorIdentidad.push({ suc: p.sucursal ?? null, dt: p.doc_tipo, folio: p.folio, cuenta: p.clave ?? null, importe: p.importe });
        }
        if (!via) {
          if (claimFueraDeAlcance(claims, p)) { liberadosPorAlcance++; montoLiberadoPorAlcance += p.importe; }
          continue;
        }
        p.used = true; yaCasadosOtroPeriodo++;
        if (via === 'parcial') { bloqueadosPorLlaveParcial++; montoLlaveParcial += p.importe; }
      }

      // Los 4 pases originales ven SÓLO el mes (comportamiento idéntico al previo: cero
      // regresión sobre lo que ya casaba). Los pases cruzados de abajo usan el pool ancho.
      const kep = kepAll.filter((p) => p.dentro);

      // Índice (cuenta|dir) → { byAmt: Map<cents, kep[]>, all: kep[] }
      const indexar = (rows: any[]) => {
        const m = new Map<string, { byAmt: Map<number, any[]>; all: any[] }>();
        for (const p of rows) {
          const key = `${p.label}|${p.dir}`;
          let e = m.get(key); if (!e) { e = { byAmt: new Map(), all: [] }; m.set(key, e); }
          e.all.push(p); const c = cents(p.importe); (e.byAmt.get(c) || e.byAmt.set(c, []).get(c))!.push(p);
        }
        return m;
      };
      const pool = indexar(kep);          // sólo el mes → pases 1-4 (sin cambios)
      const poolWide = indexar(kepAll);   // mes ±45d   → pases 5-6 (cruzados)
      const AMT_TOL = 100;
      const candsInTol = (byAmt: Map<number, any[]>, target: number) => {
        const out: any[] = [];
        for (let d = -AMT_TOL; d <= AMT_TOL; d++) { const arr = byAmt.get(target + d); if (arr) for (const p of arr) if (!p.used) out.push(p); }
        return out;
      };

      const matches: any[] = []; const matchedSet = new Set<string>();
      const emit = (mv: any, p: any, conf: number, by: string) => {
        p.used = true; matchedSet.add(mv.id);
        matches.push({ tenant_id: tenantId, bank_movement_id: mv.id,
          // [CB.51] La sucursal es parte de la IDENTIDAD del documento, no un adorno: sin ella
          // `(doc_tipo, folio)` colisiona entre plazas y entre años. La columna y su índice
          // único existen desde `[CC.13]`; lo que faltaba era escribirla.
          kepler_sucursal: p.sucursal ?? null,
          kepler_doc_tipo: p.doc_tipo, kepler_doc_folio: p.folio,
          kepler_cuenta: p.clave, kepler_amount: p.importe, match_type: 'inferred', match_confidence: conf, matched_by: by });
      };
      /**
       * `[CB.62.7]` El pareo que NO se infirió: la Suite escribió ese documento desde ese cargo del banco y lo
       * anotó. `match_type: 'exact'` porque eso es (el CHECK de la tabla admite `exact|inferred|manual`), y
       * `matched_by` dice quién lo sabe, para poder separarlo de lo que el motor adivina.
       */
      const emitIdentidad = (movimiento: string, p: DocumentoDelPool): void => {
        p.used = true; matchedSet.add(movimiento);
        matches.push({ tenant_id: tenantId, bank_movement_id: movimiento, kepler_sucursal: p.sucursal ?? null,
          kepler_doc_tipo: p.doc_tipo, kepler_doc_folio: p.folio, kepler_cuenta: p.clave,
          kepler_amount: p.importe, match_type: 'exact', match_confidence: 1, matched_by: 'suite-escritura' });
      };

      // ── Pase 0 · IDENTIDAD: lo que la Suite escribió no se adivina ───────────────────────────────────────
      // [CB.62.7] Cuando la Suite escribe un pago en Kepler desde un cargo del banco, sabe cuál es cuál y lo
      // guarda. Corre ANTES que todo: el greedy no puede llevarse un documento cuya pareja ya se conoce.
      // Medido en prod el 2026-11-30, antes de este pase: de 78 pagos de comisión escritos por la Suite, 28
      // estaban casados con su renglón, 5 con un documento ajeno y 45 sin casar — pagados y contados como
      // pendientes. La liga es exacta (`client_uuid = 'banco:' || line_key`), no por importe.
      // ⭐ `[CB.62.17]` `conocidas` se cargó ARRIBA, antes del candado entre periodos: el candado
      // también la necesita, para no dejar que una conjetura ajena aparte un documento que sabemos.
      // Sólo hace falta saber que el movimiento sigue en la ventana: lo demás lo trae el pase.
      const idsDeMovimiento = new Set<string>(bankMovs.map((m: { id: string }) => m.id));
      const identidad = pareosPorIdentidad(
        conocidas,
        new Map<string, MovimientoDelMotor>(bankMovs.map((m) => [m.id, { id: m.id, amount: m.amount, dir: m.dir === 'in' ? 'in' : 'out' }])),
        // ⛔ Se pasan los objetos VIVOS del pool, no copias: `emitIdentidad` les pone `used` y eso es lo que saca
        // al documento del alcance del greedy. Con una copia, el pase 1 lo volvería a tomar.
        kepAll as DocumentoDelPool[],
      );
      for (const par of identidad.fijar) {
        if (idsDeMovimiento.has(par.movimiento)) emitIdentidad(par.movimiento, par.documento);
      }
      /**
       * `[CB.62.17]` Los pareos AJENOS que hay que retirar: de los documentos que el candado liberó, sólo
       * los que el pase 0 de verdad fijó. Si la identidad no se pudo fijar (el pago cambió en Kepler, el
       * cargo no está en la ventana), el reclamo ajeno se queda donde estaba: liberar sin reemplazar sería
       * dejar el documento suelto por nada.
       */
      const fijados = new Set<string>(matches.filter((m) => m.match_type === 'exact')
        .map((m) => claimKeyExacta(m.kepler_sucursal, m.kepler_doc_tipo, m.kepler_doc_folio, m.kepler_cuenta)));
      const pareosAjenosARetirar = liberadosPorIdentidad
        .filter((d) => fijados.has(claimKeyExacta(d.suc, d.dt, d.folio, d.cuenta)));

      // Pase 1: monto exacto (o ±$1) + fecha ±7d, greedy, por (cuenta,dirección).
      // [BFU.7.5] La elección vive en `recon-pase-semana.ts`: con un exacto LEJOS ya no se pierde el documento del
      // mismo día que difiere por redondeo (≤ 5 centavos, ≤ 1 día). Fuera de ese caso, la misma regla de siempre.
      for (const mv of bankMovs) {
        const e = pool.get(`${mv.label}|${mv.dir}`); if (!e) continue;
        const tc = cents(mv.amount);
        const exactos = (e.byAmt.get(tc) || []).filter((p) => !p.used);
        const tolerancia = candsInTol(e.byAmt, tc).filter((p) => cents(p.importe) !== tc);
        const r = elegirEnLaSemana(exactos, tolerancia, (p) => (p.fecha ? days(mv.date, p.fecha) : 99), mv.amount);
        if (r) emit(mv, r.elegido, r.exacto ? (r.dias === 0 ? 0.95 : 0.8) : 0.7, r.exacto ? 'motor-tes' : 'motor-tes-tol');
      }
      // Pase 2: materiales ≥$5k sin casar, exacto/±$1 SIN tope de fecha.
      let p2 = 0;
      for (const mv of bankMovs) {
        if (matchedSet.has(mv.id) || mv.amount < 5000) continue;
        const e = pool.get(`${mv.label}|${mv.dir}`); if (!e) continue;
        const tc = cents(mv.amount);
        let cands = (e.byAmt.get(tc) || []).filter((p) => !p.used);
        if (!cands.length) cands = candsInTol(e.byAmt, tc);
        if (!cands.length) continue;
        let best: any = null, bestD = Infinity;
        for (const p of cands) { const d = p.fecha ? days(mv.date, p.fecha) : 999; if (d < bestD) { best = p; bestD = d; } }
        if (best) { emit(mv, best, 0.6, 'motor-tes-2p'); p2++; }
      }
      // Pase 3: por NOMBRE (beneficiario) + monto ±max($5,0.5%), misma cuenta+dir.
      let p3 = 0;
      for (const mv of bankMovs) {
        if (matchedSet.has(mv.id) || mv.amount < 3000) continue;
        const e = pool.get(`${mv.label}|${mv.dir}`); if (!e) continue;
        const tok = nameTokens(mv.concept); if (!tok.size) continue;
        const tol = Math.max(5, mv.amount * 0.005);
        let best: any = null, bestScore = 0, bestD = Infinity;
        for (const p of e.all) {
          if (p.used || Math.abs(p.importe - mv.amount) > tol) continue;
          const sc = nameScore(tok, nameTokens(p.benef)); if (sc < 0.5) continue;
          const d = p.fecha ? days(mv.date, p.fecha) : 999;
          if (sc > bestScore || (sc === bestScore && d < bestD)) { best = p; bestScore = sc; bestD = d; }
        }
        if (best) { emit(mv, best, 0.6, 'motor-tes-name'); p3++; }
      }
      // Pase 4 (agrupado): 1 movimiento del banco = N docs Kepler de la MISMA cuenta+dir
      // (cobranza: un depósito = varias UA05; SUA en exhibiciones). Suma exacta ≤5, ventana ±10d.
      // [BFU.7.12] El grupo de UN acreedor con todos sus documentos a ≤1 día se guarda con su propio pase: el motor de
      // categoría sí decide con él. Lo demás sigue débil (`recon-pase-grupo.ts`).
      let p4 = 0, p4Acreedor = 0;
      for (const mv of bankMovs) {
        if (matchedSet.has(mv.id) || mv.amount < 5000) continue;
        const e = pool.get(`${mv.label}|${mv.dir}`); if (!e) continue;
        const cands = e.all.filter((p) => !p.used && (p.fecha ? days(mv.date, p.fecha) <= 10 : false))
          .sort((a, b) => b.importe - a.importe).slice(0, 30);
        if (cands.length < 2) continue;
        const idx = subsetSum(cands.map((p) => cents(p.importe)), cents(mv.amount), 5);
        if (!idx) continue;
        p4++;
        const g = paseDelGrupo(ymd(mv.date), idx.map((i) => ({ acreedor: cands[i].entidad, fecha: ymd(cands[i].fecha) })));
        if (g.pase === PASE_GRUPO_ACREEDOR) p4Acreedor++;
        for (const i of idx) emit(mv, cands[i], g.confianza, g.pase);
      }

      // ── CB.46 — pases CRUZADOS de mes (pool ancho) ────────────────────────────────────
      // Nacen de un caso medido: factura U-D-8 0000319 del 21-jul ($1,653.00), pagada el
      // 24-jul, y capturada como cobro U-A-7 0000213 el 12-AGO a las 16:52 — junto con otros
      // cinco cobros del mismo cliente, teclados entre 16:50 y 16:54. El banco lo tiene en
      // julio y Kepler en agosto, así que ningún pase acotado al mes podía verlo.
      //
      // Pase 5 (lote): Kepler YA trae el lote armado — mismo pagador, misma cuenta, misma
      // fecha. En vez de reconstruirlo a ciegas con suma de subconjuntos (que se topaba en 5
      // sumandos y recortaba a los 30 candidatos más GRANDES, dejando fuera justo a los
      // renglones chicos del lote), se suma el grupo y se compara contra el depósito.
      let p5 = 0;
      const grupos = new Map<string, { label: string; dir: string; fecha: any; docs: any[]; total: number }>();
      for (const p of kepAll) {
        if (p.used || !p.benef) continue;
        const key = `${p.label}|${p.dir}|${normKey(p.benef)}|${ymd(p.fecha)}`;
        let g = grupos.get(key);
        if (!g) { g = { label: p.label, dir: p.dir, fecha: p.fecha, docs: [], total: 0 }; grupos.set(key, g); }
        g.docs.push(p); g.total += p.importe;
      }
      const gruposPorClave = new Map<string, any[]>();
      for (const g of grupos.values()) {
        if (g.docs.length < 2) continue; // el 1:1 lo resuelve el pase 6
        const k = `${g.label}|${g.dir}`;
        (gruposPorClave.get(k) || gruposPorClave.set(k, []).get(k))!.push(g);
      }
      for (const mv of bankMovs) {
        if (matchedSet.has(mv.id)) continue;
        const gs = gruposPorClave.get(`${mv.label}|${mv.dir}`); if (!gs) continue;
        let best: any = null, bestD = OVERLAP_DAYS + 1;
        for (const g of gs) {
          if (g.docs.some((d: any) => d.used)) continue;           // lote ya consumido
          if (Math.abs(cents(g.total) - cents(mv.amount)) > 100) continue; // ±$1
          const d = g.fecha ? days(mv.date, g.fecha) : 999;
          if (d <= OVERLAP_DAYS && d < bestD) { best = g; bestD = d; }
        }
        if (!best) continue;
        p5++;
        for (const doc of best.docs) emit(mv, doc, bestD === 0 ? 0.75 : 0.65, 'motor-tes-lote');
      }

      // Pase 6: 1:1 exacto (o ±$1) FUERA del mes, para lo que quedó suelto. Sin piso de
      // importe: el piso de los pases 2/3/4 se mide sobre el movimiento del banco, y un
      // cobro chico capturado tarde no tiene por qué quedar huérfano.
      let p6 = 0;
      for (const mv of bankMovs) {
        if (matchedSet.has(mv.id)) continue;
        const e = poolWide.get(`${mv.label}|${mv.dir}`); if (!e) continue;
        const tc = cents(mv.amount);
        let cands = (e.byAmt.get(tc) || []).filter((p) => !p.used);
        const exact = cands.length > 0;
        if (!exact) cands = candsInTol(e.byAmt, tc);
        if (!cands.length) continue;
        let best: any = null, bestD = OVERLAP_DAYS + 1;
        for (const p of cands) { const d = p.fecha ? days(mv.date, p.fecha) : 999; if (d <= OVERLAP_DAYS && d < bestD) { best = p; bestD = d; } }
        if (best) { emit(mv, best, exact ? 0.6 : 0.5, 'motor-tes-cruzado'); p6++; }
      }

      // [CB.51] Pase 7 — **no dejar peor a nadie.** El motor es greedy y depende del orden: al
      // destrabar documentos que la llave vieja bloqueaba mal, la bolsa crece y un movimiento
      // que ya estaba casado puede quedarse sin contraparte porque otro se la llevó primero.
      // Medido en seco antes de agregar este pase: jul −18 y ago −8 pareos, y los 8 que se
      // inspeccionaron apuntaban a documentos de UNA sola sucursal — o sea churn del greedy,
      // no una corrección. Perder un pareo que ya existía, sin poder decir por qué, es
      // justamente lo que el usuario preguntó que no pasara.
      //
      // Sólo mira movimientos que la corrida ANTERIOR tenía casados y ésta dejó sueltos, y sólo
      // les ofrece lo que al motor ya le sobró: misma cuenta, misma dirección, monto exacto o
      // ±$1, dentro de la ventana del pool. No inventa un criterio nuevo ni toca a nadie más.
      let p7 = 0;
      if (antesIds.size) {
        for (const mv of bankMovs) {
          if (matchedSet.has(mv.id) || !antesIds.has(mv.id)) continue;
          const e = poolWide.get(`${mv.label}|${mv.dir}`); if (!e) continue;
          const tc = cents(mv.amount);
          let cands = (e.byAmt.get(tc) || []).filter((p) => !p.used);
          const exact = cands.length > 0;
          if (!exact) cands = candsInTol(e.byAmt, tc);
          if (!cands.length) continue;
          let best: (typeof cands)[number] | null = null, bestD = Infinity;
          for (const p of cands) { const d = p.fecha ? days(mv.date, p.fecha) : 999; if (d < bestD) { best = p; bestD = d; } }
          if (best) { emit(mv, best, exact ? 0.55 : 0.45, 'motor-tes-rescate'); p7++; }
        }
      }

      // Declaración (ADR-056): dónde `fecha_valor` NO es la fecha del movimiento bancario
      // sino el día en que se capturó. Medido: la sucursal 00 retrofecha (c9≠c68 en ~92% de
      // sus cobros, lag 2-5 días) y la 01 no lo hace nunca (c9=c68 en ~97%). Donde no se
      // retrofecha, conciliar por fecha es imposible por diseño — hay que DECIRLO, no
      // reportar los cobros como «no existe en el banco».
      // El grano es (cuenta × tipo de documento), NO la cuenta: por una cuenta pasan varios
      // procesos de captura y agregarlos diluye la señal hasta apagarla. Medido en la 6721:
      // agregado da 27% (parece sano) y desagregado da U-A-7 **95%** contra U-A-5 1% y
      // X-D-26 23% — el problema es un doctype, no la cuenta.
      const capPorFuente = new Map<string, { label: string; dt: string; docs: number; sinRetrofecha: number; monto: number }>();
      for (const p of kepAll) {
        const k = `${p.label}|${p.doc_tipo}`;
        const e = capPorFuente.get(k) || { label: p.label, dt: p.doc_tipo, docs: 0, sinRetrofecha: 0, monto: 0 };
        e.docs++; e.monto += p.importe;
        if (p.fcap && ymd(p.fcap) === ymd(p.fecha)) e.sinRetrofecha++;
        capPorFuente.set(k, e);
      }
      const fechaNoConfiable = Array.from(capPorFuente.values())
        .filter((v) => v.docs >= 10 && v.sinRetrofecha / v.docs >= 0.9)
        .map((v) => ({ account_label: v.label, doc_tipo: v.dt, docs: v.docs,
          pct_sin_retrofecha: Math.round((v.sinRetrofecha / v.docs) * 100), monto: Math.round(v.monto * 100) / 100 }))
        .sort((a, b) => b.monto - a.monto);

      // [BFU.7.4] Las pistas del motor de categoría, con la bolsa ya cargada (sin consultas): de un movimiento que NO
      // casó, ¿Kepler tiene el mismo importe y dirección a ±10 días en la MISMA cuenta sin casar (la conciliación no lo
      // casó), o en OTRA cuenta (la captura de Kepler está en otro banco)? Si no, Kepler no lo tiene.
      const porImporte = new Map<string, { label: string; dir: string; fecha: unknown; used: boolean }[]>();
      for (const p of kepAll) { const k = `${p.dir}|${cents(p.importe)}`; (porImporte.get(k) || porImporte.set(k, []).get(k))!.push(p); }
      const pistas = new Map<string, 'pareo_pendiente' | 'kepler_en_otra_cuenta'>();
      for (const mv of bankMovs) {
        if (matchedSet.has(mv.id)) continue;
        const cerca = (porImporte.get(`${mv.dir}|${cents(mv.amount)}`) || []).filter((p) => days(p.fecha, mv.date) <= 10);
        if (cerca.some((p) => p.label === mv.label && !p.used)) pistas.set(mv.id, 'pareo_pendiente');
        else if (cerca.some((p) => p.label !== mv.label)) pistas.set(mv.id, 'kepler_en_otra_cuenta');
      }

      // Persistir. Colapsa por (bank_movement_id, doc_tipo, folio): el pase agrupado
      // suma varias LÍNEAS del mismo folio Kepler → si no, dos filas con la misma llave
      // única → duplicate key → 500. Aquí se unen sumando el importe.
      const uniqMatches = this.collapseMatches(matches);
      const periodMovIds = bankMovs.map((m: any) => m.id);
      // [CB.51] Antes/después SIN escribir. Un cambio que mueve el número tiene que poder
      // enseñarlo antes de aplicarlo, y acá el riesgo real no es «casa menos» sino que el motor
      // es GREEDY y depende del orden: al crecer la bolsa, un movimiento puede cambiar de
      // contraparte. `perdidos` nombra uno por uno los que hoy están casados y con el cambio ya
      // no — si esa lista no está vacía, el cambio no entra.
      const perdidos = bankMovs.filter((m) => antesIds.has(m.id) && !matchedSet.has(m.id));
      const ganados = bankMovs.filter((m) => !antesIds.has(m.id) && matchedSet.has(m.id));
      // [CB.74] Lo guardado hoy, para escribir sólo la diferencia (ver `recon-escritura.ts`).
      const guardados: PareoFila[] = [];
      for (let i = 0; i < periodMovIds.length; i += 5000) {
        const filas = await trx('finance.bank_recon_matches').whereIn('bank_movement_id', periodMovIds.slice(i, i + 5000))
          .select('id', 'bank_movement_id', 'kepler_sucursal', 'kepler_doc_tipo', 'kepler_doc_folio', 'kepler_cuenta',
            'kepler_amount', 'match_type', 'match_confidence', 'matched_by');
        for (const f of filas as PareoFila[]) guardados.push(f);
      }
      const plan = planEscritura(guardados, uniqMatches as PareoFila[], new Map(bankMovs.map((m) => [m.id, m.estado] as [string, string | null])), matchedSet);
      const diff = {
        // [CB.74] Lo que esta corrida escribe (o escribiría en seco). Una corrida repetida sobre el mismo dato da ceros.
        escrituras: {
          borrar: plan.borrar.length, insertar: plan.insertar.length, a_matched: plan.aMatched.length,
          a_unmatched: plan.aUnmatched.length, intactos: plan.intactos, huella: huellaPareos(uniqMatches as PareoFila[]),
        },
        casados_antes: antesIds.size, casados_despues: matchedSet.size, rescatados: p7,
        ganados: ganados.length, perdidos: perdidos.length,
        monto_ganado: Math.round(ganados.reduce((s, m) => s + m.amount, 0) * 100) / 100,
        monto_perdido: Math.round(perdidos.reduce((s, m) => s + m.amount, 0) * 100) / 100,
        // Nominal y acotada: una lista de 300 nombres no se revisa; 50 sí.
        perdidos_detalle: perdidos.slice(0, 50).map((m) => ({
          id: m.id, fecha: ymd(m.date), cuenta: m.label, dir: m.dir,
          monto: Math.round(m.amount * 100) / 100, concepto: String(m.concept || '').slice(0, 60),
        })),
        perdidos_truncados: Math.max(0, perdidos.length - 50),
        // [CB.62.7] Lo que NO se adivinó porque ya se sabía, y lo que se sabía y aun así no se pudo fijar
        // (ADR-056: un hueco sin nombre es un hueco inventado). Los motivos van agrupados, no uno por uno.
        identidad: {
          conocidas: conocidas.length, fijados: identidad.fijar.length, no_fijados: identidad.no_fijadas.length,
          motivos: Array.from(identidad.no_fijadas.reduce((m, x) => m.set(x.motivo, (m.get(x.motivo) ?? 0) + 1), new Map<string, number>()).entries())
            .sort((a, b) => b[1] - a[1]).map(([motivo, n]) => ({ motivo, n })),
          // [CB.62.17] Lo que el candado entre periodos le había quitado a la identidad, con nombre y monto.
          liberados_del_candado: {
            docs: liberadosPorIdentidad.length,
            monto: Math.round(liberadosPorIdentidad.reduce((s, d) => s + d.importe, 0) * 100) / 100,
            // Los que además hay que limpiar del otro periodo: el pareo ajeno afirmaba algo falso.
            pareos_ajenos_a_retirar: pareosAjenosARetirar.length,
            detalle: liberadosPorIdentidad.slice(0, 50).map((d) => ({
              sucursal: d.suc, folio: d.folio, cuenta: d.cuenta, monto: Math.round(d.importe * 100) / 100,
              fijado: pareosAjenosARetirar.some((x) => x.suc === d.suc && x.folio === d.folio && x.cuenta === d.cuenta),
            })),
          },
        },
      };
      if (dryRun) {
        this.logger.log(`match-tesoreria ${period} [EN SECO]: ${diff.casados_antes} → ${diff.casados_despues} (+${diff.ganados} / −${diff.perdidos}); escribiría −${plan.borrar.length}/+${plan.insertar.length} pareos y ${plan.aMatched.length + plan.aUnmatched.length} estados; no se escribió nada`);
      } else {
        // [CB.74] Sólo la diferencia. Primero se borra lo que ya no sale y después se inserta: el índice único es por
        // movimiento × documento, y un pareo que cambió de importe o de pase ocupa la misma llave.
        for (let i = 0; i < plan.borrar.length; i += 500) {
          await trx('finance.bank_recon_matches').whereIn('id', plan.borrar.slice(i, i + 500)).del();
        }
        // [CB.62.17] Y los pareos FALSOS de otra corrida sobre un documento que ahora tiene identidad.
        // ⛔ Acotado al extremo: `match_type='inferred'` (un `exact` ajeno nunca se toca), la llave
        // completa del documento, y sólo fuera de esta corrida. Se borra porque afirma algo que se midió
        // falso —el importe ni siquiera coincidía— y dejarlo haría contar el mismo documento dos veces.
        let ajenosRetirados = 0;
        for (const d of pareosAjenosARetirar) {
          ajenosRetirados += await trx('finance.bank_recon_matches as m')
            .where('m.tenant_id', tenantId).andWhere('m.match_type', 'inferred')
            .andWhere('m.kepler_sucursal', d.suc).andWhere('m.kepler_doc_tipo', d.dt)
            .andWhereRaw('btrim(m.kepler_doc_folio) = ?', [d.folio]).andWhere('m.kepler_cuenta', d.cuenta)
            .whereNotIn('m.bank_movement_id', function () {
              this.select('bm2.id').from('finance.bank_movements as bm2')
                .join('finance.bank_statements as st2', 'st2.id', 'bm2.statement_id').where('st2.period', period);
            })
            .del();
        }
        if (ajenosRetirados) {
          this.logger.warn(`[CB.62.17] ${period}: se retiraron ${ajenosRetirados} pareos INFERIDOS de otra corrida sobre ${pareosAjenosARetirar.length} documentos que la Suite escribió y sabe de dónde salieron`);
        }
        // collapseMatches garantiza unicidad → insert simple (sin onConflict, que en esta knex
        // genera "default values" → fila NULL → RLS).
        for (let i = 0; i < plan.insertar.length; i += 500) {
          const chunk = plan.insertar.slice(i, i + 500);
          if (chunk.length) await trx('finance.bank_recon_matches').insert(chunk);
        }
        // ⛔ `updated_at` sólo cambia en el movimiento cuyo estado cambió: es lo que mira la firma del aviso.
        for (let i = 0; i < plan.aUnmatched.length; i += 500) {
          await trx('finance.bank_movements').whereIn('id', plan.aUnmatched.slice(i, i + 500)).update({ recon_status: 'unmatched', updated_at: trx.fn.now() });
        }
        for (let i = 0; i < plan.aMatched.length; i += 500) {
          await trx('finance.bank_movements').whereIn('id', plan.aMatched.slice(i, i + 500)).update({ recon_status: 'matched', updated_at: trx.fn.now() });
        }
      }
      // [BFU.7.4] Con el pareo ya escrito, el motor de categoría (`motor-de-categoria.ts`): cada renglón de la descarga
      // queda con categoría y su evidencia (el documento de Kepler y su cuenta contable, el texto del banco, las reglas),
      // o con el motivo de por qué no y quién lo resuelve. Lo puesto a mano no se toca. En seco sólo cuenta.
      const motorDeCategoria = await aplicarMotorDeCategoria(trx, periodMovIds, { pistas, soloContar: dryRun });
      (diff as Record<string, unknown>).motor_de_categoria = motorDeCategoria;

      const matchedBank = matchedSet.size;
      const outMovs = bankMovs.filter((m) => m.dir === 'out'), inMovs = bankMovs.filter((m) => m.dir === 'in');
      const matchedAmt = matches.reduce((s, m) => s + n(m.kepler_amount), 0);
      const bankTotal = bankMovs.reduce((s: number, m: any) => s + m.amount, 0);
      this.logger.log(`match-tesoreria ${period}: ${matchedBank}/${bankMovs.length} casados (${p2} 2º, ${p3} nombre, ${p4} agrupado, ${p5} lote-cruzado, ${p6} 1:1-cruzado, ${p7} rescate) · ${dryRun ? 'en seco' : `escribió −${plan.borrar.length}/+${plan.insertar.length} pareos y ${plan.aMatched.length + plan.aUnmatched.length} estados`} · motor de categoría: ${motorDeCategoria.categorizados}/${motorDeCategoria.evaluados} con categoría, ${motorDeCategoria.cambios} cambios`);
      return {
        period, engine: 'tesoreria', bank_movements: bankMovs.length, matched: matchedBank,
        second_pass: p2, name_pass: p3, group_pass: p4, rescue_pass: p7,
        // [BFU.7.12] De los grupos, cuántos son de UN acreedor el mismo día (el motor de categoría sí decide con ellos).
        group_pass_acreedor: p4Acreedor,
        // CB.46 — cuánto se rescató cruzando el borde de mes, y qué NO se pudo conciliar
        // por fecha porque la fecha no existe (se declara, no se disfraza de faltante).
        batch_pass: p5, cross_month_pass: p6,
        kepler_ya_casado_otro_periodo: yaCasadosOtroPeriodo,
        // [CB.51] El residuo del candado, con nombre y monto. `llave_parcial` son los documentos
        // que se bloquearon contra filas históricas SIN sucursal: no se puede saber si son el
        // mismo documento o un homónimo de otra plaza, así que se bloquean (conservador) y se
        // DECLARAN. Se vacía solo conforme cada periodo se re-concilia escribiendo la sucursal.
        claimed_llave_parcial: {
          docs: bloqueadosPorLlaveParcial,
          monto: Math.round(montoLlaveParcial * 100) / 100,
          nota: 'Bloqueados contra matches viejos sin kepler_sucursal. Re-concilia los periodos anteriores para que la llave quede exacta.',
        },
        // [BFU.7.5] Homónimos reclamados por corridas que NO alcanzaban este documento (su folio se repite tras el corte
        // del 1-oct, o en otro año): se liberan, y se declaran con nombre y monto.
        claimed_fuera_de_alcance: {
          docs: liberadosPorAlcance,
          monto: Math.round(montoLiberadoPorAlcance * 100) / 100,
        },
        dry_run: !!dryRun,
        diff,
        fecha_no_confiable: fechaNoConfiable,
        // CB.48 — cuántos documentos conciliaron con la fecha del complemento SAT en vez de la
        // de la póliza, y cuántos días los movió. Va en el resultado porque un cambio que mueve
        // el número tiene que poder mostrarse: sin esto, "mejoró el match" es una afirmación
        // sin medición. ⚠️ Límite declarado: 2 documentos ($15,241) tienen la póliza a más de
        // 45 días de su pago real y quedan fuera del pool, que se acota por `fecha_valor`.
        complemento_sat: {
          usados: compUsados,
          dias_promedio: compUsados ? Math.round((compDiasMovidos / compUsados) * 10) / 10 : 0,
          // Cuántos documentos del pool traían complemento (con o sin desfase). Sale del pool
          // ya cargado, no de un índice aparte — CB.49 lo retiró.
          disponibles: kepAll.filter((p: any) => p.fuente_fecha === 'complemento_sat').length,
        },
        matched_deposits: inMovs.filter((m) => matchedSet.has(m.id)).length, deposits: inMovs.length,
        matched_withdrawals: outMovs.filter((m) => matchedSet.has(m.id)).length, withdrawals: outMovs.length,
        unmatched_bank: bankMovs.length - matchedBank, kepler_postings: kep.length,
        unmatched_kepler: kep.filter((p) => !p.used).length,
        matched_amount: Math.round(matchedAmt * 100) / 100, bank_amount: Math.round(bankTotal * 100) / 100,
        match_rate: bankMovs.length ? Math.round((matchedBank / bankMovs.length) * 100) : 0,
      };
    });

    try { await this.syncFindings(period); } catch (e: any) { this.logger.warn(`syncFindings tras match-tesoreria falló: ${e?.message || e}`); }
    return result;
  }

  /**
   * CB.4.1 — Matching por-transacción (LEGACY, fallback si no hay feed de tesorería): retiros
   * del banco (pagos) ↔ abonos del 102 de Kepler (`analytics.bank_postings`), por monto exacto
   * + fecha ±7d. Solo lado pago (los depósitos/cobranza quedan a control-total: Kepler agrega
   * por plaza, no casan 1:1). CB.27 lo reemplaza con el matching por banco cuando hay tesorería.
   */
  async runMatch(period?: string, opts?: { dryRun?: boolean }): Promise<Record<string, unknown>> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    // CB.27 — si el feed de tesorería (kdm1, por banco) tiene el periodo, usar el matching
    // v2 acotado POR CUENTA (mejor que el 102 lumped: casa por banco + ambas direcciones).
    const [ty, tm] = period.split('-').map(Number);
    const tIni = `${period}-01`;
    const tFin = tm >= 12 ? `${ty + 1}-01-01` : `${ty}-${String(tm + 1).padStart(2, '0')}-01`;
    const hasTreasury = await this.tk.run((trx) => trx('analytics.kepler_bank_movements')
      .where('tenant_id', tenantId).whereNotNull('account_label')
      .andWhere('fecha_efectiva', '>=', tIni).andWhere('fecha_efectiva', '<', tFin).first('doc_tipo'));
    if (hasTreasury) return this.runMatchTreasury(period, opts);
    // [CB.51] La ruta del 102 no tiene candado anti doble-cobro (su pool nunca cruza el mes),
    // pero sus filas alimentan la llave parcial de OTROS periodos. Corre en seco negándose, en
    // vez de escribir: nadie pidió un antes/después de un motor que acá ya no se usa.
    if (opts?.dryRun) throw new BadRequestException('dry_run no está soportado en el motor 102 (sin tesorería para este periodo)');

    const cents = (x: number) => Math.round((Number(x) || 0) * 100);
    const days = (a: any, b: any) => Math.abs(Math.round((new Date(a).getTime() - new Date(b).getTime()) / 86400000));

    const result = await this.tk.run(async (trx) => {
      // Lado banco: retiros del periodo (excluye traspasos internos, factoraje y sin importe).
      // CB.17 — factoraje fuera: no pega al 102 (CF lo paga el factor; PF no se asienta como
      // abono al 102 con el nombre del factor) → incluirlo solo inflaba "retiros sin conciliar".
      const bankMovs = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('st.period', period).where('bm.amount_out', '>', 0).whereNull('bm.deleted_at')
        .whereRaw(`COALESCE(mc.group_key,'sin_clasificar') NOT IN ('traspaso','factoraje')`)
        .select('bm.id', 'bm.movement_date', 'bm.amount_out', 'bm.concept')
        .orderBy('bm.movement_date');

      // Lado Kepler: abonos del 102 del periodo (pagos que salen).
      const posts = (await trx('analytics.bank_postings')
        .where({ tenant_id: tenantId, anio_mes: period, cargo_abono: 'A' })
        // [CB.51] `sucursal` se arrastra para poder escribirla en el match: estas filas también
        // alimentan la llave del candado de los OTROS periodos, y una sin sucursal degrada esa
        // llave a parcial para todos. En este ledger vale siempre '00' (es el concentrador).
        .select('sucursal', 'doc_tipo', 'folio', 'fecha', 'importe', 'contraparte'))
        .map((p: any) => ({ ...p, importe: n(p.importe), used: false }));

      // índice por monto en centavos
      const byAmt = new Map<number, any[]>();
      for (const p of posts) { const k = cents(p.importe); (byAmt.get(k) || byAmt.set(k, []).get(k))!.push(p); }

      // CB.22 — margen de conciliación de ±$1.00: Kepler y Excel a veces difieren por
      // redondeo de centavos (ej. Kepler $1.30 vs banco $1.60 = $0.30). Si no hay match
      // EXACTO, se aceptan candidatos dentro de ±100 centavos (rango de 201 claves →
      // lookups directos al índice, barato). El exacto SIEMPRE tiene prioridad.
      const AMT_TOL = 100; // ±$1.00 en centavos
      const candsInTol = (targetCents: number) => {
        const out: any[] = [];
        for (let d = -AMT_TOL; d <= AMT_TOL; d++) {
          const arr = byAmt.get(targetCents + d);
          if (arr) for (const p of arr) if (!p.used) out.push(p);
        }
        return out;
      };

      const matches: any[] = []; const matchedIds: string[] = [];
      const matchedSet = new Set<string>();
      // 1er pase: monto (exacto → o ±$1) + fecha ±7d (greedy por fecha más cercana).
      for (const mv of bankMovs) {
        const tc = cents(n(mv.amount_out));
        let cands = (byAmt.get(tc) || []).filter((p) => !p.used);
        const exact = cands.length > 0;
        if (!exact) cands = candsInTol(tc); // ±$1 solo si no hubo exacto
        if (!cands.length) continue;
        let best: any = null, bestD = 8;
        for (const p of cands) { const d = p.fecha ? days(mv.movement_date, p.fecha) : 99; if (d < bestD) { best = p; bestD = d; } }
        if (!best) continue;
        best.used = true; matchedIds.push(mv.id); matchedSet.add(mv.id);
        matches.push({ tenant_id: tenantId, bank_movement_id: mv.id, kepler_sucursal: best.sucursal ?? null, kepler_doc_tipo: best.doc_tipo,
          kepler_doc_folio: best.folio, kepler_cuenta: '102', kepler_amount: best.importe,
          match_type: 'inferred', match_confidence: !exact ? 0.7 : (bestD === 0 ? 0.95 : 0.75), matched_by: exact ? 'motor' : 'motor-tol' });
      }
      // 2º pase (CB.8): retiros materiales (≥$10k) aún sin casar, por monto exacto
      // SIN tope de fecha (elige el post de fecha más cercana). Confianza menor.
      // Rescata pagos grandes con desfase de días (p.ej. el $1.03M a la Rosa) sin
      // ensuciar comisiones/nómina chicas (que Kepler agrupa) por el umbral.
      const SECOND_PASS_MIN = 10000;
      let secondPass = 0;
      for (const mv of bankMovs) {
        if (matchedSet.has(mv.id) || n(mv.amount_out) < SECOND_PASS_MIN) continue;
        const tc = cents(n(mv.amount_out));
        let cands = (byAmt.get(tc) || []).filter((p) => !p.used);
        if (!cands.length) cands = candsInTol(tc); // ±$1 (CB.22)
        if (!cands.length) continue;
        let best: any = null, bestD = Infinity;
        for (const p of cands) { const d = p.fecha ? days(mv.movement_date, p.fecha) : 999; if (d < bestD) { best = p; bestD = d; } }
        if (!best) continue;
        best.used = true; matchedIds.push(mv.id); matchedSet.add(mv.id); secondPass++;
        matches.push({ tenant_id: tenantId, bank_movement_id: mv.id, kepler_sucursal: best.sucursal ?? null, kepler_doc_tipo: best.doc_tipo,
          kepler_doc_folio: best.folio, kepler_cuenta: '102', kepler_amount: best.importe,
          match_type: 'inferred', match_confidence: 0.5, matched_by: 'motor-2p' });
      }
      // 3er pase (CB.10): por NOMBRE del beneficiario + monto aproximado. Rescata los
      // pagos donde los centavos banco ≠ Kepler (redondeos, IVA, comisión embebida) pero
      // el beneficiario coincide. Exige AMBOS: |Δmonto| ≤ max($5, 0.5%) Y score de nombre
      // ≥ 0.5 (tokens significativos compartidos) → no casa por monto solo (seguro).
      const NAME_PASS_MIN = 5000;
      let thirdPass = 0;
      for (const mv of bankMovs) {
        if (matchedSet.has(mv.id) || n(mv.amount_out) < NAME_PASS_MIN) continue;
        const amt = n(mv.amount_out), tol = Math.max(5, amt * 0.005);
        const mvTok = nameTokens(mv.concept);
        if (!mvTok.size) continue;
        let best: any = null, bestScore = 0, bestD = Infinity;
        for (const p of posts) {
          if (p.used || Math.abs(p.importe - amt) > tol) continue;
          const sc = nameScore(mvTok, nameTokens(p.contraparte));
          if (sc < 0.5) continue;
          const d = p.fecha ? days(mv.movement_date, p.fecha) : 999;
          if (sc > bestScore || (sc === bestScore && d < bestD)) { best = p; bestScore = sc; bestD = d; }
        }
        if (!best) continue;
        best.used = true; matchedIds.push(mv.id); matchedSet.add(mv.id); thirdPass++;
        matches.push({ tenant_id: tenantId, bank_movement_id: mv.id, kepler_sucursal: best.sucursal ?? null, kepler_doc_tipo: best.doc_tipo,
          kepler_doc_folio: best.folio, kepler_cuenta: '102', kepler_amount: best.importe,
          match_type: 'inferred', match_confidence: 0.6, matched_by: 'motor-name' });
      }

      // 4º/5º pase (CB.19): AGRUPADO. Un pago del banco suele ser la SUMA de varias pólizas
      // del 102 (o al revés: SUA en varias exhibiciones). Suma-de-subconjuntos ACOTADA para
      // no casar falso: mismo beneficiario (solapamiento de tokens substring), ventana ±10d,
      // ≤4 sumandos, suma EXACTA en centavos, solo materiales ≥$5k. Confianza 0.55.
      const GROUP_MIN = 5000, GROUP_WINDOW = 10, GROUP_MAXN = 4, POOL = 25;
      const normCp = (s: any) => normKey(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
      const ovl = (tok: Set<string>, cp: string): boolean => {
        if (!tok.size) return false;
        let h = 0; for (const t of tok) if (cp.includes(t)) h++;
        return h >= Math.min(2, tok.size);
      };
      const subsetSum = (arr: number[], target: number, maxN: number): number[] | null => {
        let out: number[] | null = null;
        const dfs = (start: number, rem: number, picked: number[]): void => {
          if (out) return;
          if (rem === 0 && picked.length >= 2) { out = picked.slice(); return; }
          if (picked.length === maxN || rem < 0) return;
          for (let i = start; i < arr.length; i++) {
            if (arr[i] > rem) continue;
            picked.push(i); dfs(i + 1, rem - arr[i], picked); picked.pop();
            if (out) return;
          }
        };
        dfs(0, target, []);
        return out;
      };
      for (const p of posts as any[]) p._cp = normCp(p.contraparte);
      const bankTok = new Map<string, Set<string>>();
      for (const mv of bankMovs as any[]) bankTok.set(mv.id, nameTokens(mv.concept));

      let groupPass = 0;
      // A) 1 retiro del banco = N abonos del 102 (mismo beneficiario, ventana corta).
      for (const mv of bankMovs as any[]) {
        if (matchedSet.has(mv.id) || n(mv.amount_out) < GROUP_MIN) continue;
        const tok = bankTok.get(mv.id)!; if (!tok.size) continue;
        const cands = (posts as any[])
          .filter((p) => !p.used && ovl(tok, p._cp) && (p.fecha ? days(mv.movement_date, p.fecha) <= GROUP_WINDOW : false))
          .sort((a, b) => b.importe - a.importe).slice(0, POOL);
        if (cands.length < 2) continue;
        const idx = subsetSum(cands.map((p) => cents(p.importe)), cents(n(mv.amount_out)), GROUP_MAXN);
        if (!idx) continue;
        matchedIds.push(mv.id); matchedSet.add(mv.id); groupPass++;
        for (const i of idx) {
          const p = cands[i]; p.used = true;
          matches.push({ tenant_id: tenantId, bank_movement_id: mv.id, kepler_sucursal: p.sucursal ?? null, kepler_doc_tipo: p.doc_tipo,
            kepler_doc_folio: p.folio, kepler_cuenta: '102', kepler_amount: p.importe,
            match_type: 'inferred', match_confidence: 0.55, matched_by: 'motor-group' });
        }
      }
      // B) N retiros del banco = 1 abono del 102 (p.ej. SUA/IMSS pagado en varias exhibiciones).
      for (const p of posts as any[]) {
        if (p.used || p.importe < GROUP_MIN) continue;
        const cands = (bankMovs as any[])
          .filter((mv) => !matchedSet.has(mv.id) && n(mv.amount_out) > 0 && ovl(bankTok.get(mv.id)!, p._cp) && (p.fecha ? days(mv.movement_date, p.fecha) <= GROUP_WINDOW : false))
          .sort((a, b) => n(b.amount_out) - n(a.amount_out)).slice(0, POOL);
        if (cands.length < 2) continue;
        const idx = subsetSum(cands.map((mv) => cents(n(mv.amount_out))), cents(p.importe), GROUP_MAXN);
        if (!idx) continue;
        p.used = true; groupPass++;
        for (const i of idx) {
          const mv = cands[i];
          matchedIds.push(mv.id); matchedSet.add(mv.id);
          matches.push({ tenant_id: tenantId, bank_movement_id: mv.id, kepler_sucursal: p.sucursal ?? null, kepler_doc_tipo: p.doc_tipo,
            kepler_doc_folio: p.folio, kepler_cuenta: '102', kepler_amount: n(mv.amount_out),
            match_type: 'inferred', match_confidence: 0.55, matched_by: 'motor-groupN1' });
        }
      }

      // Persistir: limpiar matches previos del periodo + reinsertar; marcar recon_status.
      // Colapsa por (bank_movement_id, doc_tipo, folio) — el pase agrupado suma varias
      // líneas del mismo folio → evita duplicate key en la única.
      const uniqMatches = this.collapseMatches(matches);
      const periodMovIds = bankMovs.map((m: any) => m.id);
      if (periodMovIds.length) {
        await trx('finance.bank_recon_matches').whereIn('bank_movement_id', periodMovIds).del();
        // collapseMatches + el .del() previo garantizan unicidad → insert simple (sin
        // onConflict, que en esta knex genera "default values" → fila NULL → RLS).
        for (let i = 0; i < uniqMatches.length; i += 500) {
          const chunk = uniqMatches.slice(i, i + 500);
          if (chunk.length) await trx('finance.bank_recon_matches').insert(chunk);
        }
        await trx('finance.bank_movements').whereIn('id', periodMovIds).update({ recon_status: 'unmatched', updated_at: trx.fn.now() });
        for (let i = 0; i < matchedIds.length; i += 500) {
          await trx('finance.bank_movements').whereIn('id', matchedIds.slice(i, i + 500)).update({ recon_status: 'matched', updated_at: trx.fn.now() });
        }
      }

      // matched = retiros del banco DISTINTOS casados (matchedIds), no filas de match:
      // con el pase agrupado hay varias filas por un mismo retiro (1:N) → contar filas inflaría.
      const matchedBank = matchedIds.length;
      const matchedAmt = matches.reduce((s, m) => s + n(m.kepler_amount), 0);
      const bankTotal = bankMovs.reduce((s: number, m: any) => s + n(m.amount_out), 0);
      this.logger.log(`match ${period}: ${matchedBank}/${bankMovs.length} retiros casados (${secondPass} 2º, ${thirdPass} nombre, ${groupPass} agrupado)`);
      return {
        period, bank_movements: bankMovs.length, matched: matchedBank, second_pass: secondPass, name_pass: thirdPass, group_pass: groupPass,
        unmatched_bank: bankMovs.length - matchedBank,
        kepler_postings: posts.length, unmatched_kepler: posts.filter((p) => !p.used).length,
        matched_amount: matchedAmt, bank_amount: bankTotal,
        match_rate: bankMovs.length ? Math.round((matchedBank / bankMovs.length) * 100) : 0,
      };
    });

    // CB.7 — tras casar, refresca los hallazgos de conciliación (best-effort).
    try { await this.syncFindings(period); } catch (e: any) { this.logger.warn(`syncFindings tras match falló: ${e?.message || e}`); }

    // WS: avisa a /finanzas/bancos que se corrió la conciliación del periodo.
    this.emitBancos(tenantId, {
      action: 'matched',
      period,
      detail: `Conciliación: ${result?.matched ?? 0}/${result?.bank_movements ?? 0} retiros casados (${result?.match_rate ?? 0}%)`,
      count: result?.matched ?? null,
      actor: null,
    });
    return result;
  }

  /**
   * CB.4 — Conciliación banco ↔ Kepler (control-total). El estado de cuenta ES el
   * movimiento del 102 (caja/bancos) de Kepler. Dos niveles:
   *  - CAJA: depósitos/retiros del banco (excl. traspasos internos) vs 102 cargos/abonos.
   *  - P&L: cada categoría de gasto vs su cuenta Kepler (cargos del mayor en la balanza).
   * Lee analytics.ledger_monthly (sin RLS → filtro tenant explícito). Diferencias
   * ≠ 0 son esperadas (timing, caja general, factoraje, scope) — es lo que se investiga.
   */
  async reconciliation(period?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');

    const out: any = await this.tk.run(async (trx) => {
      // Lado banco: por categoría (grupo + cuenta Kepler) + kind de la cuenta.
      const bank = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('st.period', period).whereNull('bm.deleted_at')
        .groupBy('ba.kind', 'mc.group_key', 'mc.kepler_account', 'mc.name', 'mc.code')
        .select('ba.kind', trx.raw(`COALESCE(mc.group_key,'sin_clasificar') AS group_key`),
          'mc.kepler_account', 'mc.name', 'mc.code',
          trx.raw('SUM(bm.amount_in)::numeric AS deposits'),
          trx.raw('SUM(bm.amount_out)::numeric AS withdrawals'));

      // Lado libro: balanza del periodo. Base = ALMACÉN 00 (CEDIS): el 100% del 102
      // (pólizas de banco) de Kepler vive ahí; 02/03 son libros locales de tienda que
      // NO salen de estos bancos corporativos. Sumar las 3 sucursales inflaba el 102 (CB.13).
      const book = await trx('analytics.ledger_monthly')
        .where({ tenant_id: tenantId, anio_mes: period, sucursal: '00' })
        .groupBy('cuenta_mayor')
        .select('cuenta_mayor', trx.raw('SUM(cargos)::numeric AS cargos'), trx.raw('SUM(abonos)::numeric AS abonos'));
      const bookBy: Record<string, { cargos: number; abonos: number }> = {};
      for (const r of book as any[]) bookBy[r.cuenta_mayor] = { cargos: n(r.cargos), abonos: n(r.abonos) };

      // CAJA: banco vs el 102 de Kepler. ESTA es la conciliación contra Kepler; el detalle exacto
      // (¿qué pago casa con qué póliza?) vive en el matching por-transacción (runMatch).
      // CB.21 — CAJA GENERAL (kind='cash') NO ES FISCAL → fuera del cuadre contra el 102.
      // El CONCENTRADO de contabilidad tampoco la incluye (verificado: los tipos I/C/G/TI/TE
      // de solo-bancos cuadran al peso con la hoja). Es efectivo que no pasa por el mayor 102.
      // Se muestra como memo aparte "Caja general (no fiscal)".
      //
      // CB.47 — acá vivía un `EXCLUDE = {traspaso, factoraje}` que sumaba `bankIn/bankOut` sin
      // ellos… y treinta líneas más abajo los dos se PISABAN con los totales del estado de
      // cuenta, que sí los traen. O sea: código muerto con un comentario que afirmaba lo
      // contrario de lo que el método hacía. Se retira, y la razón de fondo queda escrita:
      // **el lado Kepler (tesorería) TAMBIÉN trae los traspasos**, así que quitarlos de un solo
      // lado desbalancea. Medido en prod: excluirlos sólo del banco mueve el Δ de conciliación
      // de +$5.4M a −$20.0M en ene-2026 y de −$2.2M a −$32.3M en marzo. Banco-con-traspasos
      // contra Kepler-con-traspasos es lo correcto; lo que faltaba no era excluirlos, era
      // EMPAREJARLOS (eso vive en ingresosControl/egresosControl).
      let cajaIn = 0, cajaOut = 0;
      for (const r of bank as any[]) {
        if (r.kind === 'cash') { cajaIn += n(r.deposits); cajaOut += n(r.withdrawals); }
      }
      // Kepler = TESORERÍA (kepler_bank_movements, por banco) — MISMA fuente y query que el
      // Cuadre (threeWay), para que ambas vistas den el mismo número de Kepler. La balanza 102
      // contable (ledger_monthly) queda de fallback si no hay feed de tesorería en el periodo.
      const [ky, km] = period.split('-').map(Number);
      const kIni = `${period}-01`;
      const kFin = km >= 12 ? `${ky + 1}-01-01` : `${ky}-${String(km + 1).padStart(2, '0')}-01`;
      const tesRow: any = await trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).whereNotNull('account_label')
        // Excluir caja (kind='cash', CG): consistente con bankIn/bankOut de arriba (banco-only,
        // la caja va como memo no-fiscal) y con el Cuadre (threeWay). Banco-vs-banco.
        .whereNotIn('account_label', trx('finance.bank_accounts')
          .where({ tenant_id: tenantId, kind: 'cash' }).whereNotNull('account_label').select('account_label'))
        .andWhere('fecha_efectiva', '>=', kIni).andWhere('fecha_efectiva', '<', kFin)
        .select(trx.raw(`COALESCE(SUM(importe) FILTER (WHERE signo > 0),0) AS cargos`),
          trx.raw(`COALESCE(SUM(importe) FILTER (WHERE signo < 0),0) AS abonos`)).first();
      const tesHas = n(tesRow?.cargos) > 0 || n(tesRow?.abonos) > 0;
      const k102 = tesHas ? { cargos: n(tesRow.cargos), abonos: n(tesRow.abonos) } : (bookBy['102'] || { cargos: 0, abonos: 0 });
      const keplerSource = tesHas ? 'tesoreria' : 'contable';

      // Armonización con el Cuadre (2026-08-13): el lado banco = TOTALES del estado de cuenta
      // de cuentas kind='bank' (misma fuente que contpaqiCompare/threeWay). Así "Excel (banco)"
      // de Conciliación == "Workbook" del Cuadre para el mismo periodo. (caja kind='cash' sigue
      // como memo.) Incluye traspasos y factoraje, igual que el lado Kepler — ver CB.47 arriba.
      const stmtBank: any = await trx('finance.bank_statements as st')
        .join('finance.bank_accounts as ba', 'ba.id', 'st.bank_account_id')
        .where('st.period', period).andWhere('ba.kind', 'bank')
        .select(trx.raw('COALESCE(SUM(st.total_in),0) AS tin'), trx.raw('COALESCE(SUM(st.total_out),0) AS tout')).first();
      const bankIn = n(stmtBank?.tin);
      const bankOut = n(stmtBank?.tout);

      const cash = {
        bank_in: bankIn, kepler_102_cargos: k102.cargos, delta_in: bankIn - k102.cargos,
        bank_out: bankOut, kepler_102_abonos: k102.abonos, delta_out: bankOut - k102.abonos,
        kepler_source: keplerSource,
      };
      // CG.7 — CAJA GENERAL (no fiscal): la fuente autoritativa es la caja general VIVA
      // (Doctos → analytics.caja_general_movimientos), completa y al día. El kind='cash' del
      // workbook es parcial (solo enero+agosto) y rezagado → se consolida a una sola verdad.
      // Fallback al kind='cash' acumulado arriba si analytics no tiene datos del periodo.
      const [cyy, cmm] = period.split('-').map(Number);
      const cgIni = `${period}-01`;
      const cgFin = cmm >= 12 ? `${cyy + 1}-01-01` : `${cyy}-${String(cmm + 1).padStart(2, '0')}-01`;
      const cgRow: any = await trx('analytics.caja_general_movimientos').where('tenant_id', tenantId)
        .andWhere('fecha', '>=', cgIni).andWhere('fecha', '<', cgFin)
        .select(trx.raw('COALESCE(SUM(ingreso),0) AS ingreso'), trx.raw('COALESCE(SUM(gasto),0) AS gasto'), trx.raw('COUNT(*)::int AS n')).first();
      if (n(cgRow?.n) > 0) { cajaIn = n(cgRow.ingreso); cajaOut = n(cgRow.gasto); }

      const r2 = (v: number) => Math.round(v * 100) / 100;
      const caja = { ingresos: r2(cajaIn), egresos: r2(cajaOut), total: r2(cajaIn + cajaOut) };

      // CB.17 — Factoraje como línea propia (memo, fuera del cuadre 102). CF = compra que
      // pagó el factor (no sale de banco); PF = pago real al factor desde banco. (Solo cuentas
      // no-caja; la caja ya se separó arriba.)
      let facCF = 0, facPF = 0;
      for (const r of bank as any[]) {
        if (r.kind === 'cash' || r.group_key !== 'factoraje') continue;
        if (r.code === 'compra_factoraje') facCF += n(r.withdrawals);
        else facPF += n(r.withdrawals);
      }
      const factoraje = { compra: r2(facCF), pago: r2(facPF), total: r2(facCF + facPF) };

      // CB.13 — El P&L "categoría banco → mayor Kepler" se ELIMINÓ: los mapeos eran
      // adivinados (602 es vehículos, no traslado; 608 es misc, no tarjeta; 611-003 tiene
      // $600, no todas las comisiones) y generaban deltas falsos. El catálogo real (185
      // cuentas, branch-specific) + el desfase cash/devengado hacen imposible el mapeo 1:N.
      // La conciliación real = matching por-transacción (exacto). accounts queda vacío.
      const accounts: { kepler_account: string; concept: string; bank: number; book: number; delta: number }[] = [];

      // Cobranza (ingreso) como memo: depósitos vs 102 cargos (ya en cash). Solo bancos (sin caja).
      const cobranza = (bank as any[]).filter((r) => r.kind !== 'cash' && r.group_key === 'ingreso').reduce((s, r) => s + n(r.deposits), 0);

      return { period, cash, accounts, cobranza, factoraje, caja,
        sin_clasificar: (bank as any[]).filter((r) => r.kind !== 'cash' && r.group_key === 'sin_clasificar').reduce((s, r) => s + n(r.deposits) + n(r.withdrawals), 0) };
    });

    // CB.35 — el control de INGRESOS (¿cada depósito tiene origen?) vive en ingresosControl().
    return out;
  }

  /**
   * CB.35 — CONTROL de ingresos: ¿todo depósito del banco tiene origen? Clasifica cada
   * depósito (kind='bank') contra las 3 fuentes, en orden, con consumo greedy (una fuente
   * por depósito, sin doble crédito):
   *   1. Tesorería Kepler (kdm1, mismo account_label + monto ±$1 + fecha ±7d) — live, NO
   *      depende de haber corrido "Conciliar" (usa el pool, no recon_status).
   *   2. Cobranza de cliente (UA0501 analytics.erp_collections, monto ±$1 + fecha ±5d).
   *   3. Depósito de tienda (analytics.caja_depositos SI, monto ±$1 + fecha ±3d).
   * Lo que no case con ninguna = EXCEPCIÓN (sin explicar → investigar). Además FUGA: caja/
   * cobros registrados que NO llegaron al banco. Veredicto cuadra si sin_explicar ≤ $1,000.
   * NO escribe: es lectura + veredicto. El detalle por depósito alimenta la bandeja de acción.
   */
  async ingresosControl(period?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    const [yy, mm] = period.split('-').map(Number);
    const ini = `${period}-01`;
    const fin = mm >= 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
    const dstr = (d: Date) => d.toISOString().slice(0, 10);
    const addDays = (s: string, k: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return dstr(d); };
    const peso = (x: any) => Math.round(Number(x) || 0);
    const dd = (a: any, b: any) => Math.abs((new Date(a).getTime() - new Date(b).getTime()) / 864e5);
    const TOL = 1000;

    return this.tk.run(async (trx) => {
      // [CG.40] Estado de cada fuente de explicación. Se declara acá, antes del primer uso.
      const fuentes: Record<string, { estado: 'consultado' | 'sin_fuente'; filas: number; ultimo_dato?: string | null }> = {};

      // Depósitos del banco (solo cuentas kind='bank').
      // CB.46 — el universo se toma del PERIODO DEL ESTADO DE CUENTA, igual que el Concentrado,
      // el Cuadre, el Cierre y la Conciliación. Antes filtraba por `movement_date` entre ini y
      // fin, y eso partía la pantalla en dos universos: en ago-2026 dejaba fuera $722,950 de
      // depósitos y $706,842 de retiros que el resto de las pestañas sí cuenta — sin declararlo,
      // así que el veredicto salía verde con ese dinero afuera.
      const deps = await trx('finance.bank_movements as bm')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('bm.tenant_id', tenantId).andWhere('ba.kind', 'bank').whereNull('bm.deleted_at')
        .andWhere('bm.amount_in', '>', 0).andWhere('st.period', period)
        .select('bm.id', 'bm.movement_date as date', 'bm.amount_in as amt', 'bm.concept', 'ba.bank', 'ba.account_label',
          'bm.raw_type',
          trx.raw(`COALESCE(mc.group_key,'sin_clasificar') AS group_key`),
          trx.raw(MESES_DE_DESVIO))
        .orderBy('bm.amount_in', 'desc');

      // CB.47 — Espejo de un traspaso interno recibido: el RETIRO en otra de nuestras cuentas.
      // Sin esto, cada depósito de traspaso caía en "sin explicar" salvo que Kepler lo trajera
      // por casualidad. Medido en prod: en abr-2026 eso era el **59% del sin explicar**
      // ($17,879,000 de $30,545,811); en ago-2026 el 7%. La diferencia entre meses no es ruido:
      // depende de si la cuenta ORIGEN tiene su estado de cuenta cargado (ver más abajo).
      const espejos = await trx('finance.bank_movements as bm')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .where('bm.tenant_id', tenantId).andWhere('ba.kind', 'bank').whereNull('bm.deleted_at')
        .andWhere('bm.amount_out', '>', 0)
        .andWhere('bm.movement_date', '>=', addDays(ini, -3)).andWhere('bm.movement_date', '<', addDays(fin, 3))
        .select('bm.movement_date as date', 'bm.amount_out as amt', 'ba.account_label');
      const espIdx = new Map<number, any[]>();
      for (const m of espejos as any[]) {
        const k = peso(m.amt);
        (espIdx.get(k) || espIdx.set(k, []).get(k))!.push({ date: m.date, account_label: m.account_label, used: false });
      }

      // Pool tesorería Kepler (entradas, con account_label), ventana ±7d.
      const tes = await trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).whereNotNull('account_label').where('signo', '>', 0)
        .andWhere('fecha_efectiva', '>=', addDays(ini, -7)).andWhere('fecha_efectiva', '<', addDays(fin, 7))
        .select('account_label', 'fecha_efectiva as date', 'importe as amt');
      // account_label → (monto redondeado → lista). El ±$1 se resuelve sobre el mapa numérico interno.
      const tesIdx = new Map<string, Map<number, any[]>>();
      for (const t of tes as any[]) {
        const lbl = String(t.account_label); const k = peso(t.amt); const o = { date: t.date, used: false };
        let inner = tesIdx.get(lbl); if (!inner) { inner = new Map(); tesIdx.set(lbl, inner); }
        (inner.get(k) || inner.set(k, []).get(k))!.push(o);
      }
      // Tesorería y espejo NO van en `try`: si fallan, la función entera falla y se ve. Se declaran
      // igual para que la pantalla liste las cuatro fuentes y no haya que adivinar cuáles existen.
      fuentes['tesoreria'] = { estado: 'consultado', filas: (tes as any[]).length };
      fuentes['espejo'] = { estado: 'consultado', filas: (espejos as any[]).length };

      // (la declaración de `fuentes` vive arriba, antes del primer uso)
      // ⛔ [CG.40] EL ESTADO DE CADA FUENTE, DECLARADO. Las tres explicaciones de un depósito se
      // cargaban con `catch { x = []; }`, así que **una fuente muerta, una fuente caída y una
      // fuente sin movimientos en el periodo se veían exactamente iguales**: cero candidatos. Y
      // lo que no encuentra candidato cae en `sin_explicar`, o sea que el tablero acusaba al ERP
      // de un hueco que era nuestro.
      //
      // Medido en prod (2026-10-06), y no es hipotético: `analytics.caja_depositos` **no recibe un
      // depósito desde ene-2026** —su importer se retiró en `CG.9h` por fuente muerta— y de feb en
      // adelante aporta **0 candidatos todos los meses**: 228 en ene-2026 contra 0 en los nueve
      // meses siguientes, mientras por el banco pasaban 24,662 depósitos por ~$594M. La 3ª
      // estrategia lleva nueve meses siendo un no-op mudo.
      //
      // Esto NO corrige el conteo (los depósitos siguen sin origen conocido, y eso es cierto):
      // corrige la ATRIBUCIÓN. La acción de «la fuente Caja no tiene datos» es cargar/retomar esa
      // fuente, no investigar depósito por depósito. Es el mismo criterio que esta función ya
      // aplica a `fecha_invalida` y `traspaso_sin_contraparte`, y que `conciliacion()` ya aplica
      // con `caja_disponible` — faltaba justo acá (ADR-056).
      // Cobranza (UA0501), ventana ±5d.
      let cob: any[] = [];
      try {
        cob = (await trx('analytics.erp_collections').where('tenant_id', tenantId).where('monto', '>', 0)
          .andWhere('cobro_date', '>=', addDays(ini, -5)).andWhere('cobro_date', '<', addDays(fin, 5))
          .select('cobro_date as date', 'monto as amt')).map((c: any) => ({ date: c.date, amt: c.amt, used: false }));
        fuentes['cobranza'] = { estado: 'consultado', filas: cob.length };
      } catch (e) {
        cob = [];
        fuentes['cobranza'] = { estado: 'sin_fuente', filas: 0 };
        this.logger.warn(`ingresosControl: cobranza no consultable: ${(e as Error).message}`);
      }
      const cobIdx = new Map<number, any[]>();
      for (const c of cob) { (cobIdx.get(peso(c.amt)) || cobIdx.set(peso(c.amt), []).get(peso(c.amt)))!.push(c); }

      // Caja de tienda (SI), ventana ±3d.
      let caja: any[] = [];
      try {
        caja = (await trx('analytics.caja_depositos').where({ tenant_id: tenantId, source_instance: 'SI', eliminado: false })
          .where('total_deposito_real', '>', 0)
          .andWhere('deposito_date', '>=', addDays(ini, -3)).andWhere('deposito_date', '<', addDays(fin, 3))
          .select('deposito_date as date', 'total_deposito_real as amt', 'almacen', 'banco_name')).map((c: any) => ({ ...c, used: false }));
        // ⭐ El `ultimo_dato` es lo que vuelve ACCIONABLE el cero: «0 candidatos» no dice nada, pero
        // «0 candidatos y el último depósito es de 2026-01» dice exactamente qué está pasando y a
        // quién le toca. Se mide SIN la ventana del periodo, porque la pregunta es sobre la fuente,
        // no sobre el mes.
        //
        // ⚠️ El `to_char` NO es cosmético: `max(deposito_date)` vuelve de `pg` como **objeto
        // `Date`**, y `String(d).slice(0,10)` da `"Wed Jan 21"` — ni una fecha ni en español. Peor:
        // `pg` lo construye a medianoche UTC, así que renderizarlo en hora MX (−06:00) puede
        // devolver **el día anterior**. Se formatea en SQL, donde la fecha todavía es una fecha.
        const ult = await trx('analytics.caja_depositos')
          .where({ tenant_id: tenantId, source_instance: 'SI', eliminado: false })
          .where('total_deposito_real', '>', 0)
          .whereRaw('deposito_date <= (now() AT TIME ZONE \'America/Mexico_City\')::date')
          .select(trx.raw(`to_char(max(deposito_date), 'YYYY-MM-DD') AS d`))
          .first();
        fuentes['caja'] = {
          estado: 'consultado', filas: caja.length,
          ultimo_dato: (ult?.d as string) ?? null,
        };
      } catch (e) {
        caja = [];
        fuentes['caja'] = { estado: 'sin_fuente', filas: 0, ultimo_dato: null };
        this.logger.warn(`ingresosControl: caja no consultable: ${(e as Error).message}`);
      }
      const cajaIdx = new Map<number, any[]>();
      for (const c of caja) { (cajaIdx.get(peso(c.amt)) || cajaIdx.set(peso(c.amt), []).get(peso(c.amt)))!.push(c); }

      // ±$1: revisa los buckets k-1,k,k+1 y toma el candidato de fecha más cercana no usado.
      const pick = (idx: Map<number, any[]>, k: number, date: any, win: number, skip?: (o: any) => boolean) => {
        let best: any = null, bd = Infinity;
        for (let d = -1; d <= 1; d++) for (const o of idx.get(k + d) || []) { if (o.used || (skip && skip(o))) continue; const diff = dd(o.date, date); if (diff <= win && diff < bd) { best = o; bd = diff; } }
        if (best) best.used = true;
        return best;
      };

      // CB.47 — `traspaso` y `factoraje` son ESPEJO de los que ya tenía egresosControl. Que
      // faltaran acá no era una omisión cosmética: un traspaso interno no es dinero que entra al
      // negocio, es dinero nuestro cambiando de cuenta, y reportarlo como «depósito sin origen»
      // llena la bandeja de falsos — que es la forma más rápida de que se deje de mirar.
      const esTraspaso = (d: any) => d.group_key === 'traspaso' || d.raw_type === 'TI' || d.raw_type === 'TE';
      const buckets = { tesoreria: [] as any[], cobranza: [] as any[], caja: [] as any[],
        traspaso: [] as any[], traspaso_sin_contraparte: [] as any[], factoraje: [] as any[],
        fecha_invalida: [] as any[], sin_explicar: [] as any[] };
      for (const dep of deps as any[]) {
        // Con la fecha rota ninguna ventana de ±3/5/7 días puede casar, así que iría a
        // "sin explicar" por un motivo que no es el suyo: el problema es la captura, no que
        // falte el origen. Bucket propio para que la bandeja no acuse al ERP de algo que hizo
        // el Excel, y para que el dinero no desaparezca del total (ver MESES_DE_DESVIO).
        if (fechaFueraDePeriodo(dep)) { buckets.fecha_invalida.push(dep); continue; }
        const k = peso(dep.amt);
        if (dep.group_key === 'factoraje') { buckets.factoraje.push(dep); continue; }
        const inner = tesIdx.get(String(dep.account_label));
        if (inner && pick(inner, k, dep.date, 7)) { buckets.tesoreria.push(dep); continue; }
        if (esTraspaso(dep)) {
          // El espejo nunca puede ser la MISMA cuenta en la que entró. Va ANTES que cobranza y
          // caja por el mismo motivo que en egresosControl: el consumo es greedy y el espejo es
          // la evidencia más específica, así que un traspaso coincidente de monto se comería un
          // cobro o un depósito de tienda que otro depósito necesitaba.
          if (pick(espIdx, k, dep.date, 3, (m) => m.account_label === dep.account_label)) { buckets.traspaso.push(dep); continue; }
          // Está marcado como traspaso y NO hay retiro espejo en ninguna cuenta nuestra. No es
          // un ingreso sin origen: es que falta el otro lado. Medido en prod, la causa dominante
          // es de COBERTURA — mar y may no tienen cargadas 5 cuentas (1604, 1621, 2169, 4885,
          // 5565) y la 1604 no tiene un solo movimiento en mar/abr/may pese a tener statement en
          // abril. Se declara aparte para que el hallazgo diga «carga el estado de cuenta que
          // falta» y no «este depósito no tiene origen».
          buckets.traspaso_sin_contraparte.push(dep); continue;
        }
        if (pick(cobIdx, k, dep.date, 5)) { buckets.cobranza.push(dep); continue; }
        if (pick(cajaIdx, k, dep.date, 3)) { buckets.caja.push(dep); continue; }
        buckets.sin_explicar.push(dep);
      }

      const sum = (a: any[]) => Math.round(a.reduce((s, r) => s + (Number(r.amt) || 0), 0) * 100) / 100;
      const r2 = (v: number) => Math.round(v * 100) / 100;
      const bankTotal = sum(deps as any[]);
      const sinExpl = sum(buckets.sin_explicar);
      const fugaCaja = caja.filter((c) => !c.used);

      // POR CUENTA: mismo desglose por origen, agrupado por account_label. "Kepler" = tesorería
      // (kdm1) + cobranza (UA0501, también Kepler); "retail" = depósito de tienda (Caja). Así se ve,
      // banco por banco, cuánto de sus depósitos concilia Kepler (su mayoreo) vs cuánto es tienda.
      const acctMap = new Map<string, any>();
      const accInit = (d: any) => {
        const lbl = String(d.account_label || d.bank || '—');
        let r = acctMap.get(lbl);
        if (!r) { r = { account_label: d.account_label || null, bank: d.bank || null, bank_total: 0, n: 0, via_tesoreria: 0, via_cobranza: 0, via_caja: 0, sin_explicar: 0, fecha_invalida: 0, via_traspaso: 0, traspaso_sin_contraparte: 0, via_factoraje: 0 }; acctMap.set(lbl, r); }
        return r;
      };
      const accAdd = (arr: any[], key: string) => { for (const d of arr) { const r = accInit(d); const v = Number(d.amt) || 0; r[key] += v; r.bank_total += v; r.n++; } };
      accAdd(buckets.tesoreria, 'via_tesoreria');
      accAdd(buckets.cobranza, 'via_cobranza');
      accAdd(buckets.caja, 'via_caja');
      accAdd(buckets.sin_explicar, 'sin_explicar');
      accAdd(buckets.fecha_invalida, 'fecha_invalida');
      accAdd(buckets.traspaso, 'via_traspaso');
      accAdd(buckets.traspaso_sin_contraparte, 'traspaso_sin_contraparte');
      accAdd(buckets.factoraje, 'via_factoraje');
      const por_cuenta = Array.from(acctMap.values()).map((r) => ({
        account_label: r.account_label, bank: r.bank, bank_total: r2(r.bank_total), n: r.n,
        via_tesoreria: r2(r.via_tesoreria), via_cobranza: r2(r.via_cobranza), via_caja: r2(r.via_caja),
        sin_explicar: r2(r.sin_explicar), fecha_invalida: r2(r.fecha_invalida),
        via_traspaso: r2(r.via_traspaso), traspaso_sin_contraparte: r2(r.traspaso_sin_contraparte),
        via_factoraje: r2(r.via_factoraje),
        kepler: r2(r.via_tesoreria + r.via_cobranza), retail: r2(r.via_caja),
      })).sort((a, b) => b.bank_total - a.bank_total);

      return {
        period, bank_total: bankTotal, bank_n: (deps as any[]).length,
        por_cuenta,
        via_tesoreria: { n: buckets.tesoreria.length, monto: sum(buckets.tesoreria) },
        via_cobranza: { n: buckets.cobranza.length, monto: sum(buckets.cobranza) },
        via_caja: { n: buckets.caja.length, monto: sum(buckets.caja) },
        // CB.47 — dinero nuestro cambiando de cuenta, con su retiro espejo localizado. Explicado,
        // pero NO es ingreso del negocio: va en su propia línea para que nadie lo sume a ventas.
        via_traspaso: { n: buckets.traspaso.length, monto: sum(buckets.traspaso) },
        via_factoraje: { n: buckets.factoraje.length, monto: sum(buckets.factoraje) },
        // CB.47 — marcado como traspaso y sin retiro espejo en ninguna cuenta nuestra. La acción
        // no es «investigar este depósito» sino «carga el estado de cuenta de la cuenta origen».
        traspaso_sin_contraparte: {
          n: buckets.traspaso_sin_contraparte.length, monto: sum(buckets.traspaso_sin_contraparte),
          items: buckets.traspaso_sin_contraparte.slice(0, 50).map((d) => ({
            id: d.id, fecha: d.date, bank: d.bank, account_label: d.account_label,
            monto: Number(d.amt), concept: d.concept, raw_type: d.raw_type,
          })),
        },
        // No entra a `explicado` ni a `sin_explicar`: no se pudo medir su origen porque la
        // fecha está mal capturada. Se DECLARA aparte (ADR-056) en vez de contarlo como
        // faltante del ERP, que sería acusar de un hueco que no existe.
        fecha_invalida: {
          n: buckets.fecha_invalida.length, monto: sum(buckets.fecha_invalida),
          items: buckets.fecha_invalida.slice(0, 50).map((d) => ({
            id: d.id, fecha: d.date, bank: d.bank, account_label: d.account_label,
            monto: Number(d.amt), concept: d.concept, desvio_meses: Number(d.fecha_desvio_meses) || 0,
          })),
        },
        sin_explicar: { n: buckets.sin_explicar.length, monto: sinExpl },
        // [CG.40] Con qué evidencia se calculó el veredicto. Va SIEMPRE: una fuente en cero y una
        // fuente muerta producen el mismo `sin_explicar`, y sin esto no hay forma de distinguirlas
        // desde la pantalla.
        fuentes,
        // ⛔ NO es «está todo bien»: es «el veredicto se calculó con TODAS sus pruebas». Falso
        // significa que `sin_explicar` está inflado por una fuente ausente, no que haya un hueco
        // real de ese tamaño — y la acción es recuperar la fuente, no investigar los depósitos.
        veredicto_completo: Object.values(fuentes).every((f) => f.estado === 'consultado' && f.filas > 0),
        // Lo declarado (fecha rota, traspaso sin contraparte) NO cuenta como explicado: no se
        // sabe su origen, sólo se sabe POR QUÉ no se sabe. Meterlo en `explicado` sería dibujar.
        explicado: Math.round((bankTotal - sinExpl - sum(buckets.fecha_invalida)
          - sum(buckets.traspaso_sin_contraparte)) * 100) / 100,
        cuadra: sinExpl <= TOL,
        exceptions: buckets.sin_explicar.slice(0, 100).map((d) => ({
          id: d.id, fecha: d.date, bank: d.bank, account_label: d.account_label, monto: Number(d.amt), concept: d.concept,
        })),
        fuga: {
          n: fugaCaja.length, monto: sum(fugaCaja),
          items: fugaCaja.sort((a, b) => Number(b.amt) - Number(a.amt)).slice(0, 50).map((c) => ({
            fecha: c.date, almacen: c.almacen, banco: c.banco_name, monto: Number(c.amt),
          })),
        },
        tol: TOL,
      };
    });
  }

  /**
   * CB.43 — CONTROL de egresos: ¿todo retiro del banco quedó registrado en el ERP?
   *
   * Espejo de ingresosControl() (CB.35), y responde una pregunta distinta a la del Cuadre:
   * el Cuadre compara TOTALES contra los libros; esto pregunta, retiro por retiro, si la
   * operación existe en Kepler. Es la bandeja que nombra lo que se pagó y el ERP no registró.
   *
   * Clasifica cada retiro (kind='bank') contra las fuentes, en orden, con consumo greedy
   * (una fuente por retiro, sin doble crédito):
   *   1. Tesorería Kepler (kdm1, mismo account_label + monto ±$1 + fecha ±7d).
   *   2. Pago a proveedor del ERP (X-D-26/25/60, monto ±$1 + fecha ±5d) — atrapa lo que el
   *      feed de tesorería no trae. Sin account_label: el pago de Kepler no dice de qué
   *      banco salió, así que casa por monto+fecha solamente.
   *   3. Traspaso a cuenta propia: su espejo es un DEPÓSITO en otra de nuestras cuentas
   *      (monto ±$1, ±3d). No es gasto ni faltante.
   *   4. Factoraje: el pago al factor. Kepler NO lo codifica (verificado: a esos proveedores
   *      los paga como transferencia/cheque/anticipo) → bucket propio, no excepción.
   * Lo que no cae en ninguna = SIN RESPALDO EN EL ERP: salió dinero y el ERP no se enteró.
   *
   * Los buckets 3 y 4 existen para no gritar en falso: una bandeja que reporta como hallazgo
   * lo que YA está explicado enseña a ignorarla. Sólo `sin_respaldo` es excepción real.
   * NO escribe: es lectura + veredicto.
   */
  async egresosControl(period?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    const [yy, mm] = period.split('-').map(Number);
    const ini = `${period}-01`;
    const fin = mm >= 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
    const dstr = (d: Date) => d.toISOString().slice(0, 10);
    const addDays = (s: string, k: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return dstr(d); };
    const peso = (x: any) => Math.round(Number(x) || 0);
    const dd = (a: any, b: any) => Math.abs((new Date(a).getTime() - new Date(b).getTime()) / 864e5);
    const TOL = 1000;

    return this.tk.run(async (trx) => {
      // Retiros del banco (solo kind='bank'; caja y factoraje no son cuenta bancaria).
      // CB.46 — universo por PERIODO DEL ESTADO DE CUENTA, igual que el resto de la pantalla
      // (ver la nota gemela en ingresosControl): con `movement_date` esta bandeja dejaba fuera
      // $706,842 de retiros de ago-2026 sin decirlo, y su veredicto salía verde por omisión.
      const outs = await trx('finance.bank_movements as bm')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('bm.tenant_id', tenantId).andWhere('ba.kind', 'bank').whereNull('bm.deleted_at')
        .andWhere('bm.amount_out', '>', 0).andWhere('st.period', period)
        .select('bm.id', 'bm.movement_date as date', 'bm.amount_out as amt', 'bm.concept',
          'ba.bank', 'ba.account_label', 'bm.raw_type',
          trx.raw(`COALESCE(mc.group_key,'sin_clasificar') AS group_key`),
          trx.raw(`COALESCE(mc.name,'(sin categoría)') AS categoria`),
          trx.raw(MESES_DE_DESVIO))
        .orderBy('bm.amount_out', 'desc');

      // 1. Tesorería Kepler (salidas, con account_label), ventana ±7d.
      const tes = await trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).whereNotNull('account_label').where('signo', '<', 0)
        .andWhere('fecha_efectiva', '>=', addDays(ini, -7)).andWhere('fecha_efectiva', '<', addDays(fin, 7))
        .select('account_label', 'fecha_efectiva as date', 'importe as amt');
      const tesIdx = new Map<string, Map<number, any[]>>();
      for (const t of tes as any[]) {
        const lbl = String(t.account_label); const k = peso(t.amt);
        let inner = tesIdx.get(lbl); if (!inner) { inner = new Map(); tesIdx.set(lbl, inner); }
        (inner.get(k) || inner.set(k, []).get(k))!.push({ date: t.date, used: false });
      }

      // 2. Pago a proveedor del ERP, ventana ±5d.
      let pagos: any[] = [];
      try {
        pagos = (await trx('analytics.erp_supplier_payments').where('tenant_id', tenantId).where('monto', '>', 0)
          .andWhere('pago_date', '>=', addDays(ini, -5)).andWhere('pago_date', '<', addDays(fin, 5))
          .select('pago_date as date', 'monto as amt', 'proveedor_nombre', 'folio'))
          .map((p: any) => ({ ...p, used: false }));
      } catch { pagos = []; }
      const pagIdx = new Map<number, any[]>();
      for (const p of pagos) { (pagIdx.get(peso(p.amt)) || pagIdx.set(peso(p.amt), []).get(peso(p.amt)))!.push(p); }

      // 3. Traspaso a cuenta propia: el espejo es un DEPÓSITO en otra cuenta nuestra, ±3d.
      const mirrors = await trx('finance.bank_movements as bm')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .where('bm.tenant_id', tenantId).andWhere('ba.kind', 'bank').whereNull('bm.deleted_at')
        .andWhere('bm.amount_in', '>', 0)
        .andWhere('bm.movement_date', '>=', addDays(ini, -3)).andWhere('bm.movement_date', '<', addDays(fin, 3))
        .select('bm.movement_date as date', 'bm.amount_in as amt', 'ba.account_label');
      const mirIdx = new Map<number, any[]>();
      for (const m of mirrors as any[]) {
        const k = peso(m.amt);
        (mirIdx.get(k) || mirIdx.set(k, []).get(k))!.push({ date: m.date, account_label: m.account_label, used: false });
      }

      // ±$1: revisa los buckets k-1,k,k+1 y toma el candidato de fecha más cercana no usado.
      const pick = (idx: Map<number, any[]>, k: number, date: any, win: number, skip?: (o: any) => boolean) => {
        let best: any = null, bd = Infinity;
        for (let d = -1; d <= 1; d++) for (const o of idx.get(k + d) || []) {
          if (o.used || (skip && skip(o))) continue;
          const diff = dd(o.date, date);
          if (diff <= win && diff < bd) { best = o; bd = diff; }
        }
        if (best) best.used = true;
        return best;
      };

      const buckets = { tesoreria: [] as any[], pago_erp: [] as any[], traspaso: [] as any[],
        traspaso_sin_contraparte: [] as any[], factoraje: [] as any[],
        fecha_invalida: [] as any[], sin_respaldo: [] as any[] };
      for (const o of outs as any[]) {
        const k = peso(o.amt);
        // Fecha mal capturada: ninguna ventana puede casar, así que no se acusa al ERP (ver
        // la nota gemela en ingresosControl y MESES_DE_DESVIO).
        if (fechaFueraDePeriodo(o)) { buckets.fecha_invalida.push(o); continue; }
        if (o.group_key === 'factoraje') { buckets.factoraje.push(o); continue; }
        const inner = tesIdx.get(String(o.account_label));
        if (inner && pick(inner, k, o.date, 7)) { buckets.tesoreria.push(o); continue; }
        // El traspaso se resuelve ANTES que el pago a proveedor. El orden importa porque el
        // consumo es greedy y el pago casa sólo por monto+fecha (Kepler no dice de qué banco
        // salió): un traspaso que coincidiera de monto con un pago se etiquetaba como pago Y
        // ADEMÁS quemaba ese pago, dejando sin respaldo al retiro real que sí lo necesitaba.
        // Su espejo es más específico (exige un depósito real en OTRA cuenta nuestra), así que
        // va primero. El espejo nunca puede ser la MISMA cuenta de la que salió.
        if (o.group_key === 'traspaso' || o.raw_type === 'TI' || o.raw_type === 'TE') {
          if (pick(mirIdx, k, o.date, 3, (m) => m.account_label === o.account_label)) { buckets.traspaso.push(o); continue; }
          // CB.47 — simétrico a ingresosControl: salió marcado como traspaso y no entró en
          // ninguna cuenta nuestra. La acción es cargar el estado de cuenta destino, no buscar
          // el pago en el ERP; mandarlo a `sin_respaldo` acusaría al ERP de un hueco ajeno.
          buckets.traspaso_sin_contraparte.push(o); continue;
        }
        const pago = pick(pagIdx, k, o.date, 5);
        if (pago) { buckets.pago_erp.push({ ...o, erp_folio: pago.folio, erp_proveedor: pago.proveedor_nombre }); continue; }
        buckets.sin_respaldo.push(o);
      }

      const sum = (a: any[]) => Math.round(a.reduce((s, r) => s + (Number(r.amt) || 0), 0) * 100) / 100;
      const r2 = (v: number) => Math.round(v * 100) / 100;
      const bankTotal = sum(outs as any[]);
      const sinResp = sum(buckets.sin_respaldo);

      // Por CATEGORÍA nombra el proceso que se saltea el ERP, que es lo accionable;
      // por cuenta dice en qué banco pasó.
      const catMap = new Map<string, { categoria: string; n: number; monto: number }>();
      for (const o of buckets.sin_respaldo) {
        const c = catMap.get(o.categoria) || { categoria: o.categoria, n: 0, monto: 0 };
        c.n++; c.monto += Number(o.amt) || 0; catMap.set(o.categoria, c);
      }
      const por_categoria = Array.from(catMap.values())
        .map((c) => ({ ...c, monto: r2(c.monto) })).sort((a, b) => b.monto - a.monto);

      const acctMap = new Map<string, any>();
      for (const o of buckets.sin_respaldo) {
        const lbl = String(o.account_label || o.bank || '—');
        const r = acctMap.get(lbl) || { account_label: o.account_label || null, bank: o.bank || null, n: 0, monto: 0 };
        r.n++; r.monto += Number(o.amt) || 0; acctMap.set(lbl, r);
      }
      const por_cuenta = Array.from(acctMap.values())
        .map((r) => ({ ...r, monto: r2(r.monto) })).sort((a, b) => b.monto - a.monto);

      return {
        period, bank_total: bankTotal, bank_n: (outs as any[]).length,
        via_tesoreria: { n: buckets.tesoreria.length, monto: sum(buckets.tesoreria) },
        via_pago_erp: { n: buckets.pago_erp.length, monto: sum(buckets.pago_erp) },
        via_traspaso: { n: buckets.traspaso.length, monto: sum(buckets.traspaso) },
        via_factoraje: { n: buckets.factoraje.length, monto: sum(buckets.factoraje) },
        // CB.47 — salió como traspaso y no entró en ninguna cuenta nuestra: falta el estado de
        // cuenta destino. Declarado, fuera de `respaldado` y de `sin_respaldo`.
        traspaso_sin_contraparte: {
          n: buckets.traspaso_sin_contraparte.length, monto: sum(buckets.traspaso_sin_contraparte),
          items: buckets.traspaso_sin_contraparte.slice(0, 50).map((o) => ({
            id: o.id, fecha: o.date, bank: o.bank, account_label: o.account_label,
            monto: Number(o.amt), concept: o.concept, raw_type: o.raw_type,
          })),
        },
        // Se DECLARA aparte, fuera de `respaldado` y de `sin_respaldo` (ADR-056): no es que el
        // ERP no lo registre, es que no se pudo buscar con esa fecha.
        fecha_invalida: {
          n: buckets.fecha_invalida.length, monto: sum(buckets.fecha_invalida),
          items: buckets.fecha_invalida.slice(0, 50).map((o) => ({
            id: o.id, fecha: o.date, bank: o.bank, account_label: o.account_label,
            monto: Number(o.amt), concept: o.concept, categoria: o.categoria,
            desvio_meses: Number(o.fecha_desvio_meses) || 0,
          })),
        },
        sin_respaldo: { n: buckets.sin_respaldo.length, monto: sinResp },
        respaldado: r2(bankTotal - sinResp - sum(buckets.fecha_invalida) - sum(buckets.traspaso_sin_contraparte)),
        cuadra: sinResp <= TOL,
        por_categoria, por_cuenta,
        // La bandeja: lo que salió del banco y el ERP no registró, de mayor a menor.
        items: buckets.sin_respaldo.slice(0, 300).map((o) => ({
          id: o.id, fecha: o.date, bank: o.bank, account_label: o.account_label,
          monto: Number(o.amt), concept: o.concept, categoria: o.categoria, group_key: o.group_key,
        })),
        items_truncados: Math.max(0, buckets.sin_respaldo.length - 300),
        tol: TOL,
      };
    });
  }

  /**
   * CB.24 — Cuadre 3 vías: Workbook (estado de cuenta) ↔ Kepler 102 ↔ ContPAQi (libros).
   *
   * Nivel 1 (control-total): 2 filas Ingresos/Egresos × 3 fuentes + deltas por par +
   * semáforo. AQUÍ es donde "cuadran las 3". Nivel 2 (por cuenta): Workbook vs ContPAQi
   * (ambas por cuenta). El 102 de Kepler NO se desglosa por banco (es un bulto en el
   * feed), así que Kepler solo aparece en el control-total. Reusa contpaqiCompare
   * (Workbook + ContPAQi, mismo universo kind='bank') + el total del 102 de bank_postings.
   */
  /**
   * [CB.82] La ventana del cuadre, por cuenta (ver `VentanaCuadre`). La comparten el cuadre y su
   * detalle por cuenta, para que los dos cuenten los mismos días.
   */
  /** `soloCuenta`: el detalle de una cuenta lee el banco sólo de esa cuenta (sus cortes y su fuente salen iguales). */
  private async ventanaYBanco(period: string, soloCuenta?: string): Promise<{ ventana: VentanaCuadre; banco: BancoDelCuadre }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const [yy, mm] = period.split('-').map(Number);
    const lastDay = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const desde = `${period}-01`;
    const finMes = `${period}-${String(lastDay).padStart(2, '0')}`;
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date());
    const esperado = hoy < finMes ? hoy : finMes;
    const vacia: VentanaCuadre = { desde, esperado, mes_cerrado: hoy > finMes, cortes: {}, hasta: null, corte_min: null, dias_atras: null, dia_parcial: false };
    // Un periodo futuro no tiene nada que comparar todavía: no se recorta.
    if (esperado < desde) return { ventana: vacia, banco: { descarga: new Map(), libro_motivo: new Map() } };
    // [CB.85] Las cuentas cuya descarga cuadra (CB.73) llegan hasta donde llega su descarga, no su lote del libro.
    const banco = await this.tk.run((trx) => leerBancoDelCuadre(trx, period, hoy, soloCuenta));
    // El último día de cada LOTE de carga (mismo archivo); sin archivo, cada estado es su propio lote.
    const filas = await this.tk.run(async (trx) => (await trx.raw(`
      WITH s AS (
        SELECT a.account_label, COALESCE(st.source_file, st.id::text) AS lote,
               (st.imported_at AT TIME ZONE 'America/Mexico_City')::date AS cargado,
               (SELECT MAX(bm.movement_date) FROM finance.bank_movements bm
                 WHERE bm.statement_id = st.id AND bm.deleted_at IS NULL AND bm.movement_date <= ?::date) AS ult
        FROM finance.bank_statements st JOIN finance.bank_accounts a ON a.id = st.bank_account_id
        WHERE st.period = ? AND st.tenant_id = ? AND a.kind = 'bank' AND a.account_label IS NOT NULL)
      SELECT account_label, (MAX(ult) OVER (PARTITION BY lote))::text AS ultimo,
             (MAX(cargado) OVER (PARTITION BY lote))::text AS cargado FROM s`, [esperado, period, tenantId])).rows) as { account_label: string; ultimo: string | null; cargado: string | null }[];
    const ultimoDe = new Map<string, string>();
    for (const r of filas) {
      if (banco.descarga.has(r.account_label)) continue;
      if (r.ultimo && (!ultimoDe.has(r.account_label) || r.ultimo > ultimoDe.get(r.account_label)!)) ultimoDe.set(r.account_label, r.ultimo);
    }
    for (const [label, b] of banco.descarga) ultimoDe.set(label, b.hasta);
    const dias = (ymd: string) => Math.round((Date.parse(esperado) - Date.parse(ymd)) / 86_400_000);
    const cortes: Record<string, string> = {};
    for (const [label, ult] of ultimoDe) if (dias(ult) >= ATRASO_DIAS) cortes[label] = ult;
    const unicos = Array.from(new Set(Object.values(cortes))).sort();
    const corteMin = unicos[0] ?? null;
    const diaParcial = filas.some((r) => !banco.descarga.has(r.account_label) && !!r.ultimo && cortes[r.account_label] === r.ultimo && r.cargado === r.ultimo)
      || Array.from(banco.descarga.values()).some((b) => b.dia_parcial);
    const ventana: VentanaCuadre = {
      ...vacia, cortes, hasta: unicos.length === 1 ? unicos[0] : null, corte_min: corteMin, dias_atras: corteMin ? dias(corteMin) : null, dia_parcial: diaParcial,
      banco: {
        descarga: Object.fromEntries(Array.from(banco.descarga.values()).map((b) => [b.account_label, { desde: b.descarga_desde, hasta: b.hasta }])),
        libro_motivo: Object.fromEntries(banco.libro_motivo),
      },
    };
    return { ventana, banco };
  }

  /**
   * [CB.85] Los renglones del libro del mes de cada cuenta, con la forma y el ORDEN (fecha, id) de los de la descarga:
   * el pareo con ContPAQi recorre el banco en ese orden, en los totales y en el detalle.
   */
  private async bancoDelLibro(trx: Knex.Transaction, period: string, cuentaIds: readonly string[]): Promise<Map<string, RenglonDelBanco[]>> {
    const out = new Map<string, RenglonDelBanco[]>();
    if (!cuentaIds.length) return out;
    const filas = await trx('finance.bank_movements as bm').join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
      .where('st.period', period).whereIn('bm.bank_account_id', cuentaIds as string[]).whereNull('bm.deleted_at')
      .whereRaw('(bm.amount_in > 0 OR bm.amount_out > 0)')
      .select('bm.id', 'bm.bank_account_id', trx.raw("to_char(bm.movement_date, 'YYYY-MM-DD') as fecha"), 'bm.amount_in', 'bm.amount_out', 'bm.concept as concepto')
      .orderBy([{ column: 'bm.movement_date' }, { column: 'bm.id' }]) as { id: string; bank_account_id: string; fecha: string; amount_in: string | null; amount_out: string | null; concepto: string | null }[];
    for (const f of filas) {
      const sale = n(f.amount_out) > 0;
      const r: RenglonDelBanco = { id: f.id, origen: 'libro', fecha: f.fecha, dir: sale ? 'out' : 'in', importe: sale ? n(f.amount_out) : n(f.amount_in), concepto: f.concepto };
      (out.get(f.bank_account_id) || out.set(f.bank_account_id, []).get(f.bank_account_id)!).push(r);
    }
    return out;
  }

  /** [CB.85] ¿El banco de la cuenta cubre el mes? Si no, ContPAQi entra por pareja (VERDAD_ABSOLUTA §38.5). */
  private cubreElMes(ventana: VentanaCuadre, accountLabel: string): boolean {
    return bancoCubreElMes(ventana.mes_cerrado, !!ventana.cortes[accountLabel]);
  }

  async threeWay(period?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const TOL = 1000; // ±$1,000 se considera cuadrado (misma tolerancia que el resto del módulo)

    // [CB.82] Las tres fuentes se comparan sobre los MISMOS días: si el banco de una cuenta va
    // atrasado, hasta su último día. Lo que Kepler y ContPAQi traen después va aparte (`ventana.fuera`).
    // [CB.85] Y el «Banco» de cada cuenta sale de la descarga donde su cuadre por saldos va de punta a punta.
    const { ventana, banco } = await this.ventanaYBanco(period);
    const cortes = ventana.cortes;
    const cpq = await this.compararContpaqi(period, { ventana, banco }); // Banco + ContPAQi + filas por cuenta

    const [yy, mm] = period.split('-').map(Number);
    const ini = `${period}-01`;
    const fin = mm >= 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;

    // CB.26/28 — Kepler POR CUENTA desde el feed de tesorería (kdm1⋈kdb1). El 102
    // contable estaba lumped; la tesorería sí desglosa por banco (c45). deposito=signo>0
    // (entrada/traspaso-destino), retiro=signo<0 (salida/traspaso-origen). account_label
    // = crosswalk a finance.bank_accounts (excluye puente/caja-chica sin cuenta nuestra).
    const kepDias = await this.tk.run(async (trx) =>
      trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).whereNotNull('account_label')
        // Excluir cuentas de CAJA (kind='cash', p.ej. CG): el cuadre es contra un estado de
        // cuenta BANCARIO y el universo Workbook/ContPAQi es kind='bank'. Mezclar caja
        // inflaba/enmascaraba el total Kepler (ene-2026: CG metía $6.18M dep / $10.24M ret
        // de caja como si fueran banco). Debe ser banco-vs-banco.
        .whereNotIn('account_label', trx('finance.bank_accounts')
          .where({ tenant_id: tenantId, kind: 'cash' }).whereNotNull('account_label').select('account_label'))
        .andWhere('fecha_efectiva', '>=', ini).andWhere('fecha_efectiva', '<', fin)
        // [CB.82] Por día, para cortar cada cuenta en el último día de su banco.
        .groupBy('account_label', 'fecha_efectiva')
        .select('account_label', trx.raw('fecha_efectiva::text AS dia'),
          trx.raw(`COALESCE(SUM(importe) FILTER (WHERE signo > 0),0) AS dep`),
          trx.raw(`COALESCE(SUM(importe) FILTER (WHERE signo < 0),0) AS ret`),
          trx.raw(`COUNT(*)::int AS movs`))) as { account_label: string; dia: string; dep: string; ret: string; movs: number }[];
    const kepAcum = new Map<string, { account_label: string; dep: number; ret: number; movs: number }>();
    const kepFuera = { in: 0, out: 0, movs: 0 };
    for (const d of kepDias) {
      const corte = cortes[d.account_label];
      if (corte && d.dia > corte) { kepFuera.in += n(d.dep); kepFuera.out += n(d.ret); kepFuera.movs += Number(d.movs) || 0; continue; }
      const a = kepAcum.get(d.account_label) ?? { account_label: d.account_label, dep: 0, ret: 0, movs: 0 };
      a.dep += n(d.dep); a.ret += n(d.ret); a.movs += Number(d.movs) || 0;
      kepAcum.set(d.account_label, a);
    }
    const kepRows = Array.from(kepAcum.values());
    // [CB.82] Lo que quedó fuera de la comparación, por fuente: se publica para que el recorte no
    // esconda dinero. Mismo universo que lo comparado (Kepler sin caja; ContPAQi de cuentas enlazadas).
    // [CB.85] ContPAQi: lo que no tiene pareja en el banco cargado (mes en curso o banco atrasado).
    const fuera: { kepler: FueraDeVentana; contpaqi: FueraDeVentana } | null = Object.keys(cortes).length || cpq.contpaqi_sin_pareja.movs
      ? { kepler: { in: r2(kepFuera.in), out: r2(kepFuera.out), movs: kepFuera.movs }, contpaqi: cpq.contpaqi_sin_pareja }
      : null;
    const kmap = new Map<string, { in: number; out: number; movs: number }>(
      kepRows.map((r) => [r.account_label, { in: r2(r.dep), out: r2(r.ret), movs: r.movs }]));
    const kepHasData = kepRows.length > 0;

    // Total Kepler: suma del feed de tesorería si hay datos; si no, fallback al 102 de bank_postings.
    let kep: { in: number; out: number; movs: number };
    if (kepHasData) {
      const agg = Array.from(kmap.values()).reduce((s, v) => ({ in: s.in + v.in, out: s.out + v.out, movs: s.movs + v.movs }), { in: 0, out: 0, movs: 0 });
      kep = { in: r2(agg.in), out: r2(agg.out), movs: agg.movs };
    } else {
      kep = await this.tk.run(async (trx) => {
        const row: any = await trx('analytics.bank_postings')
          .where({ tenant_id: tenantId, anio_mes: period })
          .select(trx.raw(`COALESCE(SUM(importe) FILTER (WHERE cargo_abono='C'),0) AS ingresos`))
          .select(trx.raw(`COALESCE(SUM(importe) FILTER (WHERE cargo_abono='A'),0) AS egresos`))
          .count('* as movs').first();
        return { in: r2(n(row?.ingresos)), out: r2(n(row?.egresos)), movs: Number(row?.movs) || 0 };
      });
    }

    const mkRow = (label: string, w: number, k: number, c: number) => ({
      label, workbook: r2(w), kepler: r2(k), contpaqi: r2(c),
      delta_wk: r2(w - k), delta_wc: r2(w - c), delta_kc: r2(k - c),
      // Cuadre REAL = banco (Workbook) ↔ fiscal (ContPAQi). Kepler es INFORMATIVO: la tesorería
      // (kdm1) es parcial —no incluye las ventas de tienda posteadas directo al 102— así que su
      // desviación es esperada y NO debe arrastrar el semáforo a rojo (verificado ene-2026: banco
      // = fiscal al peso, Kepler −$10.8M por ese hueco estructural).
      cuadra: Math.abs(w - c) < TOL,
    });
    const total = {
      ingresos: mkRow('Ingresos', cpq.totals.excel_in, kep.in, cpq.totals.contpaqi_in),
      egresos: mkRow('Egresos', cpq.totals.excel_out, kep.out, cpq.totals.contpaqi_out),
    };

    // El cuadre REAL es banco (Workbook) ↔ fiscal (ContPAQi): las dos fuentes completas y por
    // cuenta. Kepler (tesorería) es INFORMATIVO (parcial: no incluye ventas de tienda posteadas
    // directo al 102) → no entra al semáforo ni al orden. Y se distingue "sin cargar" (el fiscal
    // tiene la cuenta pero falta capturar el estado de cuenta del banco) de "descuadre" (ambos
    // cargados y no coinciden) — para no pintar rojo lo que es un dato pendiente de capturar.
    const por_cuenta = cpq.rows.map((r: any) => {
      const k = kmap.get(r.account_label);
      const kin = k ? k.in : 0, kout = k ? k.out : 0;
      const dwk_in = r2(r.excel_in - kin), dwk_out = r2(r.excel_out - kout);
      const pick = (a: number, b: number) => (Math.abs(a) >= Math.abs(b) ? a : b);
      const wbLoaded = n(r.excel_in) !== 0 || n(r.excel_out) !== 0;
      const cpLoaded = !!r.linked && (n(r.contpaqi_in) !== 0 || n(r.contpaqi_out) !== 0);
      const wc = pick(r.delta_in, r.delta_out);                    // Workbook − ContPAQi = el cuadre real
      const cuadra = wbLoaded && cpLoaded && Math.abs(r.delta_in) < TOL && Math.abs(r.delta_out) < TOL;
      const estado: 'cuadra' | 'descuadre' | 'sin_cargar' | 'sin_comparar' =
        wbLoaded && cpLoaded ? (cuadra ? 'cuadra' : 'descuadre')
          : (cpLoaded && !wbLoaded ? 'sin_cargar' : 'sin_comparar');
      return {
        bank: r.bank, account_label: r.account_label, alias: r.alias, linked: r.linked,
        wb_in: r.excel_in, wb_out: r.excel_out, cp_in: r.contpaqi_in, cp_out: r.contpaqi_out,
        kep_in: kin, kep_out: kout, kep_has: !!k,
        delta_in: r.delta_in, delta_out: r.delta_out,               // Workbook − ContPAQi (el cuadre)
        delta_wk_in: dwk_in, delta_wk_out: dwk_out,                 // Workbook − Kepler (informativo)
        comparable: wbLoaded && cpLoaded,
        estado,
        /** Diferencia = el cuadre REAL banco↔fiscal. Kepler ya no arrastra ni el orden ni la cifra;
         *  sin_cargar/sin_comparar van a 0 (no son descuadre → no deben encabezar la tabla). */
        worst_delta: estado === 'descuadre' ? wc : 0,
        worst_abs: estado === 'descuadre' ? Math.abs(wc) : 0,
        worst_src: 'C' as const,
        cuadra,
        // [CB.85] De dónde sale el «Banco» de esta fila, hasta qué día llega, y por qué sigue con el libro si tiene descarga.
        banco_fuente: banco.descarga.has(r.account_label) ? 'descarga' as const : 'libro' as const,
        banco_desde: banco.descarga.get(r.account_label)?.descarga_desde ?? null,
        banco_hasta: banco.descarga.get(r.account_label)?.hasta ?? cortes[r.account_label] ?? null,
        banco_motivo: banco.libro_motivo.get(r.account_label) ?? null,
        // [CB.85] Pólizas de esta cuenta sin pareja en el banco cargado (no entran a cp_in/cp_out).
        cp_sin_pareja_in: r.contpaqi_sin_pareja_in, cp_sin_pareja_out: r.contpaqi_sin_pareja_out,
      };
    }).sort((a: any, b: any) => b.worst_abs - a.worst_abs);

    // CB.32 — Cobertura/frescura por fuente: distingue "captura pendiente" de "descuadre real".
    // Cada fuente captura a su ritmo (banco al día > Kepler operativo > ContPAQi fiscal). En el
    // mes en curso una fuente rezagada NO es descuadre; el semáforo no debe leerse como error.
    //
    // MIDE DÍAS, NO CONTEOS. El pct era movs/max(movs de las 3): la fuente con más registros
    // marcaba 100% aunque le faltara medio mes, y `stale` disparaba comparando conteos entre
    // fuentes cuya granularidad difiere POR DISEÑO (el banco registra en bulto lo que Kepler
    // parte por venta), así que la etiqueta "captura pendiente" salía por estructura del dato
    // y no por atraso. Ahora: hasta qué día del periodo llegó cada fuente, contra el día
    // esperado (fin de mes, o HOY si es el mes en curso).
    const curYmd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date());
    const curYm = curYmd.slice(0, 7);
    // [CP.8.89] Una fecha posterior a HOY no prueba captura: una póliza fechada a fin de mes (el 31
    // de octubre, consultado el 29) dejaba a ContPAQi «al día» sin serlo. El último día se busca
    // sólo entre las fechas que ya pasaron.
    const cov = await this.tk.run(async (trx) => {
      const wb: any = await trx('finance.bank_movements as bm').join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).whereNull('bm.deleted_at')
        .select(trx.raw('COUNT(*)::int AS movs'), trx.raw('MAX(bm.movement_date) FILTER (WHERE bm.movement_date < ?::date + 1) AS last', [curYmd])).first();
      const kp: any = await trx('analytics.kepler_bank_movements').where('tenant_id', tenantId).whereNotNull('account_label')
        .andWhere('fecha_efectiva', '>=', ini).andWhere('fecha_efectiva', '<', fin)
        // fecha_valor, no fecha_captura: la cobertura mide hasta qué DÍA DEL PERIODO llegó la
        // fuente, y la fecha de captura puede caer fuera del mes (se captura después).
        // CB.49 — éste SÍ se queda con `fecha_valor`: mide hasta qué día del periodo alcanzó a
        // REGISTRARSE la póliza (cobertura del feed), no cuándo se movió el dinero.
        .select(trx.raw('COUNT(*)::int AS movs'), trx.raw('MAX(fecha_valor) FILTER (WHERE fecha_valor < ?::date + 1) AS last', [curYmd])).first();
      const cq: any = await trx('analytics.contpaqi_bank_movements').where({ tenant_id: tenantId, anio_mes: period })
        .select(trx.raw('COUNT(*)::int AS movs'), trx.raw('MAX(fecha) FILTER (WHERE fecha < ?::date + 1) AS last', [curYmd])).first();
      // [CB.86] Del mismo pareo que el cuadre (compararContpaqi), no de una consulta aparte.
      const cs: { banco_c?: string | number; casado_c?: string | number; sin_poliza_movs?: number } = cpq.casado;
      return { wb, kp, cq, cs };
    });
    // [CB.85] El banco llega hasta donde llega la descarga de las cuentas que la usan, no sólo el libro.
    const ultDescarga = Array.from(banco.descarga.values()).map((b) => b.hasta).sort().pop() ?? null;
    if (ultDescarga && cov.wb && (!cov.wb.last || ultDescarga > ymdLocal(cov.wb.last))) { cov.wb.last = ultDescarga; cov.wb.movs = Math.max(n(cov.wb.movs), 1); }
    const cw = n(cov.wb?.movs), ck = n(cov.kp?.movs), cc = n(cov.cq?.movs);
    /** Día del periodo hasta el que se espera tener captura. */
    const lastDay = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const targetDay = period === curYm ? Math.min(Number(curYmd.slice(8, 10)) || lastDay, lastDay) : lastDay;
    /** Días de atraso a partir de los cuales la captura de una fuente se marca pendiente. */
    const STALE_LAG = ATRASO_DIAS;
    // node-postgres devuelve las columnas `date` como Date de JS: se leen por componentes
    // locales, nunca con toISOString() (voltea el día en TZ MX).
    const ymdOf = (v: any): string => {
      if (v instanceof Date && !isNaN(v.getTime())) {
        const p2 = (x: number) => String(x).padStart(2, '0');
        return `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`;
      }
      return String(v ?? '').slice(0, 10);
    };
    const dayOf = (v: any): number => {
      const s = ymdOf(v);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return 0;
      const ym = s.slice(0, 7);
      if (ym < period) return 0;        // anterior al periodo: no cubre nada de él
      if (ym > period) return lastDay;  // posterior: el periodo está cubierto entero
      return Number(s.slice(8, 10)) || 0;
    };
    const src = (movs: number, last: any) => {
      const day = movs > 0 ? dayOf(last) : 0;
      return {
        movs,
        last: movs > 0 ? (ymdOf(last) || null) : null,
        /** Hasta qué día del periodo llegó esta fuente, y hasta cuál se espera. */
        days_covered: day, days_target: targetDay,
        pct: Math.max(0, Math.min(100, Math.round((day / targetDay) * 100))),
        stale: movs > 0 && targetDay - day >= STALE_LAG,
      };
    };
    // [CP.8.89] ContPAQi no se mide en días: sus pólizas agrupan (cobranza y traspasos por mes,
    // comisiones por banco), así que la fecha más alta no dice cuánto falta. Se mide qué parte del
    // DINERO del banco ya tiene su póliza ([CB.86] el mismo pareo que el cuadre).
    const bancoC = n(cov.cs?.banco_c), casadoC = n(cov.cs?.casado_c);
    const casadoPct = bancoC > 0 ? Math.round((casadoC / bancoC) * 1000) / 10 : null;
    const cpqDias = { ...src(cc, cov.cq?.last), sin_datos: cc === 0 };
    const contpaqi = casadoPct == null
      ? { ...cpqDias, casado_pct: null, sin_poliza: null }
      : {
        ...cpqDias,
        casado_pct: casadoPct,
        sin_poliza: { movs: n(cov.cs?.sin_poliza_movs), monto: r2((bancoC - casadoC) / 100) },
        /** Con dinero del banco que casar, la barra y el atraso salen del % casado, no del día. */
        pct: Math.max(0, Math.min(100, Math.round(casadoPct))),
        stale: cc > 0 && casadoPct < CASADO_MIN_PCT,
      };
    const coverage = {
      is_current_month: period === curYm,
      // [CB.85] `last` es lo más lejos que llega el banco; si alguna cuenta quedó cortada por atraso, el banco va atrasado.
      workbook: (() => { const w = src(cw, cov.wb?.last); return { ...w, stale: w.stale || Object.keys(cortes).length > 0 }; })(),
      kepler: { ...src(ck, cov.kp?.last), sin_datos: ck === 0 },
      contpaqi,
    };
    // [CB.82] El banco también cuenta: antes sólo Kepler y ContPAQi podían «ir atrasadas», así que un
    // estado de cuenta sin cargar se leía como descuadre y la nota afirmaba que el banco iba al día.
    const anyStale = coverage.workbook.stale || coverage.kepler.stale || coverage.contpaqi.stale
      || coverage.kepler.sin_datos || coverage.contpaqi.sin_datos;
    const pesos = (v: number) => Number(v || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
    const notaContpaqi = contpaqi.stale && contpaqi.sin_poliza
      ? `ContPAQi tiene póliza para el ${casadoPct} % del dinero del banco de ${period}: faltan ${pesos(contpaqi.sin_poliza.monto)} `
        + `en ${contpaqi.sin_poliza.movs.toLocaleString('es-MX')} movimientos. Esa parte de la diferencia es captura pendiente, `
        + 'no descuadre; lo que siga sin casar cuando el mes esté capturado sí lo es.'
      : null;

    return {
      period, tolerance: TOL,
      cuadra: total.ingresos.cuadra && total.egresos.cuadra,
      total, por_cuenta, coverage,
      // [CB.82] Qué días se compararon y qué quedó fuera por ser posterior al último día del banco.
      ventana: { ...ventana, fuera },
      kepler_movs: kep.movs, kepler_linked: cpq.linked, kepler_por_cuenta: kepHasData,
      nota: notaContpaqi ?? (anyStale
        ? 'Cobertura despareja este periodo: alguna fuente va rezagada en captura (ver barra de cobertura). Las diferencias grandes contra esa fuente son CAPTURA PENDIENTE, no descuadre real — se cierran cuando esa fuente se pone al día.' + (coverage.workbook.stale ? '' : ' El banco va al día.')
        : (kepHasData
          ? 'Kepler se toma de su tesorería, cuenta por cuenta. Diferencias esperadas contra Kepler: lo que registra es lo capturado (el banco manda), los cheques que todavía no se cobran y los días de desfase.'
          : 'El feed de tesorería Kepler aún no tiene movimientos para este periodo; Kepler va solo en el control-total (102 contable).')),
    };
  }

  /**
   * CB.30 — Cheques en tránsito. Kepler registra el cheque como SALIDA inmediata (no tiene
   * fecha de cobro/clearing), pero el banco solo lo muestra cuando se cobra. Un cheque emitido
   * en el mes M y cobrado en M+1 explica parte del "Kepler registra más salida que el banco".
   * Este método toma los cheques Kepler del periodo (X-D-25 / metodo 'Che') y busca si YA
   * cobraron en el banco (mismo banco, monto ±$1, fecha ≥ emisión, este periodo o posteriores):
   *   • cobrado    → hay retiro del banco que lo liquidó (con lag de días).
   *   • en tránsito → aún sin cobrar → es el gap de timing (no descuadre).
   */
  async chequesEnTransito(period?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    const cents = (x: any) => Math.round((Number(x) || 0) * 100);
    const [yy, mm] = period.split('-').map(Number);
    const ini = `${period}-01`;
    const fin = mm >= 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
    return this.tk.run(async (trx) => {
      const cheques = await trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).whereNotNull('account_label')
        .andWhere('fecha_efectiva', '>=', ini).andWhere('fecha_efectiva', '<', fin).where('signo', '<', 0)
        .andWhere((q: any) => q.whereILike('doc_tipo', 'X-D-25%').orWhere('metodo', 'Che'))
        .select('doc_tipo', 'folio', 'account_label', 'banco_nombre', 'importe', trx.raw('fecha_efectiva AS fecha_valor'), 'beneficiario')
        .orderBy('importe', 'desc');
      if (!cheques.length) return { period, total: { cheques_n: 0, en_transito_n: 0, en_transito_monto: 0, cobrado_n: 0, cobrado_monto: 0 }, cheques: [] };

      // Retiros del banco de las mismas cuentas, del periodo EN ADELANTE (el cheque puede cobrar después).
      const labels = Array.from(new Set(cheques.map((c: any) => c.account_label)));
      const bankOut = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .where('bm.amount_out', '>', 0).whereNull('bm.deleted_at')
        .whereIn('ba.account_label', labels as any).andWhere('bm.movement_date', '>=', ini)
        .select('bm.movement_date', 'bm.amount_out', 'ba.account_label');
      // Índice por cuenta (no por monto exacto): el cobro puede diferir del cheque por
      // centavos de captura (CB.36) → ±$1. Nearest cobro ≥ emisión, greedy con `used`.
      const bankByAcct = new Map<string, Array<{ c: number; date: Date; used: boolean }>>();
      for (const b of bankOut as any[]) {
        const arr = bankByAcct.get(b.account_label) || bankByAcct.set(b.account_label, []).get(b.account_label)!;
        arr.push({ c: cents(b.amount_out), date: new Date(b.movement_date), used: false });
      }

      const rows = (cheques as any[]).map((c) => {
        const chC = cents(c.importe);
        const chDate = new Date(c.fecha_valor);
        const arr = bankByAcct.get(c.account_label) || [];
        let best: { c: number; date: Date; used: boolean } | null = null;
        for (const b of arr) {
          if (b.used || b.date.getTime() < chDate.getTime() || Math.abs(b.c - chC) > 100) continue;
          if (!best || b.date < best.date) best = b;
        }
        if (best) best.used = true;
        const cashed: Date | null = best ? best.date : null;
        return {
          doc_tipo: c.doc_tipo, folio: c.folio, account_label: c.account_label, banco_nombre: c.banco_nombre,
          importe: n(c.importe), fecha: c.fecha_valor, beneficiario: c.beneficiario,
          cobrado: !!cashed, fecha_cobro: cashed ? cashed.toISOString().slice(0, 10) : null,
          lag_dias: cashed ? Math.round((cashed.getTime() - chDate.getTime()) / 86400000) : null,
        };
      });
      const transito = rows.filter((r) => !r.cobrado), cobr = rows.filter((r) => r.cobrado);
      const sum = (a: any[]) => Math.round(a.reduce((s, r) => s + r.importe, 0) * 100) / 100;
      return {
        period,
        total: { cheques_n: rows.length, en_transito_n: transito.length, en_transito_monto: sum(transito), cobrado_n: cobr.length, cobrado_monto: sum(cobr) },
        cheques: rows,
      };
    });
  }

  /**
   * CB.33 — Drill 3 vías a nivel MOVIMIENTO por cuenta. Para una cuenta + periodo enfrenta las
   * tres fuentes movimiento a movimiento (por dirección + monto exacto): el estado de cuenta
   * (Excel), la tesorería Kepler (kdm1) y las pólizas ContPAQi. Cada movimiento del banco marca
   * si Kepler y/o ContPAQi lo tienen; y se listan los huérfanos de Kepler y de ContPAQi (lo que
   * una fuente registró y el banco no movió). Es el "¿dónde está la diferencia?" de las 3 vías.
   */
  async threeWayDetail(period?: string, accountLabel?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    if (!accountLabel) throw new BadRequestException('account_label requerido');
    const cents = (x: any) => Math.round((Number(x) || 0) * 100);
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const [yy, mm] = period.split('-').map(Number);
    const ini = `${period}-01`;
    const fin = mm >= 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
    // [CB.82] La misma ventana que el cuadre: lo que Kepler o ContPAQi registran después del último
    // día del banco de ESTA cuenta no es «sin banco», es un día que el banco todavía no cargó.
    const { ventana, banco } = await this.ventanaYBanco(period, accountLabel);
    const despuesDelBanco = (fecha: unknown): boolean => despuesDelCorte(ventana.cortes, accountLabel, fecha);
    // [CB.85] El «Banco» de la cuenta: la descarga si su cuadre por saldos va de punta a punta (el mismo de la fila).
    const desc = banco.descarga.get(accountLabel);
    const cubre = this.cubreElMes(ventana, accountLabel);
    return this.tk.run(async (trx) => {
      const acct = await trx('finance.bank_accounts').where('account_label', accountLabel)
        .first('id', 'bank', 'account_label', 'contpaqi_cuenta', 'contpaqi_cuenta_nombre');
      if (!acct) throw new BadRequestException(`cuenta ${accountLabel} no encontrada`);

      const libroRows = (await trx('finance.bank_movements as bm').join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
        .where('st.period', period).andWhere('bm.bank_account_id', acct.id).whereNull('bm.deleted_at')
        .whereRaw('(bm.amount_in > 0 OR bm.amount_out > 0)')
        .select('bm.id', 'bm.movement_date', 'bm.amount_in', 'bm.amount_out', 'bm.concept', 'bm.raw_code', 'bm.raw_type', 'mc.group_key')
        .orderBy('bm.movement_date')).map((b: any) => ({
          id: b.id as string, fecha: b.movement_date as unknown, concepto: b.concept as string | null, codigo: b.raw_code as string | null,
          raw_type: b.raw_type as string | null, group_key: b.group_key as string | null,
          dir: (n(b.amount_out) > 0 ? 'out' : 'in') as 'in' | 'out', importe: n(b.amount_out) > 0 ? n(b.amount_out) : n(b.amount_in),
          origen: 'libro' as 'libro' | 'descarga',
        }));
      // [CB.85] Con descarga: el libro que la descarga confirma (conserva id, categoría y conciliación) más lo que sólo
      // trae la descarga, con la categoría de su clasificador. Mismos renglones que suman la fila de la cuenta.
      let excel = libroRows;
      if (desc) {
        const deLibro = new Set(desc.renglones.filter((x) => x.origen === 'libro').map((x) => x.id));
        const soloDesc = desc.renglones.filter((x) => x.origen === 'descarga');
        const codigos = Array.from(new Set(soloDesc.map((x) => x.categoria).filter((c): c is string => !!c)));
        const grupoDe = new Map<string, string | null>(codigos.length
          ? (await trx('finance.movement_categories').whereIn('code', codigos).select('code', 'group_key')).map((c: { code: string; group_key: string | null }) => [c.code, c.group_key])
          : []);
        const [y0, m0] = [yy, mm];
        excel = [
          ...libroRows.filter((l) => deLibro.has(l.id)),
          ...soloDesc.map((x) => ({
            id: x.id,
            // Como la entrega node-postgres para una columna `date`: medianoche LOCAL (la pantalla la formatea igual).
            fecha: new Date(Number(x.fecha.slice(0, 4)) || y0, (Number(x.fecha.slice(5, 7)) || m0) - 1, Number(x.fecha.slice(8, 10))) as unknown,
            concepto: x.concepto, codigo: null, raw_type: null, group_key: x.categoria ? grupoDe.get(x.categoria) ?? null : null,
            dir: x.dir, importe: x.importe, origen: 'descarga' as const,
          })),
        ];
      }
      // Orden (fecha, id): el mismo con que los totales recorren el banco al parear ContPAQi.
      excel.sort((a, b) => ymdLocal(a.fecha).localeCompare(ymdLocal(b.fecha)) || String(a.id).localeCompare(String(b.id)));

      const kepler = (await trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).where('account_label', accountLabel)
        .andWhere('fecha_efectiva', '>=', ini).andWhere('fecha_efectiva', '<', fin).whereRaw('signo <> 0')
        // CB.49 — `fecha_efectiva` también en el SELECT: es la fecha con la que este pool parea
        // contra el estado de cuenta y la que se muestra en el drill. `fecha_poliza` viaja al
        // lado para poder explicar por qué un cobro de agosto aparece en julio.
        .select('sucursal', 'clave_banco', 'doc_tipo', 'folio', 'importe', 'signo',
          'fecha_efectiva', 'fecha_valor as fecha_poliza', 'beneficiario', 'metodo'))
        .map((p: any) => ({ doc_tipo: p.doc_tipo, folio: p.folio, fecha: p.fecha_efectiva,
          fecha_poliza: p.fecha_poliza, concepto: p.beneficiario, metodo: p.metodo,
          key: `${p.sucursal}|${p.doc_tipo}|${p.folio}|${p.clave_banco}`,
          dir: Number(p.signo) > 0 ? 'in' : 'out', importe: n(p.importe), used: false }));

      const contpaqi = acct.contpaqi_cuenta ? (await trx('analytics.contpaqi_bank_movements')
        .where({ tenant_id: tenantId, anio_mes: period, cuenta: acct.contpaqi_cuenta }).whereIn('flujo', ['deposito', 'retiro'])
        .select('id_movimiento', 'fecha', 'flujo', 'importe', 'poliza_tipo', 'poliza_folio', 'concepto')
        .orderBy([{ column: 'fecha' }, { column: 'id_movimiento' }]))
        .map((c: any) => ({ id: c.id_movimiento, key: String(c.id_movimiento), fecha: c.fecha, poliza: `${c.poliza_tipo || ''} ${c.poliza_folio || ''}`.trim(), concepto: c.concepto,
          dir: (c.flujo === 'deposito' ? 'in' : 'out') as 'in' | 'out', importe: n(c.importe), used: false })) : [];

      const buildIdx = (arr: any[]) => {
        const m = new Map<string, any[]>();
        for (const x of arr) { const k = `${x.dir}|${cents(x.importe)}`; (m.get(k) || m.set(k, []).get(k))!.push(x); }
        return m;
      };
      const kIdx = buildIdx(kepler);
      // [CB.85] ContPAQi se parea con el MISMO primitivo y orden que los totales (`parearPorImporte`), para que lo que la
      // fila suma sea lo que el detalle marca.
      const parCpq = parearPorImporte(excel, contpaqi);
      for (const ci of parCpq.values()) contpaqi[ci].used = true;
      // CB.36 — ±$1: los centavos de captura (Excel vs Kepler/ContPAQi, ej. De La Rosa
      // banco $869,359.50 vs Kepler $869,359.45) NO son descuadre. Exacto primero, luego
      // el candidato más cercano dentro de ±$1. Misma tolerancia que el matcher y el resto
      // del módulo — antes casaba por centavos EXACTOS → el mismo pago salía como discrepancia.
      const AMT_TOL = 100;
      const take = (idx: Map<string, any[]>, dir: string, imp: number) => {
        const t = cents(imp);
        for (let d = 0; d <= AMT_TOL; d++) {
          for (const cand of d === 0 ? [t] : [t - d, t + d]) {
            const arr = idx.get(`${dir}|${cand}`);
            if (arr) { const f = arr.find((x) => !x.used); if (f) { f.used = true; return f; } }
          }
        }
        return null;
      };

      // CB.41 — CLASIFICACIÓN EXHAUSTIVA: cada movimiento del Excel recibe UN estado de conciliación
      // (partición total, nada queda "fuera"). El "no existe en Kepler" era un falso faltante para tres
      // categorías legítimas — traspasos internos (el banco los ve como depósito, Kepler los asienta como
      // traslado con su contraparte), factoraje (financiamiento) y ventas de ruta/tienda (el banco las
      // deposita en BULTO, Kepler las parte por venta). Se apoya en la categoría ya poblada
      // (movement_categories.group_key) + el tipo del Excel (raw_type TI/TE=traspaso, CF/PF=factoraje).
      // Sólo `sin_match` es una excepción REAL a investigar. Prioridad: casado > traspaso > factoraje >
      // fiscal(ContPAQi) > partido(venta) > sin_match.
      const isTraspaso = (e: any) => e.group_key === 'traspaso' || e.raw_type === 'TI' || e.raw_type === 'TE';
      const isFactoraje = (e: any) => e.group_key === 'factoraje' || e.raw_type === 'CF' || e.raw_type === 'PF';
      const kepHasIn = kepler.some((x: any) => x.dir === 'in');

      // [CB.51] ⛔ **La pantalla contradecía a la base: decía «no está en Kepler» de movimientos
      // que Conciliar YA tenía casados.** Medido en prod el 2026-10-14 sobre la cuenta 4885 de
      // sep-2026: de los 73 retiros que esta pestaña mostraba sin contraparte, **72 estaban
      // casados en `bank_recon_matches`** — entre ellos un IVA de $2.11 contra el folio
      // `X-D-26 0023222` de $2.11 exacto.
      //
      // La causa es que `take()` rearma el pareo por su cuenta, y lo hace con una tolerancia FIJA
      // de ±$1 que sobre un renglón de $2.11 es el 47% de su valor: un movimiento anterior se
      // lleva el documento que a éste le corresponde exacto, lo marca `used`, y el que sí era su
      // dueño se queda sin nada. En la lista eso se lee como un faltante de dinero, que es lo
      // único que esa columna NO significa.
      //
      // ⭐ Es la tercera vez que esta pestaña se desincroniza del motor por re-derivar: `[CB.45]`
      // ya había leído `bank_recon_matches`, pero **sólo para los huérfanos de Kepler**, no para
      // los renglones del banco; y `[CB.49]` subió la fecha a la vista por lo mismo. La regla que
      // faltaba aplicar acá es la de siempre: **el motor decide, la pantalla muestra.**
      //
      // El pareo persistido se reclama ANTES de que corra un solo `take()`, para que el greedy no
      // pueda robarle su documento a un movimiento que ya tiene dueño.
      const movIds = excel.map((e) => e.id);
      /**
       * `[CB.51]` Un pareo que el motor ya guardo, con las columnas que pide el select de abajo.
       * Se declara en vez de dejarlo en `any[]`: lo que viene de knex no tiene forma, y estos seis
       * campos se leen mas abajo uno por uno.
       */
      interface PareoGuardado {
        bank_movement_id: string;
        kepler_sucursal: string | null;
        kepler_doc_tipo: string | null;
        kepler_doc_folio: string | null;
        kepler_cuenta: string | null;
        kepler_amount: string | number | null;
      }
      /** Un documento del pool de Kepler, con la forma que le da el `.map()` de la consulta. */
      type DocPool = (typeof kepler)[number];
      const persistidos: PareoGuardado[] = movIds.length
        ? await trx('finance.bank_recon_matches')
            .where('tenant_id', tenantId).whereIn('bank_movement_id', movIds)
            .select('bank_movement_id', 'kepler_sucursal', 'kepler_doc_tipo', 'kepler_doc_folio',
              'kepler_cuenta', 'kepler_amount')
        : [];
      // Índice del pool por las dos llaves: la exacta y la degradada sin sucursal, porque las
      // filas escritas antes de [CB.51] no la tienen (ver `recon-claim-key.ts`).
      const poolExacta = new Map<string, DocPool>(), poolParcial = new Map<string, DocPool>();
      for (const x of kepler) {
        poolExacta.set(x.key, x);
        const [, dt, fo, cl] = String(x.key).split('|');
        if (!poolParcial.has(`${dt}|${fo}|${cl}`)) poolParcial.set(`${dt}|${fo}|${cl}`, x);
      }
      /** bank_movement_id → lo que Conciliar guardó (puede ser N docs: pase agrupado / lote). */
      // `llave`: la del primer documento guardado, con su sucursal — para leer quién lo escribió aunque su fecha caiga
      // fuera del mes (sin `pool`). [CB.120.1]
      const casadoPorMov = new Map<string, { importe: number; docs: string[]; pool: DocPool | null; n: number; en_el_mes: boolean; llave: string | null }>();
      for (const r of persistidos) {
        const dt = String(r.kepler_doc_tipo ?? '').trim(), fo = String(r.kepler_doc_folio ?? '').trim();
        const cl = String(r.kepler_cuenta ?? '').trim(), su = String(r.kepler_sucursal ?? '').trim();
        const hit = (su && poolExacta.get(`${su}|${dt}|${fo}|${cl}`)) || poolParcial.get(`${dt}|${fo}|${cl}`) || null;
        if (hit) hit.used = true; // reservado: `take()` ya no puede llevárselo
        const prev = casadoPorMov.get(r.bank_movement_id);
        const doc = `${dt} ${fo}`.trim();
        if (prev) {
          prev.importe = r2(prev.importe + n(r.kepler_amount)); prev.docs.push(doc); prev.n++;
          prev.pool = prev.pool || hit; prev.en_el_mes = prev.en_el_mes || !!hit;
        } else {
          casadoPorMov.set(r.bank_movement_id, { importe: n(r.kepler_amount), docs: [doc], pool: hit, n: 1, en_el_mes: !!hit,
            llave: hit?.key ?? (su && dt && fo && cl ? `${su}|${dt}|${fo}|${cl}` : null) });
        }
      }

      /** [CB.120.1] La llave del documento de Kepler de cada renglón del banco, en el mismo orden que `excelRows`. */
      const llaveDeAutoria: (string | null)[] = [];
      const excelRows = excel.map((e, ei: number) => {
        // El pareo guardado manda. `take()` sólo atiende lo que Conciliar dejó suelto — y lo que
        // de ahí salga se marca `inferido`, porque no es lo mismo que el motor lo haya decidido.
        const fijo = casadoPorMov.get(e.id);
        const k = fijo
          ? { doc_tipo: fijo.docs[0] || '', folio: '', importe: fijo.importe, key: fijo.pool?.key ?? null }
          : take(kIdx, e.dir, e.importe);
        // `[CB.51]` El rotulo del pase agrupado va APARTE, no colgado de `k`: `k` es una union
        // (el pareo guardado, o lo que devuelva `take()`), y una propiedad que solo tiene una de
        // las dos ramas obligaba a leerla con `as any`.
        const docAgrupado = fijo ? (fijo.n > 1 ? `${fijo.docs[0]} +${fijo.n - 1}` : fijo.docs[0]) : null;
        llaveDeAutoria.push(k ? (k.key ?? fijo?.llave ?? null) : null);
        const c = parCpq.has(ei) ? contpaqi[parCpq.get(ei)!] : null;
        // `partido` (Kepler parte la venta) es SÓLO para depósitos: un egreso no se "parte por venta".
        // `sin_categoria` = sin `group_key` (ni traspaso/factoraje por raw_type): lo que una REGLA de
        // clasificación por concepto (bank_classify_rules) resolvería — no es un faltante de dinero,
        // es dato por categorizar. `sin_match` = excepción REAL (categorizado, sin conciliar en nada).
        const recon: 'casado' | 'traspaso' | 'factoraje' | 'fiscal' | 'partido' | 'sin_categoria' | 'sin_match' =
          k ? 'casado'
            : isTraspaso(e) ? 'traspaso'
              : isFactoraje(e) ? 'factoraje'
                : c ? 'fiscal'
                  : (e.dir === 'in' && kepHasIn) ? 'partido'
                    : (e.group_key == null) ? 'sin_categoria'
                      : 'sin_match';
        return { ...e, source: e.origen === 'descarga' ? 'descarga' : 'workbook', key: String(e.id), kepler: !!k, contpaqi: !!c, recon,
          kepler_importe: k ? n(k.importe) : null, contpaqi_importe: c ? n(c.importe) : null,
          kepler_doc: k ? (docAgrupado ?? `${k.doc_tipo} ${k.folio}`.trim()) : null,
          contpaqi_poliza: c ? c.poliza : null,
          // [CB.51] De dónde salió esta pareja: `conciliado` = lo decidió el motor y está
          // guardado; `inferido` = lo adivinó esta pantalla por monto+dirección. No es lo mismo
          // y la pantalla no debe presentarlos igual (ADR-056).
          kepler_fuente: fijo ? 'conciliado' : (k ? 'inferido' : null),
          // El documento existe y está casado, pero su fecha efectiva cae fuera del mes que se
          // está mirando: se declara en vez de mostrarse como si no existiera.
          kepler_fuera_del_mes: fijo ? !fijo.en_el_mes : false,
          kepler_docs_n: fijo ? fijo.n : (k ? 1 : 0),
          kepler_key: k ? k.key : null, contpaqi_key: c ? c.key : null,
          // [CB.120.1] Quién escribió el documento de Kepler: la Suite o una persona (`null` = sin documento, o no se
          // pudo leer su cabecera). Se llena abajo, con UNA consulta para todo el detalle.
          kepler_escribio: null as QuienEscribio | null, kepler_capturado: null as string | null };
      });
      // CB.45 — Un doc de Kepler que YA está casado contra un movimiento de banco de OTRO mes
      // no es un huérfano: es un **desfase de corte**. Caso medido: el cobro `U-A-7` 0000213 se
      // capturó el 12-ago y su depósito entró el 24-JUL; el Cuadre de agosto lo mostraba como
      // «Kepler lo tiene y el banco no», que es falso — el dinero está, en julio.
      //
      // ⚠️ Esta pestaña re-derivaba el pareo por su cuenta y NUNCA leía `bank_recon_matches`,
      // así que el motor (CB.44) podía casarlo y la pantalla lo seguía reportando como faltante.
      // Se lee el cruce persistido; el motor decide, la pantalla muestra.
      //
      // ⚠️ NO cambia los totales del mes, a propósito: en agosto ese dinero efectivamente no
      // entró al banco. Cambia la ETIQUETA, no la cifra — explicar el hueco, no taparlo.
      const sueltos = kepler.filter((x) => !x.used);
      const cruces = sueltos.length
        ? await trx('finance.bank_recon_matches as m')
            .join('finance.bank_movements as bm', 'bm.id', 'm.bank_movement_id')
            .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
            .where('m.tenant_id', tenantId).whereNull('bm.deleted_at')
            .whereIn('m.kepler_doc_tipo', Array.from(new Set(sueltos.map((x: any) => x.doc_tipo))))
            .whereIn('m.kepler_doc_folio', Array.from(new Set(sueltos.map((x: any) => x.folio))))
            .select('m.kepler_doc_tipo as dt', 'm.kepler_doc_folio as folio', 'st.period',
              'bm.movement_date as fecha_banco', 'bm.concept as concepto_banco', 'm.matched_by')
        : [];
      const cruceIdx = new Map((cruces as any[]).map((c) => [`${c.dt}|${String(c.folio).trim()}`, c]));

      // CB.50 — TERCERA causa, y es la que más pesa: el banco agrupa lo que Kepler parte.
      //
      // La lista mezclaba tres cosas bajo un mismo «sin conciliar» y sólo distinguía una. Medido
      // en julio-2026: de los cobros sin casar, **2 ($4,915)** tienen un depósito de su importe
      // exacto esperando —eso es ruido— y **749 ($7,848,763)** NO lo tienen, porque el banco
      // recibió el dinero en otro corte. El mes entero lo confirma: Kepler registra 3,395
      // entradas por $78.4M y el banco 3,091 depósitos por $69.6M — la misma plata en menos
      // pedazos. Decirle «no existe en el banco» a eso es acusar de un faltante que no hay.
      //
      // La señal es barata y honesta: ¿existe ALGÚN depósito de este importe exacto, en esta
      // cuenta, cerca de esta fecha? Si no existe, el cobro no puede casar 1:1 ni en principio,
      // y el problema es de granularidad, no de dinero.
      // [CB.85] Del mismo «Banco» de la cuenta (con descarga, la descarga), no de una segunda lectura del libro.
      const impBanco = new Set(excel.filter((e) => e.dir === 'in').map((e) => cents(e.importe)));

      const keplerOnly = sueltos.map((x) => {
        const c = cruceIdx.get(`${x.doc_tipo}|${String(x.folio).trim()}`);
        // Sólo aplica a ENTRADAS: un egreso no se «deposita en bulto».
        const sinImporteEnBanco = x.dir === 'in' && !impBanco.has(cents(x.importe));
        return { source: 'kepler', key: x.key, doc: `${x.doc_tipo} ${x.folio}`.trim(), fecha: x.fecha,
          importe: x.importe, dir: x.dir, concepto: x.concepto, metodo: x.metodo,
          // null = huérfano de verdad; con valor = el banco lo tiene, en otro periodo.
          casado_otro_periodo: c ? { period: c.period, fecha_banco: c.fecha_banco, concepto_banco: c.concepto_banco, matched_by: c.matched_by } : null,
          // Ni el importe existe en el banco de esta cuenta y mes → el banco lo agrupó.
          sin_importe_en_banco: sinImporteEnBanco,
          // El motivo, resuelto acá y no en la pantalla, para que las tres vistas que lean esto
          // cuenten lo mismo. Prioridad: lo explicado primero, la excepción real al final.
          // [CB.82] `despues_del_banco`: posterior al último día que trae el estado de cuenta.
          motivo: c ? 'otro_periodo' : despuesDelBanco(x.fecha) ? 'despues_del_banco'
            : (sinImporteEnBanco ? 'banco_agrupa' : 'sin_casar'),
          // [CB.120.1] Un documento suelto que escribió la Suite es trabajo de la Suite, no de Tesorería: se dice.
          escribio: null as QuienEscribio | null, capturado: null as string | null,
        };
      });
      // [CB.120.1] Quién escribió cada documento de Kepler del detalle. En un savepoint: si la lectura falla, el
      // detalle sale igual y la autoría se DECLARA no medida, en vez de tumbar la pantalla o pintarla vacía.
      let autoria: Map<string, Autoria> | null = null;
      try {
        autoria = await trx.transaction((sp) => leerQuienEscribio(sp, tenantId, [...llaveDeAutoria, ...keplerOnly.map((x) => x.key)]));
      } catch (e: unknown) {
        this.logger.warn(`[CB.120.1] no pude leer quién escribió los documentos de ${accountLabel} ${period}: ${(e as Error)?.message ?? e}`);
      }
      if (autoria) {
        excelRows.forEach((r, i) => {
          const a = llaveDeAutoria[i] ? autoria?.get(llaveDeAutoria[i] as string) : undefined;
          if (a) { r.kepler_escribio = a.quien; r.kepler_capturado = a.capturado; }
        });
        for (const x of keplerOnly) {
          const a = autoria.get(x.key);
          if (a) { x.escribio = a.quien; x.capturado = a.capturado; }
        }
      }
      // [CB.85] Mientras el banco no cubre el mes, una póliza sin pareja no dice nada todavía: su abono puede llegar
      // después (ContPAQi fecha el depósito antes que el banco). Se marca y queda fuera del cuadre, igual que en la fila.
      const contpaqiOnly = contpaqi.filter((x) => !x.used).map((x) => ({ source: 'contpaqi', key: x.key, poliza: x.poliza, fecha: x.fecha, importe: x.importe, dir: x.dir, concepto: x.concepto,
        sin_banco_cargado: !cubre }));

      const sum = (a: any[]) => r2(a.reduce((s, r) => s + r.importe, 0));

      // CB.41 — Desglose por estado de conciliación (partición EXHAUSTIVA del Excel). El candado
      // `test-newdb-bank-threeway-recon` verifica que Σ(recon) == total Excel (nada queda fuera) y
      // que sólo `sin_match` cuenta como faltante real. El orden fija la prioridad de lectura.
      const RECON_ORDER = ['casado', 'traspaso', 'factoraje', 'fiscal', 'partido', 'sin_categoria', 'sin_match'] as const;
      const reconTotals: Record<string, { n: number; monto: number }> = {};
      for (const s of RECON_ORDER) reconTotals[s] = { n: 0, monto: 0 };
      for (const r of excelRows) { const b = reconTotals[r.recon]; b.n++; b.monto = r2(b.monto + r.importe); }
      // Agregado por cuenta: banco vs tesorería Kepler por dirección — la red de seguridad "considerar
      // todo". Si la cuenta cuadra en agregado, `partido` (bulto-vs-partido) está justificado; el
      // residuo real es `sin_match`.
      // [CB.82] Kepler sólo hasta el último día del banco: el mismo universo que la fila de la cuenta.
      const kepVentana = kepler.filter((x) => !despuesDelBanco(x.fecha));
      const agg = {
        bank_in: sum(excel.filter((e) => e.dir === 'in')), kepler_in: r2(kepVentana.filter((x) => x.dir === 'in').reduce((s: number, x) => s + x.importe, 0)),
        bank_out: sum(excel.filter((e) => e.dir === 'out')), kepler_out: r2(kepVentana.filter((x) => x.dir === 'out').reduce((s: number, x) => s + x.importe, 0)),
      };

      return {
        period,
        account: { bank: acct.bank, account_label: acct.account_label, contpaqi_cuenta: acct.contpaqi_cuenta, contpaqi_nombre: acct.contpaqi_cuenta_nombre, linked_cpq: !!acct.contpaqi_cuenta },
        excel: excelRows,
        kepler_only: keplerOnly,
        contpaqi_only: contpaqiOnly,
        recon_totals: reconTotals,
        agg: { ...agg, delta_in: r2(agg.bank_in - agg.kepler_in), delta_out: r2(agg.bank_out - agg.kepler_out) },
        totals: {
          excel_n: excel.length, excel_monto: sum(excel),
          excel_en_kepler: excelRows.filter((r) => r.kepler).length, excel_en_contpaqi: excelRows.filter((r) => r.contpaqi).length,
          // `sin_match` = las excepciones REALES (ni casado, ni traspaso/factoraje, ni fiscal, ni partido).
          sin_match_n: reconTotals['sin_match'].n, sin_match_monto: reconTotals['sin_match'].monto,
          kepler_only_n: keplerOnly.length, kepler_only_monto: sum(keplerOnly),
          // CB.45 — de los "sólo Kepler", cuántos YA tienen su movimiento de banco en otro mes
          // (desfase de corte, no faltante). Se declara aparte para no confundir las dos cosas:
          // el hueco del mes sigue siendo el mismo, pero deja de leerse como dinero perdido.
          kepler_only_otro_periodo_n: keplerOnly.filter((x: any) => x.casado_otro_periodo).length,
          kepler_only_otro_periodo_monto: sum(keplerOnly.filter((x: any) => x.casado_otro_periodo)),
          // CB.50 — las tres poblaciones, contadas por separado. Son una PARTICIÓN: cada cobro
          // cae en exactamente una, así que los tres n suman `kepler_only_n`. Sin esto, la
          // pantalla mostraba un solo número grande donde la mayor parte ya estaba explicada.
          kepler_only_banco_agrupa_n: keplerOnly.filter((x: any) => x.motivo === 'banco_agrupa').length,
          kepler_only_banco_agrupa_monto: sum(keplerOnly.filter((x: any) => x.motivo === 'banco_agrupa')),
          kepler_only_sin_casar_n: keplerOnly.filter((x: any) => x.motivo === 'sin_casar').length,
          kepler_only_sin_casar_monto: sum(keplerOnly.filter((x: any) => x.motivo === 'sin_casar')),
          contpaqi_only_n: contpaqiOnly.length, contpaqi_only_monto: sum(contpaqiOnly),
          // [CB.82] Cuántos de los «sin banco» son de días que el banco todavía no cargó.
          kepler_only_despues_n: keplerOnly.filter((x) => x.motivo === 'despues_del_banco').length,
          kepler_only_despues_monto: sum(keplerOnly.filter((x) => x.motivo === 'despues_del_banco')),
          contpaqi_only_sin_banco_n: contpaqiOnly.filter((x) => x.sin_banco_cargado).length,
          contpaqi_only_sin_banco_monto: sum(contpaqiOnly.filter((x) => x.sin_banco_cargado)),
        },
        /**
         * [CB.120.1] De los movimientos del banco que Kepler ya tiene, cuántos documentos escribió la Suite y cuántos una
         * persona; `sin_dato` = con documento y sin cabecera legible. `medida: false` = la lectura falló: los conteos no
         * dicen nada (null), no cero. Y de lo que Kepler tiene sin banco, cuántos son de la Suite.
         */
        autoria: autoria
          ? { medida: true as const, ...contarAutoria(excelRows), kepler_only_suite: keplerOnly.filter((x) => x.escribio === 'suite').length }
          : { medida: false as const, suite: null, persona: null, sin_dato: null, kepler_only_suite: null },
        /** [CB.82] El último día comparado de esta cuenta (`null` = el mes entero). */
        banco_hasta: ventana.cortes[accountLabel] ?? null,
        /** [CB.85] De dónde sale el «Banco» de esta cuenta, y desde qué día manda la descarga. */
        banco_fuente: desc ? 'descarga' as const : 'libro' as const,
        banco_desde: desc?.descarga_desde ?? null,
        banco_motivo: banco.libro_motivo.get(accountLabel) ?? null,
      };
    });
  }

  /**
   * CB.42 — Conciliación POR DÍA de una cuenta: banco vs Kepler (tesorería) por día, con Δ y Δ
   * ACUMULADO. Nace del bulto-vs-partido + doble conteo de Kepler: el match 1:1 hace ruido porque
   * el banco consolida y Kepler itemiza (y duplica el mismo depósito por sucursal Y por ruta). El
   * total del DÍA es robusto a eso, y el Δ acumulado revela la deriva REAL (el Δ del día suelto
   * puede ser timing — un depósito cae en el banco un día y en Kepler otro; se cancela entre días
   * vecinos). `dup_n`/`dup_monto` = duplicados de Kepler del día (mismo importe+fecha, count≥2) →
   * el Δ = doble conteo, no faltante. Read-only; analytics.* sin RLS → tenant explícito.
   */
  async threeWayDaily(period?: string, accountLabel?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    if (!accountLabel) throw new BadRequestException('account_label requerido');
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const [yy, mm] = period.split('-').map(Number);
    const ini = `${period}-01`;
    const fin = mm >= 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
    return this.tk.run(async (trx) => {
      const acct = await trx('finance.bank_accounts').where('account_label', accountLabel)
        .first('id', 'bank', 'account_label', 'contpaqi_cuenta');
      if (!acct) throw new BadRequestException(`cuenta ${accountLabel} no encontrada`);

      // Banco por día (movement_date).
      const bank = await trx('finance.bank_movements as bm').join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .where('st.period', period).andWhere('bm.bank_account_id', acct.id).whereNull('bm.deleted_at')
        .whereRaw('(bm.amount_in > 0 OR bm.amount_out > 0)')
        .groupByRaw("to_char(bm.movement_date, 'YYYY-MM-DD')")
        .select(trx.raw("to_char(bm.movement_date, 'YYYY-MM-DD') AS dia"),
          trx.raw('COALESCE(SUM(bm.amount_in),0)::numeric AS bin'),
          trx.raw('COALESCE(SUM(bm.amount_out),0)::numeric AS bout'),
          trx.raw('COUNT(*)::int AS n'));
      // Kepler tesorería por día. CB.49 — agrupa por `fecha_efectiva`, la MISMA por la que filtra:
      // acotar por una fecha y agrupar por otra deja días con movimientos que no suman a ningún
      // renglón, y el total del día deja de cuadrar contra el banco.
      const kep = await trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).where('account_label', accountLabel).whereRaw('signo <> 0')
        .andWhere('fecha_efectiva', '>=', ini).andWhere('fecha_efectiva', '<', fin)
        .groupByRaw("to_char(fecha_efectiva, 'YYYY-MM-DD')")
        .select(trx.raw("to_char(fecha_efectiva, 'YYYY-MM-DD') AS dia"),
          trx.raw('COALESCE(SUM(importe) FILTER (WHERE signo > 0),0)::numeric AS kin'),
          trx.raw('COALESCE(SUM(importe) FILTER (WHERE signo < 0),0)::numeric AS kout'),
          trx.raw('COUNT(*)::int AS n'));
      // Duplicados de Kepler por día: grupos (importe, fecha, signo) con count≥2 → exceso = doble conteo.
      // CB.49 — por `fecha_efectiva`, la misma del renglón de arriba: si los duplicados se
      // agruparan por otra fecha, el `dup_monto` de un día se restaría de un día que no es el suyo.
      const dups = await trx.raw(
        `WITH grp AS (
           SELECT to_char(fecha_efectiva,'YYYY-MM-DD') dia, round(importe::numeric,2) imp, signo, count(*) n
             FROM analytics.kepler_bank_movements
            WHERE tenant_id = :tenant AND account_label = :al AND signo <> 0
              AND fecha_efectiva >= :ini AND fecha_efectiva < :fin
            GROUP BY 1,2,3 HAVING count(*) >= 2)
         SELECT dia, SUM(n-1)::int AS dup_n, SUM((n-1)*imp)::numeric AS dup_monto FROM grp GROUP BY 1`,
        { tenant: tenantId, al: accountLabel, ini, fin });
      const dupRows: any[] = dups.rows || dups;

      const bmap = new Map<string, any>((bank as any[]).map((r) => [r.dia, r]));
      const kmap = new Map<string, any>((kep as any[]).map((r) => [r.dia, r]));
      const dmap = new Map<string, any>(dupRows.map((r) => [r.dia, r]));
      const dias = [...new Set([...bmap.keys(), ...kmap.keys()])].sort();

      let cumIn = 0, cumOut = 0;
      const days = dias.map((dia) => {
        const b = bmap.get(dia), k = kmap.get(dia), d = dmap.get(dia);
        const bin = n(b?.bin), bout = n(b?.bout), kin = n(k?.kin), kout = n(k?.kout);
        const dIn = r2(bin - kin), dOut = r2(bout - kout);
        cumIn = r2(cumIn + dIn); cumOut = r2(cumOut + dOut);
        return { dia, bank_in: r2(bin), bank_out: r2(bout), kepler_in: r2(kin), kepler_out: r2(kout),
          delta_in: dIn, delta_out: dOut, cum_delta_in: cumIn, cum_delta_out: cumOut,
          n_bank: Number(b?.n) || 0, n_kepler: Number(k?.n) || 0,
          dup_n: Number(d?.dup_n) || 0, dup_monto: r2(n(d?.dup_monto)) };
      });
      const totals = {
        bank_in: r2(days.reduce((s, r) => s + r.bank_in, 0)), kepler_in: r2(days.reduce((s, r) => s + r.kepler_in, 0)),
        bank_out: r2(days.reduce((s, r) => s + r.bank_out, 0)), kepler_out: r2(days.reduce((s, r) => s + r.kepler_out, 0)),
        delta_in: cumIn, delta_out: cumOut,
        dup_n: days.reduce((s, r) => s + r.dup_n, 0), dup_monto: r2(days.reduce((s, r) => s + r.dup_monto, 0)),
      };
      return { period, account: { bank: acct.bank, account_label: acct.account_label }, days, totals };
    });
  }

  /**
   * CB.40 — Detalle COMPLETO de un movimiento del cuadre 3-vías (click en el drill). Devuelve
   * todos los campos del registro crudo de la fuente como {label,value} ordenados. `key` = PK
   * codificada que arma threeWayDetail: workbook=id · kepler=`suc|doc_tipo|folio|clave_banco` ·
   * contpaqi=id_movimiento. Espejo del /finance/caja/movement.
   */
  async movementDetail(source: string, key: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    const money = (v: any) => (v == null || v === '' ? null : Number(v));
    const d10 = (v: any) => (v == null ? null : String(v instanceof Date ? v.toISOString() : v).slice(0, 10));
    if (!key) throw new BadRequestException('key requerido');
    return this.tk.run(async (trx) => {
      if (source === 'workbook') {
        const r: any = await trx('finance.bank_movements as bm')
          .leftJoin('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
          .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
          .where('bm.id', key).andWhere('bm.tenant_id', tenantId)
          .first('bm.*', trx.raw('ba.alias as cuenta_alias'), trx.raw('mc.name as categoria'));
        if (!r) {
          // [CB.85] En una cuenta que usa la descarga, el renglón que el libro no tiene es de la descarga del banco.
          /** [CB.85] Un renglón de la descarga del banco, con las columnas que pinta la ficha. */
          interface RenglonDeDescarga {
            movement_date: Date | string | null; movement_time: string | null; cuenta_alias: string | null; concept: string | null;
            reference: string | null; tracking_key: string | null; counterparty_name: string | null; counterparty_rfc: string | null;
            amount_in: string | number | null; amount_out: string | number | null; running_balance: string | number | null; archivo: string | null;
          }
          const l: RenglonDeDescarga | undefined = await trx('finance.bank_statement_lines as l')
            .leftJoin('finance.bank_accounts as ba', 'ba.id', 'l.bank_account_id')
            .leftJoin('finance.bank_statement_files as f', 'f.id', 'l.file_id')
            .where('l.id', key).andWhere('l.tenant_id', tenantId)
            .first('l.*', trx.raw('ba.alias as cuenta_alias'), trx.raw('f.file_name as archivo'));
          if (!l) throw new BadRequestException('movimiento no encontrado');
          return { source, title: `Descarga del banco · ${l.cuenta_alias || ''} ${d10(l.movement_date)}`, fields: [
            { label: 'Fecha', value: d10(l.movement_date) }, { label: 'Hora', value: l.movement_time }, { label: 'Cuenta', value: l.cuenta_alias },
            { label: 'Concepto', value: l.concept }, { label: 'Referencia', value: l.reference }, { label: 'Clave de rastreo', value: l.tracking_key },
            { label: 'Contraparte', value: l.counterparty_name }, { label: 'RFC contraparte', value: l.counterparty_rfc },
            { label: 'Depósito', value: money(l.amount_in) }, { label: 'Retiro', value: money(l.amount_out) },
            { label: 'Saldo', value: money(l.running_balance) }, { label: 'Archivo', value: l.archivo },
            { label: 'En el libro', value: 'No: sólo lo trae la descarga del banco' },
          ] };
        }
        return { source, title: `Estado de cuenta · ${r.cuenta_alias || ''} ${d10(r.movement_date)}`, fields: [
          { label: 'Fecha', value: d10(r.movement_date) }, { label: 'Cuenta', value: r.cuenta_alias },
          { label: 'Tipo (M)', value: r.raw_type }, { label: 'Código (C)', value: r.raw_code },
          { label: 'Sucursal', value: r.sucursal }, { label: 'Concepto', value: r.concept },
          { label: 'Categoría', value: r.categoria }, { label: 'Clasificado por', value: r.classified_by },
          { label: 'Depósito', value: money(r.amount_in) }, { label: 'Retiro', value: money(r.amount_out) },
          { label: 'Saldo', value: money(r.running_balance) }, { label: 'Origen sync', value: r.sync_source },
          { label: 'Archivo', value: r.source_file }, { label: 'Conciliación', value: r.recon_status },
        ] };
      }
      if (source === 'kepler') {
        const [sucursal, doc_tipo, folio, clave_banco] = String(key).split('|');
        const r: any = await trx('analytics.kepler_bank_movements').where({ tenant_id: tenantId, sucursal, doc_tipo, folio, clave_banco }).first();
        if (!r) throw new BadRequestException('movimiento no encontrado');
        return { source, title: `Kepler · ${r.doc_tipo} ${r.folio}`, fields: [
          { label: 'Fecha valor', value: d10(r.fecha_valor) }, { label: 'Fecha captura', value: d10(r.fecha_captura) },
          { label: 'Documento', value: `${r.doc_tipo} ${r.folio}` }, { label: 'Sucursal', value: r.sucursal },
          { label: 'Clave banco', value: r.clave_banco }, { label: 'Banco', value: r.banco_nombre },
          { label: 'Cuenta contable', value: r.cuenta_contable }, { label: 'Cuenta (label)', value: r.account_label },
          { label: 'Flujo', value: r.flujo }, { label: 'Importe', value: money(r.importe) }, { label: 'Signo', value: r.signo },
          { label: 'Concepto', value: r.concepto }, { label: 'Método', value: r.metodo }, { label: 'Beneficiario', value: r.beneficiario },
          { label: 'Traspaso', value: r.es_traspaso ? `sí (contra ${r.contra_clave || '—'}${r.pierna ? ', ' + r.pierna : ''})` : 'no' },
        ] };
      }
      if (source === 'contpaqi') {
        const r: any = await trx('analytics.contpaqi_bank_movements').where({ tenant_id: tenantId, id_movimiento: key }).first();
        if (!r) throw new BadRequestException('movimiento no encontrado');
        return { source, title: `ContPAQi · ${(r.poliza_tipo || '')} ${(r.poliza_folio || '')}`.trim(), fields: [
          { label: 'Fecha', value: d10(r.fecha) }, { label: 'Cuenta', value: r.cuenta },
          { label: 'Póliza', value: `${r.poliza_tipo || ''} ${r.poliza_folio || ''}`.trim() },
          { label: 'Flujo', value: r.flujo }, { label: 'Importe', value: money(r.importe) },
          { label: 'Concepto', value: r.concepto }, { label: 'Periodo', value: r.anio_mes },
        ] };
      }
      throw new BadRequestException('source inválido (workbook|kepler|contpaqi)');
    });
  }

  /**
   * CB.11 — Verifica el PARSEO contra la hoja CONCENTRADO (finance.bank_concentrado_ref):
   * agrega bank_movements por cuenta × tipo-M y compara contra la referencia humana
   * (la verdad que contabilidad ya cuadró). Δ≠0 en cualquier tipo = error de captura
   * NUESTRO, detectado de una vez (no por muestreo). Los tipos S/DS (pares Spei/DevSpei)
   * se reportan aparte: el CONCENTRADO los excluye por lavarse. Candado de regresión.
   */
  async parseCheck(period?: string) {
    this.tenantCtx.requireTenantId();
    if (!period) throw new BadRequestException('period requerido (YYYY-MM)');
    const CONC_TYPES = ['I', 'ID', 'LEM', 'CI', 'C', 'CF', 'PF', 'P', 'PLEM', 'G', 'TI', 'TE'];
    const digits = (s: any) => String(s || '').replace(/\D/g, '');
    return this.tk.run(async (trx) => {
      const ref = await trx('finance.bank_concentrado_ref').where({ period })
        .select('bank', 'cuenta', 'account_key', 'tipo', 'monto');
      if (!ref.length) return { period, tiene_referencia: false, ok: null,
        mensaje: 'No hay hoja CONCENTRADO cargada para este periodo (corre import-concentrado).' };

      const refByAcct: Record<string, { bank: string; cuenta: string; t: Record<string, number> }> = {};
      for (const r of ref as any[]) { (refByAcct[r.account_key] ||= { bank: r.bank, cuenta: r.cuenta, t: {} }).t[r.tipo] = n(r.monto); }

      const mv = await trx('finance.bank_movements as bm')
        .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
        .join('finance.bank_accounts as ba', 'ba.id', 'bm.bank_account_id')
        .where('st.period', period).whereNull('bm.deleted_at')
        .groupBy('ba.bank', 'ba.account_label', 'ba.alias', 'bm.raw_type')
        .select('ba.account_label as lbl', 'ba.bank', 'ba.alias', trx.raw('UPPER(bm.raw_type) as rt'),
          trx.raw('SUM(bm.amount_in + bm.amount_out)::numeric as monto'));
      const dbByAcct: Record<string, { bank: string; lbl: string; alias: string; t: Record<string, number> }> = {};
      for (const r of mv as any[]) { const k = `${r.bank}|${r.lbl}`;
        (dbByAcct[k] ||= { bank: r.bank, lbl: r.lbl, alias: String(r.alias || '').toUpperCase(), t: {} });
        dbByAcct[k].t[r.rt] = (dbByAcct[k].t[r.rt] || 0) + n(r.monto); }

      const matchRef = (d: any): [string, any] | null => {
        const dd = digits(d.lbl), dbank = String(d.bank).toUpperCase();
        for (const [k, e] of Object.entries(refByAcct)) {
          const kd = digits(k);
          if (kd && dd && (kd === dd || (kd.length >= 3 && dd.endsWith(kd)) || (dd.length >= 3 && kd.endsWith(dd)))) return [k, e];
          const tok = String(k).toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (tok && d.alias.replace(/[^A-Z0-9]/g, '').includes(tok)) return [k, e];
          if (!kd && !dd && (String(e.bank).toUpperCase().startsWith(dbank) || dbank.startsWith(String(e.bank).toUpperCase().slice(0, 4)))) return [k, e];
        }
        return null;
      };

      const cuentas: any[] = []; let totalDelta = 0; const usedRef = new Set<string>();
      for (const d of Object.values(dbByAcct)) {
        const m = matchRef(d);
        if (!m) { cuentas.push({ bank: d.bank, cuenta: d.lbl, matched: false, nota: 'sin fila en CONCENTRADO' }); continue; }
        const [rk, e] = m; usedRef.add(rk);
        const byType: Record<string, number> = {}; const extras: Record<string, number> = {};
        for (const [rt, v] of Object.entries(d.t)) { if (CONC_TYPES.includes(rt)) byType[rt] = (byType[rt] || 0) + v; else extras[rt] = (extras[rt] || 0) + v; }
        const diffs: any[] = [];
        for (const ty of CONC_TYPES) { const ex = e.t[ty] || 0, ob = byType[ty] || 0; const delta = Math.round((ob - ex) * 100) / 100;
          if (Math.abs(delta) >= 1) { diffs.push({ tipo: ty, excel: ex, db: ob, delta }); totalDelta += Math.abs(delta); } }
        cuentas.push({ bank: e.bank, cuenta: e.cuenta, matched: true, diffs,
          extras: Object.entries(extras).filter(([, v]) => Math.abs(v) >= 1).map(([tipo, monto]) => ({ tipo, monto: Math.round(monto) })) });
      }
      const refSinCuenta = Object.entries(refByAcct).filter(([k]) => !usedRef.has(k)).map(([, e]) => ({ bank: e.bank, cuenta: e.cuenta }));
      totalDelta = Math.round(totalDelta * 100) / 100;
      return { period, tiene_referencia: true, ok: totalDelta < 1, total_delta: totalDelta,
        cuentas_ok: cuentas.filter((c) => c.matched && !c.diffs?.length).length,
        cuentas_total: cuentas.length, cuentas, ref_sin_cuenta: refSinCuenta };
    });
  }

  /**
   * CB.13 (Fase 1) — Búsqueda en el catálogo REAL de cuentas de Kepler (finance.kepler_accounts,
   * canónico almacén 00). Por clave o descripción — réplica del "Búsqueda de cuentas" de Kepler.
   * Sirve para mapear/consultar contra el catálogo real en vez de adivinar.
   */
  async keplerAccounts(search?: string, limit = 60) {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const q = trx('finance.kepler_accounts')
        .select('cuenta', 'cuenta_nombre', 'cuenta_mayor', 'cuenta_mayor_nombre', 'es_mayor')
        .orderBy('cuenta').limit(Math.min(limit, 200));
      const s = String(search || '').trim();
      if (s) q.where((b) => b.where('cuenta', 'ilike', `%${s}%`).orWhere('cuenta_nombre', 'ilike', `%${s}%`));
      return q;
    });
  }

  /**
   * CB.2.1 — Import web del workbook Excel (mismo parse+clasificación que el CLI CB.1).
   * Recibe el .xlsx en base64 + periodo; puebla bank_statements + bank_movements
   * (UPSERT por client_uuid, no DELETE). Devuelve resumen por cuenta + grupos.
   */
  async importWorkbook(fileBase64: string, period: string, sourceFile?: string, actor?: string) {
    if (!fileBase64) throw new BadRequestException('archivo requerido');
    const b64 = fileBase64.includes(',') ? fileBase64.split(',').pop()! : fileBase64;
    return this.importFromBuffer(Buffer.from(b64, 'base64'), period, sourceFile, actor, 'upload');
  }

  /**
   * CB.23 — Núcleo del import (buffer). Lo reusan el upload web (base64) y el sync
   * del Google Sheet (SheetSyncService baja el .xlsx de la URL de export). `syncSource`
   * marca el origen; SIEMPRE corre el barrido soft-delete (CB.33) sobre las filas del
   * MISMO origen que ya NO aparecen en el pull, acotado a periodo × cuentas del archivo,
   * excluyendo comprobantes (whatsapp:%). Así el workbook es autoritativo: borrar una fila
   * y recargar refleja el borrado (upload y sheet), no solo el sync del Sheet.
   */
  async importFromBuffer(buf: Buffer, period: string, sourceFile?: string, actor?: string, syncSource: 'upload' | 'sheet' = 'upload') {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!buf?.length) throw new BadRequestException('archivo vacío');
    if (!/^\d{4}-\d{2}$/.test(period || '')) throw new BadRequestException('periodo inválido (YYYY-MM)');

    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as any); } catch { throw new BadRequestException('no se pudo leer el Excel'); }
    // CB.23.1 — omite hojas resumen/consolidadas: MOVIMIENTOS GENERAL (unión de todas las
    // cuentas → duplicaría todo), RESUMEN DE SALDOS, POR IDENTIFICAR, y las históricas.
    // CG — la hoja CAJA GENERAL SÍ se importa (kind='cash'), pero como el "lado MANUAL"
    // del workbook para conciliar contra la caja viva (.mdb/Doctos). Queda OCULTA de las
    // vistas de Bancos (accounts/concentrado/movements la excluyen) — no es cuenta bancaria.
    const sheets = wb.worksheets.filter((s) => !/TOTAL MOV|MOVIMIENTOS GENERAL|CONCENTRADO|RESUMEN DE SALDOS|POR IDENTIFICAR|FilterDatabase/i.test(s.name));

    const result: any = await this.tk.run(async (trx) => {
      // t0 = reloj del servidor al inicio; el barrido marca borrado lo no tocado en este pull
      // (cada upsert bumpea updated_at ≥ t0; lo que quedó < t0 es lo que desapareció del Sheet).
      const t0 = (await trx.select(trx.raw('now() as now')).first() as any)?.now;
      const catMap = new Map<string, { id: string; group: string }>(
        (await trx('finance.movement_categories').select('id', 'code', 'group_key'))
          .map((r: any) => [r.code, { id: r.id, group: r.group_key }]));
      // [CB.60b] Una cuenta que ya usa el banco (statement_source_since) no recibe renglones del libro desde esa fecha:
      // el banco los trae, y un renglón del libro que vuelve a llegar REVIVIRÍA el que se borró al pasarla (upsert por contenido).
      const conBanco = await trx.schema.withSchema('finance').hasColumn('bank_accounts', 'statement_source_since');
      const acctMap = new Map<string, any>(
        (await trx('finance.bank_accounts').select('id', 'alias', 'account_label',
          trx.raw(conBanco ? "to_char(statement_source_since, 'YYYY-MM-DD') as banco_desde" : 'null::text as banco_desde')))
          .map((r: any) => [normKey(r.alias), r]));
      const compiled = compileRules(
        await trx('finance.bank_classify_rules').where({ active: true })
          .select('priority', 'match_type', 'match_code', 'match_concept', 'category_code'));

      const perAccount: any[] = [];
      const byGroup: Record<string, { in: number; out: number; n: number }> = {};
      let grandIn = 0, grandOut = 0, grandUncat = 0, grandRows = 0, grandFuera = 0;
      const processedAcctIds = new Set<string>();
      // [CB.76] La ventana de fechas que acepta el periodo: el mes ±10 días. Medido en prod el 2026-11-17: 47 renglones
      // del libro caen a 1–7 días de su mes (el banco aplica en el mes vecino, legítimos), ninguno entre 8 y 31, y 32 a
      // más de un mes (≈ $1.9 M: 2027-08-06 en agosto, 0206-02-25 en febrero, 01-ene en octubre: errores de captura).
      const fechaMin = (() => { const d = new Date(`${period}-01T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 10); return d.toISOString().slice(0, 10); })();
      const fechaMax = (() => { const d = new Date(`${period}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(d.getUTCDate() + 10); return d.toISOString().slice(0, 10); })();

      for (const ws of sheets) {
        let hRow = 0; const col: Record<string, number> = {};
        for (let r = 1; r <= Math.min(8, ws.rowCount); r++) {
          const u = (ws.getRow(r).values as any[]).map((v) => normKey(v));
          const hasFecha = u.some((v) => v === 'FECHA');
          // CB.34 — Algunas hojas de banco traen el header SIN rotular la col FECHA (celda
          // vacía; la fecha igual va en la col antes de M). Ej: BB 854 / BNMX 1463 en feb-2026.
          // Se reconoce el header de banco por sus otras columnas y ci.fecha cae a col[M]-1.
          const hasBankHdr = (u.some((v) => v === 'RETIRO') || u.some((v) => v === 'DEPOSITO')) &&
            (u.some((v) => v === 'M') || u.some((v) => v === 'PROVEEDOR') || u.some((v) => v === 'SALDO'));
          // CB.23.1 — CAJA GENERAL no rotula FECHA (la fecha va en la col antes de M);
          // detectamos su header por CTA/CUENTA + una columna de importe.
          const hasCajaHdr = u.some((v) => v === 'CTA' || v === 'CUENTA') &&
            u.some((v) => v === 'EGRESO' || v === 'INGRESO' || v === 'RETIRO' || v === 'DEPOSITO');
          if (hasFecha || hasBankHdr || hasCajaHdr) { hRow = r; u.forEach((v, i) => { if (v) col[v] = i; }); break; }
        }
        const acct = acctMap.get(normKey(ws.name));
        // Alias de columnas: hojas de banco (C/PROVEEDOR/RETIRO/DEPOSITO/SALDO) y
        // CAJA GENERAL (CTA/DESCRIPCION/EGRESO/INGRESO, sin SALDO — trae ARQUEO/DIF).
        // Sin header FECHA (CAJA GENERAL) la fecha es la columna justo antes de M.
        const ci = {
          fecha: col['FECHA'] || (col['M'] ? col['M'] - 1 : 0), m: col['M'], s: col['S'],
          c: col['C'] || col['CTA'], prov: col['PROVEEDOR'] || col['DESCRIPCION'],
          ret: col['RETIRO'] || col['EGRESO'], dep: col['DEPOSITO'] || col['INGRESO'],
          saldo: col['SALDO'], folio: col['#'] || col['FOLIO'],
        };
        if (!hRow || !ci.fecha || (!ci.ret && !ci.dep)) { perAccount.push({ sheet: ws.name, note: 'layout no estándar — omitido' }); continue; }
        if (!acct) { perAccount.push({ sheet: ws.name, note: 'cuenta no registrada — omitido' }); continue; }
        processedAcctIds.add(acct.id);

        const rows: any[] = []; const seen = new Map<string, number>();
        let tin = 0, tout = 0, uncat = 0, lastBal: number | null = null, openingBal: number | null = null, delBanco = 0;
        const fueraDelPeriodo: string[] = [];
        for (let r = hRow + 1; r <= ws.rowCount; r++) {
          const row = ws.getRow(r);
          const crudo = cellVal(row, ci.fecha);
          const date = excelDate(crudo);
          const amtIn = money(cellVal(row, ci.dep)), amtOut = money(cellVal(row, ci.ret));
          if (!date && (crudo === null || crudo === undefined || String(crudo).trim() === '')) continue;
          if (amtIn === 0 && amtOut === 0) continue;
          // [CB.76] Una fecha que no es de este periodo NO entra, y se DICE. Antes entraba (2027-08-06 en una hoja de
          // agosto, 01-ene en una de octubre) o se descartaba en silencio (el año 0206 que `excelDate` ya rechaza).
          if (!date || date < fechaMin || date >= fechaMax) { fueraDelPeriodo.push(date ?? String(crudo).slice(0, 20)); continue; }
          if (acct.banco_desde && date >= acct.banco_desde) { delBanco++; continue; }
          const M = String(cellVal(row, ci.m) ?? '').trim(), C = String(cellVal(row, ci.c) ?? '').trim(), S = String(cellVal(row, ci.s) ?? '').trim();
          const concept = String(cellVal(row, ci.prov) ?? '').replace(/\s+/g, ' ').trim();
          const bal = ci.saldo ? money(cellVal(row, ci.saldo)) : null;
          const catCode = classifyWith(compiled, M, C, concept);
          const cat = catMap.get(catCode);
          const catId = catCode === 'sin_clasificar' ? null : (cat ? cat.id : null);
          const group = catCode === 'sin_clasificar' ? 'sin_clasificar' : (cat ? cat.group : 'sin_clasificar');
          if (!catId) uncat++;
          (byGroup[group] ||= { in: 0, out: 0, n: 0 }); byGroup[group].in += amtIn; byGroup[group].out += amtOut; byGroup[group].n++;
          tin += amtIn; tout += amtOut; if (bal !== null) lastBal = bal;
          // Saldo inicial = saldo (running) tras el primer movimiento − su neto. Habilita el cuadre de saldos (CB.8).
          if (openingBal === null && bal !== null) openingBal = Math.round((bal - amtIn + amtOut) * 100) / 100;
          const contentKey = `${acct.account_label}|${period}|${date}|${M}|${C}|${concept}|${amtIn}|${amtOut}`;
          const occ = (seen.get(contentKey) || 0) + 1; seen.set(contentKey, occ);
          const clientUuid = crypto.createHash('sha1').update(`${contentKey}|${occ}`).digest('hex');
          rows.push({ tenant_id: tenantId, bank_account_id: acct.id, movement_date: date, category_id: catId,
            classified_by: 'rule', sync_source: syncSource, deleted_at: null,
            raw_type: M || null, raw_code: C || null, sucursal: S || null, concept: concept || null,
            amount_in: amtIn, amount_out: amtOut, running_balance: bal, client_uuid: clientUuid, source_file: sourceFile || null });
        }

        const [st] = await trx('finance.bank_statements')
          .insert({ tenant_id: tenantId, bank_account_id: acct.id, period,
            opening_balance: openingBal ?? 0, closing_balance: lastBal ?? 0,
            total_in: Math.round(tin * 100) / 100, total_out: Math.round(tout * 100) / 100,
            source_file: sourceFile || null, status: 'imported', imported_at: trx.fn.now(), imported_by: actor || null })
          .onConflict(['tenant_id', 'bank_account_id', 'period'])
          .merge(['opening_balance', 'closing_balance', 'total_in', 'total_out', 'source_file', 'imported_at', 'updated_at'])
          .returning('id');
        const statementId = (st as any).id;
        for (const r of rows) r.statement_id = statementId;
        for (let i = 0; i < rows.length; i += 500) {
          await trx('finance.bank_movements').insert(rows.slice(i, i + 500))
            .onConflict(['tenant_id', 'client_uuid'])
            // No pisa category_id/classified_by en re-import: preserva la reclasificación
            // manual y la clasificación previa. Para re-aplicar reglas → reclassifyAll().
            // `deleted_at`→null revive una fila que volvió a aparecer en el Sheet tras un
            // barrido; `sync_source` refleja que ahora la fuente es el Sheet.
            .merge(['statement_id', 'bank_account_id', 'movement_date', 'raw_type', 'raw_code',
              'sucursal', 'concept', 'amount_in', 'amount_out', 'running_balance', 'source_file',
              'sync_source', 'deleted_at', 'updated_at']);
        }

        grandIn += tin; grandOut += tout; grandUncat += uncat; grandRows += rows.length; grandFuera += fueraDelPeriodo.length;
        const notas = [
          ...(delBanco ? [`usa el banco desde ${acct.banco_desde}: ${delBanco} renglón(es) del libro no entraron`] : []),
          ...(fueraDelPeriodo.length ? [`fecha fuera del periodo: ${fueraDelPeriodo.length} renglón(es) no entraron (${Array.from(new Set(fueraDelPeriodo)).slice(0, 3).join(', ')})`] : []),
        ];
        perAccount.push({ sheet: ws.name, movs: rows.length, deposits: Math.round(tin), withdrawals: Math.round(tout), sin_clasificar: uncat,
          ...(fueraDelPeriodo.length ? { fuera_del_periodo: fueraDelPeriodo.length } : {}),
          ...(notas.length ? { note: notas.join(' · ') } : {}) });
      }

      // CB.33 — Barrido soft-delete (upload Y sheet). Marca deleted_at las filas del MISMO
      // origen (upload barre upload, sheet barre sheet), del periodo × cuentas presentes en
      // ESTE pull, que ya no fueron tocadas (updated_at < t0 = desaparecieron del workbook).
      // Excluye SIEMPRE los comprobantes (client_uuid 'whatsapp:%'): son captura manual que
      // no vive en el workbook. Antes el barrido solo corría para 'sheet' → un movimiento
      // borrado del workbook y recargado por CLI/upload quedaba huérfano y descuadraba contra
      // ContPAQi (caso enero: "Silvia" $36,547.82 + "Dep. Efectivo" $15,874.88 = $52,422.70).
      let swept = 0;
      if (processedAcctIds.size && t0) {
        swept = await trx('finance.bank_movements as bm')
          .whereIn('bm.statement_id', trx('finance.bank_statements').where({ period })
            .whereIn('bank_account_id', Array.from(processedAcctIds)).select('id'))
          .where('bm.sync_source', syncSource)
          .whereRaw("bm.client_uuid NOT LIKE 'whatsapp:%'")
          .whereNull('bm.deleted_at').where('bm.updated_at', '<', t0)
          .update({ deleted_at: trx.fn.now(), recon_status: 'ignored', updated_at: trx.fn.now() });
      }

      // [CB.75] En una cuenta que ya usa el banco en este periodo, el encabezado (saldos y totales) NO es el del Excel:
      // la carga de arriba lo acaba de pisar con lo que trae la hoja (sólo los días antes del banco). Se re-deriva de los
      // movimientos vivos, igual que al entrar una descarga.
      const [pa, pm] = period.split('-').map(Number);
      const finPeriodo = pm >= 12 ? `${pa + 1}-01-01` : `${pa}-${String(pm + 1).padStart(2, '0')}-01`;
      for (const a of Array.from(acctMap.values())) {
        if (processedAcctIds.has(a.id) && a.banco_desde && a.banco_desde < finPeriodo) await refrescarEncabezadosDelBanco(trx, a.id, [period]);
      }

      this.logger.log(`import banco periodo ${period} (${syncSource}): ${grandRows} movs, ${grandUncat} sin_clasificar, ${swept} borrados, ${grandFuera} fuera del periodo, por ${actor || '?'}`);
      // [CB.60b] Cierra el hueco de CB.53: la carga del libro también avisa, y la conciliación corre al confirmar.
      if (grandRows || swept) await avisarBancos(trx, { origen: 'libro', periodos: [period] });
      return { period, accounts: perAccount, byGroup, total: grandRows, deposits: grandIn, withdrawals: grandOut, sin_clasificar: grandUncat, swept, fuera_del_periodo: grandFuera };
    });

    // WS: avisa a /finanzas/bancos que el periodo cambió (feed/upload o sync del Sheet).
    this.emitBancos(tenantId, {
      action: syncSource === 'sheet' ? 'sheet_synced' : 'imported',
      period,
      detail: syncSource === 'sheet'
        ? `Sheet sincronizado: ${result.total} movimientos${result.swept ? ` · ${result.swept} borrados` : ''}`
        : `Estado de cuenta importado: ${result.total} movimientos`,
      count: result.total ?? null,
      actor: actor ?? null,
    });
    return result;
  }
}
