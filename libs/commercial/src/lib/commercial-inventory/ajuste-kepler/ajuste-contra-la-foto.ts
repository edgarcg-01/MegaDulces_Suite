import { createHash } from 'node:crypto';
import { ACCION_CAUSA_CAPTURAR_DOCUMENTO, type AjusteControlDifiere } from '@megadulces/contracts';
// La regla de qué acción ajusta vive UNA vez (agente D, ADR-056): no se repite aquí.
import { accionAjusta, type AccionDeCausa } from '../cuadre-a-cero';
import type {
  AjusteCaso,
  AjusteDocumento,
  AjusteFuenteCantidad,
  AjustePorCapturar,
  AjusteRenglon,
  AjusteSeccion,
  KeplerInventarioEntrada,
  KeplerInventarioLinea,
} from '@megadulces/contracts';

/**
 * `[ICR.Z1.9]` `[ICR.Z7]` — **El ajuste de un inventario TOTAL, calculado contra la FOTO del corte.**
 *
 * Función pura: es la regla de negocio entera y se prueba sin base. El servicio
 * (`ajuste-kepler.service.ts`) sólo lee los renglones del folio y el libro, y guarda lo que sale de acá.
 *
 * ── La regla (plan, etapa 7 y K2) ───────────────────────────────────────────────────────────
 * `diferencia = contado − foto`. Positiva → entrada `N-A-30`; negativa → salida `N-D-30`.
 * El efecto es el cero AL CORTE sin borrar lo vendido después: lo que Kepler movió después del corte
 * queda, porque no se escribe «la existencia debe ser X» sino «súmale/réstale la diferencia».
 *
 * En un folio TOTAL (cuadre a cero) lo no contado vale 0: un renglón sin captura sale entero
 * (`no_contado_pasa_a_cero`) o, si su foto era negativa, sube a 0 (`negativo_no_contado`, a2).
 *
 * ── Los negativos que la foto NO vio (decisión del PM, 2026-12-01) ─────────────────────────
 * La siembra del folio leía `v_erp_stock_on_hand`, que aplasta los negativos a 0: un −5 entra con
 * foto 0 (falsa) y uno sin ubicación ni entra. Cuando la foto NO trae negativos (`siembra_con_negativos
 * = false`) y el libro se pudo leer:
 *   · a3/a5 — en el folio, foto 0 y libro negativo: se suma |libro al generar| a la diferencia, para
 *     que la existencia final sea lo contado (o 0 si no se contó).
 *   · a1 — negativos del libro que el folio no tenía: entrada aparte, sección
 *     `negativos_fuera_del_folio`, cantidad |libro al generar|.
 * ⚠️ Estas cantidades salen del libro AL GENERAR, no de la foto (no hay foto de ellos): si se genera
 * horas después del corte, una venta posterior ya movió ese negativo. Se DECLARA por renglón
 * (`fuente_cantidad`) y en el resumen.
 * Cuando la foto SÍ trae negativos (siembra sin piso, `[ICR.Z0.1]`), la foto manda: a1/a3/a5 no se
 * calculan, porque un negativo que hoy está fuera del folio nació DESPUÉS del corte.
 *
 * ── Costo ───────────────────────────────────────────────────────────────────────────────────
 * Neto de Kepler, SIN IVA: el congelado del renglón del folio (`unit_cost`) y, si no hay, el resolvedor
 * `analytics.v_erp_unit_cost` (KE.3). Un costo ausente o ≤ 0 es `null`: se declara y no se suma.
 */

export interface RenglonFolioEntrada {
  product_id: string | null;
  sku: string;
  nombre: string | null;
  /** Unidad base de Kepler del renglón; `null` → se publica «unidad base Kepler». */
  unidad: string | null;
  /** `expected_qty`: la foto del corte. `null` (sobrante no esperado) cuenta como 0. */
  foto: number | null;
  /** Lo contado al cierre (`final_qty`, o la última vuelta). `null` = no se contó. */
  contado: number | null;
  /** Contado en caja/paquete sin equivalencia y sin resolver: no se puede restar de la foto. */
  no_comparable: boolean;
  /** Libro de Kepler AL GENERAR (`v_inventory_count_book`); `null` = cero o no medido. */
  libro_al_generar: number | null;
  costo_folio: number | null;
  costo_resuelto: number | null;
  costo_fuente_resuelto: string | null;
  costo_veredicto: string | null;
  /** Causa del renglón (`reason_code`) y su ACCIÓN en el catálogo; `capturar_documento` lo saca del ajuste. */
  causa?: string | null;
  causa_nombre?: string | null;
  accion_causa?: string | null;
  /** `[ICR.Z7]` Lo que dejó el cierre del cuadre a cero: `adjustment_qty` y `adjustment_action`. */
  ajuste_del_cierre?: number | null;
  accion_del_cierre?: string | null;
}

export interface NegativoFueraEntrada {
  product_id: string | null;
  sku: string;
  nombre: string | null;
  /** < 0. */
  libro_al_generar: number;
  /** `[ICR.AJ.U1]` Unidad base de Kepler (de la ficha de la sucursal); `null`/ausente → se publica «unidad base Kepler». */
  unidad?: string | null;
  costo_resuelto: number | null;
  costo_fuente_resuelto: string | null;
  costo_veredicto: string | null;
}

export interface OpcionesAjuste {
  /** La foto del folio trae negativos (sembrada sin piso). */
  siembra_con_negativos: boolean;
  /** Se pudo leer el libro de Kepler. Sin él, a1/a3/a5 no se calculan y se declara. */
  libro_medido: boolean;
  /** `YYYY-MM-DD`, fecha del corte en hora de México: entra a la huella del lote. */
  fecha_documento: string;
  /**
   * `adjustment_qty`: folio cerrado con cuadre a cero — la cantidad es la del cierre y el cálculo
   * propio queda como CONTROL. `calculo` (por omisión): folio viejo, manda `contado − foto`.
   */
  fuente?: 'adjustment_qty' | 'calculo';
}

export interface LoteCalculado {
  seccion: AjusteSeccion;
  documento: AjusteDocumento;
  renglones: AjusteRenglon[];
  huella: string;
  cantidad_total: number;
  importe_sin_iva: number;
  renglones_sin_costo: number;
}

/** Un renglón del acta del escritor: lo contado y su diferencia contra la foto. */
export interface RenglonActa {
  sku: string;
  nombre: string;
  contado: number;
  diferencia: number;
}

export interface AjusteCalculado {
  lotes: LoteCalculado[];
  bloqueos: { sku: string; motivo: string }[];
  /** Decisión del PM (2026-12-02): la causa «traspaso o recepción sin capturar» NO se ajusta. */
  por_capturar: AjustePorCapturar[];
  /** Todo lo del folio (más a1), para el acta `N-A-45` del escritor directo. */
  acta: RenglonActa[];
  declarado: string[];
  /** Renglones donde el cierre (`adjustment_qty`) y el control no coinciden: bloquean la generación. */
  control_difiere: AjusteControlDifiere[];
}

export const DOCUMENTO_NOMBRE: Readonly<Record<AjusteDocumento, string>> = Object.freeze({
  'N-A-30': 'Entrada Inventario físico',
  'N-D-30': 'Salida inventario físico',
});

export const UNIDAD_BASE = 'unidad base Kepler';

const r4 = (v: number): number => Math.round(v * 10000) / 10000;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;
/** Redondea a la escala de la columna donde se guarda: así lo releído es idéntico a lo calculado. */
const r4n = (v: number | null): number | null => (v == null ? null : r4(v));
const positivo = (v: number | null | undefined): number | null =>
  v != null && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null;

/** El costo del renglón: el congelado del folio y, si no hay, el del resolvedor. Una sola regla (también la usa el complemento). */
export function costoDe(folio: number | null, resuelto: number | null, fuente: string | null) {
  const f = positivo(folio);
  if (f != null && r6(f) > 0) return { costo: r6(f), fuente: 'renglón del folio (congelado al abrir)' };
  const r = positivo(resuelto);
  if (r != null && r6(r) > 0) return { costo: r6(r), fuente: fuente || 'analytics.v_erp_unit_cost' };
  return { costo: null, fuente: null };
}

interface Borrador {
  seccion: AjusteSeccion;
  documento: AjusteDocumento;
  r: Omit<AjusteRenglon, 'renglon'>;
}

/**
 * La huella de un lote: mismas CANTIDADES + misma fecha = misma huella (idempotencia). ⛔ El costo NO
 * entra: el resolvedor de costo se mueve todos los días, y un lote ya exportado no «difiere» porque
 * cambió un costo — difiere si cambió lo que se mueve en Kepler.
 */
export function huellaDeLote(seccion: AjusteSeccion, documento: AjusteDocumento, fecha: string, rs: readonly AjusteRenglon[]): string {
  const canon = rs
    .map((x) => [x.sku, x.caso, x.cantidad.toFixed(4),
      x.foto == null ? '-' : x.foto.toFixed(4), x.contado == null ? '-' : x.contado.toFixed(4),
      x.libro_al_generar == null ? '-' : x.libro_al_generar.toFixed(4)].join('|'))
    .sort()
    .join('\n');
  return createHash('sha256').update(`${seccion}\n${documento}\n${fecha}\n${canon}`).digest('hex');
}

export function calcularAjusteContraFoto(
  folio: readonly RenglonFolioEntrada[],
  fuera: readonly NegativoFueraEntrada[],
  op: OpcionesAjuste,
): AjusteCalculado {
  const bloqueos: { sku: string; motivo: string }[] = [];
  const borradores: Borrador[] = [];
  const acta: RenglonActa[] = [];
  const declarado: string[] = [];
  const porCapturar: AjustePorCapturar[] = [];
  const controlDifiere: AjusteControlDifiere[] = [];
  const delCierre = op.fuente === 'adjustment_qty';
  let noAjustan = 0;
  const corregirNegativos = !op.siembra_con_negativos && op.libro_medido;

  if (op.siembra_con_negativos) {
    declarado.push('La foto del corte trae los negativos: manda la foto. Un negativo que hoy está fuera del folio nació después del corte y no se ajusta.');
  } else if (!op.libro_medido) {
    declarado.push('NO MEDIDO: no se pudo leer el libro de Kepler (analytics.v_inventory_count_book). Los negativos fuera del folio (a1) y los aplastados en la foto (a3/a5) NO están en estos lotes.');
  } else {
    declarado.push('La foto se sembró con los negativos aplastados a 0: los negativos (a1, a3, a5) se calculan con el libro AL GENERAR, no con la foto. Generar con el folio recién cerrado; una venta posterior al corte ya movió esas cifras.');
  }

  const vistos = new Set<string>();
  let sinClaveEnCero = 0;
  for (const it of folio) {
    const sku = String(it.sku ?? '').trim();
    if (!sku) {
      // `[ICR.13+13.O15.1]` Si el cierre lo dejó en 0, no hay nada que mandar a Kepler: se declara y no bloquea.
      // Si el cierre le puso ajuste, sigue bloqueando: Kepler no puede recibir un renglón sin clave.
      if (delCierre && it.ajuste_del_cierre != null && Math.abs(Number(it.ajuste_del_cierre)) < 0.0005) { sinClaveEnCero++; continue; }
      bloqueos.push({ sku: '(sin SKU)', motivo: 'Renglón del folio sin SKU: Kepler no lo puede recibir' });
      continue;
    }
    if (vistos.has(sku)) { bloqueos.push({ sku, motivo: 'El SKU aparece dos veces en el folio: no se sabe cuál renglón manda' }); continue; }
    vistos.add(sku);
    // `[ICR.13+13.O15]` Si manda el cierre y el renglón quedó en 0 (no ajusta: salvedad del 13+13), no hay nada que
    // restar de la foto: va al acta sin bloquear. Un renglón que SÍ ajusta y no es comparable sigue bloqueando.
    const ceroDelCierre = delCierre && it.ajuste_del_cierre != null && Math.abs(Number(it.ajuste_del_cierre)) < 0.0005;
    if (it.no_comparable && !ceroDelCierre) {
      bloqueos.push({ sku, motivo: 'Contado en caja o paquete sin equivalencia a la unidad base: no se puede restar de la foto. Resolverlo en el folio.' });
      continue;
    }
    const foto = it.foto == null ? 0 : r4(Number(it.foto));
    const noContado = it.contado == null;
    const contado = noContado ? 0 : r4(Number(it.contado));
    const base = r4(contado - foto);
    const libro = r4n(it.libro_al_generar == null ? null : Number(it.libro_al_generar));
    let correccion = 0;
    let caso: AjusteCaso;
    if (corregirNegativos && foto === 0 && libro != null && libro < 0) {
      correccion = -libro;
      caso = noContado ? 'negativo_aplastado_no_contado' : 'negativo_aplastado_contado';
    } else if (noContado) {
      caso = foto < 0 ? 'negativo_no_contado' : 'no_contado_pasa_a_cero';
    } else {
      caso = base > 0 ? 'sobrante' : 'faltante';
    }
    const diferencia = r4(base + correccion);
    const accion = (delCierre ? it.accion_del_cierre : null) ?? it.accion_causa ?? null;
    const ajusta = accionAjusta(accion as AccionDeCausa | null);
    // El control: lo que debería ajustarse según la foto y la acción de la causa.
    const control = ajusta ? diferencia : 0;
    let total = control;
    if (delCierre) {
      const aq = it.ajuste_del_cierre == null ? null : r4(Number(it.ajuste_del_cierre));
      if (aq == null || Math.abs(aq - control) > 0.0005) controlDifiere.push({ sku, ajuste_del_cierre: aq, control });
      total = aq ?? 0;
    }
    if (diferencia !== 0 && !ajusta) {
      // No es un ajuste: o la cierra el documento que falta capturar en Kepler, o la resolvió el recuento.
      if (accion === ACCION_CAUSA_CAPTURAR_DOCUMENTO) {
        porCapturar.push({ sku, nombre: it.nombre, unidad: it.unidad || UNIDAD_BASE, diferencia,
          causa: String(it.causa ?? ''), causa_nombre: it.causa_nombre ?? null });
      } else {
        noAjustan++;
      }
    }
    acta.push({ sku, nombre: it.nombre ?? sku, contado, diferencia: total });
    if (total === 0) continue;
    const fuente: AjusteFuenteCantidad = correccion === 0 ? 'foto' : base === 0 ? 'libro_al_generar' : 'foto_y_libro_al_generar';
    const c = costoDe(it.costo_folio, it.costo_resuelto, it.costo_fuente_resuelto);
    const cantidad = Math.abs(total);
    borradores.push({
      seccion: 'folio',
      documento: total > 0 ? 'N-A-30' : 'N-D-30',
      r: {
        product_id: it.product_id, sku, nombre: it.nombre, unidad: it.unidad || UNIDAD_BASE, caso,
        foto: it.foto == null ? null : foto, contado: noContado ? null : contado,
        libro_al_generar: correccion === 0 ? null : libro, fuente_cantidad: fuente, cantidad,
        costo_unitario: c.costo, costo_fuente: c.fuente, costo_veredicto: it.costo_veredicto,
        importe_sin_iva: c.costo == null ? null : r2(cantidad * c.costo),
      },
    });
  }

  if (corregirNegativos) {
    for (const n of fuera) {
      const sku = String(n.sku ?? '').trim();
      const libro = r4(Number(n.libro_al_generar));
      if (!sku || !(libro < 0) || vistos.has(sku)) continue;
      vistos.add(sku);
      const cantidad = r4(-libro);
      const c = costoDe(null, n.costo_resuelto, n.costo_fuente_resuelto);
      acta.push({ sku, nombre: n.nombre ?? sku, contado: 0, diferencia: cantidad });
      borradores.push({
        seccion: 'negativos_fuera_del_folio',
        documento: 'N-A-30',
        r: {
          product_id: n.product_id, sku, nombre: n.nombre, unidad: n.unidad || UNIDAD_BASE, caso: 'negativo_fuera_del_folio',
          foto: null, contado: null, libro_al_generar: libro, fuente_cantidad: 'libro_al_generar', cantidad,
          costo_unitario: c.costo, costo_fuente: c.fuente, costo_veredicto: n.costo_veredicto,
          importe_sin_iva: c.costo == null ? null : r2(cantidad * c.costo),
        },
      });
    }
  }

  const orden: [AjusteSeccion, AjusteDocumento][] = [['folio', 'N-A-30'], ['folio', 'N-D-30'], ['negativos_fuera_del_folio', 'N-A-30']];
  const lotes: LoteCalculado[] = [];
  for (const [seccion, documento] of orden) {
    const rs = borradores
      .filter((b) => b.seccion === seccion && b.documento === documento)
      .map((b) => b.r)
      .sort((a, b) => a.sku.localeCompare(b.sku))
      .map((r, i) => ({ renglon: i + 1, ...r }));
    if (!rs.length) continue;
    lotes.push({
      seccion, documento, renglones: rs,
      huella: huellaDeLote(seccion, documento, op.fecha_documento, rs),
      cantidad_total: r4(rs.reduce((s, r) => s + r.cantidad, 0)),
      importe_sin_iva: r2(rs.reduce((s, r) => s + (r.importe_sin_iva ?? 0), 0)),
      renglones_sin_costo: rs.filter((r) => r.costo_unitario == null).length,
    });
  }
  const sinCosto = lotes.reduce((s, l) => s + l.renglones_sin_costo, 0);
  if (sinCosto) declarado.push(`${sinCosto} renglón(es) sin costo coherente: se ajusta su cantidad, pero su importe NO se suma (no vale $0).`);
  if (delCierre) declarado.push('Folio cerrado con cuadre a cero: la cantidad es la del cierre (adjustment_qty); contado − foto sólo la verifica.');
  if (sinClaveEnCero) declarado.push(`${sinClaveEnCero} renglón(es) sin clave de Kepler no se ajustan ni van al acta: Kepler no los puede recibir.`);
  if (noAjustan) declarado.push(`${noAjustan} renglón(es) con diferencia NO se ajustan por la acción de su causa (p. ej. error de conteo resuelto por recuento).`);
  if (controlDifiere.length) declarado.push(`⛔ ${controlDifiere.length} renglón(es): el ajuste del cierre no coincide con el control. No se genera nada hasta resolverlo.`);
  if (porCapturar.length) declarado.push(`${porCapturar.length} renglón(es) NO se ajustan: su causa se resuelve capturando el documento en Kepler (traspaso o recepción sin capturar).`);
  return { lotes, bloqueos, por_capturar: porCapturar, acta, declarado, control_difiere: controlDifiere };
}

/**
 * `[ICR.Z7]` La entrada del escritor directo (`KeplerInventarioSinkAdapter`) a partir del cálculo:
 * **fechada al corte** y con la diferencia contra la foto ya hecha (K2), para que el adapter no la
 * recalcule contra el Kepler vivo. Pura: se prueba que reparte EXACTAMENTE lo mismo que los lotes.
 */
export function entradaDelEscritor(
  calc: Pick<AjusteCalculado, 'acta'>,
  folio: { count_id: string; folio: string; kepler_code: string; fecha_documento: string },
): KeplerInventarioEntrada {
  const lineas: KeplerInventarioLinea[] = calc.acta.map((a) => ({
    sku: a.sku, nombre: a.nombre, contado: a.contado, diferencia_contra_foto: a.diferencia,
  }));
  return {
    count_id: folio.count_id,
    folio_suite: folio.folio,
    sucursal: folio.kepler_code,
    fecha: folio.fecha_documento,
    zona: 'TOTAL',
    lineas,
  };
}

/** CSV legible para captura manual en Kepler (no hay formato de importación documentado). */
export function csvDelLote(
  cab: { folio: string; kepler_code: string | null; documento: AjusteDocumento; seccion: AjusteSeccion; fecha_documento: string; fecha_corte_fuente: string; copia?: string },
  rs: readonly AjusteRenglon[],
): string {
  const q = (v: unknown): string => {
    const s = v == null ? '' : String(v);
    return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const n = (v: number | null, d: number): string => (v == null ? '' : v.toFixed(d));
  const lineas: string[] = [];
  if (cab.copia) lineas.push(q(cab.copia));
  lineas.push(q(`Folio Suite ${cab.folio} · sucursal ${cab.kepler_code ?? '?'} · documento ${cab.documento} ${DOCUMENTO_NOMBRE[cab.documento]} · sección ${cab.seccion} · fecha del documento (corte) ${cab.fecha_documento}${cab.fecha_corte_fuente === 'created_at' ? ' (apertura del folio: el folio no tiene hora de corte propia)' : ''}`));
  lineas.push(q('Cantidades en la unidad base de Kepler. Costo e importe a COSTO NETO, SIN IVA. Costo vacío = sin costo coherente (no es $0).'));
  lineas.push(['renglon', 'sku', 'descripcion', 'unidad', 'cantidad', 'costo_unitario_sin_iva', 'importe_sin_iva', 'caso', 'foto_corte', 'contado', 'libro_al_generar', 'fuente_cantidad', 'fuente_costo'].join(','));
  for (const r of rs) {
    lineas.push([r.renglon, q(r.sku), q(r.nombre), q(r.unidad), n(r.cantidad, 4), n(r.costo_unitario, 6), n(r.importe_sin_iva, 2),
      r.caso, n(r.foto, 4), n(r.contado, 4), n(r.libro_al_generar, 4), r.fuente_cantidad, q(r.costo_fuente)].join(','));
  }
  const total = rs.reduce((s, r) => s + (r.importe_sin_iva ?? 0), 0);
  const sinCosto = rs.filter((r) => r.costo_unitario == null).length;
  lineas.push(q(`Total ${rs.length} renglones · importe con costo ${total.toFixed(2)} sin IVA · ${sinCosto} sin costo (no sumados)`));
  return '﻿' + lineas.join('\r\n') + '\r\n';
}
