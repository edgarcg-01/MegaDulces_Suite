/**
 * `[ETQ-PROMO.1]` Los códigos SIMBÓLICOS de Kepler: no son mercancía, no llevan etiqueta.
 *
 * Kepler no permite una línea de venta sin precio, así que las promociones («10 CJS OREO BASE 9 KG = GRATIS
 * 1 CJ MAS»), las bonificaciones («1 EN 10 EN GUMMY POP», «3X2 EN CH POOSH») y los ajustes («PACA DE CARTON
 * P/RECICLAR», «* DESCONTINUADO») viven en el catálogo **como un código más** con un precio de **$0.01**.
 *
 * La pantalla de etiquetas los clasificaba como «precio 0 en la tienda: hay que ponerle precio en Kepler»
 * y el verificador de precios los mostraba como un producto de **$0.01**: las dos cosas son **falsas**: el precio no es 0 (es $0.01) y nadie debe ponérselo, porque no se
 * vende como producto. Medido en producción el 2026-10-22: de **318** códigos sin precio usable en alguna plaza,
 * la regla marca **215** y deja **103** (productos reales con un hueco de precio): **203** están a $0.01 en todas las
 * plazas (pieza y paquete/caja) y **186** llevan «= GRATIS» en el nombre; 12 sólo por nombre y 29 sólo por el $0.01.
 *
 * ── Dónde se usa (una sola regla, tres consumidores) ───────────────────────────────────────────
 *  · etiquetera: el mensaje de «por qué no hay precio» y la marca «Promoción» en su buscador (`[ETQ-PROMO.1/.2]`);
 *  · verificador de precios: avisa «es una promoción» en vez de un precio (`es_promocion`, `pm`);
 *  · Compras › Catálogo: la lista manda las promociones al final (`[PF.12.1]`, en SQL con `PATRON_PROMOCION_PG`).
 *
 * ── Qué cuenta como simbólico (dos señales, cualquiera basta) ──────────────────────────────────────
 *  1. El nombre trae «= GRATIS»: el propio nombre describe una bonificación. Cubre además los que en
 *     alguna tienda sí traen precio real (11 códigos: `78171`, `04023`…), que el precio solo no detecta.
 *  2. **$0.01 en TODAS las plazas donde existe el código** (en la pieza y en el paquete/caja): cubre
 *     «3X2 EN…», «1 EN 10 EN…», «PEGAR 2 SABRITONES…» y el typo «= GRATUS», que el nombre no.
 *
 * ⛔ Lo que NO es una señal: un precio en **0.00**. Un producto nuevo sin precio todavía está a 0 en todas
 * las plazas y sí hay que ponerle precio en Kepler: seguirá saliendo como `sin_precio`. Tampoco basta
 * $0.01 en UNA plaza: un producto real puede tener un precio de paso en una tienda.
 */

/** «= GRATIS» con o sin espacios, en cualquier mayúscula. No casa «GRATUS» (el typo lo agarra la señal 2). */
const PATRON_GRATIS = /=\s*GRATIS\b/i;

export function esNombreDePromocion(nombre: string | null | undefined): boolean {
  return PATRON_GRATIS.test(String(nombre ?? ''));
}

/**
 * `[PF.12.1]` La MISMA regla de `esNombreDePromocion`, en sintaxis de expresión regular de Postgres, para
 * que una consulta (p. ej. el orden de Compras › Catálogo, que manda las promociones al final) la aplique
 * sin copiarla a otro archivo. Se usa con `~*` (sin distinguir mayúsculas, como la bandera `i`) y viaja
 * como BINDING, no pegada en el SQL: `coalesce(p.nombre, '') ~* ?`.
 *
 * ⛔ La única diferencia de escritura es la frontera de palabra: en Postgres `\b` NO es frontera, es el
 * carácter de retroceso (backspace), así que `=\s*GRATIS\b` no casaría NUNCA y la regla se apagaría sin
 * error. La frontera de Postgres es `\y`. La prueba de `codigo-simbolico.spec.ts` lo fija.
 *
 * Medido contra Postgres el 2026-10-29 (base local, 13,634 nombres distintos de `catalog.products`): las dos
 * versiones clasifican igual todos. Única diferencia conocida, sin ningún caso real: una letra ACENTUADA
 * pegada a GRATIS («= GRATISÁ») — la frontera de JS sólo conoce letras ASCII y la de Postgres todas.
 */
export const PATRON_PROMOCION_PG = '=\\s*GRATIS\\y';

/**
 * `[ETQ-PROMO.2]` Marca en los resultados de una BÚSQUEDA cuáles son códigos simbólicos y los manda AL FINAL
 * (sin reordenar el resto): se pueden encontrar por nombre —quien busca «OREO BASE 9 KG» quiere ver qué es—
 * pero marcados «Promoción» y detrás de los productos, para que no se confundan con mercancía.
 *
 * (La primera versión de esto los QUITABA de la lista; Edgar lo probó en local y pidió que el buscador por
 * nombre SÍ los encuentre. Ocultarlos dejaba a quien busca sin saber que existen ni qué son.)
 *
 * @param centavoPorSku   por sku: `true` = $0.01 en todas las plazas; lo que falte se lee como «no sé» (`null`)
 */
export function marcarCodigosSimbolicos<T extends { sku: string | null; name: string | null }>(
  hits: readonly T[], centavoPorSku: ReadonlyMap<string, boolean>,
): Array<T & { es_promocion: boolean }> {
  const marcados = hits.map((h) => ({
    ...h,
    es_promocion: esCodigoSimbolico(h.name, centavoPorSku.get(String(h.sku ?? '').trim()) ?? null),
  }));
  return [...marcados.filter((h) => !h.es_promocion), ...marcados.filter((h) => h.es_promocion)];
}

/**
 * @param nombre           el nombre del código en Kepler (`kdii.c2`)
 * @param centavoEnTodas   `true` si en TODAS las plazas el precio es exactamente $0.01 en pieza y
 *                         paquete/caja; `false` si alguna cotiza distinto; `null` = no se pudo medir
 */
export function esCodigoSimbolico(nombre: string | null | undefined, centavoEnTodas: boolean | null): boolean {
  return esNombreDePromocion(nombre) || centavoEnTodas === true;
}

/**
 * `[MKT.56]` La MECÁNICA de una promoción, derivada de su nombre en Kepler (PM, punto 7: «clasificar
 * promociones»; Mercadotecnia la escribe sólo en el texto, nunca en una columna). La comparten el ranking
 * (servidor) y sus pantallas: una regla, un lugar.
 *
 * Medido en prod (sólo lectura, 2026-11-27) sobre las 233 promociones del universo del ranking: 221
 * (94.8 %) caen en una clase; las 12 restantes casi no son promociones («PACA DE CARTON P/RECICLAR»,
 * «* DESCONTINUADO», «VENTAS AL 8% IEPS») y quedan `sin_clasificar`: nunca se adivina.
 * El orden importa: lo más específico primero («PEGAR…» y «1 EN 10» llevan «= GRATIS» a veces).
 */
export type MecanicaPromocion =
  | 'compra_y_regalo' | 'combo' | 'bonificacion' | 'monto_minimo' | 'pegado' | 'nxm' | 'precio_especial' | 'sin_clasificar';

export const MECANICA_TEXTO: Record<MecanicaPromocion, string> = {
  compra_y_regalo: 'Compra y te regalan',
  combo: 'Combo',
  bonificacion: 'Bonificación (1 en N)',
  monto_minimo: 'Monto mínimo',
  pegado: 'Pegado al producto',
  nxm: '2×1 / 3×2',
  precio_especial: 'Precio especial',
  sin_clasificar: 'Sin clasificar',
};

const REGLAS_MECANICA: Array<[MecanicaPromocion, RegExp]> = [
  ['pegado', /\bPEGA(R|DO)\b/i],                     // «PEGAR 5 PZ … A CADA EXH …»
  ['bonificacion', /^\s*\d+\s+EN\s+\d+\b/i],          // «1 EN 10 EN GUMMY POP»
  ['nxm', /^\s*\d+\s*X\s*\d+\s+EN\b/i],               // «2X1 EN …» (al inicio: «60X90» es una medida)
  ['precio_especial', /\bPOR\s*\$\s*\d/i],            // «1 PACK + 1 TRADICIONAL POR $200»
  ['monto_minimo', /^\s*\$\s*\d/],                    // «$500 MARCA = GRATIS 1 MOCHILA»
  ['combo', /\+.*=\s*GRAT/i],                          // «1 BLS A + 1 BLS B = GRATIS …»
  ['compra_y_regalo', /=\s*GRAT/i],                    // «3 PROD MARCA = GRATIS 1 …»
];

export function mecanicaDePromocion(nombre: string | null | undefined): MecanicaPromocion {
  const n = String(nombre ?? '');
  return (REGLAS_MECANICA.find(([, r]) => r.test(n)) ?? ['sin_clasificar'])[0];
}
