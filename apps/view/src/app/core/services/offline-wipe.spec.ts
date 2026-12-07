import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contarTrabajoSinSubir, decidirBorradoOffline, esDeCampo } from './offline-wipe';
import { Permission } from '../constants/permissions';

/**
 * `[SEG.3]` — La base offline se borra al cerrar sesión, salvo a quien hace trabajo de campo.
 *
 * Las dos aserciones que sostienen la regla son opuestas y las dos tienen que estar:
 * que se BORRE a quien no es de campo (si no, el equipo compartido sigue con las fotos de
 * tienda de la persona anterior), y que NO se borre trabajo sin sincronizar (si no, el cierre
 * de sesión destruye lo que alguien levantó en la calle y no hay de dónde recuperarlo).
 */
const conPermiso = (...claves: string[]) => ({
  permissions: Object.fromEntries(claves.map((k) => [k, true])),
});

describe('[SEG.3] decidirBorradoOffline', () => {
  it('⭐ alguien de OFICINA sin nada pendiente: se borra', () => {
    const v = decidirBorradoOffline(conPermiso(Permission.FINANCE_EXPENSES_VER), 0);
    expect(v.borrar).toBe(true);
  });

  it('⭐ alguien de CAMPO: no se borra, su base es su trabajo', () => {
    const v = decidirBorradoOffline(conPermiso(Permission.VISITAS_REGISTRAR), 0);
    expect(v.borrar).toBe(false);
    expect(v.motivo).toMatch(/campo/i);
  });

  it('⭐ el freno: no es de campo PERO deja trabajo sin sincronizar → no se borra y se declara', () => {
    // Medido en el esquema: `inventoryScans` la llena quien CUENTA inventario, que no es
    // vendedor ni colaborador. Sin este caso, un conteo a medio subir se perdía al salir.
    const v = decidirBorradoOffline(conPermiso(Permission.COMMERCIAL_INVENTORY_CONTAR), 3);
    expect(v.borrar).toBe(false);
    expect(v.motivo).toMatch(/sin sincronizar/i);
  });

  it('⭐ no se pudo CONTAR lo pendiente: ante la duda no se destruye', () => {
    // `null` no es cero. Contar mal hacia abajo destruye trabajo; contar mal hacia arriba sólo
    // posterga el borrado al próximo cierre de sesión.
    const v = decidirBorradoOffline(conPermiso(Permission.FINANCE_EXPENSES_VER), null);
    expect(v.borrar).toBe(false);
    expect(v.motivo).toMatch(/no se pudo contar/i);
  });

  it('sin sesión (token corrupto) tampoco se destruye a ciegas', () => {
    expect(decidirBorradoOffline(null, null).borrar).toBe(false);
  });

  it('esDeCampo se resuelve por PERMISO, no por nombre de rol', () => {
    // Un `role_name === 'vendedor'` escrito a mano se desincroniza al primer rol nuevo, y ya
    // existen `vendedor_vecinal` y `vendedor_telemarketing`.
    expect(esDeCampo(conPermiso(Permission.VISITAS_REGISTRAR))).toBe(true);
    expect(esDeCampo({ permissions: { [Permission.VISITAS_REGISTRAR]: false } })).toBe(false);
    expect(esDeCampo({ permissions: {} })).toBe(false);
  });
});

/**
 * `[ICR.13+13.O5]` (D7) — Las capturas de inventario sin subir también son trabajo.
 *
 * Hasta aquí la única prueba le pasaba el número a `decidirBorradoOffline` a mano, y quien lo calculaba
 * (`AuthService`) sumaba sólo las visitas de los vendedores: con capturas de inventario sin subir, cerrar
 * sesión —o que la sesión venciera— borraba la base del teléfono.
 */
describe('[ICR.13+13.O5] (D7) contarTrabajoSinSubir: lo del inventario también cuenta', () => {
  const base = (
    visitas: { visitasPendientes?: number; visitasMuertas?: number },
    capturas: { sincronizado: boolean; estado?: string }[],
  ) => ({ getEstadisticasOffline: async () => visitas, inventoryScans: { toArray: async () => capturas } });
  const contador = conPermiso(Permission.COMMERCIAL_INVENTORY_CONTAR);

  it('⛔ con UNA captura de inventario sin subir, cerrar sesión no borra la base', async () => {
    const n = await contarTrabajoSinSubir(base({ visitasPendientes: 0, visitasMuertas: 0 }, [{ sincronizado: false, estado: 'pendiente' }]));
    expect(n).toBe(1);
    const v = decidirBorradoOffline(contador, n);
    expect(v.borrar).toBe(false);
    expect(v.motivo).toMatch(/sin sincronizar/i);
  });

  it('CONTROL: con todo arriba, la cuenta es cero y la base se borra', async () => {
    const n = await contarTrabajoSinSubir(base({ visitasPendientes: 0, visitasMuertas: 0 }, [{ sincronizado: true, estado: 'pendiente' }, { sincronizado: true }]));
    expect(n).toBe(0);
    expect(decidirBorradoOffline(contador, n).borrar).toBe(true);
  });

  it('cuenta lo que el servidor no ha contestado y lo que espera a una persona; no lo que ya subió ni lo descartado', async () => {
    const capturas = [
      { sincronizado: false, estado: 'pendiente' }, // la red la sube sola
      { sincronizado: false }, // guardada por una versión anterior, sin estado
      { sincronizado: false, estado: 'rechazado' }, // el servidor dijo que no: alguien la tiene que atender
      { sincronizado: false, estado: 'ambiguo' }, // espera a que digan qué producto es
      { sincronizado: false, estado: 'falta_unidad' }, // espera la unidad
      { sincronizado: false, estado: 'descartado' }, // el folio ya no admite conteos: terminal
      { sincronizado: true, estado: 'pendiente' }, // ya subió
    ];
    expect(await contarTrabajoSinSubir(base({}, capturas))).toBe(5);
  });

  it('las visitas siguen contando, vivas y muertas, y se suman a lo del inventario', async () => {
    expect(await contarTrabajoSinSubir(base({ visitasPendientes: 2, visitasMuertas: 1 }, []))).toBe(3);
    expect(await contarTrabajoSinSubir(base({ visitasPendientes: 2, visitasMuertas: 1 }, [{ sincronizado: false, estado: 'pendiente' }]))).toBe(4);
  });

  it('si la base no se deja leer, el error sube: quien llama lo trata como «no se pudo contar» y no borra', async () => {
    const rota = { getEstadisticasOffline: async () => ({}), inventoryScans: { toArray: async () => { throw new Error('la base está cerrada'); } } };
    await expect(contarTrabajoSinSubir(rota)).rejects.toThrow(/cerrada/);
  });

  it('estructura: el cierre de sesión cuenta con esta función y ya no suma las visitas a mano', () => {
    // ⚠️ Mide PRESENCIA en el código fuente, no conducta: `AuthService` no tiene una prueba montada de su cierre.
    const fuente = readFileSync(join(__dirname, 'auth.service.ts'), 'utf8');
    expect(fuente).toContain('pendientes = await contarTrabajoSinSubir(db);');
    expect(fuente).not.toMatch(/pendientes = \(e\.visitasPendientes/);
  });
});
