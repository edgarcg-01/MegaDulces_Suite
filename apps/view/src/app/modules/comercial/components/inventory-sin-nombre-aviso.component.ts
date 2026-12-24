import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { HttpClient, type HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { timer, switchMap, catchError, of } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { environment } from '../../../../environments/environment';

/**
 * ⭐⭐ `[ICR.Z1.17]` «Atiende ahora» · **productos sin nombre**. En cuadre a cero, lo que no se anota
 * con su producto pasa a cero: una merma falsa. Un código que no casa con ningún producto queda
 * anotado en el servidor y el supervisor le pone nombre desde aquí.
 *
 * Las cinco preguntas (skill `diseno` §0b):
 *  1. Qué ve y en qué orden: «N productos sin identificar» y, por renglón, anaquel · nivel · código ·
 *     cuánto y quién, con UN botón [Ponerle nombre]. Lo más viejo primero (lleva más esperando).
 *  2. Qué no ve: teórico, existencia, dinero (el conteo está abierto). Otras zonas (lo filtra el servidor).
 *  3. Accesibilidad: un toque abre la búsqueda por nombre (la de ICR.M49, productos del folio);
 *     objetivos de 44 px; Enter busca; nada depende sólo del color.
 *  4. Ligado a: la captura del contador (el escaneo con código desconocido) y la compuerta (no se
 *     firma el acta mientras quede alguno). Al ponerle nombre, entra al folio a nombre de quien contó.
 *  5. ¿Le toca aquí? Sí: es trabajo del supervisor en el piso; el contador sigue contando.
 *
 * ⛔ Una lectura fallida nunca se pinta como «0»: se dice «No se pudo leer» con [Reintentar].
 */
interface Pendiente {
  id: string;
  barcode: string;
  cantidad: number;
  unit: string | null;
  anaquel: string;
  nivel: number | null;
  contado_por_nombre: string;
  cuando: string;
  /** `[ICR.Z1.31]` Lo que el folio ya sabe de este código (alguien lo escaneó y eligió el producto). */
  ya_se_sabe?: { product_id: string; sku: string | null; product_name: string | null; identificado_por: string[] } | null;
}
/** `[ICR.Z1.31]` Un producto sugerido en el diálogo, con por qué. */
interface Sugerencia { product_id: string; sku: string | null; product_name: string | null; por: ('nivel' | 'marca')[] }
export function porQueSugerido(por: readonly ('nivel' | 'marca')[]): string {
  if (por.includes('nivel') && por.includes('marca')) return 'en este nivel · misma marca';
  if (por.includes('nivel')) return 'en este nivel';
  return por.includes('marca') ? 'misma marca' : '';
}
type Lectura =
  | { medido: true; total_folio: number; pendientes: Pendiente[] }
  | { medido: false; motivo: string };
interface Candidato { product_id: string; sku: string | null; product_name: string | null }

const UNIDADES: Record<string, [string, string]> = {
  PZA: ['pieza', 'piezas'], PZ: ['pieza', 'piezas'], CJA: ['caja', 'cajas'], CJ: ['caja', 'cajas'],
  PAQ: ['paquete', 'paquetes'], KG: ['kilo', 'kilos'], BLS: ['bolsa', 'bolsas'], EXH: ['exhibidor', 'exhibidores'],
};
export function unidadDicha(unit: string | null, n: number): string {
  const u = String(unit ?? '').toUpperCase();
  if (!u) return n === 1 ? 'unidad' : 'unidades';
  const m = UNIDADES[u];
  return m ? (n === 1 ? m[0] : m[1]) : u;
}
export function dondeDicho(p: { anaquel: string; nivel: number | null }): string {
  const a = p.anaquel === 'Sin rack' ? 'sin rack' : p.anaquel;
  return p.nivel != null ? `${a} · nivel ${p.nivel}` : a;
}

@Component({
  selector: 'app-inventory-sin-nombre-aviso',
  standalone: true,
  imports: [FormsModule, ButtonModule, DialogModule, InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (lectura(); as l) {
      @if (!l.medido) {
        <p class="sn-nomedido">Productos sin nombre: no se pudo saber si hay. {{ l.motivo }}</p>
      } @else if (l.pendientes.length) {
        <div class="sn" role="group" [attr.aria-label]="titulo()">
          <p class="sn-titulo"><i class="pi pi-question-circle" aria-hidden="true"></i> <b>{{ titulo() }}</b>{{ frenaElActa() ? ' · no se puede firmar el acta hasta ponerles nombre' : ' · ponles nombre para que cuenten' }}</p>
          <ul class="sn-lista">
            @for (p of l.pendientes; track p.id) {
              <li class="sn-fila">
                <span class="sn-txt"><b>{{ donde(p) }}</b> · código {{ p.barcode }} · {{ p.cantidad }} {{ unidad(p.unit, p.cantidad) }} · anotó {{ p.contado_por_nombre }}
                  @if (p.ya_se_sabe; as s) { <span class="sn-sabe">Ya se sabe: es <b>{{ s.product_name || s.sku }}</b> (lo identificó {{ s.identificado_por.join(', ') }})</span> }
                </span>
                @if (p.ya_se_sabe; as s) {
                  <button pButton type="button" class="sn-btn" [disabled]="guardando()" (click)="confirmar(p, s)"><span class="p-button-label">Confirmar</span></button>
                }
                <button pButton type="button" severity="secondary" [outlined]="true" class="sn-btn" (click)="abrir(p)"><span class="p-button-label">{{ p.ya_se_sabe ? 'Es otro' : 'Ponerle nombre' }}</span></button>
              </li>
            }
          </ul>
          @if (l.total_folio > l.pendientes.length) {
            <p class="sn-nota">Hay {{ l.total_folio - l.pendientes.length }} más en otras zonas: los atiende su supervisor.</p>
          }
        </div>
      } @else if (l.total_folio > 0) {
        <p class="sn-nota">{{ l.total_folio }} sin nombre en otras zonas: los atiende su supervisor.@if (frenaElActa()) { El acta no se firma hasta que tengan nombre. }</p>
      }
    } @else if (error()) {
      <p class="sn-nomedido">No se pudo leer los productos sin nombre.
        <button pButton type="button" size="small" [text]="true" class="sn-btn" (click)="cargar()"><span class="p-button-label">Reintentar</span></button>
      </p>
    }
    @if (hecho(); as h) { <p class="sn-hecho" role="status"><i class="pi pi-check" aria-hidden="true"></i> {{ h }}</p> }

    <p-dialog [visible]="!!elegido()" (visibleChange)="!$event && cerrar()" [modal]="true" [style]="{ width: '34rem' }" [breakpoints]="{ '640px': '100vw' }" header="Ponerle nombre">
      @if (elegido(); as p) {
        <p class="sn-que"><b>{{ p.cantidad }} {{ unidad(p.unit, p.cantidad) }}</b> en {{ donde(p) }} · código {{ p.barcode }}</p>
        @if (sugerencias(); as ss) {
          @if (ss.length) {
            <p class="sn-label">¿Es alguno de estos?</p>
            <ul class="sn-lista sn-sugeridos">
              @for (c of ss; track c.product_id) {
                <li class="sn-fila">
                  <span class="sn-txt">{{ c.product_name || 'Producto sin nombre en el catálogo' }}@if (c.sku) { · {{ c.sku }} } <span class="sn-por">· {{ porQue(c.por) }}</span></span>
                  <button pButton type="button" class="sn-btn" [disabled]="guardando()" (click)="asignar(p, c)"><span class="p-button-label">Es este</span></button>
                </li>
              }
            </ul>
          }
        }
        <label class="sn-label" for="sn-buscar">Escribe el nombre del producto</label>
        <div class="sn-buscar">
          <input pInputText id="sn-buscar" type="search" enterkeyhint="search" autocomplete="off" [ngModel]="texto()" (ngModelChange)="texto.set($event)" (keydown.enter)="buscar()" placeholder="Ej. kinder delice" />
          <button pButton type="button" class="sn-btn" [disabled]="texto().trim().length < 3 || buscando()" (click)="buscar()"><span class="p-button-label">Buscar</span></button>
        </div>
        @if (buscando()) { <p class="sn-nota">Buscando…</p> }
        @else if (candidatos(); as cs) {
          @if (cs.length) {
            <ul class="sn-lista">
              @for (c of cs; track c.product_id) {
                <li class="sn-fila">
                  <span class="sn-txt">{{ c.product_name || 'Producto sin nombre en el catálogo' }}@if (c.sku) { · {{ c.sku }} }</span>
                  <button pButton type="button" class="sn-btn" [disabled]="guardando()" (click)="asignar(p, c)"><span class="p-button-label">Es este</span></button>
                </li>
              }
            </ul>
          } @else { <p class="sn-nota">No encontré productos del folio con ese nombre. Prueba con otra palabra (la marca o el tamaño).</p> }
        }
        @if (falla(); as f) { <p class="sn-nomedido" role="alert">{{ f }}</p> }
      }
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .sn { display: flex; flex-direction: column; gap: var(--sp-2); margin-bottom: var(--sp-3); }
    .sn-titulo { margin: 0; color: var(--text-main); }
    .sn-titulo .pi { margin-right: var(--sp-1); }
    .sn-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .sn-fila { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
    .sn-txt { color: var(--text-main); font-variant-numeric: tabular-nums; min-width: 0; overflow-wrap: anywhere; }
    .sn-btn { min-height: 44px; }
    .sn-nota { margin: 0; color: var(--text-muted); }
    .sn-nomedido { margin: 0; color: var(--text-muted); }
    .sn-hecho { margin: 0 0 var(--sp-2); color: var(--text-main); }
    .sn-que { margin: 0 0 var(--sp-3); }
    .sn-label { display: block; margin-bottom: var(--sp-1); color: var(--text-muted); }
    .sn-buscar { display: flex; gap: var(--sp-2); margin-bottom: var(--sp-3); }
    .sn-buscar input { flex: 1; min-height: 44px; min-width: 0; }
    .sn-sabe { display: block; color: var(--text-main); }
    .sn-por { color: var(--text-muted); }
    .sn-sugeridos { margin-bottom: var(--sp-3); }
  `],
})
export class InventorySinNombreAvisoComponent {
  readonly countId = input.required<string>();
  /** `[ICR.FL.R7]` En el 13+13 el acta no espera a los nombres: ahí no se dice que la frenan. */
  readonly frenaElActa = input(true);
  /** `[ICR.UI.11]` Cuántos pendientes ve este supervisor: el panel los suma a «N cosas por resolver». */
  readonly cuantos = output<number>();
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = `${environment.apiUrl}/commercial/inventory/counts`;

  readonly lectura = signal<Lectura | null>(null);
  readonly error = signal(false);
  readonly elegido = signal<Pendiente | null>(null);
  readonly texto = signal('');
  readonly candidatos = signal<Candidato[] | null>(null);
  /** `[ICR.Z1.31]` Sugeridos para el pendiente abierto (en ese nivel · misma marca). `null` = no leídos. */
  readonly sugerencias = signal<Sugerencia[] | null>(null);
  porQue = porQueSugerido;
  readonly buscando = signal(false);
  readonly guardando = signal(false);
  readonly falla = signal<string | null>(null);
  readonly hecho = signal<string | null>(null);

  readonly titulo = computed(() => {
    const l = this.lectura();
    const n = l && l.medido ? l.pendientes.length : 0;
    return n === 1 ? '1 producto sin identificar' : `${n} productos sin identificar`;
  });

  constructor() {
    // Cada 30 s, como el resto del panel en el piso. Una lectura fallida deja el último dato y lo dice.
    timer(0, 30_000)
      .pipe(
        switchMap(() => this.leer()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  unidad = unidadDicha;
  donde = dondeDicho;

  cargar(): void {
    this.leer().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  private leer() {
    return this.http.get<Lectura>(`${this.base}/${this.countId()}/sin-nombre`).pipe(
      switchMap((l) => {
        if (l && (l.medido === false || Array.isArray((l as { pendientes?: unknown }).pendientes))) { this.lectura.set(l); this.error.set(false); this.cuantos.emit(l.medido ? l.pendientes.length : 0); }
        else { this.lectura.set(null); this.error.set(true); }
        return of(null);
      }),
      catchError(() => { this.lectura.set(null); this.error.set(true); return of(null); }),
    );
  }

  abrir(p: Pendiente): void {
    this.elegido.set(p);
    this.texto.set('');
    this.candidatos.set(null);
    this.falla.set(null);
    this.sugerencias.set(null);
    // `[ICR.Z1.31]` Sugeridos sin teclear: si falla la lectura, el buscador sigue ahí (no se dice «0»).
    this.http.get<Sugerencia[]>(`${this.base}/${this.countId()}/sin-nombre/${p.id}/sugerencias`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ss) => { if (this.elegido()?.id === p.id) this.sugerencias.set(Array.isArray(ss) ? ss : []); },
        error: () => { if (this.elegido()?.id === p.id) this.sugerencias.set(null); },
      });
  }

  /** `[ICR.Z1.31]` Un toque: ya se sabe qué es (alguien lo identificó en este folio). */
  confirmar(p: Pendiente, s: NonNullable<Pendiente['ya_se_sabe']>): void {
    this.asignar(p, { product_id: s.product_id, sku: s.sku, product_name: s.product_name });
  }

  cerrar(): void {
    this.elegido.set(null);
  }

  buscar(): void {
    const q = this.texto().trim();
    if (q.length < 3 || this.buscando()) return;
    this.buscando.set(true);
    this.falla.set(null);
    this.http.get<Candidato[]>(`${this.base}/${this.countId()}/sin-nombre/buscar`, { params: { q } })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (cs) => { this.candidatos.set(Array.isArray(cs) ? cs : []); this.buscando.set(false); },
        error: (e: HttpErrorResponse) => { this.candidatos.set(null); this.buscando.set(false); this.falla.set(e?.error?.message || 'No se pudo buscar. Intenta otra vez.'); },
      });
  }

  asignar(p: Pendiente, c: Candidato): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.falla.set(null);
    this.http.post<{ mensaje: string }>(`${this.base}/${this.countId()}/sin-nombre/${p.id}/nombre`, { product_id: c.product_id })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.guardando.set(false);
          this.elegido.set(null);
          this.hecho.set(r?.mensaje || 'Listo: ya tiene nombre.');
          setTimeout(() => this.hecho.set(null), 5000);
          this.cargar();
        },
        error: (e: HttpErrorResponse) => {
          this.guardando.set(false);
          this.falla.set(e?.error?.message || 'No se pudo guardar. Intenta otra vez.');
          if (e?.error?.code === 'YA_TIENE_NOMBRE') this.cargar();
        },
      });
  }
}
