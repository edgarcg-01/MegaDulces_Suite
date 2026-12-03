import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import type { HrCasilleroDto, HrDocumentoDto, HrExpedientePersonaDto } from '@megadulces/contracts';

import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { RhService } from '../../rh/rh.service';

/** El límite del servidor (`MAX_DOCUMENTO_BYTES`): se avisa ANTES de subir 10 MB que se van a rechazar. */
export const MAX_BYTES = 10 * 1024 * 1024;
const TIPOS_OK = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

/** Un renglón por casillero: el vigente más nuevo (si hay) y cuántos vigentes tiene. Pura, para probarla. */
export function filasDelExpediente(casilleros: readonly HrCasilleroDto[], documentos: readonly HrDocumentoDto[]) {
  const vig = documentos.filter((d) => d.vigente);
  return casilleros.map((c) => {
    const suyos = vig.filter((d) => d.slot === c.key);
    return { casillero: c, doc: suyos[0] ?? null, cuantos: suyos.length };
  });
}

/** ¿Se puede subir este archivo? null = sí; si no, el porqué (lo mismo que diría el servidor, sin gastar la subida). */
export function problemaDelArchivo(f: { size: number; type: string }): string | null {
  if (!f.size) return 'El archivo está vacío.';
  if (f.size > MAX_BYTES) return 'Pesa más de 10 MB.';
  if (f.type && !TIPOS_OK.includes(f.type)) return 'Sólo PDF o imagen (JPG, PNG, WEBP, HEIC).';
  return null;
}

/**
 * `[AU.45]` La pestaña «Expediente» de la ficha en Personas: los 12 documentos de la persona (los mismos casilleros
 * que Reclutamiento), cuáles faltan, verlos, subirlos y retirar el equivocado (con motivo; no se borra).
 *
 * Las cinco preguntas (`diseno` §0b):
 *  1. Qué ve, en orden: cuántos obligatorios tiene de 9; luego los 12 casilleros (primero los obligatorios), cada uno
 *     con su archivo o «falta».
 *  2. Qué no: el historial de retirados (viven en su Historia), montos o nómina (no son de esta pestaña).
 *  3. Acceso: un clic abre el archivo (URL firmada de 10 min); subir es un clic + elegir archivo.
 *  4. Ligada a: Reclutamiento (mismo catálogo). Hoy NO hereda lo que la persona entregó como candidata: no hay liga
 *     candidato → cuenta (decisión pendiente).
 *  5. Le toca: sólo a quien tiene la llave del expediente (`HR_EXPEDIENTE_VER`); subir y retirar, `HR_EXPEDIENTE_GESTIONAR`.
 */
@Component({
  selector: 'app-persona-expediente',
  standalone: true,
  imports: [FormsModule, ButtonModule, InputTextModule, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pe">
      <p class="pe-lock"><i class="pi pi-lock" aria-hidden="true"></i>
        Datos personales. Sólo los ve quien tiene el permiso del expediente; cada documento abierto se firma por 10 minutos.</p>

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="6" (retry)="cargar()">
        @if (datos(); as d) {
          <header class="pe-h">
            <h3>Documentos</h3>
            <span class="pe-cnt" [class.pe-cnt-ok]="!d.faltantes.length">
              <b>{{ 9 - d.faltantes.length }}</b> de 9 obligatorios
            </span>
          </header>

          @if (aviso()) { <p class="pe-aviso" role="alert">{{ aviso() }}</p> }

          <ul class="pe-lista">
            @for (f of filas(); track f.casillero.key) {
              <li class="pe-fila" [class.pe-falta]="!f.doc && f.casillero.obligatorio">
                <div class="pe-c">
                  <span class="pe-nom">{{ f.casillero.label }}</span>
                  @if (f.doc) {
                    <span class="pe-sub">{{ f.doc.file_name }} · {{ fecha(f.doc.recibido_en) }}@if (f.cuantos > 1) { · {{ f.cuantos }} archivos }</span>
                  } @else {
                    <span class="pe-sub">{{ f.casillero.obligatorio ? 'Falta' : 'Opcional' }}</span>
                  }
                </div>
                <div class="pe-acc">
                  @if (f.doc?.url) {
                    <a class="pe-link" [href]="f.doc!.url" target="_blank" rel="noopener">Ver</a>
                  }
                  @if (puedeGestionar()) {
                    <label class="pe-link pe-subir" [class.pe-ocupado]="subiendo() === f.casillero.key">
                      {{ subiendo() === f.casillero.key ? 'Subiendo…' : (f.doc ? 'Reemplazar' : 'Subir') }}
                      <input type="file" accept="application/pdf,image/*" class="pe-file" [disabled]="!!subiendo()"
                             (change)="elegir(f.casillero.key, $event)" [attr.aria-label]="'Subir ' + f.casillero.label" />
                    </label>
                    @if (f.doc) {
                      <button type="button" class="pe-link pe-retirar" (click)="abrirRetiro(f.doc!.llave)">Retirar</button>
                    }
                  }
                </div>
                @if (retirando() === f.doc?.llave) {
                  <div class="pe-ret">
                    <label class="pe-sub" [attr.for]="'pe-mot-' + f.casillero.key">Por qué se retira (queda en su Historia)</label>
                    <input pInputText [id]="'pe-mot-' + f.casillero.key" [(ngModel)]="motivo" maxlength="300"
                           placeholder="Por ejemplo: es de otra persona" />
                    <span class="pe-acc">
                      <button pButton type="button" class="p-button-sm p-button-text" (click)="retirando.set(null)"><span class="p-button-label">Cancelar</span></button>
                      <button pButton type="button" class="p-button-sm p-button-danger" [disabled]="motivo.trim().length < 5"
                              (click)="retirar(f.doc!.llave)"><span class="p-button-label">Retirar</span></button>
                    </span>
                  </div>
                }
              </li>
            }
          </ul>
          <p class="pe-sub">PDF o imagen, hasta 10 MB. Retirar no borra el archivo: deja de contar y queda el motivo.
            Lo que la persona entregó como candidata en Reclutamiento todavía no se trae aquí.</p>
        }
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .pe { display: flex; flex-direction: column; gap: var(--sp-3); }
    .pe-lock { display: flex; gap: var(--sp-2); align-items: center; margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm);
               background: var(--surface-2); color: var(--fg-2); font-size: var(--fs-xs); }
    .pe-h { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-2); }
    .pe-h h3 { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); }
    .pe-cnt { font-size: var(--fs-xs); color: var(--warn-soft-fg); }
    .pe-cnt b { font-variant-numeric: tabular-nums; }
    .pe-cnt-ok { color: var(--ok-soft-fg); }
    .pe-aviso { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm); background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-size: var(--fs-xs); }
    .pe-lista { list-style: none; margin: 0; padding: 0; border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .pe-fila { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--sp-2);
               padding: var(--sp-2) var(--sp-3); border-bottom: 1px solid var(--border-color); }
    .pe-fila:last-child { border-bottom: 0; }
    .pe-falta .pe-nom::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--warn-soft-fg); margin-right: var(--sp-2); vertical-align: middle; }
    .pe-c { display: flex; flex-direction: column; min-width: 0; }
    .pe-nom { font-weight: var(--fw-medium); }
    .pe-sub { font-size: var(--fs-xs); color: var(--fg-2); overflow-wrap: anywhere; }
    .pe-acc { display: inline-flex; align-items: center; gap: var(--sp-3); }
    .pe-link { all: unset; cursor: pointer; color: var(--action); font-weight: var(--fw-bold); font-size: var(--fs-xs); }
    .pe-link:focus-visible, .pe-subir:focus-within { outline: 2px solid var(--action); outline-offset: 2px; border-radius: 4px; }
    .pe-retirar { color: var(--bad-soft-fg); }
    .pe-subir { position: relative; }
    .pe-file { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
    .pe-ocupado { opacity: .6; pointer-events: none; }
    .pe-ret { flex-basis: 100%; display: flex; flex-direction: column; gap: var(--sp-1); }
  `],
})
export class PersonaExpedienteComponent {
  private readonly rh = inject(RhService);
  private readonly perms = inject(PermissionsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly userId = input.required<string>();
  /** Subir y retirar: la MISMA llave que exige el servidor. */
  readonly puedeGestionar = this.perms.has$(Permission.HR_EXPEDIENTE_GESTIONAR);

  readonly datos = signal<HrExpedientePersonaDto | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly subiendo = signal<string | null>(null);
  readonly retirando = signal<string | null>(null);
  motivo = '';

  /** Primero los obligatorios, luego los opcionales; el orden del catálogo dentro de cada grupo. */
  readonly filas = computed(() => {
    const d = this.datos();
    if (!d) return [];
    const cas = [...d.casilleros].sort((a, b) => Number(b.obligatorio) - Number(a.obligatorio));
    return filasDelExpediente(cas, d.documentos);
  });

  constructor() {
    effect(() => {
      const id = this.userId();
      if (id) this.cargar();
    });
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.rh.expedienteDePersona(this.userId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.datos.set(d); this.cargando.set(false); },
      error: (e) => {
        this.error.set(e?.status === 403 ? 'Ver el expediente pide su propio permiso (el de los datos personales).' : (e?.error?.message ?? 'No se pudo leer el expediente.'));
        this.cargando.set(false);
      },
    });
  }

  elegir(slot: string, ev: Event): void {
    const el = ev.target as HTMLInputElement;
    const f = el.files?.[0];
    el.value = '';
    if (!f) return;
    const malo = problemaDelArchivo(f);
    if (malo) { this.aviso.set(`${f.name}: ${malo}`); return; }
    this.aviso.set(null);
    this.subiendo.set(slot);
    const lector = new FileReader();
    lector.onerror = () => { this.subiendo.set(null); this.aviso.set(`No se pudo leer ${f.name}.`); };
    lector.onload = () => {
      // El data URI COMPLETO (data:<tipo>;base64,…): el servidor lo exige así (`validarAdjunto`) y revisa que la firma
      // del archivo coincida con el tipo declarado.
      const dataUri = String(lector.result ?? '');
      this.rh.subirAlExpediente(this.userId(), { slot, file_name: f.name, file_base64: dataUri })
        .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: (d) => { this.datos.set(d); this.subiendo.set(null); },
          error: (e) => { this.subiendo.set(null); this.aviso.set(e?.error?.message ?? 'No se pudo subir el documento.'); },
        });
    };
    lector.readAsDataURL(f);
  }

  abrirRetiro(llave: string): void {
    this.motivo = '';
    this.retirando.set(llave);
  }

  retirar(llave: string): void {
    this.rh.retirarDelExpediente(this.userId(), llave, this.motivo.trim()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.datos.set(d); this.retirando.set(null); this.aviso.set(null); },
      error: (e) => this.aviso.set(e?.error?.message ?? 'No se pudo retirar el documento.'),
    });
  }

  fecha(iso: string | null): string {
    return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '';
  }
}
