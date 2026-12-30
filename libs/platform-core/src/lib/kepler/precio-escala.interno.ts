/** `[CPK.1.8.2]` Lo que comparten el armador de volumen y el de la ficha única. No sale en el barril de la librería. */
import { n } from './precio-kepler.interno';
import { type EstadoDePrecioEnServidor, peldanos, primerRenglonDeLista, redondearDecimal, type TramoKepler } from './precio-producto.armador';

/** Los niveles de una unidad como están hoy, de la menor cantidad a la mayor. */
export const nivelesDe = (e: EstadoDePrecioEnServidor, unidad: string): TramoKepler[] =>
  e.tramos.filter((t) => t.unidad === unidad).sort((a, b) => n(a.desde) - n(b.desde) || n(a.nivel) - n(b.nivel));

/** Los lugares de la ficha que llevan esa unidad: la ficha puede repetirla (paquete, paquete y caja). */
export const lugaresDe = (e: EstadoDePrecioEnServidor, unidad: string): number[] => {
  const { activos } = peldanos(e.ficha);
  return [0, 1, 2].filter((p) => activos[p] && e.ficha.unidades[p] === unidad);
};

/** El total de la lista con que Kepler calcula los niveles de esa unidad. `null` = no hay o no es uno solo. */
export function costoDe(e: EstadoDePrecioEnServidor, unidad: string): string | null {
  const primero = primerRenglonDeLista(e.lista);
  const totales = [...new Set(lugaresDe(e, unidad).map((p) => n(primero?.totales[p])))];
  return totales.length === 1 && totales[0] > 0 ? redondearDecimal(String(totales[0]), 2) : null;
}
