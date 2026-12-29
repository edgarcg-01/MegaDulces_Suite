import { describe, expect, it, vi } from 'vitest';
import { AtrasService } from './atras.service';

describe('[RD.CAJA.9] el botón «atrás» del equipo', () => {
  it('primero decide la pantalla; luego el respaldo; si nadie lo atiende, la app se va al fondo', () => {
    const a = new AtrasService(), respaldo = vi.fn(() => false);
    a.pantalla = () => true; expect(a.atender(respaldo)).toBe(true); expect(respaldo).not.toHaveBeenCalled();
    a.pantalla = () => false; expect(a.atender(respaldo)).toBe(false);
    a.pantalla = null; expect(a.atender(() => true)).toBe(true);
  });
});
