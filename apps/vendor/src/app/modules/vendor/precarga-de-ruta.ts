/**
 * `[VTK.30]` Precargar la ruta al iniciarla: que sin señal se pueda abrir CUALQUIER cliente de la ruta,
 * no sólo los que ya se abrieron con señal en ese teléfono — la regla, sin Angular.
 *
 * Medido el 2026-11-23 en el emulador, sin red: «Mi ruta» abría con su copia, pero el primer cliente
 * daba «No se pudo cargar el pedido de este cliente» porque nunca se había abierto con señal. Con 174
 * clientes en la ruta, el vendedor sólo tenía copia de los que ya había visitado ese día con señal.
 *
 * Cómo se precarga sin castigar el límite de peticiones (60 cada 10 s por IP, compartido con quien esté
 * en la misma red): las fichas salen en UNA petición por página de 200 (`customers?mine=true`, la misma
 * regla que «Mi ruta») y el catálogo, UNA vez por lista de precios (casi siempre una). Nada por cliente.
 * Decisión de David (2026-11-23): siempre al iniciar ruta, también con datos móviles.
 */

/** La lista de precios de un cliente: la suya si existe, si no la de default. La misma regla en todo el vendor. */
export function listaDeCliente<L extends { id: string; is_default?: boolean }>(
  customer: { default_price_list_id?: string | null },
  listas: L[],
): L | undefined {
  return (
    (customer.default_price_list_id ? listas.find((p) => p.id === customer.default_price_list_id) : undefined) ||
    listas.find((p) => p.is_default)
  );
}

/** Agrupa la cartera por lista de precios: un catálogo por grupo. Sin lista = no se puede vender sin señal. */
export function agruparPorLista<C extends { default_price_list_id?: string | null }>(
  clientes: C[],
  listas: Array<{ id: string; is_default?: boolean }>,
): { porLista: Map<string, C[]>; sinLista: C[] } {
  const porLista = new Map<string, C[]>();
  const sinLista: C[] = [];
  for (const c of clientes) {
    const l = listaDeCliente(c, listas);
    if (!l) {
      sinLista.push(c);
      continue;
    }
    if (!porLista.has(l.id)) porLista.set(l.id, []);
    porLista.get(l.id)!.push(c);
  }
  return { porLista, sinLista };
}

/** Páginas a pedir para traer `total` clientes de `porPagina` en `porPagina`, con un tope de seguridad. */
export const MAX_PAGINAS_CARTERA = 10;
export function paginasDeCartera(total: number, porPagina: number): number {
  if (!Number.isFinite(total) || total <= 0 || porPagina <= 0) return 1;
  return Math.min(MAX_PAGINAS_CARTERA, Math.ceil(total / porPagina));
}

export interface ResultadoPrecarga {
  /** Clientes de la ruta que llegaron. */
  clientes: number;
  /** Clientes que quedaron guardados (ficha + su catálogo). */
  guardados: number;
  /** Clientes sin lista de precios: no se pueden vender sin señal. */
  sinLista: number;
  /** Listas cuyo catálogo no se pudo bajar: sus clientes NO quedaron guardados. */
  listasFallidas: number;
  /** Productos del catálogo guardado (suma de las listas). */
  productos: number;
  /** La ruta trae más clientes de los que se pidieron (pasó el tope de páginas). */
  incompleta: boolean;
}

export type EstadoPrecarga =
  | { estado: 'guardando' }
  | { estado: 'ok' | 'parcial' | 'fallo'; texto: string; hora: string };

/**
 * Lo que se le dice al vendedor. `ok` sólo si TODO quedó guardado: lo que faltó se dice con número,
 * nunca se presenta como «tu ruta está lista» (ADR-056).
 */
export function estadoDePrecarga(r: ResultadoPrecarga | null, hora: string): EstadoPrecarga {
  // Un resultado mal formado (sin números) es una falla, nunca «ruta guardada».
  const numeros = r && [r.clientes, r.guardados, r.sinLista, r.listasFallidas, r.productos].every((n) => Number.isFinite(n));
  if (!r || !numeros) return { estado: 'fallo', texto: 'No se pudo guardar tu ruta para trabajar sin señal.', hora };
  if (r.clientes === 0 || r.guardados === 0) {
    return {
      estado: 'fallo',
      texto: r && r.clientes === 0 ? 'Tu ruta de hoy no trae clientes para guardar sin señal.' : 'No se pudo guardar tu ruta para trabajar sin señal.',
      hora,
    };
  }
  const faltan = r.clientes - r.guardados;
  if (faltan > 0 || r.incompleta) {
    const partes = [`${r.guardados} de ${r.clientes} clientes guardados para trabajar sin señal`];
    if (r.sinLista) partes.push(`${r.sinLista} sin lista de precios`);
    if (r.listasFallidas) partes.push(`${r.listasFallidas} catálogo${r.listasFallidas === 1 ? '' : 's'} no bajó`);
    if (r.incompleta) partes.push('la ruta trae más clientes de los que se guardaron');
    return { estado: 'parcial', texto: partes.join(' · ') + '.', hora };
  }
  return {
    estado: 'ok',
    texto: `Ruta guardada para trabajar sin señal: ${r.guardados} clientes y ${r.productos.toLocaleString('es-MX')} productos.`,
    hora,
  };
}

/** ¿Ya se precargó hoy? Para precargar también a quien inició la ruta antes de esta versión. */
export function precargoHoy(ultima: string | null | undefined, hoy: string): boolean {
  return !!ultima && ultima === hoy;
}
