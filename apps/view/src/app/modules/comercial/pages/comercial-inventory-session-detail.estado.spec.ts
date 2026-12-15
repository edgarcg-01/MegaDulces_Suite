import { readFileSync } from 'fs';
import { posicionDe, tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';
import {
  cancelacionDelFolio,
  discrepanciasCalculadas,
  estadoDeJornada,
} from './comercial-inventory-session-detail.component';

/**
 * `[ICR.UI.17]` El detalle del folio dice la verdad sobre SU estado (Edgar, 2026-12-08: «re-constrúyela»).
 *
 * Visto en prod sobre INV-2026-00024 (cancelado, de prueba): la tira publicaba «Discrepancias 0 · $0»
 * con teórico 742 contra 6 contados, el encabezado decía EN VIVO, las dos jornadas seguían «Contando»
 * y el acta ofrecía imprimirse para firma. Ninguna de esas cuatro cosas era cierta.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const DET = readFileSync(join(__dirname, 'comercial-inventory-session-detail.component.ts'), 'utf8')
  .split(String.fromCharCode(13)).join('');

describe('ICR.UI.17 · quién canceló, cuándo y por qué, de la nota del servidor', () => {
  it('desarma la línea que escribe cancelCount', () => {
    const notas = 'Inventario de prueba\n[Cancelado] superroot · 2026-12-07 23:30 · Motivo: era un ensayo de la tienda';
    expect(cancelacionDelFolio(notas)).toEqual({ quien: 'superroot', cuando: '07/12 23:30', motivo: 'era un ensayo de la tienda' });
  });
  it('manda la ÚLTIMA cancelación, y un motivo con « · » adentro no se parte', () => {
    const notas = '[Cancelado] ana · 2026-12-01 10:00 · Motivo: primero\n[Cancelado] luis · 2026-12-02 11:15 · Motivo: uno · dos';
    expect(cancelacionDelFolio(notas)).toEqual({ quien: 'luis', cuando: '02/12 11:15', motivo: 'uno · dos' });
  });
  it('CONTROL: una nota vieja (sin el formato) o sin notas → null: no se inventa quién', () => {
    expect(cancelacionDelFolio('Cancelado por falta de gente')).toBeNull();
    expect(cancelacionDelFolio(null)).toBeNull();
    expect(cancelacionDelFolio('[Avance forzado] ana · 2026-12-01 10:00 · Motivo: x')).toBeNull();
  });
});

describe('ICR.UI.17 · las discrepancias sólo existen cuando se calcularon', () => {
  it('revisión, por reconciliar y reconciliado: sí', () => {
    for (const s of ['review', 'ready_to_reconcile', 'reconciled']) expect(discrepanciasCalculadas(s)).toBe(true);
  });
  it('⛔ abierto, contando, cancelado o sin estado: no (el servidor manda 0 porque nadie calculó)', () => {
    for (const s of ['open', 'counting', 'cancelled', null, undefined]) expect(discrepanciasCalculadas(s)).toBe(false);
  });
});

describe('ICR.UI.17 · la jornada de un folio cerrado no sigue «Contando»', () => {
  it('terminada dice Terminó; abierta en folio vivo, Contando; abierta en folio cerrado, Sin cerrar', () => {
    expect(estadoDeJornada('finished', true)).toBe('Terminó');
    expect(estadoDeJornada('active', false)).toBe('Contando');
    expect(estadoDeJornada('active', true)).toBe('Sin cerrar');
  });
});

describe('ICR.UI.17 · candados sobre la plantilla (con su mutante)', () => {
  const kpi = tramoDe(DET, 'readonly kpiItems', 'readonly ciego');

  it('la tira pregunta si se calcularon ANTES de publicar discrepancias y valor', () => {
    const guardia = kpi.indexOf('if (!discrepanciasCalculadas(p.status)) {');
    expect(guardia).toBeGreaterThan(-1);
    expect(guardia).toBeLessThan(kpi.indexOf("label: 'Discrepancias', value: p.discrepancies"));
    const mutante = kpi.replace('if (!discrepanciasCalculadas(p.status)) {', 'if (false) {');
    expect(mutante.indexOf('if (!discrepanciasCalculadas(p.status)) {')).toBe(-1);
  });

  it('«En vivo» no sale en un folio cerrado, y ya no va en mayúsculas', () => {
    expect(DET).toContain("@if (live() && !isTerminal() && progress()?.status !== 'counting') {");
    expect(DET).not.toContain('EN VIVO</span>');
  });

  it('el acta de corte no se pinta en un folio cancelado', () => {
    const i = DET.indexOf("@if (progress()?.status !== 'cancelled') {");
    expect(i).toBeGreaterThan(-1);
    expect(DET.slice(i, i + 120)).toContain('<app-inventory-cut-act');
    expect(DET.split('<app-inventory-cut-act').length - 1).toBe(1);
  });

  it('el encabezado dice la sucursal y quién canceló; el recargar tiene nombre', () => {
    const head = tramoDe(DET, '<header class="surf-page-head"', '</header>');
    expect(head).toContain('@if (sucursal(); as suc)');
    expect(head).toContain('@if (cancelacion(); as c)');
    expect(head).toContain('aria-label="Recargar el folio"');
  });

  it('las jornadas: con nombre, estado en palabras y sin sumar unidades distintas', () => {
    const j = tramoDe(DET, 'Jornadas de conteo</h2>', '<!-- Filtro -->');
    expect(j).toContain("{{ s.nombre || s.username || '—' }}");
    expect(j).toContain('estadoDeJornada(s.status, isTerminal())');
    expect(j).not.toContain('s.units_counted');
  });

  it('plegado SÓLO mientras se cuenta, y el cuerpo vive una vez', () => {
    expect(DET).toContain("@if (progress()?.status === 'counting') {\n        <details class=\"in-mas-del-folio\"");
    expect(DET.split('*ngTemplateOutlet="cuerpoDelFolio"').length - 1).toBe(2);
    expect(DET).not.toContain('Más del folio: acta de corte, personal, productos y acciones');
  });

  it('ningún error del servidor se pinta crudo en un aviso (regla 20)', () => {
    expect(DET).not.toMatch(/detail: e\?\.error\?\.message \}/);
    expect(DET).not.toContain("summary: 'Error'");
  });
});

describe('ICR.UI.17 · lo que encontró la revisión con ojos nuevos (verificado contra el servidor)', () => {
  it('⛔ «Avanzar igual» ya no promete resolver uno por uno lo no contado (resolveItem lo rechaza)', () => {
    expect(DET).not.toContain('habrá que resolverlos uno por uno');
    expect(DET).toContain('No se toman como cero: hay que contarlos antes de reconciliar.');
  });
  it('⛔ en un folio total lo que falta son anaqueles, no productos', () => {
    expect(DET).toContain("esTotal() ? 'anaqueles por cerrar' : 'productos por contar'");
    expect(DET).toContain('anaqueles sin cerrar. Lo que nadie encontró pasa a cero después del recuento.');
    expect(DET).not.toContain('track f.sku');
  });
  it('⛔ el valor en riesgo dice que sólo cubre lo resuelto cuando hay discrepancias abiertas', () => {
    expect(DET).toContain("abiertas > 0 ? `sólo lo resuelto; faltan ${abiertas}` : ''");
  });
  it('«Calcular discrepancias» sólo en revisión (en «abierto» el servidor contesta 409)', () => {
    expect(DET).toContain("@if (progress()?.status === 'review' && !esTrece()) {");
  });
});

describe('ICR.UI.17 · tiempos de carga: lo que sólo sirve con el folio abierto no se pide cerrado', () => {
  const metodo = (nombre: string) => {
    const i = DET.indexOf(`  private ${nombre}(`);
    return DET.slice(i, posicionDe(DET, '\n  }\n', i));
  };
  it('el tablero de anaqueles sólo se pide dentro de la decisión por estado (en cancelado daba 409)', () => {
    expect(DET.split('this.svc.rackBoard(').length - 1).toBe(1);
    expect(metodo('cargarLoQueDependeDelEstado')).toContain('if (abierto) {');
    expect(metodo('cargarLoQueDependeDelEstado')).toContain('this.svc.rackBoard(');
  });
  it('el personal para asignar se pide una vez y con la misma condición que pinta su bloque', () => {
    expect(DET.split('this.loadAssignments()').length - 1).toBe(1);
    expect(metodo('cargarLoQueDependeDelEstado')).toContain(
      "abierto && status !== 'counting' && this.canAssign() && !this.asignacionesPedidas",
    );
    expect(DET).toContain("@if (canAssign() && !isTerminal() && progress()?.status !== 'counting') {");
  });
  it('la decisión corre al llegar el estado del folio', () => {
    expect(DET).toContain('this.progress.set(p);\n          this.cargarLoQueDependeDelEstado(p?.status);');
  });
});
