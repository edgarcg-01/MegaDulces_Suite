import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService, MessageService } from 'primeng/api';
import { environment } from '../../../../environments/environment';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';

/**
 * `[OBS.0.5]` — **Buzones de correo: desde cuál sale el correo de cada quien.**
 *
 * ── Las cinco preguntas, contestadas ANTES de maquetar (skill `diseno` §0b) ──────────────────────
 *
 * La prueba de la frase: **«¿a quién le falta decir desde qué buzón sale su correo?»** — una sola
 * pregunta, sin «y». Por eso esto NO es un catálogo de buzones: el catálogo es el residuo del
 * trabajo hecho; el trabajo es lo que falta.
 *
 * 1. **Qué ve al entrar, y en qué orden.** Primero el veredicto —cuánta gente puede firmar su
 *    correo y cuánta no—, después **lo que falta decidir**, ordenado por cuántas personas destraba
 *    cada decisión (el área de diez antes que la de una), y al final los buzones ya puestos.
 * 2. **Qué NO ve.** La lista de las ~135 personas sin buzón. No es trabajo pendiente: la empresa no
 *    les abrió cuenta de correo (rutas, telemarketing, almacén), y mostrarlas sería una lista que
 *    nadie puede resolver. Se declara su conteo y punto.
 * 3. **Accesibilidad.** Las sucursales se nombran, nunca se numeran (regla del PM). El buzón se
 *    **elige** de los que existen en vez de teclearse: un correo mal escrito no falla acá, falla
 *    horas después cuando un aviso no llega, y eso es poka-yoke, no comodidad.
 * 4. **Ligada a otro proceso.** A dos: al directorio de Google —de ahí salen las direcciones, y por
 *    eso crear un buzón NO se hace acá— y a `identity.users`, de donde sale el área y la sucursal
 *    de cada quien.
 * 5. **¿Le toca a esta pantalla?** Asignar, sí. Crear o borrar un buzón, no: eso vive en Google
 *    Workspace. Editar a una persona, tampoco: eso es `/admin/users`.
 *
 * **Jerarquía (Q.5):** primario = cuánta gente NO puede firmar · secundario = las áreas pendientes
 * · terciario = el buzón, su alcance y su nota.
 */
interface Resumen { personas: number; con_buzon: number; sin_buzon: number; por_propio: number; por_area: number; por_sucursal: number }
interface Pendiente { tipo: 'department' | 'warehouse' | 'user'; clave: string; nombre: string; personas: number; hoy_usan: string | null }
interface Buzon { id: string; scope: 'user' | 'department' | 'warehouse'; scope_key: string; aplica_a: string; email: string; display_name: string; note: string | null; personas: number }
interface Disponible { email: string; display_name: string }
interface Estado { resumen: Resumen; pendientes: Pendiente[]; buzones: Buzon[]; disponibles: Disponible[]; medido_el: string }

@Component({
  selector: 'app-admin-buzones',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule, FormsModule, ButtonModule, DialogModule, InputTextModule, SelectModule,
    TableModule, TagModule, ToastModule, ConfirmDialogModule, LoadStateComponent, FreshnessPillComponent,
    MetricStripComponent, SucursalPipe,
  ],
  providers: [MessageService, ConfirmationService],
  template: `
    <p-toast />
    <p-confirmDialog />

    <div class="surf-page">
      <header class="surf-page-head">
        <div>
          <h1>Buzones de correo</h1>
          <p class="sub">Desde qué buzón sale el correo que manda la Suite, y a quién le falta uno.</p>
          @if (estado(); as e) {
            <app-freshness-pill [since]="e.medido_el" label="Leído de la base" />
          }
        </div>
        <button pButton type="button" label="Asignar un buzón" icon="pi pi-plus"
                (click)="abrirAlta()" [disabled]="cargando()"></button>
      </header>

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" (retry)="cargar()">
        @if (estado(); as e) {
          <app-metric-strip [items]="metricas()" ariaLabel="Quien puede firmar su correo"></app-metric-strip>

          <!-- PRIMARIO: el trabajo, no el catálogo. Si no hay, se dice y no se pinta una tabla vacía. -->
          <section class="bloque">
            <h2>Falta decidir</h2>
            @if (e.pendientes.length) {
              <p class="ayuda">
                Estas áreas tienen gente y ningún buzón. Están ordenadas por cuántas personas
                destraba cada decisión.
              </p>
              <p-table [value]="e.pendientes" dataKey="clave" [rowHover]="true"
                       class="surf-table surf-table--plain dt-stack">
                <ng-template pTemplate="header">
                  <tr><th>Área</th><th class="num">Personas</th><th class="acc">Decisión</th></tr>
                </ng-template>
                <ng-template pTemplate="body" let-p>
                  <tr>
                    <td>{{ p.nombre }}</td>
                    <td class="num">{{ p.personas }}</td>
                    <td class="acc">
                      <button pButton type="button" label="Asignar" class="p-button-sm p-button-text"
                              (click)="abrirAlta('department', p.clave, p.nombre)"></button>
                    </td>
                  </tr>
                </ng-template>
              </p-table>
            } @else {
              <p class="ok">Ninguna área con gente quedó sin buzón.</p>
            }
          </section>

          <!-- SECUNDARIO: lo ya resuelto. Un buzón con cero personas NO está mal: está sin usar, y se ve. -->
          <section class="bloque">
            <h2>Buzones puestos</h2>
            <p-table [value]="e.buzones" dataKey="id" [rowHover]="true"
                     class="surf-table surf-table--plain surf-table--sticky dt-stack">
              <ng-template pTemplate="header">
                <tr>
                  <th>Aplica a</th><th>Alcance</th><th>Firma como</th>
                  <th class="num">Personas</th><th class="acc"></th>
                </tr>
              </ng-template>
              <ng-template pTemplate="body" let-b>
                <tr>
                  <td>{{ b.scope === 'warehouse' ? (b.scope_key | sucursal) : b.aplica_a }}</td>
                  <td><p-tag [value]="rotulo(b.scope)" [severity]="severidad(b.scope)" /></td>
                  <td>
                    <span class="firma">{{ b.display_name }}</span>
                    <span class="dir">{{ b.email }}</span>
                  </td>
                  <td class="num">{{ b.personas }}</td>
                  <td class="acc">
                    <button pButton type="button" icon="pi pi-trash" class="p-button-sm p-button-text quitar"
                            [attr.aria-label]="'Quitar el buzón de ' + b.aplica_a"
                            (click)="confirmarQuitar(b)"></button>
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </section>

          <p class="nota">
            Las direcciones salen del directorio de Google: acá se asigna cuál usa cada quien, no se
            crea ni se borra una cuenta. Quien no tiene buzón manda con el remitente general, y eso
            no es un error — son las personas a las que la empresa no les abrió correo.
          </p>
        }
      </app-load-state>
    </div>

    <p-dialog [(visible)]="alta" [modal]="true" [style]="{ width: '34rem' }" header="Asignar un buzón">
      <div class="form">
        <label for="bz-alcance">Alcance</label>
        <p-select inputId="bz-alcance" [options]="alcances" optionLabel="label" optionValue="value"
                  [(ngModel)]="fScope" appendTo="body" />

        <label for="bz-clave">{{ fScope === 'user' ? 'Persona (id)' : fScope === 'warehouse' ? 'Sucursal (código)' : 'Área' }}</label>
        <input pInputText id="bz-clave" [(ngModel)]="fClave" autocomplete="off" />

        <label for="bz-buzon">Buzón</label>
        <p-select inputId="bz-buzon" [options]="estado()?.disponibles || []" optionLabel="email"
                  optionValue="email" [(ngModel)]="fEmail" [filter]="true" filterBy="email"
                  [editable]="true" appendTo="body"
                  placeholder="Elegí uno de los que ya existen" />

        <label for="bz-firma">Firma como</label>
        <input pInputText id="bz-firma" [(ngModel)]="fFirma" autocomplete="off"
               placeholder="Contabilidad · Mega Dulces" />
        <small>Es lo que ve quien recibe el correo.</small>
      </div>
      <ng-template pTemplate="footer">
        <button pButton type="button" label="Cancelar" class="p-button-text" (click)="alta = false"></button>
        <button pButton type="button" label="Asignar" [disabled]="!puedeGuardar() || guardando()"
                (click)="guardar()"></button>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .surf-page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-4); }
    .surf-page-head h1 { margin: 0; font-size: var(--fs-5); font-weight: 700; }
    .sub { margin: var(--sp-1) 0 0; color: var(--text-muted); font-size: var(--fs-2); }
    .bloque { margin-top: var(--sp-7); }
    .bloque h2 { margin: 0 0 var(--sp-2); font-size: var(--fs-3); font-weight: 600; }
    .ayuda, .nota { color: var(--text-muted); font-size: var(--fs-2); margin: 0 0 var(--sp-3); }
    .nota { margin-top: var(--sp-6); }
    .ok { color: var(--text-muted); font-size: var(--fs-2); margin: 0; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .acc { text-align: right; width: 1%; white-space: nowrap; }
    .firma { display: block; }
    .dir { display: block; color: var(--text-faint); font-size: var(--fs-1); }
    .quitar { color: var(--bad-fg); }
    .form { display: grid; gap: var(--sp-2); }
    .form label { font-size: var(--fs-2); font-weight: 600; margin-top: var(--sp-2); }
    .form small { color: var(--text-muted); font-size: var(--fs-1); }
  `],
})
export class AdminBuzonesComponent {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly url = `${environment.apiUrl}/admin/buzones`;

  readonly estado = signal<Estado | null>(null);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly guardando = signal(false);

  alta = false;
  fScope: 'user' | 'department' | 'warehouse' = 'department';
  fClave = '';
  fEmail = '';
  fFirma = '';

  readonly alcances = [
    { label: 'Un área', value: 'department' },
    { label: 'Una sucursal', value: 'warehouse' },
    { label: 'Una persona', value: 'user' },
  ];

  /**
   * ⭐ Q.1 answer-first: la primera cifra es **la que falta**, no el total. Y `[OBS.0.5]` la dice en
   * llano al lado (Q.2): un número solo no explica que esa gente manda con el remitente general.
   */
  readonly metricas = computed<MetricStripItem[]>(() => {
    const r = this.estado()?.resumen;
    if (!r) return [];
    return [
      { label: 'Sin buzón propio', value: String(r.sin_buzon), sub: 'mandan con el remitente general' },
      { label: 'Pueden firmar', value: String(r.con_buzon), sub: `de ${r.personas} personas` },
      { label: 'Por su área', value: String(r.por_area), sub: 'heredan el de su departamento' },
      { label: 'Por su sucursal', value: String(r.por_sucursal), sub: 'heredan el de su plaza' },
      { label: 'Propio', value: String(r.por_propio), sub: 'asignado a la persona' },
    ];
  });

  constructor() { this.cargar(); }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.http.get<Estado>(this.url).subscribe({
      next: (e) => { this.estado.set(e); this.cargando.set(false); },
      error: (e) => { this.error.set(e?.error?.message || 'No se pudo leer el estado de los buzones.'); this.cargando.set(false); },
    });
  }

  rotulo(s: Buzon['scope']): string {
    return s === 'user' ? 'Persona' : s === 'department' ? 'Área' : 'Sucursal';
  }

  severidad(s: Buzon['scope']): 'info' | 'success' | 'warn' {
    return s === 'user' ? 'success' : s === 'department' ? 'info' : 'warn';
  }

  abrirAlta(scope?: Buzon['scope'], clave?: string, nombre?: string): void {
    this.fScope = scope || 'department';
    this.fClave = clave || '';
    this.fEmail = '';
    this.fFirma = nombre ? `${nombre} · Mega Dulces` : '';
    this.alta = true;
  }

  puedeGuardar(): boolean {
    return !!this.fClave.trim() && !!this.fEmail.trim() && !!this.fFirma.trim();
  }

  guardar(): void {
    if (!this.puedeGuardar() || this.guardando()) return;
    this.guardando.set(true);   // ⭐ síncrono en el primer clic: el doble clic del pánico no asigna dos veces
    this.http.post(this.url, {
      scope: this.fScope, scope_key: this.fClave.trim(),
      email: this.fEmail.trim(), display_name: this.fFirma.trim(),
    }).subscribe({
      next: () => {
        this.guardando.set(false); this.alta = false;
        this.toast.add({ severity: 'success', summary: 'Buzón asignado' });
        this.cargar();
      },
      error: (e) => {
        this.guardando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se asignó', detail: e?.error?.message || 'Intentá de nuevo.' });
      },
    });
  }

  confirmarQuitar(b: Buzon): void {
    this.confirm.confirm({
      header: 'Quitar el buzón',
      message: `${b.aplica_a} va a volver al remitente general${b.personas ? `, y son ${b.personas} persona(s)` : ''}. ¿Seguimos?`,
      acceptLabel: 'Quitar', rejectLabel: 'Cancelar',
      accept: () => {
        this.http.delete(`${this.url}/${b.id}`).subscribe({
          next: () => { this.toast.add({ severity: 'success', summary: 'Buzón quitado' }); this.cargar(); },
          error: (e) => this.toast.add({ severity: 'error', summary: 'No se quitó', detail: e?.error?.message || '' }),
        });
      },
    });
  }
}
