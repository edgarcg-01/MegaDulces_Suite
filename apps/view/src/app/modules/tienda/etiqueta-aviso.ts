import type { RenglonEtiqueta } from './components/label.component';

/**
 * `[ETQ-AVISO.1]` Lo que la cola de la etiquetera dice cuando un renglón no cabe en el papel.
 *
 * ⛔ Antes decía «⚠ 1 no entra», en ámbar, con un título que aconsejaba «Pone en grande la que te
 * falte y se imprime». Una promotora lo leyó como «este producto no pasa» (ALMENDRA CONFITADA 10 KG,
 * 30540, 2026-11-25) y probó con 500 g y con kilo: el aviso no se iba. Medido en prod ese día (sin
 * oferta, precio grande por defecto): **1,901 etiquetas** con algo fuera, y en **las 1,901** lo que
 * cae es sólo un peldaño de mayoreo —todas las presentaciones salen con su precio de lista— y en
 * **ninguna** cambiar el precio grande lo quita. El aviso alarmaba sin motivo y su consejo era falso.
 *
 * Ahora dice QUÉ se queda fuera, y el tono depende de qué es:
 * - sólo peldaños de mayoreo → informativo: la etiqueta sale con todos sus precios;
 * - un precio de lista → advertencia: falta una unidad en el papel (hoy 0 casos, pero la regla de
 *   `recortar` lo permite si una etiqueta trae más de 4 presentaciones con precio).
 */
export interface AvisoFuera {
  /** `true` = sólo cayeron peldaños de mayoreo: la etiqueta sale con todos sus precios de lista. */
  soloMayoreo: boolean;
  /** Lo que se lee en la cola sin pasar el ratón (en una tableta no hay ratón). */
  texto: string;
  /** El detalle para el título: qué precio, desde cuántas y a cuánto. */
  detalle: string;
}

const pesos = (v: number) =>
  '$' + Number(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * El número no se separa de su unidad: en la columna angosta de la cola «caja 10 kg» se partía en
 * «caja 10 / kg» (visto en `:4200`, 2026-11-25). Espacio de no separación sólo entre cifra y unidad.
 */
const pegar = (s: string) => s.replace(/(\d)\s+(?=\D)/g, '$1\u00a0');
const mismo = (a: string, b: string) => a.replace(/\s+/g, ' ') === b.replace(/\s+/g, ' ');

/** «caja 10 kg», «500 g», «kg»: el rótulo con su contenido, sin decir dos veces lo mismo («500 g 500 g»). */
export function nombreDeRenglon(r: RenglonEtiqueta): string {
  const u = r.unidad.toLowerCase();
  const c = (r.contenido ?? '').trim();
  return pegar(!c || mismo(c.replace(/^1\s+/, '').toLowerCase(), u) ? u : `${u} ${c}`);
}

/** «a», «a y b», «a, b y c» — sin repetidos. */
function enLista(xs: string[]): string {
  const u = [...new Set(xs)];
  return u.length <= 1 ? (u[0] ?? '') : `${u.slice(0, -1).join(', ')} y ${u[u.length - 1]}`;
}

const peldano = (r: RenglonEtiqueta) =>
  `el mayoreo de ${nombreDeRenglon(r)} (desde ${r.desde ?? '?'}, a ${pesos(r.precio)} c/u)`;

/** `null` cuando todo cabe: no hay nada que decir. */
export function avisoFuera(fuera: readonly RenglonEtiqueta[]): AvisoFuera | null {
  if (!fuera.length) return null;
  const listas = fuera.filter((r) => !r.mayoreo);
  const peldanos = fuera.filter((r) => r.mayoreo);
  if (!listas.length) {
    return {
      soloMayoreo: true,
      texto: `Sale sin el mayoreo de ${enLista(peldanos.map(nombreDeRenglon))}`,
      detalle: `La etiqueta sale con todos sus precios. No cabe un renglón más, así que queda fuera ${enLista(peldanos.map(peldano))}.`,
    };
  }
  return {
    soloMayoreo: false,
    texto: `No cabe el precio de ${enLista(listas.map(nombreDeRenglon))}`,
    detalle:
      `El papel no da para todas las presentaciones: ${listas.length === 1 ? 'ésa no se imprime' : 'ésas no se imprimen'}` +
      (peldanos.length ? `, ni ${enLista(peldanos.map(peldano))}` : '') +
      '. Si es la que más se vende, ponla en grande.',
  };
}
