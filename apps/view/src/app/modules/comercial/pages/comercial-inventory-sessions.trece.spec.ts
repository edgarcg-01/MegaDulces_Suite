import { readFileSync } from 'fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';
import {
  LINEA_DEL_13_13, LINEA_DEL_TOTAL, METODOS_DEL_TOTAL, lineaDelFolio, contadoresQueRecuentan, cuerpoDelTotal, hayCambiosAlAsignar, rutaDelFolio, rutaDeLaFirma, enPreconteoDeBodega,
} from './comercial-inventory-sessions.component';

/**
 * `[ICR.13+13.O6.C3]` (C3-1, C3-2) La lista de folios abre un 13+13, arma su equipo con recontadores de fuera, y lleva
 * cada 13+13 en curso a su panel.
 *
 * ⛔ Regla 13: el cuerpo de «Abrir folio» se fija aquí con un literal, y ese MISMO literal se ejerce contra una base
 * real en `libs/commercial/.../trece-mas-trece/recuento13.it.spec.ts` («C3-2»). Si cambia uno, cambia el otro.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const fuente = readFileSync(join(__dirname, 'comercial-inventory-sessions.component.ts'), 'utf8').split(String.fromCharCode(13)).join('');

describe('[ICR.13+13.O6.C3] «Abrir folio»: el cuerpo que se manda', () => {
  it('⭐ un 13+13: una sola vuelta y el método; ⛔ sin firmante inventado (lo firma Edgar, D-F13) — el literal que prueba la base', () => {
    expect(cuerpoDelTotal({ warehouse_id: 'W', metodo: 'trece_mas_trece', capitan: 'U', prueba: false, anaqueles: [] })).toEqual({
      warehouse_id: 'W',
      type: 'full',
      freeze_movements: true,
      blind_double_count: false,
      recount_threshold_pct: 5,
      captain_user_id: 'U',
      method: 'trece_mas_trece',
    });
  });

  it('CONTROL: el total de siempre no cambia (doble vuelta a ciegas, sin método)', () => {
    expect(cuerpoDelTotal({ warehouse_id: 'W', metodo: 'dos_vueltas', capitan: 'U', prueba: true, anaqueles: ['a1'] })).toEqual({
      warehouse_id: 'W',
      type: 'full',
      freeze_movements: true,
      blind_double_count: true,
      recount_threshold_pct: 5,
      captain_user_id: 'U',
      aisle_ids: ['a1'],
    });
  });

  it('[EA-C1] el método se elige: no viene ninguno marcado, ni al abrir el diálogo ni al volver a abrirlo; el 13+13 dice que es de una vuelta', () => {
    expect(METODOS_DEL_TOTAL.map((m) => m.value)).toEqual(['dos_vueltas', 'trece_mas_trece']);
    expect(fuente).toContain("formMetodo = signal<'dos_vueltas' | 'trece_mas_trece' | null>(null);");
    expect(fuente).toContain('this.formMetodo.set(null);');
    expect(fuente).not.toContain("formMetodo.set('dos_vueltas')");
    expect(fuente).not.toContain("formMetodo.set('trece_mas_trece')");
    expect(fuente).toContain('placeholder="Elige el método"');
    expect(LINEA_DEL_13_13).toMatch(/una sola vez/);
    expect(LINEA_DEL_13_13).not.toMatch(/dos veces/);
  });

  it('⛔ «Abrir» de un total manda cuerpoDelTotal, no un cuerpo armado a mano al lado', () => {
    expect(fuente).toContain('this.svc.openInventoryCount(cuerpoDelTotal({');
    expect(fuente.split('this.svc.openInventoryCount(').length - 1).toBe(1);
  });
});

describe('[ICR.13+13.O6.C3] «Asignar quién cuenta» en un 13+13', () => {
  it('quien está a la vez en Contadores y en Recontadores se detecta antes de guardar', () => {
    expect(contadoresQueRecuentan(['a', 'b'], ['b', 'c'])).toEqual(['b']);
    expect(contadoresQueRecuentan(['a'], ['c'])).toEqual([]);
  });

  it('un cambio sólo en recontadores es un cambio (pide confirmar al descartar); sin recontadores, igual que antes', () => {
    const base = { contadores: ['a'], supervisores: ['s'], recontadores: ['r1'] };
    expect(hayCambiosAlAsignar(base, { ...base, recontadores: ['r1', 'r2'] })).toBe(true);
    expect(hayCambiosAlAsignar(base, { ...base, recontadores: ['r1'] })).toBe(false);
    expect(hayCambiosAlAsignar({ contadores: ['a'], supervisores: [] }, { contadores: ['a'], supervisores: [] })).toBe(false);
  });

  it('la tercera lista sólo sale en un 13+13, y el guardado de un 13+13 va en el orden que el servidor acepta', () => {
    expect(fuente).toContain('@if (asignarFolio()?.method === metodo13) {');
    expect(fuente).toContain('Recontadores de fuera');
    const guardar = tramoDe(fuente, '  guardarAsignacion() {', '  load() {');
    // Primero las salidas de recontadores, luego contadores y supervisores, y al final los recontadores completos.
    const iSalen = guardar.indexOf("this.svc.inventorySetAssignments(c.id, 'recounter', quedan)");
    const iEquipo = guardar.indexOf('          equipo,');
    const iEntran = guardar.indexOf("this.svc.inventorySetAssignments(c.id, 'recounter', this.selRecounters())");
    expect(iSalen).toBeGreaterThan(-1);
    expect(iEquipo).toBeGreaterThan(iSalen);
    expect(iEntran).toBeGreaterThan(iEquipo);
    expect(guardar).toContain('concat(');
  });
});

describe('[ICR.13+13.O6.C3] cada 13+13 en curso se abre en su panel', () => {
  it('en conteo o revisión, al panel; cerrado, cancelado o de dos vueltas, al detalle de siempre', () => {
    expect(rutaDelFolio({ id: 'f', status: 'counting', method: 'trece_mas_trece' })).toEqual(['/almacen/inventory/sessions', 'f', 'trece']);
    expect(rutaDelFolio({ id: 'f', status: 'review', method: 'trece_mas_trece' })).toEqual(['/almacen/inventory/sessions', 'f', 'trece']);
    expect(rutaDelFolio({ id: 'f', status: 'cancelled', method: 'trece_mas_trece' })).toEqual(['/almacen/inventory/sessions', 'f']);
    expect(rutaDelFolio({ id: 'f', status: 'counting', method: 'dos_vueltas' })).toEqual(['/almacen/inventory/sessions', 'f']);
    expect(rutaDelFolio({ id: 'f', status: 'counting' })).toEqual(['/almacen/inventory/sessions', 'f']);
    // [ICR.13+13.F] Con el acta firmada, el panel dice quién y cuándo; un total por reconciliar sigue en su detalle.
    expect(rutaDelFolio({ id: 'f', status: 'ready_to_reconcile', method: 'trece_mas_trece' })).toEqual(['/almacen/inventory/sessions', 'f', 'trece']);
    expect(rutaDelFolio({ id: 'f', status: 'ready_to_reconcile', method: 'dos_vueltas' })).toEqual(['/almacen/inventory/sessions', 'f']);
  });

  it('⛔ la fila, su folio, su botón «Abrir» y el teclado van al MISMO lugar', () => {
    // [ICR.13+13.F] Los cuatro salen de UN solo lugar, enlaceDe(c): quien supervisa va a rutaDelFolio; quien sólo firma, a rutaDeLaFirma.
    expect(fuente.split('multitarea.enlaceDetalle(enlaceDe(c)!)').length - 1).toBe(1);
    expect(fuente.split('@if (enlaceDe(c); as ruta)').length - 1).toBe(2);
    expect(fuente.split('multitarea.enlaceDetalle(ruta)').length - 1).toBe(2);
    expect(fuente).toContain('const ruta = this.enlaceDe(c);');
    expect(fuente).toContain('if (this.puedeSupervisar()) return rutaDelFolio(c);');
    expect(fuente).not.toContain('multitarea.enlaceDetalle(rutaDelFolio(c))');
    expect(fuente).not.toContain("multitarea.enlaceDetalle(['/almacen/inventory/sessions', c.id])");
  });
});

describe('[ICR.13+13.SIM] el folio de prueba no dice que congela la tienda (simulacro del 7-dic)', () => {
  it('con «prueba», ninguna línea dice «congela» ni pide la tienda cerrada; sin ella, las de siempre', () => {
    for (const m of ['trece_mas_trece', 'dos_vueltas']) {
      expect(lineaDelFolio(m, true), m).toMatch(/no congela la tienda/);
      expect(lineaDelFolio(m, true), m).not.toMatch(/congela los movimientos/);
    }
    expect(lineaDelFolio('trece_mas_trece', false)).toBe(LINEA_DEL_13_13);
    expect(lineaDelFolio('dos_vueltas', false)).toBe(LINEA_DEL_TOTAL);
    expect(fuente).toContain('{{ lineaDelFolio(formMetodo(), formPrueba()) }}');
    // El aviso de la hora de corte tiene su rama de prueba, ANTES de la que pide la tienda cerrada.
    expect(fuente.indexOf('} @else if (formPrueba()) {')).toBeGreaterThan(-1);
    expect(fuente.indexOf('} @else if (formPrueba()) {')).toBeLessThan(fuente.indexOf('Ábrelo <b>con la tienda cerrada</b>'));
  });
  it('el supervisor del folio hace el tercer conteo; el capitán firma el acta (D-FIRMA)', () => {
    expect(LINEA_DEL_13_13).toContain('el tercer conteo lo hace el supervisor del folio');
    expect(fuente).not.toContain('la firma Dirección');
  });
});

describe('[ICR.13+13.F] quien sólo firma el acta (Dirección) llega al panel del 13+13 y a nada más', () => {
  it('un 13+13 que se cuenta o ya se firmó lleva al panel; el preconteo, otro método o un cancelado, a ningún lado', () => {
    for (const status of ['counting', 'review', 'ready_to_reconcile'])
      expect(rutaDeLaFirma({ id: 'f', status, method: 'trece_mas_trece' }), status).toEqual(['/almacen/inventory/sessions', 'f', 'trece']);
    expect(rutaDeLaFirma({ id: 'f', status: 'open', method: 'trece_mas_trece' })).toBeNull();
    expect(rutaDeLaFirma({ id: 'f', status: 'cancelled', method: 'trece_mas_trece' })).toBeNull();
    expect(rutaDeLaFirma({ id: 'f', status: 'counting', method: 'dos_vueltas' })).toBeNull();
    expect(rutaDeLaFirma({ id: 'f', status: 'counting' })).toBeNull();
  });
  it('sin enlace y sin ASIGNAR, la fila no abre el diálogo de asignar (le contestaría 403)', () => {
    expect(fuente).toContain('(click)="enlaceDe(c) || !canAssign() ? null : abrirAsignar(c)"');
    expect(fuente).toContain('else if (this.canAssign()) this.abrirAsignar(c);');
  });
});

describe('[ICR.PB.4] abrir el 13+13 en preconteo de bodega', () => {
  const base = { warehouse_id: 'W', capitan: 'U', anaqueles: [] as string[] };
  it('con la casilla, el 13+13 manda precount: true; sin ella, el cuerpo de siempre (sin la llave)', () => {
    expect(cuerpoDelTotal({ ...base, metodo: 'trece_mas_trece', prueba: false, preconteo: true })).toMatchObject({ method: 'trece_mas_trece', precount: true });
    expect(cuerpoDelTotal({ ...base, metodo: 'trece_mas_trece', prueba: false, preconteo: false })).not.toHaveProperty('precount');
    expect(cuerpoDelTotal({ ...base, metodo: 'trece_mas_trece', prueba: false })).not.toHaveProperty('precount');
  });
  it('⛔ ni con dos vueltas ni con un folio de prueba (el servidor lo niega)', () => {
    expect(cuerpoDelTotal({ ...base, metodo: 'dos_vueltas', prueba: false, preconteo: true })).not.toHaveProperty('precount');
    expect(cuerpoDelTotal({ ...base, metodo: 'trece_mas_trece', prueba: true, anaqueles: ['a1'], preconteo: true })).not.toHaveProperty('precount');
  });
  it('el folio en preconteo se lleva desde su panel (ahí se corta), y la lista lo rotula «Preconteo»', () => {
    expect(rutaDelFolio({ id: 'f', status: 'open', method: 'trece_mas_trece' })).toEqual(['/almacen/inventory/sessions', 'f', 'trece']);
    expect(fuente).toContain("open: 'Preconteo'");
    expect(fuente).toContain('preconteo: this.conPreconteo()');
  });
});

describe('[ICR.PB.4] (segunda auditoría) la lista no inventa el avance de un preconteo', () => {
  const RETORNO = String.fromCharCode(13);
  const fuente = readFileSync(join(__dirname, 'comercial-inventory-sessions.component.ts'), 'utf8').split(RETORNO).join('');
  it('rojo 3: un 13+13 abierto es preconteo; su avance se dice en el panel, no con sus renglones', () => {
    expect(enPreconteoDeBodega({ status: 'open', method: 'trece_mas_trece' })).toBe(true);
    // CONTROLES: cortado, o de dos vueltas abierto, siguen con la barra de siempre.
    expect(enPreconteoDeBodega({ status: 'counting', method: 'trece_mas_trece' })).toBe(false);
    expect(enPreconteoDeBodega({ status: 'open', method: 'dos_vueltas' })).toBe(false);
    expect(enPreconteoDeBodega({ status: 'open', method: null })).toBe(false);
    // Y la plantilla lo pregunta ANTES que «Sin productos al abrir» (si no, el primer @if gana y miente).
    const celda = tramoDe(fuente, 'data-label="Avance"');
    const i = celda.indexOf('@if (enPreconteoDeBodega(c)) {');
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(celda.indexOf('Sin productos al abrir'));
    expect(fuente).toContain('Preconteo de bodega: su avance está en el panel');
  });
  it('el interruptor no se contradice: el 13+13 congela desde el corte, el preconteo no congela, y «sellado» se dice', () => {
    expect(LINEA_DEL_13_13).toContain('desde el corte');
    expect(fuente).toContain('la tienda sigue vendiendo hasta el corte');
    expect(fuente).toContain('queda sellado: hasta el corte no se le mete ni se le saca nada');
    expect(fuente).not.toContain('Desde que se sella');
  });
  it('regla 20: el error al abrir el folio pasa por motivoHttp', () => {
    expect(fuente).toContain("detail: motivoHttp(e, 'abrir el folio')");
    expect(fuente).not.toContain("summary: 'No se abrió', detail: e?.error?.message || 'Error'");
  });
});
