import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService } from '@megadulces/platform-core';

/**
 * Fase PA.3 — Tablero de equipos POR FOLIO. **Retirado como repartidor (`[ICR.T0]`, 2026-12-01).**
 *
 * Nació para poner 1 supervisor + un equipo de contadores por pasillo sobre el catálogo de
 * `warehouse_aisles`, guardando asignaciones ACOTADAS a pasillo en `inventory_count_assignments`.
 *
 * ⛔⛔ Por qué ya no escribe:
 *
 *  1. **El trabajo lo reparte la cola de anaqueles** (`[ICR.M8b]`, decisión de Edgar en el piloto):
 *     cada persona recibe su anaquel al contar. Dos repartidores para un reparto es el defecto que
 *     `[ICR.M53]` ya había retirado de la pantalla del folio.
 *  2. **Revivirlo rompía la captura.** Una asignación acotada a rack ENCIENDE el candado PA.4b de
 *     `submitCount` (sólo cuentas los renglones de «tu» pasillo), y ese candado compara contra
 *     `inventory_count_items.aisle_id`, que nunca vino del catálogo real. Medido en la base local
 *     al arreglar la llave (`[ICR.T0]`, primera entrega): con el tablero guardado, la contadora
 *     capturando en SU propio rack recibía **403 «Este SKU no pertenece a tu pasillo asignado»**.
 *  3. Y antes de eso, cada «generar»/«guardar» daba **500**: la migración `20261130122553` movió la
 *     llave de `aisle_id` a `warehouse_bins` y este servicio insertaba ids del catálogo muerto.
 *
 * Lo que queda: `getBoard` lee los racks REALES (`v_warehouse_racks`) **sólo para mostrar**, y
 * `generate`/`setTeams` responden **409** sin tocar la base. Las personas del folio (contador /
 * supervisor, SIN rack) se siguen agregando por `POST counts/:id/assignments`.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El mensaje del 409: lo lee la persona, así que dice qué pasa y a dónde ir. */
export const REPARTO_LO_HACE_LA_COLA =
  'El reparto por anaquel lo hace la cola: cada persona recibe su anaquel al contar. Aquí sólo se agregan personas al folio.';

/** Un rack del tablero, con la forma que la pantalla de equipos pintaba. */
export interface RackDelTablero {
  id: string;
  code: string;
  name: string;
  grid_row: number;
  grid_col: number;
  span_rows: number;
  span_cols: number;
}

/**
 * `[ICR.T0]` Acomoda los racks en una cuadrícula: **un renglón por pasillo** (zona + pasillo), en
 * el orden en que el recorrido llega a cada uno, y dentro del pasillo en el orden de recorrido.
 * Pura: la entrada ya viene ordenada por `walk_sequence`.
 */
export function croquisDeRacks(
  racks: { id: string; code: string; name: string; zona: string | null; pasillo: string | null }[],
): RackDelTablero[] {
  const filas = new Map<string, number>();
  const usados = new Map<string, number>();
  return racks.map((r) => {
    const llave = `${r.zona ?? '?'}|${r.pasillo ?? '?'}`;
    if (!filas.has(llave)) filas.set(llave, filas.size);
    const col = usados.get(llave) ?? 0;
    usados.set(llave, col + 1);
    return { id: r.id, code: r.code, name: r.name, grid_row: filas.get(llave)!, grid_col: col, span_rows: 1, span_cols: 1 };
  });
}

/** Una persona en el tablero. */
export interface PersonaDelTablero {
  user_id: string;
  name: string;
}
/** Un rack del tablero con quién quedó en él (sólo filas acotadas a rack que vengan de antes). */
export interface EquipoDeRack {
  aisle_id: string;
  code: string;
  name: string;
  grid_row: number;
  grid_col: number;
  span_rows: number;
  span_cols: number;
  supervisor: PersonaDelTablero | null;
  counters: PersonaDelTablero[];
}
/** Lo que devuelve `GET counts/:id/aisle-teams`. `reparto` dice quién reparte de verdad. */
export interface TableroDeEquipos {
  warehouse_id: string;
  status: string;
  reparto: 'cola_de_anaqueles';
  aisles: EquipoDeRack[];
}

export interface GenerateTeamsDto {
  supervisor_ids?: string[];
  counter_ids?: string[];
  aisle_ids?: string[];
}
export interface SetTeamsDto {
  teams: { aisle_id: string; supervisor_id?: string | null; counter_ids?: string[] }[];
}

@Injectable()
export class InventoryTeamService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private async folioOrThrow(trx: any, countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const folio = await trx('commercial.inventory_counts').where('id', countId).first();
    if (!folio) throw new NotFoundException('Folio no encontrado');
    return folio;
  }

  /**
   * Los racks REALES del almacén (`v_warehouse_racks`, derivada de `warehouse_bins`), en orden de
   * recorrido. Sólo para mostrar.
   */
  private async racksDelAlmacen(trx: Knex.Transaction, warehouseId: string): Promise<RackDelTablero[]> {
    const filas: { id: string; code: string; name: string; zona: string | null; pasillo: string | null }[] = await trx('commercial.v_warehouse_racks as r')
      .join('commercial.warehouse_bins as b', 'b.id', 'r.id')
      .where('r.warehouse_id', warehouseId)
      .orderByRaw('r.walk_sequence ASC NULLS LAST, r.code ASC, r.id ASC')
      .select('r.id', 'r.code', 'r.name', 'b.zona', 'b.pasillo');
    return croquisDeRacks(filas);
  }

  /**
   * Los racks del almacén y, si quedaran asignaciones ACOTADAS a rack de antes, quién estaba en
   * cada uno. Sólo lectura: `reparto` dice quién reparte de verdad.
   */
  async getBoard(countId: string): Promise<TableroDeEquipos> {
    return this.tk.run(async (trx) => {
      const folio = await this.folioOrThrow(trx, countId);
      const racks = await this.racksDelAlmacen(trx, folio.warehouse_id);
      const aisles = await this.teamsFor(trx, countId, racks);
      return { warehouse_id: String(folio.warehouse_id), status: String(folio.status), reparto: 'cola_de_anaqueles', aisles };
    });
  }

  /** ⛔ `[ICR.T0]` Retirado: el reparto por anaquel lo hace la cola. 409 sin tocar la base. */
  async generate(_countId: string, _dto: GenerateTeamsDto): Promise<never> {
    throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'REPARTO_POR_COLA', message: REPARTO_LO_HACE_LA_COLA });
  }

  /** ⛔ `[ICR.T0]` Retirado: el reparto por anaquel lo hace la cola. 409 sin tocar la base. */
  async setTeams(_countId: string, _dto: SetTeamsDto): Promise<never> {
    throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'REPARTO_POR_COLA', message: REPARTO_LO_HACE_LA_COLA });
  }

  private async teamsFor(trx: Knex.Transaction, countId: string, racks: RackDelTablero[]): Promise<EquipoDeRack[]> {
    const assigns: {
      aisle_id: string;
      assignment_role: string;
      user_id: string;
      username: string | null;
      nombre: string | null;
    }[] = await trx('commercial.inventory_count_assignments as a')
      .leftJoin('identity.users as u', 'u.id', 'a.user_id')
      .where('a.count_id', countId)
      .whereNotNull('a.aisle_id')
      .select('a.aisle_id', 'a.assignment_role', 'a.user_id', 'u.username', 'u.nombre');

    const byAisle = new Map<string, EquipoDeRack>();
    for (const a of racks)
      byAisle.set(a.id, {
        aisle_id: a.id,
        code: a.code,
        name: a.name,
        grid_row: a.grid_row,
        grid_col: a.grid_col,
        span_rows: a.span_rows,
        span_cols: a.span_cols,
        supervisor: null,
        counters: [],
      });
    for (const r of assigns) {
      const grp = byAisle.get(r.aisle_id);
      if (!grp) continue;
      const person = { user_id: r.user_id, name: r.nombre || r.username || '—' };
      if (r.assignment_role === 'supervisor') grp.supervisor = person;
      else grp.counters.push(person);
    }
    return Array.from(byAisle.values());
  }
}
