import { CRON_JOBS, veredictoApagado } from './db-health.service';

/**
 * `[OPS.LAT.1]` **Un job APAGADO a propósito se pinta gris — y no por eso se vuelve ciego.**
 *
 * Medido el 2026-12-10: `caos_ingreso_conciliar` y `caja_autollenado` llevaban en CRÍTICO desde
 * octubre estando apagados a propósito, y `kepler_stock` desde que su importador se retiró
 * (`[CANON.7.5]`). Tres rojos que no significaban nada.
 */
describe('[OPS.LAT.1] veredictoApagado', () => {
  const horario = { critH: 12, apagadoReavisa: true };
  const porEvento = { critH: 72 };

  it('apagado y avisando a tiempo: gris (unknown), con el motivo en la nota', () => {
    const v = veredictoApagado('CAOS_INGRESO_CONCILIAR≠on', 40 * 60, horario);
    expect(v.status).toBe('unknown');
    expect(v.note).toContain('APAGADO a propósito');
    expect(v.note).toContain('CAOS_INGRESO_CONCILIAR≠on');
  });

  it('⛔ NEGATIVA: apagado NUNCA es ok — no dice que el trabajo esté hecho', () => {
    expect(veredictoApagado('x', 60, horario).status).not.toBe('ok');
    expect(veredictoApagado('x', 60, porEvento).status).not.toBe('ok');
  });

  it('⛔ NEGATIVA: si debía avisar cada corrida y lleva más de critH sin hacerlo, NO es gris', () => {
    const v = veredictoApagado('x', 13 * 3600, horario);
    expect(v.status).toBe('warn');
    expect(v.note).toContain('no avisa hace');
  });

  it('un job por evento (sólo avisa al arrancar) sigue gris aunque el aviso sea viejo', () => {
    expect(veredictoApagado('x', 10 * 86400, porEvento).status).toBe('unknown');
  });

  it('sin motivo, la nota lo dice en vez de quedar vacía', () => {
    expect(veredictoApagado(null, 60, porEvento).note).toContain('sin motivo declarado');
  });
});

describe('[OPS.LAT.1] CRON_JOBS', () => {
  const porLlave = (k: string) => CRON_JOBS.find((j) => j.key === k);

  it('kepler_stock está retirado: su importador salió el 2026-11-25 ([CANON.7.5])', () => {
    expect(porLlave('kepler_stock')).toBeUndefined();
  });

  it('caos_ingreso_conciliar avisa en cada corrida, así que su aviso viejo NO se lee como gris', () => {
    expect(porLlave('caos_ingreso_conciliar')?.apagadoReavisa).toBe(true);
  });
});
