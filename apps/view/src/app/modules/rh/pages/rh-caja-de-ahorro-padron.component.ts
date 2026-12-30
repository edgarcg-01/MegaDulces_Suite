import { ChangeDetectionStrategy, Component, Injector, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ToastModule } from 'primeng/toast';
import {
  estadoDeSocioEnPalabras, type LibroDeCajaDeAhorroHttp, type PadronDelFondoHttp,
  type PorInscribirHttp, type SocioHttp,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { irConservandoPanel } from '../../../core/panel/ir-conservando-panel';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { pesos } from '../caja-de-ahorro-formato';
import {
  altaDesdeLaLista, avisoDeNoSocios, centavosDePesos, cuotaAlCambiarDePersona, cuotaEnPalabras, cuotaPropuestaPara,
  personasParaInscribir, porInscribirVisibles,
  porQueNoSePuedeCambiar, primerCampoVacio, queLeFaltaAlAlta, semanaCorta,
  sociosVisibles, type AltaDeSocio,
} from '../caja-de-ahorro-padron-formato';
import {
  cuadreEnPalabras, movimientosPorCuenta, registradoDelSocio, semanasEnPalabras, todoCuadra,
  type RegistradoDelSocio,
} from '../caja-de-ahorro-libro-formato';

/**
 * `[CAH.1.0a-d]` **Socios de caja de ahorro** — quién está inscrito en el fondo.
 *
 * Tipo de pantalla: **`catalogo`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta que cierra, en una
 * oración y sin «y»: **«¿quién está inscrito en la caja de ahorro, y cómo lo corrijo?»**.
 *
 * ⭐⭐ **Por qué existe.** Hasta hoy el módulo leía el recibo y derivaba quién *parecía*
 * ahorrador: no se podía dar de alta ni de baja a nadie. Acá la membresía pasa a ser una decisión
 * con dueño y vigencia, y el recibo queda como **testigo** de esa decisión, no como su fuente.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve al entrar, y en qué orden.** Primero, si las hay, **las personas a las que el
 *    recibo les descontó en las últimas cuatro semanas sin estar inscritas**, con el periodo
 *    dicho y **su lista**, cada una con «Inscribir»: eso no es un detalle, es lo único urgente de
 *    esta pantalla, porque registrar la semana le abre a cada una una cuenta **inmutable** del
 *    libro que nadie autorizó. «Inscribir» abre el alta con la clave y, como cuota, su último
 *    descuento; la fecha y quién lo autorizó se repiten de la alta anterior de la sesión.
 *    Después la cuenta de socios, y la lista: **primero quien está suspendido** —que es a quien
 *    hay que resolverle algo— y luego el resto por nombre.
 *    `[CAH.1.0a-d]` Hasta el 2026-12-14 el aviso contaba toda la historia del recibo, con gente
 *    que ya no trabaja aquí, y no decía quiénes: Edgar lo vio en la primera revisión.
 * 2. **Qué NO ve.** Las bajas: son historia, no trabajo, y están a un clic con su conteo. Tampoco
 *    ve el número de empleado como si fuera el nombre, ni la clave del permiso, ni nada de lo que
 *    el libro guarda por dentro (regla 18).
 * 3. **Accesibilidad.** Una sola búsqueda arriba filtra las dos listas: por nombre; la clave de
 *    la persona y el número de socio, **exactos**, porque son identificadores. La fila abre al lado la ficha completa, y
 *    los tres cambios (cuota, suspender, dar de baja) viven ahí, sin perder la lista. La cuota
 *    dice su periodo —por semana— y que es una retención **neta**: un descuento de nómina no
 *    lleva impuestos.
 * 4. **Ligas.** Entra desde la nómina (sólo se puede inscribir a quien la nómina tiene vigente) y
 *    sale a **Caja de ahorro**, la pantalla donde Tesorería registra la semana: lo que se dicta
 *    acá es contra lo que allá se contrasta.
 * 5. **Le toca a esta pantalla.** Sí. **D4, firmada el 2026-12-11**, pone el padrón en RH: «RH da
 *    de alta, cambia la cuota y da de baja». Registrar la semana y deshacerla son de Tesorería y
 *    de Finanzas, y viven en la otra pantalla. ⛔ **Entregar el ahorro no vive en ninguna de las
 *    dos todavía**: lo paga el fondo y la Suite no lo atestigua, y la pantalla lo dice al dar de
 *    baja en vez de dejar creer que el pago sale de acá.
 *
 * ── Lo que esta pantalla NO promete ─────────────────────────────────────────────────────────
 *
 * ⛔ Dar de baja **no entrega** el ahorro de la persona ni cierra su cuenta del libro: cierra su
 * membresía. Decirlo en la confirmación es la diferencia entre un sistema honesto y uno que deja
 * a alguien esperando un depósito que nadie hizo.
 *
 * ── `[CAH.1.0e]` Inscribirse parte de la lista de nómina (Edgar, 2026-12-23) ───────────────
 *
 * Las inscripciones las recaba **Servicios al Personal**, y la persona se escoge de **la nómina
 * vigente que no es socia** (~230 en prod), no sólo de quien ya trae descuento: quien entra al
 * ciclo nuevo todavía no lo tiene. Las cinco preguntas, sobre el alta:
 * 1. **Ve**: el campo «Persona», que se busca por nombre o clave; si ya ahorra, su cuota viene
 *    propuesta. La lista «Por inscribir» de arriba no cambia: son los que se proponen.
 * 2. **No ve**: a quien está de baja en la nómina (el servidor además lo rechaza), ni a quien ya
 *    es socio. Tampoco se teclea la clave a ciegas.
 * 3. **Alcance**: teclado (el buscador abre con el foco), lector (la etiqueta nombra el campo) y
 *    celular (el diálogo ocupa el ancho por la regla global).
 * 4. **Ligas**: viene de la nómina vigente; va a Socios y, por el contraste, a Caja de ahorro.
 * 5. **Le toca**: sí; Servicios al Personal tiene la llave del padrón desde el mismo cambio.
 *
 * ── `[CAH.2.4]` Lo REGISTRADO de cada socio ─────────────────────────────────────────────────
 *
 * Una columna «Ahorro registrado» por socio; arriba, lo registrado de todos y si cuadra con el
 * recibo de nómina; y en la ficha, sus movimientos semana por semana, con lo que se deshizo y de
 * qué recibo salió cada uno. ⭐ Es la excepción, firmada por Edgar en la ficha de CAH.2.4, a «un
 * catálogo no lleva cifras»: sin ella, el dinero de un socio no se ve en ningún lado.
 * ⛔ Nunca «saldo» (la entrega del ahorro no se registra), nunca «debe» (el préstamo otorgado
 * tampoco): lo abonado se dice abonado, y lo que no se registra dice «Sin dato».
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-padron',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ConfirmationService, MessageService],
  imports: [
    FormsModule, ButtonModule, DialogModule, InputTextModule, SelectModule, TableModule, TagModule,
    ConfirmDialogModule, ToastModule, LoadStateComponent, SidePeekComponent,
  ],
  template: `
    <section class="surf-page pd-page">
      <header class="surf-page-head">
        <div>
          <h1>Socios de caja de ahorro</h1>
          <p class="pd-sub">Quién está inscrito y con qué cuota.</p>
        </div>
        @if (puedeCambiar) {
          <button pButton type="button" (click)="abrirAlta()">Inscribir socio</button>
        }
      </header>

      @if (aviso(); as a) {
        <p class="pd-aviso" role="status">
          <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
          <span>{{ a }}</span>
        </p>
      }

      <div class="pd-filtros">
        <input pInputText type="search" class="pd-buscar" [ngModel]="busqueda()"
               (ngModelChange)="busqueda.set($event)" inputmode="search" enterkeyhint="search"
               autocomplete="off" aria-label="Buscar por nombre, clave o número de socio"
               placeholder="Buscar por nombre o clave" />
      </div>

      @if (porInscribirTodas().length) {
        <section class="pd-pendientes" aria-labelledby="pd-pend-t">
          <h2 id="pd-pend-t" class="pd-h2">
            Por inscribir@if (cuentaFiltrada(); as c) { <span class="pd-desde-linea">· {{ c }}</span> }
          </h2>
          <p class="pd-nota pd-nota--arriba">Al inscribir se propone como cuota su último descuento, sin impuestos.</p>
          <div class="dt-scope">
          <p-table [value]="porInscribir()" dataKey="employeeCode" [scrollable]="true" scrollHeight="20rem"
                   class="surf-table surf-table--plain surf-table--sticky dt-stack"
                   [tableStyle]="{ 'min-width': '30rem' }">
            <ng-template #header>
              <tr>
                <th scope="col">Persona</th>
                <th scope="col" class="comm-num">Último descuento</th>
                <th scope="col">Semana</th>
                @if (puedeCambiar) { <th scope="col" class="pd-acc"><span class="sr-only">Inscribir</span></th> }
              </tr>
            </ng-template>
            <ng-template #body let-f>
              <tr>
                <td data-label="Persona" role="cell">{{ f.nombre }}</td>
                <td data-label="Último descuento sin impuestos" role="cell" class="comm-num">{{ dinero(f.ultimoDescuentoMinor) }}</td>
                <td data-label="Semana" role="cell">al {{ semana(f.ultimaSemana) }}</td>
                @if (puedeCambiar) {
                  <td class="pd-acc dt-actions" role="cell">
                    <button pButton type="button" size="small" severity="secondary" [outlined]="true"
                            [attr.aria-label]="'Inscribir a ' + f.nombre"
                            (click)="inscribirA(f)">Inscribir</button>
                  </td>
                }
              </tr>
            </ng-template>
            <ng-template #emptymessage>
              <tr><td [attr.colspan]="puedeCambiar ? 4 : 3" class="pd-porque">Nadie por inscribir con esa búsqueda.</td></tr>
            </ng-template>
          </p-table>
          </div>
        </section>
      }

      <app-load-state [loading]="res.isLoading() && !padron()" [error]="error()"
                      [isEmpty]="!!padron() && !padron()!.socios.length" emptyIcon="pi-users"
                      emptyTitle="Nadie está inscrito todavía"
                      emptyHint="Inscribe a la primera persona para que el fondo empiece a dictar su cuota."
                      (retry)="res.reload()">
        @if (padron(); as p) {
          <p class="pd-cuenta">
            <span class="pd-c-fuerte">{{ p.activos }} socios</span>
            @if (p.suspendidos) { <span>· {{ p.suspendidos }} suspendidos</span> }
            @if (p.dadosDeBaja) { <span>· {{ p.dadosDeBaja }} dados de baja</span> }
          </p>
        }

        @if (libro(); as l) {
          <section class="pd-libro" aria-labelledby="pd-libro-t">
            <h2 id="pd-libro-t" class="pd-h2">Registrado en la Suite</h2>
            @if (!l.asientosVivos) {
              <p class="pd-porque">Ninguna semana registrada todavía. Aparece aquí cuando Tesorería registre la primera en Caja de ahorro.</p>
            } @else {
              <dl class="pd-totales">
                <div><dt>Ahorro</dt><dd class="comm-num pd-c-fuerte">{{ dinero(l.ahorradoMinor) }}</dd></div>
                <div><dt>Abonado al préstamo</dt><dd class="comm-num">{{ dinero(l.abonadoAlPrestamoMinor) }}</dd></div>
                @if (l.envioAlBancoRegistrado) {
                  <div><dt>Retenido sin enviar</dt><dd class="comm-num">{{ dinero(l.retenidoNoEnviadoMinor) }}</dd></div>
                  <div><dt>Enviado al banco</dt><dd class="comm-num">{{ dinero(salioDelBanco(l)) }}</dd></div>
                  @if (hay(l.reembolsadoMinor)) {
                    <div><dt>Descontado de la deuda del fondo</dt><dd class="comm-num">{{ dinero(l.reembolsadoMinor) }}</dd></div>
                  }
                } @else {
                  <div><dt>Retenido de nómina</dt><dd class="comm-num">{{ dinero(l.retenidoNoEnviadoMinor) }}</dd></div>
                  <div><dt>Enviado al banco</dt><dd class="pd-sin-dato">Sin dato</dd></div>
                }
              </dl>
              <p class="pd-nota pd-nota--arriba">{{ semanas() }}. Son retenciones de nómina: sin impuestos.</p>
              @if (hay(l.deudaDelFondoMinor)) {
                <p class="pd-nota">El fondo le debe a la empresa {{ dinero(l.deudaDelFondoMinor) }} por préstamos que ella adelantó: se descuenta de los siguientes envíos.</p>
              }
              @if (cuadraTodo()) {
                <p class="pd-cuadre"><i class="pi pi-check" aria-hidden="true"></i> Todo cuadra con el recibo de nómina.</p>
              } @else {
                <ul class="pd-cuadre-lista">
                  @for (c of cuadre(); track c.texto) {
                    <li [class.pd-mal]="c.cuadra === false">
                      <i class="pi" aria-hidden="true"
                         [class.pi-check]="c.cuadra === true" [class.pi-times]="c.cuadra === false"
                         [class.pi-minus]="c.cuadra === null"></i>
                      <span>{{ c.cuadra === false ? 'No cuadra: ' : c.cuadra === null ? 'No aplica: ' : '' }}{{ c.texto }}</span>
                    </li>
                  }
                </ul>
              }
            }
          </section>
        } @else if (errorLibro(); as e) {
          <p class="pd-porque" role="status">No se pudo leer lo registrado de cada socio: {{ e }}</p>
        }

        <div class="pd-filtros">
          <button pButton type="button" size="small" [text]="true" severity="secondary"
                  (click)="verBajas.set(!verBajas())">
            {{ verBajas() ? 'Ocultar bajas' : 'Ver bajas (' + (padron()?.dadosDeBaja ?? 0) + ')' }}
          </button>
        </div>

        <div class="dt-scope">
        <p-table [value]="visibles()" dataKey="employeeCode" [scrollable]="true" scrollHeight="flex"
                 class="surf-table surf-table--plain surf-table--sticky dt-stack"
                 [tableStyle]="{ 'min-width': '48rem' }">
          <ng-template #header>
            <tr>
              <th scope="col" class="comm-num">No.</th>
              <th scope="col">Persona</th>
              <th scope="col" class="comm-num">Cuota</th>
              <th scope="col" class="comm-num">Ahorro registrado</th>
              <th scope="col">Estado</th>
              <th scope="col">Socia desde</th>
              <th scope="col" class="pd-acc"><span class="sr-only">Abrir</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-s>
            <tr class="pd-fila" tabindex="0" (click)="abrir(s)"
                (keydown.enter)="abrir(s)" (keydown.space)="abrir(s)">
              <td role="cell" class="dt-id comm-num">{{ s.memberNo }}</td>
              <td data-label="Persona" role="cell">{{ s.nombre }}</td>
              <td data-label="Cuota sin impuestos" role="cell" class="comm-num">{{ cuota(s) }}</td>
              <td data-label="Ahorro registrado" role="cell" class="comm-num">
                @let r = registrado(s);
                <span [class.pd-sin-dato]="r.texto === '—'">{{ r.texto }}</span>
                @if (r.noCuadra) { <span class="pd-no-cuadra">No cuadra con el recibo</span> }
              </td>
              <td data-label="Estado" role="cell">
                <p-tag [value]="estado(s)" [severity]="severidad(s)" />
              </td>
              <td data-label="Socia desde" role="cell">{{ fecha(s.joinedOn) }}</td>
              <td class="pd-acc dt-actions" role="cell">
                <button pButton type="button" size="small" [text]="true"
                        (click)="abrir(s); $event.stopPropagation()">Ver</button>
              </td>
            </tr>
          </ng-template>
        </p-table>
        </div>
        <p class="pd-nota">La cuota es sin impuestos: un descuento de nómina no los lleva.</p>
      </app-load-state>

      <app-side-peek [open]="!!abierto()" (openChange)="cerrar($event)"
                     [title]="abierto()?.nombre ?? ''" [subtitle]="subtitulo()" [width]="560">
        @if (abierto(); as s) {
          <dl class="pd-ficha">
            <dt>Número de socio</dt><dd class="comm-num">{{ s.memberNo }}</dd>
            <dt>Cuota</dt><dd>{{ cuota(s) }}@if (s.cuotaDesde) { <span class="pd-desde">desde el {{ fecha(s.cuotaDesde) }}</span> }</dd>
            <dt>Estado</dt><dd>{{ estado(s) }}@if (s.motivoDelEstado) { <span class="pd-desde">{{ s.motivoDelEstado }}</span> }</dd>
            <dt>Socia desde</dt><dd>{{ fecha(s.joinedOn) }}</dd>
            @if (s.leftOn) {
              <dt>Dada de baja</dt><dd>{{ fecha(s.leftOn) }}<span class="pd-desde">{{ s.leftReason }}</span></dd>
            }
            <dt>Lo autorizó</dt><dd>{{ s.autoridad }}</dd>
          </dl>
          <!-- [CAH.1.6] Lo que ve el socio: imprimirlo o darle su liga. -->
          <a class="pd-ec" [href]="ligaAlEstadoDeCuenta(s.employeeCode)" (click)="irAlEstadoDeCuenta($event, s.employeeCode)">
            <i class="pi pi-file" aria-hidden="true"></i> Su estado de cuenta: imprimir o darle su liga
          </a>

          <section class="pd-movs" aria-labelledby="pd-movs-t">
            <h3 id="pd-movs-t">Lo registrado</h3>
            <app-load-state [loading]="resMovs.isLoading()" [error]="errorMovs()" [skeletonRows]="3"
                            [isEmpty]="!!movs() && !movs()!.ahorro.length && !movs()!.prestamo.length"
                            emptyIcon="pi-calendar" emptyTitle="Ninguna semana registrada"
                            emptyHint="Aparece cuando Tesorería registre su primera semana en Caja de ahorro."
                            (retry)="resMovs.reload()">
              @if (movsLeidos(); as la) {
                <dl class="pd-ficha">
                  <dt>Ahorro registrado</dt><dd class="comm-num">{{ dinero(la.ahorradoMinor) }}</dd>
                  <dt>Abonado al préstamo</dt><dd class="comm-num">{{ dinero(la.abonadoAlPrestamoMinor) }}</dd>
                  <dt>Lo que debe del préstamo</dt><dd class="pd-sin-dato">Sin dato</dd>
                </dl>
              }
              @for (g of gruposDeMovimientos(); track g.titulo) {
                <h4 class="pd-h4">{{ g.titulo }}</h4>
                <div class="dt-scope">
                <p-table [value]="g.filas" dataKey="id"
                         class="surf-table surf-table--plain dt-stack"
                         [tableStyle]="{ 'min-width': '28rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col">Semana</th>
                      <th scope="col">Movimiento</th>
                      <th scope="col" class="comm-num">Importe sin impuestos</th>
                      <th scope="col" class="comm-num">Acumulado</th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-m>
                    <tr [class.pd-deshecho]="m.deshecho">
                      <td data-label="Semana" role="cell">{{ m.semana }}</td>
                      <td data-label="Movimiento" role="cell">
                        {{ m.que }}
                        @if (m.nota) { <span class="pd-desde">{{ m.nota }}</span> }
                        @if (m.recibos) { <span class="pd-desde">{{ m.recibos }}</span> }
                      </td>
                      <td data-label="Importe sin impuestos" role="cell" class="comm-num">{{ m.importe }}</td>
                      <td data-label="Acumulado" role="cell" class="comm-num">{{ m.queda }}</td>
                    </tr>
                  </ng-template>
                </p-table>
                </div>
              }
            </app-load-state>
          </section>

          @if (porQueNo(s); as motivo) {
            <p class="pd-porque">{{ motivo }}</p>
          } @else {
            <section class="pd-actos">
              <h3>Cambiar la cuota</h3>
              <div class="pd-form">
                <label for="pd-cuota">Cuota nueva por semana</label>
                <input pInputText id="pd-cuota" inputmode="decimal" autocomplete="off"
                       [ngModel]="cuotaNueva()" (ngModelChange)="cuotaNueva.set($event)"
                       placeholder="500.00" />
                <label for="pd-cuota-desde">Desde qué día</label>
                <input pInputText id="pd-cuota-desde" type="date"
                       [ngModel]="cuotaDesde()" (ngModelChange)="cuotaDesde.set($event)" />
                <label for="pd-cuota-quien">Quién lo autorizó</label>
                <input pInputText id="pd-cuota-quien" autocomplete="off"
                       [ngModel]="autoridad()" (ngModelChange)="autoridad.set($event)" />
                <div class="pd-acciones">
                  <button pButton type="button" [disabled]="!cuotaLista() || guardando()"
                          [loading]="guardando()" (click)="guardarCuota(s)">Guardar cuota</button>
                  @if (!cuotaLista()) { <span class="pd-porque">{{ faltaEnLaCuota() }}</span> }
                </div>
              </div>

              <h3>{{ s.estado === 'suspendido' ? 'Reanudar' : 'Suspender' }}</h3>
              <p class="pd-nota">
                {{ s.estado === 'suspendido'
                   ? 'El fondo vuelve a esperarle descuento cada semana.'
                   : 'Sigue siendo socia y el fondo deja de esperarle descuento.' }}
              </p>
              <div class="pd-form">
                <label for="pd-est-desde">Desde qué día</label>
                <input pInputText id="pd-est-desde" type="date"
                       [ngModel]="estadoDesde()" (ngModelChange)="estadoDesde.set($event)" />
                <label for="pd-est-motivo">Por qué</label>
                <input pInputText id="pd-est-motivo" autocomplete="off"
                       [ngModel]="estadoMotivo()" (ngModelChange)="estadoMotivo.set($event)"
                       placeholder="Incapacidad" />
                <div class="pd-acciones">
                  <button pButton type="button" severity="secondary"
                          [disabled]="!estadoListo() || guardando()" [loading]="guardando()"
                          (click)="guardarEstado(s)">
                    {{ s.estado === 'suspendido' ? 'Reanudar' : 'Suspender' }}
                  </button>
                  @if (!estadoListo()) { <span class="pd-porque">Escribe el día y por qué.</span> }
                </div>
              </div>

              <div class="pd-baja">
                <h3>Dar de baja</h3>
                <p class="pd-nota">
                  Cierra su membresía. No le entrega su ahorro: eso lo paga el fondo y no queda
                  registrado aquí.
                </p>
                <div class="pd-form">
                  <label for="pd-baja-el">Qué día deja de ser socia</label>
                  <input pInputText id="pd-baja-el" type="date"
                         [ngModel]="bajaEl()" (ngModelChange)="bajaEl.set($event)" />
                  <label for="pd-baja-motivo">Por qué</label>
                  <input pInputText id="pd-baja-motivo" autocomplete="off"
                         [ngModel]="bajaMotivo()" (ngModelChange)="bajaMotivo.set($event)"
                         placeholder="Renuncia" />
                  <div class="pd-acciones">
                    <button pButton type="button" severity="danger"
                            [disabled]="!bajaLista() || guardando()" [loading]="guardando()"
                            (click)="confirmarBaja(s)">Dar de baja</button>
                    @if (!bajaLista()) { <span class="pd-porque">Escribe el día y por qué.</span> }
                  </div>
                </div>
              </div>
            </section>
          }
        }
      </app-side-peek>

      <p-dialog [visible]="alta()" (visibleChange)="alta.set($event)" [modal]="true"
                [header]="altaNombre() ? 'Inscribir a ' + altaNombre() : 'Inscribir socio'"
                [style]="{ width: '30rem' }" [draggable]="false" (onShow)="enfocarAlta()">
        <div class="pd-form">
          <label for="pd-emp">Persona</label>
          <p-select inputId="pd-emp" [options]="opcionesDelAlta()" optionLabel="nombre" optionValue="employeeCode"
                    [filter]="true" filterBy="nombre,employeeCode" appendTo="body"
                    [ngModel]="altaEmpleado() || null" (ngModelChange)="escogerPersona($event)"
                    placeholder="Busca por nombre o clave" emptyFilterMessage="Nadie con ese nombre en la nómina"
                    emptyMessage="Toda la nómina ya está inscrita" />
          <label for="pd-desde">Desde qué día es socia</label>
          <input pInputText id="pd-desde" type="date"
                 [ngModel]="altaDesde()" (ngModelChange)="altaDesde.set($event)" />
          <label for="pd-cuo">Cuota por semana</label>
          <input pInputText id="pd-cuo" inputmode="decimal" autocomplete="off"
                 [ngModel]="altaCuota()" (ngModelChange)="altaCuota.set($event)"
                 placeholder="500.00" />
          <label for="pd-aut">Quién lo autorizó</label>
          <input pInputText id="pd-aut" autocomplete="off"
                 [ngModel]="altaAutoridad()" (ngModelChange)="altaAutoridad.set($event)" />
        </div>
        <ng-template #footer>
          <span class="pd-porque">{{ faltaEnElAlta() }}</span>
          <button pButton type="button" [text]="true" severity="secondary"
                  (click)="alta.set(false)">Cancelar</button>
          <button pButton type="button" id="pd-inscribir" [disabled]="!!faltaEnElAlta() || guardando()"
                  [loading]="guardando()" (click)="inscribir()">Inscribir</button>
        </ng-template>
      </p-dialog>

      <p-toast position="bottom-right" />
      <p-confirmdialog />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .pd-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .pd-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pd-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0;
                padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
                background: var(--warn-soft-bg); color: var(--warn-soft-fg); font-size: var(--fs-sm); }
    .pd-cuenta { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin: 0;
                 font-size: var(--fs-sm); color: var(--text-muted); }
    .pd-c-fuerte { color: var(--fg-1); font-weight: var(--fw-medium); font-variant-numeric: tabular-nums; }
    .pd-filtros { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center;
                  margin: var(--sp-2) 0 0; }
    .pd-pendientes { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
    .pd-h2 { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--fg-1); }
    .pd-desde-linea { font-weight: var(--fw-regular); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pd-nota--arriba { margin: 0; }
    .pd-buscar { min-width: 16rem; flex: 1 1 16rem; }
    .pd-fila { cursor: pointer; }
    .pd-fila:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; }
    .pd-nota { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .pd-ec { align-self: flex-start; font-size: var(--fs-sm); color: var(--action); text-decoration: none; }
    .pd-ec:hover { text-decoration: underline; }
    .pd-ec:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .pd-ficha { display: grid; grid-template-columns: auto 1fr; gap: var(--sp-1) var(--sp-4);
                margin: 0 0 var(--sp-5); font-size: var(--fs-sm); }
    .pd-ficha dt { color: var(--text-muted); }
    .pd-ficha dd { margin: 0; color: var(--fg-1); }
    .pd-desde { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .pd-actos h3 { margin: var(--sp-4) 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .pd-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .pd-form label { font-size: var(--fs-sm); color: var(--fg-2); }
    .pd-form input { width: 100%; }
    .pd-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center;
                   margin: var(--sp-2) 0 0; }
    .pd-porque { font-size: var(--fs-sm); color: var(--text-muted); margin: 0; }
    .pd-baja { margin: var(--sp-5) 0 0; padding-top: var(--sp-4); border-top: 1px solid var(--border-color); }
    .pd-libro { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
    .pd-totales { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-6); margin: 0; }
    .pd-totales div { display: flex; flex-direction: column; gap: var(--sp-1); }
    .pd-totales dt { font-size: var(--fs-xs); color: var(--text-muted); }
    .pd-totales dd { margin: 0; font-size: var(--fs-body); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .pd-sin-dato { color: var(--text-muted); }
    .pd-cuadre { display: flex; gap: var(--sp-2); align-items: center; margin: 0;
                 font-size: var(--fs-sm); color: var(--fg-2); }
    .pd-cuadre-lista { display: flex; flex-direction: column; gap: var(--sp-1); margin: 0; padding: 0;
                       list-style: none; font-size: var(--fs-sm); color: var(--fg-2); }
    .pd-cuadre-lista li { display: flex; gap: var(--sp-2); align-items: baseline; }
    .pd-mal { color: var(--bad-fg); font-weight: var(--fw-medium); }
    .pd-no-cuadra { display: block; font-size: var(--fs-xs); color: var(--bad-fg); }
    .pd-movs { margin: 0 0 var(--sp-5); }
    .pd-movs h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .pd-h4 { margin: var(--sp-3) 0 var(--sp-1); font-size: var(--fs-xs); font-weight: var(--fw-medium); color: var(--fg-2); }
    .pd-deshecho td { color: var(--text-muted); }
    @media (pointer: coarse) { .pd-fila td { min-height: 44px; } }
  `],
})
export class RhCajaDeAhorroPadronComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly injector = inject(Injector);

  /** `[CAH.1.6]` La liga al estado de cuenta del socio (abrir en otra pestaña también sirve). */
  ligaAlEstadoDeCuenta(empleado: string): string {
    return `/rh/caja-de-ahorro/estado-de-cuenta/${encodeURIComponent(empleado)}`;
  }

  /** Un clic normal navega dentro de la app; con Ctrl o el botón de en medio, el navegador abre otra pestaña. */
  irAlEstadoDeCuenta(ev: MouseEvent, empleado: string): void {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button !== 0) return;
    ev.preventDefault();
    void irConservandoPanel(this.injector.get(Router), this.ligaAlEstadoDeCuenta(empleado));
  }
  private readonly confirmacion = inject(ConfirmationService);
  private readonly avisos = inject(MessageService);
  private readonly perms = inject(PermissionsService);
  private readonly doc = inject(DOCUMENT);

  /** Lo que RH tecleó en su última alta de la sesión: se repite en la siguiente. */
  private ultimo = { desde: '', autoridad: '' };

  /** Una sola llave para los cuatro actos: son la misma decisión, la membresía. */
  readonly puedeCambiar = this.perms.has(Permission.HR_CAJA_AHORRO_PADRON);

  readonly res = rxResource({ stream: () => this.svc.padron() });
  readonly padron = computed<PadronDelFondoHttp | null>(() => this.res.value() ?? null);
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar el padrón de caja de ahorro') : null;
  });

  // ── `[CAH.2.4]` Lo registrado: su lectura falla aparte y NO tumba el padrón ──────────────────
  readonly resLibro = rxResource({ stream: () => this.svc.verLibro() });
  // ⛔ `value()` de un recurso en error LANZA: leído sin `hasValue()`, un 403 de esta lectura tumbaba la
  // pantalla entera (lo midió su prueba). Se lee sólo si hay valor.
  readonly libro = computed<LibroDeCajaDeAhorroHttp | null>(() => (this.resLibro.hasValue() ? this.resLibro.value() : null));
  readonly errorLibro = computed(() => {
    const e = this.resLibro.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer lo registrado de cada socio') : null;
  });
  readonly cuadre = computed(() => { const l = this.libro(); return l ? cuadreEnPalabras(l) : []; });
  readonly cuadraTodo = computed(() => { const l = this.libro(); return !!l && todoCuadra(l); });
  readonly semanas = computed(() => { const l = this.libro(); return l ? semanasEnPalabras(l) : ''; });
  /** Lo registrado de cada socio, por su clave: una sola búsqueda por lectura, no una por fila y por ciclo. */
  readonly registrados = computed(() => {
    const l = this.libro();
    return new Map(this.socios().map((s) => [s.employeeCode, registradoDelSocio(l, s.employeeCode)]));
  });

  /** Los movimientos del socio abierto. Sin nadie abierto la lectura no corre. */
  readonly resMovs = rxResource({
    params: () => this.abiertoCode() ?? undefined,
    stream: ({ params }) => this.svc.verLibroDelAhorrador(params),
  });
  readonly movsLeidos = computed(() => (this.resMovs.hasValue() ? this.resMovs.value() : null));
  readonly movs = computed(() => { const v = this.movsLeidos(); return v ? movimientosPorCuenta(v) : null; });
  readonly gruposDeMovimientos = computed(() => {
    const m = this.movs();
    if (!m) return [];
    return [
      { titulo: 'Ahorro', filas: m.ahorro },
      { titulo: 'Abonos al préstamo', filas: m.prestamo },
    ].filter((g) => g.filas.length);
  });
  readonly errorMovs = computed(() => {
    const e = this.resMovs.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer sus movimientos') : null;
  });

  readonly busqueda = signal('');
  readonly verBajas = signal(false);
  readonly abiertoCode = signal<string | null>(null);
  readonly guardando = signal(false);

  readonly alta = signal(false);
  readonly altaEmpleado = signal('');
  readonly altaDesde = signal('');
  readonly altaCuota = signal('');
  readonly altaAutoridad = signal('');

  readonly cuotaNueva = signal('');
  readonly cuotaDesde = signal('');
  readonly autoridad = signal('');
  readonly estadoDesde = signal('');
  readonly estadoMotivo = signal('');
  readonly bajaEl = signal('');
  readonly bajaMotivo = signal('');

  readonly socios = computed(() => this.padron()?.socios ?? []);
  readonly visibles = computed(() => sociosVisibles(this.socios(), this.verBajas(), this.busqueda()));
  readonly aviso = computed(() => avisoDeNoSocios(this.padron()));
  readonly porInscribirTodas = computed(() => this.padron()?.porInscribir ?? []);
  readonly porInscribir = computed(() => porInscribirVisibles(this.padron(), this.busqueda()));
  /** «3 de 96» sólo mientras se busca: sin búsqueda la lista es la que dice el aviso. */
  readonly cuentaFiltrada = computed(() => {
    const visibles = this.porInscribir().length;
    const todas = this.porInscribirTodas().length;
    return this.busqueda().trim() ? `${visibles} de ${todas}` : '';
  });

  /** El alta tal como está en el formulario. */
  readonly altaActual = computed<AltaDeSocio>(() => ({
    empleado: this.altaEmpleado(),
    desde: this.altaDesde(), cuota: this.altaCuota(), autoridad: this.altaAutoridad(),
  }));
  /** `[CAH.1.0e]` De quién se escoge al inscribir: la nómina vigente que no es socia, por nombre. */
  readonly personas = computed(() => personasParaInscribir(this.padron()));
  /**
   * Las opciones del selector del alta. ⛔ Si se entró por «Inscribir» de una fila cuya persona no
   * está en la lista de nómina (de baja, o sin nombre ahí), se agrega esa fila: el campo tiene que
   * mostrar a quien se va a mandar, nunca quedar vacío con una clave escondida detrás. El servidor
   * dice después si se puede inscribir.
   */
  readonly opcionesDelAlta = computed(() => {
    const lista = this.personas();
    const code = this.altaEmpleado().trim();
    const fila = this.porInscribirTodas();             // se lee SIEMPRE: si no, no recalcula
    if (!code || lista.some((p) => p.employeeCode === code)) return lista;
    const f = fila.find((x) => x.employeeCode === code);
    return f ? [{ employeeCode: f.employeeCode, nombre: f.nombre }, ...lista] : lista;
  });
  /** A quién se inscribe: el diálogo lo nombra en vez de mostrar sólo la clave. */
  readonly altaNombre = computed(() => {
    const code = this.altaEmpleado().trim();
    const lista = this.opcionesDelAlta();              // se lee SIEMPRE: si no, no recalcula
    return code ? (lista.find((f) => f.employeeCode === code)?.nombre ?? '') : '';
  });

  /**
   * La persona abierta, **tomada del padrón recién leído**: la fila sobre la que se hizo clic
   * queda vieja en cuanto se guarda un cambio, y la ficha seguiría mostrando la cuota anterior.
   */
  readonly abierto = computed<SocioHttp | null>(() => {
    const code = this.abiertoCode();
    const todos = this.socios();                       // se lee SIEMPRE: si no, no recalcula
    if (!code) return null;
    return todos.find((s) => s.employeeCode === code) ?? null;
  });

  readonly subtitulo = computed(() => {
    const s = this.abierto();
    return s ? `Socio ${s.memberNo} · ${estadoDeSocioEnPalabras(s.estado, s.leftOn)}` : '';
  });

  readonly faltaEnElAlta = computed(() => queLeFaltaAlAlta(this.altaActual()));
  readonly faltaEnLaCuota = computed(() => {
    if (!centavosDePesos(this.cuotaNueva())) return 'Escribe la cuota nueva.';
    if (!this.cuotaDesde()) return 'Escribe desde qué día rige.';
    if (!this.autoridad().trim()) return 'Escribe quién lo autorizó.';
    return '';
  });
  readonly cuotaLista = computed(() => !this.faltaEnLaCuota());
  readonly estadoListo = computed(() => !!this.estadoDesde() && !!this.estadoMotivo().trim());
  readonly bajaLista = computed(() => !!this.bajaEl() && !!this.bajaMotivo().trim());

  cuota(s: SocioHttp): string { return cuotaEnPalabras(s); }
  registrado(s: SocioHttp): RegistradoDelSocio {
    return this.registrados().get(s.employeeCode) ?? { texto: '—', noCuadra: false };
  }
  estado(s: SocioHttp): string { return estadoDeSocioEnPalabras(s.estado, s.leftOn); }
  severidad(s: SocioHttp): 'success' | 'warn' | 'secondary' {
    if (s.leftOn) return 'secondary';
    return s.estado === 'suspendido' ? 'warn' : 'success';
  }
  porQueNo(s: SocioHttp): string | null { return porQueNoSePuedeCambiar(s, this.puedeCambiar); }
  dinero(minor: string | null): string { return pesos(minor); }
  /** `[CAH.1.4f]` Un importe que existe y no es cero. Un campo que falta no se muestra como $0.00. */
  hay(minor: string | null | undefined): boolean {
    try { return !!minor && BigInt(minor) !== 0n; } catch { return false; }
  }
  /** `[CAH.1.4f]` Lo que de verdad salió del banco: lo enviado al fondo menos lo descontado de su deuda. */
  salioDelBanco(l: LibroDeCajaDeAhorroHttp): string {
    try { return (BigInt(l.enviadoAlFondoMinor) - BigInt(l.reembolsadoMinor ?? '0')).toString(); } catch { return l.enviadoAlFondoMinor; }
  }
  semana(iso: string): string { return semanaCorta(iso); }

  /** Una fecha en palabras de quien la lee. Sin hora: ninguna de estas decisiones la tiene. */
  fecha(iso: string | null): string {
    if (!iso) return '—';
    const [a, m, d] = iso.split('-').map(Number);
    if (!a || !m || !d) return '—';
    const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
      'septiembre', 'octubre', 'noviembre', 'diciembre'];
    return `${d} de ${meses[m - 1]} de ${a}`;
  }

  abrir(s: SocioHttp): void {
    this.abiertoCode.set(s.employeeCode);
    this.cuotaNueva.set('');
    this.cuotaDesde.set('');
    this.autoridad.set('');
    this.estadoDesde.set('');
    this.estadoMotivo.set('');
    this.bajaEl.set('');
    this.bajaMotivo.set('');
  }
  cerrar(abierto: boolean): void { if (!abierto) this.abiertoCode.set(null); }

  /** El número de socio no se pide: lo asigna el servidor al inscribir (hoja corta, regla 7). */
  abrirAlta(): void {
    this.llenarAlta({
      empleado: '',
      desde: this.ultimo.desde, cuota: '', autoridad: this.ultimo.autoridad,
    });
  }

  /** ⭐ Desde la lista: la clave y la cuota ya las sabe el sistema; no se vuelven a pedir. */
  inscribirA(f: PorInscribirHttp): void {
    this.llenarAlta(altaDesdeLaLista(f, this.ultimo));
  }

  /**
   * `[CAH.1.0e]` Al escoger a alguien de la nómina: si ya ahorra, su último descuento se propone como
   * cuota (regla 7); si no, la cuota la dice su inscripción. Lo que la persona ya tecleó no se pisa.
   */
  escogerPersona(empleado: string | null): void {
    this.altaEmpleado.set(empleado ?? '');
    const propuesta = empleado ? cuotaPropuestaPara(empleado, this.padron()) : '';
    this.altaCuota.set(cuotaAlCambiarDePersona(this.altaCuota(), this.cuotaPropuesta, propuesta));
    this.cuotaPropuesta = propuesta;
  }

  /** La última cuota que propuso el sistema: la que se reemplaza si la persona cambia de socia. */
  private cuotaPropuesta = '';

  private llenarAlta(a: AltaDeSocio): void {
    this.altaEmpleado.set(a.empleado);
    this.altaDesde.set(a.desde);
    this.altaCuota.set(a.cuota);
    this.cuotaPropuesta = a.cuota;
    this.altaAutoridad.set(a.autoridad);
    this.alta.set(true);
  }

  /** El siguiente paso con el foco (regla 7): el primer campo que falta, o «Inscribir» si no falta nada. */
  enfocarAlta(): void {
    this.doc.getElementById(primerCampoVacio(this.altaActual()))?.focus();
  }

  inscribir(): void {
    const centavos = centavosDePesos(this.altaCuota());
    if (this.faltaEnElAlta() || !centavos || this.guardando()) return;
    const tecleado = { desde: this.altaDesde(), autoridad: this.altaAutoridad().trim() };
    this.guardando.set(true);
    this.svc.inscribir({
      empleado: this.altaEmpleado().trim(),
      desde: tecleado.desde, cuotaMinor: centavos, autoridad: tecleado.autoridad,
    }).subscribe({
      next: (r) => { this.ultimo = tecleado; this.listo(r.hecho); this.alta.set(false); },
      error: (e: HttpErrorResponse) => this.fallo(e, 'inscribir a la persona'),
    });
  }

  guardarCuota(s: SocioHttp): void {
    const centavos = centavosDePesos(this.cuotaNueva());
    if (!centavos || !this.cuotaLista() || this.guardando()) return;
    this.guardando.set(true);
    this.svc.cambiarCuota(s.employeeCode, {
      desde: this.cuotaDesde(), cuotaMinor: centavos, autoridad: this.autoridad().trim(),
    }).subscribe({
      next: (r) => { this.listo(r.hecho); this.cuotaNueva.set(''); },
      error: (e: HttpErrorResponse) => this.fallo(e, 'cambiar la cuota'),
    });
  }

  guardarEstado(s: SocioHttp): void {
    if (!this.estadoListo() || this.guardando()) return;
    const estado = s.estado === 'suspendido' ? 'activo' : 'suspendido';
    this.guardando.set(true);
    this.svc.cambiarEstado(s.employeeCode, {
      desde: this.estadoDesde(), estado, motivo: this.estadoMotivo().trim(),
      autoridad: this.estadoMotivo().trim(),
    }).subscribe({
      next: (r) => { this.listo(r.hecho); this.estadoMotivo.set(''); },
      error: (e: HttpErrorResponse) => this.fallo(e, 'cambiar el estado'),
    });
  }

  /**
   * ⛔ Irreversible desde la pantalla, y lo que NO hace se dice en la confirmación.
   *
   * ⭐ Los cuatro actos salen si ya hay uno en vuelo. El `[disabled]` del botón NO alcanza: con
   * `OnPush` el DOM se actualiza en la siguiente detección, y el segundo clic del pánico cabe
   * antes. Lo midió su prueba, que llamó dos veces y vio DOS altas.
   */
  confirmarBaja(s: SocioHttp): void {
    if (!this.bajaLista() || this.guardando()) return;
    this.confirmacion.confirm({
      header: 'Dar de baja a ' + s.nombre,
      message: 'Deja de ser socia el ' + this.fecha(this.bajaEl()) +
        '. Su ahorro no se le entrega desde aquí: lo paga el fondo.',
      acceptLabel: 'Dar de baja', rejectLabel: 'Cancelar',
      accept: () => this.darDeBaja(s),
    });
  }

  private darDeBaja(s: SocioHttp): void {
    this.guardando.set(true);
    this.svc.darDeBaja(s.employeeCode, { el: this.bajaEl(), motivo: this.bajaMotivo().trim() })
      .subscribe({
        next: (r) => { this.listo(r.hecho); this.abiertoCode.set(null); },
        error: (e: HttpErrorResponse) => this.fallo(e, 'dar de baja a la persona'),
      });
  }

  private listo(detalle: string): void {
    this.guardando.set(false);
    this.avisos.add({ severity: 'success', summary: 'Listo', detail: detalle, life: 6000 });
    this.res.reload();
    this.resLibro.reload();                            // inscribir abre sus cuentas: ya sale en cero
  }

  private fallo(e: HttpErrorResponse, que: string): void {
    this.guardando.set(false);
    this.avisos.add({ severity: 'error', summary: 'No se guardó', detail: motivoHttp(e, que), life: 9000 });
  }
}
