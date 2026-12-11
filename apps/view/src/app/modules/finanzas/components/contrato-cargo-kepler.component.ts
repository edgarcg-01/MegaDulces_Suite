import {
  ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subject, catchError, concatMap, from, map, of, switchMap, toArray } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import {
  TEXTO_MODO_KEPLER, problemasDePlantilla, warehouseName,
  type CatalogoKeplerDeGasto, type ContratoCargo, type FormaUsada, type ModoKeplerCargo, type NombresKepler, type PlantillaKeplerBody,
  type PlantillaKeplerDeRenglon, type PlantillaKeplerDelContratoResponse, type PlantillaKeplerPropuesta, type TipoContratoCargo,
} from '@megadulces/contracts';
import { fechaCortaMx } from '@megadulces/contracts/finance/cfdi-factura';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { ContratosCargoService } from '../contratos-cargo.service';
import { SUCURSALES_ELEGIBLES } from '../contratos-cargo-vista';
import {
  TEXTO_ESTADO_PLANTILLA, cuerpoDePlantilla, esLaMasUsada, estadoDePlantilla, formaDeLaHistoria, mismaPlantilla, nombreKepler, otrasFormas,
  partirFormas, plantillaInicial, textoVeces, type CampoKepler, type EstadoPlantilla,
} from '../contratos-cargo-kepler-vista';
import { motivoDeFalla } from './motivo-de-falla';

/** Lo que el detalle ofrece junto a «Qué es» cuando la propuesta está por clasificar. */
export interface TipoSugeridoKepler { tipo: TipoContratoCargo; porque: string }

type Opcion = { label: string; value: string };
type Lista = 'acreedores' | 'conceptos' | 'proyectos' | 'departamentos';

/** El rótulo de cada campo: el mismo de los campos al corregir y de la lista rótulo/valor. */
const ROTULO_CAMPO: Record<CampoKepler, string> = {
  acreedor: 'Acreedor', modo: 'Forma', documento: 'Gasto al que se paga', concepto: 'Concepto', proyecto: 'Proyecto', departamento: 'Departamento', sucursal: 'Sucursal',
};
const CATALOGO_DE: Record<'acreedor' | 'concepto' | 'proyecto' | 'departamento', keyof NombresKepler> = {
  acreedor: 'acreedores', concepto: 'conceptos', proyecto: 'proyectos', departamento: 'departamentos',
};

/** Las otras formas de la historia, como se pintan: lo común una vez y, de cada una, lo que la distingue. */
export interface ListaDeFormas {
  comun: string | null;
  items: { f: FormaUsada; completa: string; partes: { campo: CampoKepler; rotulo: string; valor: string }[] | null }[];
}

/**
 * `[PGP.216.1]` **Cómo se captura en Kepler cada concepto del contrato** (anexo CR §3.9), dentro del detalle. Por concepto:
 * la plantilla que propone la historia (cómo capturó Finanzas sus cargos: acreedor, sucursal, concepto, proyecto y
 * departamento, «3 de 4 cargos que se dejan leer»), el último gasto de Kepler con esa forma por su folio, las otras
 * formas usadas, y confirmarla. Confirmar es de Tesorería y Finanzas y sólo GUARDA la plantilla: capturar en Kepler solo
 * es `[PGP.216.2]`, apagado, y la pantalla no lo promete.
 *
 * ⛔ Sin el dato de Kepler la historia se declara «sin dato», nunca «sin historia»; lo confirmado se sigue viendo.
 * ⛔ Volver a leer el MISMO contrato (después de guardarlo o de subir su PDF) conserva lo elegido y no confirmado.
 * La confirmación no pasa por la página (que recargaría el contrato): el aviso queda en la sección.
 */
@Component({
  selector: 'app-contrato-cargo-kepler',
  standalone: true,
  imports: [FormsModule, ButtonModule, InputTextModule, SelectModule, TagModule, LoadStateComponent, FreshnessPillComponent, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pk" aria-labelledby="pk-h">
      <div class="pk-cab">
        <h3 class="pk-h" id="pk-h">Cómo se captura en Kepler</h3>
        <app-freshness-pill measures="fetch" [since]="leidoEl()" />
      </div>
      <app-load-state [loading]="cargando() && !datos()" [error]="error()" [isEmpty]="!!datos() && !datos()!.renglones.length"
                      [skeletonRows]="3" errorTitle="No se pudo leer cómo se captura en Kepler"
                      emptyTitle="Este contrato no tiene conceptos guardados" emptyHint="Guarda el contrato y aquí aparece cada concepto." (retry)="recargar()">
        @if (datos(); as d) {
          <p class="pk-resumen">{{ resumen() }}</p>
          @if (!d.medido) {
            <p class="pk-aviso" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i>
              Sin dato de Kepler. Lo ya confirmado se sigue viendo; para confirmar hay que esperar al dato.</p>
          } @else {
            <p class="pk-meta">Leído de los cargos del banco del {{ fecha(d.desde) }} al {{ fecha(d.hasta) }} y de los gastos de Kepler que los pagaron.
              @if (d.cargos_sin_renglon) { {{ d.cargos_sin_renglon }} {{ d.cargos_sin_renglon === 1 ? 'cargo no cae' : 'cargos no caen' }} en ningún concepto y no cuentan. }</p>
          }

          @for (r of d.renglones; track r.renglon_id) {
            @let e = elegidas()[r.renglon_id] ?? null;
            @let est = estado(r);
            @let usada = formaDe(r);
            @let abierto = corrigiendo() === r.renglon_id;
            @let quieto = est === 'confirmada' && !cambiado(r);
            <article class="pk-r" [attr.aria-labelledby]="'pk-r-' + r.renglon_id">
              <div class="pk-r-cab">
                <h4 class="pk-r-t" [id]="'pk-r-' + r.renglon_id" tabindex="-1">{{ r.descripcion }}</h4>
                @if (est === 'confirmada' || estadoAbierto()) {
                  <p-tag [value]="textoEstado(est)" [icon]="est === 'confirmada' ? 'pi pi-check' : 'pi pi-circle'" [severity]="est === 'confirmada' ? 'success' : 'secondary'" />
                }
              </div>
              @if (r.guardada && est === 'confirmada') {
                <p class="pk-meta">Confirmó {{ r.guardada.confirmada.por }} · {{ cuando(r.guardada.confirmada.el) }}</p>
              }

              @if (abierto && e) {
                @let cat = catalogos()[e.sucursal];
                <div class="pk-grid">
                  <label class="pk-campo"><span>Sucursal de Kepler</span>
                    <p-select [options]="sucursales" optionLabel="label" optionValue="value" [ngModel]="e.sucursal || null" (ngModelChange)="poner(r.renglon_id, 'sucursal', $event)"
                              placeholder="Elige la sucursal" appendTo="body" [fluid]="true" [inputId]="'pk-suc-' + r.renglon_id" ariaLabel="Sucursal de Kepler" />
                  </label>
                  <label class="pk-campo"><span>Forma</span>
                    <p-select [options]="modos" optionLabel="label" optionValue="value" [ngModel]="e.modo" (ngModelChange)="poner(r.renglon_id, 'modo', $event)"
                              appendTo="body" [fluid]="true" ariaLabel="Forma" />
                  </label>
                  @if (e.sucursal && catalogoFallo()[e.sucursal]) {
                    <p class="pk-error pk-ancho" role="alert">No se pudo cargar el catálogo de Kepler de {{ e.sucursal | sucursal }}.
                      <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="catalogo(e.sucursal)">Reintentar</button></p>
                  } @else if (cat && !cat.medido) {
                    <p class="pk-aviso pk-ancho">Sin dato del catálogo de Kepler de {{ e.sucursal | sucursal }}: no hay de dónde elegir.</p>
                  } @else if (e.sucursal) {
                    <label class="pk-campo pk-ancho"><span>Acreedor del gasto</span>
                      <p-select [options]="opciones(e.sucursal, 'acreedores')" optionLabel="label" optionValue="value" [ngModel]="e.acreedor || null" (ngModelChange)="poner(r.renglon_id, 'acreedor', $event)"
                                [filter]="true" filterBy="label" [virtualScroll]="true" [virtualScrollItemSize]="36" [loading]="!cat" placeholder="Busca por nombre o clave"
                                appendTo="body" [fluid]="true" [inputId]="'pk-acr-' + r.renglon_id" ariaLabel="Acreedor del gasto" />
                    </label>
                    @if (e.modo === 'abono') {
                      <label class="pk-campo"><span>Folio del gasto X-A-10 al que se paga</span>
                        <input pInputText [ngModel]="e.documento" (ngModelChange)="poner(r.renglon_id, 'documento', $event)" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="0010185" />
                      </label>
                    } @else {
                      <label class="pk-campo pk-ancho"><span>Concepto</span>
                        <p-select [options]="opciones(e.sucursal, 'conceptos')" optionLabel="label" optionValue="value" [ngModel]="e.concepto" (ngModelChange)="poner(r.renglon_id, 'concepto', $event)"
                                  [filter]="true" filterBy="label" [loading]="!cat" placeholder="Busca por nombre o clave" appendTo="body" [fluid]="true" ariaLabel="Concepto de Kepler" />
                      </label>
                      <label class="pk-campo"><span>Proyecto</span>
                        <p-select [options]="opciones(e.sucursal, 'proyectos')" optionLabel="label" optionValue="value" [ngModel]="e.proyecto" (ngModelChange)="poner(r.renglon_id, 'proyecto', $event)"
                                  [filter]="true" filterBy="label" [loading]="!cat" placeholder="Busca por nombre o clave" appendTo="body" [fluid]="true" ariaLabel="Proyecto de Kepler" />
                      </label>
                      <label class="pk-campo"><span>Departamento</span>
                        <p-select [options]="opciones(e.sucursal, 'departamentos')" optionLabel="label" optionValue="value" [ngModel]="e.departamento" (ngModelChange)="poner(r.renglon_id, 'departamento', $event)"
                                  [filter]="true" filterBy="label" [loading]="!cat" placeholder="Busca por nombre o clave" appendTo="body" [fluid]="true" ariaLabel="Departamento de Kepler" />
                      </label>
                    }
                  }
                </div>
              } @else if (e && quieto) {
                <p class="pk-linea">{{ linea(e) }}</p>
              } @else if (e) {
                <dl class="pk-dl">
                  <div><dt>Acreedor</dt><dd>{{ nombre('acreedores', e.sucursal, e.acreedor) ?? '—' }} <span class="pk-clave">{{ e.acreedor }}</span></dd></div>
                  <div><dt>Sucursal</dt><dd>{{ e.sucursal | sucursal }}</dd></div>
                  <div><dt>Forma</dt><dd>{{ textoModo(e.modo) }}</dd></div>
                  @if (e.modo === 'abono') {
                    <div><dt>Gasto al que se paga</dt><dd><span class="pk-clave">X-A-10 {{ e.documento }}</span></dd></div>
                  } @else {
                    <div class="pk-ancho"><dt>Concepto</dt><dd>{{ nombre('conceptos', e.sucursal, e.concepto) ?? '—' }} <span class="pk-clave">{{ e.concepto }}{{ cuenta(r, e) ? ' · cuenta ' + cuenta(r, e) : '' }}</span></dd></div>
                    <div><dt>Proyecto</dt><dd>{{ nombre('proyectos', e.sucursal, e.proyecto) ?? '—' }} <span class="pk-clave">{{ e.proyecto }}</span></dd></div>
                    <div><dt>Departamento</dt><dd>{{ nombre('departamentos', e.sucursal, e.departamento) ?? '—' }} <span class="pk-clave">{{ e.departamento }}</span></dd></div>
                  }
                </dl>
              }

              @if (d.medido && r.historia; as h) {
                @if (h.legibles) {
                  <p class="pk-hist">
                    @if (usada) {
                      <span>Finanzas lo capturó así en <strong>{{ veces(usada.veces, h) }}</strong>.</span>
                      <span class="pk-meta">El último: gasto <span class="pk-clave">X-A-10 {{ usada.gasto.folio }}</span> de {{ usada.gasto.sucursal | sucursal }}, por el cargo del {{ fecha(usada.ultima) }}.</span>
                      @if (!masUsada(r, usada)) { <span class="pk-nota">La forma más usada es otra: está abajo.</span> }
                    } @else if (e) {
                      <span>Ninguno de los {{ h.legibles }} {{ h.legibles === 1 ? 'cargo que se deja leer se capturó' : 'cargos que se dejan leer se capturó' }} así.</span>
                    } @else {
                      <span>La historia no deja una sola forma: elige una de abajo.</span>
                    }
                  </p>
                } @else if (h.cargos) {
                  <p class="pk-hist">Ninguno de sus {{ h.cargos }} {{ h.cargos === 1 ? 'cargo' : 'cargos' }} del último año llega a un gasto de Kepler que se deje leer{{ e ? '.' : ': elígela a mano.' }}</p>
                } @else {
                  <p class="pk-hist">El banco no le ha cobrado este concepto en el último año{{ e ? '.' : ': elígela a mano.' }}</p>
                }
                @if (!quieto && (h.sin_documento || h.ilegibles.length)) {
                  <ul class="pk-fuera">
                    @if (h.sin_documento) { <li>{{ h.sin_documento }} {{ h.sin_documento === 1 ? 'cargo' : 'cargos' }}: no se encontró su pago en Kepler.</li> }
                    @for (i of h.ilegibles; track i.motivo) { <li>{{ i.cargos }} {{ i.cargos === 1 ? 'cargo no se deja leer' : 'cargos no se dejan leer' }}: {{ i.motivo }}.</li> }
                  </ul>
                }
                @let otras = otrasDe(r);
                @if (otras.length) {
                  @let lista = listaDeFormas(otras, abierto ? null : e);
                  <details class="pk-otras" [open]="!e">
                    <summary>{{ e ? 'Otras formas que usó Finanzas' : 'Las formas que usó Finanzas' }} ({{ otras.length }})</summary>
                    @if (lista.comun) { <p class="pk-comun">{{ lista.comun }}</p> }
                    <ul>
                      @for (it of lista.items; track $index) {
                        <li>
                          @if (it.partes; as ps) {
                            <span class="pk-o-t pk-o-t--partes">@for (p of ps; track p.campo) {<span class="pk-o-p"><span class="pk-o-r">{{ p.rotulo }}</span> {{ p.valor }} </span>}</span>
                          } @else {
                            <span class="pk-o-t">{{ it.completa }}</span>
                          }
                          <span class="pk-meta">{{ veces(it.f.veces, h) }} · último gasto <span class="pk-clave">X-A-10 {{ it.f.gasto.folio }}</span>, cargo del {{ fecha(it.f.ultima) }}</span>
                          @if (puedeEscribir()) {
                            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="enviando()"
                                    [attr.aria-label]="'Usar esta forma: ' + it.completa" (click)="usar(r.renglon_id, it.f)">Usar esta forma</button>
                          }
                        </li>
                      }
                    </ul>
                  </details>
                }
              }

              @if (puedeEscribir()) {
                @let faltan = abierto && e && tocados()[r.renglon_id] ? problemas(e) : [];
                @if (faltan.length) { <ul class="pk-faltan">@for (f of faltan; track f) { <li>{{ f }}</li> }</ul> }
                @if (fallo()[r.renglon_id]; as m) { <p class="pk-error" role="alert" [id]="'pk-fallo-' + r.renglon_id" tabindex="-1">No se confirmó: {{ m }}</p> }
                <div class="pk-botones">
                  @if (cambiado(r)) {
                    <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="enviando()" (click)="descartar(r)">Descartar cambios</button>
                  }
                  @if (!abierto) {
                    <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="enviando()" (click)="corregir(r)">{{ e ? 'Corregir' : 'Elegir a mano' }}</button>
                  }
                </div>
              }
            </article>
          }

          @if (puedeEscribir()) {
            <footer class="pk-pie">
              @if (hecho(); as h) { <p class="pk-ok" role="status" id="pk-hecho" tabindex="-1"><i class="pi pi-check" aria-hidden="true"></i> {{ h }}</p> }
              @if (listas().length) {
                <p class="pk-meta">Los cargos se siguen capturando a mano en Kepler.</p>
                <div class="pk-botones">
                  <button pButton type="button" id="pk-confirmar" class="p-button-sm p-button-outlined" [disabled]="enviando()" (click)="confirmar()">
                    {{ enviando() ? 'Confirmando…' : listas().length === 1 ? 'Confirmar plantilla' : 'Confirmar ' + listas().length + ' plantillas' }}</button>
                </div>
              }
            </footer>
          }
          @if (!puedeGestionar() && contrato().estado === 'confirmado') {
            <p class="pk-meta">Confirmar la plantilla es de Tesorería y Finanzas.</p>
          } @else if (puedeGestionar() && !estadoAbierto()) {
            <p class="pk-meta">El contrato ya no está vigente: su plantilla no se confirma.</p>
          }
        }
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .pk { padding: var(--sp-3) 0; border-bottom: 1px solid var(--c-divider); }
    .pk-cab { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .pk-h { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--c-text-1); }
    .pk-resumen { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--c-text-1); }
    .pk-meta { margin: 0; font-size: var(--fs-xs); color: var(--c-text-2); font-weight: var(--fw-regular); }
    .pk-nota { font-size: var(--fs-xs); color: var(--warn-soft-fg); }
    .pk-aviso { margin: 0; display: flex; gap: var(--sp-2); align-items: baseline; font-size: var(--fs-sm); color: var(--warn-soft-fg); }
    .pk-r { padding: var(--sp-3) 0 var(--sp-2); border-top: 1px dashed var(--c-divider); margin-top: var(--sp-2); display: flex; flex-direction: column; gap: var(--sp-2); }
    .pk-r-cab { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .pk-r-t { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--c-text-1); overflow-wrap: anywhere; }
    .pk-r-t:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .pk-linea { margin: 0; font-size: var(--fs-sm); color: var(--c-text-1); overflow-wrap: anywhere; }
    .pk-dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: var(--sp-2) var(--sp-4); margin: 0; font-size: var(--fs-sm); }
    .pk-dl dt { font-size: var(--fs-xs); color: var(--c-text-3); }
    .pk-dl dd { margin: 0; color: var(--c-text-1); overflow-wrap: anywhere; }
    .pk-ancho { grid-column: 1 / -1; }
    .pk-clave { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--c-text-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pk-hist { margin: 0; font-size: var(--fs-sm); color: var(--c-text-1); display: flex; flex-direction: column; gap: var(--sp-1); }
    .pk-fuera, .pk-faltan { margin: 0; padding-left: var(--sp-4); font-size: var(--fs-xs); color: var(--c-text-2); display: flex; flex-direction: column; gap: var(--sp-1); }
    .pk-faltan { font-size: var(--fs-sm); color: var(--warn-soft-fg); }
    .pk-otras summary { cursor: pointer; font-size: var(--fs-sm); color: var(--c-text-1); }
    .pk-otras summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .pk-otras ul { margin: var(--sp-2) 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); }
    .pk-otras li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-2); padding-left: var(--sp-3); border-left: 2px solid var(--c-divider); }
    .pk-o-t { font-size: var(--fs-sm); color: var(--c-text-1); flex: 1 1 100%; overflow-wrap: anywhere; }
    /* Lo que distingue a cada forma va primero y con peso; su rótulo, en menor (lo común se dice una vez, arriba). */
    .pk-o-t--partes { display: flex; flex-wrap: wrap; gap: 0 var(--sp-3); }
    .pk-o-p { font-weight: var(--fw-medium); min-width: 0; }
    .pk-o-r { font-size: var(--fs-xs); font-weight: var(--fw-regular); color: var(--c-text-2); }
    .pk-comun { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--c-text-2); overflow-wrap: anywhere; }
    .pk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); gap: var(--sp-2) var(--sp-3); }
    .pk-campo { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--c-text-2); min-width: 0; }
    .pk-campo input { width: 100%; font-size: var(--fs-sm); }
    .pk-error { margin: 0; font-size: var(--fs-sm); color: var(--bad-soft-fg); }
    .pk-error:focus-visible, .pk-ok:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .pk-ok { margin: 0; font-size: var(--fs-sm); color: var(--ok-soft-fg); display: flex; gap: var(--sp-2); align-items: baseline; }
    .pk-botones { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--sp-2); }
    .pk-pie { padding-top: var(--sp-3); border-top: 1px dashed var(--c-divider); margin-top: var(--sp-2); display: flex; flex-direction: column; gap: var(--sp-2); }
    @media (pointer: coarse) {
      .pk-botones button, .pk-otras button, .pk-otras summary, .pk-error button { min-height: 44px; }
      .pk-campo input[pInputText], .pk-campo .p-select { min-height: var(--tap-min, 44px); }
    }
  `],
})
export class ContratoCargoKeplerComponent {
  private readonly api = inject(ContratosCargoService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly contrato = input.required<ContratoCargo>();
  readonly puedeGestionar = input(false);
  readonly hoy = input.required<string>();

  /** Qué es el contrato según Kepler (sólo con reglas explícitas), para ofrecerlo junto a «Qué es». */
  readonly tipoSugerido = output<TipoSugeridoKepler | null>();
  /** Hay una plantilla cambiada sin confirmar (el cajón pregunta antes de cerrarse). */
  readonly sucioCambio = output<boolean>();

  readonly sucursales = SUCURSALES_ELEGIBLES;
  readonly modos: { label: string; value: ModoKeplerCargo }[] = (['gasto', 'iva', 'abono'] as const).map((m) => ({ label: TEXTO_MODO_KEPLER[m], value: m }));

  readonly datos = signal<PlantillaKeplerDelContratoResponse | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEl = signal<Date | null>(null);
  /** Lo que se ve de cada concepto, y con qué arrancó (contra esto se mide «sucio»). */
  readonly elegidas = signal<Record<string, PlantillaKeplerBody | null>>({});
  readonly iniciales = signal<Record<string, PlantillaKeplerBody | null>>({});
  readonly corrigiendo = signal<string | null>(null);
  /** Los conceptos donde la persona ya tocó un campo: lo que falta se dice hasta entonces, no al abrir. */
  readonly tocados = signal<Record<string, true>>({});
  readonly enviando = signal(false);
  readonly fallo = signal<Record<string, string>>({});
  /** Lo que dejó la última confirmación («2 confirmadas · 1 no»), hasta que se toca algo. */
  readonly hecho = signal<string | null>(null);
  readonly catalogos = signal<Record<string, CatalogoKeplerDeGasto>>({});
  /** El catálogo que no se pudo pedir (la red, el servidor): se ofrece reintentar, no se guarda como «sin dato». */
  readonly catalogoFallo = signal<Record<string, true>>({});

  readonly estadoAbierto = computed(() => ['propuesto', 'confirmado'].includes(this.contrato().estado));
  readonly puedeEscribir = computed(() => this.puedeGestionar() && this.estadoAbierto() && this.datos()?.medido === true);
  /** Sólo cuenta lo que todavía se puede confirmar: en un contrato terminado o rechazado no hay nada que perder. */
  readonly sucio = computed(() => this.puedeEscribir() && this.conCambios().length > 0);
  /** Los conceptos que se confirman con el botón: con plantilla elegida y completa, y distinta de la confirmada. */
  readonly listas = computed(() => {
    const e = this.elegidas();
    return (this.datos()?.renglones ?? [])
      .filter((r) => { const x = e[r.renglon_id]; return !!x && estadoDePlantilla(r, x) !== 'confirmada' && !problemasDePlantilla(x).length; })
      .map((r) => ({ r, e: e[r.renglon_id]! }));
  });
  readonly resumen = computed(() => {
    const d = this.datos();
    if (!d) return '';
    const n = d.renglones.length;
    const conf = d.renglones.filter((r) => estadoDePlantilla(r, this.elegidas()[r.renglon_id] ?? null) === 'confirmada').length;
    return conf === n ? `${n === 1 ? 'Su concepto tiene' : `Sus ${n} conceptos tienen`} la plantilla confirmada.`
      : `${conf} de ${n} ${n === 1 ? 'concepto' : 'conceptos'} con la plantilla confirmada.`;
  });

  private readonly pedir = new Subject<string>();

  constructor() {
    this.pedir.pipe(
      switchMap((id) => {
        this.cargando.set(true);
        this.error.set(null);
        return this.api.plantillaKepler(id).pipe(map((r) => ({ r, e: null })), catchError((e) => of({ r: null, e })));
      }),
      takeUntilDestroyed(),
    ).subscribe(({ r, e }) => {
      this.cargando.set(false);
      if (!r) { this.error.set(motivoDeFalla(e, 'leer cómo se captura en Kepler')); return; }
      // El mismo contrato leído otra vez (la página lo recarga al guardarlo o al subir su PDF): lo elegido y no
      // confirmado se queda. Otro contrato: se empieza de cero.
      const conservar = this.datos()?.contrato_id === r.contrato_id ? this.conCambios() : [];
      this.fallo.update((f) => Object.fromEntries(Object.entries(f).filter(([k]) => conservar.includes(k))));
      this.hecho.set(null);
      if (!conservar.length) this.tocados.set({});
      this.tomar(r, conservar);
    });
    // Al abrir otro contrato, o al volver a leer el mismo después de una escritura, se lee otra vez su historia.
    effect(() => {
      const id = this.contrato().id;
      untracked(() => this.pedir.next(id));
    });
    effect(() => this.sucioCambio.emit(this.sucio()));
  }

  recargar(): void { this.pedir.next(this.contrato().id); }

  /** Los conceptos con algo elegido distinto de lo que dice la base, o con la corrección abierta. */
  private conCambios(): string[] {
    const e = this.elegidas();
    const i = this.iniciales();
    const ids = Object.keys(e).filter((k) => !mismaPlantilla(e[k], i[k]));
    const c = this.corrigiendo();
    return c && !ids.includes(c) ? [...ids, c] : ids;
  }

  /**
   * Toma lo que dice la base. `conservar` = los conceptos que se quedan como la persona los dejó (los que fallaron al
   * confirmar, o los cambiados al volver a leer el mismo contrato), con su corrección abierta.
   */
  private tomar(r: PlantillaKeplerDelContratoResponse, conservar: readonly string[] = []): void {
    const iniciales: Record<string, PlantillaKeplerBody | null> = {};
    for (const x of r.renglones) iniciales[x.renglon_id] = plantillaInicial(x);
    const antes = this.elegidas();
    const elegidas = { ...iniciales };
    for (const k of conservar) if (k in elegidas) elegidas[k] = antes[k] ?? null;
    this.datos.set(r);
    this.leidoEl.set(new Date());
    this.iniciales.set(iniciales);
    this.elegidas.set(elegidas);
    if (!conservar.includes(this.corrigiendo() ?? '')) this.corrigiendo.set(null);
    this.tipoSugerido.emit(r.tipo_sugerido);
  }

  // ── Lo que se muestra ──────────────────────────────────────────────────────────────────────────────────────────────
  estado(r: PlantillaKeplerDeRenglon): EstadoPlantilla { return estadoDePlantilla(r, this.elegidas()[r.renglon_id] ?? null); }
  formaDe(r: PlantillaKeplerDeRenglon): FormaUsada | null { return formaDeLaHistoria(r, this.elegidas()[r.renglon_id] ?? null); }
  otrasDe(r: PlantillaKeplerDeRenglon): FormaUsada[] { return otrasFormas(r, this.elegidas()[r.renglon_id] ?? null); }
  masUsada(r: PlantillaKeplerDeRenglon, usada: FormaUsada | null): boolean { return esLaMasUsada(r, usada); }
  textoEstado(e: EstadoPlantilla): string { return TEXTO_ESTADO_PLANTILLA[e]; }
  textoModo(m: ModoKeplerCargo): string { return TEXTO_MODO_KEPLER[m]; }
  veces(n: number, h: PlantillaKeplerPropuesta): string { return textoVeces(n, h.legibles, h.cargos); }
  problemas(e: PlantillaKeplerBody): string[] { return problemasDePlantilla(e); }
  cambiado(r: PlantillaKeplerDeRenglon): boolean {
    return this.corrigiendo() === r.renglon_id || !mismaPlantilla(this.elegidas()[r.renglon_id], this.iniciales()[r.renglon_id]);
  }

  /** El nombre de Kepler: el que trajo la historia o, si se eligió del catálogo, el del catálogo. `null` = no se sabe. */
  nombre(tipo: keyof NombresKepler, sucursal: string, clave: string | null | undefined): string | null {
    const n = nombreKepler(this.datos()?.nombres, tipo, sucursal, clave);
    if (n || !clave) return n;
    return this.catalogos()[sucursal]?.[tipo].find((x) => x.codigo === clave)?.nombre || null;
  }
  /** La cuenta contable del concepto: la de la forma de la historia o la del catálogo. */
  cuenta(r: PlantillaKeplerDeRenglon, e: PlantillaKeplerBody): string {
    const f = formaDeLaHistoria(r, e);
    if (f) return f.forma.cuenta;
    return this.catalogos()[e.sucursal]?.conceptos.find((c) => c.codigo === e.concepto)?.cuenta ?? '';
  }
  /** Un campo por su nombre; sin nombre, la clave. `conNombre` = se sabe qué es sin rótulo. */
  private valor(x: PlantillaKeplerBody, c: CampoKepler): { texto: string; conNombre: boolean } | null {
    if (c === 'sucursal') return { texto: warehouseName(x.sucursal) || x.sucursal, conNombre: true };
    if (c === 'modo') return { texto: TEXTO_MODO_KEPLER[x.modo], conNombre: true };
    if (c === 'documento') return x.documento ? { texto: `X-A-10 ${x.documento}`, conNombre: true } : null;
    const clave = x[c];
    if (!clave) return null;
    const n = this.nombre(CATALOGO_DE[c], x.sucursal, clave);
    return { texto: n ?? clave, conNombre: !!n };
  }
  /** En una línea: por su nombre; sin él, la clave dice qué es («Proyecto 1-20-26-02»), nunca una clave suelta. */
  private enLinea(x: PlantillaKeplerBody, c: CampoKepler): string {
    const v = this.valor(x, c);
    if (!v) return '';
    return v.conNombre ? v.texto : `${ROTULO_CAMPO[c]} ${v.texto}`;
  }
  /** Lo confirmado y sin cambios, en una línea (a 390 px no hacen falta seis pares rótulo/valor para leerlo). */
  linea(e: PlantillaKeplerBody): string {
    const partes = [this.enLinea(e, 'acreedor'), this.enLinea(e, 'sucursal'), TEXTO_MODO_KEPLER[e.modo]];
    if (e.modo === 'abono') partes.push(`al gasto X-A-10 ${e.documento}`);
    else partes.push(this.enLinea(e, 'concepto'), this.enLinea(e, 'proyecto'), this.enLinea(e, 'departamento'));
    return partes.filter(Boolean).join(' · ');
  }
  describir(f: FormaUsada): string {
    const x = cuerpoDePlantilla(f.forma);
    const suc = `en ${this.enLinea(x, 'sucursal')}`;
    if (x.modo === 'abono') return `${this.enLinea(x, 'acreedor')} · pago al gasto X-A-10 ${x.documento} · ${suc}`;
    const partes = [this.enLinea(x, 'acreedor'), this.enLinea(x, 'concepto'), this.enLinea(x, 'proyecto'), this.enLinea(x, 'departamento')].filter(Boolean);
    return `${partes.join(' · ')}${x.modo === 'iva' ? ' (el IVA, otro pago al mismo gasto)' : ''} · ${suc}`;
  }
  /**
   * Las formas de la lista: lo que comparten, una vez arriba; de cada una, sólo lo que la distingue, con su rótulo y
   * primero. Con la elegida a la vista (no mientras se corrige), se compara también contra ella. Sin nada que sacar,
   * cada forma completa. El botón «Usar esta forma» siempre lleva la forma completa (el lector de pantalla la dice toda).
   */
  listaDeFormas(otras: FormaUsada[], elegida: PlantillaKeplerBody | null): ListaDeFormas {
    const cuerpos = otras.map((f) => cuerpoDePlantilla(f.forma));
    const p = partirFormas(cuerpos, elegida);
    const items = otras.map((f, i) => {
      const partes = p ? p.distinguen.flatMap((c) => {
        const v = this.valor(cuerpos[i], c);
        return v ? [{ campo: c, rotulo: ROTULO_CAMPO[c], valor: v.texto }] : [];
      }) : [];
      return { f, completa: this.describir(f), partes: partes.length ? partes : null };
    });
    if (!p) return { comun: null, items };
    const x = elegida ?? cuerpos[0];
    const comun = p.comunes.flatMap((c) => {
      if (c === 'sucursal' || (c === 'modo' && x.modo === 'gasto')) return [];
      if (c === 'documento') return x.documento ? [`pago al gasto X-A-10 ${x.documento}`] : [];
      return [this.enLinea(x, c)].filter(Boolean);
    });
    if (p.comunes.includes('sucursal')) comun.push(`en ${this.enLinea(x, 'sucursal')}`);
    return { comun: `${elegida ? 'Igual que la de arriba' : `Las ${otras.length} comparten`}: ${comun.join(' · ')}`, items };
  }
  opciones(sucursal: string, tipo: Lista): Opcion[] {
    const cat = this.catalogos()[sucursal];
    if (!cat) return [];
    if (tipo === 'conceptos') return cat.conceptos.filter((c) => c.cuenta).map((c) => ({ label: `${c.nombre} · ${c.codigo} · cuenta ${c.cuenta}`, value: c.codigo }));
    return cat[tipo].map((c) => ({ label: `${c.nombre} · ${c.codigo}`, value: c.codigo }));
  }
  fecha(ymd: string | null): string {
    if (!ymd) return '—';
    return ymd.slice(0, 4) === this.hoy().slice(0, 4) ? fechaCortaMx(ymd) : `${fechaCortaMx(ymd)}-${ymd.slice(2, 4)}`;
  }
  cuando(iso: string): string {
    return new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  // ── Lo que se hace ─────────────────────────────────────────────────────────────────────────────────────────────────
  corregir(r: PlantillaKeplerDeRenglon): void {
    // A mano arranca con lo que el sistema ya sabe: el acreedor y la sucursal de otro concepto del contrato, o los del
    // contrato. Lo que no sabe se deja vacío: no se adivina.
    const otra = Object.values(this.elegidas()).find((x) => !!x);
    const e = this.elegidas()[r.renglon_id] ?? {
      acreedor: otra?.acreedor ?? this.contrato().kepler_acreedor ?? '', sucursal: otra?.sucursal ?? this.contrato().sucursal ?? '',
      modo: 'gasto' as const, concepto: null, proyecto: null, departamento: null, documento: null,
    };
    this.elegidas.update((x) => ({ ...x, [r.renglon_id]: e }));
    this.corrigiendo.set(r.renglon_id);
    this.hecho.set(null);
    if (e.sucursal) this.catalogo(e.sucursal);
    this.enfocar(`#pk-suc-${r.renglon_id}`);
  }
  descartar(r: PlantillaKeplerDeRenglon): void {
    this.elegidas.update((x) => ({ ...x, [r.renglon_id]: this.iniciales()[r.renglon_id] ?? null }));
    if (this.corrigiendo() === r.renglon_id) this.corrigiendo.set(null);
    this.tocados.update(({ [r.renglon_id]: _, ...resto }) => resto);
    this.sinFallo(r.renglon_id);
    this.enfocar(`#pk-r-${r.renglon_id}`);
  }
  usar(renglonId: string, f: FormaUsada): void {
    this.elegidas.update((x) => ({ ...x, [renglonId]: cuerpoDePlantilla(f.forma) }));
    if (this.corrigiendo() === renglonId) this.corrigiendo.set(null);
    this.hecho.set(null);
    this.sinFallo(renglonId);
    // El renglón de la lista desaparece al usarlo: el foco va a lo que sigue, confirmar (o el concepto si no hay).
    this.enfocar('#pk-confirmar', `#pk-r-${renglonId}`);
  }
  poner(renglonId: string, campo: keyof PlantillaKeplerBody, valor: string | null): void {
    // Las claves de acreedor de Kepler van en mayúsculas (6,898 de 6,898, medido el 2026-12-09).
    const v = typeof valor === 'string' ? (campo === 'acreedor' ? valor.trim().toUpperCase() : valor.trim()) : valor;
    this.elegidas.update((x) => {
      const e = x[renglonId];
      if (!e) return x;
      const n = { ...e, [campo]: v } as PlantillaKeplerBody;
      // Las claves son del catálogo de CADA sucursal: al cambiarla, lo elegido de la otra ya no vale.
      if (campo === 'sucursal' && v !== e.sucursal) { n.acreedor = ''; n.concepto = null; n.proyecto = null; n.departamento = null; }
      return { ...x, [renglonId]: n };
    });
    this.tocados.update((t) => ({ ...t, [renglonId]: true }));
    this.hecho.set(null);
    if (campo === 'sucursal' && v) this.catalogo(v);
  }

  /**
   * Confirma, uno tras otro, los conceptos listos. Un fallo no detiene a los demás y se dice en su concepto; lo que
   * falló se queda como estaba para reintentar (`tomar(…, conservar)`). El botón se apaga en el primer clic.
   * ⚠️ Cada PUT devuelve la plantilla entera del contrato (≈ 1.1 s medido): con N conceptos son N lecturas en serie.
   */
  confirmar(): void {
    const lista = this.listas();
    if (!lista.length || this.enviando()) return;
    this.enviando.set(true);
    this.hecho.set(null);
    this.fallo.set({});
    const id = this.contrato().id;
    const fallos: Record<string, string> = {};
    let ultima: PlantillaKeplerDelContratoResponse | null = null;
    from(lista).pipe(
      concatMap(({ r, e }) => this.api.guardarPlantillaKepler(id, { renglon_id: r.renglon_id, ...cuerpoDePlantilla(e) }).pipe(
        map((res) => { ultima = res; return true; }),
        catchError((err) => { fallos[r.renglon_id] = motivoDeFalla(err, 'confirmar la plantilla'); return of(false); }),
      )),
      toArray(),
    ).subscribe((res) => {
      this.enviando.set(false);
      const bien = res.filter(Boolean).length;
      const mal = res.length - bien;
      // Lo que falló se queda como estaba; lo demás que la persona cambió y no estaba en la lista, también.
      if (ultima) this.tomar(ultima, [...new Set([...Object.keys(fallos), ...this.conCambios().filter((k) => !lista.some((x) => x.r.renglon_id === k))])]);
      this.fallo.set(fallos);
      this.hecho.set(!bien ? null
        : `${bien === 1 ? 'Quedó confirmada 1 plantilla' : `Quedaron confirmadas ${bien} plantillas`}${mal ? ` · ${mal} no (dice por qué en su concepto)` : ''}.`);
      const primerFallo = Object.keys(fallos)[0];
      this.enfocar(bien ? '#pk-hecho' : `#pk-fallo-${primerFallo}`);
    });
  }

  catalogo(sucursal: string): void {
    if (!/^\d{2}$/.test(sucursal) || this.catalogos()[sucursal]) return;
    this.catalogoFallo.update(({ [sucursal]: _, ...resto }) => resto);
    this.api.catalogoKepler(sucursal).subscribe({
      next: (c) => this.catalogos.update((x) => ({ ...x, [sucursal]: c })),
      error: () => this.catalogoFallo.update((x) => ({ ...x, [sucursal]: true })),
    });
  }

  private sinFallo(renglonId: string): void {
    this.fallo.update(({ [renglonId]: _, ...resto }) => resto);
  }

  /** Lleva el foco al primero que exista, después de pintar: lo que se apretó desapareció y el foco no cae al cuerpo. */
  private enfocar(...selectores: string[]): void {
    afterNextRender(() => {
      for (const s of selectores) {
        const el = this.host.nativeElement.querySelector<HTMLElement>(s);
        if (el) { el.focus(); return; }
      }
    }, { injector: this.injector });
  }
}
