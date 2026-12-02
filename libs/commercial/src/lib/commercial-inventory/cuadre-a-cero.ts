/**
 * ⭐⭐ `[ICR.Z1.1]` `[ICR.Z1.8]` `[ICR.Z1.9]` `[ICR.Z1.10]` — **Las reglas del cuadre a cero**, puras
 * (sin base: se prueban con números). Plan `FASE_ICR_PLAN_CUADRE_A_CERO.md`, etapas 0, 6 y 7.
 *
 *  · **A quién aplica** (`esCuadreACero`): sólo al inventario TOTAL trimestral (§14.1 principio 4;
 *    anexo de brecha, riesgo 8). Un cíclico, o un total abierto a mano (`adhoc`), conserva la regla
 *    de siempre: «un no contado NO es cero».
 *  · **El ajuste** (`ajusteContraLaFoto`): `final − foto del corte`, aplicado como DIFERENCIA (K2).
 *    La foto puede ser negativa: un negativo contado en 5 con foto −3 da +8; no contado, +3.
 *  · **Las causas**: UN catálogo cerrado (`CAUSAS_DE_DIFERENCIA`), espejo exacto de la tabla
 *    `commercial.inventory_variance_causes` (migración `20261202000700`).
 *  · **La segunda firma** (`necesitaSegundaFirma`): por monto, con umbral configurable como
 *    definición de negocio (`DEFINICION_UMBRAL_APROBACION`). Sin contestar ⇒ umbral 0.
 */
import { createHash } from 'node:crypto';
// `[ICR.Z7]` El valor de la acción que la exportación del agente E reconoce como «no es un ajuste»:
// UNA constante en el contrato, no un literal repetido.
import { ACCION_CAUSA_CAPTURAR_DOCUMENTO } from '@megadulces/contracts';

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// A quién aplica
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/** Lo mínimo del folio que decide la regla. */
export interface FolioParaLaRegla {
  /** `unknown` a propósito: se compara con un literal, así que acepta la fila cruda del folio. */
  type?: unknown;
  ritmo?: unknown;
}

/**
 * ⛔⛔ `[ICR.Z.PRUEBA]` **Un folio de prueba no entra a ningún reporte REAL** (exactitud, «cuándo se
 * contó por última vez», ritmos ABC, comparativos entre sucursales). Toda lectura que agregue folios
 * lleva este predicado sobre el alias del folio. Por `to_jsonb`: funciona con y sin la migración
 * 20261202105205 (sin ella ningún folio es de prueba). Las pantallas del PROPIO folio no lo usan.
 */
export const noEsFolioDePrueba = (alias: string): string =>
  `COALESCE((to_jsonb(${alias})->>'es_prueba')::boolean, false) = false`;

/**
 * ⛔⛔ **¿Este folio cierra con cuadre a cero?** Todo folio `type='full'`, sea cual sea su ritmo
 * (decisión del PM, 2-dic). Un conteo total es de pared a pared aunque se abra como `adhoc`, y
 * depender de que alguien elija «trimestral» es justo el error humano que no queremos. Medido: el
 * diálogo de abrir folio (`comercial-inventory-sessions` → `openInventoryCount`) NO manda `ritmo`,
 * así que con «full + trimestral» ningún folio abierto desde la pantalla habría cerrado a cero.
 * El freno contra borrar mercancía no es el ritmo: es el acta de cobertura firmada.
 * Un `NULL` da `false`: el lado seguro es la regla vieja (no borra nada).
 */
export function esCuadreACero(f: FolioParaLaRegla | null | undefined): boolean {
  return !!f && f.type === 'full';
}

/**
 * `[ICR.Z1.9]` El ajuste de un renglón: **lo contado menos la foto del corte**. Puede ser negativo
 * (faltante) o positivo (sobrante, y también el negativo de Kepler que se cuenta o pasa a cero).
 * Tres decimales, como el resto de las cantidades del folio.
 */
export function ajusteContraLaFoto(finalQty: number, foto: number): number {
  return +(finalQty - foto).toFixed(3);
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// La calificación de un renglón cuyas vueltas ya coinciden
// ═══════════════════════════════════════════════════════════════════════════════════════════════

export type Calificacion =
  | { status: 'resolved'; final_qty: number; variance: number; reason_code: string | null; nota: string | null }
  | { status: 'discrepancy'; variance: number; nota: string };

export const NOTA_SOBRANTE_POR_VERIFICAR =
  '[Sobrante por verificar] El libro estaba en 0 o negativo y se contó mercancía: otra persona lo confirma antes de resolverlo.';
export const NOTA_NEGATIVO_A_LO_CONTADO = '[Negativo de Kepler] Llevado a lo contado (0).';
export const NOTA_DENTRO_TOLERANCIA = '[Dentro de tolerancia] La diferencia cabe en la tolerancia del folio: causa puesta por el sistema.';

/**
 * ⭐⭐ `[ICR.Z1.8]` **Califica un renglón cuyo valor ya se decidió** (las vueltas coinciden o la
 * tercera desempata). UNA regla para la calificación al capturar y para «calcular diferencias».
 *
 * Decisión del PM (2-dic) para folios `full` (la siembra trae el libro con negativos):
 *  · libro ≤ 0 y contado > 0 → **sobrante por verificar**: NO se califica por umbral (con libro ≤ 0
 *    `|libro| × %` no significa nada); queda en discrepancia y otra persona lo confirma.
 *  · libro ≤ 0 y contado 0 → se resuelve solo: «negativo llevado a lo contado», con causa
 *    `negativo_kepler` si el libro era negativo (con libro 0 no hay diferencia ni causa).
 * Lo demás —y todo cíclico— sigue la regla de siempre: count-back si |varianza| > |libro| × umbral.
 */
export function calificarRenglon(p: { type?: string | null; libro: number; contado: number; umbralPct: number }): Calificacion {
  const variance = ajusteContraLaFoto(p.contado, p.libro);
  if (p.type === 'full' && p.libro <= 0) {
    if (p.contado > 0) return { status: 'discrepancy', variance, nota: NOTA_SOBRANTE_POR_VERIFICAR };
    return {
      status: 'resolved', final_qty: p.contado, variance,
      reason_code: p.libro < 0 ? CAUSA_NEGATIVO_KEPLER : null,
      nota: p.libro < 0 ? NOTA_NEGATIVO_A_LO_CONTADO : null,
    };
  }
  if (p.umbralPct > 0 && Math.abs(variance) > (Math.abs(p.libro) * p.umbralPct) / 100)
    return { status: 'discrepancy', variance, nota: `Fuera de tolerancia (±${p.umbralPct}%): requiere recuento o resolución manual.` };
  // ⭐ (integración, 2-dic) Automatizar: en un total, la diferencia que se resolvió sola DENTRO de una
  // tolerancia declarada (> 0) ya tiene su causa —`dentro_tolerancia`—, sin que nadie la teclee. Con
  // umbral 0 no hay tolerancia que invocar: la diferencia sigue pidiendo su causa a una persona.
  // Los cíclicos no usan el catálogo cerrado: no cambian.
  if (p.type === 'full' && p.umbralPct > 0 && variance !== 0)
    return { status: 'resolved', final_qty: p.contado, variance, reason_code: CAUSA_DENTRO_TOLERANCIA, nota: NOTA_DENTRO_TOLERANCIA };
  return { status: 'resolved', final_qty: p.contado, variance, reason_code: null, nota: null };
}

/** ¿Este renglón es un sobrante sobre libro ≤ 0 de un folio `full`? Lo confirma quien NO lo contó. */
export function esSobranteSobreLibroNoPositivo(type: string | null | undefined, libro: number, finalQty: number): boolean {
  return type === 'full' && libro <= 0 && finalQty > 0;
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// El catálogo de causas
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/** La causa raíz de los expedientes de Prevención (`inventory_investigations.root_cause`). */
export type CausaRaiz = 'EC' | 'ER' | 'EA' | 'DC' | 'DP' | 'TR' | 'UB' | 'MR' | 'PNI';

/**
 * ⭐⭐ `[ICR.Z1.8]` **La ACCIÓN de cada causa** (decisión del PM, 2-dic): la causa no sólo clasifica,
 * decide qué pasa con el ajuste.
 *  · `ajusta` — el ajuste es la diferencia, sin investigación (p. ej. dentro de tolerancia).
 *  · `ajusta_e_investiga` — ajusta y el cierre ABRE un expediente de Prevención (merma desconocida).
 *  · `ajusta_y_corrige_factor` — ajusta y marca «corregir el factor en el catálogo» (error de unidad).
 *  · `capturar_documento` — NO ajusta: se resuelve capturando el documento en Kepler (traspaso o
 *    recepción sin capturar). Ajustar Y capturar el documento lo contaría dos veces.
 *  · `no_ajusta_recuento` — NO ajusta por esa causa (error de conteo resuelto por recuento).
 * La exportación a Kepler (N-A-30/N-D-30) lleva SÓLO lo que ajusta (`adjustment_qty` del renglón).
 */
export type AccionDeCausa =
  | 'ajusta' | 'ajusta_e_investiga' | 'ajusta_y_corrige_factor' | typeof ACCION_CAUSA_CAPTURAR_DOCUMENTO | 'no_ajusta_recuento';

export const ACCIONES_DE_CAUSA: readonly AccionDeCausa[] = [
  'ajusta', 'ajusta_e_investiga', 'ajusta_y_corrige_factor', ACCION_CAUSA_CAPTURAR_DOCUMENTO, 'no_ajusta_recuento',
];

/** ¿La acción mueve existencia en Kepler? Sin causa (diferencia 0) = ajusta (no hay nada que mover). */
export function accionAjusta(a: AccionDeCausa | null | undefined): boolean {
  return a == null || a === 'ajusta' || a === 'ajusta_e_investiga' || a === 'ajusta_y_corrige_factor';
}

/** El ajuste que SÍ se aplica: la diferencia, o 0 si la acción de su causa no ajusta. */
export function ajusteAplicado(diferencia: number, accion: AccionDeCausa | null | undefined): number {
  return accionAjusta(accion) ? diferencia : 0;
}

export interface CausaDeDiferencia {
  code: string;
  label: string;
  /** El orden de investigación del plan (etapa 6): de lo barato a lo caro. */
  investigation_order: number;
  root_cause_code: CausaRaiz;
  /** `false` = no vale en un inventario total (sólo `otro`). */
  allowed_in_full: boolean;
  /** `true` = la pone el sistema, no una persona (`no_encontrado_recuento`). */
  assigned_by_system: boolean;
  /** Qué hace la causa con el ajuste (ver `AccionDeCausa`). */
  accion: AccionDeCausa;
}

const c = (
  code: string, label: string, investigation_order: number, root_cause_code: CausaRaiz,
  accion: AccionDeCausa, allowed_in_full = true, assigned_by_system = false,
): CausaDeDiferencia => ({ code, label, investigation_order, root_cause_code, allowed_in_full, assigned_by_system, accion });

/**
 * ⛔ Espejo EXACTO del seed de la migración `20261202000700_icr_z1_causas_aprobacion_y_contraajuste`.
 * Los diez códigos del catálogo anterior del conteo siguen (la pantalla ya los manda); se agregan
 * las causas del plan. La prueba de integración compara esta lista contra la tabla.
 */
export const CAUSAS_DE_DIFERENCIA: readonly CausaDeDiferencia[] = [
  c('error_conteo', 'Error de conteo resuelto por recuento (sin ajuste por esta causa)', 1, 'EC', 'no_ajusta_recuento'),
  c('dentro_tolerancia', 'Dentro de la tolerancia (ajusta sin investigación)', 1, 'EC', 'ajusta'),
  c('corte', 'Documento del lado equivocado de la hora de corte', 2, 'EA', 'ajusta'),
  c('producto_parecido', 'Producto parecido: se reclasifica dentro de la familia', 3, 'EA', 'ajusta'),
  c('mal_ubicado', 'Mal ubicado: estaba en otra ubicación o tienda (traspaso, no merma)', 4, 'UB', 'ajusta'),
  c('unidad_costo', 'Error de unidad o costo (caja contra pieza): ajusta y corrige el factor en el catálogo', 5, 'EA', 'ajusta_y_corrige_factor'),
  c('error_sistema', 'Error de captura o de sistema (dígitos, renglón doble, venta no registrada)', 6, 'EA', 'ajusta'),
  c('recepcion', 'Recepción sin capturar: se resuelve con el documento en Kepler (no ajusta)', 6, 'ER', ACCION_CAUSA_CAPTURAR_DOCUMENTO),
  c('devolucion', 'Devolución de cliente no registrada', 6, 'DC', 'ajusta'),
  c('devolucion_proveedor', 'Devolución a proveedor no registrada', 6, 'DP', 'ajusta'),
  c('transferencia', 'Traspaso sin capturar: se resuelve con el documento en Kepler (no ajusta)', 6, 'TR', ACCION_CAUSA_CAPTURAR_DOCUMENTO),
  c('caducado', 'Merma conocida: caducado o vencido', 7, 'MR', 'ajusta'),
  c('dañado', 'Merma conocida: dañado', 7, 'MR', 'ajusta'),
  c('robo', 'Robo o hurto', 7, 'MR', 'ajusta_e_investiga'),
  c('encontrado', 'Encontrado o sobrante', 7, 'EC', 'ajusta'),
  c('negativo_kepler', 'Negativo de Kepler: la existencia queda en lo contado (entrada)', 8, 'EA', 'ajusta', true, true),
  // ⚠️ `ajusta` y NO `ajusta_e_investiga` a propósito: ya pasó por el recuento (es la evidencia), y en
  // Yurécuaro serían cientos de expedientes de un golpe — la bandeja que nadie vuelve a mirar
  // (`fromKeplerVariance`). Si el PM lo quiere investigado, es cambiar esta acción y el seed.
  c('no_encontrado_recuento', 'No encontrado tras recuento: pasa a cero', 8, 'PNI', 'ajusta', true, true),
  c('merma', 'Merma desconocida, declarada con nombre y monto: ajusta y abre investigación', 8, 'PNI', 'ajusta_e_investiga'),
  c('otro', 'Otro (detallar en notas) — no vale en un inventario total', 9, 'PNI', 'ajusta', false),
];

/** La causa que pone el sistema a lo que no se encontró tras el recuento (cuadre a cero). */
export const CAUSA_NO_ENCONTRADO = 'no_encontrado_recuento';
/** La causa que pone el sistema a un negativo de Kepler no contado (pasa a 0: es una entrada). */
export const CAUSA_NEGATIVO_KEPLER = 'negativo_kepler';
/**
 * ⛔ (integración, decisión del PM 2-dic) La línea de Kepler de los **códigos de promoción** («PROMOCIONES
 * MKT», `kdii.c3 = 341`, p. ej. «2 TIPITIN = GRATIS 1 WAFER»): son códigos virtuales que no están en un
 * anaquel. Un folio total NO los siembra (el cuadre a cero los mandaría a 0) y la compuerta no los pide:
 * van en la lista aparte del informe (K), «se corrigen en Kepler, no se cuentan».
 */
export const LINEA_PROMOCIONES_MKT = '341';
/** `[ICR.Z1.8]` La causa que el sistema pone a una diferencia resuelta sola dentro de la tolerancia. */
export const CAUSA_DENTRO_TOLERANCIA = 'dentro_tolerancia';

export const CODIGOS_DE_CAUSA: readonly string[] = CAUSAS_DE_DIFERENCIA.map((x) => x.code);

/** Las causas raíz de Prevención, DERIVADAS del catálogo único (antes, una lista aparte). */
export const CAUSAS_RAIZ: readonly CausaRaiz[] = [...new Set(CAUSAS_DE_DIFERENCIA.map((x) => x.root_cause_code))];

/**
 * ¿Vale esta causa en este folio? En un total: sólo las del catálogo con `allowed_in_full`. En los
 * demás, cualquiera del catálogo. `catalogo` = lo leído de la tabla (o la constante si no existe).
 */
export function causaValida(
  code: string | null | undefined,
  enTotal: boolean,
  catalogo: readonly Pick<CausaDeDiferencia, 'code' | 'allowed_in_full'>[] = CAUSAS_DE_DIFERENCIA,
): boolean {
  if (!code) return false;
  const x = catalogo.find((k) => k.code === code);
  return !!x && (!enTotal || x.allowed_in_full);
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// La segunda firma
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/** La pregunta a Dirección en `platform.business_definitions` (Fase DP). */
export const DEFINICION_UMBRAL_APROBACION = 'inventario.icr.umbral_aprobacion_ajuste';

/**
 * El umbral leído. `sin_definir` ⇒ `valor = 0`: mientras Edgar no conteste, TODO ajuste con valor
 * distinto de cero pide la segunda firma. Es el lado seguro, y se DICE (no se publica como decidido).
 */
export type UmbralDeAprobacion =
  | { estado: 'definida'; valor: number }
  | { estado: 'sin_definir'; valor: 0; motivo: string };

export interface ValorDelAjuste {
  /** Σ |ajuste| × costo, sólo de los renglones con costo (a costo, SIN IVA). */
  valor_abs: number;
  /** Renglones con ajuste ≠ 0 que NO se pudieron valuar. */
  sin_costo_con_ajuste: number;
}

/**
 * ⛔ **¿Hace falta una segunda firma?** Sí si el valor pasa del umbral, **o si hay un ajuste que no
 * se pudo valuar**: un valor desconocido no se puede afirmar «debajo del umbral» (regla 11).
 */
export function necesitaSegundaFirma(v: ValorDelAjuste, u: UmbralDeAprobacion): boolean {
  return v.sin_costo_con_ajuste > 0 || v.valor_abs > u.valor;
}

/** Lo que entra en la huella del ajuste: lo que la segunda firma aprueba. */
export interface RenglonFirmado {
  id: string;
  final_qty: number | string | null;
  expected_qty: number | string | null;
  reason_code: string | null;
}

/**
 * La **huella del ajuste aprobado**: renglón, cantidad final, foto y causa, en orden estable. Si
 * algo cambia después de aprobar (otra cantidad, otra causa), la huella cambia y la aprobación ya
 * no corresponde: lo aprobado no se edita.
 */
export function firmaDelAjuste(renglones: readonly RenglonFirmado[]): string {
  const n = (v: number | string | null) => (v == null ? '∅' : (+Number(v).toFixed(3)).toString());
  const filas = renglones
    .map((r) => `${r.id}|${n(r.final_qty)}|${n(r.expected_qty)}|${r.reason_code ?? '∅'}`)
    .sort();
  return createHash('sha256').update(filas.join('\n')).digest('hex');
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// El acta de cobertura (contrato con el agente C)
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/**
 * La tabla del acta de cobertura firmada (agente C, migración `20261202000427`; la definición de
 * «firmada» vive en `compuerta/acta.ts`: hay acta de la vuelta actual del folio). Sin ella el
 * cuadre a cero no se aplica (etapa 5): fail-closed.
 */
export const TABLA_ACTA_DE_COBERTURA = 'commercial.inventory_count_coverage_acts';

/** Cómo salió la lectura del acta. `medida:false` = no se pudo leer (la tabla no existe). */
export type LecturaDelActa =
  | { firmada: true; firmada_por: string; firmada_en: string }
  | { firmada: false; medida: boolean; motivo: string };
