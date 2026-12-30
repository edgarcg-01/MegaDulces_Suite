import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  CorteCaja, CorteDeRuta, CortesCajaRespuesta, CortesCajera, ExcepcionCaja, ExcepcionesCajaRespuesta, ExcepcionesCajera,
} from '@megadulces/contracts/pos/protocolo-caja';
import { environment } from '../../../../environments/environment';

/**
 * `[PDV.VAL]` V1 — Las excepciones de la caja de la Suite por cajera, del libro de la caja (sin Kepler). Las ve quien
 * supervisa los arqueos.
 */
@Injectable({ providedIn: 'root' })
export class ExcepcionesCajaService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/commercial/pos/exceptions`;

  /** `sucursal` vacía: todas las que alcanza quien pregunta. */
  listar(desde: string, hasta: string, sucursal = ''): Observable<ExcepcionesCajaRespuesta> {
    return this.http.get<ExcepcionesCajaRespuesta>(this.url, { params: periodoYSucursal(desde, hasta, sucursal) });
  }

  /** `[PDV.AUT]` AUT.2 R2 — Los cortes de la caja por cajera: contado contra lo esperado. */
  cortes(desde: string, hasta: string, sucursal = ''): Observable<CortesCajaRespuesta> {
    return this.http.get<CortesCajaRespuesta>(`${environment.apiUrl}/commercial/pos/shift-closings`, { params: periodoYSucursal(desde, hasta, sucursal) });
  }
}

/** El periodo de la pantalla y, si se eligió, su sucursal. */
export function periodoYSucursal(desde: string, hasta: string, sucursal: string): HttpParams {
  const p = new HttpParams().set('from', desde).set('to', hasta);
  return sucursal ? p.set('warehouse', sucursal) : p;
}

/**
 * `[PDV.AUT]` AUT.2 R2 — Las cajeras de las excepciones más las que sólo tienen un corte en el periodo (su turno se abrió
 * antes y no vendieron en él): sin ellas, un faltante quedaría sin renglón. Las que faltan entran en cero y sin dato de
 * gaveta. Lo real va antes que la práctica, como lo ordena el servidor.
 */
export function cajerasConCortes(cajeras: readonly ExcepcionesCajera[], cortes: readonly CortesCajera[]): ExcepcionesCajera[] {
  const hay = new Set(cajeras.map(claveCajera));
  const solas: ExcepcionesCajera[] = cortes.filter((c) => !hay.has(claveCajera(c))).map((c) => ({
    warehouse_code: c.warehouse_code, actor: c.actor, nombre: c.nombre, practica: c.practica,
    tickets: 0, vendido_con_impuestos: 0, renglones_quitados: 0, quitado_con_impuestos: 0, correcciones_inmediatas: 0,
    tickets_cancelados: 0, cancelado_con_impuestos: 0, gaveta_aperturas: 0, gaveta_sin_orden: 0, retiros: 0, retirado: 0,
    ultimo_evento: c.ultimo_corte,
  }));
  const todas = [...cajeras, ...solas];
  return [...todas.filter((c) => !c.practica), ...todas.filter((c) => c.practica)];
}

/** El resumen de cortes de una cajera, o null si no cortó en el periodo. */
export function corteDe(c: ExcepcionesCajera, cortes: readonly CortesCajera[]): CortesCajera | null {
  const k = claveCajera(c);
  return cortes.find((x) => claveCajera(x) === k) ?? null;
}

/** Los cortes de una cajera, del más nuevo al más viejo. */
export function cortesDe(c: ExcepcionesCajera, todos: readonly CorteCaja[]): CorteCaja[] {
  const k = claveCajera(c);
  return todos.filter((x) => claveCajera(x) === k);
}

/** La celda: qué pasó en sus cortes, con las palabras de la encargada. Faltante y sobrante nunca se netean. */
export function textoCorteCajera(x: CortesCajera): string {
  const partes: string[] = [];
  if (x.faltante > 0) partes.push('Faltan ' + pesosMx(x.faltante));
  if (x.sobrante > 0) partes.push('sobran ' + pesosMx(x.sobrante));
  if (x.cortes_sin_esperado > 0) partes.push(x.cortes_sin_esperado + ' sin lo esperado');
  if (!partes.length) return x.cortes === 1 ? 'Cuadra' : 'Cuadran sus ' + x.cortes + ' cortes';
  const t = partes.join(' · ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** `[RD.CAJA.5]` De una ruta: cuál, quién recibió el dinero y si faltó mercancía devuelta. */
function textoDeLaRuta(r: CorteDeRuta): string {
  const recibio = r.recibio ? 'recibió ' + r.recibio : r.sin_comprobar ? 'recibió supervisor, sin comprobar' : 'nadie lo recibió';
  const n = r.devueltos_sin_mercancia;
  return ' · ' + (r.nombre ?? 'ruta sin identificar') + ' · ' + recibio + (n ? ' · ' + (n === 1 ? '1 ticket devuelto' : n + ' tickets devueltos') + ' sin la mercancía' : '');
}

/** Un corte, en una línea: lo contado contra lo esperado, y quién contó si no fue la cajera. */
export function textoDelCorte(x: CorteCaja): string {
  const quien = (x.contado_por !== x.actor ? ' · contó ' + x.contado_por : '') + (x.ruta ? textoDeLaRuta(x.ruta) : '');
  if (x.esperado === null) return 'Corte: contó ' + pesosMx(x.contado) + ', sin lo esperado en el libro' + quien;
  return 'Corte: contó ' + pesosMx(x.contado) + ' de ' + pesosMx(x.esperado) + ' esperados' + quien;
}

/** La diferencia de un corte con su signo: «−$30.00», «+$12.50» o «Cuadra»; null si no hay con qué comparar. */
export function diferenciaDelCorte(x: CorteCaja): string | null {
  if (x.diferencia === null) return null;
  if (x.diferencia === 0) return 'Cuadra';
  return (x.diferencia < 0 ? '−' : '+') + pesosMx(Math.abs(x.diferencia));
}

function pesosMx(v: number): string {
  return Number(v || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** La llave de un renglón: la misma cajera en dos sucursales, o en práctica y en real, son renglones distintos. */
export function claveCajera(c: Pick<ExcepcionesCajera, 'warehouse_code' | 'actor' | 'practica'>): string {
  return `${c.warehouse_code}|${c.actor}|${c.practica ? 'p' : 'r'}`;
}

/** Los actos de una cajera, en el orden en que llegan (del más nuevo al más viejo). */
export function actosDe(c: ExcepcionesCajera, todos: readonly ExcepcionCaja[]): ExcepcionCaja[] {
  const k = claveCajera(c);
  return todos.filter((x) => claveCajera(x) === k);
}

/** Cuántas excepciones tiene la cajera: lo que se quitó (con supervisor o en 15 s), lo cancelado, lo devuelto, las copias, la gaveta abierta a mano y lo que sigue en espera sin cobrar. */
export function totalExcepciones(c: ExcepcionesCajera): number {
  return c.renglones_quitados + c.correcciones_inmediatas + c.tickets_cancelados + c.gaveta_sin_orden + (c.gaveta_sin_acto ?? 0) + (c.gaveta_sensor_caido ?? 0)
    + (c.tickets_devueltos ?? 0) + (c.reimpresiones ?? 0) + (c.esperas_sin_cobrar ?? 0);
}

/** `[PDV.QR]` Quién lo autorizó y si alguien lo comprobó. Los actos de antes del QR, y los que no piden a nadie, no dicen nada. */
export function textoDeQuienAutorizo(x: Pick<ExcepcionCaja, 'autorizo' | 'autorizacion_comprobada' | 'a_distancia'>): string {
  if (!x.autorizacion_comprobada) return '';
  if (x.a_distancia) return x.autorizacion_comprobada === 'nadie' ? ' · dice «a distancia» y nadie la autorizó' : ` · autorizó a distancia ${x.autorizo ?? 'alguien sin nombre'}`;
  if (x.autorizacion_comprobada === 'nadie') return ' · PIN sin comprobar';
  return ` · autorizó ${x.autorizo ?? 'alguien sin nombre'}${x.autorizacion_comprobada === 'caja' ? ' (comprobado sin conexión)' : ''}`;
}

/** Qué pasó, en una línea, con las palabras de la encargada. El importe va aparte, con su signo. */
export function textoDelActo(x: ExcepcionCaja): string {
  const folio = x.folio ? ` · ticket ${x.folio}` : '';
  // [PDV.SEG] G3: el sensor dejó de avisar; mientras, la gaveta se pudo abrir con la llave sin que se viera.
  if (x.kind === 'gaveta_sensor' && x.motivo === 'declarado') return 'Dijo que la gaveta estaba cerrada y el sensor decía abierta: sin sensor desde aquí';
  if (x.kind === 'gaveta_sensor' && x.motivo === 'no_confirma') return 'La gaveta se abrió dos veces sin que el sensor avisara: sin sensor desde aquí';
  if (x.kind === 'gaveta_sensor') return 'La gaveta se conectó sin sensor: no se ve si la abren';
  // [PDV.SEG] S2: con motivo, la caja la abrió para un retiro o un corte que no se hizo.
  if (x.kind === 'gaveta_abierta' && x.motivo === 'retiro') return 'Abrió la gaveta para un retiro y no lo hizo';
  if (x.kind === 'gaveta_abierta' && x.motivo === 'arqueo') return 'Abrió la gaveta para el corte y no lo entregó';
  if (x.kind === 'gaveta_abierta') return 'Abrió la gaveta a mano, sin cobrar ni retirar';
  // [PDV.ESP] Lo que estuvo en espera se dice: es el incidente que revisa Prevención.
  const espera = x.de_espera ? ' · estuvo en espera' : '';
  const quien = textoDeQuienAutorizo(x);
  if (x.kind === 'ticket_en_espera') return `Puso el ticket en espera y sigue sin cobrarse${folio}`;
  if (x.kind === 'ticket_cancelado') return `Canceló el ticket${x.motivo ? ' · ' + x.motivo : ''}${espera}${folio}${quien}`;
  // [PDV.SEG] S15: la devolución del ticket entero (D9) y la copia impresa de un ticket.
  if (x.kind === 'ticket_devuelto') return `Devolvió el ticket${x.motivo ? ' · ' + x.motivo : ''}${folio}${quien}`;
  if (x.kind === 'ticket_impreso') return (x.copia ? 'Imprimió la copia ' + x.copia : 'Imprimió una copia') + folio;
  const que = x.accion === 'bajar' ? 'Bajó uno de' : 'Quitó';
  const como = x.correccion_inmediata ? 'corrección en 15 s, sin supervisor' : (x.motivo ?? 'con supervisor');
  return `${que} ${x.producto ?? 'un producto'} · ${como}${espera}${folio}${quien}`;
}
