/**
 * `[MCP.7]` HTML del comprobante de liquidación de guías de carga (Fase MCP, ADR-089, D9/D11).
 *
 * Sustituye la tira de ingresos de la caja que se reimprimía y se firmaba a mano. Puro, sin base de
 * datos: se imprime desde la foto (`snapshot`) que se guardó al liquidar, así la reimpresión dice lo
 * mismo que el papel que se firmó. El PDF lo hace `AnexoVentaService.renderPdf`.
 */

import { MEDIOS_EN_ENTREGA, MEDIO_EN_ENTREGA_TXT, type MediosDeclarados } from '@megadulces/contracts';
import { CSS_ROLLO } from './load-guide.pdf';

export interface LiquidationSnapshotOrder {
  guia: string;
  code: string;
  cliente: string | null;
  folio_digital: string | null;
  estado: 'entregado' | 'no_entregado' | 'regreso';
  resultado: 'completo' | 'con_diferencia' | null;
  document_total: number | null;
  /** Total del pedido: vale lo que regresa cuando todavía no hay documento de Kepler. Opcional (fotos viejas). */
  pedido_total?: number | null;
  efectivo: number | null;
  transferencia: number | null;
  referencia: string | null;
  /** `[MCP.79]` R2 Tarjeta, crédito o cheque que declaró la vendedora. Ausente = sólo efectivo y transferencia. */
  medios_declarados?: MediosDeclarados;
  /** La nota de la diferencia, o el motivo de por qué volvió. */
  nota: string | null;
}

export interface LiquidationSnapshot {
  version: 1;
  empresa: string;
  folio: string;
  sucursal: string;
  sucursal_nombre: string | null;
  repartidor: string | null;
  liquidada_por: string | null;
  liquidada_en: string;
  fecha: string;
  guias: Array<{ folio: string; ruta: string }>;
  pedidos: LiquidationSnapshotOrder[];
  documents_total: number;
  documentos_sin_total: number;
  declared_cash: number;
  declared_transfer: number;
  counted_cash: number;
  cash_difference: number;
  /** `[MCP.83]` Gastos de ruta que declaró quien entregó. Ausente = ninguno. */
  gastos?: Array<{ concepto: string; importe: number }>;
  /** Documentos entregados − lo declarado (donde el documento trae total). */
  por_cobrar: number;
  /** La parte de `por_cobrar` en pedidos "completo": lo que nadie explicó por pedido. */
  sin_explicar: number;
  conteo: Array<{ label: string; piezas: number; importe: number }>;
  notas: string | null;
  /**
   * `[MCP.3.13]` Con guías de recolección de un pedido agrupado: lo cobrado en el Kepler de cada
   * sucursal (la de la caja primero). Ausente = una sola sucursal (y en las fotos viejas).
   */
  por_sucursal?: Array<{ sucursal: string; sucursal_nombre: string | null; documents_total: number; documentos_sin_total: number; entregados: number }>;
  /**
   * `[MCP.79]` Lo que la caja recibió además del efectivo, por medio. Ausente = liquidación de antes de
   * MCP.79 (cuadraba el efectivo contra lo declarado).
   */
  medios?: Record<string, number>;
  /** `[MCP.79]` (efectivo + medios) − documentos de Kepler. */
  diferencia_kepler?: number;
  /** `[MCP.79]` Lo que decidió la regla al liquidar: cuadró dentro de la tolerancia / se pudo medir. */
  cuadra_kepler?: boolean;
  medido_kepler?: boolean;
  incidencia?: string | null;
}

/** `[MCP.79]` Cómo se lee cada medio y cada incidencia en el papel. */
const MEDIO_TXT: Record<string, string> = {
  tarjeta: 'Tarjeta', transferencia: 'Transferencias', creditos: 'Créditos', cheques: 'Cheques', retiros: 'Retiros (gastos de ruta)',
};
const INCIDENCIA_TXT: Record<string, string> = {
  faltante_justificado: 'Faltante justificado', billete_falso: 'Billete falso', robo: 'Robo', error_cobro: 'Error de cobro', otro: 'Otro',
};

/** `[MCP.79]` Los renglones del cuadre contra Kepler: [etiqueta, monto] y el veredicto. */
function cuadreKepler(s: LiquidationSnapshot): { filas: Array<[string, number]>; total: number; veredicto: string } | null {
  if (!s.medios) return null;
  const filas: Array<[string, number]> = [['Efectivo contado en caja', s.counted_cash]];
  for (const [k, v] of Object.entries(s.medios)) filas.push([MEDIO_TXT[k] ?? k, v]);
  const total = Math.round(filas.reduce((t, [, v]) => t + Number(v || 0), 0) * 100) / 100;
  const dif = Number(s.diferencia_kepler ?? 0);
  const inc = s.incidencia ? ` · ${INCIDENCIA_TXT[s.incidencia] ?? s.incidencia}` : '';
  // Lo que decidió la regla, no una comparación contra 0: dentro de la tolerancia es «Cuadra», y con tickets sin
  // total la diferencia no es una cifra medida (ADR-056).
  const txt = s.medido_kepler === false || Number(s.documentos_sin_total) > 0
    ? `NO MEDIDO (${s.documentos_sin_total} ticket(s) sin total)`
    : s.cuadra_kepler ?? dif === 0
      ? (dif === 0 ? 'Cuadra' : `Cuadra (dif. $${m(Math.abs(dif))}, dentro de tolerancia)`)
      : dif < 0 ? `Faltan $${m(-dif)}` : `Sobran $${m(dif)}`;
  return { filas, total, veredicto: `Contra Kepler: ${txt}${inc}` };
}

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

const m = (n: number | null | undefined): string =>
  Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dmy = (v: string | null | undefined): string => {
  if (!v) return '—';
  const [y, mo, d] = v.slice(0, 10).split('-');
  return `${d}/${mo}/${y}`;
};

const ESTADO: Record<LiquidationSnapshotOrder['estado'], string> = {
  entregado: 'Entregado',
  no_entregado: 'No se entregó',
  regreso: 'Regresó a caja',
};

export function pieLiquidacion(folio: string, sello: string): string {
  return `<div style="width:100%;font-family:'Segoe UI',sans-serif;font-size:7.5pt;color:#8a8078;
    padding:0 9mm;display:flex;justify-content:space-between;align-items:center;">
    <span>Liquidación ${esc(folio)} · ${esc(sello)} · Mega Dulces</span>
    <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`;
}

/** Una sola redacción para la carta y el ticket. */
const LEGAL = 'Entrego a la caja el efectivo contado y las referencias de transferencia de los pedidos entregados que aquí se listan, y la mercancía de los que no se entregaron. Lo que no se entregó sale en otra guía o se devuelve en Kepler. Ambas partes reconocen las cifras de este comprobante.';
const REGRESAN = 'No se cobran. Salen otro día en otra guía o, si ya agotaron sus intentos, van a devolución y nota de crédito en Kepler.';

/** Lo que regresa vale su documento de Kepler; si todavía no tiene, el total del pedido (marcado). */
const valorDe = (p: LiquidationSnapshotOrder): number | null => p.document_total ?? p.pedido_total ?? null;

/** Lo que regresa y lo entregado, con sus subtotales: las mismas cuentas para la carta y el ticket. */
function bloquesDe(s: LiquidationSnapshot) {
  // Arriba lo PENDIENTE (regresa a la sucursal): es lo primero que la caja tiene que revisar y
  // recibir de vuelta. Abajo lo entregado y liquidado, con su subtotal (pedido de Francisco, 2026-10-10).
  // Un pedido que salió en más de una guía de esta vuelta y volvió en cada una es UNA sola
  // mercancía que regresa: un renglón por pedido, con sus guías y el motivo de cada intento.
  const porPedido = new Map<string, LiquidationSnapshotOrder>();
  for (const p of s.pedidos.filter((x) => x.estado !== 'entregado')) {
    const ya = porPedido.get(p.code);
    if (!ya) { porPedido.set(p.code, { ...p }); continue; }
    ya.guia = ya.guia + ', ' + p.guia;
    ya.nota = [ya.nota, p.nota].filter(Boolean).join(' · ') || null;
    ya.estado = p.estado;
  }
  const pendientes = [...porPedido.values()];
  const entregados = s.pedidos.filter((p) => p.estado === 'entregado');
  return {
    pendientes,
    entregados,
    valorPendiente: pendientes.reduce((t, p) => t + Number(valorDe(p) ?? 0), 0),
    sumaEnt: (k: 'document_total' | 'efectivo' | 'transferencia') => entregados.reduce((t, p) => t + Number(p[k] ?? 0), 0),
    /** `[MCP.79]` R2 Lo declarado en tarjeta, crédito y cheque, sumado en centavos; sólo los medios con importe. */
    mediosEnt: MEDIOS_EN_ENTREGA
      .map((k) => ({ k, total: entregados.reduce((t, p) => t + Math.round(Number(p.medios_declarados?.[k] ?? 0) * 100), 0) / 100 }))
      .filter((x) => x.total > 0),
  };
}

/** `[MCP.79]` R2 «Tarjeta $X · Cheque $Y» de un pedido, o '' si sólo trae efectivo y transferencia. */
const otrosMedios = (p: LiquidationSnapshotOrder): string =>
  MEDIOS_EN_ENTREGA.filter((k) => Number(p.medios_declarados?.[k] ?? 0) > 0)
    .map((k) => `${MEDIO_EN_ENTREGA_TXT[k]} $${m(p.medios_declarados?.[k] ?? 0)}`).join(' · ');

/** «Cuadra», «Faltante $X» o «Sobrante $X». */
const difTexto = (dif: number): string => (dif === 0 ? 'Cuadra' : dif < 0 ? `Faltante $${m(-dif)}` : `Sobrante $${m(dif)}`);

export function htmlLiquidacion(s: LiquidationSnapshot, opts: { reimpresion: boolean; reimpresa_en?: string }): string {
  const { pendientes, entregados, valorPendiente, sumaEnt, mediosEnt } = bloquesDe(s);
  const otrosEnt = mediosEnt.map((x) => `${MEDIO_EN_ENTREGA_TXT[x.k]} $${m(x.total)}`).join(' · ');
  const filasPendientes = pendientes
    .map((p) => {
      const v = valorDe(p);
      return `<tr>
        <td class="mono">${esc(p.guia)}</td>
        <td class="mono">${esc(p.code)}</td>
        <td>${esc(p.cliente || '—')}</td>
        <td class="mono">${p.folio_digital ? esc(p.folio_digital) : '—'}</td>
        <td>${esc(ESTADO[p.estado])}${p.nota ? `<div class="nd">${esc(p.nota)}</div>` : ''}</td>
        <td class="r mono">${v == null ? '—' : '$' + m(v)}${v != null && p.document_total == null ? '<div class="nd">del pedido</div>' : ''}</td>
      </tr>`;
    })
    .join('');

  const filasEntregados = entregados
    .map((p) => `<tr>
        <td class="mono">${esc(p.guia)}</td>
        <td class="mono">${esc(p.code)}</td>
        <td>${esc(p.cliente || '—')}</td>
        <td class="mono">${p.folio_digital ? esc(p.folio_digital) : '—'}</td>
        <td>${p.resultado === 'con_diferencia' ? 'Con diferencia' : 'Entregado'}${p.nota ? `<div class="nd">${esc(p.nota)}</div>` : ''}</td>
        <td class="r mono">${p.document_total == null ? '—' : '$' + m(p.document_total)}</td>
        <td class="r mono">$${m(p.efectivo)}</td>
        <td class="r mono">$${m(p.transferencia)}${p.referencia ? `<div class="nd">ref. ${esc(p.referencia)}</div>` : ''}${otrosMedios(p) ? `<div class="nd">${otrosMedios(p)}</div>` : ''}</td>
      </tr>`)
    .join('');

  const bloquePendientes = pendientes.length
    ? `<h2 class="sec pend">Pendientes: regresan a la sucursal (${pendientes.length})</h2>
<p class="sec-n">${REGRESAN}</p>
<table>
  <thead><tr><th>Guía</th><th>Pedido</th><th>Cliente</th><th>Documento Kepler</th><th>Motivo</th><th class="r">Documento</th></tr></thead>
  <tbody>${filasPendientes}
    <tr class="subt"><td colspan="5">Valor de lo que regresa</td><td class="r mono">$${m(valorPendiente)}</td></tr>
  </tbody>
</table>`
    : '';
  const bloqueEntregados = `<h2 class="sec">Entregados y liquidados (${entregados.length})</h2>
<table>
  <thead><tr><th>Guía</th><th>Pedido</th><th>Cliente</th><th>Documento Kepler</th><th>Resultado</th><th class="r">Documento</th><th class="r">Efectivo</th><th class="r">Transferencia</th></tr></thead>
  <tbody>${filasEntregados || '<tr><td colspan="8" class="nd">Ningún pedido entregado.</td></tr>'}
    ${entregados.length ? `<tr class="subt"><td colspan="5">Subtotal entregado</td><td class="r mono">$${m(sumaEnt('document_total'))}</td><td class="r mono">$${m(sumaEnt('efectivo'))}</td><td class="r mono">$${m(sumaEnt('transferencia'))}</td></tr>${otrosEnt ? `<tr class="subt"><td colspan="6">Además declaró</td><td class="r mono" colspan="2">${otrosEnt}</td></tr>` : ''}` : ''}
  </tbody>
</table>`;

  const conteo = s.conteo
    .filter((c) => c.piezas > 0)
    .map((c) => `<tr><td>${esc(c.label)}</td><td class="r mono">${c.piezas}</td><td class="r mono">$${m(c.importe)}</td></tr>`)
    .join('');

  const dif = s.cash_difference;
  const difTxt = difTexto(dif);
  const kep = cuadreKepler(s);

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(s.folio)}</title>
<style>
:root{--ink:#1b1b1b;--muted:#5f5f5f;--line:#c9c9c9;--line-2:#e4e4e4;--soft:#f6f5f3;--accent:#8a3c06}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#fff;color:var(--ink);font-family:"Segoe UI",Arial,Helvetica,sans-serif;font-size:9pt;line-height:1.25}
.mono{font-family:Consolas,"Courier New",monospace;font-variant-numeric:tabular-nums}
.r{text-align:right}
.head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid var(--ink);padding-bottom:8px}
.emp{font-size:13pt;font-weight:700}
.sub{color:var(--muted);font-size:8.5pt}
.tit{font-size:12pt;font-weight:700;text-align:right}
.kv{font-size:8.5pt;text-align:right}
.reimp{display:inline-block;margin-top:4px;padding:1px 6px;border:1px solid var(--accent);color:var(--accent);font-weight:700;font-size:8pt}
table{width:100%;border-collapse:collapse;margin-top:10px}
th{background:var(--soft);color:var(--muted);font-weight:600;text-align:left;font-size:7.5pt;padding:4px 5px;border-bottom:1px solid var(--line)}
td{padding:4px 5px;border-bottom:1px solid var(--line-2);vertical-align:top}
.sec{font-size:10pt;font-weight:700;margin:14px 0 2px;padding-bottom:3px;border-bottom:1px solid var(--line)}
.sec.pend{color:var(--accent)}
.sec-n{font-size:7.5pt;color:var(--muted);margin:0}
.subt td{font-weight:700;border-top:1px solid var(--ink);border-bottom:0}
td.mono{white-space:nowrap}
.nd{color:var(--muted);font-size:7.5pt}
.cuadre{display:flex;gap:24px;margin-top:14px;align-items:flex-start}
.cuadre table{margin-top:0}
.res td{padding:5px 6px}
.res .tot td{font-weight:700;border-top:2px solid var(--ink);border-bottom:0}
.notas{margin-top:10px;font-size:8.5pt;border:1px solid var(--line);padding:6px 8px}
.legal{margin-top:14px;border-top:1px solid var(--line);padding-top:8px;font-size:7.5pt;line-height:1.35;color:#3d3d3d;text-align:justify}
.firmas{display:flex;gap:40px;margin:34px auto 0;width:86%}
.firmas div{flex:1;text-align:center;border-top:1px solid var(--ink);padding-top:4px;font-size:8pt}
.firmas .quien{display:block;font-weight:700;font-size:9pt;min-height:12px}
</style></head><body>
<div class="head">
  <div>
    <div class="emp">${esc(s.empresa)}</div>
    <div class="sub">Liquidación de guías de carga de preventa · documento interno</div>
  </div>
  <div>
    <div class="tit">Liquidación</div>
    <div class="kv"><b>Folio</b> <span class="mono">${esc(s.folio)}</span></div>
    <div class="kv"><b>Sucursal</b> ${esc(s.sucursal)} ${esc(s.sucursal_nombre || '')} · <b>Fecha</b> ${esc(dmy(s.fecha))}</div>
    <div class="kv"><b>Guías</b> ${s.guias.map((g) => `<span class="mono">${esc(g.folio)}</span> (${esc(g.ruta)})`).join(', ')}</div>
    <div class="kv"><b>Entregó</b> ${esc(s.repartidor || '—')}</div>
    ${opts.reimpresion ? `<div class="kv"><span class="reimp">REIMPRESIÓN${opts.reimpresa_en ? ' · ' + esc(opts.reimpresa_en) : ''}</span></div>` : ''}
  </div>
</div>

${bloquePendientes}
${bloqueEntregados}

<div class="cuadre">
  <table class="res" style="flex:1.2">
    <tbody>
      <tr><td>Documentos de Kepler entregados (con impuestos)</td><td class="r mono">$${m(s.documents_total)}</td></tr>
      ${(s.por_sucursal?.length ?? 0) > 1 ? (s.por_sucursal ?? []).map((b) => `<tr><td class="nd">Cobrado en el Kepler de ${esc(b.sucursal)}${b.sucursal_nombre ? ' ' + esc(b.sucursal_nombre) : ''} (${b.entregados})${b.documentos_sin_total ? ` · ${b.documentos_sin_total} sin total` : ''}</td><td class="r mono">$${m(b.documents_total)}</td></tr>`).join('') : ''}
      ${s.documentos_sin_total ?`<tr><td colspan="2" class="nd">${s.documentos_sin_total} documento(s) sin total en el sistema: no se suman.</td></tr>` : ''}
      <tr><td>Transferencias declaradas</td><td class="r mono">$${m(s.declared_transfer)}</td></tr>
      <tr><td>Efectivo declarado al entregar</td><td class="r mono">$${m(s.declared_cash)}</td></tr>
      ${(s.gastos ?? []).map((g) => `<tr><td class="nd">Gasto de ruta: ${esc(g.concepto)}</td><td class="r mono">−$${m(g.importe)}</td></tr>`).join('')}
      <tr><td>Documentos − lo declarado</td><td class="r mono">$${m(s.por_cobrar)}</td></tr>
      ${s.sin_explicar ? `<tr><td colspan="2"><b>Sin explicar por pedido: $${m(Math.abs(s.sin_explicar))}</b> (pedidos entregados "completo" cuyo cobro no cuadra con su documento; ver notas).</td></tr>` : ''}
      ${kep
        ? kep.filas.map(([l, v]) => `<tr><td>${esc(l)}</td><td class="r mono">$${m(v)}</td></tr>`).join('') +
          `<tr><td><b>Total recibido</b></td><td class="r mono"><b>$${m(kep.total)}</b></td></tr>
      <tr class="tot"><td>${esc(kep.veredicto)}</td><td class="r mono">${s.diferencia_kepler ? '$' + m(Math.abs(s.diferencia_kepler)) : '—'}</td></tr>`
        : `<tr><td>Efectivo contado en caja</td><td class="r mono">$${m(s.counted_cash)}</td></tr>
      <tr class="tot"><td>Efectivo: ${esc(difTxt)}</td><td class="r mono">${dif === 0 ? '—' : '$' + m(Math.abs(dif))}</td></tr>`}
    </tbody>
  </table>
  <table style="flex:1">
    <thead><tr><th>Denominación</th><th class="r">Piezas</th><th class="r">Importe</th></tr></thead>
    <tbody>${conteo || '<tr><td colspan="3" class="nd">Sin efectivo.</td></tr>'}</tbody>
  </table>
</div>
${s.notas ? `<div class="notas"><b>Notas:</b> ${esc(s.notas)}</div>` : ''}

<p class="legal">${LEGAL}</p>

<div class="firmas">
  <div><span class="quien">${esc(s.repartidor || '')}</span>Nombre y firma de quien entregó</div>
  <div><span class="quien">${esc(s.liquidada_por || '')}</span>Nombre y firma de quien recibe (caja)</div>
</div>
</body></html>`;
}

/**
 * `[MCP.62]` El mismo comprobante en el rollo de 80 mm (el dev, 2026-12-15). Mismas cuentas (`bloquesDe`), avisos, texto
 * que se firma y firmas que la carta; el orden también: primero lo que regresa, luego lo cobrado y al final el cuadre.
 */
export function htmlLiquidacionTicket(s: LiquidationSnapshot, opts: { reimpresion: boolean; sello: string }): string {
  const { pendientes, entregados, valorPendiente, sumaEnt, mediosEnt } = bloquesDe(s);
  const f = (a: string, b: string): string => `<div class="f"><span>${a}</span><span>${b}</span></div>`;
  const doc = (p: LiquidationSnapshotOrder): string => `<div>${esc(p.cliente || '—')}</div><div>${esc(p.guia)} · Kepler: ${p.folio_digital ? esc(p.folio_digital) : '—'}</div>`;
  const $ = (n: number | null | undefined): string => '$' + m(n);

  const regresan = pendientes
    .map((p) => {
      const v = valorDe(p);
      return `<div class="p">${f(`<b>${esc(p.code)}</b>`, `<b>${v == null ? '—' : $(v)}</b>`)}${doc(p)}
  <div>${esc(ESTADO[p.estado])}${p.nota ? `: ${esc(p.nota)}` : ''}${v != null && p.document_total == null ? ' (valor del pedido)' : ''}</div></div>`;
    })
    .join('');
  const cobrados = entregados
    .map((p) => `<div class="p">${f(`<b>${esc(p.code)}</b>`, `<b>${p.document_total == null ? '—' : $(p.document_total)}</b>`)}${doc(p)}
  ${p.resultado === 'con_diferencia' || p.nota ? `<div>${p.resultado === 'con_diferencia' ? 'Con diferencia' : 'Entregado'}${p.nota ? `: ${esc(p.nota)}` : ''}</div>` : ''}
  ${f('Efectivo', $(p.efectivo))}${f(`Transferencia${p.referencia ? ` · ref. ${esc(p.referencia)}` : ''}`, $(p.transferencia))}${MEDIOS_EN_ENTREGA.filter((k) => Number(p.medios_declarados?.[k] ?? 0) > 0).map((k) => f(MEDIO_EN_ENTREGA_TXT[k], $(p.medios_declarados?.[k] ?? 0))).join('')}</div>`)
    .join('');
  const conteo = s.conteo.filter((c) => c.piezas > 0).map((c) => f(`${esc(c.label)} × ${c.piezas}`, $(c.importe))).join('');
  const sucursales = (s.por_sucursal?.length ?? 0) > 1
    ? (s.por_sucursal ?? []).map((b) => f(`Cobrado en el Kepler de ${esc(b.sucursal)}${b.sucursal_nombre ? ' ' + esc(b.sucursal_nombre) : ''} (${b.entregados})${b.documentos_sin_total ? ` · ${b.documentos_sin_total} sin total` : ''}`, $(b.documents_total))).join('')
    : '';

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(s.folio)}</title>
<style>
${CSS_ROLLO}h2{margin-top:3mm;font-size:10pt}
.f span:last-child{white-space:nowrap;text-align:right}
.b{padding:2mm 0;border-bottom:1px solid #000}
</style></head><body>
<div class="c">
  <div class="emp">${esc(s.empresa)}</div>
  <div>Liquidación de guías de carga</div>
  <div class="folio">${esc(s.folio)}</div>
  ${opts.reimpresion ? '<div class="reimp">REIMPRESIÓN</div>' : ''}
</div>
<div class="datos">
  <div><b>Entregó:</b> ${esc(s.repartidor || '—')}</div>
  <div><b>Sucursal:</b> ${esc(s.sucursal)} ${esc(s.sucursal_nombre || '')}</div>
  <div><b>Fecha:</b> ${esc(dmy(s.fecha))}</div>
  <div><b>Guías:</b> ${s.guias.map((g) => `${esc(g.folio)} (${esc(g.ruta)})`).join(', ')}</div>
</div>
${pendientes.length ? `<h2>Pendientes: regresan a la sucursal (${pendientes.length})</h2>
<p class="chico">${REGRESAN}</p>
${regresan}<div class="b">${f('<b>Valor de lo que regresa</b>', `<b>${$(valorPendiente)}</b>`)}</div>` : ''}
<h2>Entregados y liquidados (${entregados.length})</h2>
${cobrados || '<div class="p">Ningún pedido entregado.</div>'}
${entregados.length ? `<div class="b"><b>Subtotal entregado</b>${f('Documentos', $(sumaEnt('document_total')))}${f('Efectivo', $(sumaEnt('efectivo')))}${f('Transferencia', $(sumaEnt('transferencia')))}${mediosEnt.map((x) => f(MEDIO_EN_ENTREGA_TXT[x.k], $(x.total))).join('')}</div>` : ''}
<h2>Efectivo contado</h2>
${conteo || '<div>Sin efectivo.</div>'}
<h2>Cuadre</h2>
${f('Documentos de Kepler entregados (con impuestos)', $(s.documents_total))}
${sucursales}
${s.documentos_sin_total ? `<div>${s.documentos_sin_total} documento(s) sin total en el sistema: no se suman.</div>` : ''}
${f('Transferencias declaradas', $(s.declared_transfer))}
${f('Efectivo declarado al entregar', $(s.declared_cash))}
${(s.gastos ?? []).map((g) => f(`Gasto de ruta: ${esc(g.concepto)}`, `−${$(g.importe)}`)).join('')}
${f('Documentos − lo declarado', $(s.por_cobrar))}
${s.sin_explicar ? `<div><b>Sin explicar por pedido: ${$(Math.abs(s.sin_explicar))}</b> (pedidos entregados "completo" cuyo cobro no cuadra con su documento; ver notas).</div>` : ''}
${(() => {
  const kep = cuadreKepler(s);
  if (!kep) return `${f('Efectivo contado en caja', $(s.counted_cash))}
<div class="tot c">Efectivo: ${esc(difTexto(s.cash_difference))}</div>`;
  return kep.filas.map(([l, v]) => f(esc(l), $(v))).join('') + f('<b>Total recibido</b>', `<b>${$(kep.total)}</b>`) +
    `<div class="tot c">${esc(kep.veredicto)}</div>`;
})()}
${s.notas ? `<p class="chico"><b>Notas:</b> ${esc(s.notas)}</p>` : ''}
<p class="chico">${LEGAL}</p>
<div class="firma"><b>${esc(s.repartidor || '')}</b>Nombre y firma de quien entregó</div>
<div class="firma"><b>${esc(s.liquidada_por || '')}</b>Nombre y firma de quien recibe (caja)</div>
<p class="chico c">${opts.reimpresion ? 'Reimpresa' : 'Liquidada'} ${esc(opts.sello)} · documento interno</p>
</body></html>`;
}
