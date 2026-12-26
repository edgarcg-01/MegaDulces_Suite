import { PRESALE_RETURN_REASONS } from '@megadulces/contracts';
import type { PresaleCollected, PresaleReturnCreateRequest, PresaleReturnTicketLine } from '@megadulces/contracts';

/** `[MCP.72]` Reglas puras de la devolución (anexo DV §4). Los importes se calculan en centavos enteros. */

export interface RenglonTicket { linea: number; sku: string; descripcion: string | null; unidad: string | null; cantidad: number; importe: number }
export interface RenglonNeto extends RenglonTicket { neto: number }
export interface NotaDeKepler { folio: string; fecha: string; importe: number }

/** Lo que una nota puede diferir del importe autorizado por redondeo de Kepler. */
export const TOLERANCIA = 0.5;
const cent = (n: number): number => Math.round(Number(n) * 100);
const Q = 10_000;
const diezmil = (n: number): number => Math.round(Number(n) * Q);

/**
 * Cuánto pagó de verdad por cada renglón: reparte el total del ticket (ya con el descuento de cabecera) en proporción al
 * importe de cada uno. El sobrante de centavos va a los restos mayores, así que los netos suman EXACTO el total.
 */
export function repartirDescuento(lineas: RenglonTicket[], total: number): RenglonNeto[] | null {
  const suma = lineas.reduce((s, l) => s + cent(l.importe), 0);
  const meta = cent(total);
  // Un total por ARRIBA de sus renglones no es un descuento: no se sabe qué es y no se reparte.
  if (suma <= 0 || meta <= 0 || meta > suma + Math.max(5, lineas.length)) return null;
  const partes = lineas.map((l, i) => {
    const exacto = (cent(l.importe) * meta) / suma;
    return { i, base: Math.floor(exacto), resto: exacto - Math.floor(exacto) };
  });
  let falta = meta - partes.reduce((s, p) => s + p.base, 0);
  for (const p of [...partes].sort((a, b) => b.resto - a.resto || a.i - b.i)) {
    if (falta-- <= 0) break;
    p.base += 1;
  }
  return lineas.map((l, i) => ({ ...l, neto: partes[i].base / 100 }));
}

/** Lo que valen `cantidad` unidades más, después de `ya` devueltas. Devolver todo en pedazos suma exacto el neto. */
export function importeDe(l: Pick<RenglonNeto, 'neto' | 'cantidad'>, ya: number, cantidad: number): number {
  const hasta = (q: number) => Math.round((cent(l.neto) * diezmil(q)) / diezmil(l.cantidad));
  return (hasta(ya + cantidad) - hasta(ya)) / 100;
}

export function renglonesDisponibles(netos: RenglonNeto[], devuelto: Map<number, number>): PresaleReturnTicketLine[] {
  return netos.filter((l) => l.cantidad > 0).map((l) => {
    const ya = devuelto.get(l.linea) ?? 0;
    const queda = Math.max(0, (diezmil(l.cantidad) - diezmil(ya)) / Q);
    return {
      ticket_line: l.linea, sku: l.sku, description: l.descripcion, unit: l.unidad, sold: l.cantidad, returned: ya,
      available: queda, available_amount: queda > 0 ? importeDe(l, ya, queda) : 0,
    };
  });
}

const aGranel = (unidad: string | null): boolean => /^K/i.test(String(unidad ?? '').trim());

/** Valida lo capturado contra el ticket y le pone importe. `motivos` vacío = se puede registrar. */
export function armarRenglones(
  pedido: PresaleReturnCreateRequest['lines'] | undefined, netos: RenglonNeto[], devuelto: Map<number, number>,
): { motivos: string[]; lineas: Array<{ l: RenglonNeto; cantidad: number; destino: 'venta' | 'merma'; importe: number }>; total: number } {
  const motivos: string[] = [];
  const lineas: Array<{ l: RenglonNeto; cantidad: number; destino: 'venta' | 'merma'; importe: number }> = [];
  const ya = new Map(devuelto);
  const vistos = new Set<string>();
  if (!Array.isArray(pedido) || !pedido.length) return { motivos: ['Elige al menos un producto'], lineas, total: 0 };
  for (const p of pedido) {
    const l = netos.find((x) => x.linea === Number(p?.ticket_line));
    if (!l) { motivos.push('Un producto no es de este ticket'); continue; }
    const nombre = l.descripcion ?? l.sku;
    const q = Number(p.quantity);
    if (!Number.isFinite(q) || diezmil(q) <= 0) { motivos.push(`${nombre}: escribe una cantidad mayor que cero`); continue; }
    if (!aGranel(l.unidad) && Number.isInteger(l.cantidad) && !Number.isInteger(q)) { motivos.push(`${nombre}: la cantidad va en piezas enteras`); continue; }
    if (p.destination !== 'venta' && p.destination !== 'merma') { motivos.push(`${nombre}: di si vuelve a venta o va a merma`); continue; }
    const llave = `${l.linea}|${p.destination}`;
    if (vistos.has(llave)) { motivos.push(`${nombre}: viene dos veces con el mismo destino`); continue; }
    vistos.add(llave);
    const antes = ya.get(l.linea) ?? 0;
    if (diezmil(antes) + diezmil(q) > diezmil(l.cantidad)) {
      motivos.push(`${nombre}: se vendieron ${l.cantidad} y ya se devolvieron ${devuelto.get(l.linea) ?? 0}`);
      continue;
    }
    lineas.push({ l, cantidad: q, destino: p.destination, importe: importeDe(l, antes, q) });
    ya.set(l.linea, antes + q);
  }
  const total = lineas.reduce((s, x) => s + cent(x.importe), 0) / 100;
  if (!motivos.length && total <= 0) motivos.push('Lo elegido no tiene importe en el ticket: no hay nada que devolver');
  return { motivos, lineas, total };
}

export function motivoDelMotivo(codigo: unknown, nota: unknown): string | null {
  if (!PRESALE_RETURN_REASONS.some((r) => r.code === codigo)) return 'Elige el motivo';
  return codigo === 'otro' && String(nota ?? '').trim().length < 5 ? 'Escribe el motivo (mínimo 5 letras)' : null;
}

/**
 * Cómo se cobró, según la entrega registrada en su guía. `[MCP.79]` R2 `otros` = tarjeta o cheque que declaró la
 * vendedora: con alguno, el cobro es `otro_medio` (no «sin cobrar», que diría que el cliente no pagó). Una venta a
 * CRÉDITO no entra: el cliente no pagó, y para devoluciones es «sin cobrar» (su nota baja lo que debe).
 */
export function comoSeCobro(g: { entregado: boolean; enGuia: boolean; efectivo: number | null; transferencia: number | null; otros?: number | null }): { medio: PresaleCollected; cobrado: number | null } {
  if (!g.entregado) return g.enGuia ? { medio: 'sin_cobrar', cobrado: 0 } : { medio: 'sin_dato', cobrado: null };
  const e = cent(g.efectivo ?? 0);
  const t = cent(g.transferencia ?? 0);
  const o = cent(g.otros ?? 0);
  return { medio: o ? 'otro_medio' : e && t ? 'mixto' : e ? 'efectivo' : t ? 'transferencia' : 'sin_cobrar', cobrado: (e + t + o) / 100 };
}

/**
 * Qué nota de Kepler es de cada devolución autorizada: primero la del mismo importe y, si sólo queda una devolución y una
 * nota, ésa. Lo demás no se adivina. `sueltas` = notas que no son de ninguna devolución de la Suite.
 */
export function repartirNotas(
  autorizadas: Array<{ id: string; amount: number; desde: string }>, notas: NotaDeKepler[], usadas: Set<string>,
): { de: Map<string, NotaDeKepler>; sueltas: NotaDeKepler[] } {
  const libres = notas.filter((n) => !usadas.has(n.folio)).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.folio.localeCompare(b.folio));
  const de = new Map<string, NotaDeKepler>();
  const tomar = (id: string, n: NotaDeKepler) => { de.set(id, n); libres.splice(libres.indexOf(n), 1); };
  for (const r of autorizadas) {
    const n = libres.find((x) => x.fecha >= r.desde && Math.abs(cent(x.importe) - cent(r.amount)) <= cent(TOLERANCIA));
    if (n) tomar(r.id, n);
  }
  const faltan = autorizadas.filter((r) => !de.has(r.id));
  const posibles = faltan.length === 1 ? libres.filter((x) => x.fecha >= faltan[0].desde) : [];
  if (posibles.length === 1) tomar(faltan[0].id, posibles[0]);
  return { de, sueltas: libres };
}

/**
 * Cuánto dinero se regresa: lo que el cliente pagó menos lo que le toca pagar ya con la nota. Si en la puerta pagó sólo lo que
 * se quedó, la nota existe pero no hay nada que regresarle. `null` = no hay registro de cuánto pagó.
 */
export function dineroARegresar(p: { cobrado: number | null; ticket: number; nota: number; notasAntes: number; regresadoAntes: number }): number | null {
  if (p.cobrado == null) return null;
  const debe = cent(p.ticket) - cent(p.notasAntes) - cent(p.nota);
  return Math.min(cent(p.nota), Math.max(0, cent(p.cobrado) - cent(p.regresadoAntes) - Math.max(0, debe))) / 100;
}

/** Acepta `UA2501-0000106` y `01UA2501-0000106`. */
export function folioDeNota(v: unknown): string | null {
  const m = /^(?:\d{2})?(UA(?:21|25)\d{2}-\d{4,10})$/.exec(String(v ?? '').trim().toUpperCase());
  return m ? m[1] : null;
}

/** Por qué no se puede cerrar con esa nota. `motivo` = lo que escribió quien cierra. */
export function motivosParaCerrar(p: {
  autorizado: number; nota: NotaDeKepler; ligada: boolean; hoy: string; fechaTicket: string; motivo: string;
  medio: string; cobro: PresaleCollected; regresa: number | null; puedeOtroDia: boolean;
}): string[] {
  const m: string[] = [];
  const explica = p.motivo.trim().length >= 5;
  if (p.nota.fecha < p.fechaTicket) m.push(`La nota ${p.nota.folio} es anterior al ticket`);
  if (cent(p.nota.importe) <= 0) m.push(`La nota ${p.nota.folio} no tiene importe`);
  if (cent(p.nota.importe) > cent(p.autorizado) + cent(TOLERANCIA)) m.push('La nota es por más de lo autorizado: cancélala en Kepler o registra otra devolución');
  if (cent(p.nota.importe) < cent(p.autorizado) - cent(TOLERANCIA) && !explica) m.push('La nota es por menos de lo autorizado: escribe por qué');
  if (!p.ligada && !explica) m.push('La nota no está ligada al ticket en Kepler: escribe por qué');
  if (!['efectivo', 'sin_dinero'].includes(p.medio) || (p.medio === 'efectivo' && (p.cobro === 'transferencia' || p.cobro === 'mixto' || p.cobro === 'otro_medio'))) {
    m.push('Por ahora sólo se regresa en efectivo lo que se cobró en efectivo: avisa a la encargada');
  }
  if (p.regresa != null && p.regresa > 0 && p.medio === 'sin_dinero') m.push('El cliente ya pagó esa parte: falta regresarle su dinero');
  if (p.regresa === 0 && p.medio === 'efectivo') m.push('El cliente no pagó esa parte: no hay dinero que regresar');
  if (p.medio === 'efectivo' && p.nota.fecha !== p.hoy) {
    if (!p.puedeOtroDia) m.push('La nota no es de hoy: el dinero ya no sale de esta caja sin la encargada. Pídele que la cierre desde su sesión');
    else if (!explica) m.push('La nota no es de hoy: escribe de dónde sale el dinero');
  }
  return m;
}
