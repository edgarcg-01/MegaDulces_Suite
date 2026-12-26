import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Knex } from 'knex';
import { KNEX_NEW_DB } from '@megadulces/platform-core';
import {
  huellaDelCatalogo, huellasDelCatalogo, huellasEnTexto,
  type VerificadorHuellaRespuesta, type VerificadorPreciosDe, type VerificadorSnapshot, type VerificadorSnapshotItem,
} from '@megadulces/contracts';
import { KpService } from './kp.service';
import { pgRaw } from './pg-raw.util';

/** Cada cuánto, como máximo, se vuelve a mirar si cambió algo en el ODS de una sucursal (49 ms medidos). */
export const REVISAR_FUENTE_MS = 20_000;
/**
 * Aunque los precios no cambien, la lista se vuelve a armar pasado esto: el mayoreo, el proveedor y la marca de
 * promoción salen de otras tablas que la huella de la fuente no mira.
 */
export const REARMAR_MS = 15 * 60_000;

/** La lista armada de una sucursal, con sus huellas. */
export interface ListaAlDia {
  fuente: string;
  snapshot: VerificadorSnapshot;
  huellas: Map<string, string>;
  huella: string;
  porClave: Map<string, VerificadorSnapshotItem>;
  armadoAt: number;
  revisadoAt: number;
}

/** ¿Qué hacer con la lista que hay? `usar` sin consultar nada; `revisar` la fuente (y rearmar si cambió). */
export function queHacer(lista: Pick<ListaAlDia, 'revisadoAt'> | undefined, ahora: number): 'usar' | 'revisar' {
  return lista && ahora - lista.revisadoAt < REVISAR_FUENTE_MS ? 'usar' : 'revisar';
}

/** Con la huella de la fuente ya medida: ¿sirve la lista que hay, o se arma otra? */
export function hayQueRearmar(lista: Pick<ListaAlDia, 'fuente' | 'armadoAt'> | undefined, fuente: string, ahora: number): boolean {
  return !lista || lista.fuente !== fuente || ahora - lista.armadoAt >= REARMAR_MS;
}

/** Los productos pedidos, con un diccionario de proveedores sólo de ellos (su `pv` apunta ahí). */
export function subLista(lista: Pick<ListaAlDia, 'porClave' | 'snapshot'>, claves: readonly string[]): { productos: VerificadorSnapshotItem[]; pr: string[]; faltan: string[] } {
  const prOrigen = lista.snapshot.pr ?? [];
  const pr: string[] = [];
  const nuevoIndice = new Map<number, number>();
  const productos: VerificadorSnapshotItem[] = [];
  const faltan: string[] = [];
  for (const c of claves) {
    const it = lista.porClave.get(c);
    if (!it) { faltan.push(c); continue; }
    if (it.pv === undefined) { productos.push(it); continue; }
    let i = nuevoIndice.get(it.pv);
    if (i === undefined) { i = pr.length; pr.push(prOrigen[it.pv] ?? ''); nuevoIndice.set(it.pv, i); }
    productos.push({ ...it, pv: i });
  }
  return { productos, pr, faltan };
}

/**
 * `[PDV.AUT.5]` Precios al día por ticket. La caja pregunta en cada ticket nuevo si su copia sigue igual a la del ODS;
 * si no, pide sólo lo que cambió. Aquí se guarda, por sucursal, la lista armada (la misma de `/kp/precios-todos`) y se
 * rearma sólo cuando la fuente cambió: así cien cajas preguntando no arman cien listas.
 *
 * La huella de la fuente es la de las columnas de `kepler_ods.kdii` que entran a la lista (precios, factores, tasas,
 * nombre y códigos) de esa sucursal: 49 ms medidos en prod el 2026-12-21 (sucursal 04, 9,656 productos). Armar la lista
 * entera cuesta menos de un segundo de base.
 */
@Injectable()
export class PreciosAlDiaService {
  private readonly logger = new Logger(PreciosAlDiaService.name);
  private readonly listas = new Map<string, ListaAlDia>();
  private readonly enCurso = new Map<string, Promise<ListaAlDia>>();

  constructor(
    @Inject(KNEX_NEW_DB) private readonly db: Knex,
    private readonly kp: KpService,
  ) {}

  async huella(sucursal: string, huellaDeLaCaja: string | undefined): Promise<VerificadorHuellaRespuesta> {
    const l = await this.vigente(sucursal);
    const igual = !!huellaDeLaCaja && huellaDeLaCaja === l.huella;
    return {
      v: l.snapshot.v, sucursal, generado: l.snapshot.generado, huella: l.huella, igual,
      ...(igual ? {} : { h: huellasEnTexto(l.huellas) }),
    };
  }

  async preciosDe(sucursal: string, claves: readonly string[]): Promise<VerificadorPreciosDe> {
    const l = await this.vigente(sucursal);
    return { v: l.snapshot.v, sucursal, generado: l.snapshot.generado, huella: l.huella, ...subLista(l, claves) };
  }

  /** La lista vigente de la sucursal. Una sola revisión a la vez por sucursal: las demás cajas esperan la misma. */
  async vigente(sucursal: string, ahora = Date.now()): Promise<ListaAlDia> {
    const l = this.listas.get(sucursal);
    if (queHacer(l, ahora) === 'usar') return l!;
    let p = this.enCurso.get(sucursal);
    if (!p) {
      p = this.revisar(sucursal, l, ahora).finally(() => this.enCurso.delete(sucursal));
      this.enCurso.set(sucursal, p);
    }
    return p;
  }

  private async revisar(sucursal: string, l: ListaAlDia | undefined, ahora: number): Promise<ListaAlDia> {
    let fuente: string;
    try {
      fuente = await this.huellaDeLaFuente(sucursal);
    } catch (e) {
      this.logger.error('huella de la fuente falló', e instanceof Error ? e.stack : String(e));
      throw new ServiceUnavailableException({ ok: false, codigo_error: 'error_interno' });
    }
    if (l && !hayQueRearmar(l, fuente, ahora)) { l.revisadoAt = ahora; return l; }
    const snapshot = await this.kp.getPreciosTodos(sucursal);
    const huellas = huellasDelCatalogo(snapshot.productos, snapshot.pr ?? []);
    const nueva: ListaAlDia = {
      fuente, snapshot, huellas, huella: huellaDelCatalogo(huellas),
      porClave: new Map(snapshot.productos.map((p) => [p.c, p])),
      armadoAt: ahora, revisadoAt: ahora,
    };
    this.listas.set(sucursal, nueva);
    this.logger.log(`precios al día: sucursal ${sucursal} rearmada (${snapshot.productos.length} productos, huella ${nueva.huella})`);
    return nueva;
  }

  /** La huella de las columnas de `kdii` que entran a la lista, de esa sucursal. */
  private async huellaDeLaFuente(sucursal: string): Promise<string> {
    const rows = await pgRaw<{ h: string | null }>(this.db, `
      SELECT md5(string_agg(t::text, ',' ORDER BY t.c1::text)) AS h
        FROM (SELECT c1, c2, c7, c82, c93, c95, c96, c85, c102, c11, c80, c83, c90, c91, c92, c81, c84, c18, c19
                FROM kepler_ods.kdii
               WHERE sucursal = $1 AND c1 IS NOT NULL AND c1::text ~ '^[0-9]') t
    `, [sucursal]);
    return rows[0]?.h ?? 'vacia';
  }
}
