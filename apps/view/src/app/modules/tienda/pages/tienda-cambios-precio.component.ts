import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { rxResource } from '@angular/core/rxjs-interop';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SegmentedComponent } from '../../../shared/components/segmented/segmented.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { AuthService } from '../../../core/services/auth.service';
import { of } from 'rxjs';
import { costoConImpuesto, costoDeLinea, tipoCambio } from '@megadulces/contracts';
import type { CostoPresentacion, FichaCompras, TipoCambio } from '@megadulces/contracts';
import { EtiquetasService, PriceChange, PriceChangeBranch } from '../etiquetas.service';
import { ETIQUETAS_TABS } from '../etiquetas-tabs';
import { CambiosCompartirComponent } from '../components/cambios-compartir.component';
import { MODOS_PRECIO, ModoPrecio, ProductoCambio, agruparPorCodigo } from '../etiquetas-modo';

/**
 * `[ETQ-CAMBIOS.2]` **Cambios de precio** — qué etiquetas quedaron viejas en el anaquel.
 *
 * Es la otra mitad de la etiquetera: `/tienda/etiquetas` es el acto deliberado (buscar, escanear,
 * armar la cola) y ésta es el disparador. El ERP mueve un precio y hasta hoy nadie se enteraba
 * hasta que un cliente reclamaba en la caja.
 *
 * ── De dónde sale, y por qué cambió de fuente ───────────────────────────────────────────────
 * Lee `analytics.v_label_price_changes`, derivada de la bitácora NATIVA de Kepler — la única
 * fuente del sistema que guarda el precio ANTERIOR. La primera versión usaba
 * `product_label_prices.updated_at` y **no podía dar lo que se pedía**: esa columna guarda el
 * ÚLTIMO toque, no un registro, así que un selector de fechas sólo acierta por casualidad (si el
 * producto cambió el 15 y otra vez el 20, sólo queda el 20), y el precio anterior no existe en
 * ninguna tabla propia.
 *
 * El día por defecto es **ayer**: es el que la encargada revisa al abrir la tienda.
 *
 * ── Por qué no imprime ella misma ───────────────────────────────────────────────────────────
 * Manda los códigos a `/tienda/etiquetas` por **estado del router** y deja que la cola de allá
 * haga su trabajo: mismo `resolve`, mismo tope, mismo aviso de precio en vivo, misma hoja.
 * Duplicar la maquinaria de impresión acá sería un segundo lugar donde arreglar el mismo bug.
 *
 * ── `[ETQ-CAMBIOS.5]` Lo que la revisión contra DESIGN.md encontró ──────────────────────────
 * La primera versión pasaba el ojo pero **tres de sus defectos eran reales, no de estilo**: usaba
 * tres tokens que NO EXISTEN en `libs/design-tokens/tokens.css` (medido: `--surface-0`,
 * `--surface-50`, `--text-color-secondary`; cero definiciones). Un `var()` sin fallback que no
 * resuelve deja la declaración inválida en tiempo de cómputo, y eso NO es "se ve un poco
 * distinto":
 *
 *   `background: var(--surface-0)` en el `th` pegajoso  → transparente, las filas se leían
 *                                                         ENCIMA del encabezado al hacer scroll
 *   `background: var(--surface-50)` en el hover de fila → transparente: cero respuesta al puntero
 *   `color: var(--text-color-secondary)`                → hereda, o sea el texto secundario salía
 *                                                         idéntico al primario: la jerarquía que
 *                                                         el código creía tener no existía
 *
 * ⭐ Este diagnóstico era CORRECTO y se quedó corto: se arregló acá y nadie barrió el resto.
 * Medido el 2026-09-28, dos meses después: `var(--text-color-secondary)` seguía vivo en
 * **164 declaraciones de `color` repartidas en 25 archivos, NINGUNA con respaldo**. O sea que
 * la jerarquía atenuada no existía en 25 pantallas, exactamente por esta razón, ya escrita acá.
 * [UIM.1] las renombró todas a `--text-muted`, que es el nombre real. Lección: un token que no
 * existe no es un defecto DE UNA PANTALLA — hay que contarlo en todo el repo el mismo día.
 *
 * Más 6 hex crudos (pre-vuelo §2) que además rompían en oscuro (pre-vuelo §12b): un chip
 * rosa claro sobre zinc `#111`. Y faltaban tres cosas que el doc marca BINDING: el veredicto
 * arriba (§Q.1 — abría directo en el grid crudo, que es su antipatrón textual), la frescura
 * —que el servicio YA mandaba y la pantalla tiraba, justo en la pantalla del incidente de los
 * seis días— y las filas esqueleto en vez de un "Buscando…" suelto (§datos densos 4).
 */
@Component({
  selector: 'app-tienda-cambios-precio',
  standalone: true,
  imports: [CommonModule, FormsModule, ButtonModule, PageTabsComponent, MetricStripComponent, SegmentedComponent, SucursalPipe, CambiosCompartirComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .cpr-screen{ padding:1rem 1.25rem 2rem; display:flex; flex-direction:column; gap:.9rem; }
    .cpr-head p{ margin:.2rem 0 0; color:var(--fg-2); font-size:var(--fs-xs); max-width:60ch; }

    .cpr-bar{ display:flex; align-items:center; gap:.6rem; flex-wrap:wrap; }
    .cpr-bar .spacer{ flex:1 1 auto; }
    .cpr-bar label, .cpr-ctl label{ font-size:var(--fs-xs); color:var(--fg-2); }
    .cpr-bar input[type=date], .cpr-ctl input[type=date]{ padding:.3rem .5rem; border:1px solid var(--border-color);
      border-radius:var(--radius-sm); background:var(--card-bg); color:var(--fg-1);
      font-size:var(--fs-sm); font-variant-numeric:tabular-nums; min-height:var(--row-h-sm); }
    .cpr-bar input[type=date]:focus-visible, .cpr-ctl input[type=date]:focus-visible{ outline:2px solid var(--focus-ring); outline-offset:1px; }

    /* [ETQ-CAMBIOS.10] Fila superior: la píldora de pestañas y, a su derecha, los controles del día
       (antes una fila aparte). La píldora conserva su ancho útil y los controles bajan solos a una
       segunda línea cuando no caben. El margen negativo recupera parte del margen inferior que la
       píldora de pestañas trae de fábrica y que no se puede tocar desde aquí. */
    .cpr-top{ display:flex; align-items:flex-start; gap:var(--sp-3); flex-wrap:wrap; margin-bottom:-.5rem; }
    .cpr-top app-page-tabs{ flex:1 1 18rem; min-width:0; }
    .cpr-ctl{ display:flex; align-items:center; gap:var(--sp-2); flex-wrap:wrap; min-height:44px; padding:0 var(--sp-3);
      background:var(--surface-ground); border:1px solid var(--border-color); border-radius:var(--r-pill); }

    /* Resumen del día (cifras) a la izquierda y la instrucción de uso a la derecha, en una sola línea. */
    .cpr-resumen{ display:flex; align-items:center; justify-content:space-between; gap:var(--sp-2) var(--sp-4); flex-wrap:wrap; }
    .cpr-ayuda{ margin:0 0 0 auto; font-size:var(--fs-xs); color:var(--text-muted); max-width:60ch; }

    /* [ETQ-CAMBIOS.6] El selector de plaza para quien no tiene tienda propia. Sólo tokens que
       este archivo ya usa: la lección de [ETQ-CAMBIOS.5] fue que un token inexistente no "se ve
       distinto", deja la declaración inválida y el estilo simplemente no existe. */
    .cpr-plazas{ display:grid; grid-template-columns:repeat(auto-fill,minmax(13rem,1fr));
      gap:.6rem; margin-top:.9rem; }
    .cpr-plaza{ display:flex; flex-direction:column; align-items:flex-start; gap:.15rem;
      padding:.7rem .85rem; text-align:left; cursor:pointer;
      background:var(--card-bg); border:1px solid var(--border-color);
      border-radius:var(--radius-sm); color:var(--fg-1); }
    .cpr-plaza:hover{ background:var(--table-hover); }
    .cpr-plaza:focus-visible{ outline:2px solid var(--focus-ring); outline-offset:1px; }
    .cpr-plaza b{ font-size:var(--fs-sm); font-weight:var(--fw-bold); }
    .cpr-plaza span{ font-size:var(--fs-xs); color:var(--fg-2); }
    .cpr-plaza-activa{ font-size:var(--fs-xs); color:var(--fg-2); }
    .cpr-plaza-activa b{ color:var(--fg-1); }

    /* Avisos. Elevación = borde hairline SIN sombra (datos densos 1); el tono lo lleva el
       borde izquierdo con token semantico, nunca un hex. */
    .cpr-nota{ display:flex; gap:.55rem; align-items:flex-start;
      border:1px solid var(--border-color); border-left:3px solid var(--warn-fg);
      background:var(--card-bg); padding:.55rem .75rem; border-radius:var(--radius-sm);
      font-size:var(--fs-xs); line-height:1.45; color:var(--fg-1); }
    .cpr-nota.is-bad{ border-left-color:var(--bad-fg); }
    .cpr-nota.is-info{ border-left-color:var(--info-fg); }
    .cpr-nota i{ color:var(--fg-3); margin-top:.1rem; }
    .cpr-nota b{ font-weight:var(--fw-bold); }
    .cpr-nota span{ display:block; color:var(--fg-2); }

    .cpr-empty{ text-align:center; padding:2.5rem 1rem; color:var(--fg-2); }
    .cpr-empty h2{ font-size:var(--fs-body); font-weight:var(--fw-medium); color:var(--fg-1); margin:0 0 .3rem; }
    .cpr-empty p{ margin:0; font-size:var(--fs-xs); max-width:52ch; margin-inline:auto; }

    .cpr-wrap{ position:relative; max-height:58vh; overflow:auto;
      border:1px solid var(--border-color); border-radius:var(--radius-md); background:var(--card-bg); }
    .cpr-tabla{ width:100%; border-collapse:collapse; font-size:var(--fs-sm); }
    .cpr-tabla th, .cpr-tabla td{ padding:0 .55rem; height:var(--row-h-md);
      border-bottom:1px solid var(--border-color); text-align:left; }
    .cpr-tabla th{ font-weight:var(--fw-medium); font-size:var(--fs-micro); color:var(--fg-2);
      text-transform:uppercase; letter-spacing:.04em; height:var(--row-h-sm);
      position:sticky; top:0; z-index:1; background:var(--card-bg); }
    .cpr-tabla tbody tr:hover{ background:var(--table-hover); }
    /* [ETQ-CAMBIOS.9] La fila entera se puede pulsar para imprimir su etiqueta. */
    .cpr-tabla tbody tr.cpr-fila-click{ cursor:pointer; }
    .cpr-accion{ text-align:right; white-space:nowrap; }
    .cpr-btn-imprimir{ display:inline-flex; align-items:center; gap:.35rem; padding:.2rem .6rem;
      min-height:var(--row-h-sm); font-size:var(--fs-xs); font-weight:var(--fw-medium); cursor:pointer;
      background:var(--card-bg); color:var(--fg-1); border:1px solid var(--border-color);
      border-radius:var(--radius-sm); }
    .cpr-btn-imprimir:hover{ background:var(--table-hover); }
    .cpr-btn-imprimir:focus-visible{ outline:2px solid var(--focus-ring); outline-offset:1px; }
    @media (pointer: coarse){ .cpr-btn-imprimir{ min-height:2.75rem; padding:.2rem .9rem; } }
    .cpr-sr{ position:absolute; inline-size:1px; block-size:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
    .cpr-tabla tbody tr.is-sel{ background:var(--table-hover); }
    .cpr-num{ font-variant-numeric:tabular-nums; color:var(--fg-2); }
    .cpr-money{ text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }

    /* El precio viejo se APAGA y el nuevo manda: el ojo tiene que caer en lo que hay que imprimir. */
    .cpr-antes{ color:var(--fg-3); text-decoration:line-through; }
    .cpr-ahora{ font-weight:var(--fw-bold); color:var(--fg-1); }
    .cpr-sube{ color:var(--bad-fg); }
    .cpr-baja{ color:var(--ok-fg); }
    .cpr-pct{ display:block; font-size:var(--fs-micro); color:var(--fg-3); }

    /* [ETQ-CAMBIOS.8] Una linea por presentacion dentro de la celda del producto. Columnas fijas
       (unidad / antes / flecha / ahora / %) para que los numeros de varias filas se lean en
       vertical sin que la persona tenga que buscar de que unidad es cada uno. */
    .cpr-linea{ display:grid; grid-template-columns:3.2rem 6.5rem 1rem 6.5rem 4.5rem; align-items:baseline;
      column-gap:.4rem; padding:.2rem 0; font-variant-numeric:tabular-nums; }
    .cpr-linea + .cpr-linea{ border-top:1px dashed var(--border-color); }
    .cpr-und{ font-size:var(--fs-micro); color:var(--fg-2); font-weight:var(--fw-medium); }
    .cpr-flecha{ color:var(--fg-3); text-align:center; }
    .cpr-linea .cpr-antes, .cpr-linea .cpr-ahora{ text-align:right; white-space:nowrap; }
    .cpr-linea-pct{ font-size:var(--fs-xs); text-align:right; }
    .cpr-pct-nd{ color:var(--fg-3); }

    /* [ETQ-CAMBIOS.11] Columnas de Compras (proveedor, UXC, costos, mayoreo, tipo). Los costos y el tipo
       llevan UNA línea por presentación, con el mismo alto y la misma raya que las líneas de Qué cambió,
       para que cada costo quede a la altura del precio de su misma unidad. */
    .cpr-prov{ max-width:11rem; font-size:var(--fs-xs); color:var(--fg-2); }
    .cpr-cl{ padding:.2rem 0; min-height:1.6rem; font-variant-numeric:tabular-nums; white-space:nowrap; text-align:right; }
    .cpr-cl + .cpr-cl{ border-top:1px dashed var(--border-color); }
    .cpr-cl-nd{ color:var(--fg-3); font-size:var(--fs-xs); }
    .cpr-tipo{ display:inline-block; min-width:1.4rem; text-align:center; font-size:var(--fs-micro);
      font-weight:var(--fw-bold); padding:.05rem .3rem; border-radius:var(--radius-sm); }
    .cpr-tipo-n{ background:var(--info-soft-bg); color:var(--info-soft-fg); }
    .cpr-tipo-s{ background:var(--warn-soft-bg); color:var(--warn-soft-fg); }
    /* Apilada en el celular, la celda es una fila: sin esto la segunda presentación quedaba al lado, fuera de la
       pantalla, el renglón de precio no cabía en la tarjeta, y el alto fijo de la tabla lo encimaba con lo de abajo. */
    @container densetable (max-width: 34rem){
      .cpr-tabla tbody > tr > td{ height:auto; min-height:var(--row-h-md); max-width:none; }
      .cpr-tabla tbody > tr > td.cpr-porlinea{ display:grid; grid-template-columns:auto 1fr; column-gap:.75rem; }
      .cpr-tabla td.cpr-porprecio::before{ grid-column:1 / -1; max-width:none; }
      .cpr-tabla td.cpr-porlinea > .cpr-cl{ grid-column:2; text-align:right; }
      .cpr-tabla td.cpr-porlinea > .cpr-linea{ grid-column:1 / -1;
        grid-template-columns:2.4rem minmax(0,1fr) 1rem minmax(0,1fr) 3.4rem; }
    }
    .cpr-modo-lbl{ font-size:var(--fs-xs); color:var(--fg-2); white-space:nowrap; }
    @media (max-width: 40rem){ .cpr-lote{ flex-wrap:wrap; } }

    .cpr-badge{ font-size:var(--fs-micro); font-weight:var(--fw-bold); padding:.05rem .35rem;
      border-radius:var(--radius-sm); background:var(--bad-soft-bg); color:var(--bad-soft-fg);
      white-space:nowrap; margin-left:.35rem; }

    /* Blanco de toque: el nativo mide ~13px y esta pantalla se usa con el dedo en el mostrador.
       El area clicable la da el label, no el input (a11y AA + datos densos 13). */
    .cpr-check{ display:inline-flex; align-items:center; justify-content:center;
      inline-size:1.75rem; block-size:1.75rem; cursor:pointer; }
    .cpr-check input{ inline-size:1rem; block-size:1rem; accent-color:var(--action); cursor:pointer; }
    @media (pointer: coarse){ .cpr-check{ inline-size:2.75rem; block-size:2.75rem; } }

    /* Filas esqueleto dimensionadas: el alto es el mismo que el de una fila real, asi el salto
       de layout al llegar el dato es cero. */
    .cpr-skel-row{ height:var(--row-h-md); border-bottom:1px solid var(--border-color);
      display:flex; align-items:center; padding:0 .55rem; gap:.75rem; }
    .cpr-skel{ height:.6rem; border-radius:var(--radius-sm); background:var(--skeleton-bg); }
    @media (prefers-reduced-motion: no-preference){
      .cpr-skel{ animation:cprPulse 1.2s ease-in-out infinite; }
    }
    @keyframes cprPulse{ 0%,100%{ opacity:.55; } 50%{ opacity:1; } }

    /* Barra de lote: sube al marcar la primera fila y reemplaza a los botones de arriba. */
    .cpr-lote{ position:sticky; bottom:0; display:flex; align-items:center; gap:.6rem;
      padding:.5rem .75rem; border:1px solid var(--border-color); border-radius:var(--radius-md);
      background:var(--card-bg); box-shadow:var(--shadow-float); font-size:var(--fs-sm); }
    .cpr-lote .spacer{ flex:1 1 auto; }
    .cpr-lote b{ font-variant-numeric:tabular-nums; }
    @media (prefers-reduced-motion: no-preference){
      .cpr-lote{ animation:cprSube 200ms var(--ease-out, ease-out); }
    }
    @keyframes cprSube{ from{ transform:translateY(8px); opacity:0; } to{ transform:none; opacity:1; } }
  `],
  template: `
    <div class="cpr-screen">
      <!-- [ETQ-CAMBIOS.10] Pestañas y controles del día en UNA fila. Antes eran dos filas más (el selector
           de día y, arriba, un título con su bajada) y la píldora de pestañas dejaba media barra vacía. -->
      <div class="cpr-top">
        <app-page-tabs [tabs]="tabs" />
        @if (sucursal()) {
          <div class="cpr-ctl" role="group" aria-label="Día y acciones">
            <label for="cpr-fecha">Día</label>
            <input id="cpr-fecha" type="date" [ngModel]="fecha()" (ngModelChange)="verDia($event)" [max]="hoy" />
            <p-button label="Ayer" size="small" [text]="true" (onClick)="verDia(ayer)" />
            <!-- [ETQ-AVISOS.3] Compartir: sólo existe para quien tiene STORE_LABELS_COMPARTIR (Compras). -->
            <app-cambios-compartir [plaza]="sucursal()" [fecha]="fecha()" />
            <p-button label="Actualizar" icon="pi pi-refresh" size="small" [text]="true" (onClick)="datos.reload()" />
          </div>
        }
      </div>
      <!-- El título lo dice la pestaña activa; el encabezado se queda para quien lee con lector de pantalla. -->
      <h1 class="cpr-sr">Cambios de precio</h1>

      <!-- [ETQ-CAMBIOS.6] Sin tienda propia ya no es un callejón: se elige una. La bitácora sigue
           siendo por plaza —no se mezcla nada—, lo que cambia es que ahora hay de dónde elegir.
           Quien SÍ tiene tienda no ve esto: queda anclado a la suya. -->
      @if (!sucursal()) {
        <div class="cpr-nota is-info">
          <i class="pi pi-info-circle"></i>
          <div>
            <b>Tu usuario no tiene tienda asignada</b>
            <span>La bitácora es por plaza: mezclarlas diría que cambió algo que en esa tienda no
              cambió. Elige cuál quieres revisar.</span>
          </div>
        </div>

        @if (plazas.isLoading()) {
          <div class="cpr-nota" role="status"><i class="pi pi-spin pi-spinner"></i><div>
            <b>Buscando las plazas con bitácora…</b></div></div>
        } @else if (plazas.error()) {
          <div class="cpr-nota is-warn" role="alert"><i class="pi pi-exclamation-triangle"></i><div>
            <b>No se pudo leer la lista de plazas</b>
            <span>No es que no haya: es que no se pudo preguntar. Vuelve a intentar en un momento.</span>
          </div></div>
        } @else if ((plazas.value() ?? []).length === 0) {
          <div class="cpr-nota is-warn" role="alert"><i class="pi pi-exclamation-triangle"></i><div>
            <b>La bitácora no tiene ninguna plaza con movimiento reciente</b>
            <span>La lista se arma con lo que registró el ERP en los últimos 60 días. Vacía significa
              que el carril que la trae dejó de entregar, no que nadie cambió un precio.</span>
          </div></div>
        } @else {
          <div class="cpr-plazas">
            @for (p of plazas.value() ?? []; track p.sucursal) {
              <button type="button" class="cpr-plaza" (click)="elegirPlaza(p.sucursal)">
                <b>{{ p.nombre || ('Plaza ' + p.sucursal) }}</b>
                <span>{{ p.sucursal | sucursal }} · hasta {{ p.ultimo_dia }}</span>
              </button>
            }
          </div>
        }
      } @else {
        @if (!sucursalPropia) {
          <div class="cpr-bar">
            <p-button label="Cambiar de plaza" icon="pi pi-arrow-left" size="small" [text]="true"
                      (onClick)="elegirPlaza(null)" />
            <span class="spacer"></span>
            <span class="cpr-plaza-activa">Viendo <b>{{ nombrePlaza() }}</b></span>
          </div>
        }
        <!-- Q.1 answer-first: el veredicto del día ANTES del grid. Sin esto la pantalla abría en
             una tabla de cientos de filas, que es el antipatrón textual de esa seccion.
             [ETQ-CAMBIOS.10] Eran cuatro tarjetas de ~100 px de alto para cuatro números; ahora son los
             MISMOS cuatro números en una línea (misma fuente: resumen()), con la instrucción de uso al
             lado. Ninguno se quitó: suben + bajan + sin precio siguen sumando el total. -->
        <div class="cpr-resumen">
          @if (!datos.isLoading() && items().length) {
            <app-metric-strip [contenedor]="false" [items]="resumen()" mode="strip" density="compact" ariaLabel="Resumen del día" />
          }
          <p class="cpr-ayuda">Lo que el ERP movió ese día en tu tienda. Haz clic en un producto para imprimir su etiqueta, o marca varios y mándalos juntos.</p>
        </div>

        <!-- [OBS.6] La frescura la manda el servicio y esta pantalla la TIRABA. Es la misma
             etiquetera que imprimió seis días de precios viejos, uno 54% bajo costo. -->
        @if (datos.value()?.freshness; as f) {
          @if (f.status === 'stale') {
            <div class="cpr-nota" role="status">
              <i class="pi pi-clock"></i>
              <div>
                <b>Estos precios pueden estar viejos — {{ f.age_human }} de rezago.</b>
                <span>El carril que trae los precios del ERP viene atrasado. La lista es real, la
                  comparación contra el precio de hoy puede no serlo.</span>
              </div>
            </div>
          } @else if (f.status === 'unknown') {
            <div class="cpr-nota" role="status">
              <i class="pi pi-question-circle"></i>
              <div>
                <b>No se pudo verificar qué tan actual es este dato.</b>
                <span>No es que esté viejo: es que no se pudo medir.</span>
              </div>
            </div>
          }
        }

        <!-- Hasta donde llego la bitacora. Sin esto, "ese dia no cambio nada" y "ese dia todavia
             no llego" se ven identicos, y son lo contrario. -->
        @if (sinDato()) {
          <div class="cpr-nota" role="status">
            <i class="pi pi-calendar-times"></i>
            <div>
              <b>Ese día todavía no llegó.</b>
              <span>La bitácora de precios tiene datos hasta <b>{{ fuenteAl() || '—' }}</b>.
                No es que no haya habido cambios: es que el dato no está.</span>
            </div>
          </div>
        }

        @if (soloVolumen()) {
          <div class="cpr-nota" role="status">
            <i class="pi pi-calendar-times" aria-hidden="true"></i>
            <div>
              <b>La lista de ese día no está completa.</b>
              <span>Por ahora sólo trae precios por volumen. Los demás cambios llegan hasta <b>{{ fuenteAl() || '—' }}</b>.</span>
            </div>
          </div>
        }

        @if (datos.error()) {
          <div class="cpr-nota is-bad" role="alert">
            <i class="pi pi-exclamation-triangle"></i>
            <div>
              <b>No se pudo leer la lista de cambios.</b>
              <span>Es un fallo de conexión, no un día sin movimientos. Intenta de nuevo con Actualizar.</span>
            </div>
          </div>
        }

        @if (truncado()) {
          <div class="cpr-nota" role="status">
            <i class="pi pi-filter"></i>
            <div>
              <b>Ese día tuvo más productos de los que caben en la lista.</b>
              <span>Cambiaron {{ productosDelDia() }} productos y se muestran los
                {{ topeProductos() }} de mayor diferencia.</span>
            </div>
          </div>
        }

        @if (datos.isLoading()) {
          <div class="cpr-wrap" aria-busy="true" aria-label="Cargando cambios">
            @for (i of esqueleto; track i) {
              <div class="cpr-skel-row">
                <div class="cpr-skel" style="width:1rem"></div>
                <div class="cpr-skel" style="width:5rem"></div>
                <div class="cpr-skel" style="flex:1 1 auto; max-width:22rem"></div>
                <div class="cpr-skel" style="width:4rem"></div>
                <div class="cpr-skel" style="width:4rem"></div>
              </div>
            }
          </div>
        } @else if (!items().length && !sinDato() && !datos.error()) {
          <div class="cpr-empty">
            <h2>Ningún precio cambió lo suficiente el {{ fecha() }}</h2>
            <p>Sólo se listan los cambios que valen una etiqueta nueva. Kepler registra cada
              recálculo: los de menos de un centavo no mueven el papel, y los de exactamente un
              centavo no justifican ir al anaquel.</p>
            @if (ocultosCentavo() > 0) {
              <p><b>{{ ocultosCentavo() }}</b> movimientos de un centavo quedaron fuera ese día.</p>
            }
          </div>
        } @else if (items().length) {
          <div class="cpr-wrap dt-scope">
            <table class="cpr-tabla dt-stack">
              <thead>
                <tr>
                  <th style="width:3rem">
                    <label class="cpr-check">
                      <input type="checkbox" [checked]="todosMarcados()"
                             (change)="marcarTodos($any($event.target).checked)" aria-label="Marcar todos" />
                    </label>
                  </th>
                  <th style="width:6rem">Código</th>
                  <th>Producto</th>
                  <th>Proveedor</th>
                  <th class="cpr-money" title="Unidades por caja">UXC</th>
                  <th class="cpr-money" title="Costo del producto con impuesto, antes del cambio">Costo anterior</th>
                  <th class="cpr-money" title="Costo del producto con impuesto, hoy">Costo actual</th>
                  <th>Precio punto de venta</th>
                  <th class="cpr-money" title="Precio de la presentación CAJA">Mayoreo</th>
                  <th title="N = sin costo anterior · S = el costo cambió">Tipo</th>
                  <th style="width:7rem"><span class="cpr-sr">Imprimir</span></th>
                </tr>
              </thead>
              <tbody>
                <!-- [ETQ-CAMBIOS.8] UNA fila por CÓDIGO. Kepler registra una por presentación y el mismo
                     producto llegaba tres veces; la etiqueta es una por producto. Lo que cambió en cada
                     presentación va adentro, una línea por unidad. -->
                @for (p of productos(); track p.sku) {
                  <!-- [ETQ-CAMBIOS.9] Clic en la fila = imprimir ESA etiqueta. Una fila con clic y nada más es invisible
                       sin ratón, así que la fila también se enfoca (tabindex) y Enter / Espacio hacen lo mismo. El botón
                       de la última columna es para quien ve el ratón o el dedo y no sabe que la fila se pulsa: queda
                       FUERA del orden de tabulador (tabindex -1) para no duplicar las paradas por fila. -->
                  <tr class="cpr-fila-click" tabindex="0" [class.is-sel]="marcado(p)" (click)="clicFila(p)"
                      (keydown)="teclaFila($event, p)" title="Clic, Enter o Espacio para imprimir la etiqueta de este producto">
                    <td data-label="Marcar" role="cell" (click)="$event.stopPropagation()">
                      <label class="cpr-check">
                        <input type="checkbox" [checked]="marcado(p)" (change)="alternar(p)"
                               [attr.aria-label]="'Marcar ' + p.sku" />
                      </label>
                    </td>
                    <td class="cpr-num dt-id" data-label="Código" role="cell">{{ p.sku }}</td>
                    <td data-label="Producto" role="cell">
                      {{ p.name || '—' }}
                      @if (p.es_baja) {
                        <span class="cpr-badge" title="El ERP le quitó el precio a una presentación: esa etiqueta saldría SIN PRECIO.">sin precio</span>
                      }
                    </td>
                    <td class="cpr-prov" data-label="Proveedor" role="cell" [title]="proveedorTxt(p)">{{ proveedorTxt(p) }}</td>
                    <td class="cpr-money dt-num" data-label="UXC" role="cell">{{ uxcTxt(p) }}</td>
                    <td class="cpr-money dt-num cpr-porlinea" data-label="Costo anterior" role="cell">
                      @for (r of p.filas; track $index) {
                        <div class="cpr-cl" [class.cpr-cl-nd]="costoAnteriorTxt(p, r) === '—'"
                             [title]="anteriorTitulo(p, r)">{{ costoAnteriorTxt(p, r) }}</div>
                      }
                    </td>
                    <td class="cpr-money dt-num cpr-porlinea" data-label="Costo actual" role="cell">
                      @for (r of p.filas; track $index) {
                        <div class="cpr-cl" [class.cpr-cl-nd]="costoActualTxt(p, r) === 'sin dato'"
                             [title]="costoActualTxt(p, r) === 'sin dato' ? motivoSinCosto(p, r) : ''">{{ costoActualTxt(p, r) }}</div>
                      }
                    </td>
                    <td class="cpr-porlinea cpr-porprecio" data-label="Precio punto de venta" role="cell">
                      @for (r of p.filas; track $index) {
                        <div class="cpr-linea">
                          <span class="cpr-und">{{ r.unidad || '—' }}</span>
                          <span class="cpr-antes">{{ desdeTxt(r.volumen?.desde_anterior) }}{{ r.precio_anterior != null ? ('$' + (r.precio_anterior | number:'1.2-2')) : '—' }}</span>
                          <span class="cpr-flecha" aria-hidden="true">→</span>
                          <span class="cpr-ahora">{{ desdeTxt(r.volumen?.desde_nuevo) }}{{ r.precio_nuevo != null ? ('$' + (r.precio_nuevo | number:'1.2-2')) : '—' }}</span>
                          <!-- Q.2: el peso solo no dice si importa. +$0.50 sobre $3 es 17%; sobre $500,
                               0.1%. El porcentaje es lo que decide si vale caminar al anaquel. -->
                          @if (pct(r) !== null) {
                            <span class="cpr-linea-pct" [class.cpr-sube]="(r.delta || 0) > 0" [class.cpr-baja]="(r.delta || 0) < 0">{{ (r.delta || 0) > 0 ? '+' : '' }}{{ pct(r) | number:'1.1-1' }}%</span>
                          } @else if (r.volumen && r.precio_nuevo === null) {
                            <span class="cpr-linea-pct cpr-pct-nd">se quita</span>
                          } @else if (r.precio_anterior === 0 || (r.volumen && r.precio_anterior === null)) {
                            <!-- Sin precio antes: no hay proporción que calcular, y es justo lo que se dice. -->
                            <span class="cpr-linea-pct cpr-pct-nd">nuevo</span>
                          }
                        </div>
                      }
                    </td>
                    <td class="cpr-money dt-num" data-label="Mayoreo" role="cell" title="Precio de la presentación CAJA">{{ mayoreoTxt(p) }}@if (cajaDeTxt(p); as caja) {<span class="cpr-pct">{{ caja }}</span>}</td>
                    <td class="cpr-porlinea" data-label="Tipo" role="cell">
                      @for (r of p.filas; track $index) {
                        <div class="cpr-cl" style="text-align:left">
                          @if (tipoDe(p, r); as t) {
                            <span class="cpr-tipo" [class.cpr-tipo-n]="t === 'N'" [class.cpr-tipo-s]="t === 'S'"
                                  [title]="t === 'N' ? 'Sin costo anterior registrado' : 'El costo cambió'">{{ t }}</span>
                          } @else {
                            <span class="cpr-cl-nd">—</span>
                          }
                        </div>
                      }
                    </td>
                    <td class="cpr-accion dt-actions" role="cell">
                      <button type="button" class="cpr-btn-imprimir" tabindex="-1" (click)="imprimirUno($event, p)"
                              [attr.aria-label]="'Imprimir la etiqueta de ' + p.sku" title="Imprimir esta etiqueta">
                        <i class="pi pi-print" aria-hidden="true"></i> Imprimir
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <!-- [ETQ-CAMBIOS.8] Lo que se CONFIRMA antes de imprimir: qué precio lleva la etiqueta.
               Va en la barra, junto al botón, y no en un diálogo: es un clic menos y se ve la
               elección en el momento de pulsar Imprimir. -->
          @if (marcados().length) {
            <div class="cpr-lote" role="status">
              <b>{{ marcados().length }}</b> de {{ productos().length }} marcados
              <span class="spacer"></span>
              <span class="cpr-modo-lbl">Precio en la etiqueta</span>
              <app-segmented [options]="modos" [value]="modo()" (valueChange)="modo.set($any($event))" ariaLabel="Precio en la etiqueta" />
              <p-button label="Quitar selección" size="small" [text]="true" (onClick)="marcarTodos(false)" />
              <p-button [label]="'Imprimir ' + marcados().length + (marcados().length === 1 ? ' etiqueta' : ' etiquetas')" icon="pi pi-print"
                        size="small" (onClick)="imprimir(marcados())" />
            </div>
          } @else {
            <div class="cpr-lote">
              <span>Marca los que quieras, o manda todos a la cola.</span>
              <span class="spacer"></span>
              <span class="cpr-modo-lbl">Precio en la etiqueta</span>
              <app-segmented [options]="modos" [value]="modo()" (valueChange)="modo.set($any($event))" ariaLabel="Precio en la etiqueta" />
              <p-button [label]="'Imprimir todas (' + productos().length + ')'" icon="pi pi-print"
                        size="small" [outlined]="true" (onClick)="imprimir(productos())" />
            </div>
          }

          <!-- [ETQ-CAMBIOS.11] El costo anterior sale de una foto diaria que se empezó a guardar hace poco:
               antes de esa fecha NO existe, y una celda vacía sin explicación se lee como que no cambió. -->
          @if (hayFichas()) {
            <p class="cpr-head"><span style="font-size:var(--fs-xs); color:var(--fg-3)">
              @if (costoHistorialError()) {
                <b>No se pudo leer la historia de costos</b>: no es que no haya cambios, es que no se pudo preguntar. El costo anterior no se muestra.
              } @else if (costoHistorialDesde(); as desde) {
                El costo anterior se registra desde el <b>{{ desde }}</b>; de un cambio de costo anterior a esa fecha no hay dato.
              } @else {
                Todavía no hay historia de costos: el costo anterior aparecerá desde el día siguiente al primer registro nocturno.
              }
              <b>N</b> = sin costo anterior · <b>S</b> = el costo cambió. Los costos llevan impuesto; «Mayoreo» es el precio de la caja.
            </span></p>
          }

          @if (volvieron() > 0) {
            <p class="cpr-head"><span style="font-size:var(--fs-xs); color:var(--fg-3)">
              <b>{{ volvieron() }}</b> {{ volvieron() === 1 ? 'producto cambió' : 'productos cambiaron' }} de precio y
              {{ volvieron() === 1 ? 'volvió' : 'volvieron' }} al de antes durante el día, así que no se listan: la
              etiqueta del anaquel sigue bien.
            </span></p>
          }

          @if (ocultosCentavo() > 0) {
            <p class="cpr-head"><span style="font-size:var(--fs-xs); color:var(--fg-3)">
              Además hubo <b>{{ ocultosCentavo() }}</b> movimientos de un centavo, que no se listan:
              no cambian lo que el cliente paga.
            </span></p>
          }
        }
      }
    </div>
  `,
})
export class TiendaCambiosPrecioComponent {
  private readonly svc = inject(EtiquetasService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly tabs = ETIQUETAS_TABS;

  /**
   * `[ETQ-CAMBIOS.6]` La tienda del propio usuario — **validada con la MISMA forma que exige el
   * backend** (`\d{2}`). Antes acá bastaba con que no fuera vacía, y el backend sólo acepta dos
   * dígitos: una plaza con otra forma (`RUTA-21`) pasaba el `@if`, el backend la rechazaba y la
   * pantalla mostraba una tabla VACÍA — que se lee "no cambió nada" en vez de "tu plaza no sirve
   * acá". Medido el 2026-09-30: hoy **cero** usuarios tienen una plaza así, o sea que era una
   * trampa armada, no un incendio. Validar del mismo lado que el backend la desarma.
   */
  readonly sucursalPropia = /^[0-9]{2}$/.test(String(this.auth.user()?.warehouse_code ?? ''))
    ? String(this.auth.user()?.warehouse_code) : null;

  /** La que eligió quien NO tiene tienda propia. */
  readonly sucursalElegida = signal<string | null>(this.plazaDelEnlace());

  /** La plaza efectiva. Quien tiene la suya queda ANCLADO: el selector no es para espiar otra tienda. */
  readonly sucursal = computed(() => this.sucursalPropia ?? this.sucursalElegida());

  /**
   * `[ETQ-CAMBIOS.6]` Sólo se pide si el usuario no tiene tienda propia — que es el 39% de quienes
   * pueden abrir esta pantalla (13 de 33: Compras, Dirección, Supervisión, superadmin).
   */
  readonly plazas = rxResource({
    params: () => ({ necesita: this.sucursalPropia === null }),
    stream: ({ params }) => params.necesita ? this.svc.priceChangeBranches() : of([] as PriceChangeBranch[]),
  });

  /** Altos de fila del esqueleto. Dimensionado = cero salto de layout al llegar el dato. */
  readonly esqueleto = [0, 1, 2, 3, 4, 5, 6, 7];

  /** Hoy y ayer en hora de México — el día que se revisa al abrir la tienda es AYER, no el UTC. */
  readonly hoy = TiendaCambiosPrecioComponent.diaMx(0);
  readonly ayer = TiendaCambiosPrecioComponent.diaMx(-1);
  readonly fecha = signal(this.fechaDelEnlace());

  /**
   * `[ETQ-AVISOS.2]` Enlace directo desde la campana: `?plaza=01&fecha=2026-10-08`. Se valida con la
   * MISMA forma que el backend (dos dígitos; día `YYYY-MM-DD` que no sea futuro): un parámetro
   * inventado no puede dejar la pantalla en una tabla vacía que se lee «no cambió nada».
   * Sin parámetros (o inválidos) todo sigue como siempre: ayer.
   */
  private fechaDelEnlace(): string {
    const f = this.route.snapshot.queryParamMap.get('fecha');
    return f && /^\d{4}-\d{2}-\d{2}$/.test(f) && f <= this.hoy ? f : this.ayer;
  }

  /** La plaza del enlace sólo vale para quien NO tiene tienda propia: quien la tiene queda anclado a la suya. */
  private plazaDelEnlace(): string | null {
    const p = this.route.snapshot.queryParamMap.get('plaza');
    return p && /^[0-9]{2}$/.test(p) ? p : null;
  }

  private static diaMx(offset: number): string {
    const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  readonly datos = rxResource({
    params: () => ({ suc: this.sucursal(), f: this.fecha() }),
    stream: ({ params }) => this.svc.priceChanges(params.suc, params.f),
  });

  readonly items = computed<PriceChange[]>(() => this.datos.value()?.items ?? []);
  readonly truncado = computed(() => this.datos.value()?.truncado === true);
  readonly fuenteAl = computed(() => this.datos.value()?.fuente_al ?? null);
  readonly ocultosCentavo = computed(() => this.datos.value()?.ocultos_centavo ?? 0);
  /** `[ETQ-CAMBIOS.7]` El recorte se cuenta en PRODUCTOS (= etiquetas), no en renglones. */
  readonly productosDelDia = computed(() => this.datos.value()?.productos_del_dia ?? 0);
  readonly topeProductos = computed(() => this.datos.value()?.tope_productos ?? 0);

  /** El día pedido está más allá de lo que la bitácora alcanzó: la lista vacía NO significa "sin cambios". */
  private readonly sinBitacora = computed(() => { const al = this.fuenteAl(); return !this.datos.isLoading() && (!al || this.fecha() > al); });
  readonly sinDato = computed(() => this.sinBitacora() && !this.items().length);
  /** `[CPK.1.7.6]` Hay precios por volumen, que no salen de la bitácora, y ella todavía no llega a ese día: la lista está a medias. */
  readonly soloVolumen = computed(() => this.sinBitacora() && this.items().length > 0);

  /**
   * `[ETQ-CAMBIOS.5]` §Q.1 — el veredicto del día, antes del grid.
   *
   * Los tres números particionan la lista (suben + bajan + sin precio = total), así que el operador
   * puede cuadrar de un vistazo en vez de confiar. "Sin precio" va aparte porque NO es una rebaja:
   * es que el ERP le quitó el precio y esa etiqueta saldría en blanco.
   */
  readonly resumen = computed<MetricStripItem[]>(() => {
    const xs = this.productos();
    const bajas = xs.filter((p) => p.direccion === 'sin_precio').length;
    const suben = xs.filter((p) => p.direccion === 'sube').length;
    const bajan = xs.filter((p) => p.direccion === 'baja').length;
    return [
      { label: 'Para reimprimir', value: xs.length, format: 'number', sub: xs.length === 1 ? 'etiqueta' : 'etiquetas' },
      { label: 'Subieron', value: suben, format: 'number', tone: suben ? 'bad' : 'default' },
      { label: 'Bajaron', value: bajan, format: 'number', tone: bajan ? 'ok' : 'default' },
      {
        label: 'Sin precio', value: bajas, format: 'number', tone: bajas ? 'warn' : 'default',
        sub: bajas ? 'el ERP se lo quitó' : undefined,
      },
    ];
  });

  /**
   * `[ETQ-CAMBIOS.8]` La lista, AGRUPADA por código: una fila por producto. La bitácora escribe una
   * por presentación (pieza / paquete / caja) y el mismo código llegaba tres veces.
   *
   * La selección es por código y ya no hay que cuidar que marcar una casilla marque las otras dos:
   * la fila es el producto, y la etiqueta también.
   */
  private readonly agrupados = computed<ProductoCambio[]>(() => agruparPorCodigo(this.items()));

  /**
   * Los productos que de verdad cambiaron. Uno que se movió y terminó el día en el mismo precio
   * con el que empezó no necesita etiqueta nueva, así que no se lista — pero se DICE cuántos son
   * (`volvieron`): una lista más corta de lo que la bitácora registró, sin explicación, se lee
   * como que falta algo.
   */
  readonly productos = computed<ProductoCambio[]>(() => this.agrupados().filter((p) => p.direccion !== 'sin_cambio'));
  readonly volvieron = computed(() => this.agrupados().length - this.productos().length);

  /** Lo que la persona confirma: qué precio lleva la etiqueta. Por defecto, todos. */
  readonly modos = MODOS_PRECIO;
  readonly modo = signal<ModoPrecio>('todos');

  readonly clave = (p: ProductoCambio): string => p.sku;

  private readonly sel = signal<ReadonlySet<string>>(new Set<string>());
  readonly marcado = (p: ProductoCambio): boolean => this.sel().has(this.clave(p));
  readonly marcados = computed<ProductoCambio[]>(() => {
    const s = this.sel();
    return this.productos().filter((p) => s.has(this.clave(p)));
  });
  readonly todosMarcados = computed(() => {
    const n = this.productos().length;
    return n > 0 && this.marcados().length === n;
  });

  /** Cambiar de día LIMPIA la selección: lo marcado el lunes no es lo que se imprime del martes. */
  verDia(dia: string): void {
    this.sel.set(new Set<string>());
    this.fecha.set(dia);
  }

  /**
   * `[ETQ-CAMBIOS.6]` Cambiar de plaza LIMPIA la selección, por la misma razón que cambiar de día:
   * lo marcado para 8 Esquinas no es lo que se imprime en Canindo. Y ahí el error no se ve — la
   * etiqueta sale con el precio de la otra tienda.
   */
  elegirPlaza(suc: string | null): void {
    this.sel.set(new Set<string>());
    this.sucursalElegida.set(suc);
  }

  /** El nombre de la plaza que se está viendo, para que el encabezado no diga sólo "07". */
  readonly nombrePlaza = computed(() => {
    const s = this.sucursal();
    if (!s) return '';
    const p = (this.plazas.value() ?? []).find((x) => x.sucursal === s);
    return p?.nombre || `Plaza ${s}`;
  });

  alternar(p: ProductoCambio): void {
    const k = this.clave(p);
    this.sel.update((prev) => {
      const next = new Set(prev);
      if (!next.delete(k)) next.add(k);
      return next;
    });
  }

  marcarTodos(on: boolean): void {
    this.sel.set(on ? new Set(this.productos().map((p) => this.clave(p))) : new Set<string>());
  }

  // ── [ETQ-CAMBIOS.11] Lo que trae el PDF de Compras ────────────────────────────────────────────────
  /** Una ficha por código. Sin ficha (API vieja, o un error al leerla) las columnas dicen «—» / «sin dato». */
  private readonly fichas = computed(() => new Map((this.datos.value()?.fichas ?? []).map((f) => [f.sku, f])));
  /** Desde cuándo existe la foto diaria del costo. `null` = todavía no hay «costo anterior» para nadie. */
  readonly costoHistorialDesde = computed(() => this.datos.value()?.costo_historial_desde ?? null);
  readonly costoHistorialError = computed(() => this.datos.value()?.costo_historial_error === true);
  readonly hayFichas = computed(() => (this.datos.value()?.fichas ?? []).length > 0);

  private ficha(p: ProductoCambio): FichaCompras | null { return this.fichas().get(p.sku) ?? null; }
  /** El costo de la presentación de ESA línea, casado por rótulo; nunca por posición. */
  private costoDe(p: ProductoCambio, r: PriceChange): CostoPresentacion | null {
    return costoDeLinea(this.ficha(p), r.unidad);
  }
  private static dinero(v: number): string { return `$${v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }

  proveedorTxt(p: ProductoCambio): string { return this.ficha(p)?.proveedor || '—'; }
  uxcTxt(p: ProductoCambio): string { const u = this.ficha(p)?.uxc; return u != null ? String(u) : '—'; }
  mayoreoTxt(p: ProductoCambio): string {
    const m = this.ficha(p)?.mayoreo_caja;
    return m != null ? TiendaCambiosPrecioComponent.dinero(m) : '—';
  }
  /** Costo actual CON impuesto. «sin dato» si no hay costo para esa presentación o no se conoce el impuesto. */
  costoActualTxt(p: ProductoCambio, r: PriceChange): string {
    const c = this.costoDe(p, r);
    const v = c ? costoConImpuesto(c.costo_actual, this.ficha(p)?.impuesto_pct ?? null) : null;
    return v != null ? TiendaCambiosPrecioComponent.dinero(v) : 'sin dato';
  }
  /** Costo anterior CON impuesto. «—» = no hay historia (producto nuevo o foto sin cambios), no un cero. */
  costoAnteriorTxt(p: ProductoCambio, r: PriceChange): string {
    const c = this.costoDe(p, r);
    const v = c ? costoConImpuesto(c.costo_anterior, this.ficha(p)?.impuesto_pct ?? null) : null;
    return v != null ? TiendaCambiosPrecioComponent.dinero(v) : '—';
  }
  /** Por qué una celda de costo dice «sin dato»: la causa cambia lo que Compras puede hacer. */
  motivoSinCosto(p: ProductoCambio, r: PriceChange): string {
    const f = this.ficha(p);
    if (!f) return 'No se pudo leer la ficha de Compras de este producto.';
    if (!this.costoDe(p, r)) return 'Kepler no trae un costo para la presentación «' + (r.unidad ?? '') + '» en esta tienda.';
    return 'No se conoce el impuesto de este producto (no tiene ventas recientes), así que no se calcula el costo con impuesto.';
  }
  /** La unidad del mayoreo, dicha junto a la cifra: «caja de 12». Sin UXC conocido no se inventa. */
  cajaDeTxt(p: ProductoCambio): string | null {
    const u = this.ficha(p)?.uxc;
    return u != null && this.ficha(p)?.mayoreo_caja != null ? `caja de ${u}` : null;
  }
  /** Explica la celda de costo anterior: desde cuándo se registró, o por qué no hay. `anterior_desde` viaja para esto. */
  anteriorTitulo(p: ProductoCambio, r: PriceChange): string {
    const c = this.costoDe(p, r);
    if (c?.costo_anterior != null && c.anterior_desde) return `Costo anterior registrado desde el ${c.anterior_desde}`;
    return 'No hay costo anterior registrado: el producto es nuevo o la foto diaria del costo todavía no tiene historia.';
  }
  tipoDe(p: ProductoCambio, r: PriceChange): TipoCambio | null { return tipoCambio(this.costoDe(p, r)); }

  /** `[CPK.1.7.6]` «3+ » delante de un precio por volumen, como lo dice la etiqueta; nada en el precio de lista. */
  desdeTxt(desde: number | null | undefined): string { return desde != null ? `${desde}+ ` : ''; }

  /** Cuánto cambió en PROPORCIÓN. Sin precio anterior no hay porcentaje — se declara con null. */
  pct(r: PriceChange): number | null {
    const antes = r.precio_anterior;
    if (antes == null || antes <= 0 || r.delta == null) return null;
    return (r.delta / antes) * 100;
  }

  /**
   * Manda los códigos a la etiquetera por estado del router, junto con el precio que la persona
   * confirmó. Allá `addBulk()` los resuelve con el mismo camino de siempre — incluido el tope de
   * cola, que deja el sobrante en el textarea — y aplica el modo a cada producto.
   */
  imprimir(productos: ProductoCambio[]): void {
    const codes = Array.from(new Set(productos.map((p) => p.sku).filter(Boolean)));
    if (!codes.length) return;
    this.router.navigate(['/tienda/etiquetas'], { state: { codes, modo: this.modo() } });
  }

  /**
   * `[ETQ-CAMBIOS.9]` Clic en la fila: va a la etiquetera con ESE producto ya en la cola y con el
   * precio que está elegido en «Precio en la etiqueta». No abre la ventana de impresión sola:
   * allá la persona todavía ve el aviso de frescura, el precio grande y la hoja antes de gastar
   * papel, que es justo lo que esa pantalla existe para que revise.
   *
   * ⚠️ Si hay texto seleccionado NO se navega: copiar un código o un nombre con el ratón también
   * termina en un clic sobre la fila, y perder lo seleccionado sería un castigo por copiar.
   */
  clicFila(p: ProductoCambio): void {
    if (typeof window !== 'undefined' && String(window.getSelection?.() ?? '').length > 0) return;
    this.imprimir([p]);
  }

  /**
   * `[ETQ-CAMBIOS.9]` Enter o Espacio sobre la FILA enfocada. ⚠️ Sólo cuando el foco está en la fila
   * misma: Enter sobre la casilla de marcar (que está dentro de la fila) sube hasta acá y, sin esta
   * guarda, imprimiría en vez de marcar.
   */
  teclaFila(e: KeyboardEvent, p: ProductoCambio): void {
    if (e.target !== e.currentTarget) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); // el Espacio no debe además hacer scroll
    this.clicFila(p);
  }

  /** El botón de la fila. Frena la propagación: sin eso el clic sube a la fila y navegaría DOS veces. */
  imprimirUno(e: Event, p: ProductoCambio): void {
    e.stopPropagation();
    this.imprimir([p]);
  }
}
