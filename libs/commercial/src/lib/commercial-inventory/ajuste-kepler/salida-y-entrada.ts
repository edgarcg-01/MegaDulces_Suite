import type { Knex } from 'knex';
import type { AjusteCaso, AjusteDocumento, AjusteFuenteCantidad, AjusteRenglon, AjusteSeccion } from '@megadulces/contracts';
import { costoDe, huellaDeLote, UNIDAD_BASE, type AjusteCalculado, type LoteCalculado, type RenglonFolioEntrada } from './ajuste-contra-la-foto';

/**
 * ⭐ `[ICR.8E.44]` **Sale todo, entra lo contado y Prevención corrige lo suyo** (Edgar, 2026-12-29): «se hace un ajuste de
 * salida de todo el inventario, se cuenta, se hace una entrada por lo contado; en rectificación se le hace una salida por lo
 * viejo y una entrada por lo rectificado».
 *
 *   1. **Salida** (`N-D-30`, sección `folio`): todo lo que Kepler tenía al corte.
 *   2. **Entrada** (`N-A-30`, sección `folio`): TODO lo contado, también lo que revisa Prevención, con lo contado al cierre.
 *   3. **Rectificación** (sección `prevencion`), cuando terminan su lista y sólo de lo que cambió: salida de lo viejo
 *      (`N-D-30`) y entrada de lo rectificado (`N-A-30`), en ese orden.
 *
 * Reemplaza a `[ICR.8E.34]` (2026-12-28), donde lo de Prevención salía y se quedaba sin existencia hasta que terminaran.
 *
 * `enSalidaYEntrada` es pura. No vuelve a decidir nada: recibe el cálculo de siempre (`calcularAjusteContraFoto`) y lo reparte en
 * documentos. El control es que, en cada producto, `entrada − salida` sea la diferencia que ese cálculo ya verificó contra
 * el cierre. Lo vendido después del corte se conserva: se escribe cuánto sale y cuánto entra, nunca «la existencia es X».
 *
 * ── Los negativos ─────────────────────────────────────────────────────────
 * De un negativo no hay nada que sacar: su entrada lo sube a cero y suma lo contado (−5 contado en 3 → entran 8).
 *
 * Uno que revisa Prevención y nadie encontró se queda como está: no hay conteo que afirmar.
 *
 * ── Lo de Prevención ──────────────────────────────────────────────────────
 * «Lo viejo» es lo que entró con lo contado al cierre más lo que se movió desde el corte hasta que lo recontaron. Ejemplo, con
 * foto 100, 60 contadas, 5 vendidas y 90 al recontar: salen 100, entran 60; después salen 55 y entran 90. Kepler queda en 90, y
 * lo vendido después del recuento se conserva. Si se vendió más de lo contado, lo viejo es negativo: no hay nada que sacar y la
 * entrada lo sube a cero y suma lo recontado. Da lo mismo cuándo se capturen los documentos; por eso lo que Kepler decía en
 * ese momento sólo se usa como testigo.
 *
 * `[ICR.8E.45]` **Un lugar que el recuento no visitó se queda con su primer conteo**, sea de bodega o de tienda (Edgar,
 * 2026-12-29: «apliquemos lo de bodega + lo recontado en tienda», y después «autorizo sumar»). Medido en INV-2026-00034: 131
 * recuentos cerraron sin pasar por la bodega donde el primer conteo encontró el producto, y 43 sin pasar por un anaquel de la
 * tienda; rectificar sólo con lo visitado borraba esa mercancía de Kepler. Ver `loRectificado`.
 *
 * ⛔ Lo que no tiene ficha en Kepler de la sucursal no puede entrar, y lo contado en una unidad sin equivalencia no es una
 * cantidad: ninguno de los dos entra con lo contado al cierre, y se declaran.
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
  /** Lo que se contó en los lugares que visitó el recuento. */
  recuento: number | null;
  /** Lo que el primer conteo dejó en los lugares que el recuento no visitó; `null` = no se sabe cuánto; sin dato, nada. */
  sin_visitar?: number | null;
  /** Lo contado con que cerró el inventario; `null` = el cierre no lo dejó escrito. */
  contado_al_cierre: number | null;
  /** El cierre ya decidió con cuánto queda (no es de clase P) y aun así está en la lista: «lo viejo» es eso, no lo contado. */
  lo_fijo_el_cierre: boolean;
  /** Se leyeron las fichas de Kepler de la sucursal y ésta no está. */
  sin_ficha: boolean;
  /** Entradas menos salidas del kárdex, del corte a cuando lo contaron; `null` = no se pudo medir. */
  movido: number | null;
  /** Lo que la pantalla leyó de Kepler al contarlo. Sólo es testigo. */
  kepler_al_recontar: number | null;
}

/**
 * ¿Lo que Kepler decía al contarlo cuadra con el kárdex? Hay tres momentos posibles: sin ningún documento, con la salida
 * capturada, y con la salida y la entrada (`viejo`).
 */
export function cuadraConKepler(foto: number, movido: number, kepler: number | null, viejo?: number): boolean {
  if (kepler == null) return true;
  const antes = foto + movido;
  const tolera = Math.max(1, Math.abs(foto) * 0.1);
  return [antes, antes - Math.max(foto, 0), viejo ?? antes].some((x) => Math.abs(kepler - x) <= tolera);
}

/**
 * Con cuánto queda un producto recontado: lo de los lugares visitados más lo de los lugares que nadie volvió a ver.
 *
 * Si los visitados ya tienen por sí solos todo lo del primer conteo (con lo que se movió desde el corte), lo demás ya se pasó a
 * ellos y sumarlo lo contaría dos veces. Medido: 600 en tienda y 600 en bodega; al recontar, la tienda sola tenía 1,176.
 */
export function loRectificado(
  p: { recuento: number; sin_visitar: number; contado_al_cierre: number | null; movido: number },
): { cantidad: number; sumado: number; ya_estaba: boolean } {
  const recuento = r4(p.recuento);
  const falta = r4(p.sin_visitar);
  if (falta <= 0) return { cantidad: recuento, sumado: 0, ya_estaba: false };
  if (recuento >= r4((p.contado_al_cierre ?? 0) + p.movido)) return { cantidad: recuento, sumado: 0, ya_estaba: true };
  return { cantidad: r4(recuento + falta), sumado: falta, ya_estaba: false };
}

export interface OpcionesSalidaYEntrada {
  fecha_documento: string;
  /** Prevención contó todo lo suyo (o no le tocó nada). Antes de eso, su rectificación no se arma. */
  prevencion_termino: boolean;
}

export interface AjusteEnTresDocumentos extends AjusteCalculado {
  /** Productos que Prevención todavía no revisa: están en Kepler con lo contado al cierre. */
  sin_revisar: number;
  /** Lo que entró menos lo que salió de esos productos, a costo sin IVA: no se da por bueno. Sin costo, no se suma. */
  sin_revisar_sin_iva: number;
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
  const sinFicha: string[] = [];
  const sinUnidad: string[] = [];
  const sumados: string[] = [];
  const yaEstaban: string[] = [];
  /** Con qué tiene que quedar cada producto de Prevención, sacado de lo que se contó y no de los documentos. */
  const debeQuedar = new Map<string, { foto: number; movido: number; queda: number }>();
  let sinRevisar = 0;
  let sinRevisarImporte = 0;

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
    const negativo = Math.min(foto, 0);
    let entra: number;
    let quedo: number;
    if (!p || p.lo_fijo_el_cierre) {
      quedo = r4(foto + (total.get(sku) as number));
      entra = r4(quedo - negativo);
      if (entra < 0) { bloqueos.push({ sku, motivo: `El cierre lo dejó en ${quedo}: no se puede dar entrada a una cantidad negativa.` }); continue; }
    } else {
      const conteo = p.contado_al_cierre == null ? 0 : r4(p.contado_al_cierre);
      if (conteo < 0) { bloqueos.push({ sku, motivo: `Se contó ${conteo}: no se puede dar entrada a una cantidad negativa.` }); continue; }
      entra = conteo > 0 && !p.sin_ficha && !it.no_comparable ? r4(conteo - negativo) : 0;
      if (conteo > 0 && p.sin_ficha) sinFicha.push(sku);
      else if (conteo > 0 && it.no_comparable) sinUnidad.push(sku);
      quedo = entra > 0 ? conteo : negativo;
    }
    if (entra > 0) entrada.push(renglon('entrada_del_cierre', 'cierre', entra, foto, quedo));
    if (!p) continue;
    debeQuedar.set(sku, { foto, movido: 0, queda: quedo });

    if (!op.prevencion_termino || !p.contado || p.recuento == null) {
      if (foto > 0 || entra > 0) {
        sinRevisar++;
        // Lo que ya fijó el cierre se da por bueno mientras no lo recuenten: su diferencia sí cuenta en el neto.
        sinRevisarImporte += c.costo == null || p.lo_fijo_el_cierre ? 0 : (entra - Math.max(foto, 0)) * c.costo;
      }
      continue;
    }
    if (p.sin_ficha) { if (!sinFicha.includes(sku)) sinFicha.push(sku); continue; }
    if (p.movido == null) {
      bloqueos.push({ sku, motivo: 'No se sabe qué se movió en Kepler entre el corte y el conteo de Prevención: su rectificación no se puede calcular.' });
      continue;
    }
    if (p.sin_visitar === null) {
      bloqueos.push({ sku, motivo: 'El recuento no pasó por un lugar donde el primer conteo lo encontró, y no se sabe cuánto había ahí: lo contado por lugar no suma lo del cierre.' });
      continue;
    }
    const viejo = r4(quedo + p.movido);
    const final = loRectificado({ recuento: p.recuento, sin_visitar: p.sin_visitar ?? 0, contado_al_cierre: p.contado_al_cierre, movido: p.movido });
    const recuento = final.cantidad;
    if (final.sumado > 0) sumados.push(sku);
    if (final.ya_estaba) yaEstaban.push(sku);
    if (!cuadraConKepler(foto, p.movido, p.kepler_al_recontar, viejo)) dudosos.push(sku);
    debeQuedar.set(sku, { foto, movido: p.movido, queda: recuento });
    if (recuento === viejo) continue;
    const linea = (documento: AjusteDocumento, caso: AjusteCaso, fuente: AjusteFuenteCantidad, cantidad: number) => {
      if (cantidad > 0) dePrevencion.push({ documento, r: { ...renglon(caso, fuente, cantidad, viejo, recuento), recount_id: p.recount_id } });
    };
    linea('N-D-30', 'salida_de_lo_viejo', 'cierre_y_movimientos', viejo);
    linea('N-A-30', 'entrada_de_prevencion', viejo < 0 ? 'recuento_menos_kepler_al_recontar' : 'recuento', r4(recuento - Math.min(viejo, 0)));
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
  for (const d of ['N-D-30', 'N-A-30'] as const) agregar(SECCION_PREVENCION, d, dePrevencion.filter((x) => x.documento === d).map((x) => x.r));

  // Control (ley 4), sobre los documentos ya armados: lo que entra menos lo que sale es la diferencia del cierre.
  const movido = new Map<string, number>();
  for (const r of entrada) movido.set(r.sku, r4((movido.get(r.sku) ?? 0) + r.cantidad));
  for (const r of salida) movido.set(r.sku, r4((movido.get(r.sku) ?? 0) - r.cantidad));
  const yaBloqueado = new Set(bloqueos.map((b) => b.sku));
  for (const [sku, dif] of total) {
    const p = prevencion.get(sku);
    if ((p && !p.lo_fijo_el_cierre) || yaBloqueado.has(sku) || Math.abs((movido.get(sku) ?? 0) - dif) < 0.0005) continue;
    bloqueos.push({ sku, motivo: `Sus documentos mueven ${movido.get(sku) ?? 0} y el cierre decidió ${dif}: no cuadran.` });
  }
  // El mismo control en lo de Prevención: foto, documentos y movimientos tienen que dar lo que se contó.
  for (const { documento, r } of dePrevencion) movido.set(r.sku, r4((movido.get(r.sku) ?? 0) + (documento === 'N-A-30' ? 1 : -1) * r.cantidad));
  for (const [sku, x] of debeQuedar) {
    const da = r4(x.foto + (movido.get(sku) ?? 0) + x.movido);
    if (!yaBloqueado.has(sku) && Math.abs(da - x.queda) >= 0.0005) bloqueos.push({ sku, motivo: `Con sus documentos quedaría en ${da} y se contaron ${x.queda}: no cuadran.` });
  }

  const declarado = [
    'Sale todo lo que Kepler tenía al corte y entra todo lo contado. Captura primero la salida.',
    ...neto.declarado.filter((d) => !d.includes('sin costo coherente')),
  ];
  if (sinFicha.length)
    declarado.push(`${sinFicha.length} producto(s) de Prevención no tienen ficha con unidad en Kepler de la sucursal y no pueden entrar: ${sinFicha.sort().slice(0, 10).join(', ')}${sinFicha.length > 10 ? '…' : ''}.`);
  if (sinUnidad.length)
    declarado.push(`${sinUnidad.length} producto(s) se contaron en una unidad que no se puede convertir: no entran con ese conteo, entran con el de Prevención: ${sinUnidad.sort().slice(0, 10).join(', ')}${sinUnidad.length > 10 ? '…' : ''}.`);
  if (sumados.length)
    declarado.push(`${sumados.length} producto(s) se recontaron sin pasar por todos los lugares donde se habían contado: se rectifican con lo recontado más lo que el primer conteo dejó en los que faltaron: ${sumados.sort().slice(0, 10).join(', ')}${sumados.length > 10 ? '…' : ''}.`);
  if (yaEstaban.length)
    declarado.push(`${yaEstaban.length} producto(s) ya tenían en lo recontado todo lo del primer conteo: los lugares que faltaron no se sumaron, porque esa mercancía ya se había pasado: ${yaEstaban.sort().slice(0, 10).join(', ')}${yaEstaban.length > 10 ? '…' : ''}.`);
  if (dudosos.length)
    declarado.push(`${dudosos.length} producto(s) tenían en Kepler, al contarlos, algo distinto de lo que dicen sus movimientos. Revisa su existencia después de la rectificación: ${dudosos.slice(0, 10).join(', ')}${dudosos.length > 10 ? '…' : ''}.`);
  const sinCosto = lotes.reduce((s, l) => s + l.renglones_sin_costo, 0);
  if (sinCosto) declarado.push(`${sinCosto} renglón(es) sin costo coherente: se mueve su cantidad, pero su importe NO se suma (no vale $0).`);
  const netoDelCierre = neto.lotes.filter((l) => l.seccion === 'folio').reduce((s, l) => s + (l.documento === 'N-A-30' ? 1 : -1) * l.importe_sin_iva, 0);
  return { ...neto, lotes, bloqueos, declarado, sin_revisar: sinRevisar, sin_revisar_sin_iva: r2(sinRevisarImporte), neto_del_cierre_sin_iva: r2(netoDelCierre) };
}
