import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import type { CierreDeLaOcResponse, LoRecibidoEnLaOcResponse, QueConLosFaltantes, RenglonQueFalta } from '@megadulces/contracts';
import { planDelCierre, skuComparable } from '../cierre-de-recepcion';
import { ESTILOS_DE_RECIBIR } from '../estilos-de-recibir';
import { cajasEnPalabras, enUnidades, mesDeCaducidad, productosEnPalabras, proveedorCorto } from '../ordenes-del-control';
import { AndenTituloComponent } from './anden-titulo.component';

/** `escanear` y `despues` dejan la orden abierta; las otras dos la cierran. */
export type QueConLoQueFalta = 'escanear' | 'despues' | QueConLosFaltantes;
/** Los que ya están completos se nombran si caben con los que faltan; si no, se cuentan. */
const RENGLONES_A_LA_VISTA = 5;

/**
 * `[PQ.112.23]` **Cerrar una recepción a la que le falta algo** (DR46, Edgar 2026-12-31): cuánto falta, de qué productos, y qué pasó con
 * ello. Cada respuesta dice su consecuencia antes de escogerla, y hasta escoger una el botón no cierra nada.
 */
@Component({
  selector: 'app-anden-cerrar-recepcion',
  standalone: true,
  imports: [ButtonModule, AndenTituloComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rc-pila">
      <app-anden-titulo a="Recepción" titulo="Cerrar recepción" [sub]="nombre() + ' · OC ' + v().folio" [ocupado]="ocupado()" (volver)="volver.emit()" />
      <div class="rc-caja">
        <p class="rc-gde"><i class="pi pi-info-circle" aria-hidden="true"></i>{{ cuantoFalta() }}</p>
        <p>{{ comoVa() }}</p>
        @if (tambienReciben(); as otros) { <p><b>También recibe {{ otros }}</b> y lo que no haya guardado ya no entra.</p> }
      </div>
      <ul class="rc-lista" aria-label="Lo que falta">
        @for (f of faltan(); track f.sku) {
          <li class="rc-fila"><span class="rc-fila-t">{{ f.nombre || f.sku }}</span><span class="rc-fila-n">{{ vaDe(f) }}</span><span class="rc-fila-s">{{ detalle(f) }}</span></li>
        }
        @if (completos().length && faltan().length + completos().length <= tope) {
          @for (c of completos(); track c.sku) {
            <li class="rc-fila"><span class="rc-fila-t">{{ c.nombre || c.sku }}</span><span class="rc-fila-n">{{ enUnidades(c.recibido, c.unidad_base) }}</span><span class="rc-fila-s"><i class="pi pi-check" aria-hidden="true"></i> Completo{{ caducan(c.sku) }}</span></li>
          }
        }
      </ul>
      @if (completos().length && faltan().length + completos().length > tope) { <p class="rc-nota"><i class="pi pi-check" aria-hidden="true"></i> {{ completos().length === 1 ? 'Otro producto ya está completo.' : 'Otros ' + completos().length + ' productos ya están completos.' }}</p> }

      <div class="rc-h"><h3 id="cr-q">¿Qué pasa con {{ eso() }}?</h3></div>
      <div class="rc-lista" role="radiogroup" aria-labelledby="cr-q">
        @for (o of opciones(); track o.valor) {
          <label class="rc-op cr-op"><input type="radio" name="cr-r" [value]="o.valor" [checked]="elegida() === o.valor" [disabled]="ocupado()" (change)="elegida.set(o.valor)" /><span><b>{{ o.titulo }}</b><span class="rc-s">{{ o.pasa }}</span></span></label>
        }
      </div>
      <p class="rc-nota">Una vez cerrada, no se puede volver a abrir.</p>
      @if (error(); as e) { <p class="rc-nota rc-mal" role="alert"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ e }}</p> }
      <div class="rc-pie"><button pButton type="button" class="rc-pr" [loading]="ocupado()" [disabled]="!elegida() || ocupado()" (click)="listo()">{{ boton() }}</button></div>
    </div>
  `,
  styles: [ESTILOS_DE_RECIBIR, `
    :host { display: block; max-width: 44rem; }
    .cr-op + .cr-op { border-top: 1px solid var(--border-color); }
  `],
})
export class AndenCerrarRecepcionComponent {
  readonly v = input.required<CierreDeLaOcResponse>();
  readonly proveedor = input<string | null>(null);
  readonly recibido = input<LoRecibidoEnLaOcResponse | null>(null);
  readonly tambienReciben = input<string | null>(null);
  readonly ocupado = input(false);
  readonly error = input<string | null>(null);
  readonly volver = output<void>();
  readonly contesta = output<QueConLoQueFalta>();

  readonly tope = RENGLONES_A_LA_VISTA;
  readonly enUnidades = enUnidades;
  readonly elegida = signal<QueConLoQueFalta | null>(null);

  readonly nombre = computed(() => proveedorCorto(this.proveedor()));
  readonly faltan = computed(() => this.v().faltan ?? []);
  readonly completos = computed(() => {
    const faltan = new Set(this.faltan().map((f) => skuComparable(f.sku)));
    return this.v().renglones.filter((r) => r.recibido > 0 && !faltan.has(skuComparable(r.sku)));
  });
  /** Cajas que faltan, si todo lo que se espera se cuenta en cajas completas. */
  private readonly cajas = computed(() => { const c = this.v().avance?.cajas; return c && c.de > c.van ? c.de - c.van : null; });

  readonly cuantoFalta = computed(() => {
    const n = this.cajas();
    if (n) return `${n === 1 ? 'Falta' : 'Faltan'} ${cajasEnPalabras(n)} por escanear`;
    const f = this.faltan();
    return `${f.length === 1 ? 'Falta' : 'Faltan'} ${productosEnPalabras(f.length)} por ${f.every((x) => !x.van) ? 'escanear' : 'completar'}`;
  });
  readonly comoVa = computed(() => {
    const { avance: a, entrada, vale, vales } = this.v();
    if (entrada) return `Kepler ya tiene su entrada, la ${entrada}${a ? `, con ${productosEnPalabras(a.productos)}. Aquí ${a.escaneados === 1 ? 'sólo escaneaste 1' : `escaneaste ${a.escaneados}`}` : ''}.`;
    const van = a?.cajas ? `Van ${a.cajas.van} de ${a.cajas.de}` : a ? `Van ${a.completos} de ${productosEnPalabras(a.productos)}` : '';
    if (vale) return `${van || 'Se compara'} ${van ? 'del' : 'con el'} vale ${vale.folio}.`;
    return `${van ? `${van}. ` : ''}${vales > 1 ? `Tiene ${vales} vales en Kepler: Compras lo revisa.` : 'Puedes cerrar aunque falte su vale: Compras lo captura después.'}`;
  });
  readonly eso = computed(() => {
    const n = this.cajas();
    if (n) return n === 1 ? 'esa caja' : `esas ${n}`;
    return this.faltan().length === 1 ? 'ese producto' : `esos ${this.faltan().length}`;
  });

  readonly opciones = computed<Array<{ valor: QueConLoQueFalta; titulo: string; pasa: string }>>(() => {
    const { entrada, vale, avance } = this.v();
    const n = this.cajas();
    const uno = (n ?? this.faltan().length) === 1;
    const de = n ? (uno ? 'la que falta' : `las ${n}`) : uno ? 'lo que falta' : `los ${this.faltan().length}`;
    return [
      { valor: 'escanear', titulo: uno ? `Está aquí, ${n ? 'la' : 'lo'} escaneo` : `Están aquí, ${n ? 'las' : 'los'} escaneo`, pasa: entrada ? 'Salen sus etiquetas en la PC y anotas su caducidad.' : 'Regresas a escanear.' },
      ...(vale ? [{ valor: 'sin_etiqueta' as const, titulo: `${uno ? 'Está' : 'Están'} aquí, sin etiqueta`, pasa: 'Se cierra. Quedan sin etiqueta ni caducidad.' }] : []),
      ...(entrada ? [] : [{ valor: 'despues' as const, titulo: uno ? 'Viene después' : 'Vienen después', pasa: 'La orden se queda en Recibiendo para otro día.' }]),
      {
        valor: 'no_llegaron', titulo: entrada ? (uno ? 'No llegó' : 'No llegaron') : uno ? 'Ya no va a llegar' : 'Ya no van a llegar',
        pasa: entrada ? 'Se cierra y Compras recibe el aviso: Kepler los tiene como recibidos.' : `Se cierra${avance?.cajas ? ` con ${avance.cajas.van}` : ''} y Compras recibe el aviso de ${de}.`,
      },
    ];
  });
  readonly boton = computed(() => {
    switch (this.elegida()) {
      case 'escanear': return 'Seguir escaneando';
      case 'despues': return 'Dejarla abierta';
      case null: return 'Elige una respuesta';
      default: return planDelCierre(this.v()).sePuede ? 'Cerrar recepción' : 'No hay nada recibido';
    }
  });

  listo(): void {
    const r = this.elegida();
    if (r && !this.ocupado()) this.contesta.emit(r);
  }

  /** «12 de 20 cajas»; si no se cuenta en cajas completas, en su unidad: «0 de 348 piezas». */
  vaDe(f: RenglonQueFalta): string {
    return this.enteras(f) ? `${f.van_en!.cajas} de ${cajasEnPalabras(f.de_en!.cajas)}` : `${f.van.toLocaleString('es-MX', { maximumFractionDigits: 3 })} de ${enUnidades(f.de, f.unidad_base)}`;
  }
  detalle(f: RenglonQueFalta): string {
    if (!f.van) return 'Sin escanear';
    return `Faltan ${this.enteras(f) ? cajasEnPalabras(f.de_en!.cajas - f.van_en!.cajas) : enUnidades(f.de - f.van, f.unidad_base)}${this.caducan(f.sku)}`;
  }
  private enteras(f: RenglonQueFalta): boolean { return [f.van_en, f.de_en].every((c) => c && c.kilos == null && !c.sueltas); }

  /** « · caducan en may 2027», de lo escaneado de ese producto. */
  caducan(sku: string): string {
    const de = (this.recibido()?.renglones ?? []).filter((x) => x.estado !== 'anulada' && skuComparable(x.sku) === skuComparable(sku)).flatMap((x) => x.caducidades ?? []);
    const meses = [...new Set(de.map((c) => c.caducidad))];
    return !meses.length ? '' : meses.length > 1 ? ` · ${meses.length} caducidades` : meses[0] ? ` · caducan en ${mesDeCaducidad(meses[0])}` : ' · no caducan';
  }
}
