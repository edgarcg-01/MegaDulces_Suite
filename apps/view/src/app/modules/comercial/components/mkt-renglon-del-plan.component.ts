import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SelectModule } from 'primeng/select';
import { ButtonModule } from 'primeng/button';
import type { BandejaDePlanes, DetalleDelPlan } from '@megadulces/contracts';
import { PlanesProveedorService } from '../planes-proveedor.service';
import { motivoDelPlan } from '../mkt-planes';
import {
  avisoDeMes,
  estadoLeido,
  estadoSinLeer,
  notaDelRenglon,
  pideDetalle,
  planDelProveedor,
  renglonVigente,
  type EstadoDelRenglon,
} from '../mkt-liga-plan';

/**
 * `[PAM.1.7]` R1.3 · C3b — El bloque «Renglón del plan»: a qué renglón del plan del proveedor va un acuerdo que nace
 * del plan. Una sola pieza para la alta, «Clasificar», «Ligar al plan» y «Corregir la liga» (ley 9).
 *
 * Con el proveedor del catálogo y la fecha de inicio lee la bandeja de ese año y, si el plan está comprometido o
 * cerrado, su detalle, y ofrece sus renglones activos. No guarda nada: avisa la elección (`lineIdChange`) y el estado
 * (`estadoChange`), y quien la monta decide qué falta y cuándo se manda. Si no pudo leer, lo dice y ofrece
 * reintentar: no deja elegir a ciegas.
 */
@Component({
  selector: 'app-mkt-renglon-del-plan',
  standalone: true,
  imports: [FormsModule, RouterLink, SelectModule, ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (estado().tipo !== 'no_aplica') {
      <div class="rp">
        @if (eleccion(); as e) {
          @if (e.opciones.length) {
            <label class="rp-etq" [for]="pre() + '-renglon'">
              Renglón del plan {{ e.anio }}@if (!e.obligatorio) {<span class="rp-opc"> opcional · el plan ya cerró</span>}
            </label>
            <p-select [inputId]="pre() + '-renglon'" [options]="e.opciones" optionLabel="label" optionValue="id"
                      [ngModel]="valor()" (ngModelChange)="lineIdChange.emit($event ?? null)"
                      [filter]="e.opciones.length > 6" filterBy="label" [showClear]="!e.obligatorio"
                      placeholder="Elige el renglón" [fluid]="true" appendTo="body" [panelStyle]="{ maxWidth: 'min(40rem, 92vw)' }">
              <!-- Un renglón largo baja de línea: la lista no ensancha la pantalla del teléfono ni corta la descripción. -->
              <ng-template #item let-o><span class="rp-op">{{ o.label }}</span></ng-template>
            </p-select>
          }
        }
        @if (nota(); as n) {
          <p class="rp-nota" [class.rp-falta]="n.falta" [attr.role]="n.falta ? 'alert' : 'status'">{{ n.texto }}</p>
        }
        @if (suelto()) {
          <p class="rp-nota rp-falta" role="alert">El renglón que tenía ya no está en ese plan: elige otro.</p>
        }
        @if (aviso(); as a) { <p class="rp-nota">{{ a }}</p> }
        <div class="rp-pie">
          @if (estado().tipo === 'error') {
            <button pButton type="button" size="small" [outlined]="true" severity="secondary" (click)="recargar()">Reintentar</button>
          }
          @if (planId(); as id) {
            <a class="rp-liga" [routerLink]="['/mkt/planes', id]" target="_blank" rel="noopener">Ver su plan {{ anio() }}<span class="rp-opc"> · se abre aparte</span></a>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .rp { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-1); align-content: start; min-width: 0; }
    .rp-etq { font-size: var(--fs-sm); font-weight: 600; color: var(--fg-1); }
    .rp-opc { font-weight: 400; color: var(--fg-3); font-size: var(--fs-xs); }
    .rp-nota { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); }
    .rp-falta { color: var(--bad-soft-fg, var(--bad-fg)); }
    .rp-pie { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-4); }
    .rp-pie:empty { display: none; }
    .rp-liga { font-size: var(--fs-sm); }
    .rp-op { white-space: normal; overflow-wrap: anywhere; }
  `],
})
export class MktRenglonDelPlanComponent {
  private readonly planes = inject(PlanesProveedorService);

  /** De dónde nace el acuerdo: el bloque sólo aparece si es `plan_proveedor`. */
  readonly origin = input<string | null>(null);
  /** El proveedor del catálogo; `null` si se escribió a mano. */
  readonly supplierId = input<string | null>(null);
  /** La fecha de inicio (`YYYY-MM-DD`): de ella sale el año del plan. */
  readonly fecha = input<string | null>(null);
  /** El renglón elegido. */
  readonly lineId = input<string | null>(null);
  /** Prefijo de los `id`, para que dos bloques en la misma página no compartan etiquetas. */
  readonly pre = input<string>('rp');
  /** El acuerdo ya existe (clasificar, ligar, corregir): ahí no se cambia el proveedor ni la fecha. */
  readonly guardado = input(false);
  readonly lineIdChange = output<string | null>();
  readonly estadoChange = output<EstadoDelRenglon>();

  readonly estado = signal<EstadoDelRenglon>({ tipo: 'no_aplica' });
  readonly eleccion = computed(() => {
    const e = this.estado();
    return e.tipo === 'elegir' ? e : null;
  });
  readonly valor = computed(() => this.lineId()?.toLowerCase() ?? null);
  readonly nota = computed(() => notaDelRenglon(this.estado(), this.guardado()));
  /** Tenía un renglón y ya no está en la lista (otro año, cancelado en un ajuste, otro proveedor). */
  readonly suelto = computed(() => {
    const e = this.eleccion();
    const id = this.lineId();
    return !!e && !!id && e.opciones.length > 0 && !renglonVigente(e, id);
  });
  readonly aviso = computed(() => avisoDeMes(this.estado(), this.lineId(), this.fecha()));
  readonly planId = computed(() => {
    const e = this.estado();
    return e.tipo === 'elegir' || e.tipo === 'sin_comprometer' ? e.planId : null;
  });
  readonly anio = computed(() => {
    const e = this.estado();
    return 'anio' in e ? e.anio : null;
  });

  /** Lo leído por año y por plan: cambiar de proveedor o de fecha dentro del mismo año no vuelve a pedir la bandeja. */
  private readonly bandejas = new Map<number, BandejaDePlanes>();
  private readonly detalles = new Map<string, DetalleDelPlan>();
  /** Sólo la última lectura pinta: una respuesta vieja que llega tarde no pisa a la nueva. */
  private turno = 0;
  private readonly intento = signal(0);

  constructor() {
    effect(() => {
      const base = estadoSinLeer(this.origin(), this.supplierId(), this.fecha());
      this.intento();
      untracked(() => {
        if (base.tipo === 'leer') this.leer(base.anio, base.supplierId);
        else {
          this.turno++;
          this.poner(base);
        }
      });
    });
  }

  recargar(): void {
    this.bandejas.clear();
    this.detalles.clear();
    this.intento.update((n) => n + 1);
  }

  private leer(anio: number, supplierId: string): void {
    const t = ++this.turno;
    const vigente = () => t === this.turno;
    const fallo = (e: unknown) => {
      if (vigente()) this.poner({ tipo: 'error', anio, mensaje: motivoDelPlan(e as never, `leer el plan ${anio} del proveedor`) });
    };
    const conBandeja = (b: BandejaDePlanes) => {
      const plan = planDelProveedor(b, supplierId);
      if (!plan || !pideDetalle(plan)) {
        this.poner(estadoLeido(anio, plan, null));
        return;
      }
      const ya = this.detalles.get(plan.id);
      if (ya) {
        this.poner(estadoLeido(anio, plan, ya));
        return;
      }
      if (this.estado().tipo !== 'cargando') this.poner({ tipo: 'cargando', anio });
      this.planes.obtener(plan.id).subscribe({
        next: (d) => {
          this.detalles.set(plan.id, d);
          if (vigente()) this.poner(estadoLeido(anio, plan, d));
        },
        error: fallo,
      });
    };
    const ya = this.bandejas.get(anio);
    if (ya) {
      conBandeja(ya);
      return;
    }
    this.poner({ tipo: 'cargando', anio });
    this.planes.listar(anio).subscribe({
      next: (b) => {
        this.bandejas.set(anio, b);
        if (vigente()) conBandeja(b);
      },
      error: fallo,
    });
  }

  private poner(e: EstadoDelRenglon): void {
    this.estado.set(e);
    this.estadoChange.emit(e);
  }
}
