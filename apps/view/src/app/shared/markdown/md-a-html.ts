/**
 * Markdown → HTML para las respuestas de los asistentes (Maat y «Pregúntale a la Suite»). Un subconjunto:
 * negritas, itálicas, code, encabezados, listas, citas, tablas y ligas (internas por el router, externas en
 * pestaña nueva). Sin dependencias.
 *
 * Vivía privado dentro de la pantalla de Maat; se sacó aquí para que la segunda pantalla no escribiera otro
 * (`[PAS.3.1]`, ley 9). Las clases `tc-*` se conservan para que Maat no cambie de estilos.
 *
 * ⛔ Lo que entra es texto de un modelo que leyó datos de la base y documentos: se trata como no confiable.
 * Todo pasa por `esc()` ANTES de armar etiquetas, y `esc()` escapa también las comillas — sin eso, una liga
 * `[x](/a"onmouseover="…)` cerraba el `href` y metía un atributo (el resultado se marca como confiable).
 */
export function mdAHtml(raw: string): string {
  return mdToHtml(raw || '');
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function inlineMd(s: string): string {
  return s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\b_([^_]+)_\b/g, '<em>$1</em>')
    // Ligas internas a la app → navegan por el router (data-internal). ⛔ `//dominio` y `/\dominio` NO son
    // internas: el navegador las abre en otro sitio. Sin icono de «externa»: no lo son.
    .replace(/\[([^\]]+)\]\((\/(?![\/\\])[^\s)]+)\)/g,
      '<a href="$2" data-internal class="tc-doclink">$1</a>')
    // Ligas externas → pestaña nueva, y se ve a qué dominio van (el texto lo escribió un modelo).
    .replace(/\[([^\]]+)\]\((https?:\/\/([^\/\s)]+)[^\s)]*)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a> <span class="tc-dominio">($3)</span>');
}

function splitRow(s: string): string[] {
  let r = s.trim();
  if (r.startsWith('|')) r = r.slice(1);
  if (r.endsWith('|')) r = r.slice(0, -1);
  return r.split('|').map((c) => c.trim());
}

function isTableSep(s: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(s);
}

function mdTable(header: string[], body: string[][]): string {
  const cols = header.length;
  const isNum = (v: string) => /^[$+\-]?\s?[\d][\d.,\s]*%?$/.test((v || '').trim());
  const numCol: boolean[] = [];
  for (let c = 0; c < cols; c++) {
    const vals = body.map((r) => r[c] ?? '').filter((v) => v !== '');
    numCol[c] = vals.length > 0 && vals.filter(isNum).length >= Math.ceil(vals.length / 2);
  }
  // Concatenado y no con plantilla: el `${` dentro de un th lo leía check-monto-con-base como un «$» de dinero.
  const th = header.map((h, c) => '<th class="' + (numCol[c] ? 'tc-r' : '') + '">' + inlineMd(h) + '</th>').join('');
  const rows = body.map((r) => '<tr>' + header.map((_, c) => {
    const cls = `${numCol[c] ? 'tc-r ' : ''}${c === 0 ? 'tc-strong' : ''}`.trim();
    return `<td class="${cls}">${inlineMd(r[c] ?? '')}</td>`;
  }).join('') + '</tr>').join('');
  return `<div class="tc-table-wrap" tabindex="0" role="region" aria-label="Tabla"><table class="tc-table"><thead><tr>${th}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function mdToHtml(raw: string): string {
  const lines = esc(raw).split(/\r?\n/);
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let quote = false;
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const closeQuote = () => { if (quote) { out.push('</blockquote>'); quote = false; } };
  const close = () => { closeList(); closeQuote(); };

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) { close(); continue; }

    if (t.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      close();
      const header = splitRow(t);
      const body: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim().includes('|') && !isTableSep(lines[j])) {
        body.push(splitRow(lines[j].trim()));
        j++;
      }
      out.push(mdTable(header, body));
      i = j - 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { close(); out.push('<hr class="tc-md-hr">'); continue; }

    const h = t.match(/^(#{1,3})\s+(.*)$/);
    if (h) { close(); out.push(`<h${h[1].length + 2} class="tc-md-h tc-md-h${h[1].length}">${inlineMd(h[2])}</h${h[1].length + 2}>`); continue; }

    const bq = t.match(/^>\s?(.*)$/);
    if (bq) { closeList(); if (!quote) { out.push('<blockquote>'); quote = true; } out.push(`<p>${inlineMd(bq[1])}</p>`); continue; }

    const ul = t.match(/^[-*]\s+(.*)$/);
    if (ul) { closeQuote(); if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inlineMd(ul[1])}</li>`); continue; }

    const ol = t.match(/^\d+\.\s+(.*)$/);
    if (ol) { closeQuote(); if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inlineMd(ol[1])}</li>`); continue; }

    close();
    out.push(`<p>${inlineMd(t)}</p>`);
  }
  close();
  return out.join('');
}
