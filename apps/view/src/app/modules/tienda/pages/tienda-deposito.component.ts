import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { warehouseName } from '@megadulces/contracts';
import type { DiaParaDepositarDto } from '@megadulces/contracts';

import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { EfectivoTiendaApi } from '../../finanzas/efectivo-tienda.service';
import { AuthService } from '../../../core/services/auth.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';

/**
 * `[CB.132.3]` — **Depósito de efectivo** (`/tienda/deposito`). Tipo `piso`: la abre quien lleva el dinero al banco,
 * casi siempre con el teléfono en la mano, y contesta UNA pregunta: *con qué número deposito el efectivo de esta tienda*.
 *
 * Ficha de pantalla (las cinco preguntas, `diseno` §0b):
 *   1. Ve, en orden: el número del último día con efectivo contado, grande; debajo, los otros días de la ventana
 *   2. No ve: si el depósito ya llegó, el cobro de Kepler ni la conciliación — eso es de Tesorería, en Bancos
 *   3. Alcance: su tienda resuelta sin clic; el número se copia de un toque; a 390 px; lo no contado se declara
 *   4. Ligas: el día de venta sale del arqueo de su caja; el número viaja al depósito y de ahí al cobro de Kepler
 *   5. Le toca: sí, a quien deposita. La lectura del depósito ya vive en Bancos
 *
 * Jerarquía (`Q.5`): **primario** el número de siete dígitos · **secundario** el día de venta y su efectivo ·
 * **terciario** los demás días.
 *
 * ⛔ **El número dice el día de la VENTA, no el de hoy.** Depositar el jueves lo del miércoles y teclear el número del
 * jueves aplica el dinero al corte equivocado, y el dígito de control no lo atrapa porque ese número también es válido.
 * Por eso la pantalla no ofrece «la referencia de hoy»: ofrece un día, con su efectivo al lado para reconocerlo.
 */
@Component({
  selector: 'app-tienda-deposito',
  standalone: true,
  imports: [DecimalPipe, ButtonModule, SelectModule, FormsModule, ToastModule, LoadStateComponent, SucursalPipe],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast position="top-center" />
    <div class="surf-page dep">
      <header class="surf-page-head dep-head">
        <div>
          <h1 class="dep-title">Depósito de efectivo</h1>
          <p class="dep-sub">El número que va en la ficha del banco</p>
        </div>
        @if (variasSucursales()) {
          <p-select
            [options]="opcionesSucursal()" optionLabel="label" optionValue="value"
            [ngModel]="sucursal()" (ngModelChange)="elegirSucursal($event)"
            [filter]="opcionesSucursal().length > 8" placeholder="Elige la tienda"
            ariaLabel="Tienda" styleClass="dep-select" />
        }
      </header>

      <app-load-state
        [loading]="cargando()" [error]="error()" [isEmpty]="!dias().length"
        emptyIcon="pi-wallet"
        emptyTitle="Sin ventas que depositar"
        [emptyHint]="pistaVacia()"
        (retry)="cargar()">

        @if (propuesto(); as d) {
          <section class="dep-card" [attr.aria-label]="'Referencia para la ' + cuando(d.dia_venta).toLowerCase()">
            <p class="dep-donde">{{ d.sucursal | sucursal }}</p>
            <p class="dep-cuando">{{ cuando(d.dia_venta) }}</p>

            <p class="dep-ref" [attr.aria-label]="leerDigitos(d.referencia)">{{ d.referencia }}</p>

            <button pButton type="button" class="dep-copiar" (click)="copiar(d)" [disabled]="copiando()">
              <span class="p-button-icon p-button-icon-left pi" [class.pi-copy]="!copiado()" [class.pi-check]="copiado()" aria-hidden="true"></span>
              <span class="p-button-label">{{ copiado() ? 'Copiado' : 'Copiar número' }}</span>
            </button>

            <p class="dep-monto">
              @if (d.efectivo_con_impuestos !== null) {
                El arqueo de ese día cuenta
                <strong class="dep-monto-cifra">\${{ d.efectivo_con_impuestos | number: '1.2-2' }}</strong>
                en efectivo, con impuestos.
              } @else {
                El arqueo de ese día todavía no cierra: no hay efectivo contado.
              }
            </p>
            @if (d.cortes_sin_cerrar > 0 && d.efectivo_con_impuestos !== null) {
              <p class="dep-aviso">
                <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
                Falta cerrar {{ d.cortes_sin_cerrar }} de {{ d.cortes }} cortes: el efectivo de ese día puede subir.
              </p>
            }
          </section>
        }

        @if (otros().length) {
          <section class="dep-otros">
            <h2 class="dep-otros-title">Otro día de venta</h2>
            <ul class="dep-lista">
              @for (d of otros(); track d.dia_venta) {
                <li class="dep-item">
                  <button type="button" class="dep-item-btn" (click)="elegirDia(d.dia_venta)" [attr.aria-pressed]="d.dia_venta === diaElegido()">
                    <span class="dep-item-dia">{{ fechaCorta(d.dia_venta) }}</span>
                    <span class="dep-item-ref">{{ d.referencia }}</span>
                    <span class="dep-item-monto" [class.dep-sin]="d.efectivo_con_impuestos === null">
                      @if (d.efectivo_con_impuestos !== null) {
                        \${{ d.efectivo_con_impuestos | number: '1.2-2' }}
                      } @else { Sin cerrar }
                    </span>
                  </button>
                </li>
              }
            </ul>
          </section>
        }
      </app-load-state>
    </div>
  `,
  styles: [`
    /* El ancho util lo decide el sidebar, no la ventana: lo que se mide es el CONTENEDOR. */
    :host { display: block; container-type: inline-size; container-name: deposito; }

    .dep { padding-bottom: calc(var(--sp-6) + env(safe-area-inset-bottom)); }
    .dep-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-4); flex-wrap: wrap; }
    .dep-title { font-size: var(--fs-h2); font-weight: 700; color: var(--text-main); margin: 0; }
    .dep-sub { font-size: var(--fs-sm); color: var(--text-muted); margin: var(--sp-1) 0 0; }

    .dep-card {
      display: flex; flex-direction: column; align-items: center; text-align: center;
      gap: var(--sp-3); padding: var(--sp-6) var(--sp-4);
      border: 1px solid var(--border-color); border-radius: var(--r-xl);
    }
    /* Donde estas y de que dia: lo que ubica la captura va grande y arriba (hoja, regla 11). */
    .dep-donde { margin: 0; font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); }
    .dep-cuando { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }

    /* El dato primario: domina por tamano, peso y posicion, no por color (Q.5). */
    .dep-ref {
      margin: var(--sp-2) 0; font-size: var(--fs-display); font-weight: 700; line-height: 1.1;
      color: var(--text-main); font-variant-numeric: tabular-nums; letter-spacing: 0.14em;
      /* La separacion es visual: el valor se copia entero, sin espacios (Miller). */
      overflow-wrap: anywhere;
    }

    .dep-copiar { min-height: 44px; min-width: 14rem; }

    .dep-monto { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); max-width: 32ch; }
    .dep-monto-cifra { color: var(--text-main); font-variant-numeric: tabular-nums; }
    .dep-aviso { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); display: flex; align-items: center; gap: var(--sp-2); }

    .dep-otros { margin-top: var(--sp-6); }
    .dep-otros-title { font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); margin: 0 0 var(--sp-2); }
    .dep-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .dep-item-btn {
      width: 100%; min-height: 44px; display: grid; grid-template-columns: 1fr auto auto;
      align-items: center; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3);
      background: transparent; border: 1px solid var(--border-color); border-radius: var(--r-md);
      color: var(--text-main); font: inherit; text-align: left; cursor: pointer;
    }
    .dep-item-btn:hover { background: var(--overlay-hover); }
    .dep-item-btn[aria-pressed='true'] { background: var(--overlay-selected); }
    .dep-item-btn:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .dep-item-dia { font-size: var(--fs-sm); }
    .dep-item-ref { font-variant-numeric: tabular-nums; letter-spacing: 0.08em; font-weight: 600; }
    .dep-item-monto { font-variant-numeric: tabular-nums; font-size: var(--fs-sm); color: var(--text-muted); }
    .dep-sin { color: var(--text-faint); }

    @container deposito (max-width: 30rem) {
      .dep-ref { font-size: var(--fs-h1); }
      .dep-item-btn { grid-template-columns: 1fr auto; row-gap: var(--sp-1); }
      .dep-item-monto { grid-column: 1 / -1; }
    }
  `],
})
export class TiendaDepositoComponent {
  private readonly api = inject(EfectivoTiendaApi);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly dias = signal<DiaParaDepositarDto[]>([]);
  readonly sucursales = signal<string[]>([]);
  readonly ventanaDias = signal(7);
  readonly copiando = signal(false);
  readonly copiado = signal(false);

  /** La tienda que se está viendo. Arranca en la del usuario: quien deposita no debe elegirla cada vez. */
  readonly sucursal = signal<string>(String(this.auth.user()?.warehouse_code ?? '').trim());
  /** El día que la persona eligió; vacío = el que propone la pantalla. */
  readonly diaElegido = signal<string>('');

  readonly variasSucursales = computed(() => this.sucursales().length > 1);

  readonly opcionesSucursal = computed(() =>
    this.sucursales().map((s) => ({ value: s, label: warehouseName(s) })));

  /** Los días de esta tienda, del más nuevo al más viejo (el servidor ya los ordena así). */
  private readonly delaTienda = computed(() => {
    const s = this.sucursal();
    const todos = this.dias();
    return s ? todos.filter((d) => d.sucursal === s) : todos;
  });

  /**
   * El día que se ofrece primero: el elegido, o el más nuevo **con efectivo ya contado**. El día en curso no se
   * propone aunque sea el más nuevo: su efectivo todavía no existe y nadie deposita lo que no contó.
   */
  readonly propuesto = computed<DiaParaDepositarDto | null>(() => {
    const lista = this.delaTienda();
    const elegido = this.diaElegido();
    if (elegido) return lista.find((d) => d.dia_venta === elegido) ?? null;
    return lista.find((d) => d.efectivo_con_impuestos !== null) ?? lista[0] ?? null;
  });

  readonly otros = computed(() => {
    const p = this.propuesto();
    const resto = this.delaTienda().filter((d) => d.dia_venta !== p?.dia_venta);
    // Lo que YA se puede depositar va primero; el dia sin cerrar queda al final, visible pero sin estorbar.
    const contado = resto.filter((d) => d.efectivo_con_impuestos !== null);
    return [...contado, ...resto.filter((d) => d.efectivo_con_impuestos === null)];
  });

  readonly pistaVacia = computed(() =>
    `Esta tienda no tiene ventas con efectivo en los últimos ${this.ventanaDias()} días.`);

  constructor() {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    const suc = this.sucursal();
    this.api.referencias(suc || undefined).subscribe({
      next: (r) => {
        this.dias.set(r.dias);
        this.sucursales.set(r.sucursales);
        this.ventanaDias.set(r.ventana_dias);
        // Con alcance de varias tiendas y ninguna elegida, se abre en la primera: sin esto la lista sale vacía.
        if (!this.sucursal() && r.sucursales.length) this.sucursal.set(r.sucursales[0]);
        this.cargando.set(false);
      },
      error: (e) => {
        this.error.set(motivoHttp(e, 'No se pudo cargar el número del depósito.'));
        this.cargando.set(false);
      },
    });
  }

  elegirSucursal(s: string): void {
    this.sucursal.set(s);
    this.diaElegido.set('');
    this.copiado.set(false);
  }

  elegirDia(dia: string): void {
    this.diaElegido.set(dia);
    this.copiado.set(false);
  }

  async copiar(d: DiaParaDepositarDto): Promise<void> {
    // Se deshabilita en el primer clic, antes de esperar nada: el doble toque del apuro no dispara dos avisos.
    if (this.copiando()) return;
    this.copiando.set(true);
    try {
      await navigator.clipboard.writeText(d.referencia);
      this.copiado.set(true);
      this.toast.add({ severity: 'success', summary: 'Número copiado', detail: d.referencia, life: 2500 });
    } catch {
      // Sin portapapeles (navegador viejo o sin permiso) el número sigue en pantalla: se dice qué hacer.
      this.toast.add({ severity: 'warn', summary: 'No se pudo copiar', detail: `Anótalo: ${d.referencia}`, life: 6000 });
    } finally {
      this.copiando.set(false);
    }
  }

  /** `0612242` leído dígito a dígito, para quien usa lector de pantalla. */
  leerDigitos(ref: string): string {
    return `Referencia ${ref.split('').join(' ')}`;
  }

  /** `2026-12-24` → «jueves 24 de diciembre»; y «hoy» o «ayer» cuando lo son, que es como lo diría cualquiera. */
  fechaLarga(dia: string): string {
    const cerca = this.diaCercano(dia);
    if (cerca) return cerca;
    return `${this.formatear(dia, { weekday: 'long' })} ${this.formatear(dia, { day: 'numeric', month: 'long' })}`;
  }

  /** El rótulo entero del día que se ofrece. «Venta del hoy» no lo dice nadie: con «hoy» y «ayer» cambia el artículo. */
  cuando(dia: string): string {
    return this.diaCercano(dia) ? `Venta de ${this.fechaLarga(dia)}` : `Venta del ${this.fechaLarga(dia)}`;
  }

  /** Lo mismo, corto, para la lista: «mié 23 dic», «hoy», «ayer». */
  fechaCorta(dia: string): string {
    const cerca = this.diaCercano(dia);
    if (cerca) return cerca;
    return `${this.formatear(dia, { weekday: 'short' })} ${this.formatear(dia, { day: 'numeric', month: 'short' })}`.replace(/\./g, '');
  }

  /**
   * «hoy» o «ayer», si el día es uno de ésos; si no, vacío. El día se mide en la zona de México, no en la del
   * aparato: un teléfono con otra zona diría «ayer» de lo de hoy.
   */
  private diaCercano(dia: string): string {
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
    if (dia === hoy) return 'hoy';
    const ayer = new Date(`${hoy}T12:00:00Z`);
    ayer.setUTCDate(ayer.getUTCDate() - 1);
    return dia === ayer.toISOString().slice(0, 10) ? 'ayer' : '';
  }

  private formatear(dia: string, opts: Intl.DateTimeFormatOptions): string {
    // Mediodía UTC: a cualquier hora de México el día sigue siendo el mismo, sin corrimiento de zona.
    return new Intl.DateTimeFormat('es-MX', opts).format(new Date(`${dia}T12:00:00Z`));
  }
}
