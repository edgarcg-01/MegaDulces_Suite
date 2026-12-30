import {
  TEXTO_DE_LA_DECISION, abreviaturaDeUnidad, estadoDeLaDecision, textoDeCumplido, warehouseName, type DecisionDelReclamo, type TipoDeReclamo,
} from '@megadulces/contracts';
import type { ReceivingClaim } from './receiving-claims.service';

/** `[PQ.112.19]` Un reclamo como se lee y se ordena en la bandeja: cada columna que se ordena tiene su campo. */
export interface ReclamoEnLista extends ReceivingClaim {
  sucursal_t: string;
  proveedor_t: string;
  producto_t: string;
  /** Con signo, para ordenar: lo que faltó es negativo. */
  diferencia_n: number;
  diferencia_t: string;
  decision_t: string;
}

const n = (x: number): string => x.toLocaleString('es-MX', { maximumFractionDigits: 3 });

export const TEXTO_DEL_TIPO: Readonly<Record<TipoDeReclamo, string>> = {
  faltante: 'Faltó', sobrante: 'Llegó de más', dañado: 'Dañado', producto_incorrecto: 'Producto equivocado', caducidad_corta: 'Caducidad corta',
};

export const estaAbierto = (c: Pick<ReceivingClaim, 'status'>): boolean => c.status === 'open' || c.status === 'claimed';

/** «27 pz»; sin unidad si el documento trae más de una. */
export function cantidadDelReclamo(cuanto: number, unidad: string | null): string {
  const u = unidad === 'ambigua' ? '' : abreviaturaDeUnidad(unidad);
  return u ? `${n(cuanto)} ${u}` : n(cuanto);
}

/** «Faltan 27 pz», «Sobra 1 pz», «Dañado: 4 pz». Sin cantidad capturada, lo dice. */
export function diferenciaDelReclamo(c: Pick<ReceivingClaim, 'kind' | 'qty_claimed' | 'qty_unit'>): string {
  if (c.qty_claimed == null) return `${TEXTO_DEL_TIPO[c.kind]}: falta la cantidad`;
  const cuanto = cantidadDelReclamo(c.qty_claimed, c.qty_unit);
  if (c.kind === 'faltante') return `${c.qty_claimed === 1 ? 'Falta' : 'Faltan'} ${cuanto}`;
  if (c.kind === 'sobrante') return `${c.qty_claimed === 1 ? 'Sobra' : 'Sobran'} ${cuanto}`;
  return `${TEXTO_DEL_TIPO[c.kind]}: ${cuanto}`;
}

/** En qué va: lo que se decidió, o cómo terminó. */
export function decisionDelReclamo(c: Pick<ReceivingClaim, 'status' | 'decision'>): string {
  if (c.status === 'open') return 'Falta decidir';
  if (c.status === 'claimed') return c.decision ? TEXTO_DE_LA_DECISION[c.decision] : 'Reclamado';
  if (c.status === 'written_off') return 'No se recuperó';
  if (c.status === 'discarded') return c.decision === 'vale_mal' ? TEXTO_DE_LA_DECISION.vale_mal : 'Error de conteo';
  return c.decision === 'aceptar_sobrante' ? TEXTO_DE_LA_DECISION.aceptar_sobrante : textoDeCumplido(c.decision);
}

export function reclamoEnLista(c: ReceivingClaim): ReclamoEnLista {
  return {
    ...c,
    sucursal_t: warehouseName(c.warehouse_code),
    proveedor_t: c.supplier_name || c.responsible_label || c.responsible_code || 'Sin proveedor',
    producto_t: c.product_name || c.sku || 'Sin producto',
    diferencia_n: (c.qty_claimed ?? 0) * (c.kind === 'sobrante' ? 1 : -1),
    diferencia_t: diferenciaDelReclamo(c),
    decision_t: decisionDelReclamo(c),
  };
}

export interface TotalDeReclamos { cuantos: number; reclamado: number; deMas: number; sinImpuestos: number }

/** Lo de los renglones a la vista, en centavos. Tres sumas: lo que se reclama, lo que llegó de más y lo que no trae impuestos. */
export function totalDeReclamos(filas: readonly ReceivingClaim[]): TotalDeReclamos {
  const suma = (de: (c: ReceivingClaim) => boolean) => filas.reduce((s, c) => s + (c.amount != null && de(c) ? Math.round(c.amount * 100) : 0), 0) / 100;
  const con = (c: ReceivingClaim) => c.amount_source === 'con_impuesto';
  return {
    cuantos: filas.length,
    reclamado: suma((c) => con(c) && c.kind !== 'sobrante'),
    deMas: suma((c) => con(c) && c.kind === 'sobrante'),
    sinImpuestos: suma((c) => !con(c)),
  };
}

/** Los de la misma recepción y el mismo tipo que nadie ha decidido: se deciden juntos. Incluye al que se le pasa. */
export function delMismoVale(c: ReceivingClaim, filas: readonly ReclamoEnLista[]): ReclamoEnLista[] {
  const mismaRecepcion = (x: ReceivingClaim) => (c.entry_write_id || x.entry_write_id ? x.entry_write_id === c.entry_write_id : x.folio === c.folio && x.warehouse_id === c.warehouse_id);
  return filas.filter((x) => x.status === 'open' && x.kind === c.kind && mismaRecepcion(x));
}

/** «los 3 que faltaron»: a cuáles se les pone la misma decisión. */
export function cualesDelVale(c: Pick<ReceivingClaim, 'kind'>, cuantos: number): string {
  return `los ${cuantos} ${c.kind === 'faltante' ? 'que faltaron' : c.kind === 'sobrante' ? 'que sobraron' : 'del vale'}`;
}

/** Las decisiones que ya no valen. Si se cerró sin una decisión nueva («fue error de conteo»), ninguna es la que vale. */
export function decisionesAnteriores(c: Pick<ReceivingClaim, 'status' | 'decision' | 'decisions'>): DecisionDelReclamo[] {
  const todas = c.decisions ?? [];
  const vigente = c.status === 'claimed' || (!!c.decision && estadoDeLaDecision(c.decision) === c.status);
  return vigente ? todas.slice(0, -1) : todas;
}

/** El que sigue por decidir, en el orden de la lista, después de los ya resueltos. `null`: no queda ninguno. */
export function siguientePorDecidir(filas: readonly ReclamoEnLista[], resueltos: ReadonlySet<string>): ReclamoEnLista | null {
  const desde = filas.reduce((ult, x, i) => (resueltos.has(x.id) ? i : ult), -1);
  const quedan = (x: ReclamoEnLista) => x.status === 'open' && !resueltos.has(x.id);
  return filas.slice(desde + 1).find(quedan) ?? filas.find(quedan) ?? null;
}
