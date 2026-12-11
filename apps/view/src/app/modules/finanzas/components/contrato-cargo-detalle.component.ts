import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { type Observable, of, switchMap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TextareaModule } from 'primeng/textarea';
import { TagModule } from 'primeng/tag';
import {
  NOMBRE_TIPO_CONTRATO_CARGO, importeDelPeriodo, periodoDe, provisionesPorProgramar, proximoCargo, sePuedeEditar, sePuedeSubirDocumento,
  type ContratoCargo, type ContratoCargoEscrito, type PaymentOriginAccount,
} from '@megadulces/contracts';
import { fechaCortaMx } from '@megadulces/contracts/finance/cfdi-factura';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { money } from '../../../shared/util/money.util';
import { ContratosCargoService } from '../contratos-cargo.service';
import { ContratoCargoKeplerComponent, type TipoSugeridoKepler } from './contrato-cargo-kepler.component';
import {
  CONCEPTOS_ELEGIBLES, NOMBRE_CONCEPTO, NOMBRE_ESTADO, NOMBRE_REGLA, REGLAS_ELEGIBLES, SUCURSALES_ELEGIBLES, TIPOS_ELEGIBLES, aFecha,
  borradorDe, cuerpoDeAlta, cuerpoDeEdicion, deFecha, estaSucio, leerTablaPegada, problemasDelBorrador, renglonNuevo,
  textoSinDocumento,
  type BorradorContrato, type RenglonBorrador,
} from '../contratos-cargo-vista';

/** Lo que la página hace después de una escritura: volver a leer y decirlo. */
export interface ContratoEscrito {
  /** El contrato como quedó (para dejarlo abierto), o `null` si la escritura no lo cambió. */
  contrato: ContratoCargo | null;
  resumen: string;
  detalle: string;
  tono: 'success' | 'warn' | 'error';
}

/** Un PDF de más de esto no cabe en el cuerpo de 16 MB de la API una vez en base64 (×4/3). */
const PDF_MAXIMO = 10 * 1024 * 1024;
const largo = (s: string) => [...s.trim()].length;
/** Dos fechas son la misma si marcan el mismo instante (o las dos faltan). */
const mismaFecha = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/**
 * `[PGP.214]` **El detalle de un contrato de cargos del banco**, dentro del cajón de la página: lo que le falta, lo que vio
 * el banco, el contrato y sus conceptos (editables mientras es propuesta y la persona tiene la clave), el PDF, y lo que se
 * puede hacer según su estado — confirmar o rechazar una propuesta, terminar uno vigente. Sin `contrato`, es el alta.
 *
 * ⛔ Una sola acción primaria: Confirmar (o Dar de alta). Rechazar y Terminar van aparte, en rojo y con motivo.
 */
@Component({
  selector: 'app-contrato-cargo-detalle',
  standalone: true,
  imports: [RouterLink, FormsModule, ButtonModule, InputTextModule, InputNumberModule, SelectModule, DatePickerModule, TextareaModule, TagModule, SucursalPipe, ContratoCargoKeplerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = contrato();
    @let b = borrador();
    @if (c && c.estado === 'propuesto') {
      <section class="cd-sec" aria-label="Lo que le falta">
        @if (faltan().length) {
          <h3 class="cd-h">Le falta para confirmarse</h3>
          <ul class="cd-faltan">@for (f of faltan(); track f) { <li>{{ f }}</li> }</ul>
        } @else {
          <p class="cd-listo"><i class="pi pi-check-circle" aria-hidden="true"></i> Tiene todo para confirmarse.</p>
        }
      </section>
    }

    @if (c && c.estado !== 'propuesto') {
      <section class="cd-sec" aria-label="Estado">
        <dl class="cd-dl">
          <div><dt>Estado</dt><dd><p-tag [value]="nombreEstado(c)" [severity]="severidadEstado(c)" /></dd></div>
          @if (c.confirmado) { <div><dt>Confirmó</dt><dd>{{ c.confirmado.por }} · {{ cuando(c.confirmado.el) }}</dd></div> }
          @if (c.terminado) { <div><dt>Terminó</dt><dd>{{ c.terminado.por }} · {{ cuando(c.terminado.el) }}</dd></div><div class="cd-ancho"><dt>Motivo</dt><dd>{{ c.terminado.motivo || '—' }}</dd></div> }
          @if (c.rechazado) { <div><dt>Rechazó</dt><dd>{{ c.rechazado.por }} · {{ cuando(c.rechazado.el) }}</dd></div><div class="cd-ancho"><dt>Motivo</dt><dd>{{ c.rechazado.motivo || '—' }}</dd></div> }
        </dl>
        @if (c.estado === 'confirmado') {
          @if (proximo(); as p) {
            <p class="cd-proximo">Próximo cargo el {{ fecha(p) }}, {{ textoImporte() }}.
              <a routerLink="/finanzas/calendario-pagos" [queryParams]="{ vista: 'dia', fecha: p }">Verlo en el Calendario</a></p>
          } @else {
            <p class="cd-meta">Sin próximo cargo: el contrato termina antes.</p>
          }
        }
      </section>
    }

    @if (c && c.evidencia.length) {
      <section class="cd-sec" aria-label="Lo que vio el banco">
        <h3 class="cd-h">Lo que vio el banco</h3>
        @for (e of c.evidencia; track e.series_key) {
          <div class="cd-evid">
            <p class="cd-evid-t">
              <strong>{{ e.cargos }} cargos en {{ e.meses }} {{ e.meses === 1 ? 'mes' : 'meses' }}</strong>,
              @if (e.importe_fijo !== null) { siempre {{ dinero(e.importe_fijo) }} } @else { de {{ dinero(e.minimo) }} a {{ dinero(e.maximo) }} (el último, {{ dinero(e.ultimo_importe) }}) }
              · del {{ fecha(e.primero) }} al {{ fecha(e.ultimo) }}
            </p>
            <p class="cd-meta">{{ e.porque }}</p>
            <p class="cd-fechas" [attr.aria-label]="'Fechas de cobro: ' + e.fechas.length">@for (f of e.fechas; track f) { <span>{{ fecha(f) }}</span> }</p>
          </div>
        }
      </section>
    }

    <section class="cd-sec" aria-label="El contrato">
      <h3 class="cd-h">El contrato</h3>
      @if (editable()) {
        <div class="cd-grid">
          <label class="cd-campo"><span>Qué es</span>
            <p-select [options]="tipos" optionLabel="label" optionValue="value" [ngModel]="b.tipo === 'por_clasificar' ? null : b.tipo"
                      (ngModelChange)="poner('tipo', $event)" placeholder="Elige: arrendamiento, crédito…" appendTo="body" [fluid]="true" ariaLabel="Qué es" inputId="cd-tipo" />
          </label>
          @if (c && b.tipo === 'por_clasificar' && tipoKepler(); as s) {
            <div class="cd-campo"><span>Según Kepler</span>
              <p class="cd-valor">{{ conMayuscula(s.porque) }}.</p>
              <button pButton type="button" class="p-button-sm p-button-text p-button-secondary cd-usar" (click)="usarTipoKepler(s.tipo)">Usar «{{ nombreTipo(s.tipo) }}»</button>
            </div>
          }
          <label class="cd-campo"><span>Acreedor (quién cobra)</span>
            <input pInputText [ngModel]="b.acreedor" (ngModelChange)="poner('acreedor', $event)" maxlength="200" autocomplete="off" />
          </label>
          <label class="cd-campo"><span>Número de contrato <em>(opcional)</em></span>
            <input pInputText [ngModel]="b.referencia" (ngModelChange)="poner('referencia', $event)" maxlength="120" autocomplete="off" spellcheck="false" />
          </label>
          @if (!c) {
            <label class="cd-campo"><span>Cuenta de la que cobra el banco</span>
              <p-select [options]="opcionesCuenta()" optionLabel="label" optionValue="value" [ngModel]="b.cuenta_id"
                        (ngModelChange)="poner('cuenta_id', $event)" placeholder="Elige la cuenta" appendTo="body" [fluid]="true" ariaLabel="Cuenta de cargo" />
            </label>
          } @else {
            <div class="cd-campo"><span>Cuenta de cargo</span><p class="cd-valor">{{ c.cuenta.banco }} {{ c.cuenta.etiqueta }}</p></div>
          }
          <div class="cd-campo cd-dias"><span id="cd-dias-l">Días en que cobra (del mes)</span>
            <div class="cd-dias-in" role="group" aria-labelledby="cd-dias-l">
              <p-inputnumber [inputStyle]="alDedo" [ngModel]="b.dia_desde" (ngModelChange)="poner('dia_desde', $event)" [min]="1" [max]="31" [useGrouping]="false" [fluid]="true" ariaLabel="Desde el día" placeholder="del" />
              <span aria-hidden="true">al</span>
              <p-inputnumber [inputStyle]="alDedo" [ngModel]="b.dia_hasta" (ngModelChange)="poner('dia_hasta', $event)" [min]="1" [max]="31" [useGrouping]="false" [fluid]="true" ariaLabel="Hasta el día" placeholder="al" />
            </div>
          </div>
          <div class="cd-campo"><span id="cd-vig-l">Vigencia</span>
            <div class="cd-dias-in" role="group" aria-labelledby="cd-vig-l">
              <p-datepicker [inputStyle]="alDedo" [ngModel]="inicioFecha()" (ngModelChange)="poner('inicio', aTexto($event))" dateFormat="dd/mm/yy" appendTo="body" [showClear]="true" [fluid]="true" placeholder="desde" ariaLabel="Vigente desde" />
              <p-datepicker [inputStyle]="alDedo" [ngModel]="finFecha()" (ngModelChange)="poner('fin', aTexto($event))" dateFormat="dd/mm/yy" appendTo="body" [showClear]="true" [fluid]="true" placeholder="abierto" ariaLabel="Vigente hasta (vacío = sin fin)" />
            </div>
          </div>
          <div class="cd-campo"><label for="cd-kacr">Deuda ya capturada en Kepler: acreedor <em>(opcional)</em></label>
            <input pInputText id="cd-kacr" aria-describedby="cd-kacr-ayuda" [ngModel]="b.kepler_acreedor" (ngModelChange)="poner('kepler_acreedor', $event)" maxlength="20" autocomplete="off" spellcheck="false" placeholder="GS012" />
            <em id="cd-kacr-ayuda">{{ b.cadencia === 'semanal' ? 'Con él, la semana cuyo gasto ya está en Kepler no se provisiona.' : 'Con él, el cargo del mes no se programa: el Calendario ya trae su documento de Kepler.' }}</em>
          </div>
          <label class="cd-campo"><span>Sucursal del gasto <em>(opcional)</em></span>
            <p-select [options]="sucursales" optionLabel="label" optionValue="value" [ngModel]="b.sucursal" (ngModelChange)="poner('sucursal', $event)"
                      [showClear]="true" placeholder="Sin sucursal" appendTo="body" [fluid]="true" ariaLabel="Sucursal del gasto" />
          </label>
          <label class="cd-campo cd-ancho"><span>Notas <em>(opcional)</em></span>
            <textarea pTextarea rows="2" maxlength="500" [ngModel]="b.notas" (ngModelChange)="poner('notas', $event)"></textarea>
          </label>
        </div>
      } @else if (c) {
        <dl class="cd-dl">
          <div><dt>Qué es</dt><dd>{{ nombreTipo(c.tipo) }}</dd></div>
          <div><dt>Acreedor</dt><dd>{{ c.acreedor }}</dd></div>
          @if (c.referencia) { <div><dt>Número de contrato</dt><dd class="cd-mono">{{ c.referencia }}</dd></div> }
          <div><dt>Cuenta de cargo</dt><dd>{{ c.cuenta.banco }} {{ c.cuenta.etiqueta }}</dd></div>
          <div><dt>Días en que cobra</dt><dd>{{ dias(c) }}</dd></div>
          <div><dt>Vigencia</dt><dd>{{ c.inicio ? fecha(c.inicio) : 'sin inicio' }} – {{ c.fin ? fecha(c.fin) : 'abierto' }}</dd></div>
          @if (c.kepler_acreedor) { <div><dt>Deuda capturada en Kepler (acreedor)</dt><dd class="cd-mono">{{ c.kepler_acreedor }}</dd></div> }
          @if (c.sucursal) { <div><dt>Sucursal del gasto</dt><dd>{{ c.sucursal | sucursal }}</dd></div> }
          @if (c.notas) { <div class="cd-ancho"><dt>Notas</dt><dd>{{ c.notas }}</dd></div> }
        </dl>
      }
    </section>

    <section class="cd-sec" aria-label="Conceptos de cobro">
      <h3 class="cd-h">Qué cobra <span class="cd-meta">· {{ textoImporte() }}</span></h3>
      @for (r of b.renglones; track $index; let i = $index) {
        <div class="cd-renglon">
          @if (editable()) {
            <div class="cd-grid">
              <label class="cd-campo"><span>Concepto {{ i + 1 }}</span>
                <p-select [options]="conceptos" optionLabel="label" optionValue="value" [ngModel]="r.concepto" (ngModelChange)="ponerRenglon(i, 'concepto', $event)" appendTo="body" [fluid]="true" [ariaLabel]="'Concepto ' + (i + 1)" />
              </label>
              <label class="cd-campo"><span>Descripción</span>
                <input pInputText [ngModel]="r.descripcion" (ngModelChange)="ponerRenglon(i, 'descripcion', $event)" maxlength="200" autocomplete="off" />
              </label>
              <label class="cd-campo"><span>Cómo se calcula</span>
                <p-select [options]="reglas" optionLabel="label" optionValue="value" [ngModel]="r.regla_importe" (ngModelChange)="ponerRenglon(i, 'regla_importe', $event)" appendTo="body" [fluid]="true" [ariaLabel]="'Cómo se calcula el concepto ' + (i + 1)" />
              </label>
              @if (r.regla_importe === 'fijo') {
                <label class="cd-campo"><span>Importe de cada cargo</span>
                  <p-inputnumber [inputStyle]="alDedo" [ngModel]="r.importe_fijo" (ngModelChange)="ponerRenglon(i, 'importe_fijo', $event)" mode="currency" currency="MXN" locale="es-MX" [min]="0" [fluid]="true" [ariaLabel]="'Importe del concepto ' + (i + 1)" />
                </label>
              }
              <label class="cd-campo"><span>{{ porPeriodo() }}</span>
                <p-inputnumber [inputStyle]="alDedo" [ngModel]="r.cargos_por_periodo" (ngModelChange)="ponerRenglon(i, 'cargos_por_periodo', $event || 1)" [min]="1" [max]="31" [useGrouping]="false" [fluid]="true" [ariaLabel]="porPeriodo() + ' del concepto ' + (i + 1)" />
              </label>
              @if (r.concepto === 'interes') {
                <label class="cd-campo"><span>Tasa: referencia <em>(si es variable)</em></span>
                  <input pInputText [ngModel]="r.tasa_referencia" (ngModelChange)="ponerRenglon(i, 'tasa_referencia', $event)" maxlength="40" placeholder="TIIE 28" autocomplete="off" />
                </label>
                @if (r.tasa_referencia.trim()) {
                  <label class="cd-campo"><span>Puntos sobre la referencia</span>
                    <p-inputnumber [inputStyle]="alDedo" [ngModel]="r.tasa_puntos" (ngModelChange)="ponerRenglon(i, 'tasa_puntos', $event)" mode="decimal" [minFractionDigits]="0" [maxFractionDigits]="4" [fluid]="true" [ariaLabel]="'Puntos del concepto ' + (i + 1)" />
                  </label>
                  <label class="cd-campo"><span>Base de días</span>
                    <p-select [options]="bases" optionLabel="label" optionValue="value" [ngModel]="r.base_dias" (ngModelChange)="ponerRenglon(i, 'base_dias', $event)" appendTo="body" [fluid]="true" [ariaLabel]="'Base de días del concepto ' + (i + 1)" />
                  </label>
                }
              }
            </div>
            @if (r.regla_importe === 'tabla') {
              <div class="cd-tabla">
                <p class="cd-meta">{{ resumenTabla(r) }}</p>
                <label class="cd-campo"><span>Pega la tabla del contrato (de Excel): fecha, importe y, si lo trae, el saldo — un renglón por pago</span>
                  <textarea pTextarea rows="4" [ngModel]="pegado()[i] ?? ''" (ngModelChange)="pegar(i, $event)" spellcheck="false" placeholder="06/12/2026	97,500.00	1,170,000.00"></textarea>
                </label>
                @for (e of erroresTabla()[i] ?? []; track e) { <p class="cd-error">{{ e }}</p> }
              </div>
            }
          } @else {
            <p class="cd-r-t"><strong>{{ nombreConcepto(r.concepto) }}</strong> · {{ r.descripcion }}</p>
            <p class="cd-meta">{{ textoRegla(r) }}@if (r.tasa_referencia) { · tasa {{ r.tasa_referencia }} + {{ r.tasa_puntos ?? 0 }} puntos, base {{ r.base_dias }} }</p>
            @if (r.regla_importe === 'tabla') { <p class="cd-meta">{{ resumenTabla(r) }}</p> }
          }
        </div>
      }
      @if (editable()) {
        <button pButton type="button" class="p-button-sm p-button-text cd-agregar" (click)="agregarRenglon()">
          <span class="p-button-icon pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Agregar concepto</span>
        </button>
      }
    </section>

    @if (c) {
      <section class="cd-sec" aria-label="PDF del contrato">
        <h3 class="cd-h">PDF del contrato</h3>
        @if (c.documento) {
          <p class="cd-pdf"><i class="pi pi-file-pdf" aria-hidden="true"></i> {{ c.documento.nombre || 'contrato.pdf' }}
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="abriendo()" (click)="verPdf()">Ver PDF</button></p>
        } @else {
          <p class="cd-meta">{{ sinPdf() }}</p>
        }
        @if (puedeGestionar() && subePdf()) {
          <label class="cd-subir">
            <span class="p-button p-button-sm p-button-outlined" [class.p-disabled]="enviando()">
              <i class="pi pi-upload" aria-hidden="true"></i> {{ c.documento ? 'Cambiar el PDF' : 'Subir el PDF' }}
            </span>
            <input type="file" accept="application/pdf" class="sr-only" [disabled]="enviando()" (change)="subirPdf($event)" />
          </label>
        }
      </section>
      <app-contrato-cargo-kepler [contrato]="c" [puedeGestionar]="puedeGestionar()" [hoy]="hoy()"
                                 (tipoSugerido)="tipoKepler.set($event)" (sucioCambio)="plantillaSucia.set($event)" />
    }

    @if (puedeGestionar()) {
      @if (!c) {
        <footer class="cd-pie">
          <ul class="cd-faltan">@for (f of faltan(); track f) { <li>{{ f }}</li> }</ul>
          <p class="cd-meta">Nace como propuesta: después se le sube el PDF y se confirma.</p>
          <button pButton type="button" class="p-button-sm" [disabled]="enviando() || faltan().length > 0" (click)="darDeAlta()">Dar de alta</button>
        </footer>
      } @else if (c.estado === 'propuesto') {
        <footer class="cd-pie">
          <p class="cd-meta">{{ alConfirmar() }}</p>
          <div class="cd-botones">
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="enviando() || !sucio() || faltanParaGuardar().length > 0" (click)="guardar()">Guardar sin confirmar</button>
            <button pButton type="button" class="p-button-sm" [disabled]="enviando() || faltan().length > 0" (click)="confirmar()">Confirmar contrato</button>
          </div>
          @if (sucio() && faltanParaGuardar().length) { <ul class="cd-faltan">@for (f of faltanParaGuardar(); track f) { <li>{{ f }}</li> }</ul> }
        </footer>
        <div class="cd-peligro">
          @if (cerrando() === 'rechazar') {
            <label class="cd-campo"><span>Por qué no es un contrato (queda escrito; no se vuelve a proponer)</span>
              <textarea pTextarea rows="2" maxlength="300" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
            </label>
            <div class="cd-botones">
              <button pButton type="button" class="p-button-sm p-button-text" (click)="cerrando.set(null)">Cancelar</button>
              <button pButton type="button" class="p-button-sm p-button-danger" [disabled]="enviando() || largo(motivo()) < 3" (click)="rechazar()">Rechazar propuesta</button>
            </div>
          } @else {
            <button pButton type="button" class="p-button-sm p-button-text p-button-danger" (click)="empezar('rechazar')">No es un contrato: rechazar</button>
          }
        </div>
      } @else if (c.estado === 'confirmado') {
        <div class="cd-peligro">
          @if (cerrando() === 'terminar') {
            <label class="cd-campo"><span>Por qué termina (se pagó, venció, se canceló)</span>
              <textarea pTextarea rows="2" maxlength="300" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
            </label>
            <label class="cd-campo"><span>Último día del contrato</span>
              <p-datepicker [inputStyle]="alDedo" [ngModel]="finTerminarFecha()" (ngModelChange)="finTerminar.set(aTexto($event))" dateFormat="dd/mm/yy" appendTo="body" [fluid]="true" ariaLabel="Último día del contrato" />
            </label>
            <p class="cd-meta">Lo programado después de ese día sale del Calendario. Lo de antes se queda: el banco cobra hasta 9 días tarde.</p>
            <div class="cd-botones">
              <button pButton type="button" class="p-button-sm p-button-text" (click)="cerrando.set(null)">Cancelar</button>
              <button pButton type="button" class="p-button-sm p-button-danger" [disabled]="enviando() || largo(motivo()) < 3 || !finTerminar()" (click)="terminar()">Terminar contrato</button>
            </div>
          } @else {
            <button pButton type="button" class="p-button-sm p-button-text p-button-danger" (click)="empezar('terminar')">Terminar contrato</button>
          }
        </div>
      }
    } @else if (c && c.estado === 'propuesto') {
      <p class="cd-meta cd-sec">Confirmar, corregir o rechazar es de Tesorería y Finanzas.</p>
    }
  `,
  styles: [`
    :host { display: block; }
    .cd-sec { padding: var(--sp-3) 0; border-bottom: 1px solid var(--c-divider); }
    .cd-h { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--c-text-1); }
    .cd-meta { margin: 0; font-size: var(--fs-xs); color: var(--c-text-2); font-weight: var(--fw-regular); }
    .cd-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .cd-faltan { margin: 0; padding-left: var(--sp-4); font-size: var(--fs-sm); color: var(--warn-soft-fg); display: flex; flex-direction: column; gap: var(--sp-1); }
    .cd-listo { margin: 0; font-size: var(--fs-sm); color: var(--ok-soft-fg); display: flex; gap: var(--sp-2); align-items: center; }
    .cd-dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: var(--sp-2) var(--sp-4); margin: 0; font-size: var(--fs-sm); }
    .cd-dl dt { font-size: var(--fs-xs); color: var(--c-text-3); }
    .cd-dl dd { margin: 0; color: var(--c-text-1); overflow-wrap: anywhere; }
    .cd-ancho { grid-column: 1 / -1; }
    .cd-proximo { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--c-text-1); }
    .cd-evid { padding: var(--sp-1) 0 var(--sp-2); }
    .cd-evid-t { margin: 0; font-size: var(--fs-sm); color: var(--c-text-1); font-variant-numeric: tabular-nums; }
    .cd-fechas { margin: var(--sp-1) 0 0; display: flex; flex-wrap: wrap; gap: var(--sp-1); }
    .cd-fechas span { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--c-text-2); border: 1px solid var(--c-divider); border-radius: var(--r-sm); padding: 0 var(--sp-1); }
    .cd-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); gap: var(--sp-2) var(--sp-3); }
    .cd-campo { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--c-text-2); min-width: 0; }
    .cd-campo em { font-style: normal; color: var(--c-text-3); }
    .cd-campo input, .cd-campo textarea { width: 100%; font-size: var(--fs-sm); }
    .cd-valor { margin: 0; font-size: var(--fs-sm); color: var(--c-text-1); }
    .cd-usar { align-self: flex-start; }
    .cd-dias-in { display: flex; align-items: center; gap: var(--sp-2); }
    .cd-dias-in > * { flex: 1 1 0; min-width: 0; }
    .cd-dias-in > span { flex: 0 0 auto; font-size: var(--fs-xs); }
    .cd-renglon { padding: var(--sp-2) 0; border-top: 1px dashed var(--c-divider); }
    .cd-renglon:first-of-type { border-top: 0; }
    .cd-r-t { margin: 0; font-size: var(--fs-sm); color: var(--c-text-1); }
    .cd-tabla { margin-top: var(--sp-2); display: flex; flex-direction: column; gap: var(--sp-1); }
    .cd-error { margin: 0; font-size: var(--fs-xs); color: var(--bad-soft-fg); }
    .cd-agregar { margin-top: var(--sp-1); }
    .cd-pdf { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--c-text-1); overflow-wrap: anywhere; }
    .cd-subir { display: inline-block; margin-top: var(--sp-2); cursor: pointer; }
    .cd-subir:focus-within .p-button { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .cd-pie { padding: var(--sp-3) 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .cd-botones { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--sp-2); }
    .cd-peligro { margin-top: var(--sp-4); padding-top: var(--sp-3); border-top: 1px solid var(--c-divider); display: flex; flex-direction: column; gap: var(--sp-2); align-items: flex-start; }
    .cd-peligro .cd-campo, .cd-peligro .cd-botones { align-self: stretch; }
    @media (pointer: coarse) {
      .cd-botones button, .cd-peligro > button, .cd-agregar, .cd-pdf button, .cd-subir .p-button, .cd-usar { min-height: 44px; }
      /* Los campos al dedo: medidos en 38 px en Fold y celular (2026-11-29). El input de p-inputnumber y p-datepicker
         vive dentro de PrimeNG y recibe la altura por [inputStyle]="alDedo", sin ::ng-deep; p-select es su propio host. */
      .cd-campo input[pInputText],
      .cd-campo .p-select { min-height: var(--tap-min, 44px); }
    }
  `],
})
export class ContratoCargoDetalleComponent {
  private readonly api = inject(ContratosCargoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** El contrato abierto; `null` = dar de alta uno nuevo. */
  readonly contrato = input<ContratoCargo | null>(null);
  /** El borrador inicial del alta (prellenado con un cargo del banco), si lo hay. */
  readonly prellenado = input<BorradorContrato | null>(null);
  readonly puedeGestionar = input(false);
  readonly cuentas = input<PaymentOriginAccount[]>([]);
  readonly hoy = input.required<string>();

  readonly escrito = output<ContratoEscrito>();
  readonly sucioCambio = output<boolean>();

  readonly largo = largo;
  readonly tipos = TIPOS_ELEGIBLES;
  readonly conceptos = CONCEPTOS_ELEGIBLES;
  readonly reglas = REGLAS_ELEGIBLES;
  readonly sucursales = SUCURSALES_ELEGIBLES;
  readonly bases = [{ label: '360 días', value: 360 }, { label: '365 días', value: 365 }];

  /** Lo que dice la base (o el prellenado): contra esto se mide «sucio». */
  readonly original = signal<BorradorContrato>(borradorDe0());
  readonly borrador = signal<BorradorContrato>(borradorDe0());
  /** Lo pegado en el cuadro de la tabla, por renglón (se conserva aunque traiga errores). */
  readonly pegado = signal<Record<number, string>>({});
  readonly erroresTabla = signal<Record<number, string[]>>({});
  readonly enviando = signal(false);
  readonly abriendo = signal(false);
  readonly cerrando = signal<'rechazar' | 'terminar' | null>(null);
  /** `[PGP.216.1]` Qué es el contrato según Kepler (lo dice la sección de la plantilla), y si esa sección tiene cambios sin confirmar. */
  readonly tipoKepler = signal<TipoSugeridoKepler | null>(null);
  readonly plantillaSucia = signal(false);
  readonly motivo = signal('');
  readonly finTerminar = signal<string | null>(null);
  /**
   * Las fechas de los selectores, MEMORIZADAS. ⛔ No `[ngModel]="aFecha(...)"`: un `Date` nuevo en cada ciclo es un
   * valor «distinto» para NgModel, el datepicker lo reescribe, pide otro ciclo, y Angular aborta con NG0103
   * (medido 2026-11-29: «Algo falló en esta pantalla» al abrir el detalle y en cada tecla).
   */
  readonly inicioFecha = computed(() => aFecha(this.borrador().inicio), { equal: mismaFecha });
  readonly finFecha = computed(() => aFecha(this.borrador().fin), { equal: mismaFecha });
  readonly finTerminarFecha = computed(() => aFecha(this.finTerminar()), { equal: mismaFecha });
  /** La altura al dedo del input que PrimeNG pinta por dentro: `--tap-min` vale 0 con mouse y 44 px al dedo (tokens.css). */
  readonly alDedo = { 'min-height': 'var(--tap-min)' };

  readonly editable = computed(() => this.puedeGestionar() && (this.contrato() === null || sePuedeEditar(this.contrato()!.estado)));
  readonly sucio = computed(() => estaSucio(this.original(), this.borrador())
    || Object.values(this.erroresTabla()).some((e) => e.length > 0)
    || (this.cerrando() !== null && largo(this.motivo()) > 0));
  /** `[PGP.258]` Si la falta del PDF frena la confirmación (alta a mano) o sólo está pendiente (vino de los cargos del banco). */
  readonly sinPdf = computed(() => {
    const c = this.contrato();
    return c ? textoSinDocumento(this.borrador().tipo, c.origen, c.estado) : '';
  });
  readonly subePdf = computed(() => { const c = this.contrato(); return !!c && sePuedeSubirDocumento(c.estado); });
  /** Lo que impide guardar (las reglas de la API). */
  readonly faltanParaGuardar = computed(() => [
    ...problemasDelBorrador(this.borrador(), {
      paraConfirmar: false, tieneDocumento: !!this.contrato()?.documento, origen: this.contrato()?.origen ?? 'manual', esAlta: !this.contrato(),
    }),
    ...Object.values(this.erroresTabla()).flat(),
  ]);
  /** Lo que impide confirmar (o dar de alta): lo de guardar más lo de confirmar, con el borrador como va. */
  readonly faltan = computed(() => {
    const c = this.contrato();
    if (!c) return this.faltanParaGuardar();
    return [...new Set([
      ...problemasDelBorrador(this.borrador(), { paraConfirmar: true, tieneDocumento: !!c.documento, origen: c.origen }),
      ...Object.values(this.erroresTabla()).flat(),
    ])];
  });
  readonly proximo = computed(() => { const c = this.contrato(); return c ? proximoCargo(c, this.hoy()) : null; });
  /** `[PGP.215]` El rótulo de «cuántas veces cobra»: la nómina cobra por semana, lo demás al mes. */
  readonly porPeriodo = computed(() => (this.borrador().cadencia === 'semanal' ? 'Cargos por semana' : 'Cargos al mes'));
  readonly textoImporte = computed(() => {
    const c = this.contrato();
    const b = this.borrador();
    const p = this.proximo() ?? this.hoy();
    // [PGP.215] La nómina es semanal: «al mes» cuenta sus viernes del mes (4 o 5), no un solo cargo.
    const i = importeDelPeriodo({ renglones: b.renglones, evidencia: c?.evidencia ?? [], cadencia: b.cadencia, dia_desde: b.dia_desde ?? undefined }, periodoDe(p));
    const partes = [`${i.estimado ? '≈ ' : ''}${money(i.importe)} al mes`];
    if (b.cadencia === 'semanal') partes.push('se provisiona cada semana');
    if (i.estimado) partes.push('estimado');
    if (i.sin_dato) partes.push(`${i.sin_dato} ${i.sin_dato === 1 ? 'concepto' : 'conceptos'} sin importe`);
    return partes.join(' · ');
  });
  /**
   * Lo que pasa al confirmar, según el contrato como va (confirmar guarda primero lo corregido). Contrastado con el
   * servidor el 2026-12-09: el semanal provisiona su día de pago de esta semana, si no ha pasado, y el de la siguiente,
   * autorizados por el contrato (`programarProvisionesDeNomina`, con la MISMA regla `provisionesPorProgramar`); el
   * mensual con acreedor de Kepler no programa nada (`generarCargosDelMes`).
   */
  readonly alConfirmar = computed(() => {
    const b = this.borrador();
    if (b.cadencia === 'semanal') {
      const hoy = this.hoy();
      const dias = provisionesPorProgramar(hoy, Number(b.dia_desde))
        .map((p) => p.fecha).filter((f) => (!b.inicio || f >= b.inicio) && (!b.fin || f <= b.fin));
      if (dias.length > 1) return `Al confirmarlo, la provisión del ${fechaCortaMx(dias[0])} y la del ${fechaCortaMx(dias[1])} entran al Calendario, ya autorizadas: la firma es la tuya, aquí.`;
      if (dias.length === 1) return `Al confirmarlo, la provisión del ${fechaCortaMx(dias[0])} entra al Calendario, ya autorizada: la firma es la tuya, aquí.`;
      return 'Al confirmarlo, cada semana su provisión entra al Calendario antes del día de pago, ya autorizada: la firma es la tuya, aquí.';
    }
    if (b.kepler_acreedor?.trim()) return 'Al confirmarlo no se programa ningún cargo: el Calendario ya trae su documento de Kepler.';
    return 'Al confirmarlo, su cargo de este mes y el del siguiente entran al Calendario programados, sin firma: la firma es la tuya, aquí.';
  });
  readonly opcionesCuenta = computed(() => this.cuentas().map((a) => ({ label: `${a.bank} ${a.alias || a.account_label}`, value: a.id })));

  constructor() {
    // Abrir otro contrato (o el alta) reinicia el borrador; volver a leer el MISMO no pisa lo tecleado.
    let abierto: string | null | undefined;
    effect(() => {
      const c = this.contrato();
      const pre = this.prellenado();
      const id = c?.id ?? null;
      untracked(() => {
        if (id === abierto && id !== null && this.sucio()) return;
        if (id !== abierto) { this.tipoKepler.set(null); this.plantillaSucia.set(false); }
        abierto = id;
        const b = c ? borradorDe(c) : pre ?? borradorDe0();
        this.original.set(b);
        this.borrador.set(structuredClone(b));
        this.pegado.set({});
        this.erroresTabla.set({});
        this.cerrando.set(null);
        this.motivo.set('');
        this.finTerminar.set(this.hoy());
      });
    });
    effect(() => this.sucioCambio.emit(this.sucio() || this.plantillaSucia()));
  }

  /** «Usar» lo que dice Kepler: el botón desaparece al elegirlo, así que el foco vuelve a «Qué es». */
  usarTipoKepler(t: TipoSugeridoKepler['tipo']): void {
    this.poner('tipo', t);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('#cd-tipo')?.focus(), { injector: this.injector });
  }
  conMayuscula(t: string): string { return t ? t[0].toUpperCase() + t.slice(1) : t; }

  poner<K extends keyof BorradorContrato>(k: K, v: BorradorContrato[K]): void {
    this.borrador.update((b) => ({ ...b, [k]: v }));
  }
  ponerRenglon<K extends keyof RenglonBorrador>(i: number, k: K, v: RenglonBorrador[K]): void {
    this.borrador.update((b) => ({ ...b, renglones: b.renglones.map((r, j) => (j === i ? { ...r, [k]: v } : r)) }));
  }
  agregarRenglon(): void {
    this.borrador.update((b) => ({ ...b, renglones: [...b.renglones, renglonNuevo()] }));
  }
  pegar(i: number, texto: string): void {
    this.pegado.update((p) => ({ ...p, [i]: texto }));
    const { filas, errores } = leerTablaPegada(texto);
    this.erroresTabla.update((e) => ({ ...e, [i]: texto.trim() && !filas.length && !errores.length ? ['No se encontró ninguna fila con fecha e importe.'] : errores }));
    if (filas.length && !errores.length) this.ponerRenglon(i, 'tabla', filas);
  }
  empezar(que: 'rechazar' | 'terminar'): void {
    this.cerrando.set(que);
    this.motivo.set('');
    this.finTerminar.set(this.hoy());
  }

  darDeAlta(): void {
    if (this.enviando() || this.faltan().length) return;
    this.enviando.set(true);                                  // síncrono: el doble clic no da de alta dos veces
    this.api.crear(cuerpoDeAlta(this.borrador())).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.terminado({ contrato: r.contrato, resumen: 'Contrato dado de alta', detalle: 'Quedó como propuesta: súbele el PDF si lo lleva y confírmalo.', tono: 'success' }, true),
      error: (e: HttpErrorResponse) => this.fallo('No se dio de alta', e),
    });
  }

  guardar(): void {
    const c = this.contrato();
    if (!c || this.enviando() || !this.sucio() || this.faltanParaGuardar().length) return;
    this.enviando.set(true);
    this.api.editar(c.id, cuerpoDeEdicion(this.original(), this.borrador())).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.terminado({ contrato: r.contrato, resumen: 'Propuesta corregida', detalle: 'Sigue sin confirmar.', tono: 'success' }, true),
      error: (e: HttpErrorResponse) => this.fallo('No se guardó la corrección', e),
    });
  }

  /** Lo corregido se guarda primero (PATCH) y después se confirma. Si lo segundo falla, lo primero ya quedó: se dice. */
  confirmar(): void {
    const c = this.contrato();
    if (!c || this.enviando() || this.faltan().length) return;
    this.enviando.set(true);
    let guardado = false;
    const corregir: Observable<ContratoCargoEscrito | null> = this.sucio() ? this.api.editar(c.id, cuerpoDeEdicion(this.original(), this.borrador())) : of(null);
    corregir.pipe(
      switchMap((r) => {
        // Lo corregido ya quedó guardado: es la base, aunque confirmar falle después.
        if (r) { guardado = true; this.nuevaBase(r.contrato); }
        return this.api.confirmar(c.id, {});
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (r) => this.terminado(this.resumenConfirmar(r), true),
      error: (e: HttpErrorResponse) => {
        if (guardado) {
          this.terminado({ contrato: null, resumen: 'Se guardó lo corregido, pero NO se confirmó', detalle: this.mensaje(e, 'Inténtalo otra vez.'), tono: 'error' }, true);
        } else this.fallo('No se confirmó', e);
      },
    });
  }

  rechazar(): void {
    const c = this.contrato();
    if (!c || this.enviando() || largo(this.motivo()) < 3) return;
    this.enviando.set(true);
    this.api.rechazar(c.id, { motivo: this.motivo().trim() }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.terminado({ contrato: r.contrato, resumen: 'Propuesta rechazada', detalle: 'No se vuelve a proponer. Sus cargos siguen «sin contrato».', tono: 'success' }, true),
      error: (e: HttpErrorResponse) => this.fallo('No se rechazó', e),
    });
  }

  terminar(): void {
    const c = this.contrato();
    const fin = this.finTerminar();
    if (!c || this.enviando() || largo(this.motivo()) < 3 || !fin) return;
    this.enviando.set(true);
    this.api.terminar(c.id, { motivo: this.motivo().trim(), fin }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        const ret = r.cargos_retirados;
        const partes = [`Salieron del Calendario ${ret?.retirados.length ?? 0} cargos programados después del ${this.fecha(fin)}.`];
        if (ret?.se_quedan.length) partes.push(`${ret.se_quedan.length} se quedan porque su día ya está autorizado: ${ret.se_quedan[0].motivo}`);
        this.terminado({ contrato: r.contrato, resumen: 'Contrato terminado', detalle: partes.join(' '), tono: ret?.se_quedan.length ? 'warn' : 'success' }, true);
      },
      error: (e: HttpErrorResponse) => this.fallo('No se terminó', e),
    });
  }

  subirPdf(ev: Event): void {
    const el = ev.target as HTMLInputElement;
    const archivo = el.files?.[0];
    el.value = '';                                            // el mismo archivo otra vez vuelve a disparar el cambio
    const c = this.contrato();
    if (!archivo || !c || this.enviando()) return;
    if (archivo.type !== 'application/pdf' && !/\.pdf$/i.test(archivo.name)) {
      this.escrito.emit({ contrato: null, resumen: 'Sólo PDF', detalle: `«${archivo.name}» no es un PDF.`, tono: 'error' });
      return;
    }
    if (archivo.size > PDF_MAXIMO) {
      this.escrito.emit({ contrato: null, resumen: 'El PDF pesa demasiado', detalle: `Pesa ${(archivo.size / 1048576).toFixed(1)} MB; el máximo es 10 MB.`, tono: 'error' });
      return;
    }
    this.enviando.set(true);
    const lector = new FileReader();
    lector.onerror = () => this.fallo('No se pudo leer el archivo', null);
    lector.onload = () => {
      this.api.subirDocumento(c.id, { pdf: String(lector.result), nombre: archivo.name }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => this.terminado({ contrato: r.contrato, resumen: 'PDF guardado', detalle: archivo.name, tono: 'success' }, false),
        error: (e: HttpErrorResponse) => this.fallo('No se guardó el PDF', e),
      });
    };
    lector.readAsDataURL(archivo);
  }

  verPdf(): void {
    const c = this.contrato();
    if (!c || this.abriendo()) return;
    this.abriendo.set(true);
    this.api.documento(c.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.abriendo.set(false);
        // ⛔ [PGP.59] Sólo una URL http(s): una llave del bucket sin firmar abría «Cannot GET» en otra pestaña.
        if (/^https?:\/\//i.test(d.url)) window.open(d.url, '_blank', 'noopener');
        else this.escrito.emit({ contrato: null, resumen: 'No se pudo abrir el PDF', detalle: 'Está guardado, pero el servidor no pudo preparar su enlace. Avisa a Sistemas.', tono: 'error' });
      },
      error: (e: HttpErrorResponse) => { this.abriendo.set(false); this.escrito.emit({ contrato: null, resumen: 'No se pudo abrir el PDF', detalle: this.mensaje(e, 'Inténtalo otra vez.'), tono: 'error' }); },
    });
  }

  private resumenConfirmar(r: ContratoCargoEscrito): ContratoEscrito {
    if (r.aviso) return { contrato: r.contrato, resumen: 'Contrato confirmado', detalle: r.aviso, tono: 'warn' };
    const mios = r.cargos?.omitidos.filter((o) => o.contrato_id === r.contrato.id) ?? [];
    const generados = r.cargos?.generados ?? 0;
    const partes = [generados ? `${generados} ${generados === 1 ? 'cargo entró' : 'cargos entraron'} al Calendario.` : 'Ningún cargo nuevo entró al Calendario.'];
    if (mios.length) partes.push(`No se programó ${mios[0].periodo}: ${mios[0].motivo}.`);
    return { contrato: r.contrato, resumen: 'Contrato confirmado', detalle: partes.join(' '), tono: mios.length && !generados ? 'warn' : 'success' };
  }

  /**
   * Lo que devolvió el servidor pasa a ser la base: ya no hay nada sin guardar. Sin esto el borrador seguía «sucio»
   * contra el original viejo, y la página lo apagaba a la fuerza después de CUALQUIER escritura (también al subir el
   * PDF, que no guarda lo tecleado): el cajón se cerraba sin preguntar y se perdía la corrección (auditoría 2026-12-09).
   */
  private nuevaBase(c: ContratoCargo): void {
    const b = borradorDe(c);
    this.original.set(b);
    this.borrador.set(structuredClone(b));
    this.pegado.set({});
    this.erroresTabla.set({});
  }
  private terminado(e: ContratoEscrito, limpiar: boolean): void {
    this.enviando.set(false);
    if (limpiar) { this.cerrando.set(null); this.motivo.set(''); if (e.contrato) this.nuevaBase(e.contrato); }
    this.escrito.emit(e);
  }
  private fallo(resumen: string, e: HttpErrorResponse | null): void {
    this.enviando.set(false);
    this.escrito.emit({ contrato: null, resumen, detalle: e ? this.mensaje(e, 'Inténtalo otra vez.') : 'Inténtalo otra vez.', tono: 'error' });
  }
  private mensaje(e: HttpErrorResponse, porDefecto: string): string {
    const m = e?.error?.message;
    return Array.isArray(m) ? m.join(' · ') : (typeof m === 'string' && m ? m : porDefecto);
  }

  nombreTipo(t: ContratoCargo['tipo']): string { return NOMBRE_TIPO_CONTRATO_CARGO[t]; }
  nombreConcepto(c: RenglonBorrador['concepto']): string { return NOMBRE_CONCEPTO[c]; }
  nombreEstado(c: ContratoCargo): string { return NOMBRE_ESTADO[c.estado]; }
  severidadEstado(c: ContratoCargo): 'success' | 'warn' | 'secondary' { return c.estado === 'confirmado' ? 'success' : c.estado === 'propuesto' ? 'warn' : 'secondary'; }
  textoRegla(r: RenglonBorrador): string {
    const veces = r.cargos_por_periodo > 1 ? ` × ${r.cargos_por_periodo} ${this.borrador().cadencia === 'semanal' ? 'por semana' : 'al mes'}` : '';
    if (r.regla_importe === 'fijo') return `${r.importe_fijo !== null ? money(r.importe_fijo) : 'sin importe'}${veces}`;
    return `${NOMBRE_REGLA[r.regla_importe]}${veces}`;
  }
  resumenTabla(r: RenglonBorrador): string {
    if (!r.tabla.length) return 'Sin tabla todavía.';
    const total = r.tabla.reduce((s, f) => s + f.importe, 0);
    return `${r.tabla.length} pagos, del ${this.fecha(r.tabla[0].fecha)} al ${this.fecha(r.tabla[r.tabla.length - 1].fecha)} · ${money(total)} en total`;
  }
  dias(c: ContratoCargo): string {
    return c.dia_desde === c.dia_hasta ? `el ${c.dia_desde}` : `del ${c.dia_desde} al ${c.dia_hasta}`;
  }
  dinero(v: number | null): string { return money(v); }
  fecha(ymd: string | null): string {
    if (!ymd) return '—';
    return ymd.slice(0, 4) === this.hoy().slice(0, 4) ? fechaCortaMx(ymd) : `${fechaCortaMx(ymd)}-${ymd.slice(2, 4)}`;
  }
  cuando(iso: string): string {
    return new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  aTexto(d: Date | null): string | null { return deFecha(d); }
}

/** Un borrador vacío (antes de que llegue el contrato). */
function borradorDe0(): BorradorContrato {
  return {
    tipo: 'arrendamiento', acreedor: '', referencia: '', cuenta_id: null, cadencia: 'mensual', dia_desde: null, dia_hasta: null, inicio: null, fin: null,
    kepler_acreedor: '', sucursal: null, notas: '', renglones: [renglonNuevo()],
  };
}
