import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../environments/environment';
import { SesionService } from '../sesion/sesion.service';
import { GuardadoDb } from './guardado.db';

export interface ClienteDeLaRuta { id: string; code: string | null; name: string; whatsapp?: string | null }
export interface ListaDeClientes { data: ClienteDeLaRuta[]; total: number }
export interface FuenteDeSurtido { id: string; code: string; name: string; assigned?: boolean; source?: string }

const ESPERA_MS = 8000;

/** [RD.CAJA.9] Lo que la caja le pregunta a la Suite sobre quien vende: su sucursal, su ruta y sus clientes. */
@Injectable({ providedIn: 'root' })
export class DatosRutaService {
  private readonly http = inject(HttpClient);
  private readonly db = inject(GuardadoDb);
  private readonly sesion = inject(SesionService);
  private readonly base = environment.apiUrl + '/commercial';

  sucursal(): Promise<FuenteDeSurtido | null> {
    return firstValueFrom(this.http.get<{ sucursal: FuenteDeSurtido | null }>(this.base + '/vendor-routes/my-stock-sources').pipe(timeout(ESPERA_MS))).then((r) => r?.sucursal ?? null);
  }

  rutas(): Promise<string[]> {
    return firstValueFrom(this.http.get<string[]>(this.base + '/vendor-routes/my').pipe(timeout(ESPERA_MS)));
  }

  /** Los clientes de quien vende. Sin señal, los últimos que bajó ESA persona; si nunca bajó, falla y la pantalla lo dice. */
  async clientes(): Promise<ListaDeClientes> {
    const de = (this.sesion.user()?.username ?? '').toUpperCase();
    try {
      const r = await firstValueFrom(this.http.get<ListaDeClientes>(this.base + '/customers', { params: { mine: 'true', pageSize: '500' } }).pipe(timeout(ESPERA_MS)));
      // Sólo lo que la caja usa: del resto de la ficha del cliente no queda copia en el equipo.
      const lista = { data: r.data.map(({ id, code, name, whatsapp }) => ({ id, code: code ?? null, name, whatsapp: whatsapp ?? null })), total: r.total };
      await this.db.guardarClientes(de, lista).catch(() => undefined);
      return lista;
    } catch (e) {
      const g = (await this.db.getClientes(de).catch(() => undefined)) as ListaDeClientes | undefined;
      if (g) return g;
      throw e;
    }
  }
}
