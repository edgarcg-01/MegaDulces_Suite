/**
 * `[PDV.R1]` El libro de la caja en el EQUIPO: cada acto se escribe aquí primero y después sube a la central (ADR-135).
 *
 * Esta clase es la lógica; no sabe de IndexedDB ni de HTTP. Recibe el almacén, el candado, la huella y la subida, así
 * que se prueba en memoria (`libro-caja.spec.ts`) y en el navegador la arma `LibroCajaService` con Dexie y la API.
 *
 * Lo que promete, y por qué:
 *  · **Se escribe primero en la caja.** `anotar` no regresa hasta que el evento quedó guardado; la pantalla no dice
 *    «Cobrado» antes (protocolo, regla 3).
 *  · **Un consecutivo por caja, sin huecos, aunque haya dos pestañas abiertas.** Armar el siguiente eslabón lee el
 *    último y escribe el nuevo bajo un candado del navegador (Web Locks), y el almacén rechaza un consecutivo repetido.
 *  · **Nada se tira.** Un rechazo de la central se conserva con su motivo y se muestra (regla 6); lo único que se borra
 *    es lo confirmado bajo la marca de agua, y aun eso se guarda unos días.
 */
import { BORDES_DE_TURNO, marcaDePoda, turnoDelLibro, type TurnoDelLibro } from './turno-del-libro';
import {
  partirEnLotes, sellarEvento, siguienteEvento, destinoDelResultado, fechaHoraConZona, LOTE_CAJA_MAX,
  type DatosDeEvento, type DestinoLocal, type EventoCaja, type RespuestaLoteCaja, type Sha256Hex, type TipoEventoCaja,
} from '@megadulces/contracts/pos/protocolo-caja';

/** Dónde está la copia local de un evento. `pendiente`: todavía no se intenta subir. */
export type DestinoEvento = 'pendiente' | DestinoLocal;

export interface EventoLocal {
  ev: EventoCaja;
  destino: DestinoEvento;
  motivo?: string;
  detalle?: string;
  intentos: number;
  /** Cuándo contestó la central por última vez sobre este evento (hora del equipo). */
  contestado_at?: string;
}

export interface IdentidadCaja {
  /** Lo genera la caja la primera vez y no cambia: es con lo que firma su libro. */
  device_id: string;
  /** null hasta que una encargada la registra en una sucursal. */
  warehouse_code: string | null;
  label: string | null;
  registrada: boolean;
  /**
   * El folio de ticket más alto que esta caja anotó (`P-000123` → 123). Sobrevive a la recarga y a la poda de la copia
   * local: sin él, el folio volvía a `P-000001` cada vez que se abría la caja (medido en prod el 2026-12-21: P-000001
   * trece veces en el mismo equipo). Ausente en una caja anterior al cambio.
   */
  ultimo_folio?: number;
}

export interface AlmacenLibro {
  identidad(): Promise<IdentidadCaja | null>;
  guardarIdentidad(i: IdentidadCaja): Promise<void>;
  /** El último eslabón guardado (el de seq más alto), o null. */
  ultimo(): Promise<{ seq: number; hash: string } | null>;
  /** Agrega un evento nuevo. DEBE fallar si ese consecutivo ya existe: es la segunda capa contra un hueco o un doble. */
  agregar(e: EventoLocal): Promise<void>;
  /** Lo que falta subir, en orden de consecutivo. */
  porSubir(limite: number): Promise<EventoLocal[]>;
  marcar(seq: number, cambios: Partial<Omit<EventoLocal, 'ev'>>): Promise<void>;
  /** Los `guardado` con seq ≤ marca pasan a `confirmado` (la marca subió). Devuelve cuántos. */
  confirmarHasta(marca: number): Promise<number>;
  /** Borra los confirmados con seq ≤ marca que ya se contestaron antes de `antesDe`. Devuelve cuántos. */
  borrarConfirmados(marca: number, antesDe: string): Promise<number>;
  conteo(): Promise<Partial<Record<DestinoEvento, number>>>;
  /**
   * `[PDV.AUT]` Los eventos desde el último cuyo tipo está en `tipos` (inclusive) hasta el final, en orden de consecutivo.
   * Si ninguno es de esos tipos, todos.
   */
  desdeElUltimo(tipos: readonly TipoEventoCaja[]): Promise<EventoCaja[]>;
}

export interface DependenciasLibro {
  sha256: Sha256Hex;
  uuid: () => string;
  ahora: () => Date;
  /** Exclusión mutua entre pestañas del mismo equipo (Web Locks); el nombre separa el candado de anotar del de subir. */
  candado: <T>(nombre: string, fn: () => Promise<T>) => Promise<T>;
  /** Sube un lote a la central. Lanza si no hubo respuesta (sin red, 5xx, 403…). */
  subir: (deviceId: string, eventos: EventoCaja[]) => Promise<RespuestaLoteCaja>;
}

export interface Acto {
  kind: TipoEventoCaja;
  actor: string;
  authorized_by?: string | null;
  payload: Record<string, unknown>;
}

export type ResultadoSubida =
  | { estado: 'nada' }
  | { estado: 'sin_registro' }
  | { estado: 'subido'; nuevos: number; alarmas: number; marca: number; huecos: number[] }
  | { estado: 'sin_respuesta'; error: string; subidosAntes: number };

/** Cuántos días se guarda en el equipo lo ya confirmado por la central, por si hay que mirarlo ahí. */
export const DIAS_DE_COPIA = 3;

export class LibroCaja {
  constructor(private readonly almacen: AlmacenLibro, private readonly dep: DependenciasLibro) {}

  /** La identidad de esta caja; la primera vez genera su id y la guarda. */
  async identidad(): Promise<IdentidadCaja> {
    return this.dep.candado('caja-libro-anotar', async () => {
      const ya = await this.almacen.identidad();
      if (ya) return ya;
      const nueva: IdentidadCaja = { device_id: this.dep.uuid(), warehouse_code: null, label: null, registrada: false };
      await this.almacen.guardarIdentidad(nueva);
      return nueva;
    });
  }

  /** La central confirmó el registro de esta caja en una sucursal. */
  async registrada(warehouseCode: string, label: string): Promise<IdentidadCaja> {
    const i = await this.identidad();
    const r: IdentidadCaja = { ...i, warehouse_code: warehouseCode.trim(), label: label.trim(), registrada: true };
    await this.almacen.guardarIdentidad(r);
    // Lo que esperaba el registro vuelve a la fila de subida.
    for (const e of await this.almacen.porSubir(Number.MAX_SAFE_INTEGER)) {
      if (e.destino === 'esperar_registro') await this.almacen.marcar(e.ev.seq, { destino: 'reintentar' });
    }
    return r;
  }

  /**
   * Escribe un acto en el libro de la caja y regresa el evento ya guardado. Lanza si la caja no tiene sucursal todavía
   * (sin sucursal el evento no se podría subir nunca) o si el almacén no pudo guardarlo: en los dos casos el acto NO
   * pasó y la pantalla tiene que decirlo.
   */
  async anotar(acto: Acto): Promise<EventoCaja> {
    return this.dep.candado('caja-libro-anotar', async () => {
      const id = (await this.almacen.identidad()) ?? null;
      if (!id) throw new Error('Esta caja todavía no tiene identidad: ábrela de nuevo.');
      if (!id.warehouse_code) throw new Error('Esta caja no está registrada en una sucursal: pide a la encargada que la registre.');
      const datos: DatosDeEvento = {
        event_id: this.dep.uuid(), kind: acto.kind, occurred_at: fechaHoraConZona(this.dep.ahora()),
        warehouse_code: id.warehouse_code, actor: acto.actor, authorized_by: acto.authorized_by ?? null, payload: acto.payload,
      };
      const ev = await sellarEvento(siguienteEvento(id.device_id, await this.almacen.ultimo(), datos), this.dep.sha256);
      await this.almacen.agregar({ ev, destino: 'pendiente', intentos: 0 });
      const n = numeroDeFolio(acto.payload['folio']);
      if (n !== null && n > (id.ultimo_folio ?? 0)) {
        // El acto ya quedó escrito: si guardar el número fallara, no se desdice; `siguienteFolio` también lee los actos.
        try { await this.almacen.guardarIdentidad({ ...((await this.almacen.identidad()) ?? id), ultimo_folio: n }); } catch { /* lo cubren los actos */ }
      }
      return ev;
    });
  }

  /**
   * Sube lo pendiente, lote por lote, y aplica lo que contesta la central. Si un lote no tiene respuesta, se detiene
   * ahí: lo que no subió sigue pendiente y se intenta en la siguiente vuelta. Nunca dos subidas a la vez.
   */
  async subirPendientes(): Promise<ResultadoSubida> {
    return this.dep.candado('caja-libro-subir', async () => {
      const id = await this.almacen.identidad();
      if (!id?.registrada) return { estado: 'sin_registro' };
      const todos = (await this.almacen.porSubir(LOTE_CAJA_MAX * 4)).filter((e) => e.destino !== 'esperar_registro');
      if (!todos.length) return { estado: 'nada' };
      let nuevos = 0;
      let alarmas = 0;
      let ultima: RespuestaLoteCaja | null = null;
      for (const lote of partirEnLotes(todos.map((e) => e.ev))) {
        let r: RespuestaLoteCaja;
        try {
          r = await this.dep.subir(id.device_id, lote);
        } catch (e) {
          return { estado: 'sin_respuesta', error: (e as Error)?.message ?? String(e), subidosAntes: nuevos };
        }
        ultima = r;
        const ahora = fechaHoraConZona(this.dep.ahora());
        const intentos = new Map(todos.map((e) => [e.ev.seq, e.intentos]));
        const contestados = new Set<number>();
        for (const res of r.resultados) {
          const destino = destinoDelResultado(res, r.marca);
          contestados.add(res.seq);
          if (res.estado === 'nuevo') nuevos++;
          if (destino === 'alarma') alarmas++;
          if (destino === 'esperar_registro') await this.almacen.guardarIdentidad({ ...id, registrada: false });
          await this.almacen.marcar(res.seq, {
            destino, motivo: res.motivo, detalle: res.detalle, intentos: (intentos.get(res.seq) ?? 0) + 1, contestado_at: ahora,
          });
        }
        await this.almacen.confirmarHasta(r.marca);
        // Un hueco que la central nombra, que la caja tiene y que NO contestó en este lote: vuelve a la fila. Lo que
        // contestó ya tiene su destino (una alarma se queda alarma: `todos` es la foto de ANTES de la respuesta).
        for (const h of r.huecos) {
          if (contestados.has(h)) continue;
          if (todos.some((e) => e.ev.seq === h)) await this.almacen.marcar(h, { destino: 'reintentar' });
        }
      }
      if (ultima) {
        const corte = new Date(this.dep.ahora().getTime() - DIAS_DE_COPIA * 86_400_000);
        // [PDV.AUT] El turno abierto no se poda aunque pase de los días de copia: de sus actos sale lo esperado del corte.
        await this.almacen.borrarConfirmados(marcaDePoda(ultima.marca, await this.turnoAbierto()), fechaHoraConZona(corte));
      }
      return { estado: 'subido', nuevos, alarmas, marca: ultima?.marca ?? 0, huecos: ultima?.huecos ?? [] };
    });
  }

  conteo(): Promise<Partial<Record<DestinoEvento, number>>> {
    return this.almacen.conteo();
  }

  /** `[PDV.AUT]` AUT.2 — El turno abierto de esta caja, armado con su libro; null si no hay. */
  async turnoAbierto(): Promise<TurnoDelLibro | null> {
    return turnoDelLibro(await this.almacen.desdeElUltimo(BORDES_DE_TURNO));
  }

  /**
   * El número del siguiente folio de ticket de esta caja: uno más que el mayor entre el que guardó la caja y los que traen
   * los actos que conserva (un ticket que se quedó a medias también cuenta). 1 si nunca anotó un ticket.
   */
  async siguienteFolio(): Promise<number> {
    let mayor = (await this.almacen.identidad())?.ultimo_folio ?? 0;
    for (const e of await this.almacen.desdeElUltimo([])) {
      const n = numeroDeFolio(e.payload['folio']);
      if (n !== null && n > mayor) mayor = n;
    }
    return mayor + 1;
  }

  /** `[PDV.SEG]` D9 — Los actos desde el último borde de turno (inclusive): de ahí salen los tickets que se pueden devolver o reimprimir. */
  eventosDelTurno(): Promise<EventoCaja[]> {
    return this.almacen.desdeElUltimo(BORDES_DE_TURNO);
  }
}

/** El almacén en memoria: el de las pruebas, y la referencia de lo que el de Dexie tiene que cumplir. */
export class AlmacenEnMemoria implements AlmacenLibro {
  private id: IdentidadCaja | null = null;
  readonly eventos = new Map<number, EventoLocal>();

  async identidad() { return this.id ? { ...this.id } : null; }
  async guardarIdentidad(i: IdentidadCaja) { this.id = { ...i }; }
  async ultimo() {
    let m: EventoLocal | null = null;
    for (const e of this.eventos.values()) if (!m || e.ev.seq > m.ev.seq) m = e;
    return m ? { seq: m.ev.seq, hash: m.ev.hash } : null;
  }
  async agregar(e: EventoLocal) {
    if (this.eventos.has(e.ev.seq)) throw new Error(`consecutivo ${e.ev.seq} ya existe`);
    this.eventos.set(e.ev.seq, structuredClone(e));
  }
  async porSubir(limite: number) {
    return [...this.eventos.values()]
      .filter((e) => e.destino === 'pendiente' || e.destino === 'reintentar' || e.destino === 'esperar_registro')
      .sort((a, b) => a.ev.seq - b.ev.seq).slice(0, limite).map((e) => structuredClone(e));
  }
  async marcar(seq: number, c: Partial<Omit<EventoLocal, 'ev'>>) {
    const e = this.eventos.get(seq);
    if (e) this.eventos.set(seq, { ...e, ...c });
  }
  async confirmarHasta(marca: number) {
    let n = 0;
    for (const e of this.eventos.values()) if (e.destino === 'guardado' && e.ev.seq <= marca) { e.destino = 'confirmado'; n++; }
    return n;
  }
  async borrarConfirmados(marca: number, antesDe: string) {
    let n = 0;
    for (const [k, e] of this.eventos) {
      if (e.destino === 'confirmado' && k <= marca && e.contestado_at && Date.parse(e.contestado_at) < Date.parse(antesDe)) { this.eventos.delete(k); n++; }
    }
    return n;
  }
  async conteo() {
    const c: Partial<Record<DestinoEvento, number>> = {};
    for (const e of this.eventos.values()) c[e.destino] = (c[e.destino] ?? 0) + 1;
    return c;
  }
  async desdeElUltimo(tipos: readonly TipoEventoCaja[]) {
    const orden = [...this.eventos.values()].sort((a, b) => a.ev.seq - b.ev.seq).map((e) => structuredClone(e.ev));
    let i = 0;
    for (let k = orden.length - 1; k >= 0; k--) if (tipos.includes(orden[k].kind)) { i = k; break; }
    return orden.slice(i);
  }
}

/** El número de un folio de ticket (`P-000123` → 123); null si no es uno (un retiro `R-0001`, nada). */
export function numeroDeFolio(v: unknown): number | null {
  const m = typeof v === 'string' ? /^P-(\d+)$/.exec(v) : null;
  return m ? Number(m[1]) : null;
}
