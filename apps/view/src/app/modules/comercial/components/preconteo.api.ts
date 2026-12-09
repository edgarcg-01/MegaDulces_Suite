import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';

/**
 * `[ICR.PB.4]` El preconteo de la bodega: cortar el folio y revisar los sellos. Archivo propio para no engordar
 * `comercial.service.ts`. Rutas en `inventory-count.controller.ts` (`POST :id/cut`, `POST :id/seal`).
 */

/** Lo que devuelve el corte. */
export interface CorteDelPreconteo {
  id: string;
  folio: string;
  status: 'counting';
  cut_at: string;
  freeze_movements: boolean;
  /** Renglones de la foto de Kepler tomada al cortar. */
  expected_items: number;
  /** Anaqueles cerrados en el preconteo: cada uno espera que alguien revise su sello. */
  anaqueles_preconteados: number;
  /** Anaqueles que se estaban precontando al cortar: siguen abiertos y se terminan como cualquier otro. */
  anaqueles_a_medias: number;
}

export type Sello = 'intacto' | 'roto';

/** Lo que devuelve revisar un sello. `deshechas` = capturas borradas por un sello roto. */
export interface SelloRevisado {
  ok: true;
  sello: Sello;
  deshechas: number;
  duplicate?: boolean;
}

@Injectable({ providedIn: 'root' })
export class PreconteoApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/inventory/counts`;

  /** Cortar: foto de Kepler en este instante, hora de corte y congelar (por omisión sí). */
  cortar(countId: string) {
    return this.http.post<CorteDelPreconteo>(`${this.base}/${countId}/cut`, {});
  }

  revisarSello(countId: string, aisleId: string, sello: Sello) {
    return this.http.post<SelloRevisado>(`${this.base}/${countId}/seal`, { aisle_id: aisleId, sello });
  }
}
