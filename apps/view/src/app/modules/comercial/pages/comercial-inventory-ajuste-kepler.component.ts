import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import type {
  AjusteComplementoRespuesta,
  AjusteExportarRespuesta,
  AjusteGenerarRespuesta,
  AjusteLote,
  AjusteResumen,
} from '@megadulces/contracts';
import { MARCA_FOLIO_DE_PRUEBA } from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { cuantos } from './cuantos';

type Severidad = 'success' | 'info' | 'warn' | 'danger' | 'secondary';

/**
 * ⭐ `[ICR.Z1.9]` `[ICR.Z7]` — **Ajuste y exportación** del inventario TOTAL (etapa 7 del plan de
 * cuadre a cero): del folio reconciliado a Kepler, con acuse.
 *
 * Archivo propio (el detalle del folio lo editan otros frentes). Enrutable: lee `:id` de la ruta, o
 * recibe `countId` si se incrusta. Ruta sugerida, a enlazar por el PM: `inventory/sessions/:id/ajuste`
 * con `permissionGuard(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)`.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), por escrito ───────────────────────────────────
 *  1. **Qué ve y en qué orden**: el veredicto («terminado» o lo que falta, en una lista corta), el
 *     neto a costo SIN IVA y su bruto (entradas, salidas, renglones sin costo); después una fila por
 *     DOCUMENTO de Kepler con su estado y SU acción siguiente (generar → descargar → capturar acuse).
 *     Al final lo que NO se ajusta (se resuelve capturando el documento), los bloqueos y lo declarado.
 *  2. **Qué no ve**: el botón del escritor directo mientras está apagado (sólo una línea con el porqué);
 *     los renglones de cada lote quedan a un clic (detalle de la fila).
 *  3. **Accesibilidad**: la acción siguiente está en la fila, un clic; el acuse pide sólo el folio de
 *     Kepler. Todo por teclado (botones y formularios nativos de PrimeNG). La sucursal por NOMBRE.
 *  4. **Ligas**: folio de la Suite arriba, folio de Kepler en la fila; un contraajuste dice de qué lote es.
 *  5. **¿Le toca?** Sí: es el último paso del inventario («termina con el último ajuste»). Leer pide
 *     SUPERVISAR; generar, exportar y acusar, RECONCILIAR (lo valida el servidor).
 *
 * `[ICR.SEG.7]` Debajo, si las hay, las rectificaciones de Prevención: la misma tabla y los mismos pasos (descargar,
 * capturar acuse), con «Kepler al recontar» y «Recuento» en vez de foto y contado. No suman al neto del cierre.
 *
 * Primario = el veredicto y el neto · secundario = los documentos · terciario = renglones y declarado.
 * ⛔ Todo importe a COSTO SIN IVA; toda cantidad en la unidad base de Kepler; sin costo = «sin costo», nunca $0.
 */
@Component({
  selector: 'app-comercial-inventory-ajuste-kepler',
  standalone: true,
  imports: [FormsModule, RouterLink, ButtonModule, TagModule, TableModule, DialogModule, InputTextModule,
    LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page">
      <header class="surf-page-head aj-head">
        <div>
          <a [routerLink]="['..']" class="aj-volver"><i class="pi pi-arrow-left" aria-hidden="true"></i> Detalle del folio</a>
          <h1 class="aj-titulo">Ajuste y exportación a Kepler</h1>
          @if (resumen(); as r) {
            <p class="aj-sub">
              Folio <b>{{ r.folio }}</b> · {{ r.kepler_code | sucursal }} · documentos con fecha del corte
              <b class="aj-num">{{ r.fecha_documento }}</b>
              @if (r.fecha_corte_fuente === 'created_at') { <span class="aj-dim">(apertura del folio: no tiene hora de corte propia)</span> }
            </p>
          }
        </div>
        <app-freshness-pill measures="fetch" [since]="leidoEn()" label="Leído" />
      </header>

      <app-load-state [loading]="cargando() && !resumen()" [error]="error()" [skeletonRows]="4"
                      errorTitle="No se pudo leer el ajuste" (retry)="cargar()">
        @if (resumen(); as r) {
          <section class="aj-veredicto" [class.aj-ok]="r.terminado" aria-live="polite">
            <!-- [ICR.Z.PRUEBA] Un folio de prueba no termina en Kepler: se dice primero y en palabras. -->
            @if (r.es_prueba) {
              <p class="aj-veredicto-txt"><i class="pi pi-flag" aria-hidden="true"></i> <b>Folio de PRUEBA.</b> Estos documentos son de ensayo: no se descargan ni se capturan en Kepler.</p>
            } @else if (r.terminado) {
              <p class="aj-veredicto-txt"><i class="pi pi-check-circle" aria-hidden="true"></i> Inventario terminado: todos los documentos tienen acuse de Kepler.</p>
            } @else {
              <p class="aj-veredicto-txt"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> El inventario no está terminado hasta el acuse de Kepler.</p>
              <ul class="aj-falta">
                @for (f of r.falta.slice(0, 6); track f) { <li>{{ f }}</li> }
                @if (r.falta.length > 6) { <li class="aj-dim">y {{ r.falta.length - 6 }} más</li> }
              </ul>
            }
          </section>

          <app-metric-strip [items]="metricas()" ariaLabel="Importes del ajuste a costo sin IVA" />

          @if (mensaje(); as m) {
            <p class="aj-mensaje" [class.aj-mensaje-error]="m.error" role="status">{{ m.texto }}</p>
          }

          @for (g of grupos(); track g.id) {
          <section [attr.aria-labelledby]="'aj-docs-' + g.id" [class.aj-bloque]="g.tipo !== 'cierre'">
            <div class="aj-seccion-head">
              <h2 [id]="'aj-docs-' + g.id" class="aj-h2">{{ g.titulo }}</h2>
              @if (g.tipo === 'cierre' && puedeGenerar()) {
                <button pButton size="small" [disabled]="ocupado()" (click)="generar()">
                  <span class="p-button-icon p-button-icon-left pi pi-cog" aria-hidden="true"></span>
                  <span class="p-button-label">{{ hayGuardados() ? 'Generar de nuevo' : 'Generar ajuste' }}</span>
                </button>
              }
              <!-- [ICR.13+13.O15.4] El complemento se calcula primero (sin escribir) y se genera desde el diálogo. -->
              @if (g.tipo === 'complemento' && !r.es_prueba) {
                <button pButton size="small" [severity]="complementoEsPrimario() ? 'primary' : 'secondary'" [outlined]="!complementoEsPrimario()"
                        [disabled]="ocupado()" (click)="calcularComplemento()">
                  <span class="p-button-icon p-button-icon-left pi pi-calculator" aria-hidden="true"></span>
                  <span class="p-button-label">Calcular complemento</span>
                </button>
              }
            </div>
            @if (g.tipo === 'cierre' && r.forma === 'salida_y_entrada') {
              <!-- [ICR.8E.34] El orden importa y lo sabe quien captura: se dice aquí, no en una ayuda. -->
              <p class="aj-dim">Primero sale todo lo que Kepler tenía al corte y después entra todo lo contado. Al final va lo que corrigió Prevención: sale lo viejo y entra lo rectificado. Captúralos en ese orden.</p>
              @if (r.espera_a_prevencion; as e) {
                <p class="aj-espera"><i class="pi pi-clock" aria-hidden="true"></i> {{ num(e.productos) }} {{ e.productos === 1 ? 'producto espera' : 'productos esperan' }} a Prevención: en Kepler queda{{ e.productos === 1 ? '' : 'n' }} como {{ e.productos === 1 ? 'lo' : 'los' }} dejó el cierre hasta que termine de revisar y se capture su rectificación.</p>
              }
            }
            @if (g.seg) {
              <p class="aj-dim">Lo que Prevención rectificó después del inventario, contra lo que Kepler tenía al recontar. Van con la fecha del día en que se descargan.</p>
            }
            @if (g.tipo === 'complemento') {
              <p class="aj-dim">Lo que el cierre dejó como Kepler, a lo contado: no encontrados y negativos a cero. Con fecha del corte.</p>
            }
            @if (!g.lotes.length && g.tipo === 'complemento') {
              <p class="aj-dim">Sin generar.</p>
            } @else if (!g.lotes.length) {
              <p class="aj-dim">{{ r.estado_folio !== 'reconciled' ? 'El folio todavía no está reconciliado.' : 'Sin diferencias: no hay nada que mandar a Kepler.' }}</p>
            } @else {
              <p-table [value]="g.lotes" dataKey="huella" styleClass="surf-table surf-table--plain" [tableStyle]="{ width: '100%' }">
                <ng-template #header>
                  <tr>
                    <th scope="col" class="aj-ancho-btn"><span class="sr-only">Detalle</span></th>
                    <th scope="col">Documento</th>
                    <th scope="col" class="comm-num">Renglones</th>
                    <th scope="col" class="comm-num">Cantidad (unidad base)</th>
                    <th scope="col" class="comm-num">Importe a costo sin IVA</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Folio en Kepler</th>
                    <th scope="col"><span class="sr-only">Acción</span></th>
                  </tr>
                </ng-template>
                <ng-template #body let-l let-expanded="expanded">
                  <tr>
                    <td>
                      <button type="button" pButton [text]="true" size="small" severity="secondary" [pRowToggler]="l"
                              [attr.aria-label]="(expanded ? 'Ocultar renglones de ' : 'Ver renglones de ') + l.documento"
                              [attr.aria-expanded]="expanded">
                        <span class="p-button-icon pi" [class.pi-chevron-right]="!expanded" [class.pi-chevron-down]="expanded" aria-hidden="true"></span>
                      </button>
                    </td>
                    <td>
                      <b>{{ l.documento }}</b> {{ l.documento_nombre }}
                      @if (r.es_prueba) { <p-tag [value]="marcaPrueba" severity="warn"></p-tag> }
                      <div class="aj-dim">{{ seccionNombre(l) }}</div>
                    </td>
                    <td class="comm-num">{{ l.renglones }}</td>
                    <td class="comm-num">{{ num(l.cantidad_total) }}</td>
                    <td class="comm-num">
                      {{ pesos(l.importe_sin_iva) }}
                      @if (l.renglones_sin_costo > 0) { <div class="aj-dim">{{ l.renglones_sin_costo }} sin costo, no sumados</div> }
                    </td>
                    <td>
                      <p-tag [severity]="severidad(l)" [value]="estadoNombre(l)"></p-tag>
                      @if (l.difiere_del_calculo) { <div class="aj-aviso">ya no coincide con el cálculo</div> }
                    </td>
                    <td class="aj-num">{{ l.kepler_folio || '—' }}</td>
                    <td class="aj-acciones">
                      @switch (l.estado) {
                        @case ('generado') {
                          @if (r.es_prueba) {
                            <span class="aj-dim">No se descarga: es de prueba</span>
                          } @else {
                          <button pButton size="small" [severity]="esPrimario(l) ? 'primary' : 'secondary'" [outlined]="!esPrimario(l)" [disabled]="ocupado()" (click)="exportar(l, false)">
                            <span class="p-button-icon p-button-icon-left pi pi-download" aria-hidden="true"></span><span class="p-button-label">Descargar</span>
                          </button>
                          }
                        }
                        @case ('exportado') {
                          <button pButton size="small" [severity]="esPrimario(l) ? 'primary' : 'secondary'" [outlined]="!esPrimario(l)" [disabled]="ocupado()" (click)="abrirAcuse(l)">
                            <span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Capturar acuse</span>
                          </button>
                          <button pButton size="small" [text]="true" severity="secondary" [disabled]="ocupado()" (click)="exportar(l, true)">
                            <span class="p-button-label">Copia</span>
                          </button>
                        }
                        @case ('acusado') {
                          @if (!l.contraajuste_de) {
                            <button pButton size="small" [text]="true" severity="secondary" [disabled]="ocupado()" (click)="abrirContraajuste(l)">
                              <span class="p-button-label">Contraajustar</span>
                            </button>
                          }
                        }
                      }
                    </td>
                  </tr>
                </ng-template>
                <ng-template #expandedrow let-l>
                  <tr>
                    <td colspan="8">
                      <!-- Cada renglón es un REGISTRO (un producto del lote): en angosto se apila con su rótulo (.dt-stack). -->
                      <div class="aj-scroll dt-scope">
                        <table class="surf-table surf-table--plain aj-renglones dt-stack">
                          <thead><tr>
                            <th scope="col">SKU</th><th scope="col">Producto</th><th scope="col">Caso</th>
                            <!-- [ICR.Z7] Las cuatro cantidades van en la MISMA unidad: la base de Kepler del renglón
                                 (unit_label, la del teórico; lo contado ya viene convertido a ella). -->
                            <th scope="col" class="comm-num">{{ rotuloFoto(l) }}, en su unidad</th><th scope="col" class="comm-num">{{ rotuloContado(l) }}, en su unidad</th>
                            <th scope="col" class="comm-num">Libro al generar, en su unidad</th><th scope="col" class="comm-num">Cantidad a ajustar, en su unidad</th>
                            <th scope="col" class="comm-num">Costo unitario sin IVA</th><th scope="col" class="comm-num">Importe sin IVA</th>
                          </tr></thead>
                          <tbody>
                            @for (x of l.detalle ?? []; track x.sku) {
                              <tr>
                                <td role="cell" data-label="SKU" class="aj-num">{{ x.sku }}</td>
                                <td role="cell" data-label="Producto">{{ x.nombre || '—' }}</td>
                                <td role="cell" data-label="Caso">{{ casoNombre(x.caso) }}</td>
                                <td role="cell" [attr.data-label]="rotuloFoto(l)" class="comm-num">{{ x.foto === null ? num(x.foto) : num(x.foto) + ' ' + (x.unidad || '') }}</td>
                                <td role="cell" [attr.data-label]="rotuloContado(l)" class="comm-num">{{ x.contado === null ? (x.caso === 'salida_total' ? '—' : 'no contado') : num(x.contado) + ' ' + (x.unidad || '') }}</td>
                                <td role="cell" data-label="Libro al generar" class="comm-num">{{ x.libro_al_generar === null ? num(x.libro_al_generar) : num(x.libro_al_generar) + ' ' + (x.unidad || '') }}</td>
                                <td role="cell" data-label="Cantidad a ajustar" class="comm-num">{{ num(x.cantidad) }} {{ x.unidad }}</td>
                                <td role="cell" data-label="Costo unitario sin IVA" class="comm-num" [title]="x.costo_fuente || ''">{{ x.costo_unitario === null ? 'sin costo' : pesos(x.costo_unitario, 4) }}</td>
                                <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ x.importe_sin_iva === null ? 'sin costo' : pesos(x.importe_sin_iva) }}</td>
                              </tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    </td>
                  </tr>
                </ng-template>
              </p-table>
            }
          </section>
          }

          @if (r.se_resuelve_capturando.length) {
            <section aria-labelledby="aj-capturar" class="aj-bloque">
              <h2 id="aj-capturar" class="aj-h2">No se ajustan: se resuelven capturando el documento en Kepler ({{ r.se_resuelve_capturando.length }})</h2>
              <ul class="aj-lista">
                @for (x of r.se_resuelve_capturando; track x.sku) {
                  <li><span class="aj-num">{{ x.sku }}</span> {{ x.nombre }} · diferencia <b class="aj-num">{{ num(x.diferencia) }} {{ x.unidad }}</b> · {{ x.causa_nombre || x.causa }}</li>
                }
              </ul>
              @if (r.documentos_candidatos === null) {
                <p class="aj-dim">Documentos del corte: NO MEDIDO en esta base.</p>
              } @else if (r.documentos_candidatos.length) {
                <p class="aj-dim">Traspasos en camino al corte (candidatos del folio; el documento por producto no se conoce):</p>
                <ul class="aj-lista">
                  @for (d of r.documentos_candidatos; track d.tipo + d.serie + d.folio) {
                    <li class="aj-num">{{ d.tipo }} {{ d.serie }}-{{ d.folio }} · {{ d.capturado }} · {{ d.contraparte | sucursal }}</li>
                  }
                </ul>
              }
            </section>
          }

          @if (r.bloqueos.length) {
            <section aria-labelledby="aj-bloq" class="aj-bloque">
              <h2 id="aj-bloq" class="aj-h2">Bloqueados ({{ r.bloqueos.length }}): se resuelven en el folio antes de generar</h2>
              <ul class="aj-lista">
                @for (b of r.bloqueos; track b.sku) { <li><span class="aj-num">{{ b.sku }}</span> · {{ b.motivo }}</li> }
              </ul>
            </section>
          }

          <section class="aj-bloque aj-declarado" aria-label="Lo que se declara">
            <p class="aj-dim"><i class="pi pi-info-circle" aria-hidden="true"></i>
              Escritura directa a Kepler: {{ r.escritor.puede_escribir ? 'encendida' : 'apagada' }}. {{ r.escritor.motivos[0] }}</p>
            @for (d of r.declarado; track d) { <p class="aj-dim">{{ d }}</p> }
          </section>
        }
      </app-load-state>
    </div>

    <p-dialog header="Acuse de Kepler" [(visible)]="acuseVisible" [modal]="true" [style]="{ width: '28rem' }" [breakpoints]="{ '640px': '95vw' }">
      @if (loteActivo(); as l) {
        <form (ngSubmit)="acusar()" class="aj-form">
          <p class="aj-dim">{{ l.documento }} {{ l.documento_nombre }} · {{ seccionNombre(l) }}. Lo captura en Kepler quien no contó ni reconcilió.</p>
          <label for="aj-folio">Folio con que Kepler registró el documento</label>
          <input pInputText id="aj-folio" name="folio" [(ngModel)]="folioKepler" maxlength="40" autocomplete="off" required />
          <label for="aj-notas">Notas (opcional)</label>
          <input pInputText id="aj-notas" name="notas" [(ngModel)]="notas" maxlength="500" autocomplete="off" />
          <div class="aj-form-pie">
            <button pButton type="button" [text]="true" severity="secondary" (click)="acuseVisible = false"><span class="p-button-label">Cancelar</span></button>
            <button pButton type="submit" [disabled]="ocupado() || !folioKepler.trim()"><span class="p-button-label">Guardar acuse</span></button>
          </div>
        </form>
      }
    </p-dialog>

    <!-- [ICR.13+13.O15.4] Lo que saldría, antes de escribir nada: por motivo, en pesos sin IVA, y lo que se queda fuera. -->
    <p-dialog header="Complemento: todo a lo contado" [(visible)]="complementoVisible" [modal]="true" [style]="{ width: '34rem' }" [breakpoints]="{ '640px': '95vw' }">
      @if (simulacion(); as s) {
        <div class="aj-form">
          @if (s.bloqueos.length) {
            <p class="aj-mensaje-error"><i class="pi pi-times-circle" aria-hidden="true"></i> No se genera: {{ cuantos(s.bloqueos.length, 'producto ya no coincide', 'productos ya no coinciden') }} con lo que dio el cierre.</p>
            <ul class="aj-lista">
              @for (b of s.bloqueos.slice(0, 8); track b.sku) { <li><span class="aj-num">{{ b.sku }}</span> · {{ b.motivo }}</li> }
              @if (s.bloqueos.length > 8) { <li class="aj-dim">y {{ s.bloqueos.length - 8 }} más</li> }
            </ul>
          } @else if (!s.lotes.length) {
            <p>No hay nada que mandar a Kepler: todo lo contado ya está en el ajuste del cierre.</p>
          } @else {
            <table class="surf-table surf-table--plain aj-sim" aria-label="Lo que entra al complemento">
              <thead><tr><th scope="col">Motivo</th><th scope="col" class="comm-num">Productos</th></tr></thead>
              <tbody>
                @for (c of porMotivo(s.por_clase); track c.motivo) {
                  <tr><td>{{ c.motivo }}</td><td class="comm-num">{{ num(c.n) }}</td></tr>
                }
              </tbody>
            </table>
            <ul class="aj-lista">
              @for (l of s.lotes; track l.documento) {
                <li><b>{{ l.documento }}</b> {{ l.documento_nombre }} · {{ num(l.renglones) }} renglones · <span class="aj-num">{{ pesos(l.importe_sin_iva) }}</span> sin IVA
                  @if (l.renglones_sin_costo) { <span class="aj-dim">({{ l.renglones_sin_costo }} sin costo, no sumados)</span> }
                </li>
              }
            </ul>
            <p class="aj-dim">Con fecha del corte, {{ resumen()?.fecha_documento }}.</p>
          }
          @if (porMotivo(s.fuera).length) {
            <p class="aj-dim">No entran: {{ textoFuera(s.fuera) }}.</p>
          }
          <div class="aj-form-pie">
            <button pButton type="button" [text]="true" severity="secondary" (click)="complementoVisible = false"><span class="p-button-label">Cancelar</span></button>
            <button pButton type="button" [disabled]="ocupado() || !!s.bloqueos.length || !s.lotes.length" (click)="generarComplemento()">
              <span class="p-button-label">Generar complemento</span>
            </button>
          </div>
        </div>
      }
    </p-dialog>

    <p-dialog header="Contraajuste" [(visible)]="contraVisible" [modal]="true" [style]="{ width: '28rem' }" [breakpoints]="{ '640px': '95vw' }">
      @if (loteActivo(); as l) {
        <form (ngSubmit)="contraajustar()" class="aj-form">
          <p class="aj-dim">Crea un documento {{ l.documento === 'N-A-30' ? 'N-D-30' : 'N-A-30' }} con los mismos renglones, ligado a este. El original no se edita.</p>
          <label for="aj-motivo">Motivo</label>
          <input pInputText id="aj-motivo" name="motivo" [(ngModel)]="motivo" maxlength="300" autocomplete="off" required />
          <div class="aj-form-pie">
            <button pButton type="button" [text]="true" severity="secondary" (click)="contraVisible = false"><span class="p-button-label">Cancelar</span></button>
            <button pButton type="submit" severity="danger" [disabled]="ocupado() || motivo.trim().length < 5"><span class="p-button-label">Crear contraajuste</span></button>
          </div>
        </form>
      }
    </p-dialog>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    @container (max-width: 40rem) { .aj-acciones { white-space: normal; } .aj-head { flex-direction: column; } }
    .aj-head { display: flex; flex-wrap: wrap; gap: var(--sp-3); justify-content: space-between; align-items: flex-start; }
    .aj-volver { color: var(--text-muted); font-size: var(--fs-sm); text-decoration: none; }
    .aj-volver:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .aj-titulo { margin: var(--sp-1) 0 0; font-size: var(--fs-xl); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .aj-sub { margin: var(--sp-1) 0 0; color: var(--text-main); }
    .aj-num { font-variant-numeric: tabular-nums; }
    .aj-dim { color: var(--text-muted); font-size: var(--fs-sm); margin: var(--sp-1) 0 0; }
    .aj-veredicto { border: 1px solid var(--border-color); border-radius: var(--r-lg); padding: var(--sp-3) var(--sp-4); margin: var(--sp-3) 0; }
    .aj-veredicto-txt { margin: 0; font-size: var(--fs-lg); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .aj-ok .aj-veredicto-txt { color: var(--ok-fg); }
    .aj-falta { margin: var(--sp-2) 0 0; padding-left: var(--sp-5); color: var(--text-main); }
    .aj-mensaje { margin: var(--sp-2) 0; color: var(--text-main); }
    .aj-mensaje-error { color: var(--bad-fg); }
    .aj-seccion-head { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-2); margin-top: var(--sp-4); }
    .aj-h2 { margin: 0 0 var(--sp-2); font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .aj-aviso { color: var(--warn-fg); font-size: var(--fs-sm); }
    .aj-acciones { white-space: nowrap; }
    .aj-espera { margin: var(--sp-2) 0; color: var(--text-main); }
    .aj-ancho-btn { width: 3rem; }
    .aj-scroll { overflow-x: auto; }
    .aj-renglones { width: 100%; font-size: var(--fs-sm); }
    .aj-bloque { margin-top: var(--sp-5); }
    .aj-lista { margin: 0; padding-left: var(--sp-5); font-size: var(--fs-sm); color: var(--text-main); }
    .aj-declarado { border-top: 1px solid var(--border-color); padding-top: var(--sp-3); }
    .aj-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .aj-sim { width: 100%; font-size: var(--fs-sm); }
    .aj-form-pie { display: flex; justify-content: flex-end; gap: var(--sp-2); margin-top: var(--sp-3); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `],
})
export class ComercialInventoryAjusteKeplerComponent implements OnInit {
  readonly cuantos = cuantos;
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = `${environment.apiUrl}/commercial/inventory/counts`;

  /** Si se incrusta en el detalle; si no, se lee `:id` de la ruta. */
  readonly countId = input<string | null>(null);
  private readonly idDeRuta = signal<string | null>(null);
  readonly id = computed(() => this.countId() ?? this.idDeRuta());

  readonly resumen = signal<AjusteResumen | null>(null);
  /** `[ICR.Z.PRUEBA]` La marca de los lotes de un folio de prueba (la misma del servidor). */
  readonly marcaPrueba = MARCA_FOLIO_DE_PRUEBA;
  readonly cargando = signal(false);
  readonly ocupado = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);
  readonly mensaje = signal<{ texto: string; error: boolean } | null>(null);
  readonly loteActivo = signal<AjusteLote | null>(null);
  acuseVisible = false;
  contraVisible = false;
  folioKepler = '';
  notas = '';
  motivo = '';

  /**
   * `[ICR.SEG.7]` `[ICR.13+13.O15.4]` Tres grupos: el cierre siempre; el complemento «todo a lo contado» si el folio lo admite (13+13
   * cerrado) o ya lo tiene; las rectificaciones de Prevención sólo si hay. Una sola tabla para los tres.
   */
  readonly grupos = computed<{ id: string; tipo: 'cierre' | 'complemento' | 'seguimiento'; titulo: string; seg: boolean; lotes: AjusteLote[] }[]>(() => {
    const r = this.resumen();
    if (!r) return [];
    const seg = r.seguimiento ?? [];
    const comp = r.complemento ?? [];
    return [
      { id: 'cierre', tipo: 'cierre' as const, titulo: r.ajuste_inicial ? 'Ajuste inicial: documentos para Kepler' : 'Documentos para Kepler', seg: false, lotes: r.lotes },
      ...(r.complemento_disponible || comp.length ? [{ id: 'complemento', tipo: 'complemento' as const, titulo: 'Complemento: todo a lo contado', seg: false, lotes: comp }] : []),
      ...(seg.length ? [{ id: 'seguimiento', tipo: 'seguimiento' as const, titulo: `Rectificaciones de Prevención (${seg.length})`, seg: true, lotes: seg }] : []),
    ];
  });

  /** `[ICR.13+13.O15.4]` La simulación del complemento que se ve en el diálogo antes de generar. */
  readonly simulacion = signal<AjusteComplementoRespuesta | null>(null);
  complementoVisible = false;

  readonly hayGuardados = computed(() => (this.resumen()?.lotes ?? []).some((l) => l.id !== null));
  /**
   * (auditoría de diseño, 2-dic) UN solo botón principal en la pantalla: el siguiente paso del lote
   * más atrasado. Generar va primero (botón de la sección); si no, el primer lote por descargar, y si
   * no, el primero que espera su acuse. Los demás pasos quedan como secundarios.
   */
  readonly lotePrimario = computed<string | null>(() => {
    if (this.puedeGenerar()) return null;
    // `[ICR.SEG.7]` Primero el cierre; las rectificaciones de Prevención, sólo cuando el cierre no espera nada.
    const siguiente = (ls: AjusteLote[]) => (ls.find((l) => l.estado === 'generado') ?? ls.find((l) => l.estado === 'exportado'))?.huella ?? null;
    // `[ICR.13+13.O15.4]` Después del cierre, el complemento; las rectificaciones de Prevención al final.
    return siguiente(this.resumen()?.lotes ?? []) ?? siguiente(this.resumen()?.complemento ?? []) ?? siguiente(this.resumen()?.seguimiento ?? []);
  });
  esPrimario(l: AjusteLote): boolean {
    return l.huella === this.lotePrimario();
  }
  /** `[ICR.13+13.O15.4]` «Calcular complemento» es el paso principal sólo si nada más espera y el complemento no existe. */
  readonly complementoEsPrimario = computed(() => {
    const r = this.resumen();
    return !!r?.complemento_disponible && !(r.complemento ?? []).length && !this.puedeGenerar() && this.lotePrimario() === null;
  });
  readonly puedeGenerar = computed(() => {
    const r = this.resumen();
    return !!r && r.tipo === 'full' && r.estado_folio === 'reconciled'
      && r.lotes.some((l) => l.estado === 'sin_generar' || (l.estado === 'generado' && l.difiere_del_calculo));
  });

  readonly metricas = computed<MetricStripItem[]>(() => {
    const r = this.resumen();
    if (!r) return [];
    const espera = r.espera_a_prevencion;
    return [
      // (auditoría de diseño, 2-dic) Sin tono rojo: un neto negativo es merma, no un error de la pantalla.
      { label: 'Neto a costo sin IVA', value: r.neto_sin_iva, format: 'currency2', tone: 'default',
        sub: espera ? 'sin contar lo que revisa Prevención' : 'entradas − salidas' },
      // `[ICR.8E.44]` Está con lo contado al cierre: sin esta cifra, entradas − salidas no da el neto.
      ...(espera ? [{ label: 'Espera a Prevención, sin IVA', value: espera.sin_iva, format: 'currency2' as const, sub: `diferencia de ${cuantos(espera.productos, 'producto', 'productos')} por revisar` }] : []),
      { label: 'Entradas (N-A-30) sin IVA', value: r.bruto.entradas_sin_iva, format: 'currency2' },
      { label: 'Salidas (N-D-30) sin IVA', value: r.bruto.salidas_sin_iva, format: 'currency2' },
      { label: 'Renglones sin costo', value: r.renglones_sin_costo, format: 'number', tone: r.renglones_sin_costo ? 'warn' : 'muted',
        sub: 'se ajustan, no se suman' },
    ];
  });

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      this.idDeRuta.set(p.get('id'));
      this.cargar();
    });
  }

  cargar(): void {
    const id = this.id();
    if (!id) return;
    this.cargando.set(true);
    this.error.set(null);
    this.http.get<AjusteResumen>(`${this.base}/${id}/ajuste-kepler`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.resumen.set(r); this.leidoEn.set(new Date()); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.cargando.set(false); this.error.set(textoDeError(e, 'Error al leer el ajuste.')); },
    });
  }

  generar(): void {
    const id = this.id();
    if (!id || this.ocupado()) return;
    this.ocupado.set(true);
    this.http.post<AjusteGenerarRespuesta>(`${this.base}/${id}/ajuste-kepler/generar`, {}).subscribe({
      next: (g) => {
        this.resumen.set(g.resumen);
        this.leidoEn.set(new Date());
        const extra = g.requieren_contraajuste.length ? ` · ${cuantos(g.requieren_contraajuste.length, 'ya exportado pide', 'ya exportados piden')} contraajuste` : '';
        this.mensaje.set({ texto: `${cuantos(g.creados, 'documento nuevo', 'documentos nuevos')}, ${cuantos(g.actualizados, 'actualizado', 'actualizados')}, ${g.sin_cambio} sin cambio${extra}.`, error: false });
        this.ocupado.set(false);
      },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.mensaje.set({ texto: textoDeError(e, 'No se pudo generar.'), error: true }); },
    });
  }

  exportar(l: AjusteLote, copia: boolean): void {
    const id = this.id();
    if (!id || !l.id || this.ocupado()) return;
    this.ocupado.set(true);
    this.http.post<AjusteExportarRespuesta>(`${this.base}/${id}/ajuste-kepler/lotes/${l.id}/exportar`, { copia }).subscribe({
      next: (x) => {
        descargar(x.archivo.nombre, x.archivo.contenido);
        this.ocupado.set(false);
        this.mensaje.set({ texto: copia ? 'Copia descargada: no la captures de nuevo.' : `Descargado ${x.archivo.nombre}. Captúralo en Kepler y registra el acuse.`, error: false });
        this.cargar();
      },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.mensaje.set({ texto: textoDeError(e, 'No se pudo exportar.'), error: true }); },
    });
  }

  /** `[ICR.13+13.O15.4]` Calcula el complemento sin escribir nada y lo muestra para confirmar. */
  calcularComplemento(): void {
    const id = this.id();
    if (!id || this.ocupado()) return;
    this.ocupado.set(true);
    this.http.post<AjusteComplementoRespuesta>(`${this.base}/${id}/ajuste-kepler/complemento`, { simular: true }).subscribe({
      next: (s) => { this.ocupado.set(false); this.simulacion.set(s); this.complementoVisible = true; },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.mensaje.set({ texto: textoDeError(e, 'No se pudo calcular el complemento.'), error: true }); },
    });
  }

  generarComplemento(): void {
    const id = this.id();
    if (!id || this.ocupado()) return;
    this.ocupado.set(true);
    this.http.post<AjusteComplementoRespuesta>(`${this.base}/${id}/ajuste-kepler/complemento`, {}).subscribe({
      next: (g) => {
        this.ocupado.set(false);
        this.complementoVisible = false;
        this.resumen.set(g.resumen);
        this.leidoEn.set(new Date());
        this.mensaje.set({ texto: g.creados || g.actualizados ? 'Complemento generado: descárgalo y captúralo en Kepler.' : 'El complemento ya estaba generado: sin cambios.', error: false });
      },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.mensaje.set({ texto: textoDeError(e, 'No se generó el complemento.'), error: true }); },
    });
  }

  /** Las clases del cierre en palabras, con su cuenta, de mayor a menor. */
  porMotivo(m: Record<string, number>): { motivo: string; n: number }[] {
    const acc = new Map<string, number>();
    for (const [k, n] of Object.entries(m ?? {})) { const t = MOTIVO_DE_CLASE[k] ?? k; acc.set(t, (acc.get(t) ?? 0) + n); }
    return [...acc].map(([motivo, n]) => ({ motivo, n })).sort((a, b) => b.n - a.n);
  }

  textoFuera(m: Record<string, number>): string {
    return this.porMotivo(m).map((x) => `${this.num(x.n)} ${x.motivo.toLowerCase()}`).join(' · ');
  }

  abrirAcuse(l: AjusteLote): void { this.loteActivo.set(l); this.folioKepler = ''; this.notas = ''; this.acuseVisible = true; }
  abrirContraajuste(l: AjusteLote): void { this.loteActivo.set(l); this.motivo = ''; this.contraVisible = true; }

  acusar(): void {
    const id = this.id();
    const l = this.loteActivo();
    if (!id || !l?.id || this.ocupado() || !this.folioKepler.trim()) return;
    this.ocupado.set(true);
    this.http.post<AjusteLote>(`${this.base}/${id}/ajuste-kepler/lotes/${l.id}/acuse`, { kepler_folio: this.folioKepler.trim(), notas: this.notas.trim() || undefined }).subscribe({
      next: () => { this.ocupado.set(false); this.acuseVisible = false; this.mensaje.set({ texto: `Acuse guardado: ${this.folioKepler.trim()}.`, error: false }); this.cargar(); },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.mensaje.set({ texto: textoDeError(e, 'No se pudo guardar el acuse.'), error: true }); },
    });
  }

  contraajustar(): void {
    const id = this.id();
    const l = this.loteActivo();
    if (!id || !l?.id || this.ocupado() || this.motivo.trim().length < 5) return;
    this.ocupado.set(true);
    this.http.post<AjusteLote>(`${this.base}/${id}/ajuste-kepler/lotes/${l.id}/contraajuste`, { motivo: this.motivo.trim() }).subscribe({
      next: () => { this.ocupado.set(false); this.contraVisible = false; this.mensaje.set({ texto: 'Contraajuste creado: descárgalo y captúralo en Kepler.', error: false }); this.cargar(); },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.mensaje.set({ texto: textoDeError(e, 'No se pudo crear el contraajuste.'), error: true }); },
    });
  }

  seccionNombre(l: AjusteLote): string {
    if (l.contraajuste_de) return 'Contraajuste de un documento ya capturado';
    if (l.seccion === 'seguimiento') return 'Rectificación de Prevención';
    if (l.seccion === 'complemento') return 'Complemento: a lo contado';
    if (l.seccion === 'prevencion') return l.documento === 'N-A-30' ? 'Entrada de lo que contó Prevención' : 'Salida de lo que corrigió Prevención';
    if (l.seccion === 'folio' && this.resumen()?.forma === 'salida_y_entrada') return l.documento === 'N-D-30' ? 'Salida de todo el inventario' : 'Entrada de lo contado';
    return l.seccion === 'folio' ? 'Del folio' : 'Negativos fuera del folio (suben a cero)';
  }

  /** Contra qué se compara lo contado: cambia según de dónde sale el documento. */
  rotuloFoto(l: AjusteLote): string {
    if (l.seccion === 'seguimiento') return 'Kepler al recontar';
    return l.seccion === 'prevencion' ? 'Antes de rectificar' : 'Foto del corte';
  }
  rotuloContado(l: AjusteLote): string {
    return l.seccion === 'seguimiento' || l.seccion === 'prevencion' ? 'Recuento' : 'Contado';
  }

  estadoNombre(l: AjusteLote): string {
    return ({ sin_generar: 'Sin generar', generado: 'Por descargar', exportado: 'Falta acuse', acusado: 'En Kepler', contraajustado: 'Contraajustado' } as const)[l.estado];
  }

  severidad(l: AjusteLote): Severidad {
    return ({ sin_generar: 'secondary', generado: 'info', exportado: 'warn', acusado: 'success', contraajustado: 'secondary' } as const)[l.estado];
  }

  casoNombre(c: string): string {
    const m: Record<string, string> = {
      sobrante: 'Sobrante', faltante: 'Faltante', no_contado_pasa_a_cero: 'No contado: pasa a cero',
      negativo_no_contado: 'Negativo no contado: sube a cero', negativo_aplastado_no_contado: 'Negativo (foto en 0) no contado',
      negativo_aplastado_contado: 'Negativo (foto en 0) contado', negativo_fuera_del_folio: 'Negativo fuera del folio',
      salida_total: 'Sale todo lo del corte', entrada_del_cierre: 'Entra lo contado', entrada_de_prevencion: 'Lo contó Prevención', salida_de_lo_viejo: 'Sale lo viejo',
    };
    return m[c] ?? c;
  }

  num(v: number | string | null | undefined): string {
    if (v === null || v === undefined) return '—';
    return Number(v).toLocaleString('es-MX', { maximumFractionDigits: 4 });
  }

  pesos(v: number | string, dec = 2): string {
    return Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
}

/** `[ICR.13+13.O15.4]` La clase con que cerró cada producto, en palabras de quien usa la pantalla. */
const MOTIVO_DE_CLASE: Readonly<Record<string, string>> = {
  CX: 'Diferencia de más de 50 %', C0: 'Diferencia sin confirmar', C1: 'Diferencia sin confirmar', C2: 'Sobrante sin verificar',
  A2: 'Tercer conteo sin mayoría', D: 'No se encontró', DV: 'No se encontró y se vendió después del corte',
  E1: 'Negativo en Kepler, no se contó', U: 'Posible error de unidad', N: 'Contado en una unidad sin equivalencia',
  K: 'Sin clave en Kepler', P: 'Pasó a Prevención', X: 'Fuera del conteo', E0: 'En cero y no se contó', '(sin clase)': 'En cero y no se contó',
};

function textoDeError(e: HttpErrorResponse, defecto: string): string {
  const m = (e.error as { message?: unknown } | null)?.message;
  return typeof m === 'string' ? m : defecto;
}

/** Descarga un texto como archivo, sin dependencias. */
function descargar(nombre: string, contenido: string): void {
  const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
