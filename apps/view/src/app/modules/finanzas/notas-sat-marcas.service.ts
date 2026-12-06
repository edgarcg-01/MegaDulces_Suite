import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, Subject, map, shareReplay, tap } from 'rxjs';
import type { NotaSatRevision, NotaSatRevisionEstado } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** Lo que cambió en una nota: la marca nueva, o `null` si se quitó. */
export interface NotaSatMarcada { uuid: string; revision: NotaSatRevision | null }

/**
 * `[ECA.10.5]` Guardar la marca de una nota del SAT vive AQUÍ, no en el panel que la pide.
 *
 * El panel (`NotaSatDetalleComponent`) vive dentro de un `@if`: si la persona lo cierra mientras la marca viaja, el panel
 * se destruye. Con la petición atada a él, la marca se guardaba en el servidor pero la pantalla nunca se enteraba: la fila
 * seguía «sin marcar» y sin aviso (lo encontró la revisión del PR). Aquí la petición termina aunque el panel ya no
 * exista, y `cambios` avisa a las DOS pantallas que la muestran (la pestaña y el estado de cuenta).
 */
@Injectable({ providedIn: 'root' })
export class NotasSatMarcasService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/sat-credit-notes`;
  private readonly cambios$ = new Subject<NotaSatMarcada>();
  /** Cada marca guardada o quitada, cuando el servidor la confirma. */
  readonly cambios: Observable<NotaSatMarcada> = this.cambios$.asObservable();

  marcar(uuid: string, estado: NotaSatRevisionEstado, motivo = ''): Observable<NotaSatRevision> {
    return this.correr(this.http.put<{ uuid: string; revision: NotaSatRevision }>(`${this.base}/${uuid}/review`, { estado, motivo })
      .pipe(map((r) => r.revision), tap((revision) => this.cambios$.next({ uuid, revision }))));
  }

  quitar(uuid: string): Observable<null> {
    return this.correr(this.http.delete<{ uuid: string; quitada: true }>(`${this.base}/${uuid}/review`)
      .pipe(map(() => null), tap(() => this.cambios$.next({ uuid, revision: null }))));
  }

  /** La petición arranca aquí y termina aunque quien la pidió se vaya; quien sigue ahí recibe lo mismo. */
  private correr<T>(peticion: Observable<T>): Observable<T> {
    const r = peticion.pipe(shareReplay({ bufferSize: 1, refCount: false }));
    r.subscribe({ error: () => undefined });
    return r;
  }
}
