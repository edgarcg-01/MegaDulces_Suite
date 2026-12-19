import type { AjusteCaso, AjusteDocumento, AjusteRenglon } from '@megadulces/contracts';
import { TOPE_SIN_CONFIRMAR, diferenciaRelativa, type ClaseAlCierre, type LecturaDelModelo } from '../trece-mas-trece/cierre-con-ajuste';
import { costoDe, huellaDeLote, UNIDAD_BASE, type LoteCalculado } from './ajuste-contra-la-foto';

/**
 * ⭐ `[ICR.13+13.O15.4]` **El complemento «todo a lo contado» de un 13+13 ya cerrado** (Edgar, 2026-12-18, INV-2026-00027).
 *
 * Función pura: es la regla entera y se prueba sin base. El servicio (`AjusteKeplerService.complemento`) lee el folio y
 * el modelo reconstruido y guarda lo que sale de aquí como lotes de la sección `complemento`.
 *
 * ── La regla ────────────────────────────────────────────────────────────────────────────────────────────────────
 * Lo pedido a Kepler fue «salida a cero y entrada con lo contado». El cierre «tal cual» dejó como Kepler lo que no
 * confirmó (CX, DV, E1…). El complemento manda a Kepler, SÓLO para esos renglones, la diferencia que faltó:
 *   · CX, C0, C1, C2, A2 — a lo contado (el número del modelo, el mismo que vio el panel).
 *   · D, DV — nadie lo encontró: a cero (la venta posterior al corte ya no lo salva: Dirección, 2026-12-18).
 *   · E1 — negativo en Kepler y nada contado: sube a cero.
 * ⛔ NO entran (Edgar, 2026-12-18: «todos menos U y N»):
 *   · U, N — la unidad del conteo es dudosa: los revisa Prevención antes; mandarlos sería mover existencia de más.
 *   · K — sin clave de Kepler: Kepler no lo puede recibir.
 *   · P, X, E0 — pasó a Prevención, fuera del modelo, o cero y cero.
 * Lo que el cierre ya ajustó (`adjustment_action = 'ajusta'`) está en Kepler: no se toca (ley 3).
 *
 * ── El control (ley 16: el número no lo dicta el código que lo usa) ──────────────────────────────────────────────
 * La clase guardada al cierre tiene que seguir siendo verdad con el modelo de hoy; si no, el renglón BLOQUEA y no se
 * genera nada (no se adivina):
 *   · D/DV → el modelo lo tiene en `buscar`; E1 → `cero_solo` y Kepler negativo; CX → diferencia de más de 50 %.
 *   · Toda clase que va a lo contado necesita su lectura del modelo.
 */

/** Las clases que el complemento lleva a lo contado (o a cero). */
export const CLASES_DEL_COMPLEMENTO: readonly ClaseAlCierre[] = ['CX', 'C0', 'C1', 'C2', 'A2', 'D', 'DV', 'E1'];
/** Las que se quedan fuera, con su porqué. */
export const FUERA_DEL_COMPLEMENTO: Readonly<Partial<Record<ClaseAlCierre, string>>> = Object.freeze({
  U: 'posible error de unidad: lo revisa Prevención',
  N: 'contado en una unidad sin equivalencia: lo revisa Prevención',
  K: 'sin clave de Kepler',
  P: 'pasó a Prevención',
  X: 'fuera del modelo',
  E0: 'cero y cero',
});
/** La acción con que el cierre marcó lo que ya mueve Kepler. */
export const ACCION_YA_AJUSTADO = 'ajusta';

export interface RenglonParaComplemento {
  item_id: string;
  product_id: string | null;
  sku: string;
  nombre: string | null;
  unidad: string | null;
  /** `expected_qty`: Kepler en la foto del corte. */
  foto: number | null;
  clase: string | null;
  accion: string | null;
  /** El modelo de hoy para el renglón; `null` = el modelo no lo tiene. */
  modelo: LecturaDelModelo | null;
  costo_folio: number | null;
  costo_resuelto: number | null;
  costo_fuente_resuelto: string | null;
  costo_veredicto: string | null;
}

export interface ComplementoCalculado {
  lotes: LoteCalculado[];
  bloqueos: { sku: string; motivo: string }[];
  /** Cuántos renglones quedaron fuera, por clase (los que el cierre ya ajustó no se cuentan aquí). */
  fuera: Record<string, number>;
  /** Cuántos entran, por clase. */
  por_clase: Record<string, number>;
  declarado: string[];
}

const r4 = (v: number): number => Math.round(v * 10000) / 10000;
const r2 = (v: number): number => Math.round(v * 100) / 100;
export const SECCION_COMPLEMENTO = 'complemento' as const;

/** El número al que va el renglón, o el porqué de su bloqueo. */
function destino(clase: ClaseAlCierre, foto: number, m: LecturaDelModelo | null): { a: number } | { bloqueo: string } {
  if (clase === 'D' || clase === 'DV') {
    if (m && m.cajon !== 'buscar') return { bloqueo: `cerró como ${clase} (nadie lo encontró), pero hoy el modelo lo tiene en «${m.cajon}»` };
    return { a: 0 };
  }
  if (clase === 'E1') {
    if (!(foto < 0)) return { bloqueo: 'cerró como negativo, pero la foto no es negativa' };
    if (m && m.cajon !== 'cero_solo') return { bloqueo: `cerró como negativo sin contar, pero hoy el modelo lo tiene en «${m.cajon}»` };
    return { a: 0 };
  }
  if (!m) return { bloqueo: `cerró como ${clase}, pero el modelo de hoy no tiene el producto: no se sabe lo contado` };
  // Lo que hoy el modelo da por confirmado se habría ajustado al cerrar: si no se ajustó, algo cambió y no se adivina.
  const confirmadoHoy = m.cajon === 'aceptado' || (m.cajon === 'resuelto' && m.por !== 'tercero_sin_mayoria' && m.por !== 'tercero_ambiguo');
  if (confirmadoHoy) return { bloqueo: `cerró como ${clase} (sin confirmar), pero hoy el modelo lo da por ${m.cajon === 'aceptado' ? 'aceptado' : `resuelto (${m.por ?? 'sin motivo'})`}` };
  const contado = r4(m.final);
  if (clase === 'CX' && !(diferenciaRelativa(contado, foto) > TOPE_SIN_CONFIRMAR))
    return { bloqueo: `cerró con diferencia de más de 50 %, pero hoy el modelo da ${contado} contra ${foto} en Kepler` };
  return { a: contado };
}

export function calcularComplemento(renglones: readonly RenglonParaComplemento[], fecha_documento: string): ComplementoCalculado {
  const bloqueos: { sku: string; motivo: string }[] = [];
  const fuera: Record<string, number> = {};
  const porClase: Record<string, number> = {};
  const borradores: { documento: AjusteDocumento; r: Omit<AjusteRenglon, 'renglon'> }[] = [];
  const vistos = new Set<string>();
  for (const x of renglones) {
    if (x.accion === ACCION_YA_AJUSTADO) continue;
    const clase = (x.clase ?? '') as ClaseAlCierre;
    if (!CLASES_DEL_COMPLEMENTO.includes(clase)) {
      const k = clase || '(sin clase)';
      fuera[k] = (fuera[k] ?? 0) + 1;
      continue;
    }
    const sku = String(x.sku ?? '').trim();
    if (!sku) { bloqueos.push({ sku: '(sin clave)', motivo: `cerró como ${clase} sin clave de Kepler` }); continue; }
    if (vistos.has(sku)) { bloqueos.push({ sku, motivo: 'la clave aparece dos veces en el folio' }); continue; }
    vistos.add(sku);
    const foto = x.foto == null ? 0 : r4(Number(x.foto));
    const d = destino(clase, foto, x.modelo);
    if ('bloqueo' in d) { bloqueos.push({ sku, motivo: d.bloqueo }); continue; }
    const diferencia = r4(d.a - foto);
    if (diferencia === 0) continue;
    porClase[clase] = (porClase[clase] ?? 0) + 1;
    const noContado = clase === 'D' || clase === 'DV' || clase === 'E1';
    const caso: AjusteCaso = noContado ? (foto < 0 ? 'negativo_no_contado' : 'no_contado_pasa_a_cero') : diferencia > 0 ? 'sobrante' : 'faltante';
    const c = costoDe(x.costo_folio, x.costo_resuelto, x.costo_fuente_resuelto);
    const cantidad = Math.abs(diferencia);
    borradores.push({
      documento: diferencia > 0 ? 'N-A-30' : 'N-D-30',
      r: {
        product_id: x.product_id, sku, nombre: x.nombre, unidad: x.unidad?.trim() || UNIDAD_BASE, caso,
        foto: x.foto == null ? null : foto, contado: noContado ? null : d.a, libro_al_generar: null,
        fuente_cantidad: 'foto', cantidad,
        costo_unitario: c.costo, costo_fuente: c.fuente, costo_veredicto: x.costo_veredicto,
        importe_sin_iva: c.costo == null ? null : r2(cantidad * c.costo),
      },
    });
  }
  const lotes: LoteCalculado[] = [];
  for (const documento of ['N-A-30', 'N-D-30'] as const) {
    const rs = borradores
      .filter((b) => b.documento === documento)
      .map((b) => b.r)
      .sort((a, b) => a.sku.localeCompare(b.sku))
      .map((r, i) => ({ renglon: i + 1, ...r }));
    if (!rs.length) continue;
    lotes.push({
      seccion: SECCION_COMPLEMENTO, documento, renglones: rs,
      huella: huellaDeLote(SECCION_COMPLEMENTO, documento, fecha_documento, rs),
      cantidad_total: r4(rs.reduce((s, r) => s + r.cantidad, 0)),
      importe_sin_iva: r2(rs.reduce((s, r) => s + (r.importe_sin_iva ?? 0), 0)),
      renglones_sin_costo: rs.filter((r) => r.costo_unitario == null).length,
    });
  }
  const declarado: string[] = ['Complemento «todo a lo contado»: sólo lo que el cierre dejó como Kepler; lo ya ajustado no se toca. Fechado al corte.'];
  const fueraTxt = Object.entries(fuera).map(([k, n]) => `${n} ${k}${FUERA_DEL_COMPLEMENTO[k as ClaseAlCierre] ? ` (${FUERA_DEL_COMPLEMENTO[k as ClaseAlCierre]})` : ''}`);
  if (fueraTxt.length) declarado.push(`No entran: ${fueraTxt.join(' · ')}.`);
  const sinCosto = lotes.reduce((s, l) => s + l.renglones_sin_costo, 0);
  if (sinCosto) declarado.push(`${sinCosto} renglón(es) sin costo coherente: se ajusta su cantidad, pero su importe NO se suma (no vale $0).`);
  if (bloqueos.length) declarado.push(`⛔ ${bloqueos.length} renglón(es) ya no coinciden con su clase del cierre: no se genera nada hasta revisarlos.`);
  return { lotes, bloqueos, fuera, por_clase: porClase, declarado };
}
