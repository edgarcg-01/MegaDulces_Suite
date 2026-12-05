import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import {
  ETIQUETA_TIPO_REUNION, ETIQUETA_SITUACION_REUNION, MAX_NOTA_PERIODICIDAD,
  type FichaDeVenta, type FichaRevision, type FilaRevision, type ListaRevision, type PeriodoRevision, type SituacionRevision,
  type TipoReunion,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { ContactosProveedorComponent } from '../components/contactos-proveedor.component';
import { PROVEEDORES_TABS } from '../proveedores-tabs';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { RevisionProveedoresService } from '../revision-proveedores.service';
import { fechaMx, ptDialogoTactil } from '../acuerdos-proveedores';
import { diaCorto, diaLargo } from '../citas-proveedores';
import { enlacePedirVisita } from '../visitas-proveedores';
import {
  agendarRevision, categoriaEnPalabras, categoriasDeEntrada, enLaVista, etiquetaSituacion, filtrarRevision, historiaEnPalabras,
  mesEnPalabras, OPCIONES_PERIODICIDAD, periodicidadEnPalabras, pesoEnPalabras, pesos, pesosConCentavos, pisoEnPalabras,
  plazoEnPalabras, proveedorEnPalabras, respuestaRevision, saldoDeCartera, SEVERIDAD_REVISION, situacionAparte,
  ultimaEnPalabras, ventanaEnPalabras, type VistaRevision,
} from '../revision-proveedores';

/**
 * `[PQ.3.9]` Compras › Proveedores › **Revisión** (anexo C §10.21; DC10, DC47, DC49).
 *
 * Diseño, por escrito ANTES de la plantilla (skill `diseno` §0a/§0b; el detalle de los doce pasos vive en §10.21):
 *  1. **Propósito.** «¿A qué proveedor le debemos la revisión de negocio de este periodo?». El acto que cierra: agendarla
 *     (en Citas, con el proveedor y el tipo puestos). La ficha contesta otra pregunta —«¿cómo vamos con él?»— y por eso
 *     es el detalle, no la pantalla.
 *  2. **Quién entra.** Los de Citas (DC41): ven 8 roles, agendan 7. La periodicidad la fija la gerencia de compras con la
 *     llave del ciclo (DC10).
 *  3. **El estado real** (prod, 2026-11-29): el 80 % de la compra son 48 proveedores y ninguno tiene revisión: los 48 por
 *     programar. Por eso arriba va cuántos faltan y cuándo cierra el trimestre, y el renglón lleva «Agendar revisión».
 *  4. **Nivel 0.** La respuesta y cinco cifras que filtran (por programar, sin minuta, agendadas, hechas, a pedido). La
 *     lista: lo que falta primero y, dentro, lo que más pesa; proveedor con su periodicidad, peso, situación, última.
 *  5. **Qué no ve.** Los «a pedido» (a un clic, con su conteo); la minuta y la gente de cada reunión (en Citas); los
 *     acuerdos uno por uno (en Acuerdos).
 *  6. **Desglose.** Cifra → la lista filtrada. Renglón → la ficha en side-peek (compra mes a mes, reuniones, acuerdos,
 *     plazo, cartera, surtido, Mercadotecnia, lo no medido declarado) → Citas (`?reunion=`), Acuerdos (`?q=`), Calendario,
 *     y el estado de cuenta en Finanzas sólo con su llave (DC49).
 *  7. **Accesibilidad.** Buscador común (`[BU]`), todo con teclado, la situación en palabras (el color acompaña), lo no
 *     medido con su porqué.
 *  8. **Ligas.** Viene del embudo del Calendario (el mismo 80 %); va a Citas a agendar.
 *  9. **¿Le toca?** La lista y la periodicidad, aquí; la reunión, en Citas; los acuerdos, en Acuerdos.
 * 10. **Maqueta.** La de Acuerdos: cabecera, pestañas, respuesta, tira, barra, tabla densa + side-peek.
 * 11. **Aceptación.** 44 px al dedo; nada se sale a 390 px; ningún cero mientras carga o con error; montos con su base.
 * 12. **Lo que no resuelve.** La tendencia anual (historia de OC escalonada) y el tiempo de entrega (PQ.3.27).
 *
 * `[PQ.3.30]` **El lado venta de la ficha** (anexo C §10.22; DC48, DC50, DC51, DC52), las cinco preguntas:
 *  1. **Qué ve y en qué orden**: justo después de la compra (las dos mitades de la mesa), la venta de su línea sin
 *     impuestos y su margen; el periodo dicho (y por qué no es el trimestre cerrado); lo que quedó fuera (U-D-12); las
 *     categorías que juntan el 80 % de su venta con su parte de la categoría; dónde se vende, con las rutas juntas.
 *  2. **Qué no ve**: la venta por producto (Tienda › Análisis), la comparación contra el periodo anterior (no hay uno
 *     completo en Kepler) y el share de mercado externo (sólo si el proveedor lo trae).
 *  3. **Accesibilidad**: cada monto con su base, «sin dato» en vez de un % vacío, el resto de las categorías a un clic,
 *     tablas con su nombre para el lector de pantalla.
 *  4. **Ligas**: llega aparte (1–4 s) con su propio estado de carga; la ficha del lado proveedor no la espera.
 *  5. **¿Le toca?** Sí: DC11 pidió la venta en la ficha. Canal y principales clientes se declaran (PQ.3.31).
 *
 * `[PQ.3.32]` **Los contactos del proveedor** (anexo C §10.27; DC65–DC67): el componente `app-contactos-proveedor`, justo
 * bajo los botones que los usan (agendar, pedir visita por WhatsApp), con su propio estado de carga. Sus cinco preguntas
 * viven en ese componente.
 *
 * Jerarquía (§Q.5): primario = la respuesta y el proveedor de cada renglón; secundario = situación y peso; terciario =
 * periodicidad, clave y última revisión.
 */
@Component({
  selector: 'app-compras-revision',
  standalone: true,
  imports: [
    FormsModule, RouterLink, ButtonModule, TableModule, TagModule, DialogModule, InputTextModule, SelectModule, TextareaModule,
    LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SegmentedComponent, SidePeekComponent, PageTabsComponent,
    ContactosProveedorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page rv-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Revisión de negocio</h1>
          <p class="surf-page-sub">
            <span>A qué proveedor le debemos la revisión de este periodo, y con qué números llegamos.</span>
          </p>
        </div>
        <div class="rv-head-acc">
          <app-freshness-pill measures="fetch" [since]="cargadoEn()" />
        </div>
      </header>

      <app-page-tabs [tabs]="tabs" />

      @if (aviso()) { <p class="rv-aviso" role="status">{{ aviso() }}</p> }

      <!-- La respuesta y las cifras SÓLO con la lista leída: cargando o con error no se dibuja un cero. -->
      @if (lista(); as l) {
        @if (!error()) {
          <p class="rv-respuesta" role="status">{{ respuestaTexto() }}</p>
          <app-metric-strip [items]="kpis()" density="compact" ariaLabel="Revisiones de negocio" (drill)="irA($event)" />
          @if (!l.peso.measured) { <p class="rv-error" role="alert">{{ l.peso.note }}</p> }
        }
      }

      <div class="rv-barra">
        <app-segmented [options]="opcionesVista()" [value]="vista()" (valueChange)="cambiarVista($event)" ariaLabel="Con revisión periódica o a pedido" />
        <input pInputText type="search" class="rv-buscar" [ngModel]="q()" (ngModelChange)="q.set($event)"
               placeholder="Buscar proveedor o clave" aria-label="Buscar proveedor o clave" autocomplete="off" />
        @if (situacion(); as s) {
          <button pButton type="button" class="p-button-sm p-button-text" (click)="situacion.set(null)" [attr.aria-label]="'Quitar el filtro ' + etiqueta(s)">
            <span class="p-button-label">Sólo {{ etiqueta(s).toLowerCase() }} ✕</span>
          </button>
        }
      </div>

      <app-load-state class="dt-scope" [loading]="cargando()" [error]="error()" [isEmpty]="vacio()" [skeletonRows]="8"
                      emptyIcon="pi-briefcase" [emptyTitle]="vacioTitulo()" [emptyHint]="vacioPista()" (retry)="cargar()">
        <p-table [value]="filtrados()" dataKey="supplier_code" class="rv-table dt-stack surf-table surf-table--plain surf-table--sticky" size="small"
                 [rowHover]="true" [tableStyle]="{ 'min-width': '44rem' }">
          <ng-template #header>
            <tr>
              <th>Proveedor</th>
              <th class="rv-num">Peso en la compra</th>
              <th>Revisión del periodo</th>
              <th>Última</th>
              <th><span class="rv-sr">Acciones</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-f>
            <tr>
              <td role="cell" data-label="Proveedor">
                <div class="rv-celda">
                  <button type="button" class="rv-link" (click)="abrir(f)" [attr.aria-label]="'Ver la ficha de ' + proveedor(f)">{{ proveedor(f) }}</button>
                  <span class="rv-sub">{{ f.supplier_code }} · {{ periodicidad(f) }}</span>
                </div>
              </td>
              <td role="cell" data-label="Peso en la compra" class="rv-num">{{ peso(f) }}</td>
              <td role="cell" data-label="Revisión del periodo">
                <div class="rv-celda">
                  @if (f.situacion) { <p-tag [value]="etiqueta(f.situacion)" [severity]="sev(f.situacion)" /> }
                  @else { <span>A pedido</span> }
                  @if (aparte(f); as p) { <span class="rv-sub">{{ p }}</span> }
                </div>
              </td>
              <td role="cell" data-label="Última">
                <div class="rv-celda">
                  <span>{{ ultima(f) }}</span>
                  @if (f.acuerdos_abiertos) { <span class="rv-sub">{{ f.acuerdos_abiertos }} acuerdo{{ f.acuerdos_abiertos === 1 ? '' : 's' }} abierto{{ f.acuerdos_abiertos === 1 ? '' : 's' }}</span> }
                </div>
              </td>
              <td role="cell" data-label="Acciones">
                <div class="rv-acc">
                  @if (puedeAgendar() && f.situacion === 'por_programar') {
                    <a pButton class="p-button-sm p-button-text" [routerLink]="['/compras/citas']" [queryParams]="agendar(f)"
                       [attr.aria-label]="'Agendar la revisión de ' + proveedor(f)"><span class="p-button-label">Agendar revisión</span></a>
                  }
                </div>
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="5" class="rv-nota">Ningún proveedor con esos filtros.</td></tr>
          </ng-template>
        </p-table>
      </app-load-state>

      <!-- ===== La ficha del proveedor ===== -->
      <app-side-peek [open]="!!sel()" (openChange)="!$event && cerrar()" [width]="560"
                     [title]="sel() ? proveedor(sel()!) : 'Proveedor'"
                     [subtitle]="sel() ? sel()!.supplier_code + ' · ' + periodicidad(sel()!) : null">
        @if (sel(); as f) {
          <div class="rv-peek">
            <section>
              <div class="rv-peek-estado">
                @if (f.situacion) { <p-tag [value]="etiqueta(f.situacion)" [severity]="sev(f.situacion)" /> } @else { <span>A pedido</span> }
                @if (aparte(f); as p) { <span class="rv-sub">{{ p }}</span> }
              </div>
              <div class="rv-acc">
                @if (puedeAgendar() && f.situacion !== 'agendada' && f.situacion !== 'hecha') {
                  <a pButton class="p-button-sm" [routerLink]="['/compras/citas']" [queryParams]="agendar(f)"><span class="p-button-label">Agendar revisión</span></a>
                  <!-- [PQ.3.13] O pedirle al ejecutivo que venga: se le ofrecen por WhatsApp los primeros horarios libres. -->
                  <a pButton class="p-button-sm p-button-outlined" [routerLink]="['/compras/citas']" [queryParams]="pedirVisita(f)">
                    <span class="p-button-label">Pedir visita por WhatsApp</span>
                  </a>
                }
                @if (f.reunion; as r) {
                  <a pButton class="p-button-sm p-button-outlined" [routerLink]="['/compras/citas']" [queryParams]="{ reunion: r.id }">
                    <span class="p-button-label">Abrir la revisión en Citas</span>
                  </a>
                }
                @if (puedeCiclo()) {
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="abrirPeriodicidad(f)">
                    <span class="p-button-label">Cambiar periodicidad</span>
                  </button>
                }
              </div>
              @if (f.nota) { <p class="rv-sub">Nota de la gerencia: {{ f.nota }}</p> }
            </section>

            <!-- [PQ.3.32] Los contactos del proveedor, justo bajo los botones que los usan (agendar, pedir visita). Llegan
                 aparte, con su propio estado: no esperan a la ficha. -->
            <app-contactos-proveedor [codigo]="f.supplier_code" [proveedor]="f.supplier_name" [puedeEditar]="puedeAgendar()" />

            <app-load-state [loading]="cargandoFicha()" [error]="errorFicha()" [isEmpty]="false" [skeletonRows]="5" (retry)="cargarFicha(f.supplier_code)">
              @if (ficha(); as x) {
                <!-- Las secciones viven DENTRO del load-state: el gap de .rv-peek no les llega (la prueba visual las vio pegadas). -->
                <div class="rv-bloques">
                <section>
                  <h3>Compra de 12 meses <span class="rv-base">con impuestos</span></h3>
                  @if (x.compra.measured) {
                    <p class="rv-cifra">{{ pesos(x.compra.monto_12m) }} <span class="rv-sub rv-inline">en {{ x.compra.ocs_12m }} {{ x.compra.ocs_12m === 1 ? 'orden' : 'órdenes' }} · {{ peso(f) }} de la compra</span></p>
                    @if (x.compra.por_mes.length) {
                      <table class="rv-meses" aria-label="Compra por mes, con impuestos">
                        <thead><tr><th>Mes</th><th class="rv-num">Monto con impuestos</th><th class="rv-num">Órdenes</th><th class="rv-num">Sucursales</th></tr></thead>
                        <tbody>
                          @for (m of x.compra.por_mes; track m.mes) {
                            <tr><td>{{ mes(m.mes) }}</td><td class="rv-num">{{ pesos(m.monto) }}</td><td class="rv-num">{{ m.ocs }}</td><td class="rv-num">{{ m.sucursales }}</td></tr>
                          }
                        </tbody>
                      </table>
                    }
                    <p class="rv-sub">{{ x.compra.note }} Historia: {{ historia(x.compra.historia) }}.</p>
                  } @else { <p class="rv-declarado">{{ x.compra.note }}</p> }
                  <p class="rv-declarado"><strong>Tendencia: no se mide.</strong> {{ x.tendencia.note }}</p>
                </section>

                <!-- [PQ.3.30] El lado venta: llega APARTE (1–4 s) con su propio estado; la ficha no lo espera. -->
                <section aria-labelledby="rv-venta-titulo">
                  <h3 id="rv-venta-titulo">Venta de su línea <span class="rv-base">sin impuestos</span></h3>
                  <app-load-state [loading]="cargandoVenta()" [error]="errorVenta()" [isEmpty]="false" [skeletonRows]="4" (retry)="cargarVenta(f.supplier_code)">
                    @if (venta(); as vv) {
                      @if (vv.venta.measured) {
                        @let v = vv.venta;
                        <p class="rv-cifra">{{ pesos(v.venta) }}
                          <span class="rv-sub rv-inline">· margen {{ porc(v.margen_pct) }}</span></p>
                        <p class="rv-sub">{{ ventana(v) }}</p>
                        @if (v.fuera_ud12 > 0) {
                          <p class="rv-sub">Quedaron fuera {{ pesos(v.fuera_ud12) }} sin impuestos del contado no fiscal (<span class="rv-codigo">U-D-12</span>).</p>
                        }
                        @if (v.costeada_pct !== null && v.costeada_pct < 100) {
                          <p class="rv-sub">El margen es sobre el {{ porc(v.costeada_pct) }} de la venta que trae costo.</p>
                        }
                        @if (v.categorias.length) {
                          <table class="rv-meses rv-venta" aria-label="Venta de su línea por categoría de Kepler, sin impuestos">
                            <thead><tr><th>Categoría</th><th class="rv-num">Venta sin impuestos</th><th class="rv-num">Margen</th><th class="rv-num">Su parte de la categoría</th></tr></thead>
                            <tbody>
                              @for (c of v.categorias.slice(0, todasCategorias() ? v.categorias.length : deEntrada(v.categorias)); track $index) {
                                <tr><td>{{ categoria(c) }}</td><td class="rv-num">{{ pesos(c.venta) }}</td><td class="rv-num">{{ porc(c.margen_pct) }}</td><td class="rv-num">{{ porc(c.share_pct) }}</td></tr>
                              }
                            </tbody>
                          </table>
                          @if (!todasCategorias() && v.categorias.length > deEntrada(v.categorias)) {
                            <button type="button" class="rv-link rv-mas" (click)="todasCategorias.set(true)">
                              Ver las {{ v.categorias.length - deEntrada(v.categorias) }} categorías restantes</button>
                          }
                          <p class="rv-sub">«Su parte» es su venta dentro de toda la venta de esa categoría en Mega Dulces, de cualquier proveedor.</p>
                        }
                        @if (v.pisos.length) {
                          <table class="rv-meses rv-venta" aria-label="Dónde se vende su línea, sin impuestos">
                            <thead><tr><th>Dónde se vende</th><th class="rv-num">Venta sin impuestos</th><th class="rv-num">Su parte</th></tr></thead>
                            <tbody>
                              @for (p of v.pisos; track p.codigo) {
                                <tr><td>{{ piso(p) }}</td><td class="rv-num">{{ pesos(p.venta) }}</td><td class="rv-num">{{ porc(p.pct) }}</td></tr>
                              }
                            </tbody>
                          </table>
                        }
                        <p class="rv-sub">{{ v.note }}</p>
                      } @else { <p class="rv-declarado">{{ vv.venta.note }}</p> }
                      <p class="rv-declarado"><strong>Canales: no se mide todavía.</strong> {{ vv.canales.note }}</p>
                      <p class="rv-declarado"><strong>Principales clientes: no se mide todavía.</strong> {{ vv.clientes.note }}</p>
                    }
                  </app-load-state>
                </section>

                <section>
                  <h3>Reuniones</h3>
                  @if (x.reuniones.length) {
                    <ul class="rv-lista">
                      @for (r of x.reuniones; track r.id) {
                        <li>
                          <a class="rv-ir" [routerLink]="['/compras/citas']" [queryParams]="{ reunion: r.id }">{{ tipo(r.kind) }} · {{ diaCorto(fechaMx(r.starts_at)) }}</a>
                          <span class="rv-sub rv-inline"> — {{ situacionCita(r.situacion) }}</span>
                        </li>
                      }
                    </ul>
                  } @else { <p class="rv-sub">Ninguna reunión con este proveedor en Citas.</p> }
                </section>

                <section>
                  <h3>Acuerdos</h3>
                  <p>{{ x.acuerdos.abiertos }} abierto{{ x.acuerdos.abiertos === 1 ? '' : 's' }}@if (x.acuerdos.vencidos) {, <strong>{{ x.acuerdos.vencidos }} vencido{{ x.acuerdos.vencidos === 1 ? '' : 's' }}</strong>}</p>
                  @if (x.acuerdos.abiertos) {
                    <a class="rv-ir" [routerLink]="['/compras/acuerdos']" [queryParams]="{ q: f.supplier_code }">Ver sus acuerdos</a>
                  }
                </section>

                <section>
                  <h3>Calendario de compras</h3>
                  @if (x.calendario.measured) {
                    <p>{{ x.calendario.reglas_vivas ? x.calendario.reglas_vivas + ' regla' + (x.calendario.reglas_vivas === 1 ? '' : 's') + ' de revisión de pedido' : 'Sin regla de revisión de pedido' }}</p>
                    <a class="rv-ir" [routerLink]="['/compras/calendario']">Abrir el Calendario</a>
                  } @else { <p class="rv-declarado">{{ x.calendario.note }}</p> }
                </section>

                <section>
                  <h3>Plazo pactado</h3>
                  @if (x.condicion.measured) { <p>{{ plazo(x.condicion) }}</p> } @else { <p class="rv-declarado">{{ x.condicion.note }}</p> }
                </section>

                <section>
                  <h3>Cartera <span class="rv-base">con impuestos</span></h3>
                  @if (x.cartera.measured) {
                    @if (x.cartera.es_acreedor) {
                      <dl class="rv-dl">
                        @let sd = saldo(x.cartera.saldo);
                        <dt>{{ sd.etiqueta }}</dt><dd>{{ sd.monto }}</dd>
                        <dt>Vencido</dt><dd>{{ pesosC(x.cartera.vencido) }}</dd>
                        <dt>Programado para pagar</dt><dd>{{ x.cartera.programado === null ? 'No se pudo leer el Calendario de Pagos' : pesosC(x.cartera.programado) }}</dd>
                        <dt>Documentos pendientes</dt><dd>{{ x.cartera.documentos_pendientes }}</dd>
                      </dl>
                      <p class="rv-sub">Al {{ diaLargo(x.cartera.al) }}. Pendiente {{ pesosC(x.cartera.pendiente) }} menos pagos sin aplicar {{ pesosC(x.cartera.pagos_sin_aplicar) }}.</p>
                      @if (puedeVerPagos()) {
                        <a class="rv-ir" [routerLink]="['/finanzas/estado-cuenta-acreedores']">Abrir el estado de cuenta en Finanzas (búscalo por la clave {{ f.supplier_code }})</a>
                      } @else { <p class="rv-sub">El detalle por factura y pago lo ve Tesorería.</p> }
                    } @else { <p>No es acreedor en Kepler: no se le debe nada.</p> }
                  } @else { <p class="rv-declarado">{{ x.cartera.note }}</p> }
                </section>

                <section>
                  <h3>Cumplimiento de surtido <span class="rv-base">sin impuestos</span></h3>
                  @if (x.surtido.measured) {
                    <p class="rv-cifra">{{ x.surtido.fill_rate_pct === null ? 'Sin dato' : porc(x.surtido.fill_rate_pct) + ' surtido' }}
                      <span class="rv-sub rv-inline">en {{ x.surtido.ordenes }} órdenes · {{ porc(x.surtido.pct_completos) }} de renglones completos</span></p>
                    @if (x.surtido.muestra_chica) { <p class="rv-sub">Muestra chica ({{ x.surtido.renglones }} renglones): el porcentaje dice poco.</p> }
                    <p class="rv-sub">{{ x.surtido.note }}</p>
                  } @else { <p class="rv-declarado">{{ x.surtido.note }}</p> }
                </section>

                <section>
                  <h3>Mercadotecnia</h3>
                  @if (x.mercadotecnia.measured) {
                    <p>{{ x.mercadotecnia.acuerdos }} acuerdo{{ x.mercadotecnia.acuerdos === 1 ? '' : 's' }} MKTN001 con este proveedor
                      <span class="rv-sub rv-inline">({{ x.mercadotecnia.en_la_suite }} en toda la Suite)</span></p>
                  } @else { <p class="rv-declarado">{{ x.mercadotecnia.note }}</p> }
                </section>

                <section>
                  <h3>Tiempo de entrega</h3>
                  <p class="rv-declarado">{{ x.tiempo_entrega.note }}</p>
                </section>
                </div>
              }
            </app-load-state>
          </div>
        }
      </app-side-peek>

      <!-- ===== Periodicidad (gerencia de compras, DC10) ===== -->
      <p-dialog [visible]="dlg()" (visibleChange)="dlg.set($event)" [modal]="true" [draggable]="false" [style]="{ width: 'min(30rem, 96vw)' }"
                header="Periodicidad de la revisión de negocio" [pt]="ptDialogo">
        <div class="rv-form">
          @if (dlgProveedor(); as f) { <p class="rv-sub">{{ proveedor(f) }} · hoy: {{ periodicidad(f) }}</p> }
          <label class="rv-label" for="rv-periodo">Cada cuánto</label>
          <p-select inputId="rv-periodo" [options]="opcionesPeriodo" [(ngModel)]="fPeriodo" optionLabel="label" optionValue="value" appendTo="body" class="rv-select" />
          @if (fPeriodo !== null) {
            <label class="rv-label" for="rv-nota">Por qué <span class="rv-sub rv-inline">(opcional)</span></label>
            <textarea pTextarea id="rv-nota" rows="2" [(ngModel)]="fNota" [maxlength]="maxNota"></textarea>
          } @else {
            <p class="rv-nota">Sin periodicidad fijada manda el peso: si está en el 80 % de la compra de 12 meses, trimestral; si no, a pedido.</p>
          }
          @if (errorDlg()) { <p class="rv-error" role="alert">{{ errorDlg() }}</p> }
        </div>
        <ng-template #footer>
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="dlg.set(false)"><span class="p-button-label">Cerrar sin guardar</span></button>
          <button pButton type="button" (click)="guardarPeriodicidad()" [disabled]="guardando()">
            <span class="p-button-label">{{ guardando() ? 'Guardando…' : 'Guardar' }}</span>
          </button>
        </ng-template>
      </p-dialog>
    </div>
  `,
  styleUrls: ['./compras-revision.component.css'],
})
export class ComprasRevisionComponent implements OnInit {
  readonly tabs = PROVEEDORES_TABS;
  private readonly api = inject(RevisionProveedoresService);
  private readonly perms = inject(PermissionsService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly puedeAgendar = this.perms.has$(Permission.COMPRAS_CITAS_AGENDAR);
  readonly puedeCiclo = this.perms.has$(Permission.COMPRAS_CALENDARIO_CICLO);
  readonly puedeVerPagos = this.perms.has$(Permission.FINANCE_PAYMENTS_VER);
  readonly maxNota = MAX_NOTA_PERIODICIDAD;
  readonly ptDialogo = ptDialogoTactil();
  // p-select pide un arreglo mutable: copia de la lista (la del módulo es `readonly`).
  readonly opcionesPeriodo = [...OPCIONES_PERIODICIDAD];

  // ── La lista ─────────────────────────────────────────────────────────────────────────────────
  readonly lista = signal<ListaRevision | null>(null);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly vista = signal<VistaRevision>('periodicas');
  readonly situacion = signal<SituacionRevision | null>(null);
  readonly q = signal('');
  readonly aviso = signal<string | null>(null);
  /** El proveedor que pidió el enlace (`?proveedor=`), para abrir su ficha cuando llegue la lista. */
  private pedido: string | null = null;

  readonly filtrados = computed(() => {
    const l = this.lista();
    return l ? filtrarRevision(l, { vista: this.vista(), situacion: this.situacion(), q: this.q() }) : [];
  });
  readonly vacio = computed(() => {
    const l = this.lista();
    return !!l && !l.proveedores.some((p) => enLaVista(p, this.vista()));
  });
  readonly vacioTitulo = computed(() => (this.vista() === 'a_pedido' ? 'Ningún proveedor a pedido' : 'Ningún proveedor con revisión periódica'));
  readonly vacioPista = computed(() => (this.vista() === 'a_pedido'
    ? 'Los proveedores fuera del 80 % de la compra, o los que la gerencia dejó a pedido, aparecen aquí.'
    : 'Los proveedores del 80 % de la compra de 12 meses llevan revisión trimestral; la gerencia de compras puede fijar otra.'));
  readonly respuestaTexto = computed(() => {
    const l = this.lista();
    return l ? respuestaRevision(l) : '';
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const l = this.lista();
    if (!l) return [];
    const c = l.conteos;
    return [
      { label: 'Por programar', value: c.por_programar, format: 'number', tone: c.por_programar ? 'warn' : 'muted', drill: 'por_programar', drillLabel: 'Ver los que faltan por programar' },
      { label: 'Pasó sin minuta', value: c.sin_minuta, format: 'number', tone: c.sin_minuta ? 'warn' : 'muted', drill: 'sin_minuta', drillLabel: 'Ver las revisiones que pasaron sin minuta' },
      { label: 'Agendadas', value: c.agendada, format: 'number', tone: 'default', drill: 'agendada', drillLabel: 'Ver las revisiones agendadas' },
      { label: 'Hechas', value: c.hecha, format: 'number', tone: 'muted', drill: 'hecha', drillLabel: 'Ver las revisiones hechas en el periodo' },
      // «Pedido» en una cifra se lee como mercancía pedida (check:unidades): aquí son proveedores sin revisión periódica.
      { label: 'Sin revisión periódica', value: c.a_pedido, format: 'number', tone: 'muted', drill: 'a_pedido', drillLabel: 'Ver los proveedores a pedido' },
    ];
  });

  readonly opcionesVista = computed<SegOption[]>(() => {
    const l = this.lista();
    const c = l?.conteos;
    const opciones: SegOption[] = [
      { label: 'Periódicas', value: 'periodicas', count: c ? c.por_programar + c.sin_minuta + c.agendada + c.hecha : undefined },
      { label: 'A pedido', value: 'a_pedido', count: c?.a_pedido },
    ];
    if (c?.no_medido) opciones.push({ label: 'Sin saber', value: 'no_medido', count: c.no_medido });
    return opciones;
  });

  // ── La ficha y la periodicidad ───────────────────────────────────────────────────────────────
  readonly sel = signal<FilaRevision | null>(null);
  readonly ficha = signal<FichaRevision | null>(null);
  readonly cargandoFicha = signal(false);
  readonly errorFicha = signal<string | null>(null);
  /** `[PQ.3.30]` El lado venta: aparte de la ficha, con su propio estado. */
  readonly venta = signal<FichaDeVenta | null>(null);
  readonly cargandoVenta = signal(false);
  readonly errorVenta = signal<string | null>(null);
  readonly todasCategorias = signal(false);
  readonly dlg = signal(false);
  readonly dlgProveedor = signal<FilaRevision | null>(null);
  readonly errorDlg = signal<string | null>(null);
  readonly guardando = signal(false);
  fPeriodo: PeriodoRevision | null = 'quarter';
  fNota = '';

  // ── Lo que la plantilla pone en palabras ─────────────────────────────────────────────────────
  readonly proveedor = proveedorEnPalabras;
  readonly peso = pesoEnPalabras;
  readonly periodicidad = periodicidadEnPalabras;
  readonly ultima = ultimaEnPalabras;
  readonly aparte = situacionAparte;
  readonly agendar = agendarRevision;
  /** `[PQ.3.13]` Pedir visita por WhatsApp: a Citas › Visitas con el proveedor y la revisión de negocio puestos. */
  pedirVisita = (f: { supplier_code: string; supplier_name: string | null }) =>
    enlacePedirVisita({ supplier_code: f.supplier_code, nombre: f.supplier_name, tipo: 'business_review' });
  readonly pesos = pesos;
  readonly pesosC = pesosConCentavos;
  readonly saldo = saldoDeCartera;
  /** «92.5 %» con espacio que no se parte (escrito como \u00a0: el carácter crudo en la plantilla es invisible y eslint lo rechaza). */
  porc = (n: number | null) => (n === null ? 'sin dato' : `${n}\u00a0%`);
  readonly mes = mesEnPalabras;
  readonly historia = historiaEnPalabras;
  readonly plazo = plazoEnPalabras;
  readonly ventana = ventanaEnPalabras;
  readonly categoria = categoriaEnPalabras;
  readonly deEntrada = categoriasDeEntrada;
  readonly piso = pisoEnPalabras;
  readonly diaCorto = diaCorto;
  readonly diaLargo = diaLargo;
  readonly fechaMx = fechaMx;
  etiqueta = etiquetaSituacion;
  sev = (s: SituacionRevision) => SEVERIDAD_REVISION[s];
  tipo = (k: TipoReunion) => ETIQUETA_TIPO_REUNION[k];
  situacionCita = (s: keyof typeof ETIQUETA_SITUACION_REUNION) => ETIQUETA_SITUACION_REUNION[s].toLowerCase();

  ngOnInit(): void {
    this.pedido = this.route.snapshot.queryParamMap.get('proveedor');
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.lista().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => {
        this.lista.set(l);
        this.cargando.set(false);
        this.cargadoEn.set(new Date());
        this.refrescarSeleccion(l);
      },
      error: (e) => { this.error.set(motivoHttp(e, 'leer las revisiones de negocio')); this.cargando.set(false); },
    });
  }

  /** Tras leer: el proveedor que pidió el enlace, o el que estaba abierto (con su fila nueva). */
  private refrescarSeleccion(l: ListaRevision): void {
    const code = this.pedido ?? this.sel()?.supplier_code ?? null;
    if (!code) return;
    const f = l.proveedores.find((p) => p.supplier_code === code) ?? null;
    if (this.pedido) {
      this.pedido = null;
      if (!f) { this.aviso.set(`La clave ${code} no está en la lista de Revisión.`); return; }
      if (f.periodo === 'on_request') this.vista.set('a_pedido');
      this.abrir(f);
      return;
    }
    this.sel.set(f);
  }

  cambiarVista(v: string): void {
    if (v !== 'periodicas' && v !== 'a_pedido' && v !== 'no_medido') return;
    this.vista.set(v);
    this.situacion.set(null);
  }

  irA(clave: string): void {
    if (clave === 'a_pedido') { this.cambiarVista('a_pedido'); return; }
    this.vista.set('periodicas');
    this.situacion.set(clave as SituacionRevision);
  }

  abrir(f: FilaRevision): void {
    this.sel.set(f);
    this.cargarFicha(f.supplier_code);
    this.cargarVenta(f.supplier_code);
  }

  cerrar(): void {
    this.sel.set(null);
    this.ficha.set(null);
    this.errorFicha.set(null);
    this.venta.set(null);
    this.errorVenta.set(null);
  }

  /** `[PQ.3.30]` La venta llega aparte: si la persona ya abrió otro proveedor, la respuesta vieja no se pinta. */
  cargarVenta(codigo: string): void {
    this.venta.set(null);
    this.errorVenta.set(null);
    this.todasCategorias.set(false);
    this.cargandoVenta.set(true);
    this.api.venta(codigo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (v) => { if (this.sel()?.supplier_code === codigo) { this.venta.set(v); this.cargandoVenta.set(false); } },
      error: (e) => { if (this.sel()?.supplier_code === codigo) { this.errorVenta.set(motivoHttp(e, 'leer la venta del proveedor')); this.cargandoVenta.set(false); } },
    });
  }

  cargarFicha(codigo: string): void {
    this.ficha.set(null);
    this.errorFicha.set(null);
    this.cargandoFicha.set(true);
    this.api.ficha(codigo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => { if (this.sel()?.supplier_code === codigo) this.ficha.set(x); this.cargandoFicha.set(false); },
      error: (e) => { this.errorFicha.set(motivoHttp(e, 'leer la ficha del proveedor')); this.cargandoFicha.set(false); },
    });
  }

  abrirPeriodicidad(f: FilaRevision): void {
    this.dlgProveedor.set(f);
    this.fPeriodo = f.origen === 'fijada' ? f.periodo : (f.periodo === 'quarter' ? 'semester' : 'quarter');
    this.fNota = f.origen === 'fijada' ? (f.nota ?? '') : '';
    this.errorDlg.set(null);
    this.dlg.set(true);
  }

  guardarPeriodicidad(): void {
    const f = this.dlgProveedor();
    if (!f || this.guardando()) return;
    this.guardando.set(true);
    this.errorDlg.set(null);
    const periodo = this.fPeriodo;
    this.api.fijar(f.supplier_code, { period: periodo, note: periodo === null ? null : this.fNota.trim() || null })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.guardando.set(false);
          this.dlg.set(false);
          this.aviso.set(periodo === null
            ? `${proveedorEnPalabras(f)}: vuelve a mandar el peso en la compra.`
            : `${proveedorEnPalabras(f)}: revisión ${OPCIONES_PERIODICIDAD.find((o) => o.value === periodo)?.label.toLowerCase()}.`);
          this.cargar();
          if (this.sel()?.supplier_code === f.supplier_code) this.cargarFicha(f.supplier_code);
        },
        error: (e) => { this.guardando.set(false); this.errorDlg.set(motivoHttp(e, 'guardar la periodicidad')); },
      });
  }
}
