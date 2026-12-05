import { ChangeDetectionStrategy, Component, DestroyRef, OnChanges, SimpleChanges, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { LIMITES_CONTACTO, type ContactoProveedor, type ContactosDelProveedor, type PapelContacto } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { ptDialogoTactil } from '../acuerdos-proveedores';
import { ContactosProveedorService } from '../contactos-proveedor.service';
import {
  avisoGuardado, enlaceWhatsApp, etiquetaPapel, faltaEnContacto, formularioDe, hayContacto, keplerEnPalabras, quienYCuando,
  respuestaContactos, usoPapel, whatsappLegible,
} from '../contactos-proveedor';

/**
 * `[PQ.3.32]` Compras › Proveedores › la ficha del proveedor › **Contactos** (anexo C §10.27; DC65–DC67).
 *
 * Diseño, por escrito ANTES de la plantilla (skill `diseno` §0b):
 *  1. **Qué ve, en qué orden.** Una línea: cuántos papeles tienen a alguien y cuántos con correo (de eso depende que la
 *     invitación de Citas le llegue al proveedor). Después los cuatro papeles, SIEMPRE en el mismo orden (ejecutivo,
 *     cobranza, Mercadotecnia, gerente): el nombre, su correo y su WhatsApp —que se abren para escribirle— y quién lo
 *     corrigió y cuándo. El papel sin nadie dice «Sin contacto»: no se esconde. Al final, lo que trae Kepler.
 *  2. **Qué no ve.** El historial de cambios (sólo el último), los correos de Kepler que su forma no rotula.
 *  3. **Accesibilidad.** Cero clics desde la ficha; corregir es un botón por papel que dice cuál; el diálogo arranca con lo
 *     que hay y dice el mismo porqué que la API; todo en palabras; 44 px al dedo.
 *  4. **Ligas.** Es el directorio que leen Visitas (el ejecutivo), el aviso de pago (la cobranza) y Citas (la gente del
 *     proveedor y su correo para la invitación). Lo que ahí se recuerda aparece aquí.
 *  5. **¿Le toca?** Sí: la ficha es el lugar del proveedor. Corregir, sólo quien agenda Citas (DC67).
 *
 * Jerarquía (§Q.5): primario = el nombre de cada papel; secundario = su correo y su WhatsApp; terciario = el papel, quién
 * lo corrigió y lo de Kepler.
 */
@Component({
  selector: 'app-contactos-proveedor',
  standalone: true,
  imports: [FormsModule, ButtonModule, DialogModule, InputTextModule, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="cp" aria-labelledby="cp-titulo">
      <h3 id="cp-titulo">Contactos del proveedor</h3>
      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="4" (retry)="cargar()">
        @if (datos(); as d) {
          <!-- Dentro de app-load-state el gap de .cp no llega: este bloque pone su propio aire (la prueba visual las vio pegadas). -->
          <div class="cp-contenido">
            <p class="cp-respuesta">{{ respuesta(d) }}</p>
            <ul class="cp-lista">
              @for (c of d.contactos; track c.papel) {
                <li class="cp-fila">
                  <div class="cp-cuerpo">
                    <span class="cp-papel">{{ etiqueta(c.papel) }}</span>
                    @if (tiene(c)) {
                      <span class="cp-nombre">{{ c.nombre ?? 'Sin nombre' }}</span>
                      <span class="cp-medios">
                        @if (c.email) { <a class="cp-ir" [href]="'mailto:' + c.email">{{ c.email }}</a> } @else { <span class="cp-falta">sin correo</span> }
                        <span class="cp-sep" aria-hidden="true">·</span>
                        @if (c.whatsapp) {
                          <a class="cp-ir" [href]="wa(c)" target="_blank" rel="noopener" [attr.aria-label]="'Escribirle por WhatsApp al ' + tel(c.whatsapp)">WhatsApp {{ tel(c.whatsapp) }}</a>
                        } @else { <span class="cp-falta">sin WhatsApp</span> }
                      </span>
                    } @else {
                      <span class="cp-falta">Sin contacto · {{ uso(c.papel) }}</span>
                    }
                    @if (quien(c); as q) { <span class="cp-sub">{{ q }}</span> }
                  </div>
                  @if (puedeEditar()) {
                    <button pButton type="button" class="p-button-sm p-button-text" (click)="abrir(c)"
                            [attr.aria-label]="(tiene(c) ? 'Corregir el contacto de ' : 'Agregar el contacto de ') + etiqueta(c.papel)">
                      <span class="p-button-label">{{ tiene(c) ? 'Corregir' : 'Agregar' }}</span>
                    </button>
                  }
                </li>
              }
            </ul>
            <p class="cp-sub">{{ kepler(d) }}@if (d.kepler.measured && (d.kepler.correo || d.kepler.telefonos.length)) { {{ ' ' }}{{ d.kepler.note }} }</p>
          </div>
        }
      </app-load-state>
      @if (aviso()) { <p class="cp-aviso" role="status">{{ aviso() }}</p> }
    </section>

    <p-dialog [visible]="dlg()" (visibleChange)="dlg.set($event)" [modal]="true" [draggable]="false" [style]="{ width: 'min(28rem, 96vw)' }"
              [header]="titulo()" [pt]="ptDialogo">
      <div class="cp-form">
        @if (papel(); as p) { <p class="cp-sub">{{ uso(p) }} Deja los tres vacíos para quitarlo.</p> }
        <label class="cp-label" for="cp-nombre">Nombre</label>
        <input pInputText id="cp-nombre" [(ngModel)]="fNombre" [maxlength]="limites.nombre" autocomplete="off" />
        <label class="cp-label" for="cp-correo">Correo</label>
        <input pInputText id="cp-correo" type="email" inputmode="email" [(ngModel)]="fCorreo" [maxlength]="limites.correo"
               placeholder="nombre@proveedor.com.mx" autocomplete="off" />
        <label class="cp-label" for="cp-whatsapp">WhatsApp <span class="cp-sub cp-inline">(10 dígitos)</span></label>
        <input pInputText id="cp-whatsapp" type="tel" inputmode="tel" [(ngModel)]="fWhatsapp" maxlength="20" placeholder="33 1234 5678" autocomplete="off" />
        @if (errorDlg()) { <p class="cp-error" role="alert">{{ errorDlg() }}</p> }
      </div>
      <ng-template #footer>
        <button pButton type="button" class="p-button-text p-button-secondary" (click)="dlg.set(false)"><span class="p-button-label">Cerrar sin guardar</span></button>
        <button pButton type="button" (click)="guardar()" [disabled]="guardando()">
          <span class="p-button-label">{{ guardando() ? 'Guardando…' : 'Guardar' }}</span>
        </button>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .cp { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); }
    /* El mismo título que las demás secciones de la ficha: el estilo del padre no entra a este componente. */
    .cp h3 {
      margin: 0; font-size: var(--fs-micro); font-weight: var(--fw-medium);
      text-transform: uppercase; letter-spacing: 0.06em; color: var(--fg-2);
    }
    .cp p { margin: 0; }
    .cp-contenido { display: flex; flex-direction: column; gap: var(--sp-2); }
    .cp-respuesta { color: var(--fg-1); }
    .cp-lista { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); }
    .cp-fila { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-2); }
    .cp-cuerpo { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .cp-papel {
      font-size: var(--fs-micro); font-weight: var(--fw-medium); color: var(--fg-2);
      text-transform: uppercase; letter-spacing: 0.06em;
    }
    .cp-nombre { font-weight: var(--fw-medium); color: var(--fg-1); overflow-wrap: anywhere; }
    .cp-medios { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-1); color: var(--fg-1); }
    .cp-sep { color: var(--fg-3); }
    .cp-falta { color: var(--fg-2); font-size: var(--fs-xs); }
    .cp-sub { display: block; font-size: var(--fs-xs); color: var(--fg-2); }
    .cp-sub.cp-inline { display: inline; }
    .cp-ir {
      color: var(--fg-1); text-decoration: underline; text-decoration-color: var(--action); text-underline-offset: 3px;
      overflow-wrap: anywhere;
    }
    .cp-ir:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .cp-aviso {
      padding: var(--sp-1) var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md);
      font-size: var(--fs-sm); color: var(--fg-1);
    }
    .cp-form { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); }
    .cp-form p { margin: 0; }
    .cp-form input { width: 100%; }
    .cp-form .cp-label { margin-top: var(--sp-1); }
    .cp-label { font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--fg-1); }
    .cp-error {
      padding: var(--sp-1) var(--sp-2); border: 1px solid var(--bad-border); border-radius: var(--r-md);
      background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-size: var(--fs-xs);
    }
    /* Táctil: objetivos de 44 px (Fitts gana a la densidad cuando el puntero es el dedo). */
    @media (pointer: coarse) {
      button[pButton], input[pInputText] { min-height: var(--tap-min, 44px); }
      .cp-ir { display: inline-flex; align-items: center; min-height: var(--tap-min, 44px); }
      /* A 44 px el correo y el WhatsApp se parten en dos renglones: sin «·» (colgaba al final del primero), con aire. */
      .cp-medios { column-gap: var(--sp-3); }
      .cp-sep { display: none; }
    }
  `],
})
export class ContactosProveedorComponent implements OnChanges {
  /** La clave de acreedor de Kepler del proveedor. */
  readonly codigo = input.required<string>();
  /** El nombre, para el título del diálogo. */
  readonly proveedor = input<string | null>(null);
  /** DC67: corrige quien agenda Citas. */
  readonly puedeEditar = input(false);

  private readonly api = inject(ContactosProveedorService);
  private readonly destroyRef = inject(DestroyRef);

  readonly datos = signal<ContactosDelProveedor | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly dlg = signal(false);
  readonly papel = signal<PapelContacto | null>(null);
  readonly titulo = signal('');
  readonly errorDlg = signal<string | null>(null);
  readonly guardando = signal(false);
  readonly limites = LIMITES_CONTACTO;
  readonly ptDialogo = ptDialogoTactil();
  fNombre = '';
  fCorreo = '';
  fWhatsapp = '';

  readonly etiqueta = etiquetaPapel;
  readonly uso = usoPapel;
  readonly tiene = hayContacto;
  readonly tel = whatsappLegible;
  readonly wa = enlaceWhatsApp;
  readonly quien = quienYCuando;
  readonly respuesta = respuestaContactos;
  kepler = (d: ContactosDelProveedor) => keplerEnPalabras(d.kepler);

  /** Sólo cuando cambia el proveedor (los permisos llegan después y no deben volver a leer). */
  ngOnChanges(cambios: SimpleChanges): void {
    if (!cambios['codigo']) return;
    this.aviso.set(null);
    this.dlg.set(false);
    this.cargar();
  }

  /** Si la persona ya abrió otro proveedor, la respuesta vieja no se pinta. */
  cargar(): void {
    const codigo = this.codigo();
    this.datos.set(null);
    this.error.set(null);
    this.cargando.set(true);
    this.api.leer(codigo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { if (this.codigo() === codigo) { this.datos.set(d); this.cargando.set(false); } },
      error: (e) => { if (this.codigo() === codigo) { this.error.set(motivoHttp(e, 'leer los contactos del proveedor')); this.cargando.set(false); } },
    });
  }

  abrir(c: ContactoProveedor): void {
    const f = formularioDe(c);
    this.fNombre = f.nombre;
    this.fCorreo = f.email;
    this.fWhatsapp = f.whatsapp;
    this.papel.set(c.papel);
    this.titulo.set(`${etiquetaPapel(c.papel)}${this.proveedor() ? ` · ${this.proveedor()}` : ''}`);
    this.errorDlg.set(null);
    this.aviso.set(null);
    this.dlg.set(true);
  }

  guardar(): void {
    const papel = this.papel();
    if (!papel || this.guardando()) return;
    const dto = { nombre: this.fNombre, email: this.fCorreo, whatsapp: this.fWhatsapp };
    const falta = faltaEnContacto(dto);
    if (falta) { this.errorDlg.set(falta); return; }
    const codigo = this.codigo();
    this.guardando.set(true);
    this.errorDlg.set(null);
    this.api.guardar(codigo, papel, dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.guardando.set(false);
        this.dlg.set(false);
        if (this.codigo() === codigo) this.datos.set(d);
        this.aviso.set(avisoGuardado(papel, dto));
      },
      error: (e) => { this.guardando.set(false); this.errorDlg.set(motivoHttp(e, 'guardar el contacto')); },
    });
  }
}
