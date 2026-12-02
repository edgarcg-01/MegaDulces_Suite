import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { TableModule } from 'primeng/table';
import type {
  DiferenciaDeProducto,
  EstadoDeHallazgo,
  FilaPorGrupo,
  FilaPorUbicacion,
  Hallazgo,
  HallazgoDto,
  IndicadorICR,
  InformeDelInventario,
  PapelDeFirma,
} from '@megadulces/contracts';
import { ROTULO_DE_PAPEL } from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { InventoryTrailComponent } from '../components/inventory-trail.component';
import {
  ICONO_SEMAFORO,
  SECCIONES_DEL_INFORME,
  TEXTO_SEMAFORO,
  barrasDelPuente,
  leerImporte,
  numero,
  pesos,
  pesosConSigno,
  pintar,
  porciento,
  renglonesDeFirma,
  valorDe,
  type CifraPintada,
} from './comercial-inventory-informe-final.logic';

/**
 * `[ICR.Z.K]` **Informe de inventario físico total** — `GET commercial/inventory/counts/:id/informe`.
 * Ruta `…/inventory/sessions/:id/informe` (SUPERVISAR). Para Dirección General (decide) y Prevención (investiga).
 *
 * Las cinco preguntas (skill `diseno` §0b), por escrito:
 *  1. **Qué ve y en qué orden:** el resumen ejecutivo en la primera pantalla — tres frases que dicen la
 *     conclusión, seis cifras con su base, el semáforo de controles, lo que se le pide a Dirección y las tres
 *     acciones con dueño —; después las secciones 2–9 y los anexos, en el orden del anexo del informe.
 *     Primario = la diferencia neta; secundario = la bruta y lo explicado; terciario = universos y controles.
 *  2. **Qué no ve:** el universo de cada cifra va en letra chica debajo, no en el número; el detalle por
 *     producto vive en el anexo; el rastro sólo al abrir un producto.
 *  3. **Accesibilidad:** índice a la izquierda en escritorio y arriba en tableta (cada sección a un clic,
 *     la actual marcada); cada producto abre su rastro con su botón (teclado); el estado del semáforo
 *     también en palabras (nunca sólo color); versión imprimible con lo mismo que la pantalla.
 *  4. **Ligas:** el folio abre su detalle; el ajuste abre «Ajuste y exportación a Kepler»; el rastro nombra
 *     cada documento de Kepler por su folio.
 *  5. **¿Le toca?:** supervisor, capitán y dirección (`COMMERCIAL_INVENTORY_SUPERVISAR`); quien cuenta el
 *     folio no lo ve (`NoContadorDelFolioGuard`).
 *
 * ⛔ Lo no medido dice «No medido» y su motivo, nunca $0 ni verde. Todo monto es a costo sin IVA (la venta,
 *    «sin impuestos»). Una versión firmada no se edita: se abre la siguiente diciendo qué cambia.
 */
@Component({
  selector: 'app-comercial-inventory-informe-final',
  standalone: true,
  imports: [
    DatePipe, NgTemplateOutlet, FormsModule, RouterModule, ButtonModule, DialogModule, InputTextModule, TextareaModule, SelectModule, DatePickerModule, TagModule, TableModule, MetricStripComponent,
    LoadStateComponent, FreshnessPillComponent, SucursalPipe, ContextHelpComponent, InventoryTrailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page inf">
      <header class="surf-page-head inf-head">
        <div>
          <a [routerLink]="['..']" class="inf-volver no-print"><i class="pi pi-arrow-left" aria-hidden="true"></i> Detalle del folio</a>
          <p class="inf-clasif">Confidencial</p>
          <h1 class="inf-titulo">{{ informe()?.portada?.titulo || 'Informe de inventario físico total' }} <app-context-help class="no-print" topic="comercial-inventory-informe" label="Cómo leer el informe" /></h1>
          @if (informe(); as i) {
            <p class="inf-meta">
              Folio <b>{{ i.portada.folio || '—' }}</b> · {{ i.portada.sucursal | sucursal }} ·
              {{ i.portada.estado }} · versión {{ i.portada.version }}
              @if (i.version.medido) { ({{ textoVersion(i) }}) }
            </p>
            <p class="inf-meta">Corte: {{ i.portada.corte_en ? (i.portada.corte_en | date: 'd MMM y, HH:mm' : 'America/Mexico_City') : 'sin hora de corte' }}
              @if (i.portada.corte_origen === 'apertura') { <span>(es la apertura del folio: no tiene hora de corte propia)</span> }
              · {{ i.portada.metodo }}</p>
            <p class="inf-meta">Distribución: {{ i.portada.distribucion.join(' · ') }}</p>
          }
        </div>
        <div class="inf-acciones no-print">
          @if (informe()?.lectura?.ok) { <app-freshness-pill measures="fetch" [since]="leidoEn()" label="Leído" /> }
          <p-button label="Imprimir o PDF" icon="pi pi-print" [outlined]="true" (onClick)="imprimir()" />
          @if (puedeFirmar()) { <p-button label="Firmar" icon="pi pi-pen-to-square" (onClick)="abrirFirma()" /> }
          @if (puedeNuevaVersion()) { <p-button label="Abrir versión nueva" icon="pi pi-copy" [outlined]="true" (onClick)="dlgVersion.set(true)" /> }
        </div>
      </header>

      <app-load-state [loading]="cargando() && !informe()" [error]="error()" [skeletonRows]="8"
                      errorTitle="No se pudo leer el informe" (retry)="cargar()">
        @if (informe(); as i) {
          @if (i.version.medido && i.version.valor.difiere_de_lo_firmado) {
            <p class="inf-aviso" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              Esto es lo que se firmó en la versión {{ i.version.valor.version }}. Los datos del folio cambiaron después:
              para que el informe los refleje, abra la versión {{ i.version.valor.version + 1 }} y diga qué cambia.</p>
          }
          <div class="inf-layout">
            <nav class="inf-indice no-print" aria-label="Secciones del informe">
              <ol>
                @for (s of secciones; track s.id) {
                  <li><a [href]="'#' + s.id" [class.is-current]="actual() === s.id" [attr.aria-current]="actual() === s.id ? 'true' : null"
                         (click)="ir($event, s.id)">{{ s.titulo }}</a></li>
                }
              </ol>
            </nav>

            <div class="inf-cuerpo">
              <!-- 1 · Resumen ejecutivo -->
              <section id="inf-resumen" tabindex="-1" class="inf-sec inf-resumen" aria-labelledby="h-resumen">
                <h2 id="h-resumen">1 · Resumen ejecutivo</h2>
                <ul class="inf-conclusion">@for (c of i.resumen.conclusion; track $index) { <li>{{ c }}</li> }</ul>
                <app-metric-strip [items]="cifrasStrip()" ariaLabel="Las seis cifras del inventario" />
                <h3>Controles</h3>
                <ul class="inf-semaforo">
                  @for (s of i.resumen.semaforo; track s.control) {
                    <li [class]="'inf-sem inf-sem-' + s.estado">
                      <i [class]="icono[s.estado]" aria-hidden="true"></i>
                      <b>{{ s.control }}:</b> <span class="inf-sem-e">{{ textoSem[s.estado] }}</span> — {{ s.texto }}
                    </li>
                  }
                </ul>
                <div class="inf-cols">
                  <div>
                    <h3>Lo que se le pide a Dirección</h3>
                    @if (i.resumen.pedidos_a_direccion.length) {
                      <ul class="inf-lista">@for (p of i.resumen.pedidos_a_direccion; track $index) { <li>{{ p }}</li> }</ul>
                    } @else { <p class="inf-nota">Nada pendiente de Dirección.</p> }
                    @if (i.version.medido && i.version.valor.faltan.includes('direccion_general')) {
                      <p class="inf-nota">Falta la firma de enterado de Dirección General.</p>
                    }
                  </div>
                  <div>
                    <h3>Las tres acciones principales</h3>
                    @if (i.resumen.acciones_principales.medido) {
                      <ol class="inf-lista">
                        @for (h of i.resumen.acciones_principales.valor; track h.id) {
                          <li><b>{{ h.hallazgo }}</b> — {{ h.accion || 'sin acción escrita' }} · dueño: {{ h.dueno || 'sin dueño' }} · para: {{ h.fecha_compromiso || 'sin fecha' }}</li>
                        }
                      </ol>
                    } @else { <p class="inf-nm-b">No medido: {{ i.resumen.acciones_principales.motivo }}.</p> }
                  </div>
                </div>
              </section>

              <!-- 2 · Alcance y método -->
              <section id="inf-alcance" tabindex="-1" class="inf-sec" aria-labelledby="h-alcance">
                <h2 id="h-alcance">2 · Alcance y método</h2>
                <p class="inf-concl">{{ i.alcance.conclusion }}</p>
                <dl class="inf-dl">
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Ubicaciones cerradas', c: p(i.alcance.cobertura, fCobertura) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Productos del folio', c: p(i.alcance.renglones, fRenglones) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Equipo', c: p(i.alcance.equipo, fEquipo) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Traspasos en camino al corte', c: p(i.alcance.documentos_en_transito, fDocs) }" />
                </dl>
                <h3>Método</h3>
                <ul class="inf-lista">@for (m of i.alcance.metodo; track $index) { <li>{{ m }}</li> }</ul>
                <h3>Exclusiones declaradas</h3>
                @if (i.alcance.exclusiones.medido) {
                  <ul class="inf-lista">@for (e of i.alcance.exclusiones.valor; track e.tipo) { <li><b>{{ e.tipo }}:</b> {{ e.nota }}</li> }</ul>
                } @else { <p class="inf-nm-b">No medido: {{ i.alcance.exclusiones.motivo }}.</p> }
                <ng-container *ngTemplateOutlet="ubic; context: { ind: i.alcance.contado_fuera_del_ajuste, t: 'Contado y fuera del ajuste (ajeno y en tránsito)' }" />
              </section>

              <!-- 3 · Del libro al conteo -->
              <section id="inf-puente" tabindex="-1" class="inf-sec" aria-labelledby="h-puente">
                <h2 id="h-puente">3 · Del libro al conteo</h2>
                <p class="inf-concl">{{ i.libro_al_conteo.conclusion }}</p>
                @if (valorDe(i.libro_al_conteo.puente); as c) {
                  <p class="inf-nota">Cada barra es una causa, medida desde cero: a la izquierda lo que faltó, a la derecha lo que sobró. A costo sin IVA.</p>
                  <div class="inf-puente" role="list">
                    @for (b of barras(); track b.causa + b.tipo) {
                      <div class="inf-barra" role="listitem">
                        <span class="inf-barra-t">{{ b.causa }} <span class="inf-sub">({{ b.renglones }} {{ b.renglones === 1 ? 'producto' : 'productos' }})</span></span>
                        <span class="inf-barra-pista" aria-hidden="true">
                          <span class="inf-barra-mitad inf-izq">@if (b.tipo === 'faltante') { <span class="inf-barra-fill inf-falta" [style.width.%]="b.largo"></span> }</span>
                          <span class="inf-barra-mitad">@if (b.tipo === 'sobrante') { <span class="inf-barra-fill inf-sobra" [style.width.%]="b.largo"></span> }</span>
                        </span>
                        <span class="comm-num" [class.inf-neg]="b.valor < 0">{{ b.tipo === 'faltante' ? 'Faltó' : 'Sobró' }} {{ pesos(b.valor) }}</span>
                      </div>
                    }
                  </div>
                  <p class="inf-nota">Libro {{ pesos(c.libro_sin_iva) }} → contado {{ pesos(c.contado_sin_iva) }}, a costo sin IVA.</p>
                }
                @if (!i.libro_al_conteo.puente.medido) { <p class="inf-nm-b">No medido por completo: {{ i.libro_al_conteo.puente.motivo }}.</p> }
                <ng-container *ngTemplateOutlet="grupo; context: { ind: i.libro_al_conteo.por_departamento, t: 'Por departamento' }" />
                <ng-container *ngTemplateOutlet="grupo; context: { ind: i.libro_al_conteo.por_area, t: 'Por área (tienda o bodega)' }" />
              </section>

              <!-- 4 · Análisis de merma -->
              <section id="inf-merma" tabindex="-1" class="inf-sec" aria-labelledby="h-merma">
                <h2 id="h-merma">4 · Análisis de merma</h2>
                <p class="inf-concl">{{ i.merma.conclusion }}</p>
                <p class="inf-nota"><b>Merma conocida</b>: pérdida con causa probada (caducado, dañado, robo comprobado). <b>Merma desconocida</b>: lo que nadie pudo explicar; se declara con nombre y monto, sin repartirla entre robo y error. <b>Error administrativo</b>: papel o sistema, no mercancía perdida.</p>
                <ng-container *ngTemplateOutlet="grupo; context: { ind: i.merma.por_clase, t: 'Por clase de merma' }" />
                <ng-container *ngTemplateOutlet="ubic; context: { ind: i.merma.merma_conocida_por_ubicacion, t: 'Merma conocida contada en su ubicación (devoluciones, dañado, no vendible)' }" />
                <ng-container *ngTemplateOutlet="grupo; context: { ind: i.merma.desconocida_por_categoria, t: 'Merma desconocida por categoría' }" />
                <ng-container *ngTemplateOutlet="grupo; context: { ind: i.merma.desconocida_por_familia, t: 'Merma desconocida por familia (el mismo producto en otra presentación)' }" />
                <h3>Los 20 productos con más diferencia</h3>
                <ng-container *ngTemplateOutlet="productos; context: { ind: i.merma.top_20, pre: 'top' }" />
                <h3>Productos de riesgo</h3>
                <ng-container *ngTemplateOutlet="riesgo; context: { ind: i.merma.riesgo_alto_costo, t: 'Faltantes de alto costo' }" />
                <ng-container *ngTemplateOutlet="riesgo; context: { ind: i.merma.riesgo_faltante_repetido, t: 'Faltaron también en el inventario anterior' }" />
                <ng-container *ngTemplateOutlet="riesgo; context: { ind: i.merma.riesgo_sin_venta, t: 'Faltan y no se vendieron desde el inventario anterior' }" />
                <ng-container *ngTemplateOutlet="riesgo; context: { ind: i.merma.riesgo_tamano_chico, t: 'Alto valor y tamaño chico' }" />
                <ng-container *ngTemplateOutlet="grupo; context: { ind: i.merma.administrativos, t: 'Errores administrativos, por causa' }" />
                <h4>Códigos de promoción con existencia en Kepler: se corrigen en Kepler, no se cuentan</h4>
                @if (i.merma.promociones_con_existencia.medido) {
                  @if (i.merma.promociones_con_existencia.valor.length) {
                    <table class="inf-tabla"><thead><tr><th scope="col">Código</th><th scope="col">Promoción</th><th scope="col" class="comm-num">Existencia en Kepler (unidad base)</th></tr></thead>
                      <tbody>@for (r of i.merma.promociones_con_existencia.valor; track r.sku) { <tr><td>{{ r.sku }}</td><td>{{ r.nombre }}</td><td class="comm-num">{{ numero(r.existencia) }} ({{ r.unidad }})</td></tr> }</tbody></table>
                  } @else { <p class="inf-nota">Ningún código de promoción tiene existencia en Kepler.</p> }
                } @else { <p class="inf-nm-b">No medido: {{ i.merma.promociones_con_existencia.motivo }}.</p> }
                <h4>Códigos de barras por corregir en Kepler</h4>
                @if (i.merma.codigos_por_corregir.medido) {
                  <p class="inf-nota">Responsable: {{ i.merma.codigos_por_corregir.valor.responsable }}</p>
                  @if (i.merma.codigos_por_corregir.valor.codigos.length) {
                    <table class="inf-tabla inf-codigos">
                      <thead><tr><th scope="col">Código</th><th scope="col">Qué dice el catálogo</th><th scope="col">Lo que era</th><th scope="col" class="comm-num">Veces escaneado</th><th scope="col">Quién lo detectó</th></tr></thead>
                      <tbody>
                        @for (k of i.merma.codigos_por_corregir.valor.codigos; track k.barcode + (k.era.sku || '')) {
                          <tr>
                            <td class="comm-num">{{ k.barcode }}</td>
                            <td>{{ k.tipo === 'sin_ficha' ? 'No existe en Kepler' : 'Kepler lo reconoce como ' + nombresDe(k.reconoce_como) }}</td>
                            <td>Era {{ k.era.nombre || 'sin nombre' }}@if (k.era.sku) { <span class="inf-sub">SKU {{ k.era.sku }}</span> }</td>
                            <td class="comm-num">{{ k.veces }} {{ k.veces === 1 ? 'vez' : 'veces' }}</td>
                            <td>{{ quienesDe(k.quienes) }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  } @else { <p class="inf-nota inf-codigos-vacio">Ningún código de barras marcó otro producto.</p> }
                } @else { <p class="inf-nm-b">No medido: {{ i.merma.codigos_por_corregir.motivo }}.</p> }
              </section>

              <!-- 5 · Hallazgos y plan de acción -->
              <section id="inf-hallazgos" tabindex="-1" class="inf-sec" aria-labelledby="h-hallazgos">
                <div class="inf-sec-head">
                  <h2 id="h-hallazgos">5 · Hallazgos y plan de acción</h2>
                  @if (i.hallazgos.editable) { <p-button class="no-print" label="Registrar hallazgo" icon="pi pi-plus" [outlined]="true" (onClick)="abrirHallazgo(null)" /> }
                </div>
                <p class="inf-concl">{{ i.hallazgos.conclusion }}</p>
                @if (!i.hallazgos.editable && i.version.medido) {
                  <p class="inf-nota no-print">La versión {{ i.version.valor.version }} está firmada: los hallazgos no se cambian. Para cambiarlos, abra la versión {{ i.version.valor.version + 1 }}.</p>
                }
                @if (i.hallazgos.hallazgos.medido) {
                  @if (i.hallazgos.hallazgos.valor.length) {
                    <table class="inf-tabla inf-hallazgos">
                      <thead><tr><th scope="col">#</th><th scope="col">Hallazgo y evidencia</th><th scope="col" class="comm-num">Impacto a costo sin IVA</th><th scope="col">Causa raíz y acción</th><th scope="col">Dueño · fecha</th><th scope="col">Estado</th><th scope="col" class="no-print"><span class="sr-only">Editar</span></th></tr></thead>
                      <tbody>
                        @for (h of i.hallazgos.hallazgos.valor; track h.id) {
                          <tr>
                            <td class="comm-num">{{ h.numero }}</td>
                            <td><b>{{ h.hallazgo }}</b>@if (h.evidencia) { <span class="inf-sub">Evidencia: {{ h.evidencia }}</span> }</td>
                            <td class="comm-num" [class.inf-nm]="h.impacto_sin_iva == null">{{ h.impacto_sin_iva == null ? 'No medido' : pesos(h.impacto_sin_iva) }}</td>
                            <td>{{ h.causa_raiz || 'Sin causa raíz' }}<span class="inf-sub">{{ h.accion || 'Sin acción escrita' }}</span></td>
                            <td>{{ h.dueno || 'Sin dueño' }}<span class="inf-sub">{{ h.fecha_compromiso || 'sin fecha' }}</span></td>
                            <td><p-tag [value]="textoEstado[h.estado]" [severity]="h.estado === 'cerrado' ? 'success' : h.estado === 'en_proceso' ? 'info' : 'warn'" /></td>
                            <td class="no-print">@if (i.hallazgos.editable) { <p-button icon="pi pi-pencil" [text]="true" [rounded]="true" [ariaLabel]="'Editar hallazgo ' + h.numero" (onClick)="abrirHallazgo(h)" /> }</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  }
                } @else { <p class="inf-nm-b">No medido: {{ i.hallazgos.hallazgos.motivo }}.</p> }
                <h3>Expedientes de investigación abiertos desde este folio</h3>
                @if (i.hallazgos.expedientes.medido) {
                  @if (i.hallazgos.expedientes.valor.length) {
                    <table class="inf-tabla"><thead><tr><th scope="col">Expediente</th><th scope="col">Producto</th><th scope="col" class="comm-num">Valor a costo sin IVA</th><th scope="col">Estado</th></tr></thead>
                      <tbody>@for (e of i.hallazgos.expedientes.valor; track e.id) { <tr><td>{{ e.folio }}</td><td>{{ e.sku || '—' }}</td><td class="comm-num">{{ e.valor_sin_iva == null ? 'No medido' : pesos(e.valor_sin_iva) }}</td><td>{{ e.estado }}</td></tr> }</tbody></table>
                  } @else { <p class="inf-nota">Ningún expediente abierto desde este folio.</p> }
                } @else { <p class="inf-nm-b">No medido: {{ i.hallazgos.expedientes.motivo }}.</p> }
              </section>

              <!-- 6 · Calidad del conteo -->
              <section id="inf-calidad" tabindex="-1" class="inf-sec" aria-labelledby="h-calidad">
                <h2 id="h-calidad">6 · Calidad del conteo</h2>
                <p class="inf-concl">{{ i.calidad.conclusion }}</p>
                @if (i.calidad.tipos_cambiados_despues_del_corte.medido && i.calidad.tipos_cambiados_despues_del_corte.valor.length) {
                  <p class="inf-aviso" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                    {{ i.calidad.tipos_cambiados_despues_del_corte.valor.length }} ubicaciones cambiaron de tipo después del corte (cambia qué entra al ajuste):
                    @for (k of i.calidad.tipos_cambiados_despues_del_corte.valor; track k.codigo) { {{ k.codigo }} → {{ k.tipo }}; } el capitán las revisa antes de firmar.</p>
                }
                <dl class="inf-dl">
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Cobertura de ubicaciones', c: p(i.calidad.cobertura, fCobertura) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Muestras por zona', c: p(i.calidad.muestras, fMuestras) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Cambió entre la vuelta 1 y la 2', c: p(i.calidad.cambio_entre_vueltas, fCambio) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Recuentos con otra persona', c: p(i.calidad.recuentos, fRecuentos) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Pasan a cero', c: p(i.calidad.pasan_a_cero, fPasan) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Pasados a cero tras recuento', c: p(i.calidad.pasados_a_cero_tras_recuento, fRenglonesN) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Sobrantes por verificar', c: p(i.calidad.sobrantes, fSobrantes) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Negativos de Kepler llevados a lo contado', c: p(i.calidad.negativos_a_lo_contado, fRenglonesN) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Diferencias con causa', c: p(i.calidad.con_causa, fConCausa) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Actas de cobertura firmadas', c: p(i.calidad.actas_firmadas, fActas) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Quien cerró no contó', c: p(i.calidad.segregacion, fSegregacion) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Horas del corte al acuse en Kepler', c: p(i.calidad.horas_corte_a_ajuste, fHoras) }" />
                </dl>
              </section>

              <!-- 7 · Productividad -->
              <section id="inf-productividad" tabindex="-1" class="inf-sec" aria-labelledby="h-prod">
                <h2 id="h-prod">7 · Productividad y cuadrilla</h2>
                <p class="inf-concl">{{ i.productividad.conclusion }}</p>
                <dl class="inf-dl">
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Capturas por hora por persona', c: p(i.productividad.ritmo, fRitmo) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Minutos por ubicación', c: p(i.productividad.tiempo_por_ubicacion, fTiempo) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Intervenciones del supervisor', c: p(i.productividad.intervenciones, fInterv) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Cuadrilla recomendada', c: p(i.productividad.cuadrilla, fCuadrilla) }" />
                </dl>
              </section>

              <!-- 8 · Registro contable y fiscal -->
              <section id="inf-registro" tabindex="-1" class="inf-sec" aria-labelledby="h-registro">
                <div class="inf-sec-head">
                  <h2 id="h-registro">8 · Registro contable y fiscal</h2>
                  <a class="no-print" [routerLink]="['..', 'ajuste']">Abrir el ajuste a Kepler</a>
                </div>
                <p class="inf-concl">{{ i.registro.conclusion }}</p>
                @if (i.registro.lotes.medido) {
                  <table class="inf-tabla">
                    <thead><tr><th scope="col">Documento</th><th scope="col" class="comm-num">Productos</th><th scope="col" class="comm-num">Importe a costo sin IVA</th><th scope="col">Fecha</th><th scope="col">Folio de Kepler · quién capturó</th><th scope="col">Estado</th></tr></thead>
                    <tbody>
                      @for (l of i.registro.lotes.valor; track l.documento + l.seccion) {
                        <tr><td>{{ l.documento === 'N-A-30' ? 'Entrada' : 'Salida' }} ({{ l.documento }})@if (l.seccion !== 'folio') { <span class="inf-sub">negativos fuera del folio</span> }</td>
                          <td class="comm-num">{{ l.renglones }}@if (l.renglones_sin_costo) { <span class="inf-sub">{{ l.renglones_sin_costo }} sin costo</span> }</td>
                          <td class="comm-num">{{ pesos(l.importe_sin_iva) }}</td><td>{{ l.fecha_documento }}</td>
                          <td>{{ l.kepler_folio || 'sin acuse' }}@if (l.acusado_por) { · {{ l.acusado_por }} }</td><td>{{ l.estado }}</td></tr>
                      }
                    </tbody>
                  </table>
                } @else { <p class="inf-nm-b">No medido: {{ i.registro.lotes.motivo }}.</p> }
                <dl class="inf-dl">
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Neto del ajuste', c: p(i.registro.neto_sin_iva, fPesosConSigno) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Entradas y salidas', c: p(i.registro.bruto, fBruto) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Se resuelven capturando el documento', c: p(i.registro.se_resuelve_capturando, fProductos) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Productos sin costo', c: p(i.registro.productos_sin_costo, fProductos) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Segunda firma del ajuste', c: p(i.registro.aprobaciones, fAprob) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Terminado en Kepler', c: p(i.registro.terminado, fTerminado) }" />
                </dl>
                <p class="inf-nota"><b>Nota fiscal:</b> {{ i.registro.nota_fiscal }}</p>
              </section>

              <!-- 9 · Comparativo -->
              <section id="inf-comparativo" tabindex="-1" class="inf-sec" aria-labelledby="h-comp">
                <h2 id="h-comp">9 · Comparativo y tendencia</h2>
                <p class="inf-concl">{{ i.comparativo.conclusion }}</p>
                <dl class="inf-dl">
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Inventario anterior de la sucursal', c: p(i.comparativo.anterior, fAnterior) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Otras sucursales', c: p(i.comparativo.otras_sucursales, fOtras) }" />
                  <ng-container *ngTemplateOutlet="dato; context: { t: 'Diferencia como % de la venta', c: p(i.resumen.pct_de_la_venta, fPctVenta) }" />
                </dl>
                <p class="inf-nota">Referencia externa: merma de {{ porciento(i.comparativo.referencia_externa.merma_pct_de_venta) }} de la venta ({{ i.comparativo.referencia_externa.fuente }}). {{ i.comparativo.referencia_externa.advertencia }}</p>
              </section>

              <!-- Anexos -->
              <section id="inf-anexos" tabindex="-1" class="inf-sec inf-anexos" aria-labelledby="h-anexos">
                <h2 id="h-anexos">Anexos</h2>
                <h3>A.1 · Todas las diferencias por producto</h3>
                <ng-container *ngTemplateOutlet="productos; context: { ind: i.anexos.diferencias, pre: 'anx' }" />
                <h3>A.2 · Actas de cobertura</h3>
                @if (i.anexos.actas_de_cobertura.medido) {
                  <ul class="inf-lista">@for (a of i.anexos.actas_de_cobertura.valor; track $index) { <li>Vuelta {{ a.vuelta }} · firmó {{ a.firmo || 'sin nombre' }} · {{ a.en | date: 'd MMM y, HH:mm' : 'America/Mexico_City' }}</li> }</ul>
                } @else { <p class="inf-nm-b">No medido: {{ i.anexos.actas_de_cobertura.motivo }}.</p> }
                <h3>A.3 · Definiciones</h3>
                <dl class="inf-defs">@for (d of i.anexos.definiciones; track d.termino) { <dt>{{ d.termino }}</dt><dd>{{ d.significa }}</dd> }</dl>
                <h3>A.4 · Lo que no se pudo medir</h3>
                @if (i.no_medido.length) {
                  <table class="inf-tabla"><thead><tr><th scope="col">Sección</th><th scope="col">Cifra</th><th scope="col">Por qué</th></tr></thead>
                    <tbody>@for (m of i.no_medido; track $index) { <tr><td>{{ m.seccion }}</td><td>{{ m.cifra }}</td><td>{{ m.motivo }}</td></tr> }</tbody></table>
                } @else { <p class="inf-nota">Todo se pudo medir.</p> }
              </section>

              <!-- Firmas -->
              <section id="inf-firmas" tabindex="-1" class="inf-sec inf-firmas-sec" aria-labelledby="h-firmas">
                <h2 id="h-firmas">Firmas</h2>
                @if (i.version.medido) {
                  <p class="inf-nota">Versión {{ i.version.valor.version }} · huella del contenido {{ (i.version.valor.huella_firmada || i.version.valor.huella_actual).slice(0, 12) }}
                    @if (i.version.valor.cambios) { · qué cambió: {{ i.version.valor.cambios }} }</p>
                }
                <div class="inf-firmas">
                  @for (f of firmas(); track f.papel) {
                    <div class="inf-firma">
                      @if (f.firma; as x) { <b>{{ x.persona || 'Sin nombre' }}</b><span class="inf-sub">Firmó {{ x.firmado_en | date: 'd MMM y, HH:mm' : 'America/Mexico_City' }}@if (x.nota) { · {{ x.nota }} }</span> }
                      @else { <span class="inf-sub">Sin firma</span> }
                      <span class="inf-firma-papel">{{ f.rotulo }}</span>
                    </div>
                  }
                </div>
              </section>
            </div>
          </div>
        }
      </app-load-state>
    </div>

    <!-- Plantillas -->
    <ng-template #dato let-t="t" let-c="c">
      <div class="inf-dato">
        <dt>{{ t }}</dt>
        <dd [class.inf-nm]="!c.medido">{{ c.texto }}@if (!c.medido) { <span class="inf-sub">Por qué: {{ c.motivo }}@if (c.parcial) { · lo medido: {{ c.parcial }}}</span> }
          @if (c.universo) { <span class="inf-univ">{{ c.universo }}</span> }</dd>
      </div>
    </ng-template>

    <ng-template #grupo let-ind="ind" let-t="t">
      <h4>{{ t }}</h4>
      @if (filasDe(ind); as fs) {
        @if (fs.length) {
          <p-table [value]="arrG(fs)" dataKey="grupo" styleClass="surf-table surf-table--plain" [tableStyle]="{ width: '100%' }">
            <ng-template #header>
              <tr><th scope="col">Grupo</th><th scope="col" class="comm-num">Productos</th><th scope="col" class="comm-num">Libro a costo sin IVA</th><th scope="col" class="comm-num">Contado a costo sin IVA</th><th scope="col" class="comm-num">Neta a costo sin IVA</th><th scope="col" class="comm-num">Bruta a costo sin IVA</th><th scope="col" class="comm-num">Bruta / libro</th></tr>
            </ng-template>
            <ng-template #body let-f>
                <tr><td>{{ f.grupo }}</td><td class="comm-num">{{ f.renglones }}</td><td class="comm-num">{{ pesos(f.libro_sin_iva) }}</td><td class="comm-num">{{ pesos(f.contado_sin_iva) }}</td>
                  <td class="comm-num" [class.inf-neg]="f.neta_sin_iva < 0">{{ pesosConSigno(f.neta_sin_iva) }}</td><td class="comm-num">{{ pesos(f.bruta_sin_iva) }}</td>
                  <td class="comm-num">{{ f.bruta_pct_del_libro == null ? 'sin libro' : porciento(f.bruta_pct_del_libro) }}</td></tr>
            </ng-template>
          </p-table>
          <p class="inf-univ">A costo sin IVA. {{ ind.universo }}</p>
        }
      }
      @if (!ind.medido) { <p class="inf-nm-b">{{ ind.parcial ? 'Parcial' : 'No medido' }}: {{ ind.motivo }}.</p> }
    </ng-template>

    <ng-template #ubic let-ind="ind" let-t="t">
      <h4>{{ t }}</h4>
      @if (ubicDe(ind); as fs) {
        @if (fs.length) {
          <table class="inf-tabla"><thead><tr><th scope="col">Ubicación</th><th scope="col">Qué pasa</th><th scope="col" class="comm-num">Productos</th><th scope="col" class="comm-num">Valor a costo sin IVA</th></tr></thead>
            <tbody>@for (f of fs; track f.tipo) { <tr><td>{{ f.rotulo }}</td><td>{{ f.que_pasa }}</td><td class="comm-num">{{ f.productos }}</td><td class="comm-num" [class.inf-nm]="f.valor_sin_iva == null">{{ f.valor_sin_iva == null ? 'No medido' : pesos(f.valor_sin_iva) }}@if (f.productos_sin_costo) { <span class="inf-sub">{{ f.productos_sin_costo }} sin costo</span> }</td></tr> }</tbody></table>
        } @else if (ind.medido) { <p class="inf-nota">No se contó nada en estas ubicaciones.</p> }
      }
      @if (!ind.medido) { <p class="inf-nm-b">No medido: {{ ind.motivo }}.</p> }
    </ng-template>

    <ng-template #riesgo let-ind="ind" let-t="t">
      <h4>{{ t }}</h4>
      @if (ind.medido) {
        @if (ind.valor.length) {
          <ul class="inf-lista">@for (r of ind.valor; track r.item_id) { <li>{{ r.nombre || r.sku }} <span class="inf-sub">SKU {{ r.sku }} · faltan {{ numero(-r.diferencia) }} {{ r.unidad || '' }} · {{ r.valor_sin_iva == null ? 'sin costo' : pesos(r.valor_sin_iva) + ' a costo sin IVA' }}</span></li> }</ul>
        } @else { <p class="inf-nota">Ninguno.</p> }
      } @else { <p class="inf-nm-b">No medido: {{ ind.motivo }}.</p> }
    </ng-template>

    <ng-template #productos let-ind="ind" let-pre="pre">
      @if (productosDe(ind); as ps) {
        @if (ps.length) {
          <p class="inf-solo-impreso">El rastro de cada producto (vueltas, recuentos y documentos de Kepler) se ve en pantalla: Inventario › folio › Informe, botón junto a cada producto.</p>
          <p-table [value]="arr(ps)" dataKey="item_id" styleClass="surf-table surf-table--plain inf-prods" [tableStyle]="{ width: '100%' }">
            <ng-template #header>
              <tr><th scope="col" class="no-print"><span class="sr-only">Rastro</span></th><th scope="col">Producto</th><th scope="col" class="comm-num">Libro (en su unidad)</th><th scope="col" class="comm-num">Contado (en su unidad)</th><th scope="col" class="comm-num">Diferencia (en su unidad)</th><th scope="col" class="comm-num">A costo sin IVA</th><th scope="col">Causa y qué se hace</th></tr>
            </ng-template>
            <ng-template #body let-d>
                <tr>
                  <td class="no-print"><button type="button" class="inf-tg" [attr.aria-expanded]="!!abiertos()[pre + d.item_id]" [attr.aria-label]="'De dónde viene la diferencia de ' + (d.nombre || d.sku)" (click)="alternar(pre + d.item_id)"><i [class]="abiertos()[pre + d.item_id] ? 'pi pi-chevron-down' : 'pi pi-chevron-right'" aria-hidden="true"></i></button></td>
                  <td>{{ d.nombre || 'Sin ficha' }}<span class="inf-sub">SKU {{ d.sku || '—' }}</span></td>
                  <td class="comm-num">{{ numero(d.libro) }} {{ d.unidad || '' }}</td>
                  <td class="comm-num">{{ d.contado == null ? 'sin contar' : numero(d.contado) + ' ' + (d.unidad || '') }}</td>
                  <td class="comm-num" [class.inf-neg]="d.diferencia < 0">{{ d.diferencia > 0 ? '+' : '' }}{{ numero(d.diferencia) }} {{ d.unidad || '' }}</td>
                  <td class="comm-num" [class.inf-nm]="d.valor_sin_iva == null">{{ d.valor_sin_iva == null ? 'Sin costo' : pesosConSigno(d.valor_sin_iva) }}</td>
                  <td>{{ d.causa || 'Sin causa' }}<span class="inf-sub">{{ d.que_se_hace.texto }}</span></td>
                </tr>
                @if (abiertos()[pre + d.item_id]) {
                  <tr class="inf-trail-row no-print"><td colspan="7"><app-inventory-trail [countId]="countId()" [itemId]="d.item_id" /></td></tr>
                }
            </ng-template>
          </p-table>
        } @else if (ind.medido) { <p class="inf-nota">No hay diferencias.</p> }
      }
      @if (!ind.medido) { <p class="inf-nm-b">{{ ind.parcial ? 'Parcial' : 'No medido' }}: {{ ind.motivo }}.</p> }
    </ng-template>

    <!-- Diálogos -->
    <p-dialog [visible]="dlgHallazgo()" (visibleChange)="!$event && dlgHallazgo.set(false)" [modal]="true" [style]="{ width: '40rem' }"
              [header]="editando() ? 'Hallazgo ' + editando()!.numero : 'Registrar hallazgo'">
      <form class="inf-form" (ngSubmit)="guardarHallazgo()">
        <label for="h-texto">Qué se encontró</label>
        <textarea id="h-texto" pTextarea rows="2" name="hallazgo" [(ngModel)]="fh.hallazgo" required></textarea>
        <label for="h-evid">Evidencia</label>
        <textarea id="h-evid" pTextarea rows="2" name="evidencia" [(ngModel)]="fh.evidencia" placeholder="Rastro, documento de Kepler, foto, acta…"></textarea>
        <label for="h-imp">Impacto a costo sin IVA (vacío = no medido)</label>
        <input id="h-imp" pInputText inputmode="decimal" autocomplete="off" name="impacto" [(ngModel)]="fh.impacto" placeholder="-800.00" />
        <label for="h-causa">Causa raíz</label>
        <input id="h-causa" pInputText name="causa" [(ngModel)]="fh.causa_raiz" />
        <label for="h-acc">Acción</label>
        <textarea id="h-acc" pTextarea rows="2" name="accion" [(ngModel)]="fh.accion"></textarea>
        <div class="inf-form-fila">
          <div><label for="h-dueno">Dueño</label><input id="h-dueno" pInputText name="dueno" [(ngModel)]="fh.dueno" placeholder="Puesto o persona" /></div>
          <div><label for="h-fecha">Fecha compromiso</label><p-datepicker inputId="h-fecha" name="fecha" [(ngModel)]="fh.fecha" dateFormat="yy-mm-dd" [showIcon]="true" appendTo="body" /></div>
          <div><label for="h-estado">Estado</label><p-select inputId="h-estado" name="estado" [(ngModel)]="fh.estado" [options]="opcionesEstado" optionLabel="label" optionValue="value" appendTo="body" /></div>
        </div>
        @if (errorForm()) { <p class="inf-error" role="alert">{{ errorForm() }}</p> }
        <div class="inf-form-pie">
          <p-button label="Cancelar" [text]="true" (onClick)="dlgHallazgo.set(false)" />
          <p-button type="submit" label="Guardar" icon="pi pi-check" [disabled]="enviando()" [loading]="enviando()" />
        </div>
      </form>
    </p-dialog>

    <p-dialog [visible]="dlgFirma()" (visibleChange)="!$event && dlgFirma.set(false)" [modal]="true" [style]="{ width: '32rem' }" header="Firmar el informe">
      @if (informe()?.version; as v) {
        @if (v.medido) {
          <form class="inf-form" (ngSubmit)="firmar()">
            <p class="inf-nota">Firma la versión {{ v.valor.version }}. La primera firma congela el contenido: si después algo cambia, se abre una versión nueva.</p>
            <label for="f-papel">Firma como</label>
            <p-select inputId="f-papel" name="papel" [(ngModel)]="papel" [options]="opcionesPapel()" optionLabel="label" optionValue="value" placeholder="Elija su papel" appendTo="body" />
            <label for="f-nota">Nota (opcional)</label>
            <input id="f-nota" pInputText name="nota" [(ngModel)]="notaFirma" />
            @if (errorForm()) { <p class="inf-error" role="alert">{{ errorForm() }}</p> }
            <div class="inf-form-pie">
              <p-button label="Cancelar" [text]="true" (onClick)="dlgFirma.set(false)" />
              <p-button type="submit" label="Firmar" icon="pi pi-check" [disabled]="enviando() || !papel" [loading]="enviando()" />
            </div>
          </form>
        }
      }
    </p-dialog>

    <p-dialog [visible]="dlgVersion()" (visibleChange)="!$event && dlgVersion.set(false)" [modal]="true" [style]="{ width: '32rem' }" header="Abrir versión nueva">
      <form class="inf-form" (ngSubmit)="nuevaVersion()">
        <p class="inf-nota">La versión firmada queda como está. La nueva se puede corregir y se firma otra vez.</p>
        <label for="v-cambios">Qué cambia respecto a la versión firmada</label>
        <textarea id="v-cambios" pTextarea rows="3" name="cambios" [(ngModel)]="cambios" required></textarea>
        @if (errorForm()) { <p class="inf-error" role="alert">{{ errorForm() }}</p> }
        <div class="inf-form-pie">
          <p-button label="Cancelar" [text]="true" (onClick)="dlgVersion.set(false)" />
          <p-button type="submit" label="Abrir versión" icon="pi pi-check" [disabled]="enviando() || cambios.trim().length < 10" [loading]="enviando()" />
        </div>
      </form>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .inf { display: flex; flex-direction: column; gap: var(--sp-4); }
    .inf-head { align-items: flex-start; gap: var(--sp-4); flex-wrap: wrap; }
    .inf-volver { font-size: var(--fs-sm); }
    .inf-clasif { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--fg-2); }
    .inf-titulo { margin: var(--sp-1) 0; font-size: var(--fs-h2); }
    .inf-meta { margin: 0; color: var(--fg-2); font-size: var(--fs-sm); max-width: 70rem; }
    .inf-acciones { display: flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap; }
    .inf-aviso { margin: 0; padding: var(--sp-2) var(--sp-3); border-left: 3px solid var(--warn-fg); background: var(--warn-soft-bg); color: var(--fg-1); font-size: var(--fs-sm); }
    .inf-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-6); }
    .inf-indice ol { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); scroll-target-group: auto; }
    .inf-indice a { display: inline-block; padding: var(--sp-1) var(--sp-2); border-radius: var(--r-sm); color: var(--fg-2); font-size: var(--fs-sm); text-decoration: none; border-left: 2px solid transparent; }
    .inf-indice a:hover { background: var(--overlay-hover); }
    .inf-indice a:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .inf-indice a:is(:target-current, .is-current) { color: var(--fg-1); font-weight: 600; border-left-color: var(--action); }
    @container (min-width: 64rem) {
      .inf-layout { grid-template-columns: 13rem minmax(0, 1fr); }
      .inf-indice { position: sticky; top: var(--sp-4); align-self: start; }
      .inf-indice ol { flex-direction: column; flex-wrap: nowrap; }
    }
    .inf-cuerpo { display: flex; flex-direction: column; gap: var(--sp-8); min-width: 0; }
    .inf-sec { scroll-margin-top: var(--sp-4); }
    .inf-sec:focus { outline: none; }
    .inf-sec:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .inf-sec h2 { font-size: var(--fs-h3); margin: 0 0 var(--sp-2); }
    .inf-sec h3 { font-size: var(--fs-body); margin: var(--sp-4) 0 var(--sp-2); }
    .inf-sec h4 { font-size: var(--fs-sm); margin: var(--sp-4) 0 var(--sp-1); }
    .inf-sec-head { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-3); flex-wrap: wrap; }
    .inf-concl { margin: 0 0 var(--sp-2); font-size: var(--fs-body); color: var(--fg-1); max-width: 60rem; }
    .inf-conclusion { margin: 0 0 var(--sp-4); padding-left: var(--sp-5); font-size: var(--fs-lg); color: var(--fg-1); max-width: 62rem; display: grid; gap: var(--sp-1); }
    .inf-nm { color: var(--fg-2); font-style: italic; }
    .inf-nm-b { margin: var(--sp-1) 0; font-size: var(--fs-sm); color: var(--fg-1); border-left: 3px solid var(--warn-fg); padding: var(--sp-1) var(--sp-3); }
    .inf-semaforo { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-1); font-size: var(--fs-sm); }
    .inf-sem i { margin-right: var(--sp-1); }
    .inf-sem-verde i { color: var(--ok-fg); }
    .inf-sem-amarillo i { color: var(--warn-fg); }
    .inf-sem-rojo i { color: var(--bad-fg); }
    .inf-sem-no_medido i { color: var(--fg-2); }
    .inf-sem-e { font-weight: 600; }
    .inf-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr)); gap: var(--sp-6); }
    .inf-lista { margin: 0; padding-left: var(--sp-5); display: grid; gap: var(--sp-1); font-size: var(--fs-sm); }
    .inf-nota { margin: var(--sp-1) 0; font-size: var(--fs-sm); color: var(--fg-2); max-width: 62rem; }
    .inf-sub, .inf-univ { display: block; font-size: var(--fs-xs); color: var(--fg-2); margin-top: 2px; }
    .inf-dl { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr)); gap: var(--sp-3) var(--sp-6); }
    .inf-dato { break-inside: avoid; }
    .inf-dato dt { font-size: var(--fs-xs); color: var(--fg-2); }
    .inf-dato dd { margin: 0; font-size: var(--fs-body); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .inf-tabla { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .inf-tabla th { text-align: left; color: var(--fg-2); font-weight: 600; font-size: var(--fs-xs); padding: var(--sp-1) var(--sp-2); border-bottom: 1px solid var(--border-color); }
    .inf-tabla td { padding: var(--sp-1) var(--sp-2); border-bottom: 1px solid var(--border-color); vertical-align: top; }
    .inf-tabla tr { break-inside: avoid; }
    .comm-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .inf-neg { color: var(--bad-fg); }
    .inf-puente { display: grid; gap: var(--sp-1); }
    .inf-barra { display: grid; grid-template-columns: minmax(10rem, 18rem) minmax(0, 1fr) 9rem; gap: var(--sp-3); align-items: center; font-size: var(--fs-sm); }
    .inf-barra-pista { display: grid; grid-template-columns: 1fr 1fr; height: 0.9rem; }
    .inf-barra-mitad { position: relative; border-left: 1px solid var(--fg-2); }
    .inf-izq { border-left: 0; border-right: 1px solid var(--fg-2); }
    .inf-barra-fill { position: absolute; top: 0; bottom: 0; min-width: 2px; }
    .inf-izq .inf-barra-fill { right: 0; }
    .inf-falta { background: var(--bad-fg); }
    .inf-sobra { background: var(--ok-fg); left: 0; }
    .inf-tg { background: none; border: 0; color: var(--fg-2); cursor: pointer; padding: var(--sp-1); border-radius: var(--r-sm); min-width: 2rem; min-height: 2rem; }
    .inf-tg:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    @media (pointer: coarse) { .inf-tg { min-width: 44px; min-height: 44px; } }
    .inf-defs { margin: 0; display: grid; grid-template-columns: minmax(9rem, 14rem) minmax(0, 1fr); gap: var(--sp-1) var(--sp-4); font-size: var(--fs-sm); }
    .inf-defs dt { font-weight: 600; }
    .inf-defs dd { margin: 0; color: var(--fg-2); }
    .inf-firmas { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: var(--sp-6); margin-top: var(--sp-6); }
    .inf-firma { border-top: 1px solid var(--fg-1); padding-top: var(--sp-1); min-height: 4rem; font-size: var(--fs-sm); display: flex; flex-direction: column; gap: 2px; break-inside: avoid; }
    .inf-firma-papel { color: var(--fg-2); font-size: var(--fs-xs); margin-top: auto; }
    .inf-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .inf-form label { font-size: var(--fs-sm); font-weight: 600; }
    .inf-form-fila { display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: var(--sp-3); }
    .inf-form-fila > div { display: flex; flex-direction: column; gap: var(--sp-1); }
    .inf-form-pie { display: flex; justify-content: flex-end; gap: var(--sp-2); margin-top: var(--sp-2); }
    .inf-error { margin: 0; color: var(--bad-fg); font-size: var(--fs-sm); }
    .inf-solo-impreso { display: none; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    @container (max-width: 40rem) {
      .inf-barra { grid-template-columns: minmax(0, 1fr) 8rem; }
      .inf-barra-pista { grid-column: 1 / -1; grid-row: 2; }
      .inf-defs { grid-template-columns: minmax(0, 1fr); }
    }
    @media print {
      .no-print { display: none !important; }
      .inf-solo-impreso { display: block; font-size: var(--fs-xs); color: var(--fg-2); margin: 0 0 var(--sp-1); }
      .inf-layout { grid-template-columns: minmax(0, 1fr); }
      .inf-cuerpo { gap: var(--sp-4); }
      .inf-anexos, .inf-firmas-sec { break-before: page; }
      .inf-sec h2, .inf-sec h3, .inf-sec h4 { break-after: avoid; }
      .inf-firmas { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
  `],
})
export class ComercialInventoryInformeFinalComponent {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly base = `${environment.apiUrl}/commercial/inventory/counts`;

  readonly secciones = SECCIONES_DEL_INFORME;
  readonly icono = ICONO_SEMAFORO;
  readonly textoSem = TEXTO_SEMAFORO;
  readonly textoEstado: Readonly<Record<EstadoDeHallazgo, string>> = { abierto: 'Abierto', en_proceso: 'En proceso', cerrado: 'Cerrado' };
  readonly opcionesEstado = [
    { label: 'Abierto', value: 'abierto' }, { label: 'En proceso', value: 'en_proceso' }, { label: 'Cerrado', value: 'cerrado' },
  ];
  readonly pesos = pesos;
  readonly pesosConSigno = pesosConSigno;
  readonly porciento = porciento;
  readonly numero = numero;
  readonly valorDe = valorDe;

  readonly countId = signal('');
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly informe = signal<InformeDelInventario | null>(null);
  readonly abiertos = signal<Record<string, boolean>>({});
  readonly actual = signal<string>(SECCIONES_DEL_INFORME[0].id);
  readonly enviando = signal(false);
  readonly errorForm = signal<string | null>(null);
  readonly dlgHallazgo = signal(false);
  readonly dlgFirma = signal(false);
  readonly dlgVersion = signal(false);
  readonly editando = signal<Hallazgo | null>(null);
  fh: { hallazgo: string; evidencia: string; impacto: string; causa_raiz: string; accion: string; dueno: string; fecha: Date | null; estado: EstadoDeHallazgo } = this.formVacio();
  papel: PapelDeFirma | null = null;
  notaFirma = '';
  cambios = '';

  readonly leidoEn = computed(() => { const l = this.informe()?.lectura; return l && l.ok ? l.leido_en : null; });
  readonly barras = computed(() => barrasDelPuente(valorDe(this.informe()?.libro_al_conteo.puente)));
  readonly firmas = computed(() => { const v = this.informe()?.version; return renglonesDeFirma(v && v.medido ? v.valor.firmas : []); });
  readonly puedeFirmar = computed(() => {
    const i = this.informe();
    return !!i && i.version.medido && i.version.valor.faltan.length > 0 && !i.version.valor.difiere_de_lo_firmado && /^Cerrado/.test(i.portada.estado);
  });
  readonly puedeNuevaVersion = computed(() => { const v = this.informe()?.version; return !!v && v.medido && v.valor.estado === 'firmado'; });
  readonly opcionesPapel = computed(() => {
    const v = this.informe()?.version;
    const faltan = v && v.medido ? v.valor.faltan : [];
    return faltan.map((p) => ({ label: ROTULO_DE_PAPEL[p], value: p }));
  });

  /** Las seis cifras del resumen, con su base escrita. Primaria = la diferencia neta. */
  readonly cifras = computed((): { titulo: string; c: CifraPintada; sub: string | null; primaria: boolean }[] => {
    const i = this.informe();
    if (!i) return [];
    const r = i.resumen;
    const neta = valorDe(r.neta);
    const bruta = valorDe(r.bruta);
    return [
      { titulo: 'Diferencia neta (lo que se ajusta en Kepler)', c: pintar(r.neta, (v) => `${pesosConSigno(v.sin_iva)} a costo sin IVA`), primaria: true,
        sub: neta ? [neta.pct_del_inventario == null ? null : `${porciento(neta.pct_del_inventario, 2)} del inventario`,
          neta.base === 'estimado' ? 'estimado: el folio no está cerrado' : null,
          neta.aparte_sin_iva ? `aparte, ${pesosConSigno(neta.aparte_sin_iva)} se resuelve capturando documentos` : null].filter(Boolean).join(' · ') || null : null },
      { titulo: 'Diferencia neta como % de la venta', c: pintar(r.pct_de_la_venta, (v) => porciento(v.pct, 2)), primaria: false,
        sub: (() => { const v = valorDe(r.pct_de_la_venta); return v ? `contra ${v.base === 'costo_de_lo_vendido' ? `el costo de lo vendido (${pesos(v.venta.costo_de_venta_sin_iva ?? 0)})` : `la venta sin impuestos (${pesos(v.venta.venta_sin_impuestos)}; bases mezcladas, sale más bajo)`} del ${v.venta.desde} al ${v.venta.hasta}` : null; })() },
      { titulo: 'Diferencia bruta (faltantes más sobrantes)', c: pintar(r.bruta, (v) => `${pesos(v.sin_iva)} a costo sin IVA`), primaria: false,
        sub: bruta?.pct_del_inventario != null ? `${porciento(bruta.pct_del_inventario, 2)} del inventario` : null },
      { titulo: 'Parte de la bruta con causa explicada', c: pintar(r.bruta_explicada, (v) => porciento(v.pct)), primaria: false,
        sub: (() => { const v = valorDe(r.bruta_explicada); return v ? `${pesos(v.explicada_sin_iva)} de ${pesos(v.bruta_sin_iva)}` : null; })() },
      { titulo: 'Valor en libros al corte → contado', c: pintar(r.libro_sin_iva, (v) => `${pesos(v)} → ${(() => { const c = valorDe(r.contado_sin_iva); return c == null ? 'no medido' : pesos(c); })()}`), primaria: false, sub: 'a costo sin IVA' },
      { titulo: 'Exactitud (productos que coinciden con Kepler)', c: pintar(r.exactitud, (v) => porciento(v.exacta_pct)), primaria: false,
        sub: (() => { const v = valorDe(r.exactitud); const lb = valorDe(r.linea_base); return [v ? `${v.exactos} de ${v.contados} productos` : null, lb ? `antes: ${porciento(lb.pct)} (${lb.fecha})` : 'sin inventario anterior para comparar'].filter(Boolean).join(' · '); })() },
    ];
  });

  // Formatos de cada cifra (palabras con unidad y base).
  readonly fCobertura = (v: { pct: number; cerradas: number; total: number }) => `${v.cerradas} de ${v.total} ubicaciones (${porciento(v.pct)})`;
  readonly fRenglones = (v: { renglones: number; con_libro_negativo: number; fuera_del_libro: number }) => `${v.renglones} productos · ${v.con_libro_negativo} negativos en Kepler · ${v.fuera_del_libro} en cero en Kepler`;
  readonly fEquipo = (v: { personas: number; horas: number | null; capturas: number }) => `${v.personas} personas · ${v.capturas} capturas · ${v.horas == null ? 'horas no medidas' : `${numero(v.horas)} h`}`;
  readonly fDocs = (v: number) => `${v} documentos`;
  readonly fMuestras = (v: { revisadas: number; fallas: number; zonas: number }) => `${v.revisadas} revisados en ${v.zonas} zonas · ${v.fallas} no coincidieron`;
  readonly fCambio = (v: { pct: number; cambiaron: number; con_dos_vueltas: number }) => `${porciento(v.pct)} (${v.cambiaron} de ${v.con_dos_vueltas} productos)`;
  readonly fRecuentos = (v: { enviados: number; no_estaban: number; pct_confirmado: number | null }) => `${v.enviados} productos · ${v.no_estaban} confirmados en cero${v.pct_confirmado == null ? '' : ` (${porciento(v.pct_confirmado)})`}`;
  readonly fPasan = (v: { renglones: number; valor_sin_iva: number }) => `${v.renglones} productos · ${pesos(v.valor_sin_iva)} a costo sin IVA`;
  readonly fRenglonesN = (v: { renglones: number }) => `${v.renglones} productos`;
  readonly fSobrantes = (v: { renglones: number; valor_sin_iva: number }) => `${v.renglones} productos · ${pesos(v.valor_sin_iva)} a costo sin IVA`;
  readonly fConCausa = (v: { pct: number; con_causa: number; con_diferencia: number }) => `${v.con_causa} de ${v.con_diferencia} (${porciento(v.pct)})`;
  readonly fActas = (v: { firmas: number }) => `${v.firmas} actas`;
  readonly fSegregacion = (v: { reconcilio_quien_conto: boolean }) => (v.reconcilio_quien_conto ? 'No: quien cerró también contó' : 'Sí: quien cerró no contó');
  readonly fHoras = (v: number) => `${numero(v)} h`;
  readonly fRitmo = (v: { mediana: number; p25: number; p75: number; personas: number }) => `${numero(v.mediana)} por hora (la mitad entre ${numero(v.p25)} y ${numero(v.p75)}) · ${v.personas} personas`;
  readonly fTiempo = (v: { mediana_min: number; p90_min: number; ubicaciones: number }) => `${numero(v.mediana_min)} min (9 de 10 en menos de ${numero(v.p90_min)} min) · ${v.ubicaciones} ubicaciones`;
  readonly fInterv = (v: { liberaciones: number; cantidades_fijadas_a_mano: number }) => `${v.liberaciones} ubicaciones liberadas · ${v.cantidades_fijadas_a_mano} cantidades fijadas a mano`;
  readonly fCuadrilla = (v: { personas: number; horas: number }) => `${v.personas} personas para una vuelta de ${v.horas} h`;
  readonly fPesosConSigno = (v: number) => `${pesosConSigno(v)} a costo sin IVA`;
  readonly fBruto = (v: { entradas_sin_iva: number; salidas_sin_iva: number }) => `entradas ${pesos(v.entradas_sin_iva)} · salidas ${pesos(v.salidas_sin_iva)}, a costo sin IVA`;
  readonly fProductos = (v: number) => `${v} productos`;
  readonly fAprob = (v: readonly { quien: string | null; vigente: boolean }[]) => v.map((a) => `${a.quien || 'sin nombre'}${a.vigente ? '' : ' (revocada)'}`).join(', ');
  readonly fTerminado = (v: { terminado: boolean; falta: readonly string[] }) => (v.terminado ? 'Sí, todo acusado' : `No: falta ${v.falta.join('; ') || 'el acuse'}`);
  readonly fAnterior = (v: { fecha: string; neta_sin_iva: number; bruta_sin_iva: number; contado_sin_iva: number }) => `${v.fecha}: neta ${pesosConSigno(v.neta_sin_iva)}, bruta ${pesos(v.bruta_sin_iva)} sobre ${pesos(v.contado_sin_iva)} contados, a costo sin IVA`;
  readonly fOtras = (v: number) => `${v} inventarios totales cerrados`;
  readonly fPctVenta = (v: { pct: number; base: string }) => `${porciento(v.pct, 2)} (${v.base === 'costo_de_lo_vendido' ? 'contra el costo de lo vendido' : 'contra la venta sin impuestos'})`;

  private observador: IntersectionObserver | null = null;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((pm) => {
      this.countId.set(pm.get('id') ?? '');
      this.cargar();
    });
    afterNextRender(() => this.vigilarSecciones());
    this.destroyRef.onDestroy(() => this.observador?.disconnect());
  }

  /** Las seis cifras en el MetricStrip: el texto ya trae su unidad y su base; lo no medido sale «No medido» con su motivo. */
  readonly cifrasStrip = computed((): MetricStripItem[] =>
    this.cifras().map((k) => ({
      label: k.titulo,
      value: k.c.texto,
      format: 'text',
      tone: k.c.medido ? 'default' : 'muted',
      state: k.c.medido ? 'medido' : k.c.parcial ? 'parcial' : 'no_medido',
      ...(k.c.medido ? {} : { stateNote: k.c.motivo ?? '' }),
      sub: k.c.medido ? (k.sub ?? undefined) : `Por qué: ${k.c.motivo}${k.c.parcial ? ` · lo medido: ${k.c.parcial}` : ''}`,
    })),
  );

  /** «Paleta X (SKU 123)» de cada producto que el catálogo asocia al código. */
  nombresDe(ps: readonly { sku: string | null; nombre: string | null }[]): string {
    return ps.map((p) => `${p.nombre || 'sin nombre'}${p.sku ? ` (SKU ${p.sku})` : ''}`).join(' o ') || 'otro producto';
  }
  quienesDe(qs: readonly { nombre: string; veces: number }[]): string {
    return qs.map((q) => `${q.nombre} (${q.veces} ${q.veces === 1 ? 'vez' : 'veces'})`).join(', ');
  }

  /** p-table pide un arreglo mutable: se le da una copia (el contrato es de sólo lectura). */
  arr(ps: readonly DiferenciaDeProducto[]): DiferenciaDeProducto[] { return [...ps]; }
  arrG(fs: readonly FilaPorGrupo[]): FilaPorGrupo[] { return [...fs]; }

  p<T>(i: IndicadorICR<T>, f: (v: T) => string): CifraPintada {
    return pintar(i, f);
  }
  filasDe(i: IndicadorICR<readonly FilaPorGrupo[]>): readonly FilaPorGrupo[] | null { return valorDe(i); }
  ubicDe(i: IndicadorICR<readonly FilaPorUbicacion[]>): readonly FilaPorUbicacion[] | null { return valorDe(i); }
  productosDe(i: IndicadorICR<readonly DiferenciaDeProducto[]>): readonly DiferenciaDeProducto[] | null { return valorDe(i); }

  textoVersion(i: InformeDelInventario): string {
    if (!i.version.medido) return '';
    const v = i.version.valor;
    return v.estado === 'firmado' ? `firmada por ${v.firmas.length} de 5` : v.estado === 'borrador' ? 'borrador' : 'sin firmas';
  }

  cargar(): void {
    const id = this.countId();
    if (!id) return;
    this.cargando.set(true);
    this.error.set(null);
    this.http.get<InformeDelInventario>(`${this.base}/${id}/informe`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.informe.set(r); this.cargando.set(false); setTimeout(() => this.vigilarSecciones()); },
      error: (e: HttpErrorResponse) => { this.error.set(this.mensaje(e)); this.cargando.set(false); },
    });
  }

  imprimir(): void { window.print(); }

  ir(ev: Event, id: string): void {
    ev.preventDefault();
    const el = this.host.nativeElement.querySelector<HTMLElement>(`#${id}`);
    if (!el) return;
    const reducido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.actual.set(id);
    el.scrollIntoView?.({ behavior: reducido ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  }

  /** La sección visible se marca en el índice (con `aria-current`), donde `:target-current` no existe. */
  private vigilarSecciones(): void {
    if (typeof IntersectionObserver === 'undefined') return;
    this.observador?.disconnect();
    this.observador = new IntersectionObserver((entradas) => {
      for (const e of entradas) if (e.isIntersecting) this.actual.set(e.target.id);
    }, { rootMargin: '-40% 0px -55% 0px', threshold: 0 });
    for (const s of SECCIONES_DEL_INFORME) {
      const el = this.host.nativeElement.querySelector(`#${s.id}`);
      if (el) this.observador.observe(el);
    }
  }

  alternar(k: string): void {
    this.abiertos.update((a) => ({ ...a, [k]: !a[k] }));
  }

  private formVacio() {
    return { hallazgo: '', evidencia: '', impacto: '', causa_raiz: '', accion: '', dueno: '', fecha: null as Date | null, estado: 'abierto' as EstadoDeHallazgo };
  }

  abrirHallazgo(h: Hallazgo | null): void {
    this.errorForm.set(null);
    this.editando.set(h);
    this.fh = h
      ? { hallazgo: h.hallazgo, evidencia: h.evidencia ?? '', impacto: h.impacto_sin_iva == null ? '' : String(h.impacto_sin_iva), causa_raiz: h.causa_raiz ?? '',
          accion: h.accion ?? '', dueno: h.dueno ?? '', fecha: h.fecha_compromiso ? new Date(`${h.fecha_compromiso}T12:00:00`) : null, estado: h.estado }
      : this.formVacio();
    this.dlgHallazgo.set(true);
  }

  guardarHallazgo(): void {
    if (this.enviando()) return;
    const impacto = leerImporte(this.fh.impacto);
    if (impacto === undefined) { this.errorForm.set('El impacto es un monto como -800.00 o vacío si no se midió.'); return; }
    if (!this.fh.hallazgo.trim()) { this.errorForm.set('Escriba qué se encontró.'); return; }
    const f = this.fh.fecha;
    const dto: HallazgoDto = {
      hallazgo: this.fh.hallazgo, evidencia: this.fh.evidencia || null, impacto_sin_iva: impacto, causa_raiz: this.fh.causa_raiz || null,
      accion: this.fh.accion || null, dueno: this.fh.dueno || null, estado: this.fh.estado,
      fecha_compromiso: f ? `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}` : null,
    };
    const h = this.editando();
    const url = `${this.base}/${this.countId()}/informe/hallazgos${h ? `/${h.id}` : ''}`;
    this.enviando.set(true);
    (h ? this.http.patch<Hallazgo>(url, dto) : this.http.post<Hallazgo>(url, dto)).subscribe({
      next: () => { this.enviando.set(false); this.dlgHallazgo.set(false); this.cargar(); },
      error: (e: HttpErrorResponse) => { this.enviando.set(false); this.errorForm.set(this.mensaje(e)); },
    });
  }

  abrirFirma(): void {
    this.errorForm.set(null);
    this.papel = null;
    this.notaFirma = '';
    this.dlgFirma.set(true);
  }

  firmar(): void {
    if (this.enviando() || !this.papel) return;
    this.enviando.set(true);
    this.http.post<InformeDelInventario>(`${this.base}/${this.countId()}/informe/firmas`, { papel: this.papel, nota: this.notaFirma || null }).subscribe({
      next: (r) => { this.enviando.set(false); this.dlgFirma.set(false); this.informe.set(r); },
      error: (e: HttpErrorResponse) => { this.enviando.set(false); this.errorForm.set(this.mensaje(e)); },
    });
  }

  nuevaVersion(): void {
    if (this.enviando() || this.cambios.trim().length < 10) return;
    this.enviando.set(true);
    this.http.post<InformeDelInventario>(`${this.base}/${this.countId()}/informe/versiones`, { cambios: this.cambios }).subscribe({
      next: (r) => { this.enviando.set(false); this.dlgVersion.set(false); this.cambios = ''; this.informe.set(r); },
      error: (e: HttpErrorResponse) => { this.enviando.set(false); this.errorForm.set(this.mensaje(e)); },
    });
  }

  /** El error del servidor, en palabras (su `message`), o qué hacer si no hubo respuesta. */
  private mensaje(e: HttpErrorResponse): string {
    const b = e.error as { message?: unknown } | null;
    if (b && typeof b.message === 'string') return b.message;
    if (e.status === 0) return 'No hubo respuesta del servidor. Revise la conexión y vuelva a intentar.';
    if (e.status === 403) return 'Su usuario no tiene permiso para esto.';
    return `El servidor respondió ${e.status}. Vuelva a intentar; si se repite, avise a Sistemas.`;
  }
}
