import { Injectable, inject } from '@angular/core';
import { Observable, TimeoutError, catchError, firstValueFrom, from, throwError, timeout } from 'rxjs';
import { GeolocationService } from '../../core/services/geolocation.service';
import { OfflineDatabaseService } from '../../core/services/offline-database.service';
import { AuthService } from '../../core/services/auth.service';
import { esSinSenal } from '../../core/http/sin-senal';
import { SetLocationResult, VendorService } from './vendor.service';

/**
 * `[MCP.3.7]` Protocolo de visitas, del lado del celular.
 *
 *  - Abrir a un cliente REGISTRA la llegada (hora + desde dónde). El servidor calcula la distancia
 *    al cliente y, si el cliente no tenía ubicación, se la fija con esta toma (el flujo de siempre,
 *    con su guarda contra encimar dos clientes). Abrirlo otra vez no duplica la visita.
 *  - «El cliente no pidió nada» cierra la visita sin pedido, con su motivo.
 *  - Las faltas (se fue sin abrir / no pasó) NO se calculan aquí: las calcula el servidor al
 *    consultarlas el supervisor, con el GPS de la jornada que la app ya manda.
 */

/** Motivos de no venta: las claves son las del servidor (`NO_SALE_REASONS`); los textos, para la calle. */
export const NO_SALE_OPTIONS: readonly { key: NoSaleKey; label: string; icon: string }[] = [
  { key: 'con_inventario', label: 'Todavía tiene producto', icon: 'pi-box' },
  { key: 'sin_recursos', label: 'No tiene dinero', icon: 'pi-wallet' },
  { key: 'cerrado', label: 'Estaba cerrado', icon: 'pi-lock' },
  { key: 'no_atendio', label: 'No estaba el encargado', icon: 'pi-user-minus' },
  { key: 'no_interesado', label: 'No le interesa', icon: 'pi-times-circle' },
  { key: 'otro', label: 'Otro motivo', icon: 'pi-pencil' },
];
export type NoSaleKey = 'con_inventario' | 'sin_recursos' | 'cerrado' | 'no_atendio' | 'no_interesado' | 'otro';

/** «Otro» sin explicación no le sirve al supervisor: se pide el texto. */
export function noSaleIsValid(key: NoSaleKey | null, notes: string): boolean {
  if (!key) return false;
  return key !== 'otro' || notes.trim().length >= 3;
}

/** Una toma de GPS reciente se reusa (la de la tarjeta de llegada) para no volver a esperar al GPS. */
export interface RecentFix {
  lat: number;
  lng: number;
  at: number;
}
const FIX_MAX_AGE_MS = 2 * 60 * 1000;

export interface ArrivalResult {
  id: string;
  distance_m?: number | null;
  reused?: boolean;
  location?: SetLocationResult | null;
  /** `[VTK.31]` Sin señal: quedó guardada en el teléfono y se sube sola (con esta hora real). */
  queued?: boolean;
  at?: string;
}

/** `[VTK.31]` ¿No salió por falta de señal (o se agotó la espera)? Entonces se guarda en el teléfono. */
export function seGuardaSinSenal(err: unknown): boolean {
  return esSinSenal(err) || err instanceof TimeoutError || (err as { name?: string } | null)?.name === 'TimeoutError';
}

@Injectable({ providedIn: 'root' })
export class VisitProtocolService {
  private readonly api = inject(VendorService);
  private readonly geo = inject(GeolocationService);
  private readonly db = inject(OfflineDatabaseService);
  private readonly auth = inject(AuthService);

  /**
   * Registra la llegada al cliente. GPS best-effort: sin permiso o sin señal, la visita se
   * registra igual, sin distancia (el supervisor la ve como «sin GPS al abrir»).
   * `[VTK.31]` Sin señal se guarda en el teléfono con la hora del toque y sube sola al volver la señal.
   */
  async registerArrival(customerId: string, recent?: RecentFix | null): Promise<ArrivalResult> {
    const at = new Date().toISOString();
    let coords: { latitude?: number; longitude?: number } = {};
    if (recent && Date.now() - recent.at <= FIX_MAX_AGE_MS) {
      coords = { latitude: recent.lat, longitude: recent.lng };
    } else if (this.geo.supported) {
      try {
        const fix = await this.geo.getCurrentPosition();
        coords = { latitude: fix.lat, longitude: fix.lng };
      } catch {
        /* sin GPS: la llegada se registra sin coordenadas */
      }
    }
    try {
      return await firstValueFrom((this.api.checkIn(customerId, coords) as Observable<ArrivalResult>).pipe(timeout(15000)));
    } catch (err) {
      const yo = this.auth.user()?.sub;
      if (!seGuardaSinSenal(err) || !yo) throw err;
      await this.db.guardarVisitaDeRuta({ userId: yo, customerId, tipo: 'llegada', visitedAt: at, latitude: coords.latitude, longitude: coords.longitude });
      return { id: 'local', queued: true, at };
    }
  }

  /**
   * Cierra la visita sin pedido, con su motivo (y el texto si es «otro»).
   * `[VTK.31]` Sin señal se guarda en el teléfono con la hora real; si la llegada también se guardó
   * aquí, el cierre dice cuál cierra.
   */
  closeWithoutOrder(customerId: string, reason: NoSaleKey, notes: string): Observable<{ id: string; queued?: boolean; at?: string }> {
    const at = new Date().toISOString();
    return this.api
      .finishVisit(customerId, {
        had_order: false,
        had_ticket: false,
        no_sale_reason: reason,
        notes: notes.trim() || undefined,
      })
      .pipe(
        timeout(15000),
        catchError((err: unknown) => {
          const yo = this.auth.user()?.sub;
          if (!seGuardaSinSenal(err) || !yo) return throwError(() => err);
          return from(
            (async () => {
              const llegada = await this.db.llegadaPendiente(yo, customerId);
              await this.db.guardarVisitaDeRuta({
                userId: yo,
                customerId,
                tipo: 'cierre',
                endedAt: at,
                visitedAt: llegada?.visitedAt,
                noSaleReason: reason,
                notes: notes.trim() || undefined,
              });
              return { id: 'local', queued: true, at };
            })(),
          );
        }),
      );
  }
}
