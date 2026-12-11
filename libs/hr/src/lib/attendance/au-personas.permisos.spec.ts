import { ANY_PERMISSIONS_KEY, PERMISSIONS_KEY } from '@megadulces/platform-core';
import { Permission } from '@megadulces/contracts/authz/permissions';
import { HrAttendanceEnrollmentsController } from './attendance-enrollments.controller';
import { HrAttendanceController } from './attendance.controller';
import { HrExpedientePersonaController } from '../expediente/expediente-persona.controller';

/**
 * `[AU.41]`–`[AU.48]` Qué llave exige cada endpoint que la ficha de Personas y Sucursal › Personal consumen. Se prueba
 * la METADATA que lee `RolesGuard` (no el texto del archivo): `PERMISSIONS_KEY` = todas, `ANY_PERMISSIONS_KEY` = alguna.
 * Si alguien afloja o cambia una llave, esto se pone rojo y obliga a decir por qué.
 */
const meta = (ctrl: { prototype: unknown }, key: string, handler: string): string[] | undefined =>
  Reflect.getMetadata(key, (ctrl.prototype as Record<string, object>)[handler]);

describe('[AU.46][AU.51] Sucursal › Personal: sólo con la llave del pre-registro', () => {
  for (const h of ['preregistroPendientes', 'preregistrar', 'preregistroNueva', 'preregistroCorregir']) {
    it(`${h} exige HR_PREREGISTRO_CAPTURAR`, () => {
      expect(meta(HrAttendanceEnrollmentsController, PERMISSIONS_KEY, h)).toEqual([Permission.HR_PREREGISTRO_CAPTURAR]);
      expect(meta(HrAttendanceEnrollmentsController, ANY_PERMISSIONS_KEY, h)).toBeUndefined();
    });
  }
});

describe('[AU.45] Expediente: llave PROPIA, no la de Personas', () => {
  it('ver: VER o GESTIONAR del expediente', () => {
    expect(meta(HrExpedientePersonaController, ANY_PERMISSIONS_KEY, 'ver')).toEqual([
      Permission.HR_EXPEDIENTE_VER, Permission.HR_EXPEDIENTE_GESTIONAR,
    ]);
  });
  for (const h of ['subir', 'retirar']) {
    it(`${h}: sólo GESTIONAR del expediente`, () => {
      expect(meta(HrExpedientePersonaController, PERMISSIONS_KEY, h)).toEqual([Permission.HR_EXPEDIENTE_GESTIONAR]);
    });
  }
  it('⛔ ninguna llave de usuarios abre el expediente', () => {
    for (const h of ['ver', 'subir', 'retirar']) {
      const todas = [...(meta(HrExpedientePersonaController, PERMISSIONS_KEY, h) ?? []), ...(meta(HrExpedientePersonaController, ANY_PERMISSIONS_KEY, h) ?? [])];
      expect(todas.some((k) => k.startsWith('USUARIOS_'))).toBe(false);
    }
  });
});

describe('[AU.41][AU.44] Asistencia de UNA persona', () => {
  it('sus incidencias: cualquiera de las 5 llaves de incidencias (las mismas que ofrecen la pestaña)', () => {
    expect(meta(HrAttendanceController, ANY_PERMISSIONS_KEY, 'incidenciasDePersona')).toEqual([
      Permission.HR_ATTENDANCE_VER, Permission.HR_INCIDENTS_CAPTURAR, Permission.HR_INCIDENTS_CALIFICAR,
      Permission.HR_INCIDENTS_AUDITAR, Permission.HR_PERIOD_CLOSE,
    ]);
  });
  it('su resumen (horario, semana, cruces): ver o gestionar asistencia — más estricto que la pestaña, y la pestaña lo dice', () => {
    // Quien sólo captura incidencias ve la pestaña, y el resumen le contesta 403: `persona-asistencia` lo declara
    // («Ver su horario y su semana pide el permiso de ver asistencia»), no lo pinta vacío.
    expect(meta(HrAttendanceController, ANY_PERMISSIONS_KEY, 'resumenDePersona')).toEqual([
      Permission.HR_ATTENDANCE_VER, Permission.HR_ATTENDANCE_GESTIONAR,
    ]);
  });
});
