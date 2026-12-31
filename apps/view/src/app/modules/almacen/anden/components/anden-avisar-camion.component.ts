import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { firstValueFrom } from 'rxjs';
import { MAX_PROVEEDOR_DEL_AVISO } from '@megadulces/contracts';
import { uuidV4 } from '../../../../core/utils/uuid';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { ESTILOS_DE_RECIBIR } from '../estilos-de-recibir';

/** `[PQ.112.23]` Llegó un camión y su orden no está (DR46): Compras recibe el aviso con el nombre del proveedor. */
@Component({
  selector: 'app-anden-avisar-camion',
  standalone: true,
  imports: [ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="rc-caja" aria-live="polite">
      @if (avisado(); as p) {
        <p><i class="pi pi-check-circle" aria-hidden="true"></i>&ngsp;<b>Compras ya tiene el aviso:</b> llegó un camión de {{ p }}.</p>
        <button type="button" class="rc-lk" (click)="otro()">Avisar de otro</button>
      } @else if (abierto()) {
        <form (submit)="$event.preventDefault(); avisar()">
          <label class="av-l" for="av-prov">¿De qué proveedor es?</label>
          <input id="av-prov" class="av-in" type="text" autocomplete="off" enterkeyhint="send" [attr.maxlength]="tope" [value]="proveedor()" (input)="proveedor.set($any($event.target).value)" />
          @if (error(); as e) { <p class="rc-mal" role="alert">{{ e }}</p> }
          <div class="av-bts">
            <button pButton type="submit" class="rc-bt" [loading]="avisando()" [disabled]="!proveedor().trim() || avisando()">Avisar</button>
            <button pButton type="button" class="rc-bt" severity="secondary" [text]="true" [disabled]="avisando()" (click)="abierto.set(false)">Cancelar</button>
          </div>
        </form>
      } @else {
        <div class="av-f">
          <p class="rc-nota"><b>{{ pregunta() }}</b><br>Compras tiene que hacerla antes.</p>
          <button pButton type="button" class="rc-bt" severity="secondary" [outlined]="true" (click)="abrir()">Avisar a Compras</button>
        </div>
      }
    </section>
  `,
  styles: [ESTILOS_DE_RECIBIR, `
    :host { display: block; }
    .av-f { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); }
    .av-l { display: block; margin-bottom: var(--sp-1); font-weight: var(--fw-bold); }
    .av-in { width: 100%; min-height: 48px; padding: 0 var(--sp-3); font: inherit; font-size: var(--fs-h3); color: var(--text-main); background: var(--card-bg); border: 1px solid var(--text-muted); border-radius: var(--r-md); }
    .av-in:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .av-bts { display: flex; gap: var(--sp-2); margin-top: var(--sp-2); }
  `],
})
export class AndenAvisarCamionComponent {
  private readonly api = inject(RecepcionOcService);
  private readonly raiz = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly sucursal = input.required<string>();
  readonly pregunta = input('¿Llegó un camión y no está su orden?');

  readonly tope = MAX_PROVEEDOR_DEL_AVISO;
  readonly abierto = signal(false);
  readonly proveedor = signal('');
  readonly avisando = signal(false);
  readonly avisado = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  /** La misma mientras no conteste: volver a tocar no avisa dos veces. */
  private llave = uuidV4();

  abrir(): void {
    this.abierto.set(true);
    setTimeout(() => this.raiz.querySelector('input')?.focus(), 0);
  }

  otro(): void {
    this.avisado.set(null);
    this.proveedor.set('');
    this.llave = uuidV4();
    this.abrir();
  }

  async avisar(): Promise<void> {
    const proveedor = this.proveedor().trim();
    if (!proveedor || this.avisando()) return;
    this.avisando.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.avisarCamion({ sucursal: this.sucursal(), proveedor, request_key: this.llave }));
      this.abierto.set(false);
      this.avisado.set(proveedor);
    } catch (e) {
      this.error.set(motivoHttp(e as ErrorHttpLike, 'avisar a Compras'));
    } finally {
      this.avisando.set(false);
    }
  }
}
