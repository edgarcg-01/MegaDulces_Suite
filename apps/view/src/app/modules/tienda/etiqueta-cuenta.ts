import { unidadLegible, type PresentacionPrecio } from '@megadulces/contracts';

/**
 * `[ETQ-CAJA.1]` QUÉ VA AL LADO DEL RÓTULO de una presentación: cuántas unidades trae, no lo que pesa.
 *
 * Reporte de tienda (2026-12-19): «la caja debe decir el número de paquetes que trae, no lo que
 * pesa». La causa estaba en `analytics.v_label_presentations.contenido`. Ahí se calcula el contenido
 * como gramos de la base × factor, y cuando la base es un paquete o una pieza esos gramos salen del
 * NOMBRE del producto. Así, la misma caja salía «15 paquetes» o «1.65 kg» según si el nombre traía
 * gramaje.
 *
 * Medido en prod ese día (sólo lectura, 9 tiendas, con precio de lista): **3,661 productos**
 * imprimían peso donde va la cuenta (3,561 cajas, 100 bultos, 188 paquetes), contra 4,676 cajas
 * que ya decían cuántos paquetes traen. Algunos pesos eran falsos: SALSA CHAMOY SOBRE 10G /900
 * (`00251`) decía «Caja 90 g», porque los 10 g son del sobre y no del paquete.
 *
 * La regla, con las tres decisiones de Edgar (2026-12-19):
 * - **D1.** Si la base CUENTA unidades (pieza, paquete, caja, bulto, cubeta), el renglón dice el
 *   factor del ERP, que es el mismo número con el que Kepler cobra: «Caja 15 paquetes».
 * - **D2.** Si la base es pieza y el producto tiene paquete, la caja dice cuántos PAQUETES trae
 *   («9 paquetes», no «108 piezas») cuando es múltiplo exacto del paquete. Si no lo es, en piezas.
 *   En la tienda 01 es exacto en 369 de 370.
 * - **D3.** Si la base es de PESO (kg o gramaje: lo que se vende a granel), se queda el peso:
 *   «Caja 10 kg». Ahí el kilo es la unidad en que se vende.
 *
 * La presentación BASE conserva su contenido («Paquete 330 g»), porque es el del producto mismo.
 * Una base que no se entiende (`SER`, `IND`) sigue como antes: el contenido si hay y, si no,
 * el factor.
 */
const BASES_QUE_CUENTAN: ReadonlySet<string> = new Set(['PZA', 'PAQ', 'CJA', 'BTO', 'CUB']);

const rotulo = (u: unknown) => String(u ?? '').trim().toUpperCase();

export function cuantasTrae(p: PresentacionPrecio, presentaciones: readonly PresentacionPrecio[]): string | null {
  if (p.origen === 'base') return p.contenido ?? null;
  const base = presentaciones.find((x) => x.origen === 'base');
  const factor = Number(p.factor) || 0;
  const baseU = rotulo(base?.unidad);

  if (base && factor > 1 && BASES_QUE_CUENTAN.has(baseU)) {
    if (baseU === 'PZA' && rotulo(p.unidad) !== 'PAQ') {
      const paq = presentaciones.find((x) => x.origen !== 'base' && rotulo(x.unidad) === 'PAQ' && Number(x.factor) > 1);
      const porPaquete = Number(paq?.factor) || 0;
      if (porPaquete > 1 && factor > porPaquete && factor % porPaquete === 0) {
        return `${factor / porPaquete} ${unidadLegible('PAQ').plural}`;
      }
    }
    return `${factor} ${unidadLegible(base.unidad).plural}`;
  }

  return p.contenido ?? (factor > 1 && base ? `${factor} ${unidadLegible(base.unidad).plural}` : null);
}
