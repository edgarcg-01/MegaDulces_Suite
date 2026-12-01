import { EVIDENCIA_EN_PALABRAS, type Evidencia, type PiernaDetectada } from '@megadulces/contracts';
import { esc, money } from '@megadulces/platform-core';

/**
 * `[CB.96b]` — **El PDF de soporte documental de un traspaso** (DTR3, Francisco 2026-12-01: «la evidencia del banco
 * leída, más el PDF de soporte documental»).
 *
 * Sale SÓLO de la evidencia congelada en la bitácora (`finance.bank_transfer_kepler_writes.evidence`) y de lo que la
 * escritura dejó (folio, póliza): el mismo traspaso da siempre el mismo PDF, aunque el banco o el detector cambien.
 * Dice qué movió el banco (las dos piernas tal como llegaron), por qué la Suite sabe que es un traspaso entre cuentas
 * propias (la evidencia en palabras) y qué escribió en Kepler. Lo que no se sabe, se dice; no se dibuja vacío.
 */
export interface SoporteTraspaso {
  /** `finance.bank_transfer_kepler_writes`: estado y lo que dejó la escritura. */
  estado: string;
  folio: string | null;
  poliza: number | null;
  tabla_poliza: string | null;
  marca: string | null;
  escrito_en: string | null;
  confirmado_por_nombre: string | null;
  confirmado_en: string | null;
  nota: string | null;
  /** La evidencia congelada (`evidenciaCongelada`). */
  evidencia: {
    version?: string; detectado_en?: string; fecha: string; importe: number; dias?: number; fuente?: string;
    evidencias: Evidencia[]; origen: PiernaDetectada; destino: PiernaDetectada;
  };
}

const fecha = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const d = String(iso).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : esc(iso);
};
const fechaHora = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const t = Date.parse(String(iso));
  if (Number.isNaN(t)) return esc(iso);
  return new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'short', timeStyle: 'short' }).format(new Date(t));
};
const valor = (v: unknown): string => (v == null || String(v).trim() === '' ? '<span class="nd">no lo trae</span>' : esc(v));

const ESTADO: Record<string, string> = {
  escrito: 'Escrito en Kepler por la Suite', ligado: 'Kepler ya lo tenía: la Suite lo ligó', confirmado: 'Confirmado, por escribir',
  escribiendo: 'Escribiéndose', rechazado: 'Kepler lo rechazó', en_duda: 'En duda: se revisa en la siguiente pasada', apagado: 'Escritura apagada',
};

function pierna(titulo: string, p: PiernaDetectada, importe: number, sentido: 'sale' | 'entra'): string {
  return `<div class="pierna"><h3>${titulo} · cuenta ${esc(p.etiqueta)}${p.clave_kepler && p.clave_kepler !== p.etiqueta ? ` <span class="int">(Kepler ${esc(p.clave_kepler)})</span>` : ''}</h3>
    <table class="kv">
      <tr><th>Fecha</th><td class="mono">${fecha(p.fecha)}${p.hora ? ` · ${esc(p.hora)}` : ''}</td></tr>
      <tr><th>${sentido === 'sale' ? 'Salió' : 'Entró'}</th><td class="mono b">${money(importe)}</td></tr>
      <tr><th>Concepto del banco</th><td>${valor(p.concepto)}</td></tr>
      <tr><th>Referencia</th><td class="mono">${valor(p.referencia)}</td></tr>
      <tr><th>Clave de rastreo</th><td class="mono">${valor(p.rastreo)}</td></tr>
      <tr><th>Cuenta de la contraparte</th><td class="mono">${valor(p.contraparte)}</td></tr>
      <tr><th>De dónde se leyó</th><td>${p.fuente === 'libro' ? 'el libro de Tesorería (estado de cuenta mensual)' : 'la descarga del banco'}</td></tr>
    </table></div>`;
}

export function htmlDelSoporte(s: SoporteTraspaso, logo = ''): string {
  const e = s.evidencia;
  const evidencias = (e.evidencias ?? []).map((x) => `<li>${esc(EVIDENCIA_EN_PALABRAS[x] ?? x)}</li>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
:root{--ink:#1c1917;--ink-2:#44403c;--muted:#78716c;--line:#e7e5e4;--soft:#f5f5f4;--accent:#c2410c}
*{box-sizing:border-box}
body{margin:0;padding:0 3mm;font-family:'Segoe UI',Arial,sans-serif;font-size:8.5pt;color:var(--ink);font-variant-numeric:tabular-nums}
.head{display:flex;justify-content:space-between;align-items:flex-start;gap:8mm;padding-bottom:4mm;border-bottom:2px solid var(--accent)}
.head img{height:14mm}.titulo{text-align:right}.titulo h1{margin:0;font-size:16pt}.titulo .s{color:var(--ink-2);margin-top:1mm}
.res{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid var(--line);border-radius:2mm;margin:5mm 0 4mm}
.res>div{padding:3mm 4mm;border-right:1px solid var(--line)}.res>div:last-child{border-right:0}
.res .l{font-size:7pt;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}.res .v{font-size:11pt;font-weight:700;margin-top:1mm}
.piernas{display:grid;grid-template-columns:1fr 1fr;gap:4mm}
.pierna{border:1px solid var(--line);border-radius:2mm;padding:3mm}
h3{margin:0 0 2mm;font-size:9.5pt}h2{font-size:10pt;margin:5mm 0 2mm}
table.kv{width:100%;border-collapse:collapse}table.kv th{text-align:left;font-weight:600;color:var(--ink-2);width:38%;padding:1mm 2mm 1mm 0;vertical-align:top}
table.kv td{padding:1mm 0;vertical-align:top;word-break:break-word}
.mono{font-family:Consolas,'Courier New',monospace}.b{font-weight:700}.int{color:var(--muted);font-weight:400}
.nd{color:var(--muted);font-style:italic}
ul{margin:1mm 0 0 5mm;padding:0}.pie{margin-top:6mm;padding-top:3mm;border-top:1px solid var(--line);color:var(--muted);font-size:7.5pt}
</style></head><body>
<div class="head">${logo ? `<img src="${logo}" alt="">` : '<b>Mega Dulces</b>'}
  <div class="titulo"><h1>Soporte de traspaso entre cuentas propias</h1>
  <div class="s">${esc(ESTADO[s.estado] ?? s.estado)}${s.folio ? ` · Kepler N-A-26 ${esc(s.folio)}` : ''}</div></div></div>
<div class="res">
  <div><div class="l">Fecha del banco</div><div class="v mono">${fecha(e.fecha)}</div></div>
  <div><div class="l">Importe</div><div class="v mono">${money(e.importe)}</div></div>
  <div><div class="l">De → a</div><div class="v">${esc(e.origen.etiqueta)} → ${esc(e.destino.etiqueta)}</div></div>
  <div><div class="l">Documento en Kepler</div><div class="v mono">${s.folio ? `N-A-26 ${esc(s.folio)}` : '—'}</div></div>
</div>
<div class="piernas">${pierna('Sale de', e.origen, e.importe, 'sale')}${pierna('Entra a', e.destino, e.importe, 'entra')}</div>
<h2>Por qué la Suite sabe que es un traspaso entre cuentas propias</h2>
${evidencias ? `<ul>${evidencias}</ul>` : '<p class="nd">Sin evidencia más allá del importe y la fecha: lo confirmó una persona.</p>'}
${e.dias ? `<p>La entrada llegó ${e.dias} día${e.dias === 1 ? '' : 's'} después de la salida.</p>` : ''}
<h2>Lo que quedó en Kepler</h2>
<table class="kv">
  <tr><th>Documento</th><td class="mono">${s.folio ? `N-A-26 «Transferencia bancaria», sucursal 00, folio ${esc(s.folio)}` : '<span class="nd">todavía no se escribe</span>'}</td></tr>
  <tr><th>Póliza</th><td class="mono">${s.poliza != null ? `E ${esc(s.poliza)} en ${esc(s.tabla_poliza ?? '')} (abono y cargo a la 102)` : '<span class="nd">—</span>'}</td></tr>
  <tr><th>Marca de la Suite</th><td class="mono">${valor(s.marca)}</td></tr>
  <tr><th>Escrito el</th><td>${fechaHora(s.escrito_en)}</td></tr>
  ${s.confirmado_por_nombre ? `<tr><th>Confirmado por</th><td>${esc(s.confirmado_por_nombre)} · ${fechaHora(s.confirmado_en)}</td></tr>` : ''}
  ${s.nota ? `<tr><th>Nota</th><td>${esc(s.nota)}</td></tr>` : ''}
</table>
<div class="pie">Documento generado por la Suite de Mega Dulces con la evidencia leída del banco ${e.detectado_en ? `el ${fechaHora(e.detectado_en)}` : ''}
(regla ${esc(e.version ?? '—')}). Las dos piernas se transcriben tal como el banco las entregó.</div>
</body></html>`;
}
