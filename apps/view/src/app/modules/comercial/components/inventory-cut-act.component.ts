import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { TableModule } from 'primeng/table';
import { CLASES_ACTA_DE_CORTE, warehouseName } from '@megadulces/contracts';
import type { ActaDeCorteDelFolio, AntesDespuesActa, FrescuraActa, SeccionActa } from '@megadulces/contracts';
import { ComercialService } from '../comercial.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';

/** Una clase del acta con sus filas (sólo las clases que tienen documentos). */
interface GrupoActa {
  clase: string;
  titulo: string;
  filas: AntesDespuesActa[];
}

/**
 * ⭐ `[ICR.Z0.4]` — **El acta de corte del inventario TOTAL**, dentro del detalle del folio.
 *
 * Componente hijo en archivo propio (el detalle lo editan otros frentes): el padre sólo pone
 * `<app-inventory-cut-act [countId]="countId" />`.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), por escrito ───────────────────────────────────
 *  1. **Qué ve y en qué orden**: la hora de corte y el capitán (lo que el acta afirma), y en la
 *     misma línea lo que pide atención: documentos capturados EN el minuto del corte, traspasos en
 *     camino y documentos con fecha anterior capturados después. Abajo, al desplegar, las tablas en
 *     el orden del plan (etapa 3): último antes / primero después por tipo y caja, tránsito,
 *     capturados tarde, frescura.
 *  2. **Qué no ve**: cantidades ni teórico (el acta es de documentos); clases sin documentos en 90
 *     días (no son cero, no se dibujan). En un folio cíclico el bloque NO aparece (no tiene corte).
 *  3. **Accesibilidad**: carga sola al abrir el detalle (cero clics para el resumen); un clic para
 *     las tablas y uno para imprimir. Sucursales por NOMBRE (`| sucursal`), nunca por clave.
 *  4. **Ligas**: cada documento se nombra con su etiqueta de Kepler (`04UD1001-0000101`), la que se
 *     busca en Kepler. ⚠️ No se abre desde aquí: la suite no tiene visor de documentos de `kdm1`.
 *  5. **¿Le toca?** Sí: el capitán y la mesa lo firman al arrancar el conteo, desde el folio.
 *
 * Primario = la hora de corte · secundario = lo que pide atención · terciario = las tablas.
 *
 * ⛔ Una sección que no se pudo leer dice NO MEDIDO, nunca «sin documentos» (regla 11).
 */
@Component({
  selector: 'app-inventory-cut-act',
  standalone: true,
  imports: [ButtonModule, TagModule, TableModule, LoadStateComponent, SucursalPipe, MetricStripComponent, FreshnessPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!oculto()) {
      <section class="ca" aria-labelledby="ca-titulo">
        <app-load-state [loading]="cargando()" [error]="error()" [skeletonRows]="1"
                        errorTitle="No se pudo leer el acta de corte" (retry)="cargar()">
          @if (acta(); as a) {
            <div class="ca-head">
              <div class="ca-head-txt">
                <h2 id="ca-titulo" class="ca-titulo"><i class="pi pi-file" aria-hidden="true"></i> Acta de corte</h2>
                <p class="ca-corte">
                  Corte <b class="ca-num">{{ a.corte }}</b>
                  @if (a.corte_origen === 'apertura') {
                    <span class="ca-dim">(hora de apertura: el folio es anterior al registro del corte)</span>
                  }
                  · Capitán: <b>{{ a.captain_name || 'sin capitán' }}</b>
                  @if (frescura(); as fr) {
                    <app-freshness-pill measures="data" label="Kepler visto" [since]="isoLocal(fr.ultima_captura_vista)" />
                  }
                </p>
              </div>
              <div class="ca-acciones">
                <button pButton size="small" [text]="true" severity="secondary" (click)="abierto.set(!abierto())"
                        [attr.aria-expanded]="abierto()" aria-controls="ca-cuerpo">
                  <span class="p-button-icon p-button-icon-left pi" [class.pi-chevron-down]="!abierto()" [class.pi-chevron-up]="abierto()" aria-hidden="true"></span>
                  <span class="p-button-label">{{ abierto() ? 'Ocultar' : 'Ver acta' }}</span>
                </button>
                <button pButton size="small" severity="secondary" [outlined]="true" (click)="imprimir()" aria-describedby="ca-firma-papel">
                  <span class="p-button-icon p-button-icon-left pi pi-print" aria-hidden="true"></span><span class="p-button-label">Imprimir</span>
                </button>
                <!-- [ICR.UI.J] El acta se firma IMPRESA: se dice junto al botón, no se descubre en el papel. -->
                <span id="ca-firma-papel" class="ca-firma-papel">Imprime y firma: capitán y encargado.</span>
              </div>
            </div>
            <!-- Lo que pide atencion, como veredicto (Q.1): cada cifra se desglosa al abrir el acta. -->
            <app-metric-strip [items]="metricas()" density="compact" ariaLabel="Lo que el acta de corte pide revisar" />

            @if (abierto()) {
              <div id="ca-cuerpo" class="ca-cuerpo">
                <h3 class="ca-h3">Último documento antes del corte y primero después</h3>
                @if (!a.antes_despues.medido) {
                  <p class="ca-nomedido"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> NO MEDIDO: {{ a.antes_despues.error }}</p>
                } @else if (!filasAntesDespues().length) {
                  <p class="ca-dim">Sin documentos en los {{ a.ventana_dias }} días previos ni después del corte.</p>
                } @else {
                  <p-table [value]="filasAntesDespues()" rowGroupMode="subheader" groupRowsBy="titulo" size="small"
                           class="dt-stack surf-table surf-table--plain" [tableStyle]="{ width: '100%' }">
                    <ng-template #header>
                      <tr>
                        <th>Tipo</th><th class="comm-num">Caja/serie</th>
                        <th>Último antes</th><th>Captura</th>
                        <th>Primero después</th><th>Captura</th>
                        <th class="comm-num">En el minuto</th>
                      </tr>
                    </ng-template>
                    <ng-template #groupheader let-f>
                      <tr><td colspan="7" role="cell" class="ca-grupo">{{ f.titulo }}</td></tr>
                    </ng-template>
                    <ng-template #body let-f>
                      <tr>
                        <td role="cell" data-label="Tipo">{{ f.doc_type }}</td>
                        <td role="cell" data-label="Caja/serie" class="comm-num">{{ f.serie }}</td>
                        <td role="cell" data-label="Último antes">{{ f.antes_doc || 'sin documento' }}</td>
                        <td role="cell" data-label="Captura" class="ca-num">{{ f.antes_captura || '—' }}</td>
                        <td role="cell" data-label="Primero después">{{ f.despues_doc || 'aún no hay' }}</td>
                        <td role="cell" data-label="Captura" class="ca-num">{{ f.despues_captura || '—' }}</td>
                        <td role="cell" data-label="En el minuto" class="comm-num">
                          @if (f.en_el_minuto_del_corte > 0) {
                            <p-tag severity="warn" [value]="'' + f.en_el_minuto_del_corte"></p-tag>
                          } @else { 0 }
                        </td>
                      </tr>
                    </ng-template>
                  </p-table>
                }

                <h3 class="ca-h3">Tránsito al corte (embarques entre sucursales sin recibir)</h3>
                @if (!a.transito.medido) {
                  <p class="ca-nomedido"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> NO MEDIDO: {{ a.transito.error }}</p>
                } @else if (!a.transito.filas.length) {
                  <p class="ca-dim">Ningún embarque en camino al corte.</p>
                } @else {
                  <p class="ca-dim">No cuentan en ninguna de las dos tiendas hasta que se reciben.</p>
                  <p-table [value]="a.transito.filas" size="small" class="dt-stack surf-table surf-table--plain" [tableStyle]="{ width: '100%' }">
                    <ng-template #header>
                      <tr><th>Sentido</th><th>Origen</th><th>Destino</th><th>Embarque</th><th>Capturado</th><th>Recepción</th></tr>
                    </ng-template>
                    <ng-template #body let-t>
                      <tr>
                        <td role="cell" data-label="Sentido">{{ t.sentido === 'entrante' ? 'Entrante' : 'Saliente' }}</td>
                        <td role="cell" data-label="Origen">{{ t.origen | sucursal }}</td>
                        <td role="cell" data-label="Destino">{{ t.destino | sucursal }}</td>
                        <td role="cell" data-label="Embarque">{{ t.embarque }}</td>
                        <td role="cell" data-label="Capturado" class="ca-num">{{ t.capturado || '—' }}</td>
                        <td role="cell" data-label="Recepción">{{ t.recepcion_folio ? (t.recepcion_folio + ' · ' + (t.recepcion_capturada || '')) : 'sin recepción' }}</td>
                      </tr>
                    </ng-template>
                  </p-table>
                }

                <h3 class="ca-h3">Fecha anterior al corte, capturados después</h3>
                @if (!a.tardios.medido) {
                  <p class="ca-nomedido"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> NO MEDIDO: {{ a.tardios.error }}</p>
                } @else if (!a.tardios.filas.length) {
                  <p class="ca-dim">Ninguno, hasta donde llega el dato de Kepler.</p>
                } @else {
                  <p class="ca-dim">No mueven lo contado: sólo explican una diferencia.</p>
                  <p-table [value]="a.tardios.filas" size="small" class="dt-stack surf-table surf-table--plain" [tableStyle]="{ width: '100%' }">
                    <ng-template #header>
                      <tr><th>Documento</th><th>Fecha doc.</th><th>Capturado</th><th>Dirección</th></tr>
                    </ng-template>
                    <ng-template #body let-t>
                      <tr>
                        <td role="cell" data-label="Documento">{{ t.doc_label }}</td>
                        <td role="cell" data-label="Fecha doc." class="ca-num">{{ t.fecha_doc }}</td>
                        <td role="cell" data-label="Capturado" class="ca-num">{{ t.capturado }}</td>
                        <td role="cell" data-label="Dirección">{{ t.direction }}</td>
                      </tr>
                    </ng-template>
                  </p-table>
                }

                <p class="ca-dim ca-frescura">
                  @if (frescura(); as fr) {
                    {{ fr.documentos_despues_del_corte }} documentos capturados desde el corte.
                    @if (fr.documentos_despues_del_corte === 0) {
                      «Primero después» vacío = todavía no existe o aún no llega del ERP.
                    }
                  } @else {
                    Frescura del dato: NO MEDIDA.
                  }
                </p>
              </div>
            }
          }
        </app-load-state>
      </section>
    }
  `,
  styles: [`
    :host { display: block; }
    .ca { border: 1px solid var(--border-color); border-radius: var(--r-lg); padding: var(--sp-3) var(--sp-4); margin: var(--sp-3) 0; }
    .ca-head { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: flex-start; justify-content: space-between; }
    .ca-head-txt { min-width: 0; flex: 1 1 20rem; }
    .ca-titulo { margin: 0; font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .ca-corte { margin: var(--sp-1) 0 0; color: var(--text-main); }
    .ca-atencion { margin: var(--sp-1) 0 0; color: var(--text-muted); font-size: var(--fs-sm); display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .ca-acciones { display: flex; gap: var(--sp-2); flex-wrap: wrap; align-items: center; }
    .ca-firma-papel { font-size: var(--fs-sm); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .ca-num { font-variant-numeric: tabular-nums; }
    .ca-dim { color: var(--text-muted); font-size: var(--fs-sm); }
    .ca-nomedido { color: var(--warn-soft-fg); background: var(--warn-soft-bg); padding: var(--sp-2); border-radius: var(--r-md); font-size: var(--fs-sm); }
    .ca-h3 { margin: var(--sp-4) 0 var(--sp-2); font-size: var(--fs-sm); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .ca-grupo { color: var(--text-muted); font-weight: var(--fw-bold, 700); padding-top: var(--sp-2); }
    .ca-frescura { margin-top: var(--sp-3); }
  `],
})
export class InventoryCutActComponent implements OnInit {
  private readonly svc = inject(ComercialService);
  private readonly destroyRef = inject(DestroyRef);

  readonly countId = input.required<string>();

  readonly acta = signal<ActaDeCorteDelFolio | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  /** Un folio cíclico (409) no tiene acta: el bloque no se dibuja. */
  readonly oculto = signal(false);
  readonly abierto = signal(false);

  readonly grupos = computed<GrupoActa[]>(() => {
    const a = this.acta();
    if (!a || !a.antes_despues.medido) return [];
    const filas = a.antes_despues.filas;
    const conocidas = CLASES_ACTA_DE_CORTE.map(([clase, titulo]) => ({ clase, titulo, filas: filas.filter((f) => f.doc_class === clase) }));
    const otras = filas.filter((f) => !CLASES_ACTA_DE_CORTE.some(([c]) => c === f.doc_class));
    const out: GrupoActa[] = conocidas.filter((g) => g.filas.length > 0);
    if (otras.length) out.push({ clase: 'otras', titulo: 'Otras clases', filas: otras });
    return out;
  });

  /** Las filas de «antes / después» aplanadas con el título de su clase (banda de `p-table`). */
  readonly filasAntesDespues = computed(() =>
    this.grupos().flatMap((g) => g.filas.map((f) => ({ ...f, titulo: g.titulo }))),
  );

  readonly frescura = computed<FrescuraActa | null>(() => {
    const s = this.acta()?.frescura;
    return s && s.medido ? (s.filas[0] ?? null) : null;
  });

  /** Q.1: lo que pide atención, primero. Lo que no se pudo leer sale `no_medido`, nunca 0. */
  readonly metricas = computed<MetricStripItem[]>(() => {
    const a = this.acta();
    if (!a) return [];
    const enElMinuto = this.grupos().reduce((s, g) => s + g.filas.reduce((x, f) => x + f.en_el_minuto_del_corte, 0), 0);
    return [
      metrica('En el minuto del corte', a.antes_despues, enElMinuto, 'decidir de qué lado van'),
      metrica('Traspasos en camino', a.transito, a.transito.medido ? a.transito.filas.length : 0, 'no cuentan en ninguna tienda'),
      metrica('Capturados tarde', a.tardios, a.tardios.medido ? a.tardios.filas.length : 0, 'fecha anterior, captura después'),
    ];
  });

  /** `YYYY-MM-DD HH:MM` (hora local de la sucursal) → ISO local que el navegador lee como local. */
  isoLocal(v: string | null): string | null {
    return v ? v.replace(' ', 'T') : null;
  }

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.svc.inventoryCutAct(this.countId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (a) => { this.acta.set(a); this.cargando.set(false); },
        error: (e: HttpErrorResponse) => {
          this.cargando.set(false);
          // 409 = folio cíclico o sin clave de Kepler: no hay acta que mostrar, y no es una falla.
          // 403 = quien mira no supervisa: el acta no es suya.
          if (e.status === 409 || e.status === 403) { this.oculto.set(true); return; }
          const msg = (e.error as { message?: unknown } | null)?.message;
          this.error.set(typeof msg === 'string' ? msg : 'Error al leer el acta.');
        },
      });
  }

  /** Abre el acta en una ventana propia, lista para imprimir y firmar. */
  imprimir(): void {
    const a = this.acta();
    if (!a) return;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.open();
    w.document.write(htmlDelActa(a, this.grupos()));
    w.document.close();
    w.focus();
    w.print();
  }
}

function metrica<T>(label: string, s: SeccionActa<T>, n: number, sub: string): MetricStripItem {
  if (!s.medido) return { label, value: '—', format: 'text', state: 'no_medido', stateNote: s.error, tone: 'muted' };
  return { label, value: n, format: 'number', tone: n > 0 ? 'warn' : 'default', sub, state: 'medido' };
}

const esc = (v: unknown): string =>
  v == null || v === '' ? '—' : String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function tabla(cols: string[], filas: unknown[][]): string {
  return `<table><thead><tr>${cols.map((c) => '<th>' + esc(c) + '</th>').join('')}</tr></thead><tbody>${filas
    .map((f) => `<tr>${f.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

function seccion<T>(titulo: string, s: SeccionActa<T>, vacio: string, cuerpo: (filas: T[]) => string): string {
  if (!s.medido) return `<h2>${esc(titulo)}</h2><p><b>NO MEDIDO:</b> ${esc(s.error)}</p>`;
  return `<h2>${esc(titulo)}</h2>${s.filas.length ? cuerpo(s.filas) : `<p>${esc(vacio)}</p>`}`;
}

/** El acta como documento HTML imprimible (sin estilos de la app: papel, blanco y negro). */
function htmlDelActa(a: ActaDeCorteDelFolio, grupos: GrupoActa[]): string {
  const sucursal = a.warehouse_name || warehouseName(a.kepler_code);
  const antes = a.antes_despues.medido
    ? grupos.map((g) => `<h3>${esc(g.titulo)}</h3>${tabla(
      ['Tipo', 'Caja/serie', 'Último antes', 'Captura', 'Primero después', 'Captura', 'En el minuto'],
      g.filas.map((f) => [f.doc_type, f.serie, f.antes_doc || 'sin documento', f.antes_captura, f.despues_doc || 'aún no hay', f.despues_captura, f.en_el_minuto_del_corte]),
    )}`).join('') || `<p>Sin documentos en los ${a.ventana_dias} días previos ni después del corte.</p>`
    : `<p><b>NO MEDIDO:</b> ${esc(a.antes_despues.error)}</p>`;
  const transito = seccion('Tránsito al corte', a.transito, 'Ningún embarque en camino al corte.', (filas) => tabla(
    ['Sentido', 'Origen', 'Destino', 'Embarque', 'Capturado', 'Recepción', 'Recepción capturada'],
    filas.map((t) => [t.sentido, warehouseName(t.origen), warehouseName(t.destino), t.embarque, t.capturado, t.recepcion_folio || 'sin recepción', t.recepcion_capturada]),
  ));
  const tardios = seccion('Fecha anterior al corte, capturados después', a.tardios, 'Ninguno, hasta donde llega el dato de Kepler.', (filas) => tabla(
    ['Documento', 'Fecha doc.', 'Capturado', 'Dirección'],
    filas.map((t) => [t.doc_label, t.fecha_doc, t.capturado, t.direction]),
  ));
  const fr = a.frescura.medido ? a.frescura.filas[0] : null;
  const frescura = fr
    ? `<p>Dato de Kepler visto hasta ${esc(fr.ultima_captura_vista)} · ${esc(fr.documentos_despues_del_corte)} documentos desde el corte.</p>`
    : '<p>Frescura del dato: NO MEDIDA.</p>';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Acta de corte ${esc(a.folio)}</title>
<style>
  body { font-family: system-ui, sans-serif; font-size: 11px; color: black; margin: 16px; }
  h1 { font-size: 16px; margin: 0 0 4px; } h2 { font-size: 13px; margin: 14px 0 4px; } h3 { font-size: 12px; margin: 8px 0 2px; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 6px; }
  th, td { border: 1px solid gray; padding: 2px 4px; text-align: left; font-variant-numeric: tabular-nums; }
  .firmas td { height: 34px; }
</style></head><body>
<h1>Acta de corte · ${esc(sucursal)} · folio ${esc(a.folio)}</h1>
<p>Hora de corte: <b>${esc(a.corte)}</b> (hora local)${a.corte_origen === 'apertura' ? ' — hora de apertura: el folio es anterior al registro del corte' : ''} · Capitán: <b>${esc(a.captain_name || 'sin capitán')}</b></p>
${frescura}
<h2>Último documento antes del corte y primero después</h2>${antes}
${transito}
${tardios}
<h2>Firmas</h2>
${'<table class="firmas"><thead><tr><th>Papel</th><th>Nombre</th><th>Firma</th><th>Fecha y hora</th></tr></thead><tbody>'
  + '<tr><td>Capitán del inventario</td><td></td><td></td><td></td></tr>'
  + '<tr><td>Encargado de la sucursal</td><td></td><td></td><td></td></tr>'
  + '<tr><td>Testigo (opcional)</td><td></td><td></td><td></td></tr></tbody></table>'}
<p>Tienda cerrada a las: ______________________ · Observaciones: ____________________________________________</p>
</body></html>`;
}
