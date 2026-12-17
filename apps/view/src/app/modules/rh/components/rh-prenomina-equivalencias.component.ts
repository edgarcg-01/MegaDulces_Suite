import { ChangeDetectionStrategy, Component, computed, inject, input, model, output, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import type { HrClavePrenominaDto, HrDecideReglaDto, HrMapaPrenominaDto, HrReglaDelMapaDto } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { NominaPrenominaService } from '../nomina-prenomina.service';
import {
  NO_SE_MANDA, autorDeLaNota, claveDeOpcion, claveEnPalabras, conReglaDecidida, consecuenciaDelCambio,
  estadoDeReglaEnPalabras, evidenciaEnPalabras, opcionesDeClave, resumenDelMapa,
} from '../equivalencias-formato';

/** Lo mínimo que explica un cambio; el servidor exige lo mismo (`NOTA_MINIMA` de `mapa-de-incidencias.ts`). */
const NOTA_MINIMA = 4;

const porNombre = (a: HrReglaDelMapaDto, b: HrReglaDelMapaDto) =>
  (a.nombreTipo ?? a.suiteKind).localeCompare(b.nombreTipo ?? b.suiteKind, 'es');

/**
 * `[NE.4.2]` R2 · C3 — **Equivalencias con NomiPAQ** (tipo `bandeja`): RH confirma o corrige qué clave
 * de NomiPAQ le toca a cada tipo de incidencia de la Suite. Se abre encima de «Prenómina contra
 * NomiPAQ»: sin el mapa confirmado, la prenómina compara contra una adivinanza y nunca puede cuadrar.
 *
 * Las cinco preguntas:
 * 1. **Ve, en orden:** cuántas faltan; «Por confirmar», cada una con su clave, cómo le fue en la semana
 *    a la vista y por qué la propuso la Suite; «Sin equivalente»; al final «Confirmadas», con quién y
 *    cuándo.
 * 2. **No ve:** fechas de vigencia ni identificadores; sí desde cuándo vale lo que guarda.
 * 3. **Alcance:** confirmar pide un «sí» que dice la consecuencia (lo firmado sólo se cambia de hoy en
 *    adelante); cambiar pide la clave (las que se han tecleado en NomiPAQ, más «No va a NomiPAQ») y el
 *    motivo. Mientras una regla está abierta, las demás esperan: nada de lo tecleado se pierde. Al
 *    resolver, el foco pasa a la siguiente por confirmar. La prenómina se vuelve a calcular al cerrar.
 * 4. **Ligas:** viene de la prenómina y vuelve a ella; el motivo queda con la regla.
 * 5. **Le toca:** sí, a RH, con la misma llave que la prenómina (`HR_NOMINA_GESTIONAR`).
 */
@Component({
  selector: 'app-rh-prenomina-equivalencias',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, FormsModule, ButtonModule, SelectModule, TextareaModule, LoadStateComponent, SidePeekComponent],
  template: `
    <app-side-peek [open]="open()" (openChange)="!$event && cerrar()" [width]="560"
                   title="Equivalencias con NomiPAQ" [subtitle]="resumen()" [sucio]="sucio()">
      @if (open()) {
        <app-load-state [loading]="res.isLoading() && !mapa()" [error]="error()" [isEmpty]="vacio()"
                        emptyTitle="El mapa no tiene reglas" (retry)="res.reload()">
          @if (mapa(); as m) {
            @if (propuestas().length) {
              <h3 class="eq-h" id="eq-h-prop" tabindex="-1">Por confirmar ({{ propuestas().length }})</h3>
              <ul class="eq-lista" aria-labelledby="eq-h-prop">
                @for (r of propuestas(); track r.suiteKind) {
                  <ng-container [ngTemplateOutlet]="fila" [ngTemplateOutletContext]="{ $implicit: r }" />
                }
              </ul>
            }

            @if (m.sinRegla.length) {
              <h3 class="eq-h" id="eq-h-sin">Sin equivalente ({{ m.sinRegla.length }})</h3>
              <ul class="eq-lista" aria-labelledby="eq-h-sin">
                @for (s of m.sinRegla; track s.suiteKind) {
                  <li class="eq-regla">
                    <div class="eq-fila">
                      <span class="eq-tipo">{{ s.nombreTipo }}</span>
                      @if (editando() !== s.suiteKind) {
                        <button pButton type="button" size="small" [text]="true" severity="secondary" [id]="'eq-cambiar-' + s.suiteKind"
                                [disabled]="ocupado()" [attr.aria-label]="'Asignar clave a ' + s.nombreTipo"
                                (click)="cambiar(s.suiteKind, null)">Asignar clave</button>
                      }
                    </div>
                    @if (editando() === s.suiteKind) { <ng-container [ngTemplateOutlet]="formulario" /> }
                    @if (falla()?.tipo === s.suiteKind) { <p class="eq-falla" role="alert">{{ falla()?.texto }}</p> }
                  </li>
                }
              </ul>
            }

            @if (confirmadas().length) {
              <h3 class="eq-h" id="eq-h-conf" tabindex="-1">Confirmadas ({{ confirmadas().length }})</h3>
              <ul class="eq-lista" aria-labelledby="eq-h-conf">
                @for (r of confirmadas(); track r.suiteKind) {
                  <ng-container [ngTemplateOutlet]="fila" [ngTemplateOutletContext]="{ $implicit: r }" />
                }
              </ul>
            }
          }
        </app-load-state>
      }
    </app-side-peek>

    <ng-template #fila let-r>
      <li class="eq-regla">
        <div class="eq-fila">
          <div class="eq-texto">
            <span class="eq-tipo">{{ r.nombreTipo || 'Tipo sin nombre' }}</span>
            <span class="eq-clave">{{ claveDe(r) }}</span>
            @if (evidenciaDe(r); as ev) { <span class="eq-dato">{{ ev }}</span> }
            @if (r.estado === 'confirmado') {
              <span class="eq-dato"><i class="pi pi-check-circle" aria-hidden="true"></i> {{ estadoDe(r) }}</span>
            }
            @if (r.nota) { <span class="eq-nota"><span class="eq-autor">{{ autorDe(r) }}</span> {{ r.nota }}</span> }
          </div>
          @if (editando() !== r.suiteKind && porConfirmar() !== r.suiteKind) {
            <div class="eq-acc">
              @if (r.estado === 'propuesto' && r.enNomipaq) {
                <button pButton type="button" size="small" icon="pi pi-check" [outlined]="true" severity="secondary" [id]="'eq-ok-' + r.suiteKind"
                        [disabled]="ocupado()" [attr.aria-label]="'Confirmar ' + (r.nombreTipo || 'el tipo') + ' como ' + claveDe(r)"
                        (click)="pedirConfirmar(r.suiteKind)">Confirmar</button>
              }
              @if (r.cambiaManana) {
                <span class="eq-dato">Se puede cambiar mañana</span>
              } @else {
                <button pButton type="button" size="small" [text]="true" severity="secondary" [id]="'eq-cambiar-' + r.suiteKind"
                        [disabled]="ocupado()" [attr.aria-label]="'Cambiar clave de ' + (r.nombreTipo || 'el tipo')"
                        (click)="cambiar(r.suiteKind, r.nomipaqCode ?? NO_SE_MANDA)">Cambiar clave</button>
              }
            </div>
          }
        </div>
        @if (r.estado === 'propuesto' && !r.enNomipaq) {
          <p class="eq-aviso">NomiPAQ no tiene esta clave: elige otra.</p>
        }
        @if (porConfirmar() === r.suiteKind) {
          <div class="eq-confirma">
            <p class="eq-aviso">Las semanas pasadas quedan con esta clave; un cambio después vale de hoy en adelante.</p>
            <div class="eq-form-acc">
              <button pButton type="button" size="small" icon="pi pi-check" id="eq-si" [disabled]="!!enviando()" [loading]="enviando() === r.suiteKind"
                      (click)="confirmar(r)">Sí, confirmar</button>
              <button pButton type="button" size="small" [text]="true" severity="secondary" [disabled]="!!enviando()"
                      (click)="noConfirmar()">Cancelar</button>
            </div>
          </div>
        }
        @if (editando() === r.suiteKind) { <ng-container [ngTemplateOutlet]="formulario" /> }
        @if (falla()?.tipo === r.suiteKind) { <p class="eq-falla" role="alert">{{ falla()?.texto }}</p> }
      </li>
    </ng-template>

    <ng-template #formulario>
      <div class="eq-form">
        <label for="eq-clave" class="eq-label">Clave en NomiPAQ</label>
        <p-select inputId="eq-clave" [options]="opciones()" optionLabel="label" optionValue="value"
                  [ngModel]="elegida()" (ngModelChange)="elegida.set($event)" placeholder="Elige la clave"
                  [filter]="opciones().length > 8" filterBy="label" appendTo="body" />
        <label for="eq-nota" class="eq-label">Motivo</label>
        <textarea pTextarea id="eq-nota" rows="2" maxlength="300" class="eq-textarea"
                  placeholder="Por ejemplo: RH teclea la incapacidad por accidente como ATRB"
                  [ngModel]="nota()" (ngModelChange)="nota.set($event)"></textarea>
        @if (nota().trim() && !notaOk()) { <span class="eq-porque">Escribe al menos {{ notaMinima }} caracteres.</span> }
        @if (nota().trim() && elegida() !== null && elegida() === alAbrir()) { <span class="eq-porque">Elige una clave distinta de la actual.</span> }
        <p class="eq-aviso">{{ consecuencia() }}</p>
        <div class="eq-form-acc">
          <button pButton type="button" icon="pi pi-save" [disabled]="!listo() || !!enviando()" [loading]="!!enviando()"
                  (click)="guardar()">Guardar clave</button>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="!!enviando()" (click)="soltar()">Cancelar</button>
        </div>
      </div>
    </ng-template>
  `,
  styles: [`
    :host { display: contents; }
    .eq-h { margin: var(--sp-4) 0 var(--sp-1); font-size: var(--fs-body); color: var(--text-main); }
    .eq-h:first-child { margin-top: 0; }
    .eq-lista { list-style: none; margin: 0 0 var(--sp-3); padding: 0; display: flex; flex-direction: column; }
    .eq-regla { padding: var(--sp-3) 0; border-bottom: 1px solid var(--border-color); }
    .eq-fila { display: flex; gap: var(--sp-4); align-items: flex-start; justify-content: space-between; }
    .eq-texto { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
    .eq-tipo { color: var(--text-muted); font-size: var(--fs-sm); }
    .eq-clave { color: var(--text-main); font-weight: 600; font-variant-numeric: tabular-nums; }
    .eq-dato { font-size: var(--fs-sm); color: var(--text-muted); display: inline-flex; gap: var(--sp-1); align-items: center; font-variant-numeric: tabular-nums; }
    .eq-nota { font-size: var(--fs-sm); color: var(--text-faint); }
    .eq-autor { color: var(--text-muted); }
    .eq-acc { display: flex; gap: var(--sp-4); flex-shrink: 0; align-items: center; }
    .eq-confirma { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-2); }
    .eq-aviso { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-main); }
    .eq-form { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-3); }
    .eq-label { font-size: var(--fs-sm); font-weight: 600; }
    .eq-textarea { width: 100%; }
    .eq-porque { font-size: var(--fs-sm); color: var(--text-muted); }
    .eq-form-acc { display: flex; gap: var(--sp-2); }
    .eq-falla { margin: var(--sp-2) 0 0; color: var(--bad-fg); font-size: var(--fs-sm); }
    @media (pointer: coarse) { .eq-acc button, .eq-form-acc button { min-height: 44px; } }
  `],
})
export class RhPrenominaEquivalenciasComponent {
  private readonly svc = inject(NominaPrenominaService);

  /** Abierto o cerrado; lo controla la prenómina. */
  readonly open = model(false);
  /** Cómo le fue a cada clave en la semana a la vista: la evidencia para decidir. */
  readonly evidencia = input<readonly HrClavePrenominaDto[]>([]);
  /** Al cerrar, si se cambió alguna regla: la prenómina se vuelve a calcular con el mapa nuevo. */
  readonly cambio = output<void>();

  protected readonly NO_SE_MANDA = NO_SE_MANDA;
  protected readonly notaMinima = NOTA_MINIMA;

  readonly res = rxResource({
    params: () => (this.open() ? { abierto: true } : undefined),
    stream: () => this.svc.mapa(),
  });
  // En error, `value()` lanza: se lee sólo si hay valor.
  readonly mapa = computed<HrMapaPrenominaDto | null>(() => (this.res.hasValue() ? this.res.value() : null));
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer las equivalencias con NomiPAQ') : null;
  });
  readonly vacio = computed(() => {
    const m = this.mapa();
    return !!m && m.reglas.length === 0 && m.sinRegla.length === 0;
  });
  readonly resumen = computed(() => {
    const m = this.mapa();
    return m ? resumenDelMapa(m) : null;
  });
  readonly propuestas = computed(() => (this.mapa()?.reglas ?? []).filter((r) => r.estado === 'propuesto').sort(porNombre));
  readonly confirmadas = computed(() => (this.mapa()?.reglas ?? []).filter((r) => r.estado === 'confirmado').sort(porNombre));
  readonly opciones = computed(() => opcionesDeClave(this.mapa()?.claves ?? []));

  // ── Una regla abierta a la vez: confirmar (pide el «sí») o cambiar (pide clave y motivo) ──────

  readonly porConfirmar = signal<string | null>(null);
  readonly editando = signal<string | null>(null);
  /** El valor del selector al abrir el formulario: `null` = el tipo no tenía regla. */
  readonly alAbrir = signal<string | null>(null);
  readonly elegida = signal<string | null>(null);
  readonly nota = signal('');
  readonly enviando = signal<string | null>(null);
  readonly falla = signal<{ tipo: string; texto: string } | null>(null);
  /** Se guardó algo desde que se abrió: al cerrar, la prenómina se recalcula una sola vez. */
  private cambiado = false;

  /** Con una regla abierta, las demás esperan: así no se pierde lo tecleado. */
  readonly ocupado = computed(() => this.editando() !== null || this.porConfirmar() !== null || this.enviando() !== null);
  readonly notaOk = computed(() => this.nota().trim().length >= NOTA_MINIMA);
  readonly listo = computed(() => {
    const e = this.elegida();
    const antes = this.alAbrir();
    return this.editando() !== null && e !== null && e !== antes && this.notaOk();
  });
  /** Lo tecleado y no guardado: cerrar el panel lo confirma antes de perderlo. */
  readonly sucio = computed(() => {
    const ed = this.editando();
    const e = this.elegida();
    const antes = this.alAbrir();
    const n = this.nota().trim();
    return ed !== null && (e !== antes || n !== '');
  });
  /** Desde cuándo vale lo que se guarda, según la regla abierta. */
  readonly consecuencia = computed(() => {
    const tipo = this.editando();
    return consecuenciaDelCambio(this.mapa()?.reglas.find((r) => r.suiteKind === tipo) ?? null);
  });

  claveDe(r: HrReglaDelMapaDto): string { return claveEnPalabras(r.nomipaqCode, r.nombreClave); }
  estadoDe(r: HrReglaDelMapaDto): string { return estadoDeReglaEnPalabras(r); }
  autorDe(r: HrReglaDelMapaDto): string { return autorDeLaNota(r); }
  evidenciaDe(r: HrReglaDelMapaDto): string | null { return evidenciaEnPalabras(r.nomipaqCode, this.evidencia()); }

  pedirConfirmar(suiteKind: string): void {
    this.falla.set(null);
    this.porConfirmar.set(suiteKind);
    this.enfocar(['eq-si']);
  }

  noConfirmar(): void {
    const tipo = this.porConfirmar();
    this.porConfirmar.set(null);
    if (tipo) this.enfocar([`eq-ok-${tipo}`]);
  }

  confirmar(r: HrReglaDelMapaDto): void {
    this.enviar(r.suiteKind, { suiteKind: r.suiteKind, nomipaqCode: r.nomipaqCode, vista: { nomipaqCode: r.nomipaqCode, estado: r.estado } });
  }

  cambiar(suiteKind: string, valorActual: string | null): void {
    this.falla.set(null);
    this.editando.set(suiteKind);
    this.alAbrir.set(valorActual);
    this.elegida.set(valorActual);
    this.nota.set('');
    this.enfocar(['eq-clave']);
  }

  soltar(): void {
    const tipo = this.editando();
    this.editando.set(null);
    this.nota.set('');
    if (tipo) this.enfocar([`eq-cambiar-${tipo}`]);
  }

  guardar(): void {
    const tipo = this.editando();
    if (!tipo || !this.listo()) return;
    const regla = this.mapa()?.reglas.find((r) => r.suiteKind === tipo) ?? null;
    this.enviar(tipo, {
      suiteKind: tipo,
      nomipaqCode: claveDeOpcion(this.elegida()),
      nota: this.nota().trim(),
      vista: regla ? { nomipaqCode: regla.nomipaqCode, estado: regla.estado } : null,
    });
  }

  cerrar(): void {
    this.open.set(false);
    this.editando.set(null);
    this.porConfirmar.set(null);
    this.nota.set('');
    this.falla.set(null);
    if (this.cambiado) {
      this.cambiado = false;
      this.cambio.emit();
    }
  }

  private enviar(tipo: string, cuerpo: HrDecideReglaDto): void {
    if (this.enviando()) return;
    // A dónde va el foco al resolver: la siguiente por confirmar (o la anterior), si no el grupo de confirmadas.
    const pendientes = this.propuestas().filter((r) => r.enNomipaq).map((r) => r.suiteKind);
    const i = pendientes.indexOf(tipo);
    const siguiente = [...pendientes.slice(i + 1), ...pendientes.slice(0, Math.max(i, 0))].filter((t) => t !== tipo)[0] ?? null;
    this.enviando.set(tipo);
    this.falla.set(null);
    this.svc.decidir(cuerpo).subscribe({
      next: (r) => {
        this.enviando.set(null);
        this.porConfirmar.set(null);
        this.editando.set(null);
        this.nota.set('');
        this.cambiado = true;
        this.res.update((m) => (m ? conReglaDecidida(m, r.regla) : m));
        this.enfocar([...(siguiente ? [`eq-ok-${siguiente}`] : []), 'eq-h-conf']);
      },
      error: (e: HttpErrorResponse) => {
        this.enviando.set(null);
        this.porConfirmar.set(null);
        if (e.status === 409) {
          // Otra persona la cambió: se muestra como está ahora, sin borrar lo tecleado.
          this.res.reload();
          this.falla.set({ tipo, texto: 'Esa regla cambió mientras la revisabas: ya se muestra como está ahora.' });
          return;
        }
        this.falla.set({ tipo, texto: motivoHttp(e, 'guardar la equivalencia') });
      },
    });
  }

  /** El foco al primer elemento que exista, después de pintar. */
  private enfocar(ids: string[]): void {
    setTimeout(() => {
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el) { el.focus(); return; }
      }
    });
  }
}
