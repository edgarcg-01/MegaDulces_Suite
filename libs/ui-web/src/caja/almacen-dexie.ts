/**
 * `[PDV.R1]` El libro de la caja en IndexedDB (Dexie). Cumple el mismo contrato que `AlmacenEnMemoria`
 * (`libro-caja.ts`), que es su referencia y el que ejercen las pruebas.
 *
 * Una base por EQUIPO, no por usuario: la caja es el dispositivo y su libro no depende de quién inició sesión.
 * La llave primaria es el consecutivo: `add` con un consecutivo que ya existe falla (ConstraintError), y ésa es la
 * segunda capa contra un doble cuando dos pestañas anotan a la vez sin Web Locks (http en la LAN).
 */
import Dexie, { type EntityTable } from 'dexie';
import type { EventoCaja, TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import type { AlmacenLibro, DestinoEvento, EventoLocal, IdentidadCaja } from './libro-caja';

interface FilaEvento extends EventoLocal {
  seq: number;
}

interface FilaIdentidad extends IdentidadCaja {
  k: 'yo';
}

const POR_SUBIR: DestinoEvento[] = ['pendiente', 'reintentar', 'esperar_registro'];

export class AlmacenDexie implements AlmacenLibro {
  private readonly db = new Dexie('md-caja-libro') as Dexie & {
    eventos: EntityTable<FilaEvento, 'seq'>;
    identidad: EntityTable<FilaIdentidad, 'k'>;
  };

  constructor() {
    this.db.version(1).stores({ eventos: 'seq, destino', identidad: 'k' });
  }

  async identidad(): Promise<IdentidadCaja | null> {
    const f = await this.db.identidad.get('yo');
    if (!f) return null;
    const { k: _k, ...i } = f;
    return i;
  }

  async guardarIdentidad(i: IdentidadCaja): Promise<void> {
    await this.db.identidad.put({ ...i, k: 'yo' });
  }

  async ultimo(): Promise<{ seq: number; hash: string } | null> {
    const f = await this.db.eventos.orderBy('seq').last();
    return f ? { seq: f.seq, hash: f.ev.hash } : null;
  }

  async agregar(e: EventoLocal): Promise<void> {
    await this.db.eventos.add({ ...e, seq: e.ev.seq });
  }

  async porSubir(limite: number): Promise<EventoLocal[]> {
    const filas = await this.db.eventos.orderBy('seq').filter((f) => POR_SUBIR.includes(f.destino)).limit(limite).toArray();
    return filas.map(sinSeq);
  }

  async marcar(seq: number, c: Partial<Omit<EventoLocal, 'ev'>>): Promise<void> {
    await this.db.eventos.update(seq, c);
  }

  confirmarHasta(marca: number): Promise<number> {
    return this.db.eventos.where('destino').equals('guardado').and((f) => f.seq <= marca).modify({ destino: 'confirmado' });
  }

  borrarConfirmados(marca: number, antesDe: string): Promise<number> {
    const corte = Date.parse(antesDe);
    return this.db.eventos.where('destino').equals('confirmado')
      .and((f) => f.seq <= marca && !!f.contestado_at && Date.parse(f.contestado_at) < corte).delete();
  }

  async conteo(): Promise<Partial<Record<DestinoEvento, number>>> {
    const c: Partial<Record<DestinoEvento, number>> = {};
    await this.db.eventos.each((f) => { c[f.destino] = (c[f.destino] ?? 0) + 1; });
    return c;
  }

  /** De atrás hacia adelante hasta el primer evento de esos tipos (incluido): sólo lee el turno, no todo el libro. */
  async desdeElUltimo(tipos: readonly TipoEventoCaja[]): Promise<EventoCaja[]> {
    const filas = await this.db.eventos.orderBy('seq').reverse().until((f) => tipos.includes(f.ev.kind), true).toArray();
    return filas.reverse().map((f) => f.ev);
  }
}

function sinSeq(f: FilaEvento): EventoLocal {
  const { seq: _s, ...e } = f;
  return e;
}
