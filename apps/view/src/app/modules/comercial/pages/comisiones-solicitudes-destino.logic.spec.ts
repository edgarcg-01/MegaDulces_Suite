import { describe, expect, it } from 'vitest';
import { destinoTecleado, difiereDelDestino } from './comisiones-solicitudes.logic';

// Testigo: la solicitud de vecinal de Padre Hidalgo de la catorcena 25 se tecleó con el presupuesto
// «RV PH» (1-11-26-02) pero con el departamento de RUTA DIRECTA (1-01-10-20), no el de vecinal (1-01-10-15).
const tecleadaVecinalPH = {
  sucursal: '01',
  renglones: [{ project_code: '1-11-26-02', department_code: '1-01-10-20' }],
};
const reglaVecinalPH = { sucursal: '01', project_code: '1-11-26-02', department_code: '1-01-10-15' };

describe('[RD.C2.6] la regla frente a lo tecleado', () => {
  it('dice que sólo el departamento no coincide', () => {
    expect(difiereDelDestino(reglaVecinalPH, destinoTecleado(tecleadaVecinalPH))).toEqual(['el departamento']);
  });

  it('si todo coincide no hay diferencias', () => {
    const t = destinoTecleado({ sucursal: '01', renglones: [{ project_code: '1-11-26-02', department_code: '1-01-10-15' }] });
    expect(difiereDelDestino(reglaVecinalPH, t)).toEqual([]);
  });

  it('otra sucursal también se dice', () => {
    const t = destinoTecleado({ sucursal: '06', renglones: [{ project_code: '1-11-26-02', department_code: '1-01-10-15' }] });
    expect(difiereDelDestino(reglaVecinalPH, t)).toEqual(['la sucursal']);
  });

  it('una solicitud tecleada con dos proyectos distintos no coincide con una regla de uno solo', () => {
    const t = destinoTecleado({ sucursal: '01', renglones: [
      { project_code: '1-11-26-02', department_code: '1-01-10-15' },
      { project_code: '1-20-26-02', department_code: '1-01-10-15' },
    ] });
    expect(t.proyectos).toEqual(['1-11-26-02', '1-20-26-02']);
    expect(difiereDelDestino(reglaVecinalPH, t)).toEqual(['el proyecto']);
  });

  it('sin regla o sin pareja no se afirma nada', () => {
    expect(difiereDelDestino(null, destinoTecleado(tecleadaVecinalPH))).toBeNull();
    expect(difiereDelDestino(reglaVecinalPH, null)).toBeNull();
  });

  it('los renglones sin código no cuentan como un proyecto vacío', () => {
    const t = destinoTecleado({ sucursal: ' 01 ', renglones: [{ project_code: null, department_code: ' 1-01-10-15 ' }] });
    expect(t).toEqual({ sucursal: '01', proyectos: [], departamentos: ['1-01-10-15'] });
  });
});
