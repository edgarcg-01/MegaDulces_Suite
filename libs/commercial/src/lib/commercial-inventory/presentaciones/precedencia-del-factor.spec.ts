/**
 * ⭐⭐ `[ICR.R1.1d]` La precedencia del factor vive en UNA sola pieza (ley 9), y el teléfono muestra lo que
 * el servidor guarda (ley 12).
 *
 * Antes la precedencia estaba escrita dos veces: en `resolverFactorVerificado` (servidor) y en
 * `unidadesDelProducto` (catálogo del teléfono). Coincidían, pero nada impedía que una cambiara sola.
 * Estas pruebas fijan los cuatro pasos sobre la pieza y que el catálogo del teléfono la usa.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unidadesDelProducto } from '../catalogo-del-telefono';
import {
  decisionDeLaEscalera,
  decisionDeLasPresentaciones,
  factorConPrecedencia,
  type FilaDeEscalera,
  type PresentacionGuardada,
} from './presentaciones.lectura';

const peldano = (sucursal: string, u2: string, cap: number | null, costo: number | null): FilaDeEscalera => ({
  sucursal, u1_label: 'PZA', u2_label: u2, u3_label: null, f2_cap: cap, f3_cap: null, f2_costo: costo, f3_costo: null,
});
const conTestigo = [peldano('02', 'CJA', 24, 24), peldano('04', 'CJA', 24, 24)];
const sinTestigo = [peldano('02', 'CJA', 24, null)];
const enDisputa = [peldano('02', 'CJA', 24, 24), peldano('04', 'CJA', 12, 12)];
const vigente = (factor: number): PresentacionGuardada => ({ id: 'p1', unit: 'CJA', factor, origin: 'verificado_en_conteo', status: 'vigente' });
const conflicto: PresentacionGuardada = { id: 'p2', unit: 'CJA', factor: 30, origin: 'verificado_en_conteo', status: 'conflicto' };

describe('[ICR.R1.1d] la precedencia del factor, en una sola pieza', () => {
  it('1 · una presentación en conflicto anula todo, aunque la escalera tenga testigo', () => {
    expect(factorConPrecedencia([conflicto, vigente(20)], conTestigo, 'CJA')).toEqual({ verificado: false, motivo: 'en_conflicto' });
  });

  it('2 · la presentación vigente manda sobre la escalera, con su origen y su id', () => {
    expect(factorConPrecedencia([vigente(20)], conTestigo, 'CJA')).toEqual({
      verificado: true, factor: 20, origen: 'verificado_en_conteo', presentacion_id: 'p1',
    });
  });

  it('una presentación de OTRA unidad o retirada no decide: sigue la escalera', () => {
    const otra: PresentacionGuardada = { ...vigente(20), unit: 'PAQ' };
    const retirada: PresentacionGuardada = { ...vigente(20), status: 'retirada' };
    expect(decisionDeLasPresentaciones([otra, retirada], 'CJA')).toBeNull();
    expect(factorConPrecedencia([otra, retirada], conTestigo, 'CJA')).toMatchObject({ verificado: true, factor: 24, origen: 'erp_resuelto' });
  });

  it('la unidad se compara en su forma canónica (cja = CJA)', () => {
    expect(decisionDeLasPresentaciones([vigente(20)], 'cja')).toMatchObject({ verificado: true, factor: 20 });
  });

  it('3 · la escalera: la base vale 1; el peldaño con testigo de costo y unánime, su factor', () => {
    expect(decisionDeLaEscalera(conTestigo, 'PZA')).toEqual({ verificado: true, factor: 1, origen: 'nativa', presentacion_id: null });
    expect(decisionDeLaEscalera(conTestigo, 'CJA')).toEqual({ verificado: true, factor: 24, origen: 'erp_resuelto', presentacion_id: null });
  });

  it('4 · sin testigo, en disputa, sin ficha o un gramaje: NO hay factor, y dice por qué (nunca un 1)', () => {
    expect(decisionDeLaEscalera(sinTestigo, 'CJA')).toEqual({ verificado: false, motivo: 'erp_sin_testigo' });
    expect(decisionDeLaEscalera(enDisputa, 'CJA')).toEqual({ verificado: false, motivo: 'erp_en_disputa' });
    expect(decisionDeLaEscalera([], 'CJA')).toEqual({ verificado: false, motivo: 'sin_dato' });
    expect(decisionDeLaEscalera(conTestigo, '500')).toEqual({ verificado: false, motivo: 'unidad_invalida' });
  });
});

describe('[ICR.R1.1d] el teléfono muestra el factor que el servidor guarda', () => {
  const casos: { nombre: string; pres: PresentacionGuardada[]; esc: FilaDeEscalera[] }[] = [
    { nombre: 'escalera con testigo', pres: [], esc: conTestigo },
    { nombre: 'presentación vigente', pres: [vigente(20)], esc: conTestigo },
    { nombre: 'presentación en conflicto', pres: [conflicto], esc: conTestigo },
    { nombre: 'escalera sin testigo', pres: [], esc: sinTestigo },
    { nombre: 'escalera en disputa', pres: [], esc: enDisputa },
  ];
  for (const c of casos) {
    it(`${c.nombre}: la CJA del catálogo trae el mismo factor que la pieza`, () => {
      const r = factorConPrecedencia(c.pres, c.esc, 'CJA');
      const cja = unidadesDelProducto([], null, c.pres.map((p) => ({ ...p, unit: p.unit ?? '' })), c.esc, '02')
        .units_available.find((u) => u.unit === 'CJA');
      expect(cja).toBeDefined();
      expect(cja?.factor ?? null).toBe(r.verificado ? r.factor : null);
      expect(cja?.factor_origen ?? null).toBe(r.verificado ? r.origen : null);
    });
  }

  it('⛔ NEGATIVA: el catálogo del teléfono no reimplementa la precedencia (no lee la escalera ni las presentaciones por su cuenta)', () => {
    const fuente = readFileSync(join(__dirname, '..', 'catalogo-del-telefono.ts'), 'utf8');
    expect(fuente).toContain('factorConPrecedencia(presentaciones, escalera, unit)');
    expect(fuente).not.toMatch(/factorDeLaEscalera\(/);
    expect(fuente).not.toMatch(/status === 'conflicto'/);
  });

  it('⛔ NEGATIVA: el servidor decide con las mismas dos piezas', () => {
    const fuente = readFileSync(join(__dirname, 'presentaciones.lectura.ts'), 'utf8');
    const cuerpo = fuente.slice(fuente.indexOf('export async function resolverFactorVerificado'));
    const fin = cuerpo.indexOf('\n}\n');
    const resolver = cuerpo.slice(0, fin);
    expect(resolver).toContain('decisionDeLasPresentaciones(');
    expect(resolver).toContain('decisionDeLaEscalera(');
    expect(resolver).not.toMatch(/status === 'conflicto'|factorDeLaEscalera\(/);
  });
});
