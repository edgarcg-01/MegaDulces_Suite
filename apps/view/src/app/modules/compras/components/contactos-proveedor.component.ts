import { ChangeDetectionStrategy, Component, DestroyRef, OnChanges, SimpleChanges, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import type { Observable } from 'rxjs';
import { LIMITES_CONTACTO, type ContactoProveedor, type ContactosDelProveedor, type PapelContacto } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { ptDialogoTactil } from '../acuerdos-proveedores';
import { ContactosProveedorService } from '../contactos-proveedor.service';
import {
  atendidaPor, atiendeEnPalabras, avisoGuardado, enlaceWhatsApp, estadoPlaza, etiquetaPapel, FALTA_NOMBRE_EJECUTIVO, faltaEnContacto,
  formularioDe, gruposDeSucursales, hayContacto, keplerEnPalabras, marcarPlaza, ningunaMarcada, notaDeCasilla, puedeAgregarEjecutivo,
  quienYCuando, respuestaContactos, sinEjecutivoEnPalabras, usoPapel, whatsappLegible, type GrupoSucursales,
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
 *
 * `[PQ.3.33]` Varios ejecutivos, cada uno con sus sucursales (anexo C §10.28; DC69, DC70), las cinco preguntas otra vez:
 *  1. **Qué ve, en qué orden.** Los ejecutivos primero, cada uno en su renglón y en el orden de sus sucursales; bajo su
 *     nombre, a quién atiende en palabras («Atiende La Piedad y Zamora»: la plaza entera por su nombre, si no cada
 *     sucursal por el suyo, nunca su número). Uno solo y sin sucursales no dice nada (atiende todo, como siempre). En
 *     cuanto alguno tiene sucursales, una línea dice cuáles no tienen a nadie («Sin ejecutivo: CEDIS»). Después, igual.
 *  2. **Qué no ve.** Quién soltó una sucursal y cuándo (queda en la base); los ejecutivos quitados (no ocupan renglón).
 *  3. **Accesibilidad.** Mientras la ficha no admite varios, todo se ve y se corrige como antes. Cuando los admite:
 *     «Agregar otro ejecutivo» bajo los ejecutivos y, en el diálogo, las sucursales por plaza: una casilla marca la plaza
 *     entera y cada sucursal la suya; la que atiende otro ejecutivo se ve apagada y dice quién (una sucursal, un
 *     ejecutivo; si atiende la plaza entera, se dice una vez, en la plaza); sin ninguna marcada, una línea dice qué
 *     significa (el único atiende todas). Botones neutros (el color de acción es del panel) y, para el lector de
 *     pantalla, con el nombre de a quién corrigen. 44 px al dedo: la etiqueta de cada casilla ocupa su renglón.
 *  4. **Ligas.** Visitas propone al ejecutivo sólo si hay uno; Citas admite a varios en la misma reunión.
 *  5. **¿Le toca?** Sí: quién atiende qué sucursal es un dato del proveedor.
 * Jerarquía: «Atiende …» es secundario (como el correo); «Sin ejecutivo: …», terciario.
 */
@Component({
  selector: 'app-contactos-proveedor',
  standalone: true,
  imports: [FormsModule, ButtonModule, CheckboxModule, DialogModule, InputTextModule, LoadStateComponent],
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
              @for (c of d.contactos; track clave(c, i); let i = $index) {
                <li class="cp-fila">
                  <div class="cp-cuerpo">
                    <span class="cp-papel">{{ etiqueta(c.papel) }}</span>
                    @if (tiene(c)) {
                      <span class="cp-nombre">{{ c.nombre ?? 'Sin nombre' }}</span>
                      @if (atiende(c, d); as a) { <span class="cp-atiende">{{ a }}</span> }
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
                    <!-- [PQ.3.33] Neutros: con varios ejecutivos los botones se multiplican y el color de acción es del panel. -->
                    <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="abrir(c)"
                            [attr.aria-label]="accion(c)">
                      <span class="p-button-label">{{ tiene(c) ? 'Corregir' : 'Agregar' }}</span>
                    </button>
                  }
                </li>
                <!-- [PQ.3.33] Debajo del último ejecutivo: qué sucursales no tienen a nadie y agregar otro. -->
                @if (i === ultimoEjecutivo(d) && (sinEjecutivo(d) || (puedeEditar() && puedeAgregar(d)))) {
                  <li class="cp-extra">
                    @if (sinEjecutivo(d); as s) { <span class="cp-falta">{{ s }}</span> }
                    @if (puedeEditar() && puedeAgregar(d)) {
                      <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="abrirNuevo()">
                        <span class="p-button-label">Agregar otro ejecutivo</span>
                      </button>
                    }
                  </li>
                }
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
        @if (papel(); as p) { <p class="cp-sub">{{ uso(p) }}{{ quitable() ? ' Deja los tres vacíos para quitarlo.' : '' }}</p> }
        <label class="cp-label" for="cp-nombre">Nombre</label>
        <input pInputText id="cp-nombre" [(ngModel)]="fNombre" [maxlength]="limites.nombre" autocomplete="off" />
        <label class="cp-label" for="cp-correo">Correo</label>
        <input pInputText id="cp-correo" type="email" inputmode="email" [(ngModel)]="fCorreo" [maxlength]="limites.correo"
               placeholder="nombre@proveedor.com.mx" autocomplete="off" />
        <label class="cp-label" for="cp-whatsapp">WhatsApp <span class="cp-sub cp-inline">(10 dígitos)</span></label>
        <input pInputText id="cp-whatsapp" type="tel" inputmode="tel" [(ngModel)]="fWhatsapp" maxlength="20" placeholder="33 1234 5678" autocomplete="off" />
        @if (grupos().length) {
          <!-- [PQ.3.33] DC70: una sucursal, un ejecutivo. La plaza se marca entera; la que atiende otro, apagada y con su nombre. -->
          <fieldset class="cp-sucursales">
            <legend class="cp-label">Sucursales que atiende</legend>
            @for (g of grupos(); track g.plaza ?? ''; let gi = $index) {
              <div class="cp-plaza">
                @if (g.conCasilla) {
                  <div class="cp-casilla cp-casilla-plaza">
                    <p-checkbox [binary]="true" [inputId]="'cp-p-' + gi" [ngModel]="estado(g) === 'toda'" [indeterminate]="estado(g) === 'parte'"
                                [disabled]="!hayLibres(g)" (ngModelChange)="marcarTodaLaPlaza(g, $event)" />
                    <label [for]="'cp-p-' + gi">{{ g.plaza }}@if (atendida(g); as a) {<span class="cp-sub cp-inline"> · {{ a }}</span>}</label>
                  </div>
                }
                <div class="cp-casillas" [class.cp-sangria]="g.conCasilla">
                  @for (s of g.sucursales; track s.code) {
                    <div class="cp-casilla">
                      <p-checkbox [inputId]="'cp-s-' + s.code" [value]="s.code" [ngModel]="fSucursales()" (ngModelChange)="fSucursales.set($event)"
                                  [disabled]="!!s.ocupadaPor" />
                      <label [for]="'cp-s-' + s.code">{{ s.nombre }}@if (nota(g, s); as a) {<span class="cp-sub cp-inline"> · {{ a }}</span>}</label>
                    </div>
                  }
                </div>
              </div>
            }
            @if (!fSucursales().length) { <p class="cp-sub">{{ ninguna() }}</p> }
          </fieldset>
        } @else if (sinLista()) {
          <p class="cp-sub">No se pudo cargar la lista de sucursales: guárdalo y asígnaselas después.</p>
        }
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
    /* [PQ.3.33] A quién atiende cada ejecutivo (secundario, como el correo) y lo que queda sin nadie. */
    .cp-atiende { color: var(--fg-1); overflow-wrap: anywhere; }
    .cp-extra { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-1) var(--sp-2); }
    /* Las casillas, con la forma de las del Calendario de compras (zonas y sucursales). */
    .cp-sucursales { border: 0; margin: var(--sp-1) 0 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .cp-sucursales legend { padding: 0; margin-bottom: var(--sp-1); }
    .cp-plaza { display: flex; flex-direction: column; gap: 2px; }
    .cp-casillas { display: grid; grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr)); gap: 2px var(--sp-3); }
    .cp-casillas.cp-sangria { padding-left: var(--sp-4); }
    .cp-casilla { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--fg-1); }
    .cp-casilla label { cursor: pointer; }
    .cp-casilla-plaza label { font-weight: var(--fw-medium); }
    /* Táctil: objetivos de 44 px (Fitts gana a la densidad cuando el puntero es el dedo). */
    @media (pointer: coarse) {
      button[pButton], input[pInputText] { min-height: var(--tap-min, 44px); }
      .cp-casilla { min-height: var(--tap-min, 44px); }
      /* El dedo toca la etiqueta: que ocupe el renglón entero, no sólo su texto (20 px; lo midió la prueba visual). */
      .cp-casilla label { align-self: stretch; flex: 1 1 auto; padding-block: var(--sp-3); }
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
  /** `[PQ.3.33]` El ejecutivo que se corrige (`null` = uno nuevo) y sus sucursales en el diálogo. */
  readonly ejecutivoId = signal<string | null>(null);
  readonly nuevo = signal(false);
  readonly grupos = signal<GrupoSucursales[]>([]);
  readonly sinLista = signal(false);
  readonly fSucursales = signal<string[]>([]);
  /** Lo que dice no marcar ninguna (el único atiende todas; con otro, se queda sin sucursales). */
  readonly ninguna = signal('');
  /** Hay algo que quitar: sólo entonces se dice cómo. */
  readonly quitable = signal(false);

  readonly etiqueta = etiquetaPapel;
  readonly uso = usoPapel;
  readonly tiene = hayContacto;
  readonly tel = whatsappLegible;
  readonly wa = enlaceWhatsApp;
  readonly quien = quienYCuando;
  readonly respuesta = respuestaContactos;
  readonly atiende = atiendeEnPalabras;
  readonly sinEjecutivo = sinEjecutivoEnPalabras;
  readonly puedeAgregar = puedeAgregarEjecutivo;
  readonly atendida = atendidaPor;
  readonly nota = notaDeCasilla;
  kepler = (d: ContactosDelProveedor) => keplerEnPalabras(d.kepler);
  /** Con varios ejecutivos el papel se repite: cada renglón se sigue por su fila. */
  clave = (c: ContactoProveedor, i: number) => c.id ?? `${c.papel}:${i}`;
  ultimoEjecutivo = (d: ContactosDelProveedor) => d.contactos.map((c) => c.papel).lastIndexOf('ejecutivo');
  estado = (g: GrupoSucursales) => estadoPlaza(g, this.fSucursales());
  hayLibres = (g: GrupoSucursales) => g.sucursales.some((s) => !s.ocupadaPor);
  /** Para el lector de pantalla: con varios ejecutivos, el botón dice a quién corrige. */
  accion = (c: ContactoProveedor) => !hayContacto(c)
    ? `Agregar el contacto de ${etiquetaPapel(c.papel)}`
    : c.papel === 'ejecutivo' && c.nombre ? `Corregir a ${c.nombre}, ${etiquetaPapel(c.papel)}` : `Corregir el contacto de ${etiquetaPapel(c.papel)}`;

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
    this.quitable.set(hayContacto(c));
    this.prepararEjecutivo(c.papel === 'ejecutivo' ? (c.id ?? null) : undefined, c.sucursales ?? []);
    this.titulo.set(`${this.nuevo() ? 'Nuevo ejecutivo' : etiquetaPapel(c.papel)}${this.proveedor() ? ` · ${this.proveedor()}` : ''}`);
    this.errorDlg.set(null);
    this.aviso.set(null);
    this.dlg.set(true);
  }

  /** `[PQ.3.33]` «Agregar otro ejecutivo»: el diálogo vacío, con las sucursales que ya atienden los demás apagadas. */
  abrirNuevo(): void {
    this.abrir({ papel: 'ejecutivo', id: null, sucursales: [], guardado: false, nombre: null, email: null, whatsapp: null, actualizado_por: null, actualizado: null });
  }

  /**
   * `id`: `undefined` = no es ejecutivo; `null` = uno nuevo. Mientras la ficha no admita varios (o la respuesta no traiga
   * la lista), el ejecutivo se corrige por el camino de siempre y sin casillas: unas casillas vacías dirían «ninguna»
   * donde la ficha dice «todas», sin poder capturar al otro.
   */
  private prepararEjecutivo(id: string | null | undefined, sucursales: readonly string[]): void {
    const d = this.datos();
    const eje = id !== undefined && !!d?.cobertura?.admite_varios;
    this.ejecutivoId.set(eje ? id : null);
    this.nuevo.set(eje && !id);
    this.grupos.set(eje && d ? gruposDeSucursales(d, id) : []);
    this.sinLista.set(eje && !!d && !d.cobertura?.measured);
    this.fSucursales.set(eje ? [...sucursales] : []);
    this.ninguna.set(eje && d ? ningunaMarcada(d, id) : '');
  }

  marcarTodaLaPlaza(g: GrupoSucursales, marcar: boolean): void {
    this.fSucursales.set(marcarPlaza(g, this.fSucursales(), marcar, this.grupos()));
  }

  guardar(): void {
    const papel = this.papel();
    if (!papel || this.guardando()) return;
    const dto = { nombre: this.fNombre, email: this.fCorreo, whatsapp: this.fWhatsapp };
    const falta = faltaEnContacto(dto);
    if (falta) { this.errorDlg.set(falta); return; }
    if (this.nuevo() && !dto.nombre.trim()) { this.errorDlg.set(FALTA_NOMBRE_EJECUTIVO); return; }
    const codigo = this.codigo();
    this.guardando.set(true);
    this.errorDlg.set(null);
    this.peticion(codigo, papel, dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.guardando.set(false);
        this.dlg.set(false);
        if (this.codigo() === codigo) this.datos.set(d);
        this.aviso.set(avisoGuardado(papel, dto));
      },
      error: (e) => { this.guardando.set(false); this.errorDlg.set(motivoHttp(e, 'guardar el contacto')); },
    });
  }

  /**
   * `[PQ.3.33]` Con la ficha que admite varios, el ejecutivo va por su id (corregir) o como uno nuevo (agregar), con sus
   * sucursales si se pudo leer la lista. Los demás papeles, y el ejecutivo mientras no admita varios, por el camino de
   * siempre: igual que antes de PQ.3.33.
   */
  private peticion(codigo: string, papel: PapelContacto, dto: { nombre: string; email: string; whatsapp: string }): Observable<ContactosDelProveedor> {
    const d = this.datos();
    if (papel !== 'ejecutivo' || !d?.cobertura?.admite_varios) return this.api.guardar(codigo, papel, dto);
    const conSucursales = d.cobertura.measured ? { ...dto, sucursales: this.fSucursales() } : dto;
    const id = this.ejecutivoId();
    return id ? this.api.corregirEjecutivo(codigo, id, conSucursales) : this.api.agregarEjecutivo(codigo, conSucursales);
  }
}
