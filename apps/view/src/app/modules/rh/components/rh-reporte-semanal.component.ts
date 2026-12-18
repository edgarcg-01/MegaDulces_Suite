import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { HrPersonaAsistencia } from '@megadulces/contracts';
import {
  type BloqueIncidencia, type ColumnaDia, type GrupoDepartamento, type IncidenciaPendiente, type Irregularidad, avisosOtraPlaza, bloquesDeCelda, celdaDe,
  cuentaIrregular, departamentoDe, diasPorFecha, difHorario, firmaHoras, horarioPartes, horarioRenglones, horasTexto, saldoHorasTexto,
  totalesPorDia,
} from '../reporte-formato';

const DIA_LARGO = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * `[RH.18.7]` Qué se pinta en la celda, además de sus bloques de incidencia:
 *  · 'dia'    — checó: la jornada, sus pausas y sus avisos (con el bloque abajo si ese día tiene, p. ej., Horario distinto);
 *  · 'falta'  — falta sin incidencia: el bloque «Falta · sin justificar»;
 *  · 'nada'   — el día ES su incidencia (no checó: vacaciones, permiso, falta justificada…): sólo el bloque;
 *  · 'texto'  — lo demás tal cual («—», «DESC.», «S/D», «·», un día en curso).
 */
function vistaDe(tipo: string, conBloques: boolean): 'dia' | 'falta' | 'nada' | 'texto' {
  if (tipo === 'dia' || tipo === 'marca' || tipo === 'curso') return 'dia';
  if (tipo === 'falta') return conBloques ? 'nada' : 'falta';
  if ((tipo === 'inc' || tipo === 'just') && conBloques) return 'nada';
  return 'texto';
}

/** `[RH.18.5]` Dónde se recuerda si la persona quiere ver la columna Horario. */
const LLAVE_VER_HORARIO = 'rh.asistencia.verHorario';
export const leerVerHorario = (): boolean => { try { return localStorage.getItem(LLAVE_VER_HORARIO) === '1'; } catch { return false; } };

/**
 * Fase RH · `[RH.1.7c]` — el reporte semanal «calcado» de Mega Talento: una fila por persona y una columna por día,
 * agrupado por departamento, con subtotales y totales. Debajo de cada día, D (desayuno) y C (comida), en ámbar si se
 * pasó; en rojo la entrada tarde y la falta. La fila entera abre la ficha.
 *
 * Sólo pinta: los grupos llegan ya filtrados y las irregularidades ya calculadas (las mismas que cuentan la línea de
 * arriba y la ficha). El subtotal es del departamento COMPLETO y sólo sale sin búsqueda: con una búsqueda puesta se
 * leería como la suma de los renglones visibles.
 */
@Component({
  selector: 'app-rh-reporte-semanal',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="rs-estrecha">En pantalla chica se ven los totales de cada quien: toca a una persona para ver su semana día por día.</p>
    <div class="rs-scroll">
      <table class="rs-tabla dt-matrix-ok">
        <thead>
          <tr>
            <th class="rs-clv" scope="col">Clv</th>
            <!-- [RH.18.5] El horario de cada quien no está a la vista (RH, 2026-11-23): se muestra con este botón y se recuerda. -->
            <th class="rs-nom" scope="col">
              <span class="rs-nom-h">Nombre
                <button type="button" class="rs-ver-hor" [attr.aria-pressed]="verHorario()" (click)="alternarHorario()">
                  <i class="pi" [class.pi-eye]="!verHorario()" [class.pi-eye-slash]="verHorario()" aria-hidden="true"></i>{{ verHorario() ? 'Ocultar horario' : 'Mostrar horario' }}
                </button>
              </span>
            </th>
            @if (verHorario()) { <th class="rs-hor-h" scope="col" title="Asignado por RH, o el que se deduce de sus checadas">Horario</th> }
            @for (c of columnas(); track c.fecha) {
              <th class="rs-dia" [class.hoy]="c.hoy" scope="col">{{ cab(c.fecha).dia }}<span>{{ cab(c.fecha).fecha }}</span></th>
            }
            <th class="num" scope="col" title="Horas netas del periodo: jornada menos comida. En Oficinas el desayuno no se descuenta.">Horas</th>
            <th class="num rs-c-gano" scope="col" title="Horas extra GANADAS en el periodo: lo que se quedó después de su hora de salida, en bloques de 30 min.">Extra ganó</th>
            <th class="num rs-c-uso" scope="col" title="Horas extra USADAS en el periodo («Uso de horas extra» en Incidencias): se suman a sus horas.">Extra usó</th>
            <th class="num rs-c-saldo" scope="col" [title]="saldos() ? 'Saldo de horas extra al último día del periodo: todo lo ganado menos lo usado, más los ajustes. El detalle está en la pestaña Horas extra.' : 'No se pudo leer el saldo de horas extra.'">Extra saldo</th>
            <th class="num" scope="col" [title]="mideRetardo() ? 'Minutos tarde en la entrada contra su hora. La tolerancia semanal se aplica en la pestaña Tolerancia.' : 'Esta plaza no tiene hora límite de entrada: no se mide retardo.'">{{ mideRetardo() ? 'Retardo (min)' : 'Retardo' }}</th>
            @if (hayAsignados()) { <th class="num rs-c-vs" scope="col" title="Horas trabajadas menos las que pide su horario asignado">vs. horario</th> }
          </tr>
        </thead>
        <tbody>
          @for (g of modelo(); track g.departamento) {
            <tr class="rs-depto"><td [attr.colspan]="ncol()"><span>{{ g.departamento }} <small>({{ g.personas.length === g.total ? g.total : g.personas.length + ' de ' + g.total }})</small></span></td></tr>
            @for (f of g.filas; track f.p.codigo) {
              <tr class="rs-fila" [class.irr]="f.alta > 0" tabindex="0" (click)="abrir.emit(f.p)" (keydown.enter)="abrir.emit(f.p)"
                  [attr.aria-label]="'Abrir la ficha de ' + (f.p.nombreCompleto || f.p.nombre)">
                <td class="rs-clv">{{ f.p.codigo }}</td>
                <td class="rs-nom" [title]="f.p.nombreCompleto || f.p.nombre">
                  <div class="rs-nom-in">
                    <span class="rs-nom-txt">
                      <span class="rs-n" [class.reloj]="!f.p.registrado">{{ f.p.nombreCompleto || f.p.nombre }}</span>
                      <!-- [RH.21] De baja en la plaza y checó en el periodo: sale con sus horas (antes se borraba), y la fila lo DICE. -->
                      @if (f.p.activo === false) { <span class="rs-debaja" title="Está de baja en esta plaza y checó en el periodo: cuentan sus horas, sin faltas. Ábrela para reactivarla.">de baja</span> }
                      @if (f.alta) { <span class="rs-pill alta" [title]="f.alta + ' irregularidad' + (f.alta === 1 ? '' : 'es') + ': abre su ficha para ver cuáles'">{{ f.alta }}</span> }
                      @else if (f.baja) { <span class="rs-pill baja" [title]="f.baja + ' aviso' + (f.baja === 1 ? '' : 's')">{{ f.baja }}</span> }
                      @for (i of f.incs; track i.codigo) { <span class="rs-inc" [title]="i.etiqueta">{{ i.codigo }}</span> }
                      <!-- Cuando la columna Horario no cabe, su dato baja aquí, debajo del nombre. -->
                      <small class="rs-hor-movil">{{ f.horario.hora }}@if (f.horario.nota) { · {{ f.horario.nota }} }</small>
                    </span>
                    <!-- [RH.14.10] Sin «⋯»: todo lo que ofrecía (ficha, ver sola, capturar, horario) ya está en la ficha que abre la fila. -->
                  </div>
                </td>
                @if (verHorario()) { <td class="rs-hor" [class.ded]="!f.horario.asignado">@for (r of f.horarioRenglones; track $index) { <span class="rs-hor-r">{{ r }}</span> }@if (f.horario.nota) { <small>{{ f.horario.nota }}</small> }</td> }
                @for (c of f.celdas; track $index) {
                  <!-- [RH.18.4] Con permiso de capturar, la celda del día levanta la incidencia de ESE día (como en Mega Talento);
                       el nombre, la clave y el horario siguen abriendo la ficha. Sin permiso, la celda hace lo de siempre. -->
                  <td class="rs-celda" [attr.data-t]="c.tipo" [class.tarde]="c.tarde" [class.capturable]="capturable()" [class.rs-destello]="esDestello(f.p.codigo, c.fecha)" [title]="c.titulo"
                      (click)="tocarDia($event, f.p, c.fecha)">
                    @if (capturable()) {
                      <button type="button" class="rs-inc-btn" (click)="tocarDia($event, f.p, c.fecha)" (keydown.enter)="$event.stopPropagation()"
                              [attr.aria-label]="'Levantar incidencia de ' + (f.p.nombreCompleto || f.p.nombre) + ' el ' + c.dow + ' ' + c.dia"><i class="pi pi-plus" aria-hidden="true"></i></button>
                    }
                    <!-- [RH.18.7] La incidencia es un BLOQUE con su nombre (tinte por grupo, punteado si está por calificar); la falta
                         sin justificar, un bloque con borde rojo. El PDF y el Excel siguen con el código y «0 - 0». -->
                    @for (b of c.bloques; track $index) {
                      <span class="rs-blq" [attr.data-g]="b.grupo" [class.pend]="b.pendiente" [title]="b.titulo">{{ b.nombre }}@if (b.pendiente) { <small>por calificar</small> }</span>
                    }
                    @if (c.vista === 'falta') { <span class="rs-blq falta" title="Falta: un día que trabaja, sin checadas">Falta<small>sin justificar</small></span> }
                    @if (c.vista === 'dia' || c.vista === 'texto') {
                    <span class="j">@if (c.partes; as pt) { {{ pt[0] }}–<span class="antes">{{ pt[1] }}</span> } @else { {{ rango(c) }} }</span>
                    }
                    @if (c.vista === 'dia' && c.tramos.length) { <span class="t">@for (t of c.tramos; track $index) { <span>{{ t }}</span> }</span> }
                    <!-- [RH.13.5] D y C sólo cuando se pasó: «C 60» en 37 de 49 celdas era ruido que tapaba las 2 que importaban.
                         El PDF y el Excel siguen trayendo los minutos de todos los días (es el papel de RH). -->
                    @if (c.vista === 'dia' && (c.desExcedido || c.comExcedida)) {
                      <span class="pz">
                        @if (c.desExcedido) { <span class="exc">D {{ c.desMin }}</span> }
                        @if (c.comExcedida) { <span class="exc">C {{ c.comMin }}</span> }
                      </span>
                    }
                    @if (c.extraMin) { <span class="rs-extra" [title]="'Horas extra: debía salir a las ' + (c.salidaEsperada || '—')">+{{ horas(c.extraMin) }} extra</span> }
                    @if (c.usadasMin) { <span class="rs-usada">−{{ horas(c.usadasMin) }} usadas</span> }
                    <!-- [RH.30.4] Checó en otra plaza ese día: se dice dónde y a qué hora (no cambia sus números). -->
                    @for (o of c.otraPlaza; track $index) { <span class="rs-otra"><i class="pi pi-map-marker" aria-hidden="true"></i> {{ o }}</span> }
                  </td>
                }
                <td class="num">{{ horas(f.p.minutosTrabajados) }}</td>
                <td class="num rs-extra-tot rs-c-gano">{{ f.p.horasExtraGanadasMin ? horas(f.p.horasExtraGanadasMin) : '' }}</td>
                <td class="num rs-usada-tot rs-c-uso">{{ f.p.horasExtraUsadasMin ? horas(f.p.horasExtraUsadasMin) : '' }}</td>
                <!-- [RH.29.3] El saldo lleva a su detalle en Horas extra (lo ganado, lo usado, lo pagado y los ajustes), donde RH lo ajusta con motivo. -->
                <td class="num rs-c-saldo" [class.rs-neg]="(f.saldo ?? 0) < 0">@if (saldos()) {
                  @if (f.saldo != null) {
                    <a class="rs-saldo-a" [routerLink]="['/rh/asistencia/horas-extra']" [queryParams]="{ persona: f.p.codigo }"
                       [attr.aria-label]="'Saldo de ' + (f.p.nombreCompleto || f.p.nombre) + ', ' + saldoTexto(f.saldo) + ': ver el detalle y ajustarlo'"
                       title="Ver el detalle y ajustar el saldo">{{ saldoTexto(f.saldo) }}</a>
                  }
                } @else { <span class="na">—</span> }</td>
                <td class="num" [class.rs-ret]="mideRetardo() && f.p.atrasoBrutoMin > 0">@if (mideRetardo()) { {{ f.p.atrasoBrutoMin || '' }} } @else { <span class="na">—</span> }</td>
                @if (hayAsignados()) { <td class="num rs-c-vs" [class.menos]="(f.dif ?? 0) < 0" [class.mas]="(f.dif ?? 0) > 0">{{ firma(f.dif) }}</td> }
              </tr>
            }
            @if (subtotales()) {
              <tr class="rs-sub">
                <td class="rs-clv"></td>
                <td class="rs-nom rs-sub-et">Subtotal {{ g.departamento }}</td>
                @if (verHorario()) { <td class="rs-hor"></td> }
                <td class="rs-sub-dias" [attr.colspan]="columnas().length"></td>
                <td class="num">{{ horas(g.subMin) }}</td>
                <td class="num rs-extra-tot rs-c-gano">{{ g.subExtra ? horas(g.subExtra) : '' }}</td>
                <td class="num rs-usada-tot rs-c-uso">{{ g.subUsadas ? horas(g.subUsadas) : '' }}</td>
                <td class="num rs-c-saldo">{{ saldos() ? saldoTexto(g.subSaldo) : '' }}</td>
                <td class="num">{{ mideRetardo() ? g.subRet : '' }}</td>
                @if (hayAsignados()) { <td class="rs-c-vs"></td> }
              </tr>
            }
          }
        </tbody>
        <tfoot>
          <tr>
            <td class="rs-clv"></td>
            <td class="rs-nom rs-sub-et">{{ parcial() ? 'Totales de lo que se ve' : 'Totales' }}</td>
            @if (verHorario()) { <td class="rs-hor"></td> }
            <!-- [RH.18.7] Lo de cada día: horas y cuántos checaron (de lo que se ve). -->
            @for (d of porDia(); track d.fecha) {
              <td class="rs-sub-dias rs-tot-dia"><span class="rs-tot-h">{{ d.checaron ? horas(d.min) : '—' }}</span><small>{{ d.checaron === 1 ? '1 checó' : d.checaron + ' checaron' }}</small></td>
            }
            <td class="num">{{ horas(totales().min) }}</td>
            <td class="num rs-extra-tot rs-c-gano">{{ totales().extra ? horas(totales().extra) : '' }}</td>
            <td class="num rs-usada-tot rs-c-uso">{{ totales().usadas ? horas(totales().usadas) : '' }}</td>
            <td class="num rs-c-saldo">{{ saldos() ? saldoTexto(totales().saldo) : '' }}</td>
            <td class="num">{{ mideRetardo() ? totales().ret : '—' }}</td>
            @if (hayAsignados()) { <td class="rs-c-vs"></td> }
          </tr>
        </tfoot>
      </table>
    </div>
  `,
  styles: [`
    :host { display: block; min-width: 0; container: rs / inline-size;
      /* [RH.13.5] «Con cuadros» (David, 13-nov): la rejilla se tiene que VER, como en el papel de RH. El hairline del sistema
         (--border-color, 1.27:1 sobre blanco) casi desaparece en una matriz de 7 días; éste sale del texto atenuado, así que
         se ajusta solo al modo oscuro. La línea fuerte separa encabezado, nombre fijo y subtotales. */
      /* [RH.18.7] «Más marcado» (David, 23-nov): la rejilla se lee como tabla. */
      --rs-linea: color-mix(in srgb, var(--text-muted) 55%, var(--card-bg));
      --rs-linea-fuerte: color-mix(in srgb, var(--text-main) 75%, var(--card-bg)); }
    .rs-scroll { overflow: auto; max-height: calc(100vh - 300px); border: 2px solid var(--rs-linea-fuerte); border-radius: var(--r-md); }
    /* [RH.18.7] El bloque de la incidencia: tinte suave de la paleta de gráficas (Q.6: determinista, dark-safe, sin morado),
       siempre con su nombre; el borde punteado dice «por calificar». */
    .rs-blq { display: block; margin: 1px 0 3px; padding: 3px 4px; border-radius: var(--r-sm); font: 600 var(--fs-micro)/1.25 var(--font-body);
      color: var(--text-main); white-space: normal; text-align: center;
      --g: var(--chart-8); background: color-mix(in srgb, var(--g) 16%, var(--card-bg)); border: 1px solid color-mix(in srgb, var(--g) 55%, var(--card-bg)); }
    .rs-blq small { display: block; font-weight: 400; color: var(--text-muted); }
    .rs-blq.pend { border-style: dashed; }
    .rs-blq[data-g='permiso'] { --g: var(--chart-7); }
    .rs-blq[data-g='salud'] { --g: var(--chart-5); }
    .rs-blq[data-g='vacaciones'] { --g: var(--chart-4); }
    .rs-blq[data-g='horario'] { --g: var(--chart-2); }
    .rs-blq.falta { background: var(--card-bg); border: 1px solid color-mix(in srgb, var(--bad-border) 70%, var(--card-bg)); color: var(--bad-soft-fg); }
    .rs-tot-dia { text-align: center; font-family: var(--font-mono); }
    .rs-tot-dia small { display: block; font: 400 var(--fs-micro)/1.25 var(--font-body); color: var(--text-muted); }
    .rs-tabla td.rs-destello { animation: rs-destello 350ms ease-out; }
    @keyframes rs-destello { from { background: var(--ok-soft-bg); } to { background: var(--card-bg); } }
    @media (prefers-reduced-motion: reduce) { .rs-tabla td.rs-destello { animation: none; } }
    .rs-tabla { border-collapse: separate; border-spacing: 0; width: 100%; font-size: var(--fs-xs); }
    /* [RH.13.5] «Hazla tabla» (David, 12-nov): cada día y cada total en SU celda. Sin líneas verticales los números flotaban y
       no se sabía a qué columna pertenecían (HE saldo y Min. retardo se leían corridos). */
    .rs-tabla th { position: sticky; top: 0; z-index: 2; background: var(--surface-2); color: var(--text-muted); font-size: var(--fs-micro); font-weight: 700;
      text-transform: uppercase; letter-spacing: .04em; text-align: left; padding: 6px 5px; border-bottom: 2px solid var(--rs-linea-fuerte);
      border-right: 1px solid var(--rs-linea); white-space: nowrap; vertical-align: bottom; }
    .rs-tabla td { padding: 5px 6px; border-bottom: 1px solid var(--rs-linea); border-right: 1px solid var(--rs-linea); vertical-align: top;
      background: var(--card-bg); color: var(--text-main); }
    .rs-tabla th:last-child, .rs-tabla td:last-child { border-right: 0; }
    /* Los totales en dos renglones de encabezado («HE / saldo»): columnas angostas, la tabla cabe sin irse a la derecha. */
    .rs-tabla th.num { white-space: normal; line-height: 1.25; width: 3.6rem; min-width: 3.6rem; }
    .rs-hor-movil { display: none; margin-top: 1px; font: 400 var(--fs-micro)/1.25 var(--font-body); color: var(--text-muted); }
    .rs-sub-et { text-align: left; color: var(--text-muted); font-size: var(--fs-micro); font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
    .num { text-align: right; font-family: var(--font-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .rs-tabla td.num { padding-inline: 4px; }
    th.num { text-align: right; }
    .rs-clv { position: sticky; left: 0; z-index: 1; width: 2.6rem; min-width: 2.6rem; font-family: var(--font-mono); color: var(--text-muted); }
    .rs-nom-in { display: flex; align-items: flex-start; gap: 2px; }
    .rs-nom-h { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .rs-ver-hor { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border: 0; border-radius: var(--r-sm); background: none;
      color: var(--text-muted); font: 500 var(--fs-micro)/1.2 var(--font-body); text-transform: none; letter-spacing: 0; cursor: pointer; white-space: nowrap; }
    .rs-ver-hor:hover { color: var(--text-main); background: var(--surface-hover-bg); }
    .rs-ver-hor:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .rs-nom-txt { flex: 1 1 auto; min-width: 0; }
    .rs-nom { position: sticky; left: 2.6rem; z-index: 1; min-width: 9rem; max-width: 13rem; }
    /* La columna fija lleva su borde más marcado: es la que se queda cuando la semana se desplaza. */
    .rs-tabla td.rs-nom, .rs-tabla th.rs-nom { border-right: 2px solid var(--rs-linea-fuerte); }
    th.rs-clv, th.rs-nom { z-index: 3; }
    .rs-n { font-weight: 600; overflow-wrap: anywhere; }
    .rs-n.reloj { font-style: italic; }
    .rs-pill { display: inline-block; margin-left: 4px; font: 700 var(--fs-micro)/1 var(--font-mono); padding: 2px 5px; border-radius: var(--r-pill); vertical-align: 1px; }
    .rs-pill.alta { background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .rs-pill.baja { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .rs-debaja { display: inline-block; margin-left: 4px; font-size: var(--fs-micro); font-weight: 600; line-height: 1; padding: 2px 5px; border-radius: var(--r-pill);
                 border: 1px dashed var(--border-color); color: var(--text-muted); vertical-align: 1px; }
    .rs-inc { display: inline-block; margin-left: 4px; font: 700 var(--fs-micro)/1 var(--font-mono); padding: 2px 4px; border-radius: var(--r-sm);
      background: var(--info-soft-bg); color: var(--info-soft-fg); vertical-align: 1px; }
    /* [RH.13.8] Un turno por renglón (sin partirse) y el sábado aparte. Con el horario entero en un renglón sin cortes,
       el texto se salía de la columna y quedaba ENCIMA de las checadas del jueves: con max-width, la celda no crece. */
    .rs-hor { font-variant-numeric: tabular-nums; min-width: 3.8rem; max-width: 7rem; line-height: 1.3; }
    .rs-hor-r { display: block; white-space: nowrap; }
    .rs-hor.ded { color: var(--text-muted); }
    .rs-hor small { display: block; font: 400 var(--fs-micro)/1.2 var(--font-body); color: var(--text-faint); }
    th.rs-dia { text-align: center; }
    th.rs-dia span { display: block; font: 700 var(--fs-sm)/1.2 var(--font-mono); color: var(--text-main); letter-spacing: 0; }
    th.rs-dia.hoy span { color: var(--action); }
    .rs-tabla td.rs-celda { min-width: 4.6rem; padding-inline: 3px; text-align: center; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .rs-celda .j { display: block; font-weight: 500; white-space: nowrap; }
    .rs-celda .t { display: block; color: var(--text-muted); font-size: var(--fs-micro); line-height: 1.35; }
    /* [RH.29.2] Una pausa por renglón, en el orden del día: el desayuno arriba y la comida debajo (RH: se lee mejor). */
    .rs-celda .t span { display: block; white-space: nowrap; }
    .rs-celda .pz { display: flex; flex-direction: column; align-items: center; font-size: var(--fs-micro); color: var(--text-muted); margin-top: 1px; }
    .rs-extra { display: block; text-align: center; font-size: var(--fs-micro); font-weight: 700; color: var(--ok-soft-fg); margin-top: 1px; }
    .rs-extra-tot { color: var(--ok-soft-fg); font-weight: 700; }
    .rs-usada { display: block; text-align: center; font-size: var(--fs-micro); font-weight: 700; color: var(--info-soft-fg); margin-top: 1px; }
    .rs-otra { display: block; max-width: 7rem; margin-inline: auto; text-align: center; white-space: normal; font-size: var(--fs-micro); font-weight: 600; color: var(--warn-soft-fg); background: var(--warn-soft-bg);
      border-radius: var(--r-sm); padding: 1px var(--sp-1); margin-block-start: 2px; }
    .rs-usada-tot { color: var(--info-soft-fg); font-weight: 700; }
    .rs-neg { color: var(--bad-soft-fg); font-weight: 600; }
    .rs-saldo-a { color: inherit; text-decoration: underline dotted; text-underline-offset: 2px; }
    .rs-saldo-a:hover { color: var(--action); }
    .rs-saldo-a:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .rs-celda .exc, .rs-celda .antes { color: var(--warn-soft-fg); background: var(--warn-soft-bg); border-radius: 3px; padding: 0 3px; font-weight: 700; }
    .rs-celda.tarde .j { color: var(--bad-soft-fg); font-weight: 600; }
    /* [RH.18.4] La celda que levanta la incidencia: se nota al pasar, y su «+» es la puerta del teclado. */
    .rs-tabla td.rs-celda.capturable { position: relative; cursor: pointer; }
    .rs-tabla td.rs-celda.capturable:hover { background: var(--surface-hover-bg); }
    .rs-inc-btn { position: absolute; top: 1px; right: 1px; display: grid; place-items: center; width: 20px; height: 20px; padding: 0;
      border: 1px solid var(--border-color); border-radius: var(--r-sm); background: var(--card-bg); color: var(--text-muted);
      font-size: var(--fs-micro); cursor: pointer; opacity: 0; }
    .rs-celda.capturable:hover .rs-inc-btn, .rs-inc-btn:focus-visible { opacity: 1; }
    .rs-inc-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    @media (pointer: coarse) { .rs-inc-btn { display: none; } }
    /* [RH.18.8] Sin recuadro rojo: la falta ya es un bloque que se lee; la marca sola, en rojo apagado. */
    .rs-celda[data-t='falta'] .j, .rs-celda[data-t='marca'] .j { color: var(--bad-soft-fg); font-weight: 600; }
    .rs-celda[data-t='inc'] .j, .rs-celda[data-t='just'] .j { color: var(--info-soft-fg); font-weight: 700; }
    .rs-celda[data-t='descanso'] .j, .rs-celda[data-t='desc_aus'] .j, .rs-celda[data-t='vacio'] .j, .rs-celda[data-t='sin_checar_hoy'] .j { color: var(--text-faint); }
    /* [RH.15.2] «S/D»: no es falta ni descanso; se ve atenuado y en cursiva para no leerse como un día normal. */
    .rs-celda[data-t='sin_dato'] .j { color: var(--text-muted); font-style: italic; }
    .rs-ret { color: var(--bad-soft-fg); font-weight: 600; }
    .na { color: var(--text-faint); }
    .menos { color: var(--warn-soft-fg); }
    .mas { color: var(--ok-soft-fg); }
    tr.rs-fila { cursor: pointer; }
    tr.rs-fila:hover td { background: var(--surface-hover-bg); }
    /* [RH.18.8] El renglón con algo que revisar: un tinte que se nota sin lastimar (antes, el rosa de alerta completo). */
    tr.rs-fila.irr td { background: color-mix(in srgb, var(--bad-soft-bg) 40%, var(--card-bg)); }
    tr.rs-fila:focus-visible td { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    tr.rs-depto td { border-right: 0; background: var(--surface-2); font-size: var(--fs-micro); font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--text-muted); padding-block: 5px; }
    tr.rs-depto td span { position: sticky; left: var(--sp-2); }
    tr.rs-depto small { font-weight: 500; letter-spacing: 0; }
    tr.rs-sub td { color: var(--text-muted); font-weight: 600; border-bottom: 2px solid var(--rs-linea-fuerte); }
    tfoot td { background: var(--surface-2); font-weight: 700; position: sticky; bottom: 0; border-top: 2px solid var(--rs-linea-fuerte); }
    tfoot tr:last-child td { border-bottom: 0; }
    .rs-estrecha { display: none; }
    /* [RH.13.5] «Que se ajuste a cualquier dispositivo» (David, 13-nov). Se mide el ANCHO DE LA TABLA, no la ventana (el menú
       lateral cambia lo que queda). Medido con 7 personas: a 1024 px la tabla pedía 1,137 px en 884; a 768, en 707.
       1) Angosta: la jornada en dos renglones («07:52–» / «17:00»), sin las pausas (se ven al tocar a la persona; lo que se
          PASÓ sigue saliendo) y sin «Extra ganó / usó» (su detalle vive en Horas extra; queda el saldo). */
    @container rs (max-width: 72rem) {
      .rs-tabla td.rs-celda { min-width: 0; }
      .rs-celda .j { white-space: normal; }
      .rs-celda .t { display: none; }
      .rs-c-gano, .rs-c-uso { display: none; }
    }
    /* 2) Más angosta: la columna Horario baja debajo del nombre. */
    @container rs (max-width: 52rem) {
      .rs-hor, .rs-hor-h { display: none; }
      .rs-hor-movil { display: block; }
      .rs-nom { min-width: 7.5rem; }
    }
    /* Es un PIVOTE (persona x día): en un teléfono pierde el eje de los días (DESIGN_TABLES §6, caso B). Quedan
       quién es y sus totales; la semana día por día está en la ficha, en vertical. Se anuncia arriba. */
    @media (max-width: 34rem) {
      .rs-estrecha { display: block; margin: 0; padding: 0 var(--sp-3) var(--sp-2); font-size: var(--fs-xs); color: var(--text-muted); }
      th.rs-dia, td.rs-celda, .rs-sub-dias, .rs-hor, .rs-hor-h, .rs-c-saldo { display: none; }
      .rs-nom { min-width: 9.5rem; position: static; border-right: 0; }
      .rs-clv { position: static; }
      .rs-scroll { max-height: none; }
    }
  `],
})
export class RhReporteSemanalComponent {
  readonly grupos = input.required<GrupoDepartamento[]>();
  /** Todas las personas de la plaza (para el subtotal del departamento completo). */
  readonly todas = input.required<HrPersonaAsistencia[]>();
  readonly columnas = input.required<ColumnaDia[]>();
  readonly irregularidades = input.required<Map<string, Irregularidad[]>>();
  readonly hoy = input.required<string>();
  readonly mideRetardo = input(true);
  /** Hay un filtro puesto: los totales son «de lo que se ve» y no hay subtotales. */
  readonly parcial = input(false);
  readonly subtotales = input(true);
  /** `[RH.6.4]` Saldo de horas extra por código al último día del periodo; null = no se pudo leer (no se pinta un cero). */
  readonly saldos = input<Map<string, number> | null>(null);

  readonly abrir = output<HrPersonaAsistencia>();
  /** `[RH.18.4]` Quien captura: la celda del día levanta la incidencia de ese día (sin permiso, abre la ficha como siempre). */
  readonly capturable = input(false);
  /** `[RH.18.7]` Las capturadas que todavía no califican: se ven en su día (punteadas) aunque todavía no cuenten. */
  readonly pendientes = input<readonly IncidenciaPendiente[]>([]);
  /** El nombre de cada tipo (del catálogo), para las pendientes, que sólo traen su clave. */
  readonly etiquetas = input<ReadonlyMap<string, string>>(new Map());
  /** `[RH.18.7]` La celda que acaba de guardar una incidencia: destella una vez. */
  readonly destello = input<{ codigo: string; fecha: string } | null>(null);
  esDestello(codigo: string, fecha: string): boolean {
    const d = this.destello();
    return !!d && d.codigo === codigo && d.fecha === fecha;
  }

  /** `[RH.18.7]` El encabezado del día en dos renglones: «Jueves» y «19 nov». */
  cab(fecha: string): { dia: string; fecha: string } {
    const d = new Date(`${fecha}T12:00:00Z`);
    return { dia: DIA_LARGO[d.getUTCDay()], fecha: `${d.getUTCDate()} ${MES_CORTO[d.getUTCMonth()]}` };
  }

  /** `[RH.18.7]` Las horas y cuántos checaron, de cada día, de lo que se ve. */
  readonly porDia = computed(() => totalesPorDia(this.grupos().flatMap((g) => g.personas), this.columnas().map((c) => c.fecha)));
  readonly capturarDia = output<{ persona: HrPersonaAsistencia; fecha: string; ancla: HTMLElement }>();

  /** La celda (o su «+») levanta la incidencia; el clic ya no sube al renglón, que abriría la ficha. */
  tocarDia(ev: Event, persona: HrPersonaAsistencia, fecha: string): void {
    if (!this.capturable()) return;
    ev.stopPropagation();
    const ancla = ((ev.currentTarget as HTMLElement | null)?.closest('td') ?? ev.currentTarget) as HTMLElement;
    this.capturarDia.emit({ persona, fecha, ancla });
  }

  readonly horas = horasTexto;
  readonly firma = firmaHoras;
  readonly saldoTexto = saldoHorasTexto;

  readonly hayAsignados = computed(() => this.todas().some((p) => !!p.horarioAsignado));

  /**
   * `[RH.13.5]` En pantalla la jornada es un rango, «07:52–17:00», como las comidas («13:00-14:00»): sin los espacios
   * cabe la semana a 1280 px. La falta sigue «0 - 0» (es la marca del papel de RH, no un rango), y el PDF no cambia.
   */
  rango(c: { tipo: string; jornada: string }): string {
    return c.tipo === 'dia' || c.tipo === 'marca' || c.tipo === 'curso' ? c.jornada.replace(' - ', '–') : c.jornada;
  }

  // Clv, Nombre (+ Horario si se muestra) + los días + Horas, Extra ganó, Extra usó, Extra saldo y Retardo (+ vs. horario). Antes contaba una
  // de menos y la barra del departamento no llegaba a la última columna.
  readonly ncol = computed(() => this.columnas().length + 7 + (this.verHorario() ? 1 : 0) + (this.hayAsignados() ? 1 : 0));

  /** `[RH.18.5]` La columna Horario: oculta al abrir; quien la quiere la muestra y se le recuerda (sólo en ese navegador). */
  readonly verHorario = signal(leerVerHorario());
  alternarHorario(): void {
    const v = !this.verHorario();
    this.verHorario.set(v);
    try { localStorage.setItem(LLAVE_VER_HORARIO, v ? '1' : '0'); } catch { /* sin almacenamiento: no se recuerda */ }
  }

  readonly modelo = computed(() => {
    const o = { hoy: this.hoy(), mideRetardo: this.mideRetardo() };
    const pend = this.pendientes();
    const etq = this.etiquetas();
    const cols = this.columnas();
    const irr = this.irregularidades();
    const todas = this.todas();
    const saldos = this.saldos();
    const saldoDe = (p: HrPersonaAsistencia): number | null => saldos?.get(p.codigo) ?? null;
    return this.grupos().map((g) => {
      const completo = todas.filter((p) => departamentoDe(p) === g.departamento);
      return {
        ...g,
        subMin: completo.reduce((t, p) => t + p.minutosTrabajados, 0),
        subRet: completo.reduce((t, p) => t + p.atrasoBrutoMin, 0),
        subExtra: completo.reduce((t, p) => t + (p.horasExtraGanadasMin || 0), 0),
        subUsadas: completo.reduce((t, p) => t + (p.horasExtraUsadasMin || 0), 0),
        subSaldo: completo.reduce((t, p) => t + (saldoDe(p) ?? 0), 0),
        filas: g.personas.map((p) => {
          const dias = diasPorFecha(p);
          const lista = irr.get(p.codigo) ?? [];
          const incs = new Map<string, string>();
          for (const i of p.incidencias) if (!incs.has(i.codigo)) incs.set(i.codigo, i.etiqueta);
          return {
            p,
            celdas: cols.map((c) => {
              const x = celdaDe(p, dias, c.fecha, o);
              // La salida antes de hora va en ámbar: se parte aquí, no en la plantilla.
              const bloques: BloqueIncidencia[] = bloquesDeCelda(p, dias, c.fecha, pend, etq);
              return { ...x, fecha: c.fecha, dow: c.dow, dia: c.dia, partes: x.salioAntes ? x.jornada.split(' - ') : null,
                otraPlaza: avisosOtraPlaza(p, c.fecha, this.hoy()), bloques, vista: vistaDe(x.tipo, bloques.length > 0) };
            }),
            horario: horarioPartes(p),
            horarioRenglones: horarioRenglones(horarioPartes(p).hora),
            alta: cuentaIrregular(lista, 'alta'),
            baja: cuentaIrregular(lista, 'baja'),
            incs: [...incs.entries()].map(([codigo, etiqueta]) => ({ codigo, etiqueta })),
            dif: difHorario(p),
            saldo: saldoDe(p),
          };
        }),
      };
    });
  });

  readonly totales = computed(() => {
    const vis = this.grupos().flatMap((g) => g.personas);
    const saldos = this.saldos();
    return {
      min: vis.reduce((t, p) => t + p.minutosTrabajados, 0), ret: vis.reduce((t, p) => t + p.atrasoBrutoMin, 0),
      extra: vis.reduce((t, p) => t + (p.horasExtraGanadasMin || 0), 0),
      usadas: vis.reduce((t, p) => t + (p.horasExtraUsadasMin || 0), 0),
      saldo: vis.reduce((t, p) => t + (saldos?.get(p.codigo) ?? 0), 0),
    };
  });
}
