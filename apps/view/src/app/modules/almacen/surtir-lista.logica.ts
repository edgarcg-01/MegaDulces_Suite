import type { SurtidorListaPedido } from '@megadulces/contracts';
import { agruparPorVendedor, type GrupoVendedor } from './pedidos-por-vendedor';
import { pendientesDeOtrosDias, sumarDiasIso, type PendienteDeOtroDia } from './pedidos-por-dia';

/**
 * `[GP.ST.1]` La lista del surtidor de Telemarketing: **los pedidos de HOY por tomar**, por vendedora; los
 * días anteriores se consultan con el calendario (pedido de Desarrollo, 2026-12-09: «que salgan disponibles los
 * de hoy solamente, pero que a base de un calendario puedan checar los de días anteriores»).
 * Lo de otro día no se mezcla con hoy, pero lo que quedó SIN SURTIR tampoco se esconde: se avisa arriba con
 * su fecha y lleva a ese día (la regla de `[MCP.24]`). Puro: se prueba solo (`surtir-lista.logica.spec.ts`).
 */

export interface FilaLista extends SurtidorListaPedido {
  /** Para `agruparPorVendedor`: el nombre de la vendedora de Kepler. */
  seller_name: string | null;
}

/** ¿Sigue sin surtirse? (nadie lo trae). Los de catálogo incompleto cuentan: están esperando. */
export function sinSurtir(p: Pick<SurtidorListaPedido, 'estado'>): boolean {
  return p.estado === 'libre' || p.estado === 'en_tanda' || p.estado === 'sin_catalogo';
}

/** Días ANTERIORES a `hoy` con pedidos sin surtir, el más reciente primero (para el aviso y el calendario). */
export function diasConPendiente(filas: readonly SurtidorListaPedido[], hoy: string): PendienteDeOtroDia[] {
  return pendientesDeOtrosDias(filas, (f) => f.fecha, sinSurtir, hoy).filter((d) => d.fecha < hoy);
}

/** Las cifras del día que se ve: cuántos se pueden tomar y cuántos ya surte alguien. */
export function resumenDelDia(filas: readonly SurtidorListaPedido[], dia: string): { porTomar: number; surtiendo: number } {
  let porTomar = 0;
  let surtiendo = 0;
  for (const f of filas) {
    if (f.fecha !== dia) continue;
    if (f.estado === 'libre' || f.estado === 'en_tanda') porTomar++;
    else if (f.estado === 'tomado') surtiendo++;
  }
  return { porTomar, surtiendo };
}

/** Los pedidos de UN día, agrupados por vendedora; dentro, el más viejo primero (por hora). */
export function gruposDelDia(filas: readonly SurtidorListaPedido[], dia: string): GrupoVendedor<FilaLista>[] {
  const delDia: FilaLista[] = filas.filter((f) => f.fecha === dia).map((f) => ({ ...f, seller_name: f.vendedor_nombre }));
  return agruparPorVendedor(delDia, (f) => f.hora).map((g) => ({
    vendedor: g.vendedor,
    pedidos: [...g.pedidos].sort(porHora),
  }));
}

/** La tabla: los del día que nadie trae (los que surte otra persona y el tuyo van aparte). */
export function gruposPorTomar(filas: readonly SurtidorListaPedido[], dia: string): GrupoVendedor<FilaLista>[] {
  return gruposDelDia(filas.filter(sinSurtir), dia);
}

/** Los del día que ya surte otra persona: plegados debajo de la tabla, con quién y desde cuándo. */
export function tomadosDelDia(filas: readonly SurtidorListaPedido[], dia: string): SurtidorListaPedido[] {
  return filas.filter((f) => f.fecha === dia && f.estado === 'tomado').sort(porHora);
}

/** Lo que ya traes, de cualquier día: va arriba de todo, con «Seguir surtiendo». */
export function tuyos(filas: readonly SurtidorListaPedido[]): SurtidorListaPedido[] {
  return filas.filter((f) => f.estado === 'tuyo').sort((a, b) => a.fecha.localeCompare(b.fecha) || porHora(a, b));
}

function porHora(a: SurtidorListaPedido, b: SurtidorListaPedido): number {
  return (a.hora || '99:99').localeCompare(b.hora || '99:99') || a.folio.localeCompare(b.folio);
}

/** ¿Se puede tocar «Tomar» en este pedido? */
export function sePuedeTomar(p: Pick<SurtidorListaPedido, 'estado'>): boolean {
  return p.estado === 'libre' || p.estado === 'en_tanda' || p.estado === 'tuyo';
}

/** Lo que dice el renglón cuando NO se puede tomar, o la nota de una tanda. `null` = nada que decir. */
export function textoDeEstado(p: Pick<SurtidorListaPedido, 'estado' | 'tomado_por' | 'tomado_desde' | 'sin_catalogo' | 'pedidos_en_ola'>): string | null {
  switch (p.estado) {
    case 'tomado': {
      if (!p.tomado_por) return 'Se está surtiendo desde Reparto';
      const h = horaCorta(p.tomado_desde);
      return `Lo surte ${p.tomado_por}${h ? ` desde las ${h}` : ''}`;
    }
    case 'sin_catalogo':
      return `${p.sin_catalogo} ${p.sin_catalogo === 1 ? 'producto no está' : 'productos no están'} en el catálogo: no se puede surtir aquí`;
    case 'en_tanda': {
      const otros = Math.max(0, p.pedidos_en_ola - 1);
      return `Va junto con ${otros} ${otros === 1 ? 'pedido más' : 'pedidos más'}: se surten juntos`;
    }
    default:
      return null;
  }
}

/** El texto del botón de un pedido que sí se puede tomar: «Tomar» te lo asigna; lo tuyo se sigue. */
export function textoDeAccion(p: Pick<SurtidorListaPedido, 'estado'>): string {
  return p.estado === 'tuyo' ? 'Seguir surtiendo' : 'Tomar';
}

/** «10:45» en hora de México; vacío si no hay fecha válida. */
export function horaCorta(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' });
}

const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «Hoy · miércoles 9 dic», «Ayer · martes 8 dic» o «lunes 7 dic». */
export function fechaLarga(fecha: string, hoy: string): string {
  const [y, m, d] = fecha.split('-').map(Number);
  const base = `${DIAS_LARGOS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MESES[m - 1]}`;
  if (fecha === hoy) return `Hoy · ${base}`;
  if (fecha === sumarDiasIso(hoy, -1)) return `Ayer · ${base}`;
  return base;
}

/** `YYYY-MM-DD` de una celda del calendario de PrimeNG (`month` empieza en 0). */
export function isoDeCelda(c: { year: number; month: number; day: number }): string {
  return `${c.year}-${String(c.month + 1).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`;
}

/** El `Date` local (medianoche) de un `YYYY-MM-DD`, para el calendario; nunca pasa por UTC. */
export function fechaDeIso(fecha: string): Date {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** `YYYY-MM-DD` de un `Date` local (lo que regresa el calendario). */
export function isoDeFecha(f: Date): string {
  return isoDeCelda({ year: f.getFullYear(), month: f.getMonth(), day: f.getDate() });
}
