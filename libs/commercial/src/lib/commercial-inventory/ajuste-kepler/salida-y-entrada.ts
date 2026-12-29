import type { Knex } from 'knex';
import type { AjusteCaso, AjusteDocumento, AjusteFuenteCantidad, AjusteRenglon, AjusteSeccion } from '@megadulces/contracts';
import { costoDe, huellaDeLote, UNIDAD_BASE, type AjusteCalculado, type LoteCalculado, type RenglonFolioEntrada } from './ajuste-contra-la-foto';

/**
 * ⭐ `[ICR.8E.34]` **El ajuste de un 13+13 son tres documentos, no una diferencia** (Edgar, 2026-12-28): «se hace un ajuste
 * de salida de todo el inventario, luego lo parcial se agrega como entrada y lo de Prevención de igual forma se da como
 * entrada. Y con eso se cierra el inventario».
 *
 *   1. **Salida** (`N-D-30`, sección `folio`): todo lo que Kepler tenía al corte.
 *   2. **Entrada** (`N-A-30`, sección `folio`): lo que dejó el cierre, producto por producto.
 *   3. **Entrada de Prevención** (sección `prevencion`): lo suyo, cuando terminen de contarlo.
 *
 * `enSalidaYEntrada` es pura. No vuelve a decidir nada: recibe el cálculo de siempre (`calcularAjusteContraFoto`) y lo reparte en
 * documentos. El control es que, en cada producto, `entrada − salida` sea la diferencia que ese cálculo ya verificó contra
 * el cierre. Lo vendido después del corte se conserva: se escribe cuánto sale y cuánto entra, nunca «la existencia es X».
 *
 * ── Los negativos ─────────────────────────────────────────────────────────
 * De un negativo no hay nada que sacar: su entrada lo sube a cero y suma lo contado (−5 contado en 3 → entran 8).
 *
 * ── Lo de Prevención ──────────────────────────────────────────────────────
 * Con la foto afuera, a Kepler sólo le queda lo que se movió desde el corte. Entra lo que contaron menos eso. Ejemplo, con
 * foto 100, 5 vendidas y 90 contadas: entran 95, y Kepler queda en 100 − 100 − 5 + 95 = 90. Da lo mismo si la salida se
 * capturó antes o después de que contaran; por eso no se usa lo que Kepler decía en ese momento más que como testigo.
 */
export const SECCION_PREVENCION = 'prevencion' as const;
export const FORMA_SALIDA_Y_ENTRADA = 'salida_y_entrada' as const;

/** ¿La base ya guarda la forma del ajuste (`20261228030000`)? El código puede llegar antes que su migración. */
export async function hayFormaDelAjuste(trx: Knex | Knex.Transaction): Promise<boolean> {
  const { rows } = (await trx.raw(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = 'inventory_counts' AND column_name = 'adjustment_form'`)) as { rows: unknown[] };
  return rows.length > 0;
}

/** Un producto que el cierre dejó en manos de Prevención. */
export interface ProductoDePrevencion {
  sku: string;
  recount_id: string | null;
  contado: boolean;
  recuento: number | null;
  /** Entradas menos salidas del kárdex, del corte a cuando lo contaron; `null` = no se pudo medir. */
  movido: number | null;
  /** Lo que la pantalla leyó de Kepler al contarlo. Sólo es testigo. */
  kepler_al_recontar: number | null;
}

/** ¿Lo que Kepler decía al contarlo cuadra con el kárdex, con la salida ya capturada o todavía no? */
export function cuadraConKepler(foto: number, movido: number, kepler: number | null): boolean {
  if (kepler == null) return true;
  const antes = foto + movido;
  const tolera = Math.max(1, Math.abs(foto) * 0.1);
  return Math.min(Math.abs(kepler - antes), Math.abs(kepler - (antes - Math.max(foto, 0)))) <= tolera;
}

export interface OpcionesSalidaYEntrada {
  fecha_documento: string;
  /** Prevención contó todo lo suyo (o no le tocó nada). Antes de eso, su entrada no se arma. */
  prevencion_termino: boolean;
}

export interface AjusteEnTresDocumentos extends AjusteCalculado {
  /** Productos que ya salieron y esperan su entrada. */
  sin_entrada: number;
  /** Lo que valen a costo, sin IVA. Lo que no tiene costo no se suma. */
  sin_entrada_sin_iva: number;
  /** Lo que mueve el cierre sin contar a Prevención, a costo sin IVA: con esto se cruza el informe. */
  neto_del_cierre_sin_iva: number;
}

const r4 = (v: number): number => Math.round(v * 10000) / 10000;
const r2 = (v: number): number => Math.round(v * 100) / 100;

type Borrador = Omit<AjusteRenglon, 'renglon'> & { recount_id?: string | null };

export function enSalidaYEntrada(
  folio: readonly RenglonFolioEntrada[],
  neto: AjusteCalculado,
  prevencion: ReadonlyMap<string, ProductoDePrevencion>,
  op: OpcionesSalidaYEntrada,
): AjusteEnTresDocumentos {
  const bloqueos = [...neto.bloqueos];
  const total = new Map(neto.acta.map((a) => [a.sku, a.diferencia]));
  const salida: Borrador[] = [];
  const entrada: Borrador[] = [];
  const dePrevencion: { documento: AjusteDocumento; r: Borrador }[] = [];
  const dudosos: string[] = [];
  let sinEntrada = 0;
  let sinEntradaImporte = 0;

  for (const it of folio) {
    const sku = String(it.sku ?? '').trim();
    // Lo que el cálculo no pudo poner en el acta ya viene bloqueado o declarado: aquí no se inventa.
    if (!sku || !total.has(sku)) continue;
    const foto = it.foto == null ? 0 : r4(Number(it.foto));
    const c = costoDe(it.costo_folio, it.costo_resuelto, it.costo_fuente_resuelto);
    const renglon = (caso: AjusteCaso, fuente: AjusteFuenteCantidad, cantidad: number, deFoto: number | null, contado: number | null): Borrador => ({
      product_id: it.product_id, sku, nombre: it.nombre, unidad: it.unidad || UNIDAD_BASE, caso, foto: deFoto, contado,
      libro_al_generar: null, fuente_cantidad: fuente, cantidad,
      costo_unitario: c.costo, costo_fuente: c.fuente, costo_veredicto: it.costo_veredicto,
      importe_sin_iva: c.costo == null ? null : r2(cantidad * c.costo),
    });
    if (foto > 0) salida.push(renglon('salida_total', 'foto', foto, foto, null));

    const p = prevencion.get(sku);
    if (!p) {
      const queda = r4(foto + (total.get(sku) as number));
      const entra = r4(queda - Math.min(foto, 0));
      if (entra < 0) { bloqueos.push({ sku, motivo: `El cierre lo dejó en ${queda}: no se puede dar entrada a una cantidad negativa.` }); continue; }
      if (entra > 0) entrada.push(renglon('entrada_del_cierre', 'cierre', entra, foto, queda));
      continue;
    }
    if (!op.prevencion_termino || !p.contado || p.recuento == null) {
      if (foto > 0) {
        sinEntrada++;
        sinEntradaImporte += c.costo == null ? 0 : foto * c.costo;
      }
      continue;
    }
    if (p.movido == null) {
      bloqueos.push({ sku, motivo: 'No se sabe qué se movió en Kepler entre el corte y el conteo de Prevención: su entrada no se puede calcular.' });
      continue;
    }
    if (!cuadraConKepler(foto, p.movido, p.kepler_al_recontar)) dudosos.push(sku);
    const sinFoto = r4(Math.min(foto, 0) + p.movido);
    const dif = r4(p.recuento - sinFoto);
    if (dif === 0) continue;
    dePrevencion.push({
      documento: dif > 0 ? 'N-A-30' : 'N-D-30',
      r: { ...renglon('entrada_de_prevencion', 'recuento_menos_kepler_al_recontar', Math.abs(dif), sinFoto, r4(p.recuento)), recount_id: p.recount_id },
    });
  }

  const lotes: LoteCalculado[] = [];
  const agregar = (seccion: AjusteSeccion, documento: AjusteDocumento, xs: readonly Borrador[]) => {
    if (!xs.length) return;
    const rs = [...xs].sort((a, b) => a.sku.localeCompare(b.sku)).map((r, i) => ({ renglon: i + 1, ...r }));
    lotes.push({
      seccion, documento, renglones: rs, huella: huellaDeLote(seccion, documento, op.fecha_documento, rs),
      cantidad_total: r4(rs.reduce((s, r) => s + r.cantidad, 0)),
      importe_sin_iva: r2(rs.reduce((s, r) => s + (r.importe_sin_iva ?? 0), 0)),
      renglones_sin_costo: rs.filter((r) => r.costo_unitario == null).length,
    });
  };
  agregar('folio', 'N-D-30', salida);
  agregar('folio', 'N-A-30', entrada);
  lotes.push(...neto.lotes.filter((l) => l.seccion === 'negativos_fuera_del_folio'));
  for (const d of ['N-A-30', 'N-D-30'] as const) agregar(SECCION_PREVENCION, d, dePrevencion.filter((x) => x.documento === d).map((x) => x.r));

  // Control (ley 4), sobre los documentos ya armados: lo que entra menos lo que sale es la diferencia del cierre.
  const movido = new Map<string, number>();
  for (const r of entrada) movido.set(r.sku, r4((movido.get(r.sku) ?? 0) + r.cantidad));
  for (const r of salida) movido.set(r.sku, r4((movido.get(r.sku) ?? 0) - r.cantidad));
  const yaBloqueado = new Set(bloqueos.map((b) => b.sku));
  for (const [sku, dif] of total) {
    if (prevencion.has(sku) || yaBloqueado.has(sku) || Math.abs((movido.get(sku) ?? 0) - dif) < 0.0005) continue;
    bloqueos.push({ sku, motivo: `Sus documentos mueven ${movido.get(sku) ?? 0} y el cierre decidió ${dif}: no cuadran.` });
  }

  const declarado = [
    'Sale todo lo que Kepler tenía al corte y entra lo que dejó el cierre. Captura primero la salida.',
    ...neto.declarado.filter((d) => !d.includes('sin costo coherente')),
  ];
  if (dudosos.length)
    declarado.push(`${dudosos.length} producto(s) tenían en Kepler, al contarlos, algo distinto de lo que dicen sus movimientos. Revisa su existencia después de la entrada: ${dudosos.slice(0, 10).join(', ')}${dudosos.length > 10 ? '…' : ''}.`);
  const sinCosto = lotes.reduce((s, l) => s + l.renglones_sin_costo, 0);
  if (sinCosto) declarado.push(`${sinCosto} renglón(es) sin costo coherente: se mueve su cantidad, pero su importe NO se suma (no vale $0).`);
  const netoDelCierre = neto.lotes.filter((l) => l.seccion === 'folio').reduce((s, l) => s + (l.documento === 'N-A-30' ? 1 : -1) * l.importe_sin_iva, 0);
  return { ...neto, lotes, bloqueos, declarado, sin_entrada: sinEntrada, sin_entrada_sin_iva: r2(sinEntradaImporte), neto_del_cierre_sin_iva: r2(netoDelCierre) };
}
