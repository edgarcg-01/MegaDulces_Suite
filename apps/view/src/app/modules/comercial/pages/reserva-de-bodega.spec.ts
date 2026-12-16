import { readFileSync } from 'fs';
import { posicionAtras, posicionDe, tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';
import { cambiosDeReserva, quitarLaBodega, reservadosDeBodega, reservaVigente, reservasPorPersona, textoDeReserva } from './reserva-de-bodega';

/**
 * `[ICR.PB.2]` La bodega reservada, del lado de la pantalla «Quién cuenta».
 * Anexo: `FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md` §3b, pieza A.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const asignados = [
  { user_id: 'a', assignment_role: 'counter', reserved_classes: ['bodega'] },
  { user_id: 'b', assignment_role: 'counter', reserved_classes: ['anden', 'bodega'] },
  { user_id: 'c', assignment_role: 'counter', reserved_classes: ['danado'] },
  { user_id: 'd', assignment_role: 'counter', reserved_classes: null },
  { user_id: 's', assignment_role: 'supervisor', reserved_classes: ['bodega'] },
];

describe('[ICR.PB.2] leer la reserva que ya existe', () => {
  it('sólo los CONTADORES con bodega; un supervisor nunca cuenta como reservado', () => {
    expect(reservadosDeBodega(asignados)).toEqual(['a', 'b']);
  });
  it('los tipos de cada contador, tal como vinieron (sin los vacíos)', () => {
    const m = reservasPorPersona(asignados);
    expect([...m.keys()]).toEqual(['a', 'b', 'c']);
    expect(m.get('b')).toEqual(['anden', 'bodega']);
  });
});

describe('[ICR.PB.2] la reserva vigente', () => {
  it('⛔ quien sale de «Contadores» pierde la bodega', () => {
    expect(reservaVigente(['a', 'b'], ['a', 'c'])).toEqual(['a']);
  });
});

describe('[ICR.PB.2] qué se manda al guardar', () => {
  const previas = reservasPorPersona(asignados);
  const contadores = ['a', 'b', 'c', 'd'];

  it('sin cambios → nada (la cola no se toca)', () => {
    expect(cambiosDeReserva(['a', 'b'], ['b', 'a'], contadores, previas)).toEqual([]);
  });
  it('agregar a alguien: su lista COMPLETA, conservando lo que ya tenía (dañado + bodega)', () => {
    expect(cambiosDeReserva(['a', 'b'], ['a', 'b', 'c'], contadores, previas)).toEqual([
      { user_id: 'c', classes: ['bodega', 'danado'] },
    ]);
  });
  it('agregar a quien no tenía nada → sólo bodega', () => {
    expect(cambiosDeReserva([], ['d'], contadores, previas)).toEqual([{ user_id: 'd', classes: ['bodega'] }]);
  });
  it('quitar la bodega conserva el andén; quitar la única → lista vacía (la reserva se borra)', () => {
    expect(cambiosDeReserva(['a', 'b'], [], contadores, previas)).toEqual([
      { user_id: 'a', classes: [] },
      { user_id: 'b', classes: ['anden'] },
    ]);
  });
  it('⛔ quien dejó de ser contador no se manda: su fila ya no existe (el servidor daría 404)', () => {
    expect(cambiosDeReserva(['a', 'b'], ['a', 'b'], ['b', 'c', 'd'], previas)).toEqual([]);
  });
});

describe('[ICR.PB.2] el aviso bajo el campo', () => {
  it('dice qué pasa con 0, 1 y n personas', () => {
    expect(textoDeReserva(0)).toContain('cualquier contador');
    expect(textoDeReserva(1)).toContain('Sólo esta persona');
    expect(textoDeReserva(3)).toContain('Sólo estas 3 personas');
  });
});

describe('[ICR.PB.2] el cableado en «Quién cuenta»', () => {
  const fuente = readFileSync(join(__dirname, 'comercial-inventory-sessions.component.ts'), 'utf8');
  const ini = fuente.indexOf('Quién cuenta ·');
  const dialogo = fuente.slice(posicionAtras(fuente, '<p-dialog', ini), posicionDe(fuente, '</p-dialog>', ini));

  it('el campo vive en el diálogo, sólo para el inventario total, con su rótulo ligado', () => {
    expect(dialogo).toContain('<label for="in-bodega">Bodega reservada para</label>');
    expect(dialogo).toContain('inputId="in-bodega"');
    const campo = dialogo.indexOf('in-bodega');
    expect(dialogo.lastIndexOf("@if (asignarFolio()?.type === 'full')", campo)).toBeGreaterThan(-1);
  });
  it('⛔ las opciones son los contadores elegidos, no toda la gente', () => {
    expect(dialogo).toContain('[options]="bodegaOpts()"');
    expect(fuente).toMatch(/bodegaOpts = computed\(\(\) => \{[\s\S]*?this\.selCounters\(\)\.map/);
  });
  it('⛔ la reserva se manda DESPUÉS de guardar contadores (sólo un contador puede tenerla)', () => {
    const guardar = tramoDe(fuente, '  guardarAsignacion() {');
    expect(guardar).toMatch(/concat\(pasos, \.\.\.reservas\.map\(\(r\) => this\.svc\.inventorySetReservation\(/);
  });
  it('cambiar sólo la bodega también pregunta antes de descartar, y descartar la regresa', () => {
    const pedir = tramoDe(fuente, '  pedirCerrarAsignar(): void', '  descartarAsignar(): void');
    expect(pedir).toContain('cambiosDeReserva(');
    const descartar = tramoDe(fuente, '  descartarAsignar(): void', '  guardarAsignacion() {');
    expect(descartar).toContain('this.selBodega.set([...this.bodegaBase])');
  });
});

describe('[ICR.PB.2] «Quitar reserva» en el panel del 13+13', () => {
  it('a cada contador con bodega se le quita bodega y conserva lo demás; el supervisor y quien no tenía, no se tocan', () => {
    expect(quitarLaBodega(asignados)).toEqual([
      { user_id: 'a', classes: [] },
      { user_id: 'b', classes: ['anden'] },
    ]);
  });
  it('sin reserva de bodega → nada que mandar', () => {
    expect(quitarLaBodega([{ user_id: 'c', assignment_role: 'counter', reserved_classes: ['danado'] }])).toEqual([]);
  });

  const panel = readFileSync(join(__dirname, 'comercial-inventory-trece.component.ts'), 'utf8');
  it('el panel lee la reserva y, si no puede, lo dice (no afirma «sin reserva»)', () => {
    expect(panel).toContain('.inventoryListAssignments(this.countId)');
    expect(panel).toContain('No se pudo leer si la bodega está reservada.');
  });
  it('⛔ «Quitar reserva» sólo con la llave de asignar y con el folio vivo, y dice que quien terminó no vuelve', () => {
    // Las DOS condiciones a la vez (con `||` bastaría una): la llave y el folio vivo.
    expect(panel).toContain("[Permission.COMMERCIAL_INVENTORY_ASIGNAR] === true && FOLIO_VIVO.includes(this.estado()?.folio.status ?? '')");
    // [ICR.PB.4] (segunda auditoría) El folio vivo incluye el preconteo: el servidor también quita la reserva ahí.
    expect(panel).toContain("const FOLIO_VIVO: readonly string[] = ['open', 'counting', 'review'];");
    expect(panel).toMatch(/@if \(puedeQuitarReserva\(\)\) \{[\s\S]*?label="Quitar reserva"[\s\S]*?Quien ya terminó no vuelve a recibir anaqueles\./);
    expect(panel).toMatch(/quitarReserva\(\): void \{[\s\S]*?quitarLaBodega\(/);
  });
});
