import {
  CAUSAS_QUE_PIDEN_DECISION, CAUSAS_SIN_SALIR, MOTIVO_NO_SE_SABE, MOTIVO_PEDIDO_REPETIDO, MOTIVO_TOPE_DIARIO,
  MOTIVO_TRASPASO_NO_EJECUTADO, causaSinSalir, cerradoPorNoSalir, diaDelCierre,
} from './traspaso-sin-salir.contract';

/**
 * `[PQ.198]` Por qué un traspaso aprobado no salió. Los textos de los casos son los que escribe el motor
 * (`kepler-requisition-sink.adapter.ts`, `traspaso-repetido.ts`, `traspaso-no-ejecutado.ts`), no los que
 * esta función espera: si el motor cambia una palabra, aquí se ve.
 */
describe('[PQ.198] traspaso sin salir', () => {
  describe('causaSinSalir lee el motivo que escribió el motor', () => {
    it.each([
      [`${MOTIVO_PEDIDO_REPETIDO}: después de aprobarse, Morelia Abastos tiene el pedido 0001234 (2026-12-17 10:05) para esta sucursal con 2 de sus 9 producto(s) (70056, 70057). No se manda para no pedirlo dos veces; si de verdad falta, «Mandar de todos modos».`, 'repetido'],
      [`${MOTIVO_NO_SE_SABE} (falló al confirmar: se cortó la conexión)`, 'por_confirmar'],
      [`${MOTIVO_TOPE_DIARIO} 04 alcanzado: 5 de 5 pedidos de traspaso hoy`, 'tope'],
      ['Kepler de Morelia Abastos no contestó: timeout de 30 s', 'sin_conexion'],
      ['La Suite no tiene conexión con Kepler de Canindo', 'sin_conexion'],
      ['La escritura a Kepler de CEDIS está apagada (falta KEPLER_PUSH_URL_00)', 'apagada'],
      ['Kepler (sucursal 04) no conoce el producto 70056', 'error'],
      [null, 'por_enviar'],
      ['   ', 'por_enviar'],
    ] as const)('%s → %s', (motivo, causa) => {
      expect(causaSinSalir(motivo)).toBe(causa);
    });

    it('NEGATIVA: el motivo fijo tiene que ir al inicio; en medio de otro texto es un error de escritura', () => {
      expect(causaSinSalir(`Falló el pedido. ${MOTIVO_PEDIDO_REPETIDO}`)).toBe('error');
      expect(causaSinSalir(`Falló: ${MOTIVO_TOPE_DIARIO}`)).toBe('error');
    });
  });

  it('sólo lo repetido y el error piden una decisión de Compras; lo demás espera solo', () => {
    expect([...CAUSAS_QUE_PIDEN_DECISION].sort()).toEqual(['error', 'repetido']);
    // y se leen primero
    expect(CAUSAS_SIN_SALIR.slice(0, 2)).toEqual(['repetido', 'error']);
  });

  describe('cerradoPorNoSalir separa el cierre del sistema del rechazo de una persona', () => {
    const motivo = `${MOTIVO_TRASPASO_NO_EJECUTADO}: Compras lo aprobó el 16/12/26 10:00 y no salió antes de terminar el día siguiente.`;
    it('lo cerró el sistema: cancelada, sin persona y con su motivo fijo', () => {
      expect(cerradoPorNoSalir({ estado: 'cancelled', rejection_reason: motivo, rejected_by: null })).toBe(true);
      // la lista no trae quién: decide el motivo
      expect(cerradoPorNoSalir({ estado: 'cancelled', rejection_reason: motivo })).toBe(true);
    });
    it('NEGATIVA: con persona, o con otro motivo, o sin cancelar, no', () => {
      expect(cerradoPorNoSalir({ estado: 'cancelled', rejection_reason: motivo, rejected_by: 'u-1' })).toBe(false);
      expect(cerradoPorNoSalir({ estado: 'cancelled', rejection_reason: 'No hay existencia', rejected_by: null })).toBe(false);
      expect(cerradoPorNoSalir({ estado: 'approved', rejection_reason: motivo, rejected_by: null })).toBe(false);
      expect(cerradoPorNoSalir({ estado: 'cancelled', rejection_reason: null })).toBe(false);
    });
  });

  describe('diaDelCierre: al terminar el día siguiente a la aprobación, en hora de México', () => {
    it('aprobada el jueves 17 a mediodía → vence el viernes 18', () => {
      expect(diaDelCierre('2026-12-17T18:00:00Z')).toBe('vie 18 de dic');
    });
    it('⭐ la noche del 17 en México ya es 18 en UTC: el día es el de México', () => {
      // 17-dic 23:30 en México = 18-dic 05:30 UTC
      expect(diaDelCierre('2026-12-18T05:30:00Z')).toBe('vie 18 de dic');
      // NEGATIVA de control: un minuto después de la medianoche de México ya es otro día
      expect(diaDelCierre('2026-12-18T06:01:00Z')).toBe('sáb 19 de dic');
    });
    it('cruza el mes y el año', () => {
      expect(diaDelCierre('2026-12-31T18:00:00Z')).toBe('vie 1 de ene');
    });
    it('NEGATIVA: sin fecha o ilegible no inventa un día', () => {
      expect(diaDelCierre(null)).toBeNull();
      expect(diaDelCierre('no es fecha')).toBeNull();
    });
  });
});
