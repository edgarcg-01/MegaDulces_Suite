import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { InputTextModule } from 'primeng/inputtext';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import type { CatalogosMkt, Mueve, Origen } from '../promo-agreements.service';
import {
  ETIQUETA_MUEVE,
  ETIQUETA_ORIGEN,
  LARGO_NOTA_OPORTUNIDAD,
  MUEVES,
  ORIGENES,
  alternarMedio,
  alternarSinMedios,
  campanasElegibles,
  elegirActividad,
  elegirOrigen,
  type FormaClasificacion,
} from '../mkt-clasificacion';

/**
 * `[PAM.1.1]` R1.2 — El bloque «En el plan del año»: de dónde nace, la campaña o el motivo, la activación, qué
 * mueve y los medios. Una sola pieza para el alta y para «Clasificar» en el expediente (ley 9).
 *
 * No guarda nada: recibe la forma y avisa cada cambio (`formaChange`). Quien la monta decide cuándo se manda.
 * Las listas llegan de afuera (`catalogos`); si no cargaron, el bloque lo dice y no inventa opciones.
 */
@Component({
  selector: 'app-mkt-clasificacion-campos',
  standalone: true,
  imports: [FormsModule, SelectModule, CheckboxModule, InputTextModule, SegmentedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!catalogos()) {
      <p class="cl-sin" role="status">
        @if (errorCatalogos(); as e) { {{ e }} } @else { Cargando las listas… }
      </p>
    } @else {
      <div class="cl-rej">
        <div class="cl-campo cl-s2">
          <span class="cl-etq" [id]="pre() + '-origen'">Nace de</span>
          <app-segmented [options]="origenes" [value]="forma().origin ?? ''" (valueChange)="origen($any($event))"
                         [ariaLabel]="'De dónde nace el acuerdo'" />
        </div>

        @if (forma().origin === 'oportunidad') {
          <div class="cl-campo">
            <label [for]="pre() + '-motivo'">Motivo</label>
            <p-select [inputId]="pre() + '-motivo'" [options]="catalogos()!.opportunity_reasons" optionLabel="label" optionValue="id"
                      [ngModel]="forma().opportunity_reason_id" (ngModelChange)="cambiar({ opportunity_reason_id: $event })"
                      placeholder="Elige el motivo" [fluid]="true" appendTo="body" />
          </div>
          <div class="cl-campo">
            <label [for]="pre() + '-nota'">Nota <span class="cl-opc">opcional</span></label>
            <input pInputText [id]="pre() + '-nota'" [maxlength]="largoNota" [ngModel]="forma().opportunity_note"
                   (ngModelChange)="cambiar({ opportunity_note: $event })" placeholder="Qué la abre" />
          </div>
        } @else if (forma().origin) {
          <div class="cl-campo cl-s2">
            <label [for]="pre() + '-campana'">
              Campaña @if (forma().origin === 'plan_proveedor') { <span class="cl-opc">opcional · si corre dentro de una</span> }
            </label>
            @if (campanas().length) {
              <p-select [inputId]="pre() + '-campana'" [options]="campanas()" optionLabel="name" optionValue="id"
                        [ngModel]="forma().campaign_id" (ngModelChange)="cambiar({ campaign_id: $event })"
                        [filter]="campanas().length > 6" filterBy="name" [showClear]="forma().origin === 'plan_proveedor'"
                        placeholder="Elige la campaña" [fluid]="true" appendTo="body">
                <ng-template let-c #item>
                  <span>{{ c.name }}</span>@if (c.status === 'cerrada') { <span class="cl-opc"> · cerrada</span> }
                </ng-template>
              </p-select>
            } @else {
              <p class="cl-sin">Sin campañas del año. Las da de alta Dirección en Presupuesto.</p>
            }
          </div>
        }

        <div class="cl-campo cl-s2">
          <label [for]="pre() + '-act'">Activación</label>
          <p-select [inputId]="pre() + '-act'" [options]="catalogos()!.activities" optionLabel="label" optionValue="id"
                    [ngModel]="forma().activity_id" (ngModelChange)="actividad($event)"
                    [filter]="true" filterBy="label" placeholder="Elige la activación" [fluid]="true" appendTo="body" />
        </div>

        <div class="cl-campo cl-s2">
          <span class="cl-etq">Mueve</span>
          <app-segmented [options]="mueves" [value]="forma().moves ?? ''" (valueChange)="mueve($any($event))" [ariaLabel]="'Qué mueve'" />
        </div>

        <fieldset class="cl-campo cl-s4 cl-medios">
          <legend class="cl-etq">Medios</legend>
          <div class="cl-checks">
            @for (m of catalogos()!.media; track m.id) {
              <span class="cl-check">
                <p-checkbox [inputId]="pre() + '-m-' + m.id" [binary]="true" [ngModel]="forma().media_ids.includes(m.id)"
                            (ngModelChange)="medio(m.id)" />
                <label [for]="pre() + '-m-' + m.id">{{ m.label }}</label>
              </span>
            }
            <span class="cl-check cl-ninguno">
              <p-checkbox [inputId]="pre() + '-sin'" [binary]="true" [ngModel]="forma().media_none" (ngModelChange)="sinMedios()" />
              <label [for]="pre() + '-sin'">Sin medios</label>
            </span>
          </div>
        </fieldset>
      </div>
    }
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .cl-rej { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sp-3) var(--sp-4); }
    .cl-s2 { grid-column: span 2; }
    .cl-s4 { grid-column: 1 / -1; }
    @container (max-width: 40rem) { .cl-rej { grid-template-columns: minmax(0, 1fr); } .cl-s2, .cl-s4 { grid-column: auto; } .cl-checks > .cl-ninguno { padding-left: 0; border-left: 0; } }
    .cl-campo { display: grid; gap: var(--sp-1); align-content: start; min-width: 0; }
    .cl-campo > label, .cl-etq { font-size: var(--fs-sm); font-weight: 600; color: var(--fg-1); }
    .cl-opc { font-weight: 400; color: var(--fg-3); font-size: var(--fs-xs); }
    .cl-medios { border: 0; padding: 0; margin: 0; }
    .cl-checks { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-4); }
    .cl-check { display: inline-flex; align-items: center; gap: var(--sp-2); min-height: 2rem; }
    .cl-check label { font-size: var(--fs-sm); color: var(--fg-1); }
    .cl-ninguno { padding-left: var(--sp-4); border-left: 1px solid var(--border-color); }
    .cl-sin { margin: 0; font-size: var(--fs-sm); color: var(--fg-3); }
    @media (pointer: coarse) { .cl-check { min-height: 2.75rem; } }
  `],
})
export class MktClasificacionCamposComponent {
  readonly catalogos = input<CatalogosMkt | null>(null);
  readonly errorCatalogos = input<string | null>(null);
  readonly forma = input.required<FormaClasificacion>();
  /** `alta` no ofrece campañas cerradas; `clasificar` sí (lo de antes pudo correr en una que ya terminó). */
  readonly modo = input<'alta' | 'clasificar'>('alta');
  /** La campaña que el borrador ya tenía: se conserva aunque se haya cerrado. */
  readonly campanaActual = input<string | null>(null);
  /** Prefijo de los `id`, para que dos bloques en la misma página no compartan etiquetas. */
  readonly pre = input<string>('cl');
  readonly formaChange = output<FormaClasificacion>();

  readonly largoNota = LARGO_NOTA_OPORTUNIDAD;
  readonly origenes: SegOption[] = ORIGENES.map((o) => ({ value: o, label: ETIQUETA_ORIGEN[o] }));
  readonly mueves: SegOption[] = MUEVES.map((m) => ({ value: m, label: ETIQUETA_MUEVE[m] }));
  readonly campanas = computed(() => campanasElegibles(this.catalogos()?.campaigns ?? [], this.modo(), this.campanaActual()));

  origen(o: Origen): void { this.formaChange.emit(elegirOrigen(this.forma(), o)); }
  actividad(id: string | null): void { this.formaChange.emit(elegirActividad(this.forma(), this.catalogos(), id)); }
  mueve(m: Mueve): void { this.formaChange.emit({ ...this.forma(), moves: m, moves_a_mano: true }); }
  medio(id: string): void { this.formaChange.emit(alternarMedio(this.forma(), id)); }
  sinMedios(): void { this.formaChange.emit(alternarSinMedios(this.forma())); }
  cambiar(parte: Partial<FormaClasificacion>): void { this.formaChange.emit({ ...this.forma(), ...parte }); }
}
