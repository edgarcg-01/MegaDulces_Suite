import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { EstadoDeCuentaHttp } from '@megadulces/contracts';
import {
  avalEnPalabras, prestamoEnPalabras, renglonDelEstadoDeCuenta, resumenDelAhorro,
} from '../caja-de-ahorro-estado-de-cuenta-formato';
import { fechaLarga } from '../caja-de-ahorro-reglas-formato';

/**
 * `[CAH.1.6]` — **El estado de cuenta del ahorrador**, la misma pieza en el teléfono del socio (su liga) y en
 * la pantalla de Servicios al Personal (que lo imprime). Sólo muestra: no tiene acciones.
 *
 * Las cinco preguntas (`diseno` §0b):
 *  1. Qué ve, en orden: cuánto lleva ahorrado y hasta qué semana está al día (primario) → su préstamo, empezando
 *     por lo que le falta pagar y si va atrasado (secundario) → de quién es aval → sus movimientos semana por
 *     semana con cómo quedó su ahorro (terciario).
 *  2. Qué no ve: nombres de usuarios de la Suite, cuentas de banco, datos de otros socios (salvo a quién respalda
 *     como aval), folios de asientos.
 *  3. Acceso: una columna que se lee en 390 px y se imprime en una hoja; los movimientos son una lista (no una
 *     tabla) que no se desborda; cada cifra dice qué es.
 *  4. Ligas: sale del libro (`cashbook`) y del cobro de préstamos contra el recibo de nómina; el folio del préstamo
 *     es el mismo que ve Tesorería.
 *  5. Le toca: es la única pantalla del socio en la caja de ahorro. Si algo no le cuadra, se le dice a quién ir.
 */
@Component({
  selector: 'app-caja-de-ahorro-estado-de-cuenta',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let e = estado();
    @let r = resumen();
    <article class="ec" aria-labelledby="ec-tit">
      <header class="ec-head">
        <p class="ec-quien">{{ e.nombre }} · {{ e.employeeCode }}</p>
        <h1 id="ec-tit">Estado de cuenta de la caja de ahorro</h1>
        <p class="ec-sub">{{ r.socio }}</p>
      </header>

      <section class="ec-card" aria-labelledby="ec-ah">
        <p id="ec-ah" class="ec-etq">Llevas ahorrado</p>
        <p class="ec-total">{{ r.ahorrado }}</p>
        <p class="ec-sub">{{ r.hasta }}</p>
        @if (r.pendiente) { <p class="ec-nota" role="note">{{ r.pendiente }}</p> }
      </section>

      @for (p of prestamos(); track p.titulo) {
        <section class="ec-card" [attr.aria-label]="p.titulo">
          <div class="ec-fila">
            <h2>{{ p.titulo }}</h2>
            <span class="ec-estado">{{ p.estado }}</span>
          </div>
          @if (p.aviso) { <p [class]="p.avisoGrave ? 'ec-mal' : 'ec-nota'" role="note">{{ p.aviso }}</p> }
          <dl class="ec-dl">
            @for (c of p.cifras; track c.etiqueta; let primero = $first) {
              <dt>{{ c.etiqueta }}</dt><dd [class.ec-fuerte]="primero">{{ c.valor }}</dd>
            }
          </dl>
        </section>
      }

      @if (avales().length) {
        <section class="ec-card" aria-labelledby="ec-av">
          <h2 id="ec-av">Eres aval</h2>
          <p class="ec-sub">Si la persona no paga, la diferencia se te descuenta a ti.</p>
          <ul class="ec-lista">
            @for (a of avales(); track a.texto) {
              <li>{{ a.texto }} @if (a.aviso) { <span class="ec-mal-txt">{{ a.aviso }}</span> }</li>
            }
          </ul>
        </section>
      }

      <section class="ec-card" aria-labelledby="ec-mv">
        <h2 id="ec-mv">Tus movimientos</h2>
        @if (movimientos().length) {
          <p class="ec-sub">Del más nuevo al más viejo. «Queda» es cómo quedó tu ahorro después de cada uno.</p>
          <ul class="ec-movs">
            @for (m of movimientos(); track $index) {
              <li class="ec-mov" [class.ec-tachado]="m.corregido">
                <span class="ec-mov-que">{{ m.que }}</span>
                <span class="ec-mov-imp" [class.ec-resta]="m.resta">{{ m.importe }}</span>
                <span class="ec-mov-cuando">{{ m.cuando }}</span>
                <span class="ec-mov-queda">Queda {{ m.queda }}</span>
                @if (m.nota) { <span class="ec-mov-nota">{{ m.nota }}</span> }
              </li>
            }
          </ul>
        } @else {
          <p class="ec-sub">Todavía no hay movimientos registrados.</p>
        }
      </section>

      <p class="ec-pie">Leído el {{ hoy() }}. Si algo no coincide con tu recibo de nómina, habla con Servicios al Personal.</p>
    </article>
  `,
  styles: [`
    :host { display: block; }
    .ec { display: flex; flex-direction: column; gap: var(--sp-3); max-width: 36rem; margin: 0 auto; }
    .ec-head h1 { margin: 0; font-size: var(--fs-lg); font-weight: 700; color: var(--text-main); }
    .ec-quien { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .ec-sub { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ec-card { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); }
    .ec-card h2 { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--text-main); }
    .ec-etq { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ec-total { margin: 0; font-size: var(--fs-h1); font-weight: 700; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .ec-fila { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-2); flex-wrap: wrap; }
    .ec-estado { font-size: var(--fs-sm); color: var(--text-muted); }
    .ec-nota { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); background: var(--warn-soft-bg); color: var(--warn-soft-fg); font-size: var(--fs-sm); }
    .ec-mal { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-size: var(--fs-sm); font-weight: 600; }
    .ec-mal-txt { display: block; color: var(--bad-soft-fg); font-weight: 600; }
    .ec-dl { display: grid; grid-template-columns: auto 1fr; gap: var(--sp-1) var(--sp-3); margin: 0; font-size: var(--fs-sm); }
    .ec-dl dt { color: var(--text-muted); }
    .ec-dl dd { margin: 0; color: var(--text-main); text-align: right; font-variant-numeric: tabular-nums; }
    .ec-fuerte { font-weight: 700; font-size: var(--fs-body); }
    .ec-lista { margin: 0; padding-left: var(--sp-4); font-size: var(--fs-sm); color: var(--text-main); display: flex; flex-direction: column; gap: var(--sp-2); }
    .ec-movs { list-style: none; margin: 0; padding: 0; }
    .ec-mov { display: grid; grid-template-columns: 1fr auto; gap: 2px var(--sp-2); padding: var(--sp-2) 0; border-top: 1px solid var(--border-color); font-size: var(--fs-sm); content-visibility: auto; contain-intrinsic-size: auto 3.5rem; }
    .ec-mov-que { font-weight: 600; color: var(--text-main); }
    .ec-mov-imp { text-align: right; font-variant-numeric: tabular-nums; color: var(--text-main); font-weight: 600; }
    .ec-resta { color: var(--bad-soft-fg); }
    .ec-mov-cuando, .ec-mov-nota { color: var(--text-muted); }
    .ec-mov-queda { text-align: right; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ec-mov-nota { grid-column: 1 / -1; font-size: var(--fs-xs); }
    .ec-tachado .ec-mov-que, .ec-tachado .ec-mov-imp { text-decoration: line-through; }
    :host { container-type: inline-size; }
    /* En un teléfono chico cada cifra va debajo de su etiqueta: nada se corta ni se desborda. */
    @container (max-width: 22rem) { .ec-dl { grid-template-columns: 1fr; } .ec-dl dd { text-align: left; } }
    .ec-pie { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
    @media print {
      .ec { max-width: none; }
      .ec-card { border: 0; padding: 0; background: none; break-inside: avoid; }
      .ec-mov { content-visibility: visible; break-inside: avoid; }
      .ec-nota, .ec-mal { background: none; border: 1px solid currentColor; }
    }
  `],
})
export class CajaDeAhorroEstadoDeCuentaComponent {
  readonly estado = input.required<EstadoDeCuentaHttp>();

  readonly resumen = computed(() => resumenDelAhorro(this.estado()));
  readonly prestamos = computed(() => this.estado().prestamos.map(prestamoEnPalabras));
  readonly avales = computed(() => this.estado().avalDe.map(avalEnPalabras));
  readonly movimientos = computed(() => this.estado().movimientos.map(renglonDelEstadoDeCuenta));
  readonly hoy = computed(() => fechaLarga(this.estado().hoy));
}
