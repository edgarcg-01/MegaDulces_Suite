import { describe, expect, it } from 'vitest';
import { bloqueoDeLaCaja, type DatosDeLaCaja } from './quien-vende';

const base: DatosDeLaCaja = {
  sucursal: '04', sucursalPropia: '04', puedeVender: true, puedeRegistrar: false,
  identidad: { registrada: true, warehouse_code: '04' }, turnoDe: null, yo: 'ANA', nombre: (c) => ({ '04': 'Yurécuaro', '01': 'Padre Hidalgo' })[c] ?? c,
};
const clave = (d: Partial<DatosDeLaCaja>) => bloqueoDeLaCaja({ ...base, ...d })?.clave ?? null;

describe('[PDV.SIM] quién vende en esta caja', () => {
  it('la cajera de la sucursal, en una caja registrada, vende: sin turno y con el suyo', () => {
    expect(clave({})).toBeNull();
    expect(clave({ turnoDe: 'ANA' })).toBeNull();
  });
  it('sin registrar no vende nadie; sólo a quien puede registrarla se le pide hacerlo', () => {
    expect(clave({ identidad: { registrada: false, warehouse_code: null } })).toBe('sin_registrar');
    expect(bloqueoDeLaCaja({ ...base, identidad: { registrada: false }, puedeRegistrar: true })!.texto).toContain('Regístrala en Yurécuaro');
    expect(bloqueoDeLaCaja({ ...base, identidad: { registrada: false } })!.texto).toContain('Pide a la encargada');
  });
  it('mientras se lee el equipo no se vende ni se dice que falta registrar', () => { expect(clave({ identidad: null })).toBe('leyendo'); });
  it('una caja registrada en otra sucursal no vende, y se nombra la sucursal', () => {
    const b = bloqueoDeLaCaja({ ...base, identidad: { registrada: true, warehouse_code: '01' } })!;
    expect([b.clave, b.titulo]).toEqual(['otra_sucursal', 'Esta caja es de Padre Hidalgo']);
  });
  it('sólo ve: sin el permiso, sin sucursal en su ficha, o de otra sucursal', () => {
    expect(clave({ puedeVender: false })).toBe('solo_ver');
    expect(clave({ sucursalPropia: null })).toBe('solo_ver');
    expect(clave({ sucursalPropia: '01' })).toBe('solo_ver');
  });
  it('el turno de otra persona no se usa: se corta primero', () => {
    const b = bloqueoDeLaCaja({ ...base, turnoDe: 'BETO' })!;
    expect([b.clave, b.titulo]).toEqual(['turno_ajeno', 'El turno abierto es de BETO']);
  });
  it('sin sucursal elegida no hay aviso', () => { expect(clave({ sucursal: null })).toBeNull(); });
});
