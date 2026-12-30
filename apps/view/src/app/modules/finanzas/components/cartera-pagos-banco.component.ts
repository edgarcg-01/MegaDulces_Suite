import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService } from 'primeng/api';
import type { CobroAllocationDto, CobroClienteDto, CobrosDeClienteDto } from '@megadulces/contracts';

import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { CobrosClientesApi } from '../cobros-clientes.service';
import {
  SIN_TIMBRE_QUE_HACER, confirmacionEnPalabras, diaCorto, errorDeRegistro, formaDePago, renglonesConResultado, resultadoEnPalabras, sinTimbreEnPalabras, quienEnKepler,
} from '../pages/bancos/bancos-cobros-clientes';
import { enKeplerDelCliente, pagosDelBanco, resumenEnPalabras } from './cartera-pagos-banco';
import { MarcaKeplerComponent } from '../../../shared/components/marca-kepler/marca-kepler.component';
import { CarteraRepartoDialogComponent } from './cartera-reparto-dialog.component';

/**
 * `[CAU.1.7]` Los depósitos del banco de UN cliente (30 días), dentro del detalle del cliente en Crédito, con el botón de
 * registrar el cobro en Kepler. Es la misma bandeja de Bancos › Cobros de clientes, recortada al cliente por el servidor;
 * la lógica de palabras es la misma (`bancos-cobros-clientes.ts`), para que las dos pantallas digan lo mismo.
 * Sin la llave de Bancos (403) no se muestra nada: no es un error de la persona.
 */
@Component({
  selector: 'app-cartera-pagos-banco',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, ButtonModule, ConfirmDialogModule, CarteraRepartoDialogComponent, MarcaKeplerComponent],
  // La confirmación y su diálogo (`key="registrar-cobro-cartera"`) viven en esta pieza: la instancia es suya, y así no
  // depende de que un ancestro la provea (en el TestBed de Cartera no la provee nadie: 30 pruebas rojas, 2026-12-17).
  providers: [ConfirmationService],
  template: `
    @if (!oculto()) {
      @if (error()) {
        <p class="pb-nota pb-nota--mal" role="status">
          <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudieron leer los pagos del banco.
          <button pButton type="button" class="p-button-text p-button-sm" (click)="cargar()"><span class="p-button-label">Reintentar</span></button>
        </p>
      } @else if (!data()) {
        <p class="pb-nota" role="status">Buscando los pagos del banco de este cliente…</p>
      } @else if (resumen()) {
        <section class="pb" aria-labelledby="pb-titulo" data-testid="pagos-banco">
          <h3 id="pb-titulo" class="pb-titulo">Pagos del banco <span class="pb-sub">· últimos 30 días · {{ resumen() }}</span></h3>
          <ul class="pb-lista">
            @for (s of data()!.sin_timbre; track s.renglon_banco) {
              <li class="pb-fila" data-tono="bad">
                <span class="pb-dia">{{ dia(s.fecha_banco) }}</span>
                <span class="pb-imp">{{ s.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                <span class="pb-fac">Factura {{ s.factura }}</span>
                <app-marca-kepler quien="suite" [folio]="s.folio" />
                <span class="pb-txt"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ sinTimbre(s) }}. {{ queHacerSinTimbre }}</span>
              </li>
            }
            @for (p of vista().pagos; track p.x.renglon_banco) {
              <li class="pb-fila" [attr.data-tono]="p.tono">
                <span class="pb-dia">{{ dia(p.x.fecha_banco) }}</span>
                <span class="pb-imp">{{ p.x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                <span class="pb-fac">@if (p.x.factura; as f) { Factura {{ f.folio }} · {{ forma(p.x.forma_pago) }} }</span>
                @if (quien(p.x); as q) { <app-marca-kepler [quien]="q.quien" [folio]="q.folio" /> }
                <span class="pb-txt">@if (p.tono === 'bad') { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> } {{ p.texto }}</span>
                @if (p.x.registrable && puede()) {
                  <button pButton type="button" class="p-button-sm pb-btn" [disabled]="!!registrandoEn()" [loading]="registrandoEn() === p.x.renglon_banco"
                          (click)="pedirRegistro(p.x)">
                    <span class="p-button-label">Registrar en Kepler</span>
                  </button>
                }
                @if (p.toca === 'repartir' && puede()) {
                  <button pButton type="button" class="p-button-sm p-button-outlined pb-btn" [disabled]="!!registrandoEn()" [loading]="registrandoEn() === p.x.renglon_banco"
                          (click)="aRepartir.set(p.x)">
                    <span class="p-button-label">Repartir</span>
                  </button>
                }
              </li>
            }
            <!-- [CAU.8.6] Lo que ya está en Kepler también se ve, con quién lo escribió: es lo que no se captura otra vez. -->
            @for (x of enKepler(); track x.renglon_banco) {
              <li class="pb-fila pb-fila--hecho" data-testid="pago-en-kepler">
                <span class="pb-dia">{{ dia(x.fecha_banco) }}</span>
                <span class="pb-imp">{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                <span class="pb-fac">@if (x.factura; as f) { Factura {{ f.folio }} }</span>
                @if (quien(x); as q) { <app-marca-kepler [quien]="q.quien" [folio]="q.folio" /> }
              </li>
            }
          </ul>
          <!-- El resultado va fuera de la lista: un cobro registrado sale de ella, y su respuesta no puede irse con él. -->
          <p #msg class="pb-msg" role="status" tabindex="-1" [class.pb-msg--mal]="mensaje()?.mal">{{ mensaje()?.texto ?? '' }}</p>
          <p class="pb-pie">Importes con impuestos, tal como entraron al banco.</p>
        </section>
      } @else {
        <p class="pb-nota">Sin pagos del banco de este cliente en los últimos 30 días.</p>
      }
      <app-cartera-reparto-dialog [deposito]="aRepartir()" [facturas]="data()?.open_invoices ?? []" [sucursal]="sucursal()" [cliente]="data()?.cliente ?? cliente()"
                                  (repartir)="registrarReparto($event.x, $event.allocation)" (cerrar)="aRepartir.set(null)" />
      <p-confirmdialog key="registrar-cobro-cartera" defaultFocus="reject" [style]="{ width: 'min(32rem, 92vw)' }" />
    }
  `,
  styles: [`
    :host { display: block; margin: var(--sp-3) 0; }
    .pb { border: 1px solid var(--border-color); border-radius: var(--r-md); padding: var(--sp-2) var(--sp-3); }
    .pb-titulo { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .pb-sub { font-weight: 400; color: var(--text-muted); }
    .pb-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    /* El color no es el único portador: lo que hay que revisar lleva su icono y su texto. */
    .pb-fila { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); font-size: var(--fs-sm);
               border-left: 2px solid var(--border-color); padding-left: var(--sp-2); }
    .pb-fila[data-tono="bad"] { border-left-color: var(--bad-fg); }
    .pb-fila[data-tono="bad"] .pi { color: var(--bad-fg); }
    .pb-fila--hecho .pb-imp { font-weight: 400; color: var(--text-muted); }
    .pb-dia { color: var(--text-muted); min-width: 3.5rem; }
    .pb-imp { font-weight: 600; color: var(--text-main); font-variant-numeric: tabular-nums; min-width: 7rem; }
    .pb-fac { color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pb-txt { flex: 1 1 14rem; color: var(--text-main); }
    .pb-btn { margin-left: auto; }
    .pb-msg { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--text-main); }
    .pb-msg:empty { margin: 0; }
    .pb-msg--mal { color: var(--bad-fg); }
    .pb-pie, .pb-nota { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .pb-nota { display: flex; align-items: center; gap: var(--sp-1); }
    .pb-nota--mal { color: var(--bad-fg); }
    @media (pointer: coarse) { .pb-btn { min-height: var(--tap-min); } }
  `],
})
export class CarteraPagosBancoComponent {
  private readonly api = inject(CobrosClientesApi);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);

  readonly sucursal = input.required<string>();
  readonly cliente = input.required<string>();
  /** Un cobro quedó en Kepler (o ya estaba): la lista de pendientes de la pantalla se vuelve a leer. */
  readonly registrado = output<void>();

  readonly data = signal<CobrosDeClienteDto | null>(null);
  readonly error = signal(false);
  /** Sin la llave de Bancos: la pieza no se muestra. */
  readonly oculto = signal(false);
  readonly registrandoEn = signal<string | null>(null);
  readonly mensaje = signal<{ texto: string; mal: boolean } | null>(null);
  /** `[CAU.4.5]` El depósito cuyo diálogo de reparto está abierto. */
  readonly aRepartir = signal<CobroClienteDto | null>(null);
  private readonly msg = viewChild<ElementRef<HTMLElement>>('msg');
  private lectura?: Subscription;

  readonly puede = computed(() => this.auth.user()?.permissions?.[Permission.FINANCE_BANK_COBRO_CLIENTE_REGISTRAR] === true);
  readonly vista = computed(() => pagosDelBanco(this.data()?.renglones ?? [], this.puede()));
  /** `[CAU.8.6]` Los que ya están en Kepler, con su marca. */
  readonly enKepler = computed(() => enKeplerDelCliente(this.data()?.renglones ?? []));
  readonly quien = quienEnKepler;
  readonly resumen = computed(() => { const d = this.data(); return d ? resumenEnPalabras(d, this.vista()) : ''; });

  readonly queHacerSinTimbre = SIN_TIMBRE_QUE_HACER;
  readonly dia = diaCorto;
  readonly forma = formaDePago;
  readonly sinTimbre = sinTimbreEnPalabras;

  constructor() {
    effect(() => {
      const suc = this.sucursal();
      const cli = this.cliente();
      untracked(() => { this.data.set(null); this.mensaje.set(null); this.cargar(suc, cli); });
    });
  }

  cargar(suc = this.sucursal(), cli = this.cliente()): void {
    this.lectura?.unsubscribe();
    this.error.set(false);
    if (!/^\d{2}$/.test(suc) || !cli?.trim()) return;
    this.lectura = this.api.delCliente(suc, cli).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => this.data.set(d),
      error: (e: { status?: number }) => { if (e?.status === 403) this.oculto.set(true); else this.error.set(true); },
    });
  }

  /** Una confirmación de una línea: Kepler timbra, y eso no se deshace desde aquí. */
  pedirRegistro(x: CobroClienteDto): void {
    if (!x.registrable || this.registrandoEn()) return;
    this.confirm.confirm({
      key: 'registrar-cobro-cartera', header: 'Registrar el cobro en Kepler', message: confirmacionEnPalabras(x),
      acceptLabel: 'Registrar cobro', rejectLabel: 'Cancelar', rejectButtonStyleClass: 'p-button-text',
      accept: () => this.registrar(x),
    });
  }

  /** Uno a la vez: el botón se apaga en el mismo clic y la respuesta cae en SU renglón, sin volver a leer. */
  registrar(x: CobroClienteDto, allocation: CobroAllocationDto | null = null): void {
    if (this.registrandoEn()) return;
    const renglon = x.renglon_banco;
    this.registrandoEn.set(renglon);
    this.mensaje.set(null);
    this.api.registrar(renglon, false, allocation).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.registrandoEn.set(null);
        const d = this.data();
        if (d) this.data.set({ ...d, renglones: renglonesConResultado(d.renglones, renglon, r) });
        // `[CAU.4.5]` Un reparto que el servidor niega trae su porqué en palabras de la persona (`repartirCobro`).
        this.decir(x, allocation && r.estado === 'no_listo' && r.motivo ? { texto: r.motivo, mal: true } : resultadoEnPalabras(r));
        if (r.estado === 'escrito' || r.estado === 'cedido' || r.estado === 'ya_estaba') this.registrado.emit();
      },
      error: (e: { status?: number }) => {
        this.registrandoEn.set(null);
        this.decir(x, { texto: errorDeRegistro(e?.status), mal: true });
        if (e?.status !== 403) this.cargar();
      },
    });
  }

  /** `[CAU.4.5]` El reparto que escogió la persona en el diálogo, que ya fue la confirmación: se cierra y se registra. */
  registrarReparto(x: CobroClienteDto, allocation: CobroAllocationDto): void {
    this.aRepartir.set(null);
    this.registrar(x, allocation);
  }

  /** El resultado dice de qué depósito habla (día e importe), y el foco va a él: el botón ya no está. */
  private decir(x: CobroClienteDto, m: { texto: string; mal: boolean }): void {
    const importe = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(x.importe);
    this.mensaje.set({ texto: `${diaCorto(x.fecha_banco)} · ${importe}: ${m.texto}`, mal: m.mal });
    setTimeout(() => this.msg()?.nativeElement.focus());
  }
}
