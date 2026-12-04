import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { ConfirmationService } from 'primeng/api';
import { firstValueFrom } from 'rxjs';
import type { CuentaDuplicada, DuplicadosDelPadron, HuellaDeCuentas } from '@megadulces/contracts';

import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { AdminService } from '../admin.service';
import { RhService } from '../../rh/rh.service';
import { escaparHtml, planDeUnificar, type PasoDeUnificar, type ResultadoDeUnificar } from './unificar-cuentas';
import { AuthService } from '../../../core/services/auth.service';

type Grupo = DuplicadosDelPadron['grupos'][number];

/**
 * `[AU.42]` «Por revisar» — la misma persona con 2+ cuentas vigentes, dentro de Personas.
 *
 * Las cinco preguntas (`diseno` §0b):
 *  1. Qué ve, en orden: primero donde VARIAS cuentas entraron (alguien decide); después donde entró una
 *     (la sugerida ya viene marcada). Por cuenta: usuario, perfil, relojes con su última checada, última entrada.
 *  2. Qué no: los grupos donde ninguna entró (sólo checan: otro plan) — se cuentan, no se listan.
 *  3. Acceso: abre plegado con su número; un clic por persona («Se queda») y una confirmación que dice
 *     exactamente qué va a pasar.
 *  4. Ligada a: RH › Relojes (pasar el reloj es el mismo «ligar») y al estado de la cuenta.
 *  5. Le toca: sí, a quien administra cuentas (USUARIOS_GESTIONAR); pasar un reloj pide además el permiso de relojes.
 *
 * ⛔ Es una SOSPECHA por nombre: nada se une solo. La lección de `[ID.36]` (fusión de sep-2026): la cuenta
 * que sobrevive la decide la huella, no la antigüedad — por eso aquí decide una persona.
 */
@Component({
  selector: 'app-personas-duplicados',
  standalone: true,
  imports: [CommonModule, ButtonModule, TableModule, LoadStateComponent, FreshnessPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pdup">
      <button type="button" class="pdup-h" (click)="abierto.set(!abierto())" [attr.aria-expanded]="abierto()"
              aria-controls="pdup-cuerpo">
        <i class="pi" [class.pi-chevron-right]="!abierto()" [class.pi-chevron-down]="abierto()" aria-hidden="true"></i>
        <span class="pdup-t">Por revisar: la misma persona con más de una cuenta</span>
        @if (datos(); as d) { <span class="pdup-n" [class.pdup-n-cero]="!d.grupos.length">{{ d.grupos.length }}</span> }
        <span class="pdup-sub">Elige cuál se queda; la otra se suspende después de pasarle su reloj.</span>
      </button>

      @if (abierto()) {
        <div id="pdup-cuerpo" class="pdup-b dt-scope">
          <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!cargando() && !error() && !(datos()?.grupos?.length)"
                          [skeletonRows]="4" emptyIcon="pi-check-circle" emptyTitle="Nadie con dos cuentas que hayan entrado"
                          [emptyHint]="(datos()?.sin_entrar ?? 0) + ' grupos más donde ninguna cuenta entró a la Suite: sólo checan, no se tocan aquí.'"
                          (retry)="cargar()">
            <div class="pdup-bar">
              <span class="pdup-cnt">{{ varias() }} donde varias entraron · {{ una() }} donde entró una · {{ datos()?.sin_entrar ?? 0 }} sin entrar (no se tocan)</span>
              <app-freshness-pill measures="data" [since]="datos()?.medido_at ?? null" label="Medido"></app-freshness-pill>
            </div>

            <p-table [value]="filas()" size="small" class="surf-table pdup-t2 dt-stack" [tableStyle]="{ 'min-width': '52rem' }"
                     dataKey="key" rowGroupMode="rowspan" groupRowsBy="grupo">
              <ng-template #header>
                <tr><th>Persona</th><th>Cuenta</th><th>Perfil de acceso</th><th>Reloj</th><th class="comm-num">Última entrada</th><th class="pdup-r">Decisión</th></tr>
              </ng-template>
              <ng-template #body let-f let-rowgroup="rowgroup" let-rowspan="rowspan">
                <tr [class.pdup-sep]="rowgroup">
                  @if (rowgroup) {
                    <td [attr.rowspan]="rowspan" class="pdup-per dt-id" data-label="Persona" role="cell">
                      <span class="pdup-nom">{{ f.g.nombre }}</span>
                      <span class="pdup-mot">{{ f.g.tipo === 'varias_entraron' ? 'las ' + f.g.cuentas.length + ' entraron' : 'entró una' }}
                        · {{ f.g.motivo === 'orden' ? 'mismo nombre, otro orden' : 'un nombre contiene al otro' }}</span>
                      @if (f.g.tipo === 'varias_entraron' && !huellas().has(f.g.nombre)) {
                        <button pButton type="button" class="p-button-sm p-button-text pdup-hb" [disabled]="midiendo() === f.g.nombre"
                                (click)="verHuella(f.g)">
                          <span class="pi pi-search" aria-hidden="true"></span>
                          <span class="p-button-label">{{ midiendo() === f.g.nombre ? 'Midiendo…' : 'Ver huella' }}</span>
                        </button>
                      }
                    </td>
                  }
                  <td class="mono" data-label="Cuenta" role="cell">&#64;{{ f.c.username }}
                    <!-- [AU.42] Lo que hizo cada cuenta: decide cuál se queda donde varias entraron (lección de [ID.36]). -->
                    @if (huellaDe(f.g.nombre, f.c.id); as h) {
                      <span class="pdup-huella">
                        {{ h.total | number }} {{ h.total === 1 ? 'fila' : 'filas' }} en {{ h.tablas_con_filas }} {{ h.tablas_con_filas === 1 ? 'tabla' : 'tablas' }}
                        @if (h.tablas.length) { · {{ resumenTablas(h.tablas) }} }
                      </span>
                    }
                  </td>
                  <td data-label="Perfil de acceso" role="cell"><span class="comm-code">{{ f.c.role_name || '—' }}</span></td>
                  <td data-label="Reloj" role="cell">
                    @if (!f.c.relojes.length) { <span class="pdup-falta">sin reloj</span> }
                    @for (r of f.c.relojes; track r.enrollment_id) {
                      <span class="pdup-reloj">{{ r.site_name || r.site_code }} · {{ r.person_code }}
                        <span class="pdup-falta">{{ r.ultima_checada ? '· checó ' + (r.ultima_checada | date: 'dd/MM/yy') : '· nunca checó' }}</span></span>
                    }
                  </td>
                  <td class="comm-num dt-num" data-label="Última entrada" role="cell">{{ f.c.last_login_at ? (f.c.last_login_at | date: 'dd/MM/yy') : 'nunca' }}</td>
                  <td class="pdup-r dt-actions" data-label="Decisión" role="cell">
                    @if (hecho().has(f.g.nombre)) {
                      <span class="pdup-ok">{{ hecho().get(f.g.nombre) === f.c.id ? 'Se quedó' : 'Suspendida' }}</span>
                    } @else if (f.g.sugerida === f.c.id) {
                      <button pButton type="button" class="p-button-sm" severity="contrast" [disabled]="ocupado()"
                              (click)="confirmar(f.g, f.c)"><span class="p-button-label">Se queda</span></button>
                    } @else if (f.g.tipo === 'varias_entraron') {
                      <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="ocupado()"
                              (click)="confirmar(f.g, f.c)"><span class="p-button-label">Se queda</span></button>
                    } @else {
                      <span class="pdup-falta">se suspende</span>
                    }
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </app-load-state>
        </div>
      }
    </section>
  `,
  styles: [`
    :host { display: block; }
    .pdup { border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); }
    .pdup-h { all: unset; box-sizing: border-box; width: 100%; cursor: pointer; display: flex; align-items: center; gap: var(--sp-2);
              flex-wrap: wrap; padding: var(--sp-3) var(--sp-4); }
    .pdup-h:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; border-radius: var(--r-md); }
    .pdup-h .pi { font-size: var(--fs-micro); color: var(--fg-2); }
    .pdup-t { font-weight: var(--fw-bold); font-size: var(--fs-sm); }
    .pdup-n { background: var(--warn-soft-bg); color: var(--warn-soft-fg); border-radius: var(--r-pill); padding: 0 var(--sp-2);
              font-size: var(--fs-xs); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; }
    .pdup-n-cero { background: var(--surface-2); color: var(--fg-2); }
    .pdup-sub { margin-left: auto; font-size: var(--fs-xs); color: var(--fg-2); }
    .pdup-b { border-top: 1px solid var(--border-color); }
    .pdup-bar { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-2); flex-wrap: wrap; padding: var(--sp-2) var(--sp-4); }
    .pdup-cnt { font-size: var(--fs-xs); color: var(--fg-2); }
    .pdup-t2 th { font-size: var(--fs-micro); text-transform: uppercase; letter-spacing: .06em; color: var(--fg-2); white-space: nowrap; }
    .pdup-t2 td { font-size: var(--fs-sm); vertical-align: middle; }
    .pdup-sep td { border-top: 1px solid var(--border-color); }
    .pdup-t2 tbody td.pdup-per { vertical-align: top; border-right: 1px solid var(--border-color); }
    .pdup-nom { display: block; font-weight: var(--fw-medium); }
    .pdup-mot { display: block; font-size: var(--fs-xs); color: var(--fg-2); }
    .pdup-reloj { display: block; white-space: nowrap; }
    .pdup-falta { color: var(--fg-2); font-style: italic; font-size: var(--fs-xs); }
    .pdup-r { text-align: right; white-space: nowrap; }
    .pdup-ok { color: var(--ok-soft-fg); font-size: var(--fs-xs); font-weight: var(--fw-bold); }
    .pdup-hb { margin-top: var(--sp-1); padding-left: 0; }
    .pdup-huella { display: block; font-family: inherit; font-size: var(--fs-xs); color: var(--fg-2); white-space: normal; max-width: 22rem; }
  `],
})
export class PersonasDuplicadosComponent {
  private readonly api = inject(AdminService);
  private readonly rh = inject(RhService);
  private readonly perms = inject(PermissionsService);
  /** Lo provee la página (admin-personas): el diálogo vive en su plantilla. */
  private readonly confirm = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);

  /** Algo se suspendió: la página recarga la lista y avisa. */
  @Output() cambio = new EventEmitter<string>();

  readonly abierto = signal(false);
  readonly datos = signal<DuplicadosDelPadron | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly ocupado = signal(false);
  /** Grupos ya resueltos en esta sesión: nombre → la cuenta que se quedó. */
  readonly hecho = signal<Map<string, string>>(new Map());

  private readonly puedeRelojes = this.perms.has$(Permission.HR_DEVICES_GESTIONAR);

  readonly varias = computed(() => (this.datos()?.grupos ?? []).filter((g) => g.tipo === 'varias_entraron').length);
  readonly una = computed(() => (this.datos()?.grupos ?? []).filter((g) => g.tipo === 'una_entro').length);
  /** Una fila por cuenta; `grupo` agrupa el rowspan. La sugerida primero dentro de su grupo. */
  readonly filas = computed(() =>
    (this.datos()?.grupos ?? []).flatMap((g, i) =>
      [...g.cuentas].sort((a, b) => Number(b.id === g.sugerida) - Number(a.id === g.sugerida) || String(b.last_login_at ?? '').localeCompare(String(a.last_login_at ?? '')))
        .map((c) => ({ key: `${i}-${c.id}`, grupo: i, g, c }))));

  constructor() {
    this.cargar();
  }

  /** `[AU.42]` Huellas medidas, por grupo (nombre) → por cuenta. Bajo demanda: recorre ~67 tablas. */
  readonly huellas = signal<Map<string, HuellaDeCuentas>>(new Map());
  readonly midiendo = signal<string | null>(null);

  verHuella(g: Grupo): void {
    this.midiendo.set(g.nombre);
    this.api.huella(g.cuentas.map((c) => c.id)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (h) => {
        this.huellas.update((m) => new Map(m).set(g.nombre, h));
        this.midiendo.set(null);
        if (h.sin_medir.length) {
          this.confirm.confirm({
            header: 'Huella incompleta', icon: 'pi pi-exclamation-triangle', rejectVisible: false, acceptLabel: 'Entendido',
            message: `No respondieron a tiempo ${h.sin_medir.length} de ${h.tablas_revisadas} tablas: ${h.sin_medir.map(escaparHtml).join(', ')}. Lo de esas tablas NO se contó.`,
          });
        }
      },
      error: (e) => {
        this.midiendo.set(null);
        this.confirm.confirm({ header: 'No se pudo medir', icon: 'pi pi-ban', rejectVisible: false, acceptLabel: 'Entendido', message: escaparHtml(mensaje(e)) });
      },
    });
  }

  huellaDe(grupo: string, id: string): HuellaDeCuentas['cuentas'][number] | null {
    return this.huellas().get(grupo)?.cuentas.find((c) => c.id === id) ?? null;
  }

  /** «commercial.orders 4, trade.visits 4» → legible: el nombre de la tabla sin esquema. */
  resumenTablas(ts: Array<{ tabla: string; n: number }>): string {
    return ts.slice(0, 3).map((t) => `${t.tabla.split('.').pop()?.replace(/_/g, ' ')} ${t.n}`).join(', ');
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.duplicados().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.datos.set(d); this.cargando.set(false); },
      error: (e) => { this.error.set(e?.error?.message ?? 'No se pudo leer la lista de duplicados.'); this.cargando.set(false); },
    });
  }

  confirmar(g: Grupo, queda: CuentaDuplicada): void {
    const plan = planDeUnificar(g.cuentas, queda.id, this.puedeRelojes(), this.auth.user()?.sub ?? null);
    if (plan.bloqueos.length) {
      this.confirm.confirm({
        header: 'No se puede desde aquí', message: plan.bloqueos.map(escaparHtml).join('<br>'), icon: 'pi pi-ban',
        rejectVisible: false, acceptLabel: 'Entendido',
      });
      return;
    }
    const relojes = plan.pasos.filter((p): p is Extract<PasoDeUnificar, { tipo: 'pasar_reloj' }> => p.tipo === 'pasar_reloj');
    const susp = plan.pasos.filter((p): p is Extract<PasoDeUnificar, { tipo: 'suspender' }> => p.tipo === 'suspender');
    const lineas = [
      `Se queda <strong>@${escaparHtml(queda.username)}</strong>.`,
      ...relojes.map((r) => `Su reloj de <strong>${escaparHtml(r.plaza)}</strong> (número ${escaparHtml(r.codigo)}) pasa a @${escaparHtml(queda.username)}, con sus checadas.`),
      ...susp.map((s) => `Se suspende <strong>@${escaparHtml(s.username)}</strong> (se puede reactivar desde su ficha).`),
    ];
    this.confirm.confirm({
      header: `¿${g.nombre} se queda con @${queda.username}?`,
      message: lineas.join('<br>'),
      icon: 'pi pi-users',
      acceptLabel: 'Sí, se queda', rejectLabel: 'Cancelar',
      accept: () => void this.ejecutar(g, queda, plan.pasos),
    });
  }

  /**
   * Paso por paso, en orden. Si un reloj de una cuenta no pasa, ESA cuenta no se suspende (seguiría
   * checando en la otra cuenta). Una falla no deshace lo que ya salió bien: se dice qué sí y qué no.
   */
  private async ejecutar(g: Grupo, queda: CuentaDuplicada, pasos: PasoDeUnificar[]): Promise<void> {
    this.ocupado.set(true);
    const res: ResultadoDeUnificar = { suspendidas: [], relojesPasados: 0, fallas: [] };
    const conFalla = new Set<string>();
    for (const p of pasos) {
      if (p.tipo === 'pasar_reloj') {
        if (conFalla.has(p.de)) continue;
        try {
          await firstValueFrom(this.rh.ligarCodigo(p.enrollment_id, { user_id: queda.id, reemplazar: true }));
          res.relojesPasados++;
        } catch (e: unknown) {
          conFalla.add(p.de);
          res.fallas.push(`Reloj de ${p.plaza} (${p.codigo}): ${mensaje(e)}`);
        }
      } else {
        if (conFalla.has(p.user_id)) { res.fallas.push(`@${p.username} no se suspendió: su reloj no pasó.`); continue; }
        try {
          await firstValueFrom(this.api.suspender(p.user_id));
          res.suspendidas.push(p.username);
        } catch (e: unknown) {
          res.fallas.push(`@${p.username} no se suspendió: ${mensaje(e)}`);
        }
      }
    }
    this.ocupado.set(false);
    if (!res.fallas.length) {
      this.hecho.update((m) => new Map(m).set(g.nombre, queda.id));
      this.cambio.emit(`${g.nombre}: se quedó @${queda.username}; ${res.relojesPasados} reloj(es) pasados y ${res.suspendidas.length} cuenta(s) suspendida(s).`);
    } else {
      this.confirm.confirm({
        header: 'Quedó a medias', icon: 'pi pi-exclamation-triangle', rejectVisible: false, acceptLabel: 'Entendido',
        message: [`Relojes pasados: ${res.relojesPasados}. Suspendidas: ${res.suspendidas.map((u) => '@' + u).join(', ') || 'ninguna'}.`, ...res.fallas].map(escaparHtml).join('<br>'),
      });
      this.cargar();
    }
  }
}

function mensaje(e: unknown): string {
  const err = e as { error?: { message?: string | string[] }; message?: string };
  const m = err?.error?.message ?? err?.message ?? 'error desconocido';
  return Array.isArray(m) ? m.join(', ') : m;
}
