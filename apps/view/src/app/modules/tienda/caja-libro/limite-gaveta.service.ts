import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { LimiteGavetaRespuesta } from '@megadulces/contracts/pos/protocolo-caja';
import { environment } from '../../../../environments/environment';
import { guardarLimite, leerLimiteGuardado } from './limite-gaveta';

/**
 * `[PDV.AUT]` AUT.3 R1 — Baja el límite de gaveta de esta caja y lo guarda en el equipo (para trabajar sin red).
 *
 * Va con `ngsw-bypass`: el service worker no debe contestar con una copia vieja (lo que pasó con la copia de precios,
 * AUT.1, medido el 2026-12-15). Si la central no contesta, quien llama se queda con lo guardado.
 */
@Injectable({ providedIn: 'root' })
export class LimiteGavetaService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/commercial/pos/cash-limits/current`;

  guardado(deviceId: string): LimiteGavetaRespuesta | null {
    return leerLimiteGuardado(globalThis.localStorage, deviceId);
  }

  async bajar(deviceId: string): Promise<LimiteGavetaRespuesta> {
    const r = await firstValueFrom(this.http.get<LimiteGavetaRespuesta>(this.url, {
      params: { device_id: deviceId }, headers: { 'ngsw-bypass': 'true' },
    }));
    guardarLimite(globalThis.localStorage, r);
    return r;
  }
}
