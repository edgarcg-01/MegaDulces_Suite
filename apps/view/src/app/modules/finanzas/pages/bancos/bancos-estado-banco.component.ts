import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, OnInit, computed, inject, output, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { CheckboxModule } from 'primeng/checkbox';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService, MessageService } from 'primeng/api';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { AuthService } from '../../../../core/services/auth.service';
import { Permission } from '../../../../core/constants/permissions';
import { ArchivoEstadoBanco, ArchivosDelBanco, BankService, ComoSeFijoLaCuenta, CuadreDeCuentas, CuentaEnCuadre, RevisionEstadoBanco, UsoDelBanco } from '../../bank.service';
import { BANCOS_STYLES } from './bancos.styles';
import { dmy, money } from '../finanzas-format';

const BANCO: Readonly<Record<RevisionEstadoBanco['banco'], string>> = {
  santander: 'Santander', banorte: 'Banorte', bbva: 'BBVA', banbajio: 'BanBajío', banamex: 'Banamex',
};
/** El banco como lo guarda `bank_accounts.bank`, por su nombre. */
const BANCO_DE_CUENTA: Readonly<Record<string, string>> = {
  SANTANDER: 'Santander', BANORTE: 'Banorte', BBVA: 'BBVA', BBAJIO: 'BanBajío', BANAMEX: 'Banamex',
};
/** El día (YYYY-MM-DD) en la Ciudad de México: una subida a las 23:30 del 11 es del 11, aunque en UTC ya sea el 12. */
export function diaMx(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** [CB.63] Lo que falta subir: cuántas cuentas ya se subieron en el día que se mide y, por banco, cuáles faltan. */
export interface PorSubir {
  /** «Subidas hoy» entre semana; en sábado o domingo se mide contra el viernes. */
  etiqueta: string;
  titulo: string;
  total: number;
  subidas: number;
  faltan: number;
  porBanco: { banco: string; cuentas: { alias: string; texto: string }[] }[];
}

const COMO: Readonly<Record<ComoSeFijoLaCuenta | 'cadena', { corto: string; largo: string; sev: 'success' | 'warn' }>> = {
  en_archivo: { corto: 'en el archivo', largo: 'el número de cuenta viene en el archivo', sev: 'success' },
  saldo_continuo: { corto: 'por saldo', largo: 'arranca exactamente donde cerró esa cuenta', sev: 'success' },
  sin_testigo: { corto: 'sin testigo', largo: 'no había un saldo anterior con qué comprobar la cuenta', sev: 'warn' },
  // [BFU.1.3] Aceptado sin testigo y probado después: su apertura es un saldo que esa cuenta ya tenía (VERDAD §39.3).
  cadena: { corto: 'por cadena', largo: 'abre en un saldo que esa cuenta ya tenía en otro archivo comprobado o en el libro', sev: 'success' },
};

/** Un archivo soltado, de que se lee a que se guarda. */
export interface ArchivoEnLote {
  id: number;
  nombre: string;
  b64: string;
  estado: 'leyendo' | 'leido' | 'guardando' | 'error';
  revision: RevisionEstadoBanco | null;
  cuentaElegida: string | null;
  aceptado: boolean;
  error: string | null;
}
/** Lo que la fila le dice a la persona, en una palabra y una frase. */
export interface Veredicto { tono: 'ok' | 'warn' | 'bad' | 'muted'; icono: string; texto: string; listo: boolean }

/**
 * `[CB.59]` La descarga del banco (Santander, Banorte, BBVA, BanBajío, Banamex) se suelta aquí, una o varias a
 * la vez: el sistema detecta el banco y la cuenta de cada una, dice si entra completa, y guarda las
 * que están listas. Reemplaza que Tesorería copie los movimientos a mano al libro «CUENTAS».
 *
 * Las cinco preguntas (diseno §0b), contestadas antes de escribir (rehecha el 2026-11-05 por Edgar:
 * «el 80 % de la pantalla se lo lleva donde adjuntar; que sea un espacio pequeño donde se arrastre
 * uno o más documentos y los detecte»):
 *  1. Qué ve y en qué orden: cuántas cuentas tienen su descarga; una franja de una línea para
 *     soltar archivos; al soltarlos, una fila por archivo con su veredicto, y un solo botón
 *     «Guardar N listos»; abajo, lo ya subido, lo más nuevo primero.
 *  2. Qué no: un vacío grande cuando no hay nada (el resumen ya dice «0 de 17»), ni una ventana
 *     aparte para revisar: se ve, se corrige y se guarda en la misma fila (Edgar, 2026-10-28).
 *  3. Accesibilidad: la cuenta por nombre; la que coincide por saldo ya viene elegida; si ninguna
 *     coincide, la fila pide confirmar la cuenta a mano y no se pinta en verde; el motivo de un
 *     bloqueo en una frase. Soltar es atajo, no requisito: «Elegir archivos» hace lo mismo.
 *  4. Ligas: viene de la banca en línea; alimenta Movimientos sólo en las cuentas que ya usan el banco (CB.60b).
 *  5. Le toca a Bancos › Cuentas y a quien hoy sube el libro (FINANCE_BANK_GESTIONAR); ver la lista
 *     pide FINANCE_BANK_VER, el mismo permiso de la pantalla.
 *
 * `[CB.60b]` «Usar el banco», cuenta por cuenta (D3–D5 firmadas por Edgar el 2026-11-11). Las cinco preguntas:
 *  1. Qué ve y en qué orden: en la fila de cada cuenta de «Contra el libro», la columna «Dejar el libro»:
 *     cuántos días seguidos lleva de los que pide la regla, el botón «Usar el banco» cuando ya cumple, o desde
 *     cuándo lo usa. Orden: lo que difiere (hay que arreglar el libro), lo listo, el paralelo, y al final lo que ya pasó.
 *  2. Qué no: el catálogo de terminales llave por llave, ni una pantalla aparte. El diálogo dice lo que va a pasar y
 *     cuánto acertó la sucursal en el paralelo: eso es lo que confirma quien pulsa.
 *  3. Accesibilidad: el estado se lee en palabras, sin abrir nada y sin depender del color; el botón va con teclado;
 *     al confirmar el foco cae en «Cancelar» (no se regresa al libro con un botón).
 *  4. Ligas: lo que entra va a Bancos › Movimientos (la pantalla refresca el periodo); la carga del libro avisa
 *     qué renglones de esa cuenta ya no entran.
 *  5. Pulsa quien sube el libro (FINANCE_BANK_GESTIONAR, el mismo permiso del endpoint); quien sólo ve, ve el estado.
 *
 * `[CB.73]` **«Cuadre» reemplaza a «Contra el libro»** (Edgar, 2026-11-17: «ahora hay que usar cuadre en vez de usar el
 * libro, usa los estados de cuenta nuevos»). El libro dejó de cargarse el 9-nov: comparar contra él pintaba «sin libro»
 * en cada día nuevo. Medido ese día en prod (sólo lectura): con el cuadre pueden pasar 14 de 18 cuentas; las 4 que no
 * tienen un hueco real (el saldo no sigue) o ninguna descarga. Las cinco preguntas:
 *  1. Qué ve y en qué orden: una fila por cuenta de banco activa —descarga (del/al), cuadre en palabras y «Usar el
 *     banco»—; primero lo que no cuadra (con desde qué día bajar un solo archivo), después lo que no tiene descarga, lo
 *     que ya puede pasar y al final lo que ya usa el banco.
 *  2. Qué no: el día por día contra el libro, «sin libro», «abierto» y la racha de 10 días: ya no deciden nada.
 *  3. Accesibilidad: el estado en palabras con ícono (no sólo color); el motivo dice el día y los dos saldos; el botón
 *     va con teclado y al confirmar el foco cae en «Cancelar».
 *  4. Ligas: viene de «Archivos subidos» (misma pantalla); al pasar la cuenta, lo que entra va a Bancos › Movimientos.
 *  5. Le toca a quien sube las descargas (FINANCE_BANK_GESTIONAR para pulsar; FINANCE_BANK_VER para ver el cuadre).
 *
 * `[CB.63]` Lo que falta subir hoy (Edgar, 2026-11-12: «se sube todos los días; que el usuario entienda qué tiene
 * pendiente por subir»). Medido ese día a las 10:03: Tesorería sube una descarga por cuenta cada mañana (8:18–9:43) y
 * llevaba 11 de 18; la pantalla decía «17 de 18 con descarga» (cualquier día) y «la más atrasada llega al 06/11», que
 * es el día del último MOVIMIENTO: una cuenta quieta bajada hoy se veía atrasada. Las cinco preguntas:
 *  1. Qué ve y en qué orden: «Subidas hoy N de M» en el resumen y, arriba de la franja para soltar, las que faltan,
 *     por banco (se bajan portal por portal) y cada una con el día desde el que hay que bajarla.
 *  2. Qué no: «la más atrasada llega al» (la lista ya lo dice cuenta por cuenta, y sin confundir quieta con atrasada);
 *     las cuentas ya subidas (sólo su número). Si todo está subido, no hay lista.
 *  3. Accesibilidad: sin clic, por nombre, en palabras (no depende del color). «Desde el» es el día del último
 *     movimiento guardado: bajar desde ahí nunca deja hueco, y lo que se encima no se duplica (llave por renglón).
 *  4. Ligas: al guardar, la lista se recalcula sola (la pantalla recarga).
 *  5. Le toca a quien sube (FINANCE_BANK_GESTIONAR) y lo ve quien ve la pantalla. NO MEDIDO: los días feriados (cuentan
 *     como día hábil: dirá que falta lo que nadie tenía que subir).
 */
@Component({
  selector: 'bancos-estado-banco',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule, ButtonModule, SelectModule, TableModule, TagModule, CheckboxModule, ConfirmDialogModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card-premium card-flat fb-tablewrap eb-card" aria-labelledby="eb-titulo"
             (dragover)="alArrastrar($event)" (dragleave)="encima.set(false)" (drop)="alSoltar($event)">
      <div class="eb-head">
        <h3 id="eb-titulo" class="fb-card-title eb-title">Estados de cuenta del banco</h3>
        <app-freshness-pill measures="data" [since]="ultimaSubida()" label="última subida" [staleAfterSec]="129600" />
      </div>
      <p class="eb-sub">La descarga de la banca en línea, tal cual. No depende del periodo elegido arriba. {{ textoAlimenta() }}
        @if (sinLector().length) { {{ sinLector().join(', ') }} no se puede subir aún: no hay lector de su banco. }</p>

      <app-load-state [loading]="cargando()" [error]="error()" [skeletonRows]="2" (retry)="cargar()">
        <!-- Primario: de qué cuentas hay descarga y hasta qué día llega la más atrasada. -->
        <div class="eb-resumen">
          <app-metric-strip [items]="resumen()" density="compact" ariaLabel="Descargas del banco por cuenta" />
        </div>

        <!-- [CB.63] Lo que falta subir: por banco (se baja portal por portal) y desde qué día bajar cada cuenta. -->
        @if (porSubir(); as ps) { @if (ps.faltan) {
          <div class="eb-pend" role="group" aria-labelledby="eb-pend-t">
            <p id="eb-pend-t" class="eb-pend-t"><span class="eb-strong">{{ ps.titulo }}: {{ ps.faltan === 1 ? '1 cuenta' : ps.faltan + ' cuentas' }}.</span>
              <span class="muted">Baja cada una desde el día que dice hasta hoy; lo que se encime con lo ya subido no se duplica.</span></p>
            <ul class="eb-pend-l">
              @for (g of ps.porBanco; track g.banco) {
                <li><span class="eb-pend-b">{{ g.banco }}</span>
                  <span class="eb-pend-cs">@for (c of g.cuentas; track c.alias) { <span class="eb-pend-c"><span class="eb-strong">{{ c.alias }}</span> {{ c.texto }}</span> }</span></li>
              }
            </ul>
          </div>
        } }

        @if (puedeSubir()) {
          <div class="eb-soltar" [class.encima]="encima()">
            <i class="pi pi-cloud-upload" aria-hidden="true"></i>
            <span>Arrastra aquí una o varias descargas: Santander, Banorte y Banamex (CSV), BBVA (.exp o histórico en Excel), BanBajío (Excel)</span>
            <input #elegir type="file" multiple accept=".csv,.exp,.txt,.xlsx" hidden (change)="alElegir($event)">
            <button pButton type="button" class="p-button-sm p-button-text eb-elegir" (click)="elegir.click()">
              <span class="p-button-label">Elegir archivos</span></button>
          </div>
        }

        <!-- Lo soltado: una fila por archivo, se ve, se corrige y se guarda aquí mismo. -->
        @if (lote().length) {
          <!-- [CB.100] En angosto el renglón se APILA (dt-stack) en vez de esconder Estado y Quitar a la derecha.
               [CB.100.2] dt-stack va en class, no en styleClass: p-table de PrimeNG 22 no tiene styleClass y la clase
               nunca llegaba al DOM (medido en prod; mismo caso que [UIM.8]). -->
          <div class="eb-lote dt-scope" aria-label="Archivos por guardar">
            <p-table [value]="lote()" dataKey="id" size="small" class="surf-table surf-table--plain dt-stack">
              <ng-template #header>
                <tr>
                  <th>Archivo</th><th>Cuenta</th><th>Periodo</th><th class="comm-num">Movimientos</th>
                  <th class="comm-num">Saldo inicial → final</th><th>Estado</th><th><span class="sr-only">Quitar</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-a>
                <tr>
                  <td class="dt-id" role="cell"><span class="eb-strong">{{ a.revision ? banco(a.revision.banco) : '' }}</span> <span class="muted eb-nombre">{{ a.nombre }}</span></td>
                  <td role="cell" data-label="Cuenta">
                    @if (a.revision; as r) {
                      @if (r.como_se_fijo === 'en_archivo' || !r.candidatas.length) { <span class="eb-strong">{{ r.cuenta?.alias || '—' }}</span> }
                      @else {
                        <p-select [options]="opciones(r)" optionLabel="label" optionValue="value" [ngModel]="a.cuentaElegida"
                                  (ngModelChange)="elegirCuenta(a, $event)" placeholder="Elige la cuenta" appendTo="body"
                                  [disabled]="a.estado !== 'leido' || guardando()" [ariaLabel]="'Cuenta de ' + a.nombre" styleClass="eb-sel" />
                      }
                    }
                  </td>
                  <td class="mono" role="cell" data-label="Periodo">@if (a.revision?.desde) { {{ a.revision.desde | date:'dd/MM' }} – {{ a.revision.hasta | date:'dd/MM/yy' }} }</td>
                  <td class="comm-num mono dt-num" role="cell" data-label="Movimientos">@if (a.revision; as r) { <span>{{ r.nuevos }}@if (r.ya_cargados) { <span class="muted"> (+{{ r.ya_cargados }} ya estaban)</span> }</span> }</td>
                  <td class="comm-num mono dt-num" role="cell" data-label="Saldo inicial → final">@if (a.revision?.saldo_inicial !== null && a.revision) { {{ num(a.revision.saldo_inicial) | currency:'MXN':'symbol-narrow':'1.2-2' }} → {{ num(a.revision.saldo_final) | currency:'MXN':'symbol-narrow':'1.2-2' }} }</td>
                  <td class="eb-estado" role="cell" data-label="Estado"><div class="eb-estado-cuerpo">
                    <span [class]="'eb-v eb-v--' + veredicto(a).tono"><i [class]="'pi ' + veredicto(a).icono" aria-hidden="true"></i> {{ veredicto(a).texto }}</span>
                    <!-- [CB.100] Lo que no bloquea y hay que saber: con qué se ancló el saldo, qué omite el archivo. -->
                    @for (av of a.revision?.avisos ?? []; track av) { <span class="eb-aviso">{{ av }}</span> }
                    @if (a.estado === 'leido' && a.revision?.como_se_fijo === 'sin_testigo' && a.revision?.puede_confirmar && !a.revision?.ya_subido) {
                      <label class="eb-acepto"><p-checkbox [binary]="true" [ngModel]="a.aceptado" (ngModelChange)="aceptar(a, $event)" [inputId]="'eb-acepto-' + a.id" />
                        <span>Confirmo que es de {{ a.revision?.cuenta?.alias }}</span></label>
                    }
                  </div></td>
                  <td class="dt-actions" role="cell"><button pButton type="button" class="p-button-sm p-button-text p-button-rounded" [disabled]="a.estado === 'guardando'"
                              (click)="quitar(a)" [attr.aria-label]="'Quitar ' + a.nombre"><span class="pi pi-times" aria-hidden="true"></span></button></td>
                </tr>
              </ng-template>
            </p-table>
            <div class="eb-lote-pie">
              <span class="muted">{{ resumenLote() }}</span>
              <button pButton type="button" class="p-button-sm" [disabled]="!listos().length || guardando() || leyendo()" [loading]="guardando()" (click)="guardar()">
                <span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span>
                <span class="p-button-label">{{ textoGuardar() }}</span></button>
            </div>
          </div>
        }

        <!-- [CB.73] El cuadre: por cuenta, si su descarga sigue por saldos de punta a punta. Es lo que decide «usar el banco»
             (Edgar, 2026-11-17: «usar cuadre en vez de usar el libro»). Primero lo que no cuadra: es lo que hay que bajar. -->
        @if (cuentasCuadre().length) {
          <h4 class="eb-sec">Cuadre <span class="muted">· la descarga de cada cuenta, por sus saldos</span></h4>
          <!-- [CB.80] Edgar: «botón Usar el banco en las que cuadran». Una persona decide (D3), con UNA confirmación que nombra
               cada cuenta; se pasan una por una por el mismo endpoint y un fallo no detiene a las demás. -->
          @if (puedeSubir() && listasParaUsar().length) {
            <div class="eb-todas">
              <button pButton type="button" class="p-button-sm" [disabled]="pasando() !== null" [loading]="pasando() === 'todas'"
                      (click)="pedirUsarTodas()"><span class="p-button-label">{{ pasando() === 'todas' ? avanceTodas() : 'Usar el banco en ' + (listasParaUsar().length === 1 ? 'la que cuadra' : 'las ' + listasParaUsar().length + ' que cuadran') }}</span></button>
              <span class="muted">{{ textoListas() }}</span>
            </div>
          }
          <p-table [value]="cuentasCuadre()" dataKey="id" size="small" class="surf-table surf-table--plain">
            <ng-template #header>
              <tr><th>Cuenta</th><th>Descarga</th><th>Cuadre</th><th>Usar el banco</th></tr>
            </ng-template>
            <ng-template #body let-c>
              <tr>
                <td class="eb-strong">{{ c.alias }}</td>
                <td class="mono">@if (c.cuadre.desde) { {{ c.cuadre.desde | date:'dd/MM' }} – {{ c.cuadre.hasta | date:'dd/MM' }} } @else { — }</td>
                <td><span [class]="'eb-v eb-v--' + estadoCuadre(c).tono"><i [class]="'pi ' + estadoCuadre(c).icono" aria-hidden="true"></i> {{ estadoCuadre(c).texto }}</span></td>
                <td class="eb-dejar">
                  @if (usar(c); as u) {
                    @if (u.accion && puedeSubir()) {
                      <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="pasando() !== null" [loading]="pasando() === c.id"
                              (click)="pedirUsarElBanco(c)" [attr.aria-label]="'Usar el banco en ' + c.alias">
                        <span class="p-button-label">Usar el banco</span></button>
                    } @else {
                      <span [class]="'eb-v eb-v--' + u.tono"><i [class]="'pi ' + u.icono" aria-hidden="true"></i> {{ u.texto }}</span>
                    }
                  }
                </td>
              </tr>
            </ng-template>
          </p-table>
          <p class="eb-leyenda"><b>cuadra</b>: cada descarga abre en el saldo con que la cuenta ya iba, y la primera en el saldo con que cerró antes de bajarla;
            los días sin movimientos no lo rompen porque el saldo no se mueve. No ve renglones que falten y se anulen entre sí (una entrada y una salida iguales).
            <b>Usar el banco</b>: desde el primer día de su descarga, los movimientos de la cuenta salen del banco y no del libro.</p>
          <p-confirmdialog key="usar-el-banco-todas" defaultFocus="reject" [style]="{ width: 'min(36rem, 92vw)' }">
            <ng-template #message>
              <div class="eb-confirma">
                <p>Estas cuentas cuadran por saldos. Desde el primer día de su descarga, sus movimientos salen del banco y no del libro:</p>
                <ul>
                  @for (c of listasParaUsar(); track c.id) { <li><b>{{ c.alias }}</b> desde el {{ c.cuadre.desde | date:'dd/MM/yy' }}</li> }
                </ul>
                <p>En cada una: lo del libro antes de esa fecha no se toca; lo que el libro trae desde esa fecha lo reemplaza el banco; la
                  carga del libro deja de meter renglones de esa cuenta. Queda registrado que lo decidiste tú y no hay botón para regresar.</p>
                @if (listasNoCuadran().length) { <p class="muted">No entran (todavía no cuadran): {{ listasNoCuadran().join(', ') }}.</p> }
              </div>
            </ng-template>
          </p-confirmdialog>
          <p-confirmdialog key="usar-el-banco" defaultFocus="reject" [style]="{ width: 'min(34rem, 92vw)' }">
            <ng-template #message>
              @if (aConfirmar(); as c) {
                <div class="eb-confirma">
                  <p>Desde el <b>{{ c.cuadre.desde | date:'dd/MM/yy' }}</b>, el primer día de su descarga, los movimientos de {{ c.alias }} salen del banco, no del libro.</p>
                  <ul>
                    <li>{{ textoEntrada(c) }}</li>
                    <li>Lo que el libro tiene antes del {{ c.cuadre.desde | date:'dd/MM' }} no se toca: su conciliación, su categoría y su póliza se quedan.</li>
                    <li>Si el libro ya trae renglones desde esa fecha, los reemplazan los del banco.</li>
                    <li>La carga del libro deja de meter renglones de esta cuenta desde esa fecha, y lo avisa.</li>
                    <li>{{ textoSucursal(c) }}</li>
                    <li>Queda registrado que lo decidiste tú. No hay botón para regresar al libro.</li>
                  </ul>
                </div>
              }
            </ng-template>
          </p-confirmdialog>
        }
        @if (cuadreError(); as ce) { <p class="eb-leyenda eb-v--bad">{{ ce }}</p> }

        @if (archivos().length) {
          <h4 class="eb-sec">Archivos subidos <span class="muted">· clic en uno para ver los movimientos de su cuenta</span></h4>
          <p-table [value]="archivos()" dataKey="id" size="small" class="surf-table surf-table--plain surf-table--sticky" [scrollable]="true" scrollHeight="40vh">
            <ng-template #header>
              <tr>
                <th>Cuenta</th><th>Periodo</th><th class="comm-num">Movimientos</th>
                <th class="comm-num">Saldo inicial</th><th class="comm-num">Saldo final</th>
                <th>Cuenta comprobada</th><th>Subido</th>
              </tr>
            </ng-template>
            <ng-template #body let-f>
              <!-- [CB.64] Un clic: los movimientos de esa cuenta, con lo que trajo la descarga en la misma lista. -->
              <tr [class.eb-abre]="!!f.bank_account_id" [attr.tabindex]="f.bank_account_id ? 0 : null" [attr.role]="f.bank_account_id ? 'button' : null"
                  [attr.aria-label]="f.bank_account_id ? 'Ver los movimientos de ' + (f.alias || f.account_label) : null"
                  (click)="abrirMovimientos(f)" (keyup.enter)="abrirMovimientos(f)">
                <td class="eb-strong">{{ f.alias || f.account_label }}</td>
                <td class="mono">{{ f.date_from | date:'dd/MM/yy' }} – {{ f.date_to | date:'dd/MM/yy' }}</td>
                <td class="comm-num mono">{{ f.lines_in_file }}@if (f.lines_in_file > f.lines_new) { <span class="muted"> ({{ f.lines_in_file - f.lines_new }} ya estaban)</span> }</td>
                <td class="comm-num mono">{{ num(f.opening_balance) | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td class="comm-num mono eb-strong">{{ num(f.closing_balance) | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td><p-tag [value]="como(comoDe(f)).corto" [severity]="como(comoDe(f)).sev" [attr.title]="como(comoDe(f)).largo" /></td>
                <td><span class="mono">{{ f.created_at | date:'dd/MM HH:mm' }}</span>@if (f.created_by) {<span class="muted"> · {{ f.created_by }}</span>}</td>
              </tr>
            </ng-template>
          </p-table>
          @if (datos(); as d) { @if (d.total > d.archivos.length) {
            <p class="eb-leyenda">Se muestran los {{ d.archivos.length }} más recientes de {{ d.total }} archivos subidos; el resumen de arriba cuenta todos.</p>
          } }
          <p class="eb-leyenda">Cuenta comprobada: <b>en el archivo</b>, el banco pone el número de cuenta ·
            <b>por saldo</b>, el archivo arranca exactamente donde cerró esa cuenta ·
            <b>por cadena</b>, se aceptó sin testigo y después se probó: abre en un saldo que esa cuenta ya tenía en otro archivo comprobado o en el libro ·
            <b>sin testigo</b>, nadie ha podido comprobarla todavía.</p>
        }
      </app-load-state>
    </section>
  `,
  styles: [BANCOS_STYLES, `
    :host { display: block; }
    .eb-card { margin-bottom: var(--sp-3); }
    .eb-card.fb-tablewrap { padding-bottom: var(--sp-2); }
    .eb-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-3) var(--sp-3) 0; }
    .eb-title { margin: 0; }
    .eb-sub { margin: var(--sp-1) 0 var(--sp-2); padding: 0 var(--sp-3); font-size: var(--fs-xs); color: var(--text-muted); }
    .eb-strong { font-weight: 600; color: var(--text-main); }
    .eb-resumen { padding: 0 var(--sp-3) var(--sp-2); }

    /* La franja para soltar: una línea, no un panel. */
    .eb-soltar { display: flex; align-items: center; gap: var(--sp-2); min-height: 44px; margin: 0 var(--sp-3) var(--sp-2);
      padding: var(--sp-1) var(--sp-1) var(--sp-1) var(--sp-3); border: 1px dashed var(--border-color); border-radius: var(--r-md);
      font-size: var(--fs-sm); color: var(--text-muted); }
    .eb-soltar > span { flex: 1 1 auto; min-width: 0; }
    .eb-soltar.encima { border-style: solid; border-color: var(--action); background: color-mix(in srgb, var(--action) 6%, transparent); color: var(--text-main); }
    .eb-elegir { flex: none; }

    /* [CB.63] Lo que falta subir: una línea por banco, la cuenta en negrita y desde qué día. */
    .eb-pend { margin: 0 var(--sp-3) var(--sp-2); font-size: var(--fs-sm); color: var(--text-main); }
    .eb-pend-t { margin: 0 0 var(--sp-1); }
    .eb-pend-l { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-1); }
    .eb-pend-l > li { display: flex; align-items: baseline; gap: var(--sp-3); }
    .eb-pend-b { flex: none; width: 6rem; color: var(--text-muted); }
    .eb-pend-cs { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); }
    .eb-pend-c { white-space: nowrap; }
    /* [CB.64] Un archivo abre los movimientos de su cuenta. */
    .eb-abre { cursor: pointer; }
    .eb-abre:hover > td { background: var(--hover-bg); }
    .eb-abre:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }

    /* [CB.100] overflow-x:auto y no hidden: lo que no quepa se desplaza, nunca queda fuera de alcance (Estado y Quitar). */
    .eb-lote { margin: 0 var(--sp-3) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); overflow-x: auto; }
    .eb-lote-pie { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3); border-top: 1px solid var(--border-color); font-size: var(--fs-sm); }
    .eb-nombre { font-size: var(--fs-xs); word-break: break-all; }
    :host ::ng-deep .eb-sel.p-select { min-width: 14rem; font-size: var(--fs-sm); }
    /* [CB.100] 11rem y no 14: con 14 la tabla pedía 622 px y entre 544 y 622 (antes de apilarse) se salía de su caja. */
    .eb-estado { min-width: 11rem; }
    .eb-v { display: inline-flex; align-items: baseline; gap: var(--sp-1); font-size: var(--fs-sm); font-weight: 600; }
    .eb-v--ok { color: var(--ok-soft-fg); }
    .eb-v--warn { color: var(--warn-soft-fg); }
    .eb-v--bad { color: var(--bad-fg); }
    .eb-v--muted { color: var(--text-muted); font-weight: 400; }
    .eb-aviso { display: block; margin-top: var(--sp-1); max-width: 28rem; font-size: var(--fs-xs); color: var(--text-muted); }
    .eb-acepto { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-1); font-size: var(--fs-xs); color: var(--text-main); cursor: pointer; }
    .eb-leyenda { margin: 0; padding: var(--sp-2) var(--sp-3) 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .eb-sec { margin: var(--sp-3) 0 var(--sp-1); padding: 0 var(--sp-3); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .eb-todas { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; padding: 0 var(--sp-3) var(--sp-2); font-size: var(--fs-xs); }
    .eb-dejar { min-width: 11rem; white-space: nowrap; }
    .eb-confirma { font-size: var(--fs-sm); color: var(--text-main); }
    .eb-confirma p { margin: 0 0 var(--sp-2); }
    .eb-confirma ul { margin: 0; padding-left: var(--sp-4); display: grid; gap: var(--sp-1); }

    @media (max-width: 40rem) {
      .eb-soltar { flex-wrap: wrap; }
    }
  `],
})
export class BancosEstadoBancoComponent implements OnInit {
  private readonly api = inject(BankService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Se guardó al menos un archivo, o una cuenta pasó a usar el banco: la pantalla refresca el número de la pestaña,
   * el aviso del Cierre y el periodo (en una cuenta que usa el banco, guardar la descarga mete movimientos).
   */
  readonly guardado = output<void>();
  /** [CB.64] El id de la cuenta cuyos movimientos se quieren ver (la vista Movimientos, con la descarga dentro). */
  readonly verMovimientos = output<string>();
  abrirMovimientos(f: ArchivoEstadoBanco): void { if (f.bank_account_id) this.verMovimientos.emit(f.bank_account_id); }

  readonly puedeSubir = computed(() => this.auth.user()?.permissions?.[Permission.FINANCE_BANK_GESTIONAR] === true);

  readonly datos = signal<ArchivosDelBanco | null>(null);
  readonly archivos = computed(() => this.datos()?.archivos ?? []);
  /** Cuentas activas cuyo banco no tiene lector: no cuentan como «faltan». */
  readonly sinLector = computed(() => (this.datos()?.cuentas ?? []).filter((c) => !c.con_lector).map((c) => c.alias));
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);

  /**
   * [CB.73] Cada cuenta de banco activa con el cuadre de su descarga. Orden: lo que no cuadra (hay que bajar algo),
   * lo que no tiene descarga, lo que ya puede usar el banco, y al final lo que ya lo usa.
   */
  readonly cuadreDatos = signal<CuadreDeCuentas | null>(null);
  readonly cuadreError = signal<string | null>(null);
  readonly cuentasCuadre = computed(() => [...(this.cuadreDatos()?.cuentas ?? [])]
    .sort((a, b) => this.grupo(a) - this.grupo(b) || a.alias.localeCompare(b.alias)));
  /** [CB.60b] Qué cuentas ya alimentan Movimientos. Sin el cuadre no se afirma ni que sí ni que no. */
  readonly textoAlimenta = computed(() => {
    const c = this.cuadreDatos();
    if (!c) return '';
    const usan = c.cuentas.filter((x) => x.banco_desde).map((x) => x.alias);
    return usan.length ? `En ${usan.join(', ')} ya alimenta Movimientos; las demás pasan cuando su descarga cuadra.`
      : 'Todavía no alimenta Movimientos ni la conciliación: cada cuenta pasa cuando su descarga cuadra.';
  });
  /** [CB.60b] La cuenta que se está pasando al banco (una a la vez) y la que espera confirmación. */
  readonly pasando = signal<string | null>(null);
  /** [CB.80] Las cuentas que cuadran y todavía no usan el banco: las que pasa el botón masivo. */
  readonly listasParaUsar = computed(() => this.cuentasCuadre().filter((c) => this.usar(c).accion));
  /** [CB.80] Las que no cuadran ni usan el banco: se nombran en la confirmación para que no se lean como olvidadas. */
  readonly listasNoCuadran = computed(() => this.cuentasCuadre().filter((c) => !c.banco_desde && !this.usar(c).accion).map((c) => c.alias));
  readonly textoListas = computed(() => {
    const n = this.listasParaUsar().length, no = this.listasNoCuadran().length;
    return no ? `${no} todavía no cuadran: se quedan con el libro hasta que se baje lo que les falta.` : (n === 1 ? 'Es la única que falta.' : 'Son todas las que faltan.');
  });
  readonly avanceTodas = signal('');
  readonly aConfirmar = signal<CuentaEnCuadre | null>(null);

  readonly lote = signal<ArchivoEnLote[]>([]);
  readonly encima = signal(false);
  readonly guardando = signal(false);
  readonly leyendo = computed(() => this.lote().some((a) => a.estado === 'leyendo'));
  readonly listos = computed(() => this.lote().filter((a) => this.veredicto(a).listo));
  private siguienteId = 1;

  readonly ultimaSubida = computed(() => this.archivos()[0]?.created_at ?? null);

  /** [CB.63] El día de hoy en la Ciudad de México; se renueva en cada carga (la pantalla puede quedar abierta de un día a otro). */
  readonly hoy = signal(diaMx(new Date()));
  /**
   * [CB.63] Qué cuentas no se han subido en el día que se mide (hoy; en fin de semana, el viernes). Cuenta la SUBIDA,
   * no el último movimiento: una cuenta quieta bajada hoy está al día. `null` con una API anterior a CB.63 (sin
   * `ultima_subida`): no se afirma qué falta.
   */
  readonly porSubir = computed<PorSubir | null>(() => {
    const hoy = this.hoy();
    const cuentas = (this.datos()?.cuentas ?? []).filter((c) => c.con_lector);
    if (!cuentas.length || cuentas.some((c) => c.ultima_subida === undefined)) return null;
    const [y, m, d] = hoy.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const atras = dow === 6 ? 1 : dow === 0 ? 2 : 0;
    const ref = new Date(Date.UTC(y, m - 1, d - atras)).toISOString().slice(0, 10);
    const faltan = cuentas.filter((c) => !c.ultima_subida || diaMx(new Date(c.ultima_subida)) < ref)
      // Primero lo que nunca se subió, después lo más atrasado: el banco de la cuenta más atrasada va arriba.
      .sort((a, b) => (a.hasta ?? '').localeCompare(b.hasta ?? '') || a.alias.localeCompare(b.alias));
    const porBanco: PorSubir['porBanco'] = [];
    for (const c of faltan) {
      const banco = BANCO_DE_CUENTA[c.bank] ?? c.bank;
      let g = porBanco.find((x) => x.banco === banco);
      if (!g) porBanco.push((g = { banco, cuentas: [] }));
      g.cuentas.push({ alias: c.alias, texto: c.hasta ? `desde el ${this.fecha(c.hasta).slice(0, 5)}` : 'nunca se ha subido' });
    }
    return {
      etiqueta: atras ? 'Subidas desde el viernes' : 'Subidas hoy',
      titulo: atras ? 'Sin subir desde el viernes' : 'Por subir hoy',
      total: cuentas.length, subidas: cuentas.length - faltan.length, faltan: faltan.length, porBanco,
    };
  });

  /**
   * Por cuenta de banco activa con lector: hasta qué día llega su descarga. Lo calcula el servidor sobre
   * TODOS los archivos: la lista de abajo trae tope y un resumen hecho con ella mentiría.
   */
  readonly resumen = computed<MetricStripItem[]>(() => {
    const ps = this.porSubir();
    const cuentas = (this.datos()?.cuentas ?? []).filter((c) => c.con_lector);
    const sinTestigoN = cuentas.reduce((n, c) => n + c.sin_testigo, 0);
    const porCadenaN = cuentas.reduce((n, c) => n + (c.por_cadena ?? 0), 0);
    const sinTestigoItem: MetricStripItem = { label: 'Sin testigo', value: sinTestigoN, format: 'number', tone: sinTestigoN ? 'warn' : 'muted',
      sub: 'archivos sin poder comprobar la cuenta' + (porCadenaN ? ` · ${porCadenaN} probados después por la cadena de saldos` : '') };
    // [CB.63] Con la última subida medida, el primer número es «cuántas se subieron hoy»; la lista dice cuáles faltan.
    if (ps) {
      return [
        { label: ps.etiqueta, value: `${ps.subidas} de ${ps.total}`, format: 'text', tone: ps.faltan ? 'warn' : 'ok', sub: ps.faltan ? `faltan ${ps.faltan}` : 'todas' },
        ...this.itemCuadre(),
        sinTestigoItem,
      ];
    }
    const con = cuentas.filter((c) => c.hasta);
    const faltan = cuentas.filter((c) => !c.hasta).map((c) => c.alias);
    const conDescarga: MetricStripItem = { label: 'Cuentas con descarga', value: `${con.length} de ${cuentas.length}`, format: 'text', tone: faltan.length ? 'warn' : 'ok',
      sub: faltan.length ? `faltan ${faltan.slice(0, 3).join(', ')}${faltan.length > 3 ? ` y ${faltan.length - 3} más` : ''}` : 'todas' };
    if (!con.length) return [conDescarga];
    const atrasada = [...con].sort((a, b) => a.hasta!.localeCompare(b.hasta!))[0];
    return [
      conDescarga,
      { label: 'La más atrasada llega al', value: this.fecha(atrasada.hasta!), format: 'text', sub: atrasada.alias },
      ...this.itemCuadre(),
      sinTestigoItem,
    ];
  });

  readonly resumenLote = computed(() => {
    const l = this.lote();
    const pendientes = l.filter((a) => a.estado === 'leido' && !this.veredicto(a).listo && !a.revision?.ya_subido).length;
    const partes = [`${this.listos().length} de ${l.length} listos`];
    if (pendientes) partes.push(`${pendientes} piden algo`);
    return partes.join(' · ');
  });
  readonly textoGuardar = computed(() => {
    const n = this.listos().length;
    return n === 1 ? 'Guardar 1 listo' : `Guardar ${n} listos`;
  });

  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.hoy.set(diaMx(new Date()));
    this.api.archivosDelBanco().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.datos.set(d); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.error.set(this.mensaje(e, 'No se pudo leer la lista de estados de cuenta subidos.')); this.cargando.set(false); },
    });
    this.cuadreError.set(null);
    this.api.cuadre().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => this.cuadreDatos.set(c),
      // Si el cuadre no se pudo leer se DICE; no se pinta como «cuadra» ni como cero.
      error: (e: HttpErrorResponse) => { this.cuadreDatos.set(null); this.cuadreError.set(this.mensaje(e, 'No se pudo leer el cuadre de las descargas.')); },
    });
  }

  /** [CB.73] El renglón del resumen: cuántas cuentas con descarga cuadran y cuáles no. Sin cuadre, no se afirma nada. */
  private itemCuadre(): MetricStripItem[] {
    const conDescarga = (this.cuadreDatos()?.cuentas ?? []).filter((c) => c.cuadre.archivos > 0);
    if (!conDescarga.length) return [];
    const noCuadran = conDescarga.filter((c) => !c.cuadre.cuadra).map((c) => c.alias);
    const pueden = conDescarga.filter((c) => c.cuadre.cuadra && !c.banco_desde).length;
    const partes = [noCuadran.length ? `no cuadran ${noCuadran.join(', ')}` : 'todas siguen por saldos'];
    if (pueden) partes.push(`${pueden} ${pueden === 1 ? 'puede' : 'pueden'} usar el banco`);
    return [{ label: 'Cuadran', value: `${conDescarga.length - noCuadran.length} de ${conDescarga.length}`, format: 'text', tone: noCuadran.length ? 'bad' : 'ok',
      sub: partes.join(' · ') }];
  }

  private grupo(c: CuentaEnCuadre): number {
    if (c.banco_desde) return 3;
    if (!c.cuadre.archivos) return 1;
    return c.cuadre.cuadra ? 2 : 0;
  }

  /** [CB.73] La columna «Cuadre», en palabras: cuadra, o qué no cuadra y desde qué día bajar. */
  estadoCuadre(c: CuentaEnCuadre): { tono: Veredicto['tono']; icono: string; texto: string } {
    const q = c.cuadre;
    if (!q.archivos) return { tono: 'muted', icono: 'pi-minus-circle', texto: q.motivo ?? 'no hay ninguna descarga subida' };
    if (!q.cuadra) return { tono: 'bad', icono: 'pi-times-circle', texto: q.motivo ?? 'no cuadra' };
    return q.entrada === 'sin_testigo'
      ? { tono: 'ok', icono: 'pi-check-circle', texto: 'cuadra (no hay saldo anterior con que comparar la entrada)' }
      : { tono: 'ok', icono: 'pi-check-circle', texto: 'cuadra' };
  }

  /** [CB.73] La columna «Usar el banco». `accion`: cuadra y todavía no usa el banco. Lo que falta ya lo dice «Cuadre». */
  usar(c: CuentaEnCuadre): { tono: Veredicto['tono']; icono: string; texto: string; accion: boolean } {
    if (c.banco_desde) return { tono: 'ok', icono: 'pi-check-circle', texto: `usa el banco desde el ${this.fecha(c.banco_desde).slice(0, 5)}`, accion: false };
    if (c.cuadre.cuadra && c.cuadre.desde) return { tono: 'ok', icono: 'pi-check-circle', texto: 'puede usar el banco', accion: true };
    return { tono: 'muted', icono: 'pi-minus-circle', texto: 'todavía no', accion: false };
  }

  /** [CB.73] En la confirmación: con qué se comprobó la entrada de la descarga. */
  textoEntrada(c: CuentaEnCuadre): string {
    const q = c.cuadre;
    const rango = q.desde && q.hasta ? `del ${this.fecha(q.desde).slice(0, 5)} al ${this.fecha(q.hasta).slice(0, 5)}` : '';
    return q.entrada === 'cuadra' && q.testigo
      ? `Su descarga cuadra ${rango}, y abre en el saldo con que la cuenta cerró el ${this.fecha(q.testigo.fecha).slice(0, 5)}.`
      : `Su descarga cuadra ${rango}; no hay un saldo anterior de la cuenta con que comparar dónde abre.`;
  }

  /** [CB.60b] Lo que confirma quien pulsa sobre la sucursal: cuánto acertó lo aprendido del libro. */
  textoSucursal(c: CuentaEnCuadre): string {
    const s = c.sucursales;
    if (!s || !s.deducidas) return 'Del libro no se aprendió ninguna terminal ni tarjeta con su sucursal: los movimientos llegarán sin sucursal.';
    return `La sucursal sale de las terminales y tarjetas que se aprendieron del libro (acertó ${s.coinciden} de ${s.deducidas}); un movimiento sin una que ya se conozca llega sin sucursal.`;
  }

  /** [CB.60b] Pide confirmación: dice desde qué día, qué no se toca y que no hay botón para regresar. */
  pedirUsarElBanco(c: CuentaEnCuadre): void {
    if (!this.usar(c).accion || this.pasando() !== null) return;
    this.aConfirmar.set(c);
    this.confirm.confirm({
      key: 'usar-el-banco', header: `Usar el banco en ${c.alias}`,
      acceptLabel: 'Usar el banco', rejectLabel: 'Cancelar', rejectButtonStyleClass: 'p-button-text',
      accept: () => { this.aConfirmar.set(null); this.usarElBanco(c); },
      reject: () => this.aConfirmar.set(null),
    });
  }

  /** [CB.80] Una sola confirmación para todas las que cuadran (D3: la decide una persona, esta vez para varias). */
  pedirUsarTodas(): void {
    if (!this.listasParaUsar().length || this.pasando() !== null) return;
    this.confirm.confirm({
      key: 'usar-el-banco-todas', header: `Usar el banco en ${this.listasParaUsar().length} cuentas`,
      acceptLabel: 'Usar el banco en todas', rejectLabel: 'Cancelar', rejectButtonStyleClass: 'p-button-text',
      accept: () => { void this.usarTodas(); },
    });
  }

  /**
   * [CB.80] Las pasa UNA POR UNA por el mismo endpoint que el botón de cada fila (probado contra base real en
   * `test-newdb-bank-estado-de-cuenta`): cada cuenta en su transacción. Un fallo se dice con su motivo y no detiene a las
   * demás (fallos parciales, nunca un «falló todo» binario); las que fallan siguen con su botón.
   */
  async usarTodas(): Promise<void> {
    const cuentas = this.listasParaUsar().slice();
    if (!cuentas.length || this.pasando() !== null) return;
    this.pasando.set('todas');
    const ok: string[] = [], mal: string[] = [];
    let metidos = 0;
    for (let i = 0; i < cuentas.length; i++) {
      const c = cuentas[i];
      this.avanceTodas.set(`Pasando ${i + 1} de ${cuentas.length}: ${c.alias}…`);
      try {
        const r = await firstValueFrom(this.api.usarElBanco(c.id));
        ok.push(c.alias); metidos += r.metidos ?? 0;
      } catch (e) {
        const err = e as HttpErrorResponse;
        const motivos: string[] | undefined = err?.error?.motivos;
        mal.push(`${c.alias} (${motivos?.length ? motivos.join('; ') : this.mensaje(err, 'no se pudo')})`);
      }
    }
    this.pasando.set(null);
    this.avanceTodas.set('');
    if (ok.length) this.toast.add({ severity: mal.length ? 'warn' : 'success', life: 10000,
      summary: `${ok.length} de ${cuentas.length} cuentas ya usan el banco`,
      detail: `${ok.join(', ')}: ${metidos} movimientos de la descarga entraron a Movimientos.` });
    if (mal.length) this.toast.add({ severity: 'error', sticky: true, summary: `${mal.length} siguen con el libro`, detail: mal.join(' · ') });
    this.cargar();
    this.guardado.emit();
  }

  usarElBanco(c: CuentaEnCuadre): void {
    if (this.pasando() !== null) return;
    this.pasando.set(c.id);
    this.api.usarElBanco(c.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.pasando.set(null);
        this.toast.add(this.avisoDelUso(r));
        this.cargar();
        this.guardado.emit();
      },
      error: (e: HttpErrorResponse) => {
        this.pasando.set(null);
        const motivos: string[] | undefined = e?.error?.motivos;
        this.toast.add({ severity: 'error', summary: `${c.alias} sigue con el libro`, life: 8000,
          detail: motivos?.length ? motivos.join('; ') : this.mensaje(e, 'No se pudo pasar la cuenta al banco.') });
      },
    });
  }

  /** El resultado en palabras, con lo que quedó sin sucursal o sin categoría dicho, no escondido. */
  avisoDelUso(r: UsoDelBanco): { severity: 'success' | 'info' | 'warn'; summary: string; detail: string; life: number } {
    const desde = this.fecha(r.desde).slice(0, 5);
    if (r.ya_estaba) return { severity: 'info', summary: `${r.cuenta} ya usaba el banco desde el ${desde}`, detail: 'No se cambió nada.', life: 5000 };
    const partes = [r.metidos === 1 ? '1 movimiento de la descarga entró a Movimientos' : `${r.metidos} movimientos de la descarga entraron a Movimientos`];
    if (r.sin_sucursal) partes.push(`${r.sin_sucursal} sin sucursal`);
    if (r.sin_categoria) partes.push(`${r.sin_categoria} sin categoría`);
    if (r.libro_borrados) partes.push(`${r.libro_borrados} renglón(es) del libro quedaron reemplazados por los del banco`);
    // [BFU.2.5] Lo que estaba ligado a esos renglones: cuántas ligas pasaron y cuáles se quedaron sin pareja.
    if (r.religados) partes.push(`${r.religados} con pagos, confirmaciones o capturas ligados pasaron al banco`);
    if (r.sin_religar?.length) partes.push(`${r.sin_religar.length} sin pareja en el banco: ${r.sin_religar.slice(0, 3).map((x) => `${dmy(x.fecha)} ${money(x.importe)} (${x.ligas.join(', ')})`).join('; ')}${r.sin_religar.length > 3 ? '…' : ''}`);
    return { severity: r.sin_sucursal || r.sin_categoria || r.sin_religar?.length ? 'warn' : 'success', summary: `${r.cuenta} usa el banco desde el ${desde}`, detail: partes.join(' · '), life: 8000 };
  }

  /** El veredicto de una fila: lo que la persona tiene que saber o hacer, y si está lista para guardar. */
  veredicto(a: ArchivoEnLote): Veredicto {
    const r = a.revision;
    if (a.estado === 'leyendo') return { tono: 'muted', icono: 'pi-spin pi-spinner', texto: 'Leyendo…', listo: false };
    if (a.estado === 'guardando') return { tono: 'muted', icono: 'pi-spin pi-spinner', texto: 'Guardando…', listo: false };
    if (a.error) return { tono: 'bad', icono: 'pi-times-circle', texto: a.error, listo: false };
    if (!r) return { tono: 'muted', icono: 'pi-minus', texto: '—', listo: false };
    if (r.ya_subido) return { tono: 'muted', icono: 'pi-info-circle', texto: `Ya se subió el ${this.fechaHora(r.ya_subido.subido_el)}`, listo: false };
    if (!r.puede_confirmar) {
      const elegir = r.motivos_bloqueo.length === 1 && /elige la cuenta/.test(r.motivos_bloqueo[0]);
      return elegir ? { tono: 'warn', icono: 'pi-arrow-left', texto: 'Elige la cuenta', listo: false }
        : { tono: 'bad', icono: 'pi-times-circle', texto: 'No se puede: ' + r.motivos_bloqueo.join('; '), listo: false };
    }
    if (r.como_se_fijo === 'sin_testigo') {
      return a.aceptado ? { tono: 'warn', icono: 'pi-exclamation-triangle', texto: 'Listo, sin comprobar', listo: true }
        : { tono: 'warn', icono: 'pi-exclamation-triangle', texto: 'Ningún saldo lo comprueba', listo: false };
    }
    return { tono: 'ok', icono: 'pi-check-circle', texto: r.nuevos ? `Listo: ${r.nuevos} nuevos` : 'Listo: nada nuevo, sólo se registra', listo: true };
  }

  /** Un archivo soltado FUERA de la tarjeta no debe abrirse en el navegador y sacar a la persona de la pantalla. */
  @HostListener('window:dragover', ['$event'])
  @HostListener('window:drop', ['$event'])
  noAbrirFuera(ev: DragEvent): void {
    if (ev.dataTransfer?.types?.includes('Files')) ev.preventDefault();
  }

  alArrastrar(ev: DragEvent): void {
    if (!this.puedeSubir() || !ev.dataTransfer?.types?.includes('Files')) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
    this.encima.set(true);
  }

  alSoltar(ev: DragEvent): void {
    if (!this.puedeSubir()) return;
    ev.preventDefault();
    this.encima.set(false);
    void this.leerArchivos(Array.from(ev.dataTransfer?.files ?? []));
  }

  alElegir(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    void this.leerArchivos(files);
  }

  private async leerArchivos(files: File[]): Promise<void> {
    const leidos = await Promise.all(files.map((f) => new Promise<{ nombre: string; b64: string } | null>((res) => {
      const r = new FileReader();
      r.onload = () => res({ nombre: f.name, b64: String(r.result || '') });
      r.onerror = () => { this.falla(`No se pudo leer ${f.name}.`); res(null); };
      r.readAsDataURL(f);
    })));
    await this.agregarArchivos(leidos.filter((x): x is { nombre: string; b64: string } => !!x));
  }

  /** Agrega archivos al lote y los revisa uno por uno (en el servidor, sin guardar). */
  async agregarArchivos(archivos: { nombre: string; b64: string }[]): Promise<void> {
    const nuevos: ArchivoEnLote[] = archivos.map((x) => ({ id: this.siguienteId++, nombre: x.nombre, b64: x.b64, estado: 'leyendo', revision: null, cuentaElegida: null, aceptado: false, error: null }));
    this.lote.update((l) => [...l, ...nuevos]);
    for (const a of nuevos) await this.revisar(a.id, true);
  }

  /** La primera vez, si UNA cuenta coincide por saldo, la elige sola. */
  private async revisar(id: number, primera: boolean): Promise<void> {
    const a = this.lote().find((x) => x.id === id);
    if (!a) return;
    this.cambiar(id, { estado: 'leyendo', error: null });
    try {
      let r = await firstValueFrom(this.api.revisarEstadoBanco(a.b64, a.nombre, a.cuentaElegida));
      const coinciden = r.candidatas.filter((c) => c.coincide);
      if (primera && !r.cuenta && coinciden.length === 1) {
        r = await firstValueFrom(this.api.revisarEstadoBanco(a.b64, a.nombre, coinciden[0].id));
      }
      this.cambiar(id, { estado: 'leido', revision: r, cuentaElegida: r.como_se_fijo === 'en_archivo' ? null : (r.cuenta?.id ?? null) });
    } catch (e) {
      this.cambiar(id, { estado: 'error', error: this.mensaje(e as HttpErrorResponse, 'No se pudo leer el archivo.') });
    }
  }

  elegirCuenta(a: ArchivoEnLote, id: string | null): void {
    this.cambiar(a.id, { cuentaElegida: id, aceptado: false });
    void this.revisar(a.id, false);
  }

  aceptar(a: ArchivoEnLote, v: boolean): void { this.cambiar(a.id, { aceptado: v }); }

  quitar(a: ArchivoEnLote): void { this.lote.update((l) => l.filter((x) => x.id !== a.id)); }

  /** Guarda los listos uno por uno; los que fallan se quedan en el lote con su motivo. */
  async guardar(): Promise<void> {
    const listos = this.listos();
    if (!listos.length || this.guardando()) return;
    this.guardando.set(true);
    let ok = 0;
    let fallaron = 0;
    for (const a of listos) {
      this.cambiar(a.id, { estado: 'guardando' });
      try {
        await firstValueFrom(this.api.confirmarEstadoBanco(a.b64, a.nombre, a.cuentaElegida, a.aceptado));
        ok++;
        this.quitar(a);
      } catch (e) {
        fallaron++;
        const err = e as HttpErrorResponse;
        const motivos: string[] | undefined = err?.error?.motivos;
        this.cambiar(a.id, { estado: 'leido', error: motivos?.length ? 'No se guardó: ' + motivos.join('; ') : this.mensaje(err, 'No se pudo guardar.') });
      }
    }
    this.guardando.set(false);
    this.toast.add({
      severity: fallaron ? 'warn' : 'success', summary: 'Estados de cuenta', life: 5000,
      detail: fallaron ? `${ok} guardado(s) · ${fallaron} sin guardar: siguen en la lista con su motivo.` : `${ok} guardado(s).`,
    });
    if (ok) { this.cargar(); this.guardado.emit(); }
  }

  opciones(r: RevisionEstadoBanco) {
    return r.candidatas.map((c) => ({
      value: c.id,
      label: c.coincide ? `${c.alias} · su saldo coincide`
        : c.saldo_conocido === null ? `${c.alias} · sin saldo anterior` : `${c.alias} · cerró en ${this.pesos(c.saldo_conocido)}`,
    }));
  }
  banco(b: RevisionEstadoBanco['banco']): string { return BANCO[b] ?? b; }
  como(c: ComoSeFijoLaCuenta | 'cadena') { return COMO[c] ?? COMO.sin_testigo; }
  /** [BFU.1.3] Lo que dice la columna: si la cadena lo probó después, eso; si no, cómo se fijó al subirlo. */
  comoDe(f: ArchivoEstadoBanco): ComoSeFijoLaCuenta | 'cadena' { return f.cuenta_probada === 'cadena' ? 'cadena' : f.account_check; }
  /** Los numeric de Postgres llegan como string por JSON. */
  num(v: number | string | null | undefined): number | null { return v === null || v === undefined ? null : Number(v); }

  private cambiar(id: number, p: Partial<ArchivoEnLote>): void {
    this.lote.update((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  }
  private fecha(iso: string): string {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y.slice(2)}`;
  }
  private fechaHora(iso: string): string {
    return new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  private pesos(v: number): string {
    return Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  }
  private mensaje(e: HttpErrorResponse, defecto: string): string {
    const m = e?.error?.message;
    return typeof m === 'string' && m ? m.charAt(0).toUpperCase() + m.slice(1) + '.' : defecto;
  }
  private falla(detail: string): void {
    this.toast.add({ severity: 'error', summary: 'Estado de cuenta', detail, life: 6000 });
  }
}
