import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { AutoCompleteModule, type AutoCompleteCompleteEvent } from 'primeng/autocomplete';
import {
  DIAS_SEMANA_ISO, ETIQUETA_ORIGEN_VISITA, ETIQUETA_TIPO_REUNION, LIMITES_VISITA, TIPOS_REUNION, huecoEnPalabras,
  type HorarioOfrecido, type HuecosVisita, type ListaVisitas, type OfertaVisita, type OrigenVisita, type PersonaCitas, type ProveedorCitas,
  type RangoVisitas, type TipoReunion,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { AuthService } from '../../../core/services/auth.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CitasProveedoresService } from '../citas-proveedores.service';
import { VisitasProveedoresService } from '../visitas-proveedores.service';
import { diaLargo, fechaIso, HORAS, relativo } from '../citas-proveedores';
import { fechaMx, ptDialogoTactil } from '../acuerdos-proveedores';
import { avisoDeInvitacion } from '../invitacion-reunion';
import {
  etiquetaOferta, faltaParaOfrecer, horarioCorto, horarioEnPalabras, respuestaVisitas, SEVERIDAD_OFERTA, type PedidoDeVisita,
} from '../visitas-proveedores';

type ProveedorElegido = { code: string; name: string | null; etiqueta: string };
type RangoEditable = { weekday: number; start_time: string; end_time: string };

/**
 * `[PQ.3.13]` Compras › Proveedores › Citas › **Visitas por WhatsApp** (anexo C §10.4 y §10.25; DC20, DC21, DC57–DC60).
 *
 * Diseño, por escrito ANTES de la plantilla (skill `diseno` §0a/§0b):
 *  1. **Propósito.** Contesta UNA pregunta: «¿qué visitas esperan respuesta del proveedor?». El acto que cierra: marcar
 *     el horario que eligió el ejecutivo (queda agendada en Citas).
 *  2. **Quién entra.** Quien agenda Citas (15 personas, 7 puestos); Dirección consulta. Uso medido el 2026-12-01: Citas
 *     4 días, 9 reuniones, todas de Gerencia de compras; 0 visitas coordinadas desde la Suite.
 *  3. **El estado real.** 0 horarios de visita y 0 ofertas: la primera barrera es declarar el horario. Por eso la línea
 *     de «Tu horario de visitas» va arriba, con su botón.
 *  4. **Nivel 0.** La respuesta (cuántas esperan, cuántas se vencieron), mi horario en una línea y dos botones: «Ofrecer
 *     horarios» (el proveedor pidió) y «Pedir visita» (Mega Dulces, con motivo). La lista: proveedor, quién la pidió, los
 *     tres horarios con «Eligió este», cuándo se mandó y a quién.
 *  5. **Qué no ve.** El mensaje entero (se ve al prepararlo y al abrir WhatsApp), montos, contactos de cobranza.
 *  6. **Desglose.** Cada oferta → «Abrir WhatsApp» con el mismo mensaje; la agendada → su reunión en Citas.
 *  7. **Accesibilidad.** Los horarios en palabras (día y horas), cada botón dice qué horario marca; 44 px al dedo; todo
 *     con teclado; el color sólo acompaña.
 *  8. **Ligas.** Desde Revisión y desde un acuerdo, «Pedir visita» llega aquí con el proveedor (y el motivo) puestos; al
 *     elegir, la visita se abre en Citas.
 *  9. **¿Le toca?** Sí (DC34: las visitas por WhatsApp van en Citas). La Suite NO lee la respuesta del proveedor: la persona
 *     marca la que eligió. La invitación por correo es PQ.3.12 (en espera, DC42).
 * 10. **Aceptación.** Sin horario no se inventan huecos (se dice); un horario ofrecido no se ofrece dos veces (DC57).
 *
 * Jerarquía (§Q.5): primario = la respuesta y el proveedor; secundario = los horarios y quién la pidió; terciario = tipo,
 * quién recibe y cuándo se mandó.
 */
@Component({
  selector: 'app-visitas-whatsapp',
  standalone: true,
  imports: [
    FormsModule, ButtonModule, TableModule, TagModule, DialogModule, InputTextModule, SelectModule, TextareaModule, AutoCompleteModule,
    LoadStateComponent, FreshnessPillComponent, SegmentedComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="vw">
      <!-- La respuesta SÓLO con la lista leída: cargando o con error no se dibuja un cero. -->
      @if (datos() && !error()) {
        <p class="vw-respuesta" role="status">{{ respuesta() }}</p>
        <!-- El horario sólo a quien recibe visitas (quien agenda): a Dirección, que consulta, no le dice nada. -->
        @if (puedeAgendar()) {
          <p class="vw-horario">
            @if (miHorario(); as h) { <span>Tu horario de visitas: {{ h }}.</span> }
            @else { <span>No tienes horario de visitas: sin él no se pueden ofrecer horarios.</span> }
            <button pButton type="button" class="p-button-sm p-button-text" (click)="abrirHorario()">
              <span class="p-button-label">{{ miHorario() ? 'Cambiar mi horario' : 'Declarar mi horario' }}</span>
            </button>
          </p>
        }
      }

      <div class="vw-barra">
        @if (puedeAgendar()) {
          <button pButton type="button" class="p-button-sm" (click)="abrirOferta('supplier')"><span class="p-button-label">Ofrecer horarios</span></button>
          <button pButton type="button" class="p-button-sm p-button-outlined" (click)="abrirOferta('mega_dulces')"><span class="p-button-label">Pedir visita</span></button>
        }
        <app-freshness-pill measures="fetch" [since]="cargadoEn()" />
      </div>

      @if (errorAccion()) { <p class="vw-error" role="alert">{{ errorAccion() }}</p> }
      @if (aviso()) { <p class="vw-aviso" role="status">{{ aviso() }}</p> }

      <app-load-state class="dt-scope" [loading]="cargando()" [error]="error()" [isEmpty]="vacio()" [skeletonRows]="4"
                      emptyIcon="pi-whatsapp" emptyTitle="Ninguna visita espera respuesta"
                      emptyHint="Cuando un proveedor pida visita, «Ofrecer horarios» le manda por WhatsApp tus tres primeros horarios libres. Si Mega Dulces necesita que venga, «Pedir visita»."
                      (retry)="cargar()">
        <p-table [value]="esperando()" dataKey="id" class="vw-table dt-stack surf-table surf-table--plain" size="small" [tableStyle]="{ 'min-width': '52rem' }">
          <ng-template #header>
            <tr>
              <th>Proveedor</th>
              <th>Quién la pidió</th>
              <th>Horarios ofrecidos</th>
              <th>Se mandó</th>
              <th><span class="vw-sr">Acciones</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-o>
            <tr>
              <td role="cell" data-label="Proveedor">
                <div class="vw-celda">
                  <span class="vw-prov">{{ proveedor(o) }}</span>
                  <span class="vw-sub">{{ tipo(o.kind) }} · recibe {{ o.host.nombre }}</span>
                  <p-tag [value]="etiqueta(o.situacion)" [severity]="sev(o.situacion)" />
                </div>
              </td>
              <td role="cell" data-label="Quién la pidió">
                <div class="vw-celda">
                  <span>{{ origen(o.origin) }}</span>
                  @if (o.reason) { <span class="vw-sub vw-motivo">{{ o.reason }}</span> }
                </div>
              </td>
              <td role="cell" data-label="Horarios ofrecidos">
                <ul class="vw-horarios">
                  @for (h of o.horarios; track h.id) {
                    <li [class.vw-paso]="h.paso">
                      <span>{{ corto(h) }}</span>
                      @if (h.paso) { <span class="vw-sub">ya pasó</span> }
                      @else if (puedeAgendar()) {
                        <button pButton type="button" class="p-button-sm p-button-text" (click)="elegir(o, h)" [disabled]="guardando()"
                                [attr.aria-label]="'Eligió el ' + largo(h) + ': agendar la visita con ' + proveedor(o)">
                          <span class="p-button-label">Eligió este</span>
                        </button>
                      }
                    </li>
                  }
                </ul>
              </td>
              <td role="cell" data-label="Se mandó">
                <div class="vw-celda">
                  <span>{{ cuando(o.created_at) }}</span>
                  <span class="vw-sub">a {{ o.executive_name }}{{ o.created_by ? ', por ' + o.created_by : '' }}</span>
                </div>
              </td>
              <td role="cell" data-label="Acciones">
                <div class="vw-acc">
                  <a pButton class="p-button-sm p-button-outlined" [href]="o.whatsapp_url" target="_blank" rel="noopener"
                     [attr.aria-label]="'Abrir WhatsApp con el mensaje para ' + o.executive_name"><span class="p-button-label">Abrir WhatsApp</span></a>
                  @if (puedeAgendar()) {
                    <button pButton type="button" class="p-button-sm p-button-text vw-btn-bad" (click)="abrirCancelar(o)"
                            [attr.aria-label]="'Cancelar la oferta a ' + proveedor(o)"><span class="p-button-label">Cancelar</span></button>
                  }
                </div>
              </td>
            </tr>
          </ng-template>
        </p-table>
      </app-load-state>

      @if (datos(); as d) {
        @if (d.recientes.ofertas.length) {
          <h3 class="vw-h">Cerradas hace poco</h3>
          <ul class="vw-cerradas">
            @for (o of d.recientes.ofertas; track o.id) {
              <li>
                <span class="vw-prov">{{ proveedor(o) }}</span>
                <p-tag [value]="etiqueta(o.situacion)" [severity]="sev(o.situacion)" />
                <span class="vw-sub">{{ cerrada(o) }}</span>
                <!-- Un botón, no un enlace: ya estamos en Citas, y un enlace a la misma página no la vuelve a leer. -->
                @if (o.meeting_id; as m) {
                  <button pButton type="button" class="p-button-sm p-button-text" (click)="verVisita.emit(m)"
                          [attr.aria-label]="'Ver la visita con ' + proveedor(o)"><span class="p-button-label">Ver la visita</span></button>
                }
              </li>
            }
          </ul>
          @if (d.recientes.total > d.recientes.ofertas.length) {
            <p class="vw-nota">Se ven las {{ d.recientes.ofertas.length }} cerradas más recientes de {{ d.recientes.total }}.</p>
          }
        }
      }
    </div>

    <!-- ===== Ofrecer horarios / pedir visita ===== -->
    <p-dialog [visible]="dlgOferta()" (visibleChange)="dlgOferta.set($event)" [modal]="true" [draggable]="false" [style]="{ width: 'min(42rem, 96vw)' }"
              [header]="fOrigin === 'mega_dulces' ? 'Pedir visita' : 'Ofrecer horarios'" [pt]="ptDialogo">
      @if (hecha(); as o) {
        <div class="vw-form">
          <p>Listo: los horarios quedaron apartados para {{ proveedor(o) }} hasta que el ejecutivo conteste.</p>
          <pre class="vw-mensaje" aria-label="Mensaje para el ejecutivo">{{ o.mensaje }}</pre>
          @if (!o.executive_whatsapp) { <p class="vw-nota">Sin el WhatsApp del ejecutivo: WhatsApp te deja elegir el chat.</p> }
          <p class="vw-nota">Cuando conteste, marca aquí el horario que eligió: la visita queda agendada en Citas.</p>
        </div>
        <ng-template #footer>
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="copiar(o.mensaje)"><span class="p-button-label">Copiar mensaje</span></button>
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="dlgOferta.set(false)"><span class="p-button-label">Cerrar</span></button>
          <a pButton [href]="o.whatsapp_url" target="_blank" rel="noopener"><span class="p-button-label">Abrir WhatsApp</span></a>
        </ng-template>
      } @else {
        <div class="vw-form">
          <p class="vw-sub">{{ fOrigin === 'mega_dulces'
            ? 'Mega Dulces necesita que el proveedor venga: escribe para qué y se le ofrecen los primeros horarios libres de quien recibe.'
            : 'El proveedor pidió visita: se le ofrecen los primeros horarios libres de quien recibe (su horario de visitas menos sus reuniones).' }}</p>
          <label class="vw-label" for="vw-prov">Proveedor</label>
          <p-autocomplete inputId="vw-prov" [(ngModel)]="fProveedor" [suggestions]="sugerencias()" (completeMethod)="buscarProveedor($event)"
                          (onSelect)="elegirProveedor()" optionLabel="etiqueta" [forceSelection]="true" [minQueryLength]="2" [delay]="250"
                          appendTo="body" [fluid]="true" placeholder="Nombre o clave del proveedor" [showEmptyMessage]="true"
                          emptyMessage="Nada coincide en el catálogo de proveedores" />
          <span class="vw-label" id="vw-tipo-l">Tipo de visita</span>
          <app-segmented [options]="opcionesTipo" [value]="fTipo" (valueChange)="cambiarTipo($event)" ariaLabel="Tipo de visita" />
          @if (fTipo === 'work_plan') {
            <label class="vw-label" for="vw-anio">Año del plan</label>
            <p-select inputId="vw-anio" [options]="anios()" [(ngModel)]="fAnio" placeholder="Elige el año" appendTo="body" />
          }
          <label class="vw-label" for="vw-host">Quién recibe</label>
          <p-select inputId="vw-host" [options]="personasOpciones()" [(ngModel)]="fHost" (onChange)="cargarHuecos()" optionLabel="label" optionValue="value"
                    appendTo="body" [filter]="true" placeholder="Elige quién recibe" />

          <fieldset class="vw-grupo">
            <legend>El ejecutivo del proveedor</legend>
            <label class="vw-label" for="vw-ej">Nombre</label>
            <input pInputText id="vw-ej" [(ngModel)]="fEjecutivo" [maxlength]="limites.nombre" autocomplete="off" />
            <label class="vw-label" for="vw-wa">WhatsApp</label>
            <input pInputText id="vw-wa" [(ngModel)]="fWhatsapp" inputmode="tel" placeholder="10 dígitos" autocomplete="off" />
            @if (telefonosKepler(); as t) {
              @if (t.length) { <p class="vw-nota">En la ficha de Kepler: {{ t.join(' · ') }}. No sabemos si es del ejecutivo o del conmutador.</p> }
            } @else if (contactoNoLeido()) {
              <p class="vw-nota">No se pudo leer la ficha del proveedor en Kepler.</p>
            }
          </fieldset>

          <label class="vw-label" for="vw-motivo">{{ fOrigin === 'mega_dulces' ? 'Para qué necesitamos que venga' : 'Qué quiere tratar (opcional)' }}</label>
          <textarea pTextarea id="vw-motivo" rows="2" [(ngModel)]="fMotivo" [maxlength]="limites.motivo"></textarea>

          <div class="vw-huecos" aria-live="polite">
            <span class="vw-label">Se le ofrecerán</span>
            @if (huecos(); as h) {
              @if (h.huecos.length) {
                <ol>@for (x of h.huecos; track x.date + x.start_time) { <li>{{ palabras(x) }}</li> }</ol>
              }
              @if (h.falta) { <p class="vw-nota">{{ h.falta }}</p> }
              @if (!h.huecos.length && h.host.user_id === yo() && puedeAgendar()) {
                <button pButton type="button" class="p-button-sm p-button-outlined" (click)="abrirHorario()"><span class="p-button-label">Declarar mi horario</span></button>
              }
            } @else if (errorHuecos()) {
              <p class="vw-error" role="alert">{{ errorHuecos() }}</p>
            } @else {
              <p class="vw-nota">Buscando los horarios libres…</p>
            }
          </div>
          @if (falta(); as f) { <p class="vw-nota" role="status">{{ f }}</p> }
          @if (errorDlg()) { <p class="vw-error" role="alert">{{ errorDlg() }}</p> }
        </div>
        <ng-template #footer>
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="dlgOferta.set(false)"><span class="p-button-label">Cerrar sin guardar</span></button>
          <button pButton type="button" (click)="guardarOferta()" [disabled]="!!falta() || guardando()">
            <span class="p-button-label">{{ guardando() ? 'Guardando…' : 'Apartar y preparar el mensaje' }}</span>
          </button>
        </ng-template>
      }
    </p-dialog>

    <!-- ===== Mi horario de visitas ===== -->
    <p-dialog [visible]="dlgHorario()" (visibleChange)="dlgHorario.set($event)" [modal]="true" [draggable]="false" [style]="{ width: 'min(36rem, 96vw)' }"
              header="Mi horario de visitas" [pt]="ptDialogo">
      <div class="vw-form">
        <p class="vw-sub">Los días y las horas en que recibes visitas. Los horarios que se ofrecen salen de aquí, menos tus reuniones y lo ya ofrecido.</p>
        @for (r of fRangos; track $index) {
          <div class="vw-rango" role="group" [attr.aria-label]="'Rango ' + ($index + 1)">
            <p-select [options]="diasOpciones" [(ngModel)]="r.weekday" optionLabel="label" optionValue="value" appendTo="body" [ariaLabel]="'Día del rango ' + ($index + 1)" />
            <p-select [options]="horas" [(ngModel)]="r.start_time" appendTo="body" [filter]="true" [ariaLabel]="'Desde, rango ' + ($index + 1)" />
            <span class="vw-sub">a</span>
            <p-select [options]="horas" [(ngModel)]="r.end_time" appendTo="body" [filter]="true" [ariaLabel]="'Hasta, rango ' + ($index + 1)" />
            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="quitarRango($index)"
                    [attr.aria-label]="'Quitar el rango ' + ($index + 1)"><span class="p-button-label">Quitar</span></button>
          </div>
        } @empty {
          <p class="vw-nota">Sin rangos: no recibes visitas.</p>
        }
        <div>
          <button pButton type="button" class="p-button-sm p-button-outlined" (click)="agregarRango()" [disabled]="fRangos.length >= limites.rangos">
            <span class="p-button-label">Agregar un rango</span>
          </button>
        </div>
        @if (errorHorario()) { <p class="vw-error" role="alert">{{ errorHorario() }}</p> }
      </div>
      <ng-template #footer>
        <button pButton type="button" class="p-button-text p-button-secondary" (click)="dlgHorario.set(false)"><span class="p-button-label">Cerrar sin guardar</span></button>
        <button pButton type="button" (click)="guardarHorario()" [disabled]="guardando()">
          <span class="p-button-label">{{ guardando() ? 'Guardando…' : 'Guardar mi horario' }}</span>
        </button>
      </ng-template>
    </p-dialog>

    <!-- ===== Cancelar una oferta: siempre con nota ===== -->
    <p-dialog [visible]="dlgCancelar()" (visibleChange)="dlgCancelar.set($event)" [modal]="true" [draggable]="false" [style]="{ width: 'min(32rem, 96vw)' }"
              header="Cancelar la oferta de horarios" [pt]="ptDialogo">
      <div class="vw-form">
        @if (aCancelar(); as o) { <p class="vw-sub">{{ proveedor(o) }} · {{ tipo(o.kind) }}</p> }
        <label class="vw-label" for="vw-nota">Por qué ya no procede</label>
        <textarea pTextarea id="vw-nota" rows="3" [(ngModel)]="fNota" [maxlength]="limites.nota"></textarea>
        <p class="vw-nota">Sus horarios se liberan y la oferta queda con su nota en «Cerradas hace poco».</p>
        @if (errorDlg()) { <p class="vw-error" role="alert">{{ errorDlg() }}</p> }
      </div>
      <ng-template #footer>
        <button pButton type="button" class="p-button-text p-button-secondary" (click)="dlgCancelar.set(false)"><span class="p-button-label">Cerrar sin guardar</span></button>
        <button pButton type="button" class="vw-btn-bad-solid" (click)="guardarCancelar()" [disabled]="!fNota.trim() || guardando()">
          <span class="p-button-label">{{ guardando() ? 'Guardando…' : 'Cancelar la oferta' }}</span>
        </button>
      </ng-template>
    </p-dialog>
  `,
  styleUrls: ['./visitas-whatsapp.component.css'],
})
export class VisitasWhatsappComponent implements OnInit {
  private readonly api = inject(VisitasProveedoresService);
  private readonly citas = inject(CitasProveedoresService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  /** Quien agenda Citas puede ofrecer, marcar y cancelar; Dirección sólo ve. */
  readonly puedeAgendar = input(false);
  /** Lo que pidió el enlace (Revisión o un acuerdo): abre «Pedir visita» u «Ofrecer horarios» con lo puesto. */
  readonly pedido = input<PedidoDeVisita | null>(null);
  /** La visita que se acaba de agendar (el id de la reunión): Citas la abre. */
  readonly agendada = output<string>();
  /** Ver una visita ya agendada (el id de la reunión): Citas la abre en su detalle. */
  readonly verVisita = output<string>();
  /** Cuántas esperan respuesta (para el conteo de la vista). */
  readonly cuantas = output<number>();

  readonly limites = LIMITES_VISITA;
  /** Copia: el selector de PrimeNG pide una lista modificable. */
  readonly horas = [...HORAS];
  readonly ptDialogo = ptDialogoTactil();
  readonly diasOpciones = DIAS_SEMANA_ISO.map((d, i) => ({ label: d.charAt(0).toUpperCase() + d.slice(1), value: i + 1 }));
  readonly opcionesTipo: SegOption[] = TIPOS_REUNION.map((t) => ({ label: ETIQUETA_TIPO_REUNION[t], value: t }));

  readonly datos = signal<ListaVisitas | null>(null);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly errorAccion = signal<string | null>(null);
  readonly guardando = signal(false);

  readonly yo = computed(() => this.auth.user()?.sub ?? null);
  /** Copia: la tabla de PrimeNG pide una lista modificable. */
  readonly esperando = computed<OfertaVisita[]>(() => [...(this.datos()?.esperando ?? [])]);
  readonly vacio = computed(() => !!this.datos() && !this.esperando().length);
  readonly respuesta = computed(() => (this.datos() ? respuestaVisitas(this.datos() as ListaVisitas) : ''));
  readonly miHorario = computed(() => horarioEnPalabras(this.datos()?.mi_horario.rangos ?? []));
  readonly anios = computed(() => { const y = Number((this.datos()?.hoy ?? fechaIso(new Date())).slice(0, 4)); return [y, y + 1]; });

  // ── Ofrecer / pedir ──────────────────────────────────────────────────────────────────────────────────────
  readonly dlgOferta = signal(false);
  readonly hecha = signal<OfertaVisita | null>(null);
  readonly sugerencias = signal<ProveedorElegido[]>([]);
  readonly personas = signal<readonly PersonaCitas[]>([]);
  readonly personasOpciones = computed(() => this.personas().filter((p) => p.agenda).map((p) => ({ label: p.nombre, value: p.user_id })));
  readonly huecos = signal<HuecosVisita | null>(null);
  readonly errorHuecos = signal<string | null>(null);
  readonly telefonosKepler = signal<readonly string[] | null>(null);
  readonly contactoNoLeido = signal(false);
  readonly errorDlg = signal<string | null>(null);
  fOrigin: OrigenVisita = 'supplier';
  fProveedor: ProveedorElegido | null = null;
  fTipo: TipoReunion = 'executive';
  fAnio: number | null = null;
  fHost: string | null = null;
  fEjecutivo = '';
  fWhatsapp = '';
  fMotivo = '';
  fAcuerdo: string | null = null;
  private turnoHuecos = 0;

  readonly falta = (): string | null => faltaParaOfrecer({
    proveedor: this.fProveedor?.code ?? null, ejecutivo: this.fEjecutivo, origin: this.fOrigin, motivo: this.fMotivo, tipo: this.fTipo,
    anio: this.fAnio, huecos: this.huecos() ? (this.huecos() as HuecosVisita).huecos.length : null, faltaHuecos: this.huecos()?.falta ?? this.errorHuecos(),
  });

  // ── Mi horario ───────────────────────────────────────────────────────────────────────────────────────────
  readonly dlgHorario = signal(false);
  readonly errorHorario = signal<string | null>(null);
  fRangos: RangoEditable[] = [];

  // ── Cancelar ─────────────────────────────────────────────────────────────────────────────────────────────
  readonly dlgCancelar = signal(false);
  readonly aCancelar = signal<OfertaVisita | null>(null);
  fNota = '';

  // ── En palabras ──────────────────────────────────────────────────────────────────────────────────────────
  proveedor = (o: Pick<OfertaVisita, 'supplier_name' | 'supplier_code'>) => o.supplier_name || `Clave ${o.supplier_code}`;
  tipo = (k: TipoReunion) => ETIQUETA_TIPO_REUNION[k];
  origen = (o: OrigenVisita) => ETIQUETA_ORIGEN_VISITA[o];
  etiqueta = etiquetaOferta;
  sev = (s: OfertaVisita['situacion']) => SEVERIDAD_OFERTA[s];
  corto = horarioCorto;
  palabras = huecoEnPalabras;
  largo = (h: HorarioOfrecido) => huecoEnPalabras(h);
  cuando = (iso: string) => { const hoy = this.datos()?.hoy; const d = fechaMx(iso); return hoy ? `${relativo(d, hoy).replace(/^./, (c) => c.toUpperCase())}` : diaLargo(d); };
  cerrada = (o: OfertaVisita) => {
    const dia = o.closed_at ? diaLargo(fechaMx(o.closed_at)) : '';
    // «Se agendó el …» y no «Agendada el …»: es el día en que se marcó, no el de la visita (se leía como la fecha de la
    // visita en la prueba visual). La visita se abre con «Ver la visita».
    if (o.situacion === 'agendada') return `Se agendó el ${dia}${o.closed_by ? ` por ${o.closed_by}` : ''}.`;
    return `Se canceló el ${dia}${o.closed_by ? ` por ${o.closed_by}` : ''}: ${o.closing_note ?? ''}`;
  };

  ngOnInit(): void {
    this.cargar();
    const p = this.pedido();
    if (p && this.puedeAgendar()) this.abrirOferta(p.origin, p);
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.lista().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => {
        this.datos.set(l);
        this.cargando.set(false);
        this.cargadoEn.set(new Date());
        this.cuantas.emit(l.esperando.length);
      },
      error: (e) => { this.error.set(motivoHttp(e, 'leer las visitas por WhatsApp')); this.cargando.set(false); },
    });
  }

  private cargarPersonas(): void {
    if (this.personas().length) { this.ponerHost(); return; }
    this.citas.opciones().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (o) => { this.personas.set(o.personas); this.ponerHost(); },
      error: (e) => this.errorDlg.set(motivoHttp(e, 'leer quién puede recibir')),
    });
  }

  /** Quien recibe: yo, si agendo; si no, quien venga primero. */
  private ponerHost(): void {
    const yo = this.yo();
    const ops = this.personasOpciones();
    if (!this.fHost || !ops.some((x) => x.value === this.fHost)) this.fHost = ops.some((x) => x.value === yo) ? yo : (ops[0]?.value ?? null);
    this.cargarHuecos();
  }

  abrirOferta(origin: OrigenVisita, p: PedidoDeVisita | null = null): void {
    this.fOrigin = origin;
    this.hecha.set(null);
    this.errorDlg.set(null);
    this.fProveedor = p?.proveedor ? { code: p.proveedor.code, name: p.proveedor.name, etiqueta: p.proveedor.name ? `${p.proveedor.name} · ${p.proveedor.code}` : `Clave ${p.proveedor.code}` } : null;
    this.fTipo = p?.tipo ?? 'executive';
    this.fAnio = this.fTipo === 'work_plan' ? this.anios()[1] : null;
    this.fEjecutivo = '';
    this.fWhatsapp = '';
    this.fMotivo = p?.motivo ?? '';
    this.fAcuerdo = p?.acuerdo ?? null;
    this.telefonosKepler.set(null);
    this.contactoNoLeido.set(false);
    this.huecos.set(null);
    this.dlgOferta.set(true);
    if (this.fProveedor) this.elegirProveedor();
    this.cargarPersonas();
  }

  buscarProveedor(e: AutoCompleteCompleteEvent): void {
    this.citas.proveedores(e.query).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.sugerencias.set(r.proveedores.map((p: ProveedorCitas) => ({ ...p, etiqueta: p.name ? `${p.name} · ${p.code}` : `Clave ${p.code}` }))),
      error: () => this.sugerencias.set([]),
    });
  }

  /** Al elegir el proveedor: su ejecutivo guardado (DC58) y los teléfonos de su ficha en Kepler, para copiarlos. */
  elegirProveedor(): void {
    const code = this.fProveedor?.code;
    if (!code) return;
    this.telefonosKepler.set(null);
    this.contactoNoLeido.set(false);
    this.api.contacto(code).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => {
        if (this.fProveedor?.code !== c.supplier_code) return;
        if (c.ejecutivo) {
          if (!this.fEjecutivo.trim()) this.fEjecutivo = c.ejecutivo.name;
          if (!this.fWhatsapp.trim() && c.ejecutivo.whatsapp) this.fWhatsapp = c.ejecutivo.whatsapp.slice(2);
        }
        this.telefonosKepler.set(c.telefonos_kepler);
        this.contactoNoLeido.set(c.telefonos_kepler === null);
      },
      error: () => this.contactoNoLeido.set(true),
    });
  }

  cambiarTipo(t: string): void {
    this.fTipo = t as TipoReunion;
    this.fAnio = this.fTipo === 'work_plan' ? (this.fAnio ?? this.anios()[1]) : null;
    this.cargarHuecos();
  }

  /** Los huecos de quien recibe para el tipo (la respuesta tardía de otra combinación no se pinta). */
  cargarHuecos(): void {
    const turno = ++this.turnoHuecos;
    this.huecos.set(null);
    this.errorHuecos.set(null);
    if (!this.fHost) return;
    this.api.huecos(this.fHost, this.fTipo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (h) => { if (turno === this.turnoHuecos) this.huecos.set(h); },
      error: (e) => { if (turno === this.turnoHuecos) this.errorHuecos.set(motivoHttp(e, 'buscar los horarios libres')); },
    });
  }

  guardarOferta(): void {
    if (this.falta() || this.guardando() || !this.fProveedor) return;
    this.guardando.set(true);
    this.errorDlg.set(null);
    this.api.ofrecer({
      supplier_code: this.fProveedor.code, kind: this.fTipo, work_plan_year: this.fTipo === 'work_plan' ? this.fAnio : null,
      origin: this.fOrigin, reason: this.fMotivo.trim() || null, host_user_id: this.fHost,
      executive: { name: this.fEjecutivo.trim(), whatsapp: this.fWhatsapp.trim() || null }, agreement_id: this.fAcuerdo,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (o) => { this.guardando.set(false); this.hecha.set(o); this.aviso.set(null); this.cargar(); },
      error: (e) => {
        this.guardando.set(false);
        this.errorDlg.set(motivoHttp(e, 'apartar los horarios'));
        this.cargarHuecos(); // los huecos pudieron cambiar (otra persona apartó)
      },
    });
  }

  copiar(texto: string): void {
    const ok = () => this.aviso.set('Mensaje copiado.');
    try {
      void navigator.clipboard?.writeText(texto).then(ok, () => this.aviso.set('No se pudo copiar: selecciónalo y cópialo a mano.'));
    } catch {
      this.aviso.set('No se pudo copiar: selecciónalo y cópialo a mano.');
    }
  }

  /** El horario que eligió el ejecutivo: la visita queda en Citas y la abre. */
  elegir(o: OfertaVisita, h: HorarioOfrecido): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.errorAccion.set(null);
    this.api.elegir(o.id, h.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.guardando.set(false);
        // [PQ.3.12.1] Lo que pasó con la invitación por correo, con la misma frase que al agendar en Citas.
        this.aviso.set(`Visita agendada con ${this.proveedor(o)} el ${huecoEnPalabras(h)}.${r.choques.length ? ' Ojo: choca con otra reunión de quien recibe.' : ''}`
          + avisoDeInvitacion(r.invitacion));
        this.cargar();
        this.agendada.emit(r.id);
      },
      error: (e) => { this.guardando.set(false); this.errorAccion.set(motivoHttp(e, 'agendar la visita')); this.cargar(); },
    });
  }

  // ── Mi horario ───────────────────────────────────────────────────────────────────────────────────────────
  abrirHorario(): void {
    const actuales = this.datos()?.mi_horario.rangos ?? [];
    this.fRangos = actuales.length
      ? actuales.map((r: RangoVisitas) => ({ ...r }))
      : [{ weekday: 2, start_time: '10:00', end_time: '14:00' }, { weekday: 4, start_time: '10:00', end_time: '14:00' }];
    this.errorHorario.set(null);
    this.dlgHorario.set(true);
  }

  agregarRango(): void {
    const ult = this.fRangos[this.fRangos.length - 1];
    this.fRangos = [...this.fRangos, { weekday: ult ? Math.min(7, ult.weekday + 1) : 1, start_time: '10:00', end_time: '14:00' }];
  }

  quitarRango(i: number): void {
    this.fRangos = this.fRangos.filter((_, j) => j !== i);
  }

  guardarHorario(): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.errorHorario.set(null);
    this.api.guardarHorario(this.fRangos.map((r) => ({ weekday: Number(r.weekday), start_time: r.start_time, end_time: r.end_time })))
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (h) => {
          this.guardando.set(false);
          this.dlgHorario.set(false);
          const l = this.datos();
          if (l) this.datos.set({ ...l, mi_horario: h });
          this.aviso.set(h.rangos.length ? 'Tu horario de visitas quedó guardado.' : 'Ya no tienes horario de visitas: no se te ofrecerán horarios.');
          if (this.dlgOferta()) this.cargarHuecos();
        },
        error: (e) => { this.guardando.set(false); this.errorHorario.set(motivoHttp(e, 'guardar tu horario de visitas')); },
      });
  }

  // ── Cancelar ─────────────────────────────────────────────────────────────────────────────────────────────
  abrirCancelar(o: OfertaVisita): void {
    this.aCancelar.set(o);
    this.fNota = '';
    this.errorDlg.set(null);
    this.dlgCancelar.set(true);
  }

  guardarCancelar(): void {
    const o = this.aCancelar();
    if (!o || !this.fNota.trim() || this.guardando()) return;
    this.guardando.set(true);
    this.errorDlg.set(null);
    this.api.cancelar(o.id, this.fNota).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.guardando.set(false);
        this.dlgCancelar.set(false);
        this.aviso.set(`Oferta cancelada: los horarios de ${this.proveedor(o)} quedaron libres.`);
        this.cargar();
      },
      error: (e) => { this.guardando.set(false); this.errorDlg.set(motivoHttp(e, 'cancelar la oferta')); },
    });
  }
}
