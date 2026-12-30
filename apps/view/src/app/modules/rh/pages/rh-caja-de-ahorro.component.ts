import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TextareaModule } from 'primeng/textarea';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { RadioButtonModule } from 'primeng/radiobutton';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ToastModule } from 'primeng/toast';
import {
  conceptoDeAhorroEnPalabras, estadoDeSemanaEnPalabras, estadoDelReversoEnPalabras,
  type BandejaDeSemanasHttp, type ReversoDeSemanaHttp, type SemanaDeAhorroHttp,
  type SemanaEnLaBandejaHttp, type BandejaDeEnviosHttp, type EnvioDeLaSemanaHttp,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { AuthService } from '../../../core/services/auth.service';
import {
  avisoDeDatoViejo, estaPendiente, pesos, porQueNoFirmo, puedeFirmarse, puedePedirse,
  reversoEnUnaFrase, semanaEnPalabras,
} from '../caja-de-ahorro-formato';
import {
  envioDeLaFila, envioEnUnaFrase, esperaSuEnvio, porQueNoFirmoElEnvio, prestamoDeLaSemana,
  puedeFirmarDeshacerEnvio, puedePedirDeshacerEnvio, salidaEnPalabras, salidaPropuesta, descuentoDeLaSemana,
} from '../caja-de-ahorro-envio-formato';

/**
 * `[CAH.1.2]` **Caja de ahorro** — qué semanas faltan por entrar al libro.
 *
 * Tipo de pantalla: **`bandeja`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta que cierra, en una
 * sola oración y sin «y»: **«¿qué semanas de caja de ahorro faltan por registrar?»**.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve al entrar, y en qué orden.** Primero el cuello real, que **no** es la lista: medido
 *    en prod el 2026-12-11, el recibo dejó de llegar hace 42 días, así que una bandeja corta se
 *    lee como «ya no falta nada» cuando lo que falta es el dato. Por eso arriba va el aviso, y
 *    recién después las semanas, **la más nueva primero** — que es la que se viene a registrar.
 * 2. **Qué NO ve.** Las **435 semanas** de historia (2018→hoy): la ventana es de 26 y se dice
 *    desde cuándo. Tampoco ve el `event_ref`, el identificador del asiento ni el repositorio del
 *    ODS: son palabras de ingeniería (regla 18), y ninguna decide nada aquí.
 * 3. **Accesibilidad.** Cada semana se abre al lado sin perder la lista, y ahí está **persona por
 *    persona** lo que se registraría, con su nombre —nunca su número de empleado solo— y su
 *    importe. Lo que detiene a una semana se dice en palabras, no por color: la fila lleva su
 *    pastilla con texto.
 * 4. **Ligas.** Viene del recibo de nómina de ContPAQi (`contpaqi_nom`), por la vista del ODS;
 *    va al libro de `cashbook`, donde cada peso queda con su cuenta. Lo que se registra acá es lo
 *    que después cuadra el Cuadre 3 vías.
 * 5. **Le toca a esta pantalla.** Sí: el acto de **registrar la semana** vive acá y en ningún otro
 *    lado, y `[CAH.1.3]` suma su inverso —**deshacerla**— en el mismo lugar, porque mandar a
 *    alguien a otra pantalla a deshacer lo que acaba de registrar es trabajo de más (ley 13).
 *    Quién puede qué: registrar, Tesorería (`HR_CAJA_AHORRO_ASENTAR`); pedir que se deshaga,
 *    `HR_CAJA_AHORRO_REVERTIR`; firmarlo, `HR_CAJA_AHORRO_AUTORIZAR_REVERSA`; mirar, RH,
 *    Contabilidad y Dirección (`HR_CAJA_AHORRO_VER`). El alta de la persona y su cuota es
 *    `[CAH.1.1]`, otra pantalla. **Deshacer un movimiento suelto** vive en el libro, no acá: la
 *    pantalla lo dice cuando una semana quedó a medias.
 *
 * ── `[CAH.1.3]` Deshacer: dos pasos y dos personas ───────────────────────────────────────────
 *
 * ⛔⛔ **Pedir no deshace.** La base exige que la reversa la firme **otra persona**
 * (`cashbook_autoriza_quien_registra`), así que el acto son dos: se pide con un motivo —que
 * quien firma lee— y después se firma. El botón de firmar **no se le muestra a quien pidió**:
 * para esa persona falla siempre, y un botón que siempre falla no es un botón, es un callejón.
 *
 * ⭐ Y lo que mueve dinero es la firma, no el pedido. Por eso el pedido no se confirma (su
 * fricción es escribir el motivo) y la firma sí, diciendo cuánto vuelve atrás.
 *
 * *Medido en prod el 2026-12-12 (`system_identifier` 7688376744939610156): 1,071 asientos en el
 * libro, **0 reversas en toda su historia**, 0 de caja de ahorro, y las dos llaves de deshacer
 * **todavía no las alcanza nadie** (0 personas por las tres vías) — con lo cual hoy esta parte
 * de la pantalla no se le muestra a nadie, que es lo honesto hasta que se repartan.*
 *
 * *Del 2026-12-11: 435 semanas con dato, 578 personas, **0 conflictos de importe en nueve
 * años**, 0 semanas registradas todavía, y la lista tarda 778 ms.*
 *
 * ── `[CAH.1.1b]` R2 · El envío al fondo, en la misma bandeja ────────────────────────────────
 *
 * La pregunta se vuelve **«¿qué le falta a cada semana de caja de ahorro: registrarse o su envío
 * al fondo?»**. No son dos pantallas: es la misma semana, la misma persona (Tesorería registra y
 * envía, D4) y el siguiente paso del mismo trabajo. Las cinco preguntas, otra vez:
 *
 * 1. **Qué ve.** En la fila, una columna «Envío al fondo» con palabra, sin color; arriba, cuántas
 *    semanas registradas esperan su envío. Al abrir una semana registrada, su envío: la salida
 *    del banco que la Suite propone, ya elegida cuando es una sola (regla 7), o la lista para
 *    elegir cuando hay varias (D2).
 * 2. **Qué NO ve.** Ningún identificador del movimiento ni del asiento. Lo abonado al préstamo no
 *    se presenta como algo que falta: se dice «sin envío conocido» (D1, abierta).
 * 3. **Accesibilidad.** Cada salida se lee completa (fecha, cuenta, concepto e importe) y se elige
 *    con teclado. «Sin envío» no se dice si el estado de cuenta no llega a esas fechas: ahí dice
 *    «Falta estado de cuenta», porque el cheque no falta, falta el papel que lo muestra.
 * 4. **Ligas.** Viene del estado de cuenta del Santander que Finanzas carga; va al libro, donde el
 *    fondo deja de deber lo enviado, y a «Socios», donde «Enviado al banco» deja de ser «Sin dato».
 * 5. **Le toca.** Sí. Deshacer el envío vive al lado, con dos personas como deshacer la semana; y
 *    mientras la semana tenga su envío, deshacerla no se ofrece: primero el envío.
 */
@Component({
  selector: 'app-rh-caja-de-ahorro',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ConfirmationService, MessageService],
  imports: [
    FormsModule, RouterLink, ButtonModule, TableModule, TagModule, RadioButtonModule, TextareaModule, ConfirmDialogModule, ToastModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SidePeekComponent,
  ],
  template: `
    <section class="surf-page ca-page">
      <header class="surf-page-head">
        <div>
          <h1>Caja de ahorro</h1>
          <p class="ca-sub">Qué semanas faltan por registrar o por enviar al fondo.</p>
        </div>
        <app-freshness-pill measures="data" [since]="bandeja()?.datoRecibidoEl ?? null"
                            label="Recibo de nómina" [staleAfterSec]="604800" />
      </header>

      @if (aviso(); as a) {
        <p class="ca-aviso" role="status">
          <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
          <span>{{ a }}</span>
        </p>
      }

      <app-metric-strip [items]="kpis()" ariaLabel="Semanas de caja de ahorro" />

      <app-load-state [loading]="res.isLoading() && !bandeja()" [error]="error()"
                      [isEmpty]="!!bandeja() && !semanas().length" emptyIcon="pi-inbox"
                      emptyTitle="No hay semanas con dato"
                      [emptyHint]="pistaDelVacio()" (retry)="res.reload()">
        <div class="dt-scope">
        <p-table [value]="semanas()" dataKey="semana" [scrollable]="true" scrollHeight="flex"
                 class="surf-table surf-table--plain surf-table--sticky dt-stack"
                 [tableStyle]="{ 'min-width': '44rem' }">
          <ng-template #header>
            <tr>
              <th scope="col">Semana</th>
              <th scope="col">Personas</th>
              <th scope="col" class="comm-num">Ahorro</th>
              <th scope="col" class="comm-num">Préstamo</th>
              <th scope="col">Estado</th>
              <th scope="col">Envío al fondo</th>
              <th scope="col" class="ca-acc"><span class="sr-only">Abrir</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-s>
            <tr class="ca-fila" tabindex="0" (click)="abrir(s)"
                (keydown.enter)="abrir(s)" (keydown.space)="abrir(s)">
              <td role="cell" class="dt-id">
                <span class="ca-semana">{{ enPalabras(s.semana) }}</span>
              </td>
              <td data-label="Personas" role="cell">{{ s.personas }}</td>
              <td data-label="Ahorro" role="cell" class="comm-num">{{ dinero(s.ahorro) }}</td>
              <td data-label="Préstamo" role="cell" class="comm-num">{{ dinero(s.prestamo) }}</td>
              <td data-label="Estado" role="cell">
                <p-tag [value]="estado(s)" [severity]="severidad(s)" />
              </td>
              <td data-label="Envío al fondo" role="cell" class="ca-envio-celda">{{ envioDeFila(s) }}</td>
              <td class="ca-acc dt-actions" role="cell">
                <button pButton type="button" size="small" [text]="true"
                        (click)="abrir(s); $event.stopPropagation()">Ver</button>
              </td>
            </tr>
          </ng-template>
        </p-table>
        </div>
        <p class="ca-nota">Se muestran las semanas desde el {{ enPalabras(bandeja()?.desde ?? '') }}. Los importes son sin impuestos: un descuento de nómina no los lleva.</p>
      </app-load-state>

      <app-side-peek [open]="!!abierta()" (openChange)="cerrar($event)"
                     [title]="abierta() ? enPalabras(abierta()!.semana) : ''"
                     [subtitle]="subtitulo()" [width]="620">
        @if (abierta()) {
          <app-load-state [loading]="detalleRes.isLoading()" [error]="errorDetalle()"
                          [isEmpty]="!!detalle() && !detalle()!.asientos.length && !detalle()!.conflictos.length"
                          emptyIcon="pi-inbox" emptyTitle="Esta semana no tiene renglones"
                          emptyHint="Nadie ahorró ni pagó préstamo en esta semana, o el recibo todavía no llega."
                          (retry)="detalleRes.reload()">
            @if (detalle(); as d) {
              @if (d.conflictos.length) {
                <section class="ca-conflictos">
                  <h3>Lo que detiene esta semana</h3>
                  <ul>
                    @for (c of d.conflictos; track c.employeeCode + c.concepto) {
                      <li>
                        <span class="ca-c-quien">{{ c.employeeCode }}</span>
                        <span class="ca-c-motivo">{{ c.motivo }}</span>
                      </li>
                    }
                  </ul>
                  <p class="ca-c-pie">Mientras esto siga así, la semana no entra al libro.</p>
                </section>
              }

              @if (sinInscribir().length) {
                <section class="ca-sin-inscribir">
                  <h3>Falta inscribir · {{ sinInscribir().length }} {{ sinInscribir().length === 1 ? 'persona' : 'personas' }}</h3>
                  <p class="ca-si-por-que">
                    El recibo les descontó y no estaban en Socios el día del pago. Mientras no estén
                    inscritas, la semana no entra al libro.
                    <a routerLink="/rh/caja-de-ahorro/socios">Ir a Socios</a>
                  </p>
                  <ul class="ca-si-lista">
                    @for (p of sinInscribir(); track p.employeeCode) {
                      <li>
                        <span class="ca-si-nombre">{{ p.nombre || p.employeeCode }}</span>
                        <span class="ca-si-importe">{{ dinero(p.centavos) }}</span>
                      </li>
                    }
                  </ul>
                </section>
              }

              @if (d.asientos.length) {
                <section class="ca-detalle">
                  <h3>Lo que se registraría</h3>
                  <table class="ca-tabla">
                    <thead>
                      <tr>
                        <th scope="col">Persona</th>
                        <th scope="col">Concepto</th>
                        <th scope="col" class="comm-num">Importe sin impuestos</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (a of d.asientos; track a.employeeCode + a.concepto) {
                        <tr>
                          <td>{{ a.nombre || a.employeeCode }}</td>
                          <td>{{ concepto(a.concepto) }}</td>
                          <td class="comm-num">{{ dinero(a.centavos) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                  <p class="ca-universo">
                    {{ d.asientos.length }} de {{ d.renglonesLeidos }} renglones del recibo.
                    @if (d.copiasDescartadas) {
                      {{ d.copiasDescartadas }} eran copia del mismo recibo y no se contaron dos veces.
                    }
                  </p>
                </section>
              }

              @if (puedeAsentar && !yaEnElLibro()) {
                <div class="ca-acciones">
                  <button pButton type="button" [disabled]="!d.puedeAsentarse || registrando()"
                          [loading]="registrando()" (click)="confirmar(d)">Registrar la semana</button>
                  @if (!d.puedeAsentarse) {
                    <span class="ca-porque">{{ porQueNo(d) }}</span>
                  }
                </div>
              }
            }
          </app-load-state>

          @if (yaEnElLibro()) {
            <section class="ca-envio" aria-labelledby="ca-envio-t">
              <h3 id="ca-envio-t">Envío al fondo</h3>
              @if (errorEnvios(); as e) {
                <p class="ca-r-falla" role="status">{{ e }}</p>
              } @else if (enviosRes.isLoading() && !envios()) {
                <p class="ca-r-frase">Buscando la salida en el banco…</p>
              } @else if (envioAbierto(); as e) {
                <p class="ca-e-frase">{{ fraseDelEnvio(e) }}</p>
                @if (descuento(e); as d) {
                  <p class="ca-e-frase">{{ d }}</p>
                }
                @if (prestamo(e); as p) {
                  <p class="ca-r-nota">{{ p }}</p>
                }

                @if (e.estado === 'propuesto' || e.estado === 'varios_candidatos') {
                  <fieldset class="ca-e-salidas">
                    <legend class="sr-only">Salida del banco que fue el envío</legend>
                    @for (c of e.candidatos; track c.movimientoId) {
                      <label class="ca-e-salida">
                        <p-radiobutton name="ca-salida" [value]="c.movimientoId" [inputId]="'ca-s-' + c.movimientoId"
                                       [ngModel]="elegida()" (ngModelChange)="salidaElegida.set($event)" />
                        <span>{{ salida(c) }}</span>
                      </label>
                    }
                  </fieldset>
                  @if (puedeAsentar) {
                    <div class="ca-acciones">
                      <button pButton type="button" [disabled]="!elegida() || enviando()"
                              [loading]="enviando()" (click)="confirmarEnvio(e)">Registrar envío</button>
                      @if (!elegida()) {
                        <span class="ca-porque">Elige cuál salida fue.</span>
                      }
                    </div>
                  }
                }

                @if (e.estado === 'se_descuenta_todo' && puedeAsentar) {
                  <div class="ca-acciones">
                    <button pButton type="button" [disabled]="enviando()" [loading]="enviando()"
                            (click)="confirmarSinTransferencia(e)">Registrar sin transferencia</button>
                  </div>
                }

                @if (e.envio; as env) {
                  @if (env.reversaPedida && env.motivo) {
                    <p class="ca-r-motivo">
                      <span class="ca-r-rotulo">Por qué se pidió deshacerlo</span>
                      <span class="ca-r-texto">{{ env.motivo }}</span>
                      @if (env.pedidaPor) {
                        <span class="ca-r-quien">Lo pidió {{ env.pedidaPor }}.</span>
                      }
                    </p>
                  }
                  @if (pidiendoMotivoEnvio()) {
                    <div class="ca-r-form">
                      <label for="ca-motivo-envio">Por qué hay que deshacer el envío</label>
                      <textarea pTextarea id="ca-motivo-envio" rows="2" maxlength="300" autofocus
                                [ngModel]="motivoEnvio()" (ngModelChange)="motivoEnvio.set($event)"
                                placeholder="Qué pasó con este envío"></textarea>
                      <div class="ca-acciones">
                        <button pButton type="button" [disabled]="!motivoEnvioListo() || pidiendoEnvio()"
                                [loading]="pidiendoEnvio()" (click)="pedirDeshacerEnvio(e)">Pedir que se deshaga</button>
                        <button pButton type="button" [text]="true" severity="secondary"
                                (click)="cancelarPedidoEnvio()">Cancelar</button>
                        @if (!motivoEnvioListo()) {
                          <span class="ca-porque">Escribe por qué antes de pedirlo.</span>
                        }
                      </div>
                    </div>
                  } @else if (puedePedirEnvio() || puedeFirmarEnvio() || porQueNoFirmoEnvio()) {
                    <div class="ca-acciones">
                      @if (puedePedirEnvio()) {
                        <button pButton type="button" severity="secondary"
                                (click)="pidiendoMotivoEnvio.set(true)">Deshacer envío</button>
                      }
                      @if (puedeFirmarEnvio()) {
                        <button pButton type="button" severity="danger" [disabled]="firmandoEnvio()"
                                [loading]="firmandoEnvio()" (click)="confirmarFirmaEnvio(e)">Firmar y deshacer</button>
                      }
                      @if (porQueNoFirmoEnvio(); as p) {
                        <span class="ca-porque">{{ p }}</span>
                      }
                    </div>
                  }
                }
              } @else {
                <p class="ca-r-frase">Sin dato del envío de esta semana.</p>
              }
            </section>

            <section class="ca-reverso">
              <h3>Deshacer esta semana</h3>

              @if (errorReverso(); as e) {
                <p class="ca-r-falla" role="status">{{ e }}</p>
              } @else if (reversoRes.isLoading() && !reverso()) {
                <p class="ca-r-frase">Viendo qué se puede deshacer…</p>
              } @else if (reverso(); as r) {
                <p class="ca-r-estado">
                  <span class="ca-r-pastilla">{{ estadoDelReverso(r) }}</span>
                  <span class="ca-r-frase">{{ enUnaFrase(r) }}</span>
                </p>

                @if (r.motivo) {
                  <p class="ca-r-motivo">
                    <span class="ca-r-rotulo">Por qué se pidió</span>
                    <span class="ca-r-texto">{{ r.motivo }}</span>
                    @if (r.pedidaPor) {
                      <span class="ca-r-quien">La pidió {{ r.pedidaPor }}.</span>
                    }
                  </p>
                }

                @if (r.estado === 'mixta') {
                  <p class="ca-r-nota">
                    Desde aquí sólo se deshace lo que sigue en el libro. Lo que ya volvió atrás no
                    se toca otra vez.
                  </p>
                }

                @if (pidiendoMotivo()) {
                  <div class="ca-r-form">
                    <label for="ca-motivo">Por qué hay que deshacerla</label>
                    <textarea pTextarea id="ca-motivo" rows="2" maxlength="300" autofocus
                              [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"
                              placeholder="Qué pasó con esta semana"></textarea>
                    <div class="ca-acciones">
                      <button pButton type="button" [disabled]="!motivoListo() || pidiendo()"
                              [loading]="pidiendo()" (click)="pedir(r)">Pedir que se deshaga</button>
                      <button pButton type="button" [text]="true" severity="secondary"
                              (click)="cancelarPedido()">Cancelar</button>
                      @if (!motivoListo()) {
                        <span class="ca-porque">Escribe por qué antes de pedirlo.</span>
                      }
                    </div>
                  </div>
                } @else {
                  <div class="ca-acciones">
                    @if (puedePedir() && !conEnvio()) {
                      <button pButton type="button" severity="secondary"
                              (click)="abrirPedido()">Pedir que se deshaga</button>
                    }
                    @if (puedePedir() && conEnvio()) {
                      <span class="ca-porque">Primero deshaz el envío al fondo.</span>
                    }
                    @if (puedeFirmar()) {
                      <button pButton type="button" severity="danger" [disabled]="firmando()"
                              [loading]="firmando()" (click)="confirmarFirma(r)">Firmar y deshacer</button>
                    }
                    @if (porQueNoFirmo(); as p) {
                      <span class="ca-porque">{{ p }}</span>
                    }
                  </div>
                }

                @if (puedePedir() && !pidiendoMotivo() && !conEnvio()) {
                  <p class="ca-r-nota">Pedirlo no mueve un peso: hace falta que lo firme otra persona.</p>
                }
              }
            </section>
          }
        }
      </app-side-peek>

      <p-toast position="bottom-right" />
      <p-confirmdialog />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .ca-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .ca-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ca-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0;
                padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
                background: var(--warn-soft-bg); color: var(--warn-soft-fg); font-size: var(--fs-sm); }
    .ca-fila { cursor: pointer; }
    .ca-fila:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; }
    .ca-semana { font-weight: var(--fw-medium); color: var(--fg-1); }
    .ca-nota { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .ca-conflictos { margin: 0 0 var(--sp-5); }
    .ca-conflictos h3, .ca-detalle h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .ca-conflictos ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); }
    .ca-conflictos li { display: flex; flex-direction: column; gap: 2px; font-size: var(--fs-sm); }
    .ca-c-quien { font-weight: var(--fw-medium); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .ca-c-motivo { color: var(--bad-fg); }
    .ca-c-pie { margin: var(--sp-3) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .ca-sin-inscribir { margin: 0 0 var(--sp-5); }
    .ca-sin-inscribir h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .ca-si-por-que { margin: 0 0 var(--sp-3); font-size: var(--fs-sm); color: var(--bad-fg); }
    .ca-si-por-que a { color: var(--action); font-weight: var(--fw-medium); white-space: nowrap; }
    .ca-si-por-que a:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .ca-si-lista { margin: 0; padding: 0; list-style: none; font-size: var(--fs-sm); }
    .ca-si-lista li { display: flex; justify-content: space-between; gap: var(--sp-3);
                      padding: var(--sp-1) 0; border-bottom: 1px solid var(--border-color); }
    .ca-si-nombre { color: var(--fg-1); }
    .ca-si-importe { color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ca-tabla { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .ca-tabla th { text-align: left; font-weight: var(--fw-medium); color: var(--text-muted);
                   padding: var(--sp-1) var(--sp-2); border-bottom: 1px solid var(--border-color); }
    .ca-tabla td { padding: var(--sp-1) var(--sp-2); border-bottom: 1px solid var(--border-color); }
    .ca-tabla .comm-num { text-align: right; font-variant-numeric: tabular-nums; }
    .ca-universo { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .ca-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center;
                   margin: var(--sp-5) 0 0; padding-top: var(--sp-3); border-top: 1px solid var(--border-color); }
    .ca-porque { font-size: var(--fs-sm); color: var(--text-muted); }
    .ca-reverso { margin: var(--sp-5) 0 0; padding-top: var(--sp-4); border-top: 1px solid var(--border-color); }
    .ca-reverso h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .ca-r-estado { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: baseline; margin: 0; }
    .ca-r-pastilla { font-size: var(--fs-xs); font-weight: var(--fw-medium); color: var(--fg-1);
                     border: 1px solid var(--border-color); border-radius: var(--r-pill);
                     padding: 2px var(--sp-2); white-space: nowrap; }
    .ca-r-frase { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ca-r-falla { margin: 0; font-size: var(--fs-sm); color: var(--bad-fg); }
    .ca-r-motivo { display: flex; flex-direction: column; gap: 2px; margin: var(--sp-3) 0 0;
                   padding: var(--sp-2) var(--sp-3); border-left: 2px solid var(--border-color);
                   font-size: var(--fs-sm); }
    .ca-r-rotulo { font-size: var(--fs-xs); color: var(--text-muted); }
    .ca-r-texto { color: var(--fg-1); }
    .ca-r-quien { font-size: var(--fs-xs); color: var(--text-muted); }
    .ca-r-nota { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .ca-r-form { display: flex; flex-direction: column; gap: var(--sp-2); margin: var(--sp-3) 0 0; }
    .ca-r-form label { font-size: var(--fs-sm); color: var(--fg-2); }
    .ca-r-form textarea { width: 100%; }
    .ca-r-form .ca-acciones { margin: 0; padding-top: 0; border-top: 0; }
    .ca-envio-celda { color: var(--fg-2); white-space: nowrap; }
    .ca-envio { margin: var(--sp-5) 0 0; padding-top: var(--sp-4); border-top: 1px solid var(--border-color); }
    .ca-envio h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .ca-e-frase { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .ca-e-salidas { margin: var(--sp-3) 0 0; padding: 0; border: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .ca-e-salida { display: flex; gap: var(--sp-2); align-items: center; min-height: 32px; font-size: var(--fs-sm);
                   color: var(--fg-1); font-variant-numeric: tabular-nums; cursor: pointer; }
    @media (pointer: coarse) { .ca-fila td { min-height: 44px; } .ca-e-salida { min-height: 44px; } }
  `],
})
export class RhCajaDeAhorroComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly avisos = inject(MessageService);
  private readonly perms = inject(PermissionsService);
  private readonly auth = inject(AuthService);

  /** Quién puede registrar. Quien no la tiene **no ve el botón**, no lo ve deshabilitado. */
  readonly puedeAsentar = this.perms.has(Permission.HR_CAJA_AHORRO_ASENTAR);
  /** `[CAH.1.3]` Dos llaves distintas, porque la base exige **dos personas** para deshacer. */
  readonly puedeRevertir = this.perms.has(Permission.HR_CAJA_AHORRO_REVERTIR);
  readonly puedeAutorizar = this.perms.has(Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA);

  readonly res = rxResource({ stream: () => this.svc.bandeja() });
  readonly bandeja = computed<BandejaDeSemanasHttp | null>(() => this.res.value() ?? null);
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar las semanas de caja de ahorro') : null;
  });

  readonly abierta = signal<SemanaEnLaBandejaHttp | null>(null);
  readonly registrando = signal(false);
  readonly pidiendo = signal(false);
  readonly firmando = signal(false);
  readonly pidiendoMotivo = signal(false);
  readonly motivo = signal('');

  /**
   * La fila de la semana abierta, **tomada de la bandeja recién leída**.
   *
   * ⛔ La fila sobre la que se hizo clic queda vieja en cuanto se registra la semana: diría
   * `asentados: 0` y el bloque de deshacer no aparecería hasta volver a entrar.
   */
  readonly semanaAbierta = computed<SemanaEnLaBandejaHttp | null>(() => {
    const a = this.abierta();
    const todas = this.semanas();                     // se lee SIEMPRE: si no, no recalcula
    if (!a) return null;
    return todas.find((s) => s.semana === a.semana) ?? a;
  });

  /** Sólo una semana que ya tiene movimientos en el libro se puede deshacer. */
  readonly yaEnElLibro = computed(() => (this.semanaAbierta()?.asentados ?? 0) > 0);

  readonly detalleRes = rxResource({
    params: () => this.abierta()?.semana ?? undefined,
    stream: ({ params }) => this.svc.semana(params as string),
  });
  readonly detalle = computed<SemanaDeAhorroHttp | null>(() => this.detalleRes.value() ?? null);
  /**
   * `[CAH.1.2b]` A quién le descontó el recibo sin estar inscrito. ⛔ Con alguien aquí la semana no
   * entra: el servidor la rechaza entera. `?? []` porque una API anterior a `CAH.1.2b` no lo manda.
   */
  readonly sinInscribir = computed(() => this.detalle()?.sinInscribir ?? []);
  readonly errorDetalle = computed(() => {
    const e = this.detalleRes.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar el detalle de la semana') : null;
  });

  /** La más nueva primero: es la que se viene a registrar. El servidor ya las ordena así. */
  readonly semanas = computed(() => this.bandeja()?.semanas ?? []);

  /**
   * `[CAH.1.3]` En qué estado está el reverso. **Sólo se pide para semanas que están en el
   * libro**: para el resto la respuesta es siempre `sin_asentar` y sería una consulta de más
   * sobre una lectura que ya tarda ~490 ms.
   */
  readonly reversoRes = rxResource({
    params: () => (this.yaEnElLibro() ? this.semanaAbierta()!.semana : undefined),
    stream: ({ params }) => this.svc.reverso(params as string),
  });
  readonly reverso = computed<ReversoDeSemanaHttp | null>(() => this.reversoRes.value() ?? null);
  readonly errorReverso = computed(() => {
    const e = this.reversoRes.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'ver qué se puede deshacer') : null;
  });

  /** El nombre de usuario de quien está mirando: con él se sabe si pidió la reversa. */
  readonly yo = computed(() => this.auth.user()?.username ?? null);

  readonly puedePedir = computed(() => puedePedirse(this.reverso(), this.puedeRevertir));
  readonly puedeFirmar = computed(() => puedeFirmarse(this.reverso(), this.puedeAutorizar, this.yo()));
  readonly porQueNoFirmo = computed(() => porQueNoFirmo(this.reverso(), this.puedeAutorizar, this.yo()));
  readonly motivoListo = computed(() => this.motivo().trim().length > 0);

  readonly aviso = computed(() => avisoDeDatoViejo(this.bandeja()));

  // ── `[CAH.1.1b]` El envío al fondo ───────────────────────────────────────────────────────

  /**
   * Los envíos se leen **sólo si hay alguna semana registrada** en la ventana: sin eso no hay nada
   * que enviar, y es una consulta de más.
   */
  readonly enviosRes = rxResource({
    params: () => (this.semanas().some((s) => s.asentados > 0) ? 'si' : undefined),
    stream: () => this.svc.envios(),
  });
  readonly envios = computed<BandejaDeEnviosHttp | null>(() => (this.enviosRes.hasValue() ? this.enviosRes.value() ?? null : null));
  readonly errorEnvios = computed(() => {
    const e = this.enviosRes.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'buscar el envío al fondo') : null;
  });
  private readonly enviosPorSemana = computed(() => new Map((this.envios()?.semanas ?? []).map((e) => [e.semana, e] as const)));

  /** El envío de la semana abierta. */
  readonly envioAbierto = computed<EnvioDeLaSemanaHttp | null>(() => {
    const porSemana = this.enviosPorSemana();          // se lee SIEMPRE: si no, no recalcula
    const a = this.semanaAbierta();
    return a ? porSemana.get(a.semana) ?? null : null;
  });
  /** ⛔ Con el envío vivo, deshacer la semana no se ofrece: el servidor la rechazaría. */
  readonly conEnvio = computed(() => !!this.envioAbierto()?.envio);

  /** La salida que eligió la persona; si no eligió, la que la Suite propone (sólo cuando hay una). */
  readonly salidaElegida = signal<string | null>(null);
  readonly elegida = computed(() => this.salidaElegida() ?? salidaPropuesta(this.envioAbierto()));
  readonly enviando = signal(false);
  readonly pidiendoEnvio = signal(false);
  readonly firmandoEnvio = signal(false);
  readonly pidiendoMotivoEnvio = signal(false);
  readonly motivoEnvio = signal('');
  readonly motivoEnvioListo = computed(() => this.motivoEnvio().trim().length > 0);

  readonly puedePedirEnvio = computed(() => puedePedirDeshacerEnvio(this.envioAbierto(), this.puedeRevertir));
  readonly puedeFirmarEnvio = computed(() => puedeFirmarDeshacerEnvio(this.envioAbierto(), this.puedeAutorizar, this.yo()));
  readonly porQueNoFirmoEnvio = computed(() => porQueNoFirmoElEnvio(this.envioAbierto(), this.puedeAutorizar, this.yo()));

  readonly kpis = computed<MetricStripItem[]>(() => {
    const s = this.semanas();
    if (!this.bandeja()) return [];
    const pendientes = s.filter(estaPendiente);
    const detenidas = s.filter((x) => x.estado === 'detenida').length;
    let falta = 0n;
    for (const p of pendientes) {
      try { falta += BigInt(p.ahorro) + BigInt(p.prestamo); } catch { /* un importe ilegible no se suma */ }
    }
    return [
      { label: 'Por registrar', value: pendientes.length, format: 'number',
        sub: pendientes.length === 1 ? 'semana' : 'semanas' },
      { label: 'Detenidas', value: detenidas, format: 'number',
        tone: detenidas ? 'bad' : 'default', sub: 'hay que mirarlas antes' },
      { label: 'Falta registrar', value: pesos(falta.toString()), sub: 'sin impuestos · de lo que ya llegó' },
      ...this.cifraDelEnvio(),
    ];
  });

  /**
   * `[CAH.1.1b]` Cuántas semanas registradas esperan su envío. ⛔ Si la lectura falló se dice
   * «Sin dato», nunca un cero; sin semanas registradas, la cifra no sale.
   */
  private cifraDelEnvio(): MetricStripItem[] {
    if (!this.semanas().some((s) => s.asentados > 0)) return [];
    const b = this.envios();
    if (!b) {
      return this.errorEnvios() ? [{ label: 'Esperan su envío', value: 'Sin dato', sub: 'semanas registradas' }] : [];
    }
    const enLaVentana = new Set(this.semanas().map((s) => s.semana));
    const n = b.semanas.filter((e) => enLaVentana.has(e.semana) && esperaSuEnvio(e, b)).length;
    const cifras: MetricStripItem[] = [{ label: 'Esperan su envío', value: n, format: 'number', sub: n === 1 ? 'semana registrada' : 'semanas registradas' }];
    // `[CAH.1.4f]` Lo que el fondo le debe a la empresa se descuenta de los envíos: sólo se dice si hay.
    let deuda = 0n;
    try { deuda = BigInt(b.deudaDelFondoMinor ?? '0'); } catch { /* ilegible: no se dice */ }
    if (deuda > 0n) cifras.push({ label: 'El fondo le debe a la empresa', value: pesos(deuda.toString()), sub: 'por préstamos · se descuenta del envío' });
    return cifras;
  }

  /** ⛔ Un vacío no se explica igual si el dato dejó de llegar que si nadie ahorró. */
  readonly pistaDelVacio = computed(() => {
    const b = this.bandeja();
    if (b && !b.ultimaSemanaConDato) return 'El recibo de nómina todavía no trae caja de ahorro.';
    return 'Ninguna semana de esta ventana tiene renglones de caja de ahorro.';
  });

  readonly subtitulo = computed(() => {
    const d = this.detalle();
    if (!d) return null;
    const n = new Set(d.asientos.map((a) => a.employeeCode)).size;
    return `${n} ${n === 1 ? 'persona' : 'personas'}`;
  });

  enPalabras(s: string): string { return semanaEnPalabras(s); }
  envioDeFila(s: SemanaEnLaBandejaHttp): string {
    return s.asentados > 0 ? envioDeLaFila(this.enviosPorSemana().get(s.semana), this.envios()) : '—';
  }
  fraseDelEnvio(e: EnvioDeLaSemanaHttp): string { return envioEnUnaFrase(e, this.envios() as BandejaDeEnviosHttp); }
  descuento(e: EnvioDeLaSemanaHttp): string | null { return descuentoDeLaSemana(e); }
  prestamo(e: EnvioDeLaSemanaHttp): string | null { return prestamoDeLaSemana(e); }
  salida(c: EnvioDeLaSemanaHttp['candidatos'][number]): string { return salidaEnPalabras(c); }
  dinero(c: string): string { return pesos(c); }
  concepto(c: string): string { return conceptoDeAhorroEnPalabras(c); }
  estado(s: SemanaEnLaBandejaHttp): string { return estadoDeSemanaEnPalabras(s.estado); }
  estadoDelReverso(r: ReversoDeSemanaHttp): string { return estadoDelReversoEnPalabras(r.estado); }
  enUnaFrase(r: ReversoDeSemanaHttp): string { return reversoEnUnaFrase(r); }

  /** El estado se dice con palabra **y** color; nunca sólo con color. */
  severidad(s: SemanaEnLaBandejaHttp): 'success' | 'danger' | 'warn' | 'info' {
    switch (s.estado) {
      case 'detenida': return 'danger';
      case 'asentada': return 'success';
      case 'parcial': return 'warn';
      default: return 'info';
    }
  }

  /** Por qué el botón está apagado, en palabras: un botón apagado sin razón es un callejón. */
  porQueNo(d: SemanaDeAhorroHttp): string {
    if (d.conflictos.length) return 'Primero hay que resolver lo que la detiene.';
    if (d.sinInscribir?.length) return 'Primero hay que inscribirlas en Socios.';
    if (!d.asientos.length) return 'No hay nada que registrar en esta semana.';
    return 'Ya está registrada.';
  }

  abrir(s: SemanaEnLaBandejaHttp): void {
    this.abierta.set(s);
    this.cancelarPedido();                   // ⛔ el motivo de una semana no vale para otra
    this.cancelarPedidoEnvio();
    this.salidaElegida.set(null);            // ⛔ la salida elegida para una semana no vale para otra
  }

  cerrar(abierto: boolean): void {
    if (abierto) return;
    this.abierta.set(null);
    this.cancelarPedido();                   // un motivo a medio escribir no sobrevive al cierre
    this.cancelarPedidoEnvio();
    this.salidaElegida.set(null);
  }

  /**
   * ⛔ Se confirma **antes**, y el texto dice lo que de verdad pasa.
   *
   * Hasta `[CAH.1.3]` decía «no se puede deshacer desde aquí», y con el reverso construido eso
   * pasó a ser **falso**. Ahora dice lo que cuesta deshacerlo, que es la verdad del acto: dos
   * firmas de dos personas distintas, porque la base no acepta menos.
   */
  confirmar(d: SemanaDeAhorroHttp): void {
    const n = d.asientos.length;
    this.confirmacion.confirm({
      header: 'Registrar la semana',
      message: `Van al libro ${n} ${n === 1 ? 'movimiento' : 'movimientos'} por ` +
        `${pesos((BigInt(d.totales.ahorro) + BigInt(d.totales.prestamo)).toString())}. ` +
        'Deshacerlo después pide dos firmas de dos personas distintas.',
      acceptLabel: 'Registrar',
      rejectLabel: 'Cancelar',
      accept: () => this.registrar(d.semana),
    });
  }

  private registrar(semana: string): void {
    if (this.registrando()) return;          // el doble clic no repite
    this.registrando.set(true);
    this.svc.registrar(semana).subscribe({
      next: (r) => {
        this.registrando.set(false);
        this.avisos.add({
          severity: 'success', summary: 'Semana registrada',
          detail: r.yaEstaban
            ? `${r.asentados} movimientos; ${r.yaEstaban} ya estaban en el libro.`
            : `${r.asentados} movimientos en el libro.`,
        });
        this.detalleRes.reload();
        this.res.reload();
        this.reversoRes.reload();      // ya está en el libro: desde ahora se puede deshacer
        this.enviosRes.reload();       // `[CAH.1.1b]` y desde ahora espera su envío
      },
      error: (e: HttpErrorResponse) => {
        this.registrando.set(false);
        this.avisos.add({
          severity: 'error', summary: 'No se registró',
          detail: motivoHttp(e, 'registrar la semana'),
        });
      },
    });
  }

  // ── `[CAH.1.3]` Deshacer ────────────────────────────────────────────────────────────────

  abrirPedido(): void { this.pidiendoMotivo.set(true); }

  cancelarPedido(): void {
    this.pidiendoMotivo.set(false);
    this.motivo.set('');
  }

  /**
   * Pide que se deshaga. ⭐ **No revierte nada**: deja una solicitud por movimiento, y el aviso
   * lo dice, porque un «listo» a secas se leería como que el dinero ya volvió.
   */
  pedir(r: ReversoDeSemanaHttp): void {
    if (this.pidiendo() || !this.motivoListo()) return;     // el doble clic no pide dos veces
    this.pidiendo.set(true);
    this.svc.pedirReversa(r.semana, this.motivo().trim()).subscribe({
      next: (res) => {
        this.pidiendo.set(false);
        this.cancelarPedido();
        this.avisos.add({
          severity: 'success', summary: 'Pedido, falta la firma',
          detail: res.yaEstaban
            ? `${res.pedidas} movimientos esperan firma; ${res.yaEstaban} ya la esperaban.`
            : `${res.pedidas} movimientos esperan la firma de otra persona.`,
        });
        this.reversoRes.reload();
      },
      error: (e: HttpErrorResponse) => {
        this.pidiendo.set(false);
        this.avisos.add({
          severity: 'error', summary: 'No se pidió',
          detail: motivoHttp(e, 'pedir que se deshaga la semana'),
        });
      },
    });
  }

  /**
   * ⛔ Firmar **sí mueve dinero**: escribe el asiento contrario de cada movimiento. Por eso se
   * confirma antes y el texto dice cuánto vuelve atrás, no sólo cuántos renglones.
   */
  confirmarFirma(r: ReversoDeSemanaHttp): void {
    const n = r.porAutorizar;
    this.confirmacion.confirm({
      header: 'Firmar y deshacer',
      message: `Vuelven atrás ${n} ${n === 1 ? 'movimiento' : 'movimientos'} por ` +
        `${pesos(r.centavosPorRevertir)}. Queda escrito en el libro con tu firma y la de quien lo pidió.`,
      acceptLabel: 'Firmar y deshacer',
      rejectLabel: 'Cancelar',
      accept: () => this.firmar(r.semana),
    });
  }

  private firmar(semana: string): void {
    if (this.firmando()) return;                            // el doble clic no firma dos veces
    this.firmando.set(true);
    this.svc.firmarReversa(semana).subscribe({
      next: (res) => {
        this.firmando.set(false);
        this.avisos.add({
          severity: 'success', summary: 'Semana deshecha',
          detail: `${res.autorizadas} movimientos volvieron atrás en el libro.`,
        });
        this.reversoRes.reload();
        this.enviosRes.reload();       // `[CAH.1.1b]` deshecha, ya no espera envío
        this.detalleRes.reload();
        this.res.reload();
      },
      error: (e: HttpErrorResponse) => {
        this.firmando.set(false);
        this.avisos.add({
          severity: 'error', summary: 'No se deshizo',
          detail: motivoHttp(e, 'firmar que se deshaga la semana'),
        });
      },
    });
  }

  // ── `[CAH.1.1b]` El envío al fondo ───────────────────────────────────────────────────────

  /**
   * ⛔ Registrar el envío mueve el libro: el fondo deja de deber lo enviado. Se confirma antes,
   * diciendo qué salida y cuánto, y lo que cuesta deshacerlo.
   */
  confirmarEnvio(e: EnvioDeLaSemanaHttp): void {
    const id = this.elegida();
    const c = e.candidatos.find((x) => x.movimientoId === id);
    if (!c) return;
    this.confirmacion.confirm({
      header: 'Registrar envío',
      message: `La semana queda enviada al fondo con la salida del ${salidaEnPalabras(c)}. ` +
        (BigInt(c.reembolsoMinor ?? '0') > 0n
          ? `Los ${pesos(c.reembolsoMinor)} que no salieron del banco se descuentan de lo que el fondo le debe a la empresa. `
          : '') +
        'Deshacerlo después pide dos firmas de dos personas distintas.',
      acceptLabel: 'Registrar',
      rejectLabel: 'Cancelar',
      accept: () => this.registrarEnvio(e.semana, c.movimientoId),
    });
  }

  /**
   * `[CAH.1.4f]` La deuda del fondo cubre todo el ahorro: la semana se registra sin salida del banco.
   * Se confirma diciendo el importe, porque no hay un movimiento del banco que lo atestigüe.
   */
  confirmarSinTransferencia(e: EnvioDeLaSemanaHttp): void {
    this.confirmacion.confirm({
      header: 'Registrar sin transferencia',
      message: `No sale nada del banco: los ${pesos(e.ahorroMinor)} de esta semana se descuentan de lo que el fondo le debe a la empresa. ` +
        'Deshacerlo después pide dos firmas de dos personas distintas.',
      acceptLabel: 'Registrar',
      rejectLabel: 'Cancelar',
      accept: () => this.registrarEnvio(e.semana, null),
    });
  }

  /** `movimiento` nulo = sin transferencia (`[CAH.1.4f]`). */
  private registrarEnvio(semana: string, movimiento: string | null): void {
    if (this.enviando()) return;             // el doble clic no repite
    this.enviando.set(true);
    const pedido = movimiento === null
      ? this.svc.registrarEnvioSinTransferencia(semana)
      : this.svc.registrarEnvio(semana, movimiento);
    pedido.subscribe({
      next: (r) => {
        this.enviando.set(false);
        this.salidaElegida.set(null);
        this.avisos.add({
          severity: 'success', summary: 'Envío registrado',
          detail: r.nuevo ? 'La semana ya está enviada al fondo.'
            : movimiento === null ? 'Ya estaba registrada sin transferencia.' : 'Ya estaba registrado con esa salida.',
        });
        this.enviosRes.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.enviando.set(false);
        this.avisos.add({ severity: 'error', summary: 'No se registró el envío', detail: motivoHttp(err, 'registrar el envío') });
        this.enviosRes.reload();             // otra persona pudo usar esa salida: la lista se refresca
      },
    });
  }

  cancelarPedidoEnvio(): void {
    this.pidiendoMotivoEnvio.set(false);
    this.motivoEnvio.set('');
  }

  /** Pide deshacer el envío. ⭐ No mueve nada: el aviso lo dice. */
  pedirDeshacerEnvio(e: EnvioDeLaSemanaHttp): void {
    if (this.pidiendoEnvio() || !this.motivoEnvioListo()) return;
    this.pidiendoEnvio.set(true);
    this.svc.pedirReversaDeEnvio(e.semana, this.motivoEnvio().trim()).subscribe({
      next: () => {
        this.pidiendoEnvio.set(false);
        this.cancelarPedidoEnvio();
        this.avisos.add({ severity: 'success', summary: 'Pedido, falta la firma', detail: 'El envío espera la firma de otra persona.' });
        this.enviosRes.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.pidiendoEnvio.set(false);
        this.avisos.add({ severity: 'error', summary: 'No se pidió', detail: motivoHttp(err, 'pedir que se deshaga el envío') });
      },
    });
  }

  /** ⛔ Firmar sí mueve el libro: el fondo vuelve a deber la semana. Se confirma antes. */
  confirmarFirmaEnvio(e: EnvioDeLaSemanaHttp): void {
    this.confirmacion.confirm({
      header: 'Firmar y deshacer',
      message: `El envío de ${pesos(e.envio?.centavos ?? e.ahorroMinor)} vuelve atrás y el fondo vuelve a deber esta semana. ` +
        'Queda escrito en el libro con tu firma y la de quien lo pidió.',
      acceptLabel: 'Firmar y deshacer',
      rejectLabel: 'Cancelar',
      accept: () => this.firmarDeshacerEnvio(e.semana),
    });
  }

  private firmarDeshacerEnvio(semana: string): void {
    if (this.firmandoEnvio()) return;
    this.firmandoEnvio.set(true);
    this.svc.firmarReversaDeEnvio(semana).subscribe({
      next: () => {
        this.firmandoEnvio.set(false);
        this.avisos.add({ severity: 'success', summary: 'Envío deshecho', detail: 'La semana vuelve a esperar su envío.' });
        this.enviosRes.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.firmandoEnvio.set(false);
        this.avisos.add({ severity: 'error', summary: 'No se deshizo', detail: motivoHttp(err, 'firmar que se deshaga el envío') });
      },
    });
  }

}
