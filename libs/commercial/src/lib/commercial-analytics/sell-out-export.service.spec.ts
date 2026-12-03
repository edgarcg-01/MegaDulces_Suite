import { describe, expect, it } from 'vitest';
import * as ExcelJS from 'exceljs';
import { SellOutExportService, fmtUnidad, rotuloFila, NOTA_UNIDAD_ERP, NOTA_CELDA_MIXTA } from './sell-out-export.service';
import { marcarUnidadCelda, periodoAnterior } from './commercial-analytics.service';
import type { SellOutCell, SellOutClientesReport, SellOutPerdidosReport, SellOutReport, SellOutRow } from './commercial-analytics.service';

/**
 * `[MKT.61]` El archivo del sell-out sale en la unidad elegida en pantalla (Cajas / Unidad del ERP).
 * Antes el XLSX y el PDF recibían sólo la medida y salían SIEMPRE en cajas.
 */

const celda = (cajas: number, units: number, unit: string | null, monto = 100): SellOutCell =>
  ({ cajas, monto, monto_neto: monto, units, unit });

// Dos columnas (sucursal A y B). Fila 1 homogénea en PZA; fila 2 MEZCLA (PAQ en A, PZA en B).
const filaPza: SellOutRow = {
  product_id: 'p1', sku: '111', nombre: 'PALETA', uxc: 50,
  base_label: 'PZA', base_label_mixto: false,
  cells: { A: celda(2, 100, 'PZA'), B: celda(1, 50, 'PZA') },
  total: celda(3, 150, 'PZA', 200),
};
const filaMixta: SellOutRow = {
  product_id: 'p2', sku: '222', nombre: 'CHICLE', uxc: 20,
  base_label: null, base_label_mixto: true,
  cells: { A: celda(4, 8, 'PAQ'), B: celda(1, 20, 'PZA') },
  total: celda(5, 28, null, 200),
};
const reporte = {
  brand: { id: 'b', nombre: 'MARCA', code: 'M' },
  period: { from: '2026-11-01', to: '2026-11-30' },
  group_by: 'branch', view: 'product', row_dim: 'product',
  columns: [
    { key: 'A', branch_name: 'SUC A' },
    { key: 'B', branch_name: 'SUC B' },
  ],
  rows: [filaPza, filaMixta],
  column_totals: { A: celda(6, 108, null, 200), B: celda(2, 70, null, 200) },
  grand_total: celda(8, 178, null, 400),
  coverage: { branches_with_data: ['A', 'B'], branches_missing: [], note: 'nota de cobertura', measured: true },
} as unknown as SellOutReport;

async function leer(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet('Sell Out');
  if (!ws) throw new Error('el libro no trae la hoja «Sell Out»');
  return ws;
}

describe('[MKT.61] fmtUnidad / rotuloFila', () => {
  it('pega el rótulo al formato sin volver texto el número', () => {
    expect(fmtUnidad('pza')).toBe('#,##0.## "PZA"');
    expect(fmtUnidad('KG')).toBe('#,##0.## "KG"');
  });
  it('un rótulo vacío o raro no se inventa ni rompe el formato', () => {
    expect(fmtUnidad(null)).toBe('#,##0.##');
    expect(fmtUnidad('')).toBe('#,##0.##');
    expect(fmtUnidad('P"Z')).toBe('#,##0.##');
  });
  it('la fila mixta se rotula «mixta»; la que nadie declara queda vacía', () => {
    expect(rotuloFila(filaMixta)).toBe('mixta');
    expect(rotuloFila(filaPza)).toBe('PZA');
    expect(rotuloFila({ base_label: null, base_label_mixto: false })).toBe('');
  });
});

describe('[MKT.61] XLSX del sell-out', () => {
  const svc = new SellOutExportService();

  it('en cajas (default) no cambia nada: cajas, encabezado CAJAS, sin nota', async () => {
    const ws = await leer(await svc.buildXlsx(reporte, 'cajas'));
    expect(ws.getCell(2, 4).value).toBe('SUC A');
    expect(ws.getCell(4, 4).value).toBe(2);
    expect(ws.getCell(4, 4).numFmt).toBe('#,##0.00');
    expect(ws.getCell(6, 1).value).toBe('TOTAL');
    expect(ws.getCell(8, 1).value).toBeNull();
  });

  it('en unidad del ERP: la cantidad cruda con el rótulo de SU celda', async () => {
    const ws = await leer(await svc.buildXlsx(reporte, 'cajas', 'base'));
    // Fila homogénea: 100 PZA (no las 2 cajas).
    expect(ws.getCell(4, 4).value).toBe(100);
    expect(ws.getCell(4, 4).numFmt).toBe('#,##0.## "PZA"');
    // Fila mixta: cada celda en su unidad.
    expect(ws.getCell(5, 4).value).toBe(8);
    expect(ws.getCell(5, 4).numFmt).toBe('#,##0.## "PAQ"');
    expect(ws.getCell(5, 5).numFmt).toBe('#,##0.## "PZA"');
    // Total de fila: homogénea suma; mixta NO se publica.
    expect(ws.getCell(4, 6).value).toBe(150);
    expect(ws.getCell(5, 6).value).toBe('—');
  });

  it('en unidad del ERP los totales de columna van en cajas, declarados, con la nota', async () => {
    const ws = await leer(await svc.buildXlsx(reporte, 'cajas', 'base'));
    expect(ws.getCell(6, 1).value).toBe('TOTAL (en cajas)');
    expect(ws.getCell(6, 4).value).toBe(6);
    expect(ws.getCell(6, 4).numFmt).toBe('#,##0.00 "cjs"');
    expect(ws.getCell(6, 6).value).toBe(8);
    expect(ws.getCell(8, 1).value).toBe(NOTA_UNIDAD_ERP);
    expect(String(ws.getCell(1, 1).value)).toContain('en unidad del ERP');
  });

  it('con «ambas», el monto no se toca y la cantidad va en unidad del ERP', async () => {
    const ws = await leer(await svc.buildXlsx(reporte, 'ambas', 'base'));
    expect(ws.getCell(3, 4).value).toBe('UNIDAD ERP');
    expect(ws.getCell(3, 5).value).toBe('MONTO');
    expect(ws.getCell(4, 4).value).toBe(100);
    expect(ws.getCell(4, 5).value).toBe(100);
    expect(ws.getCell(4, 5).numFmt).toBe('$#,##0.00');
  });

  it('con «Monto» sola no hay cantidad que rotular: ni nota ni título en unidad del ERP', async () => {
    const ws = await leer(await svc.buildXlsx(reporte, 'monto', 'base'));
    expect(ws.getCell(6, 1).value).toBe('TOTAL');
    expect(String(ws.getCell(1, 1).value)).not.toContain('unidad del ERP');
  });
});

/**
 * `[MKT.65]` «Por plaza» —el formato que Mercadotecnia usa— respeta la unidad, y una celda que JUNTA
 * unidades distintas (una plaza suma sucursales) no publica la suma de paquetes con piezas.
 */
describe('[MKT.65] marcarUnidadCelda', () => {
  it('dos rótulos distintos en la misma celda la marcan mezclada; una ausencia no vota', () => {
    const c: SellOutCell = { cajas: 0, monto: 0, monto_neto: 0, units: 0 };
    marcarUnidadCelda(c, 'PAQ');
    marcarUnidadCelda(c, null);
    expect(c.unit).toBe('PAQ');
    expect(c.unit_mixta).toBeUndefined();
    marcarUnidadCelda(c, 'pza');
    expect(c.unit).toBeNull();
    expect(c.unit_mixta).toBe(true);
    marcarUnidadCelda(c, 'PAQ');
    expect(c.unit_mixta).toBe(true);
  });
});

describe('[MKT.65] XLSX «Por plaza»', () => {
  const svc = new SellOutExportService();
  // Plaza A junta dos sucursales: PAQ en una y PZA en otra → celda mezclada. Plaza B, homogénea.
  const celdaMixta: SellOutCell = { cajas: 3, monto: 300, monto_neto: 300, units: 58, unit: null, unit_mixta: true };
  const filaPlaza: SellOutRow = {
    product_id: 'p3', sku: '333', nombre: 'GOMITA', uxc: 12,
    base_label: null, base_label_mixto: true,
    cells: { A: celdaMixta, B: celda(1, 12, 'PZA') },
    total: celda(4, 70, null, 400),
  };
  const plaza = { ...reporte, layout: 'plaza', rows: [filaPza, filaPlaza] } as unknown as SellOutReport;

  it('en cajas sale como siempre: sin «en unidad del ERP», encabezado CAJAS, TOTAL sin nota', async () => {
    const ws = await leer(await svc.buildPlazaXlsx(plaza, 'ambas'));
    expect(String(ws.getCell(1, 1).value)).not.toContain('unidad del ERP');
    expect(ws.getCell(3, 4).value).toBe('CAJAS');
    expect(ws.getCell(4, 4).value).toBe(2);
    expect(ws.getCell(6, 1).value).toBe('TOTAL');
    expect(ws.getCell(8, 1).value).toBeNull();
  });

  it('en unidad del ERP: cantidad cruda con su rótulo, la celda mezclada en raya y totales en cajas', async () => {
    const ws = await leer(await svc.buildPlazaXlsx(plaza, 'ambas', 'base'));
    expect(String(ws.getCell(1, 1).value)).toContain('en unidad del ERP');
    expect(ws.getCell(3, 4).value).toBe('UNIDAD ERP');
    expect(ws.getCell(4, 4).value).toBe(100);
    expect(ws.getCell(4, 4).numFmt).toBe('#,##0.## "PZA"');
    // La celda que junta PAQ con PZA: ni 58 ni ningún número.
    expect(ws.getCell(5, 4).value).toBe('—');
    expect(ws.getCell(5, 4).note).toBe(NOTA_CELDA_MIXTA);
    // El monto de esa misma celda sí se publica.
    expect(ws.getCell(5, 5).value).toBe(300);
    expect(ws.getCell(5, 6).value).toBe(12);
    expect(ws.getCell(5, 8).value).toBe('—');
    expect(ws.getCell(6, 1).value).toBe('TOTAL (en cajas)');
    expect(ws.getCell(6, 4).numFmt).toBe('#,##0.00 "cjs"');
    expect(ws.getCell(8, 1).value).toBe(NOTA_UNIDAD_ERP);
  });

  it('la matriz por sucursal tampoco publica la celda mezclada', async () => {
    const ws = await leer(await svc.buildXlsx({ ...reporte, rows: [filaPlaza] } as unknown as SellOutReport, 'cajas', 'base'));
    expect(ws.getCell(4, 4).value).toBe('—');
    expect(ws.getCell(4, 5).value).toBe(12);
  });
});

/** `[MKT.66]` «¿Qué agregar a tu reporte?»: lo marcado entra al MISMO Excel; lo no marcado no cambia nada. */
describe('[MKT.66] opciones del archivo', () => {
  const svc = new SellOutExportService();
  const libro = async (buf: Buffer) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb; };
  const clientes: SellOutClientesReport = {
    brand: { id: 'b', nombre: 'MARCA', code: 'M' },
    period: { from: '2026-11-01', to: '2026-11-30' },
    canales: [{ key: 'mostrador', label: 'Mostrador' }, { key: 'mayoreo', label: 'Mayoreo' }],
    rows: [{ sku: '111', nombre: 'PALETA', por_canal: { mostrador: 3, mayoreo: 2 }, total: 4 }],
    total_clientes: 4, tickets_sin_cliente: 50, tickets_con_cliente: 9, nota: 'nota de clientes',
  };

  it('sin opciones: una sola hoja y sin «MONTO NETO»', async () => {
    const wb = await libro(await svc.buildXlsx(reporte, 'ambas'));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Sell Out']);
    expect(wb.getWorksheet('Sell Out')?.getRow(3).values).not.toContain('MONTO NETO DE DESCUENTOS');
  });

  it('monto neto: una subcolumna más con monto_neto, también en «Por plaza»', async () => {
    const r = { ...reporte, rows: [{ ...filaPza, cells: { A: { ...celda(2, 100, 'PZA', 116), monto_neto: 99 }, B: celda(1, 50, 'PZA') } }] } as unknown as SellOutReport;
    const ws = await leer(await svc.buildXlsx(r, 'ambas', 'caja', { neto: true }));
    expect(ws.getCell(3, 6).value).toBe('MONTO NETO DE DESCUENTOS');
    expect(ws.getCell(4, 5).value).toBe(116);
    expect(ws.getCell(4, 6).value).toBe(99);
    const wp = await leer(await svc.buildPlazaXlsx({ ...r, layout: 'plaza' } as unknown as SellOutReport, 'ambas', 'caja', { neto: true }));
    expect(wp.getCell(3, 6).value).toBe('MONTO NETO DE DESCUENTOS');
  });

  it('monto neto con la medida en Cajas: no se agrega (un neto sin su monto al lado no se lee)', async () => {
    const ws = await leer(await svc.buildXlsx(reporte, 'cajas', 'caja', { neto: true }));
    expect(ws.getRow(3).values).not.toContain('MONTO NETO DE DESCUENTOS');
  });

  it('hojas extra: cada una en su pestaña, con su aviso en el título', async () => {
    const wb = await libro(await svc.buildPlazaXlsx({ ...reporte, layout: 'plaza' } as unknown as SellOutReport, 'cajas', 'caja', {
      hojas: [{ nombre: 'Vendedores', report: reporte }, { nombre: 'Promociones', report: reporte, aviso: 'aviso de promos' }],
    }));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Sell Out', 'Vendedores', 'Promociones']);
    expect(String(wb.getWorksheet('Promociones')?.getCell(1, 1).value)).toContain('aviso de promos');
    expect(wb.getWorksheet('Vendedores')?.getCell(4, 1).value).toBe('111');
  });

  it('hoja Clientes: distintos por canal, total que NO es la suma, y lo que no se contó arriba', async () => {
    const wb = await libro(await svc.buildXlsx(reporte, 'cajas', 'caja', { clientes }));
    const ws = wb.getWorksheet('Clientes');
    if (!ws) throw new Error('falta la hoja Clientes');
    expect(ws.getRow(3).values).toEqual([undefined, 'CÓDIGO', 'DESCRIPCIÓN', 'MOSTRADOR', 'MAYOREO', 'TOTAL (DISTINTOS)']);
    expect(ws.getRow(4).values).toEqual([undefined, '111', 'PALETA', 3, 2, 4]);
    expect(String(ws.getCell(2, 1).value)).toContain('50 tickets sin cliente identificado');
    expect(ws.getCell(6, 1).value).toBe('nota de clientes');
  });

  it('hoja Clientes sin empresa: va con el motivo, no vacía ni en cero', async () => {
    const wb = await libro(await svc.buildXlsx(reporte, 'cajas', 'caja', { clientes: 'elige una empresa' }));
    expect(wb.getWorksheet('Clientes')?.getCell(1, 1).value).toBe('elige una empresa');
  });
});

/** `[MKT.63]` Quién dejó de comprar: contra el periodo inmediato anterior del mismo largo (D3-a). */
describe('[MKT.63] periodoAnterior', () => {
  it('un mes de 30 días compara contra los 30 días previos', () => {
    expect(periodoAnterior('2026-11-01', '2026-11-30')).toEqual({ from: '2026-10-02', to: '2026-10-31' });
  });
  it('cruza el año y respeta un rango de un solo día', () => {
    expect(periodoAnterior('2026-01-01', '2026-01-07')).toEqual({ from: '2025-12-25', to: '2025-12-31' });
    expect(periodoAnterior('2026-03-01', '2026-03-01')).toEqual({ from: '2026-02-28', to: '2026-02-28' });
  });
});

describe('[MKT.63] hoja «Dejaron de comprar»', () => {
  const svc = new SellOutExportService();
  const base: SellOutPerdidosReport = {
    brand: { id: 'b', nombre: 'MARCA', code: 'M' },
    period: { from: '2026-11-01', to: '2026-11-30' },
    anterior: { from: '2026-10-02', to: '2026-10-31' },
    clientes_antes: 10, volvieron: 8, periodo_en_curso: false, nota: 'nota de perdidos',
    rows: [
      { cliente: 'C1', nombre: 'TIENDA UNO', sucursal: '01', canal: 'preventa', vendedor: 'V1', tickets_antes: 5, productos_antes: 3, ultima_compra: '2026-10-28' },
      { cliente: 'C2', nombre: null, sucursal: '07', canal: 'mayoreo', vendedor: null, tickets_antes: 1, productos_antes: 1, ultima_compra: '2026-10-03' },
    ],
  };
  const hoja = async (p: SellOutPerdidosReport | string) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await svc.buildXlsx(reporte, 'cajas', 'caja', { perdidos: p }));
    const ws = wb.getWorksheet('Dejaron de comprar');
    if (!ws) throw new Error('falta la hoja');
    return ws;
  };

  it('nombra la sucursal y el canal, y lo que no hay se dice en vez de quedar vacío', async () => {
    const ws = await hoja(base);
    expect(String(ws.getCell(2, 1).value)).toContain('2 de 10 clientes');
    expect(ws.getRow(4).values).toEqual([undefined, 'C1', 'TIENDA UNO', 'Padre Hidalgo', 'Vecinal', 'V1', 5, 3, '2026-10-28']);
    expect(ws.getCell(5, 2).value).toBe('(no está en la maestra de clientes)');
    expect(ws.getCell(5, 3).value).toBe('Morelia Madero');
    expect(ws.getCell(5, 5).value).toBe('(sin vendedor)');
  });

  it('periodo en curso: lo avisa arriba', async () => {
    const ws = await hoja({ ...base, periodo_en_curso: true });
    expect(String(ws.getCell(2, 1).value)).toContain('el periodo no ha terminado');
  });

  it('sin nadie perdido y sin venta anterior se distinguen', async () => {
    expect((await hoja({ ...base, rows: [] })).getCell(4, 1).value).toBe('Todos los clientes del periodo anterior volvieron a comprar.');
    expect(String((await hoja({ ...base, rows: [], clientes_antes: 0 })).getCell(4, 1).value)).toContain('no hay contra qué comparar');
  });

  it('sin empresa: la hoja va con el motivo', async () => {
    expect((await hoja('elige una empresa')).getCell(1, 1).value).toBe('elige una empresa');
  });
});

describe('[MKT.61] PDF (HTML) del sell-out', () => {
  const svc = new SellOutExportService();

  it('en cajas no aparece la unidad del ERP', () => {
    const html = svc.buildHtml(reporte, 'cajas');
    expect(html).not.toContain('Unidad ERP');
    expect(html).not.toContain(NOTA_UNIDAD_ERP);
    expect(html).toContain('<td colspan="3">TOTAL</td>');
  });

  it('en unidad del ERP: rótulo por celda en la fila mixta, total de fila en raya y nota', () => {
    const html = svc.buildHtml(reporte, 'ambas', 'base');
    expect(html).toContain('<th>Unidad ERP</th>');
    expect(html).toContain('8 <span class="u">PAQ</span>');
    expect(html).toContain('150 <span class="u">PZA</span>');
    expect(html).toContain('>—</td>');
    expect(html).toContain('TOTAL (en cajas)');
    expect(html).toContain('<span class="u">cjs</span>');
    expect(html).toContain(NOTA_UNIDAD_ERP.slice(0, 40));
  });
});
