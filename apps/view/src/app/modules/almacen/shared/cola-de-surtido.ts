/**
 * `[GP.ST.16]` La cola de renglones por enviar del surtido de Telemarketing.
 *
 * El surtidor camina por la bodega y la señal se corta unos segundos. Antes, un renglón marcado
 * sin señal se perdía con un «No se guardó». Ahora lo marcado se guarda en este equipo y se envía
 * solo cuando vuelve la señal (D-T20: sobrevive a cerrar la pestaña).
 *
 * Es seguro reenviar: el servidor guarda la cantidad como valor fijo (`qty_picked`), no como suma,
 * así que mandar dos veces el mismo renglón no duplica. Por renglón se guarda sólo lo ÚLTIMO marcado.
 */

/** Lo que viaja al servidor por un renglón (el mismo cuerpo de `PickingService.pick`). */
export interface CuerpoRenglon {
  qty_picked: number;
  status?: string;
  reason_code?: string;
  note?: string;
}

/** Cómo estaba el renglón antes de marcarlo: si el servidor lo rechaza, se regresa a esto. */
export interface AntesDelRenglon {
  qty_picked: number | null;
  status: string;
}

export interface RenglonEnCola {
  cuerpo: CuerpoRenglon;
  antes: AntesDelRenglon;
  /** Cuándo se marcó (ms). Sirve para no borrar lo marcado mientras otro envío iba en camino. */
  marcado_en: number;
}

/** El almacenamiento del equipo (localStorage en la pantalla; un mapa en las pruebas). */
export interface Almacen {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const PREFIJO = 'gp.surtir.cola.v1.';

export class ColaDeSurtido {
  constructor(private readonly almacen: Almacen | null) {}

  /** Lo pendiente de un surtido, por renglón. */
  de(olaId: string): Record<string, RenglonEnCola> {
    if (!this.almacen) return {};
    try {
      const v = JSON.parse(this.almacen.getItem(PREFIJO + olaId) || '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, RenglonEnCola>) : {};
    } catch {
      return {};
    }
  }

  /** Pone (o reemplaza) lo marcado de un renglón. Conserva el «antes» del PRIMER marcado sin enviar. */
  poner(olaId: string, lineId: string, cuerpo: CuerpoRenglon, antes: AntesDelRenglon, ahora: number): RenglonEnCola {
    const todo = this.de(olaId);
    const previo = todo[lineId];
    const r: RenglonEnCola = { cuerpo: { ...cuerpo }, antes: previo ? previo.antes : { ...antes }, marcado_en: ahora };
    todo[lineId] = r;
    this.escribir(olaId, todo);
    return r;
  }

  /**
   * Quita el renglón SÓLO si sigue siendo lo que se envió. Si mientras iba en camino el surtidor lo
   * volvió a marcar, lo nuevo se queda para el siguiente envío (si no, el servidor quedaría con lo viejo).
   */
  quitarSiNoCambio(olaId: string, lineId: string, enviado: RenglonEnCola): boolean {
    const todo = this.de(olaId);
    const hoy = todo[lineId];
    if (!hoy || hoy.marcado_en !== enviado.marcado_en || !mismoCuerpo(hoy.cuerpo, enviado.cuerpo)) return false;
    delete todo[lineId];
    this.escribir(olaId, todo);
    return true;
  }

  /** Quita el renglón pase lo que pase (el servidor lo rechazó por una razón que reenviar no arregla). */
  quitar(olaId: string, lineId: string): void {
    const todo = this.de(olaId);
    if (!(lineId in todo)) return;
    delete todo[lineId];
    this.escribir(olaId, todo);
  }

  /** Borra todo lo pendiente de un surtido (se canceló o lo tomó otra persona). Devuelve cuántos eran. */
  borrar(olaId: string): number {
    const n = Object.keys(this.de(olaId)).length;
    try {
      this.almacen?.removeItem(PREFIJO + olaId);
    } catch {
      /* sin almacenamiento: no había nada guardado */
    }
    return n;
  }

  private escribir(olaId: string, todo: Record<string, RenglonEnCola>): void {
    if (!this.almacen) return;
    try {
      if (Object.keys(todo).length) this.almacen.setItem(PREFIJO + olaId, JSON.stringify(todo));
      else this.almacen.removeItem(PREFIJO + olaId);
    } catch {
      /* lleno o bloqueado: lo marcado sigue en la pantalla mientras no se cierre */
    }
  }
}

function mismoCuerpo(a: CuerpoRenglon, b: CuerpoRenglon): boolean {
  return a.qty_picked === b.qty_picked && (a.status ?? '') === (b.status ?? '')
    && (a.reason_code ?? '') === (b.reason_code ?? '') && (a.note ?? '') === (b.note ?? '');
}

/**
 * El estado que el renglón muestra mientras espera, con la MISMA regla del servidor
 * (`PickingService.pick`): la causa declarada manda; si no, se deriva de la cantidad.
 */
export function estadoMientrasEspera(cuerpo: CuerpoRenglon, pedido: number): 'agotado' | 'danado' | 'faltante' | 'surtido' {
  const d = String(cuerpo.status ?? '').trim();
  if (d === 'agotado' || d === 'danado' || d === 'faltante' || d === 'surtido') return d;
  if (cuerpo.qty_picked === 0) return 'agotado';
  return cuerpo.qty_picked < pedido ? 'faltante' : 'surtido';
}

/**
 * ¿El error es de la red (reenviar lo arregla) o del servidor (reenviar no lo arregla)?
 * Red: sin respuesta (`status` 0), se acabó el tiempo de espera, o el equipo dice que no hay señal.
 * Un 500 NO es de red: el servidor contestó; se avisa como siempre y no se reintenta solo.
 */
export function esErrorDeRed(e: unknown, enLinea: boolean): boolean {
  if (!enLinea) return true;
  const x = e as { status?: unknown; name?: unknown } | null;
  if (x && x.name === 'TimeoutError') return true;
  return !!x && x.status === 0;
}
