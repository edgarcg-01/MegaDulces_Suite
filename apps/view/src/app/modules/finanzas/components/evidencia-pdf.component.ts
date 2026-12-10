import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { entregarPdf } from '../../../shared/util/abrir-pdf';
import { EvidenciaPdfService, type FuentePdfEvidencia } from './evidencia-pdf.service';

@Component({
  selector: 'app-evidencia-pdf',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.previa]': 'previa()' },
  template: `
    @if (!previa()) {
      <div class="pdf-herr" role="group" aria-label="Controles del PDF">
        @if (paginas() > 1) {
          <button type="button" (click)="pagina.update(anterior)" [disabled]="pagina() === 1" aria-label="Página anterior">
            <i class="pi pi-chevron-left" aria-hidden="true"></i>
          </button>
          <span aria-live="polite">{{ pagina() }} / {{ paginas() }}</span>
          <button type="button" (click)="pagina.update(siguiente)" [disabled]="pagina() === paginas()" aria-label="Página siguiente">
            <i class="pi pi-chevron-right" aria-hidden="true"></i>
          </button>
        }
        @if (paginas()) {
          <button type="button" (click)="zoom.update(alejar)" [disabled]="zoom() === 1" aria-label="Alejar PDF">
            <i class="pi pi-search-minus" aria-hidden="true"></i>
          </button>
          <button type="button" (click)="zoom.update(acercar)" [disabled]="zoom() === 3" aria-label="Acercar PDF">
            <i class="pi pi-search-plus" aria-hidden="true"></i>
          </button>
        }
        @if (archivo(); as pdf) {
          <button type="button" (click)="descargar(pdf)">Descargar PDF</button>
        }
      </div>
    }
    <span class="pdf-hoja" [class.ampliada]="zoom() > 1">
      <canvas #lienzo [hidden]="estado() !== 'listo'" [style.width.%]="zoom() > 1 ? zoom() * 100 : null"
              [attr.aria-hidden]="previa() ? 'true' : null" [attr.role]="previa() ? null : 'img'"
              [attr.aria-label]="previa() ? null : etiqueta() + ', página ' + pagina() + ' de ' + paginas()"></canvas>
      @if (estado() === 'cargando') {
        <span class="pdf-estado" [attr.role]="previa() ? null : 'status'">Cargando PDF…</span>
      } @else if (estado() === 'fallo') {
        <span class="pdf-estado" [attr.role]="previa() ? null : 'status'">
          @if (previa()) { Vista previa no disponible }
          @else if (archivo()) { No se pudo mostrar el PDF. Puedes descargarlo o abrirlo aparte. }
          @else { No se pudo cargar el PDF. Prueba «Abrir aparte». }
        </span>
      }
    </span>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; width: 100%; height: 100%; min-width: 0; min-height: 0; }
    .pdf-herr { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: var(--sp-1);
      padding: var(--sp-1); font-size: var(--fs-xs); color: var(--fg-2); }
    .pdf-herr button { min-width: 2.75rem; min-height: 2.75rem; padding-inline: var(--sp-2); border-radius: var(--r-sm);
      border: 1px solid var(--border-color); background: var(--card-bg); color: var(--fg-1); font: inherit; }
    .pdf-herr button:disabled { opacity: .5; }
    .pdf-herr button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .pdf-hoja { display: block; flex: 1; min-height: 0; overflow: auto; }
    .pdf-hoja canvas { display: block; width: min(100%, 55rem); height: auto; margin-inline: auto; background: white; }
    .pdf-hoja.ampliada canvas { margin-inline: 0; }
    .pdf-hoja canvas[hidden] { display: none; }
    .pdf-estado { display: grid; height: 100%; place-items: center; padding: var(--sp-2); text-align: center;
      color: var(--fg-2); font-size: var(--fs-xs); }
    :host(.previa) .pdf-hoja { overflow: hidden; }
    :host(.previa) canvas { width: 100%; height: 100%; object-fit: contain; background: transparent; }
  `],
})
export class EvidenciaPdfComponent {
  readonly fuente = input.required<FuentePdfEvidencia>();
  readonly etiqueta = input.required<string>();
  readonly previa = input(false);
  readonly pagina = signal(1);
  readonly zoom = signal(1);
  readonly estado = signal<'cargando' | 'listo' | 'fallo'>('cargando');
  readonly archivo = signal<Blob | null>(null);
  private readonly documento = signal<PDFDocumentProxy | null>(null);
  readonly paginas = computed(() => this.documento()?.numPages ?? 0);
  readonly anterior = (n: number) => n - 1;
  readonly siguiente = (n: number) => n + 1;
  readonly acercar = (n: number) => Math.min(3, n + 0.5);
  readonly alejar = (n: number) => Math.max(1, n - 0.5);

  private readonly pdfs = inject(EvidenciaPdfService);
  private readonly dom = inject(DOCUMENT);
  private readonly lienzo = viewChild<ElementRef<HTMLCanvasElement>>('lienzo');
  private readonly fuenteDeLectura = computed(() => this.fuente(), {
    equal: (a, b) => (a.urlApi ?? a.url) === (b.urlApi ?? b.url),
  });

  constructor() {
    effect((onCleanup) => {
      const abierto = this.pdfs.abrir(this.fuenteDeLectura());
      let vigente = true;
      this.documento.set(null);
      this.archivo.set(null);
      this.pagina.set(1);
      this.zoom.set(1);
      this.estado.set('cargando');
      onCleanup(() => { vigente = false; abierto.cerrar(); });
      void abierto.archivo.then((pdf) => { if (vigente) this.archivo.set(pdf); }, () => undefined);
      void abierto.documento.then(
        (pdf) => { if (vigente) this.documento.set(pdf); },
        () => { if (vigente) this.estado.set('fallo'); },
      );
    });

    effect((onCleanup) => {
      const pdf = this.documento();
      const lienzo = this.lienzo()?.nativeElement;
      if (!pdf || !lienzo) return;
      const pagina = this.pagina();
      const maximo = this.previa() ? 720 : 2100;
      let vigente = true;
      let tarea: RenderTask | undefined;
      onCleanup(() => { vigente = false; tarea?.cancel(); });
      this.estado.set('cargando');
      void pdf.getPage(pagina).then(async (hoja) => {
        if (!vigente) return;
        const natural = hoja.getViewport({ scale: 1 });
        const viewport = hoja.getViewport({ scale: maximo / Math.max(natural.width, natural.height) });
        const canvas = this.dom.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        tarea = hoja.render({ canvas, viewport });
        await tarea.promise;
        if (!vigente) return;
        lienzo.width = canvas.width;
        lienzo.height = canvas.height;
        lienzo.getContext('2d')?.drawImage(canvas, 0, 0);
        this.estado.set('listo');
      }).catch(() => { if (vigente) this.estado.set('fallo'); });
    });
  }

  descargar(pdf: Blob): void {
    entregarPdf(null, pdf, this.fuente().nombre);
  }
}
