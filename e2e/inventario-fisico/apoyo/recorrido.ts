import type { Locator, Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'fs';

/**
 * `[EA.1.2]` El instrumento del recorrido clic a clic (Fase EA). Una tarea se camina paso por paso, y ANTES de cada
 * acción se anota lo que la persona tiene enfrente en la primera vista del teléfono:
 *
 *  - cada texto visible, con su tamaño y peso de letra y su altura en la pantalla (para juzgarlo y su jerarquía);
 *  - los controles que compiten (cuántos, y cuáles miden menos de 44 px en el lado corto);
 *  - lo que tiene que tocar ahora: su rótulo, su tamaño y si está en la primera vista o hay que bajar a buscarlo;
 *  - las regiones `aria-live` (lo que un lector de pantalla anunciaría).
 *
 * ⚠️ Mide lo PINTADO, no la plantilla. ⚠️ Con la API simulada: lo que se juzga es la pantalla, no el servidor.
 * Las capturas y el `pasos.json` quedan en `.resultados/ea/<superficie>/` (no se versionan).
 */
export interface TextoVisto { texto: string; y: number; fs: number; fw: number; etiqueta: string }
export interface Paso {
  n: number;
  nombre: string;
  objetivo: { rotulo: string; alto: number; ancho: number; y: number; enLaPrimeraVista: boolean } | null;
  textos: TextoVisto[];
  controles: number;
  controlesChicos: string[];
  avisosVivos: string[];
  anchoDelDocumento: number;
  captura: string;
}

export class Recorrido {
  readonly pasos: Paso[] = [];
  private readonly dir: string;
  constructor(private readonly page: Page, readonly superficie: string) {
    this.dir = `${__dirname}/../.resultados/ea/${superficie}`;
    mkdirSync(this.dir, { recursive: true });
  }

  /** Anota la pantalla tal como está, y el control que la persona tiene que tocar ahora (si hay). */
  async antes(nombre: string, objetivo?: Locator): Promise<Paso> {
    const n = this.pasos.length + 1;
    const alto = this.page.viewportSize()?.height ?? 844;
    let obj: Paso['objetivo'] = null;
    if (objetivo) {
      const bb = await objetivo.boundingBox().catch(() => null);
      const rotulo = ((await objetivo.getAttribute('aria-label').catch(() => null)) || (await objetivo.innerText().catch(() => '')) || (await objetivo.getAttribute('placeholder').catch(() => '')) || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      obj = bb ? { rotulo, alto: Math.round(bb.height), ancho: Math.round(bb.width), y: Math.round(bb.y), enLaPrimeraVista: bb.y >= 0 && bb.y + bb.height <= alto } : { rotulo, alto: 0, ancho: 0, y: -1, enLaPrimeraVista: false };
    }
    const vista = await this.page.evaluate(() => {
      const H = window.innerHeight;
      const W = window.innerWidth;
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return false;
        const cs = getComputedStyle(el);
        return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
      };
      const textos: { texto: string; y: number; fs: number; fw: number; etiqueta: string }[] = [];
      const vistos = new Set<Element>();
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t = tw.nextNode(); t; t = tw.nextNode()) {
        const s = (t.textContent || '').replace(/\s+/g, ' ').trim();
        const el = t.parentElement;
        if (!s || !el || vistos.has(el) || !visible(el)) continue;
        if (el.closest('[aria-hidden="true"]') || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
        vistos.add(el);
        const cs = getComputedStyle(el);
        const directo = Array.from(el.childNodes).filter((x) => x.nodeType === 3).map((x) => x.textContent || '').join(' ').replace(/\s+/g, ' ').trim();
        textos.push({ texto: directo.slice(0, 200), y: Math.round(el.getBoundingClientRect().top), fs: parseFloat(cs.fontSize), fw: Number(cs.fontWeight) || 400, etiqueta: el.tagName.toLowerCase() });
      }
      textos.sort((a, b) => a.y - b.y);
      const sel = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=link], [role=checkbox], [role=switch], [role=combobox], [role=option]';
      const ctrls = Array.from(document.querySelectorAll(sel)).filter(visible);
      const chicos = ctrls
        .filter((c) => { const r = c.getBoundingClientRect(); return Math.min(r.width, r.height) < 44; })
        .map((c) => { const r = c.getBoundingClientRect(); return `${(c.getAttribute('aria-label') || (c as HTMLElement).innerText || c.getAttribute('placeholder') || c.tagName).replace(/\s+/g, ' ').trim().slice(0, 40)} (${Math.round(r.width)}×${Math.round(r.height)})`; });
      const vivos = Array.from(document.querySelectorAll('[aria-live]:not([aria-live=off]), [role=status], [role=alert]'))
        .map((e) => (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .map((s) => s.slice(0, 160));
      return { textos, controles: ctrls.length, chicos, vivos, ancho: document.documentElement.scrollWidth };
    });
    const captura = `${this.dir}/${String(n).padStart(2, '0')}.png`;
    await this.page.screenshot({ path: captura });
    const paso: Paso = { n, nombre, objetivo: obj, textos: vista.textos, controles: vista.controles, controlesChicos: vista.chicos, avisosVivos: vista.vivos, anchoDelDocumento: vista.ancho, captura };
    this.pasos.push(paso);
    return paso;
  }

  /** Escribe `pasos.json` y un resumen legible (`pasos.md`) para la ficha. */
  guardar(): void {
    writeFileSync(`${this.dir}/pasos.json`, JSON.stringify(this.pasos, null, 2));
    const md = this.pasos.map((p) => {
      const o = p.objetivo ? `toca «${p.objetivo.rotulo}» ${p.objetivo.ancho}×${p.objetivo.alto} a y=${p.objetivo.y}${p.objetivo.enLaPrimeraVista ? '' : ' ⚠️ FUERA de la primera vista'}` : '(sin acción)';
      const tamaños = [...new Set(p.textos.map((t) => t.fs))].sort((a, b) => b - a).join('/');
      return [
        `## ${p.n} · ${p.nombre}`,
        `- ${o}`,
        `- ${p.controles} controles a la vista · ${p.controlesChicos.length} bajo 44 px${p.controlesChicos.length ? ': ' + p.controlesChicos.join(', ') : ''}`,
        `- ${p.textos.length} textos · tamaños ${tamaños} px · ancho del documento ${p.anchoDelDocumento}`,
        p.avisosVivos.length ? `- aria-live: ${p.avisosVivos.map((s) => `«${s}»`).join(' · ')}` : '- aria-live: (nada)',
        '',
        ...p.textos.map((t) => `  - y=${t.y} · ${t.fs}px/${t.fw} · ${t.etiqueta} · ${t.texto}`),
        '',
      ].join('\n');
    }).join('\n');
    writeFileSync(`${this.dir}/pasos.md`, `# Recorrido · ${this.superficie}\n\n${md}`);
  }
}
