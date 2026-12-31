import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ConfirmationService, MessageService } from 'primeng/api';
import type { Subscription } from 'rxjs';
import { warehouseName, type EsperaACompras } from '@megadulces/contracts';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { AndenOrdenDetenidaComponent } from '../../almacen/anden/components/anden-orden-detenida.component';
import { AndenOrdenHechaComponent } from '../../almacen/anden/components/anden-orden-hecha.component';
import { cuandoFue, desdeCuando, proveedorCorto } from '../../almacen/anden/ordenes-del-control';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { ReceivingClaimsService } from '../receiving-claims.service';

/** Los que caben arriba sin empujar la lista de reclamos; los demás, a un clic. */
const A_LA_VISTA = 3;
/** Un camión en la puerta no espera; después, lo que Compras tiene que decir. */
const URGE: readonly EsperaACompras['clase'][] = ['camion_sin_orden', 'entro_con_otra', 'detenida', 'no_llegaron', 'llego_distinta'];
/** Lo que alguien avisó se marca atendido; una orden detenida sale sola cuando se resuelve. */
const SE_ATIENDE: ReadonlySet<EsperaACompras['clase']> = new Set(['camion_sin_orden', 'no_llegaron', 'llego_distinta']);

/**
 * `[PQ.112.23]` **Lo que la recepción le dejó a Compras además de los reclamos** (DR46, Edgar 2026-12-31): camiones sin orden, órdenes que
 * no avanzan y lo que llegó distinto. Va arriba de la lista de «Reclamos de recepción». La orden se abre en el panel, con la misma pantalla que ve quien recibe,
 * y ahí Compras contesta. Sin avisos no ocupa lugar.
 */
@Component({
  selector: 'app-compras-avisos-recepcion',
  standalone: true,
  imports: [ButtonModule, AndenOrdenDetenidaComponent, AndenOrdenHechaComponent, SidePeekComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error(); as e) {
      <p class="ca-nota" role="alert">{{ e }} <button type="button" class="ca-liga" (click)="cargar()">Reintentar</button></p>
    }
    @if (yaNoEspera(); as f) { <p class="ca-nota" role="status">La OC {{ f }} ya no espera a Compras.</p> }
    @if (casos().length; as n) {
      <section aria-labelledby="ca-t">
        <h2 id="ca-t" class="ca-h">Avisos de recepción <span class="ca-n">{{ n }}</span></h2>
        <ul class="ca-lista">
          @for (c of aLaVista(); track c.id) {
            <li class="ca-fila">
              <div class="ca-que">
                <p><b>{{ nombre(c) }}</b>&ngsp;<span class="ca-s">{{ c.oc_folio ? 'OC ' + c.oc_folio + ' · ' : '' }}{{ lugar(c) }}</span></p>
                <p>{{ c.texto }}</p>
                <p class="ca-s">{{ desde(c) }}</p>
              </div>
              <div class="ca-botones">
                @if (c.oc_folio) { <button pButton type="button" class="p-button-sm p-button-outlined" [attr.aria-label]="'Ver qué pasó con la OC ' + c.oc_folio" (click)="abrir(c)"><span class="p-button-label">Ver qué pasó</span></button> }
                @if (seAtiende(c)) {
                  <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="!!atendiendo()" [attr.aria-label]="'Marcar atendido: ' + nombre(c)" (click)="atender(c)"><span class="p-button-label">Marcar atendido</span></button>
                }
              </div>
            </li>
          }
        </ul>
        @if (n > tope) { <button type="button" class="ca-liga" [attr.aria-expanded]="todos()" (click)="todos.set(!todos())">{{ todos() ? 'Ver menos' : 'Ver los ' + n + ' avisos' }}</button> }
      </section>
    }

    <app-side-peek [open]="!!viendo()" (openChange)="!$event && cerrar()" [width]="480" title="Aviso de recepción" [subtitle]="viendo() ? lugar(viendo()!) : null">
      @if (viendo(); as v) {
        @if (v.como === 'detenida') {
          <app-anden-orden-detenida [folio]="v.oc_folio" [sucursal]="v.sucursal" [paraCompras]="true" volverA="Avisos" (volver)="cerrar()"
                                    (verOtra)="viendo.set({ oc_folio: $event, sucursal: v.sucursal, como: 'detenida' })" (yaEntro)="yaEntro(v)" (resuelta)="cargar()" />
        } @else {
          <app-anden-orden-hecha [folio]="v.oc_folio" [sucursal]="v.sucursal" [paraCompras]="true" volverA="Avisos" (volver)="cerrar()"
                                 (verOtra)="viendo.set({ oc_folio: $event.folio, sucursal: v.sucursal, como: $event.como })" />
        }
      }
    </app-side-peek>
  `,
  styles: [`
    :host { display: block; }
    .ca-h { margin: var(--sp-4) 0 var(--sp-2); font-size: var(--fs-h3); font-weight: var(--fw-bold); color: var(--text-main); }
    .ca-n { font-weight: var(--fw-regular); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ca-lista { list-style: none; margin: 0; padding: 0; background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .ca-fila { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2) var(--sp-4); padding: var(--sp-2) var(--sp-3); font-size: var(--fs-body); }
    .ca-fila + .ca-fila { border-top: 1px solid var(--border-color); }
    .ca-que { min-width: 0; overflow-wrap: anywhere; }
    .ca-que p { margin: 0; line-height: 1.4; }
    .ca-s { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ca-botones { flex: none; display: flex; flex-direction: row-reverse; gap: var(--sp-2); }
    .ca-nota { margin: var(--sp-3) 0 0; font-size: var(--fs-sm); color: var(--text-main); }
    .ca-liga { border: 0; background: none; padding: var(--sp-2) var(--sp-1); font: inherit; font-size: var(--fs-sm); color: var(--text-main); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
    .ca-liga:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    @media (max-width: 48rem) {
      .ca-fila { flex-direction: column; align-items: stretch; }
      .ca-botones { flex-direction: row; flex-wrap: wrap; }
      .ca-botones > button { flex: 1 1 auto; justify-content: center; }
    }
    @media (max-width: 48rem), (pointer: coarse) { .ca-botones > button, .ca-liga { min-height: 44px; } }
  `],
})
export class ComprasAvisosRecepcionComponent implements OnInit {
  private readonly api = inject(ReceivingClaimsService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** El filtro de sucursal de la pantalla; vacío, todas. */
  readonly sucursal = input('');
  /** Cuántos hay: la lista de abajo no dice «Nada por decidir» si aquí sí hay algo. */
  readonly cuantos = output<number>();

  readonly tope = A_LA_VISTA;
  readonly error = signal<string | null>(null);
  readonly todos = signal(false);
  readonly atendiendo = signal<string | null>(null);
  readonly viendo = signal<{ oc_folio: string; sucursal: string; como: 'detenida' | 'hecha' } | null>(null);
  /** El aviso de la campana abrió una orden que ya se resolvió. */
  readonly yaNoEspera = signal<string | null>(null);
  private readonly respuesta = signal<EsperaACompras[]>([]);
  private enCurso: Subscription | null = null;
  /** La orden que pidió el enlace, hasta que se abre. */
  private pedida: { oc: string; sucursal: string } | null = null;

  readonly casos = computed(() => this.respuesta().filter((c) => !this.sucursal() || c.sucursal === this.sucursal()).sort((a, b) => URGE.indexOf(a.clase) - URGE.indexOf(b.clase)));
  readonly aLaVista = computed(() => (this.todos() ? this.casos() : this.casos().slice(0, A_LA_VISTA)));

  readonly seAtiende = (c: EsperaACompras): boolean => SE_ATIENDE.has(c.clase);
  readonly nombre = (c: EsperaACompras): string => proveedorCorto(c.proveedor_nombre);
  readonly lugar = (c: { sucursal: string }): string => warehouseName(c.sucursal) || c.sucursal;
  /** De una orden detenida se sabe el día, no siempre la hora; de un aviso, las dos. */
  readonly desde = (c: EsperaACompras): string => (SE_ATIENDE.has(c.clase)
    ? `${c.aviso_de ? `Avisó ${c.aviso_de}` : 'Aviso de la Suite,'} ${cuandoFue(c.desde)}`
    : desdeCuando({ estado: 'detenida', motivo: c.motivo, desde: c.desde, avance: null, vale: null })?.texto ?? '');

  constructor() {
    effect(() => { const n = this.casos().length; untracked(() => this.cuantos.emit(n)); });
  }

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      const oc = q.get('orden');
      if (oc) this.pedida = { oc, sucursal: q.get('wh') ?? '' };
      // Al entrar siempre; después, sólo si otro aviso de la campana pide su orden: los filtros también mueven la dirección.
      if (oc || !this.enCurso) this.cargar();
    });
    this.destroyRef.onDestroy(() => this.enCurso?.unsubscribe());
  }

  cargar(): void {
    this.enCurso?.unsubscribe();
    this.enCurso = this.api.waiting().subscribe({
      next: (r) => { this.error.set(null); this.respuesta.set(r.casos ?? []); this.abrirLaPedida(); },
      // Lo que ya se ve se queda; sin nada a la vista, un hueco se leería como «no hay avisos».
      error: (e) => this.error.set(motivoHttp(e, 'cargar los avisos de recepción')),
    });
  }

  private abrirLaPedida(): void {
    const p = this.pedida;
    if (!p) return;
    this.pedida = null;
    const c = this.respuesta().find((x) => x.oc_folio === p.oc && (!p.sucursal || x.sucursal === p.sucursal));
    this.yaNoEspera.set(c ? null : p.oc);
    if (c) this.abrir(c);
  }

  abrir(c: EsperaACompras): void {
    if (!c.oc_folio) return;
    this.yaNoEspera.set(null);
    this.viendo.set({ oc_folio: c.oc_folio, sucursal: c.sucursal, como: SE_ATIENDE.has(c.clase) ? 'hecha' : 'detenida' });
  }

  cerrar(): void {
    this.viendo.set(null);
    // El enlace de la campana ya cumplió: al recargar no se vuelve a abrir.
    if (this.route.snapshot.queryParamMap.get('orden')) void this.router.navigate([], { relativeTo: this.route, replaceUrl: true, queryParams: { orden: null }, queryParamsHandling: 'merge' });
  }

  /** Mientras se miraba, su entrada quedó en Kepler: ya no está detenida. */
  yaEntro(v: { oc_folio: string; sucursal: string }): void {
    this.viendo.set({ ...v, como: 'hecha' });
    this.cargar();
  }

  /** Sale de la lista de todos en Compras y no regresa: por eso pregunta. */
  atender(c: EsperaACompras): void {
    if (this.atendiendo()) return;
    this.confirmar.confirm({
      header: '¿Ya lo atendiste?', message: `El aviso de ${this.nombre(c)} sale de la lista para todos en Compras.`,
      acceptLabel: 'Marcar atendido', rejectLabel: 'Regresar', rejectButtonProps: { severity: 'secondary', outlined: true },
      accept: () => {
        if (this.atendiendo()) return;
        this.atendiendo.set(c.id);
        this.api.attended(c.id).subscribe({
          next: () => { this.atendiendo.set(null); this.respuesta.update((x) => x.filter((y) => y.id !== c.id)); },
          error: (e) => {
            this.atendiendo.set(null);
            this.toast.add({ severity: 'error', summary: 'No se marcó atendido', detail: motivoHttp(e, 'marcarlo atendido') });
            if (e?.status === 409 || e?.status === 404) this.cargar();
          },
        });
      },
    });
  }
}
