import type { EmbarqueBultoTipo } from './embarque-carga.contract';
import type { ChecadoContenido } from './warehouse-picking-kepler.contract';

/**
 * `[GP.ST.11]` **Qué lleva un bulto**, escaneando su etiqueta (anexo GP-TLMK, D-T13: almacén y embarques, dentro de
 * la Suite). La etiqueta trae sólo el folio, el tipo y el número (`leerCodigoBulto`): el servidor busca los checados
 * de la sucursal con ese folio y arma el contenido con los escaneos del checado (`commercial.check_scans`).
 *
 * - Unidad cerrada (`C`): una caja, la de su lugar entre las etiquetas de cerradas del checado (`etiquetasCJ`).
 * - Caja de paquetería (`P`): lo que se escaneó suelto a esa caja (`check_scans.package_id`).
 *
 * Puede venir más de un pedido: la etiqueta no trae serie ni sucursal y dos folios pueden coincidir en 60 días.
 */
export interface BultoContenidoPedido {
  order_code: string;
  destino: string | null;
  /** «3/12» o «11/12 · P1», como la etiqueta impresa. */
  etiqueta: string;
  /** Dónde está ahora: la posición de embarque (GP.14) o la unidad a la que se subió (GP.15). */
  posicion: string | null;
  subido_a: string | null;
  estiba: number | null;
  renglones: ChecadoContenido[];
}

export type BultoContenidoResponse =
  | { encontrado: true; codigo: string; tipo: EmbarqueBultoTipo; numero: number; pedidos: BultoContenidoPedido[] }
  | { encontrado: false; codigo: string; motivo: string };
