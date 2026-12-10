import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, OnInit, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import type { PorCompletarDelPadron } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { AdminService } from '../admin.service';
import { generarClave, hayDesvio, problemaDarUsuario, sugerirUsuario, type FormDarUsuario } from './dar-usuario';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { haceCuanto } from '../../sucursal/sucursal-personal.util';

type Fila = PorCompletarDelPadron['filas'][number];

/**
 * `[AU.46]` → `[AU.49]` «Completar usuarios» — lo que las sucursales pre-registraron (Sucursal › Personal) y sigue sin
 * perfil. Va ARRIBA de la lista de Personas: es trabajo, la lista es consulta.
 *
 * Las cinco preguntas (`diseno` §0b):
 *  1. Qué ve, en orden: cuántos faltan; la lista, lo más reciente primero: persona, sucursal, puesto, quién la registró
 *     y si ya checa. «Darle usuario» abre un formulario corto: perfil (el del puesto, ya elegido), usuario (sugerido) y
 *     contraseña (generada), en un solo paso.
 *  2. Qué no: lo que RH dio de alta por su cuenta (no es un pedido de la sucursal) y lo que ya tiene perfil.
 *  3. Acceso: abre ABIERTA si hay alguien; un clic por persona; «Ver ficha» para todo lo demás.
 *  4. Ligada a: Sucursal › Personal (de ahí vienen) y la ficha. Sale de la lista al tener perfil.
 *  5. Le toca: a quien administra cuentas. El formulario corto pide además USUARIOS_PASSWORDS (cambiar usuario y
 *     contraseña de otra persona la exige el servidor); sin ella, «Darle usuario» abre la ficha.
 *
 * Usa los dos endpoints que ya usa la ficha: `POST /users/:id/rename` y `PUT /users/:id` (perfil + contraseña; la
 * cuenta invitada pasa a activa, `[AU.46]`). Ninguna escritura nueva.
 */
@Component({
  selector: 'app-personas-por-completar',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, ButtonModule, DialogModule, SelectModule, InputTextModule, TextareaModule,
    LoadStateComponent, FreshnessPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ppc">
      <button type="button" class="ppc-h" (click)="abierto.set(!abierto())" [attr.aria-expanded]="abierto()" aria-controls="ppc-cuerpo">
        <i class="pi" [class.pi-chevron-right]="!abierto()" [class.pi-chevron-down]="abierto()" aria-hidden="true"></i>
        <span class="ppc-t">Completar usuarios: ya están en el checador o los registró su sucursal, y no tienen usuario</span>
        @if (datos(); as d) { <span class="ppc-n" [class.ppc-n-cero]="!d.filas.length">{{ d.filas.length | number }}{{ d.truncado ? '+' : '' }}</span> }
        <span class="ppc-sub">Dale perfil, usuario y contraseña; al tener perfil sale de aquí.</span>
      </button>

      @if (abierto()) {
        <div id="ppc-cuerpo" class="ppc-b dt-scope">
          <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!cargando() && !error() && !(datos()?.filas?.length)"
                          [skeletonRows]="3" emptyIcon="pi-check-circle" emptyTitle="Nadie esperando usuario"
                          emptyHint="Cuando una sucursal registre a alguien en Sucursal › Personal, aparece aquí."
                          (retry)="cargar()">
            <div class="ppc-bar">
              <span class="ppc-u">{{ resumen() }}</span>
              <input pInputText type="search" class="ppc-buscar" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
                     enterkeyhint="search" autocomplete="off"
                     placeholder="Buscar entre quienes esperan usuario" aria-label="Buscar entre quienes esperan usuario" />
              <app-freshness-pill measures="data" [since]="datos()?.medido_at ?? null" label="Medido"></app-freshness-pill>
            </div>
            @if (datos()?.truncado) {
              <p class="ppc-aviso" role="status">Hay más de {{ datos()?.filas?.length | number }}: se muestran las que checaron más recientemente.</p>
            }
            <p-table [value]="filtradas()" size="small" class="surf-table dt-stack" dataKey="id" [tableStyle]="{ 'min-width': '52rem' }"
                     [paginator]="filtradas().length > 25" [rows]="25">
              <ng-template #header>
                <tr><th pSortableColumn="nombre">Persona <p-sorticon field="nombre" /></th>
                    <th pSortableColumn="warehouse_code">Sucursal <p-sorticon field="warehouse_code" /></th><th>Puesto</th>
                    <th>Cómo llegó</th><th pSortableColumn="ultima_checada">Última checada <p-sorticon field="ultima_checada" /></th>
                    <th class="ppc-r"></th></tr>
              </ng-template>
              <ng-template #emptymessage>
                <!-- [AU.51] Aquí sólo está quien NO tiene usuario: «nadie coincide» a secas hacía creer que la persona no
                     existe (2026-12-07: se buscó a alguien que ya tenía usuario y la pantalla decía que nadie). -->
                <tr><td colspan="6">
                  <span class="ppc-vacio">
                    <span>Nadie de quienes esperan usuario coincide con «{{ busqueda().trim() }}». Si ya tiene usuario, está en la lista de Personas.</span>
                    @if (busqueda().trim()) {
                      <button pButton type="button" class="p-button-sm p-button-text" (click)="buscarEnPersonas.emit(busqueda().trim())">
                        <span class="p-button-icon p-button-icon-left pi pi-search" aria-hidden="true"></span>
                        <span class="p-button-label">Buscar en todas las personas</span>
                      </button>
                    }
                  </span>
                </td></tr>
              </ng-template>
              <ng-template #body let-f>
                <tr>
                  <td class="dt-id" data-label="Persona" role="cell"><span class="ppc-nom">{{ f.nombre || '(sin nombre)' }}</span><span class="ppc-u mono">&#64;{{ f.username }}</span></td>
                  <td data-label="Sucursal" role="cell">{{ f.warehouse_code || '—' }}</td>
                  <td data-label="Puesto" role="cell">{{ f.position_name || 'sin puesto' }}</td>
                  <td data-label="Cómo llegó" role="cell">
                    @if (f.registrado_por) { la registró {{ f.registrado_por }} <span class="ppc-u">· {{ f.desde | date: 'dd/MM/yy' }}</span> }
                    @else { está en el checador }
                  </td>
                  <td data-label="Última checada" role="cell">
                    @if (f.ultima_checada) { {{ hace(f.ultima_checada) }} }
                    @else if (f.con_checador) { <span class="ppc-falta">nunca checó</span> }
                    @else { <span class="ppc-falta">todavía sin checador</span> }
                  </td>
                  <td class="ppc-r ppc-acc dt-actions" data-label="" role="cell">
                    <button pButton type="button" class="p-button-sm p-button-text" (click)="abrir.emit(f.id)">
                      <span class="p-button-label">Ver ficha</span>
                    </button>
                    <button pButton type="button" class="p-button-sm" severity="contrast" (click)="darUsuario(f)">
                      <span class="p-button-label">Darle usuario</span>
                    </button>
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </app-load-state>
        </div>
      }
    </section>

    <p-dialog [visible]="!!sel()" (visibleChange)="!$event && cerrar()" [modal]="true" [style]="{ width: 'min(520px, 96vw)' }"
              [header]="'Darle usuario · ' + (sel()?.nombre ?? '')" appendTo="body">
      @if (sel(); as f) {
        <form class="ppc-form" (ngSubmit)="guardar()">
          <p class="ppc-u">{{ f.position_name || 'sin puesto' }} · sucursal {{ f.warehouse_code || '—' }} · la registró {{ f.registrado_por || '—' }}</p>

          <label>Perfil de acceso
            <p-select [options]="perfiles()" [ngModel]="form().perfil" (ngModelChange)="poner('perfil', $event)" name="perfil"
                      [filter]="true" appendTo="body" placeholder="Elige su perfil" inputId="ppc-perfil"></p-select>
            <span class="ppc-u">
              @if (propuesto()) { Su puesto propone <strong>{{ propuesto() }}</strong>. }
              @else if (f.position_code) { Su puesto no propone perfil: elígelo tú. }
              @else { No tiene puesto: elige su perfil tú. }
            </span>
          </label>
          @if (desvio()) {
            <label>¿Por qué otro perfil?
              <textarea pTextarea rows="2" maxlength="300" name="motivo" [ngModel]="form().motivo" (ngModelChange)="poner('motivo', $event)"></textarea>
            </label>
          }

          <label>Usuario
            <input pInputText class="mono" name="usuario" autocomplete="off" [ngModel]="form().usuario" (ngModelChange)="poner('usuario', $event)" />
            <span class="ppc-u">Hoy tiene uno provisional: &#64;{{ f.username }}</span>
          </label>

          <label>Contraseña inicial
            <span class="ppc-clave">
              <input pInputText class="mono" name="clave" autocomplete="new-password" [ngModel]="form().clave" (ngModelChange)="poner('clave', $event)" />
              <button pButton type="button" class="p-button-sm p-button-outlined" (click)="poner('clave', nuevaClave())">
                <span class="p-button-label">Otra</span>
              </button>
            </span>
            <span class="ppc-u">Dísela en persona y no la mandes por chat: hoy la Suite no le pide cambiarla al entrar.</span>
          </label>

          @if (problema(); as p) { <p class="ppc-error" role="alert">{{ p }}</p> }
          <div class="ppc-botones">
            <button pButton type="button" class="p-button-text" (click)="cerrar()"><span class="p-button-label">Cancelar</span></button>
            <button pButton type="submit" [loading]="guardando()"><span class="p-button-label">Darle usuario</span></button>
          </div>
        </form>
      }
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .ppc { border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); }
    .ppc-h { all: unset; box-sizing: border-box; width: 100%; cursor: pointer; display: flex; align-items: center; gap: var(--sp-2);
             flex-wrap: wrap; padding: var(--sp-3) var(--sp-4); }
    .ppc-h:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; border-radius: var(--r-md); }
    .ppc-h .pi { font-size: var(--fs-micro); color: var(--fg-2); }
    .ppc-t { font-weight: var(--fw-bold); font-size: var(--fs-sm); }
    .ppc-n { background: var(--warn-soft-bg); color: var(--warn-soft-fg); border-radius: var(--r-pill); padding: 0 var(--sp-2);
             font-size: var(--fs-xs); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; }
    .ppc-n-cero { background: var(--surface-2); color: var(--fg-2); }
    .ppc-sub { margin-left: auto; font-size: var(--fs-xs); color: var(--fg-2); }
    .ppc-b { border-top: 1px solid var(--border-color); }
    .ppc-bar { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; padding: var(--sp-2) var(--sp-4); }
    .ppc-bar > .ppc-u { margin-right: auto; }
    .ppc-buscar { width: min(300px, 100%); }
    .ppc-aviso { margin: 0 var(--sp-4) var(--sp-2); font-size: var(--fs-xs); color: var(--warn-soft-fg); }
    .ppc-nom { font-weight: var(--fw-bold); }
    .ppc-u { color: var(--fg-2); font-size: var(--fs-xs); }
    .ppc-nom + .ppc-u { margin-left: var(--sp-2); }
    .ppc-falta { color: var(--warn-soft-fg); }
    .ppc-r { text-align: right; }
    .ppc-vacio { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .ppc-acc { white-space: nowrap; }
    .ppc-acc button + button { margin-left: var(--sp-1); }
    .ppc-form { display: grid; gap: var(--sp-4); }
    .ppc-form label { display: grid; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); }
    .ppc-clave { display: flex; gap: var(--sp-2); }
    .ppc-clave input { flex: 1; min-width: 0; }
    .ppc-error { color: var(--bad-fg); margin: 0; }
    .ppc-botones { display: flex; justify-content: flex-end; gap: var(--sp-2); }
  `],
})
export class PersonasPorCompletarComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly perms = inject(PermissionsService);
  private readonly destroyRef = inject(DestroyRef);

  /** El id de la persona: la página la lee completa y abre su ficha. */
  @Output() readonly abrir = new EventEmitter<string>();
  /** `[AU.49]` Se le dio usuario: el mensaje para el aviso. La página recarga la lista y las cifras. */
  @Output() readonly listo = new EventEmitter<string>();
  /** `[AU.51]` Lo buscado no espera usuario: la página lo busca entre todas las personas. */
  @Output() readonly buscarEnPersonas = new EventEmitter<string>();

  readonly abierto = signal(true);
  readonly datos = signal<PorCompletarDelPadron | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);

  /** `[AU.50]` 440 en prod: buscador compartido (sin acentos, varias palabras, cualquier orden) y un resumen. */
  readonly busqueda = signal('');
  readonly filtradas = computed(() =>
    filtrarPorBusqueda(this.datos()?.filas ?? [], this.busqueda(), (f) => [f.nombre, f.username, f.position_name, f.warehouse_code]));
  readonly resumen = computed(() => {
    const fs = this.datos()?.filas ?? [];
    const hace14 = Date.now() - 14 * 86_400_000;
    const activos = fs.filter((f) => f.ultima_checada && new Date(f.ultima_checada).getTime() >= hace14).length;
    const sucursal = fs.filter((f) => f.registrado_por).length;
    return `${activos} checaron en los últimos 14 días · ${sucursal} los registró su sucursal`;
  });
  readonly hace = haceCuanto;

  readonly sel = signal<Fila | null>(null);
  readonly form = signal<FormDarUsuario>({ perfil: null, usuario: '', clave: '', motivo: '' });
  readonly propuesto = signal<string | null>(null);
  readonly perfiles = signal<string[]>([]);
  readonly guardando = signal(false);
  readonly problema = signal<string | null>(null);
  readonly desvio = computed(() => hayDesvio(this.form().perfil, this.propuesto()));
  readonly nuevaClave = () => generarClave();

  /** Cambiar usuario y contraseña de otra persona exige USUARIOS_PASSWORDS en el servidor (`[AU.28]`, `[AU.34]`). */
  private readonly puedeDarUsuario = this.perms.has$(Permission.USUARIOS_PASSWORDS);

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.admin.porCompletar().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.datos.set(d); this.cargando.set(false); if (!d.filas.length) this.abierto.set(false); },
      error: () => { this.error.set('No se pudo leer quién espera usuario.'); this.cargando.set(false); },
    });
  }

  poner<K extends keyof FormDarUsuario>(k: K, v: FormDarUsuario[K]): void {
    this.form.update((f) => ({ ...f, [k]: v }));
    this.problema.set(null);
  }

  darUsuario(f: Fila): void {
    // Sin la llave de contraseñas el servidor rechazaría el cambio: se ofrece la ficha, que dice quién puede.
    if (!this.puedeDarUsuario()) { this.abrir.emit(f.id); return; }
    this.form.set({ perfil: null, usuario: sugerirUsuario(f.nombre), clave: generarClave(), motivo: '' });
    this.problema.set(null);
    this.propuesto.set(null);
    this.sel.set(f);
    if (!this.perfiles().length) {
      this.admin.roles().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => this.perfiles.set(r.map((x) => x.role_name).filter((n) => n && n !== 'sin_acceso')),
        error: () => this.perfiles.set([]),
      });
    }
    // `[AU.50]` El perfil del puesto viene en la fila (`positions.default_role`): ya elegido, lo normal es aceptarlo.
    // Antes se pedía a `positions/:code/propuesta`, que además lee responsabilidades; si esa lectura fallaba, la
    // pantalla decía «Su puesto no propone perfil», que era falso.
    this.propuesto.set(f.perfil_propuesto ?? null);
    if (f.perfil_propuesto) this.poner('perfil', f.perfil_propuesto);
  }

  cerrar(): void {
    if (this.guardando()) return;
    this.sel.set(null);
  }

  /**
   * Dos pasos, en este orden: 1) el usuario definitivo (si cambió); 2) perfil + contraseña. Si el 1 pasa y el 2 no, la
   * persona queda con su usuario nuevo y SIN perfil (no puede entrar): se dice tal cual y el reintento ya no lo repite.
   */
  async guardar(): Promise<void> {
    const f = this.sel();
    if (!f || this.guardando()) return;
    const form = this.form();
    const falta = problemaDarUsuario(form, this.propuesto());
    if (falta) { this.problema.set(falta); return; }
    const usuario = form.usuario.trim().toLowerCase();
    this.guardando.set(true);
    try {
      if (usuario !== f.username) {
        await firstValueFrom(this.admin.renombrarPersona(f.id, usuario, 'Usuario definitivo desde «Completar usuarios»'));
        this.sel.set({ ...f, username: usuario });
      }
    } catch (e) {
      this.guardando.set(false);
      this.problema.set(`No se pudo poner el usuario ${usuario}: ${mensajeDe(e)}`);
      return;
    }
    try {
      const body: Record<string, unknown> = { role_name: form.perfil, password: form.clave };
      if (this.desvio()) body['motivo_desvio'] = form.motivo.trim();
      await firstValueFrom(this.admin.editarPersona(f.id, body));
    } catch (e) {
      this.guardando.set(false);
      const ya = usuario !== f.username ? `Ya quedó su usuario ${usuario}, pero ` : '';
      this.problema.set(`${ya}no se le pudo dar el perfil: ${mensajeDe(e)}`);
      return;
    }
    this.guardando.set(false);
    this.sel.set(null);
    this.listo.emit(`${f.nombre ?? 'La persona'} ya puede entrar como ${usuario} (perfil ${form.perfil}). Dale su contraseña en persona.`);
    this.cargar();
  }
}

function mensajeDe(e: unknown): string {
  const err = e as HttpErrorResponse;
  const m = (err?.error as { message?: unknown } | null)?.message;
  if (typeof m === 'string' && m) return m;
  if (Array.isArray(m) && m.length) return String(m[0]);
  if (err?.status === 403) return 'no tienes permiso para esto.';
  return 'intenta de nuevo.';
}
