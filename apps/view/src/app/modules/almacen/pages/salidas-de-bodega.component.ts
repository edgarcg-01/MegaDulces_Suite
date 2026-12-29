import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  cajasEnPalabras,
  HAY_UNA_MAS_VIEJA,
  unidadLegible,
  type CajasEnBodegaResponse,
  type CajasPorCaducidad,
  type HayUnaMasViejaError,
  type ProductoParaSalida,
  type SalidaDeBodega,
  type SucursalParaRecibir,
} from '@megadulces/contracts';
import { esNumeroDeCaja } from '@megadulces/contracts/http/codigo-de-barras';
import { CantidadContadaComponent } from '../../comercial/components/cantidad-contada.component';
import { uuidV4 } from '../../../core/utils/uuid';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import type { UnidadContable } from '../../comercial/components/cantidad-contada.logic';
import { motivoHttp } from '../shared/http-motivo';
import { formatExpiryEcho, maskExpiryMx, parseExpiryShort } from '../shared/expiry-short';
import { SalidasDeBodegaService } from '../salidas-de-bodega.service';

/** «2 cajas (48 piezas)», «5 piezas», «1 caja (piezas sin calcular)». Puro. */
export function cantidadEnPalabras(s: Pick<SalidaDeBodega, 'cantidad' | 'unidad' | 'unidad_base' | 'piezas'>): string {
  const u = unidadLegible(s.unidad);
  const n = Number(s.cantidad);
  const texto = `${n.toLocaleString('es-MX')} ${n === 1 ? u.singular : u.plural}`;
  if (s.unidad.toUpperCase() === s.unidad_base.toUpperCase()) return texto;
  if (s.piezas == null) return `${texto} (sin equivalencia en ${unidadLegible(s.unidad_base).plural})`;
  return `${texto} (${Number(s.piezas).toLocaleString('es-MX')} ${unidadLegible(s.unidad_base).plural})`;
}

/** «31/03/2031» o «Sin fecha». Puro. */
export function caducidadEnPalabras(s: Pick<SalidaDeBodega, 'caducidad' | 'sin_caducidad'>): string {
  return s.sin_caducidad || !s.caducidad ? 'Sin fecha' : formatExpiryEcho(s.caducidad);
}

/**
 * `[SDB.1]` **Registrar salida de bodega** — pantalla de piso, en el teléfono del almacenista.
 *
 * Ficha de pantalla: /almacen/salidas-bodega
 *  1. Ve, en orden: la sucursal; el campo de escaneo con el foco; al leer, el producto (nombre completo y SKU), la
 *     cantidad con su unidad, la caducidad y el botón «Registrar salida».
 *  2. No ve: existencia, otras sucursales, lo que registraron otros (eso es la lista del día, a un toque).
 *  3. Alcance: escáner sin teclado en pantalla; buscar por nombre con el teclado a un toque; 390 px; 44 px.
 *  4. Ligas: sale de la bodega hacia el piso; la lista del día la ve el gerente. No toca Kepler ni el inventario.
 *  5. Le toca: sí; consultar y revisar el día vive en «Salidas del día».
 *
 * Al registrar, vuelve sola al escaneo con el teclado cerrado (lo aprendido en el conteo, F1): el siguiente producto
 * no pide ni un toque. El último registro queda a la vista con «Cancelar salida», que pide el motivo.
 *
 * `[SDB.4]` Si lo que se escanea es la ETIQUETA de una caja (`4000000001…`), la salida de esa caja se registra en ese
 * momento: el producto, la cantidad y la caducidad salen de la caja (lo que el sistema ya sabe no se pide, ley 13).
 * Se escanea la siguiente sin tocar la pantalla; un error se deshace con «Cancelar salida».
 *
 * `[SDB.5]` La más vieja primero (D6): si en esta bodega queda una caja del mismo producto que caduca antes, NO se
 * registra y se avisa en una línea con las dos fechas; la persona escanea la más vieja (el aviso se va solo) o toca
 * «Sacar esta caja», que la saca con la misma llave y deja marcado cuál quedó. Ficha, con lo que cambia:
 *  1. Ve, además: tras sacar una caja, las cajas con etiqueta que quedan de ese producto, por caducidad; al escoger un
 *     producto por su código, cuántas cajas con etiqueta tiene en bodega.
 *  2. No ve: las cajas sin etiqueta (no tienen número; el rótulo dice «con etiqueta»).
 *  3. Alcance: el aviso deja el foco en el escaneo, así que la más vieja se lee sin tocar nada; dos botones de 48 px.
 *  4. Ligas: la marca de la más vieja también sale en «Salidas del día».
 *  5. Le toca: sí; el recorrido de la bodega completa es otra pantalla.
 */
@Component({
  selector: 'app-salidas-de-bodega',
  standalone: true,
  imports: [FormsModule, RouterLink, CantidadContadaComponent, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="sb">
      <header class="sb-head">
        <div class="sb-donde">
          <span class="sb-et">Salidas de bodega</span>
          @if (sucursales().length > 1) {
            <select class="sb-suc-sel" [ngModel]="sucursal()" (ngModelChange)="cambiarSucursal($event)" aria-label="Sucursal">
              @for (s of sucursales(); track s.codigo) { <option [value]="s.codigo">{{ s.nombre }}</option> }
            </select>
          } @else {
            <strong class="sb-suc">{{ nombreSucursal() }}</strong>
          }
        </div>
        <a class="sb-link" routerLink="/almacen/salidas-bodega/dia"><i class="pi pi-list" aria-hidden="true"></i> Salidas del día</a>
      </header>

      <app-load-state [loading]="cargando()" [error]="errorInicial()" [isEmpty]="!cargando() && !errorInicial() && !sucursal()"
                      [skeletonRows]="3" emptyIcon="pi-building" emptyTitle="Tu usuario no tiene una sucursal donde registrar salidas"
                      emptyHint="Pídela a tu gerente." errorTitle="No se pudieron cargar tus sucursales" (retry)="iniciar()">
        @if (!producto()) {
          <section class="sb-scan" aria-labelledby="sb-scan-et">
            <label id="sb-scan-et" class="sb-et-campo" for="sb-codigo">Escanea la caja o el producto que sale</label>
            <div class="sb-scan-fila">
              <input #codigo id="sb-codigo" class="sb-input" type="text" autocomplete="off" enterkeyhint="search"
                     [attr.inputmode]="teclado() ? 'search' : 'none'" [ngModel]="texto()" (ngModelChange)="texto.set($event)"
                     (keydown.enter)="buscar()" placeholder="Caja, código, SKU o nombre"
                     aria-describedby="sb-scan-nota" />
              <button type="button" class="sb-btn sb-btn--icono" [attr.aria-pressed]="teclado()" aria-label="Escribir con el teclado"
                      (click)="abrirTeclado()"><i class="pi pi-pencil" aria-hidden="true"></i></button>
            </div>
            <p id="sb-scan-nota" class="sb-nota">Con la etiqueta de la caja, se registra sola con su caducidad.</p>
            @if (buscando()) { <p class="sb-nota" role="status">{{ porCaja() ? 'Registrando la caja…' : 'Buscando…' }}</p> }
            @if (avisoBusqueda()) { <p class="sb-aviso" role="alert">{{ avisoBusqueda() }}</p> }
            @if (masVieja(); as mv) {
              <div class="sb-vieja" role="alert">
                <p class="sb-vieja-titulo"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Hay una caja más vieja</p>
                <p class="sb-vieja-texto">{{ mv.mensaje }}</p>
                <p class="sb-nota">Escanea la más vieja, o saca ésta.</p>
                <div class="sb-scan-fila">
                  <button type="button" class="sb-btn" [disabled]="buscando()" (click)="sacarDeTodosModos()">Sacar esta caja</button>
                  <button type="button" class="sb-btn" (click)="noSacarla()">No sacarla</button>
                </div>
              </div>
            }
            @if (candidatos().length) {
              <ul class="sb-cands" aria-label="¿Cuál es?">
                @for (p of candidatos(); track p.sku) {
                  <li><button type="button" class="sb-cand" (click)="elegir(p)"><b>{{ p.nombre || 'Sin nombre' }}</b><span>SKU {{ p.sku }}</span></button></li>
                }
              </ul>
              @if (masCandidatos()) { <p class="sb-nota">Hay más resultados: escribe más del nombre.</p> }
            }
          </section>
        } @else {
          <section class="sb-prod" aria-live="polite">
            <p class="sb-prod-nombre">{{ producto()!.nombre || 'Producto sin nombre en la ficha' }}</p>
            <p class="sb-prod-sku">SKU {{ producto()!.sku }}</p>
            @if (enBodegaProducto(); as eb) {
              @if (eb.total) {
                <p class="sb-nota">Cajas con etiqueta en bodega: {{ cajasEnTexto(eb.grupos) }}. Para descontar una, escanea su etiqueta.</p>
              }
            } @else if (enBodegaFallo()) {
              <p class="sb-nota">Cajas con etiqueta en bodega: sin dato.</p>
            }
            <button type="button" class="sb-link sb-link--btn" (click)="otroProducto()">¿No es este producto?</button>
          </section>

          <app-cantidad-contada etiqueta="¿Cuánto sale?" [unidades]="unidades()" [conBotones]="false"
                                [(cantidad)]="cantidad" [(unidad)]="unidad" (listo)="enfocarCaducidad()" />

          <section class="sb-cad">
            <label class="sb-et-campo" for="sb-cad">Caducidad</label>
            <div class="sb-scan-fila">
              <input #cad id="sb-cad" class="sb-input" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done"
                     placeholder="DD/MM/AA o MM/AA" [disabled]="sinFecha()" [ngModel]="cadTexto()"
                     (ngModelChange)="cadTexto.set(mascara($event))" (keydown.enter)="registrar()"
                     [attr.aria-invalid]="cadInvalida() || null" aria-describedby="sb-cad-eco" />
              <button type="button" class="sb-btn" [class.sb-btn--sel]="sinFecha()" [attr.aria-pressed]="sinFecha()"
                      (click)="alternarSinFecha()">Sin fecha</button>
            </div>
            <p id="sb-cad-eco" class="sb-nota">
              @if (sinFecha()) { Se registra sin fecha de caducidad. }
              @else if (caducidad()) { Caduca el {{ eco(caducidad()) }} }
              @else if (cadTexto()) { Fecha incompleta. }
            </p>
          </section>

          @if (avisoRegistro()) { <p class="sb-aviso" role="alert">{{ avisoRegistro() }}</p> }

          <div class="sb-barra">
            <button type="button" class="sb-btn sb-btn--accion" [disabled]="!listoParaRegistrar() || enviando()" (click)="registrar()">
              <i class="pi pi-sign-out" aria-hidden="true"></i> {{ enviando() ? 'Registrando…' : 'Registrar salida' }}
            </button>
          </div>
        }

        @if (ultima(); as u) {
          <section class="sb-ultima" aria-label="Lo último que registraste">
            <p class="sb-ultima-titulo">
              @if (u.estado === 'cancelada') { <i class="pi pi-times-circle" aria-hidden="true"></i> Cancelada }
              @else { <i class="pi pi-check-circle" aria-hidden="true"></i> Registrada }
            </p>
            <p><b>{{ enPalabras(u) }}</b> de {{ u.nombre || u.sku }}</p>
            @if (u.numero_caja) { <p class="sb-nota">Caja {{ u.numero_caja }}</p> }
            <p class="sb-nota">Caducidad: {{ cadEnPalabras(u) }}</p>
            @if (u.numero_caja_mas_vieja) {
              <p class="sb-nota"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Salió habiendo una más vieja: caja {{ u.numero_caja_mas_vieja }}</p>
            }
            @if (u.estado === 'registrada' && u.numero_caja && quedan(); as q) {
              <p class="sb-nota">{{ q.length ? 'Con etiqueta quedan en bodega: ' + cajasEnTexto(q) : 'Ya no quedan en bodega cajas con etiqueta de este producto.' }}</p>
            }
            @if (u.estado === 'registrada') {
              @if (!cancelando()) {
                <button type="button" class="sb-link sb-link--btn" (click)="cancelando.set(true)">Cancelar salida</button>
              } @else {
                <label class="sb-et-campo" for="sb-motivo">¿Por qué la cancelas?</label>
                <input id="sb-motivo" class="sb-input" type="text" autocomplete="off" maxlength="300"
                       [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" (keydown.enter)="cancelar(u)" />
                <div class="sb-scan-fila">
                  <button type="button" class="sb-btn sb-btn--peligro" [disabled]="!motivo().trim() || enviando()" (click)="cancelar(u)">Cancelar salida</button>
                  <button type="button" class="sb-btn" (click)="cancelando.set(false)">No cancelar</button>
                </div>
              }
            } @else if (u.motivo_cancelacion) {
              <p class="sb-nota">Motivo: {{ u.motivo_cancelacion }}</p>
            }
          </section>
        }
      </app-load-state>
    </main>
  `,
  styles: [
    `
      :host { display: block; }
      .sb { max-width: 36rem; margin: 0 auto; padding: var(--sp-3) var(--sp-3) calc(var(--sp-12) + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: var(--sp-4); }
      .sb-head { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--sp-3); }
      .sb-donde { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
      .sb-et { font-size: var(--fs-sm); color: var(--text-muted); }
      .sb-suc { font-size: var(--fs-xl); font-weight: var(--fw-bold, 700); color: var(--text-main); }
      .sb-suc-sel { font-size: var(--fs-lg); min-height: 44px; border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--surface-1, transparent); color: var(--text-main); padding: 0 var(--sp-2); }
      .sb-link { color: var(--text-main); text-decoration: underline; font-size: var(--fs-body); min-height: 44px; display: inline-flex; align-items: center; gap: var(--sp-1); white-space: nowrap; }
      .sb-link--btn { background: none; border: 0; padding: 0; cursor: pointer; }
      .sb-et-campo { display: block; font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); margin-bottom: var(--sp-1); }
      .sb-scan-fila { display: flex; gap: var(--sp-2); align-items: stretch; }
      .sb-input { flex: 1; min-width: 0; min-height: 48px; font-size: var(--fs-lg); padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--surface-1, transparent); color: var(--text-main); }
      .sb-input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
      .sb-btn { min-height: 48px; min-width: 48px; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: transparent; color: var(--text-main); font-size: var(--fs-body); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-2); }
      .sb-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
      .sb-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .sb-btn--sel { background: var(--overlay-selected); font-weight: var(--fw-bold, 700); }
      .sb-btn--accion { width: 100%; background: var(--action); border-color: var(--action); color: var(--action-fg, #fff); font-weight: var(--fw-bold, 700); font-size: var(--fs-lg); }
      .sb-btn--peligro { color: var(--bad-fg); border-color: var(--bad-fg); }
      .sb-nota { font-size: var(--fs-sm); color: var(--text-muted); margin: var(--sp-1) 0 0; }
      .sb-aviso { font-size: var(--fs-body); color: var(--bad-fg); margin: 0; }
      .sb-cands { list-style: none; margin: var(--sp-2) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
      .sb-cand { width: 100%; text-align: left; min-height: 56px; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: transparent; color: var(--text-main); display: flex; flex-direction: column; gap: 2px; cursor: pointer; font-size: var(--fs-body); }
      .sb-cand span { font-size: var(--fs-sm); color: var(--text-muted); }
      .sb-prod { padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg); }
      .sb-prod-nombre { font-size: var(--fs-lg); font-weight: var(--fw-bold, 700); color: var(--text-main); margin: 0; }
      .sb-prod-sku { font-size: var(--fs-body); color: var(--text-muted); margin: var(--sp-1) 0 0; font-variant-numeric: tabular-nums; }
      .sb-barra { position: sticky; bottom: 0; padding: var(--sp-2) 0 env(safe-area-inset-bottom); background: var(--surface-0, var(--bg, transparent)); }
      .sb-ultima { padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg); display: flex; flex-direction: column; gap: var(--sp-1); }
      .sb-ultima p { margin: 0; color: var(--text-main); }
      .sb-ultima-titulo { font-weight: var(--fw-bold, 700); display: inline-flex; gap: var(--sp-1); align-items: center; }
      .sb-vieja { margin: var(--sp-2) 0 var(--sp-4); padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg); display: flex; flex-direction: column; gap: var(--sp-2); }
      .sb-vieja p { margin: 0; color: var(--text-main); }
      .sb-vieja-titulo { font-weight: var(--fw-bold, 700); font-size: var(--fs-lg); display: inline-flex; gap: var(--sp-2); align-items: center; }
      .sb-vieja-texto { font-size: var(--fs-body); }
    `,
  ],
})
export class SalidasDeBodegaComponent implements OnInit {
  private readonly api = inject(SalidasDeBodegaService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);


  readonly cargando = signal(true);
  readonly errorInicial = signal<string | null>(null);
  readonly sucursales = signal<SucursalParaRecibir[]>([]);
  readonly sucursal = signal<string | null>(null);
  readonly nombreSucursal = computed(() => this.sucursales().find((s) => s.codigo === this.sucursal())?.nombre ?? '');

  readonly texto = signal('');
  readonly teclado = signal(false);
  readonly buscando = signal(false);
  readonly avisoBusqueda = signal<string | null>(null);
  readonly candidatos = signal<ProductoParaSalida[]>([]);
  readonly masCandidatos = signal(false);
  /** `[SDB.4]` Lo que se está mandando es la etiqueta de una caja (registra en vez de buscar). */
  readonly porCaja = signal(false);
  private codigoLeido: string | null = null;
  /** `[SDB.5]` La caja escaneada que no salió porque hay una más vieja; su llave se reusa al «Sacar esta caja». */
  readonly masVieja = signal<{ sucursal: string; numero: string; llave: string; mensaje: string } | null>(null);
  /** `[SDB.5]` Tras sacar una caja: las del mismo producto con etiqueta que siguen en bodega. */
  readonly quedan = signal<CajasPorCaducidad[] | null>(null);
  /** `[SDB.5]` Al escoger un producto: sus cajas con etiqueta en bodega (o que no se pudo leer). */
  readonly enBodegaProducto = signal<CajasEnBodegaResponse | null>(null);
  readonly enBodegaFallo = signal(false);

  readonly producto = signal<ProductoParaSalida | null>(null);
  readonly cantidad = signal('');
  readonly unidad = signal<string | null>(null);
  readonly cadTexto = signal('');
  readonly sinFecha = signal(false);
  readonly caducidad = computed(() => parseExpiryShort(this.cadTexto()));
  readonly cadInvalida = computed(() => !this.sinFecha() && !!this.cadTexto() && !this.caducidad());
  readonly unidades = computed<UnidadContable[]>(() =>
    (this.producto()?.unidades ?? []).map((u) => ({ unidad: u.unidad, factor: u.factor, nativa: u.base })),
  );
  readonly enviando = signal(false);
  readonly avisoRegistro = signal<string | null>(null);
  private llave: string | null = null;

  readonly ultima = signal<SalidaDeBodega | null>(null);
  readonly cancelando = signal(false);
  readonly motivo = signal('');

  readonly listoParaRegistrar = computed(() => {
    const n = Number(String(this.cantidad()).replace(',', '.'));
    return !!this.producto() && !!this.unidad() && Number.isFinite(n) && n > 0 && (this.sinFecha() || !!this.caducidad());
  });

  readonly enPalabras = cantidadEnPalabras;
  readonly cadEnPalabras = caducidadEnPalabras;
  readonly cajasEnTexto = cajasEnPalabras;
  readonly eco = formatExpiryEcho;
  readonly mascara = maskExpiryMx;

  ngOnInit(): void {
    void this.iniciar();
  }

  async iniciar(): Promise<void> {
    this.cargando.set(true);
    this.errorInicial.set(null);
    try {
      const r = await firstValueFrom(this.api.sucursales());
      this.sucursales.set(r.sucursales);
      this.sucursal.set(r.sucursales[0]?.codigo ?? null);
    } catch (e) {
      this.errorInicial.set(motivoHttp(e as never, 'cargar tus sucursales'));
    } finally {
      this.cargando.set(false);
      this.enfocarCodigo();
    }
  }

  cambiarSucursal(codigo: string): void {
    this.sucursal.set(codigo);
    this.otroProducto();
  }

  abrirTeclado(): void {
    this.teclado.set(true);
    this.enfocarCodigo();
  }

  async buscar(): Promise<void> {
    const q = this.texto().trim();
    const suc = this.sucursal();
    if (!q || !suc || this.buscando()) return;
    this.masVieja.set(null);
    if (esNumeroDeCaja(q)) {
      await this.sacarCaja(suc, q);
      return;
    }
    this.buscando.set(true);
    this.avisoBusqueda.set(null);
    this.candidatos.set([]);
    try {
      const r = await firstValueFrom(this.api.buscar(suc, q));
      if (r.productos.length === 1) {
        this.codigoLeido = r.por === 'codigo' ? q : null;
        this.elegir(r.productos[0]);
      } else if (!r.productos.length) {
        this.avisoBusqueda.set(`No encontramos «${q}» en ${this.nombreSucursal()}. Revisa el código o busca por nombre.`);
        this.texto.set('');
        this.enfocarCodigo();
      } else {
        this.codigoLeido = r.por === 'codigo' ? q : null;
        this.candidatos.set(r.productos);
        this.masCandidatos.set(r.has_more);
      }
    } catch (e) {
      this.avisoBusqueda.set(motivoHttp(e as never, 'buscar el producto'));
    } finally {
      this.buscando.set(false);
    }
  }

  /**
   * `[SDB.4]` La etiqueta de una caja: se registra su salida en ese momento, con lo que la caja ya sabe. Cada lectura lleva
   * su llave (el servidor no saca dos veces la misma caja: la segunda lectura dice cuándo y quién la sacó).
   */
  private async sacarCaja(suc: string, numero: string, llave: string = uuidV4(), skipOlder = false): Promise<void> {
    this.buscando.set(true);
    this.porCaja.set(true);
    this.avisoBusqueda.set(null);
    this.masVieja.set(null);
    this.candidatos.set([]);
    try {
      const r = await firstValueFrom(this.api.registrarCaja({
        request_key: llave, sucursal: suc, numero_caja: numero, ...(skipOlder ? { skip_older: true } : {}),
      }));
      this.ultima.set(r.salida);
      this.quedan.set(r.quedan ?? null);
      this.cancelando.set(false);
      this.motivo.set('');
    } catch (e) {
      const cuerpo = (e as { status?: number; error?: Partial<HayUnaMasViejaError> | null }).error;
      if ((e as { status?: number }).status === 409 && cuerpo?.codigo === HAY_UNA_MAS_VIEJA && cuerpo.mensaje) {
        // [SDB.5] No salió: hay una más vieja. Se guarda la llave para sacarla de todos modos sin duplicar.
        this.masVieja.set({ sucursal: suc, numero, llave, mensaje: cuerpo.mensaje });
      } else {
        this.avisoBusqueda.set(motivoHttp(e as never, 'registrar la salida de la caja'));
      }
    } finally {
      this.buscando.set(false);
      this.porCaja.set(false);
      this.texto.set('');
      this.enfocarCodigo();
    }
  }

  /** `[SDB.5]` «Sacar esta caja»: la misma lectura, con su misma llave, aunque haya una más vieja. */
  async sacarDeTodosModos(): Promise<void> {
    const mv = this.masVieja();
    if (!mv || this.buscando()) return;
    await this.sacarCaja(mv.sucursal, mv.numero, mv.llave, true);
  }

  noSacarla(): void {
    this.masVieja.set(null);
    this.enfocarCodigo();
  }

  elegir(p: ProductoParaSalida): void {
    this.producto.set(p);
    this.enBodegaProducto.set(null);
    this.enBodegaFallo.set(false);
    const suc = this.sucursal();
    if (suc) {
      // [SDB.5] Cuántas cajas con etiqueta tiene en bodega; si la persona ya cambió de producto, la respuesta se descarta.
      firstValueFrom(this.api.enBodega(suc, p.sku)).then(
        (r) => { if (this.producto()?.sku === p.sku) this.enBodegaProducto.set(r); },
        () => { if (this.producto()?.sku === p.sku) this.enBodegaFallo.set(true); },
      );
    }
    this.candidatos.set([]);
    this.cantidad.set('');
    // La unidad base de entrada: casi todo sale en piezas o en su caja, y la persona la cambia con un toque.
    this.unidad.set(p.unidades.find((u) => u.base)?.unidad ?? p.unidades[0]?.unidad ?? null);
    this.cadTexto.set('');
    this.sinFecha.set(false);
    this.avisoRegistro.set(null);
    this.llave = uuidV4();
    this.enfocarCantidad();
  }

  otroProducto(): void {
    this.producto.set(null);
    this.texto.set('');
    this.candidatos.set([]);
    this.avisoBusqueda.set(null);
    this.avisoRegistro.set(null);
    this.llave = null;
    this.codigoLeido = null;
    this.teclado.set(false);
    this.enfocarCodigo();
  }

  alternarSinFecha(): void {
    this.sinFecha.update((v) => !v);
    if (this.sinFecha()) this.cadTexto.set('');
    else this.enfocarCuandoExista('#sb-cad');
  }

  enfocarCaducidad(): void {
    if (this.sinFecha()) void this.registrar();
    else this.enfocarCuandoExista('#sb-cad');
  }

  async registrar(): Promise<void> {
    const p = this.producto();
    const suc = this.sucursal();
    if (!p || !suc || !this.listoParaRegistrar() || this.enviando() || !this.llave) return;
    this.enviando.set(true);
    this.avisoRegistro.set(null);
    try {
      const r = await firstValueFrom(this.api.registrar({
        request_key: this.llave,
        sucursal: suc,
        sku: p.sku,
        codigo_escaneado: this.codigoLeido,
        unidad: this.unidad()!,
        cantidad: Number(String(this.cantidad()).replace(',', '.')),
        caducidad: this.sinFecha() ? null : this.caducidad(),
        sin_caducidad: this.sinFecha(),
      }));
      this.ultima.set(r.salida);
      this.quedan.set(null);
      this.cancelando.set(false);
      this.motivo.set('');
      // Listo: al siguiente producto, con el lector y el teclado cerrado.
      this.otroProducto();
    } catch (e) {
      // La llave se conserva: reintentar no duplica.
      this.avisoRegistro.set(motivoHttp(e as never, 'registrar la salida'));
    } finally {
      this.enviando.set(false);
    }
  }

  async cancelar(s: SalidaDeBodega): Promise<void> {
    const m = this.motivo().trim();
    if (!m || this.enviando()) return;
    this.enviando.set(true);
    try {
      this.ultima.set(await firstValueFrom(this.api.cancelar(s.id, m)));
      // La caja volvió a bodega: lo que «quedaba» ya no es cierto.
      this.quedan.set(null);
      this.cancelando.set(false);
      this.motivo.set('');
      this.enfocarCodigo();
    } catch (e) {
      this.avisoBusqueda.set(motivoHttp(e as never, 'cancelar la salida'));
    } finally {
      this.enviando.set(false);
    }
  }

  private enfocarCodigo(): void {
    this.enfocarCuandoExista('#sb-codigo');
  }

  private enfocarCantidad(): void {
    this.enfocarCuandoExista('app-cantidad-contada input');
  }

  /**
   * El campo puede no existir todavía: aparece cuando Angular dibuja el cambio que acaba de pasar (elegir producto,
   * registrar). Un `setTimeout(0)` llegaba ANTES del dibujo y el cursor se quedaba en la página (medido en prod el
   * 2026-12-20: tras escanear, el foco estaba en <body> y lo tecleado se perdía). Se busca en cada cuadro, hasta
   * medio segundo.
   */
  private enfocarCuandoExista(selector: string, intentos = 30): void {
    const campo = this.host.nativeElement.querySelector<HTMLInputElement>(selector);
    if (campo && !campo.disabled) { campo.focus(); return; }
    if (intentos > 0) requestAnimationFrame(() => this.enfocarCuandoExista(selector, intentos - 1));
  }
}
