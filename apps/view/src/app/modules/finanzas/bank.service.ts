import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { JobAccepted } from './bancos-socket.service';

/** CB.2/CB.3 — cliente del tablero de conciliación bancaria (finance.bank_*). */

export interface BankAccount {
  id: string; bank: string; account_label: string; alias: string | null;
  kind: 'bank' | 'cash' | 'factoraje'; kepler_link: string | null; active: boolean;
  /** [CB.78] Cuenta contable 102xxx de ContPAQi enlazada (se edita en Configuración › Cuentas de banco). */
  contpaqi_cuenta?: string | null; contpaqi_cuenta_nombre?: string | null;
}

export interface MovementCategory {
  id: string; code: string; name: string; flow: 'in' | 'out' | 'both' | 'none';
  kepler_account: string | null; group_key: string; kepler_note: string | null;
  sort_order: number; active: boolean;
}

export interface BankStatement {
  id: string; bank_account_id: string; bank: string; account_label: string; alias: string | null;
  kind: string; opening_balance: number; closing_balance: number;
  total_in: number; total_out: number; source_file: string | null; status: string; imported_at: string | null;
}

export interface BankMovement {
  id: string; movement_date: string; bank: string; account_label: string; bank_account_id: string;
  category_id: string | null; category_code: string | null; category_name: string | null;
  group_key: string | null; kepler_account: string | null;
  raw_type: string | null; raw_code: string | null; sucursal: string | null; concept: string | null;
  amount_in: number; amount_out: number; running_balance: number | null; recon_status: string;
  kepler_doc_tipo?: string | null; kepler_doc_folio?: string | null;
  /**
   * [CB.64] La descarga del banco en la misma lista. 'libro' = renglón de Movimientos; 'descarga' = renglón de la
   * descarga que el libro no tiene (sin categoría ni conciliación). Opcionales: una API anterior no los manda.
   */
  fuente?: 'libro' | 'descarga';
  /** Del libro: 'trae' / 'no_trae' (dentro de un archivo subido) / 'es_descarga' (la cuenta ya usa el banco) / null = sin juicio. */
  en_descarga?: 'trae' | 'no_trae' | 'es_descarga' | null;
  /** De la descarga: por qué el libro no lo tiene. */
  motivo?: 'libro_no_llega' | 'libro_sin_ese_dia' | 'falta_en_libro' | null;
  referencia?: string | null; subido_en?: string | null; subido_por?: string | null;
  /** [CB.65] Sólo de la descarga: quién le puso la categoría (el libro no la tiene). `ninguna` = el texto no dice qué es. */
  categoria_por?: 'documento' | 'banco' | 'regla_del_libro' | 'deposito' | 'ninguna' | null;
}

/** [CB.64] Del mes y de la cuenta a la vista. null = el periodo no tiene descarga. */
export interface DescargaEnMovimientos { solo_descarga: number; no_trae: number; trae: number; }

export interface MovementsPage { total: number; rows: BankMovement[]; descarga?: DescargaEnMovimientos | null; }

export interface ConcentradoGroup { deposits: number; withdrawals: number; movs: number; }
export interface ConcentradoAccount {
  account_id: string; bank: string; account_label: string; alias: string | null; kind: string;
  groups: Record<string, ConcentradoGroup>; deposits: number; withdrawals: number; movs: number;
}
export interface Concentrado {
  period: string; accounts: ConcentradoAccount[];
  groupTotals: Record<string, ConcentradoGroup>; grand: ConcentradoGroup;
}

export interface ReconCash {
  bank_in: number; kepler_102_cargos: number; delta_in: number;
  bank_out: number; kepler_102_abonos: number; delta_out: number;
  kepler_source?: 'tesoreria' | 'contable';
}
// CB.35 — Control de ingresos: cada depósito clasificado por su fuente + excepciones.
export interface IngresosControlBucket { n: number; monto: number; }
export interface IngresosException { id: string; fecha: string; bank: string; account_label: string; monto: number; concept: string; }
// Desglose por cuenta: cuánto de los depósitos de esa cuenta explica Kepler (tesorería+cobranza=mayoreo)
// vs tienda (caja) vs sin explicar.
export interface IngresosControlCuenta {
  account_label: string | null; bank: string | null; bank_total: number; n: number;
  via_tesoreria: number; via_cobranza: number; via_caja: number; sin_explicar: number;
  kepler: number; retail: number;
  /** CB.47 — traspaso entre cuentas propias: dinero nuestro moviéndose, NO ingreso del negocio. */
  via_traspaso?: number; traspaso_sin_contraparte?: number; via_factoraje?: number;
  /** CB.46 — la fecha está fuera del periodo de su estado de cuenta; no se pudo buscar el origen. */
  fecha_invalida?: number;
}
/**
 * CB.46/47 — lo que NO se pudo medir se declara en su propio bucket, fuera de `explicado` y de
 * `sin_explicar`: un depósito con la fecha rota o un traspaso al que le falta la pata contraria
 * no es «un ingreso sin origen», y contarlo como tal llena la bandeja de falsos.
 */
export interface IngresosDeclarado {
  n: number; monto: number;
  items: { id: string; fecha: string; bank: string; account_label: string; monto: number; concept: string;
    raw_type?: string | null; desvio_meses?: number }[];
}
export interface IngresosControl {
  period: string; bank_total: number; bank_n: number;
  por_cuenta: IngresosControlCuenta[];
  via_tesoreria: IngresosControlBucket; via_cobranza: IngresosControlBucket; via_caja: IngresosControlBucket;
  via_traspaso?: IngresosControlBucket; via_factoraje?: IngresosControlBucket;
  traspaso_sin_contraparte?: IngresosDeclarado; fecha_invalida?: IngresosDeclarado;
  sin_explicar: IngresosControlBucket; explicado: number; cuadra: boolean; tol: number;
  /**
   * [CG.40] Con qué evidencia se calculó el veredicto. Una fuente muerta y una fuente sin
   * movimientos en el mes producen el mismo `sin_explicar`; sin esto no se distinguen.
   * `ultimo_dato` (sólo en `caja`) es lo que vuelve accionable el cero.
   */
  fuentes?: Record<string, { estado: 'consultado' | 'sin_fuente'; filas: number; ultimo_dato?: string | null }>;
  /** NO es «todo bien»: es «el veredicto se calculó con todas sus pruebas». */
  veredicto_completo?: boolean;
  exceptions: IngresosException[];
  fuga: { n: number; monto: number; items: { fecha: string; almacen: string; banco: string; monto: number }[] };
}
export interface ReconAccount { kepler_account: string; concept: string; bank: number; book: number; delta: number; }
export interface ReconFactoraje { compra: number; pago: number; total: number; }
export interface ReconCaja { ingresos: number; egresos: number; total: number; }
export interface Reconciliation {
  period: string; cash: ReconCash; accounts: ReconAccount[]; cobranza: number; sin_clasificar: number;
  factoraje?: ReconFactoraje; caja?: ReconCaja;
}

export interface MatchResult {
  period: string; bank_movements: number; matched: number; second_pass?: number; name_pass?: number; group_pass?: number; unmatched_bank: number;
  kepler_postings: number; unmatched_kepler: number; matched_amount: number; bank_amount: number; match_rate: number;
}

/** CB.8 — cuadre de saldos por cuenta. */
export interface BalanceRow {
  statement_id: string; bank: string; account_label: string; kind: string;
  opening: number; total_in: number; total_out: number; computed_closing: number; closing: number; delta: number;
  cuadra: boolean; sin_saldo: boolean;
  /** [BFU.0.1] De dónde sale el saldo y hasta qué día llega; `banco_hasta`: hasta dónde trae ya la descarga. Opcionales: una API vieja no los manda. */
  fuente?: 'banco' | 'libro'; banco_desde?: string | null; hasta?: string | null; banco_hasta?: string | null;
}
export interface Balances {
  period: string; accounts: BalanceRow[];
  traspasos: { entra: number; sale: number; delta: number };
  totals: { opening: number; total_in: number; total_out: number; closing: number; descuadre: number };
  cuentas_descuadradas: number; cuentas_sin_saldo: number;
}

export interface DiffTotal { count: number; amount: number; }
export interface Differences {
  period: string;
  bank_unmatched: { id: string; movement_date: string; amount_out: number; concept: string | null; raw_code: string | null; raw_type: string | null; category_name: string | null; group_key: string | null; kepler_account: string | null }[];
  kepler_unmatched: { doc_tipo: string; folio: string; fecha: string | null; importe: number; contraparte: string | null }[];
  bank_total: DiffTotal;
  kepler_total: DiffTotal;
}

/** CB.6 — regla de clasificación editable (finance.bank_classify_rules). */
export interface ClassifyRule {
  id: string; priority: number;
  match_type: string | null; match_code: string | null; match_concept: string | null;
  category_code: string; category_name: string | null; group_key: string | null;
  note: string | null; active: boolean;
}
/** CB.13 — cuenta del catálogo real de Kepler (finance.kepler_accounts). */
export interface KeplerAccount { cuenta: string; cuenta_nombre: string | null; cuenta_mayor: string; cuenta_mayor_nombre: string | null; es_mayor: boolean; }
export interface ReclassifyResult { scanned: number; changed: number; }
export interface SyncFindingsResult { pushed: number; inserted: number; skipped: number; }

/** CB.9 — diagnóstico "¿por qué no cuadra y qué falta?". */
export interface DiagnosticoEvidencia { label: string; monto?: number; count?: number; folio?: string; }
export interface DiagnosticoItem {
  tipo: string; severidad: 'warn' | 'bad'; importe: number;
  titulo: string; detalle: string; accion: string;
  evidencia?: DiagnosticoEvidencia[];
}
/**
 * CB.46 — Estado PERSISTIDO de la conciliación, para que el encabezado pueda decir en qué va
 * sin obligar a re-disparar el POST. `stale` = el estado de cuenta se re-importó después del
 * último match, así que el porcentaje describe un universo que ya cambió: se declara, no se
 * pinta de verde ni se omite.
 */
export interface ReconEstado {
  matched_amount: number; bank_amount: number; pct: number;
  last_match_at: string | null; last_import_at: string | null;
  /** [CB.79] Hay movimientos que el motor todavía no evaluó; `sin_evaluar` dice cuántos (el aviso los concilia solo). */
  stale: boolean; sin_evaluar?: number;
}
export interface Diagnostico {
  period: string; ingresos: number; egresos: number; neto: number; movimientos: number;
  cuadra: boolean; cuentas_ok: number; cuentas_total: number; total_descuadre: number;
  items: DiagnosticoItem[];
  /** Sin clasificar del MISMO universo que `movimientos` (incluye la caja general). */
  sin_clasificar_n?: number; sin_clasificar_monto?: number;
  /** `null` = la conciliación nunca corrió en este periodo. */
  recon_estado?: ReconEstado | null;
  /** `[CB.68]` Fecha del último movimiento cargado del periodo ('YYYY-MM-DD'): hasta dónde ve el cierre. `null` = sin movimientos. */
  movimientos_hasta?: string | null;
  /** `[BFU.7.6]`/`[BFU.4.5.6]` El motor de categoría y quién explica cada peso, sobre la descarga del banco del periodo. */
  cobertura_categoria?: CoberturaCategoria;
}

/** `[BFU.4.5.6]` Un área (departamento o grupo declarado) y lo que explica de sus movimientos del banco. */
export interface CoberturaPorArea {
  /** Código de `identity.departments`, o grupo: `otros` · `por_asignar` · `quien_captura` · `en_plazo` · `sin_motivo`. */
  area: string;
  nombre?: string;
  /** Quién responde por un grupo que no es un área (`otros`, `por_asignar` → `tesoreria`). */
  atiende: string | null;
  n: number; monto: number;
  sin_categoria: { n: number; monto: number };
  /** `null` = no medido: nunca se dibuja como cero. */
  explicado: { n: number; monto: number } | null;
  por_ligar: { n: number; monto: number } | null;
  /** De lo que falta ligar, con más de 5 días hábiles. */
  atrasados: number | null;
  /** Por qué falta ligar, el de más dinero primero. */
  motivos: { motivo: string; n: number; monto: number }[];
  /** `[BFU.4.5.12]` Sólo en la venta de tienda: por sucursal del corte (código de Kepler y nombre). */
  sucursales?: { sucursal: string; nombre?: string; n: number; monto: number }[];
}
/**
 * `[BFU.4.5.12]` Lo que entró (grupos = su ORIGEN: `venta_tienda`, `cobranza`, `traspaso`, `sin_documento:<lo que dice el
 * banco>`…) o lo que salió (grupos = el ÁREA que lo explica). Los grupos suman la dirección; las dos, el periodo.
 */
export interface CoberturaPorDireccion {
  n: number; monto: number;
  explicado: { n: number; monto: number } | null;
  por_ligar: { n: number; monto: number } | null;
  atrasados: number | null;
  grupos: CoberturaPorArea[];
}
export interface CoberturaCategoria {
  evaluados: number;
  suma_cuadra: boolean | null;
  por_area: CoberturaPorArea[];
  /** `null` = no medido. */
  explicado: { n: number; monto: number; por_ligar: { n: number; monto: number }; atrasados: number } | null;
  /** `[BFU.4.5.12]` `null` = algún renglón sin dirección: no se reparte. Ausente = API anterior. */
  entradas?: CoberturaPorDireccion | null;
  salidas?: CoberturaPorDireccion | null;
  /** `[BFU.4.5.13]` Lo que se movió entre tus cuentas (no es ingreso ni egreso). `null` como `entradas`. */
  entre_cuentas?: { entra: { n: number; monto: number }; sale: { n: number; monto: number } } | null;
}

/** CB.15.2 — Flujo de un movimiento (de dónde viene). */
export interface FlowChainRow {
  factura_folio: string | null; factura_fecha: string | null; orden_folio: string | null;
  recepcion_folio: string | null; pago_folio: string | null; pago_fecha: string | null;
  beneficiario: string | null; total: number; lead_days: number | null; pago_days: number | null; match_confidence: string | null;
}
export interface FlowDoc {
  doc_tipo: string; folio: string; fecha: string | null; importe: number; contraparte: string | null; forma?: string | null;
}
export interface MovementFlow {
  period: string;
  movement: {
    id: string; fecha: string; bank: string; account_label: string; concept: string | null;
    raw_type: string | null; raw_code: string | null; sucursal: string | null;
    categoria: string | null; grupo: string | null; kepler_account: string | null;
    es_retiro: boolean; monto: number; recon_status: string; kepler_folio: string | null;
  };
  tipo: 'pago' | 'deposito';
  proveedor: { nombre: string; banco_total_mes: number; banco_movs: number; kepler_total_mes: number; kepler_movs: number } | null;
  cadena: FlowChainRow[];
  cobranza: { kepler_movs: number; kepler_suma: number } | null;
  docs: FlowDoc[];
  nota: string;
}

/** CB.16 — Comparador lado a lado Excel ↔ Kepler. */
export interface SideExcelRow {
  id: string; fecha: string; cuenta: string; account_id: string; concepto: string | null; tipo: string | null;
  codigo: string | null; sucursal: string | null; grupo: string | null; categoria: string | null;
  kepler_account: string | null; entra: number; sale: number;
  recon_status: string; match_key: string | null;
}
export interface SideKeplerRow {
  doc_tipo: string; folio: string; fecha: string | null; cargo_abono: string;
  importe: number; contraparte: string | null; forma: string | null; bank_movement_id: string | null; match_key: string;
}

export interface ContpaqiLinkResult {
  linked: number; total: number;
  results: { bank: string; account_label: string; contpaqi_cuenta: string | null; contpaqi_cuenta_nombre: string | null }[];
}
/** CP.2 — cuenta contable de banco ContPAQi disponible para el selector de enlace manual. */
export interface ContpaqiBankAccount {
  cuenta: string; cuenta_nombre: string; movs: number; taken: boolean; taken_by: string | null;
}


/** CP.2 factoraje — compras factoradas del Excel por proveedor vs su CxP/costo en ContPAQi. */
export interface FactorajeRow {
  proveedor: string; excel_in: number; excel_out: number; movs: number;
  cxp_cuenta: string | null; cxp_nombre: string | null; cxp_saldo_ini: number; cxp_cargos: number; cxp_abonos: number;
  costo_cargos: number; costo_cuentas: number; match_score: number; matched: boolean;
}
export interface FactorajeCompare {
  period: string; proveedores: number; matched: number; rows: FactorajeRow[];
  totals: { excel_in: number; excel_out: number; costo_cargos: number };
}

export interface MovementsQuery {
  period?: string; account_id?: string; category_id?: string; group_key?: string;
  uncategorized?: boolean; recon_status?: string; search?: string; limit?: number; offset?: number;
  /** [CB.64] 'solo_descarga' | 'no_trae'. */
  contra_descarga?: string;
  /** [BFU.4.5.6] Sólo esa área (la misma regla que la cifra por área). */
  area?: string;
  /** [BFU.4.5.6] Sólo lo que falta ligar. */
  por_ligar?: boolean;
  /** [BFU.4.5.12] 'entra' | 'sale'. */
  direccion?: 'entra' | 'sale';
  /** [BFU.4.5.12] Sólo las entradas de ese origen. */
  origen?: string;
  /** [BFU.4.5.12] Sólo la venta de tienda de esa sucursal. */
  sucursal_venta?: string;
  /** [BFU.4.5.14] Sin lo que se movió entre tus cuentas (lo que suman «Total ingresos» y «Total egresos»). */
  de_fuera?: boolean;
  /**
   * [CB.62.18] El acceso directo: estos movimientos del libro, por su id. Cuando va, el servidor **no pide
   * periodo** — un id identifica el movimiento por sí solo, y exigir el mes abierto mataría el enlace en silencio.
   */
  movement_ids?: readonly string[];
}

/** CB.24 — Cuadre 3 vías (Workbook ↔ Kepler 102 ↔ ContPAQi). */
export interface ThreeWayRow {
  label: string; workbook: number; kepler: number; contpaqi: number;
  delta_wk: number; delta_wc: number; delta_kc: number; cuadra: boolean;
}
export interface ThreeWayAccount {
  bank: string; account_label: string; alias: string | null; linked: boolean;
  wb_in: number; wb_out: number; cp_in: number; cp_out: number;
  kep_in: number; kep_out: number; kep_has: boolean;
  delta_in: number; delta_out: number; delta_wk_in: number; delta_wk_out: number; cuadra: boolean;
  /** Hay al menos una fuente contra la cual comparar (Kepler con datos o ContPAQi enlazada). */
  comparable: boolean;
  /** Peor desviación contra el banco entre las fuentes disponibles, y de cuál viene. */
  worst_delta: number; worst_abs: number; worst_src: 'K' | 'C' | null;
  /**
   * [CB.85] De dónde sale «Banco»: la descarga del banco si su cuadre por saldos va de punta a punta, si no el libro de
   * Tesorería (`banco_motivo` dice por qué, cuando tiene una descarga que no cuadra). Opcionales: API anterior = libro.
   */
  banco_fuente?: 'descarga' | 'libro'; banco_desde?: string | null; banco_hasta?: string | null; banco_motivo?: string | null;
  /** [CB.85] Pólizas sin pareja en el banco cargado: no entran a cp_in/cp_out. */
  cp_sin_pareja_in?: number; cp_sin_pareja_out?: number;
}
/**
 * Frescura de una fuente en el periodo. `pct` es cobertura EN DÍAS (hasta qué día del mes
 * llegó la captura contra el día esperado), no participación sobre el total de movimientos.
 * [CP.8.89] Salvo ContPAQi con `casado_pct`: ahí `pct` y `stale` salen del DINERO del banco que
 * ya tiene póliza, porque sus pólizas agrupan y la fecha más alta no dice cuánto falta.
 */
export interface ThreeWaySource {
  movs: number; pct: number; last: string | null; stale: boolean; sin_datos?: boolean;
  days_covered: number; days_target: number;
  /** % del dinero del banco (cuentas enlazadas) con póliza en ContPAQi; `null` sin banco que casar. */
  casado_pct?: number | null;
  /** Lo que del banco todavía no tiene póliza. */
  sin_poliza?: { movs: number; monto: number } | null;
}
export interface ThreeWayCoverage {
  is_current_month: boolean;
  workbook: ThreeWaySource; kepler: ThreeWaySource; contpaqi: ThreeWaySource;
}
export interface ThreeWay {
  period: string; tolerance: number; cuadra: boolean;
  total: { ingresos: ThreeWayRow; egresos: ThreeWayRow };
  por_cuenta: ThreeWayAccount[];
  coverage: ThreeWayCoverage;
  kepler_movs: number; kepler_linked: number; kepler_por_cuenta: boolean; nota: string;
  /** [CB.82] Qué días se compararon. Ausente si el API todavía no lo manda: se trata como mes entero. */
  ventana?: ThreeWayVentana;
}

/**
 * [CB.82] La ventana del cuadre, por cuenta. Si el estado de cuenta de una cuenta va atrasado, sus tres
 * fuentes se comparan sólo hasta su último día (`cortes[cuenta]`) y lo posterior de Kepler y ContPAQi va
 * en `fuera`. `hasta` es el día común cuando todas las recortadas comparten uno (una sola carga).
 */
export interface ThreeWayVentana {
  desde: string; esperado: string; cortes: Record<string, string>;
  hasta: string | null; corte_min: string | null; dias_atras: number | null;
  /** El día de corte se cargó ese mismo día: puede venir incompleto. */
  dia_parcial?: boolean;
  /** [CB.85] El mes ya terminó (en el mes en curso ContPAQi entra sólo por pareja con el banco). */
  mes_cerrado?: boolean;
  /** [CB.85] Cuentas que usan la descarga del banco (desde/hasta), y por qué las que tienen descarga siguen con el libro. */
  banco?: { descarga: Record<string, { desde: string; hasta: string }>; libro_motivo: Record<string, string> };
  /** Kepler: posterior al último día del banco. [CB.85] ContPAQi: sin pareja en el banco cargado. */
  fuera: { kepler: { in: number; out: number; movs: number }; contpaqi: { in: number; out: number; movs: number } } | null;
}

/** CB.30 — Cheques en tránsito (gap de timing banco↔Kepler). */
export interface ChequeTransito {
  doc_tipo: string; folio: string; account_label: string; banco_nombre: string | null;
  importe: number; fecha: string; beneficiario: string | null;
  cobrado: boolean; fecha_cobro: string | null; lag_dias: number | null;
}
export interface ChequesTransito {
  period: string;
  total: { cheques_n: number; en_transito_n: number; en_transito_monto: number; cobrado_n: number; cobrado_monto: number };
  cheques: ChequeTransito[];
}

/** CB.33 — Drill 3 vías por cuenta a nivel movimiento. */
export type BankMovSource = 'workbook' | 'kepler' | 'contpaqi';
export interface BankMovDetail { source: BankMovSource; title: string; fields: { label: string; value: string | number | null }[] }
export type ReconStatus = 'casado' | 'traspaso' | 'factoraje' | 'fiscal' | 'partido' | 'sin_categoria' | 'sin_match';
export interface ThreeWayDetailExcel {
  /** [CB.85] `descarga`: renglón que sólo trae la descarga del banco (el libro no lo tiene). */
  id: string; source: 'workbook' | 'descarga'; key: string; fecha: string; concepto: string | null; codigo: string | null;
  dir: 'in' | 'out'; importe: number; kepler: boolean; contpaqi: boolean; recon: ReconStatus;
  kepler_importe: number | null; contpaqi_importe: number | null;
  kepler_doc: string | null; contpaqi_poliza: string | null;
  kepler_key: string | null; contpaqi_key: string | null;
  /** [CB.120.1] Quién escribió el documento de Kepler; `null` = sin documento o sin dato de su cabecera. */
  kepler_escribio?: QuienEscribioEnKepler | null;
  /** [CB.120.1] Cuándo se capturó en Kepler (`YYYY-MM-DD`). */
  kepler_capturado?: string | null;
}
/** [CB.120.1] Quién escribió un documento en Kepler: la Suite o una persona. */
export type QuienEscribioEnKepler = 'suite' | 'persona';
/** [CB.120.1] Cuántos documentos de Kepler del detalle escribió la Suite y cuántos una persona. `medida: false` = sin dato. */
export type AutoriaDelDetalle =
  | { medida: true; suite: number; persona: number; sin_dato: number; kepler_only_suite: number }
  | { medida: false; suite: null; persona: null; sin_dato: null; kepler_only_suite: null };
export interface ThreeWayDetail {
  period: string;
  account: { bank: string; account_label: string; contpaqi_cuenta: string | null; contpaqi_nombre: string | null; linked_cpq: boolean };
  excel: ThreeWayDetailExcel[];
  kepler_only: { source: 'kepler'; key: string; doc: string; fecha: string; importe: number; dir: string; concepto: string | null; metodo: string | null;
    /** CB.45 — null = huérfano real; con valor = el banco SÍ lo tiene, en otro periodo (desfase de corte). */
    casado_otro_periodo: { period: string; fecha_banco: string; concepto_banco: string | null; matched_by: string | null } | null;
    /** CB.50 — no existe NINGÚN depósito de este importe en la cuenta y el mes: el banco lo agrupó. */
    sin_importe_en_banco?: boolean;
    /**
     * CB.50 — por qué no casó, resuelto en el backend para que todas las vistas cuenten lo mismo.
     * `otro_periodo` y `banco_agrupa` están EXPLICADOS; sólo `sin_casar` es excepción a investigar.
     */
    motivo?: 'otro_periodo' | 'despues_del_banco' | 'banco_agrupa' | 'sin_casar';
    /** [CB.120.1] Quién escribió el documento y cuándo se capturó. */
    escribio?: QuienEscribioEnKepler | null; capturado?: string | null }[];
  contpaqi_only: { source: 'contpaqi'; key: string; poliza: string; fecha: string; importe: number; dir: string; concepto: string | null;
    /**
     * [CB.85] Sin pareja en el banco cargado mientras el banco no cubre el mes: su abono puede llegar después (ContPAQi
     * fecha el depósito antes que el banco). Queda fuera del cuadre; no es todavía una póliza sin banco.
     */
    sin_banco_cargado?: boolean }[];
  recon_totals: Record<ReconStatus, { n: number; monto: number }>;
  agg: { bank_in: number; kepler_in: number; bank_out: number; kepler_out: number; delta_in: number; delta_out: number };
  totals: { excel_n: number; excel_monto: number; excel_en_kepler: number; excel_en_contpaqi: number;
    sin_match_n: number; sin_match_monto: number;
    kepler_only_n: number; kepler_only_monto: number;
    kepler_only_otro_periodo_n: number; kepler_only_otro_periodo_monto: number;
    /** CB.50 — partición de `kepler_only`: los tres n suman `kepler_only_n`. */
    kepler_only_banco_agrupa_n?: number; kepler_only_banco_agrupa_monto?: number;
    kepler_only_sin_casar_n?: number; kepler_only_sin_casar_monto?: number;
    contpaqi_only_n: number; contpaqi_only_monto: number;
    kepler_only_despues_n?: number; kepler_only_despues_monto?: number;
    contpaqi_only_sin_banco_n?: number; contpaqi_only_sin_banco_monto?: number };
  /** [CB.82] Último día comparado de esta cuenta; `null` = el mes entero. */
  banco_hasta?: string | null;
  /** [CB.85] De dónde sale el banco de esta cuenta, desde qué día manda la descarga y por qué no, si no. */
  banco_fuente?: 'descarga' | 'libro'; banco_desde?: string | null; banco_motivo?: string | null;
  /** [CB.120.1] Quién escribió los documentos de Kepler del detalle. */
  autoria?: AutoriaDelDetalle;
}

export interface ThreeWayDailyRow {
  dia: string; bank_in: number; bank_out: number; kepler_in: number; kepler_out: number;
  delta_in: number; delta_out: number; cum_delta_in: number; cum_delta_out: number;
  n_bank: number; n_kepler: number; dup_n: number; dup_monto: number;
}
export interface ThreeWayDaily {
  period: string;
  account: { bank: string; account_label: string };
  days: ThreeWayDailyRow[];
  totals: { bank_in: number; kepler_in: number; bank_out: number; kepler_out: number; delta_in: number; delta_out: number; dup_n: number; dup_monto: number };
}

/** CB.23 — Sync del workbook maestro (Google Sheet vía export público). */
export interface SheetSyncConfig {
  id: string; sheet_id: string; period: string; active: boolean;
  last_hash: string | null; last_synced_at: string | null; last_rows: number | null;
  last_changed: number | null; last_error: string | null;
}
export interface SheetSyncRunResult {
  skipped: boolean; reason?: string; period: string;
  total?: number; swept?: number; sin_clasificar?: number;
}

/** [CB.58] La descarga de la banca: revisar (no escribe) → confirmar. Espejo de `estado-de-cuenta.service.ts`. */
export type ComoSeFijoLaCuenta = 'en_archivo' | 'saldo_continuo' | 'sin_testigo';
export interface RevisionEstadoBanco {
  banco: 'santander' | 'banorte' | 'bbva' | 'banbajio' | 'banamex';
  archivo: string | null; cuenta_en_archivo: string | null; cliente_en_archivo: string | null;
  cuenta: { id: string; alias: string } | null; como_se_fijo: ComoSeFijoLaCuenta | null;
  candidatas: { id: string; alias: string; saldo_conocido: number | null; coincide: boolean }[];
  desde: string | null; hasta: string | null;
  movimientos: number; nuevos: number; ya_cargados: number;
  saldo_inicial: number | null; saldo_final: number | null; total_abonos: number; total_cargos: number;
  cuadra: boolean; eslabones_rotos: number[]; totales_declarados_coinciden: boolean | null;
  no_leidos: { linea: number; motivo: string }[];
  motivos_bloqueo: string[]; puede_confirmar: boolean;
  ya_subido: { archivo_id: string; subido_el: string; subido_por: string | null } | null;
  /** [CB.100] Lo que no bloquea y hay que saber (p. ej. con qué se ancló el saldo del histórico de BBVA). Falta en una API anterior. */
  avisos?: string[];
}
export interface ArchivoEstadoBanco {
  id: string; bank: string; alias: string | null; account_label: string; file_name: string | null;
  /** [CB.64] Para abrir sus movimientos; falta en una API anterior (entonces la fila no abre nada). */
  bank_account_id?: string;
  date_from: string; date_to: string; lines_in_file: number; lines_new: number;
  opening_balance: number; closing_balance: number; total_in: number; total_out: number;
  balance_ok: boolean; declared_ok: boolean | null; account_check: ComoSeFijoLaCuenta;
  created_at: string; created_by: string | null;
  /** [BFU.1.3] Si se aceptó sin testigo y después lo probó la cadena de saldos: 'cadena'. Falta en una API anterior. */
  cuenta_probada?: 'en_archivo' | 'saldo_continuo' | 'cadena' | null;
}
/** La lista trae tope; `cuentas` no: es cada cuenta de banco activa y hasta dónde llega su descarga. */
export interface ArchivosDelBanco {
  archivos: ArchivoEstadoBanco[]; total: number; tope: number;
  /**
   * `hasta` = día del último movimiento (una cuenta quieta no avanza aunque se baje diario). `ultima_subida` = cuándo se
   * guardó su descarga más reciente (CB.63); falta en una API anterior, y entonces no se afirma qué está por subir.
   */
  cuentas: { id: string; bank: string; alias: string; hasta: string | null; ultima_subida?: string | null; archivos: number; sin_testigo: number; con_lector: boolean;
    /** [BFU.1.3] Aceptados sin testigo y probados después por la cadena de saldos; falta en una API anterior. */
    por_cadena?: number }[];
}

/** [CB.60] La descarga del banco contra el libro, por cuenta y día (`GET statement-files/contra-libro`). */
export type VeredictoDelDia = 'cuadra' | 'difiere' | 'sin_libro' | 'abierto';
export interface SueltoDelDia { id: string; fecha: string; lado: 'entra' | 'sale'; importe: number; concepto: string | null }
export interface DiaContraElLibro {
  fecha: string; veredicto: VeredictoDelDia; movimientos_banco: number; renglones_libro: number; pareados: number; fecha_distinta: number;
  cierre_banco: number | null; cierre_libro: number | null; solo_banco: SueltoDelDia[]; solo_libro: SueltoDelDia[];
  /** El último día del libro, subido antes de cerrarlo: le faltan renglones y no le sobra ninguno. */
  libro_a_medias?: boolean;
  /** Cómo cuadró: por el cierre del día, o por todos los saldos (cuando el cierre no se puede afirmar). */
  cuadre_por?: 'cierre' | 'saldos' | null;
}
/** [CB.60b] ¿Puede la cuenta dejar el libro? 10 días hábiles SEGUIDOS que cuadran (Edgar, 2026-11-11). */
export interface ListoParaBanco { dias_seguidos: number; requeridos: number; cumple: boolean; ultimo_que_cuadra: string | null; desde: string | null }
export interface CuentaContraElLibro {
  id: string; alias: string; desde: string | null; hasta: string | null; dias: DiaContraElLibro[];
  resumen: { cuadra: number; difiere: number; sin_libro: number; abierto: number; solo_banco: number; solo_libro: number; monto_solo_banco: number; monto_solo_libro: number };
  /** [CB.60b] Opcionales: una API anterior a CB.60b no los manda. Desde CB.73 ya no deciden nada: decide el cuadre. */
  listo_para_banco?: ListoParaBanco;
  /** [CB.60b] Desde qué día la cuenta usa el banco (`null` = sigue con el libro). Sólo se compara lo anterior. */
  banco_desde?: string | null;
  /** [CB.61] La sucursal sin el libro contra la S del libro, en el paralelo. */
  sucursales?: SucursalesAprendidas;
}
export interface ContraElLibro { desde: string; cuentas: CuentaContraElLibro[] }
export interface SucursalesAprendidas { con_sucursal_libro: number; deducidas: number; coinciden: number; sin_senal: number }

/**
 * [CB.73] El cuadre de la descarga de una cuenta (`GET statement-files/cuadre`): si sigue de punta a punta por saldos y
 * abre en el saldo con que la cuenta cerró antes. Es lo que decide «usar el banco». Espejo de `CuadreDeLaDescarga` en
 * `libs/finance/.../estado-de-cuenta/cuadre-de-la-descarga.ts`: si cambia allá, cambia aquí.
 */
export interface CuadreDeLaDescarga {
  desde: string | null; hasta: string | null; archivos: number;
  entrada: 'cuadra' | 'no_cuadra' | 'sin_testigo' | null;
  testigo: { fecha: string; saldo: number } | null; abre: number | null;
  rotura: { despues_de: string; antes_de: string; cierra: number; abre: number } | null;
  cuadra: boolean; motivo: string | null;
}
export interface CuentaEnCuadre { id: string; alias: string; banco_desde: string | null; cuadre: CuadreDeLaDescarga; sucursales: SucursalesAprendidas | null }
export interface CuadreDeCuentas { cuentas: CuentaEnCuadre[] }
/** [CB.60b] Lo que hizo «usar el banco» (`POST statement-files/usar-el-banco`). */
export interface UsoDelBanco {
  cuenta: string; desde: string; ya_estaba: boolean; llaves: number; libro_borrados: number;
  metidos: number; en_cero: number; sin_categoria: number; sin_sucursal: number;
  /** [BFU.2.5] Ligas pasadas al renglón del banco, y las que no tuvieron pareja. Faltan en una API anterior. */
  religados?: number; sin_religar?: { fecha: string; importe: number; lado: 'entra' | 'sale'; ligas: string[] }[];
}

/**
 * [CB.62] Las comisiones de la terminal que irían a Kepler (`GET comisiones-kepler`, sólo lee). Espejo de
 * `PropuestaComisiones` en `libs/finance/.../comisiones-kepler.query.ts`: si cambia allá, cambia aquí.
 */
export type EstadoDiaComision = 'lista' | 'ya_en_kepler' | 'parcial' | 'rechazada';
export interface CargoComision {
  id: string; cuenta: string; concepto: string; fecha: string; importe: number; tipo: 'comision' | 'iva';
  kepler_pago: string | null; kepler_sucursal: string | null; kepler_gasto: string | null;
  /** `[CB.62.48]` Quién escribió ese gasto: `true` la Suite, `false` Finanzas, `null` no hay. */
  kepler_gasto_propio: boolean | null;
  /** Centavos que Finanzas capturó de más (+) o de menos (−) contra el banco; 0 = exacto, null = sin pago. */
  kepler_ajuste_centavos: number | null;
  /** `[CB.62.9]` La terminal y la clase de tarjeta del bloque. `null` en un cargo huérfano (no tiene bloque). */
  terminal: string | null; clase: string | null;
  /** Con qué documento de Kepler quedó casado en la conciliación (`X-D-26 0000250`); `null` = todavía con ninguno. */
  conciliado_con: string | null;
  /** `true` = casado con SU pago · `false` = casado con otro documento · `null` = sin casar. */
  conciliado_con_su_pago: boolean | null;
  /**
   * `[CB.62.18]` El renglón de este cargo en el libro de bancos, para poder **abrirlo** en vez de buscarlo.
   * `null` = la descarga lo trae y el libro todavía no: no hay a dónde ir, y el enlace no se ofrece.
   */
  movimiento_id: string | null;
}
/** Lo que se escribiría en Kepler: sólo lo que la pantalla muestra del plan (renglones del gasto y pólizas). */
export interface PlanComision {
  total: number; iva: number;
  gasto: { kdm6: { c7: number; c11: number }[]; poliza: { tipo: string; fecha: string; renglones: { c3: string; c4: 'C' | 'A'; c5: number }[] } };
  pagos: { cargo: string; poliza: { fecha: string } }[];
}
export interface DiaComision {
  sucursal: string; dia_venta: string; origen: 'deposito' | 'terminal'; acreedor: string; banco: string; estado: EstadoDiaComision; motivos: string[];
  total: number; iva: number; cargos: CargoComision[]; plan: PlanComision | null;
  /** `[CB.62.9]` Lo que el banco depositó ese día por esas terminales. `null` = no se pudo medir, nunca cero. */
  venta: number | null;
}
export interface BloqueComisionPorRevisar {
  deposito: { id: string; cuenta: string; banco: string; fecha: string; importe: number };
  cargos: CargoComision[]; motivo: string; espera: boolean;
}
/**
 * `[CB.62.41]` **El latido de UN trabajo del motor que escribe solo.** Espejo de `LatidoDelMotor` en
 * `libs/finance/.../comisiones-kepler.motor.ts`.
 *
 * ⛔ `medido: false` es **nunca corrió** (o no se pudo leer el latido), que NO es lo mismo que «corrió y
 * no escribió». Y `escritos: 0` con `ok: true` tampoco basta para saber cuál de los dos pasó: eso lo dice
 * la `nota`, y por eso viaja.
 */
export interface LatidoDelMotor {
  medido: boolean; ultima: string | null; ok: boolean; escritos: number; nota: string | null; error: string | null;
}
/** Los dos trabajos del motor: el que escribe los días y el que termina los gastos que capturó Finanzas. */
export interface MotorDeComisiones { escribir: LatidoDelMotor; terminar: LatidoDelMotor; }

export interface PropuestaComisiones {
  medido: boolean; motivo: string | null; desde: string; hasta: string;
  descarga: { hasta: string | null; subida_en: string | null };
  dias: DiaComision[]; por_revisar: BloqueComisionPorRevisar[]; huerfanos: CargoComision[];
  resumen: { cargos: number; listos: number; ya_en_kepler: number; gasto_capturado_sin_pago: number; esperando_sucursal: number; por_revisar: number; monto_listo: number };
  /** `[CB.62.41]` Quién hace el trabajo y cuándo lo hizo. Desde que no hay botones, es lo que lo dice. */
  motor: MotorDeComisiones;
}

/**
 * `[CB.62.4]` Lo que pasó con CADA día al generar en Kepler. ⛔ **Nunca es binario**: un lote donde tres días
 * se escribieron y dos no, se reporta como tres y dos, con el motivo de cada uno (§3d «fallos parciales»).
 * `apagado` NO cuenta como intento: el día sigue esperando a que enciendan su dial.
 */
export type ResultadoDiaComision =
  | { estado: 'escrito'; llave: string; sucursal: string; dia_venta: string; solicitud: string; gasto: string; pagos: { cargo: string; folio: string }[]; total: number }
  | { estado: 'ya_estaba'; llave: string; sucursal: string; dia_venta: string; solicitud: string; nota: string }
  | { estado: 'apagado'; llave: string; sucursal: string; dia_venta: string; motivo: string }
  | { estado: 'rechazado'; llave: string; sucursal: string; dia_venta: string; motivo: string }
  /** El COMMIT salió y la respuesta no volvió. ⛔ No se reintenta sin buscar antes los documentos en Kepler. */
  | { estado: 'en_duda'; llave: string; sucursal: string; dia_venta: string; motivo: string };

export interface ResultadoGeneracionComisiones {
  candidatos: number; escritos: number; resultados: ResultadoDiaComision[]; propuesta: PropuestaComisiones;
}

/**
 * `[CB.62.11b]` Lo que pasó con cada gasto de **Finanzas** que la Suite puede terminar.
 * `en_seco` es la corrida del canario: decidió y no escribió nada.
 */
export interface ResultadoGastoDeFinanzas {
  estado: 'escrito' | 'en_seco' | 'apagado' | 'rechazado';
  llave: string;
  sucursal: string;
  dia_venta: string;
  gasto: string;
  /** En `escrito`, un renglón por pago; en `en_seco`, cuántos serían. */
  pagos?: number | { cargo: string; folio: string }[];
  total?: number;
  motivo?: string;
}
export interface ResultadoTerminarFinanzas {
  candidatos: number; escritos: number; dry_run: boolean; resultados: ResultadoGastoDeFinanzas[];
}

@Injectable({ providedIn: 'root' })
export class BankService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/bank`;

  accounts(): Observable<BankAccount[]> { return this.http.get<BankAccount[]>(`${this.base}/accounts`); }
  categories(): Observable<MovementCategory[]> { return this.http.get<MovementCategory[]>(`${this.base}/categories`); }
  periods(): Observable<string[]> { return this.http.get<string[]>(`${this.base}/periods`); }
  statements(period: string): Observable<BankStatement[]> { return this.http.get<BankStatement[]>(`${this.base}/statements?period=${encodeURIComponent(period)}`); }
  concentrado(period: string): Observable<Concentrado> { return this.http.get<Concentrado>(`${this.base}/concentrado?period=${encodeURIComponent(period)}`); }
  reconciliation(period: string): Observable<Reconciliation> { return this.http.get<Reconciliation>(`${this.base}/reconciliation?period=${encodeURIComponent(period)}`); }
  balances(period: string): Observable<Balances> { return this.http.get<Balances>(`${this.base}/balances?period=${encodeURIComponent(period)}`); }
  diagnostico(period: string): Observable<Diagnostico> { return this.http.get<Diagnostico>(`${this.base}/diagnostico?period=${encodeURIComponent(period)}`); }
  keplerAccounts(search: string): Observable<KeplerAccount[]> { return this.http.get<KeplerAccount[]>(`${this.base}/kepler-accounts?search=${encodeURIComponent(search || '')}`); }

  movements(q: MovementsQuery): Observable<MovementsPage> {
    const p = new URLSearchParams();
    if (q.period) p.set('period', q.period);
    if (q.account_id) p.set('account_id', q.account_id);
    if (q.category_id) p.set('category_id', q.category_id);
    if (q.group_key) p.set('group_key', q.group_key);
    if (q.uncategorized) p.set('uncategorized', 'true');
    if (q.recon_status) p.set('recon_status', q.recon_status);
    if (q.search) p.set('search', q.search);
    if (q.limit != null) p.set('limit', String(q.limit));
    if (q.offset != null) p.set('offset', String(q.offset));
    if (q.contra_descarga) p.set('contra_descarga', q.contra_descarga);
    if (q.area) p.set('area', q.area);
    if (q.por_ligar) p.set('por_ligar', 'true');
    if (q.direccion) p.set('direccion', q.direccion);
    if (q.origen) p.set('origen', q.origen);
    if (q.sucursal_venta) p.set('sucursal_venta', q.sucursal_venta);
    if (q.de_fuera) p.set('de_fuera', 'true');
    if (q.movement_ids?.length) p.set('movement_ids', q.movement_ids.join(','));
    return this.http.get<MovementsPage>(`${this.base}/movements?${p.toString()}`);
  }

  movementFlow(id: string): Observable<MovementFlow> {
    return this.http.get<MovementFlow>(`${this.base}/movements/${id}/flow`);
  }

  // ── CP.2 (Fase CP) — enlace de cuentas con ContPAQi (Configuración) y factoraje. La comparación banco ↔ ContPAQi
  //    vive en el Cuadre 3 vías ([CB.78]). ──
  linkContpaqi(): Observable<ContpaqiLinkResult> {
    return this.http.post<ContpaqiLinkResult>(`${this.base}/contpaqi/link`, {});
  }
  contpaqiAccounts(): Observable<ContpaqiBankAccount[]> {
    return this.http.get<ContpaqiBankAccount[]>(`${this.base}/contpaqi-accounts`);
  }
  factorajeCompare(period: string): Observable<FactorajeCompare> {
    return this.http.get<FactorajeCompare>(`${this.base}/factoraje-compare?period=${encodeURIComponent(period)}`);
  }
  manualLinkContpaqi(bankAccountId: string, contpaqiCuenta: string | null): Observable<unknown> {
    return this.http.post(`${this.base}/contpaqi/manual-link`, { bank_account_id: bankAccountId, contpaqi_cuenta: contpaqiCuenta });
  }

  reclassify(id: string, categoryId: string | null): Observable<unknown> {
    return this.http.patch(`${this.base}/movements/${id}/category`, { category_id: categoryId });
  }

  /**
   * COMM-P0 — 202: el resultado (MatchResult) llega por WS `finance_job`
   * (name `bank-match`). `?sync=true` sigue existiendo para CLI/smokes.
   */
  runMatch(period: string): Observable<JobAccepted> {
    return this.http.post<JobAccepted>(`${this.base}/match`, { period });
  }
  differences(period: string): Observable<Differences> {
    return this.http.get<Differences>(`${this.base}/differences?period=${encodeURIComponent(period)}`);
  }
  ingresosControl(period: string): Observable<IngresosControl> {
    return this.http.get<IngresosControl>(`${this.base}/ingresos-control?period=${encodeURIComponent(period)}`);
  }
  /** COMM-P0 — 202: SyncFindingsResult llega por WS (`bank-findings-sync`). */
  syncFindings(period: string): Observable<JobAccepted> {
    return this.http.post<JobAccepted>(`${this.base}/findings/sync`, { period });
  }

  /**
   * COMM-P0 — 202: ImportResult llega por WS (`bank-import`). Un workbook de
   * ~6.5k movimientos se pasaba de los 60 s de nginx y el navegador veía 504.
   */
  importWorkbook(fileBase64: string, period: string, sourceFile: string): Observable<JobAccepted> {
    return this.http.post<JobAccepted>(`${this.base}/import`, { file_base64: fileBase64, period, source_file: sourceFile });
  }

  /**
   * [CB.62] Las comisiones de la terminal que irían a Kepler, de los últimos `dias` de la descarga, **con el
   * latido del motor que las escribe solo**. Sólo lee.
   *
   * ⛔⛔ `[CB.62.41]` (D6, Edgar 2026-12-07: *«que todo sea 100 % automático»*) **Acá había otras dos llamadas
   * —`generarComisionesKepler` y `terminarComisionesDeFinanzas`— y se retiraron junto con sus endpoints.** No
   * agregaban nada: corrían lo mismo que el oyente de la conciliación corre con cada descarga del banco.
   * Medido en prod ese día a las 10:01, con los dos motores vivos: `0/13 escritos` y `0/34 terminados`.
   * Un botón que corre lo que ya corrió hace minutos no es una capacidad, es una promesa falsa.
   */
  comisionesKepler(dias?: number): Observable<PropuestaComisiones> {
    return this.http.get<PropuestaComisiones>(`${this.base}/comisiones-kepler${dias ? `?dias=${dias}` : ''}`);
  }

  // ── CB.58/CB.59 La descarga del banco ──
  archivosDelBanco(): Observable<ArchivosDelBanco> {
    return this.http.get<ArchivosDelBanco>(`${this.base}/statement-files`);
  }
  contraElLibro(): Observable<ContraElLibro> {
    return this.http.get<ContraElLibro>(`${this.base}/statement-files/contra-libro`);
  }
  /** [CB.73] Cada cuenta de banco activa con el cuadre de su descarga: lo que decide «usar el banco». Sólo lee. */
  cuadre(): Observable<CuadreDeCuentas> {
    return this.http.get<CuadreDeCuentas>(`${this.base}/statement-files/cuadre`);
  }
  /** [CB.60b][CB.73] La cuenta deja el libro: si su descarga cuadra, sus movimientos salen del banco desde el primer día de la descarga. */
  usarElBanco(bankAccountId: string): Observable<UsoDelBanco> {
    return this.http.post<UsoDelBanco>(`${this.base}/statement-files/usar-el-banco`, { bank_account_id: bankAccountId });
  }
  revisarEstadoBanco(fileBase64: string, fileName: string, bankAccountId?: string | null): Observable<RevisionEstadoBanco> {
    return this.http.post<RevisionEstadoBanco>(`${this.base}/statement-files/preview`, { file_base64: fileBase64, file_name: fileName, bank_account_id: bankAccountId || undefined });
  }
  confirmarEstadoBanco(fileBase64: string, fileName: string, bankAccountId?: string | null, aceptarSinTestigo = false): Observable<RevisionEstadoBanco & { archivo_id: string; ya_existia: boolean }> {
    return this.http.post<RevisionEstadoBanco & { archivo_id: string; ya_existia: boolean }>(`${this.base}/statement-files`, { file_base64: fileBase64, file_name: fileName, bank_account_id: bankAccountId || undefined, aceptar_sin_testigo: aceptarSinTestigo || undefined });
  }

  // ── CB.6 Admin ──
  createAccount(body: Partial<BankAccount>): Observable<BankAccount> { return this.http.post<BankAccount>(`${this.base}/accounts`, body); }
  updateAccount(id: string, body: Partial<BankAccount>): Observable<BankAccount> { return this.http.patch<BankAccount>(`${this.base}/accounts/${id}`, body); }
  createCategory(body: Partial<MovementCategory>): Observable<MovementCategory> { return this.http.post<MovementCategory>(`${this.base}/categories`, body); }
  updateCategory(id: string, body: Partial<MovementCategory>): Observable<MovementCategory> { return this.http.patch<MovementCategory>(`${this.base}/categories/${id}`, body); }

  rules(): Observable<ClassifyRule[]> { return this.http.get<ClassifyRule[]>(`${this.base}/rules`); }
  createRule(body: Partial<ClassifyRule>): Observable<ClassifyRule> { return this.http.post<ClassifyRule>(`${this.base}/rules`, body); }
  updateRule(id: string, body: Partial<ClassifyRule>): Observable<ClassifyRule> { return this.http.patch<ClassifyRule>(`${this.base}/rules/${id}`, body); }
  deleteRule(id: string): Observable<unknown> { return this.http.delete(`${this.base}/rules/${id}`); }
  /** COMM-P0 — 202: ReclassifyResult llega por WS (`bank-reclassify`). */
  reclassifyAll(period?: string): Observable<JobAccepted> { return this.http.post<JobAccepted>(`${this.base}/reclassify`, { period }); }

  // ── CB.24 — Cuadre 3 vías ──
  threeWay(period: string): Observable<ThreeWay> {
    return this.http.get<ThreeWay>(`${this.base}/three-way?period=${encodeURIComponent(period)}`);
  }
  threeWayDetail(period: string, accountLabel: string): Observable<ThreeWayDetail> {
    return this.http.get<ThreeWayDetail>(`${this.base}/three-way-detail?period=${encodeURIComponent(period)}&account_label=${encodeURIComponent(accountLabel)}`);
  }
  /** CB.42 — conciliación por día de una cuenta (banco vs Kepler + Δ acumulado + duplicados). */
  threeWayDaily(period: string, accountLabel: string): Observable<ThreeWayDaily> {
    return this.http.get<ThreeWayDaily>(`${this.base}/three-way-daily?period=${encodeURIComponent(period)}&account_label=${encodeURIComponent(accountLabel)}`);
  }
  /** CB.40 — detalle completo de un movimiento del cuadre (click en el drill). */
  bankMovement(source: BankMovSource, key: string): Observable<BankMovDetail> {
    return this.http.get<BankMovDetail>(`${this.base}/movement?source=${source}&key=${encodeURIComponent(key)}`);
  }
  chequesTransito(period: string): Observable<ChequesTransito> {
    return this.http.get<ChequesTransito>(`${this.base}/cheques-transito?period=${encodeURIComponent(period)}`);
  }

  // ── CB.23 — Sync del workbook maestro (Google Sheet) ──
  sheetSyncConfig(): Observable<SheetSyncConfig | null> {
    return this.http.get<SheetSyncConfig | null>(`${this.base}/sheet-sync/config`);
  }
  sheetSyncUpdate(body: { sheet_id?: string; period?: string; active?: boolean }): Observable<SheetSyncConfig> {
    return this.http.patch<SheetSyncConfig>(`${this.base}/sheet-sync/config`, body);
  }
  /** COMM-P0 — 202: SheetSyncRunResult llega por WS (`bank-sheet-sync`). */
  sheetSyncRun(): Observable<JobAccepted> {
    return this.http.post<JobAccepted>(`${this.base}/sheet-sync/run`, {});
  }
}

export interface ImportResult {
  period: string;
  accounts: { sheet: string; movs?: number; deposits?: number; withdrawals?: number; sin_clasificar?: number; note?: string; fuera_del_periodo?: number }[];
  total: number; deposits: number; withdrawals: number; sin_clasificar: number;
  /** [CB.77] Movimientos del periodo marcados borrados por no venir en el archivo (el reemplazo). */
  swept?: number;
  /** [CB.76] Renglones que no entraron por tener una fecha a más de 10 días del mes. */
  fuera_del_periodo?: number;
}
