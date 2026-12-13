import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of, catchError, map } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FileUploadModule } from 'primeng/fileupload';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import {
  FORMAS_PAGO, MAX_ARCHIVO_GASTO_BYTES, MAX_ARCHIVO_GASTO_MB, MOTIVO_EDICION_MINIMO,
  cambiosDelVale, detallesDePago, esSolicitudDeNomina, exigeDetalle, faltaMotivoDeEdicion, faltaParaMandar,
  formaPago, unirDetallesDePago,
  type EdicionDeVale, type FormaPago, type ResultadoDeEdicion,
} from '@megadulces/contracts';
import {
  ComprobacionesService, ROLES_COMPROBANTE, ROLES_EVIDENCIA,
  type ProofFile, type ProofFileRole, type ValeGasto,
} from '../comprobaciones.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { money } from '../../../shared/util';
import { parseLocalDate } from '../../../core/utils/mx-date';

/** Un archivo nuevo, elegido en el diálogo. `subido` se llena al subirlo: si guardar falla, no se re-sube. */
interface Nuevo { clave: string; nombre: string; dataUri: string; subido: ProofFile | null; }

/** Lo que el diálogo necesita del vale. */
export type ValeAEditar = Pick<ValeGasto,
  'id' | 'folio_solicitud' | 'proveedor' | 'importe' | 'fecha_gasto' | 'sucursal' | 'comentarios' | 'forma_pago' | 'forma_pago_detalle' | 'files'>;

/**
 * `[GX.116]` **Editar un vale mientras nadie lo aprueba — con su porqué.**
 *
 * Lo abre Mis gastos desde el panel del vale, sólo para su dueño y sólo en «Espera firma» (la regla es del contrato y
 * la vuelve a aplicar el servidor). Se corrige lo que aportó la persona: el concepto, la forma de pago, su dato y los
 * archivos. Lo que viene de la solicitud de Kepler (importe, proveedor, fecha, sucursal) se muestra fijo y se dice
 * dónde se corrige.
 *
 * El botón usa la MISMA compuerta que la captura (`faltaParaMandar`): editar no deja un vale que la captura no habría
 * aceptado. Viajan sólo los campos que cambiaron. Cancelar con algo escrito pregunta antes de descartar.
 */
@Component({
  selector: 'app-editar-vale-dialog',
  standalone: true,
  imports: [DatePipe, FormsModule, ButtonModule, DialogModule, FileUploadModule, SelectModule, TextareaModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Sin cierre implícito: Esc o la X tirando lo ya corregido es la pérdida silenciosa que DESIGN.md §8 prohíbe. -->
    <p-dialog [visible]="open()" [modal]="true" [closable]="false" [closeOnEscape]="false" [draggable]="false"
              [style]="{ width: '34rem', maxWidth: '95vw' }" header="Editar vale">
      @if (vale(); as v) {
        <div class="ev-form">
          <p class="ev-vale">
            <span class="ev-mono">{{ v.folio_solicitud || 'Sin folio' }}</span>
            · {{ v.proveedor || 'Sin proveedor' }} · <span class="ev-mono">{{ money(v.importe) }}</span>
          </p>
          <p class="ev-hint">Mientras nadie lo apruebe puedes corregir lo que tú aportaste. Cada corrección queda en el historial del vale.</p>

          <div class="ev-f">
            <label class="ev-lbl" for="ev-concepto">Concepto <b class="ev-req" aria-hidden="true">*</b><span class="sr-only">(obligatorio)</span></label>
            <textarea pTextarea id="ev-concepto" [ngModel]="concepto()" (ngModelChange)="concepto.set($event)" rows="2" class="ev-txt"
                      autocomplete="off" placeholder="En una frase, qué se compró o para qué fue"></textarea>
          </div>

          <div class="ev-f">
            <label class="ev-lbl" for="ev-forma">Forma de pago <b class="ev-req" aria-hidden="true">*</b><span class="sr-only">(obligatorio)</span></label>
            <p-select inputId="ev-forma" [options]="formas" optionLabel="label" optionValue="id" [ngModel]="forma()"
                      (ngModelChange)="forma.set($event)" placeholder="Elige cómo se pagó" appendTo="body" styleClass="ev-sel" />
          </div>

          @if (formaSel()?.detalle_label; as etiqueta) {
            <div class="ev-f">
              <label class="ev-lbl" for="ev-detalle">{{ etiqueta }} <b class="ev-req" aria-hidden="true">*</b><span class="sr-only">(obligatorio)</span></label>
              <!-- Un renglón por pago (GX.74): un gasto se pudo pagar con dos tarjetas o en dos transferencias. -->
              <textarea pTextarea id="ev-detalle" [ngModel]="detalle()" (ngModelChange)="detalle.set($event)" rows="1" class="ev-txt"
                        autocomplete="off" [attr.inputmode]="formaSel()?.detalle_solo_digitos ? 'numeric' : null"
                        [placeholder]="formaSel()?.detalle_ejemplo || ''"></textarea>
              <em class="ev-hint">Si fueron varios pagos, uno por renglón.</em>
            </div>
          }

          <div class="ev-f">
            <span class="ev-lbl">Archivos</span>
            @if (archivos().length || nuevos().length) {
              <ul class="ev-lista">
                @for (f of archivos(); track f.url) {
                  <li>
                    <i class="pi pi-paperclip" aria-hidden="true"></i>
                    <a class="ev-nom" [href]="f.url" target="_blank" rel="noopener">{{ nombreDe(f) }}</a>
                    @if (f.role === 'adicional') {
                      <!-- La evidencia adicional se sumó con su porqué, y la pudo sumar quien aprueba: no se quita aquí. -->
                      <span class="ev-fijo">Evidencia adicional</span>
                    } @else {
                      <button type="button" class="ev-quitar" [disabled]="saving()" (click)="quitar(f.url)"
                              [attr.aria-label]="'Quitar ' + nombreDe(f)"><i class="pi pi-times" aria-hidden="true"></i></button>
                    }
                  </li>
                }
                @for (n of nuevos(); track n.clave) {
                  <li>
                    <i class="pi pi-plus-circle" aria-hidden="true"></i>
                    <span class="ev-nom">{{ n.nombre }} <span class="ev-nuevo">nuevo</span></span>
                    <button type="button" class="ev-quitar" [disabled]="saving()" (click)="quitarNuevo(n.clave)"
                            [attr.aria-label]="'Quitar ' + n.nombre"><i class="pi pi-times" aria-hidden="true"></i></button>
                  </li>
                }
              </ul>
            } @else {
              <p class="ev-hint">Sin archivos.</p>
            }
            @if (rolesLibres() > 0) {
              <p-fileupload mode="basic" [auto]="true" [customUpload]="true" [multiple]="true"
                            [maxFileSize]="maxArchivoBytes" chooseIcon="pi pi-plus" chooseLabel="Agregar archivo"
                            chooseStyleClass="p-button-sm p-button-outlined" [disabled]="saving()"
                            (onSelect)="onFilePicked($event)" />
            }
            <em class="ev-hint">Foto, PDF o cualquier documento · hasta {{ maxMb }} MB cada uno.</em>
          </div>

          <!-- Lo que no se edita: se muestra, y se dice dónde se corrige. -->
          <div class="ev-fijos">
            <b>No se edita aquí — viene de la solicitud en Kepler:</b>
            importe <span class="ev-mono">{{ money(v.importe) }}</span> · proveedor {{ v.proveedor || 'sin proveedor' }}
            @if (v.fecha_gasto) { · fecha <span class="ev-mono">{{ diaLocal(v.fecha_gasto) | date: 'dd/MM/yy' }}</span> }.
            <br>Si alguno está mal, corrígelo en Kepler, o borra este vale y vuelve a capturarlo.
          </div>

          <div class="ev-f">
            <label class="ev-lbl" for="ev-motivo">¿Por qué lo corriges? <b class="ev-req" aria-hidden="true">*</b><span class="sr-only">(obligatorio)</span>
              <span class="ev-cuenta">{{ motivo().trim().length }} de {{ minimo }} letras mínimo</span></label>
            <textarea pTextarea id="ev-motivo" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" rows="2" class="ev-txt"
                      autocomplete="off" placeholder="Ej. me equivoqué en la forma de pago"></textarea>
          </div>

          @if (error()) { <div class="ev-err" role="alert">{{ error() }}</div> }
        </div>
      }

      <ng-template #footer>
        @if (confirmClose()) {
          <span class="ev-confirm">Hay cambios sin guardar. ¿Descartarlos?</span>
          <button pButton type="button" text (click)="confirmClose.set(false)"><span class="p-button-label">Seguir</span></button>
          <button pButton type="button" severity="danger" text (click)="descartar()"><span class="p-button-label">Descartar</span></button>
        } @else {
          <button pButton type="button" text [disabled]="saving()" (click)="pedirCerrar()"><span class="p-button-label">Cancelar</span></button>
          <!-- Poka-yoke: deshabilitado mientras falte algo, y lo que falta en el title. -->
          <button pButton type="button" [loading]="saving()" [disabled]="!!falta() || saving()" (click)="guardar()"
                  [title]="falta() || 'Guardar cambios'">
            <span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span>
            <span class="p-button-label">Guardar cambios</span></button>
        }
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .ev-form { display: flex; flex-direction: column; gap: var(--sp-3); }
    .ev-vale { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .ev-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .ev-hint { margin: 0; font-size: var(--fs-xs); color: var(--fg-3); font-style: normal; }
    .ev-f { display: flex; flex-direction: column; gap: var(--sp-1); }
    .ev-lbl { display: flex; align-items: baseline; gap: var(--sp-1); font-size: var(--fs-micro);
      font-weight: var(--fw-medium); text-transform: uppercase; letter-spacing: .06em; color: var(--fg-3); }
    .ev-cuenta { margin-left: auto; text-transform: none; letter-spacing: 0; font-variant-numeric: tabular-nums; }
    .ev-req { color: var(--bad-fg); }
    .ev-txt { width: 100%; font-size: var(--fs-sm); }
    :host ::ng-deep .ev-sel { width: 100%; }
    .ev-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .ev-lista li { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--fg-1); }
    .ev-nom { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-1); }
    .ev-nuevo { font-size: var(--fs-xs); color: var(--fg-3); }
    .ev-fijo { font-size: var(--fs-xs); color: var(--fg-3); }
    .ev-quitar { display: inline-flex; align-items: center; justify-content: center;
      min-width: var(--tap-min, 2rem); min-height: var(--tap-min, 2rem); border: 0; background: none;
      color: var(--fg-3); cursor: pointer; border-radius: var(--r-sm); }
    .ev-quitar:hover { color: var(--bad-fg); }
    .ev-quitar:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ev-fijos { padding: var(--sp-2) var(--sp-3); font-size: var(--fs-xs); color: var(--fg-2);
      border: 1px dashed var(--border-color); border-radius: var(--r-sm); }
    .ev-confirm { margin-right: auto; font-size: var(--fs-sm); color: var(--fg-2); }
    .ev-err { padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm); color: var(--bad-fg);
      border: 1px solid var(--bad-border, var(--border-color)); border-radius: var(--r-sm); }
  `],
})
export class EditarValeDialogComponent {
  private readonly svc = inject(ComprobacionesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly open = model(false);
  /** El vale que se corrige. `null` = no hay nada que mostrar. */
  readonly vale = input<ValeAEditar | null>(null);
  /** Se guardó: viaja lo que contestó el servidor (cuántas ediciones lleva) para que la página recargue. */
  readonly editado = output<ResultadoDeEdicion>();

  /** Copia del catálogo: `p-select` pide un arreglo mutable y el del contrato es `readonly` (TS4104 en la plantilla). */
  readonly formas: FormaPago[] = [...FORMAS_PAGO];
  readonly minimo = MOTIVO_EDICION_MINIMO;
  readonly maxArchivoBytes = MAX_ARCHIVO_GASTO_BYTES;
  readonly maxMb = MAX_ARCHIVO_GASTO_MB;
  readonly money = money;
  /** La fecha del gasto llega como ISO a medianoche UTC: se lee como día local, igual que el vale. */
  diaLocal(iso: string | null | undefined): Date | null { return parseLocalDate(iso); }

  readonly concepto = signal('');
  readonly forma = signal<string | null>(null);
  readonly detalle = signal('');
  /** Los archivos que se quedan (los que ya tenía, menos los quitados). */
  readonly archivos = signal<ProofFile[]>([]);
  readonly nuevos = signal<Nuevo[]>([]);
  readonly motivo = signal('');
  readonly error = signal('');
  readonly saving = signal(false);
  readonly confirmClose = signal(false);
  private siguiente = 0;

  readonly formaSel = computed(() => formaPago(this.forma()) ?? null);

  /** El detalle como lo guardaría el servidor: un renglón por pago, y nada si la forma no lo pide. */
  private readonly detalleGuardado = computed<string | null>(() =>
    exigeDetalle(this.forma()) ? unirDetallesDePago(detallesDePago(this.detalle())) : null);

  /** Cuántos roles de archivo quedan libres para lo nuevo (comprobante primero, luego evidencia). */
  readonly rolesLibres = computed(() => this.rolesDisponibles().length - this.nuevos().length);
  private readonly rolesDisponibles = computed<ProofFileRole[]>(() => {
    const usados = new Set(this.archivos().map((f) => String(f.role)));
    return [...ROLES_COMPROBANTE, ...ROLES_EVIDENCIA].filter((r) => !usados.has(r));
  });

  /** Lo que cambió contra el vale guardado, con la MISMA función que usa el servidor para el historial. */
  readonly cambios = computed(() => {
    const v = this.vale();
    if (!v) return [];
    const placeholders = this.nuevos().map((n) => ({ url: `nuevo:${n.clave}`, role: 'comprobante' }));
    return cambiosDelVale(
      { comentarios: v.comentarios, forma_pago: v.forma_pago, forma_pago_detalle: v.forma_pago_detalle, files: v.files },
      { comentarios: this.concepto(), forma_pago: this.forma(), forma_pago_detalle: this.detalleGuardado(),
        files: [...this.archivos(), ...placeholders] },
    );
  });

  /**
   * Lo que falta para poder guardar, en el orden en que se lee el formulario. Es la misma regla del servidor: lo que
   * la pantalla deja pasar, el servidor no lo rechaza por esto.
   */
  readonly falta = computed<string | null>(() => {
    const v = this.vale();
    if (!v) return 'No hay vale.';
    const archivos = [...this.archivos(), ...this.nuevos().map((n) => ({ url: n.nombre, role: 'comprobante_1' }))];
    const faltan = faltaParaMandar({
      forma_pago: this.forma(), forma_pago_detalle: this.detalleGuardado(), archivos, exige_evidencia: true,
      concepto: this.concepto(), es_nomina: esSolicitudDeNomina(v.proveedor),
    });
    if (faltan.length) return faltan[0].motivo;
    if (!this.cambios().length) return 'No cambiaste nada: el vale ya dice eso.';
    if (this.nuevos().some((n) => !n.subido && !n.dataUri)) return 'Todavía se está leyendo un archivo.';
    return faltaMotivoDeEdicion(this.motivo());
  });

  constructor() {
    // Al abrir OTRO vale (o el mismo, recargado), el formulario arranca de lo guardado.
    effect(() => { const v = this.vale(); this.reset(v); });
  }

  nombreDe(f: ProofFile): string {
    return String(f.name || '').trim() || String(f.role || 'archivo');
  }

  quitar(url: string): void { this.archivos.update((l) => l.filter((f) => f.url !== url)); }
  quitarNuevo(clave: string): void { this.nuevos.update((l) => l.filter((n) => n.clave !== clave)); }

  /** `p-fileupload` (modo básico) entrega los archivos en el evento. */
  onFilePicked(ev: { currentFiles?: File[] } | null): void {
    this.error.set('');
    for (const file of ev?.currentFiles ?? []) {
      if (this.rolesLibres() <= 0) { this.error.set('Ya no caben más archivos en este vale.'); break; }
      if (file.size > MAX_ARCHIVO_GASTO_BYTES) { this.error.set(`"${file.name}" supera ${MAX_ARCHIVO_GASTO_MB} MB.`); continue; }
      const clave = `n${this.siguiente++}`;
      // Se reserva el lugar ANTES de leer: el tope se cuenta bien aunque lleguen varios juntos.
      this.nuevos.update((l) => [...l, { clave, nombre: file.name, dataUri: '', subido: null }]);
      const reader = new FileReader();
      reader.onload = () => {
        const dataUri = String(reader.result || '');
        this.nuevos.update((l) => l.map((n) => (n.clave === clave ? { ...n, dataUri } : n)));
      };
      reader.onerror = () => { this.quitarNuevo(clave); this.error.set(`No se pudo leer "${file.name}".`); };
      reader.readAsDataURL(file);
    }
  }

  pedirCerrar(): void {
    if (this.cambios().length || this.motivo().trim()) { this.confirmClose.set(true); return; }
    this.cerrar();
  }
  descartar(): void { this.confirmClose.set(false); this.cerrar(); }
  private cerrar(): void { this.open.set(false); this.reset(this.vale()); }

  private reset(v: ValeAEditar | null): void {
    this.concepto.set(String(v?.comentarios ?? ''));
    this.forma.set(v?.forma_pago ?? null);
    this.detalle.set(detallesDePago(v?.forma_pago_detalle).join('\n'));
    this.archivos.set([...(v?.files ?? [])]);
    this.nuevos.set([]);
    this.motivo.set('');
    this.error.set(''); this.saving.set(false); this.confirmClose.set(false);
  }

  guardar(): void {
    const v = this.vale();
    if (!v || this.saving() || this.falta()) return;
    this.error.set('');
    this.saving.set(true); // síncrono, antes de esperar nada: el doble clic no guarda dos veces

    // Sube SÓLO lo nuevo que falta subir; cada uno en el primer rol libre. Uno que falla no tira a los demás, y los que
    // subieron no se re-suben al reintentar.
    const libres = [...this.rolesDisponibles()];
    const pendientes = this.nuevos().filter((n) => !n.subido);
    const yaSubidos = this.nuevos().filter((n) => n.subido).map((n) => String(n.subido?.role));
    const roles = libres.filter((r) => !yaSubidos.includes(r));
    if (!pendientes.length) { this.enviar(v.id); return; }
    forkJoin(pendientes.map((n, i) => this.svc.uploadFile(n.dataUri, roles[i]).pipe(
      map((f) => ({ clave: n.clave, f: { ...f, name: n.nombre } as ProofFile | null })),
      catchError(() => of({ clave: n.clave, f: null as ProofFile | null })),
    ))).pipe(takeUntilDestroyed(this.destroyRef)).subscribe((res) => {
      const ok = new Map(res.filter((x) => x.f).map((x) => [x.clave, x.f as ProofFile]));
      this.nuevos.update((l) => l.map((n) => (ok.has(n.clave) ? { ...n, subido: ok.get(n.clave) ?? null, dataUri: '' } : n)));
      const fallaron = res.length - ok.size;
      if (fallaron) {
        this.saving.set(false);
        this.error.set(`No se pudieron subir ${fallaron} archivo(s). Nada se guardó todavía: vuelve a intentar.`);
        return;
      }
      this.enviar(v.id);
    });
  }

  /** Manda sólo lo que cambió (el servidor rechaza lo que no se edita). */
  private enviar(id: string): void {
    const v = this.vale();
    if (!v) { this.saving.set(false); return; }
    const campos = new Set(this.cambios().map((c) => c.campo));
    const cuerpo: EdicionDeVale = { motivo: this.motivo().trim() };
    if (campos.has('comentarios')) cuerpo.comentarios = this.concepto().trim();
    if (campos.has('forma_pago') || campos.has('forma_pago_detalle')) {
      cuerpo.forma_pago = this.forma() ?? '';
      cuerpo.forma_pago_detalle = this.detalleGuardado();
    }
    if (campos.has('files')) {
      cuerpo.files = [...this.archivos(), ...this.nuevos().map((n) => n.subido as ProofFile)];
    }
    this.svc.editar(id, cuerpo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.saving.set(false); this.open.set(false); this.editado.emit(r); },
      error: (e) => { this.saving.set(false); this.error.set(motivoHttp(e, 'guardar los cambios')); },
    });
  }
}
