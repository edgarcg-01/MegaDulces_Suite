import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { DialogModule } from 'primeng/dialog';
import {
  CAMPOS_CONTACTO, resumenDeContactos, validarCampoContacto,
  type CampoContacto, type ContactoCobranza, type ContactoEditado, type ContactosDelDia, type ContactosGuardados, type ProveedorPorAvisar,
} from '@megadulces/contracts/finance/contactos-de-cobranza';
import { DescartarCambiosComponent } from '../../../shared/components/descartar-cambios/descartar-cambios.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { whatsappLegible } from '../../compras/contactos-proveedor';
import { environment } from '../../../../environments/environment';

type Textos = Record<CampoContacto, string>;
interface Fila { p: ProveedorPorAvisar; texto: Textos }
interface Propuesta { campo: CampoContacto; valor: string; rotulo: string }

const ROTULO: Record<CampoContacto, string> = { email: 'Correo', whatsapp: 'WhatsApp', nombre: 'Contacto' };
const textosDe = (c: ContactoCobranza | null): Textos => ({ email: c?.email ?? '', whatsapp: whatsappLegible(c?.whatsapp ?? null), nombre: c?.nombre ?? '' });

/**
 * `[PGP.261]` **Los contactos de cobranza de los proveedores de un día, en una sola captura** (anexo AV §9, R3a).
 *
 * Las cinco preguntas (`diseno` §0b), contestadas en el anexo §9:
 *  1. Primero a cuántos no hay a dónde avisarles; luego un renglón por proveedor, los que no tienen nada arriba.
 *  2. No el importe ni las facturas: aquí no se decide un pago. Los otros papeles de la ficha viven en Compras.
 *  3. Todo con teclado (Enter guarda); lo que trae Kepler se copia con un botón, sin volver a teclearlo.
 *  4. Es el mismo directorio de la ficha del proveedor y del aviso: lo que se guarda aquí sale en los dos.
 *  5. Le toca al Calendario: Tesorería avisa desde aquí y es quien se da cuenta de que falta el contacto.
 *
 * ⛔ Con cambios sin guardar no se cierra solo: se guarda o se descarta a propósito.
 * ⛔ Lo de Kepler se propone y la persona lo confirma: Kepler no dice de quién es el dato.
 */
@Component({
  selector: 'app-contactos-cobranza-dialog',
  standalone: true,
  imports: [ButtonModule, InputTextModule, DialogModule, DescartarCambiosComponent, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="visible()" (visibleChange)="visible.set($event)" [modal]="true" [header]="'Contactos de cobranza · ' + titulo()"
              [style]="{ width: '62rem' }" [breakpoints]="{ '1020px': '96vw' }" [draggable]="false"
              [closable]="!bloqueado()" [closeOnEscape]="false" [dismissableMask]="!bloqueado()">
      <app-load-state [loading]="cargando()" [error]="error()" [skeletonRows]="6" errorTitle="No se pudieron cargar los contactos" (retry)="cargar()">
        @if (dia(); as d) {
          <div class="cc-caja">
            <p class="cc-res">{{ resumen() }}</p>
            @if (d.proveedores.length) {
              <p class="cc-d">Es el contacto de cobranza de la ficha del proveedor: se usa en todos sus pagos.@if (hayPropuestas()) { Kepler no dice de quién es cada dato: confírmalo antes de guardarlo. }</p>
            }
            @if (!d.kepler_medido) {
              <p class="cc-aviso"><i class="pi pi-info-circle" aria-hidden="true"></i> No se pudo leer la ficha de Kepler: por ahora no hay datos que proponer.</p>
            }
            @if (filas().length) {
              <form id="cc-form" class="cc-lista" novalidate (submit)="$event.preventDefault(); guardar()">
                <div class="cc-cab" aria-hidden="true"><span>Proveedor</span>@for (c of campos; track c) { <span>{{ rotulo[c] }}</span> }</div>
                @for (f of filas(); track f.p.codigo) {
                  <div class="cc-fila">
                    <div class="cc-quien"><b>{{ f.p.nombre }}</b> <span class="cc-d">{{ f.p.pagos === 1 ? '1 pago' : f.p.pagos + ' pagos' }}</span></div>
                    @for (c of campos; track c) {
                      <div class="cc-campo">
                        <label [attr.for]="id(f, c)"><span class="cc-rot">{{ rotulo[c] }}</span><span class="sr-only"> de {{ f.p.nombre }}</span></label>
                        <input pInputText [id]="id(f, c)" [type]="c === 'email' ? 'email' : c === 'whatsapp' ? 'tel' : 'text'" [attr.inputmode]="c === 'email' ? 'email' : c === 'whatsapp' ? 'tel' : 'text'"
                               autocomplete="off" [attr.maxlength]="c === 'nombre' ? 120 : 200" [placeholder]="c === 'whatsapp' ? '10 dígitos' : c === 'nombre' ? 'Opcional' : ''"
                               [value]="f.texto[c]" [disabled]="guardando()" (input)="cambiar(f.p.codigo, c, $any($event.target).value)" (blur)="revisar(f.p.codigo, c)"
                               [attr.aria-invalid]="errores()[id(f, c)] ? 'true' : null" [attr.aria-describedby]="errores()[id(f, c)] ? id(f, c) + '-e' : null" />
                        @if (errores()[id(f, c)]; as e) { <span class="cc-err" role="alert" [id]="id(f, c) + '-e'">{{ e }}</span> }
                      </div>
                    }
                    @if (propuestas(f).length) {
                      <div class="cc-kepler">
                        <span class="cc-d">En Kepler:</span>
                        @for (x of propuestas(f); track x.valor) {
                          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="guardando()" (click)="usar(f, x)"
                                  [attr.aria-label]="'Usar el ' + x.rotulo + ' de Kepler ' + x.valor + ' para ' + f.p.nombre">Usar {{ x.valor }}</button>
                        }
                      </div>
                    }
                    @if (rechazos()[f.p.codigo]; as r) { <p class="cc-err cc-rechazo" role="alert">{{ r }}</p> }
                  </div>
                }
              </form>
            }
            @if (d.sin_proveedor.pagos) {
              <p class="cc-d">{{ d.sin_proveedor.pagos === 1 ? '1 pago no es de un proveedor' : d.sin_proveedor.pagos + ' pagos no son de un proveedor' }}@if (d.sin_proveedor.beneficiarios.length) { ({{ d.sin_proveedor.beneficiarios.join(', ') }}) }: su contacto se escribe al avisar, en su renglón.</p>
            }
          </div>
        }
      </app-load-state>
      <ng-template #footer>
        <div class="cc-pie">
          <span class="cc-msg" [class.cc-err]="mensaje()?.mal" [class.cc-ok]="mensaje() && !mensaje()!.mal" role="status">{{ mensaje()?.texto }}</span>
          <app-descartar-cambios etiqueta="Cerrar" texto="Se pierde lo que escribiste." textoSeguir="Seguir escribiendo"
                                 [sucio]="editados().length > 0" [bloqueado]="guardando()" (cerrar)="visible.set(false)" />
          <button pButton type="submit" form="cc-form" [disabled]="!editados().length || guardando()" [loading]="guardando()">{{ textoGuardar() }}</button>
        </div>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    .cc-caja { container-type:inline-size; }
    .cc-res { margin:0 0 var(--sp-1); font-size:var(--fs-lg); font-weight:600; color:var(--text-main); }
    .cc-d { color:var(--text-muted); font-size:var(--fs-sm); }
    p.cc-d { margin:0 0 var(--sp-3); }
    .cc-aviso { margin:0 0 var(--sp-3); color:var(--warn-soft-fg); font-size:var(--fs-sm); }
    .cc-cab, .cc-fila { display:grid; grid-template-columns:minmax(0, 1.2fr) minmax(0, 1.3fr) minmax(0, .8fr) minmax(0, 1fr); gap:var(--sp-1) var(--sp-3); }
    .cc-cab { padding:0 0 var(--sp-1); font-size:var(--fs-xs); font-weight:600; color:var(--text-muted); }
    .cc-fila { padding:var(--sp-2) 0; border-top:1px solid var(--border-color); align-items:start; }
    .cc-quien { padding-top:var(--sp-1); overflow-wrap:anywhere; }
    .cc-quien .cc-d { display:block; }
    .cc-campo { min-width:0; }
    .cc-campo input { width:100%; }
    .cc-rot { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
    .cc-kepler { grid-column:2 / -1; display:flex; flex-wrap:wrap; align-items:center; gap:0 var(--sp-2); }
    .cc-err { color:var(--bad-fg); font-size:var(--fs-sm); }
    .cc-campo .cc-err { display:block; margin-top:var(--sp-1); }
    .cc-rechazo { grid-column:1 / -1; margin:0; }
    .cc-ok { color:var(--ok-fg); font-size:var(--fs-sm); }
    .cc-pie { display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:var(--sp-2); width:100%; }
    .cc-msg { flex:1 1 12rem; text-align:left; }
    @container (max-width: 44rem) {
      .cc-cab { display:none; }
      .cc-fila { grid-template-columns:minmax(0, 1fr); gap:var(--sp-2); padding:var(--sp-3) 0; }
      .cc-quien { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 var(--sp-2); }
      .cc-kepler { grid-column:auto; }
      .cc-rot { position:static; width:auto; height:auto; clip-path:none; display:block; margin-bottom:var(--sp-1); font-size:var(--fs-sm); font-weight:600; }
    }
    @media (pointer: coarse) {
      .cc-campo input, .cc-kepler button { min-height:var(--tap-min); }
      /* «Cerrar» lo pinta otra pieza: el alto le llega por el token de PrimeNG, que sí se hereda. */
      .cc-pie { --p-button-padding-y:0.8125rem; }
    }
  `],
})
export class ContactosCobranzaDialogComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = `${environment.apiUrl}/finance/payment-contacts`;

  /** Se guardó al menos un contacto. */
  readonly guardado = output<void>();

  readonly campos = CAMPOS_CONTACTO;
  readonly rotulo = ROTULO;
  readonly visible = signal(false);
  readonly titulo = signal('');
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly dia = signal<ContactosDelDia | null>(null);
  readonly filas = signal<Fila[]>([]);
  readonly errores = signal<Record<string, string>>({});
  readonly rechazos = signal<Record<string, string>>({});
  readonly guardando = signal(false);
  readonly mensaje = signal<{ texto: string; mal: boolean } | null>(null);
  private readonly salida = viewChild(DescartarCambiosComponent);
  private fecha = '';

  /** Lo que cambió contra lo guardado: sólo eso se manda. */
  readonly editados = computed<ContactoEditado[]>(() => this.filas().flatMap((f) => {
    const antes = textosDe(f.p.contacto);
    const cambios = CAMPOS_CONTACTO.filter((c) => f.texto[c].trim() !== antes[c]);
    return cambios.length ? [{ codigo: f.p.codigo, ...Object.fromEntries(cambios.map((c) => [c, f.texto[c].trim() || null])) }] : [];
  }));
  readonly bloqueado = computed(() => { const n = this.editados().length; return this.guardando() || n > 0; });
  readonly resumen = computed(() => resumenDeContactos(this.filas().map((f) => f.p)));
  readonly hayPropuestas = computed(() => this.filas().some((f) => this.propuestas(f).length > 0));
  readonly textoGuardar = computed(() => {
    const n = this.editados().length;
    return n === 0 ? 'Guardar' : n === 1 ? 'Guardar 1 contacto' : `Guardar ${n} contactos`;
  });

  abrir(fecha: string, titulo: string): void {
    this.fecha = fecha;
    this.titulo.set(titulo);
    this.visible.set(true);
    this.cargar();
  }

  cargar(): void {
    const fecha = this.fecha;
    this.cargando.set(true);
    this.error.set(null);
    this.dia.set(null);
    this.filas.set([]);
    this.limpiar();
    this.http.get<ContactosDelDia>(`${this.base}/${encodeURIComponent(fecha)}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        if (fecha !== this.fecha) return; // se abrió otro día mientras tanto
        this.dia.set(d);
        this.filas.set(d.proveedores.map((p) => ({ p, texto: textosDe(p.contacto) })));
        this.cargando.set(false);
        // Con teclado se empieza a escribir de una vez; en táctil no, para no abrir el teclado encima de la lista.
        if (this.filas().length && globalThis.matchMedia?.('(pointer: fine)').matches) this.enfocar(this.id(this.filas()[0], 'email'));
      },
      error: (e) => {
        if (fecha !== this.fecha) return;
        this.cargando.set(false);
        this.error.set(motivoHttp(e, 'cargar los contactos'));
      },
    });
  }

  id(f: Fila, c: CampoContacto): string { return `cc-${c}-${f.p.codigo.replace(/[^\w-]/g, '_')}`; }

  /** Lo de Kepler que todavía no está escrito en su campo. */
  propuestas(f: Fila): Propuesta[] {
    const xs: Propuesta[] = [];
    if (f.p.kepler.correo && !f.texto.email.trim()) xs.push({ campo: 'email', valor: f.p.kepler.correo, rotulo: 'correo' });
    if (!f.texto.whatsapp.trim()) for (const t of f.p.kepler.telefonos) xs.push({ campo: 'whatsapp', valor: whatsappLegible(t), rotulo: 'teléfono' });
    return xs;
  }

  usar(f: Fila, x: Propuesta): void {
    this.cambiar(f.p.codigo, x.campo, x.valor);
    this.enfocar(this.id(f, x.campo)); // el botón desaparece: el foco sigue en el dato que se acaba de poner
  }

  cambiar(codigo: string, campo: CampoContacto, valor: string): void {
    this.filas.update((xs) => xs.map((f) => (f.p.codigo === codigo ? { ...f, texto: { ...f.texto, [campo]: valor } } : f)));
    this.mensaje.set(null);
    const f = this.filas().find((x) => x.p.codigo === codigo);
    if (f && this.errores()[this.id(f, campo)]) this.errores.update((e) => sin(e, this.id(f, campo)));
    if (this.rechazos()[codigo]) this.rechazos.update((r) => sin(r, codigo));
  }

  /** Al salir del campo se dice qué tiene mal, con el mismo texto que daría el servidor. */
  revisar(codigo: string, campo: CampoContacto): boolean {
    const f = this.filas().find((x) => x.p.codigo === codigo);
    if (!f) return true;
    const r = validarCampoContacto(campo, f.texto[campo]);
    const k = this.id(f, campo);
    this.errores.update((e) => ('error' in r ? { ...e, [k]: r.error } : sin(e, k)));
    return !('error' in r);
  }

  guardar(): void {
    const contactos = this.editados();
    if (!contactos.length || this.guardando()) return;
    let primero: string | null = null;
    for (const c of contactos) {
      const f = this.filas().find((x) => x.p.codigo === c.codigo);
      for (const campo of CAMPOS_CONTACTO) if (f && c[campo] !== undefined && !this.revisar(c.codigo, campo)) primero ??= this.id(f, campo);
    }
    if (primero) {
      this.mensaje.set({ texto: 'Corrige los campos marcados para guardar.', mal: true });
      this.enfocar(primero);
      return;
    }
    this.guardando.set(true);
    this.mensaje.set(null);
    this.http.put<ContactosGuardados>(this.base, { contactos }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.guardando.set(false);
        const listos = new Map(r.guardados.map((g) => [g.codigo, g.contacto]));
        this.filas.update((xs) => xs.map((f) => {
          const c = listos.get(f.p.codigo);
          return c ? { p: { ...f.p, contacto: c }, texto: textosDe(c) } : f;
        }));
        this.rechazos.set(Object.fromEntries(r.fallidos.map((x) => [x.codigo, x.motivo])));
        const n = r.guardados.length;
        const bien = n === 1 ? 'Se guardó 1 contacto.' : `Se guardaron ${n} contactos.`;
        const mal = r.fallidos.length;
        this.mensaje.set(mal
          ? { texto: `${n ? bien + ' ' : ''}${mal === 1 ? '1 no se guardó' : `${mal} no se guardaron`}: revisa los marcados.`, mal: true }
          : { texto: bien, mal: false });
        if (n) this.guardado.emit();
      },
      error: (e) => {
        this.guardando.set(false);
        this.mensaje.set({ texto: `${motivoHttp(e, 'guardar los contactos')} Lo que escribiste sigue aquí.`, mal: true });
      },
    });
  }

  /**
   * ⛔ El Escape no se ata a `[closeOnEscape]`: PrimeNG lo lee una sola vez, al abrir, y con cambios cerraba igual (visto en
   * la prueba visual de 2026-12-15). Con cambios pregunta `app-descartar-cambios`; él sólo atiende el Escape con el foco
   * dentro de la ventana, y al tocar un texto el foco se va a la página: ese caso se le pasa desde aquí.
   */
  @HostListener('document:keydown.escape', ['$event'])
  alEscape(ev: Event): void {
    if (!this.visible() || this.guardando() || ev.defaultPrevented) return;
    if (!this.bloqueado()) this.visible.set(false);
    else if (!(ev.target instanceof Element && ev.target.closest('.p-dialog'))) this.salida()?.pedir();
  }

  @HostListener('window:beforeunload', ['$event'])
  alSalir(ev: BeforeUnloadEvent): void {
    if (this.visible() && this.editados().length) ev.preventDefault();
  }

  private limpiar(): void {
    this.errores.set({});
    this.rechazos.set({});
    this.mensaje.set(null);
  }

  private enfocar(id: string): void {
    setTimeout(() => document.getElementById(id)?.focus());
  }
}

function sin(o: Record<string, string>, k: string): Record<string, string> {
  const { [k]: _, ...resto } = o;
  return resto;
}
