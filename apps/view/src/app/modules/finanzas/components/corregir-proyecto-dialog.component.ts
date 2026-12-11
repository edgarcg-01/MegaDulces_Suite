import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { warehouseName, type DetalleDeLaSolicitud, type ProyectoCorregido, type ProyectosParaCorregir } from '@megadulces/contracts';
import { SolicitudGastoService } from '../solicitud-gasto.service';
import type { ValeEsperaKepler } from '../comprobaciones.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { money } from '../../../shared/util';
import { motivoDeFalla } from './motivo-de-falla';

/** Una opción del selector de proyecto: lo de otro año sale al final, deshabilitado y con su motivo (como al pedir). */
export interface OpcionDeProyecto { codigo: string; etiqueta: string; motivo: string | null; bloqueado: boolean }

type Renglon = DetalleDeLaSolicitud['renglones'][number];

/**
 * Las opciones del catálogo de la sucursal, en el orden y con el rótulo de «Pedir un gasto». `actuales`: los proyectos que
 * ya traen los renglones; el que la sucursal ya no tiene se agrega deshabilitado y con su motivo, para que el selector lo
 * pinte en vez de verse vacío (lo encontró la revisión independiente antes del PR).
 */
export function opcionesDeProyecto(cat: Pick<ProyectosParaCorregir, 'proyectos'> | null, actuales: readonly string[] = []): OpcionDeProyecto[] {
  const todas = (cat?.proyectos ?? []).map((p) => ({
    codigo: p.codigo, etiqueta: `${p.nombre || p.codigo} · ${p.codigo}`, motivo: p.de_otro_ano ?? null, bloqueado: !!p.de_otro_ano,
  }));
  const faltan = cat ? [...new Set(actuales)].filter((c) => c && !todas.some((p) => p.codigo === c))
    .map((c) => ({ codigo: c, etiqueta: c, motivo: 'Ya no está en el catálogo de esta sucursal', bloqueado: true })) : [];
  return [...todas.filter((p) => !p.bloqueado), ...todas.filter((p) => p.bloqueado), ...faltan];
}

/**
 * Lo que propone el diálogo al abrir: el renglón frenado, con el presupuesto que ese departamento usa en Kepler (si se
 * puede elegir); los demás, con el suyo. Nada se propone que el selector no ofrezca.
 */
export function propuestaInicial(renglones: readonly Renglon[], opciones: readonly OpcionDeProyecto[]): Record<number, string | null> {
  const ofrecido = (c: string | null | undefined) => (c && opciones.some((o) => o.codigo === c && !o.bloqueado) ? c : null);
  return Object.fromEntries(renglones.map((r) => [r.linea, r.proyecto_de_otro_ano ? ofrecido(r.proyecto_sugerido?.codigo) : ofrecido(r.proyecto) ?? r.proyecto]));
}

/**
 * `[PGP.122.24]` — **Corregir el proyecto de una solicitud que no llegó a Kepler.**
 *
 * El caso (2026-12-08): dos vales de CEDIS se firmaron con presupuestos de diciembre de 2025; la Suite frenó su solicitud
 * al escribirla y «Reintentar en Kepler» volvía a caer en lo mismo, porque ninguna pantalla dejaba cambiar el proyecto.
 * Aquí sólo cambia el proyecto: el concepto, el departamento y el importe son lo que se firmó. Cada renglón frenado abre
 * con el presupuesto que su departamento usa en Kepler y cuántas veces; la persona decide. Al guardar, el servidor la
 * escribe en Kepler en el acto.
 *
 * Como el diálogo de cierre de una cancelada: sin cierre implícito, y «Cancelar» con un cambio pregunta antes de tirarlo.
 */
@Component({
  selector: 'app-corregir-proyecto-dialog',
  standalone: true,
  imports: [FormsModule, ButtonModule, DialogModule, SelectModule, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="open()" [modal]="true" [closable]="false" [closeOnEscape]="false"
              [style]="{ width: '40rem', maxWidth: '95vw' }" [draggable]="false" header="Corregir proyecto">
      @if (vale(); as v) {
        <div class="cp-form">
          <p class="cp-vale">{{ v.proveedor || 'Sin proveedor' }} · {{ sucursal(v.sucursal) }} · <span class="cp-num">{{ money(v.importe) }} con IVA</span></p>
          <app-load-state [loading]="cargando()" [error]="errorCarga()" [isEmpty]="!cargando() && !errorCarga() && !renglones().length"
                          [skeletonRows]="2" errorTitle="No se pudo cargar la solicitud" emptyTitle="La solicitud no trae renglones" (retry)="cargar()">
            @for (r of renglones(); track r.linea) {
              <div class="cp-ren" role="group" [attr.aria-labelledby]="'cp-ren-' + r.linea" [attr.aria-describedby]="describe(r)">
                <p class="cp-ren-cab" [id]="'cp-ren-' + r.linea">Renglón {{ r.linea }} · {{ r.nombre || r.concepto }} · <span class="cp-num">{{ money(r.importe) }} sin IVA</span></p>
                <p class="cp-ren-dep">{{ departamento(r.departamento) }}</p>
                @if (r.proyecto_de_otro_ano) {
                  <p class="cp-mal" [id]="'cp-mal-' + r.linea"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ inicial(r.proyecto_de_otro_ano) }}</p>
                }
                <label class="cp-lbl" [id]="'cp-pro-l-' + r.linea" [for]="'cp-pro-' + r.linea">Proyecto</label>
                <p-select class="cp-sel" [inputId]="'cp-pro-' + r.linea" [ariaLabelledBy]="'cp-pro-l-' + r.linea" appendTo="body" [options]="opciones()"
                          optionLabel="etiqueta" optionValue="codigo" optionDisabled="bloqueado" [filter]="true" filterBy="etiqueta"
                          [ngModel]="elegido()[r.linea] ?? null" (ngModelChange)="elegir(r.linea, $event)" [fluid]="true" placeholder="Elige el proyecto">
                  <!-- PrimeNG 22 no pone aria-disabled en la opción: el lector de pantalla oye el motivo aquí (como al pedir). -->
                  <ng-template #item let-p>
                    <span class="cp-opcion">{{ p.etiqueta }}@if (p.motivo) {<small class="cp-opcion-motivo"><span class="sr-only">No se puede elegir: </span>{{ p.motivo }}</small>}</span>
                  </ng-template>
                </p-select>
                @if (r.proyecto_sugerido; as s) {
                  <p class="cp-evid" [id]="'cp-evid-' + r.linea">{{ s.nombre || s.codigo }}: lo usa este departamento en {{ s.usos }} de {{ s.de }} renglones de sus solicitudes en Kepler, en los últimos 90 días</p>
                }
              </div>
            }
          </app-load-state>
          @if (error()) { <div class="cp-err" role="alert">{{ error() }}</div> }
        </div>
      }

      <ng-template #footer>
        @if (confirmClose()) {
          <span class="cp-confirm">Cambiaste un proyecto. ¿Descartarlo?</span>
          <button pButton type="button" class="cp-acc" text (click)="confirmClose.set(false)"><span class="p-button-label">Seguir</span></button>
          <button pButton type="button" class="cp-acc" severity="danger" text (click)="cerrar()"><span class="p-button-label">Descartar</span></button>
        } @else {
          <button pButton type="button" class="cp-acc" text [disabled]="saving()" (click)="pedirCerrar()"><span class="p-button-label">Cancelar</span></button>
          <button pButton type="button" class="cp-acc" [loading]="saving()" [disabled]="!!falta() || saving()" (click)="enviar()" [title]="rotulo()">
            <span class="p-button-label">{{ rotulo() }}</span></button>
        }
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .cp-form { display: flex; flex-direction: column; gap: var(--sp-4); }
    .cp-vale { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .cp-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .cp-ren { display: flex; flex-direction: column; gap: var(--sp-1); padding-top: var(--sp-3); border-top: 1px solid var(--border-color); }
    .cp-ren:first-child { border-top: 0; padding-top: 0; }
    .cp-ren-cab { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--fg-1); }
    .cp-ren-dep { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); }
    .cp-mal { margin: 0; font-size: var(--fs-sm); color: var(--bad-soft-fg); }
    .cp-lbl { margin-top: var(--sp-2); font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--fg-1); }
    .cp-evid { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); }
    /* PrimeNG corta la opción en una línea: el motivo de la deshabilitada se perdía en el teléfono (como .pg-opcion). */
    .cp-opcion { display: flex; flex-direction: column; gap: 2px; white-space: normal; min-width: 0; }
    .cp-opcion-motivo { font-size: var(--fs-xs); color: var(--fg-1); }
    .cp-err { font-size: var(--fs-sm); color: var(--bad-soft-fg); padding: var(--sp-2);
      border: 1px solid var(--bad-border, var(--border-color)); border-radius: var(--r-sm); }
    .cp-confirm { font-size: var(--fs-sm); color: var(--fg-1); margin-right: auto; }
    /* Con el dedo, 44 px (Fitts; --tap-min vale 0 con mouse): el pie y el selector medían 35 en el Fold 7 y en el celular. */
    @media (pointer: coarse) {
      .cp-acc { min-height: var(--tap-min); }
      .cp-sel { min-height: var(--tap-min); align-items: center; }
    }
  `],
})
export class CorregirProyectoDialogComponent {
  private readonly svc = inject(SolicitudGastoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly open = model(false);
  /** El vale cuya solicitud no llegó a Kepler (de la sección «Su solicitud todavía no está en Kepler»). */
  readonly vale = input<ValeEsperaKepler | null>(null);
  readonly hecho = output<ProyectoCorregido>();

  readonly money = money;
  readonly detalle = signal<DetalleDeLaSolicitud | null>(null);
  readonly catalogo = signal<ProyectosParaCorregir | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  readonly elegido = signal<Record<number, string | null>>({});
  private readonly propuesta = signal<Record<number, string | null>>({});
  readonly error = signal('');
  readonly saving = signal(false);
  readonly confirmClose = signal(false);

  readonly renglones = computed(() => this.detalle()?.renglones ?? []);
  readonly opciones = computed(() => opcionesDeProyecto(this.catalogo(), this.renglones().map((r) => r.proyecto)));
  private readonly deptos = computed(() => new Map((this.catalogo()?.departamentos ?? []).map((d) => [d.codigo, d.nombre])));

  /** Lo que cambia contra lo que se firmó: sólo eso viaja. */
  readonly cambios = computed(() => {
    const e = this.elegido();
    return this.renglones().filter((r) => e[r.linea] && e[r.linea] !== r.proyecto).map((r) => ({ renglon: r.linea, proyecto: e[r.linea] as string }));
  });

  /** Lo que falta, con la MISMA regla que el servidor: un renglón sin proyecto, o uno frenado que sigue igual. */
  readonly falta = computed<string | null>(() => {
    if (this.cargando() || this.errorCarga() || !this.detalle()) return 'la solicitud';
    const e = this.elegido();
    const sin = this.renglones().find((r) => !e[r.linea] || (r.proyecto_de_otro_ano && e[r.linea] === r.proyecto));
    if (sin) return `el proyecto del renglón ${sin.linea}`;
    return this.cambios().length ? null : 'cambiar un proyecto';
  });

  /** El rótulo del botón: mientras carga no hay nada que falte todavía; listo, dice adónde va. */
  readonly rotulo = computed(() => (this.cargando() ? 'Cargando…' : this.falta() ? `Falta: ${this.falta()}` : 'Corregir y enviar a Kepler'));

  constructor() {
    // Al abrir OTRO vale, lo del anterior no se arrastra: se vuelve a pedir su detalle y su catálogo.
    effect(() => {
      const v = this.vale();
      const abierto = this.open();
      this.error.set('');
      this.saving.set(false);
      this.confirmClose.set(false);
      if (v && abierto) this.cargar();
    }, { allowSignalWrites: true });
  }

  sucursal(code: string | null | undefined): string {
    return code ? warehouseName(code) : 'Sin sucursal';
  }

  departamento(code: string): string {
    const n = this.deptos().get(code);
    return n ? `${n} · ${code}` : code;
  }

  /** El motivo y la evidencia del renglón, para que el lector de pantalla los oiga al entrar al grupo. */
  describe(r: Renglon): string | null {
    return [r.proyecto_de_otro_ano ? `cp-mal-${r.linea}` : '', r.proyecto_de_otro_ano && r.proyecto_sugerido ? `cp-evid-${r.linea}` : ''].filter(Boolean).join(' ') || null;
  }

  inicial(t: string): string {
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }

  cargar(): void {
    const v = this.vale();
    if (!v) return;
    this.cargando.set(true);
    this.errorCarga.set(null);
    this.detalle.set(null);
    // [PGP.122.24] El catálogo de ESTA solicitud (contra su fecha y sin el alcance de quien pide), no el de «Pedir un gasto».
    forkJoin({ d: this.svc.detalle(v.id), c: this.svc.proyectosParaCorregir(v.id) }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ d, c }) => {
        if (this.vale()?.id !== v.id) return; // llegó tarde: ya se abrió otro vale
        this.catalogo.set(c);
        this.detalle.set(d);
        const p = propuestaInicial(d.renglones, opcionesDeProyecto(c, d.renglones.map((r) => r.proyecto)));
        this.propuesta.set(p);
        this.elegido.set({ ...p });
        this.cargando.set(false);
      },
      error: (e) => {
        this.cargando.set(false);
        this.errorCarga.set(motivoDeFalla(e, 'leer la solicitud'));
      },
    });
  }

  elegir(linea: number, codigo: string | null): void {
    this.elegido.update((e) => ({ ...e, [linea]: codigo }));
  }

  pedirCerrar(): void {
    const e = this.elegido();
    const p = this.propuesta();
    if (Object.keys(e).some((k) => e[Number(k)] !== p[Number(k)])) { this.confirmClose.set(true); return; }
    this.cerrar();
  }

  cerrar(): void {
    this.confirmClose.set(false);
    this.open.set(false);
  }

  enviar(): void {
    const v = this.vale();
    if (!v || this.falta() || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.svc.corregirProyecto(v.id, { cambios: this.cambios() }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.saving.set(false);
        this.hecho.emit(r);
        this.cerrar();
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(motivoDeFalla(e, 'corregir el proyecto'));
      },
    });
  }
}
