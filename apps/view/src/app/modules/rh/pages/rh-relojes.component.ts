import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { ButtonModule } from 'primeng/button';
import type { HrLotePendienteDto, HrOrdenDto, HrRelojBody, HrRelojDto, HrRelojEstadoDto, HrSiteDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { RhMarcoComponent } from '../components/rh-marco.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { RhService, rhError } from '../rh.service';
import { RhRelojesFranjaComponent } from '../components/rh-relojes-franja.component';
import { RhSinPersonaComponent } from '../components/rh-sin-persona.component';
import { RhCumplimientoComponent } from '../components/rh-cumplimiento.component';
import { fechaCorridaTexto, tramoCorregidoTexto } from '../relojes-formato';

/**
 * Fase RH · `[RH.1.7]` — Relojes checadores (`/rh/relojes`). Antes: el semáforo, el padrón de relojes, los lotes
 * pendientes y los cambios en relojes de Mega Talento.
 *
 * Regla de producto heredada: la pantalla nunca parece al día cuando no lo está. El semáforo mide la última SEÑAL
 * del lector (no la última checada): un reloj vivo sin nadie checando es verde; uno sin señal es rojo. Falta de
 * dato NO es falta del empleado, pero el atraso tiene que verse.
 *
 * `[RH.1.7b]` El estado se muestra con el FORMATO de Mega Talento (la franja de relojes que RH ya conoce), no con
 * una tabla y mosaicos: una línea de resumen con el peor estado y un renglón por reloj con desde cuándo, la hora
 * corrida, lo que falta y el motivo. Ver `RhRelojesFranjaComponent`.
 */
interface FormReloj { serie: string; nuevo: boolean; site_code: string; label: string; ip_address: string; port: number; ingest_mode: 'agente' | 'push' | 'manual'; comm_key: number; is_active: boolean; is_paused: boolean; notes: string }

@Component({
  selector: 'app-rh-relojes',
  standalone: true,
  imports: [CommonModule, FormsModule, SelectModule, InputTextModule, ButtonModule, LoadStateComponent, SidePeekComponent, RhRelojesFranjaComponent, RhMarcoComponent, RhSinPersonaComponent, RhCumplimientoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rr-page" [class.emb]="embebido()">
      <ng-template #botonesCabecera>
        @if (gestiona()) { <p-button icon="pi pi-plus" label="Agregar reloj" severity="secondary" [outlined]="true" (onClick)="editar(null)" /> }
        <p-button icon="pi pi-refresh" label="Actualizar" severity="secondary" [outlined]="true" [loading]="loading()" (onClick)="cargar()" />
      </ng-template>
      @if (embebido()) {
        <div class="rr-head-btns rr-emb-btns"><ng-container *ngTemplateOutlet="botonesCabecera" /></div>
      } @else {
        <app-rh-marco [barra]="false">
          <div acciones class="rr-head-btns"><ng-container *ngTemplateOutlet="botonesCabecera" /></div>
        </app-rh-marco>
      }
      <p class="rr-intro">Los relojes checadores de todas las plazas. Lo que importa es la última señal del lector: un reloj sin señal puede tener
        checadas guardadas que todavía no llegan.</p>

      <app-load-state [loading]="loading() && !estado().length" [error]="error()" [isEmpty]="!loading() && !error() && !estado().length"
                      emptyIcon="pi-clock" emptyTitle="No hay relojes dados de alta" [emptyHint]="gestiona() ? 'Agrega el primero con su número de serie.' : null" (retry)="cargar()">
        <app-rh-relojes-franja [relojes]="estado()" [sitios]="sitios()" [abiertaAlInicio]="true" [detalle]="true"
                               [editable]="gestiona()" (editar)="editar($event)" />
      </app-load-state>

      <app-rh-sin-persona [gestiona]="gestiona()" />
      <!-- [RH.15.x] Lo que la ley pide de los relojes y sus personas, en la plaza elegida: avisos, huellas de bajas, registro. -->
      <app-rh-cumplimiento />

      @if (lotes().length) {
        <section class="rr-card" aria-label="Lotes sin aplicar">
          <h2>Llegaron checadas que no se aplicaron</h2>
          <p class="rr-nota">El dato no se perdió: está guardado. Se aplica en cuanto la serie esté dada de alta o el reloj salga de pausa.</p>
          <ul class="rr-lotes">
            @for (l of lotes(); track l.serial_number + l.status) {
              <li>
                <span class="mono">{{ l.serial_number }}</span> · {{ l.status === 'sin_registrar' ? 'serie sin dar de alta' : 'reloj en pausa' }}
                · {{ l.lotes }} lote(s), {{ l.registros }} checadas · último {{ l.ultimo | date: 'd MMM HH:mm' }}
                @if (gestiona()) {
                  @if (l.status === 'sin_registrar') { <p-button label="Dar de alta" size="small" [text]="true" (onClick)="editarNueva(l.serial_number)" /> }
                  <p-button label="Aplicar ahora" size="small" [text]="true" [loading]="ocupado()" (onClick)="reprocesar(l.serial_number)" />
                }
              </li>
            }
          </ul>
        </section>
      }

      <section class="rr-card" aria-label="Cambios en los relojes">
        <h2>Cambios en los relojes</h2>
        <p class="rr-nota">El cambio lo ejecuta el lector en el equipo de la plaza; aquí se ve si ya quedó. Sólo se envía a los relojes donde la persona está registrada.</p>
        <div class="rr-ordenes-ctl">
          <p-select [options]="sitios()" optionLabel="name" optionValue="code" [ngModel]="sitioOrdenes()" (ngModelChange)="setSitioOrdenes($event)"
                    placeholder="Sitio" appendTo="body" ariaLabel="Sitio de los cambios" />
          <input pInputText [ngModel]="persona()" (ngModelChange)="persona.set($event)" placeholder="Número de la persona" aria-label="Número de la persona" (keydown.enter)="cargarOrdenes()" />
          <p-button label="Ver" size="small" severity="secondary" [outlined]="true" (onClick)="cargarOrdenes()" />
          @if (gestiona() && persona().trim()) {
            <input pInputText [ngModel]="nombreNuevo()" (ngModelChange)="nombreNuevo.set($event)" placeholder="Nombre nuevo en el reloj" aria-label="Nombre nuevo" maxlength="23" />
            <p-button label="Renombrar" size="small" [disabled]="!nombreNuevo().trim()" [loading]="ocupado()" (onClick)="renombrar()" />
            <p-button label="Volver a darlo de alta" size="small" [text]="true" [loading]="ocupado()" (onClick)="restaurar()" />
          }
        </div>
        @if (avisoOrdenes(); as a) { <p class="rr-banner" [class.bad]="a.mal" role="status">{{ a.texto }}</p> }
        @if (ordenes().length) {
          <ul class="rr-ordenes">
            @for (o of ordenes(); track o.id) {
              <li>
                <span class="pill" [attr.data-o]="o.status">{{ o.status }}</span>
                {{ o.command }} #{{ o.person_code }} en {{ o.label || o.serial_number }}
                @if (o.command === 'renombrar' && o.payload?.['nombre']) { → «{{ o.payload?.['nombre'] }}» }
                <small>{{ o.requested_at | date: 'd MMM HH:mm' }}@if (o.detail) { · {{ o.detail }} }</small>
                @if (gestiona() && o.status === 'pendiente') { <p-button label="Cancelar" size="small" [text]="true" (onClick)="cancelar(o)" /> }
              </li>
            }
          </ul>
        } @else if (ordenesCargadas()) {
          <p class="rr-nota">Sin cambios recientes en este sitio.</p>
        }
      </section>

      <app-side-peek [open]="peek()" (openChange)="peek.set($event)" [title]="form()?.nuevo ? 'Agregar reloj' : 'Editar reloj'" [subtitle]="form()?.serie ?? null">
        @if (form(); as f) {
          <form class="rr-form" (ngSubmit)="guardar()" aria-label="Datos del reloj">
            @if (f.nuevo) { <label>Número de serie <input pInputText name="serie" [(ngModel)]="f.serie" required /></label> }
            <label>Sitio de checado
              <p-select [options]="sitios()" optionLabel="name" optionValue="code" name="sitio" [(ngModel)]="f.site_code" appendTo="body" ariaLabel="Sitio de checado" />
            </label>
            <label>Nombre <input pInputText name="alias" [(ngModel)]="f.label" /></label>
            <label>IP <input pInputText name="ip" [(ngModel)]="f.ip_address" /></label>
            <label>Puerto <input pInputText type="number" name="puerto" [(ngModel)]="f.port" /></label>
            <label>Modo
              <p-select [options]="modos" optionLabel="label" optionValue="value" name="modo" [(ngModel)]="f.ingest_mode" appendTo="body" ariaLabel="Modo" />
            </label>
            <label>Clave de comunicación <input pInputText type="number" name="clave" [(ngModel)]="f.comm_key" /></label>
            <label class="rr-check"><input type="checkbox" name="activo" [(ngModel)]="f.is_active" /> Activo</label>
            <label class="rr-check"><input type="checkbox" name="pausa" [(ngModel)]="f.is_paused" /> En pausa (guarda lo que llegue sin aplicarlo)</label>
            <label>Nota <input pInputText name="nota" [(ngModel)]="f.notes" /></label>
            @if (avisoForm(); as a) { <p class="rr-banner bad" role="alert">{{ a }}</p> }
            <div class="rr-form-btns">
              <p-button type="submit" label="Guardar" [loading]="ocupado()" />
              <p-button label="Cancelar" [text]="true" severity="secondary" (onClick)="peek.set(false)" />
            </div>
          </form>
          <!-- [RH.26.4] La fecha de las checadas: encender o deshacer la corrección, con motivo. Sólo si hay algo que
               corregir o ya está encendida, y sólo con GESTIONAR (el panel ya lo exige). Aparte del formulario: «Guardar»
               no la toca. -->
          @if (correccionForm(); as c) {
            <section class="rr-fecha" aria-label="Fecha de las checadas">
              <h3>Fecha de las checadas</h3>
              @if (c.activa) {
                <p>Cuentan en su día real desde el {{ c.creada | date: 'd MMM' }}@if (c.por) { · {{ c.por }}}. {{ c.motivo }}</p>
                @if (c.tramos.length) {
                  <ul class="rr-tramos">
                    @for (t of c.tramos; track t.desde + t.dias) { <li>{{ tramo(t) }}</li> }
                  </ul>
                }
              } @else {
                <p>Reloj con {{ c.corrida }}. Esas checadas aparecen en otro día.</p>
                @if (c.anulada) { <p class="rr-nota">Se deshizo antes: {{ c.anulada }}</p> }
              }
              <label>Motivo
                <input pInputText name="motivoFecha" [ngModel]="motivoFecha()" (ngModelChange)="motivoFecha.set($event)"
                       [placeholder]="c.activa ? '¿Por qué se deshace?' : '¿Por qué se corrige?'" />
              </label>
              @if (avisoFecha(); as a) { <p class="rr-banner bad" role="alert">{{ a }}</p> }
              <div class="rr-form-btns">
                <p-button [label]="c.activa ? 'Deshacer corrección' : 'Corregir fecha'" severity="secondary" [outlined]="true"
                          [loading]="ocupado()" (onClick)="cambiarCorreccionFecha()" />
              </div>
            </section>
          }
        }
      </app-side-peek>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .rr-page { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-4); }
    .rr-page.emb { padding: 0; }
    .rr-emb-btns { display: flex; justify-content: flex-end; gap: var(--sp-2); flex-wrap: wrap; }
    .rr-intro { margin: 0; color: var(--text-muted); font-size: var(--fs-sm); max-width: 90ch; }
    .rr-head-btns { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
    .rr-card { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); min-width: 0; }
    .rr-card { padding: var(--sp-3) var(--sp-4); display: flex; flex-direction: column; gap: var(--sp-2); }
    .rr-card h2 { margin: 0; font-size: var(--fs-h3); color: var(--text-main); }
    .rr-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .pill { display: inline-block; padding: 1px var(--sp-2); border-radius: var(--r-pill); font-size: var(--fs-xs); white-space: nowrap; background: var(--surface-2); color: var(--text-muted); }
    .pill[data-o='hecho'] { background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .pill[data-o='pendiente'] { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .pill[data-o='error'] { background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-weight: 600; }
    .rr-lotes, .rr-ordenes { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--text-main); }
    .rr-ordenes small { color: var(--text-muted); font-size: var(--fs-xs); margin-left: var(--sp-2); }
    .rr-ordenes-ctl { display: flex; gap: var(--sp-2); flex-wrap: wrap; align-items: center; }
    .rr-banner { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm); font-size: var(--fs-sm); background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .rr-banner.bad { background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .rr-form { display: flex; flex-direction: column; gap: var(--sp-3); }
    .rr-form label { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); }
    .rr-form .rr-check { flex-direction: row; align-items: center; gap: var(--sp-2); }
    .rr-form-btns { display: flex; gap: var(--sp-2); }
    .rr-fecha { margin-top: var(--sp-4); padding-top: var(--sp-3); border-top: 1px solid var(--border-color); display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--text-main); }
    .rr-fecha h3 { margin: 0; font-size: var(--fs-sm); font-weight: 600; }
    .rr-fecha p { margin: 0; }
    .rr-fecha label { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); }
    .rr-tramos { margin: 0; padding-left: var(--sp-4); font-variant-numeric: tabular-nums; }
    @media (max-width: 40rem) {
      .rr-page { padding: var(--sp-3); }
    }
  `],
})
export class RhRelojesComponent implements OnInit {
  /**
   * `[RH.13.5]` Dentro del panel de Asistencia: sin el encabezado ni las pestañas (ya están detrás del panel) y sin el
   * margen de página. Su ruta propia (`/rh/relojes`) sólo queda para quien no ve Asistencia.
   */
  readonly embebido = input(false);
  private readonly api = inject(RhService);
  private readonly perms = inject(PermissionsService);

  readonly modos = [
    { value: 'agente', label: 'Lo lee el lector (agente)' },
    { value: 'push', label: 'El reloj envía solo (push)' },
    { value: 'manual', label: 'Manual' },
  ];

  readonly sitios = signal<HrSiteDto[]>([]);
  readonly relojes = signal<HrRelojDto[]>([]);
  readonly estado = signal<HrRelojEstadoDto[]>([]);
  readonly lotes = signal<HrLotePendienteDto[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly ocupado = signal(false);
  readonly peek = signal(false);
  readonly form = signal<FormReloj | null>(null);
  readonly avisoForm = signal<string | null>(null);
  readonly sitioOrdenes = signal<string | null>(null);
  readonly persona = signal('');
  readonly nombreNuevo = signal('');
  readonly ordenes = signal<HrOrdenDto[]>([]);
  readonly ordenesCargadas = signal(false);
  readonly avisoOrdenes = signal<{ texto: string; mal: boolean } | null>(null);

  readonly gestiona = computed(() => this.perms.has(Permission.HR_DEVICES_GESTIONAR));

  /** `[RH.26.4]` El motivo para encender o deshacer la corrección de fecha, y lo que respondió el servidor. */
  readonly motivoFecha = signal('');
  readonly avisoFecha = signal<string | null>(null);

  /**
   * `[RH.26.4]` La corrección de fecha del reloj que se está editando. null = no se ofrece: reloj nuevo, sin GESTIONAR,
   * API anterior (el campo no viene), o nada que corregir (sin fecha corrida y sin corrección encendida).
   */
  readonly correccionForm = computed(() => {
    const f = this.form();
    if (!f || f.nuevo || !this.gestiona()) return null;
    const e = this.estado().find((x) => x.serie === f.serie);
    if (!e || e.correccionFecha === undefined) return null;
    const c = e.correccionFecha;
    const corrida = fechaCorridaTexto(e);
    if (!c?.activa && !corrida) return null;
    return {
      activa: !!c?.activa, motivo: c?.motivo ?? '', por: c?.por ?? '', creada: c?.creada ?? '', tramos: c?.activa ? c.tramos : [],
      corrida, anulada: c && !c.activa ? (c.motivoAnulacion || null) : null,
    };
  });

  tramo(t: { dias: number; checadas: number; desde: string; hasta: string }): string { return tramoCorregidoTexto(t); }

  ngOnInit(): void {
    this.api.sitios().subscribe({
      next: (s) => { this.sitios.set(s); if (!this.sitioOrdenes() && s.length) this.sitioOrdenes.set(s[0].code); },
      error: () => this.sitios.set([]),
    });
    this.cargar();
  }

  cargar(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.estadoRelojes().subscribe({
      next: (e) => { this.estado.set(e); this.loading.set(false); },
      error: (e) => { this.error.set(rhError(e, 'No se pudo leer el estado de los relojes.')); this.loading.set(false); },
    });
    this.api.relojes().subscribe({ next: (r) => this.relojes.set(r), error: () => this.relojes.set([]) });
    this.api.lotesPendientes().subscribe({ next: (l) => this.lotes.set(l), error: () => this.lotes.set([]) });
  }

  editar(serie: string | null): void {
    const r = serie ? this.relojes().find((x) => x.serial_number === serie) : null;
    this.avisoForm.set(null);
    this.motivoFecha.set('');
    this.avisoFecha.set(null);
    this.form.set(r
      ? { serie: r.serial_number, nuevo: false, site_code: r.site_code ?? '', label: r.label ?? '', ip_address: r.ip_address ?? '', port: r.port,
          ingest_mode: r.ingest_mode, comm_key: r.comm_key, is_active: r.is_active, is_paused: r.is_paused, notes: r.notes ?? '' }
      : { serie: '', nuevo: true, site_code: this.sitios()[0]?.code ?? '', label: '', ip_address: '', port: 4370, ingest_mode: 'agente',
          comm_key: 0, is_active: true, is_paused: false, notes: '' });
    this.peek.set(true);
  }

  /** Una serie que mandó checadas sin estar dada de alta: el formulario ya trae su número. */
  editarNueva(serie: string): void {
    this.editar(null);
    const f = this.form();
    if (f) this.form.set({ ...f, serie });
  }

  /** Lo que se manda; público para que la prueba verifique QUÉ se envía. */
  cuerpo(f: FormReloj): HrRelojBody {
    return {
      site_code: f.site_code, label: f.label.trim() || null, ip_address: f.ip_address.trim() || null, port: Number(f.port) || 4370,
      ingest_mode: f.ingest_mode, comm_key: Number(f.comm_key) || 0, is_active: f.is_active, is_paused: f.is_paused, notes: f.notes.trim() || null,
    };
  }

  guardar(): void {
    const f = this.form();
    if (!f || !f.serie.trim() || !f.site_code) { this.avisoForm.set('Faltan el número de serie y el sitio.'); return; }
    this.ocupado.set(true);
    this.api.guardarReloj(f.serie.trim(), this.cuerpo(f)).subscribe({
      next: () => { this.ocupado.set(false); this.peek.set(false); this.cargar(); },
      error: (e) => { this.ocupado.set(false); this.avisoForm.set(rhError(e, 'No se pudo guardar el reloj.')); },
    });
  }

  /** `[RH.26.4]` Encender o deshacer la corrección de fecha del reloj abierto, con su motivo. */
  cambiarCorreccionFecha(): void {
    const f = this.form();
    const c = this.correccionForm();
    if (!f || !c) return;
    const motivo = this.motivoFecha().trim();
    if (motivo.length < 5) { this.avisoFecha.set('Escribe el motivo: 5 letras o más.'); return; }
    this.ocupado.set(true);
    this.avisoFecha.set(null);
    const pedido = c.activa ? this.api.deshacerCorreccionFecha(f.serie, motivo) : this.api.corregirFechaReloj(f.serie, motivo);
    pedido.subscribe({
      next: () => { this.ocupado.set(false); this.motivoFecha.set(''); this.cargar(); },
      error: (e) => {
        this.ocupado.set(false);
        this.avisoFecha.set(rhError(e, c.activa ? 'No se deshizo la corrección.' : 'No se corrigió la fecha.'));
      },
    });
  }

  reprocesar(serie: string): void {
    this.ocupado.set(true);
    this.api.reprocesar(serie).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        this.avisoOrdenes.set({ texto: `${serie}: ${r.aplicados} de ${r.lotes} lote(s) aplicados, ${r.aceptadas} checadas nuevas.`, mal: r.aplicados < r.lotes });
        this.cargar();
      },
      error: (e) => { this.ocupado.set(false); this.avisoOrdenes.set({ texto: rhError(e, 'No se pudieron aplicar los lotes.'), mal: true }); },
    });
  }

  setSitioOrdenes(s: string): void { this.sitioOrdenes.set(s); this.cargarOrdenes(); }

  cargarOrdenes(): void {
    const site = this.sitioOrdenes();
    if (!site) return;
    this.api.ordenes({ site_code: site, person_code: this.persona().trim() || undefined }).subscribe({
      next: (r) => { this.ordenes.set(r.ordenes); this.ordenesCargadas.set(true); },
      error: (e) => this.avisoOrdenes.set({ texto: rhError(e, 'No se pudieron leer los cambios.'), mal: true }),
    });
  }

  renombrar(): void {
    const site = this.sitioOrdenes();
    if (!site) return;
    this.ocupado.set(true);
    this.api.renombrar(site, this.persona().trim(), this.nombreNuevo()).subscribe({
      next: (r) => { this.ocupado.set(false); this.nombreNuevo.set(''); this.avisoOrdenes.set({ texto: `Quedó «${r.nombre}» en ${r.relojes} reloj(es); el lector lo aplica en el equipo.`, mal: false }); this.cargarOrdenes(); },
      error: (e) => { this.ocupado.set(false); this.avisoOrdenes.set({ texto: rhError(e, 'No se pudo enviar el cambio.'), mal: true }); },
    });
  }

  restaurar(): void {
    const site = this.sitioOrdenes();
    if (!site) return;
    this.ocupado.set(true);
    this.api.restaurar(site, this.persona().trim()).subscribe({
      next: (r) => { this.ocupado.set(false); this.avisoOrdenes.set({ texto: `Se volverá a dar de alta en ${r.relojes} reloj(es). La huella y el rostro hay que registrarlos de nuevo en el equipo.`, mal: false }); this.cargarOrdenes(); },
      error: (e) => { this.ocupado.set(false); this.avisoOrdenes.set({ texto: rhError(e, 'No se pudo enviar el cambio.'), mal: true }); },
    });
  }

  cancelar(o: HrOrdenDto): void {
    this.api.cancelarOrden(o.id).subscribe({
      next: () => this.cargarOrdenes(),
      error: (e) => this.avisoOrdenes.set({ texto: rhError(e, 'No se pudo cancelar.'), mal: true }),
    });
  }
}
