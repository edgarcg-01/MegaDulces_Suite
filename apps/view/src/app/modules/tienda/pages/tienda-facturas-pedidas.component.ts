import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import type { PedidoFacturaSucursal } from '@megadulces/contracts/pos/protocolo-caja';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { FacturasPedidasApi } from '../facturas-pedidas/facturas-pedidas.api';
import { AltaClientesService } from '../../comercial/alta-clientes.service';
import {
  avisoDevuelto, celularLegible, cuenta, datosParaCopiar, faltaNotaDeCredito, folioCorto, motivoDelAlta, pendientes, porQueNoCuadra, registroDelPedido, resueltos, solicitudAltaDelPedido,
  textoAlta, textoDelPedido, venceTexto,
} from '../facturas-pedidas/facturas-pedidas.logica';

/**
 * `[PDV.VAL]` R2 de la factura por QR — **Facturas pedidas**: los pedidos de factura que dejan los clientes desde el QR de
 * su ticket, en la sucursal que los atiende (D2 a). Tipo bandeja. Quien factura copia los datos a Kepler, timbra, y da
 * aquí el folio fiscal; la Suite lo confirma con el SAT (`fiscal.cfdis`): «facturada» lo dice el testigo, no un clic.
 *
 * Prueba de la frase: «¿qué factura me toca hacer?».
 *
 * Cuestionario de diseño (skill diseno §0b):
 *  1. **Qué ve, en orden:** cuántas le tocan y, arriba, la más urgente (un folio que no cuadra, luego la que vence primero),
 *     con su ticket, su cliente y su total; «Atender» abre los datos para copiar y el folio fiscal.
 *  2. **Qué no ve:** lo resuelto (facturadas y vencidas): a un clic, con su conteo. Nada del ticket que no haga falta para
 *     facturar (los artículos están en Kepler).
 *  3. **Accesibilidad:** escritorio del mostrador, con Kepler en la misma computadora: cada dato con su botón de copiar; la
 *     factura que ya se timbró se propone sola («Es ésta») y sólo si no aparece se pega el folio; todo con teclado.
 *  4. **Ligas:** viene del QR del ticket (folio del ticket en la fila); va al CFDI (su folio fiscal, confirmado con el SAT); el
 *     cliente que pidió registrarse va a Alta de clientes con un clic (R3): se ve el folio de su solicitud y en qué va.
 *  5. **¿Le toca?** Sí: la sucursal del ticket factura (D2 a). Cobranza y Contabilidad no la necesitan.
 */
@Component({
  selector: 'app-tienda-facturas-pedidas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, ButtonModule, InputTextModule, TableModule, TagModule, LoadStateComponent, SidePeekComponent,
    FreshnessPillComponent, MetricStripComponent, SucursalPipe,
  ],
  template: `
    <section class="surf-page fp-page">
      <header class="surf-page-head">
        <div>
          <h1>Facturas pedidas</h1>
          <p class="fp-sub">Las piden los clientes desde el QR de su ticket.</p>
        </div>
        @if (res.value(); as v) { <app-freshness-pill measures="data" [freshness]="v.freshness" label="Facturas del SAT" /> }
      </header>

      <app-load-state [loading]="res.isLoading() && !res.value()" [error]="error()"
                      [isEmpty]="!!res.value() && !pend().length && !hechos().length" emptyIcon="pi-inbox"
                      emptyTitle="Nada pendiente" emptyHint="Cuando un cliente pida su factura desde el QR de su ticket, aparece aquí."
                      (retry)="res.reload()">
        <app-metric-strip [items]="cifras()" ariaLabel="Facturas que te tocan" density="compact" />

        @if (pend().length) {
          <div class="dt-scope">
            <p-table [value]="pend()" class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '46rem' }">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="pedido_at">Ticket <p-sort-icon field="pedido_at" /></th>
                  <th scope="col">Cliente</th>
                  <th scope="col" class="comm-num" pSortableColumn="total_con_impuestos">Total, con impuestos <p-sort-icon field="total_con_impuestos" /></th>
                  <th scope="col">Estado</th>
                  <th scope="col"><span class="sr-only">Atender</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-p>
                <tr class="fp-fila" tabindex="0" (click)="abrir(p)" (keydown.enter)="abrir(p)" (keydown.space)="abrir(p); $event.preventDefault()">
                  <td role="cell" data-label="Ticket">
                    <span class="fp-fuerte">{{ p.folio }}</span>
                    <span class="fp-terc">{{ p.warehouse_code | sucursal }} · {{ dia(p.fecha) }}</span>
                    @if (p.practica) { <p-tag value="Simulación" severity="secondary" /> }
                  </td>
                  <td role="cell" data-label="Cliente">
                    <span class="fp-fuerte">{{ p.razon_social }}</span>
                    <span class="fp-terc">{{ p.rfc }}</span>
                  </td>
                  <td role="cell" class="comm-num" data-label="Total, con impuestos">{{ dinero(p.total_con_impuestos) }}</td>
                  <td role="cell" data-label="Estado">
                    <p-tag [value]="estado(p).texto" [severity]="estado(p).severidad" />
                    @if (p.estado === 'por_facturar') { <span class="fp-terc">{{ vence(p) }}</span> }
                  </td>
                  <td role="cell" class="dt-actions">
                    <button pButton type="button" size="small" [attr.aria-label]="'Atender el ticket ' + p.folio" (click)="abrir(p); $event.stopPropagation()">Atender</button>
                  </td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr>
                  <td colspan="2">{{ pend().length }} por atender</td>
                  <td class="comm-num" data-label="Total, con impuestos">{{ dinero(totalPend()) }}</td>
                  <td colspan="2"></td>
                </tr>
              </ng-template>
            </p-table>
          </div>
        } @else {
          <p class="fp-nada"><i class="pi pi-check" aria-hidden="true"></i> Nada pendiente</p>
        }

        @if (hechos().length) {
          <button type="button" class="fp-hechos-btn" [attr.aria-expanded]="verHechos()" (click)="verHechos.set(!verHechos())">
            <i class="pi" [class.pi-chevron-down]="verHechos()" [class.pi-chevron-right]="!verHechos()" aria-hidden="true"></i>
            Resueltas en los últimos 7 días ({{ hechos().length }})
          </button>
          @if (verHechos()) {
            <ul class="fp-hechos">
              @for (p of hechos(); track p.id) {
                <li>
                  <span class="fp-fuerte">{{ p.folio }}</span>
                  <span>{{ p.razon_social }}</span>
                  <span class="comm-num">{{ dinero(p.total_con_impuestos) }}</span>
                  <p-tag [value]="estado(p).texto" [severity]="estado(p).severidad" />
                  @if (p.cfdi) { <span class="fp-terc" [title]="p.cfdi.uuid">Folio fiscal {{ corto(p.cfdi.uuid) }}</span> }
                </li>
              }
            </ul>
          }
        }
      </app-load-state>

      <app-side-peek [open]="!!abierto()" (openChange)="$event || cerrar()" [title]="abierto() ? 'Ticket ' + abierto()!.folio : ''"
                     [subtitle]="abierto() ? dinero(abierto()!.total_con_impuestos) + ' con impuestos · ' + dia(abierto()!.fecha) : null"
                     [width]="520" [sucio]="!!folio().trim()">
        @if (abierto(); as p) {
          <h2 class="fp-h">Datos para facturar en Kepler</h2>
          <dl class="fp-datos">
            @for (d of datos(p); track d.rotulo) {
              <div class="fp-dato">
                <dt>{{ d.rotulo }}</dt>
                <dd>{{ d.valor }}</dd>
                <button pButton type="button" size="small" [text]="true" icon="pi pi-copy" [attr.aria-label]="'Copiar ' + d.rotulo"
                        (click)="copiar(d.rotulo, d.valor)">{{ copiado() === d.rotulo ? 'Copiado' : 'Copiar' }}</button>
              </div>
            }
          </dl>
          @if (p.registrar) {
            <p class="fp-registro"><i class="pi pi-user-plus" aria-hidden="true"></i>
              Pidió guardar sus datos para sus próximas compras · celular {{ celular(p.celular) }}</p>
            @if (p.alta; as a) {
              <p class="fp-terc">{{ alta(a) }}</p>
            } @else if (registro(p); as r) {
              @if (r.accion === 'registrar') {
                <div class="fp-alta">
                  <button pButton type="button" icon="pi pi-user-plus" [outlined]="true" [disabled]="registrando()" (click)="registrar(p)">Registrar cliente</button>
                  <span class="fp-terc">{{ r.texto }}</span>
                </div>
              } @else {
                <p class="fp-terc">{{ r.texto }}</p>
              }
            }
            @if (errorAlta(); as e) { <p class="fp-mal" role="alert">{{ e }}</p> }
          }

          <h2 class="fp-h">Folio fiscal</h2>
          @if (devuelto(p); as d) { <p class="fp-mal" role="alert">{{ d }}</p> }
          @if (p.cfdi; as c) {
            <p class="fp-cfdi"><span [title]="c.uuid">{{ c.uuid }}</span>
              <span class="fp-terc">Lo dio {{ c.capturado_por }} · {{ hora(c.capturado_at) }}</span></p>
            <p-tag [value]="estado(p).texto" [severity]="estado(p).severidad" />
            @if (p.estado === 'por_confirmar') { <p class="fp-terc">La factura todavía no llega del SAT; se confirma sola.</p> }
            @if (motivo(p); as m) { <p class="fp-mal" role="alert">{{ m }} Pega el folio correcto.</p> }
          }
          @if (p.estado === 'por_facturar' || p.estado === 'no_cuadra') {
            @if (p.candidatos.length) {
              <p class="fp-terc">Facturas a este RFC desde que llegó el pedido:</p>
              <ul class="fp-cands">
                @for (c of p.candidatos; track c.uuid) {
                  <li>
                    <span [title]="c.uuid">{{ corto(c.uuid) }}</span>
                    <span class="comm-num">{{ dinero(c.total) }}</span>
                    <span class="fp-terc">{{ hora(c.fecha) }}</span>
                    <button pButton type="button" size="small" [disabled]="enviando()" (click)="dar(p, c.uuid)">Es ésta</button>
                  </li>
                }
              </ul>
            }
            <form class="fp-form" (ngSubmit)="dar(p, folio())">
              <label class="fp-campo" for="fp-folio">Pega el folio fiscal de la factura que timbraste</label>
              <div class="fp-fila-form">
                <input pInputText id="fp-folio" name="folio" [ngModel]="folio()" (ngModelChange)="folio.set($event)" autocomplete="off" spellcheck="false" />
                <button pButton type="submit" [disabled]="!folio().trim() || enviando()">Dar folio</button>
              </div>
            </form>
          }
          @if (errorDar(); as e) { <p class="fp-mal" role="alert">{{ e }}</p> }
        }
      </app-side-peek>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .fp-sub { margin: 0; color: var(--text-muted); font-size: var(--fs-sm); }
    .fp-fila { cursor: pointer; }
    .fp-fuerte { display: block; font-weight: 600; }
    .fp-terc { display: block; color: var(--text-muted); font-size: var(--fs-sm); }
    .fp-nada { display: flex; align-items: center; gap: var(--sp-2); color: var(--text-muted); margin: var(--sp-4) 0; }
    .fp-hechos-btn { display: inline-flex; align-items: center; gap: var(--sp-2); min-height: 44px; margin-top: var(--sp-4); padding: 0; border: 0; background: none; color: var(--text-main); font: inherit; font-weight: 600; cursor: pointer; }
    .fp-hechos-btn:focus-visible, .fp-fila:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .fp-hechos { list-style: none; margin: 0; padding: 0; }
    .fp-hechos li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .fp-hechos .fp-fuerte { display: inline; }
    .fp-hechos .fp-terc { display: inline; }
    .fp-h { margin: var(--sp-4) 0 var(--sp-2); font-size: var(--fs-body); font-weight: 700; }
    .fp-datos { margin: 0; }
    .fp-dato { display: grid; grid-template-columns: 8.5rem minmax(0, 1fr) auto; align-items: center; gap: var(--sp-2); padding: var(--sp-1) 0; border-bottom: 1px solid var(--border-color); }
    .fp-dato dt { color: var(--text-muted); font-size: var(--fs-sm); }
    .fp-dato dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
    .fp-registro { display: flex; gap: var(--sp-2); align-items: center; margin: var(--sp-3) 0 0; }
    .fp-alta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); margin-top: var(--sp-2); }
    .fp-cfdi { margin: 0 0 var(--sp-2); overflow-wrap: anywhere; font-family: var(--font-mono); font-size: var(--fs-sm); }
    .fp-cfdi .fp-terc { font-family: inherit; }
    .fp-cands { list-style: none; margin: 0 0 var(--sp-3); padding: 0; }
    .fp-cands li { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-1) 0; }
    .fp-cands li > span:first-child { font-family: var(--font-mono); font-size: var(--fs-sm); }
    .fp-form { display: flex; flex-direction: column; gap: var(--sp-1); }
    .fp-campo { font-size: var(--fs-sm); color: var(--text-muted); }
    .fp-fila-form { display: flex; gap: var(--sp-2); }
    .fp-fila-form input { flex: 1; font-family: var(--font-mono); }
    .fp-mal { margin: var(--sp-2) 0 0; color: var(--bad-soft-fg); background: var(--bad-soft-bg); padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); }
  `],
})
export class TiendaFacturasPedidasComponent {
  private readonly api = inject(FacturasPedidasApi);
  private readonly altas = inject(AltaClientesService);

  readonly res = rxResource({ stream: () => this.api.listar() });
  readonly pedidos = computed(() => this.res.value()?.pedidos ?? []);
  readonly pend = computed(() => pendientes(this.pedidos()));
  readonly hechos = computed(() => resueltos(this.pedidos()));
  /** Lo que suman los tickets por atender, con impuestos, en centavos para no acumular error. */
  readonly totalPend = computed(() => this.pend().reduce((a, p) => a + Math.round(p.total_con_impuestos * 100), 0) / 100);
  readonly verHechos = signal(false);
  readonly abiertoId = signal<string | null>(null);
  readonly abierto = computed(() => this.pedidos().find((p) => p.id === this.abiertoId()) ?? null);
  readonly folio = signal('');
  readonly enviando = signal(false);
  readonly errorDar = signal<string | null>(null);
  readonly copiado = signal<string | null>(null);
  readonly registrando = signal(false);
  readonly errorAlta = signal<string | null>(null);

  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar las facturas pedidas') : null;
  });

  /** De 1 a 3 cifras que deciden: lo que hay que facturar, lo que no cuadra y lo que espera al SAT (sólo si hay). */
  readonly cifras = computed<MetricStripItem[]>(() => {
    const c = cuenta(this.pedidos());
    const nc = this.pedidos().filter(faltaNotaDeCredito).length;
    return [
      { label: 'Por facturar', value: c.por_facturar, format: 'number' },
      ...(nc ? [{ label: 'Falta nota de crédito', value: nc, format: 'number' as const, tone: 'bad' as const }] : []),
      ...(c.no_cuadra ? [{ label: 'Revisa el folio', value: c.no_cuadra, format: 'number' as const, tone: 'bad' as const }] : []),
      ...(c.por_confirmar ? [{ label: 'Esperando al SAT', value: c.por_confirmar, format: 'number' as const }] : []),
    ];
  });

  readonly estado = textoDelPedido;
  readonly devuelto = avisoDevuelto;
  readonly motivo = porQueNoCuadra;
  readonly datos = datosParaCopiar;
  readonly celular = celularLegible;
  readonly registro = registroDelPedido;
  readonly alta = textoAlta;
  readonly corto = folioCorto;
  readonly vence = (p: PedidoFacturaSucursal) => venceTexto(p, new Date());
  readonly dinero = (n: number) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  /** La fecha del ticket; una que no se puede leer se dice con «—», nunca «Invalid Date» (regla 19). */
  readonly dia = (ymd: string) => { const d = new Date(`${ymd}T12:00:00`); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }); };
  readonly hora = (iso: string) => new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Mexico_City' });

  abrir(p: PedidoFacturaSucursal): void {
    this.abiertoId.set(p.id);
    this.folio.set('');
    this.errorDar.set(null);
    this.errorAlta.set(null);
    this.copiado.set(null);
  }

  cerrar(): void { this.abiertoId.set(null); }

  copiar(rotulo: string, valor: string): void {
    navigator.clipboard?.writeText(valor).then(() => this.copiado.set(rotulo), () => this.copiado.set(null));
  }

  /**
   * R3: crea la solicitud de Alta de clientes con lo que el cliente ya capturó (un clic: nada se teclea otra vez). La
   * revisión, los duplicados en Kepler y el alta en Kepler son de Alta de clientes, con su interruptor; si el RFC ya es
   * cliente de Kepler, el alta lo dice y no se duplica.
   */
  registrar(p: PedidoFacturaSucursal): void {
    if (this.registrando()) return;
    this.registrando.set(true); // el doble clic no pide dos altas
    this.errorAlta.set(null);
    this.altas.crear(solicitudAltaDelPedido(p)).subscribe({
      next: ({ solicitud: s }) => {
        this.registrando.set(false);
        const alta = { folio: s.folio, estado: s.estado, kepler_clave: null };
        this.res.update((v) => (v ? { ...v, pedidos: v.pedidos.map((x) => (x.rfc === p.rfc ? { ...x, alta } : x)) } : v));
      },
      error: (e: HttpErrorResponse) => {
        this.registrando.set(false);
        this.errorAlta.set(motivoDelAlta(e.status, e.error) ?? motivoHttp(e, 'registrar al cliente'));
      },
    });
  }

  /** Da el folio fiscal (elegido de los propuestos o pegado). El estado que vuelve lo dice el SAT. */
  dar(p: PedidoFacturaSucursal, uuid: string): void {
    if (!uuid.trim() || this.enviando()) return;
    this.enviando.set(true); // el doble clic no da dos folios
    this.errorDar.set(null);
    this.api.darFolio(p.id, uuid.trim()).subscribe({
      next: (nuevo) => {
        this.enviando.set(false);
        this.folio.set('');
        this.res.update((v) => (v ? { ...v, pedidos: v.pedidos.map((x) => (x.id === nuevo.id ? nuevo : x)) } : v));
      },
      error: (e: HttpErrorResponse) => {
        this.enviando.set(false);
        this.errorDar.set(motivoHttp(e, 'dar el folio fiscal'));
      },
    });
  }
}
