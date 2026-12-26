import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, ViewChild, ViewEncapsulation, afterNextRender, computed, effect, inject, runInInjectionContext, signal, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MultiSelectModule } from 'primeng/multiselect';
import { AutoCompleteModule, AutoCompleteCompleteEvent, AutoCompleteSelectEvent } from 'primeng/autocomplete';
import { InputNumberModule } from 'primeng/inputnumber';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { unidadLegible } from '@megadulces/contracts';
import { LabelComponent, LabelModel, LabelSections, HeroKey, FUENTES_SPECS, FUENTES_USABLES, familiasFaltantes } from '../components/label.component';
import { EtiquetasService, Freshness, FreshnessStatus, SearchHit } from '../etiquetas.service';
// `[ETQ-PLAZA.1]` El catálogo de plazas y su frescura de ODS. Se reusa el del verificador en vez
// de escribir un segundo camino: si las dos pantallas de mostrador listaran sucursales distinto,
// la que se equivoque imprime en papel.
import { VerificadorService, type SucursalVerificador } from '../verificador.service';
// `[TDA.1]` El aviso en vivo de que un precio cambió en Kepler.
import { StoreSocketService, type LabelPricesChanged } from '../store-socket.service';
import { AuthService } from '../../../core/services/auth.service';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { ETIQUETAS_TABS } from '../etiquetas-tabs';
import { ModoPrecio, esModoPrecio, unidadDeModo } from '../etiquetas-modo';
import { AvisoFuera, avisoFuera } from '../etiqueta-aviso';
import { cuantasTrae } from '../etiqueta-cuenta';

/** `freshness` = la edad del precio en el momento en que ESTE ítem se resolvió. Viaja con él. */
interface QueueItem { model: LabelModel; copies: number; hero: HeroKey; freshness: Freshness | null; }
interface SheetLabel { model: LabelModel; hero: HeroKey; }
type Msg = { text: string; kind: 'info' | 'ok' | 'error' | 'warn' };

/**
 * Orden de gravedad del veredicto de frescura. `unknown` pesa más que `fresh` a propósito: "no
 * pude medir" no es "está al día" (ADR-056), y menos que `stale`, que sí tiene una edad que mostrar.
 */
const RANGO_FRESCURA: Record<FreshnessStatus, number> = { stale: 2, unknown: 1, fresh: 0 };

/**
 * La PEOR frescura de un conjunto; entre iguales, la de dato más viejo (`data_as_of` nulo cuenta
 * como el más viejo). Es lo que pinta el banner: antes se pisaba con cada `resolve`, así que un
 * lote agregado con rezago seguía en la cola después de que un escaneo fresco apagaba el aviso.
 */
function worstFreshness(list: (Freshness | null | undefined)[]): Freshness | null {
  let peor: Freshness | null = null;
  for (const f of list) {
    if (!f) continue;
    if (!peor) { peor = f; continue; }
    const d = RANGO_FRESCURA[f.status] - RANGO_FRESCURA[peor.status];
    if (d > 0 || (d === 0 && (f.data_as_of ?? '') < (peor.data_as_of ?? ''))) peor = f;
  }
  return peor;
}

/**
 * Etiquetera (proyecto Tienda). Arma una cola de etiquetas (buscar en catálogo o pegar lista
 * de códigos) e imprime en hoja Carta horizontal; etiqueta de **82×35 mm**, 15 por hoja.
 *
 * ⚠️ Este encabezado y el texto de la pantalla decían "tamaño físico 100×40 mm" mientras el CSS
 * de `label.component` imprimía **115×40** — 15 mm más ancho que el material que declaraba. Al
 * reducir a 82×35 se corrigieron las dos cosas a la vez, y el número de la hoja pasó de 8 a 15.
 *
 * Vista de hoja: se dibuja a tamaño real y se escala al espacio disponible (fitSheet). Al bajar
 * la etiqueta a 82×35 mm, la caja fija de 500 px que había dejaba el precio en ~10 px de alto y
 * el operador ya no podía leer en pantalla lo que estaba por imprimir. Hoy la hoja es la columna
 * ancha del workspace y la carga masiva se pliega: ese alto es el que la hoja necesitaba.
 *
 * Impresión: se renderiza la hoja fuera de pantalla (para que auto-ajuste el nombre y dibuje
 * los barcodes), luego se clona a un IFRAME aislado con su propio `@page` (Carta horizontal,
 * margen 8 mm) y color forzado. Chrome no respeta `@page` de estilos inyectados por Angular en
 * runtime; el iframe sí.
 *
 * UI sobre el design system "Mercado" (surface Operations): PrimeNG + tokens, quiet-luxury.
 * `ViewEncapsulation.None` es intencional — el clon de estilos al iframe necesita los estilos
 * globales del `<app-label>`; las clases van con prefijo `.etqp-*` para evitar colisiones.
 */
@Component({
  selector: 'app-tienda-etiquetas',
  standalone: true,
  imports: [CommonModule, FormsModule, MultiSelectModule, AutoCompleteModule, InputNumberModule, ButtonModule, TableModule, SelectModule, TextareaModule, LabelComponent, PageTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styles: [`
    app-tienda-etiquetas { display: block; }

    .etqp-screen{ padding: var(--sp-5) var(--sp-6); display:flex; flex-direction:column; gap: var(--sp-5);
      color: var(--text-main); }

    /* ── Page head ─────────────────────────────────────────── */
    .etqp-head{ display:flex; align-items:center; gap: var(--sp-4); flex-wrap:wrap; }
    .etqp-title{ margin:0; margin-right:auto; }
    .etqp-title h1{ margin:0; font-size:var(--fs-lg); font-weight:700; letter-spacing:-0.01em; line-height:1.2; }
    .etqp-title p{ margin:.1rem 0 0; font-size: var(--fs-xs,.72rem); color: var(--text-faint); }
    /* Marca de diagnóstico: discreta cuando todo está bien, imposible de ignorar cuando no. */
    .etqp-diag.ok{ color: var(--ok-fg); }
    .etqp-diag.bad{ color: var(--bad-soft-fg); background: var(--bad-soft-bg); font-weight:700;
      padding:1px .4rem; border-radius: var(--r-sm); }
    .etqp-head .p-multiselect{ min-width: 15rem; }
    /* [ETQ-PLAZA.1] De qué tienda es el precio. Con plaza fija es un rótulo (no hay qué
       decidir); sin elegir, el selector se marca — un control neutro al lado de un botón de
       imprimir se lee como "opcional", y acá no lo es. */
    .etqp-plaza.fija{ display:inline-flex; align-items:center; gap:.35rem; font-size: var(--fs-sm,.85rem);
      font-weight:600; color: var(--text-muted); padding:.25rem .5rem; border-radius: var(--r-sm);
      background: var(--surface-sunken, transparent); }
    .etqp-plaza-pide{ outline:2px solid var(--warn-soft-fg); outline-offset:1px; border-radius: var(--r-sm); }

    /* ── Mensaje / banner ──────────────────────────────────── */
    .etqp-msg{ display:flex; align-items:center; gap:.6rem; padding:.6rem .75rem; border-radius: var(--r-sm);
      font-size: var(--fs-sm,.85rem); border:1px solid var(--info-soft-bg); background: var(--info-soft-bg); color: var(--info-soft-fg); }
    .etqp-msg.is-ok{ border-color: var(--ok-soft-bg); background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    /* [ETQ-PROMO.2] La marca de una promoción en la lista del buscador: token semántico, sin color de marca. */
    .etqp-promo{ margin-left:.5rem; margin-right:auto; padding:.05rem .4rem; border-radius:var(--r-sm); font-size:var(--fs-micro); font-weight:var(--fw-bold);
      background:var(--warn-soft-bg); color:var(--warn-soft-fg); white-space:nowrap; }
    .etqp-msg.is-warn{ border-color: var(--warn-soft-bg); background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .etqp-msg.is-error{ border-color: var(--bad-soft-bg); background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .etqp-msg > span{ flex:1; }

    /* OBS.6.2 — rezago del precio. Usa los tokens 'warn' igual que el resto de la pantalla: es un
       "cuidado con este dato", no un error. Sin botón de cerrar a propósito — no es un mensaje de
       una accion, es una condicion del dato que sigue siendo verdad hasta que el feed se ponga al dia. */
    .etqp-stale{ display:flex; align-items:flex-start; gap:.6rem; padding:.6rem .75rem;
      border-radius: var(--r-sm); font-size: var(--fs-sm,.85rem);
      border:1px solid var(--warn-soft-bg); background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .etqp-stale > div{ display:flex; flex-direction:column; gap:.15rem; }
    .etqp-stale strong{ font-weight:600; }
    .etqp-stale span{ opacity:.85; font-size: var(--fs-xs,.72rem); }

    /* [TDA.1] El precio de algo en la cola cambio en Kepler, en vivo.
       Deliberadamente INFO y no warn: no es que el precio este mal, es que hay uno mas nuevo y
       aca esta el boton. El aviso de rezago (warn, arriba) dice otra cosa -- "no se sabe si esto
       es vigente" -- y mezclar los dos colores borraria la diferencia. */
    .etqp-changed{ display:flex; align-items:center; gap:.6rem; padding:.6rem .75rem;
      border-radius: var(--r-sm); font-size: var(--fs-sm,.85rem);
      border:1px solid var(--info-soft-bg, var(--action-ring)); background: var(--info-soft-bg, var(--action-ring));
      color: var(--info-soft-fg, var(--text-main)); }
    .etqp-changed > i{ font-size:1.05rem; }
    .etqp-changed > div{ display:flex; flex-direction:column; gap:.15rem; flex:1; min-width:0; }
    .etqp-changed strong{ font-weight:600; }
    .etqp-changed span{ opacity:.85; font-size: var(--fs-xs,.72rem); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    /* La fila que cambio, marcada en la tabla: el banner dice cuantas, esto dice cuales. */
    .etqp-row-changed{ box-shadow: inset 3px 0 0 var(--action); }

    /* ── Escaneo rápido (pistola): auto-agrega al Enter ──────
       §14 Mostrador/POS: campo de captura keyboard-first, sin borde propio (el borde/foco
       lo lleva la barra vía :focus-within). Input nativo intencional (no p-inputText) para
       no romper el look borderless de la scanbar; lleva aria-label y foco permanente. */
    .etqp-scanbar{ display:flex; align-items:center; gap:.6rem; padding:.5rem .75rem; border:1px solid var(--border-color);
      border-radius: var(--r-md); background: var(--card-bg); transition: border-color .12s ease, box-shadow .12s ease; }
    .etqp-scanbar:focus-within{ border-color: var(--action); box-shadow: 0 0 0 3px var(--action-ring); }
    .etqp-scanbar > i{ color: var(--action); font-size:1.1rem; }
    .etqp-scan-input{ flex:1; min-width:0; border:0; background:transparent; color: var(--text-main);
      font-family: var(--font-mono); font-size: var(--fs-md,.9375rem); padding:.35rem .1rem; }
    .etqp-scan-input:focus{ outline:none; }
      .etqp-scan-input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .etqp-scan-hint{ font-size: var(--fs-xs,.72rem); color: var(--text-faint); white-space:nowrap; }
    @media (max-width: 40rem){ .etqp-scan-hint{ display:none; } }

    /* ── Entrada ────────────────────────────────────────────
       Tres formas de agregar, con el peso que cada una tiene en el mostrador. La pistola manda
       (scanbar, arriba) y el buscador la acompaña EN LA MISMA LÍNEA; la carga masiva se pliega.
       No se retira —sirve para el cambio de precios de temporada— pero tenerla siempre abierta
       costaba una tarjeta entera de alto, y ese alto es justo el que le faltaba a la hoja. */
    .etqp-add{ display:flex; align-items:center; gap: var(--sp-3); flex-wrap:wrap; }
    .etqp-add .etqp-ac{ flex:1 1 20rem; max-width:32rem; }
    .etqp-add .etqp-addlbl{ font-size: var(--fs-xs,.72rem); font-weight:500; text-transform:uppercase;
      letter-spacing:.06em; color: var(--text-faint); white-space:nowrap; }
    .etqp-card{ border:1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); padding: var(--sp-4); }
    .etqp-card > label{ display:block; font-size: var(--fs-xs,.72rem); font-weight:500; text-transform:uppercase; letter-spacing:.06em;
      color: var(--text-faint); margin-bottom:.5rem; }
    .etqp-ac{ display:block; width:100%; }
    .etqp-hit{ display:flex; align-items:center; justify-content:space-between; gap:1rem; padding:.1rem 0; }
    .etqp-hit .nm{ font-size: var(--fs-sm,.85rem); color: var(--text-main); }
    .etqp-hit .sku{ font-family: var(--font-mono); font-size: var(--fs-xs,.72rem); color: var(--text-faint); }
    .etqp-empty-hit{ padding:.5rem .25rem; color: var(--text-muted); font-size: var(--fs-sm,.85rem); }

    .etqp-ta{ width:100%; min-height:84px; resize:vertical; padding:.55rem .7rem; border:1px solid var(--border-color);
      border-radius: var(--r-sm); background: var(--card-bg); color: var(--text-main);
      font-family: var(--font-mono); font-size: var(--fs-sm,.85rem); transition: border-color .12s ease, box-shadow .12s ease; }
    .etqp-ta:focus{ outline:none; border-color: var(--action); box-shadow: 0 0 0 3px var(--action-ring); }
      .etqp-ta:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .etqp-bulk-actions{ margin-top:.6rem; display:flex; gap:.6rem; align-items:center; flex-wrap:wrap; }
    .etqp-warn{ color: var(--warn-soft-fg); font-size: var(--fs-xs,.72rem); }

    /* ── Workspace: cola (tabla) + hoja ─────────────────────
       La hoja manda: es lo que hay que PODER LEER antes de gastar papel. Antes su columna era un
       ancho fijo de 500 px y la tabla se quedaba con todo lo demás; con la etiqueta a 82x35 mm
       (era 115x40) eso dejaba el precio en unos 10 px de alto — ilegible en pantalla. Ahora la
       tabla se queda con lo justo para operar y la hoja con el resto. */
    .etqp-work{ display:grid; grid-template-columns: minmax(420px, 1fr) minmax(0, 1.5fr); gap: var(--sp-5); align-items:start; }
    @media (max-width: 68.75rem){ .etqp-work{ grid-template-columns: 1fr; } }

    .etqp-tablewrap{ min-width:0; }
    .etqp-tcap{ display:flex; align-items:center; gap:.6rem; }
    .etqp-tcap .lbl{ font-size: var(--fs-sm,.85rem); font-weight:600; color: var(--text-main); }
    .etqp-tcap .count{ font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: var(--fs-xs,.72rem);
      color: var(--text-faint); margin-right:auto; }
    .etqp-qname{ display:flex; flex-direction:column; gap:.1rem; min-width:0; }
    .etqp-qname .nm{ font-size: var(--fs-sm,.85rem); color: var(--text-main); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .etqp-qname .sku{ font-family: var(--font-mono); font-size: var(--fs-xs,.72rem); color: var(--text-faint); }
    .etqp-num{ font-variant-numeric: tabular-nums; }
    /* Selector de precio grande por ticket (hero dinámico) — p-select. */
    .etqp-hero-sel{ width:100%; max-width: 12rem; }
    /* [ETQ-PRES.4] Aviso de presentaciones que no entran en el papel. Tono de advertencia, no de
       error: la etiqueta esta bien, lo que hay es mas dato del que cabe en 82x35 mm.
       [ETQ-AVISO.1] «--warn-soft-fg», no «--warn-fg»: el ámbar claro como texto chico da 2.15:1 sobre
       blanco (deuda de AUD.4 en DESIGN.md); el oscuro pasa AA en los dos temas. El respaldo #92400e
       ya decía la intención, pero el token lo pisaba. */
    .etqp-ocultos{ display:inline-flex; align-items:center; gap:.25rem; margin-top:.25rem;
      font-size:.72rem; line-height:1.1; color: var(--warn-soft-fg, #92400e); cursor:help; }
    .etqp-ocultos .pi{ font-size:.7rem; }
    /* [ETQ-AVISO.1] Sólo cayó mayoreo: la etiqueta sale completa. Texto atenuado, sin tono de alerta. */
    .etqp-ocultos--info{ color: var(--text-muted); }
    td.etqp-cnum, th.etqp-cnum{ text-align:right; white-space:nowrap; }
    td.etqp-cact, th.etqp-cact{ text-align:right; width:2.5rem; }

    /* Simulación de hoja Carta con líneas de recorte por etiqueta.
       §12b: los #fff/#888 aquí son LITERALES legítimos — representan la hoja de papel
       física (blanca en ambos temas) y la línea de recorte impresa; no deben tokenizarse. */
    .etqp-sheetpanel{ position:sticky; top: var(--sp-4); display:flex; flex-direction:column; gap:.5rem; }
    .etqp-sheethead{ display:flex; align-items:center; gap:.5rem; min-height:1.75rem;
      font-size: var(--fs-xs,.72rem); font-weight:600; text-transform:uppercase; letter-spacing:.06em;
      color: var(--text-faint); font-variant-numeric: tabular-nums; }
    .etqp-sheethead > span:first-child{ flex:1; }
    /* Pasar de hoja en la vista previa: antes sólo se veía la 1 y con una cola grande no había
       cómo revisar la última antes de imprimir. */
    .etqp-pager{ display:flex; align-items:center; gap:.1rem; }
    .etqp-cuthint{ font-size: var(--fs-xs,.72rem); color: var(--text-faint); }
    /* Regla de medición: ancho de la columna SIN depender del tamaño de la hoja. Medir la caja
       misma sería un lazo (la caja mide lo que el zoom decide, y el zoom sale de lo que mide). */
    .etqp-ruler{ width:100%; height:0; }
    /* La hoja se dibuja a tamaño real (279x216 mm) y se ESCALA. la variable --etqp-k la calcula fitSheet()
       contra el ancho disponible y el alto de la ventana: la hoja entera visible, y lo más grande
       que quepa. El 0.474 fijo de antes estaba atado a una caja de 500 px — en una pantalla
       grande tiraba a la basura la mitad del espacio. El valor del CSS es sólo el arranque. */
    .etqp-sheetbox{ width: calc(279mm * var(--etqp-k, .474)); height: calc(216mm * var(--etqp-k, .474));
      max-width:100%; overflow:hidden; border:1px solid var(--border-color);
      border-radius: var(--r-sm); background:#fff; /* papel */ }
    .etqp-sheet{ width:279mm; height:216mm; padding:8mm; box-sizing:border-box; background:#fff; /* papel */
      transform: scale(var(--etqp-k, .474)); transform-origin:top left; text-align:center; font-size:0; }
    .etqp-sheet app-label{ display:inline-block; vertical-align:top; margin:2mm; }
    .etqp-sheet app-label .etq-label{ border-radius:0 !important; outline:.3mm dashed #888; /* recorte impreso */ }

    /* ── Empty state (Operations) ──────────────────────────── */
    .etqp-empty{ display:flex; flex-direction:column; align-items:center; text-align:center; gap:.4rem;
      padding: var(--sp-8) var(--sp-6); border:1px dashed var(--border-color); border-radius: var(--r-md); color: var(--text-muted); }
    .etqp-empty i{ font-size:1.75rem; color: var(--text-faint); margin-bottom:.25rem; }
    .etqp-empty h2{ margin:0; font-size: var(--fs-md,.9375rem); font-weight:600; color: var(--text-main); }
    .etqp-empty p{ margin:0; font-size: var(--fs-sm,.85rem); max-width:42ch; }

    /* Hoja fuente: fuera de pantalla PERO con layout (para auto-fit del nombre + barcodes).
       No se imprime desde aquí; se clona a un iframe aislado. */
    .etqp-print{ position:fixed; left:-100000px; top:0; width:82mm; }

    /* HOTFIX tablets — varios navegadores (Safari/iPadOS, WebViews de Android) ignoran
       iframe.contentWindow.print() y mandan a imprimir el DOCUMENTO PRINCIPAL: salía toda
       la pantalla de la app en vez de las etiquetas. Esta copia cuelga del elemento body,
       nunca se ve en pantalla, y en @media print es lo ÚNICO que queda en pie. En el camino
       bueno (el iframe sí imprime) estas reglas ni se evalúan: el documento impreso es el otro.
       El tamaño de hoja NO se fija acá: estos estilos son globales (encapsulation None) y le
       cambiarían el papel al resto de la app. Va en un elemento de estilos temporal que se
       inyecta al imprimir y se quita al terminar (ver printIsolated).

       DOS COSAS QUE ESTE COMENTARIO NO PUEDE TENER, las dos vividas acá:

       1. Acentos graves. Cierran el template literal de styles y parten el archivo. Ya estaba
          documentado y hay un candado en etiqueta-hoja.spec.ts.
       2. Signos de menor y mayor. Decía "elemento body" y "elemento de estilos" con los signos
          literales. Angular, al inlinear el CSS, escapa el signo de menor a la forma CSS
          barra-3-c; ese texto termina dentro de una cadena de JavaScript, donde barra-3 es un
          escape octal heredado, PROHIBIDO en modulos ESM. Resultado: la suite de esta pantalla
          no cargaba, con un RollupError que hablaba de escapes octales y no de CSS.

       Con jest no pasaba porque ts-jest nunca hace pasar el CSS por un parser de JavaScript.
       Es la misma familia: un caracter dentro de un comentario que rompe lo que lo envuelve. */
    .etqp-print-fallback{ display:none; }
    @media print{
      body.etqp-printing > *:not(.etqp-print-fallback){ display:none !important; }
      body.etqp-printing .etqp-print-fallback{ display:block !important; text-align:center; font-size:0; }
      body.etqp-printing .etqp-print-fallback app-label{ display:inline-block; vertical-align:top;
        break-inside:avoid; page-break-inside:avoid; margin:2mm; }
      body.etqp-printing .etqp-print-fallback .etq-label{ border-radius:0 !important; outline:.3mm dashed #888; }
      body.etqp-printing *{ -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
    }

    @media (prefers-reduced-motion: reduce){
      .etqp-ta, .etqp-scanbar{ transition:none; }
    }
  `],
  template: `
    <div class="etqp-screen">
      <!-- [ETQ-CAMBIOS.1] El selector entre esta pantalla y "Cambios de precio". La barra se
           esconde sola si queda un solo tab visible, asi que un usuario sin el permiso del otro
           no ve una barra de uno. -->
      <app-page-tabs [tabs]="etiquetasTabs" />
      <div class="etqp-head">
        <div class="etqp-title">
          <h1>Etiquetas de anaquel</h1>
          <p>Arma la cola e imprime en hoja Carta · etiqueta 82×35&nbsp;mm · 15 por hoja
            <!-- Diagnóstico visible: dice si ESTE equipo tiene cargada la protección de
                 impresión. Sin esto, "no imprime bien" y "está corriendo el bundle viejo"
                 se ven idénticos, y el service worker puede dejar una tablet meses atrás.
                 Se resuelve mirando la pantalla, sin consola. -->
            @if (printGuard() === 'ok') {
              <span class="etqp-diag ok" title="Este equipo tiene cargada la protección de impresión aislada.">· impresión aislada ✓</span>
            } @else {
              <span class="etqp-diag bad" title="Este equipo está corriendo una versión vieja de la app: al imprimir va a salir toda la pantalla. Cierra el navegador por completo y vuelve a abrir.">· versión vieja — al imprimir sale toda la pantalla ✗</span>
            }
            <!-- Qué equipo es y con qué tipografía se está midiendo. Con esto, un reporte de
                 "el precio salió de otro tamaño" se contesta con una foto de la pantalla en vez
                 de adivinar. La fuente importa: medir con la de respaldo deja el precio hasta
                 17% más chico. Las familias viajan con la app (assets/fonts), así que "falta"
                 ya no significa "sin internet": significa que este navegador no la pudo cargar. -->
            @if (navegador) { <span class="etqp-diag" title="Navegador de este equipo. Úsalo al reportar.">· {{ navegador }}</span> }
            @switch (fuenteEtiqueta()) {
              @case ('respaldo') {
                <span class="etqp-diag bad" [title]="'Este equipo no pudo cargar ' + fuentesFaltantesTexto() + ' (viaja con la app, en assets/fonts). La etiqueta se mide e imprime con la tipografía de respaldo y los tamaños salen distintos de los de otro equipo. Recarga la página; si sigue, repórtalo con una foto de esta línea.'">· tipografía de respaldo: falta {{ fuentesFaltantesTexto() }} — los tamaños salen distintos ⚠</span>
              }
              @case ('sin_medir') {
                <span class="etqp-diag" title="Este navegador no permite verificar la tipografía; los tamaños pueden no coincidir con otros equipos.">· tipografía sin verificar</span>
              }
              @case ('anton') { <span class="etqp-diag ok" title="Tipografía de la etiqueta cargada: los tamaños son los definitivos.">· tipografía ✓</span> }
            }
          </p>
        </div>
        <!-- [ETQ-PLAZA.1] De qué tienda es el precio. Va ARRIBA y al lado del botón de imprimir,
             no escondido en un panel: es el dato que decide si el papel sale bien o mal. -->
        @if (sucursalFija()) {
          <span class="etqp-plaza fija" [title]="'Se imprimen los precios de tu tienda (' + sucursal() + '). El precio de Kepler es por sucursal.'">
            <i class="pi pi-shop"></i> {{ sucursal() }} · {{ sucursalNombre() }}
          </span>
        } @else {
          <p-select [options]="opcionesSucursal()" [ngModel]="sucursal()" (ngModelChange)="cambiarSucursal($event)"
            optionLabel="label" optionValue="value" placeholder="Elige la tienda"
            ariaLabel="Tienda para la que se imprimen las etiquetas"
            [class.etqp-plaza-pide]="!sucursal()" [style]="{ minWidth: '14rem' }"></p-select>
        }
        <p-multiselect [options]="sectionOptions" [ngModel]="sections()" (ngModelChange)="sections.set($event)"
          optionLabel="label" optionValue="value" [showToggleAll]="true" [filter]="false"
          placeholder="Secciones a mostrar" selectedItemsLabel="{0} secciones"
          ariaLabel="Secciones visibles de la etiqueta" [style]="{ minWidth: '15rem' }"></p-multiselect>
        <p-button [label]="printBtnLabel()" icon="pi pi-print" [loading]="printing()"
          [disabled]="!totalLabels() || !!bloqueoTipografia()" (onClick)="print()"></p-button>
      </div>

      <!-- [ETQ-FUENTE.1] El aviso que FRENA. La pantalla ya sabía que faltaba una tipografia y lo
           decia en un chip de 11 px en el subtitulo; el boton imprimia igual. Un diagnostico que
           no tiene consecuencia es una decoracion: el papel salia mal lo mismo. -->
      @if (bloqueoTipografia(); as b) {
        <div class="etqp-msg is-error" role="alert">
          <i class="pi pi-exclamation-triangle"></i>
          <span>{{ b }}</span>
        </div>
      }

      @if (msg(); as m) {
        <div class="etqp-msg" role="alert"
             [class.is-ok]="m.kind === 'ok'" [class.is-warn]="m.kind === 'warn'" [class.is-error]="m.kind === 'error'">
          <i class="pi" [ngClass]="msgIcon(m.kind)"></i>
          <span>{{ m.text }}</span>
          <p-button icon="pi pi-times" [text]="true" [rounded]="true" size="small" (onClick)="msg.set(null)" ariaLabel="Cerrar aviso"></p-button>
        </div>
      }

      <!--
        [OBS.6.2] El precio declara su edad. Va ARRIBA del escáner y no se puede cerrar: es una
        condición del dato, no un mensaje de una acción. El 27-ago esta pantalla imprimió seis días
        de precios viejos — uno 54% bajo costo — sin nada que mirar. No bloquea: informa.

        [VP.0.1] Dos avisos, no uno. "Viejo" tiene una edad que mostrar; "no se pudo medir" no la
        tiene, y con un solo bloque salía el texto roto "El precio puede estar viejo — de rezago".
        Peor: antes del fix el caso no-medido llegaba con stale:false y acá NO se pintaba nada,
        o sea la pantalla afirmaba frescura por silencio. Son problemas distintos y se dicen
        distinto — el ERP no reporta, o nosotros no pudimos preguntar.
        (Sin acentos graves acá adentro: el template es un literal y NG5002 tumba el build.)
      -->
      @if (freshness(); as f) {
        @if (f.status === 'stale') {
          <div class="etqp-stale" role="status">
            <i class="pi pi-clock"></i>
            <div>
              <strong>El precio puede estar viejo — {{ f.age_human }} de rezago.</strong>
              <span>
                @for (i of staleInputs(); track i.key) {
                  {{ i.label }}: {{ i.age_human || 'sin señal' }}{{ $last ? '' : ' · ' }}
                }
              </span>
            </div>
          </div>
        } @else if (f.status === 'unknown') {
          <div class="etqp-stale" role="status">
            <i class="pi pi-question-circle"></i>
            <div>
              <strong>No se pudo verificar qué tan actual es este precio.</strong>
              <span>
                @if (staleInputs().length) {
                  @for (i of staleInputs(); track i.key) {
                    {{ i.label }}: {{ i.age_human || 'sin señal' }}{{ $last ? '' : ' · ' }}
                  }
                } @else {
                  Falló la medición de frescura. El precio puede estar al día o no — confírmalo
                  antes de imprimir.
                }
              </span>
            </div>
          </div>
        }
      }

      <!--
        [TDA.1] El precio de algo que ya esta en la cola cambio en Kepler, en vivo.

        Es un aviso ACCIONABLE y no un reemplazo automatico: si la fila se actualizara sola,
        alguien parado frente a la impresora veria cambiar el numero bajo los pies y no sabria si
        imprimio el viejo o el nuevo. El operador decide, igual que con el aviso de rezago.

        Cuando el aviso viene recortado (cambio masivo de catalogo) NO se puede decir cuales
        cambiaron: se dice eso, y el boton refresca toda la cola. Una lista parcial presentada como
        completa daria por buenas las filas que no aparecen.
      -->
      @if (cambiadosEnCola().length || avisoTruncado()) {
        <div class="etqp-changed" role="status">
          <i class="pi pi-sync"></i>
          <div>
            @if (avisoTruncado()) {
              <strong>Cambiaron precios en Kepler (cambio masivo).</strong>
              <span>No se puede decir cuales de tu cola: conviene actualizar todo antes de imprimir.</span>
            } @else {
              <strong>
                {{ cambiadosEnCola().length }}
                {{ cambiadosEnCola().length === 1 ? 'etiqueta de tu cola cambio' : 'etiquetas de tu cola cambiaron' }}
                de precio en Kepler.
              </strong>
              <span>{{ nombresCambiados() }}</span>
            }
          </div>
          <p-button size="small" [text]="true" icon="pi pi-refresh"
            [label]="refrescando() ? 'Actualizando...' : 'Actualizar'"
            [disabled]="refrescando()" (onClick)="refrescarPrecios()" />
        </div>
      }

      <div class="etqp-scanbar">
        <i class="pi pi-qrcode"></i>
        <input #scanInput type="text" inputmode="numeric" autocomplete="off" autofocus
          class="etqp-scan-input" aria-label="Escanear o teclear código de producto"
          placeholder="Escanea con la pistola o teclea el código y Enter…"
          (keyup.enter)="onScan(scanInput.value); scanInput.value=''" />
        <span class="etqp-scan-hint">5 díg = SKU · 8/12/13 = código de barras · se agrega solo</span>
      </div>

      <!--
        El buscador va en línea con la pistola, no en una tarjeta aparte: es el camino de todos
        los días. La carga masiva vive detrás de un botón — se usa muy poco (cambio de precios de
        temporada) y abierta se comía una tarjeta entera de alto que le hacía falta a la hoja.
        Sigue completa: mismo textarea, mismo addBulk(), mismo aviso de no encontrados.
      -->
      <div class="etqp-add">
        <span class="etqp-addlbl" id="etqp-searchlbl">Buscar en catálogo</span>
        <p-autocomplete inputId="etqp-search" styleClass="etqp-ac" [(ngModel)]="acSelected"
          [suggestions]="results()" (completeMethod)="searchAc($event)" (onSelect)="onPick($event)"
          optionLabel="name" [delay]="250" [minQueryLength]="2" [showClear]="true" appendTo="body"
          ariaLabelledBy="etqp-searchlbl" placeholder="Nombre, SKU o código de barras…">
          <ng-template let-h #item>
            <div class="etqp-hit">
              <span class="nm">{{ h.name }}</span>
              @if (h.es_promocion) {
                <span class="etqp-promo">Promoción</span>
              }
              <span class="sku">{{ h.sku }}</span>
            </div>
          </ng-template>
          <ng-template #empty><div class="etqp-empty-hit">Sin coincidencias</div></ng-template>
        </p-autocomplete>
        <p-button [label]="bulkOpen() ? 'Ocultar lista' : 'Pegar lista'"
          [icon]="bulkOpen() ? 'pi pi-chevron-up' : 'pi pi-list'" [text]="true" severity="secondary" size="small"
          (onClick)="toggleBulk()"></p-button>
        @if (!bulkOpen() && notFound().length) { <span class="etqp-warn">No encontrados: {{ notFound().join(', ') }}</span> }
      </div>

      @if (bulkOpen()) {
        <div class="etqp-card">
          <label for="etqp-bulk">Carga masiva — un código por línea (SKU o código de barras)</label>
          <textarea #bulkTa pTextarea id="etqp-bulk" class="etqp-ta" [ngModel]="bulk()" (ngModelChange)="bulk.set($event)"
            placeholder="20186&#10;20187&#10;018804701641"></textarea>
          <div class="etqp-bulk-actions">
            <p-button label="Agregar lista" icon="pi pi-plus" [text]="true" [loading]="loading()"
              [disabled]="!bulk().trim()" (onClick)="addBulk()"></p-button>
            @if (notFound().length) { <span class="etqp-warn">No encontrados: {{ notFound().join(', ') }}</span> }
          </div>
        </div>
      }

      @if (queue().length) {
        <div class="etqp-work">
          <div class="etqp-tablewrap">
            <p-table [value]="queue()" styleClass="p-datatable-sm" [scrollable]="true" scrollHeight="440px" dataKey="model.product_id">
              <ng-template #caption>
                <div class="etqp-tcap">
                  <span class="lbl">Cola</span>
                  <span class="count">{{ queue().length }} producto{{ queue().length === 1 ? '' : 's' }} · {{ totalLabels() }} de {{ MAX_LABELS }} etiquetas · {{ totalSheets() }} hoja{{ totalSheets() === 1 ? '' : 's' }}</span>
                  <p-button label="Vaciar" icon="pi pi-trash" [text]="true" severity="secondary" size="small" (onClick)="clearQueue()"></p-button>
                </div>
              </ng-template>
              <ng-template #header>
                <tr>
                  <th>Producto</th>
                  <th>Precio grande</th>
                  <th class="etqp-cnum">Copias</th>
                  <th class="etqp-cact"></th>
                </tr>
              </ng-template>
              <ng-template #body let-it let-i="rowIndex">
                <!-- [TDA.1] El banner dice CUANTAS cambiaron; esta marca dice CUALES. -->
                <tr [class.etqp-row-changed]="filaCambiada(it)">
                  <td>
                    <div class="etqp-qname">
                      <span class="nm" [title]="it.model.name">{{ it.model.name }}</span>
                      <span class="sku">{{ it.model.sku }}</span>
                    </div>
                  </td>
                  <td>
                    <p-select [options]="heroOptions(it.model)" [ngModel]="it.hero" (onChange)="setHero(i, $event.value)"
                      optionLabel="label" optionValue="value" appendTo="body" styleClass="etqp-hero-sel"
                      [ariaLabel]="'Precio grande de ' + it.model.name"></p-select>
                    <!-- [ETQ-PRES.4] Lo que no cupo en el papel se DICE, y [ETQ-AVISO.1] se dice QUE
                         es: «1 no entra» en ambar se leyo como «el producto no pasa» (30540,
                         2026-11-25). En las 1,901 etiquetas con algo fuera lo que cae es un peldano
                         de mayoreo: informativo. Ambar sólo si falta un precio de lista. -->
                    @if (ocultos(it.model, it.hero); as fuera) {
                      <span class="etqp-ocultos" [class.etqp-ocultos--info]="fuera.soloMayoreo" [title]="fuera.detalle">
                        <i class="pi" [class.pi-info-circle]="fuera.soloMayoreo" [class.pi-exclamation-triangle]="!fuera.soloMayoreo" aria-hidden="true"></i>
                        {{ fuera.texto }}
                      </span>
                    }
                  </td>
                  <td class="etqp-cnum">
                    <p-inputnumber styleClass="etqp-num" [ngModel]="it.copies" (ngModelChange)="setCopies(i, $event)"
                      [showButtons]="true" buttonLayout="horizontal" [min]="1" [max]="maxCopies(i)" [step]="1" [inputStyle]="{ width: '3rem', textAlign: 'center' }"
                      incrementButtonIcon="pi pi-plus" decrementButtonIcon="pi pi-minus"
                      [ariaLabel]="'Copias de ' + it.model.name"></p-inputnumber>
                  </td>
                  <td class="etqp-cact">
                    <p-button icon="pi pi-times" [text]="true" [rounded]="true" severity="danger" size="small"
                      (onClick)="remove(i)" [ariaLabel]="'Quitar ' + it.model.name"></p-button>
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </div>

          <div class="etqp-sheetpanel" [style.--etqp-k]="sheetScale()">
            <div class="etqp-sheethead">
              <span>Vista de hoja (Carta) · Hoja {{ sheetPageShown() }} de {{ totalSheets() }} · {{ totalLabels() }} etiqueta{{ totalLabels() === 1 ? '' : 's' }}</span>
              @if (totalSheets() > 1) {
                <span class="etqp-pager">
                  <p-button icon="pi pi-chevron-left" [text]="true" [rounded]="true" size="small" severity="secondary"
                    [disabled]="sheetPageShown() <= 1" (onClick)="prevSheet()" ariaLabel="Hoja anterior"></p-button>
                  <p-button icon="pi pi-chevron-right" [text]="true" [rounded]="true" size="small" severity="secondary"
                    [disabled]="sheetPageShown() >= totalSheets()" (onClick)="nextSheet()" ariaLabel="Hoja siguiente"></p-button>
                </span>
              }
            </div>
            <div class="etqp-ruler" #sheetRuler></div>
            <div class="etqp-sheetbox">
              <div class="etqp-sheet">
                @for (m of sheetLabels(); track $index) {
                  <app-label [model]="m.model" [hero]="m.hero" [show]="showMap()"></app-label>
                }
              </div>
            </div>
            <div class="etqp-cuthint">– – – línea de recorte por etiqueta (así saldrá impreso)</div>
          </div>
        </div>
      } @else {
        <div class="etqp-empty">
          <i class="pi pi-tags"></i>
          <h2>Sin etiquetas en la cola</h2>
          <p>Busca un producto en el catálogo o pega una lista de códigos para empezar a armar la hoja.</p>
        </div>
      }
    </div>

    <!-- Hoja fuente (fuera de pantalla): se renderiza aquí y se clona al iframe de impresión. -->
    <div class="etqp-print" #printSheet>
      @for (m of printLabels(); track $index) {
        <app-label [model]="m.model" [hero]="m.hero" [show]="showMap()"></app-label>
      }
    </div>
  `,
})
export class TiendaEtiquetasComponent {
  private readonly svc = inject(EtiquetasService);
  private readonly verificador = inject(VerificadorService);
  private readonly socket = inject(StoreSocketService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);

  /**
   * `[ETQ-PLAZA.1]` LA TIENDA PARA LA QUE SE IMPRIME — y por qué dejó de ser opcional.
   *
   * ── El defecto medido (2026-09-24) ──────────────────────────────────────────────────────────
   * Esto era `auth.user()?.warehouse_code || null` y punto: quien tenía plaza imprimía la suya, y
   * **quien no la tenía imprimía la MODA de la red sin que nada lo dijera**. Medido en prod: 13 de
   * 31 usuarios con permiso de etiquetas no tienen `warehouse_code` (los 7 superadmin, los 4 de
   * compras, supervisión y dirección) — justo los de oficina, que son los que imprimen para varias
   * tiendas. Y la moda se aparta del precio real de la plaza en **95 productos sólo en PH**:
   *
   *     95136 PIRULIN COLORADO /32   real $90.82  imprimía $5.86   −94 %
   *     96021 RIFA ECONOMICA /30     real $68.99  imprimía $5.89   −91 %
   *     95784 ENCENDEDOR GALAXY /25  real $10.41  imprimía $77.22  +642 %
   *
   * Las primeras se venden a un décimo; las últimas espantan al cliente en el anaquel. Y el papel
   * ya salió de la impresora cuando alguien se entera.
   *
   * ── Por qué elegir plaza y no arreglar la vista ─────────────────────────────────────────────
   * Porque la vista consolidada **no está rota**: `commercial.v_product_label_prices` colapsa a una
   * fila por producto a propósito, para los seis lectores agregados que no distinguen tienda
   * (`[NORM.3]`). Estructuralmente no puede dar el precio de PH. El dato correcto ya existe y ya
   * está fresco — `analytics.v_label_prices` trae las 9 plazas derivadas del ODS, medido hoy:
   * 9,331-9,377 filas por sucursal, **todas con precio**. Lo que faltaba era decir cuál tienda.
   *
   * ⛔ Por eso **sin plaza no se resuelve nada**. Antes caía a la moda en silencio; ahora la
   * pantalla lo pide. Imprimir el número de otra tienda es peor que no imprimir (ADR-056: lo que
   * no se puede medir se declara, no se dibuja) — y acá ni siquiera hace falta declararlo, porque
   * el dato existe: basta preguntar de qué tienda.
   */
  private readonly sucursalUsuario = this.auth.user()?.warehouse_code || '';

  /** La plaza activa. Arranca en la del usuario; si no tiene, la elige a mano. */
  readonly sucursal = signal<string | null>(this.auth.user()?.warehouse_code || null);

  /** Con plaza propia no se ofrece elegir otra: se imprime la de uno. */
  readonly sucursalFija = computed(() => !!this.sucursalUsuario);

  readonly sucursales = signal<SucursalVerificador[]>([]);

  readonly opcionesSucursal = computed(() =>
    this.sucursales().map((s) => ({ label: `${s.codigo} · ${s.nombre}`, value: s.codigo })));

  readonly sucursalNombre = computed(() => {
    const c = this.sucursal();
    if (!c) return 'Sin sucursal';
    return this.sucursales().find((x) => x.codigo === c)?.nombre || c;
  });

  cambiarSucursal(codigo: string): void {
    if (codigo === this.sucursal()) return;
    this.sucursal.set(codigo);
    // ⚠️ La cola se vacía a propósito. Sus etiquetas traen el precio de la plaza anterior
    // **congelado en el modelo**: dejarlas sería exactamente el defecto que esta pantalla acaba de
    // cerrar, pero con la plaza escrita en pantalla dando falsa confianza.
    if (this.queue().length) {
      this.queue.set([]);
      this.notFound.set([]);
      this.msg.set({ text: `Cola vaciada: los precios eran de otra tienda. Vuelve a agregar para ${codigo}.`, kind: 'info' });
    } else {
      this.msg.set(null);
    }
  }

  /**
   * El único portón: devuelve la plaza o corta con un mensaje. Los cuatro caminos que resuelven
   * (escáner, buscador, lote y refresco) pasan por acá — una compuerta que se puede rodear por un
   * quinto camino no es una compuerta.
   */
  private plazaOAviso(): string | null {
    const suc = this.sucursal();
    if (suc) return suc;
    this.msg.set({
      text: 'Elige primero la tienda: el precio de Kepler es por sucursal y la etiqueta se imprime en papel.',
      kind: 'warn',
    });
    return null;
  }

  /** `[ETQ-CAMBIOS.1]` El selector entre esta pantalla y "Cambios de precio". */
  readonly etiquetasTabs = ETIQUETAS_TABS;

  // ── `[TDA.1]` El precio cambió mientras la pantalla estaba abierta ──────────
  //
  // Hasta acá esta pantalla era 100% pull: consultaba el precio SÓLO cuando el operador escaneaba,
  // y la frescura viajaba congelada pegada a cada ítem. Si se corregía un precio en Kepler con
  // etiquetas ya en cola, esas filas conservaban el precio viejo **y se imprimían así**. Es el
  // incidente del SKU 88222 visto desde la pantalla.
  //
  // La cadena hasta la base ya era rápida (carril hash @15 s + hop-2 sincrónico); lo que faltaba
  // era el último tramo. Ahora el hop-2 avisa y esto escucha.

  /** `product_id` de la cola cuyo precio cambió y todavía no se refrescó. */
  private readonly precioCambiado = signal<ReadonlySet<string>>(new Set());
  /**
   * El aviso vino recortado: no se puede decir CUÁLES de la cola cambiaron.
   *
   * Se guarda aparte del set a propósito. Tratar "no sé cuáles" como "ninguno" sería el mismo
   * error que esta pantalla ya cometió una vez con la frescura (`unknown` llegando como
   * `stale: false` y el aviso callado).
   */
  readonly avisoTruncado = signal(false);
  readonly refrescando = signal(false);

  private marcarCambiados(p: LabelPricesChanged): void {
    if (p?.truncated) { this.avisoTruncado.set(true); return; }
    const ids = new Set(Array.isArray(p?.product_ids) ? p.product_ids : []);
    if (!ids.size) return;
    // Sólo interesa lo que está EN LA COLA: avisar por un producto que nadie va a imprimir es
    // ruido, y un banner que suena sin motivo se aprende a ignorar.
    const enCola = new Set(this.queue().map((it) => it.model.product_id).filter((id) => ids.has(id)));
    if (!enCola.size) return;
    this.precioCambiado.update((prev) => new Set([...prev, ...enCola]));
  }

  /** Las filas de la cola cuyo precio cambió. Con aviso recortado, son todas. */
  readonly cambiadosEnCola = computed<QueueItem[]>(() => {
    const q = this.queue();
    if (this.avisoTruncado()) return q;
    const ids = this.precioCambiado();
    return q.filter((it) => ids.has(it.model.product_id));
  });

  /** ¿ESTA fila cambió? Se usa para marcarla en la tabla, no sólo en el banner. */
  filaCambiada(it: QueueItem): boolean {
    return this.avisoTruncado() || this.precioCambiado().has(it.model.product_id);
  }

  readonly nombresCambiados = computed(() => {
    const n = this.cambiadosEnCola().map((it) => it.model.name);
    return n.length <= 3 ? n.join(' · ') : `${n.slice(0, 3).join(' · ')} y ${n.length - 3} más`;
  });

  /**
   * Re-resuelve los productos afectados y reemplaza su modelo en la cola, conservando las copias y
   * el hero que el operador ya eligió — perder eso lo obligaría a rearmar el lote.
   *
   * Se re-resuelve por el MISMO camino que el escaneo (`resolve`), no por un endpoint nuevo: así el
   * precio refrescado pasa por la misma reconciliación y trae su propia frescura medida.
   */
  refrescarPrecios(): void {
    const objetivo = this.cambiadosEnCola();
    if (!objetivo.length || this.refrescando()) return;
    // El código con el que se resolvió cada ítem; si no viaja, el sku sirve igual.
    const codes = Array.from(new Set(objetivo.map((it) => it.model.code || it.model.sku).filter((c): c is string => !!c)));
    if (!codes.length) {
      this.msg.set({ text: 'No se puede refrescar: estas filas no traen con qué volver a buscarlas.', kind: 'warn' });
      return;
    }
    const suc = this.plazaOAviso();
    if (!suc) return;
    this.refrescando.set(true);
    this.svc.resolve(codes, suc).subscribe({
      next: (r) => {
        this.lastFreshness.set(r.freshness ?? null);
        const porId = new Map((r.labels || []).map((l) => [l.product_id, l]));
        this.queue.update((q) => q.map((it) => {
          const fresco = porId.get(it.model.product_id);
          if (!fresco || !this.usable(fresco)) return it;
          // Se conserva `scanned_unit` del original: define el hero y no viene de este resolve.
          return { ...it, model: { ...fresco, scanned_unit: it.model.scanned_unit }, freshness: r.freshness ?? null };
        }));
        const refrescados = (r.labels || []).filter((l) => porId.has(l.product_id) && this.usable(l)).length;
        // Sólo se limpian los que de verdad volvieron: si uno no vino, su marca se queda puesta.
        this.precioCambiado.update((prev) => {
          const next = new Set(prev);
          for (const l of r.labels || []) if (this.usable(l)) next.delete(l.product_id);
          return next;
        });
        if (this.avisoTruncado() && codes.length === objetivo.length) this.avisoTruncado.set(false);
        this.msg.set({ text: `Precios actualizados: ${refrescados} de ${objetivo.length}.`, kind: refrescados === objetivo.length ? 'ok' : 'warn' });
        this.refrescando.set(false);
      },
      error: (e) => {
        // Falla el refresco: la marca NO se limpia. Que quede el aviso puesto es lo correcto —
        // seguimos sin saber si el precio de la cola es el vigente.
        this.msg.set({ text: this.httpMsg('Actualizar precios', e), kind: 'error' });
        this.refrescando.set(false);
      },
    });
  }

  @ViewChild('scanInput') scanInput?: ElementRef<HTMLInputElement>;
  @ViewChild('printSheet') printSheet?: ElementRef<HTMLElement>;
  @ViewChild('bulkTa') bulkTa?: ElementRef<HTMLTextAreaElement>;
  /** Señal y no decorador: la regla nace y muere con la cola, y el effect del zoom tiene que enterarse. */
  private readonly sheetRuler = viewChild<ElementRef<HTMLElement>>('sheetRuler');

  /**
   * Carga masiva plegada. Se usa poco (cambio de precios de temporada) y abierta se llevaba una
   * tarjeta entera de alto — el alto que la vista de hoja necesitaba. La función queda intacta:
   * mismo textarea, mismo addBulk(), mismo aviso de no encontrados.
   */
  readonly bulkOpen = signal(false);
  toggleBulk(): void {
    const abrir = !this.bulkOpen();
    this.bulkOpen.set(abrir);
    if (abrir) setTimeout(() => this.bulkTa?.nativeElement.focus(), 0);
  }

  /**
   * Zoom de la vista de hoja: la hoja se dibuja a tamaño real y se escala con la variable --etqp-k.
   *
   * Se CALCULA, no se fija. El 0.474 de antes estaba atado a una caja de 500 px, y al pasar la
   * etiqueta de 115x40 a 82x35 mm el precio quedó en unos 10 px de alto — nadie podía leer en
   * pantalla lo que estaba por imprimir.
   *
   * Se toma el MENOR entre lo que da el ancho y lo que da el alto, porque es una vista de HOJA:
   * si hay que hacer scroll para ver la última fila deja de servir para lo que sirve. Tope 1.5
   * (por arriba del tamaño físico) y piso 0.45 — lo que había — para que en una pantalla chica
   * nunca quede peor que antes.
   */
  readonly sheetScale = signal(0.474);
  private readonly HOJA_W = (279 / 25.4) * 96; // 1054.5 px CSS (Carta horizontal)
  private readonly HOJA_H = (216 / 25.4) * 96; //  816.4 px CSS
  /** Alto de la ventana que NO es la hoja: encabezado, pie de recorte y aire. Medido en pantalla. */
  private readonly ALTO_RESERVADO = 210;

  private fitSheet(): void {
    const ancho = this.sheetRuler()?.nativeElement.clientWidth ?? 0;
    if (!ancho) return;
    const alto = Math.max(320, window.innerHeight - this.ALTO_RESERVADO);
    const k = Math.min(ancho / this.HOJA_W, alto / this.HOJA_H, 1.5);
    this.sheetScale.set(Math.max(0.45, Math.round(k * 1000) / 1000));
  }

  private readonly acQuery = signal<string | null>(null);
  private readonly acRes = rxResource({
    params: () => { const q = this.acQuery(); return q && q.length >= 2 ? q : undefined; },
    stream: ({ params }) => this.svc.search(params),
  });
  readonly results = computed<SearchHit[]>(() => this.acRes.value() ?? []);
  acSelected: SearchHit | string | null = null;
  bulk = signal('');
  queue = signal<QueueItem[]>([]);
  notFound = signal<string[]>([]);
  /**
   * [OBS.6.2] Edad del precio que se está por imprimir. `null` = todavía no se resolvió nada.
   *
   * Se declara, no se bloquea (decisión de Edgar): el operador decide si imprime. Lo que no puede
   * volver a pasar es lo del 27-ago — seis días imprimiendo precios viejos sin una sola señal.
   *
   * Es la PEOR entre la de cada ítem de la cola (medida cuando ese ítem se resolvió) y la de la
   * última consulta (`lastFreshness`, aunque no haya agregado nada: es la medición más reciente
   * de los carriles). Antes era un signal que se pisaba con cada `resolve`.
   */
  readonly lastFreshness = signal<Freshness | null>(null);
  readonly freshness = computed(() => worstFreshness([...this.queue().map((it) => it.freshness), this.lastFreshness()]));
  /** Sólo los eslabones rezagados: es lo que el aviso tiene que nombrar para ser accionable. */
  readonly staleInputs = computed(() => (this.freshness()?.inputs || []).filter((i) => i.stale));
  loading = signal(false);
  msg = signal<Msg | null>(null);
  printLabels = signal<SheetLabel[]>([]);
  printing = signal(false);
  /** Cuántas etiquetas ya están en la hoja oculta mientras se prepara la impresión (se llena por hojas). */
  printProgress = signal(0);

  /**
   * ¿El CSS que aísla la impresión está vivo en el bundle que corre ESTE equipo?
   *
   * No es paranoia: la app tiene service worker con prefetch, y una tablet que no cambia de
   * ruta puede quedarse meses en una versión vieja. Sin esta marca, "imprime toda la pantalla"
   * y "está corriendo código de hace tres deploys" se ven exactamente igual, y no hay consola
   * a mano en el piso de tienda para distinguirlos.
   */
  readonly printGuard = signal<'ok' | 'missing'>('missing');

  /**
   * Navegador y versión de ESTE equipo, para que un reporte de tienda diga qué máquina es.
   *
   * Medido en prod (94 usuarios con login, censo 2026-09-11): la flota corre Chrome 149-153 y
   * Edge 135/152 — todo Chromium, y en los perfiles de tienda el mínimo es Chrome 150. O sea las
   * diferencias de tamaño que se reportan NO son de motor ni de versión; esto queda para que la
   * próxima vez se pueda afirmar en vez de suponer, con una foto de la pantalla.
   */
  readonly navegador = (() => {
    const ua = (globalThis as { navigator?: Navigator }).navigator?.userAgent || '';
    const m = /Edg\/(\d+)/.exec(ua) || /OPR\/(\d+)/.exec(ua) || /Firefox\/(\d+)/.exec(ua) || /Chrome\/(\d+)/.exec(ua);
    if (!m) return ua ? 'navegador sin identificar' : '';
    const nombre = m[0].startsWith('Edg') ? 'Edge' : m[0].startsWith('OPR') ? 'Opera' : m[0].split('/')[0];
    return `${nombre} ${m[1]}`;
  })();

  /**
   * ¿La etiqueta se está midiendo con SU tipografía (Anton) o con la de respaldo?
   *
   * No es cosmético: medir con la fallback deja el precio hasta 17% más chico (la tabla del
   * encabezado de label.component). Las familias viajan con la app (assets/fonts) desde ET.6;
   * antes bajaban de fonts.googleapis.com y un equipo sin salida a internet imprimía distinto que
   * el de al lado **con el mismo navegador**. La declaración se queda porque la pregunta sigue
   * valiendo (un navegador puede no cargar una cara) — y se RE-EVALÚA cuando llega una fuente
   * tarde, no sólo al terminar la espera.
   *
   * Tres estados, no dos (ADR-056): si el navegador no deja preguntar, se dice eso.
   */
  readonly fuenteEtiqueta = signal<'midiendo' | 'anton' | 'respaldo' | 'sin_medir'>('midiendo');
  /** Cuáles de las tres familias no llegaron — para decirlo, no sólo marcarlo en rojo. */
  readonly fuentesFaltantes = signal<string[]>([]);
  /** "Anton", "Anton y Bebas Neue", "Anton, Bebas Neue y Baloo 2". */
  readonly fuentesFaltantesTexto = computed(() => {
    const f = this.fuentesFaltantes();
    if (f.length <= 1) return f.join('');
    return f.slice(0, -1).join(', ') + ' y ' + f[f.length - 1];
  });

  /**
   * ⭐⭐ `[ETQ-FUENTE.1]` SIN SUS TIPOGRAFÍAS, LA ETIQUETA NO SE IMPRIME.
   *
   * Reporte del mostrador: *"el dinamismo de las etiquetas hace que salgan mal en otros equipos"*.
   * La etiqueta decide sus tamaños MIDIENDO texto en el navegador, así que la medida vale para la
   * tipografía con la que se midió. Si Anton / Bebas Neue / Baloo 2 no llegaron, se mide con la
   * de respaldo — que es más ancha— y el papel sale con otras proporciones.
   *
   * ── Medido con el arnés sobre el mismo corpus de 220 etiquetas ──────────────────────────────
   *
   *                          con tipografías    SIN tipografías
   *   renglón recortado ....        0                 14
   *   nombre recortado .....        1 (declarado)      3
   *   montos disparejos ....        0                 33
   *   ───────────────────────────────────────────────────────────
   *   etiquetas rotas ......        0            **48 de 220 (21.8%)**
   *
   * Y un renglón recortado no es un detalle estético: es un precio a medio imprimir en un papel
   * que el cliente lee en el anaquel.
   *
   * ⛔ Por qué FRENA en vez de avisar: el aviso ya existía —un chip de 11 px en el subtítulo— y el
   * botón imprimía igual. Las fuentes VIAJAN CON LA APP (`assets/fonts`), así que "falta" no
   * significa "esta tienda no tiene internet": significa que este navegador no las pudo cargar, y
   * eso se arregla recargando. Frenar empuja al arreglo; avisar produce papel malo.
   *
   * ⚠️ `sin_medir` NO frena. Es el navegador que no deja preguntar por las fuentes: ahí no sé si
   * están o no, y bloquear por no saber dejaría a esa tienda sin poder etiquetar. Se declara.
   */
  readonly bloqueoTipografia = computed<string | null>(() => {
    if (this.fuenteEtiqueta() !== 'respaldo') return null;
    const f = this.fuentesFaltantesTexto();
    return `No se puede imprimir: este equipo no pudo cargar ${f || 'la tipografía de la etiqueta'}. `
      + 'La etiqueta calcula los tamaños midiendo el texto, así que con la tipografía de respaldo '
      + 'salen renglones cortados y montos de distinto tamaño (medido: 48 de 220 etiquetas). '
      + 'Recarga la página con Ctrl+F5; si sigue igual, repórtalo con una foto de esta línea.';
  });

  private checkPrintGuard(): void {
    let found = false;
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        // Una hoja de otro origen tira SecurityError al leer cssRules: se salta.
        if (Array.from(sheet.cssRules).some((r) => r.cssText.includes('etqp-printing'))) { found = true; break; }
      } catch { /* hoja no legible */ }
    }
    this.printGuard.set(found ? 'ok' : 'missing');
  }

  constructor() {
    // Mensaje en error de la búsqueda (equivale al catchError viejo).
    effect(() => {
      const err = this.acRes.error();
      if (err) this.msg.set({ text: this.httpMsg('Búsqueda', err), kind: 'error' });
    });
    // Angular inyecta los estilos del componente al renderizarlo: se mira después del render.
    afterNextRender(() => this.checkPrintGuard());

    // `[ETQ-PLAZA.1]` El catálogo de plazas, sólo para quien tiene que elegir. Pedirlo también
    // con plaza fija sería una llamada por cada carga de la etiquetera que nadie mira.
    if (!this.sucursalFija()) {
      this.verificador.sucursales().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (list) => {
          // CEDIS (00) no tiene anaquel al público: no se etiqueta.
          this.sucursales.set(list.filter((s) => s.codigo !== '00'));
          // Con una sola plaza no hay nada que elegir, y obligar a elegir de una lista de uno es
          // fricción sin información.
          if (!this.sucursal() && this.sucursales().length === 1) {
            this.sucursal.set(this.sucursales()[0].codigo);
          }
        },
        // ⚠️ Fail-CLOSED, al revés que el verificador. Allá un catálogo caído degrada a consultar
        // con el respaldo local; acá la consecuencia es papel impreso con el precio de otra
        // tienda, así que sin lista no se habilita nada.
        error: (e) => this.msg.set({
          text: this.httpMsg('Catálogo de sucursales', e) + ' Sin la lista no se puede elegir tienda, y sin tienda no se etiqueta.',
          kind: 'error',
        }),
      });
    }

    // `[ETQ-CAMBIOS.1]` Puerta de entrada desde «Cambios de precio». Los códigos llegan por
    // ESTADO del router (no por query param: "imprimir todas" pueden ser cientos y la URL tiene
    // tope) y se cargan con el MISMO camino que la carga masiva — mismo `resolve`, mismo tope de
    // cola, mismos avisos. Sin esto habría que duplicar la maquinaria de impresión allá, que es
    // un segundo lugar donde arreglar el mismo bug.
    const estado = history.state as { codes?: unknown; modo?: unknown } | null;
    const traidos = estado?.codes;
    if (Array.isArray(traidos) && traidos.length) {
      const codes = traidos.filter((c): c is string => typeof c === 'string' && !!c.trim());
      if (codes.length) {
        this.bulk.set(codes.join('\n'));
        // `[ETQ-CAMBIOS.8]` Qué precio confirmó la persona en «Cambios de precio». Un valor que no
        // es uno de los cuatro se ignora: el estado del historial lo puede escribir cualquiera.
        const modo = esModoPrecio(estado?.modo) ? estado.modo : undefined;
        // Diferido un tick: `addBulk` escribe señales que el primer render todavía no leyó.
        queueMicrotask(() => this.addBulk(modo));
      }
    }

    // Qué tipografía está usable para medir — con la MISMA función con que la etiqueta decide
    // su techo al medir (`familiasFaltantes`), así pantalla y medida no pueden discrepar.
    //
    // ⭐ Se comprueban las TRES familias de las que depende el tamaño, no sólo la del número.
    // Antes miraba `11mm Anton` a secas y podía pintar el ✓ con Baloo 2 —la del renglón del
    // código, que es la que define el alto de la caja del precio— sin cargar: verde en pantalla
    // y el precio 25% más chico en el papel. Falta UNA y se declara.
    //
    // Se evalúa al terminar la espera Y cada vez que el navegador avisa que llegó una fuente
    // (`loadingdone`): la respuesta puede cambiar después de los 3 s y antes la pantalla se
    // quedaba con la primera para siempre.
    const declararFuentes = (): void => {
      const faltan = familiasFaltantes();
      if (faltan === null) { this.fuenteEtiqueta.set('sin_medir'); return; }
      this.fuentesFaltantes.set(faltan.map((s) => s.replace(/^[\d.]+mm /, '').replace(/'/g, '')));
      this.fuenteEtiqueta.set(faltan.length ? 'respaldo' : 'anton');
    };
    FUENTES_USABLES.then(declararFuentes);
    const fonts = (document as unknown as { fonts?: Partial<EventTarget> }).fonts;
    if (typeof fonts?.addEventListener === 'function') {
      fonts.addEventListener('loadingdone', declararFuentes);
      this.destroyRef.onDestroy(() => fonts.removeEventListener?.('loadingdone', declararFuentes));
    }

    // La hoja se re-escala cuando cambia el ancho de su columna o el alto de la ventana. Se mide
    // la REGLA (.etqp-ruler, ancho de la columna) y no la caja: la caja mide lo que el zoom
    // decide, así que medirla sería un lazo. Sin ResizeObserver (jsdom en los tests) queda el
    // resize de ventana y el valor de arranque del CSS — degradado declarado, no un crash.
    effect((onCleanup) => {
      const el = this.sheetRuler()?.nativeElement;
      if (!el) return;
      const alCambiar = () => this.fitSheet();
      window.addEventListener('resize', alCambiar);
      let ro: ResizeObserver | undefined;
      if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(alCambiar); ro.observe(el); }
      else alCambiar();
      onCleanup(() => { ro?.disconnect(); window.removeEventListener('resize', alCambiar); });
    });

    // `[TDA.1]` El aviso en vivo de que un precio de la cola cambió en Kepler.
    //
    // Conecta y NO desconecta, igual que el aviso de arqueo (`arqueo-due.service.ts`). El socket es
    // singleton de root y `tienda-state` lo administra con un refcount que llama `disconnect()` al
    // llegar a cero: un `disconnect()` desde acá le cortaría el socket a los otros consumidores.
    this.socket.connect();
    this.socket.labelPricesChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((p) => this.marcarCambiados(p));
  }

  totalLabels = computed(() => this.queue().reduce((s, it) => s + (it.copies || 0), 0));
  printBtnLabel = computed(() => {
    if (this.printing()) return this.printProgress() ? `Preparando… ${this.printProgress()}/${this.totalLabels()}` : 'Preparando…';
    const n = this.totalLabels();
    return `Imprimir ${n} etiqueta${n === 1 ? '' : 's'}`;
  });

  // Secciones visibles de la etiqueta (multiselect). Default: todas.
  // `[ETQ-PRES.4]` Dos ejes, no cinco cajones. Eran "Mayoreo por pieza · Paquete · Mayoreo por
  // paquete · Caja · Granel", nombres de ranuras fijas que dejaron de existir cuando la etiqueta
  // pasó a imprimir la LISTA: no hay "el paquete", hay las presentaciones que el ERP publique.
  sectionOptions = [
    { label: 'Otras presentaciones', value: 'presentaciones' },
    { label: 'Peldaños de mayoreo', value: 'mayoreo' },
    { label: 'Código de barras', value: 'barcode' },
  ];
  sections = signal<string[]>(['presentaciones', 'mayoreo', 'barcode']);
  showMap = computed<LabelSections>(() => {
    const s = this.sections();
    return {
      presentaciones: s.includes('presentaciones'),
      mayoreo: s.includes('mayoreo'),
      barcode: s.includes('barcode'),
    };
  });

  // Carta horizontal (263×200mm útil) con etiquetas de 82×35 + 2mm de margen de recorte
  // (huella 86×39): 3 columnas × 5 filas = 15 por hoja. Con las de 115×40 eran 8.
  //
  // El margen es 2 y no 2.5mm por TOLERANCIA: a 2.5 la huella mide 87×40 y cinco filas dan
  // 200mm contra 200mm disponibles — cero holgura, y cualquier redondeo de subpíxel manda la
  // 5ª fila a la hoja siguiente (12 aquí + 3 allá, gastando MÁS papel que antes y sin que
  // nadie entienda por qué). A 2mm sobran 5mm de alto y 5mm de ancho.
  private readonly PER_SHEET = 15;
  /**
   * Tope de la cola, en hojas. Es una decisión de LOTE de papel (20 hojas Carta por impresión),
   * no un límite medido de rendimiento: `resolve` acepta 1,000 códigos y sin tope la hoja oculta
   * renderizaba todas las etiquetas de golpe. Lo que mantiene viva la pantalla es que `print()`
   * la arma por hojas cediendo el hilo; el tope acota el trabajo, y lo que no entra vuelve al
   * textarea en vez de perderse.
   */
  readonly MAX_SHEETS = 20;
  readonly MAX_LABELS = this.MAX_SHEETS * this.PER_SHEET;
  totalSheets = computed(() => Math.max(1, Math.ceil(this.totalLabels() / this.PER_SHEET)));
  /** Toda la cola expandida: una entrada por copia, con el hero de su ticket. */
  readonly allLabels = computed<SheetLabel[]>(() => {
    const out: SheetLabel[] = [];
    for (const it of this.queue()) for (let i = 0; i < it.copies; i++) out.push({ model: it.model, hero: it.hero });
    return out;
  });
  /** Hoja que muestra la vista previa. Se clampea sola si la cola se achica. */
  readonly sheetPage = signal(1);
  readonly sheetPageShown = computed(() => Math.max(1, Math.min(this.sheetPage(), this.totalSheets())));
  sheetLabels = computed<SheetLabel[]>(() => {
    const ini = (this.sheetPageShown() - 1) * this.PER_SHEET;
    return this.allLabels().slice(ini, ini + this.PER_SHEET);
  });
  prevSheet(): void { this.sheetPage.set(Math.max(1, this.sheetPageShown() - 1)); }
  nextSheet(): void { this.sheetPage.set(Math.min(this.totalSheets(), this.sheetPageShown() + 1)); }

  msgIcon(kind: Msg['kind']): string {
    return kind === 'error' ? 'pi-exclamation-triangle'
      : kind === 'warn' ? 'pi-exclamation-circle'
      : kind === 'ok' ? 'pi-check-circle'
      : 'pi-info-circle';
  }

  private httpMsg(what: string, e: any): string {
    const s = e?.status;
    if (s === 404) return `${what}: el endpoint /store/labels no existe en el servidor (¿API sin reiniciar/desplegar?).`;
    if (s === 401 || s === 403) return `${what}: sin permiso (STORE_LIVE_VER) o sesión vencida.`;
    return `${what}: error ${s || ''} — ${e?.error?.message || e?.message || 'desconocido'}`;
  }

  searchAc(e: AutoCompleteCompleteEvent): void {
    this.acQuery.set(e.query ?? '');
  }

  onPick(e: AutoCompleteSelectEvent): void {
    const h = e.value as SearchHit;
    this.acSelected = null;
    this.acQuery.set(null);
    this.msg.set(null);
    const code = h.sku || h.barcode;
    if (!code) { this.msg.set({ text: 'El producto no tiene SKU ni código de barras.', kind: 'warn' }); return; }
    const suc = this.plazaOAviso();
    if (!suc) return;
    this.svc.resolve([code], suc).subscribe({
      next: (r) => {
        this.lastFreshness.set(r.freshness ?? null);
        const { added, skipped, skippedModels, leftover } = this.pushLabels(r.labels, r.freshness ?? null);
        if (!added) {
          this.msg.set({
            text: leftover.length ? this.topeMsg()
              : skipped.length
                ? `"${h.name}" ${this.motivoSinPrecio(skippedModels[0])}`
                : `No se pudo agregar "${h.name}" (sin datos de etiqueta).`,
            kind: 'warn',
          });
        }
      },
      error: (err) => this.msg.set({ text: this.httpMsg('Agregar', err), kind: 'error' }),
    });
  }

  /**
   * F-Scan — escáner/pistola: al Enter (terminador del escáner) resuelve el código y lo agrega
   * automáticamente, sin clic. `resolve` acepta SKU (5 díg) o código de barras (8/12/13) indistinto,
   * así que no hace falta ramificar por longitud. Limpia y re-enfoca para el siguiente escaneo.
   */
  onScan(raw: string): void {
    const code = (raw || '').trim();
    if (!code) { this.focusScan(); return; }
    this.msg.set(null);
    const suc = this.plazaOAviso();
    if (!suc) { this.focusScan(); return; }
    this.svc.resolve([code], suc).subscribe({
      next: (r) => {
        this.lastFreshness.set(r.freshness ?? null);
        const { added, skipped, skippedModels, leftover } = this.pushLabels(r.labels, r.freshness ?? null);
        if (added) {
          this.msg.set({ text: `Agregado: ${r.labels.find((l) => this.usable(l))?.name ?? code}`, kind: 'ok' });
        } else if (leftover.length) {
          this.msg.set({ text: this.topeMsg(), kind: 'warn' });
        } else if (skipped.length) {
          this.msg.set({ text: `${skipped[0]}: ${this.motivoSinPrecio(skippedModels[0])}`, kind: 'warn' });
        } else {
          this.msg.set({ text: `No encontrado: ${code}`, kind: 'warn' });
        }
        this.focusScan();
      },
      error: (e) => { this.msg.set({ text: this.httpMsg('Escaneo', e), kind: 'error' }); this.focusScan(); },
    });
  }

  private focusScan(): void {
    setTimeout(() => this.scanInput?.nativeElement.focus(), 0);
  }

  /**
   * `[ETQ-CAMBIOS.8]` Aplica lo que se confirmó en «Cambios de precio» a lo que ACABA de resolverse.
   *
   * `pieza` / `paquete` / `caja` ponen esa presentación en grande y quitan «Otras presentaciones»
   * (la persona pidió ese precio, no los tres); `todos` no toca nada. Un producto que no tiene
   * esa presentación conserva su precio grande de siempre y se DICE — la alternativa era
   * imprimirle otra cosa sin avisar.
   */
  private aplicarModo(modo: ModoPrecio | undefined, modelos: LabelModel[]): string[] {
    if (!modo || modo === 'todos') return [];
    const sinEsa: string[] = [];
    const porId = new Map(modelos.map((m) => [m.product_id, m]));
    let aplicados = 0;
    this.queue.update((q) => q.map((it) => {
      const m = porId.get(it.model.product_id);
      if (!m) return it;
      const unidad = unidadDeModo(m.presentaciones, modo);
      if (!unidad) { sinEsa.push(m.sku || m.name); return it; }
      aplicados++;
      return { ...it, hero: unidad };
    }));
    // Si a NINGÚN producto le tocó la presentación pedida, no se le quita nada a la etiqueta: sólo
    // se avisa. Quitar «Otras presentaciones» sin haber puesto lo pedido dejaba al producto con
    // menos información y sin lo que se había elegido.
    if (aplicados > 0) this.sections.update((s) => s.filter((x) => x !== 'presentaciones'));
    return sinEsa;
  }

  addBulk(modo?: ModoPrecio): void {
    const codes = this.bulk().split(/[\s,;]+/).map((c) => c.trim()).filter(Boolean);
    if (!codes.length) return;
    const suc = this.plazaOAviso();
    if (!suc) return;
    this.loading.set(true);
    this.msg.set(null);
    this.svc.resolve(codes, suc).subscribe({
      next: (r) => {
        this.lastFreshness.set(r.freshness ?? null);
        const { added, skipped, skippedModels, leftover } = this.pushLabels(r.labels, r.freshness ?? null);
        const sinEsa = this.aplicarModo(modo, r.labels);
        this.notFound.set(r.not_found || []);
        const nf = r.not_found?.length || 0;
        let text = `Agregados ${added}`;
        if (skipped.length) {
          // [ETQ-ESTADO.1] Lo que no existe en el ERP se separa de lo que existe sin precio: se
          // arreglan en lugares distintos y la lista dice cuales son, no solo cuantos.
          const noExiste = skippedModels.filter((m) => m.erp_estado === 'no_existe_en_erp' || m.erp_estado === 'no_existe_en_plaza');
          // [ETQ-PROMO.1] Las promociones de Kepler no son un producto sin precio: no hay nada que arreglar.
          const promos = skippedModels.filter((m) => m.erp_estado === 'codigo_simbolico');
          const resto = skippedModels.length - noExiste.length - promos.length;
          if (noExiste.length) text += ` · no existen en Kepler ${noExiste.length} (${noExiste.map((m) => m.sku || m.name).join(', ')})`;
          if (promos.length) text += ` · promociones de Kepler, no llevan etiqueta ${promos.length} (${promos.map((m) => m.sku || m.name).join(', ')})`;
          if (resto) text += ` · sin precio ${resto}`;
        }
        if (nf) text += ` · no encontrados ${nf}`;
        if (leftover.length) text += ` · ${leftover.length} fuera por el tope de ${this.MAX_LABELS} etiquetas (siguen en la lista)`;
        if (modo && modo !== 'todos') {
          text += ` · precio en grande: ${modo}`;
          if (sinEsa.length) text += ` · sin ${modo} (salen con su precio de siempre): ${sinEsa.join(', ')}`;
        }
        this.msg.set({ text, kind: (skipped.length || nf || leftover.length || sinEsa.length) ? 'warn' : 'ok' });
        // Lo que no cupo se queda en el textarea: se imprime esta cola y se vuelve a cargar.
        this.bulk.set(leftover.join('\n'));
        this.loading.set(false);
      },
      error: (e) => { this.msg.set({ text: this.httpMsg('Carga masiva', e), kind: 'error' }); this.loading.set(false); },
    });
  }

  /**
   * Agrega a la cola SOLO productos con dato de precio usable. Los que no tienen (ej. SKU-less
   * sin fila en Kepler, como "OJILOCOS…") se omiten y se devuelven en `skipped` para avisar —
   * antes se agregaba una etiqueta vacía ($0, sin código, sin tiers) = "no muestra info".
   */
  private pushLabels(labels: LabelModel[], freshness: Freshness | null): { added: number; skipped: string[]; skippedModels: LabelModel[]; leftover: string[] } {
    const q = [...this.queue()];
    const skipped: string[] = [];
    const skippedModels: LabelModel[] = [];
    // Lo que no entró por el tope, por su código: vuelve al textarea (ver addBulk).
    const leftover: string[] = [];
    let total = q.reduce((s, it) => s + it.copies, 0);
    let added = 0;
    for (const m of labels) {
      if (!this.usable(m)) { skipped.push(m.name); skippedModels.push(m); continue; }
      if (total >= this.MAX_LABELS) { leftover.push(m.code || m.sku || m.name); continue; }
      const existing = q.find((it) => it.model.product_id === m.product_id);
      // Re-escaneado: se queda con el modelo y la frescura de ESTE resolve, que es el más reciente.
      // Antes sólo sumaba la copia y la cola seguía cargando el precio de la primera vez.
      if (existing) { existing.copies += 1; existing.model = m; existing.freshness = freshness; }
      else q.push({ model: m, copies: 1, hero: this.defaultHero(m), freshness });
      total++;
      added++;
    }
    this.queue.set(q);
    return { added, skipped, skippedModels, leftover };
  }

  /**
   * [ETQ-ESTADO.1] Por que un producto no se puede etiquetar, dicho para quien tiene que arreglarlo.
   *
   * Antes los tres casos decian "sin precio en Kepler" y mandaban a buscar un precio en 0 aunque el
   * producto ni existiera en el ERP (SKU 78180, que paso a granel). Sin estado del servidor (API
   * vieja, o sin tienda) cae al mensaje generico de siempre.
   */
  private motivoSinPrecio(m: LabelModel): string {
    const suc = this.sucursal() ?? '';
    switch (m.erp_estado) {
      case 'no_existe_en_erp':
        return 'no existe en Kepler (en ninguna tienda): hay que darlo de alta en Kepler con su precio → no se puede etiquetar.';
      case 'no_existe_en_plaza':
        return `existe en Kepler pero no en la tienda ${suc}: hay que darlo de alta ahí → no se puede etiquetar.`;
      case 'sin_precio':
        return `está en Kepler pero con precio 0 en la tienda ${suc}: hay que ponerle precio en Kepler → no se puede etiquetar.`;
      case 'codigo_simbolico':
        return 'es un código de promoción o ajuste de Kepler (a $0.01), no un producto: no lleva etiqueta y no hay que ponerle precio.';
      default:
        return 'sin precio en Kepler → no se puede etiquetar.';
    }
  }

  private topeMsg(): string {
    return `Tope de ${this.MAX_LABELS} etiquetas (${this.MAX_SHEETS} hojas) por impresión — imprime esta cola antes de agregar más.`;
  }

  // ── Precio grande dinámico por ticket ──────────────────────────────
  private n(v: number | null | undefined): number { return typeof v === 'number' && isFinite(v) ? v : 0; }

  /** Un producto es "usable" para etiqueta si tiene AL MENOS un precio (pieza/paquete/caja). */
  private usable(m: LabelModel): boolean {
    return this.n(m.piece_price) > 0 || this.n(m.pack_price) > 0 || this.n(m.box_price) > 0;
  }

  /**
   * Hero por default.
   *
   * ⚠️ **El escaneo decide MUCHO menos de lo que este método parecía decir.** Tenía una tercera
   * rama —"si se escaneó la base / PAQ / PZA / KG → pieza"— que sostenía la idea de que el
   * escaneo mandaba siempre. Medido sobre las **8,080 combinaciones (barcode × producto)** de
   * prod: **borrarla produce 0 diferencias**. Era un prefijo exacto de la cascada de abajo, o
   * sea código muerto que hacía creer que el escaneo elegía cuando en realidad elegía la
   * cascada. Se borró para que la regla verdadera quede a la vista.
   *
   * Lo que el escaneo decide de verdad son dos ASCENSOS, y sólo suman 1,004 de 8,080:
   *   · CJA con precio de caja      → caja      (686)
   *   · PAQ con base menor y precio → paquete   (318)
   * Todo lo demás —**6,890 de 8,080 (85%)**— sale de `piece_price > 0 → pieza`, que NO es el
   * escaneo: es el default. Y ojo con el nombre: el hero `pieza` imprime el **precio BASE** con
   * la palabra de la unidad base, así que en los 73.5% con `unit_base=PAQ` la etiqueta dice
   * "Precio por paquete" — el `pieza` es un nombre interno, no lo que se imprime.
   *
   * ⚠️ Y el supuesto del feedback del 2026-08-25 ("cada unidad tiene su código, el usuario NO
   * debe elegir") **no se cumple**: medido, **10,771 de 11,506 SKUs (93.6%) tienen registrada
   * UNA sola unidad**, así que el escaneo casi nunca puede expresar una elección — refleja lo
   * que casualmente esté cargado en `catalog.product_barcodes`.
   */
  private defaultHero(m: LabelModel): HeroKey {
    const ps = (m.presentaciones ?? []).filter((p) => this.n(p.precio_lista) > 0);
    if (!ps.length) return '';
    // Lo que se escaneó manda: el código de la caja imprime la caja.
    const su = (m.scanned_unit || '').trim().toUpperCase();
    if (su) {
      const hit = ps.find((p) => String(p.unidad).toUpperCase() === su);
      if (hit) return String(hit.unidad);
    }
    // El granel se anuncia por kilo — es la convención del anaquel, no una deducción.
    if (m.sold_by_kg) {
      const kg = ps.find((p) => String(p.unidad).toUpperCase() === 'KG');
      if (kg) return String(kg.unidad);
    }
    return String((ps.find((p) => p.origen === 'base') ?? ps[0]).unidad);
  }

  /**
   * `[ETQ-PRES.4]` Opciones de precio grande — **una por presentación que el ERP publique**.
   *
   * ⛔ Esto armaba como mucho TRES opciones leyendo `piece_price` / `pack_price` / `box_price`.
   * Medido en el `18022` (plaza 01): el ERP tiene cargadas la bolsa de 500 g a $57.88, el kilo a
   * $115.74 y la cubeta de 25 kg a $2,339.76, y el selector ofrecía **una sola** —"Pieza
   * $57.88"—, porque las otras dos no caben en ninguno de los tres cajones. No era que faltara
   * el dato: era que no había dónde ponerlo.
   *
   * La etiqueta del `18022` sale ahora con sus tres unidades, y el "25 kg" queda pegado a los
   * $2,339.76 de la cubeta, que es de quien era ese peso desde el principio.
   */
  /**
   * `[ETQ-PRES.4]` Cuántas presentaciones NO caben en el papel con este hero.
   *
   * `[ETQ-OFERTA.1]` Se le PREGUNTA a la etiqueta (`renglonesOcultos` de una instancia sin vista),
   * en vez de replicar `renglones` + `recortar` acá. La réplica era una segunda implementación de la
   * misma regla y se había separado: no sabía de la oferta, así que no contaba lo que el tope de la
   * oferta oculta y sí contaba el mayoreo del hero que la oferta ya consume (el 06001 de Morelia
   * Abastos decía «1 no entra» sin que se hubiera recortado nada). La instancia no toca el DOM: los
   * observadores y los ajustes nacen en `ngAfterViewInit`, que acá no corre. Una por (modelo, hero,
   * secciones), guardada mientras viva el modelo.
   */
  private readonly ocultosCache = new WeakMap<LabelModel, Map<string, AvisoFuera | null>>();
  ocultos(m: LabelModel, hero: HeroKey): AvisoFuera | null {
    const show = this.showMap();
    const clave = `${hero ?? ''}|${+show.presentaciones}${+show.mayoreo}${+show.barcode}`;
    let porModelo = this.ocultosCache.get(m);
    if (!porModelo) { porModelo = new Map(); this.ocultosCache.set(m, porModelo); }
    const visto = porModelo.get(clave);
    if (visto !== undefined) return visto;
    const etq = runInInjectionContext(this.injector, () => new LabelComponent());
    etq.model = m; etq.hero = hero; etq.show = show;
    const aviso = avisoFuera(etq.renglonesFuera);
    porModelo.set(clave, aviso);
    return aviso;
  }

  heroOptions(m: LabelModel): { value: HeroKey; label: string }[] {
    const fmt = (v: number) => '$' + v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (m.presentaciones ?? [])
      .filter((p) => this.n(p.precio_lista) > 0)
      .map((p) => {
        const leg = unidadLegible(p.unidad);
        const nombre = leg.singular.charAt(0).toUpperCase() + leg.singular.slice(1);
        // El contenido va en la opción porque es lo que distingue dos unidades del mismo
        // producto: "Caja" y "Cubeta" se parecen; "Caja 12 kg" y "Cubeta 25 kg" no.
        //
        // ⚠️ …salvo cuando el rótulo YA ES el contenido. En una base de gramaje (`500`, `250`,
        // `400` — 1,027 pares en prod) `unidadLegible` devuelve "500 g" y el contenido derivado
        // es "500 g", así que el selector decía **"500 g · 500 g $57.88"**. Repetir un dato no lo
        // hace más claro: lo hace parecer dos.
        // `[ETQ-CAJA.1]` Lo mismo que imprime la etiqueta: «Caja · 15 paquetes», no un peso del nombre.
        const det = cuantasTrae(p, m.presentaciones ?? []);
        const cont = det && det !== leg.singular ? ` · ${det}` : '';
        return { value: String(p.unidad) as HeroKey, label: `${nombre}${cont} ${fmt(this.n(p.precio_lista))}` };
      });
  }

  setHero(i: number, hero: HeroKey): void {
    const q = [...this.queue()];
    q[i] = { ...q[i], hero };
    this.queue.set(q);
  }

  /** Copias que puede llevar el ítem `i` sin que la cola pase del tope (también es el `[max]` del control). */
  maxCopies(i: number): number {
    const otros = this.queue().reduce((s, it, idx) => s + (idx === i ? 0 : it.copies), 0);
    return Math.max(1, this.MAX_LABELS - otros);
  }

  setCopies(i: number, val: number): void {
    const q = [...this.queue()];
    const pedidas = Math.max(1, Math.floor(Number(val) || 1));
    // El tope también entra por acá: las copias no multiplican la cola más allá del máximo.
    q[i] = { ...q[i], copies: Math.min(this.maxCopies(i), pedidas) };
    this.queue.set(q);
  }
  remove(i: number): void { this.queue.set(this.queue().filter((_, idx) => idx !== i)); }
  clearQueue(): void { this.queue.set([]); this.notFound.set([]); this.msg.set(null); this.lastFreshness.set(null); this.sheetPage.set(1); }

  /** Expande la cola a una etiqueta por copia (cargando el hero por ticket). */
  private expanded(): SheetLabel[] { return this.allLabels(); }

  /**
   * Renderiza la hoja fuera de pantalla, luego imprime en un iframe aislado (Carta horizontal).
   *
   * Dos cosas que NO se hacen de golpe: (1) la hoja oculta se arma POR HOJAS cediendo el hilo,
   * porque 300 etiquetas en un solo pase de Angular congelaban la pantalla sin que el botón
   * alcanzara a decir "Preparando…"; (2) se espera a que cada etiqueta MARQUE que ya se midió
   * con la tipografía definitiva (`data-etq-settled`), en vez de los 500 ms fijos que había: la
   * fuente puede tardar hasta 3 s en quedar usable y el clon al iframe viaja con los tamaños ya
   * inline, así que en un equipo frío se imprimía el número medido con la fallback — el mismo
   * defecto que `label.component` cerró en pantalla, abierto en el papel.
   */
  async print(): Promise<void> {
    const all = this.expanded();
    if (!all.length || this.printing()) return;
    // `[ETQ-FUENTE.1]` El botón ya está deshabilitado, pero esto no es redundante: `print()` es
    // público y la barra de acciones se toca desde el teclado y desde la vista de hoja. Un freno
    // que sólo vive en un `[disabled]` es un freno que se salta sin querer.
    const bloqueo = this.bloqueoTipografia();
    if (bloqueo) { this.msg.set({ kind: 'error', text: bloqueo }); return; }
    this.msg.set(null);
    this.printing.set(true);
    this.printProgress.set(0);
    this.printLabels.set([]);
    for (let i = 0; i < all.length; i += this.PER_SHEET) {
      this.printLabels.update((cur) => [...cur, ...all.slice(i, i + this.PER_SHEET)]);
      this.printProgress.set(Math.min(all.length, i + this.PER_SHEET));
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    const listas = await this.waitForSettled(all.length);
    // Se imprime igual (el operador decide), pero se DICE: un tope que gana en silencio es
    // exactamente el falso verde que esta espera vino a quitar.
    const avisos: string[] = [];
    if (listas < all.length) avisos.push(`${all.length - listas} etiqueta(s) no terminaron de ajustarse a tiempo`);
    // [ET.6] Y lo que la etiqueta DECLARA después de medir: si algún precio quedó desbordado
    // pese a los ajustes, se cuenta y se dice antes de mandar a la impresora.
    const desbordadas = this.printSheet?.nativeElement.querySelectorAll('.etq-label[data-etq-fit="overflow"]').length ?? 0;
    if (desbordadas) avisos.push(`${desbordadas} etiqueta(s) quedaron con el precio desbordado`);
    if (avisos.length) this.msg.set({ text: `${avisos.join(' y ')} — revisa la impresión antes de pegarlas.`, kind: 'warn' });
    this.printIsolated();
  }

  /**
   * Espera a que `n` etiquetas de la hoja oculta lleven la marca `data-etq-settled` (medidas ya
   * con la fuente definitiva). Tope de 8 s por si algo nunca marca; devuelve cuántas alcanzaron.
   */
  private async waitForSettled(n: number): Promise<number> {
    await FUENTES_USABLES;
    const limite = Date.now() + 8000;
    for (;;) {
      const listas = this.printSheet?.nativeElement.querySelectorAll('.etq-label[data-etq-settled]').length ?? 0;
      if (listas >= n || Date.now() > limite) return listas;
      await new Promise<void>((r) => setTimeout(r, 40));
    }
  }

  private printIsolated(): void {
    const sheet = document.querySelector('.etqp-print') as HTMLElement | null;
    if (!sheet || !sheet.innerHTML.trim()) { this.finishPrint(); return; }

    // Red de seguridad para tablets: copia de la hoja colgada del <body> (ver la nota de
    // `.etqp-print-fallback` en los estilos). Si el navegador ignora el iframe e imprime el
    // documento principal, esto es lo único que sale. Los barcodes son <svg>, así que el
    // clon por innerHTML los conserva.
    const fallback = document.createElement('div');
    fallback.className = 'etqp-print-fallback';
    fallback.setAttribute('aria-hidden', 'true');
    fallback.innerHTML = sheet.innerHTML;
    document.body.appendChild(fallback);
    document.body.classList.add('etqp-printing');

    // Si algo apagó la clase entre medio, el navegador nos avisa justo antes de imprimir.
    const rearm = () => { if (document.body.contains(fallback)) document.body.classList.add('etqp-printing'); };
    window.addEventListener('beforeprint', rearm);

    // Clona TODOS los estilos del documento (incluye los estilos del componente etiqueta + fuente Baloo).
    const styles = Array.from(document.querySelectorAll('head style, head link[rel="stylesheet"]'))
      .map((n) => n.outerHTML).join('\n');
    // `[ETQ-FUENTE.3]` El <base> del documento viaja con los estilos. En prod la hoja global se enlaza RELATIVA
    // (`styles-XXXX.css`) y la resuelve `<base href="/">`; el iframe escrito con doc.write toma la URL de la
    // página (`/tienda/etiquetas`), así que sin <base> la pedía en `/tienda/styles-XXXX.css` → 404, y el
    // papel salía SIN las @font-face de la etiqueta (el código cortado de la NUTELLA 42089).
    const base = `<base href="${document.baseURI.replace(/"/g, '&quot;')}">`;

    // Papel del camino de respaldo. Va en un <style> temporal y no en los estilos del componente
    // porque `@page` no se puede acotar por selector: dejarlo fijo le cambiaría el tamaño de hoja
    // a cualquier otra impresión de la app después de visitar esta pantalla. Se agrega DESPUÉS de
    // clonar los estilos para no duplicar el @page que el iframe ya declara por su cuenta.
    const pageStyle = document.createElement('style');
    pageStyle.id = 'etqp-print-page';
    pageStyle.textContent = '@page { size: letter landscape; margin: 8mm; }';
    document.head.appendChild(pageStyle);

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    const win = iframe.contentWindow;
    const dropFallback = () => {
      window.removeEventListener('beforeprint', rearm);
      document.body.classList.remove('etqp-printing');
      fallback.remove();
      pageStyle.remove();
    };
    if (!doc || !win) { dropFallback(); iframe.remove(); this.finishPrint(); return; }

    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8">${base}${styles}
      <style>
        @page { size:letter landscape; margin:8mm; }
        /* Reset height/overflow del styles.css global clonado: html,body{height:100%} en impresión
           = una hoja completa; con el margen del @page el body desborda ~16mm → 2ª hoja en blanco
           en cada impresión. height:auto lo colapsa al contenido. !important gana al clon. */
        html,body{ margin:0 !important; padding:0 !important; background:#fff;
                   height:auto !important; min-height:0 !important; width:auto !important; overflow:visible !important; }
        *{ -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
        /* Carta horizontal: 2 etiquetas por fila (aprovecha el ancho); se paginan solas y no se parten. */
        body{ text-align:center; font-size:0; }
        app-label{ display:inline-block; vertical-align:top; break-inside:avoid; page-break-inside:avoid; margin:2mm; }
        /* Esquinas rectas + línea de recorte punteada por etiqueta. */
        app-label .etq-label{ border-radius:0 !important; outline:.3mm dashed #888; }
      </style></head><body>${sheet.innerHTML}</body></html>`);
    doc.close();

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener('afterprint', finish);
      dropFallback();
      iframe.remove();
      this.finishPrint();
    };
    win.addEventListener('afterprint', finish);
    // Si el navegador imprimió el documento principal en vez del iframe, el `afterprint`
    // llega a la ventana de arriba y no a la del iframe: sin esto el botón se quedaría
    // en "Preparando…" hasta el timeout de limpieza.
    window.addEventListener('afterprint', finish);
    const fire = () => { try { win.focus(); win.print(); } catch { finish(); } };
    // `[ETQ-FUENTE.2]` Se imprime SÓLO con las caras cargadas en el iframe. Los tamaños viajan inline,
    // medidos con Baloo 2 en la hoja oculta; si el papel sale con la de respaldo (1–8 % más ancha), el
    // `overflow:hidden` corta el final del renglón — así salió «Código: 4208…» en la NUTELLA 42089.
    // Antes bastaba `fonts.ready` + 150 ms, y medido en headless resuelve a 1 ms, antes de que la hoja
    // de estilos clonada declare ninguna cara.
    void this.fuentesDelIframe(doc).then((faltan) => {
      if (!faltan?.length) { setTimeout(fire, 150); return; }
      const nombres = faltan.map((s) => s.replace(/^[\d.]+mm /, '').replace(/['"]/g, '')).join(', ');
      this.msg.set({ kind: 'error', text: `No se imprimió: la hoja de impresión no alcanzó a cargar ${nombres}, `
        + 'y con la tipografía de respaldo el código y los montos salen cortados. Vuelve a dar Imprimir; '
        + 'si se repite, recarga la página con Ctrl+F5.' });
      finish();
    });
    // Fallback de limpieza si nunca llega afterprint (ej. usuario deja el diálogo abierto).
    setTimeout(finish, 120000);
  }

  /**
   * `[ETQ-FUENTE.2]` Espera a que el iframe tenga sus hojas de estilo y sus TRES caras cargadas, con
   * tope de 8 s. Devuelve las que faltan (vacío = listo) o `null` si el navegador no deja preguntar:
   * ahí se imprime igual, con la misma política que `bloqueoTipografia` (no saber no frena).
   */
  private async fuentesDelIframe(doc: Document): Promise<string[] | null> {
    const limite = Date.now() + 8000;
    const links = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
    await Promise.all(links.map((l) => (l.sheet ? Promise.resolve() : new Promise<void>((ok) => {
      l.addEventListener('load', () => ok(), { once: true });
      l.addEventListener('error', () => ok(), { once: true });
      setTimeout(ok, Math.max(0, limite - Date.now()));
    }))));
    const f: any = (doc as any).fonts;
    if (!f?.load) return familiasFaltantes(doc);
    await Promise.all(FUENTES_SPECS.map((s) => f.load(s).catch(() => undefined)));
    for (;;) {
      const faltan = familiasFaltantes(doc);
      if (faltan === null || faltan.length === 0 || Date.now() > limite) return faltan;
      await new Promise<void>((r) => setTimeout(r, 60));
    }
  }

  private finishPrint(): void {
    this.printing.set(false);
    this.printProgress.set(0);
    this.printLabels.set([]);
  }
}
