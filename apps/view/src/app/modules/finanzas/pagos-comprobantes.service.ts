import type { ResultadoComprobanteCalendario, ResultadoComprobanteDelRenglon } from '@megadulces/contracts/finance/validacion-pago';
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import type { CoincidenciasPago } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * CC (extensión) — cliente de Comprobantes de Pago a Proveedor. Lista los pagos de
 * Kepler (transferencia XD2601 + cheque XD2501) y les adjunta el comprobante
 * (imagen/PDF) con OCR. No escribe a Kepler.
 */

export type ProofStatus = 'recibido' | 'validado' | 'rechazado';

export interface PagoRow {
  sucursal: string;
  folio: string;
  doc_prefix: string;            // XD2601 (transferencia) | XD2501 (cheque)
  metodo_pago: string | null;    // el TIPO DE DOCUMENTO de Kepler (c31), NO el medio real
  /**
   * [PP.9] De dónde SALIÓ el dinero: 'caja' | 'banco' | 'puente' | 'sin_declarar' | 'no_resuelve'.
   * No es lo mismo que `metodo_pago`: 2,684 pagos por $52.27M tienen método "transferencia" y
   * salieron en efectivo de la caja general. Opcional porque la columna la agrega una migración.
   */
  medio_pago?: string | null;
  /** Nombre de la cuenta de tesorería (ej. "CAJA GENERAL", "BBVA 5712"). */
  cuenta_tesoreria?: string | null;
  /**
   * `[TP.19.3]` **De qué día del Calendario de pagos salió este pago** (O3), si es que salió de
   * ahí. `null` es un estado legítimo y hoy el más común: casi ningún pago nació en el Calendario.
   * Opcional porque el servidor sólo lo incluye cuando su migración está aplicada.
   */
  origen_calendario?: { folio: string; fecha: string | null; lote: string | null } | null;
  pago_date: string | null;
  proveedor_code: string | null;
  proveedor_nombre: string | null;
  proveedor_rfc: string | null;
  concepto: string | null;
  monto: number;
  deposits: number;
  deposit_id: string | null;
  deposit_status: ProofStatus | null;
  monto_match: boolean;
  cuenta_ajena?: boolean; // el pago salió de una cuenta NO propia
  ref_dup?: boolean;      // la clave de rastreo aparece en otro pago
  alerta?: boolean;
  /** `[PC.6]` Banco/fecha/monto/proveedor del comprobante más reciente vs el pago. NULL = sin evaluar. */
  coincidencias?: CoincidenciasPago | null;
  /** `[PC.6]` El comprobante más reciente lo validó el sistema (cuatro coincidencias), no una persona. */
  auto_validado?: boolean;
}

export interface PagosReport {
  kpis: { pagos: number; con_comprobante: number; validados: number; monto_pendiente: number; cuentas_ajenas?: number; refs_duplicadas?: number;
    /** `[PC.6]` */ auto_validados?: number; con_diferencias?: number };
  rows: PagoRow[];
  /** `[PC.8]` Cuánto tardó cada consulta del servidor (también en el encabezado Server-Timing). */
  tiempos_ms?: { duplicados: number; filas: number; kpis: number; total: number };
}

/** Campos del OCR de un comprobante de PAGO A PROVEEDOR (transferencia saliente). */
export interface DepositOcr {
  monto: number | null;
  fecha: string | null;
  concepto: string | null;       // "Concepto de pago" = folio(s) de factura (F 451)
  cuenta_origen: string | null;  // cuenta de retiro (nuestra)
  cuenta_destino: string | null; // cuenta del proveedor
  beneficiario: string | null;   // proveedor que recibe
  clave_rastreo: string | null;
  banco_destino: string | null;
  metodo: string | null;
  ocr_status: string;
  /** Hash de la hoja. Vuelve al adjuntar para que el servidor recupere ESTA lectura
   *  y no le crea al request. */
  sha256?: string;
}

export interface ProofFile { role: string; url: string; public_id?: string; kind?: string; name?: string; ocr_monto?: number | null; sha256?: string; }

/** Un cargo del estado de cuenta (finance.bank_movements, amount_out). */
export interface BankMovementMatch {
  id: string; movement_date: string; amount_out: number; concept: string | null;
  bank: string; account_label: string;
  match_type?: string; matched_by?: string | null; matched_at?: string; kepler_amount?: number | null;
}
export interface BankMatch {
  conciliado: boolean;
  estado: 'confirmado' | 'multiple' | 'sin_match' | 'sin_dato';
  matched: BankMovementMatch[];
  candidatos: BankMovementMatch[];
}

/** Una evidencia adjunta (con sus archivos + OCR + estado) — devuelta por detail(). */
export interface ProofDeposit {
  id: string;
  files: ProofFile[];
  ocr_monto: number | null;
  ocr_fecha: string | null;
  ocr_banco: string | null;
  ocr_cuenta_dest: string | null;
  ocr_cuenta_origen: string | null;
  ocr_concepto: string | null;
  ocr_referencia: string | null;
  ocr_ordenante: string | null;
  ocr_metodo: string | null;
  ocr_status: string;
  monto_match: boolean | null;
  cuenta_propia?: boolean | null;
  ref_duplicada?: boolean;
  ref_otros?: string[];
  banco?: BankMatch;
  status: ProofStatus;
  comentarios: string | null;
  validated_by: string | null;
  validated_at: string | null;
  motivo_rechazo: string | null;
  created_by: string | null;
  created_at: string;
  /** `[PC.6]` */
  coincidencias?: CoincidenciasPago | null;
  auto_validado?: boolean;
  lectura_verificada?: boolean | null;
}

/** Un pago candidato para ligar (ficha-first). */
export interface PagoCandidate {
  sucursal: string; folio: string; doc_prefix: string; metodo_pago: string | null;
  pago_date: string | null; proveedor_code: string | null; proveedor_nombre: string | null;
  proveedor_rfc: string | null; concepto: string | null; monto: number;
  deposits: number; concepto_match?: boolean;
  /** `[PC.5]` El día del pago como texto `YYYY-MM-DD` (no se corre por zona horaria). */
  pago_dia?: string | null;
  /** `[PC.5]` Cuenta propia de la que salió el pago según Kepler (`kdm1.c45` ⋈ `kdb1`). */
  clave_banco?: string | null; banco_nombre?: string | null; account_label?: string | null;
}

/** Nota de crédito / devolución de compra (X-D-55/X-D-40) que explica el delta factura vs pago. */
export interface RelatedAdjustment {
  doctype: string;              // XD55 (nota crédito) | XD40 (devolución)
  adjustment_date: string | null;
  factura_ref: string | null;
  motivo: string | null;
  categoria: string | null;
  monto: number;
  factura_match: boolean;       // la factura de la nota coincide con el concepto del pago
}
export interface RelatedAdjustments {
  rows: RelatedAdjustment[];
  total_monto: number;
  total_factura: number;        // suma de las notas que ligan a la(s) factura(s) del pago
  deep_link_q: string | null;   // término para /compras/descuentos?q=
}

export interface PagoDetail {
  pago: {
    sucursal: string; folio: string; doc_prefix?: string; metodo_pago?: string | null;
    pago_date: string | null; proveedor_code: string | null; proveedor_nombre: string | null;
    proveedor_rfc: string | null; concepto: string | null; monto: number;
  };
  deposits: ProofDeposit[];
  adjustments?: RelatedAdjustments;
}

export interface AttachPayment {
  sucursal: string;
  folio: string;
  doc_prefix?: string;
  files: ProofFile[];
  ocr?: Partial<DepositOcr>;
  comentarios?: string;
}

/** Lo que responde `/attach`. Con `[PC.6]`, `status` puede volver ya `validado` (lo validó el sistema). */
export interface AttachResult {
  id: string; sucursal: string; folio: string; status: string; monto_match: boolean;
  cuenta_propia?: boolean | null; ref_duplicada?: boolean; ref_otros?: string[];
  coincidencias?: CoincidenciasPago; auto_validado?: boolean; diferencias?: string[]; motivo_no_automatico?: string | null;
}

/**
 * `[AT.1]` Lo que devuelve una pasada de relectura. `no_relegibles` viene **desglosado** a
 * propósito: «3 no se pudieron releer» no se arregla igual si son archivos que no están en el
 * bucket, tipos que el lector no entiende o documentos de verdad ilegibles.
 */
export interface RelecturaResult {
  revisados: number;
  releidos: number;
  cambiaron: number;
  clasificados: number;
  validados: number;
  no_relegibles: { sin_hoja: number; sin_archivo: number; tipo_no_leible: number; ilegible: number };
  errores: string[];
  ms: number;
}

@Injectable({ providedIn: 'root' })
export class PagosComprobantesService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/supplier-payments`;

  list(q: { estado?: string; from?: string; to?: string; search?: string; metodo?: string; medio?: string; alertas?: string } = {}): Observable<PagosReport> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(q)) if (v) params = params.set(k, String(v));
    return this.http.get<PagosReport>(this.base, { params });
  }
  /** Detalle del pago + sus comprobantes adjuntos (archivos + OCR + estado). */
  detail(sucursal: string, folio: string, doc_prefix?: string): Observable<PagoDetail> {
    let params = new HttpParams();
    if (doc_prefix) params = params.set('doc_prefix', doc_prefix);
    return this.http.get<PagoDetail>(`${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}`, { params });
  }
  /** Corre OCR — `comprobante` (PDF pago) o `gasto` (foto factura → total). Preview. */
  ocr(file_base64: string, role?: string): Observable<DepositOcr> {
    return this.http.post<DepositOcr>(`${this.base}/ocr`, { file_base64, role });
  }
  /** Ficha-first: busca el pago por monto + fecha + concepto (folio de factura). */
  matchPago(monto: number | null | undefined, fecha: string | null | undefined, concepto: string | null | undefined): Observable<{ pagos: PagoCandidate[] }> {
    return this.http.post<{ pagos: PagoCandidate[] }>(`${this.base}/match-pago`, { monto, fecha, concepto });
  }
  /**
   * `[PGP.130]` El comprobante de una transferencia del Calendario: el servidor lo lee, lo casa con su pago y, si casa
   * solo, lo da por pagado (la Suite lo registra en Kepler). Devuelve la lectura para seguir con Kepler si no casa.
   */
  calendario(file_base64: string): Observable<ResultadoComprobanteCalendario> {
    return this.http.post<ResultadoComprobanteCalendario>(`${this.base}/calendario`, { file_base64 });
  }
  /**
   * `[PGP.191]` El PDF que soltaron sobre el renglón de UN pago del Calendario: el servidor lo revisa contra ese pago
   * (no lo busca) y, si es suyo, lo liga; el worker lo da por pagado o sólo lo liga.
   */
  calendarioDelRenglon(allocationId: string, file_base64: string, yaLeido = false): Observable<ResultadoComprobanteDelRenglon> {
    return this.http.post<ResultadoComprobanteDelRenglon>(`${this.base}/calendario/${encodeURIComponent(allocationId)}`, yaLeido ? { file_base64, already_read: true } : { file_base64 });
  }
  /** Sube el comprobante a Cloudinary y devuelve su referencia. */
  uploadFile(file_base64: string, role = 'comprobante'): Observable<ProofFile> {
    return this.http.post<ProofFile>(`${this.base}/upload`, { file_base64, role });
  }
  /** Adjunta la evidencia al pago (archivos ya subidos + OCR). */
  attach(body: AttachPayment): Observable<AttachResult> {
    return this.http.post<AttachResult>(`${this.base}/attach`, body);
  }
  /** `[PC.6]` Vuelve a comparar con Kepler los comprobantes con diferencias; valida solo los que ya cumplen. */
  recheck(): Observable<{ revisados: number; validados: number; con_diferencias: number }> {
    return this.http.post<{ revisados: number; validados: number; con_diferencias: number }>(`${this.base}/recheck`, {});
  }
  /**
   * `[AT.1]` Relee el comprobante desde el archivo guardado y deja decidir a `[PC.6]`.
   *
   * ⭐ Es lo que `recheck` **no puede** hacer: la guarda 2 de `[PC.6]` exige una lectura
   * verificada, y la verificación vive en memoria del servidor con 8 h de TTL. Medido en prod el
   * 2026-10-12: **1,199 de 1,259** comprobantes `recibido` no la tienen —entre ellos los 189 que
   * ya están en 4/4—, así que `recheck` valida **cero** por más veces que se apriete.
   */
  relectura(limite = 10): Observable<RelecturaResult> {
    return this.http.post<RelecturaResult>(`${this.base}/relectura?limite=${limite}`, {});
  }
  validate(id: string): Observable<any> { return this.http.post(`${this.base}/${id}/validate`, {}); }
  reject(id: string, motivo?: string): Observable<any> { return this.http.post(`${this.base}/${id}/reject`, { motivo }); }
  confirmBank(id: string, bank_movement_id: string): Observable<any> { return this.http.post(`${this.base}/${id}/bank-match`, { bank_movement_id }); }
  unlinkBank(id: string, bank_movement_id: string): Observable<any> { return this.http.post(`${this.base}/${id}/bank-unmatch`, { bank_movement_id }); }
}
