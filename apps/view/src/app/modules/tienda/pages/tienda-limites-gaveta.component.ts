import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ToastModule } from 'primeng/toast';
import type { LimitesGavetaRespuesta, ReglaGaveta } from '@megadulces/contracts/pos/protocolo-caja';
import { warehouseName } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { uuidV4 } from '../../../core/utils/uuid';
import { ADistanciaSucursalesComponent } from '../components/a-distancia-sucursales.component';
import { LimitesGavetaService } from '../limites-gaveta.service';
import {
  cuentaDeCajas, diaCorto, faltaEnElLimite, historialDe, pesos, pesosTecleados, reglaQueRige, renglonesDeLimites,
  vigenciaEnPalabras, type RenglonLimite,
} from '../limites-gaveta-formato';

/**
 * `[PDV.AUT]` AUT.3 R2 — **Límites de la gaveta** (`/tienda/limites-gaveta`): cuánto efectivo en la gaveta pide un
 * retiro (aviso) y cuánto frena la venta (máximo), por sucursal o por caja.
 *
 * Tipo de pantalla: **`catalogo`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta, en una oración: **«¿qué límite de
 * efectivo tiene cada caja?»**; corregirlo es el acto del catálogo.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve al entrar, y en qué orden.** Cuántas cajas hay y cuántas están sin límite. Luego la tabla: primero las
 *    sucursales con cajas sin límite (es lo que hay que resolver), luego las demás por nombre. Cada renglón es un lugar
 *    donde rige una regla: «Toda la sucursal», o una caja con la suya. El botón principal, «Fijar límite».
 * 2. **Qué NO ve.** Las reglas que ya no rigen (terminadas o anuladas): son historia, y están en la ficha de cada
 *    renglón. Tampoco ve sucursales sin cajas ni reglas (se alcanzan desde «Fijar límite»), ni identificadores.
 * 3. **Accesibilidad.** Montos con teclado decimal y tolerantes («1,250.50», «$1250»). La fila abre la ficha con
 *    Enter. A 390 px la tabla se apila. «Sin límite» va en palabras, no en color.
 * 4. **Ligas.** Lo que se fija aquí lo baja la caja (`/tienda/caja`) al abrir y cada 30 minutos; cada turno se queda
 *    con el que regía al abrir (DL4), y la ventana lo dice.
 * 5. **Le toca.** Sí: DL2 (Edgar, 2026-12-15) pone el límite en quien supervisa, con su llave
 *    `STORE_POS_LIMITE_FIJAR` (supervisor y Dirección). La encargada lo ve en su caja, no lo fija.
 *
 * ── Primario · secundario · terciario ────────────────────────────────────────────────────────
 * Primario: el aviso y el máximo de cada renglón. Secundario: para quién (sucursal, caja). Terciario: desde cuándo y
 * quién lo fijó.
 */
@Component({
  selector: 'app-tienda-limites-gaveta',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ConfirmationService, MessageService],
  imports: [
    FormsModule, ButtonModule, DialogModule, InputTextModule, SelectModule, TableModule, ConfirmDialogModule,
    ToastModule, LoadStateComponent, SidePeekComponent, SucursalPipe, ADistanciaSucursalesComponent,
  ],
  template: `
    <section class="surf-page lg-page">
      <header class="surf-page-head">
        <div>
          <h1>Límites de la gaveta</h1>
          <p class="lg-sub">Efectivo que pide retiro y efectivo que frena la venta.</p>
        </div>
        <div class="lg-acciones">
          <button pButton type="button" severity="secondary" [outlined]="true" (click)="verDistancia.set(true)">Autorizar a distancia</button>
          <button pButton type="button" (click)="abrirAlta(null, null)">Fijar límite</button>
        </div>
      </header>

      <app-load-state [loading]="res.isLoading() && !datos()" [error]="error()"
                      [isEmpty]="!!datos() && !renglones().length" emptyIcon="pi-wallet"
                      emptyTitle="Ninguna caja registrada en tus sucursales"
                      emptyHint="Fija un límite para una sucursal y sus cajas lo tomarán al registrarse."
                      (retry)="res.reload()">
        <p class="lg-cuenta" aria-live="polite">
          <span class="lg-c-fuerte">{{ cuenta().cajas }} {{ cuenta().cajas === 1 ? 'caja' : 'cajas' }}</span>
          @if (cuenta().sinLimite) {
            <span>· {{ cuenta().sinLimite }} sin límite</span>
          } @else {
            <span>· todas con límite</span>
          }
        </p>

        <div class="dt-scope">
          <p-table [value]="renglones()" [scrollable]="true" scrollHeight="flex"
                   class="surf-table surf-table--plain surf-table--sticky dt-stack"
                   [tableStyle]="{ 'min-width': '44rem' }">
            <ng-template #header>
              <tr>
                <th scope="col">Sucursal</th>
                <th scope="col">Para</th>
                <th scope="col" class="comm-num">Aviso, en efectivo</th>
                <th scope="col" class="comm-num">Máximo, en efectivo</th>
                <th scope="col">Desde</th>
                <th scope="col">Lo fijó</th>
                <th scope="col" class="lg-acc"><span class="sr-only">Abrir</span></th>
              </tr>
            </ng-template>
            <ng-template #body let-r>
              <tr class="lg-fila" tabindex="0" (click)="abrir(r)" (keydown.enter)="abrir(r)" (keydown.space)="abrir(r)">
                <td data-label="Sucursal" role="cell">{{ r.warehouse_code | sucursal }}</td>
                <td data-label="Para" role="cell">
                  {{ r.para }}
                  @if (!r.device_id && r.cajasQueLaToman) {
                    <span class="lg-terc">{{ r.cajasQueLaToman }} {{ r.cajasQueLaToman === 1 ? 'caja' : 'cajas' }}</span>
                  }
                </td>
                @if (r.regla; as g) {
                  <td data-label="Aviso, en efectivo" role="cell" class="comm-num lg-monto">{{ dinero(g.aviso) }}</td>
                  <td data-label="Máximo, en efectivo" role="cell" class="comm-num lg-monto">{{ dinero(g.maximo) }}</td>
                  <td data-label="Desde" role="cell">{{ dia(g.vigente_desde) }}</td>
                  <td data-label="Lo fijó" role="cell">{{ g.fijada_por }}</td>
                } @else {
                  <td data-label="Aviso, en efectivo" role="cell" class="comm-num">
                    <span class="lg-sin"><i class="pi pi-minus-circle" aria-hidden="true"></i> Sin límite</span>
                  </td>
                  <td data-label="Máximo, en efectivo" role="cell" class="comm-num lg-vacio">—</td>
                  <td data-label="Desde" role="cell" class="lg-vacio">—</td>
                  <td data-label="Lo fijó" role="cell" class="lg-vacio">—</td>
                }
                <td class="lg-acc dt-actions" role="cell">
                  <button pButton type="button" size="small" [text]="true"
                          [attr.aria-label]="'Ver el límite de ' + r.para"
                          (click)="abrir(r); $event.stopPropagation()">Ver</button>
                </td>
              </tr>
            </ng-template>
          </p-table>
        </div>
        <p class="lg-nota">Una caja sin límite propio toma el de su sucursal. Cada turno se queda con el que regía al abrir.</p>
      </app-load-state>

      <app-side-peek [open]="!!abierto()" (openChange)="cerrar($event)"
                     [title]="tituloAbierto()" [subtitle]="subtituloAbierto()" [width]="520">
        @if (abierto(); as a) {
          @if (a.regla; as g) {
            <dl class="lg-ficha">
              <dt>Aviso</dt><dd class="lg-monto">{{ dinero(g.aviso) }}</dd>
              <dt>Máximo</dt><dd class="lg-monto">{{ dinero(g.maximo) }}</dd>
              <dt>Desde</dt><dd>{{ dia(g.vigente_desde) }}</dd>
              <dt>Lo fijó</dt><dd>{{ g.fijada_por }}</dd>
              <dt>Por qué</dt><dd>{{ g.motivo }}</dd>
            </dl>
          } @else {
            <p class="lg-porque">Sin límite. La caja avisa que no lo tiene y sigue vendiendo.</p>
          }
          <div class="lg-acciones">
            <button pButton type="button" (click)="abrirAlta(a.warehouse_code, a.device_id)">
              {{ a.regla ? 'Cambiar límite' : 'Fijar límite' }}
            </button>
          </div>

          @if (anteriores().length) {
            <h3 class="lg-h3">Antes</h3>
            <ul class="lg-hist">
              @for (h of anteriores(); track h.id) {
                <li>
                  <span class="lg-monto">{{ dinero(h.aviso) }} · {{ dinero(h.maximo) }}</span>
                  <span class="lg-terc">{{ vigencia(h) }} · {{ h.fijada_por }}</span>
                  @if (h.motivo_anulacion) { <span class="lg-terc">{{ h.motivo_anulacion }}</span> }
                </li>
              }
            </ul>
          }

          @if (a.regla; as g) {
            <div class="lg-baja">
              <h3 class="lg-h3">Quitar límite</h3>
              <p class="lg-nota">
                {{ a.device_id ? 'Desde hoy la caja toma el de su sucursal.' : 'Desde hoy las cajas sin límite propio venden sin límite.' }}
              </p>
              <label for="lg-quitar-motivo" class="lg-label">Por qué</label>
              <input pInputText id="lg-quitar-motivo" autocomplete="off" class="lg-input"
                     [ngModel]="motivoQuitar()" (ngModelChange)="motivoQuitar.set($event)" />
              <div class="lg-acciones">
                <button pButton type="button" severity="danger" [outlined]="true"
                        [disabled]="!motivoQuitar().trim() || guardando()" [loading]="guardando()"
                        (click)="confirmarQuitar(g)">Quitar límite</button>
                @if (!motivoQuitar().trim()) { <span class="lg-porque">Escribe por qué.</span> }
              </div>
            </div>
          }
        }
      </app-side-peek>

      <!-- [PDV.DIS] La otra regla de la caja por sucursal: si se puede autorizar desde el teléfono de quien no está. -->
      <app-side-peek [open]="verDistancia()" (openChange)="verDistancia.set($event)" title="Autorizar a distancia" subtitle="Por sucursal" [width]="520">
        @if (verDistancia()) { <app-a-distancia-sucursales /> }
      </app-side-peek>

      <p-dialog [visible]="alta()" (visibleChange)="alta.set($event)" [modal]="true" header="Fijar límite"
                [style]="{ width: '30rem' }" [draggable]="false" (onShow)="enfocarAlta()">
        <div class="lg-form">
          <label for="lg-suc" class="lg-label">Sucursal</label>
          <p-select inputId="lg-suc" [options]="opcionesSucursal()" optionLabel="label" optionValue="value"
                    [ngModel]="altaSucursal()" (ngModelChange)="cambiarSucursal($event)" placeholder="Elige la sucursal"
                    [filter]="true" appendTo="body" [style]="{ width: '100%' }" />
          <label for="lg-para" class="lg-label">Para</label>
          <p-select inputId="lg-para" [options]="opcionesPara()" optionLabel="label" optionValue="value"
                    [ngModel]="altaPara()" (ngModelChange)="altaPara.set($event)" [disabled]="!altaSucursal()"
                    appendTo="body" [style]="{ width: '100%' }" />
          <label for="lg-aviso" class="lg-label">Aviso de retiro, en efectivo</label>
          <input pInputText id="lg-aviso" inputmode="decimal" autocomplete="off" class="lg-input"
                 [ngModel]="altaAviso()" (ngModelChange)="altaAviso.set($event)" placeholder="10,000.00" />
          <label for="lg-max" class="lg-label">Máximo, en efectivo: frena la venta</label>
          <input pInputText id="lg-max" inputmode="decimal" autocomplete="off" class="lg-input"
                 [ngModel]="altaMaximo()" (ngModelChange)="altaMaximo.set($event)" placeholder="15,000.00" />
          <label for="lg-motivo" class="lg-label">Por qué</label>
          <input pInputText id="lg-motivo" autocomplete="off" class="lg-input"
                 [ngModel]="altaMotivo()" (ngModelChange)="altaMotivo.set($event)" />
          @if (actualDelAlta(); as g) {
            <p class="lg-nota">Reemplaza desde hoy el de {{ dinero(g.aviso) }} y {{ dinero(g.maximo) }}. Los turnos abiertos siguen con el suyo.</p>
          } @else if (altaSucursal()) {
            <p class="lg-nota">Rige desde hoy. Los turnos abiertos siguen con el suyo.</p>
          }
        </div>
        <ng-template #footer>
          <span class="lg-porque">{{ faltaEnElAlta() }}</span>
          <button pButton type="button" [text]="true" severity="secondary" (click)="alta.set(false)">Cancelar</button>
          <button pButton type="button" id="lg-fijar" [disabled]="!!faltaEnElAlta() || guardando()"
                  [loading]="guardando()" (click)="fijar()">Fijar límite</button>
        </ng-template>
      </p-dialog>

      <p-toast position="bottom-right" />
      <p-confirmdialog />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .lg-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .lg-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .lg-cuenta { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .lg-c-fuerte { color: var(--fg-1); font-weight: var(--fw-medium); font-variant-numeric: tabular-nums; }
    .lg-fila { cursor: pointer; }
    .lg-fila:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .lg-monto { color: var(--fg-1); font-weight: var(--fw-medium); font-variant-numeric: tabular-nums; }
    .lg-terc { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .lg-vacio { color: var(--text-muted); }
    .lg-sin { display: inline-flex; gap: var(--sp-1); align-items: center; color: var(--fg-2); }
    .lg-acc { width: 4rem; }
    .lg-nota { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .lg-ficha { display: grid; grid-template-columns: auto 1fr; gap: var(--sp-1) var(--sp-4); margin: 0 0 var(--sp-4); font-size: var(--fs-sm); }
    .lg-ficha dt { color: var(--text-muted); }
    .lg-ficha dd { margin: 0; color: var(--fg-1); }
    .lg-h3 { margin: var(--sp-5) 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .lg-hist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-3); font-size: var(--fs-sm); }
    .lg-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .lg-label { font-size: var(--fs-sm); color: var(--fg-2); }
    .lg-input { width: 100%; }
    .lg-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; margin: var(--sp-2) 0 0; }
    .lg-porque { font-size: var(--fs-sm); color: var(--text-muted); margin: 0; }
    .lg-baja { margin: var(--sp-5) 0 0; padding-top: var(--sp-4); border-top: 1px solid var(--border-color); }
    @media (pointer: coarse) { .lg-fila td { min-height: 44px; } }
  `],
})
export class TiendaLimitesGavetaComponent {
  private readonly svc = inject(LimitesGavetaService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly avisos = inject(MessageService);
  private readonly doc = inject(DOCUMENT);

  readonly res = rxResource({ stream: () => this.svc.listar() });
  readonly datos = computed<LimitesGavetaRespuesta | null>(() => this.res.value() ?? null);
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar los límites de la gaveta') : null;
  });

  readonly renglones = computed(() => renglonesDeLimites(this.datos(), (c) => warehouseName(c)));
  readonly cuenta = computed(() => cuentaDeCajas(this.datos()));

  readonly guardando = signal(false);
  readonly verDistancia = signal(false);

  // ── La ficha de un renglón ─────────────────────────────────────────────────────────────────
  /** El lugar abierto (sucursal + caja), no la fila: la fila queda vieja en cuanto se fija otro límite. */
  readonly abiertoLugar = signal<{ warehouse_code: string; device_id: string | null } | null>(null);
  readonly motivoQuitar = signal('');
  readonly abierto = computed<RenglonLimite | null>(() => {
    const lugar = this.abiertoLugar();
    const filas = this.renglones();                    // se lee SIEMPRE: si no, no recalcula
    if (!lugar) return null;
    const fila = filas.find((r) => r.warehouse_code === lugar.warehouse_code && r.device_id === lugar.device_id);
    if (fila) return fila;
    // Una caja a la que se le quitó su límite ya no tiene renglón: la ficha sigue abierta, sin regla.
    const s = this.datos()?.sucursales.find((x) => x.warehouse_code === lugar.warehouse_code);
    const caja = s?.cajas.find((c) => c.device_id === lugar.device_id);
    return s ? { warehouse_code: s.warehouse_code, device_id: lugar.device_id, para: caja?.label ?? 'Toda la sucursal', regla: null, cajasQueLaToman: 0, cajasSinLimite: 0 } : null;
  });
  readonly tituloAbierto = computed(() => {
    const a = this.abierto();
    return a ? warehouseName(a.warehouse_code) : '';
  });
  readonly subtituloAbierto = computed(() => this.abierto()?.para ?? '');
  readonly anteriores = computed(() => {
    const a = this.abierto();
    const todas = this.datos();                         // se lee SIEMPRE
    if (!a) return [];
    return historialDe(todas, a.warehouse_code, a.device_id).filter((r) => r.estado !== 'rige');
  });

  // ── La ventana de fijar ────────────────────────────────────────────────────────────────────
  readonly alta = signal(false);
  readonly altaSucursal = signal<string | null>(null);
  /** '' = toda la sucursal; si no, el id de la caja. */
  readonly altaPara = signal<string>('');
  readonly altaAviso = signal('');
  readonly altaMaximo = signal('');
  readonly altaMotivo = signal('');
  /** El identificador del envío: uno por ventana abierta, para que el doble envío no fije dos reglas. */
  private altaId = '';

  readonly opcionesSucursal = computed(() => (this.datos()?.sucursales ?? [])
    .map((s) => ({ value: s.warehouse_code, label: warehouseName(s.warehouse_code) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es')));
  readonly opcionesPara = computed(() => {
    const suc = this.altaSucursal();
    const s = this.datos()?.sucursales.find((x) => x.warehouse_code === suc);
    return [{ value: '', label: 'Toda la sucursal' }, ...(s?.cajas ?? []).map((c) => ({ value: c.device_id, label: c.label }))];
  });
  readonly actualDelAlta = computed<ReglaGaveta | null>(() => {
    const suc = this.altaSucursal();
    const para = this.altaPara();
    const s = this.datos()?.sucursales.find((x) => x.warehouse_code === suc);
    return s ? reglaQueRige(s, para || null) : null;
  });
  readonly faltaEnElAlta = computed(() => faltaEnElLimite({
    sucursal: this.altaSucursal(), aviso: this.altaAviso(), maximo: this.altaMaximo(), motivo: this.altaMotivo(),
  }, this.actualDelAlta()));

  dinero(n: number): string { return pesos(n); }
  dia(iso: string | null): string { return diaCorto(iso); }
  vigencia(r: ReglaGaveta): string { return vigenciaEnPalabras(r); }

  abrir(r: RenglonLimite): void {
    this.abiertoLugar.set({ warehouse_code: r.warehouse_code, device_id: r.device_id });
    this.motivoQuitar.set('');
  }
  cerrar(abierto: boolean): void { if (!abierto) this.abiertoLugar.set(null); }

  /** Lo que el sistema ya sabe no se pregunta: desde un renglón, la sucursal y el lugar vienen puestos. */
  abrirAlta(sucursal: string | null, deviceId: string | null): void {
    const unica = this.opcionesSucursal().length === 1 ? this.opcionesSucursal()[0].value : null;
    this.altaSucursal.set(sucursal ?? unica);
    this.altaPara.set(deviceId ?? '');
    this.altaAviso.set('');
    this.altaMaximo.set('');
    this.altaMotivo.set('');
    this.altaId = uuidV4();
    this.alta.set(true);
  }

  cambiarSucursal(code: string | null): void {
    this.altaSucursal.set(code);
    this.altaPara.set('');
  }

  /** El foco en el primer campo que falta (regla 7). */
  enfocarAlta(): void {
    const id = !this.altaSucursal() ? 'lg-suc' : !this.altaAviso() ? 'lg-aviso' : 'lg-max';
    this.doc.getElementById(id)?.focus();
  }

  /** ⭐ Sale si ya hay uno en vuelo: con OnPush el botón se apaga en la siguiente detección, y el segundo clic cabe antes. */
  fijar(): void {
    const suc = this.altaSucursal();
    const aviso = pesosTecleados(this.altaAviso());
    const maximo = pesosTecleados(this.altaMaximo());
    if (this.guardando() || this.faltaEnElAlta() || !suc || aviso === null || maximo === null) return;
    this.guardando.set(true);
    const para = this.altaPara() || null;
    this.svc.fijar({ id: this.altaId, warehouse_code: suc, device_id: para, aviso, maximo, motivo: this.altaMotivo().trim() })
      .subscribe({
        next: () => {
          const lugar = para ? (this.opcionesPara().find((o) => o.value === para)?.label ?? 'la caja') : 'toda la sucursal';
          this.listo(`Desde hoy, ${lugar} de ${warehouseName(suc)}: aviso ${pesos(aviso)} y máximo ${pesos(maximo)}.`);
          this.alta.set(false);
          this.abiertoLugar.set({ warehouse_code: suc, device_id: para });
        },
        error: (e: HttpErrorResponse) => {
          // Si el servidor contestó, no guardó nada con este envío (o lo guardó con otros datos): el siguiente intento
          // va con otro. Si no contestó (sin red), se conserva: reintentarlo no puede fijar dos reglas.
          if (e.status >= 400) this.altaId = uuidV4();
          this.fallo(e, 'fijar el límite');
        },
      });
  }

  confirmarQuitar(g: ReglaGaveta): void {
    if (!this.motivoQuitar().trim() || this.guardando()) return;
    const a = this.abierto();
    this.confirmacion.confirm({
      header: 'Quitar el límite',
      message: `${a?.para ?? ''} de ${a ? warehouseName(a.warehouse_code) : ''}: deja de regir hoy. Los turnos abiertos siguen con el suyo.`,
      acceptLabel: 'Quitar límite', rejectLabel: 'Cancelar',
      acceptButtonProps: { severity: 'danger' }, rejectButtonProps: { severity: 'secondary', text: true },
      accept: () => this.quitar(g),
    });
  }

  private quitar(g: ReglaGaveta): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.svc.quitar(g.id, this.motivoQuitar().trim()).subscribe({
      next: () => { this.listo('Límite quitado desde hoy.'); this.motivoQuitar.set(''); },
      error: (e: HttpErrorResponse) => this.fallo(e, 'quitar el límite'),
    });
  }

  private listo(detalle: string): void {
    this.guardando.set(false);
    this.avisos.add({ severity: 'success', summary: 'Listo', detail: detalle, life: 6000 });
    this.res.reload();
  }

  private fallo(e: HttpErrorResponse, que: string): void {
    this.guardando.set(false);
    this.avisos.add({ severity: 'error', summary: 'No se guardó', detail: motivoHttp(e, que), life: 9000 });
  }
}
