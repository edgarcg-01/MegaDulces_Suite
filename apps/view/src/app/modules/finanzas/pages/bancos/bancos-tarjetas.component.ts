import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, model, output, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DatePickerModule } from 'primeng/datepicker';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { RadioButtonModule } from 'primeng/radiobutton';
import { SelectModule } from 'primeng/select';
import type { GuardarTarjetaDto, PersonaParaTarjetaDto, TarjetaDeEmpresaDto, TarjetasDeEmpresaDto } from '@megadulces/contracts';

import { uuidV4 } from '../../../../core/utils/uuid';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { motivoHttp } from '../../../almacen/shared/http-motivo';
import { TarjetasEmpresaApi } from '../../tarjetas-empresa.service';
import { dmy, sucursal } from './bancos-tarjeta';
import { TARJETA_STYLES } from './bancos-tarjeta.styles';
import {
  EN_LA_SUCURSAL, aFecha, alCambiarModo, avisoDe, claveDe, cuerpoDe, deFecha, eleccionCambioDe, eleccionInicialDe, filtrarTarjetas, loQueQuedo,
  pistaEnPalabras, siguienteDe, sinConfirmar, sucursalEnPalabras, totalDe, tramoEnPalabras, type CampoTarjeta, type EleccionTarjeta, type ModoTarjeta,
} from './bancos-tarjetas';
import { BANCOS_STYLES } from './bancos.styles';

/** A qué campo va el foco cuando falta algo. */
const CAMPO: Record<CampoTarjeta, string> = { uso: 'te-uso', sucursal: 'te-sucursal', quien: 'te-quien-1', persona: 'te-persona', nombre: 'te-nombre', desde: 'te-desde' };

/**
 * `[CB.118]` Bancos › Contra Kepler › Compras con tarjeta › **Tarjetas** — tipo `catalogo`: ¿qué tarjeta es cada una, de qué
 * sucursal y quién la trae?
 *
 * Diseño: FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md §6b (R2). Primario = cuántas faltan por confirmar · secundario = la lista, con
 * las que faltan arriba y lo que Kepler dice de ellas ya propuesto · terciario = la ventana. La lista la trae el padre (es la
 * misma que cuenta la pestaña), así que el número y los renglones no pueden discrepar.
 */
@Component({
  selector: 'bancos-tarjetas',
  standalone: true,
  imports: [CurrencyPipe, FormsModule, TableModule, ButtonModule, DatePickerModule, InputTextModule, IconFieldModule, InputIconModule, RadioButtonModule, SelectModule,
    LoadStateComponent, SidePeekComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="loading()" [error]="error()" (retry)="reintentar.emit()" [isEmpty]="!!lista() && !lista()!.tarjetas.length"
                    emptyTitle="El estado de cuenta no trae compras con tarjeta" emptyHint="Si falta, súbelo en Estados de cuenta.">
      @if (lista(); as d) {
        <section class="tj-head" aria-labelledby="te-titulo">
          <h3 id="te-titulo" class="tj-q">Tarjetas de la empresa · compras de los últimos tres meses</h3>
          <p class="tj-primary" id="te-respuesta" tabindex="-1">
            @if (faltan(); as n) {
              <span class="mono">{{ n }}</span> de {{ d.tarjetas.length }} tarjetas sin confirmar
            } @else {
              {{ d.tarjetas.length }} tarjetas, ninguna por confirmar
            }
          </p>
          @if (!puede()) { <p class="tj-secondary muted">Confirmar una tarjeta pide la llave «Confirmar compras con tarjeta».</p> }
          <p class="tj-msg" role="status" [class.tj-mal]="!!mensaje()?.mal">{{ !sel() ? (mensaje()?.texto ?? '') : '' }}</p>
        </section>

        <section class="tj-sec" aria-labelledby="te-lista-t">
          <div class="tj-barra">
            <h4 id="te-lista-t" class="fb-card-title">Qué es cada una y quién la trae@if (filas().length !== d.tarjetas.length) { <span class="muted">· {{ filas().length }} de {{ d.tarjetas.length }}</span> }</h4>
            <p-iconfield class="tj-buscar">
              <p-inputicon class="pi pi-search" />
              <input pInputText type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" enterkeyhint="search" autocomplete="off"
                     placeholder="Tarjeta, unidad, sucursal o persona" aria-label="Buscar tarjetas" />
            </p-iconfield>
          </div>
          <div class="card-premium card-flat fb-tablewrap dt-scope">
            <p-table [value]="filas()" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true">
              <ng-template #header>
                <tr>
                  <th pSortableColumn="tarjeta" class="col-w6">Tarjeta <p-sort-icon field="tarjeta" /></th>
                  <th pSortableColumn="uso">Qué es <p-sort-icon field="uso" /></th>
                  <th pSortableColumn="sucursal">Sucursal <p-sort-icon field="sucursal" /></th>
                  <th pSortableColumn="quien">Quién la trae <p-sort-icon field="quien" /></th>
                  <th pSortableColumn="compras" class="comm-num col-w6">Compras <p-sort-icon field="compras" /></th>
                  <th pSortableColumn="importe" class="comm-num col-w10">Con impuestos <p-sort-icon field="importe" /></th>
                  <th class="col-w6"><span class="sr-only">Acción</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-f>
                <tr>
                  <td role="cell" data-label="Tarjeta" class="mono">{{ f.tarjeta }}</td>
                  <!-- Varias piezas en UN <div>: en la tabla apilada la celda es flex y las repartiría como columnas (dense-table.css). -->
                  <td role="cell" data-label="Qué es"><div [class.muted]="!f.t.vigente">{{ f.uso }}@if (f.notaUso) {<span class="te-sub">{{ f.notaUso }}</span>}</div></td>
                  <td role="cell" data-label="Sucursal"><div [class.muted]="!f.t.vigente">{{ f.sucursal }}@if (f.notaSucursal) {<span class="te-sub">{{ f.notaSucursal }}</span>}</div></td>
                  <td role="cell" data-label="Quién la trae"><div [class.muted]="!f.t.vigente">{{ f.quien }}@if (f.aviso) {<span class="te-sub">@if (f.t.estado !== 'baja') {<i class="pi pi-exclamation-triangle tj-ico-mal" aria-hidden="true"></i> }{{ f.aviso }}</span>}</div></td>
                  <td role="cell" data-label="Compras" class="comm-num">{{ f.compras }}</td>
                  <td role="cell" data-label="Con impuestos" class="comm-num">{{ f.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                  <td role="cell" class="dt-actions">
                    <button pButton type="button" class="p-button-sm p-button-text p-button-secondary tj-fila-btn" (click)="abrir(f.t)" [attr.aria-label]="accion(f.t) + ' la tarjeta ' + f.tarjeta">{{ accion(f.t) }}</button>
                  </td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr class="dt-total">
                  <td data-label="Tarjetas" colspan="4">{{ filas().length }} {{ filas().length === 1 ? 'tarjeta' : 'tarjetas' }} · del {{ fecha(d.desde) }} al {{ fecha(d.hasta) }}</td>
                  <td data-label="Compras" class="comm-num">{{ total().compras }}</td>
                  <td data-label="Con impuestos" class="comm-num">{{ total().importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                  <td></td>
                </tr>
              </ng-template>
              <ng-template #emptymessage><tr><td colspan="7"><div class="surf-empty"><p>Nada con esa búsqueda.</p></div></td></tr></ng-template>
            </p-table>
          </div>
        </section>
      }
    </app-load-state>

    <app-side-peek [open]="!!sel()" (openChange)="$event || cerrar()" [title]="sel() ? 'Tarjeta ' + sel()!.tarjeta : 'Tarjeta'" [subtitle]="sel() ? 'Cuenta ' + sel()!.cuenta : ''" [sucio]="sucio()"
                   textoDescartar="Se pierde lo que escribiste de esta tarjeta y no se guardó.">
      @if (sel(); as t) {
        <p class="tj-msg tj-msg--panel" role="status" [class.tj-mal]="!!mensaje()?.mal" [class.tj-vacio]="!mensaje()">{{ mensaje()?.texto ?? '' }}</p>
        @if (volverA(); as v) { <p class="tj-nota muted">Al guardar vuelves a la compra de {{ v }}.</p> }

        <dl class="tj-dl">
          @if (t.vigente; as v) {
            <!-- Al editar, qué es y su sucursal ya están en sus campos. -->
            @if (!editable()) { <dt>Qué es</dt><dd>{{ v.uso }}</dd><dt>Sucursal</dt><dd>{{ suc(v.sucursal) }}</dd> }
            <dt>Quién la trae</dt><dd>{{ v.nombre ?? enLaSucursal }}</dd>
            <dt>Desde</dt><dd class="mono">{{ fecha(v.desde) }}</dd>
            <dt>La confirmó</dt><dd>{{ v.confirmada_por }}</dd>
          }
          <dt>Última compra</dt><dd class="mono">{{ fecha(t.ultima) }}</dd>
        </dl>
        @if (aviso(t); as a) { <p class="tj-nota">@if (t.estado !== 'baja') {<i class="pi pi-exclamation-triangle tj-ico-mal" aria-hidden="true"></i> }{{ a }}.</p> }

        @if (editable()) {
          <div class="te-campo">
            <label for="te-uso" class="fb-pnl-title">Qué unidad o ruta es</label>
            <input pInputText id="te-uso" type="text" maxlength="60" autocomplete="off" [ngModel]="eleccion().uso" (ngModelChange)="elegir({ uso: $event })"
                   placeholder="Ruta 504, o varias unidades" aria-describedby="te-uso-n" />
            <p id="te-uso-n" class="tj-nota muted">{{ pista(t) }}</p>
          </div>

          <div class="te-campo">
            <span class="fb-pnl-title" id="te-suc-t">Sucursal</span>
            <p-select [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="eleccion().sucursal" (ngModelChange)="elegir({ sucursal: $event })"
                      inputId="te-sucursal" placeholder="Elige la sucursal" ariaLabelledBy="te-suc-t" appendTo="body" [fluid]="true" class="tj-select" />
            <p class="tj-nota muted">{{ pistaSucursal(t) }}</p>
          </div>

          <div class="te-campo">
            <span class="fb-pnl-title" id="te-quien-t">Quién la trae</span>
            <div class="tj-opciones" role="radiogroup" aria-labelledby="te-quien-t">
              <label class="tj-op" for="te-quien-1" [class.is-sel]="eleccion().quien === 'nomina'">
                <p-radiobutton name="teQuien" value="nomina" inputId="te-quien-1" [ngModel]="eleccion().quien" (ngModelChange)="elegirQuien($event)" /><span>Una persona de la nómina</span>
              </label>
              @if (eleccion().quien === 'nomina') {
                @if (personasError(); as e) {
                  <p class="tj-nota tj-mal">{{ e }} <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="cargarPersonas()">Reintentar</button></p>
                } @else {
                  <p-select [options]="personas()" optionLabel="nombre" optionValue="codigo" [ngModel]="eleccion().empleado" (ngModelChange)="elegir({ empleado: $event })" [filter]="true" filterBy="nombre"
                            filterPlaceholder="Escribe su nombre" emptyFilterMessage="Nadie de la nómina con ese nombre" [loading]="cargandoPersonas()" inputId="te-persona" placeholder="Elige a la persona"
                            ariaLabel="Persona que trae la tarjeta" appendTo="body" [fluid]="true" class="tj-select" />
                }
              }
              <label class="tj-op" for="te-quien-2" [class.is-sel]="eleccion().quien === 'otra'">
                <p-radiobutton name="teQuien" value="otra" inputId="te-quien-2" [ngModel]="eleccion().quien" (ngModelChange)="elegirQuien($event)" /><span>Alguien que no está en la nómina</span>
              </label>
              @if (eleccion().quien === 'otra') {
                <input pInputText id="te-nombre" type="text" maxlength="80" autocomplete="off" [ngModel]="eleccion().nombre" (ngModelChange)="elegir({ nombre: $event })" placeholder="Nombre completo" aria-label="Nombre de quien trae la tarjeta" />
              }
              <label class="tj-op" for="te-quien-3" [class.is-sel]="eleccion().quien === 'sucursal'">
                <p-radiobutton name="teQuien" value="sucursal" inputId="te-quien-3" [ngModel]="eleccion().quien" (ngModelChange)="elegirQuien($event)" /><span>Nadie en particular: se queda en la sucursal</span>
              </label>
            </div>
          </div>

          <div class="te-campo">
            <span class="fb-pnl-title" id="te-desde-t">Desde qué día</span>
            @if (t.vigente) {
              <div class="tj-opciones" role="radiogroup" aria-label="Por qué cambia lo confirmado">
                <label class="tj-op" for="te-modo-1" [class.is-sel]="eleccion().modo === 'cambio'">
                  <p-radiobutton name="teModo" value="cambio" inputId="te-modo-1" [ngModel]="eleccion().modo" (ngModelChange)="elegirModo($event)" /><span>Cambió: lo anterior vale hasta un día antes</span>
                </label>
                <label class="tj-op" for="te-modo-2" [class.is-sel]="eleccion().modo === 'correccion'">
                  <p-radiobutton name="teModo" value="correccion" inputId="te-modo-2" [ngModel]="eleccion().modo" (ngModelChange)="elegirModo($event)" /><span>Estaba mal escrito: se corrige</span>
                </label>
              </div>
            }
            <p-datepicker inputId="te-desde" [ngModel]="desde()" (ngModelChange)="elegir({ desde: aIso($event) })" dateFormat="dd/mm/yy" [maxDate]="hoyFecha" [readonlyInput]="true" [showIcon]="true"
                          appendTo="body" [fluid]="true" ariaLabelledBy="te-desde-t" />
            @if (!t.vigente && t.primera && eleccion().desde === t.primera) { <p class="tj-nota muted">El día de su primera compra en el estado de cuenta.</p> }
          </div>
        }

        @if (t.anteriores.length) {
          <h5 class="fb-pnl-title">Antes</h5>
          <ul class="tj-partes">
            @for (x of t.anteriores; track x.id) { <li><span>{{ x.uso }} · {{ suc(x.sucursal) }}</span><span class="muted">{{ tramo(x) }}</span></li> }
          </ul>
        }

        @if (puede() && t.vigente) {
          <div class="te-baja">
            @if (!bajaAbierta()) {
              <button pButton type="button" class="p-button-sm p-button-text p-button-secondary tj-fila-btn" id="te-baja-abrir" (click)="abrirBaja(t)">Dar de baja…</button>
            } @else {
              <span class="fb-pnl-title" id="te-baja-t">El último día que se usó</span>
              <p-datepicker inputId="te-ultimo" [ngModel]="ultimo()" (ngModelChange)="elegirUltimo($event)" dateFormat="dd/mm/yy" [maxDate]="hoyFecha" [readonlyInput]="true" [showIcon]="true"
                            appendTo="body" [fluid]="true" ariaLabelledBy="te-baja-t" />
              <div class="te-baja-acc">
                <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger tj-fila-btn" [disabled]="guardando() || !ultimo()" (click)="darDeBaja()">Dar de baja</button>
                <button pButton type="button" class="p-button-sm p-button-text p-button-secondary tj-fila-btn" [disabled]="guardando()" (click)="bajaAbierta.set(false)">Dejarla activa</button>
              </div>
            }
          </div>
        }

        @if (editable()) {
          <div class="tj-acciones">
            <button pButton type="button" id="te-guardar" class="tj-principal" [disabled]="guardando() || !listo().ok" (click)="guardar()">{{ t.vigente ? 'Guardar cambio' : 'Confirmar tarjeta' }}</button>
            @if (falta(); as f) { <span class="tj-nota muted">{{ f }}</span> }
          </div>
        } @else if (!puede()) {
          <p class="tj-nota muted">Cambiarla pide la llave «Confirmar compras con tarjeta».</p>
        }
      }
    </app-side-peek>
  `,
  styles: [BANCOS_STYLES, TARJETA_STYLES, `
    .te-sub { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .te-sub .pi, .tj-nota .pi { margin-right: var(--sp-1); }
    .te-campo { margin-bottom: var(--sp-4); }
    .te-campo input[type=text] { width: 100%; }
    .te-campo > input[type=text] { margin-bottom: var(--sp-1); }
    .te-campo .tj-nota { margin-bottom: 0; }
    .te-baja { margin-top: var(--sp-5); padding-top: var(--sp-3); border-top: 1px solid var(--border-color); }
    .te-baja-acc { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-2); }
    tr.dt-total > td { border-top: 2px solid var(--border-color); font-variant-numeric: tabular-nums; }
    @media (pointer: coarse) {
      .te-campo input[type=text] { min-height: var(--tap-min); }
    }
  `],
})
export class BancosTarjetasComponent implements OnInit {
  private readonly api = inject(TarjetasEmpresaApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly lista = input.required<TarjetasDeEmpresaDto | null>();
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  /** Confirmar, cambiar y dar de baja: la misma llave que confirmar una compra (DTJ6). */
  readonly puede = input(false);
  /** La tarjeta con la que se entra (desde una compra), por su clave. */
  readonly entrarEn = input<string | null>(null);
  /** La compra desde la que se entró: al guardar o cerrar se regresa a ella. */
  readonly volverA = input<string | null>(null);
  readonly busqueda = model('');

  readonly reintentar = output<void>();
  readonly guardada = output<TarjetaDeEmpresaDto>();
  readonly volver = output<void>();

  readonly sel = signal<TarjetaDeEmpresaDto | null>(null);
  readonly eleccion = signal<EleccionTarjeta>({ uso: '', sucursal: null, quien: null, empleado: null, nombre: '', modo: 'cambio', desde: null });
  readonly guardando = signal(false);
  readonly mensaje = signal<{ texto: string; mal: boolean } | null>(null);
  readonly personas = signal<PersonaParaTarjetaDto[]>([]);
  readonly cargandoPersonas = signal(false);
  readonly personasError = signal<string | null>(null);
  readonly bajaAbierta = signal(false);
  readonly ultimo = signal<Date | null>(null);
  /** La llave del intento: repetir lo mismo no lo guarda dos veces; en cuanto cambia lo elegido, es otro intento. */
  private llave = uuidV4();
  private readonly hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  readonly hoyFecha = aFecha(this.hoy) as Date;

  readonly faltan = computed(() => { const d = this.lista(); return d ? sinConfirmar(d) : 0; });
  readonly filas = computed(() => { const d = this.lista(); return d ? filtrarTarjetas(d, this.busqueda()) : []; });
  readonly total = computed(() => totalDe(this.filas()));
  readonly opcionesSucursal = computed(() => (this.lista()?.sucursales ?? []).map((s) => ({ value: s, label: sucursal(s) })));
  /** De baja y sin usarse: se mira. Si el banco trae otra compra, vuelve a pedirse. */
  readonly editable = computed(() => { const t = this.sel(); return !!t && this.puede() && t.estado !== 'baja'; });
  readonly desde = computed(() => aFecha(this.eleccion().desde));
  readonly listo = computed(() => { const t = this.sel(); return t ? cuerpoDe(t, this.eleccion(), this.hoy, '') : { ok: false as const, falta: '', campo: null }; });
  readonly falta = computed(() => { const l = this.listo(); return l.ok ? '' : l.falta; });
  readonly sucio = computed(() => { const t = this.sel(); return !!t && this.editable() && !this.guardando() && eleccionCambioDe(t, this.eleccion(), this.hoy); });

  readonly enLaSucursal = EN_LA_SUCURSAL;
  readonly pista = pistaEnPalabras;
  readonly pistaSucursal = sucursalEnPalabras;
  readonly aviso = avisoDe;
  readonly tramo = tramoEnPalabras;
  readonly aIso = deFecha;
  readonly fecha = dmy;
  readonly suc = sucursal;

  ngOnInit(): void {
    const clave = this.entrarEn();
    const t = clave ? this.lista()?.tarjetas.find((x) => claveDe(x) === clave) : null;
    if (t) this.abrir(t);
  }

  accion(t: TarjetaDeEmpresaDto): string {
    if (!this.puede() || t.estado === 'baja') return 'Ver';
    return t.vigente ? 'Cambiar' : 'Confirmar';
  }

  abrir(t: TarjetaDeEmpresaDto, conservarMensaje = false): void {
    this.eleccion.set(eleccionInicialDe(t, this.hoy));
    this.llave = uuidV4();
    this.bajaAbierta.set(false);
    if (!conservarMensaje) this.mensaje.set(null);
    this.sel.set(t);
    if (this.puede() && !this.personas().length && !this.cargandoPersonas()) this.cargarPersonas();
  }

  cerrar(): void {
    this.sel.set(null);
    if (this.volverA()) this.volver.emit();
  }

  elegir(cambio: Partial<EleccionTarjeta>): void {
    this.eleccion.set({ ...this.eleccion(), ...cambio });
    this.llave = uuidV4();
  }

  elegirQuien(quien: EleccionTarjeta['quien']): void {
    this.elegir({ quien });
    const campo = quien === 'nomina' ? CAMPO.persona : quien === 'otra' ? CAMPO.nombre : null;
    if (campo) setTimeout(() => document.getElementById(campo)?.focus());
  }

  elegirModo(modo: ModoTarjeta): void {
    const t = this.sel();
    if (t) this.elegir(alCambiarModo(t, this.eleccion(), modo, this.hoy));
  }

  cargarPersonas(): void {
    this.cargandoPersonas.set(true);
    this.personasError.set(null);
    this.api.personas().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (xs) => { this.personas.set(xs); this.cargandoPersonas.set(false); if (!xs.length) this.personasError.set('La nómina no trajo a nadie.'); },
      error: (e) => { this.cargandoPersonas.set(false); this.personasError.set(motivoHttp(e, 'leer la nómina')); },
    });
  }

  guardar(): void {
    const t = this.sel();
    if (!t || this.guardando()) return;
    const r = cuerpoDe(t, this.eleccion(), this.hoy, this.llave);
    if (!r.ok) return;
    const siguiente = this.volverA() ? null : siguienteDe(this.filas(), t);
    this.enviar(this.api.asignar(r.body), 'guardar la tarjeta', siguiente);
  }

  abrirBaja(t: TarjetaDeEmpresaDto): void {
    this.ultimo.set(aFecha(t.ultima && t.vigente && t.ultima >= t.vigente.desde ? t.ultima : this.hoy));
    this.llave = uuidV4();
    this.bajaAbierta.set(true);
    setTimeout(() => document.getElementById('te-ultimo')?.focus());
  }

  elegirUltimo(d: Date | null): void { this.ultimo.set(d); this.llave = uuidV4(); }

  darDeBaja(): void {
    const t = this.sel();
    const dia = deFecha(this.ultimo());
    if (!t || !dia || this.guardando()) return;
    this.enviar(this.api.darDeBaja({ account: t.cuenta, card: t.tarjeta, last_day: dia, idempotency_key: this.llave }), 'dar de baja la tarjeta', null);
  }

  /** Idempotente a la vista: el botón se apaga en el primer clic. Al quedar, dice qué quedó y abre la siguiente que falta. */
  private enviar(llamada: ReturnType<TarjetasEmpresaApi['asignar']>, queHacia: string, siguiente: TarjetaDeEmpresaDto | null): void {
    this.guardando.set(true);
    this.mensaje.set(null);
    llamada.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res: GuardarTarjetaDto) => {
        this.guardando.set(false);
        if (!res.ok) { this.mensaje.set({ texto: res.motivos.join(' · '), mal: true }); return; }
        const hecho = loQueQuedo(res.tarjeta);
        this.guardada.emit(res.tarjeta);
        if (siguiente) {
          this.abrir(siguiente, true);
          this.mensaje.set({ texto: `${hecho} Sigue la ${siguiente.tarjeta}.`, mal: false });
          setTimeout(() => this.enfocarLoQueFalta());
          return;
        }
        this.mensaje.set({ texto: hecho, mal: false });
        this.cerrar();
        setTimeout(() => document.getElementById('te-respuesta')?.focus());
      },
      error: (e) => { this.guardando.set(false); this.mensaje.set({ texto: motivoHttp(e, queHacia), mal: true }); },
    });
  }

  private enfocarLoQueFalta(): void {
    const l = this.listo();
    document.getElementById(l.ok || !l.campo ? 'te-guardar' : CAMPO[l.campo])?.focus();
  }
}
