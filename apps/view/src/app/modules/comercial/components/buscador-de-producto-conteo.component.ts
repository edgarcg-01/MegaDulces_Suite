import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { Observable, Subject, catchError, concat, defer, from, map, merge, of, startWith, switchMap, timer } from 'rxjs';
import { buscarEnCatalogoLocal, normalizarBusqueda, resaltarCoincidencias, ubicacionesDe, type FilaDelCatalogoLocal, type TramoResaltado } from '@megadulces/ui-web';

import { ComercialService, type BuscadorDelFolioRespuesta, type BuscadorPresentacion } from '../comercial.service';
import { InventoryOfflineService } from '../../../core/services/inventory-offline.service';
import { OfflineDatabaseService, type InventoryCatalogEntry, type CatalogoCiegoGuardado } from '../../../core/services/offline-database.service';
import { palabraDeUnidad } from '../pages/conteo-niveles';
import { esEtiquetaDelAnaquel } from '../pages/conteo-anaquel';

/**
 * ⭐⭐ `[ICR.Z1.18]` **La hoja «Buscar producto» del contador.**
 *
 * Edgar, 2026-12-02: *«necesito un buscador más inteligente, algo que me permita buscar o encontrar
 * varios productos, una ventana desplegable … con algún motor de búsqueda avanzada como el de
 * cotizaciones»*. El comportamiento es el del cotizador (lista que se abre al teclear, ↑↓ y Enter,
 * «¿Quisiste decir…?», anotar lo que no aparece) sobre el motor del folio
 * (`GET inventory/counts/:id/products/search`), y sin señal sobre el catálogo guardado en el
 * teléfono (`buscarEnCatalogoLocal`).
 *
 * ⭐⭐ `[ICR.13+13.E7]` (Edgar, 2026-12-08, 13+13 de La Piedad Abastos): **el teléfono PRIMERO**. Cada tecla busca al
 * instante en lo guardado —el folio y el catálogo COMPLETO de la empresa, ciego, para lo movido de lugar— con el
 * tokenizador de la casa (palabras en cualquier orden, sinónimos, plural, pedazo de palabra, un error de dedo si nada
 * casa). Con red, el servidor COMPLETA después, sin mover lo que ya se ve: lo que ya estaba conserva su lugar (con los
 * datos del servidor) y lo nuevo se agrega al final ({@link fusionarVistas}). Sin red funciona igual, sin esperar.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas antes de la plantilla ─────────────────
 *  1. **Qué ve y en qué orden:** el campo con el foco y, debajo, los productos: primero «En este
 *     anaquel (TC06)», después «En otros lugares». Sin texto y con anaquel, «Productos de TC06
 *     según el mapa» para hojear. Cada renglón: el nombre (2 líneas máx.), la presentación y la
 *     marca; el SKU y el código, chicos y al final.
 *  2. **Qué NO ve:** existencia, teórico, lo que contaron otros, precio (conteo ciego); tampoco el
 *     avance ni el folio. El SKU no es protagonista: sólo sirve para buscarlo.
 *  3. **Accesibilidad:** cero clics para empezar (foco en el campo, el lector escribe ahí); ↑↓ y
 *     Enter sin mouse, un toque elige; objetivos de 56 px; combobox + listbox con
 *     `aria-activedescendant`; el estado se anuncia (`aria-live`); nada depende sólo del color.
 *  4. **Ligas:** viene del campo de escaneo o de «¿No es este producto?» (dice qué código marcó qué
 *     producto); al elegir, regresa el producto a la captura; «No lo encuentro: anótalo sin nombre»
 *     lleva al flujo de productos sin nombre (`[ICR.Z1.17]`, lo conecta la pantalla).
 *  5. **¿Le toca a esta pantalla?** Sí: identificar el producto es el paso de la captura. NO le toca
 *     anotar la cantidad ni crear productos: emite y la pantalla del contador decide.
 */

/** Lo que la hoja entrega al elegir. Con señal trae `product_id`; sin señal puede venir sólo SKU/código. */
export interface ProductoElegidoDelBuscador {
  product_id: string | null;
  sku: string | null;
  barcode: string | null;
  nombre: string;
  /** «Pieza · Caja de 24 piezas»; `null` = no se sabe (sin señal no se conocen las presentaciones). */
  presentacion: string | null;
  marca: string | null;
  en_este_anaquel: boolean;
  /** De dónde salió la respuesta: el servidor, o el catálogo guardado en el teléfono. */
  origen: 'servidor' | 'telefono';
}

interface Renglon extends ProductoElegidoDelBuscador {
  por: 'codigo' | 'nombre' | 'anaquel';
}

interface Vista {
  q: string;
  modo: 'busqueda' | 'anaquel' | 'nada';
  renglones: Renglon[];
  total: number;
  aproximado: boolean;
  sugerencia: string | null;
  origen: 'servidor' | 'telefono';
  /** El servidor respondió con error (no por falta de señal): lo que se ve salió del teléfono. */
  fallaServidor: boolean;
  error: boolean;
  /** `[ICR.13+13.E7]` Lo que se ve es del teléfono y el servidor todavía puede completarlo. */
  pendiente: boolean;
  /** `[ICR.13+13.E7]` Se intentó el servidor y no hubo red (status 0). */
  sinRed: boolean;
}

const VACIA: Vista = {
  q: '', modo: 'nada', renglones: [], total: 0, aproximado: false, sugerencia: null, origen: 'servidor',
  fallaServidor: false, error: false, pendiente: false, sinRed: false,
};

/** Cuántos renglones se ven como máximo (el mismo límite que se le pide al servidor). */
const LIMITE = 20;

const llaveDe = (r: Pick<ProductoElegidoDelBuscador, 'product_id' | 'sku' | 'barcode' | 'nombre'>): string =>
  String(r.product_id ?? r.sku ?? r.barcode ?? r.nombre);

/**
 * ⭐ `[ICR.13+13.E7]` Lo del servidor sobre lo que ya se ve del teléfono, **sin que la lista salte**: cada renglón que
 * ya estaba conserva su lugar (con los datos del servidor, que son los vivos) y lo que sólo trajo el servidor se
 * agrega al final, hasta el límite. Lo que sólo tiene el teléfono se queda (el servidor no busca por marca).
 * Excepciones: si el teléfono no tenía nada (o falló), manda el servidor; y si el teléfono sólo tenía PARECIDOS
 * (error de dedo) y el servidor sí encontró algo escrito así, manda el servidor. Puro.
 */
export function fusionarVistas(local: Vista, servidor: Vista): Vista {
  if (local.error || !local.renglones.length) return servidor;
  if (local.aproximado && !servidor.aproximado && servidor.renglones.length) return servidor;
  const delServidor = new Map(servidor.renglones.map((r) => [llaveDe(r), r]));
  const renglones = local.renglones.map((r) => {
    const s = delServidor.get(llaveDe(r));
    return s ? { ...s, presentacion: s.presentacion ?? r.presentacion, marca: s.marca ?? r.marca } : r;
  });
  const ya = new Set(renglones.map(llaveDe));
  for (const s of servidor.renglones) {
    if (renglones.length >= LIMITE) break;
    if (ya.has(llaveDe(s))) continue;
    ya.add(llaveDe(s));
    renglones.push(s);
  }
  return {
    ...local,
    renglones,
    total: Math.max(local.total, servidor.total, renglones.length),
    origen: 'servidor',
    pendiente: false,
    sinRed: false,
    fallaServidor: false,
  };
}

/**
 * `[ICR.13+13.E7]` El catálogo completo (~11 mil productos) ya leído de Dexie se conserva entre aperturas de la hoja:
 * leerlo en cada apertura se notaría. Se vuelve a leer cuando cambia su fecha de descarga. Las filas del folio se leen
 * frescas en cada apertura (son las que cambian durante el conteo).
 */
let completoEnMemoria: { al: string; filas: FilaDelCatalogoLocal[] } | null = null;

/** Una fila del folio guardada en Dexie, como la lee el buscador (con su presentación, si la trae). */
function filaDelFolio(e: InventoryCatalogEntry): FilaDelCatalogoLocal {
  return {
    product_id: e.product_id, sku: e.sku, barcode: e.barcode || null, product_name: e.product_name, location: e.location,
    brand_name: e.brand_name ?? null,
    presentaciones: (e.units_available ?? []).map((u) => ({ unidad: u.unit, factor: u.factor, es_nativa: u.es_nativa })),
  };
}

/** Un producto del catálogo completo (fuera del folio, salvo que el folio también lo traiga: entonces gana el folio). */
function filaDelCatalogoCompleto(c: CatalogoCiegoGuardado): FilaDelCatalogoLocal {
  return {
    product_id: c.product_id, sku: c.sku, barcode: null, barcodes: c.barcodes, product_name: c.product_name,
    brand_name: c.brand_name, presentaciones: c.presentaciones, location: null, fuera_del_folio: true,
  };
}

/**
 * `[ICR.Z1.18]` La presentación legible, con las palabras del piso (`palabraDeUnidad`): la nativa
 * sola («Pieza») y cada empaque con lo que trae («Caja de 24 piezas»). Un empaque sin equivalencia
 * conocida sale sin número («Caja»): no se inventa. Máximo tres, la nativa primero.
 */
export function presentacionLegible(pres: readonly BuscadorPresentacion[] | null | undefined): string | null {
  const lista = (pres ?? []).slice(0, 3);
  if (!lista.length) return null;
  const nativa = lista.find((p) => p.es_nativa)?.unidad ?? null;
  const mayus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return lista
    .map((p) => {
      const una = mayus(palabraDeUnidad(p.unidad, 1));
      if (p.es_nativa || p.factor === 1) return una;
      return p.factor != null ? `${una} de ${p.factor} ${palabraDeUnidad(nativa, p.factor)}` : una;
    })
    .join(' · ');
}

/** ¿Lo tecleado es un escaneo (sólo dígitos, 8 o más)? Entonces Enter puede elegir solo el exacto. */
function pareceEscaneo(q: string): boolean {
  return /^\d{8,}$/.test(q.trim());
}

let siguienteId = 0;

@Component({
  selector: 'app-buscador-de-producto-conteo',
  standalone: true,
  imports: [ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #hoja class="bp-hoja" [attr.aria-labelledby]="ids.titulo" (close)="alCerrar()">
      <header class="bp-cabeza">
        <div class="bp-titulos">
          <h1 [id]="ids.titulo" class="bp-titulo">{{ barcodeEscaneado() ? '¿Qué producto es?' : 'Buscar producto' }}</h1>
          @if (barcodeEscaneado(); as codigo) {
            <p class="bp-marcado">
              El código <span class="bp-mono">{{ codigo }}</span>@if (productoMarcado(); as marcado) { marcó <b>{{ marcado }}</b>}; elige el correcto.
            </p>
          }
        </div>
        <button pButton type="button" class="bp-cerrar" severity="secondary" [text]="true" aria-label="Cerrar" (click)="cerrarHoja()"><span class="p-button-icon pi pi-times" aria-hidden="true"></span></button>
      </header>

      <!-- [ICR.13+13.E7] El teléfono busca con las mismas palabras, sinónimos y un error de dedo que el servidor: ya no
           hace falta advertir «escribe la palabra completa». Sí se dice de dónde sale la lista. -->
      @if (vista().fallaServidor) {
        <div class="bp-falla">
          <p class="bp-falla-texto"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No pude buscar en el servidor: te muestro lo guardado en el teléfono.</p>
          <button pButton type="button" severity="secondary" [outlined]="true" size="small" class="bp-reintentar" (click)="reintentar()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Reintentar</span></button>
        </div>
      } @else if (sinSenal()) {
        <p class="bp-sin-senal"><i class="pi pi-cloud" aria-hidden="true"></i> Sin señal: busco en los productos guardados en el teléfono.</p>
      }

      <div class="bp-campo">
        <i class="pi pi-search bp-lupa" aria-hidden="true"></i>
        <input
          #campo
          class="bp-input"
          type="search"
          inputmode="search"
          enterkeyhint="search"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck="false"
          autofocus
          role="combobox"
          aria-autocomplete="list"
          [attr.aria-expanded]="ordenados().length > 0"
          [attr.aria-controls]="ids.lista"
          [attr.aria-activedescendant]="activo() >= 0 ? ids.lista + '-' + activo() : null"
          [attr.aria-describedby]="ids.estado"
          aria-label="Nombre, marca o código del producto"
          placeholder="Nombre, marca o código"
          [value]="texto()"
          (input)="alTeclear($any($event.target).value)"
          (keydown.arrowdown)="$event.preventDefault(); mover(1)"
          (keydown.arrowup)="$event.preventDefault(); mover(-1)"
          (keydown.enter)="$event.preventDefault(); alDarEnter()"
        />
      </div>

      <p [id]="ids.estado" class="bp-estado" aria-live="polite">{{ estado() }}</p>

      <div class="bp-cuerpo">
        @if (ordenados().length) {
          <div [id]="ids.lista" role="listbox" class="bp-lista" aria-label="Productos encontrados">
            @for (g of grupos(); track g.clave) {
              <div role="group" [attr.aria-labelledby]="g.titulo ? ids.lista + '-g-' + g.clave : null">
                @if (g.titulo) {
                  <p [id]="ids.lista + '-g-' + g.clave" class="bp-grupo" role="presentation">{{ g.titulo }}</p>
                }
                @for (r of g.renglones; track r.product_id ?? r.sku ?? r.barcode; let i = $index) {
                  <div
                    role="option"
                    class="bp-renglon"
                    [id]="ids.lista + '-' + (g.desde + i)"
                    [class.bp-activo]="activo() === g.desde + i"
                    [class.bp-renglon-marcado]="g.clave === 'marcado'"
                    [attr.aria-selected]="activo() === g.desde + i"
                    (pointerenter)="activo.set(g.desde + i)"
                    (click)="elegir(r)"
                  >
                    <span class="bp-nombre">@for (t of tramos(r.nombre); track $index) {<span [class.bp-coincide]="t.m">{{ t.t }}</span>}</span>
                    @if (r.presentacion || r.marca) {
                      <span class="bp-pres">{{ r.presentacion }}@if (r.presentacion && r.marca) { · }{{ r.marca }}</span>
                    }
                    @if (r.sku || r.barcode) {
                      <span class="bp-codigo">@if (r.sku) {SKU {{ r.sku }}}@if (r.sku && r.barcode) { · }@if (r.barcode) {Código {{ r.barcode }}}</span>
                    }
                  </div>
                }
              </div>
            }
          </div>
          @if (vista().total > vista().renglones.length) {
            <p class="bp-mas">Hay {{ vista().total }}; escribe otra palabra para acercarte.</p>
          }
        } @else if (vista().modo === 'busqueda' && !buscando() && !vista().error) {
          <div class="bp-nada">
            <p class="bp-nada-texto">No encontré «{{ vista().q }}» en este inventario.</p>
            @if (vista().sugerencia; as s) {
              <p class="bp-sugerencia">¿Quisiste decir <button type="button" class="bp-sugerencia-btn" (click)="usarSugerencia(s)">{{ s }}</button>?</p>
            }
          </div>
        } @else if (vista().modo === 'anaquel' && !buscando()) {
          <p class="bp-ayuda">El mapa no tiene productos en {{ aisleCode() }}. Escribe el nombre o el código.</p>
        } @else if (!buscando() && !vista().error) {
          <p class="bp-ayuda">Escribe dos letras del nombre o el código.</p>
        }
        @if (vista().error) {
          <div class="bp-nada">
            <p class="bp-error">No pude buscar.</p>
            <button pButton type="button" severity="secondary" [outlined]="true" class="bp-reintentar" (click)="reintentar()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Reintentar</span></button>
          </div>
        }
        @if (ofreceSinNombre() && !puedeSinNombre()) {
          <!-- [EA.1.5] Sin código escaneado no hay con qué anotarlo sin nombre: el botón no hacía nada y la persona creía que lo anotó. -->
          <p class="bp-ayuda bp-sin-codigo" role="note">No encontré «{{ texto().trim() }}». Escanea su código de barras; si no tiene, avisa a tu supervisor.</p>
        } @else if (ofreceSinNombre()) {
          <!-- [ICR.Z1.18] SIEMPRE al final: con un código equivocado la lista casi siempre trae algo, pero no lo que tiene en la mano. -->
          <button pButton type="button" severity="secondary" [outlined]="true" class="bp-sin-nombre" (click)="anotarSinNombre()"><span class="p-button-icon p-button-icon-left pi pi-pencil" aria-hidden="true"></span><span class="p-button-label">No lo encuentro: anótalo sin nombre</span></button>
        }
      </div>
    </dialog>
  `,
  styles: [
    `
      :host { display: contents; }

      /* Telefono: una hoja que sube desde abajo, casi a pantalla completa. */
      .bp-hoja {
        box-sizing: border-box;
        width: 100%;
        max-width: 100%;
        height: calc(100dvh - var(--sp-6, 1.5rem));
        max-height: calc(100dvh - var(--sp-6, 1.5rem));
        margin: auto 0 0 0;
        padding: var(--sp-3, .75rem) var(--sp-4, 1rem) calc(var(--sp-3, .75rem) + env(safe-area-inset-bottom));
        border: 1px solid var(--border-color);
        border-bottom: 0;
        border-radius: var(--r-xl, 20px) var(--r-xl, 20px) 0 0;
        background: var(--card-bg);
        color: var(--text-main);
        overscroll-behavior: contain;
      }
      .bp-hoja[open] { display: flex; flex-direction: column; gap: var(--sp-2, .5rem); }
      .bp-hoja::backdrop { background: rgba(0, 0, 0, 0.65); overflow: hidden; overscroll-behavior: contain; }

      /* Tableta y escritorio: panel centrado de 560 px como maximo. */
      @media (min-width: 40rem) {
        .bp-hoja {
          width: min(35rem, calc(100vw - 2rem));
          height: min(85dvh, 45rem);
          max-height: min(85dvh, 45rem);
          margin: auto;
          border-bottom: 1px solid var(--border-color);
          border-radius: var(--r-xl, 20px);
          padding-bottom: var(--sp-3, .75rem);
        }
      }

      .bp-cabeza { display: flex; align-items: flex-start; gap: var(--sp-2, .5rem); }
      .bp-titulos { flex: 1 1 auto; min-width: 0; }
      .bp-titulo { margin: 0; font-size: var(--fs-lg, 1.125rem); font-weight: var(--fw-bold, 700); line-height: 1.3; }
      .bp-marcado { margin: var(--sp-1, .25rem) 0 0; font-size: var(--fs-sm, .875rem); color: var(--fg-2); }
      .bp-mono { font-family: var(--font-mono, monospace); }
      .bp-cerrar { flex: none; min-width: 44px; min-height: 44px; }

      /* [ICR.Z1.19] El aviso ENVUELVE. Tenía nowrap + ellipsis, y en 390 px eso cortaba la
         segunda frase (la que dice que sin señal no se corrigen errores de dedo) justo donde
         empieza a informar: un aviso recortado afirma menos de lo que cree estar diciendo. */
      .bp-sin-senal {
        margin: 0; padding: var(--sp-1, .25rem) var(--sp-2, .5rem); border-radius: var(--r-md, 12px);
        font-size: var(--fs-sm, .875rem); background: var(--warn-soft-bg); color: var(--warn-soft-fg);
        text-wrap: pretty;
      }

      .bp-campo { position: relative; }
      .bp-lupa { position: absolute; left: var(--sp-3, .75rem); top: 50%; transform: translateY(-50%); color: var(--text-muted); pointer-events: none; }
      .bp-input {
        box-sizing: border-box; width: 100%; min-height: 48px;
        padding: 0 var(--sp-3, .75rem) 0 2.5rem;
        border: 1px solid var(--fg-2); border-radius: var(--r-md, 12px);
        background: var(--card-bg); color: var(--text-main); font-size: var(--fs-body, 1rem);
      }
      .bp-input:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }

      .bp-estado { margin: 0; min-height: 1.25rem; font-size: var(--fs-xs, .75rem); color: var(--text-muted); }

      .bp-cuerpo { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
      .bp-grupo {
        margin: var(--sp-2, .5rem) 0 var(--sp-1, .25rem); font-size: var(--fs-xs, .75rem); font-weight: var(--fw-bold, 700);
        text-transform: uppercase; letter-spacing: .04em; color: var(--fg-2);
      }
      .bp-renglon {
        display: flex; flex-direction: column; justify-content: center; gap: 2px;
        min-height: 56px; padding: var(--sp-2, .5rem) var(--sp-3, .75rem);
        border-radius: var(--r-md, 12px); cursor: pointer; touch-action: manipulation;
        border: 1px solid transparent;
      }
      .bp-renglon + .bp-renglon { margin-top: 2px; }
      .bp-renglon:hover { background: var(--overlay-hover); }
      .bp-activo { background: var(--overlay-selected); border-color: var(--action); }
      .bp-nombre {
        font-size: var(--fs-body, 1rem); font-weight: var(--fw-medium, 500); line-height: 1.3; color: var(--text-main);
        display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
      }
      .bp-nombre .bp-coincide { background: transparent; color: inherit; font-weight: var(--fw-bold, 700); text-decoration: underline; text-underline-offset: 2px; }
      .bp-pres { font-size: var(--fs-sm, .875rem); color: var(--fg-2); }
      .bp-codigo { font-size: var(--fs-xs, .75rem); color: var(--text-muted); font-family: var(--font-mono, monospace); }

      .bp-mas, .bp-ayuda { margin: var(--sp-2, .5rem) 0 0; font-size: var(--fs-sm, .875rem); color: var(--text-muted); }
      .bp-nada { display: flex; flex-direction: column; gap: var(--sp-3, .75rem); padding-top: var(--sp-2, .5rem); }
      .bp-nada-texto { margin: 0; font-size: var(--fs-body, 1rem); color: var(--text-main); }
      .bp-sugerencia { margin: 0; font-size: var(--fs-body, 1rem); }
      .bp-sugerencia-btn {
        min-height: 44px; padding: 0; border: 0; background: transparent; cursor: pointer;
        color: var(--action); font: inherit; font-weight: var(--fw-bold, 700); text-decoration: underline;
      }
      .bp-sin-nombre { width: 100%; min-height: 48px; justify-content: center; margin-top: var(--sp-3, .75rem); }
      .bp-reintentar { min-height: 44px; justify-content: center; }
      .bp-falla {
        display: flex; align-items: center; gap: var(--sp-2, .5rem); padding: var(--sp-1, .25rem) var(--sp-2, .5rem);
        border-radius: var(--r-md, 12px); background: var(--warn-soft-bg); color: var(--warn-soft-fg);
      }
      .bp-falla-texto { flex: 1 1 auto; margin: 0; font-size: var(--fs-sm, .875rem); }
      .bp-renglon-marcado .bp-nombre { color: var(--fg-2); }
      .bp-error { margin: var(--sp-2, .5rem) 0 0; font-size: var(--fs-sm, .875rem); color: var(--bad-fg); }

      @media (prefers-reduced-motion: no-preference) {
        .bp-hoja[open] { animation: bp-sube 200ms ease-out; }
        @keyframes bp-sube { from { transform: translateY(24px); opacity: 0; } to { transform: none; opacity: 1; } }
      }
    `,
  ],
})
export class BuscadorDeProductoConteoComponent implements OnInit {
  private readonly api = inject(ComercialService);
  private readonly offline = inject(InventoryOfflineService);
  private readonly db = inject(OfflineDatabaseService);
  private readonly destroyRef = inject(DestroyRef);

  /** El folio que se está contando (la búsqueda sólo mira SUS productos). */
  readonly folioId = input.required<string>();
  /** El anaquel en que está la persona (`aisle_id` de la cola); sus productos van primero. */
  readonly aisleId = input<string | null>(null);
  /** El código del anaquel para los rótulos («TC06»). */
  readonly aisleCode = input<string | null>(null);
  /** Lo que ya se había escrito en el campo de escaneo. */
  readonly textoInicial = input<string>('');
  /** Viene de «¿No es este producto?»: el código que se escaneó. Cambia el título a «¿Qué producto es?». */
  readonly barcodeEscaneado = input<string | null>(null);
  /** El producto que ese código marcó («Kinder Delice»), para la línea de explicación. */
  readonly productoMarcado = input<string | null>(null);
  /** Opcional: el product_id que el código marcó (más seguro que el nombre para apartarlo). */
  readonly productoMarcadoId = input<string | null>(null);
  /** `[EA.1.5]` Hay un código con qué anotarlo «sin nombre» (escaneado o tecleado). Sin él, se dice qué hacer. */
  readonly puedeSinNombre = input<boolean>(true);

  /** La persona eligió un producto. La hoja ya se cerró. */
  readonly elegido = output<ProductoElegidoDelBuscador>();
  /** «No lo encuentro: anótalo sin nombre», con lo que se había escrito. La hoja ya se cerró. */
  readonly sinNombre = output<string>();
  /** La hoja se cerró (eligiendo, con Esc, con la X o con el gesto de atrás). El foco ya regresó a quien la abrió. */
  readonly cerrar = output<void>();

  private readonly hoja = viewChild<ElementRef<HTMLDialogElement>>('hoja');
  private readonly campo = viewChild<ElementRef<HTMLInputElement>>('campo');

  private readonly n = ++siguienteId;
  readonly ids = { titulo: `bp-titulo-${this.n}`, lista: `bp-lista-${this.n}`, estado: `bp-estado-${this.n}` };

  readonly texto = signal('');
  readonly vista = signal<Vista>(VACIA);
  readonly buscando = signal(false);
  readonly activo = signal(-1);
  /** El teléfono dice que no hay red, o el servidor no se alcanzó (status 0). */
  readonly sinSenal = computed(() => !this.offline.online() || this.vista().sinRed);
  /** Con el dedo, «↑↓ y Enter» no le dice nada a nadie. */
  private readonly tactil = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  /** «No lo encuentro: anótalo sin nombre» va siempre al final, salvo mientras busca o sin nada que buscar. */
  readonly ofreceSinNombre = computed(() => !this.buscando() && (this.vista().modo !== 'nada' || this.vista().error || this.texto().trim().length >= 2));

  private readonly teclas = new Subject<string>();
  private readonly ahora = new Subject<string>();
  private elegirAlLlegar = false;
  /** `[ICR.13+13.E7]` La persona movió el resaltado con ↑↓: cuando el servidor complete, se queda en el mismo producto. */
  private resaltadoPorLaPersona = false;
  private catalogoLocal: Promise<FilaDelCatalogoLocal[]> | null = null;

  /** Los grupos que se ven, en orden: «En este anaquel», «En otros lugares» (o «Productos de TC06…»). */
  readonly grupos = computed(() => {
    const v = this.vista();
    const codigo = this.aisleCode();
    // [ICR.Z1.18] Lo que el código marcó (mal) va aparte y al final: es justo lo que NO tiene en la mano.
    const marcados = v.renglones.filter((r) => this.esMarcado(r));
    const resto = v.renglones.filter((r) => !this.esMarcado(r));
    const out: { clave: string; titulo: string | null; renglones: Renglon[]; desde: number }[] = [];
    const poner = (clave: string, titulo: string | null, renglones: Renglon[]) => {
      if (!renglones.length) return;
      const desde = out.reduce((n, g) => n + g.renglones.length, 0);
      out.push({ clave, titulo, renglones, desde });
    };
    if (v.modo === 'anaquel') poner('mapa', codigo ? `Productos de ${codigo} según el mapa` : null, resto);
    else if (!this.aisleId()) poner('todos', null, resto);
    else {
      const aqui = resto.filter((r) => r.en_este_anaquel);
      const otros = resto.filter((r) => !r.en_este_anaquel);
      poner('aqui', `En este anaquel${codigo ? ` (${codigo})` : ''}`, aqui);
      poner('otros', aqui.length ? 'En otros lugares' : null, otros);
    }
    poner('marcado', 'Esto marcó el código', marcados);
    return out;
  });

  /** Los renglones en el orden en que se ven (el que recorren ↑↓). */
  readonly ordenados = computed(() => this.grupos().flatMap((g) => g.renglones));

  readonly estado = computed(() => {
    if (this.buscando()) return 'Buscando…';
    const v = this.vista();
    if (v.error || !v.renglones.length) return '';
    const n = v.total === 1 ? '1 producto' : `${v.total} productos`;
    if (v.aproximado) return `No hay nada escrito así; ${v.total === 1 ? 'éste se parece' : 'éstos se parecen'}.`;
    return this.tactil ? `${n} · Toca el que tienes en la mano` : `${n} · ↑↓ para moverte, Enter elige`;
  });

  constructor() {
    afterNextRender(() => {
      const d = this.hoja()?.nativeElement;
      try {
        if (d && !d.open) d.showModal();
      } catch {
        /* sin soporte de <dialog>: queda como bloque */
      }
      this.campo()?.nativeElement?.focus();
    });
  }

  /** Las entradas ya llegaron (en el constructor todavía no): arranca con lo escrito o, con anaquel, hojeándolo. */
  ngOnInit(): void {
    const inicial = (this.textoInicial() ?? '').trim();
    this.texto.set(inicial);
    // `[ICR.13+13.E7]` Cada tecla busca YA en el teléfono; el servidor espera 250 ms sin teclear (Enter, nada).
    merge(this.teclas.pipe(map((q) => ({ q, esperaMs: 250 }))), this.ahora.pipe(map((q) => ({ q, esperaMs: 0 }))))
      .pipe(
        startWith({ q: inicial, esperaMs: 0 }),
        switchMap(({ q, esperaMs }) => this.buscar$(q, esperaMs)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((v) => this.recibir(v));
  }

  /** Lo que el contador tecleó o lo que escribió el lector. */
  alTeclear(valor: string): void {
    this.texto.set(valor);
    this.teclas.next(valor.trim());
  }

  mover(paso: number): void {
    const n = this.ordenados().length;
    if (!n) return;
    const i = this.activo();
    this.activo.set(i < 0 ? (paso > 0 ? 0 : n - 1) : (i + paso + n) % n);
    this.resaltadoPorLaPersona = true;
    this.mostrarActivo();
  }

  /** Enter: elige el resaltado. Si la respuesta de lo tecleado todavía no llega (el lector teclea y da Enter), la pide YA y elige al llegar si hay uno claro. */
  alDarEnter(): void {
    const q = this.texto().trim();
    if (q !== this.vista().q || this.buscando()) {
      this.elegirAlLlegar = true;
      this.ahora.next(q);
      return;
    }
    const r = this.ordenados()[this.activo()];
    if (r) this.elegir(r);
  }

  elegir(r: Renglon): void {
    const producto: ProductoElegidoDelBuscador = {
      product_id: r.product_id, sku: r.sku, barcode: r.barcode, nombre: r.nombre, presentacion: r.presentacion,
      marca: r.marca, en_este_anaquel: r.en_este_anaquel, origen: r.origen,
    };
    this.cerrarHoja();
    this.elegido.emit(producto);
  }

  usarSugerencia(s: string): void {
    this.texto.set(s);
    this.ahora.next(s);
    this.campo()?.nativeElement?.focus();
  }

  /** Vuelve a pedir lo mismo al servidor. */
  reintentar(): void {
    this.ahora.next(this.texto().trim());
  }

  /** ¿Es el producto que marcó el código escaneado («¿Qué producto es?»)? */
  private esMarcado(r: Renglon): boolean {
    const codigo = this.barcodeEscaneado();
    if (!codigo) return false;
    const id = this.productoMarcadoId();
    if (id) return r.product_id === id;
    if (r.barcode && r.barcode === codigo) return true;
    const nombre = this.productoMarcado();
    return !!nombre && normalizarBusqueda(r.nombre) === normalizarBusqueda(nombre);
  }

  anotarSinNombre(): void {
    const t = this.texto().trim();
    this.cerrarHoja();
    this.sinNombre.emit(t);
  }

  cerrarHoja(): void {
    const d = this.hoja()?.nativeElement;
    if (d?.open) d.close();
    else this.alCerrar();
  }

  private cerrado = false;
  alCerrar(): void {
    if (this.cerrado) return;
    this.cerrado = true;
    this.cerrar.emit();
  }

  tramos(nombre: string): TramoResaltado[] {
    return resaltarCoincidencias(nombre, this.vista().modo === 'busqueda' ? this.vista().q : '');
  }

  private recibir(v: Vista): void {
    const antes = this.ordenados()[this.activo()] ?? null;
    const mismaConsulta = v.q === this.vista().q;
    if (!mismaConsulta) this.resaltadoPorLaPersona = false;
    // `[ICR.13+13.E7]` «Buscando…» sólo mientras no hay nada que mostrar y el servidor todavía puede traer algo.
    this.buscando.set(v.pendiente && !v.renglones.length);
    this.vista.set(v);
    // Resaltado por omisión: el único renglón, o el código exacto de un escaneo. Nunca uno «al azar».
    // ⛔ Lo que marcó el código (mal) nunca queda resaltado por omisión.
    const lista = this.ordenados();
    const elegibles = lista.map((r, k) => (this.esMarcado(r) ? -1 : k)).filter((k) => k >= 0);
    let i = -1;
    if (elegibles.length === 1) i = elegibles[0];
    else if (pareceEscaneo(v.q)) {
      const exactos = elegibles.filter((k) => lista[k].barcode === v.q || lista[k].sku === v.q);
      if (exactos.length === 1) i = exactos[0];
    }
    // Si la persona movió el resaltado, el servidor no se lo quita: sigue en el mismo producto.
    if (mismaConsulta && this.resaltadoPorLaPersona && antes) {
      const j = lista.findIndex((r) => llaveDe(r) === llaveDe(antes));
      if (j >= 0) i = j;
    }
    this.activo.set(i);
    // Enter antes de la respuesta: se elige en cuanto haya uno claro; si lo del teléfono no lo tiene, se espera al servidor.
    if (this.elegirAlLlegar && v.q === this.texto().trim()) {
      if (i >= 0) {
        this.elegirAlLlegar = false;
        this.elegir(lista[i]);
      } else if (!v.pendiente) this.elegirAlLlegar = false;
    } else if (this.elegirAlLlegar && !v.pendiente) this.elegirAlLlegar = false;
  }

  private mostrarActivo(): void {
    const id = `${this.ids.lista}-${this.activo()}`;
    queueMicrotask(() => {
      const el = this.hoja()?.nativeElement?.querySelector<HTMLElement>(`[id="${id}"]`);
      el?.scrollIntoView?.({ block: 'nearest' });
    });
  }

  /**
   * ⭐ `[ICR.13+13.E7]` Primero el teléfono (al instante), después —con red y tras `esperaMs` sin teclear— el servidor,
   * que completa sin mover lo que ya se ve. Sin red, sólo el teléfono, y no se llama al servidor.
   */
  private buscar$(q: string, esperaMs: number): Observable<Vista> {
    const conAnaquel = !!this.aisleId();
    if (q.length < 2 && !conAnaquel) return of({ ...VACIA, q });
    // Con renglones a la vista no se anuncia «Buscando…» en cada tecla: lo del teléfono llega en milisegundos.
    if (!this.vista().renglones.length) this.buscando.set(true);
    const enLinea = this.offline.online();
    return from(this.buscarLocal(q)).pipe(
      switchMap((local) => {
        // ⛔ Sin señal NO se llama al servidor.
        if (!enLinea) return of(local);
        const pedir$ = defer(() => this.api.buscarProductosDelFolio(this.folioId(), q.length >= 2 ? q : '', this.aisleId()));
        // Con Enter (o al abrir) se pide de inmediato; tecleando, tras 250 ms quietos (una tecla nueva lo cancela).
        const servidor$ = (esperaMs > 0 ? timer(esperaMs).pipe(switchMap(() => pedir$)) : pedir$).pipe(
          map((r) => fusionarVistas(local, this.deServidor(r, q))),
          // Sin señal (status 0) o el servidor falló: se queda lo del teléfono, y se dice cuál de las dos.
          catchError((e: unknown) => {
            const sinRed = e instanceof HttpErrorResponse && e.status === 0;
            return of<Vista>({ ...local, pendiente: false, sinRed, fallaServidor: !sinRed && !local.error });
          }),
        );
        return concat(of<Vista>({ ...local, pendiente: true, error: false }), servidor$);
      }),
    );
  }

  private deServidor(r: BuscadorDelFolioRespuesta, q: string): Vista {
    return {
      q,
      modo: r.modo,
      renglones: r.productos.map((p) => ({
        product_id: p.product_id,
        sku: p.sku,
        barcode: p.barcode,
        nombre: p.nombre,
        presentacion: presentacionLegible(p.presentaciones),
        marca: p.marca,
        en_este_anaquel: p.en_este_anaquel,
        origen: 'servidor' as const,
        por: p.por,
      })),
      total: r.total,
      aproximado: r.aproximado,
      sugerencia: r.sugerencia,
      origen: 'servidor',
      fallaServidor: false,
      error: false,
      pendiente: false,
      sinRed: false,
    };
  }

  /**
   * `[ICR.13+13.E7]` Lo guardado en el teléfono: las filas del folio PRIMERO (traen ubicación y unidades verificadas) y
   * después el catálogo completo (lo de fuera del folio). Sin catálogo completo (nunca se bajó), sólo el folio.
   */
  private cargarLoGuardado(): Promise<FilaDelCatalogoLocal[]> {
    this.catalogoLocal ??= (async () => {
      const folio = this.folioId();
      const delFolio = this.db.inventoryCatalog.where('count_id').equals(folio);
      let completo: CatalogoCiegoGuardado[];
      let al = '';
      try {
        al = (await this.db.catalogoCiego.limit(1).first())?.al ?? '';
      } catch {
        al = '';
      }
      const filasDelFolio = await delFolio.toArray();
      if (al && completoEnMemoria?.al !== al) {
        try {
          completo = await this.db.catalogoCiego.toArray();
          completoEnMemoria = { al, filas: completo.map(filaDelCatalogoCompleto) };
        } catch {
          completoEnMemoria = null;
        }
      }
      const deFuera = al && completoEnMemoria?.al === al ? completoEnMemoria.filas : [];
      return [...filasDelFolio.map(filaDelFolio), ...deFuera];
    })();
    return this.catalogoLocal;
  }

  private async buscarLocal(q: string): Promise<Vista> {
    try {
      const filas = await this.cargarLoGuardado();
      const codigo = this.aisleCode();
      const enElAnaquel = codigo ? (f: FilaDelCatalogoLocal) => ubicacionesDe(f.location).some((u) => esEtiquetaDelAnaquel(u, codigo)) : null;
      const r = buscarEnCatalogoLocal(filas, q, enElAnaquel, LIMITE);
      return {
        q,
        modo: r.modo,
        renglones: r.productos.map((p) => ({
          product_id: p.product_id,
          sku: p.sku,
          barcode: p.barcode,
          nombre: p.nombre,
          presentacion: presentacionLegible(p.presentaciones),
          marca: p.marca,
          en_este_anaquel: p.en_este_anaquel,
          origen: 'telefono' as const,
          por: p.por,
        })),
        total: r.total,
        aproximado: r.aproximado,
        sugerencia: null,
        origen: 'telefono',
        fallaServidor: false,
        error: false,
        pendiente: false,
        sinRed: false,
      };
    } catch {
      this.catalogoLocal = null; // que la siguiente tecla lo intente de nuevo
      return { ...VACIA, q, modo: 'busqueda', origen: 'telefono', error: true };
    }
  }
}
