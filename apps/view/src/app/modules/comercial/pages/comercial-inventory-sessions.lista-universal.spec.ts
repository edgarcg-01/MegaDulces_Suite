import { agruparContadores, etiquetaDeAsignable } from './comercial-inventory-sessions.component';
import type { AssignableUser } from '../comercial.service';

/**
 * `[IC.27]` — **La lista de «quién cuenta» es universal, y eso tiene que seguir siendo legible.**
 *
 * La decisión (Edgar, 2026-11-24): el equipo de un inventario se arma con cualquier persona
 * activa, de otras sucursales y de oficinas, **promotoras incluidas**. El precio es que el
 * selector pasó de 24 nombres a **263**, así que lo que antes era una lista corta ahora necesita
 * decir *quién es cada quien* y *a quién conviene no mover*.
 *
 * Lo que este archivo fija —y rompe si se pierde—:
 *  1. la etiqueta nombra **puesto y sucursal** (hay nombres repetidos en prod);
 *  2. quien ya está en otro conteo abierto **lo dice**;
 *  3. los del almacén que se cuenta van arriba, y **nadie queda fuera** de la lista.
 */

const persona = (p: Partial<AssignableUser> & { id: string }): AssignableUser => ({
  username: p.id, nombre: null, role_name: 'promotor', warehouse_code: null, puede_contar: false,
  folio_vivo: null, ...p,
});

describe('IC.27 · la etiqueta de cada persona', () => {
  it('dice nombre, puesto y sucursal', () => {
    expect(etiquetaDeAsignable(persona({ id: '1', nombre: 'Luis Espino', role_name: 'almacenista', warehouse_code: '01' })))
      .toBe('Luis Espino — almacenista · suc. 01');
  });

  it('quien no tiene sucursal es «oficina», no una cadena vacía (las 90 promotoras caen acá)', () => {
    expect(etiquetaDeAsignable(persona({ id: '2', nombre: 'María Rocha', role_name: 'promotor' })))
      .toBe('María Rocha — promotor · oficina');
  });

  it('sin nombre cae al usuario, nunca a un renglón en blanco (3 cuentas activas no tienen nombre)', () => {
    expect(etiquetaDeAsignable(persona({ id: '3', username: 'edith_a', nombre: '   ', role_name: 'cajero' })))
      .toBe('edith_a — cajero · oficina');
  });

  it('avisa si la persona YA está asignada a otro folio abierto', () => {
    const u = persona({ id: '4', nombre: 'Juan', role_name: 'almacenista', warehouse_code: '06', folio_vivo: 'INV-2026-00020' });
    expect(etiquetaDeAsignable(u, 'INV-2026-00031')).toContain('· ya en INV-2026-00020');
  });

  it('pero NO se avisa a sí misma: en su propio folio no aparece como ocupada', () => {
    const u = persona({ id: '5', nombre: 'Juan', folio_vivo: 'INV-2026-00031' });
    expect(etiquetaDeAsignable(u, 'INV-2026-00031')).not.toContain('ya en');
  });
});

describe('IC.27 · los grupos del selector', () => {
  const gente = [
    persona({ id: 'a', nombre: 'Ana', role_name: 'almacenista', warehouse_code: '06' }),
    persona({ id: 'b', nombre: 'Beto', role_name: 'surtidor', warehouse_code: '01' }),
    persona({ id: 'c', nombre: 'Carla', role_name: 'promotor' }),
  ];

  it('los del almacén que se cuenta van en su propio grupo, arriba', () => {
    const g = agruparContadores(gente, '06', null);
    expect(g[0].label).toBe('De la sucursal 06 · 1');
    expect(g[0].items[0].label).toContain('Ana');
  });

  /** ⛔ La prueba que protege la decisión: agrupar NO es filtrar. */
  it('NADIE queda fuera: los de otras plazas y los de oficina siguen elegibles', () => {
    const g = agruparContadores(gente, '06', null);
    const todos = g.flatMap((x) => x.items.map((i) => i.value));
    expect(todos.sort()).toEqual(['a', 'b', 'c']);
    expect(g[1].label).toBe('Otras sucursales y oficinas · 2');
  });

  it('sin almacén elegido hay un solo grupo con todo el personal', () => {
    const g = agruparContadores(gente, null, null);
    expect(g).toHaveLength(1);
    expect(g[0].label).toBe('Todo el personal activo · 3');
    expect(g[0].items).toHaveLength(3);
  });

  it('un almacén sin gente propia no deja un grupo vacío colgando', () => {
    const g = agruparContadores(gente, '08', null);
    expect(g).toHaveLength(1);
    expect(g[0].items).toHaveLength(3);
  });

  it('sin personas no inventa grupos', () => {
    expect(agruparContadores([], '01', null)).toEqual([]);
  });
});
