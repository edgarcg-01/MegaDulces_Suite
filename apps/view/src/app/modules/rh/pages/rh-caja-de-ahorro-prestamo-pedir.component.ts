import { ChangeDetectionStrategy, Component, HostListener, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import type { CotizacionDePrestamoHttp, ParaPedirPrestamoHttp, PrestamoHttp } from '@megadulces/contracts';
import { of, switchMap, timer } from 'rxjs';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import type { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { FirmaTrazoComponent } from '../../vales/components/firma-trazo.component';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { pesos } from '../caja-de-ahorro-formato';
import { centavosDePesos } from '../caja-de-ahorro-padron-formato';
import {
  FALTA_FIRMA, abonosEnPalabras, condicionDe, errorDelImporte, fechaLarga, filasDeCotizacion, opcionesDeAval,
  opcionesDeQuienPide, plazoEnPalabras, plazosPara, plazosQueCaben, porAutorizarEnPalabras, queLeFaltaALaSolicitud,
  sabadosParaPrimerAbono, solicitudParaCotizar, textoDelAval, type FormaDeSolicitud,
} from '../caja-de-ahorro-prestamo-formato';

/**
 * `[CAH.1.4p]` **Pedir préstamo** de la caja de ahorro.
 *
 * Tipo de pantalla: **`captura`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta que cierra, en una
 * oración: **«¿cómo registro la solicitud de préstamo de esta persona?»**.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Ve, en orden:** si hoy se puede pedir (si falta una regla, cuál y dónde se fija); el
 *    formulario en dos bloques —el préstamo (para quién, cuánto, primer abono, plazo) y el aval (quién
 *    y su firma)—; a un lado, lo que costaría, que se recalcula solo; al pedir, el folio.
 * 2. **No ve:** la tasa por semana (sólo la de todo el plazo, que es la que se cobra); los préstamos
 *    ya pedidos en tabla (los autoriza otra pantalla; aquí sólo cuántos esperan); ninguna clave interna;
 *    los plazos que ya no caben antes del cierre, apartados y dichos.
 * 3. **Alcance:** las dos listas se buscan por nombre o número de empleado; quien no puede pedir sale
 *    con su razón y no se puede escoger; el primer abono se escoge entre los sábados válidos; la
 *    cotización sale sin clic y ANTES de escoger aval; el aval firma cuando ya se ve el total, y la
 *    firma se borra si cambia el préstamo. «Pedir préstamo» se apaga y dice qué falta. Celular: un
 *    bloque bajo otro.
 * 4. **Ligas:** viene de la nómina (quién está vigente), del padrón (si es socio) y de las reglas del
 *    préstamo (tasa, tope y cierre); va a «por autorizar», que firma Finanzas, y de ahí a la entrega.
 * 5. **Le toca:** sí. Pedir es la llave `HR_CAJA_AHORRO_PRESTAMO_PEDIR`; sin ella, la pantalla lo dice,
 *    no muestra el formulario y enseña las condiciones (plazos, tasas y tope). Autorizar y entregar
 *    son de otras dos personas.
 *
 * ⛔ Pedir no entrega dinero. El servidor revisa todo otra vez (persona, aval, tope, plazo, cierre,
 * firma y que el total sea el que firmó el aval), y la base lo vuelve a revisar; esta pantalla sólo
 * evita el error antes de mandarlo.
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-prestamo-pedir',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
  imports: [
    FormsModule, RouterLink, ButtonModule, DialogModule, InputTextModule, SelectModule, TextareaModule, ToastModule,
    LoadStateComponent, SegmentedComponent, FirmaTrazoComponent,
  ],
  template: `
    <section class="surf-page pp-page">
      <header class="surf-page-head">
        <div>
          <h1>Pedir préstamo</h1>
          <p class="pp-sub">Caja de ahorro. La solicitud queda por autorizar: todavía no sale dinero.</p>
        </div>
      </header>

      <app-load-state [loading]="res.isLoading() && !datos()" [error]="error()" [isEmpty]="false"
                      (retry)="res.reload()">
        @if (datos(); as d) {
          @if (pedido(); as p) {
            <section class="pp-hecho" aria-labelledby="pp-hecho-t">
              <p class="pp-etq">{{ p.estado === 'cancelado' ? 'Solicitud cancelada' : 'Préstamo pedido' }}</p>
              <h2 id="pp-hecho-t" class="pp-folio" tabindex="-1">{{ p.folio }}</h2>
              <p class="pp-linea">{{ pesos(p.importeMinor) }} para {{ p.nombre }}, a {{ p.semanas }} semanas. Paga en total {{ pesos(p.totalMinor) }}.</p>
              <p class="pp-linea">{{ abonos(p) }}, del {{ fecha(p.primerAbono) }} al {{ fecha(p.ultimoAbono) }}. Aval: {{ p.avalNombre }}.</p>
              <p class="pp-nota">{{ p.estado === 'cancelado' ? 'Se canceló: no se entregó dinero.' : 'Queda por autorizar. Lo autoriza Finanzas y lo entrega Tesorería.' }}</p>
              <div class="pp-hecho-acc">
                <button pButton type="button" (click)="otro()">Pedir otro préstamo</button>
                @if (puedePedir && p.estado === 'por_autorizar') {
                  <button pButton type="button" severity="danger" [text]="true" class="pp-aparte" (click)="abrirCancelar()">Cancelar esta solicitud</button>
                }
              </div>
            </section>
          } @else {
            @if (faltaReglas(); as f) {
              <p class="pp-aviso" role="status">
                <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                <span>{{ f }} <a routerLink="/rh/caja-de-ahorro/reglas">Ver las reglas del préstamo</a></span>
              </p>
            }
            @if (esperan(); as e) { <p class="pp-nota">{{ e }}</p> }

            @if (!puedePedir) {
              <p class="pp-aviso" role="status">
                <i class="pi pi-lock" aria-hidden="true"></i>
                <span>No tienes permiso para pedir préstamos. Estas son las condiciones de hoy.</span>
              </p>
              <section class="pp-condiciones" aria-labelledby="pp-cond-t">
                <h2 id="pp-cond-t" class="pp-h2">Condiciones del préstamo</h2>
                @for (g of condiciones(); track g.titulo) {
                  <p class="pp-cond-g">{{ g.titulo }}</p>
                  @if (g.plazos.length) {
                    <ul class="pp-cond-l">@for (x of g.plazos; track x) { <li>{{ x }}</li> }</ul>
                  } @else {
                    <p class="pp-nota">No hay plazos vigentes.</p>
                  }
                }
                <p class="pp-nota">{{ d.topeMinor ? 'Tope: ' + pesos(d.topeMinor) + ' por persona, lo que se entrega, sin interés.' : 'Dirección no ha fijado el tope por persona.' }}</p>
              </section>
            } @else {
              <div class="pp-grid">
                <div class="pp-form">
                  <fieldset class="pp-grupo" [disabled]="!editable()">
                    <legend class="pp-h2">El préstamo</legend>
                    <label for="pp-emp">Para quién es el préstamo</label>
                    <p-select inputId="pp-emp" [options]="quienPide()" optionLabel="etiqueta" optionValue="employeeCode"
                              optionDisabled="bloqueada" [filter]="true" filterBy="etiqueta,employeeCode" appendTo="body"
                              [disabled]="!editable()" [ngModel]="empleado() || null" (ngModelChange)="escogerPersona($event)"
                              placeholder="Busca por nombre o número de empleado"
                              emptyFilterMessage="Nadie con ese nombre en la nómina vigente">
                      <ng-template #item let-o>
                        <span class="pp-op"><span>{{ o.etiqueta }}</span><span class="pp-op-d">{{ o.detalle }}</span></span>
                      </ng-template>
                    </p-select>
                    @if (persona(); as per) {
                      <p class="pp-nota">{{ per.socio ? 'Es socio: le toca la tasa de socios.' : 'No es socio: le toca la tasa de quien no es socio.' }}</p>
                    }

                    <label for="pp-imp">Importe del préstamo, en pesos</label>
                    <input pInputText id="pp-imp" inputmode="decimal" autocomplete="off"
                           [attr.aria-invalid]="errorImporte() ? true : null" aria-describedby="pp-imp-n"
                           [ngModel]="importe()" (ngModelChange)="importe.set($event)" (blur)="importeTocado.set(true)" />
                    @if (errorImporte(); as e) {
                      <p class="pp-error" id="pp-imp-n">{{ e }}</p>
                    } @else {
                      <p class="pp-nota" id="pp-imp-n">{{ d.topeMinor ? 'Hasta ' + pesos(d.topeMinor) + ' por persona. Es lo que se entrega, sin interés.' : 'Dirección no ha fijado el tope por persona.' }}</p>
                    }

                    <label for="pp-primer">Primer abono</label>
                    <p-select inputId="pp-primer" [options]="sabados()" optionLabel="label" optionValue="value" appendTo="body"
                              [disabled]="!editable()" [ngModel]="primerAbono()" (ngModelChange)="primerAbonoEscogido.set($event ?? '')"
                              aria-describedby="pp-primer-n" />
                    <p class="pp-nota" id="pp-primer-n">Siempre en sábado, por nómina. Se propone el {{ fecha(d.primerAbonoPropuesto) }}.</p>

                    <span class="pp-label" id="pp-plazo-l">Plazo</span>
                    @if (opcionesDePlazo().length) {
                      <app-segmented [options]="opcionesDePlazo()" [value]="semanas() === null ? '' : '' + semanas()"
                                     ariaLabel="Plazo del préstamo" (valueChange)="semanas.set(+$event)" />
                    } @else {
                      <p class="pp-nota">{{ persona() ? 'No hay plazos que quepan para esta persona.' : 'Escoge primero para quién es el préstamo.' }}</p>
                    }
                    @if (noCaben(); as nc) { <p class="pp-nota">{{ nc }}</p> }
                  </fieldset>

                  <fieldset class="pp-grupo" [disabled]="!editable()">
                    <legend class="pp-h2">El aval</legend>
                    <label for="pp-aval">Quién avala</label>
                    <p-select inputId="pp-aval" [options]="avales()" optionLabel="etiqueta" optionValue="employeeCode"
                              [filter]="true" filterBy="etiqueta,employeeCode" appendTo="body"
                              [disabled]="!editable()" [ngModel]="aval() || null" (ngModelChange)="aval.set($event ?? '')"
                              placeholder="Busca por nombre o número de empleado"
                              emptyFilterMessage="Nadie con ese nombre en la nómina vigente">
                      <ng-template #item let-o>
                        <span class="pp-op"><span>{{ o.etiqueta }}</span><span class="pp-op-d">{{ o.detalle }}</span></span>
                      </ng-template>
                    </p-select>
                    @if (firmaVencio()) {
                      <p class="pp-aviso" role="status">
                        <i class="pi pi-refresh" aria-hidden="true"></i>
                        <span>Cambió el préstamo: el aval tiene que firmar otra vez.</span>
                      </p>
                    }
                    @if (aval() && cotOk()) {
                      <p class="pp-acepta">{{ textoAval() }}</p>
                      <app-firma-trazo #firmaAval (cambio)="firmar($event)" />
                    } @else {
                      <p class="pp-nota">El aval firma cuando ya se ve lo que costaría el préstamo.</p>
                    }
                  </fieldset>
                </div>

                <aside class="pp-cot" aria-labelledby="pp-cot-t">
                  <h2 id="pp-cot-t" class="pp-h2">Lo que costaría</h2>
                  @if (filasCot(); as filas) {
                    <dl class="pp-cuenta">
                      @for (f of filas; track f.que) {
                        <div class="pp-renglon" [class.pp-total]="f.fuerte"><dt>{{ f.que }}</dt><dd>{{ f.cuanto }}</dd></div>
                      }
                    </dl>
                    @if (cotOk(); as c) {
                      <p class="pp-abonos">{{ abonos(c) }}</p>
                      <p class="pp-nota">Del {{ fecha(primerAbono()) }} al {{ fecha(c.ultimoAbono) }}, por nómina. Los montos no suman impuestos.</p>
                    }
                  } @else if (cotRazon(); as r) {
                    <p class="pp-razon" role="status">{{ r }}</p>
                  } @else if (cot.error()) {
                    <p class="pp-razon" role="status">No se pudo calcular lo que costaría.</p>
                    <button pButton type="button" [text]="true" severity="secondary" (click)="cot.reload()">Reintentar</button>
                  } @else if (cot.isLoading()) {
                    <p class="pp-nota">Calculando…</p>
                  } @else {
                    <p class="pp-nota">Escoge para quién es, el importe y el plazo para ver cuánto costaría.</p>
                  }
                  <div class="pp-accion">
                    <span class="pp-porque" id="pp-porque">{{ porQueNo() }}</span>
                    <button pButton type="button" [disabled]="!!porQueNo() || guardando()" [loading]="guardando()"
                            aria-describedby="pp-porque" (click)="pedir()">Pedir préstamo</button>
                  </div>
                </aside>
              </div>
            }
          }
        }
      </app-load-state>

      <p-dialog [visible]="dlgCancelar()" (visibleChange)="dlgCancelar.set($event)" [modal]="true"
                [header]="'Cancelar ' + (pedido()?.folio ?? '')" [style]="{ width: '28rem' }" [draggable]="false"
                (onShow)="enfocar('pp-motivo')">
        <div class="pp-dlg">
          <label for="pp-motivo">Por qué se cancela</label>
          <textarea pTextarea id="pp-motivo" rows="3" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
          <p class="pp-nota">No se borra: queda cancelada con tu nombre y el motivo.</p>
          @if (errorCancelar(); as e) { <p class="pp-error" role="alert">{{ e }}</p> }
        </div>
        <ng-template #footer>
          <span class="pp-porque">{{ motivo().trim().length >= 5 ? '' : 'Escribe por qué.' }}</span>
          <button pButton type="button" [text]="true" severity="secondary" (click)="dlgCancelar.set(false)">Volver</button>
          <button pButton type="button" severity="danger" [disabled]="motivo().trim().length < 5 || guardando()"
                  [loading]="guardando()" (click)="cancelar()">Cancelar solicitud</button>
        </ng-template>
      </p-dialog>

      <p-toast position="bottom-right" />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .pp-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .pp-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pp-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3);
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm);
                background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .pp-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-6); align-items: start; }
    @container (min-width: 56rem) { .pp-grid { grid-template-columns: minmax(0, 1fr) minmax(18rem, 22rem); }
                                    .pp-cot { position: sticky; top: var(--sp-4); } }
    .pp-form { display: flex; flex-direction: column; gap: var(--sp-6); min-width: 0; }
    .pp-grupo { display: flex; flex-direction: column; gap: var(--sp-2); margin: 0; padding: 0; border: 0; min-width: 0; }
    .pp-h2 { margin: 0 0 var(--sp-1); padding: 0; font-size: var(--fs-h3); font-weight: var(--fw-medium); color: var(--fg-1); }
    .pp-grupo label, .pp-label, .pp-dlg label { margin-top: var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .pp-grupo input, .pp-grupo p-select, .pp-dlg textarea { width: 100%; }
    .pp-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .pp-error { margin: 0; font-size: var(--fs-xs); color: var(--bad-fg); }
    .pp-op { display: flex; flex-direction: column; }
    .pp-op-d { font-size: var(--fs-xs); color: var(--text-muted); }
    .pp-acepta { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .pp-condiciones { display: flex; flex-direction: column; gap: var(--sp-2); max-width: 40rem; }
    .pp-cond-g { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--fg-1); }
    .pp-cond-l { margin: 0; padding-left: var(--sp-5); font-size: var(--fs-sm); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .pp-cot { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-4);
              border: 1px solid var(--border-color); border-radius: var(--r-lg); min-width: 0; }
    .pp-cuenta { margin: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .pp-renglon { display: flex; justify-content: space-between; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--fg-2); }
    .pp-renglon dt { margin: 0; }
    .pp-renglon dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; color: var(--fg-1); }
    .pp-total { margin-top: var(--sp-1); padding-top: var(--sp-2); border-top: 1px solid var(--border-color);
                font-size: var(--fs-lg); font-weight: var(--fw-medium); color: var(--fg-1); }
    .pp-abonos { margin: var(--sp-2) 0 0; font-size: var(--fs-body); font-weight: var(--fw-medium); color: var(--fg-1);
                 font-variant-numeric: tabular-nums; }
    .pp-razon { margin: 0; font-size: var(--fs-sm); color: var(--bad-fg); }
    .pp-accion { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-3); }
    .pp-accion button { width: 100%; }
    .pp-porque { font-size: var(--fs-sm); color: var(--text-muted); }
    .pp-hecho { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-4); max-width: 40rem;
                border: 1px solid var(--border-color); border-radius: var(--r-lg); }
    .pp-etq { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .pp-folio { margin: 0; font-size: var(--fs-h2); font-weight: var(--fw-medium); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .pp-folio:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .pp-linea { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .pp-hecho-acc { display: flex; flex-wrap: wrap; gap: var(--sp-3); margin-top: var(--sp-2); }
    .pp-aparte { margin-left: auto; }
    .pp-dlg { display: flex; flex-direction: column; gap: var(--sp-2); }
  `],
})
export class RhCajaDeAhorroPrestamoPedirComponent implements HasUnsavedChanges {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly avisos = inject(MessageService);
  private readonly perms = inject(PermissionsService);
  private readonly doc = inject(DOCUMENT);
  private readonly firmaAval = viewChild<FirmaTrazoComponent>('firmaAval');

  readonly puedePedir = this.perms.has(Permission.HR_CAJA_AHORRO_PRESTAMO_PEDIR);

  readonly res = rxResource({ stream: () => this.svc.paraPedir() });
  /** Lo último leído, o lo que devolvió el último pedido o cancelación: así no hace falta volver a leer. */
  private readonly despues = signal<ParaPedirPrestamoHttp | null>(null);
  readonly datos = computed<ParaPedirPrestamoHttp | null>(() => {
    const d = this.despues();
    const leidos = this.res.hasValue() ? this.res.value() : null;   // se lee SIEMPRE: si no, no recalcula
    return d ?? leidos ?? null;
  });
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer lo necesario para pedir un préstamo') : null;
  });

  // ── El formulario ──
  readonly empleado = signal('');
  readonly importe = signal('');
  readonly importeTocado = signal(false);
  readonly semanas = signal<number | null>(null);
  /** Lo que se escogió; mientras nada, rige el sábado que propone el servidor. */
  readonly primerAbonoEscogido = signal('');
  readonly primerAbono = computed(() => this.primerAbonoEscogido() || this.datos()?.primerAbonoPropuesto || '');
  readonly aval = signal('');
  /**
   * La firma del aval y lo que firmó: el préstamo exacto (huella) y el total que leyó. Si el préstamo
   * cambia después, la firma ya no vale y se borra; el total viaja al servidor, que lo vuelve a revisar.
   */
  private readonly firmada = signal<{ huella: string; png: string; totalMinor: string } | null>(null);
  readonly firmaVencio = signal(false);
  /** La llave de esta solicitud: repetir el envío (doble clic, red que se cae) devuelve el mismo préstamo. */
  private clientUuid = crypto.randomUUID();

  readonly guardando = signal(false);
  readonly pedido = signal<PrestamoHttp | null>(null);
  readonly dlgCancelar = signal(false);
  readonly motivo = signal('');
  readonly errorCancelar = signal('');

  readonly faltaReglas = computed(() => {
    const f = this.datos()?.faltaParaPedir ?? [];
    if (!f.length) return '';
    const lista = f.length === 1 ? f[0] : `${f.slice(0, -1).join(', ')} y ${f[f.length - 1]}`;
    return `Todavía no se puede pedir: falta ${lista}.`;
  });
  readonly editable = computed(() => this.puedePedir && !this.faltaReglas() && !this.guardando());
  readonly esperan = computed(() => porAutorizarEnPalabras(this.datos()?.prestamos ?? []));

  /** Sin la llave de pedir: los plazos de cada condición con su tasa, en vez de un formulario apagado. */
  readonly condiciones = computed(() => {
    const d = this.datos();
    return [
      { titulo: 'Socios', plazos: plazosPara(d, 'socio').map(plazoEnPalabras) },
      { titulo: 'Quien no es socio', plazos: plazosPara(d, 'no_socio').map(plazoEnPalabras) },
    ];
  });

  readonly quienPide = computed(() => opcionesDeQuienPide(this.datos()).map((o) => ({ ...o, bloqueada: !!o.noPuede })));
  readonly avales = computed(() => opcionesDeAval(this.datos(), this.empleado()));
  readonly persona = computed(() => this.datos()?.personas.find((p) => p.employeeCode === this.empleado()) ?? null);
  readonly sabados = computed(() => sabadosParaPrimerAbono(this.datos()?.hoy ?? ''));
  private readonly porCierre = computed(() =>
    plazosQueCaben(plazosPara(this.datos(), condicionDe(this.persona())), this.primerAbono(), this.datos()?.cierreDelCiclo?.ultimoSabado ?? null));
  readonly opcionesDePlazo = computed<SegOption[]>(() => this.porCierre().caben.map((x) => ({ label: plazoEnPalabras(x), value: String(x.semanas) })));
  readonly noCaben = computed(() => {
    const nc = this.porCierre().noCaben;
    const cierre = this.datos()?.cierreDelCiclo?.ultimoSabado;
    if (!nc.length || !cierre) return '';
    const lista = nc.map((x) => x.semanas).join(', ');
    return `Con ese primer abono ya no caben antes del cierre del ${fechaLarga(cierre)}: ${lista} semanas.`;
  });
  readonly errorImporte = computed(() => (this.importeTocado() ? errorDelImporte(this.importe()) : ''));

  /** El préstamo como lo verá el aval. Cambiar cualquiera de estas cosas invalida su firma. */
  private readonly huella = computed(() =>
    [this.empleado(), this.aval(), centavosDePesos(this.importe()) ?? '', this.semanas() ?? '', this.primerAbono()].join('|'));

  private readonly firma = computed(() => {
    const f = this.firmada();
    return f && f.huella === this.huella() ? f : null;
  });

  readonly forma = computed<FormaDeSolicitud>(() => ({
    empleado: this.empleado(), importe: this.importe(), semanas: this.semanas(),
    primerAbono: this.primerAbono(), aval: this.aval(), firma: this.firma()?.png ?? null,
  }));
  readonly falta = computed(() => queLeFaltaALaSolicitud(this.forma(), this.datos()));

  /**
   * Lo que se cotiza NO depende de la firma: firmar no vuelve a cotizar. La igualdad por contenido
   * evita pedir otra vez lo mismo cuando una señal cambia sin cambiar lo que se manda.
   */
  private readonly paraCotizar = computed(
    () => (this.datos() ? solicitudParaCotizar({
      empleado: this.empleado(), importe: this.importe(), semanas: this.semanas(), primerAbono: this.primerAbono(), aval: this.aval(),
    }) : null),
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  /** La cotización se pide sola, 300 ms después de que se deja de teclear; la anterior se descarta. */
  readonly cot = rxResource<CotizacionDePrestamoHttp | null, ReturnType<typeof solicitudParaCotizar>>({
    params: () => this.paraCotizar(),
    stream: ({ params }) => (params ? timer(300).pipe(switchMap(() => this.svc.cotizar(params))) : of(null)),
  });
  private readonly cotValor = computed(() => (this.cot.hasValue() ? this.cot.value() : null));
  readonly cotOk = computed(() => { const c = this.cotValor(); return c && c.ok ? c : null; });
  readonly cotRazon = computed(() => { const c = this.cotValor(); return c && !c.ok ? c.razon : ''; });
  readonly filasCot = computed(() => filasDeCotizacion(this.cotValor(), this.datos()?.cargo.fijado ?? false));

  /**
   * Por qué «Pedir préstamo» está apagado. Primero lo que falta en el formulario; después, si la
   * cotización no sale (no cabe, se cayó la red o está calculando); al final, la firma del aval.
   */
  readonly porQueNo = computed(() => {
    const f = this.falta();
    if (f && f !== FALTA_FIRMA) return f;
    const razon = this.cotRazon();
    if (razon) return razon;
    if (this.cot.error()) return 'No se pudo calcular lo que costaría.';
    if (!this.cotOk()) return 'Calculando lo que costaría…';
    return f;
  });

  readonly textoAval = computed(() => {
    const d = this.datos();
    const nombre = (code: string) => d?.personas.find((p) => p.employeeCode === code)?.nombre ?? '';
    return textoDelAval(nombre(this.empleado()), nombre(this.aval()), this.cotOk()?.totalMinor ?? null);
  });

  private readonly sucio = computed(() => !!(
    this.empleado() || this.importe() || this.semanas() !== null || this.primerAbonoEscogido() || this.aval() || this.firmada()));

  constructor() {
    // Si el préstamo cambia después de firmar, la firma se borra y se avisa: el aval firmó OTRO préstamo.
    effect(() => {
      const h = this.huella();
      untracked(() => {
        const f = this.firmada();
        if (f && f.huella !== h) {
          this.firmada.set(null);
          this.firmaAval()?.borrar();
          this.firmaVencio.set(true);
        }
      });
    });
  }

  pesos = pesos;
  fecha(iso: string | null | undefined): string { return fechaLarga(iso); }
  abonos(c: { semanas: number; abonoMinor: string; abonosConCentavo: number }): string { return abonosEnPalabras(c); }

  /** El aval firma con el total a la vista: se guarda junto con el préstamo exacto que firmó. */
  firmar(png: string | null): void {
    const total = this.cotOk()?.totalMinor;
    this.firmada.set(png && total ? { huella: this.huella(), png, totalMinor: total } : null);
    if (png) this.firmaVencio.set(false);
  }

  /** Al cambiar de persona, el plazo se vuelve a escoger (otra condición, otros plazos) y el aval no puede ser ella. */
  escogerPersona(code: string | null): void {
    this.empleado.set(code ?? '');
    const plazos = this.porCierre().caben;
    if (!plazos.some((x) => x.semanas === this.semanas())) this.semanas.set(plazos.length === 1 ? plazos[0].semanas : null);
    if (this.aval() === code) this.aval.set('');
  }

  hasUnsavedChanges(): boolean { return this.sucio() && !this.pedido(); }
  mensajeDeSalida(): string { return 'La solicitud de préstamo no se ha pedido. ¿Salir y perder lo que escribiste y la firma del aval?'; }

  @HostListener('window:beforeunload', ['$event'])
  antesDeSalir(e: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) { e.preventDefault(); e.returnValue = ''; }
  }

  /**
   * ⭐ Sale si ya hay un envío en vuelo: el `[disabled]` del botón no alcanza con `OnPush`, y el
   * segundo clic del pánico cabe antes de la siguiente detección. Y si se repite, la llave es la misma.
   */
  pedir(): void {
    const f = this.forma();
    const firma = this.firma();
    const importe = centavosDePesos(f.importe);
    if (this.porQueNo() || this.guardando() || !importe || f.semanas === null || !firma) return;
    this.guardando.set(true);
    this.svc.pedir({
      clientUuid: this.clientUuid, empleado: f.empleado, aval: f.aval, importeMinor: importe,
      semanas: f.semanas, primerAbono: f.primerAbono, firmaAval: firma.png, totalAceptadoMinor: firma.totalMinor,
    }).subscribe({
      next: (r) => {
        this.guardando.set(false);
        this.despues.set(r.paraPedir);
        this.pedido.set(r.prestamo);
        this.enfocarDespues('pp-hecho-t');
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        this.avisos.add({ severity: 'error', summary: 'No se pidió', detail: motivoHttp(e, 'pedir el préstamo'), life: 12000 });
      },
    });
  }

  /** Empieza otra solicitud: formulario en blanco, llave nueva, el primer abono propuesto otra vez. */
  otro(): void {
    this.pedido.set(null);
    this.empleado.set('');
    this.importe.set('');
    this.importeTocado.set(false);
    this.semanas.set(null);
    this.aval.set('');
    this.firmada.set(null);
    this.firmaVencio.set(false);
    this.firmaAval()?.borrar();
    this.primerAbonoEscogido.set('');
    this.clientUuid = crypto.randomUUID();
    this.enfocarDespues('pp-emp');
  }

  abrirCancelar(): void {
    this.motivo.set('');
    this.errorCancelar.set('');
    this.dlgCancelar.set(true);
  }

  cancelar(): void {
    const p = this.pedido();
    if (!p || this.motivo().trim().length < 5 || this.guardando()) return;
    this.guardando.set(true);
    this.errorCancelar.set('');
    this.svc.cancelarPrestamo(p.folio, this.motivo().trim()).subscribe({
      next: (r) => {
        this.guardando.set(false);
        this.despues.set(r.paraPedir);
        this.pedido.set(r.prestamo);
        this.dlgCancelar.set(false);
        this.enfocarDespues('pp-hecho-t');
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        this.errorCancelar.set(motivoHttp(e, 'cancelar el préstamo'));
      },
    });
  }

  enfocar(id: string): void { this.doc.getElementById(id)?.focus(); }
  /** Después de que la plantilla pinta lo nuevo: el foco va al resultado, no se queda en el cuerpo de la página. */
  private enfocarDespues(id: string): void { setTimeout(() => this.enfocar(id)); }
}
