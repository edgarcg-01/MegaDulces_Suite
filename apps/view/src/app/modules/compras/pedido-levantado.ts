import { abreviaturaDeUnidad, type UnidadEscalera, type UnidadLevantada } from '@megadulces/contracts';
import { type CajasDeTraspaso, porCaja } from './pedido-redondeo';

/**
 * `[PQ.197]` **En qué unidad se levantó un traspaso de la mesa**, aislado del componente para probarlo sin montar
 * Angular.
 *
 * DT31 (Francisco, 2026-12-16; firmada por Edgar): «en la unidad levantada es en la que se escribe». La mesa guarda
 * todo en CAJAS y la unidad vivía sólo en el botón: al armar se perdía, y a Morelia Abastos le llegaban paquetes de
 * lo que aquí se pidió en cajas.
 *
 * La regla: **sale lo que la pantalla muestra.** La unidad del traspaso es la del control donde se tecleó o se
 * eligió; si nadie lo tocó, el sugerido va en cajas, que es como se propone.
 *
 * La conversión no vive aquí: es de `pedido-redondeo.ts` (`porCaja`), como las demás del módulo.
 */
const positivo = (n: number): number => (Number(n) > 0 ? Number(n) : 1);

/** Quita el ruido de dividir y multiplicar (7/24 × 24 = 7.000000000000001) sin tapar una fracción de verdad. */
const sinRuido = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Lo que se manda al guardar: la cantidad como se lee en pantalla, el rótulo de Kepler y cuánto trae una. */
export function levantadaEnMesa(cajas: number, factor: number, escalera: ReadonlyArray<UnidadEscalera>, c: CajasDeTraspaso): UnidadLevantada {
  const f = positivo(factor);
  const enCajas = f === positivo(c.mayor);
  const u = escalera.find((x) => x.factor === f);
  // Sin rótulo en Kepler se usa el de siempre; la ficha de quien surte manda después sobre el nombre.
  const rotulo = (u?.rotulo || u?.abr.split('×')[0] || (enCajas ? 'CJA' : f === 1 ? 'PZA' : 'PAQ')).trim().toUpperCase();
  return { cantidad: sinRuido((Number(cajas) || 0) * porCaja(f, c)), unidad: rotulo, factor: enCajas ? positivo(c.cajaDestino) : f };
}

/** «38 en cj · 2 en paq»: en qué van a salir los renglones de traspaso, de más a menos. */
export function unidadesDelPlan(unidades: ReadonlyArray<string | null | undefined>): string {
  const n = new Map<string, number>();
  for (const u of unidades) {
    const a = abreviaturaDeUnidad(u);
    if (a) n.set(a, (n.get(a) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]).map(([u, k]) => `${k.toLocaleString('es-MX')} en ${u}`).join(' · ');
}
