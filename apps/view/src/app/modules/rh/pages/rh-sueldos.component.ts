import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { HttpErrorResponse, HttpParams } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { rxResource } from '@angular/core/rxjs-interop';
import { tap } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import type {
  HrHistoriaSueldoDto, HrImportesSueldoDto, HrPersonaBuscadaDto, HrSueldoSinPersonaDto, HrSueldosDto, HrSueldoVigenteDto,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { RhService } from '../rh.service';
import { NominaSueldosService } from '../nomina-sueldos.service';
import { fechaEnPalabras } from '../cheques-nomina-formato';
import { CAMPOS_DE_SUELDO, aCampo, efectivoDe, lecturaDeSueldos, leerFormulario, pesos } from '../sueldo-formato';

type Campos = Record<keyof HrImportesSueldoDto, string>;
const VACIO: Campos = { weeklyPayMinor: '', bankMinor: '', baseMinor: '', pantryMinor: '', punctualityMinor: '', attendanceMinor: '' };

/**
 * `[NE.4.4]` R4a · **Sueldo pactado** (`/rh/sueldos`, tipo `catalogo`) — lo que cada persona recibe a
 * la semana, entre banco y efectivo, con vigencia. Con D4 el efectivo será «pactado − neto del banco».
 *
 * Ficha de pantalla:
 *  1. Ve, en orden: las tres cifras del estado —con sueldo, esperando su persona y lo pactado a la
 *     semana— con la edad de la lectura; luego los que esperan (se ligan aquí); luego la lista de
 *     sueldos vigentes, por nombre.
 *  2. No ve: el desglose y la historia (a un clic, en el panel de la persona).
 *  3. Alcance: buscable por nombre, con «N de M»; orden por nombre, importe y fecha; total de lo
 *     que se ve al pie; la búsqueda queda en la dirección.
 *  4. Ligas: viene de la carga única del Access (o de un cambio en la Suite); va al recibo de R5.
 *  5. Le toca: RH lo cambia (`tania_solorio`) y Dirección lo ve (`jesus_carrillo`), con su propia llave.
 *
 * Jerarquía: primario = la lectura; secundario = lo que espera su persona; terciario = la lista.
 * Cambiar un sueldo es relevarlo desde una fecha: el vigente se cierra el día antes, la historia no se edita.
 */
@Component({
  selector: 'app-rh-sueldos',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
  imports: [
    FormsModule, ButtonModule, DialogModule, InputTextModule, TableModule, ToastModule,
    LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SidePeekComponent,
  ],
  template: `
    <section class="surf-page sp-page">
      <header class="surf-page-head">
        <div>
          <h1>Sueldo pactado</h1>
          <p class="su-sub">Lo pactado a la semana, antes de impuestos y deducciones de nómina.</p>
        </div>
        <div class="su-head-der">
          <app-freshness-pill measures="fetch" [since]="leidoEn()" label="Leído" />
          <button pButton type="button" id="su-dar" (click)="abrirAlta()">Dar sueldo</button>
        </div>
      </header>

      <app-load-state [loading]="res.isLoading()" [error]="error()" [isEmpty]="false" (retry)="res.reload()">
        @if (datos(); as d) {
          <!-- Q.1 answer-first: primero las tres cifras que definen el estado, y debajo la frase
               que las explica (Q.2). El importe sale de la funcion pesos, que declara «sin dato» si
               el servidor no mandó un número: nunca se pinta un cero que no se midió. -->
          <app-metric-strip [items]="cifras()" ariaLabel="Resumen de los sueldos pactados" />
          <p class="su-lectura">{{ lectura() }}</p>

          @if (d.sinPersona.length) {
            <section class="su-bloque" aria-labelledby="su-sin-t">
              <h2 id="su-sin-t">Del Access, sin persona en la Suite ({{ d.sinPersona.length }})</h2>
              <div class="dt-scope">
                <p-table [value]="sinPersonaFilas()" class="surf-table surf-table--plain dt-stack" [sortMode]="'single'"
                         [tableStyle]="{ 'min-width': '34rem' }">
                  <ng-template #header>
                    <tr>
                      <th pSortableColumn="accessName" scope="col">Nombre en el Access <p-sort-icon field="accessName" /></th>
                      <th pSortableColumn="accessCode" scope="col">Número <p-sort-icon field="accessCode" /></th>
                      <th pSortableColumn="semanal" scope="col" class="comm-num">Pactado a la semana, antes de impuestos <p-sort-icon field="semanal" /></th>
                      <th scope="col"><span class="sr-only">Acción</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-s>
                    <tr>
                      <td data-label="Nombre en el Access"><span class="su-nombre">{{ s.accessName || 'sin nombre' }}</span></td>
                      <td data-label="Número">{{ s.accessCode }}</td>
                      <td data-label="Pactado a la semana, antes de impuestos" class="comm-num">{{ pesos(s.weeklyPayMinor) }}</td>
                      <td class="su-acc"><button pButton type="button" size="small" [text]="true" (click)="abrirLiga(s)">Ligar</button></td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr>
                      <td colspan="2">Total que espera su persona</td>
                      <td class="comm-num" data-label="Total a la semana, antes de impuestos">{{ pesos(totalSinPersona()) }}</td>
                      <td></td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            </section>
          }

          <section class="su-bloque" aria-labelledby="su-vig-t">
            <div class="su-barra">
              <h2 id="su-vig-t">Sueldos vigentes <span class="su-cuenta">{{ visibles().length }} de {{ d.vigentes.length }}</span></h2>
              <input pInputText type="search" class="su-buscar" enterkeyhint="search" autocomplete="off"
                     placeholder="Buscar por nombre" aria-label="Buscar por nombre"
                     [ngModel]="busqueda()" (ngModelChange)="buscar($event)" />
            </div>
            @if (!d.vigentes.length) {
              <p class="su-vacio">Nadie tiene sueldo vigente todavía.</p>
            } @else {
              <div class="dt-scope">
                <p-table [value]="visibles()" class="surf-table surf-table--plain surf-table--sticky dt-stack" [sortMode]="'single'"
                         sortField="nombre" [sortOrder]="1" [tableStyle]="{ 'min-width': '36rem' }">
                  <ng-template #header>
                    <tr>
                      <th pSortableColumn="nombre" scope="col">Persona <p-sort-icon field="nombre" /></th>
                      <th pSortableColumn="semanal" scope="col" class="comm-num">Pactado a la semana, antes de impuestos <p-sort-icon field="semanal" /></th>
                      <th pSortableColumn="validFrom" scope="col">Desde <p-sort-icon field="validFrom" /></th>
                      <th scope="col">Origen</th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-v>
                    <tr class="su-fila" tabindex="0" (click)="abrirPersona(v)" (keydown.enter)="abrirPersona(v)">
                      <td data-label="Persona"><span class="su-nombre">{{ v.nombre }}</span></td>
                      <td data-label="Pactado a la semana, antes de impuestos" class="comm-num">{{ pesos(v.weeklyPayMinor) }}</td>
                      <td data-label="Desde">{{ dia(v.validFrom) }}</td>
                      <td data-label="Origen">{{ v.source === 'access' ? 'Access' : 'Suite' }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr>
                      <td>Total de lo que se ve</td>
                      <td class="comm-num" data-label="Total a la semana, antes de impuestos">{{ pesos(totalVisible()) }}</td>
                      <td colspan="2"></td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            }
          </section>
        }
      </app-load-state>

      <app-side-peek [open]="!!persona()" (openChange)="!$event && persona.set(null)"
                     [title]="persona()?.nombre ?? ''" subtitle="Sueldo pactado">
        @if (persona(); as p) {
          <dl class="su-ficha">
            @for (c of campos; track c.campo) {
              <dt>{{ c.rotulo }}</dt><dd class="comm-num">{{ pesos(p[c.campo]) }}</dd>
              @if (c.campo === 'bankMinor') {
                <dt>En efectivo</dt><dd class="comm-num">{{ pesos(efectivoDe(p)) }}</dd>
              }
            }
            <dt>Rige desde</dt><dd>{{ dia(p.validFrom) }}</dd>
            <dt>Lo decidió</dt><dd>{{ p.authority }}</dd>
          </dl>
          <button pButton type="button" id="su-cambiar" (click)="abrirCambio(p)">Cambiar sueldo</button>
          <h3 class="su-h3">Historia</h3>
          @if (historia.hasValue() && historia.value(); as h) {
            <ul class="su-historia">
              @for (t of h.tramos; track t.id) {
                <li><span class="comm-num">{{ pesos(t.weeklyPayMinor) }}</span>
                  · {{ dia(t.validFrom) }} → {{ t.validTo ? dia(t.validTo) : 'vigente' }}
                  · {{ t.source === 'access' ? 'Access' : 'Suite' }} · {{ t.authority }}</li>
              }
            </ul>
          } @else if (historia.error()) {
            <p class="su-nota">No se pudo leer la historia.</p>
          } @else {
            <p class="su-nota">Leyendo la historia…</p>
          }
        }
      </app-side-peek>

      <p-dialog [visible]="!!formulario()" (visibleChange)="!$event && cerrarFormulario()" [modal]="true"
                [header]="tituloFormulario()" [style]="{ width: '32rem' }" [breakpoints]="{ '640px': '100vw' }" [draggable]="false">
        @if (formulario(); as f) {
          <div class="su-form">
            @if (f.tipo === 'alta' && !f.userId) {
              <label for="su-q">Persona</label>
              <div class="su-buscador">
                <input pInputText id="su-q" autocomplete="off" enterkeyhint="search" placeholder="Nombre o apellidos"
                       [ngModel]="qPersona()" (ngModelChange)="qPersona.set($event)" (keydown.enter)="buscarPersona()" />
                <button pButton type="button" size="small" severity="secondary"
                        [disabled]="qPersona().trim().length < 2 || buscando()" (click)="buscarPersona()">Buscar</button>
              </div>
              @for (c of candidatos(); track c.user_id) {
                <button pButton type="button" size="small" [text]="true" (click)="elegirPersona(c)">{{ c.nombre }}</button>
              }
            }
            @if (f.tipo !== 'liga') {
              <label for="su-desde">Rige desde</label>
              <input pInputText id="su-desde" type="date" [ngModel]="desde()" (ngModelChange)="desde.set($event)" />
              @for (c of campos; track c.campo) {
                <label [for]="'su-' + c.campo">{{ c.rotulo }}{{ c.campo === 'weeklyPayMinor' ? ' (antes de impuestos y deducciones)' : c.campo === 'bankMinor' ? ' (bruto, antes de deducciones; vacío = todo en efectivo)' : '' }}</label>
                <input pInputText [id]="'su-' + c.campo" inputmode="decimal" autocomplete="off" placeholder="0.00"
                       [ngModel]="valores()[c.campo]" (ngModelChange)="poner(c.campo, $event)" />
              }
              <label for="su-aut">Quién lo decidió</label>
              <input pInputText id="su-aut" autocomplete="off" [ngModel]="autoridad()" (ngModelChange)="autoridad.set($event)" />
            } @else {
              <p class="su-nota">{{ f.sinPersona?.accessName }} · {{ pesos(f.sinPersona?.weeklyPayMinor) }} a la semana. Busca a la persona en la Suite.</p>
              <div class="su-buscador">
                <input pInputText id="su-q" autocomplete="off" enterkeyhint="search" placeholder="Nombre o apellidos" aria-label="Buscar a la persona en la Suite"
                       [ngModel]="qPersona()" (ngModelChange)="qPersona.set($event)" (keydown.enter)="buscarPersona()" />
                <button pButton type="button" size="small" severity="secondary"
                        [disabled]="qPersona().trim().length < 2 || buscando()" (click)="buscarPersona()">Buscar</button>
              </div>
              @for (c of candidatos(); track c.user_id) {
                <button pButton type="button" size="small" [text]="true" [class.su-elegida]="f.userId === c.user_id" (click)="elegirPersona(c)">{{ c.nombre }}</button>
              }
            }
          </div>
        }
        <ng-template #footer>
          <span class="su-falta">{{ falta() }}</span>
          <button pButton type="button" [text]="true" severity="secondary" (click)="cerrarFormulario()">Cancelar</button>
          <button pButton type="button" id="su-guardar"
                  [disabled]="!!falta() || guardando()" [loading]="guardando()" (click)="guardar()">{{ formulario()?.tipo === 'liga' ? 'Ligar' : 'Guardar' }}</button>
        </ng-template>
      </p-dialog>

      <p-toast position="bottom-right" />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .sp-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .su-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    /* La edad del dato va junto a la acción, no debajo del título: quien decide mira los dos a la vez.
       Envuelve en pantalla angosta para que el botón no se salga (M.5: nada de scroll horizontal). */
    .su-head-der { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .su-lectura { margin: 0; font-size: var(--fs-lg); font-weight: var(--fw-medium); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .su-bloque { display: flex; flex-direction: column; gap: var(--sp-2); }
    .su-bloque h2 { margin: 0; font-size: var(--fs-body); color: var(--fg-1); }
    .su-barra { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; justify-content: space-between; }
    .su-cuenta { font-weight: var(--fw-regular); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .su-buscar { flex: 1 1 16rem; max-width: 24rem; }
    .su-nombre { font-weight: var(--fw-medium); color: var(--fg-1); }
    .su-acc { white-space: nowrap; text-align: right; }
    .su-fila { cursor: pointer; }
    .su-fila:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; }
    .su-vacio, .su-nota { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .su-ficha { display: grid; grid-template-columns: auto 1fr; gap: var(--sp-1) var(--sp-4); margin: 0 0 var(--sp-4); font-size: var(--fs-sm); }
    .su-ficha dt { color: var(--text-muted); }
    .su-ficha dd { margin: 0; color: var(--fg-1); }
    .su-h3 { margin: var(--sp-5) 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-1); }
    .su-historia { margin: 0; padding-left: var(--sp-4); display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); }
    .su-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .su-buscador { display: flex; gap: var(--sp-2); }
    .su-buscador input { flex: 1 1 auto; }
    .su-elegida { font-weight: var(--fw-medium); }
    .su-falta { margin-right: auto; font-size: var(--fs-sm); color: var(--text-muted); }
  `],
})
export class RhSueldosComponent {
  private readonly svc = inject(NominaSueldosService);
  private readonly rh = inject(RhService);
  private readonly avisos = inject(MessageService);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  readonly campos = CAMPOS_DE_SUELDO;
  readonly efectivoDe = efectivoDe;
  readonly busqueda = signal(this.route.snapshot.queryParamMap.get('q') ?? '');

  /**
   * §9 · Cuándo se trajo esta lectura. Se marca cuando el servidor contesta, no cuando se pide: un
   * dato que tardó 9 s en llegar no es de hace 9 s. Sin esto la pantalla se lee como «al día».
   */
  readonly leidoEn = signal<Date | null>(null);

  readonly res = rxResource({ stream: () => this.svc.listar().pipe(tap(() => this.leidoEn.set(new Date()))) });
  // En error, `value()` lanza: se lee sólo si hay valor, y el error lo dice `error()`.
  readonly datos = computed<HrSueldosDto | null>(() => (this.res.hasValue() ? this.res.value() : null));
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer los sueldos') : null;
  });
  readonly lectura = computed(() => lecturaDeSueldos(this.datos()));

  /**
   * Q.1 · Las tres cifras que definen el estado, en el orden de la decisión: cuántos están, cuántos
   * faltan de ligar y cuánto suma a la semana. Las tres salen del `resumen` que ya manda el
   * servidor; ninguna se calcula acá, así que no pueden discrepar de lo que dice la lista.
   *
   * ⛔ El importe lleva su aclaración: es lo pactado **antes de impuestos y deducciones de nómina**,
   * igual que el subtítulo. Un monto sin eso no se publica.
   */
  readonly cifras = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    if (!d) return [];
    const { conSueldo, sinPersona, semanalMinor } = d.resumen;
    return [
      { label: 'Con sueldo vigente', value: conSueldo, format: 'number', sub: 'personas' },
      { label: 'Esperan su persona', value: sinPersona, format: 'number', tone: sinPersona > 0 ? 'bad' : undefined, sub: 'del Access, sin ligar' },
      { label: 'Pactado a la semana', value: pesos(semanalMinor), format: 'text', sub: 'antes de impuestos y deducciones' },
    ];
  });

  /** Las filas con el importe como número, para ordenar (el texto en centavos no ordena bien). */
  /** Con el importe como número, para ordenar. */
  readonly sinPersonaFilas = computed(() => (this.datos()?.sinPersona ?? []).map((s) => ({ ...s, semanal: Number(s.weeklyPayMinor) })));
  private readonly filas = computed(() => (this.datos()?.vigentes ?? []).map((v) => ({ ...v, semanal: Number(v.weeklyPayMinor) })));
  readonly visibles = computed(() => filtrarPorBusqueda(this.filas(), this.busqueda(), (v) => [v.nombre]));
  readonly totalSinPersona = computed(() => (this.datos()?.sinPersona ?? []).reduce((s, v) => s + BigInt(v.weeklyPayMinor), 0n).toString());
  readonly totalVisible = computed(() => this.visibles().reduce((s, v) => s + BigInt(v.weeklyPayMinor), 0n).toString());

  // ── El panel de una persona ──────────────────────────────────────────────────────────────────
  readonly persona = signal<HrSueldoVigenteDto | null>(null);
  readonly historia = rxResource({
    params: () => this.persona()?.userId,
    stream: ({ params }) => this.svc.historia(params),
  });

  // ── El formulario: dar, cambiar o ligar ─────────────────────────────────────────────────────
  readonly formulario = signal<{ tipo: 'alta' | 'cambio' | 'liga'; userId: string | null; nombre: string | null; sinPersona?: HrSueldoSinPersonaDto; llave: string } | null>(null);
  readonly desde = signal('');
  readonly valores = signal<Campos>({ ...VACIO });
  readonly autoridad = signal('');
  readonly qPersona = signal('');
  readonly candidatos = signal<HrPersonaBuscadaDto[]>([]);
  readonly buscando = signal(false);
  readonly guardando = signal(false);

  readonly tituloFormulario = computed(() => {
    const f = this.formulario();
    if (!f) return '';
    if (f.tipo === 'liga') return 'Ligar con su persona';
    if (f.tipo === 'cambio') return `Cambiar el sueldo de ${f.nombre}`;
    return f.nombre ? `Dar sueldo a ${f.nombre}` : 'Dar sueldo';
  });

  readonly falta = computed(() => {
    const f = this.formulario();
    if (!f) return '';
    if (!f.userId) return 'Falta elegir a la persona.';
    if (f.tipo === 'liga') return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.desde())) return 'Falta la fecha desde la que rige.';
    const l = leerFormulario(this.valores());
    if (!l.ok) return `Revisa «${l.rotulo}»: pesos con hasta dos decimales.`;
    if (!this.autoridad().trim()) return 'Falta quién lo decidió.';
    return '';
  });

  pesos(m: string | null | undefined) { return pesos(m); }
  dia(f: string) { return fechaEnPalabras(f); }

  buscar(q: string): void {
    this.busqueda.set(q);
    const path = this.location.path().split('?')[0];
    this.location.replaceState(path, q.trim() ? new HttpParams().set('q', q.trim()).toString() : '');
  }

  abrirPersona(v: HrSueldoVigenteDto): void { this.persona.set(v); }

  private nuevaLlave(): string { return globalThis.crypto.randomUUID(); }

  abrirAlta(): void {
    this.reiniciar();
    this.formulario.set({ tipo: 'alta', userId: null, nombre: null, llave: this.nuevaLlave() });
  }

  abrirCambio(p: HrSueldoVigenteDto): void {
    this.reiniciar();
    this.valores.set(Object.fromEntries(CAMPOS_DE_SUELDO.map(({ campo }) => [campo, aCampo(p[campo])])) as Campos);
    this.formulario.set({ tipo: 'cambio', userId: p.userId, nombre: p.nombre, llave: this.nuevaLlave() });
  }

  abrirLiga(s: HrSueldoSinPersonaDto): void {
    this.reiniciar();
    const palabras = (s.accessName ?? '').trim().split(/\s+/).slice(0, 2).join(' ');
    this.qPersona.set(palabras);
    this.formulario.set({ tipo: 'liga', userId: null, nombre: s.accessName, sinPersona: s, llave: this.nuevaLlave() });
    if (palabras.length >= 2) this.buscarPersona();
  }

  private reiniciar(): void {
    this.desde.set(''); this.valores.set({ ...VACIO }); this.autoridad.set('');
    this.qPersona.set(''); this.candidatos.set([]);
  }

  cerrarFormulario(): void {
    if (this.guardando()) return;
    this.formulario.set(null);
  }

  poner(campo: keyof HrImportesSueldoDto, v: string): void {
    this.valores.update((x) => ({ ...x, [campo]: v }));
  }

  buscarPersona(): void {
    const q = this.qPersona().trim();
    if (q.length < 2 || this.buscando()) return;
    this.buscando.set(true);
    this.rh.buscarPersonas(q).subscribe({
      next: (r) => { this.candidatos.set(r); this.buscando.set(false); },
      error: (e: HttpErrorResponse) => {
        this.buscando.set(false);
        this.avisos.add({ severity: 'error', summary: 'No se pudo buscar', detail: motivoHttp(e, 'buscar a la persona') });
      },
    });
  }

  elegirPersona(c: HrPersonaBuscadaDto): void {
    this.formulario.update((f) => (f ? { ...f, userId: c.user_id, nombre: f.tipo === 'liga' ? f.nombre : c.nombre } : f));
  }

  guardar(): void {
    const f = this.formulario();
    if (!f || this.falta() || this.guardando() || !f.userId) return;
    this.guardando.set(true);
    const listo = (resumen: string) => {
      this.guardando.set(false);
      this.formulario.set(null);
      this.persona.set(null);
      this.avisos.add({ severity: 'success', summary: resumen });
      this.res.reload();
    };
    const fallo = (e: HttpErrorResponse) => {
      this.guardando.set(false);
      this.avisos.add({ severity: 'error', summary: 'No se guardó', detail: motivoHttp(e, 'guardar el sueldo') });
    };
    if (f.tipo === 'liga') {
      this.svc.ligar(f.sinPersona!.id, f.userId).subscribe({ next: () => listo('Sueldo ligado'), error: fallo });
      return;
    }
    const l = leerFormulario(this.valores());
    if (!l.ok) { this.guardando.set(false); return; }
    this.svc.cambiar(f.userId, { ...l.importes, desde: this.desde(), autoridad: this.autoridad().trim(), idempotencyKey: f.llave })
      .subscribe({ next: (r) => listo(r.cerrado ? `Sueldo cambiado desde ${fechaEnPalabras(r.tramo.validFrom)}` : 'Sueldo dado'), error: fallo });
  }
}
