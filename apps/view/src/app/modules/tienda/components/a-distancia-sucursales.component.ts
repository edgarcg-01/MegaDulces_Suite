import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { firstValueFrom, timeout } from 'rxjs';
import { warehouseName } from '@megadulces/contracts';
import type { CambiarInterruptor, InterruptorADistancia } from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { environment } from '../../../../environments/environment';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { motivoHttp } from '../../almacen/shared/http-motivo';

/**
 * `[PDV.DIS]` DL — En qué sucursales se autoriza a distancia, y a quién le llegarían hoy las solicitudes. Vive en «Límites de
 * la gaveta»: es otra regla de la caja, con la misma llave (`STORE_POS_LIMITE_FIJAR`). Nace apagado en todas.
 *
 * No se puede prender donde nadie podría contestar: la cajera pediría y se quedaría esperando.
 */
@Component({
  selector: 'app-a-distancia-sucursales',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, InputTextModule, LoadStateComponent, SucursalPipe],
  template: `
    <p class="ad-nota">La caja manda la solicitud al teléfono del jefe de zona; si en un minuto no contesta, también a Dirección. El retiro siempre se autoriza en la tienda.</p>
    <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!lista().length" emptyTitle="Ninguna sucursal en tu alcance" [skeletonRows]="6" (retry)="cargar()">
      <ul class="ad-lista">
        @for (s of lista(); track s.warehouse_code) {
          <li>
            <div class="ad-fila">
              <div>
                <p class="ad-suc">{{ s.warehouse_code | sucursal }} <span class="ad-terc">{{ s.enabled ? 'Prendido' : 'Apagado' }}</span></p>
                <p class="ad-terc">{{ quienes(s) }}</p>
                @if (s.desde) { <p class="ad-terc">{{ s.enabled ? 'Lo prendió' : 'Lo apagó' }} {{ s.por }} el {{ dia(s.desde) }}: {{ s.motivo }}</p> }
              </div>
              @if (abierta() !== s.warehouse_code) {
                <button pButton type="button" [outlined]="true" [severity]="s.enabled ? 'danger' : 'secondary'" [disabled]="!s.enabled && !alguien(s)"
                        [attr.aria-label]="(s.enabled ? 'Apagar en ' : 'Prender en ') + nombre(s)" (click)="abrir(s)">{{ s.enabled ? 'Apagar' : 'Prender' }}</button>
              }
            </div>
            @if (abierta() === s.warehouse_code) {
              <form class="ad-form" (ngSubmit)="guardar(s)">
                <label [for]="'ad-' + s.warehouse_code">Por qué se {{ s.enabled ? 'apaga' : 'prende' }}</label>
                <input pInputText [id]="'ad-' + s.warehouse_code" name="motivo" autocomplete="off" maxlength="500" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" />
                <div class="ad-botones">
                  <button pButton type="button" [text]="true" severity="secondary" (click)="abierta.set(null)">Cancelar</button>
                  <button pButton type="submit" [severity]="s.enabled ? 'danger' : 'primary'" [disabled]="motivo().trim().length < 5 || guardando()">{{ s.enabled ? 'Apagar' : 'Prender' }} en {{ nombre(s) }}</button>
                </div>
              </form>
            }
          </li>
        }
      </ul>
    </app-load-state>
    @if (fallo(); as f) { <p class="ad-mal" role="alert">{{ f }}</p> }
  `,
  styles: [`
    :host { display: block; }
    p { margin: 0; }
    .ad-nota { margin-bottom: var(--sp-4); font-size: var(--fs-sm); color: var(--text-muted); }
    .ad-lista { margin: 0; padding: 0; list-style: none; }
    .ad-lista li { padding: var(--sp-3) 0; border-top: 1px solid var(--border-color); }
    .ad-fila { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-3); }
    .ad-fila button, .ad-botones button { flex: none; }
    .ad-suc { font-weight: 600; }
    .ad-terc { font-size: var(--fs-sm); font-weight: 400; color: var(--text-muted); }
    .ad-form { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-3); }
    .ad-form label { font-size: var(--fs-sm); color: var(--text-muted); }
    .ad-botones { display: flex; justify-content: flex-end; gap: var(--sp-2); }
    .ad-mal { margin-top: var(--sp-3); padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); color: var(--bad-soft-fg); background: var(--bad-soft-bg); }
    @media (pointer: coarse) { .ad-fila button, .ad-botones button { min-height: 44px; } }
  `],
})
export class ADistanciaSucursalesComponent {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/commercial/pos/remote-approvals/switches`;
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly fallo = signal<string | null>(null);
  readonly guardando = signal(false);
  readonly lista = signal<InterruptorADistancia[]>([]);
  readonly abierta = signal<string | null>(null);
  readonly motivo = signal('');

  constructor() { void this.cargar(); }

  async cargar(): Promise<void> {
    this.cargando.set(true); this.error.set(null);
    try {
      const r = await firstValueFrom(this.http.get<InterruptorADistancia[]>(this.url, { headers: { 'ngsw-bypass': 'true' } }).pipe(timeout(15_000)));
      this.lista.set([...r].sort((a, b) => Number(b.enabled) - Number(a.enabled) || this.nombre(a).localeCompare(this.nombre(b), 'es')));
    } catch (e) { this.error.set(motivoHttp(e as never, 'cargar las sucursales')); }
    finally { this.cargando.set(false); }
  }

  abrir(s: InterruptorADistancia): void { this.motivo.set(''); this.fallo.set(null); this.abierta.set(s.warehouse_code); }

  async guardar(s: InterruptorADistancia): Promise<void> {
    if (this.guardando() || this.motivo().trim().length < 5) return;
    this.guardando.set(true); this.fallo.set(null);
    const b: CambiarInterruptor = { warehouse_code: s.warehouse_code, enabled: !s.enabled, motivo: this.motivo().trim() };
    try {
      const n = await firstValueFrom(this.http.post<InterruptorADistancia>(this.url, b).pipe(timeout(15_000)));
      this.lista.update((l) => l.map((x) => (x.warehouse_code === n.warehouse_code ? n : x))); this.abierta.set(null);
    } catch (e) { this.fallo.set(motivoHttp(e as never, b.enabled ? 'prenderlo' : 'apagarlo')); }
    finally { this.guardando.set(false); }
  }

  nombre(s: InterruptorADistancia): string { return warehouseName(s.warehouse_code); }
  alguien(s: InterruptorADistancia): boolean { return s.zona.length + s.direccion.length > 0; }
  quienes(s: InterruptorADistancia): string {
    if (!this.alguien(s)) return 'Nadie puede contestar todavía: falta que el jefe de zona o Dirección registre su teléfono.';
    if (!s.zona.length) return `Le llega a ${s.direccion.join(' y ')}. El jefe de zona no ha registrado su teléfono.`;
    return `Le llega a ${s.zona.join(' y ')}` + (s.direccion.length ? `; al minuto, también a ${s.direccion.join(' y ')}.` : '. Nadie de Dirección ha registrado su teléfono.');
  }
  dia(iso: string): string { return new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' }); }
}
