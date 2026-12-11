import type { CambioEstadoClienteBody } from '@megadulces/contracts';
import {
  BASES_KEPLER,
  type ContextoEstadoCliente,
  esRepeticion,
  hayAvisos,
  hayBloqueo,
  normalizarClave,
  revisarCambioEstado,
} from './customer-status.rules';

/** `[ALC.7.13]` Las reglas de la baja. Cada caso dice qué defecto cazaría si se rompiera. */

const CTX_LIMPIO: ContextoEstadoCliente = {
  bases_kepler: BASES_KEPLER,
  estado_actual: 'activo',
  saldo_mxn_con_impuestos: 0,
  pedidos_sin_surtir: 0,
};
const body = (x: Partial<CambioEstadoClienteBody> = {}): CambioEstadoClienteBody => ({
  erp_customer_code: 'C00123',
  motivo: 'cerró el local',
  ...x,
});
const campos = (hs: { campo: string; gravedad: string }[], g: string) =>
  hs.filter((h) => h.gravedad === g).map((h) => h.campo).sort();

describe('[ALC.7.13] la clave se normaliza', () => {
  it('recorta y sube a mayúsculas, igual que kdud.c2', () => {
    expect(normalizarClave('  c00123 ')).toBe('C00123');
  });
  it('lo vacío y lo ausente dan cadena vacía, no «null» ni «undefined»', () => {
    expect(normalizarClave(null)).toBe('');
    expect(normalizarClave(undefined)).toBe('');
    expect(normalizarClave('   ')).toBe('');
  });
});

describe('[ALC.7.13] qué bloquea', () => {
  it('una ficha de Kepler sana y un motivo escrito: nada bloquea', () => {
    const hs = revisarCambioEstado('baja', body(), CTX_LIMPIO);
    expect(hayBloqueo(hs)).toBe(false);
  });

  it('sin motivo se niega: es lo que queda en el historial', () => {
    for (const m of ['', '  ', 'a', 'ab']) {
      const hs = revisarCambioEstado('baja', body({ motivo: m }), CTX_LIMPIO);
      expect(campos(hs, 'bloquea')).toContain('motivo');
    }
  });

  it('un motivo de 3 letras ya pasa: el piso es bajo a propósito', () => {
    const hs = revisarCambioEstado('baja', body({ motivo: 'mal' }), CTX_LIMPIO);
    expect(campos(hs, 'bloquea')).not.toContain('motivo');
  });

  it('sin clave se niega', () => {
    const hs = revisarCambioEstado('baja', body({ erp_customer_code: '   ' }), CTX_LIMPIO);
    expect(campos(hs, 'bloquea')).toContain('erp_customer_code');
  });

  it('una clave que no está en ninguna base se niega', () => {
    const hs = revisarCambioEstado('baja', body(), { ...CTX_LIMPIO, bases_kepler: 0 });
    expect(campos(hs, 'bloquea')).toContain('erp_customer_code');
  });

  it('⭐ «no se pudo medir» NO se trata como cero: avisa, no bloquea', () => {
    const hs = revisarCambioEstado('baja', body(), { ...CTX_LIMPIO, bases_kepler: null });
    expect(hayBloqueo(hs)).toBe(false);
    expect(campos(hs, 'aviso')).toContain('erp_customer_code');
  });
});

describe('[ALC.7.13] D23 está abierta: deber dinero AVISA, no impide', () => {
  it('con saldo, avisa y deja seguir', () => {
    const hs = revisarCambioEstado('baja', body(), { ...CTX_LIMPIO, saldo_mxn_con_impuestos: 1234.5 });
    expect(hayBloqueo(hs)).toBe(false);
    expect(hs.find((h) => h.campo === 'saldo')?.mensaje).toContain('1234.50');
  });

  it('con pedidos sin surtir, avisa y deja seguir', () => {
    const hs = revisarCambioEstado('baja', body(), { ...CTX_LIMPIO, pedidos_sin_surtir: 3 });
    expect(hayBloqueo(hs)).toBe(false);
    expect(hs.find((h) => h.campo === 'pedidos')?.mensaje).toContain('3');
  });

  it('⭐ un saldo que no se pudo medir avisa igual: no se da por cero', () => {
    const hs = revisarCambioEstado('baja', body(), {
      ...CTX_LIMPIO,
      saldo_mxn_con_impuestos: null,
      pedidos_sin_surtir: null,
    });
    expect(campos(hs, 'aviso')).toEqual(expect.arrayContaining(['pedidos', 'saldo']));
  });

  it('un saldo en cero no avisa de saldo', () => {
    const hs = revisarCambioEstado('baja', body(), CTX_LIMPIO);
    expect(campos(hs, 'aviso')).not.toContain('saldo');
  });
});

describe('[ALC.7.13] lo que Kepler todavía no hace se declara SIEMPRE', () => {
  it('toda baja avisa que en Kepler el cliente sigue comprando', () => {
    const hs = revisarCambioEstado('baja', body(), CTX_LIMPIO);
    expect(campos(hs, 'aviso')).toContain('kepler');
    expect(hayAvisos(hs)).toBe(true);
  });

  it('la reactivación no lo dice: no promete apagar nada', () => {
    const hs = revisarCambioEstado('reactivacion', body(), { ...CTX_LIMPIO, estado_actual: 'baja' });
    expect(campos(hs, 'aviso')).not.toContain('kepler');
  });

  it('la reactivación tampoco mira el saldo: no es su decisión', () => {
    const hs = revisarCambioEstado('reactivacion', body(), {
      ...CTX_LIMPIO,
      estado_actual: 'baja',
      saldo_mxn_con_impuestos: 9999,
    });
    expect(campos(hs, 'aviso')).not.toContain('saldo');
  });
});

describe('[ALC.7.13] repetir el acto no cambia nada', () => {
  it('dar de baja lo que ya está de baja es repetición', () => {
    expect(esRepeticion('baja', { ...CTX_LIMPIO, estado_actual: 'baja' })).toBe(true);
    expect(esRepeticion('baja', CTX_LIMPIO)).toBe(false);
  });
  it('reactivar lo que ya está activo es repetición', () => {
    expect(esRepeticion('reactivacion', CTX_LIMPIO)).toBe(true);
    expect(esRepeticion('reactivacion', { ...CTX_LIMPIO, estado_actual: 'baja' })).toBe(false);
  });
});
