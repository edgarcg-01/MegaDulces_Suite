import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import type { Subscription } from 'rxjs';
import type { FiltroEstadoTicket, PanelBase } from '@megadulces/contracts/pos/panel-caja';
import { environment } from '../../../../environments/environment';
import { irConservandoPanel } from '../../../core/panel/ir-conservando-panel';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { PV_RUTA } from './pv-tabs';
import { fechaMx } from './pv-textos';

export interface FiltroLista { q: string; forma: string; estado: FiltroEstadoTicket | ''; hora: number | null; producto: { codigo: string; nombre: string } | null }
export const SIN_FILTRO: FiltroLista = { q: '', forma: '', estado: '', hora: null, producto: null };
export type PanelAbierto = { k: 'ticket'; device: string; ticket: string; seq: number } | { k: 'turno'; device: string; seq: number };

/** Una lectura: una sola petición viva, para que «Hoy» nunca pinte los 30 días que llegaron tarde. */
export class Carga<T> {
  readonly datos = signal<T | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly estado = signal<number | null>(null);
  private viva: Subscription | null = null;

  constructor(private readonly http: HttpClient, private readonly fin: DestroyRef, private readonly que: string) {}

  pedir(ruta: string, params: HttpParams, alLlegar?: (r: T) => void): void {
    this.viva?.unsubscribe();
    this.cargando.set(true); this.error.set(null); this.estado.set(null);
    this.viva = this.http.get<T>(`${environment.apiUrl}/commercial/pos/panel/${ruta}`, { params }).pipe(takeUntilDestroyed(this.fin)).subscribe({
      next: (r) => { this.datos.set(r); this.cargando.set(false); alLlegar?.(r); },
      error: (e: HttpErrorResponse) => { this.cargando.set(false); this.estado.set(e.status); this.error.set(motivoHttp(e, this.que)); },
    });
  }

  vaciar(): void { this.viva?.unsubscribe(); this.datos.set(null); this.cargando.set(false); this.error.set(null); }
}

/**
 * `[PDV.PV]` DM — Lo que comparten las secciones de «Punto de venta»: periodo, sucursal, los filtros de la lista de tickets
 * (se llega a ella desde las otras) y el detalle abierto. Lo provee la pantalla, no la ruta: entrar arranca limpio.
 */
@Injectable()
export class PuntoDeVentaEstado {
  private readonly router = inject(Router);

  readonly sucursal = signal('');
  readonly dias = signal('1');
  readonly refresco = signal(0);
  /** Lo último que contestó el servidor: la edad del libro, si es simulación y las sucursales con caja. */
  readonly base = signal<PanelBase | null>(null);
  readonly filtro = signal<FiltroLista>(SIN_FILTRO);
  readonly soloDiferencia = signal(false);
  readonly detalle = signal<PanelAbierto | null>(null);

  /** Cambia con el periodo, la sucursal y cada «Actualizar»: quien lo lee en un efecto vuelve a pedir. */
  readonly periodo = computed(() => {
    this.refresco();
    const hoy = fechaMx(new Date());
    return { desde: new Date(Date.parse(hoy) - (Number(this.dias()) - 1) * 86_400_000).toISOString().slice(0, 10), hasta: hoy };
  }, { equal: () => false });
  readonly params = computed(() => {
    const p = this.periodo(), s = this.sucursal();
    const h = new HttpParams().set('from', p.desde).set('to', p.hasta);
    return s ? h.set('warehouse', s) : h;
  });

  actualizar(): void { this.refresco.update((n) => n + 1); }
  llego = (r: PanelBase): void => this.base.set(r);

  verTickets(f: Partial<FiltroLista>): void { this.filtro.set({ ...SIN_FILTRO, ...f }); this.ir('/tickets'); }
  verTurnos(soloDiferencia: boolean): void { this.soloDiferencia.set(soloDiferencia); this.ir('/turnos'); }
  verVentas(): void { this.ir('/ventas'); }
  private ir(seccion: string): void { void irConservandoPanel(this.router, PV_RUTA + seccion); }
}
