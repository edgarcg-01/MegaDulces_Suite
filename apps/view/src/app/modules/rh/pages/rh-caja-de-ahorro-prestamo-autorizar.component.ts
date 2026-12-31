import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import type { BandejaDePrestamosHttp, PrestamoHttp, ResultadoDeAutorizacionHttp } from '@megadulces/contracts';
import { tap } from 'rxjs';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../shared/components/metric-strip/metric-strip.component';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { pesos } from '../caja-de-ahorro-formato';
import { fechaLarga, porciento } from '../caja-de-ahorro-reglas-formato';
import {
  cifrasDeLaBandeja, condicionEnPalabras, esperaEnPalabras, fondoEnUnaFrase, porQueNoSeAutoriza, sumaDeImportes,
  venceEnPalabras,
} from '../caja-de-ahorro-autorizar-formato';

/** Una fila de la tabla: el préstamo y lo que la tabla ordena, ya calculado (ordenar el texto de un importe no sirve). */
interface FilaPorAutorizar { p: PrestamoHttp; nombre: string; importe: number; primerAbono: string; pedidoEl: string; razon: string | null }
interface FilaAutorizada { p: PrestamoHttp; nombre: string; importe: number; vence: string }

/**
 * `[CAH.1.4a]` **Préstamos por autorizar** de la caja de ahorro.
 *
 * Tipo de pantalla: **`bandeja`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta que cierra, en una
 * oración: **«¿qué préstamo me toca autorizar?»**.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Ve, en orden:** cuántos esperan y desde cuándo el más viejo, y cuánto hay para prestar; los
 *    préstamos por autorizar, el más viejo primero, con quién lo pide, cuánto, a qué plazo, cuánto
 *    pagará, el primer abono, el aval y quién lo pidió; Autorizar en la fila. Debajo, lo autorizado
 *    que todavía no se entrega y hasta cuándo vale.
 * 2. **No ve:** lo resuelto (entregado, cancelado, vencido): su historial vive en el estado de cuenta,
 *    que todavía no existe (`[CAH.1.4]` C3, se dice abajo); la firma del aval (se firmó al pedir); la
 *    tasa por semana (sólo la de todo el plazo, que es la que se cobra).
 * 3. **Alcance:** cada fila dice por qué no se puede autorizar, si no se puede (lo pidió quien mira,
 *    el primer abono ya pasó, no cabe en el fondo); autorizar abre un resumen antes de firmar; no
 *    autorizar pide motivo. Las dos tablas se ordenan por importe y fecha y suman su importe. Al
 *    resolver uno, el foco pasa al siguiente. Celular: la tabla se apila.
 * 4. **Ligas:** viene de «Pedir préstamo» (el folio en la fila); va a la entrega, que es de una
 *    tercera persona. El fondo sale del libro de la Suite y la pantalla lo dice.
 * 5. **Le toca:** sí, a Finanzas (D4) con `HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR`. Sin la llave, la
 *    pantalla lo dice y no lee nada.
 *
 * ⛔ Autorizar no entrega dinero. El servidor revisa todo otra vez (quién, el calendario y el fondo,
 * con un candado para que dos autorizaciones a la vez no pasen del fondo) y la base lo vuelve a frenar.
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-prestamo-autorizar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, RouterLink, ButtonModule, DialogModule, TableModule, TextareaModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent,
  ],
  template: `
    <section class="surf-page pa-page">
      <header class="surf-page-head">
        <div>
          <h1 id="pa-titulo" tabindex="-1">Préstamos por autorizar</h1>
          <p class="pa-sub">Caja de ahorro. Autorizar aparta el dinero del fondo unos días: todavía no lo entrega.</p>
        </div>
        @if (puede) {
          <app-freshness-pill measures="fetch" [since]="cargadoEl()" [staleAfterSec]="900" />
        }
      </header>

      @if (!puede) {
        <p class="pa-aviso" role="status">
          <i class="pi pi-lock" aria-hidden="true"></i>
          <span>No tienes la llave para autorizar préstamos. Los autoriza Finanzas.
            Para pedir uno, ve a <a routerLink="/rh/caja-de-ahorro/prestamos/pedir">Pedir préstamo</a>.</span>
        </p>
      } @else {
        @if (hecho(); as h) {
          <p id="pa-hecho" class="pa-hecho" role="status" tabindex="-1">
            <i class="pi pi-check-circle" aria-hidden="true"></i><span>{{ h }}</span>
          </p>
        }

        <app-metric-strip [items]="cifras()" ariaLabel="Préstamos por autorizar" />

        <app-load-state [loading]="res.isLoading() && !bandeja()" [error]="error()" [isEmpty]="false" (retry)="res.reload()">
          @if (bandeja(); as b) {
            <p class="pa-fondo">{{ fondoEnUnaFrase(b.fondo) }}</p>

            <section class="dt-scope pa-bloque" aria-labelledby="pa-h-por">
              <h2 id="pa-h-por" class="pa-h2">Por autorizar <span class="pa-n">{{ porAutorizar().length }}</span></h2>
              @if (!porAutorizar().length) {
                <p class="pa-vacio">Nada pendiente.</p>
              } @else {
                <p-table [value]="porAutorizar()" dataKey="p.folio" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '60rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Para quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="importe">Importe sin IVA <p-sort-icon field="importe" /></th>
                      <th scope="col">Plazo</th>
                      <th scope="col" class="comm-num">Pagará</th>
                      <th scope="col" pSortableColumn="primerAbono">Primer abono <p-sort-icon field="primerAbono" /></th>
                      <th scope="col">Aval</th>
                      <th scope="col" pSortableColumn="pedidoEl">Pidió <p-sort-icon field="pedidoEl" /></th>
                      <th scope="col" class="pa-acc"><span class="sr-only">Acciones</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="pa-nombre">{{ f.p.nombre }}</span>
                        <span class="pa-de">{{ f.p.employeeCode }} · {{ condicionEnPalabras(f.p) }} · {{ f.p.folio }}</span>
                      </td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(f.p.importeMinor) }}</td>
                      <td role="cell" data-label="Plazo">{{ f.p.semanas }} semanas · {{ porciento(f.p.tasaDelPlazoPct) }}</td>
                      <td role="cell" data-label="Pagará" class="comm-num">{{ pesos(f.p.totalMinor) }}</td>
                      <td role="cell" data-label="Primer abono">{{ fechaLarga(f.p.primerAbono) }}</td>
                      <td role="cell" data-label="Aval">{{ f.p.avalNombre }} <span class="pa-de">{{ f.p.avalCode }}</span></td>
                      <td role="cell" data-label="Pidió">{{ f.p.pedidoPor ?? 'Usuario que ya no existe' }} <span class="pa-de">{{ espera(f.p) }}</span></td>
                      <td role="cell" class="pa-acc dt-actions">
                        <div class="pa-botones">
                          <button pButton type="button" size="small" [id]="'pa-aut-' + f.p.folio"
                                  [disabled]="!!f.razon || guardando()" (click)="abrirAutorizar(f.p)"
                                  [attr.aria-describedby]="f.razon ? 'pa-razon-' + f.p.folio : null">Autorizar</button>
                          <button pButton type="button" size="small" [text]="true" severity="danger"
                                  [disabled]="guardando()" (click)="abrirRechazar(f.p)">No autorizar</button>
                        </div>
                        @if (f.razon) { <span class="pa-razon" [id]="'pa-razon-' + f.p.folio">{{ f.razon }}</span> }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pa-total dt-total">
                      <td role="cell"><span class="pa-nombre">Total</span></td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(totalPor().minor) }}</td>
                      <td role="cell" colspan="6"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
            </section>

            <section class="dt-scope pa-bloque" aria-labelledby="pa-h-aut">
              <h2 id="pa-h-aut" class="pa-h2">Autorizados sin entregar <span class="pa-n">{{ autorizados().length }}</span></h2>
              @if (!autorizados().length) {
                <p class="pa-vacio">Ninguno. Lo autorizado aparece aquí hasta que se entrega o vence.</p>
              } @else {
                <p-table [value]="autorizados()" dataKey="p.folio" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '44rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Para quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="importe">Importe sin IVA <p-sort-icon field="importe" /></th>
                      <th scope="col">Autorizó</th>
                      <th scope="col" pSortableColumn="vence">Hasta cuándo vale <p-sort-icon field="vence" /></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="pa-nombre">{{ f.p.nombre }}</span>
                        <span class="pa-de">{{ f.p.employeeCode }} · {{ f.p.folio }}</span>
                      </td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(f.p.importeMinor) }}</td>
                      <td role="cell" data-label="Autorizó">{{ f.p.autorizadoPor ?? 'Usuario que ya no existe' }}</td>
                      <td role="cell" data-label="Hasta cuándo vale">{{ venceEnPalabras(f.p.autorizacionVence) }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pa-total dt-total">
                      <td role="cell"><span class="pa-nombre">Total</span></td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(totalAut().minor) }}</td>
                      <td role="cell" colspan="2"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
              <p class="pa-nota">La entrega (transferencia a la cuenta de nómina, o efectivo con motivo) la hace una tercera persona.
                Si no se entrega a tiempo, la autorización vence y el dinero vuelve a estar disponible.
                Los importes no llevan impuestos.</p>
            </section>
          }
        </app-load-state>
      }

      <p-dialog [visible]="dlg() === 'autorizar'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Autorizar ' + (elegido()?.folio ?? '')" [style]="{ width: '30rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()">
        @if (elegido(); as p) {
          <div class="pa-dlg">
            <dl class="pa-cuenta">
              <div class="pa-renglon"><dt>Para</dt><dd>{{ p.nombre }} · {{ p.employeeCode }}</dd></div>
              <div class="pa-renglon"><dt>Se le entrega</dt><dd>{{ pesos(p.importeMinor) }}</dd></div>
              <div class="pa-renglon"><dt>Pagará</dt><dd>{{ pesos(p.totalMinor) }} en {{ p.semanas }} semanas</dd></div>
              <div class="pa-renglon"><dt>Primer abono</dt><dd>{{ fechaLarga(p.primerAbono) }}</dd></div>
              <div class="pa-renglon"><dt>Aval</dt><dd>{{ p.avalNombre }} · {{ p.avalCode }}</dd></div>
              <div class="pa-renglon pa-fuerte"><dt>Queda en el fondo</dt><dd>{{ quedaria() }}</dd></div>
            </dl>
            <p class="pa-nota">Aparta {{ pesos(p.importeMinor) }} del fondo hasta {{ bandeja()?.vigenciaDias ?? 7 }} días o el primer abono,
              lo que llegue antes. Todavía no sale dinero.</p>
            @if (errorDlg(); as e) { <p class="pa-error" role="alert">{{ e }}</p> }
          </div>
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" [disabled]="guardando()" [loading]="guardando()" (click)="autorizar()">Autorizar</button>
        </ng-template>
      </p-dialog>

      <p-dialog [visible]="dlg() === 'rechazar'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'No autorizar ' + (elegido()?.folio ?? '')" [style]="{ width: '28rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()" (onShow)="enfocar('pa-motivo')">
        <div class="pa-dlg">
          <label for="pa-motivo">Por qué no se autoriza</label>
          <textarea pTextarea id="pa-motivo" rows="3" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
          <p class="pa-nota">No se borra: queda cancelado con tu nombre y el motivo, y no sale dinero.</p>
          @if (errorDlg(); as e) { <p class="pa-error" role="alert">{{ e }}</p> }
        </div>
        <ng-template #footer>
          <span class="pa-porque">{{ motivo().trim().length >= 5 ? '' : 'Escribe por qué.' }}</span>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" severity="danger" [disabled]="motivo().trim().length < 5 || guardando()"
                  [loading]="guardando()" (click)="rechazar()">No autorizar</button>
        </ng-template>
      </p-dialog>
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .pa-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .pa-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pa-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3); max-width: 44rem;
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); color: var(--fg-1); }
    .pa-hecho { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3);
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm);
                background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .pa-fondo { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); max-width: 60rem; font-variant-numeric: tabular-nums; }
    .pa-bloque { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
    .pa-h2 { margin: var(--sp-2) 0 0; font-size: var(--fs-h3); font-weight: var(--fw-medium); color: var(--fg-1); }
    .pa-n { margin-left: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pa-vacio { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pa-nombre { display: block; font-weight: var(--fw-medium); color: var(--fg-1); }
    .pa-de { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pa-acc { width: 13rem; }
    .pa-botones { display: flex; gap: var(--sp-1); flex-wrap: wrap; }
    .pa-razon { display: block; margin-top: var(--sp-1); font-size: var(--fs-xs); color: var(--bad-fg); }
    .pa-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); max-width: 60rem; }
    .pa-dlg { display: flex; flex-direction: column; gap: var(--sp-2); }
    .pa-dlg label { font-size: var(--fs-sm); color: var(--fg-2); }
    .pa-dlg textarea { width: 100%; }
    .pa-cuenta { margin: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .pa-renglon { display: flex; justify-content: space-between; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--fg-2); }
    .pa-renglon dt { margin: 0; }
    .pa-renglon dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; color: var(--fg-1); }
    .pa-fuerte { margin-top: var(--sp-1); padding-top: var(--sp-2); border-top: 1px solid var(--border-color);
                 font-weight: var(--fw-medium); }
    .pa-error { margin: 0; font-size: var(--fs-xs); color: var(--bad-fg); }
    .pa-porque { font-size: var(--fs-sm); color: var(--text-muted); }
  `],
})
export class RhCajaDeAhorroPrestamoAutorizarComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly perms = inject(PermissionsService);
  private readonly doc = inject(DOCUMENT);

  readonly puede = this.perms.has(Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR);
  /** Cuándo se leyó lo que se ve (hora del navegador): la bandeja cambia cuando otra persona pide. */
  readonly cargadoEl = signal<string | null>(null);

  readonly res = rxResource({
    // Sin la llave no se lee: el servidor contestaría 403 y la pantalla ya dice por qué.
    params: () => (this.puede ? true : undefined),
    stream: () => this.svc.bandejaDePrestamos().pipe(tap(() => this.cargadoEl.set(new Date().toISOString()))),
  });
  /** Lo que devolvió la última autorización: así no hace falta volver a leer. */
  private readonly despues = signal<BandejaDePrestamosHttp | null>(null);
  readonly bandeja = computed<BandejaDePrestamosHttp | null>(() => {
    const d = this.despues();
    const leida = this.res.hasValue() ? this.res.value() ?? null : null;   // se lee SIEMPRE: si no, no recalcula
    return d ?? leida;
  });
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer los préstamos por autorizar') : null;
  });

  readonly cifras = computed(() => cifrasDeLaBandeja(this.bandeja()));
  readonly porAutorizar = computed<FilaPorAutorizar[]>(() => {
    const b = this.bandeja();
    if (!b) return [];
    return b.porAutorizar.map((p) => ({
      p, nombre: p.nombre, importe: Number(p.importeMinor), primerAbono: p.primerAbono, pedidoEl: p.pedidoEl,
      razon: porQueNoSeAutoriza(p, b.fondo, b.hoy),
    }));
  });
  readonly autorizados = computed<FilaAutorizada[]>(() =>
    (this.bandeja()?.autorizados ?? []).map((p) => ({ p, nombre: p.nombre, importe: Number(p.importeMinor), vence: p.autorizacionVence ?? '' })));
  readonly totalPor = computed(() => sumaDeImportes(this.porAutorizar().map((f) => f.p)));
  readonly totalAut = computed(() => sumaDeImportes(this.autorizados().map((f) => f.p)));

  // ── Los diálogos ──
  readonly dlg = signal<'autorizar' | 'rechazar' | null>(null);
  readonly elegido = signal<PrestamoHttp | null>(null);
  readonly motivo = signal('');
  readonly errorDlg = signal('');
  readonly guardando = signal(false);
  readonly hecho = signal('');

  /** Lo que quedaría en el fondo si se autoriza el elegido. */
  readonly quedaria = computed(() => {
    const p = this.elegido();
    const b = this.bandeja();
    if (!p || !b) return '—';
    try { return pesos((BigInt(b.fondo.disponibleMinor) - BigInt(p.importeMinor)).toString()); } catch { return '—'; }
  });

  abrirAutorizar(p: PrestamoHttp): void {
    this.elegido.set(p);
    this.errorDlg.set('');
    this.dlg.set('autorizar');
  }

  abrirRechazar(p: PrestamoHttp): void {
    this.elegido.set(p);
    this.motivo.set('');
    this.errorDlg.set('');
    this.dlg.set('rechazar');
  }

  cerrarDialogo(): void {
    if (this.guardando()) return;
    this.dlg.set(null);
  }

  autorizar(): void {
    const p = this.elegido();
    if (!p || this.guardando()) return;
    this.guardando.set(true);   // síncrono: el doble clic no manda dos
    this.svc.autorizarPrestamo(p.folio).subscribe({
      next: (r) => this.resuelto(r),
      error: (e: HttpErrorResponse) => this.fallo(e, 'autorizar el préstamo'),
    });
  }

  rechazar(): void {
    const p = this.elegido();
    const porque = this.motivo().trim();
    if (!p || porque.length < 5 || this.guardando()) return;
    this.guardando.set(true);
    this.svc.rechazarPrestamo(p.folio, porque).subscribe({
      next: (r) => this.resuelto(r),
      error: (e: HttpErrorResponse) => this.fallo(e, 'no autorizar el préstamo'),
    });
  }

  private resuelto(r: ResultadoDeAutorizacionHttp): void {
    this.guardando.set(false);
    this.despues.set(r.bandeja);
    this.cargadoEl.set(new Date().toISOString());
    this.hecho.set(r.hecho);
    this.dlg.set(null);
    this.elegido.set(null);   // un Enter tardío ya no tiene a quién: no se manda dos veces
    // Al resolver uno, el foco pasa al siguiente que se pueda autorizar; si no queda ninguno, al aviso.
    const siguiente = this.porAutorizar().find((f) => !f.razon);
    setTimeout(() => this.enfocar(siguiente ? 'pa-aut-' + siguiente.p.folio : 'pa-hecho'));
  }

  private fallo(e: HttpErrorResponse, que: string): void {
    this.guardando.set(false);
    this.errorDlg.set(motivoHttp(e, que));
    // Lo más probable es que algo cambió (otra persona autorizó, el fondo bajó): se vuelve a leer.
    this.despues.set(null);
    this.res.reload();
  }

  enfocar(id: string): void { this.doc.getElementById(id)?.focus(); }

  espera(p: PrestamoHttp): string { return esperaEnPalabras(p.pedidoEl, this.bandeja()?.hoy ?? ''); }

  // Para la plantilla.
  readonly pesos = pesos;
  readonly porciento = porciento;
  readonly fechaLarga = fechaLarga;
  readonly fondoEnUnaFrase = fondoEnUnaFrase;
  readonly venceEnPalabras = venceEnPalabras;
  readonly condicionEnPalabras = condicionEnPalabras;
}
