import { readFileSync } from 'fs';
import { join } from 'path';
import { posicionAtras, posicionDe, tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { cambiaronLosEquipos, equiposDe, equiposParaGuardar, equiposVigentes, textoDeEquipos } from './equipos-por-pasillo';
import { destinoDelSelloRoto, textoDelSelloRoto } from './trece-panel.logic';

/**
 * `[ICR.PB.8]` Equipos por pasillo en «Quién cuenta». ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
describe('[ICR.PB.8] de personas a pasillos y de regreso', () => {
  const asignados = [
    { user_id: 'a', assignment_role: 'counter', assigned_aisles: ['TA', 'TB'] },
    { user_id: 'b', assignment_role: 'counter', assigned_aisles: ['TB'] },
    { user_id: 'c', assignment_role: 'counter', assigned_aisles: null },
    { user_id: 's', assignment_role: 'supervisor', assigned_aisles: ['TA'] },
  ];
  it('agrupa por pasillo, sólo contadores', () => {
    expect(equiposDe(asignados)).toEqual({ TA: ['a'], TB: ['a', 'b'] });
  });
  it('lo que se lee es lo que se guarda', () => {
    expect(equiposParaGuardar(equiposDe(asignados), ['a', 'b', 'c'])).toEqual([
      { user_id: 'a', aisles: ['TA', 'TB'] },
      { user_id: 'b', aisles: ['TB'] },
    ]);
  });
  it('⛔ quien sale de «Contadores» sale de su pasillo', () => {
    expect(equiposVigentes({ TA: ['a'], TB: ['a', 'b'] }, ['b'])).toEqual({ TB: ['b'] });
    expect(equiposParaGuardar({ TA: ['a'] }, ['b'])).toEqual([]);
  });
  it('hay cambio sólo si cambia lo que se guardaría', () => {
    const base = { TA: ['a', 'b'] };
    expect(cambiaronLosEquipos(base, { TA: ['b', 'a'], TB: [] }, ['a', 'b'])).toBe(false);
    expect(cambiaronLosEquipos(base, { TA: ['a'] }, ['a', 'b'])).toBe(true);
    expect(cambiaronLosEquipos(base, {}, ['a', 'b'])).toBe(true);
  });
  it('el aviso dice qué pasa sin equipos, con todos y con alguien sin pasillo', () => {
    expect(textoDeEquipos({}, ['a'])).toBe('Sin equipos: la app reparte a la gente entre los pasillos.');
    expect(textoDeEquipos({ TA: ['a'] }, ['a'])).toBe('Cada quien recibe primero su pasillo; al acabarlo, ayuda en los demás.');
    expect(textoDeEquipos({ TA: ['a'] }, ['a', 'b'])).toContain('Queda 1 contador sin pasillo: empieza por los que no tienen equipo.');
    expect(textoDeEquipos({ TA: ['a'] }, ['a', 'b', 'c'])).toContain('Quedan 2 contadores sin pasillo: empiezan por');
  });
});

describe('[ICR.PB.8] el cableado en «Quién cuenta»', () => {
  const fuente = readFileSync(join(__dirname, 'comercial-inventory-sessions.component.ts'), 'utf8');
  const ini = fuente.indexOf('Quién cuenta ·');
  const dialogo = fuente.slice(posicionAtras(fuente, '<p-dialog', ini), posicionDe(fuente, '</p-dialog>', ini));

  it('vive en el diálogo, plegado, con cada pasillo rotulado', () => {
    expect(dialogo).toContain("@if (asignarFolio()?.type === 'full' && pasillos().length > 1)");
    expect(dialogo).toContain("[for]=\"'in-pas-' + p.key\"");
    expect(dialogo).toContain("[inputId]=\"'in-pas-' + p.key\"");
  });
  it('⛔ se manda DESPUÉS de contadores y reservas, y sólo si cambió', () => {
    expect(tramoDe(fuente, '  guardarAsignacion() {')).toMatch(/this\.cambioDeEquipos\(\)\s*\? concat\(conReservas, this\.svc\.inventorySetCounterAisles\(/);
  });
  it('⛔ si los pasillos no se leyeron, no se tocan los equipos que había', () => {
    expect(fuente).toMatch(/inventoryAisles\(c\.id\)\.pipe\(catchError\(\(\) => of\(null\)\)\)/);
    expect(fuente).toMatch(/cambioDeEquipos\(\): boolean \{\s*return this\.pasillos\(\)\.length > 0 && /);
  });
  it('cambiar sólo los equipos pregunta antes de descartar, y descartar los regresa', () => {
    expect(tramoDe(fuente, '  pedirCerrarAsignar(): void', '  descartarAsignar(): void')).toContain('this.cambioDeEquipos()');
    expect(tramoDe(fuente, '  descartarAsignar(): void', '  guardarAsignacion() {')).toContain('this.selEquipos.set(this.equiposBase)');
  });
});

describe('[ICR.PB.7] un sello roto cuando quien hizo la bodega sigue contando', () => {
  const cont = [{ user_id: 'a', termino: null }, { user_id: 'b', termino: null }];
  it('⛔ con un solo reservado en el recuento de diferencias, nadie más lo puede contar, y se dice', () => {
    expect(destinoDelSelloRoto(['a'], cont, true)).toBe('solo_quien_la_conto');
    expect(textoDelSelloRoto('solo_quien_la_conto', 'BD02')).toBe('Se borra lo contado en BD02, y nadie lo puede contar: la bodega sólo la tiene quien ya la contó. Quita la reserva.');
  });
  it('con dos reservados lo recuenta el otro; en el 13+13 anterior no cambia', () => {
    expect(destinoDelSelloRoto(['a', 'b'], cont, true)).toBe('reserva');
    expect(destinoDelSelloRoto(['a'], cont)).toBe('reserva');
  });
});
