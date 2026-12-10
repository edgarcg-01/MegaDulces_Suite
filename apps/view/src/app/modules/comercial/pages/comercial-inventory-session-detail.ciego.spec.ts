import { readFileSync } from 'fs';
import { join } from 'path';
import { esCiego } from './comercial-inventory-session-detail.component';

/**
 * `[ICR.Z1.6]` (integración, auditoría de diseño del 2-dic) — **El detalle del folio va CIEGO mientras
 * se cuenta**: ni el teórico, ni las vueltas, ni la diferencia, ni discrepancias, ni valor en riesgo,
 * ni la cantidad del feed «En vivo» — tampoco para el capitán. Y **una sola cobertura** por página
 * (la de ubicaciones del panel), sin `?? 0`, y sin botones verdes rellenos (blanco sobre verde 2.28:1).
 * Más el ajuste a Kepler: neto sin tono rojo y un solo botón principal.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const leer = (rel: string): string => readFileSync(join(__dirname, rel), 'utf8').split(String.fromCharCode(13)).join('');
const DET = leer('comercial-inventory-session-detail.component.ts');
const AJ = leer('comercial-inventory-ajuste-kepler.component.ts');
/** El tramo de la plantilla entre dos anclas. */
const tramo = (src: string, desde: string, hasta: string): string => {
  const i = src.indexOf(desde);
  const j = src.indexOf(hasta, i + 1);
  return i < 0 || j < 0 ? '' : src.slice(i, j);
};

describe('ICR.Z1.6 · cuándo va ciega la pantalla', () => {
  it('⛔ mientras se cuenta (y abierto, y sin saber el estado) → ciega', () => {
    expect(esCiego('counting')).toBe(true);
    expect(esCiego('open')).toBe(true);
    expect(esCiego(null)).toBe(true);
    expect(esCiego(undefined)).toBe(true);
  });
  it('CONTROL: en revisión y después, las cantidades se ven', () => {
    for (const s of ['review', 'ready_to_reconcile', 'reconciled', 'cancelled']) expect(esCiego(s)).toBe(false);
  });
});

describe('ICR.Z1.6 · la plantilla respeta la ceguera (candado sobre la fuente)', () => {
  it('las columnas de cantidad (encabezado y celdas) sólo existen fuera del conteo', () => {
    const head = tramo(DET, '<!-- Tabla de items -->', '</ng-template>');
    expect(head).toContain('@if (!ciego())');
    expect(head.indexOf('@if (!ciego())')).toBeLessThan(head.indexOf('Teórico'));
    const body = tramo(DET, '<ng-template #body let-it>', '</ng-template>');
    expect(body.indexOf('@if (!ciego())')).toBeGreaterThan(-1);
    expect(body.indexOf('@if (!ciego())')).toBeLessThan(body.indexOf('it.expected_qty'));
  });
  it('el feed «En vivo» no dice cuánto mientras se cuenta', () => {
    expect(DET).toContain(`@if (!ciego()) { <span class="in-live-qty">`);
  });
  it('resolver y el rastro (revelan el teórico) no se ofrecen mientras se cuenta', () => {
    expect(DET).toContain(`@if (!ciego() && !isTerminal() && (it.status === 'discrepancy'`);
    expect(DET).toContain(`@if (!ciego() && (it.status === 'discrepancy' || it.status === 'resolved')) {`);
  });
  it('los KPIs: discrepancias y valor sólo fuera del conteo; sin «Cobertura» ni «?? 0»', () => {
    const kpi = tramo(DET, 'readonly kpiItems = computed', 'readonly ciego = computed');
    expect(kpi).toContain('if (this.ciego()) return items;');
    expect(kpi.indexOf('if (this.ciego()) return items;')).toBeLessThan(kpi.indexOf("sinDato('Discrepancias')"));
    expect(kpi).not.toMatch(/label: 'Cobertura'/);
    expect(kpi).not.toMatch(/\?\? 0/);
    expect(kpi).toContain('Valor en riesgo a costo sin IVA');
  });
  it('una sola cobertura: el «% cubierto» de la fase ya no existe', () => {
    expect(DET).not.toContain('% cubierto</span>');
    expect(DET).not.toContain('pass_coverage_pct ?? 0');
  });
  it('avanzar y reconciliar: botón principal normal, no verde relleno', () => {
    expect(DET).not.toMatch(/advanceLabel\(\)" icon="pi pi-arrow-right" severity="success"/);
    expect(tramo(DET, '@if (canReconcile())', 'Reconciliar</span>')).not.toContain('severity="success"');
  });
  it('⛔ NEGATIVA del instrumento: si la columna Teórico saliera del @if, el candado lo ve', () => {
    const head = tramo(DET, '<!-- Tabla de items -->', '</ng-template>');
    const mutante = head.replace('@if (!ciego()) {', '');
    expect(mutante).not.toBe(head);
    expect(mutante).not.toContain('@if (!ciego())');
  });
});

describe('ICR.Z1.6 · mientras se cuenta, el panel del supervisor va PRIMERO (auditoría visual de Edgar)', () => {
  const main = tramo(DET, '<div class="in-main">', '<app-inventory-supervisor-panel');
  it('nada de «En vivo», «Contados», «Sin contar» ni la franja de fase arriba del panel', () => {
    expect(DET).toContain('@if (!isTerminal() && !ciego()) {\n        <aside class="in-live-rail">');
    expect(main).toContain('@if (!ciego()) {\n        <app-metric-strip');
    expect(main).not.toContain('in-phase-badge');
    expect(DET).not.toContain('Completa el 100% de la pasada');
  });
  it('el siguiente paso (acta o avanzar) va DESPUÉS del panel', () => {
    const panel = DET.indexOf('<app-inventory-supervisor-panel');
    expect(DET.indexOf('@if (actaPendiente())')).toBeGreaterThan(panel);
    expect(DET.indexOf('@else if (canAdvance())')).toBeGreaterThan(panel);
  });
  it('⛔ NEGATIVA del instrumento: si la tira de KPIs volviera sin condición arriba del panel, se ve', () => {
    const mutante = main.replace('@if (!ciego()) {\n        <app-metric-strip', '<app-metric-strip');
    expect(mutante).not.toContain('@if (!ciego()) {\n        <app-metric-strip');
  });
});

describe('ICR.Z1.1 · un folio TOTAL no dice «lo no contado no se toma como cero» (auditoría visual, ronda 3)', () => {
  // `[ICR.13+13.O5]` La rama del folio total va ahora DESPUÉS de la del 13+13 (que no pinta esta frase): es un «si no».
  const bloque = tramo(DET, '} @else if (esTotal() && progress()?.status === \'counting\')', '<!-- [ICR.Z1.10]');
  it('en un total contando: una sola línea, la verdadera; la lista vieja va en la rama «si no»', () => {
    expect(bloque).toContain('Para cerrar: firma el acta de cada conteo; lo que nadie encontró pasa a cero después del recuento.');
    expect(bloque.indexOf('} @else if (!isTerminal() && progress(); as pr)')).toBeGreaterThan(-1);
  });
  it('⛔ el «Van X de Y contados… no se toma como cero» nunca sale en un total (sí en un cíclico)', () => {
    expect(DET).toContain('@if (pr.total && !esTotal()) {');
  });
  it("la tabla habla como el vocabulario firmado (SKU, ICR.UI.17): «SKU», «Ubicación», «productos tienen ubicación»", () => {
    expect(DET).toContain('<th scope="col">SKU</th><th scope="col">Producto</th><th scope="col">Ubicación</th>');
    expect(DET).not.toContain('<th scope="col">Ubic.</th>');
    expect(DET).toContain('productos tienen ubicación.');
    expect(DET).not.toContain('articulos tienen ubicacion');
  });
  it('el buscador habla como el piso: con acentos y sin «SKU»', () => {
    expect(DET).toContain('placeholder="Busca por nombre, código de barras o ubicación"');
    expect(DET).not.toMatch(/placeholder="[^"]*SKU/);
  });
  it('⛔ NEGATIVA del instrumento: sin el freno del total, el candado se ve', () => {
    const mutante = DET.replace('@if (pr.total && !esTotal()) {', '@if (pr.total) {');
    expect(mutante).not.toContain('@if (pr.total && !esTotal()) {');
  });
});

describe('ICR.Z7 · el ajuste a Kepler (auditoría de diseño)', () => {
  it('el neto no se pinta en rojo: una merma no es un error', () => {
    expect(AJ).not.toMatch(/neto_sin_iva < 0 \? 'bad'/);
    expect(AJ).toContain("label: 'Neto a costo sin IVA', value: r.neto_sin_iva, format: 'currency2', tone: 'default'");
  });
  it('un solo principal: los pasos de cada lote son secundarios salvo el del lote más atrasado', () => {
    const conPrimario = AJ.split(`[severity]="esPrimario(l) ? 'primary' : 'secondary'"`).length - 1;
    expect(conPrimario).toBe(2); // Descargar y Capturar acuse
    expect(AJ).toContain("ls.find((l) => l.estado === 'generado') ?? ls.find((l) => l.estado === 'exportado')");
  });
  it('⛔ la plantilla no lleva acentos graves en comentarios (cierran el template literal)', () => {
    const plantilla = tramo(AJ, 'template: `', '`,\n  styles');
    expect(plantilla.length).toBeGreaterThan(1000);
    expect(plantilla.slice('template: `'.length)).not.toContain('`');
  });
});
