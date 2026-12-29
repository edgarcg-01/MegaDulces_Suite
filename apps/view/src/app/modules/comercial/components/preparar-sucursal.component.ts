import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, model, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import type { CodigoSinProducto, EstadoDePreparacion, PreparacionDeSucursal, ProductoSinLugar } from '@megadulces/contracts';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { ComercialService } from '../comercial.service';

const PALABRA: Record<EstadoDePreparacion, string> = { falta: 'Falta', revisar: 'Revisar', no_medido: 'No medido', listo: 'Listo' };
const ICONO: Record<EstadoDePreparacion, string> = { falta: 'pi-times-circle', revisar: 'pi-exclamation-circle', no_medido: 'pi-question-circle', listo: 'pi-check-circle' };
const POR_TANDA = 50;

/** «Faltan 2 cosas para poder contar» · «Lista para contar». Lo que no se midió nunca deja decir «lista». */
export function veredictoDePreparacion(p: PreparacionDeSucursal): { estado: EstadoDePreparacion; texto: string; detalle: string } {
  const de = (e: EstadoDePreparacion) => p.puntos.filter((x) => x.estado === e).length;
  const [falta, revisar, sinMedir] = [de('falta'), de('revisar'), de('no_medido')];
  const resto = [
    revisar ? `${revisar} por revisar` : '',
    sinMedir ? `${sinMedir} sin medir` : '',
  ].filter(Boolean).join(' y ');
  if (falta) return { estado: 'falta', texto: falta === 1 ? 'Falta 1 cosa para poder contar' : `Faltan ${falta} cosas para poder contar`, detalle: resto ? `Además, ${resto}.` : '' };
  if (sinMedir) return { estado: 'no_medido', texto: 'No se pudo revisar completa', detalle: `${resto}.` };
  if (revisar) return { estado: 'revisar', texto: 'Se puede contar', detalle: `Conviene ver antes ${revisar === 1 ? 'un punto' : `${revisar} puntos`}.` };
  return { estado: 'listo', texto: 'Lista para contar', detalle: '' };
}

/**
 * ⭐ `[ICR.8E.24]` **¿Está lista para contarse?** Se abre el día anterior: cada punto dice cómo está, qué se midió y quién
 * lo resuelve. Primero lo que falta. No cambia nada: enciende, ubica y aplica quien le toca, en su pantalla.
 */
@Component({
  selector: 'app-preparar-sucursal',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterLink, ButtonModule, DialogModule, SelectModule, FreshnessPillComponent, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [(visible)]="visible" [modal]="true" [draggable]="false" [dismissableMask]="true" header="¿Está lista para contarse?"
              [style]="{ width: '92vw', maxWidth: '560px' }" [contentStyle]="{ maxHeight: '76vh', overflow: 'auto' }">
      <label class="ps-et" for="ps-almacen">Sucursal</label>
      <p-select inputId="ps-almacen" class="ps-select" [options]="sucursales()" [ngModel]="almacen()" (ngModelChange)="elegir($event)" optionLabel="nombre" optionValue="id"
                placeholder="Elige la sucursal" appendTo="body"></p-select>

      @if (almacen()) {
        <app-load-state [loading]="cargando()" [error]="error()" [skeletonRows]="6" errorTitle="No se pudo revisar la sucursal" (retry)="revisar()">
          @if (dato(); as d) {
            @let v = veredicto(d);
            <div class="ps-veredicto" [attr.data-estado]="v.estado" role="status">
              <p class="ps-v"><i class="pi {{ icono[v.estado] }}" aria-hidden="true"></i> {{ v.texto }}</p>
              @if (v.detalle) { <p class="ps-v-det">{{ v.detalle }}</p> }
            </div>

            <ul class="ps-lista">
              @for (p of pendientes(); track p.clave) {
                <li class="ps-punto" [attr.data-estado]="p.estado">
                  <p class="ps-tit"><span class="ps-estado"><i class="pi {{ icono[p.estado] }}" aria-hidden="true"></i> {{ palabra[p.estado] }}</span> {{ p.titulo }}</p>
                  <p class="ps-det">{{ p.detalle }}</p>
                  @if (p.resuelve) { <p class="ps-quien">{{ p.resuelve }}</p> }
                  @if (p.clave === 'sin_lugar' && p.estado === 'revisar') {
                    @if (!sinLugar()) {
                      <button pButton type="button" size="small" severity="secondary" [outlined]="true" [loading]="cargandoLista()" (click)="verSinLugar()"><span class="p-button-label">Ver los productos</span></button>
                      @if (errorLista(); as e) { <p class="ps-error" role="alert">{{ e }}</p> }
                    } @else {
                      <p class="ps-cuantos">Mostrando {{ visibles().length }} de {{ sinLugar()!.length }}, primero los que más valor guardan.</p>
                      <ul class="ps-productos">
                        @for (x of visibles(); track x.product_id) {
                          <li><span class="ps-nombre">{{ x.nombre }}</span> <span class="ps-sku">{{ x.sku }}{{ x.marca ? ' · ' + x.marca : '' }}</span></li>
                        }
                      </ul>
                      @if (visibles().length < sinLugar()!.length) {
                        <button pButton type="button" size="small" severity="secondary" [text]="true" (click)="ver.set(ver() + tanda)"><span class="p-button-label">Ver más</span></button>
                      }
                    }
                  }
                  @if (p.clave === 'codigos' && p.estado === 'revisar') {
                    @if (!codigos()) {
                      <button pButton type="button" size="small" severity="secondary" [outlined]="true" [loading]="cargandoCodigos()" (click)="verCodigos()"><span class="p-button-label">Ver los códigos</span></button>
                      @if (errorCodigos(); as e) { <p class="ps-error" role="alert">{{ e }}</p> }
                    } @else {
                      <p class="ps-cuantos">Mostrando {{ codigosVisibles().length }} de {{ codigos()!.length }}, primero los de esta sucursal.</p>
                      <ul class="ps-productos">
                        @for (x of codigosVisibles(); track x.codigo) {
                          <li>
                            <span class="ps-nombre">{{ x.codigo }}@if (x.producto) { · {{ x.producto }} ({{ x.sku }}) }</span>
                            <span class="ps-sku">{{ x.sucursal }}{{ x.lugar ? ', ' + x.lugar : '' }} · {{ x.visto_en | date: 'dd/MM/yyyy' }}{{ x.sucursales > 1 ? ' · salió en ' + x.sucursales + ' sucursales' : '' }}</span>
                          </li>
                        }
                      </ul>
                      @if (codigosVisibles().length < codigos()!.length) {
                        <button pButton type="button" size="small" severity="secondary" [text]="true" (click)="verDeCodigos.set(verDeCodigos() + tanda)"><span class="p-button-label">Ver más</span></button>
                      }
                    }
                  }
                </li>
              }
            </ul>

            @if (listos().length) {
              <h3 class="ps-sub">Listo</h3>
              <ul class="ps-lista ps-lista--listos">
                @for (p of listos(); track p.clave) {
                  <li><i class="pi pi-check" aria-hidden="true"></i> <span><b>{{ p.titulo }}.</b> {{ p.detalle }}</span></li>
                }
              </ul>
            }

            <p class="ps-nota">El equipo no se revisa aquí: al asignar en «Quién cuenta», pega la lista y te dice quién no tiene cuenta.</p>
            <div class="ps-pie">
              <app-freshness-pill measures="data" [since]="d.medido_en" />
              <a pButton size="small" severity="secondary" [text]="true" routerLink="/almacen/ubicaciones"><span class="p-button-label">Ir a Ubicaciones</span></a>
              <button pButton type="button" size="small" severity="secondary" [outlined]="true" (click)="revisar()"><span class="p-button-label">Revisar otra vez</span></button>
            </div>
          }
        </app-load-state>
      }
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    p { margin: 0; }
    .ps-et { display: block; margin-bottom: var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .ps-select { width: 100%; margin-bottom: var(--sp-4); }
    .ps-veredicto { margin-bottom: var(--sp-4); color: var(--text-main); }
    .ps-v { font-size: var(--fs-xl); font-weight: 700; line-height: 1.25; }
    .ps-v-det { margin-top: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .ps-veredicto[data-estado='falta'] .ps-v { color: var(--bad-soft-fg); }
    .ps-veredicto[data-estado='listo'] .ps-v { color: var(--ok-soft-fg); }
    .ps-lista { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-4); }
    .ps-punto { display: grid; gap: var(--sp-1); justify-items: start; }
    .ps-tit { font-size: var(--fs-body); font-weight: 600; color: var(--text-main); }
    .ps-estado { display: inline-flex; align-items: center; gap: var(--sp-1); margin-right: var(--sp-1); padding: 0 var(--sp-2); border-radius: var(--r-pill); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); background: var(--overlay-hover); }
    .ps-punto[data-estado='falta'] .ps-estado { color: var(--bad-soft-fg); background: var(--bad-soft-bg); }
    .ps-punto[data-estado='revisar'] .ps-estado { color: var(--warn-soft-fg); background: var(--warn-soft-bg); }
    .ps-det, .ps-quien, .ps-cuantos { font-size: var(--fs-sm); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .ps-quien, .ps-cuantos { color: var(--text-muted); }
    .ps-error { font-size: var(--fs-sm); color: var(--bad-soft-fg); }
    .ps-productos { list-style: none; margin: 0; padding: 0; width: 100%; }
    .ps-productos li { display: grid; padding: var(--sp-2) 0; border-top: 1px solid var(--border-color); content-visibility: auto; contain-intrinsic-size: auto 3rem; }
    .ps-nombre { font-size: var(--fs-sm); color: var(--text-main); overflow-wrap: anywhere; }
    .ps-sku { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ps-sub { margin: var(--sp-5) 0 var(--sp-2); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); }
    .ps-lista--listos { gap: var(--sp-2); font-size: var(--fs-sm); color: var(--text-main); }
    .ps-lista--listos li { display: flex; gap: var(--sp-2); align-items: baseline; }
    .ps-lista--listos b { font-weight: 600; }
    .ps-lista--listos .pi { color: var(--ok-soft-fg); }
    .ps-nota { margin-top: var(--sp-5); font-size: var(--fs-sm); color: var(--text-muted); }
    .ps-pie { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin-top: var(--sp-4); }
    .ps-pie app-freshness-pill { margin-right: auto; }
    @media (pointer: coarse) { .ps-pie .p-button, .ps-punto .p-button { min-height: 44px; } }
  `],
})
export class PrepararSucursalComponent {
  private readonly svc = inject(ComercialService);
  private readonly destroyRef = inject(DestroyRef);

  readonly visible = model(false);
  readonly almacenes = input.required<readonly { id: string; code: string; nombre: string }[]>();
  /** Sólo sucursales: una ruta no se cuenta con un folio total. */
  readonly sucursales = computed(() => this.almacenes().filter((w) => /^[0-9]{2}$/.test(w.code)));

  readonly almacen = signal<string | null>(null);
  readonly dato = signal<PreparacionDeSucursal | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly sinLugar = signal<ProductoSinLugar[] | null>(null);
  readonly cargandoLista = signal(false);
  readonly errorLista = signal<string | null>(null);
  /** `[ICR.8E.26]` Los códigos que el catálogo no conoce. `null` = no se han pedido. */
  readonly codigos = signal<CodigoSinProducto[] | null>(null);
  readonly cargandoCodigos = signal(false);
  readonly errorCodigos = signal<string | null>(null);
  readonly verDeCodigos = signal(POR_TANDA);
  readonly codigosVisibles = computed(() => (this.codigos() ?? []).slice(0, this.verDeCodigos()));
  readonly tanda = POR_TANDA;
  readonly ver = signal(POR_TANDA);

  readonly pendientes = computed(() => (this.dato()?.puntos ?? []).filter((p) => p.estado !== 'listo'));
  readonly listos = computed(() => (this.dato()?.puntos ?? []).filter((p) => p.estado === 'listo'));
  readonly visibles = computed(() => (this.sinLugar() ?? []).slice(0, this.ver()));

  protected readonly palabra = PALABRA;
  protected readonly icono = ICONO;
  protected readonly veredicto = veredictoDePreparacion;

  elegir(id: string | null): void {
    this.almacen.set(id);
    this.dato.set(null);
    this.revisar();
  }

  revisar(): void {
    const id = this.almacen();
    if (!id) return;
    this.cargando.set(true);
    this.error.set(null);
    this.sinLugar.set(null);
    this.errorLista.set(null);
    this.ver.set(POR_TANDA);
    this.codigos.set(null);
    this.errorCodigos.set(null);
    this.verDeCodigos.set(POR_TANDA);
    this.svc.prepararSucursal(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { if (this.almacen() !== id) return; this.dato.set(d); this.cargando.set(false); },
      error: (e) => { if (this.almacen() !== id) return; this.cargando.set(false); this.error.set(motivoHttp(e, 'revisar la sucursal')); },
    });
  }

  verCodigos(): void {
    const id = this.almacen();
    if (!id || this.cargandoCodigos()) return;
    this.cargandoCodigos.set(true);
    this.errorCodigos.set(null);
    this.svc.codigosSinProducto(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => { this.cargandoCodigos.set(false); if (this.almacen() === id) this.codigos.set(l); },
      error: (e) => { this.cargandoCodigos.set(false); if (this.almacen() === id) this.errorCodigos.set(motivoHttp(e, 'leer los códigos')); },
    });
  }

  verSinLugar(): void {
    const id = this.almacen();
    if (!id || this.cargandoLista()) return;
    this.cargandoLista.set(true);
    this.errorLista.set(null);
    this.svc.productosSinLugar(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => { this.cargandoLista.set(false); if (this.almacen() === id) this.sinLugar.set(l); },
      error: (e) => { this.cargandoLista.set(false); if (this.almacen() === id) this.errorLista.set(motivoHttp(e, 'leer los productos')); },
    });
  }
}
