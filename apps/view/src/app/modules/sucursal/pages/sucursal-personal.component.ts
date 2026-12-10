import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { CheckboxModule } from 'primeng/checkbox';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import type { HrPersonalSucursalDto, HrPreregistroFilaDto, HrPreregistroResponse } from '@megadulces/contracts';
import { SucursalPersonalService } from '../sucursal-personal.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FORM_VACIO, TEXTO_FALTA, cuerpoDeCorreccion, cuerpoDelRegistro, faltaDato, haceCuanto, type FormRegistro } from '../sucursal-personal.util';
import { filtrarPorBusqueda } from '@megadulces/ui-web';

/**
 * `[AU.46]` **Personal de la sucursal** (`/sucursal/personal`), sobre el pre-registro de `[RH.23]`.
 *
 * David (2026-12-03): «a las encargadas les aparezcan los de su sucursal para que ellos completen los datos y nosotros
 * darle un usuario: nombre completo, puesto, horario». Las dos fuentes: quien ya checa sin registro y el alta a mano.
 *
 * ── Las cinco preguntas (skill `diseno` §0b) ────────────────────────────────────────────────────
 * 1. Qué ve y en qué orden: cuántos le faltan; los que checaron sin registro (el más reciente primero) con «Completar»;
 *    debajo, los que dio de alta a mano y todavía no checan. «Dar de alta a alguien nuevo» arriba a la derecha.
 * 2. Qué no: códigos de otras sucursales, cuentas, roles, contraseñas (eso es de Administración).
 * 3. Accesibilidad: todo a un clic; el formulario propone a quien ya dio de alta antes que crear otra persona.
 *    `[AU.51]` En «Tu personal», primero a quien le falta nombre completo o puesto, con «Corregir» (David, 2026-12-07:
 *    «el propósito es que pudieran agregar sus nombres completos»; sin eso Administración no le puede dar usuario).
 * 4. Ligado a: «Completar usuarios» de Administración (`/admin/users`), donde a cada uno se le da usuario.
 * 5. Le toca: encargados y auxiliares de sucursal (`HR_PREREGISTRO_CAPTURAR`); la sucursal la pone el servidor.
 *
 * Jerarquía: primario = cuántos faltan; secundario = cada persona y su botón; terciario = código, plaza, última checada.
 */
@Component({
  selector: 'app-sucursal-personal',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, ButtonModule, SelectModule, DialogModule, InputTextModule, InputNumberModule,
    CheckboxModule, ToastModule, LoadStateComponent, FreshnessPillComponent, MetricStripComponent],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast></p-toast>
    <div class="surf-page in sp-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Personal de la sucursal</h1>
          @if (resp()?.sucursal; as s) { <p class="surf-page-sub">Sucursal {{ s }}</p> }
        </div>
        <div class="sp-head-acc">
          <app-freshness-pill measures="fetch" [since]="cargadoEn()" [staleAfterSec]="600"></app-freshness-pill>
          <button pButton type="button" class="p-button-sm p-button-text" (click)="cargar()" [disabled]="cargando()" aria-label="Volver a leer"><span class="pi pi-refresh" aria-hidden="true"></span></button>
          @if (resp()?.sucursal) {
            <button pButton type="button" class="p-button-sm" (click)="abrirNueva()"><span class="pi pi-user-plus" aria-hidden="true"></span><span class="p-button-label">Dar de alta a alguien nuevo</span></button>
          }
        </div>
      </header>

      <app-load-state [loading]="cargando() && !resp()" [error]="error()" [isEmpty]="false" (retry)="cargar()">
        @if (resp(); as r) {
          @if (r.motivo) { <p class="sp-aviso" role="status">{{ r.motivo }}</p> }
          @if (r.sucursal) {
            <p class="sp-veredicto" role="status">{{ veredicto() }}</p>
            <app-metric-strip class="sp-kpis" [items]="kpis()" density="compact" ariaLabel="Personal de la sucursal por registrar"></app-metric-strip>

            <section class="sp-blk dt-scope" aria-labelledby="sp-h-checan">
              <h2 id="sp-h-checan">Checan y no tienen registro <span class="sp-n">{{ r.filas.length }}</span></h2>
              @if (r.filas.length) {
                <p-table [value]="r.filas" dataKey="enrollment_id" size="small" class="sp-table dt-stack">
                  <ng-template #header>
                    <tr><th>Nombre en el checador</th><th>Código</th><th>Plaza</th><th>Última checada</th><th></th></tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td class="dt-id" data-label="Nombre en el checador" role="cell">{{ f.nombre_reloj || '(sin nombre)' }}</td>
                      <td class="mono" data-label="Código" role="cell">{{ f.codigo }}</td>
                      <td data-label="Plaza" role="cell">{{ f.site_name }}</td>
                      <td data-label="Última checada" role="cell">{{ hace(f.ultima_checada) }} <span class="sp-sub">· {{ f.checadas_14d }} {{ f.checadas_14d === 1 ? 'checada' : 'checadas' }} en 14 días</span></td>
                      <td class="sp-acc dt-actions" data-label="" role="cell"><button pButton type="button" class="p-button-sm" (click)="abrirCompletar(f)"><span class="p-button-label">Completar</span></button></td>
                    </tr>
                  </ng-template>
                </p-table>
              } @else {
                <p class="sp-vacio">Nadie checa sin registro en los últimos 14 días.</p>
              }
            </section>

            <section class="sp-blk" aria-labelledby="sp-h-mano">
              <h2 id="sp-h-mano">Dados de alta, todavía sin checador <span class="sp-n">{{ r.sin_checador.length }}</span></h2>
              <p class="sp-sub">Su horario se pone cuando checan por primera vez: aparecerán arriba y en «Completar» eliges su nombre.</p>
              @if (r.sin_checador.length) {
                <ul class="sp-lista">
                  @for (p of r.sin_checador; track p.user_id) {
                    <li><strong>{{ p.nombre }}</strong> <span class="sp-sub">· {{ p.puesto || 'sin puesto' }} · desde {{ p.desde | date: 'd MMM' }}</span></li>
                  }
                </ul>
              }
            </section>

            <!-- [AU.48] Toda su gente, aquí y no en Configuración de la suite (que ya no es de la encargada). -->
            <section class="sp-blk dt-scope" aria-labelledby="sp-h-personal">
              <div class="sp-h-fila">
                <h2 id="sp-h-personal">Tu personal <span class="sp-n">{{ r.personal.length }}</span></h2>
                <div class="sp-h-acc">
                  @if (faltanN()) {
                    <label class="sp-check"><p-checkbox [binary]="true" [ngModel]="verSoloFaltan()" (ngModelChange)="soloFaltan.set($event)"
                      name="soloFaltan" inputId="sp-solo-faltan"></p-checkbox> Sólo a quien le faltan datos ({{ faltanN() }})</label>
                  }
                  <input pInputText class="sp-buscar" type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
                         placeholder="Buscar por nombre o puesto" aria-label="Buscar en tu personal" />
                </div>
              </div>
              <p class="sp-sub">{{ sinUsuario() }} sin usuario todavía (se los da Administración) · {{ sinChecar() }} no checaron en 30 días.
                @if (faltanN()) { A {{ faltanN() }} les falta nombre completo o puesto: corrígelos y Administración ya les puede dar usuario. }</p>
              <p-table [value]="personalFiltrado()" dataKey="user_id" size="small" class="sp-table dt-stack"
                       [paginator]="personalFiltrado().length > 25" [rows]="25">
                <ng-template #header>
                  <tr><th pSortableColumn="nombre">Nombre <p-sorticon field="nombre" /></th><th>Puesto</th>
                      <th pSortableColumn="ultima_checada">Última checada <p-sorticon field="ultima_checada" /></th><th>Usuario</th><th></th></tr>
                </ng-template>
                <ng-template #body let-p>
                  <tr>
                    <td class="dt-id" data-label="Nombre" role="cell">{{ p.nombre }}
                      @if (falta(p); as fd) { <span class="sp-falta sp-falta-blk">{{ textoFalta[fd] }}</span> }</td>
                    <td data-label="Puesto" role="cell">{{ p.puesto || 'sin puesto' }}</td>
                    <td data-label="Última checada" role="cell">
                      @if (p.ultima_checada) { {{ hace(p.ultima_checada) }} }
                      @else if (p.con_checador) { <span class="sp-falta">no checó en 30 días</span> }
                      @else { <span class="sp-falta">sin checador</span> }
                    </td>
                    <td data-label="Usuario" role="cell">@if (p.tiene_usuario) { tiene } @else { <span class="sp-falta">todavía no</span> }</td>
                    <td class="sp-acc dt-actions" data-label="" role="cell">
                      @if (!p.tiene_usuario) {
                        <button pButton type="button" class="p-button-sm" [class.p-button-outlined]="!falta(p)" (click)="abrirCorregir(p)"><span class="p-button-label">Corregir</span></button>
                      }
                    </td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td colspan="5">{{ busqueda() ? 'Nadie coincide con «' + busqueda() + '».' : 'No hay personas registradas en tu sucursal.' }}</td></tr>
                </ng-template>
              </p-table>
            </section>
          }
        }
      </app-load-state>
    </div>

    <!-- Completar el registro de un código del checador -->
    <p-dialog [visible]="!!fila()" (visibleChange)="!$event && cerrar()" [modal]="true" [style]="{ width: 'min(560px, 96vw)' }"
              [header]="'Completar registro · código ' + (fila()?.codigo ?? '')" appendTo="body">
      @if (fila(); as f) {
        <form class="sp-form" (ngSubmit)="guardar()">
          <p class="sp-sub">En el checador aparece como <strong>{{ f.nombre_reloj || '(sin nombre)' }}</strong> · {{ f.site_name }}</p>
          <label>¿Quién es?
            <p-select [options]="opcionesQuien()" optionLabel="label" optionValue="value" [ngModel]="form().quien"
                      (ngModelChange)="poner('quien', $event)" name="quien" appendTo="body" inputId="sp-quien"></p-select>
          </label>
          @if (form().quien === 'nueva') {
            <fieldset class="sp-grupo"><legend>Datos</legend>
              <label>Nombre completo
                <input pInputText name="nombre" [ngModel]="form().nombre" (ngModelChange)="poner('nombre', $event)" autocomplete="off" />
              </label>
              <label>Puesto
                <p-select [options]="puestos()" optionLabel="nombre" optionValue="code" [filter]="true" filterBy="nombre"
                          [ngModel]="form().puesto" (ngModelChange)="poner('puesto', $event)" name="puesto" appendTo="body"
                          placeholder="Elige su puesto" inputId="sp-puesto"></p-select>
              </label>
            </fieldset>
          }
          <label>Departamento en el reporte
            <p-select [options]="seccionesDe(f.site_code)" [editable]="true" [ngModel]="form().seccion" (ngModelChange)="poner('seccion', $event ?? '')"
                      name="seccion" appendTo="body" placeholder="Elige o escribe" inputId="sp-seccion"></p-select>
          </label>
          <fieldset class="sp-grupo"><legend>Horario de lunes a viernes</legend>
            <div class="sp-fila3">
              <label>Entrada <input pInputText type="time" name="entrada" [ngModel]="form().entrada" (ngModelChange)="poner('entrada', $event)" /></label>
              <label>Salida <input pInputText type="time" name="salida" [ngModel]="form().salida" (ngModelChange)="poner('salida', $event)" /></label>
              <label>Comida (min)
                <p-inputnumber name="comida" [ngModel]="form().comida" (ngModelChange)="poner('comida', $event)" [min]="0" [max]="180" inputId="sp-comida" class="sp-num" [inputStyle]="{ width: '100%' }"></p-inputnumber>
              </label>
            </div>
            <label class="sp-check"><p-checkbox [binary]="true" name="sabado" [ngModel]="form().sabado" (ngModelChange)="poner('sabado', $event)" inputId="sp-sab"></p-checkbox> Trabaja el sábado</label>
            @if (form().sabado) {
              <div class="sp-fila3">
                <label>Entrada sábado <input pInputText type="time" name="sabEntrada" [ngModel]="form().sabEntrada" (ngModelChange)="poner('sabEntrada', $event)" /></label>
                <label>Salida sábado <input pInputText type="time" name="sabSalida" [ngModel]="form().sabSalida" (ngModelChange)="poner('sabSalida', $event)" /></label>
              </div>
            }
          </fieldset>
          @if (problema(); as p) { <p class="sp-error" role="alert">{{ p }}</p> }
          <div class="sp-botones">
            <button pButton type="button" class="p-button-text" (click)="cerrar()"><span class="p-button-label">Cancelar</span></button>
            <button pButton type="submit" [loading]="guardando()"><span class="p-button-label">Guardar</span></button>
          </div>
        </form>
      }
    </p-dialog>

    <!-- [AU.51] Corregir nombre completo y puesto de alguien de mi personal sin usuario -->
    <p-dialog [visible]="!!corr()" (visibleChange)="!$event && corr.set(null)" [modal]="true"
              [style]="{ width: 'min(480px, 96vw)' }" header="Corregir datos" appendTo="body">
      @if (corr(); as c) {
        <form class="sp-form" (ngSubmit)="guardarCorreccion()">
          <p class="sp-sub">Hoy aparece como <strong>{{ c.nombre }}</strong>. Escríbelo como está en su identificación: con eso Administración le da su usuario.</p>
          <label>Nombre completo
            <input pInputText name="cNombre" [ngModel]="cNombre()" (ngModelChange)="cNombre.set($event); problema.set(null)" autocomplete="off" />
          </label>
          <label>Puesto
            <p-select [options]="puestos()" optionLabel="nombre" optionValue="code" [filter]="true" filterBy="nombre"
                      [ngModel]="cPuesto()" (ngModelChange)="cPuesto.set($event); problema.set(null)" name="cPuesto" appendTo="body"
                      placeholder="Elige su puesto" inputId="sp-cpuesto"></p-select>
          </label>
          @if (problema(); as p) { <p class="sp-error" role="alert">{{ p }}</p> }
          <div class="sp-botones">
            <button pButton type="button" class="p-button-text" (click)="corr.set(null)"><span class="p-button-label">Cancelar</span></button>
            <button pButton type="submit" [loading]="guardando()"><span class="p-button-label">Guardar</span></button>
          </div>
        </form>
      }
    </p-dialog>

    <!-- Alta a mano -->
    <p-dialog [visible]="nuevaAbierta()" (visibleChange)="!$event && nuevaAbierta.set(false)" [modal]="true"
              [style]="{ width: 'min(480px, 96vw)' }" header="Dar de alta a alguien nuevo" appendTo="body">
      <form class="sp-form" (ngSubmit)="guardarNueva()">
        <p class="sp-sub">Para quien acaba de entrar y todavía no está en el checador. Su horario se pone cuando cheque por primera vez.</p>
        <label>Nombre completo
          <input pInputText name="nNombre" [ngModel]="nNombre()" (ngModelChange)="nNombre.set($event)" autocomplete="off" />
        </label>
        <label>Puesto
          <p-select [options]="puestos()" optionLabel="nombre" optionValue="code" [filter]="true" filterBy="nombre"
                    [ngModel]="nPuesto()" (ngModelChange)="nPuesto.set($event)" name="nPuesto" appendTo="body"
                    placeholder="Elige su puesto" inputId="sp-npuesto"></p-select>
        </label>
        @if (problema(); as p) { <p class="sp-error" role="alert">{{ p }}</p> }
        <div class="sp-botones">
          <button pButton type="button" class="p-button-text" (click)="nuevaAbierta.set(false)"><span class="p-button-label">Cancelar</span></button>
          <button pButton type="submit" [loading]="guardando()"><span class="p-button-label">Dar de alta</span></button>
        </div>
      </form>
    </p-dialog>
  `,
  styles: [`
    .sp-head-acc { display: flex; gap: var(--sp-2); align-items: center; }
    .sp-veredicto { font-size: var(--fs-lg); font-weight: var(--fw-bold); margin: 0 0 var(--sp-4); }
    .sp-aviso { padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); margin: 0 0 var(--sp-4); }
    .sp-blk { margin-bottom: var(--sp-6); }
    .sp-blk h2 { font-size: var(--fs-body); font-weight: var(--fw-bold); margin: 0 0 var(--sp-2); display: flex; gap: var(--sp-2); align-items: baseline; }
    .sp-n { color: var(--fg-3); font-weight: var(--fw-medium); font-variant-numeric: tabular-nums; }
    .sp-sub { color: var(--fg-3); font-size: var(--fs-sm); }
    .sp-vacio { color: var(--fg-2); }
    .sp-acc { text-align: right; }
    .sp-lista { list-style: none; padding: 0; margin: var(--sp-2) 0 0; display: grid; gap: var(--sp-1); }
    .sp-form { display: grid; gap: var(--sp-3); }
    .sp-form label { display: grid; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); }
    .sp-grupo { border: 0; padding: 0; margin: 0; display: grid; gap: var(--sp-2); }
    .sp-grupo legend { font-weight: var(--fw-bold); font-size: var(--fs-sm); margin-bottom: var(--sp-1); }
    .sp-fila3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: var(--sp-2); }
    .sp-form label.sp-check { display: flex; align-items: center; gap: var(--sp-2); }
    .sp-error { color: var(--bad-fg); margin: 0; font-size: var(--fs-sm); }
    .sp-kpis { display: block; margin-bottom: var(--sp-5); }
    .sp-num { display: block; width: 100%; }
    .sp-fila3 > label { min-width: 0; }
    .sp-h-fila { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .sp-buscar { width: min(280px, 100%); }
    .sp-h-acc { display: flex; gap: var(--sp-3); align-items: center; flex-wrap: wrap; justify-content: flex-end; flex: 1 1 auto; }
    .sp-h-acc .sp-check { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); white-space: nowrap; }
    .sp-falta-blk { display: block; font-size: var(--fs-sm); font-weight: var(--fw-medium); }
    .sp-falta { color: var(--warn-soft-fg); }
    .sp-botones { display: flex; justify-content: flex-end; gap: var(--sp-2); }
    .mono { font-family: var(--font-mono); }
  `],
})
export class SucursalPersonalComponent implements OnInit {
  private readonly api = inject(SucursalPersonalService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  readonly resp = signal<HrPreregistroResponse | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly guardando = signal(false);
  readonly problema = signal<string | null>(null);

  readonly fila = signal<HrPreregistroFilaDto | null>(null);
  readonly form = signal<FormRegistro>({ ...FORM_VACIO });
  readonly nuevaAbierta = signal(false);
  readonly nNombre = signal('');
  readonly nPuesto = signal<string | null>(null);

  readonly puestos = computed(() => this.resp()?.puestos ?? []);

  /** `[AU.48]` Tu personal, con el buscador compartido (sin acentos, varias palabras, cualquier orden). */
  readonly busqueda = signal('');
  readonly personalFiltrado = computed(() => {
    const todos = this.resp()?.personal ?? [];
    const base = this.verSoloFaltan() ? todos.filter((p) => faltaDato(p)) : todos;
    return filtrarPorBusqueda(base, this.busqueda(), (p) => [p.nombre, p.puesto]);
  });
  readonly sinUsuario = computed(() => (this.resp()?.personal ?? []).filter((p) => !p.tiene_usuario).length);
  readonly sinChecar = computed(() => (this.resp()?.personal ?? []).filter((p) => !p.ultima_checada).length);

  /** `[AU.51]` A quién le falta nombre completo o puesto. Con alguno, la lista abre mostrando sólo a ellos. */
  readonly falta = faltaDato;
  readonly textoFalta = TEXTO_FALTA;
  readonly faltanN = computed(() => (this.resp()?.personal ?? []).filter((p) => faltaDato(p)).length);
  /** `null` = lo que decida la lista (sólo los que faltan, si hay); la persona lo cambia con la casilla. */
  readonly soloFaltan = signal<boolean | null>(null);
  readonly verSoloFaltan = computed(() => this.soloFaltan() ?? this.faltanN() > 0);
  readonly corr = signal<HrPersonalSucursalDto | null>(null);
  readonly cNombre = signal('');
  readonly cPuesto = signal<string | null>(null);

  readonly kpis = computed<MetricStripItem[]>(() => {
    const r = this.resp();
    return [
      { label: 'Checan sin registro', value: r?.filas.length ?? 0, format: 'number', tone: r?.filas.length ? 'warn' : 'default' },
      { label: 'Sin checador todavía', value: r?.sin_checador.length ?? 0, format: 'number' },
      { label: 'Les faltan datos', value: this.faltanN(), format: 'number', tone: this.faltanN() ? 'warn' : 'default' },
    ];
  });
  readonly hace = haceCuanto;

  readonly veredicto = computed(() => {
    const r = this.resp();
    if (!r) return '';
    const n = r.filas.length;
    const m = r.sin_checador.length;
    const k = this.faltanN();
    if (!n && !m && !k) return 'Todo tu personal está registrado.';
    const partes: string[] = [];
    if (n) partes.push(`${n} ${n === 1 ? 'persona checa' : 'personas checan'} sin registro`);
    if (m) partes.push(`${m} sin checador todavía`);
    if (k) partes.push(`a ${k} ${k === 1 ? 'le falta' : 'les falta'} nombre completo o puesto`);
    return partes.join(' · ');
  });

  /** Primero los que la sucursal ya dio de alta y los que propone el motor; «Es alguien nuevo» al final. */
  readonly opcionesQuien = computed(() => {
    const f = this.fila();
    const r = this.resp();
    const vistos = new Set<string>();
    const ops: Array<{ label: string; value: string }> = [];
    for (const c of f?.candidatos ?? []) {
      if (vistos.has(c.user_id)) continue;
      vistos.add(c.user_id);
      ops.push({ label: `${c.nombre} (ya existe)`, value: c.user_id });
    }
    for (const p of r?.sin_checador ?? []) {
      if (vistos.has(p.user_id)) continue;
      vistos.add(p.user_id);
      ops.push({ label: `${p.nombre} (la diste de alta)`, value: p.user_id });
    }
    ops.push({ label: 'Es alguien nuevo', value: 'nueva' });
    return ops;
  });

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.pendientes().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.resp.set(r); this.cargadoEn.set(new Date()); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.error.set(mensajeDe(e, 'No se pudo leer el personal de la sucursal.')); this.cargando.set(false); },
    });
  }

  seccionesDe(site: string): string[] {
    return this.resp()?.secciones[site] ?? [];
  }

  poner<K extends keyof FormRegistro>(k: K, v: FormRegistro[K]): void {
    this.form.update((f) => ({ ...f, [k]: v }));
    this.problema.set(null);
  }

  abrirCompletar(f: HrPreregistroFilaDto): void {
    // Si el motor ya sugiere a alguien, se propone; si no, «alguien nuevo» con el nombre del checador como punto de partida.
    const sugerido = f.candidatos.find((c) => c.sugerido)?.user_id;
    this.form.set({ ...FORM_VACIO, quien: sugerido ?? 'nueva', nombre: sugerido ? '' : (f.nombre_reloj ?? '') });
    this.problema.set(null);
    this.fila.set(f);
  }

  cerrar(): void {
    this.fila.set(null);
    this.problema.set(null);
  }

  guardar(): void {
    const f = this.fila();
    if (!f || this.guardando()) return;
    const r = cuerpoDelRegistro(this.form());
    if ('error' in r) { this.problema.set(r.error); return; }
    this.guardando.set(true);
    this.api.completar(f.enrollment_id, r.body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.guardando.set(false);
        this.cerrar();
        this.toast.add({ severity: 'success', summary: 'Registro completo', detail: `${res.nombre}: Administración le dará su usuario.` });
        this.cargar();
      },
      error: (e: HttpErrorResponse) => { this.guardando.set(false); this.problema.set(mensajeDe(e)); },
    });
  }

  /** `[AU.51]` El nombre de hoy como punto de partida (si es el apodo del reloj, se completa encima). */
  abrirCorregir(p: HrPersonalSucursalDto): void {
    this.cNombre.set(p.nombre === '(sin nombre)' ? '' : p.nombre);
    this.cPuesto.set(p.puesto_code);
    this.problema.set(null);
    this.corr.set(p);
  }

  guardarCorreccion(): void {
    const p = this.corr();
    if (!p || this.guardando()) return;
    const r = cuerpoDeCorreccion(this.cNombre(), this.cPuesto());
    if ('error' in r) { this.problema.set(r.error); return; }
    this.guardando.set(true);
    this.api.corregir(p.user_id, r.body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.guardando.set(false);
        this.corr.set(null);
        this.toast.add({ severity: 'success', summary: 'Datos corregidos', detail: `${res.nombre}: Administración ya le puede dar su usuario.` });
        this.cargar();
      },
      error: (e: HttpErrorResponse) => { this.guardando.set(false); this.problema.set(mensajeDe(e)); },
    });
  }

  abrirNueva(): void {
    this.nNombre.set('');
    this.nPuesto.set(null);
    this.problema.set(null);
    this.nuevaAbierta.set(true);
  }

  guardarNueva(): void {
    if (this.guardando()) return;
    const nombre = this.nNombre().trim();
    if (nombre.split(/\s+/).filter((p) => p.length > 1).length < 2) { this.problema.set('Escribe su nombre completo (nombre y apellidos).'); return; }
    if (!this.nPuesto()) { this.problema.set('Elige su puesto.'); return; }
    this.guardando.set(true);
    this.api.nueva({ nombre, puesto_code: this.nPuesto() as string }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.guardando.set(false);
        this.nuevaAbierta.set(false);
        this.toast.add({ severity: 'success', summary: 'Dado de alta', detail: `${res.nombre}: cuando cheque por primera vez, completa su horario.` });
        this.cargar();
      },
      error: (e: HttpErrorResponse) => { this.guardando.set(false); this.problema.set(mensajeDe(e)); },
    });
  }
}

function mensajeDe(e: HttpErrorResponse, siNo = 'No se pudo guardar. Intenta de nuevo.'): string {
  const m = (e?.error as { message?: unknown } | null)?.message;
  if (typeof m === 'string' && m) return m;
  if (Array.isArray(m) && m.length) return String(m[0]);
  if (e?.status === 403) return 'No tienes permiso para registrar personal de la sucursal.';
  return siNo;
}
