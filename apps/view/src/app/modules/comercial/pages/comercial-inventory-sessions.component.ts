import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { MultitareaService } from '../../../core/services/multitarea.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterModule } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { SelectModule } from 'primeng/select';
import { DialogModule } from 'primeng/dialog';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { InputNumberModule } from 'primeng/inputnumber';
import { MultiSelectModule } from 'primeng/multiselect';
import { InputTextModule } from 'primeng/inputtext';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { ComercialService, InventoryAssignment, InventoryCount, Warehouse, AssignableUser, AbcSummary, AnaquelParaPrueba, MAX_ANAQUELES_PRUEBA } from '../comercial.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { EMPTY, Observable, catchError, concat, forkJoin, of } from 'rxjs';
import { toArray } from 'rxjs/operators';
import { METODO_13_13 } from '../components/trece-mas-trece.api';
import { cuantos } from './cuantos';
import { PrepararSucursalComponent } from '../components/preparar-sucursal.component';
import { PegarEquipoComponent } from '../components/pegar-equipo.component';
import { cambiaronLosEquipos, equiposDe, equiposParaGuardar, equiposVigentes, textoDeEquipos, type EquiposPorPasillo } from './equipos-por-pasillo';
import { cambiosDeReserva, reservadosDeBodega, reservaVigente, reservasPorPersona, textoDeReserva } from './reserva-de-bodega';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { MOTIVO_REAL_APAGADO, realApagadoParaEsteFolio, type EstadoDeLaSucursal } from './inventario-real';

/**
 * Los estados en que un folio todavía ocupa su almacén. `open` y `ready_to_reconcile`
 * están en el CHECK de la tabla pero ningún escritor del backend los produce hoy
 * (medido 2026-10-06); se dejan porque el CHECK los admite y un folio viejo podría traerlos.
 */
const ACTIVOS = ['open', 'counting', 'review', 'ready_to_reconcile'];

/**
 * `[IC.13]` Cuánto silencio convierte un folio en "sin avanzar".
 *
 * ⚠️ Es una **convención de pantalla, no un umbral medido**: no hay registro de cuánto
 * tarda normalmente un conteo acá (los 6 folios de prod se cancelaron todos). Vive como
 * constante con nombre justamente para que se vea que alguien la eligió y se pueda
 * discutir, en vez de quedar como un `24 * 3600 * 1000` suelto adentro de un `if`.
 */
const HORAS_SIN_AVANZAR = 24;

/** Una opción del selector de personas. */
export interface OpcionPersona {
  label: string;
  value: string;
  /** `[ICR.13+13.E3]` El usuario con el que entra: el buscador también lo encuentra (no se pinta). */
  busca?: string;
}
/** Un grupo del selector: los de la sucursal que se cuenta, y el resto. */
export interface GrupoPersonas { label: string; items: OpcionPersona[]; }

/**
 * `[IC.27]` **Qué dice cada renglón de la lista de personas.** `Nombre — puesto · sucursal`, más
 * el aviso de que ya está comprometida en otro conteo abierto.
 *
 * No es adorno: desde que la lista es universal son **263 nombres** (medido en prod el
 * 2026-11-24) y hay nombres repetidos. Sin el puesto y la sucursal, elegir entre dos «Luis» es
 * adivinar; y traer a alguien que ya está contando en otra plaza se descubre el día del
 * inventario, cuando no llega.
 *
 * Vive fuera del componente para poder probarse sin levantar la pantalla entera.
 */
export function etiquetaDeAsignable(u: AssignableUser, folioActual?: string | null): string {
  const quien = u.nombre?.trim() || u.username;
  const donde = u.warehouse_code ? `suc. ${u.warehouse_code}` : 'oficina';
  const ocupado = u.folio_vivo && u.folio_vivo !== folioActual ? ` · ya en ${u.folio_vivo}` : '';
  return `${quien} — ${u.role_name} · ${donde}${ocupado}`;
}

/**
 * `[IC.27]` Dos grupos: **los del almacén que se cuenta arriba**, el resto abajo.
 *
 * Es el único orden que ayuda con 263 nombres — pero **no esconde a nadie**, porque el equipo se
 * arma justamente con gente de otras plazas y de oficinas: las 90 promotoras activas no tienen
 * sucursal registrada y caen siempre en el segundo grupo.
 */
/**
 * ⭐⭐ `[ICR.M23]` **El trabajo de un folio de doble conteo ciego son DOS vueltas, no una.**
 *
 * El avance se calculaba `items_counted / items_total` —o sea sólo la primera vuelta— y por eso
 * la barra llegaba al **100 % con la mitad del trabajo hecho**: terminada la primera pasada de un
 * folio ciego, la lista mostraba «2,033 / 2,033 (100 %)» mientras faltaba contar los 2,033 otra
 * vez. Quien supervisa lee justamente esa barra para decidir si el conteo puede cerrar, así que
 * el número que miraba para cerrar le decía que ya estaba.
 *
 * ⛔ No se arregla cambiando `items_counted` en el servidor: ese campo significa «SKUs con primer
 * conteo» y otra pantalla lo usa con ese significado. El servidor agrega `items_counted_2` y el
 * avance se **deriva** acá, que es donde se sabe que la unidad de trabajo es la captura, no el SKU.
 *
 * ⚠️ Mientras la API desplegada no mande `items_counted_2`, el campo llega `undefined` y el
 * avance queda **subestimado**, nunca inflado. Es el lado seguro del error: un folio se ve más
 * atrasado de lo que está, y nadie lo cierra a medias por creerle.
 */
export function avanceDelFolio(c: InventoryCount): { hechos: number; total: number; vueltas: number } {
  const skus = c.items_total ?? 0;
  const vueltas = c.blind_double_count ? 2 : 1;
  const hechos = (c.items_counted ?? 0) + (vueltas === 2 ? (c.items_counted_2 ?? 0) : 0);
  return { hechos, total: skus * vueltas, vueltas };
}

/** `[ICR.M23]` % del TRABAJO hecho. 0 si el folio no tiene snapshot (no se divide por cero). */
export function pctDelFolio(c: InventoryCount): number {
  const { hechos, total } = avanceDelFolio(c);
  if (!total) return 0;
  return Math.min(100, (hechos / total) * 100);
}

export function agruparContadores(
  users: AssignableUser[],
  almacen: string | null,
  folioActual: string | null,
): GrupoPersonas[] {
  const opt = (u: AssignableUser): OpcionPersona => ({ label: etiquetaDeAsignable(u, folioActual), value: u.id, busca: u.username });
  const aqui = almacen ? users.filter((u) => u.warehouse_code === almacen) : [];
  const resto = almacen ? users.filter((u) => u.warehouse_code !== almacen) : users;
  const grupos: GrupoPersonas[] = [];
  if (aqui.length) grupos.push({ label: `De la sucursal ${almacen} · ${aqui.length}`, items: aqui.map(opt) });
  if (resto.length)
    grupos.push({
      label: aqui.length ? `Otras sucursales y oficinas · ${resto.length}` : `Todo el personal activo · ${resto.length}`,
      items: resto.map(opt),
    });
  return grupos;
}
/** A partir de acá el aviso pasa de ámbar a rojo. Misma salvedad que el de arriba. */
const DIAS_ABANDONADO = 7;

/**
 * `[ICR.UI.J]` **Umbral de recuento de un inventario TOTAL: 5 %, sin pedirlo.** Decisión del PM
 * (2-dic): el total se abre con 3 controles (almacén, tipo, capitán); Edgar lo puede cambiar aquí.
 */
export const UMBRAL_TOTAL_PCT = 5;

/** `[ICR.UI.J]` Lo fijo del total, dicho en una línea (no se ofrece como opción). */
export const LINEA_DEL_TOTAL =
  `Un total congela los movimientos del almacén, se cuenta dos veces a ciegas por personas distintas, y lo que difiera de Kepler más de ${UMBRAL_TOTAL_PCT} % se recuenta.`;

/**
 * `[ICR.13+13.O6.C3]` Lo fijo de un total 13+13, en una línea. Una sola vuelta: lo que haga falta lo recuentan a
 * ciegas los recontadores de fuera y el supervisor del folio, y lo decide el motor (no un umbral contra Kepler).
 */
export const LINEA_DEL_13_13 =
  'Un 13+13 congela los movimientos del almacén desde el corte y se cuenta una sola vez; lo que haga falta lo recuentan a ciegas los recontadores de fuera, y el tercer conteo lo hace el supervisor del folio.';

/**
 * `[ICR.RD3c]` (D30, D31) La línea fija de un 13+13 con reconteo de diferencias: no hay tercer conteo ni muestra; lo que
 * siga sin cuadrar después del reconteo pasa a Prevención con lo que dice Kepler.
 */
export function lineaConDiferencias(prueba: boolean): string {
  return `Un 13+13 ${prueba ? 'de prueba no congela la tienda' : 'congela los movimientos del almacén desde el corte'} y se cuenta una sola vez; cada diferencia con Kepler la recuenta a ciegas otra persona, y lo que siga sin cuadrar pasa a Prevención.`;
}

/**
 * `[ICR.13+13.SIM]` La línea fija de un folio de PRUEBA. El simulacro del 7-dic: la línea decía «congela los movimientos»
 * junto a la casilla que dice «No congela la tienda» (el servidor no congela un folio de prueba: `freeze = es_prueba ?
 * false : …`). Las dos no pueden ser verdad a la vez.
 */
export function lineaDelFolio(metodo: string | null | undefined, prueba: boolean): string {
  if (!prueba) return metodo === METODO_13_13 ? LINEA_DEL_13_13 : LINEA_DEL_TOTAL;
  return metodo === METODO_13_13
    ? 'Un 13+13 de prueba no congela la tienda y se cuenta una sola vez; lo que haga falta lo recuentan a ciegas los recontadores de fuera, y el tercer conteo lo hace el supervisor del folio.'
    : `Un total de prueba no congela la tienda; se cuenta dos veces a ciegas por personas distintas, y lo que difiera de Kepler más de ${UMBRAL_TOTAL_PCT} % se recuenta.`;
}

/**
 * `[ICR.PB.4]` (segunda auditoría, rojo 3) Un 13+13 en preconteo de bodega. Su avance NO sale de sus renglones: antes del
 * corte sólo existen los productos ya capturados, todos contados, y la lista decía «Sin productos al abrir» o
 * «N / N (100 %)». Los dos eran falsos; el avance de la bodega está en su panel.
 */
export function enPreconteoDeBodega(c: { status: string; method?: string | null }): boolean {
  return c.status === 'open' && c.method === METODO_13_13;
}

/** `[ICR.13+13.O6.C3]` Los dos métodos del total. «Dos vueltas» primero: es el de siempre y el 13+13 se elige a propósito. */
export const METODOS_DEL_TOTAL: { label: string; value: 'dos_vueltas' | 'trece_mas_trece' }[] = [
  { label: 'Dos vueltas a ciegas', value: 'dos_vueltas' },
  { label: '13+13 (una vuelta y recuentos dirigidos)', value: 'trece_mas_trece' },
];

/**
 * ⭐ `[ICR.13+13.O6.C3]` El cuerpo EXACTO que «Abrir folio» manda para un total. Congelar, el umbral del 5 % y el
 * capitán son fijos del total (`[ICR.UI.J]`); el método decide la doble vuelta: el 13+13 es de una sola (el servidor
 * niega `blind_double_count: true` con un 400).
 * ⛔ No manda `signer_user_id`: el acta 13+13 la firma Edgar (D-F13, §3 de la especificación), no el capitán, y la
 * pantalla no inventa a quién. Sin firmante el folio se abre y se cuenta; nadie puede firmar su acta hasta que se fije
 * (la firma todavía no tiene ruta: se cierra con O6/O9).
 *
 * ⛔ Regla 13: este cuerpo se ejerce contra una base real en `recuento13.it.spec.ts` («C3-2»), con el MISMO literal
 * que fija su prueba de aquí (`comercial-inventory-sessions.trece.spec.ts`). Si cambia uno, cambia el otro.
 */
export function cuerpoDelTotal(o: {
  warehouse_id: string;
  metodo: 'dos_vueltas' | 'trece_mas_trece';
  capitan: string | null;
  prueba: boolean;
  anaqueles: string[];
  /** `[ICR.PB.4]` Abrir EN PRECONTEO: hoy sólo cuenta la bodega reservada; Kepler se toma al cortar. Sólo 13+13 real. */
  preconteo?: boolean;
  /** `[ICR.RD3c]` (D30) Conteo y un reconteo ciego de diferencias; lo que no cuadre pasa a Prevención. Sólo 13+13. */
  diferencias?: boolean;
}) {
  const trece = o.metodo === METODO_13_13;
  return {
    warehouse_id: o.warehouse_id,
    type: 'full' as const,
    freeze_movements: true,
    blind_double_count: !trece,
    recount_threshold_pct: UMBRAL_TOTAL_PCT,
    ...(o.capitan ? { captain_user_id: o.capitan } : {}),
    ...(trece ? { method: METODO_13_13 } : {}),
    // `[ICR.Z.PRUEBA]` Con la casilla: el folio de prueba con sus anaqueles.
    ...(o.prueba ? { aisle_ids: o.anaqueles } : {}),
    // `[ICR.PB.4]` El preconteo es del 13+13 de la tienda entera: con un folio de prueba no se manda.
    ...(trece && o.preconteo && !o.prueba ? { precount: true } : {}),
    // `[ICR.RD3c]` Sin la casilla no se manda nada: el 13+13 de siempre.
    ...(trece && o.diferencias ? { recount_flow: 'differences' as const } : {}),
  };
}

/** Lo que el diálogo «Abrir folio» necesita para decidir si se puede abrir. */
export interface FormAbrir {
  almacen: string | null;
  tipo: 'full' | 'cycle';
  /** `[EA-C1]` El método de un total. No viene elegido: nace vacío y se pide. */
  metodo?: 'dos_vueltas' | 'trece_mas_trece' | null;
  capitan: string | null;
  umbral: number | null;
  umbralAck: boolean;
  abcCargando: boolean;
  abcTotal: number;
  abcClaseValida: boolean;
  /** `[ICR.Z.PRUEBA]` Casilla «Folio de prueba» y cuántos anaqueles se eligieron. */
  prueba?: boolean;
  anaquelesPrueba?: number;
  /** `[ICR.13+13.E1]` La lista de personas no cargó: no hay capitán que elegir todavía. */
  personasFallo?: boolean;
  /** `[ICR.R6c]` (D43) Se sabe que el inventario real está apagado en la sucursal de este almacén. */
  realApagado?: boolean;
  /** `[ICR.FL.M5]` Se pidió contar la bodega antes y el mapa no tiene ni un anaquel de bodega (medido, no supuesto). */
  sinBodega?: boolean;
}

/**
 * `[ICR.UI.J]` Por qué «Abrir» está apagado, en palabras; `null` = se puede. En un total el
 * capitán es OBLIGATORIO (firma las actas) y el umbral no se pide (es fijo).
 */
export function motivoParaNoAbrir(f: FormAbrir): string | null {
  if (!f.almacen) return 'Elige el almacén.';
  if (f.tipo === 'full') {
    // `[EA-C1]` Antes nacía en «Dos vueltas»: quien no lo cambiaba abría el método equivocado y nada lo avisaba después.
    if (!f.metodo) return 'Elige el método: 13+13 o dos vueltas.';
    // `[ICR.R6c]` (D43) Un real donde está apagado no se abre: se dice antes de pedir lo demás.
    if (f.realApagado && !f.prueba) return MOTIVO_REAL_APAGADO;
    // `[ICR.13+13.F]` (D-FIRMA, 2026-12-08) En un 13+13 el acta la firma el capitán o Dirección; `cuerpoDelTotal` sigue sin
    // mandar firmante: al capitán lo dice el folio (`captain_user_id`).
    if (!f.capitan && f.personasFallo) return 'No se cargó la lista de personas: toca «Reintentar».';
    if (!f.capitan) return f.metodo === METODO_13_13 ? 'Elige al capitán: firma el acta.' : 'Elige al capitán: firma las actas.';
    const n = f.anaquelesPrueba ?? 0;
    if (f.sinBodega && !f.prueba) return 'Esta sucursal no tiene anaqueles de bodega en el mapa: apaga «Contar la bodega un día antes».';
    if (f.prueba && (n < 1 || n > MAX_ANAQUELES_PRUEBA)) return `Elige de 1 a ${MAX_ANAQUELES_PRUEBA} anaqueles para la prueba.`;
    return null;
  }
  if (f.abcCargando) return 'Leyendo la clasificación ABC…';
  if (f.abcTotal === 0 || !f.abcClaseValida) return 'Este almacén no tiene clase ABC que contar.';
  if (f.umbral == null) return 'Escribe el umbral de recuento.';
  if (f.umbral === 0 && !f.umbralAck) return 'Con umbral 0, confirma «Abrir sin umbral, a sabiendas».';
  return null;
}

/**
 * `[ICR.UI.J]` ¿Cerrar el diálogo perdería algo que la persona eligió? Lo que el sistema puso solo
 * (el capitán precargado) no cuenta como captura.
 */
export function hayCapturaAlAbrir(f: { almacen: string | null; capitan: string | null; capitanPorDefecto: string | null; contadores: number; supervisores: number; umbral: number | null }): boolean {
  return !!f.almacen || (f.capitan !== null && f.capitan !== f.capitanPorDefecto) || f.contadores > 0 || f.supervisores > 0 || f.umbral !== null;
}

/**
 * `[ICR.UI.S]` ¿Cambió quién cuenta o quién supervisa desde que se abrió «Asignar»? (el orden no
 * cuenta). Sin cambios, cerrar no pregunta nada.
 */
export function hayCambiosAlAsignar(
  base: { contadores: readonly string[]; supervisores: readonly string[]; recontadores?: readonly string[] },
  actual: { contadores: readonly string[]; supervisores: readonly string[]; recontadores?: readonly string[] },
): boolean {
  const igual = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');
  return !igual(base.contadores, actual.contadores) || !igual(base.supervisores, actual.supervisores) || !igual(base.recontadores ?? [], actual.recontadores ?? []);
}

/**
 * `[ICR.13+13.O6.C3]` Un 13+13 en curso se supervisa en su panel (`/trece`); cerrado o cancelado, en el detalle de
 * siempre. Lo usan la fila, su folio y su botón «Abrir»: si divergieran, el teclado y el ratón llevarían a dos lados.
 */
export function rutaDelFolio(c: { id: string; status: string; method?: string | null }): string[] {
  // `[ICR.PB.4]` 'open' = 13+13 en preconteo de bodega: también se lleva desde su panel (ahí se corta).
  // `[ICR.13+13.F]` 'ready_to_reconcile' = el acta 13+13 ya está firmada: su panel dice quién y cuándo.
  const enCurso = c.status === 'open' || c.status === 'counting' || c.status === 'review' || c.status === 'ready_to_reconcile';
  return c.method === METODO_13_13 && enCurso ? ['/almacen/inventory/sessions', c.id, 'trece'] : ['/almacen/inventory/sessions', c.id];
}

/**
 * `[ICR.13+13.F]` A dónde lleva la fila a quien sólo FIRMA el acta (Dirección, sin SUPERVISAR): al panel del 13+13 que
 * se está contando o ya se firmó. Cualquier otro folio no es suyo (el detalle pide SUPERVISAR): `null`, la fila no lleva.
 */
export function rutaDeLaFirma(c: { id: string; status: string; method?: string | null }): string[] | null {
  const firmable = c.status === 'counting' || c.status === 'review' || c.status === 'ready_to_reconcile';
  return c.method === METODO_13_13 && firmable ? ['/almacen/inventory/sessions', c.id, 'trece'] : null;
}

/** `[ICR.13+13.O6.C3]` Quien queda a la vez en «Contadores» y «Recontadores de fuera» (el servidor lo niega con 409). */
export function contadoresQueRecuentan(contadores: readonly string[], recontadores: readonly string[]): string[] {
  return contadores.filter((u) => recontadores.includes(u));
}

/**
 * Lista de folios de inventario + apertura de uno nuevo (supervisor).
 */
@Component({
  selector: 'app-comercial-inventory-sessions',
  standalone: true,
  imports: [PegarEquipoComponent, PrepararSucursalComponent, RouterLink, 
    CommonModule, FormsModule, RouterModule,
    ButtonModule, TableModule, TagModule, SelectModule, DialogModule, ToggleSwitchModule, InputNumberModule, MultiSelectModule, InputTextModule, ToastModule,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in">
      <p-toast></p-toast>


      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Inventarios físicos</h1>
          <p class="surf-page-sub">
            <b>{{ counts().length }}</b> folio{{ counts().length === 1 ? '' : 's' }}
            @if (hayTope()) { <span class="in-sub-note">· tope de la lista, puede haber más</span> }
            @if (activos() > 0) { <span class="in-sub-note">· <b>{{ activos() }}</b> en curso</span> }
            @if (congelando() > 0) { <span class="in-sub-warn">· <b>{{ congelando() }}</b> congelando su almacén</span> }
          </p>
        </div>
        <div class="in-head-actions">
          <!-- [IC.23] Abrir un folio exige SUPERVISAR en el backend (POST /open y /open-cycle).
               Quien sólo asigna no vería el botón fallar: no lo ve. -->
          @if (puedeSupervisar()) {
            <button pButton [outlined]="true" severity="secondary" size="small" (click)="abrirPreparar()"><span class="p-button-icon p-button-icon-left pi pi-list-check" aria-hidden="true"></span><span class="p-button-label">Revisar una sucursal</span></button>
            <button pButton size="small" (click)="openDialog()"><span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Abrir folio</span></button>
          }
          <button pButton [text]="true" severity="secondary" size="small" (click)="load()" [loading]="loading()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar la lista</span></button>
        </div>
      </header>

      <div class="dt-scope">
      <!-- [UIM.8] dt-stack va en class: p-table de PrimeNG 22 no tiene styleClass y nunca apiló. Lo que queda en styleClass
           sigue sin aplicarse (deuda de AUDITORIA, styleClass en p-table). Las celdas de varias piezas van en UN
           elemento (apilada, la celda es flex y sin envoltura cada pieza se reparte como columna aparte) y los botones
           con .dt-actions (al final, a 44 px). En la rejilla no cambia nada. -->
      <p-table [value]="counts()" [loading]="loading()" class="dt-stack dt-aire" styleClass="p-datatable-sm surf-table" [scrollable]="true">
        <ng-template #header>
          <tr>
            <th scope="col">Folio</th><th scope="col">Almacén</th><th scope="col">Tipo</th>
            <th scope="col">Avance</th><th scope="col">Estado</th>
            <th scope="col">Inicio</th><th scope="col">Última actividad</th>
            <th scope="col"><span class="sr-only">Acciones</span></th>
          </tr>
        </ng-template>
        <ng-template #body let-c>
          <tr
            class="comm-row-clickable"
            role="button"
            tabindex="0"
            [attr.aria-label]="enlaceDe(c) ? ('Abrir folio ' + c.folio) : ('Asignar quién cuenta el folio ' + c.folio)"
            [routerLink]="enlaceDe(c) ? multitarea.enlaceDetalle(enlaceDe(c)!) : null"
            (click)="enlaceDe(c) || !canAssign() ? null : abrirAsignar(c)"
            (keydown.enter)="activarFila(c)"
            (keydown.space)="$event.preventDefault(); activarFila(c)">
            <td role="cell" data-label="Folio" class="in-mono">
              @if (enlaceDe(c); as ruta) {
                <a class="surf-cell-link" [routerLink]="multitarea.enlaceDetalle(ruta)" [target]="multitarea.target()" (click)="$event.stopPropagation()">{{ c.folio }}</a>
              } @else {
                {{ c.folio }}
              }
            </td>
            <td role="cell" data-label="Almacén">{{ c.warehouse_code }} · {{ c.warehouse_name }}</td>
            <td role="cell" data-label="Tipo"><div>{{ c.type === 'full' ? 'Total' : 'Cíclico' }}@if (c.method === metodo13) { · 13+13 }
              <!-- [ICR.Z.PRUEBA] Un ensayo se ve como ensayo: su ajuste no va a Kepler. -->
              @if (c.es_prueba) { <p-tag value="PRUEBA" severity="warn" styleClass="in-prueba-tag" [attr.title]="'Folio de prueba: su ajuste no se captura en Kepler'"></p-tag> }
            </div></td>

            <!-- [IC.13] El avance es la única columna que responde "¿esto va?". -->
            <td role="cell" data-label="Avance" class="in-avance-cell"><div>
              @if (enPreconteoDeBodega(c)) {
                <span class="in-dim">Preconteo de bodega: su avance está en el panel</span>
              } @else if (!c.items_total) {
                <span class="in-dim">Sin productos al abrir</span>
              } @else {
                <div class="in-bar" [attr.aria-hidden]="true"><span [style.width.%]="pct(c)"></span></div>
                <span class="in-avance-txt" [class.in-avance-cero]="!c.items_counted">
                  {{ trabajo(c).hechos | number }} / {{ trabajo(c).total | number }}
                  <span class="in-dim">({{ pct(c) | number:'1.0-1' }}%)</span>
                </span>
                <!--
                  [ICR.M23] En doble conteo ciego el trabajo son DOS vueltas. Se dice, porque
                  si no el denominador parece el numero de SKUs y 50% se lee como "va a la
                  mitad de los productos" cuando significa "termino la primera vuelta".
                -->
                @if (c.blind_double_count) {
                  <span class="in-dim in-vueltas">2 vueltas · va en la {{ c.current_pass || 1 }}.ª</span>
                }
              }
            </div></td>

            <td role="cell" data-label="Estado"><div>
              <p-tag [value]="statusLabel(c.status, c.etapa_cierre)" [severity]="statusSeverity(c.status, c.etapa_cierre)"></p-tag>
              <!-- Congelado se marca SIEMPRE que el folio esté vivo, no recién a las 24 h:
                   es el dato que explica por qué el almacén no se mueve. -->
              @if (estaCongelando(c)) {
                <span class="in-chip in-chip-frio" title="Este folio bloquea pedidos y ajustes en su almacén mientras siga abierto"><i class="pi pi-lock" aria-hidden="true"></i> Congelado</span>
              }
              @if (alerta(c); as a) {
                <span class="in-chip" [class.in-chip-rojo]="a.grave" [class.in-chip-ambar]="!a.grave" [title]="a.detalle"><i class="pi pi-clock" aria-hidden="true"></i> {{ a.etiqueta }}</span>
              }
            </div></td>

            <td role="cell" data-label="Inicio">{{ c.started_at ? (c.started_at | date:'short') : '—' }}</td>

            <!-- NULL = nadie contó nunca. No se disfraza con started_at. -->
            <td role="cell" data-label="Última actividad" [title]="c.last_count_at ? (c.last_count_at | date:'medium') : 'Sin un solo escaneo registrado'">
              @if (c.last_count_at) {
                {{ hace(c.last_count_at) }}
              } @else {
                <span class="in-dim">Sin conteos</span>
              }
            </td>

            <td role="cell" class="dt-actions">
              @if (canAssign() && !esCerrado(c)) {
                <button pButton size="small" [text]="true" severity="secondary" (click)="$event.stopPropagation(); abrirAsignar(c)"><span class="p-button-icon p-button-icon-left pi pi-users" aria-hidden="true"></span><span class="p-button-label">Asignar</span></button>
              }
              @if (enlaceDe(c); as ruta) {
                <a pButton size="small" [text]="true" [routerLink]="multitarea.enlaceDetalle(ruta)" [target]="multitarea.target()" (click)="$event.stopPropagation()"><span class="p-button-icon p-button-icon-left pi pi-arrow-right" aria-hidden="true"></span><span class="p-button-label">Abrir</span></a>
              }
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage>
          <tr><td colspan="8" class="comm-empty-cell">
            <div class="comm-empty">
              <i class="pi pi-clipboard comm-empty-icon"></i>
              <!-- [IC.23] El consejo depende de quién mira: quien sólo asigna no puede abrir uno,
                   y decirle que lo haga es mandarlo a buscar un botón que no tiene. -->
              @if (puedeSupervisar()) {
                <span>No hay folios. Abre uno para empezar a contar.</span>
              } @else {
                <span>No hay folios abiertos en este momento. Cuando se abra uno, acá asignas quién cuenta.</span>
              }
            </div>
          </td></tr>
        </ng-template>
      </p-table>
      </div>

      <!-- [IC.23] Dialog: quién cuenta este folio. Es el trabajo del encargado de sucursal. -->
      <!-- [ICR.UI.S] Igual que «Abrir folio» (J): no se cierra con un toque afuera ni con Esc sin
           preguntar; con cambios sin guardar pide «¿Descartar los cambios?». X y Esc propios. -->
      <p-dialog [visible]="asignarVisible()" [modal]="true" [closable]="false" [closeOnEscape]="false"
                [draggable]="false" [dismissableMask]="false"
                [style]="{ width: '92vw', maxWidth: '460px' }"
                [contentStyle]="{ maxHeight: '72vh', overflow: 'auto' }"
                [breakpoints]="{ '640px': '96vw' }"
                (keydown.escape)="pedirCerrarAsignar()">
        <ng-template #header>
          <span class="in-dlg-head">Quién cuenta · <b class="in-mono">{{ asignarFolio()?.folio }}</b></span>
          <button pButton type="button" [text]="true" severity="secondary" [rounded]="true" class="in-dlg-x" (click)="pedirCerrarAsignar()" aria-label="Cerrar"><span class="p-button-icon pi pi-times" aria-hidden="true"></span></button>
        </ng-template>
        @if (asignarCargando()) {
          <p class="in-dim">Leyendo quién está asignado…</p>
        } @else {
          <div class="in-form">
            <!-- [ICR.FL.M5] Esta ventana se abre sola y tapaba el aviso de que el folio quedó en pre-captura. -->
            @if (asignarFolio(); as af) { @if (enPreconteoDeBodega(af)) {
              <p class="in-fijo">Hoy sólo se cuenta la <b>bodega</b>: elige abajo quién la tiene reservada. Los demás cuentan después del corte.</p>
            } }
            <label>Contadores</label>
            <p-multiselect [options]="counterGroups()" [(ngModel)]="selCounters" optionLabel="label" optionValue="value" filterBy="label,busca"
                           [group]="true" optionGroupLabel="label" optionGroupChildren="items"
                           placeholder="Busca a cualquier persona activa" [filter]="true" display="chip"
                           filterPlaceHolder="Nombre, usuario, puesto o sucursal"
                           styleClass="in-w-full" appendTo="body" scrollHeight="45vh"
                           [panelStyle]="{ maxWidth: '92vw' }"></p-multiselect>
            <small>Cualquier persona activa puede contar este folio: quien quede asignado entra
              aunque su puesto no cuente inventarios, y deja de entrar cuando el folio cierra.</small>
            <!-- [ICR.8E.11] La lista del equipo llega en Excel o WhatsApp: se pega y dice quién no tiene cuenta. -->
            <app-pegar-equipo [cuentas]="counterUsers()" [contadores]="selCounters()" [folio]="asignarFolio()?.folio ?? null" (agregar)="agregarContadores($event)"></app-pegar-equipo>

            <!-- [ICR.PB.2] La bodega reservada: de los contadores, quiénes cuentan la bodega. -->
            @if (asignarFolio()?.type === 'full') {
              <label for="in-bodega">Bodega reservada para</label>
              <p-multiselect inputId="in-bodega" [options]="bodegaOpts()" [ngModel]="bodegaVigente()" (ngModelChange)="selBodega.set($event)"
                             optionLabel="label" optionValue="value"
                             [placeholder]="selCounters().length ? 'Cualquier contador' : 'Primero elige contadores'"
                             [disabled]="!selCounters().length" display="chip"
                             class="in-w-full" appendTo="body" scrollHeight="45vh"
                             [panelStyle]="{ maxWidth: '92vw' }"></p-multiselect>
              <small>{{ textoDeReserva(bodegaVigente().length) }}</small>
            }

            <!-- [ICR.PB.8] Equipos por pasillo: opcional y plegado; sin equipos la app reparte sola. -->
            @if (asignarFolio()?.type === 'full' && pasillos().length > 1) {
              <details class="in-equipos" [open]="equiposAbiertos()" (toggle)="equiposAbiertos.set($any($event.target).open)">
                <summary>Equipos por pasillo <span class="in-dim">{{ conEquipo() ? conEquipo() + ' de ' + pasillos().length + ' pasillos con equipo' : 'opcional' }}</span></summary>
                @if (selCounters().length) {
                  <ul>
                    @for (p of pasillos(); track p.key) {
                      <li>
                        <label [for]="'in-pas-' + p.key"><b class="in-mono">{{ p.key }}</b> <span class="in-dim">{{ p.racks }} {{ p.racks === 1 ? 'anaquel' : 'anaqueles' }}</span></label>
                        <p-multiselect [inputId]="'in-pas-' + p.key" [options]="bodegaOpts()" [ngModel]="equipoDe(p.key)" (ngModelChange)="ponerEquipo(p.key, $event)"
                                       optionLabel="label" optionValue="value" placeholder="Sin equipo"
                                       class="in-w-full" appendTo="body" scrollHeight="45vh"
                                       [panelStyle]="{ maxWidth: '92vw' }"></p-multiselect>
                      </li>
                    }
                  </ul>
                }
              </details>
              <small>{{ selCounters().length ? textoDeLosEquipos() : 'Primero elige contadores.' }}</small>
            } @else if (pasillosFallo()) {
              <small>No se pudieron leer los pasillos: los equipos quedan como estaban.</small>
            }

            <label>Supervisores responsables</label>
            <p-multiselect [options]="supervisorOpts()" [(ngModel)]="selSupervisors" optionLabel="label" optionValue="value" filterBy="label,busca"
                           placeholder="Sin asignar" [filter]="true" display="chip"
                           styleClass="in-w-full" appendTo="body" scrollHeight="45vh"
                           [panelStyle]="{ maxWidth: '92vw' }"></p-multiselect>
            <small>Acá sólo aparece quien puede abrir el folio y ver lo que dice Kepler.</small>

            <!-- [ICR.13+13.O6.C3] Un 13+13 lleva recontadores de fuera: recuentan a ciegas lo que el motor les manda. -->
            @if (asignarFolio()?.method === metodo13) {
              <label for="in-recontadores">Recontadores de fuera</label>
              <p-multiselect inputId="in-recontadores" [options]="counterGroups()" [(ngModel)]="selRecounters" optionLabel="label" optionValue="value" filterBy="label,busca"
                             [group]="true" optionGroupLabel="label" optionGroupChildren="items"
                             placeholder="Sin recontadores" [filter]="true" display="chip"
                             filterPlaceHolder="Nombre, usuario, puesto o sucursal"
                             class="in-w-full" appendTo="body" scrollHeight="45vh"
                             [panelStyle]="{ maxWidth: '92vw' }"></p-multiselect>
              <small>No cuentan anaqueles: recuentan desde su teléfono, en «Recontar», lo que se les asigna. Nadie puede ser contador y recontador del mismo folio.</small>
            }

            <!-- [ICR.Z1.29] El capitán (total): ve todas las zonas, las reparte y firma el acta. Se guarda al elegirlo. -->
            @if (asignarFolio()?.type === 'full') {
              <label for="in-capitan-asig">Capitán</label>
              <p-select inputId="in-capitan-asig" [options]="supervisorOpts()" [ngModel]="capitanAsignar()" (ngModelChange)="cambiarCapitan($event)"
                        optionLabel="label" optionValue="value" [filter]="true" filterBy="label,busca" filterPlaceholder="Nombre, usuario, puesto o sucursal" placeholder="Sin capitán"
                        styleClass="in-w-full" appendTo="body" [disabled]="capitanGuardando()"></p-select>
              <small>{{ asignarFolio()?.method === metodo13 ? 'Ve todas las zonas, las reparte y firma el acta (o Dirección). Se guarda al elegirlo.' : 'Ve todas las zonas, las reparte y firma el acta. Se guarda al elegirlo.' }}</small>
            }
          </div>
        }
        <ng-template #footer>
          <span class="in-confirma" [class.in-confirma--on]="confirmarDescarteAsignar()" [attr.aria-hidden]="!confirmarDescarteAsignar()">
            <span id="in-confirma-asig-txt">¿Descartar los cambios?</span>
            <button pButton type="button" severity="danger" [outlined]="true" [tabindex]="confirmarDescarteAsignar() ? 0 : -1" (click)="descartarAsignar()" aria-describedby="in-confirma-asig-txt"><span class="p-button-label">Descartar</span></button>
          </span>
          <button pButton [text]="true" severity="secondary" (click)="pedirCerrarAsignar()"><span class="p-button-label">{{ confirmarDescarteAsignar() ? 'Seguir editando' : 'Cancelar' }}</span></button>
          <button pButton [loading]="asignarGuardando()" [disabled]="asignarCargando()" (click)="guardarAsignacion()"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Guardar</span></button>
        </ng-template>
      </p-dialog>

      <!-- Dialog: abrir folio.
           [ICR.UI.J] No se cierra al tocar fuera ni con Esc sin preguntar: si ya hay algo capturado,
           pide «¿Descartar lo capturado?». El cierre lo maneja la pantalla (closable en falso),
           con su propia X y su Esc. -->
      <p-dialog [(visible)]="dialogVisible" [modal]="true" [closable]="false" [closeOnEscape]="false"
                [draggable]="false" [dismissableMask]="false"
                [style]="{ width: '92vw', maxWidth: '460px' }"
                [contentStyle]="{ maxHeight: '72vh', overflow: 'auto' }"
                [breakpoints]="{ '640px': '96vw' }"
                (keydown.escape)="pedirCerrarAbrir()">
        <ng-template #header>
          <span class="in-dlg-head">Abrir folio de inventario</span>
          <button pButton type="button" [text]="true" severity="secondary" [rounded]="true" class="in-dlg-x" (click)="pedirCerrarAbrir()" aria-label="Cerrar"><span class="p-button-icon pi pi-times" aria-hidden="true"></span></button>
        </ng-template>
        <div class="in-form">
          <label for="in-almacen">Almacén</label>
          <!-- Forma explícita, NO banana-in-a-box + (ngModelChange): los dos handlers LEEN
               la señal que acaban de cambiar, y con el banana el orden dependería del orden
               de los atributos. Acá el .set() corre primero porque está escrito primero. -->
          <p-select inputId="in-almacen" [options]="warehouses()" [ngModel]="formWarehouse()" (ngModelChange)="formWarehouse.set($event); onAlmacenChange()" optionLabel="label" optionValue="id" placeholder="Elige el almacén" styleClass="in-w-full" [filter]="true" appendTo="body"></p-select>

          <label for="in-tipo">Tipo de conteo</label>
          <p-select inputId="in-tipo" [options]="typeOptions" [ngModel]="formType()" (ngModelChange)="formType.set($event); onTipoChange()" optionLabel="label" optionValue="value" styleClass="in-w-full" appendTo="body"></p-select>

          <!-- [ICR.UI.J] Total = 3 controles (almacén, tipo, capitán). Congelar, contar dos veces a
               ciegas y el umbral del 5 % son FIJOS en un total: se dicen en una línea, no se piden. -->
          @if (formType() === 'full') {
            <label for="in-metodo">Método</label>
            <p-select inputId="in-metodo" [options]="metodosDelTotal" [ngModel]="formMetodo()" (ngModelChange)="formMetodo.set($event)"
                      optionLabel="label" optionValue="value" placeholder="Elige el método" class="in-w-full" appendTo="body"></p-select>
            @if (formMetodo()) {
              @if (conDiferencias()) {
                <p class="in-fijo">{{ lineaConDiferencias(formPrueba()) }}</p>
              } @else {
                <p class="in-fijo">{{ lineaDelFolio(formMetodo(), formPrueba()) }}</p>
              }
            }
            <!-- [ICR.RD3c] (D30) Conteo y un reconteo ciego de diferencias. Encendido por omisión (Edgar, 2026-12-24): apagarlo abre el flujo con tercer conteo. -->
            @if (formMetodo() === metodo13) {
              <div class="in-toggle-row">
                <p-toggleswitch inputId="in-diferencias" [ngModel]="formDiferencias()" (ngModelChange)="formDiferencias.set($event)"></p-toggleswitch>
                <div>
                  <label for="in-diferencias" class="in-toggle-label">Recuento de diferencias</label>
                </div>
              </div>
            }
            <!-- [ICR.PB.4] La bodega se cuenta un día antes: el folio se abre hoy y se corta el día del inventario. -->
            @if (formMetodo() === metodo13 && !formPrueba()) {
              <div class="in-toggle-row">
                <p-toggleswitch inputId="in-preconteo" [ngModel]="formPreconteo()" (ngModelChange)="formPreconteo.set($event); onPreconteoChange()"></p-toggleswitch>
                <div>
                  <label for="in-preconteo" class="in-toggle-label">Contar la bodega un día antes</label>
                  <small>Hoy sólo cuenta quien tenga la bodega reservada; la tienda sigue vendiendo hasta el corte.@if (formPreconteo() && anaquelesDeBodega(); as nb) { Esta sucursal tiene {{ nb }} {{ nb === 1 ? 'anaquel' : 'anaqueles' }} de bodega.}</small>
                </div>
              </div>
            }
            <div class="in-aviso" role="note">
              <i class="pi pi-clock" aria-hidden="true"></i>
              @if (conPreconteo()) {
                <span>Lo que dice Kepler se toma <b>al cortar</b>, el día del inventario, con la tienda cerrada.
                  Cada anaquel de bodega que se termina queda sellado: hasta el corte no se le mete ni se le saca nada.</span>
              } @else if (formPrueba()) {
                <span>Lo que dice Kepler se toma <b>al abrir</b>, y esa es la hora de corte. La tienda sigue vendiendo.</span>
              } @else {
                <span>Lo que dice Kepler se toma <b>al abrir</b>, y esa es la hora de corte.
                  Ábrelo <b>con la tienda cerrada</b> y sin documentos pendientes de capturar.</span>
              }
            </div>
            <label for="in-capitan">Capitán del inventario</label>
            @if (canAssign()) {
              <p-select inputId="in-capitan" [options]="supervisorOpts()" [ngModel]="formCaptain()" (ngModelChange)="formCaptain.set($event)"
                        optionLabel="label" optionValue="value" placeholder="Elige al capitán" [filter]="true"
                        filterBy="label,busca" filterPlaceholder="Nombre, usuario, puesto o sucursal"
                        styleClass="in-w-full" appendTo="body"></p-select>
              <!-- [ICR.13+13.E1] Un selector vacío no dice por qué: si la lista no cargó, se dice y se reintenta. -->
              @if (personasFallo()) {
                <div class="in-aviso" role="alert">
                  <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                  <span>No se pudo cargar la lista de personas. <button pButton type="button" [text]="true" size="small" (click)="cargarPersonas()"><span class="p-button-label">Reintentar</span></button></span>
                </div>
              }
            } @else {
              <p class="in-fijo">Tú: <b>{{ yo()?.username }}</b></p>
            }
            <small>{{ formMetodo() === metodo13 ? 'Reparte las zonas, responde por el inventario y firma el acta (o Dirección).' : 'Responde por el inventario y firma las actas.' }}</small>

            <!-- [ICR.Z.PRUEBA] El ensayo del proceso completo con 1 a 3 anaqueles. -->
            <div class="in-toggle-row">
              <p-toggleswitch inputId="in-prueba" [ngModel]="formPrueba()" (ngModelChange)="formPrueba.set($event); onPruebaChange()"></p-toggleswitch>
              <div>
                <label for="in-prueba" class="in-toggle-label">Folio de prueba (1 a 3 anaqueles)</label>
                <small>Para ensayar todo el proceso con pocos anaqueles. <b>No congela la tienda</b> y su ajuste <b>no se captura en Kepler</b>.</small>
              </div>
            </div>
            @if (formPrueba()) {
              <label for="in-anaqueles">Anaqueles de la prueba</label>
              @if (!formWarehouse()) {
                <small class="in-dim">Elige primero el almacén.</small>
              } @else if (anaquelesCargando()) {
                <small class="in-dim">Leyendo los anaqueles del mapa…</small>
              } @else if (anaquelesError()) {
                <div class="in-aviso" role="alert">
                  <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                  <span>No se pudieron leer los anaqueles. <button pButton type="button" [text]="true" size="small" (click)="cargarAnaqueles()"><span class="p-button-label">Reintentar</span></button></span>
                </div>
              } @else if (!anaquelesOpts().length) {
                <div class="in-aviso" role="note">
                  <i class="pi pi-map" aria-hidden="true"></i>
                  <span>Este almacén <b>no tiene anaqueles en el mapa</b>. Captúralos primero en Ubicaciones.</span>
                </div>
              } @else {
                <p-multiselect inputId="in-anaqueles" [options]="anaquelesOpts()" [ngModel]="formAnaqueles()" (ngModelChange)="formAnaqueles.set($event)"
                               optionLabel="label" optionValue="value" optionDisabled="disabled" [selectionLimit]="maxAnaqueles"
                               placeholder="Elige de 1 a 3 anaqueles" [filter]="true" filterPlaceHolder="Código o pasillo"
                               display="chip" [showToggleAll]="false" styleClass="in-w-full" appendTo="body" scrollHeight="45vh"
                               [panelStyle]="{ maxWidth: '92vw' }"></p-multiselect>
                <small>{{ resumenAnaqueles() }}</small>
              }
            }

            <!-- [ICR.R6c] (D43) Un real se abre solo donde el inventario real esta encendido. -->
            @if (formWarehouse() && !formPrueba()) {
              @if (realEstado()?.estado === 'apagado' || realEstado()?.estado === 'sin_tabla') {
                <div class="in-aviso" role="alert">
                  <i class="pi pi-lock" aria-hidden="true"></i>
                  <span>El inventario real está <b>apagado</b> en este almacén: aquí sólo se abre un folio de prueba. Se enciende cuando su simulacro está aprobado.</span>
                </div>
                @if (puedeHabilitarReal() && realEstado()?.estado === 'apagado') {
                  <label for="in-real-nota">Por qué se enciende</label>
                  <input pInputText id="in-real-nota" class="in-w-full" autocomplete="off" maxlength="300" enterkeyhint="done"
                         placeholder="Simulacro aprobado el…" [ngModel]="realNota()" (ngModelChange)="realNota.set($event)" />
                  <button pButton type="button" [outlined]="true" class="in-real-btn" [loading]="realGuardando()" [disabled]="!realNota().trim()" (click)="cambiarReal(true)">
                    <span class="p-button-icon p-button-icon-left pi pi-lock-open" aria-hidden="true"></span><span class="p-button-label">Encender el inventario real aquí</span>
                  </button>
                }
              } @else if (realEstado()?.estado === 'encendido' && puedeHabilitarReal()) {
                <small class="in-dim">Inventario real encendido aquí{{ realEstado()?.updated_by ? ' por ' + realEstado()?.updated_by : '' }}{{ realEstado()?.nota ? ': ' + realEstado()?.nota : '' }}.
                  <button pButton type="button" [text]="true" size="small" [loading]="realGuardando()" (click)="cambiarReal(false)"><span class="p-button-label">Apagar</span></button>
                </small>
              } @else if (realError()) {
                <div class="in-aviso" role="alert">
                  <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                  <span>No se pudo leer si el inventario real está encendido aquí. <button pButton type="button" [text]="true" size="small" (click)="cargarReal()"><span class="p-button-label">Reintentar</span></button></span>
                </div>
              }
            }
          }

          <!-- [IC.13] El cíclico de verdad: acotado por clase ABC. Antes esta opción
               mandaba un folio TOTAL con la etiqueta "parcial" y congelaba la sucursal. -->
          @if (formType() === 'cycle') {
            <label>Clase ABC a contar</label>
            @if (abcCargando()) {
              <small class="in-dim">Leyendo la clasificación ABC del almacén…</small>
            } @else if (!formWarehouse()) {
              <small class="in-dim">Elige primero el almacén.</small>
            } @else if (abcTotal() === 0) {
              <div class="in-aviso">
                <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                <span>Este almacén <b>no tiene clasificación ABC</b>, así que no se puede acotar el conteo.
                  Corre <b>Recalcular ABC</b> en la pestaña <b>Cíclico (ABC)</b>, o abre un conteo <b>Total</b>.</span>
              </div>
            } @else {
              <p-select [options]="abcOptions()" [(ngModel)]="formAbcClass" optionLabel="label" optionValue="value"
                        styleClass="in-w-full" appendTo="body"></p-select>
              <label>Cuántos productos como máximo</label>
              <p-inputnumber [(ngModel)]="formMaxItems" [min]="1" [max]="2000" [showButtons]="true" styleClass="in-w-full"></p-inputnumber>
              <small>Toma los de mayor valor del año en la clase elegida. El folio cuenta <b>sólo</b> esos productos.</small>
            }

            <div class="in-toggle-row">
              <p-toggleswitch [(ngModel)]="formFreeze"></p-toggleswitch>
              <div>
                <span class="in-toggle-label">Congelar movimientos</span>
                <small>Bloquea pedidos y ajustes en todo el almacén. <b>En un conteo cíclico normalmente va apagado</b>: se cuenta sin parar la operación.</small>
              </div>
            </div>
            <div class="in-toggle-row">
              <p-toggleswitch [(ngModel)]="formBlind"></p-toggleswitch>
              <div>
                <span class="in-toggle-label">Contar dos veces, a ciegas</span>
                <small>Cada producto lo cuentan dos personas distintas sin ver lo que dice Kepler; si no coinciden, se recuenta.</small>
              </div>
            </div>

            <!--
              [ICR.M7] El umbral **nace vacío**, no en cero (en el cíclico; en el total es fijo).

              Medido el 2026-11-27: los 8 folios de toda la historia tienen 0.00, y este campo
              arrancaba en signal(0). O sea que el cero nunca fue una decisión de nadie: era el
              default de un formulario. Y con cero quedan apagadas DOS protecciones, no una.
              Por eso elegir cero exige una declaración aparte, que es lo que el backend pide.

              ⛔ Sin acentos graves acá dentro: la plantilla es un template literal de JS y un
              acento grave en un comentario HTML lo CIERRA. Ya pasó al escribir esto.
            -->
            <label for="in-umbral">Umbral de recuento (%)</label>
            <p-inputnumber inputId="in-umbral" [(ngModel)]="formThreshold" [min]="0" [max]="100" [maxFractionDigits]="2"
                           placeholder="Sin definir" styleClass="in-w-full"></p-inputnumber>
            <small>Si los dos conteos coinciden pero difieren de lo que dice Kepler más que este %, el producto se recuenta en vez de darse por bueno.</small>

            @if (formThreshold() === 0) {
              <div class="in-toggle-row">
                <p-toggleswitch [(ngModel)]="formThresholdAck"></p-toggleswitch>
                <div>
                  <span class="in-toggle-label">Abrir sin umbral, a sabiendas</span>
                  <small>
                    Con 0 se apagan dos cosas: una diferencia grande contra Kepler
                    <b>se da por buena sola</b> aunque dos personas hayan contado lo mismo, y el folio
                    <b>se puede cerrar sin que nadie escriba el motivo</b> de esa diferencia.
                  </small>
                </div>
              </div>
            }

            @if (canAssign()) {
              <label>Contadores (quiénes van a contar)</label>
              <p-multiselect [options]="counterGroups()" [(ngModel)]="selCounters" optionLabel="label" optionValue="value" filterBy="label,busca"
                             [group]="true" optionGroupLabel="label" optionGroupChildren="items"
                             placeholder="Busca a cualquier persona activa" [filter]="true" display="chip"
                             filterPlaceHolder="Nombre, usuario, puesto o sucursal"
                             styleClass="in-w-full" appendTo="body" scrollHeight="45vh"
                             [panelStyle]="{ maxWidth: '92vw' }"></p-multiselect>
              <label>Supervisores responsables</label>
              <p-multiselect [options]="supervisorOpts()" [(ngModel)]="selSupervisors" optionLabel="label" optionValue="value" filterBy="label,busca"
                             placeholder="Sin asignar" [filter]="true" display="chip"
                             styleClass="in-w-full" appendTo="body" scrollHeight="45vh"
                             [panelStyle]="{ maxWidth: '92vw' }"></p-multiselect>
            }
          }
        </div>
        <ng-template #footer>
          <!-- La confirmación se reserva con visibility (no aparece moviendo botones bajo el dedo):
               «Descartar» entra a la IZQUIERDA de Cancelar/Abrir, que no se mueven. -->
          <span class="in-confirma" [class.in-confirma--on]="confirmarDescarte()" [attr.aria-hidden]="!confirmarDescarte()">
            <span id="in-confirma-txt">¿Descartar lo capturado?</span>
            <button pButton type="button" severity="danger" [outlined]="true" [tabindex]="confirmarDescarte() ? 0 : -1" (click)="descartarAbrir()" aria-describedby="in-confirma-txt"><span class="p-button-label">Descartar</span></button>
          </span>
          <button pButton [text]="true" severity="secondary" (click)="pedirCerrarAbrir()"><span class="p-button-label">{{ confirmarDescarte() ? 'Seguir capturando' : 'Cancelar' }}</span></button>
          <button pButton [loading]="opening()" [disabled]="!puedeAbrir()" (click)="open()"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Abrir el folio</span></button>
          @if (porQueNoAbre(); as pq) { <small class="in-porque" role="status">{{ pq }}</small> }
        </ng-template>
      </p-dialog>
      <app-preparar-sucursal [(visible)]="preparar" [almacenes]="warehouses()" />
    </div>
  `,
  styles: [`
    /* Tokens de libs/design-tokens/tokens.css, SIN fallback de color: un fallback acá
       clavaría el valor de modo claro y en dark se leería mal. Los nombres se verificaron
       contra el archivo: --danger-soft-* y --surface-3 NO existen; son
       --bad-soft-* y --hover-bg. */
    .in-dlg-head { font-weight: 600; }
    .in-mono { font-family: var(--font-mono, monospace); font-weight: 600; }
    .in-dim { color: var(--text-muted); }
    .in-sub-note { color: var(--text-muted); }
    .in-sub-warn { color: var(--warn-soft-fg); font-weight: 600; }

    .in-chip { display: inline-flex; align-items: center; gap: .25rem; margin-left: .4rem; font-size: .72rem; font-weight: 600; padding: .1rem .4rem; border-radius: var(--r-pill, 999px); white-space: nowrap; }
    .in-chip i { font-size: .7rem; }
    .in-chip-ambar { color: var(--warn-soft-fg); background: var(--warn-soft-bg); }
    .in-chip-rojo { color: var(--bad-soft-fg); background: var(--bad-soft-bg); }
    .in-chip-frio { color: var(--info-soft-fg); background: var(--info-soft-bg); }

    .in-avance-cell { min-width: 9.5rem; }
    .in-bar { height: 4px; border-radius: var(--r-pill, 999px); background: var(--hover-bg); overflow: hidden; margin-bottom: .2rem; }
    .in-bar > span { display: block; height: 100%; background: var(--action); }
    .in-avance-txt { font-size: .75rem; font-variant-numeric: tabular-nums; }
    /*
      [ICR.M23] «2 vueltas · va en la 1.ª» debajo del avance, SOLO en folios de doble conteo
      ciego. Renglon propio y no al lado: en la celda angosta de la tabla competia con la
      fraccion y las dos quedaban ilegibles.
    */
    .in-vueltas { display: block; font-size: .7rem; line-height: 1.3; }
    .in-avance-cero { color: var(--warn-soft-fg); font-weight: 600; }

    .in-aviso { display: flex; gap: .5rem; align-items: flex-start; font-size: .78rem; line-height: 1.35; color: var(--warn-soft-fg); background: var(--warn-soft-bg); padding: .5rem .6rem; border-radius: var(--r-md, 8px); }
    .in-aviso i { margin-top: .1rem; }
    .in-real-btn { align-self: flex-start; min-height: 44px; }

    .in-head-actions { display: flex; gap: .5rem; }
    .in-form { display: flex; flex-direction: column; gap: .4rem; }
    .in-form label { font-size: .8rem; font-weight: 600; color: var(--text-muted, #78716c); margin-top: .6rem; }
    :host ::ng-deep .in-w-full { width: 100%; }
    /* [ICR.PB.8] Equipos por pasillo: un renglón por pasillo, el nombre a la izquierda y las personas a la derecha. */
    .in-equipos { margin-top: var(--sp-3); }
    .in-equipos > summary { min-height: 44px; display: list-item; align-content: center; cursor: pointer; font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .in-equipos > summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .in-equipos > summary .in-dim { font-weight: 400; }
    .in-equipos ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-2); }
    .in-equipos li { display: grid; grid-template-columns: 7rem minmax(0, 1fr); align-items: center; gap: var(--sp-2); }
    .in-equipos li label { margin: 0; color: var(--text-main); font-weight: 400; }
    .in-equipos li label b { margin-right: var(--sp-2); } /* sin aire, «BA» y «12 anaqueles» se leían «BA12 anaqueles» */
    .in-toggle-row { display: flex; gap: .75rem; align-items: flex-start; margin-top: .9rem; }
    /* [ICR.FL.M5] En el teléfono el texto aplastaba el interruptor y no se veía si estaba prendido. */
    .in-toggle-row > p-toggleswitch { flex: none; }
    .in-toggle-label { font-weight: 600; display: block; }
    .in-toggle-row small { color: var(--text-muted, #78716c); }
    /* [ICR.M7] Lleva icono y texto además del tono: el color no es el único portador. */
    .in-umbral-falta { color: var(--warn-soft-fg); font-weight: 600; }
    /* [ICR.UI.J] Abrir folio: lo fijo del total en una línea; el porqué de un Abrir apagado; la
       confirmación de descartar reserva su lugar (visibility) para no mover botones. */
    .in-fijo { margin: 0; font-size: var(--fs-sm); color: var(--text-main); }
    .in-dlg-x { margin-left: auto; }
    .in-porque { flex-basis: 100%; text-align: right; color: var(--text-muted); font-size: var(--fs-sm); }
    .in-confirma { visibility: hidden; display: inline-flex; align-items: center; gap: var(--sp-2); margin-right: auto; font-size: var(--fs-sm); font-weight: 600; color: var(--bad-soft-fg); }
    .in-confirma--on { visibility: visible; }
    :host ::ng-deep .p-dialog-footer { flex-wrap: wrap; }
  `],
})
export class ComercialInventorySessionsComponent {
  /** `[MT.3]` Con la preferencia prendida, el detalle abre en otra ventana. */
  readonly multitarea = inject(MultitareaService);

  private readonly svc = inject(ComercialService);
  private readonly toast = inject(MessageService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);

  counts = signal<InventoryCount[]>([]);
  warehouses = signal<{ id: string; code: string; label: string; nombre: string }[]>([]);
  loading = signal(false);
  opening = signal(false);
  dialogVisible = signal(false);

  formWarehouse = signal<string | null>(null);
  formType = signal<'full' | 'cycle'>('full');
  /** `[ICR.Z0.4]` Capitán del inventario total. `[ICR.UI.J]` Obligatorio: firma las actas. */
  formCaptain = signal<string | null>(null);
  formFreeze = signal(true);
  formBlind = signal(true);
  /** `[ICR.13+13.O6.C3]` El método del total. */
  formMetodo = signal<'dos_vueltas' | 'trece_mas_trece' | null>(null);
  readonly metodosDelTotal = METODOS_DEL_TOTAL;
  readonly lineaDel13 = LINEA_DEL_13_13;
  readonly lineaDelFolio = lineaDelFolio;
  /** `[ICR.M7]` `null` = nadie lo decidió todavía. **No** arranca en 0: ése era el defecto. */
  formThreshold = signal<number | null>(null);
  /** `[ICR.M7]` La declaración de que el 0 se eligió. Sale de la casilla, nunca del default. */
  formThresholdAck = signal(false);
  /** `[IC.13]` Sólo aplican al folio cíclico. */
  formAbcClass = signal<'A' | 'B' | 'C'>('A');
  formMaxItems = signal(100);
  /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles (sólo en Total). */
  formPrueba = signal(false);
  /** `[ICR.PB.4]` Abrir el 13+13 en preconteo (la bodega un día antes). */
  formPreconteo = signal(false);
  /** `[ICR.RD3c]` (D30) Abrir con conteo y un reconteo de diferencias. */
  formDiferencias = signal(true);
  readonly conDiferencias = computed(() => this.formDiferencias() && this.formMetodo() === METODO_13_13);
  readonly lineaConDiferencias = lineaConDiferencias;
  /** El preconteo vale sólo para un 13+13 que no es de prueba. */
  readonly conPreconteo = computed(() => this.formPreconteo() && this.formMetodo() === METODO_13_13 && !this.formPrueba());
  formAnaqueles = signal<string[]>([]);
  /** `[ICR.R6c]` (D43) El inventario real en la sucursal del almacén elegido; null = no se ha leído. */
  realEstado = signal<EstadoDeLaSucursal | null>(null);
  realError = signal(false);
  realGuardando = signal(false);
  /** Por qué se enciende: la nota que queda en el interruptor. */
  realNota = signal('');
  puedeHabilitarReal = computed(() => this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_HABILITAR_REAL] === true);
  anaquelesPrueba = signal<AnaquelParaPrueba[]>([]);
  anaquelesCargando = signal(false);
  anaquelesError = signal(false);
  /** De qué almacén son los anaqueles cargados (para no recargar ni mezclar). */
  private anaquelesDe: string | null = null;
  readonly maxAnaqueles = MAX_ANAQUELES_PRUEBA;
  /** `[ICR.FL.M5]` Cuántos anaqueles son sólo de bodega; `null` = no se ha leído (o el servidor no lo dice todavía). */
  readonly anaquelesDeBodega = computed(() => {
    const as = this.anaquelesPrueba();
    if (this.anaquelesCargando() || this.anaquelesError() || !this.anaquelesLeidos()) return null;
    return as.some((a) => a.bodega === undefined) ? null : as.filter((a) => a.bodega).length;
  });
  private readonly anaquelesLeidos = signal(false);
  /** Un anaquel sin productos asignados no prueba nada: se ve, pero no se puede elegir. */
  anaquelesOpts = computed(() => this.anaquelesPrueba().map((a) => ({
    label: `${a.code} · ${a.name} · ${a.productos === 1 ? '1 producto' : `${a.productos.toLocaleString('es-MX')} productos`}`,
    value: a.id,
    disabled: a.productos === 0,
  })));
  resumenAnaqueles = computed(() => {
    const elegidos = new Set(this.formAnaqueles());
    const sel = this.anaquelesPrueba().filter((a) => elegidos.has(a.id));
    if (!sel.length) return `Elige de 1 a ${MAX_ANAQUELES_PRUEBA}. Se cuentan sólo los productos que el mapa pone en esos anaqueles.`;
    const prods = sel.reduce((n, a) => n + a.productos, 0);
    return `${sel.length} de ${MAX_ANAQUELES_PRUEBA} anaqueles · hasta ${prods.toLocaleString('es-MX')} productos a contar.`;
  });
  abcResumen = signal<AbcSummary | null>(null);
  abcCargando = signal(false);

  /** `[IC.13]` El tope de `listCounts`. Si la lista viene llena, lo decimos. */
  private readonly TOPE_LISTA = 200;
  hayTope = computed(() => this.counts().length >= this.TOPE_LISTA);
  activos = computed(() => this.counts().filter((c) => ACTIVOS.includes(c.status)).length);
  congelando = computed(() => this.counts().filter((c) => this.estaCongelando(c)).length);

  abcTotal = computed(() => {
    const s = this.abcResumen();
    if (!s?.by_class) return 0;
    return (['A', 'B', 'C'] as const).reduce((a, k) => a + (s.by_class[k]?.count ?? 0), 0);
  });
  abcOptions = computed(() => {
    const s = this.abcResumen();
    return (['A', 'B', 'C'] as const)
      .map((k) => ({ k, n: s?.by_class?.[k]?.count ?? 0 }))
      .filter((x) => x.n > 0)
      .map((x) => ({ label: `Clase ${x.k} — ${x.n.toLocaleString('es-MX')} productos`, value: x.k }));
  });

  /**
   * Se puede abrir cuando hay almacén y —si es cíclico— hay una clase ABC real que contar.
   * Sin esto el botón mandaba al backend un folio cíclico que `[IC.13]` ahora rechaza, y
   * la persona sólo veía un error.
   */
  /**
   * `[ICR.M7]` Sin umbral decidido no se abre un cíclico, y el 0 exige declararse. El backend lo
   * rechaza igual con un 400: acá se frena antes y `[ICR.UI.J]` se DICE por qué, junto al botón.
   */
  porQueNoAbre = computed(() => motivoParaNoAbrir({
    almacen: this.formWarehouse(),
    tipo: this.formType(),
    metodo: this.formMetodo(),
    capitan: this.capitanElegido(),
    umbral: this.formThreshold(),
    umbralAck: this.formThresholdAck(),
    abcCargando: this.abcCargando(),
    abcTotal: this.abcTotal(),
    abcClaseValida: this.abcOptions().some((o) => o.value === this.formAbcClass()),
    prueba: this.formPrueba(),
    anaquelesPrueba: this.formAnaqueles().length,
    personasFallo: this.personasFallo(),
    sinBodega: this.conPreconteo() && this.anaquelesDeBodega() === 0,
    realApagado: realApagadoParaEsteFolio({ tipo: this.formType(), prueba: this.formPrueba(), estado: this.realEstado()?.estado }),
  }));
  puedeAbrir = computed(() => this.porQueNoAbre() === null);

  /** `[ICR.UI.J]` Quien abre (para el capitán por defecto y para quien no reparte gente). */
  yo = computed(() => this.auth.user());
  /** El capitán que se manda: el elegido; sin permiso de asignar, quien abre (siempre hay uno). */
  capitanElegido = computed(() => (this.canAssign() ? this.formCaptain() : this.yo()?.sub ?? null));
  /** El capitán que puso el sistema al abrir el diálogo (quien abre, si está en la lista). */
  private capitanPorDefecto = signal<string | null>(null);
  readonly lineaDelTotal = LINEA_DEL_TOTAL;
  /** `[ICR.UI.J]` «¿Descartar lo capturado?» visible. */
  confirmarDescarte = signal(false);
  /** `[ICR.UI.J]` Abierto un total, el siguiente paso es asignar quién cuenta: se abre solo. */
  private asignarAlCargar: string | null = null;

  /**
   * `[IC.13]` Era un `signal(...)` evaluado **una sola vez en el constructor**. `AuthService`
   * reemplaza `user()` cuando `me/access` contesta (`[ID.21]`), así que si el initializer de
   * 3 s expiraba y el mapa fresco llegaba después, esto quedaba mal hasta recargar la página.
   * Como `computed`, sigue al mapa.
   */
  canAssign = computed(() => this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_ASIGNAR] === true);

  /**
   * `[IC.23]` **Desde acá entran DOS públicos distintos, y uno no puede abrir el detalle.**
   *
   * El encargado de sucursal llega con `ASIGNAR` a armar el equipo del conteo diario. El
   * detalle del folio carga `:id/items`, que trae el TEÓRICO fila por fila y sigue exigiendo
   * `SUPERVISAR` — mandarlo ahí le daría un 403 sobre la pantalla entera. Su destino es
   * `:id/teams`, que ya es suyo.
   *
   * Se lee del mapa de permisos, no del rol: un permiso por persona (`identity.user_permissions`)
   * tiene que contar igual que uno por rol.
   */
  puedeSupervisar = computed(() => this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_SUPERVISAR] === true);
  /** `[ICR.13+13.F]` Dirección firma el acta 13+13 sin supervisar: entra a la lista para llegar al panel. */
  puedeFirmar = computed(() => this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA] === true);

  /**
   * `[IC.23]` La asignación vive ACÁ, en un diálogo de la lista, y no en una pantalla aparte.
   *
   * ⛔ El primer intento mandaba al encargado a `:id/teams` —que ya es `ASIGNAR`— y **era un
   * callejón sin salida**: `generateTeams` exige pasillos activos, y medido en prod **sólo
   * Padre Hidalgo tiene pasillos (4); los otros 8 almacenes tienen CERO**. Seis de los siete
   * encargados habrían llegado a un *«No hay pasillos activos en este almacén»*.
   *
   * Los tres endpoints que este diálogo usa ya son suyos y **ninguno necesita pasillos**:
   * `GET assignable-users` y `POST :id/assignments` ya eran `ASIGNAR`, y `GET :id/assignments`
   * se abrió en este mismo commit.
   */
  asignarVisible = signal(false);
  asignarFolio = signal<InventoryCount | null>(null);
  asignarGuardando = signal(false);
  asignarCargando = signal(false);
  /** `[IC.27]` Las personas crudas, no etiquetas ya cocinadas: el orden y el rótulo dependen
   *  del almacén del folio, que cambia mientras el diálogo está abierto. */
  counterUsers = signal<AssignableUser[]>([]);
  supervisorUsers = signal<AssignableUser[]>([]);
  selCounters = signal<string[]>([]);
  selSupervisors = signal<string[]>([]);
  /** `[ICR.13+13.O6.C3]` Recontadores de fuera (sólo en un 13+13). */
  selRecounters = signal<string[]>([]);
  readonly metodo13 = METODO_13_13;
  readonly enPreconteoDeBodega = enPreconteoDeBodega;
  readonly rutaDelFolio = rutaDelFolio;

  /** El almacén que se está contando: el del folio que se asigna, o el elegido al abrir uno. */
  private almacenDelContexto = computed<string | null>(() => {
    const folio = this.asignarFolio();
    if (this.asignarVisible() && folio) return folio.warehouse_code ?? null;
    const id = this.formWarehouse();
    return this.warehouses().find((w) => w.id === id)?.code ?? null;
  });

  /**
   * `[IC.27]` Dos grupos: **los del almacén que se cuenta arriba**, el resto abajo. Es el único
   * orden que ayuda cuando la lista es de 263 nombres — pero no esconde a nadie, porque el
   * equipo se arma justamente con gente de otras plazas, y las 90 promotoras no tienen sucursal
   * registrada y caerían siempre en el segundo grupo.
   */
  counterGroups = computed(() =>
    agruparContadores(this.counterUsers(), this.almacenDelContexto(), this.asignarFolio()?.folio ?? null),
  );

  /** `[ICR.8E.11]` Los de la lista pegada, junto a los que ya estaban. Se guarda con «Guardar», como todo el diálogo. */
  agregarContadores(ids: string[]): void { this.selCounters.update((s) => [...new Set([...s, ...ids])]); }

  /** `[ICR.PB.2]` Quiénes de los contadores elegidos tienen la bodega reservada. */
  selBodega = signal<string[]>([]);
  private bodegaBase: string[] = [];
  private reservasPrevias = new Map<string, string[]>();
  readonly textoDeReserva = textoDeReserva;
  /** Lo elegido que sigue en «Contadores»: quitar a alguien de contadores le quita la bodega. */
  readonly bodegaVigente = computed(() => reservaVigente(this.selBodega(), this.selCounters()));
  /** `[ICR.PB.8]` Los pasillos del folio (vacío = no se pudieron leer o la base aún no guarda equipos) y quién lleva cada uno. */
  readonly pasillos = signal<{ key: string; racks: number }[]>([]);
  readonly pasillosFallo = signal(false);
  readonly selEquipos = signal<EquiposPorPasillo>({});
  readonly equiposAbiertos = signal(false);
  private equiposBase: EquiposPorPasillo = {};
  private readonly equiposHoy = computed(() => equiposVigentes(this.selEquipos(), this.selCounters()));
  readonly conEquipo = computed(() => Object.keys(this.equiposHoy()).length);
  readonly textoDeLosEquipos = computed(() => textoDeEquipos(this.selEquipos(), this.selCounters()));
  private static readonly NADIE: string[] = [];
  equipoDe(pasillo: string): string[] { return this.equiposHoy()[pasillo] ?? ComercialInventorySessionsComponent.NADIE; }
  ponerEquipo(pasillo: string, personas: string[] | null): void {
    this.selEquipos.update((e) => ({ ...e, [pasillo]: personas ?? [] }));
  }
  private cambioDeEquipos(): boolean {
    return this.pasillos().length > 0 && cambiaronLosEquipos(this.equiposBase, this.selEquipos(), this.selCounters());
  }
  /** Las opciones de la bodega son los contadores elegidos, con la misma etiqueta que en «Contadores». */
  readonly bodegaOpts = computed(() => {
    const etiqueta = new Map<string, string>();
    for (const g of this.counterGroups()) for (const it of g.items) etiqueta.set(it.value, it.label);
    return this.selCounters().map((u) => ({ label: etiqueta.get(u) ?? u, value: u }));
  });

  supervisorOpts = computed(() =>
    this.supervisorUsers().map((u): OpcionPersona => ({ label: etiquetaDeAsignable(u), value: u.id, busca: u.username })),
  );

  typeOptions = [
    { label: 'Total (todo el almacén)', value: 'full' },
    // `[IC.13]` Decía "Cíclico (parcial)" y mandaba un folio TOTAL. El rótulo ahora nombra
    // lo que de verdad acota el folio, que es la clase ABC.
    { label: 'Cíclico (por clase ABC)', value: 'cycle' },
  ];

  constructor() {
    this.load();
  }

  /** Enter/espacio sobre la fila hace lo MISMO que el clic. Si divergieran, el teclado
   *  mandaría al encargado a una pantalla que le contesta 403. */
  activarFila(c: InventoryCount) {
    const ruta = this.enlaceDe(c);
    if (ruta) this.router.navigate(ruta);
    else if (this.canAssign()) this.abrirAsignar(c);
  }

  /** `[ICR.13+13.F]` A dónde lleva la fila: quien supervisa, a su pantalla; quien sólo firma, al panel del 13+13. */
  enlaceDe(c: InventoryCount): string[] | null {
    if (this.puedeSupervisar()) return rutaDelFolio(c);
    return this.puedeFirmar() ? rutaDeLaFirma(c) : null;
  }

  /** Un folio cerrado no se re-asigna: `setAssignments` lo rechaza con 409. */
  esCerrado(c: InventoryCount): boolean {
    return c.status === 'reconciled' || c.status === 'cancelled';
  }

  /**
   * `[IC.23]` Abre el diálogo con lo que YA está asignado, no en blanco.
   *
   * Abrirlo vacío sería una trampa: `setAssignments` **reemplaza** la lista del rol, así que
   * guardar sin haber cargado lo existente borraría a todos los asignados sin avisar.
   */
  abrirAsignar(c: InventoryCount) {
    if (!this.canAssign() || this.esCerrado(c)) return;
    this.asignarFolio.set(c);
    // `[ICR.Z1.29]` El capitán actual (best-effort: si no se lee, el selector queda vacío y no se guarda nada solo).
    this.capitanAsignar.set(null);
    if (c.type === 'full')
      this.svc.inventoryCaptain(c.id).pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (r) => this.capitanAsignar.set(r?.captain_user_id ?? null), error: () => this.capitanAsignar.set(null) });
    this.selCounters.set([]);
    this.selSupervisors.set([]);
    this.selRecounters.set([]);
    this.selBodega.set([]);
    this.bodegaBase = [];
    this.reservasPrevias = new Map();
    this.pasillos.set([]);
    this.pasillosFallo.set(false);
    this.selEquipos.set({});
    this.equiposBase = {};
    this.equiposAbiertos.set(false);
    this.asignarBase = { contadores: [], supervisores: [], recontadores: [] };
    this.confirmarDescarteAsignar.set(false);
    this.asignarCargando.set(true);
    this.asignarVisible.set(true);

    // `[ICR.13+13.E1]` Las dos listas: con sólo mirar los contadores, unos supervisores que fallaron no se volvían a pedir.
    const catalogos = this.counterUsers().length && this.supervisorUsers().length
      ? null
      : forkJoin({
          counters: this.svc.inventoryAssignableUsers('counter'),
          supervisors: this.svc.inventoryAssignableUsers('supervisor'),
        });

    forkJoin({
      asignados: this.svc.inventoryListAssignments(c.id),
      catalogos: catalogos ?? of(null),
      // `[ICR.PB.8]` Si los pasillos no se leen, lo demás del diálogo sirve igual: no se ofrecen equipos ni se tocan.
      pasillos: c.type === 'full' ? this.svc.inventoryAisles(c.id).pipe(catchError(() => of(null))) : of({ measured: false, aisles: [] }),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ asignados, catalogos: cat, pasillos }) => {
          if (cat) {
            this.counterUsers.set(cat.counters);
            this.supervisorUsers.set(cat.supervisors);
          }
          this.tomarComoBase(asignados);
          this.selCounters.set([...this.asignarBase.contadores]);
          this.selSupervisors.set([...this.asignarBase.supervisores]);
          this.selRecounters.set([...this.asignarBase.recontadores]);
          this.selBodega.set([...this.bodegaBase]);
          this.pasillosFallo.set(pasillos === null);
          this.pasillos.set(pasillos?.measured ? pasillos.aisles : []);
          this.selEquipos.set(this.equiposBase);
          // Con equipos ya armados, se abre: lo que rige el reparto se ve sin buscarlo.
          this.equiposAbiertos.set(Object.keys(this.equiposBase).length > 0);
          this.asignarCargando.set(false);
        },
        // Fail-closed: si no se pudo leer lo asignado, se cierra el diálogo en vez de dejar
        // un Guardar que borraría la lista existente.
        error: () => {
          this.asignarCargando.set(false);
          this.asignarVisible.set(false);
          this.toast.add({ severity: 'warn', summary: 'No se pudo leer quién está asignado', detail: 'Prueba de nuevo.' });
        },
      });
  }

  /** `[ICR.UI.S]` Lo que el servidor tiene ahora: contra eso se pregunta «¿Descartar los cambios?» y se sabe qué falta guardar. */
  private tomarComoBase(asignados: InventoryAssignment[]): void {
    const de = (papel: string) => asignados.filter((a) => a.assignment_role === papel).map((a) => a.user_id);
    this.asignarBase = { contadores: de('counter'), supervisores: de('supervisor'), recontadores: de('recounter') };
    // [ICR.PB.2] La reserva de bodega que ya existía.
    this.bodegaBase = reservadosDeBodega(asignados);
    this.reservasPrevias = reservasPorPersona(asignados);
    this.equiposBase = equiposDe(asignados);
  }

  /**
   * ⭐ `[ICR.8E.6]` Un error al guardar no dice qué quedó: son varios envíos y la respuesta puede perderse con el cambio ya
   * hecho (el 2026-12-27 salió «No se guardó» con la persona ya asignada). Se le pregunta al servidor y se dice lo que hay.
   */
  private decirQueQuedo(c: InventoryCount, e: { error?: { message?: string } } | null): void {
    const antes = JSON.stringify([this.asignarBase, this.bodegaBase, this.equiposBase]);
    const motivo = e?.error?.message || 'El servidor no contestó.';
    this.svc.inventoryListAssignments(c.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (asignados) => {
        this.asignarGuardando.set(false);
        this.tomarComoBase(asignados);
        if (!this.hayCambiosDeAsignar()) return this.asignacionGuardada(c);
        const cambio = antes !== JSON.stringify([this.asignarBase, this.bodegaBase, this.equiposBase]);
        this.toast.add({ severity: 'warn', summary: cambio ? 'Se guardó sólo una parte' : 'No se guardó', detail: cambio ? `${motivo} Toca «Guardar» para completar lo que falta.` : motivo });
      },
      error: () => {
        this.asignarGuardando.set(false);
        this.toast.add({ severity: 'warn', summary: 'No sabemos si se guardó', detail: `${motivo} Cierra y vuelve a abrir «Asignar» para ver quién quedó.` });
      },
    });
  }

  /** `[ICR.Z1.29]` El capitán del folio en «Asignar». */
  readonly capitanAsignar = signal<string | null>(null);
  readonly capitanGuardando = signal(false);
  cambiarCapitan(userId: string | null): void {
    const c = this.asignarFolio();
    if (!c || !userId || userId === this.capitanAsignar()) return;
    const antes = this.capitanAsignar();
    this.capitanAsignar.set(userId);
    this.capitanGuardando.set(true);
    this.svc.inventorySetCaptain(c.id, userId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.capitanGuardando.set(false);
        this.capitanAsignar.set(r.captain_user_id);
        this.toast.add({ severity: 'success', summary: `Capitán: ${r.nombre || r.username}` });
      },
      error: (e) => {
        this.capitanGuardando.set(false);
        this.capitanAsignar.set(antes);
        this.toast.add({ severity: 'warn', summary: 'No se cambió el capitán', detail: e?.error?.message });
      },
    });
  }

  /** `[ICR.UI.S]` Lo asignado al abrir el diálogo (para saber si hay cambios sin guardar). */
  private asignarBase: { contadores: string[]; supervisores: string[]; recontadores: string[] } = { contadores: [], supervisores: [], recontadores: [] };
  /** `[ICR.UI.S]` «¿Descartar los cambios?» visible en «Asignar». */
  confirmarDescarteAsignar = signal(false);

  /** `[ICR.UI.S]` X, Esc o Cancelar en «Asignar»: con cambios sin guardar pregunta; con la pregunta a la vista, la retira. */
  pedirCerrarAsignar(): void {
    if (this.confirmarDescarteAsignar()) { this.confirmarDescarteAsignar.set(false); return; }
    if (!this.asignarCargando() && this.hayCambiosDeAsignar()) this.confirmarDescarteAsignar.set(true);
    else this.asignarVisible.set(false);
  }

  /** Lo elegido en el diálogo no es lo que el servidor tiene. */
  private hayCambiosDeAsignar(): boolean {
    return hayCambiosAlAsignar(this.asignarBase, { contadores: this.selCounters(), supervisores: this.selSupervisors(), recontadores: this.selRecounters() })
      || cambiosDeReserva(this.bodegaBase, this.selBodega(), this.selCounters(), this.reservasPrevias).length > 0
      || this.cambioDeEquipos();
  }

  descartarAsignar(): void {
    this.confirmarDescarteAsignar.set(false);
    this.selCounters.set([...this.asignarBase.contadores]);
    this.selSupervisors.set([...this.asignarBase.supervisores]);
    this.selRecounters.set([...this.asignarBase.recontadores]);
    this.selBodega.set([...this.bodegaBase]);
    this.selEquipos.set(this.equiposBase);
    this.asignarVisible.set(false);
  }

  guardarAsignacion() {
    const c = this.asignarFolio();
    if (!c || this.asignarCargando()) return;
    const trece = c.method === METODO_13_13;
    const choque = trece ? contadoresQueRecuentan(this.selCounters(), this.selRecounters()) : [];
    if (choque.length) {
      this.toast.add({ severity: 'warn', summary: 'No se guardó', detail: `${cuantos(choque.length, 'persona está', 'personas están')} en Contadores y en Recontadores de fuera: nadie puede contar y recontar el mismo folio.` });
      return;
    }
    this.asignarGuardando.set(true);
    const equipo = forkJoin([
      this.svc.inventorySetAssignments(c.id, 'counter', this.selCounters()),
      this.svc.inventorySetAssignments(c.id, 'supervisor', this.selSupervisors()),
    ]);
    // `[ICR.13+13.O6.C3]` En un 13+13 el orden importa: quien pasa de recontador a contador tiene que salir de
    // recontadores ANTES de entrar a contadores (el servidor niega a la misma persona en los dos papeles), y quien
    // pasa de contador a recontador entra a recontadores DESPUÉS. Por eso: primero las salidas de recontadores, luego
    // contadores y supervisores, y al final la lista de recontadores completa.
    const quedan = this.asignarBase.recontadores.filter((u) => this.selRecounters().includes(u));
    const pasos = trece
      ? concat(
          quedan.length !== this.asignarBase.recontadores.length ? this.svc.inventorySetAssignments(c.id, 'recounter', quedan) : EMPTY,
          equipo,
          this.svc.inventorySetAssignments(c.id, 'recounter', this.selRecounters()),
        ).pipe(toArray())
      : equipo;
    // ⭐ `[ICR.PB.2]` La bodega se reserva DESPUÉS de guardar contadores: sólo un contador del folio puede tenerla.
    const reservas = cambiosDeReserva(this.bodegaBase, this.selBodega(), this.selCounters(), this.reservasPrevias);
    const conReservas: Observable<unknown> = reservas.length
      ? concat(pasos, ...reservas.map((r) => this.svc.inventorySetReservation(c.id, r.user_id, r.classes))).pipe(toArray())
      : pasos;
    // `[ICR.PB.8]` Los pasillos, al final y sólo si cambiaron: el servidor pide que cada quien ya sea contador.
    const conEquipos: Observable<unknown> = this.cambioDeEquipos()
      ? concat(conReservas, this.svc.inventorySetCounterAisles(c.id, equiposParaGuardar(this.selEquipos(), this.selCounters()))).pipe(toArray())
      : conReservas;
    conEquipos
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.asignacionGuardada(c),
        error: (e) => this.decirQueQuedo(c, e),
      });
  }

  private asignacionGuardada(c: InventoryCount): void {
    const enBodega = this.bodegaVigente().length;
    const conPasillo = this.conEquipo();
    this.asignarGuardando.set(false);
    this.asignarVisible.set(false);
    this.toast.add({
      severity: 'success',
      summary: `Folio ${c.folio}`,
      detail: `${cuantos(this.selCounters().length, 'contador', 'contadores')}, ${cuantos(this.selSupervisors().length, 'supervisor', 'supervisores')}${c.method === METODO_13_13 && this.selRecounters().length ? `, ${cuantos(this.selRecounters().length, 'recontador', 'recontadores')} de fuera` : ''}${enBodega ? `, bodega reservada a ${enBodega}` : ''}${conPasillo ? `, ${cuantos(conPasillo, 'pasillo', 'pasillos')} con equipo` : ''}`,
    });
  }

  load() {
    this.loading.set(true);
    this.svc.listInventoryCounts()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (c) => {
          this.counts.set(c);
          this.loading.set(false);
          const pendiente = this.asignarAlCargar;
          this.asignarAlCargar = null;
          const nuevo = pendiente ? c.find((x) => x.id === pendiente) : null;
          if (nuevo) this.abrirAsignar(nuevo);
        },
        error: () => { this.loading.set(false); this.toast.add({ severity: 'error', summary: 'Error al cargar folios' }); },
      });
  }

  /** `[ICR.8E.24]` «¿Está lista para contarse?»: se abre el día anterior al inventario. */
  readonly preparar = signal(false);
  abrirPreparar(): void {
    this.cargarAlmacenes();
    this.preparar.set(true);
  }

  private cargarAlmacenes(): void {
    if (this.warehouses().length) return;
    this.svc.listWarehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ws: Warehouse[]) => this.warehouses.set(ws.map((w) => ({ id: w.id, code: w.code, label: `${w.code} · ${w.name}`, nombre: w.name }))),
      });
  }

  openDialog() {
    this.cargarAlmacenes();
    if (this.canAssign()) this.cargarPersonas();
    this.selCounters.set([]);
    this.selSupervisors.set([]);
    this.formCaptain.set(null);
    this.capitanPorDefecto.set(null);
    this.formThreshold.set(null);
    this.formThresholdAck.set(false);
    this.formPrueba.set(false);
    this.formPreconteo.set(false);
    this.formDiferencias.set(true);
    this.formAnaqueles.set([]);
    this.formMetodo.set(null);
    this.confirmarDescarte.set(false);
    this.precargarCapitan();
    this.dialogVisible.set(true);
  }

  /**
   * `[ICR.13+13.E1]` La lista de personas no cargó. Medido el 2026-12-08 en La Piedad Abastos: el servidor contestó
   * 500, el selector de capitán quedó vacío y el botón decía «Elige al capitán» sin nadie a quien elegir.
   */
  readonly personasFallo = signal(false);

  /**
   * `[ICR.13+13.E1]` Carga (o reintenta) las dos listas de personas, cada una sólo si falta. Antes se pedían las dos
   * sólo si faltaban los contadores: si los supervisores fallaban, volver a abrir el diálogo ya no los pedía.
   */
  cargarPersonas(): void {
    this.personasFallo.set(false);
    const fallo = (): void => this.personasFallo.set(true);
    if (!this.counterUsers().length)
      this.svc.inventoryAssignableUsers('counter').pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (us) => this.counterUsers.set(us), error: fallo });
    if (!this.supervisorUsers().length)
      this.svc.inventoryAssignableUsers('supervisor').pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (us) => { this.supervisorUsers.set(us); this.precargarCapitan(); }, error: fallo });
  }

  /** `[ICR.UI.J]` Capitán precargado: quien abre, si puede serlo. Un toque menos; se puede cambiar. */
  private precargarCapitan(): void {
    const yo = this.yo()?.sub;
    if (this.formCaptain() || !yo || !this.supervisorUsers().some((u) => u.id === yo)) return;
    this.formCaptain.set(yo);
    this.capitanPorDefecto.set(yo);
  }

  /** `[ICR.UI.J]` X, Esc o Cancelar: con algo capturado pregunta; con la pregunta a la vista, la retira. */
  pedirCerrarAbrir(): void {
    if (this.confirmarDescarte()) { this.confirmarDescarte.set(false); return; }
    const hay = hayCapturaAlAbrir({
      almacen: this.formWarehouse(), capitan: this.formCaptain(), capitanPorDefecto: this.capitanPorDefecto(),
      contadores: this.selCounters().length, supervisores: this.selSupervisors().length,
      umbral: this.formType() === 'cycle' ? this.formThreshold() : null,
    });
    if (hay) this.confirmarDescarte.set(true);
    else this.dialogVisible.set(false);
  }

  descartarAbrir(): void {
    this.confirmarDescarte.set(false);
    this.formWarehouse.set(null);
    this.abcResumen.set(null);
    this.dialogVisible.set(false);
  }

  /** `[IC.13]` El cíclico se acota con la clasificación ABC del almacén elegido. */
  onAlmacenChange() {
    this.abcResumen.set(null);
    if (this.formType() === 'cycle') this.cargarAbc();
    // `[ICR.Z.PRUEBA]` Los anaqueles son del almacén: otro almacén, otra lista y nada elegido.
    this.formAnaqueles.set([]);
    if (this.formPrueba() || this.formPreconteo()) this.cargarAnaqueles();
    this.cargarReal();
  }

  /** `[ICR.R6c]` (D43) Lee si el inventario real está encendido en la sucursal del almacén elegido. */
  cargarReal(): void {
    const wh = this.formWarehouse();
    this.realEstado.set(null);
    this.realError.set(false);
    this.realNota.set('');
    if (!wh) return;
    this.svc.inventarioReal(wh).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { if (this.formWarehouse() === wh) this.realEstado.set(r); },
      // Un error no se pinta como «encendido» ni como «apagado»: se dice, y el servidor decide al abrir.
      error: () => { if (this.formWarehouse() === wh) this.realError.set(true); },
    });
  }

  /** `[ICR.R6c]` (D43) Encender (con su porqué) o apagar el inventario real de esta sucursal. */
  cambiarReal(encendida: boolean): void {
    const wh = this.formWarehouse();
    if (!wh || this.realGuardando()) return;
    const nota = this.realNota().trim();
    if (encendida && !nota) return;
    this.realGuardando.set(true);
    this.svc.cambiarInventarioReal(wh, { encendida, nota: encendida ? nota : null }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.realGuardando.set(false);
        if (this.formWarehouse() === wh) { this.realEstado.set(r); this.realNota.set(''); }
        this.toast.add({ severity: 'success', summary: encendida ? 'Inventario real encendido' : 'Inventario real apagado' });
      },
      error: (e) => {
        this.realGuardando.set(false);
        this.toast.add({ severity: 'warn', summary: 'No se cambió', detail: motivoHttp(e, encendida ? 'encender el inventario real' : 'apagar el inventario real') });
      },
    });
  }

  /** `[ICR.Z.PRUEBA]` Al prender la casilla se leen los anaqueles del mapa; al apagarla se olvida la elección. */
  onPruebaChange(): void {
    if (!this.formPrueba()) { this.formAnaqueles.set([]); return; }
    this.cargarAnaqueles();
  }

  /** `[ICR.FL.M5]` Al pedir la pre-captura se lee el mapa: sin anaqueles de bodega no hay qué contar antes. */
  onPreconteoChange(): void {
    if (this.formPreconteo()) this.cargarAnaqueles();
  }

  cargarAnaqueles(): void {
    const wh = this.formWarehouse();
    if (!wh) return;
    if (this.anaquelesDe === wh && this.anaquelesPrueba().length && !this.anaquelesError()) return;
    this.anaquelesCargando.set(true);
    this.anaquelesError.set(false);
    this.anaquelesPrueba.set([]);
    this.anaquelesLeidos.set(false);
    this.svc.inventoryTestAisles(wh).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (as) => { this.anaquelesDe = wh; this.anaquelesPrueba.set(as); this.anaquelesLeidos.set(true); this.anaquelesCargando.set(false); },
      // Un error NO se pinta como «no hay anaqueles»: se dice y se ofrece reintentar.
      error: () => { this.anaquelesCargando.set(false); this.anaquelesError.set(true); },
    });
  }

  onTipoChange() {
    // El cíclico NO congela por default — es su razón de ser: contar sin parar la
    // operación. El total sí. Mismo criterio que `openCycleCount` en el backend.
    this.formFreeze.set(this.formType() !== 'cycle');
    if (this.formType() === 'cycle') this.cargarAbc();
  }

  private cargarAbc() {
    const wh = this.formWarehouse();
    if (!wh || this.abcResumen()) return;
    this.abcCargando.set(true);
    this.svc.abcSummary(wh)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (s: AbcSummary) => {
          this.abcResumen.set(s);
          this.abcCargando.set(false);
          // Si la clase elegida no existe en este almacén, caer a la primera que sí.
          const opts = this.abcOptions();
          if (opts.length && !opts.some((o) => o.value === this.formAbcClass()))
            this.formAbcClass.set(opts[0].value);
        },
        // Un error de lectura NO se disfraza de "este almacén no tiene ABC": se deja el
        // resumen en null y `puedeAbrir()` frena, con el aviso de arriba.
        error: () => {
          this.abcCargando.set(false);
          this.toast.add({ severity: 'warn', summary: 'No se pudo leer la clasificación ABC', detail: 'Prueba de nuevo o abre un conteo Total.' });
        },
      });
  }

  open() {
    const warehouse_id = this.formWarehouse();
    if (!warehouse_id || !this.puedeAbrir()) return;
    const esCiclico = this.formType() === 'cycle';
    // `[EA-C1]` `puedeAbrir()` ya lo exige en un total; se repite aquí para que el tipo no tenga que creerlo.
    const metodo = this.formMetodo();
    if (!esCiclico && !metodo) return;
    this.opening.set(true);
    // `[ICR.M7]` En el cíclico, `puedeAbrir()` ya garantizó que no es null y que el 0 viene
    // declarado. `[ICR.UI.J]` En el total el umbral es fijo (5 %) y congelar + doble ciego también.
    const umbral = esCiclico ? (this.formThreshold() as number) : UMBRAL_TOTAL_PCT;
    const ack = umbral === 0 ? { recount_threshold_ack: true } : {};
    // `[ICR.13+13.O6.C3]` El 13+13 es de una sola vuelta: no se fuerza la doble (el servidor la niega con un 400).
    const trece = !esCiclico && metodo === METODO_13_13;
    if (!esCiclico) { this.formFreeze.set(true); this.formBlind.set(!trece); }
    const capitan = this.capitanElegido();
    const peticion = esCiclico
      ? this.svc.openCycleInventoryCount({
          warehouse_id,
          abc_class: this.formAbcClass(),
          max_items: this.formMaxItems(),
          freeze_movements: this.formFreeze(),
          blind_double_count: this.formBlind(),
          recount_threshold_pct: umbral,
          ...ack,
        })
      : this.svc.openInventoryCount(cuerpoDelTotal({ warehouse_id, metodo: metodo as NonNullable<typeof metodo>, capitan: capitan ?? null, prueba: this.formPrueba(), anaqueles: this.formAnaqueles(), preconteo: this.conPreconteo(), diferencias: this.conDiferencias() }));
    peticion
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          const counters = this.selCounters();
          const supervisors = this.selSupervisors();
          const reqs: ReturnType<ComercialService['inventorySetAssignments']>[] = [];
          if (this.canAssign() && counters.length) reqs.push(this.svc.inventorySetAssignments(r.id, 'counter', counters));
          if (this.canAssign() && supervisors.length) reqs.push(this.svc.inventorySetAssignments(r.id, 'supervisor', supervisors));
          const finish = () => {
            this.opening.set(false);
            this.dialogVisible.set(false);
            // `[ICR.UI.J]` El total ya no pide gente al abrir: el siguiente paso, asignar quién
            // cuenta, se abre solo cuando la lista trae el folio nuevo.
            if (!esCiclico && this.canAssign()) this.asignarAlCargar = r.id;
            const asg = counters.length || supervisors.length ? ` · ${counters.length} contadores, ${supervisors.length} supervisores` : '';
            // Se nombra el alcance real: era justo lo que el folio "cíclico" no decía.
            const alcance = esCiclico ? `cíclico clase ${this.formAbcClass()}`
              : (r.es_prueba ? `PRUEBA en ${(r.test_aisles ?? []).join(', ')} (no va a Kepler)` : 'total del almacén') + (trece ? ' · 13+13' : '');
            // `[ICR.Z0.1]` Los negativos entran a la foto del total: se dice cuántos.
            const neg = r.expected_negative_items ? ` · ${r.expected_negative_items} en negativo` : '';
            // `[ICR.PB.4]` En preconteo no hay productos ni congelamiento todavía: se dice qué sigue.
            const preconteo = (r as { precount?: boolean }).precount === true;
            this.toast.add({
              severity: 'success',
              summary: `Folio ${r.folio} abierto${preconteo ? ' en preconteo' : ''}`,
              detail: preconteo
                ? `Hoy se cuenta sólo la bodega. Kepler se toma y la tienda se congela al cortar, desde el panel 13+13${asg}`
                : `${r.expected_items} productos${neg} · ${alcance}${(r.freeze_movements ?? this.formFreeze()) ? ' · almacén congelado' : ''}${asg}`,
            });
            this.formWarehouse.set(null);
            this.abcResumen.set(null);
            this.load();
          };
          if (reqs.length) {
            forkJoin(reqs).subscribe({
              next: finish,
              error: () => {
                this.opening.set(false);
                this.dialogVisible.set(false);
                this.toast.add({ severity: 'warn', summary: `Folio ${r.folio} abierto, pero falló la asignación`, detail: 'Asígnalos desde el detalle del folio.' });
                this.load();
              },
            });
          } else {
            finish();
          }
        },
        error: (e) => {
          this.opening.set(false);
          this.toast.add({ severity: 'warn', summary: 'No se abrió', detail: motivoHttp(e, 'abrir el folio') });
        },
      });
  }

  /** `[ICR.M23]` Ver `avanceDelFolio`: el trabajo son dos vueltas si el folio es ciego. */
  trabajo(c: InventoryCount) { return avanceDelFolio(c); }

  /** % del TRABAJO hecho (las dos vueltas si el folio es ciego). 0 si no hay snapshot. */
  pct(c: InventoryCount): number { return pctDelFolio(c); }

  /** Folio vivo que además bloquea pedidos y ajustes en su almacén. */
  estaCongelando(c: InventoryCount): boolean {
    return c.freeze_movements === true && ACTIVOS.includes(c.status);
  }

  /**
   * `[IC.13]` El aviso de la fila. **Dos ausencias distintas, dos avisos distintos:**
   *
   * - `Sin conteos` — el folio está abierto y **nadie escaneó nunca**. Lo arregla quien
   *   asigna personal. Es el caso `INV-2026-00008`: 3,664 SKUs, 0 contados, 6 días.
   * - `Sin avanzar` — alguien contó y después se frenó. Lo arregla quien supervisa.
   *
   * Antes esto era un solo badge calculado contra `started_at`, o sea contra *cuándo se
   * abrió*: un conteo de tres días que avanza normal salía "Estancado" desde la hora 25 y
   * no podía volver a limpio nunca. Ahora se mide contra el **último escaneo real**.
   */
  alerta(c: InventoryCount): { etiqueta: string; detalle: string; grave: boolean } | null {
    if (!ACTIVOS.includes(c.status)) return null;
    const frio = this.estaCongelando(c) ? ' El almacén está congelado mientras tanto.' : '';

    if (!c.items_counted) {
      // Sin un solo conteo. Se mide desde la apertura porque no hay otra cosa que medir.
      const desde = c.started_at ? Date.parse(c.started_at) : NaN;
      if (!Number.isFinite(desde)) return null;
      const horas = (Date.now() - desde) / 3_600_000;
      if (horas < HORAS_SIN_AVANZAR) return null;
      return {
        etiqueta: `Sin conteos ${this.hace(c.started_at!, false)}`,
        detalle: `Abierto ${this.hace(c.started_at!)} y todavía sin un solo escaneo de los ${(c.items_total ?? 0).toLocaleString('es-MX')} productos.${frio}`,
        grave: horas / 24 >= DIAS_ABANDONADO,
      };
    }

    if (!c.last_count_at) return null; // contados > 0 sin fecha: no se inventa una
    const horas = (Date.now() - Date.parse(c.last_count_at)) / 3_600_000;
    if (!Number.isFinite(horas) || horas < HORAS_SIN_AVANZAR) return null;
    return {
      etiqueta: `Sin avanzar ${this.hace(c.last_count_at, false)}`,
      detalle: `Último escaneo ${this.hace(c.last_count_at)}; van ${this.trabajo(c).hechos.toLocaleString('es-MX')} de ${this.trabajo(c).total.toLocaleString('es-MX')} conteos${this.trabajo(c).vueltas === 2 ? ' (2 vueltas)' : ''}.${frio}`,
      grave: horas / 24 >= DIAS_ABANDONADO,
    };
  }

  /** "hace 3 d" / "3 d". Devuelve '—' si la fecha no se puede leer. */
  hace(iso: string, conPrefijo = true): string {
    const ms = Date.now() - Date.parse(iso);
    if (!Number.isFinite(ms)) return '—';
    const min = Math.max(0, Math.round(ms / 60_000));
    const txt =
      min < 60 ? `${min} min`
      : min < 60 * 48 ? `${Math.round(min / 60)} h`
      : `${Math.round(min / 1440)} d`;
    return conPrefijo ? `hace ${txt}` : txt;
  }

  /** `[ICR.8E.33]` Un folio cerrado dice si a Prevención todavía le falta: «Reconciliado» no es «terminado». */
  statusLabel(s: string, etapa?: 'parcial' | 'finalizado' | 'vencido' | null): string {
    if (s === 'reconciled' && etapa) return { parcial: 'Cierre parcial', finalizado: 'Finalizado', vencido: 'Prevención atrasada' }[etapa];
    return {
      open: 'Preconteo', counting: 'Contando', review: 'Revisión',
      ready_to_reconcile: 'Por reconciliar', reconciled: 'Reconciliado', cancelled: 'Cancelado',
    }[s] || s;
  }

  statusSeverity(s: string, etapa?: 'parcial' | 'finalizado' | 'vencido' | null): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    if (s === 'reconciled') return etapa === 'parcial' || etapa === 'vencido' ? 'warn' : 'success';
    if (s === 'cancelled') return 'secondary';
    if (s === 'review' || s === 'ready_to_reconcile') return 'warn';
    return 'info';
  }
}
