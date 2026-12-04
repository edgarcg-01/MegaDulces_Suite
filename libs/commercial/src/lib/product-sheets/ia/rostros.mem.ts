/**
 * `[NP.7.F.3]` DOBLE DE PRUEBA (ningún código de producción lo importa): `RepoRostros` en memoria, con la MISMA
 * semántica que su SQL (`rostros.ts`), que ejerce contra Postgres real `lector-worker.it.spec.ts`. Lo comparten
 * `rostros.spec.ts` y `lector-worker.service.spec.ts` para que las dos midan lo mismo.
 */
import type { Knex } from 'knex';
import type { FotoFicha } from '../levantamiento.rules';
import { RepoRostros, type BorradoPendiente, type FichaParaPurga, type QuienMarca, type ResultadoPurga, type RostroBorrado } from './rostros';

/** La parte de una ficha que la purga lee y escribe. */
export interface FichaRostroMem {
  id: string;
  status: string;
  photos: FotoFicha[];
  sheet?: Record<string, unknown>;
  ai_raw: Record<string, unknown> | null;
  updated_by_username?: string | null;
}

const arreglo = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export class RepoRostrosMem extends RepoRostros {
  consultas = 0;
  /** Las escrituras de purga, en orden (id de ficha). */
  purgadas: string[] = [];
  constructor(private readonly fichas: () => FichaRostroMem[]) { super(); }

  private shasConRostro(): Set<string> {
    const s = new Set<string>();
    for (const f of this.fichas()) {
      const lecturas = (f.ai_raw?.['lecturas'] ?? {}) as Record<string, { lectura?: { rostro_visible?: unknown } | null }>;
      for (const [sha, l] of Object.entries(lecturas)) if (l?.lectura?.rostro_visible === true) s.add(sha);
      for (const b of arreglo<RostroBorrado>(f.sheet?.['rostros_borrados'])) if (b.sha256) s.add(b.sha256);
    }
    return s;
  }

  private todas(f: FichaRostroMem): FotoFicha[] {
    return [...arreglo<FotoFicha>(f.photos), ...arreglo<FotoFicha>(f.sheet?.['fotos_anteriores'])];
  }

  override async fichasConRostro(_t: Knex.Transaction, _tenant: string): Promise<Array<{ id: string; shas: string[] }>> {
    this.consultas++;
    const s = this.shasConRostro();
    return this.fichas()
      .map((f) => ({ id: f.id, shas: [...new Set(this.todas(f).map((x) => x.sha256).filter((x): x is string => !!x && s.has(x)))] }))
      .filter((x) => x.shas.length > 0)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  override async fichasConShas(_t: Knex.Transaction, _tenant: string, shas: string[]): Promise<string[]> {
    this.consultas++;
    return this.fichas().filter((f) => this.todas(f).some((x) => !!x.sha256 && shas.includes(x.sha256))).map((f) => f.id).sort();
  }

  override async fichaParaPurga(_t: Knex.Transaction, _tenant: string, id: string): Promise<FichaParaPurga | null> {
    this.consultas++;
    const f = this.fichas().find((x) => x.id === id);
    return f ? structuredClone({ id: f.id, status: f.status, photos: f.photos, sheet: f.sheet ?? {}, ai_raw: f.ai_raw }) : null;
  }

  override async escribirPurga(_t: Knex.Transaction, _tenant: string, id: string, p: ResultadoPurga, por: QuienMarca | null): Promise<boolean> {
    this.consultas++;
    const f = this.fichas().find((x) => x.id === id);
    if (!f) return false;
    f.photos = structuredClone(p.photos);
    f.sheet = structuredClone(p.sheet);
    f.status = p.status;
    f.ai_raw = structuredClone(p.ai_raw);
    f.updated_by_username = por?.username ?? 'Borrado automático de rostros';
    this.purgadas.push(id);
    return true;
  }

  override async pendientes(_t: Knex.Transaction, _tenant: string): Promise<BorradoPendiente[]> {
    this.consultas++;
    const out: BorradoPendiente[] = [];
    for (const f of this.fichas()) {
      arreglo<RostroBorrado>(f.sheet?.['rostros_borrados']).forEach((b, i) => {
        if (b.storage_key && b.borrada_en == null) out.push({ id: f.id, i, storage_key: b.storage_key, marcada_en: b.marcada_en, intentos: b.intentos ?? 0 });
      });
    }
    return out.sort((a, b) => String(a.marcada_en).localeCompare(String(b.marcada_en)) || a.id.localeCompare(b.id) || a.i - b.i);
  }

  override async anotar(_t: Knex.Transaction, _tenant: string, p: BorradoPendiente, borradaEn: string | null, error: string | null): Promise<boolean> {
    this.consultas++;
    const f = this.fichas().find((x) => x.id === p.id);
    const b = arreglo<RostroBorrado>(f?.sheet?.['rostros_borrados'])[p.i];
    if (!b || b.storage_key !== p.storage_key) return false;
    b.borrada_en = borradaEn;
    b.error = error;
    b.intentos = (b.intentos ?? 0) + 1;
    return true;
  }
}

/** El almacén falso: registra lo que se pidió borrar y falla cuando se le pide. */
export class AlmacenFalso {
  borradas: string[] = [];
  pedidas: string[] = [];
  /** Llaves que fallan al borrar (con su mensaje). */
  fallas = new Map<string, string>();
  async removeChecked(key: string): Promise<{ ok: true } | { ok: false; error: string }> {
    this.pedidas.push(key);
    const e = this.fallas.get(key);
    if (e) return { ok: false, error: e };
    this.borradas.push(key);
    return { ok: true };
  }
}
