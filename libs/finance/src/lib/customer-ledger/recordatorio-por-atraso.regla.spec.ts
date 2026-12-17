import { correosDe, leerPolitica, mensajeRecordatorio, planearRecordatorios, yaEsHora, type CuentaVencida, type PoliticaRecordatorio } from './recordatorio-por-atraso.regla';

const ENV = {
  CAU_RECORDATORIO_06: 'encendido', CAU_RECORDATORIO_01: 'apagado', CAU_RECORDATORIO_00: 'encendido',
  CAU_RECORDATORIO_DIAS_VENCIDO: '3', CAU_RECORDATORIO_CADA_DIAS: '7', CAU_RECORDATORIO_TOPE_DIA: '2', CAU_RECORDATORIO_HORA_DESDE: '09:00',
};
const POL: PoliticaRecordatorio = { sucursales: ['06', '08'], diasVencido: 3, cadaDias: 7, topeDia: 50, horaDesde: '09:00', ensayoA: null, responderA: null };
const C = (o: Partial<CuentaVencida>): CuentaVencida => ({ sucursal: '06', cliente_code: 'C1', correo: 'cli@correo.com', vencido: 100, saldo: 100, dias: 10, cliente_final: true, solo_resto: false, ...o });

describe('[CAU.5] la política del recordatorio: sin ella completa no sale nada', () => {
  it('lee las sucursales encendidas, y la 00 nunca', () => {
    const r = leerPolitica(ENV);
    expect(r.ok && r.politica).toMatchObject({ sucursales: ['06'], diasVencido: 3, cadaDias: 7, topeDia: 2, horaDesde: '09:00', ensayoA: null });
  });
  it('sin sucursal encendida, apagado', () => {
    expect(leerPolitica({ ...ENV, CAU_RECORDATORIO_06: 'si' })).toEqual({ ok: false, motivo: expect.stringContaining('ninguna sucursal') });
  });
  it('un número que falta o no se lee no se adivina', () => {
    for (const k of ['CAU_RECORDATORIO_DIAS_VENCIDO', 'CAU_RECORDATORIO_CADA_DIAS', 'CAU_RECORDATORIO_TOPE_DIA', 'CAU_RECORDATORIO_HORA_DESDE']) {
      expect(leerPolitica({ ...ENV, [k]: undefined }).ok).toBe(false);
    }
    expect(leerPolitica({ ...ENV, CAU_RECORDATORIO_DIAS_VENCIDO: '0' }).ok).toBe(false);
    expect(leerPolitica({ ...ENV, CAU_RECORDATORIO_TOPE_DIA: '-1' }).ok).toBe(false);
    expect(leerPolitica({ ...ENV, CAU_RECORDATORIO_HORA_DESDE: '9' }).ok).toBe(false);
  });
  it('un buzón de ensayo que no es un correo apaga todo (no se manda al cliente por error)', () => {
    expect(leerPolitica({ ...ENV, CAU_RECORDATORIO_ENSAYO_A: 'credito' }).ok).toBe(false);
    const r = leerPolitica({ ...ENV, CAU_RECORDATORIO_ENSAYO_A: 'Credito@MegaDulces.com.mx' });
    expect(r.ok && r.politica.ensayoA).toBe('credito@megadulces.com.mx');
  });
  it('la hora', () => {
    expect(yaEsHora('08:59', POL)).toBe(false);
    expect(yaEsHora('09:00', POL)).toBe(true);
    expect(yaEsHora('17:30:12', POL)).toBe(true);
  });
});

describe('[CAU.5] a quién se le manda hoy', () => {
  const hoy = '2026-12-17';
  it('los correos del campo de Kepler: varios, sucios o ninguno', () => {
    expect(correosDe(' A@x.com; b@y.com.mx, a@x.com ')).toEqual(['a@x.com', 'b@y.com.mx']);
    expect(correosDe('sin correo')).toEqual([]);
    expect(correosDe(null)).toEqual([]);
  });
  it('cada negativa sale por su motivo', () => {
    const p = planearRecordatorios([
      C({ cliente_code: 'OK' }),
      C({ cliente_code: 'SINCORREO', correo: 'no tiene' }),
      C({ cliente_code: 'POCO', dias: 2 }),
      C({ cliente_code: 'RECIENTE' }),
      C({ cliente_code: 'SALDADO', vencido: 0 }),
      C({ cliente_code: 'APAGADA', sucursal: '01' }),
      C({ cliente_code: 'BASE00', sucursal: '00' }),
    ], { ...POL, sucursales: ['06', '01', '00'].filter((s) => s !== '01') }, new Map([['06|RECIENTE', '2026-12-12']]), hoy, 0);
    expect(p.mandar.map((m) => m.cliente_code)).toEqual(['OK']);
    expect(p.omitidos).toEqual({ sin_correo: 1, poco_atraso: 1, reciente: 1, tope: 0, no_es_cliente: 0, solo_centavos: 0 });
  });
  it('ni cuentas internas o de ruta, ni restos de centavos', () => {
    const p = planearRecordatorios([C({ cliente_code: 'RUTA', cliente_final: false }), C({ cliente_code: 'CENTAVOS', solo_resto: true })], POL, new Map(), hoy, 0);
    expect(p.mandar).toEqual([]);
    expect(p.omitidos).toMatchObject({ no_es_cliente: 1, solo_centavos: 1 });
  });
  it('lo vencido no pasa del saldo neto: con pagos no asignados que lo cubren, no sale', () => {
    expect(planearRecordatorios([C({ vencido: 500, saldo: 0 })], POL, new Map(), hoy, 0).mandar).toEqual([]);
    expect(planearRecordatorios([C({ vencido: 500, saldo: 120.4 })], POL, new Map(), hoy, 0).mandar[0].vencido).toBe(120.4);
  });
  it('la 00 no sale aunque la política la nombre', () => {
    const p = planearRecordatorios([C({ sucursal: '00' })], { ...POL, sucursales: ['00'] }, new Map(), hoy, 0);
    expect(p.mandar).toEqual([]);
  });
  it('pasados los días de la política, vuelve a salir', () => {
    const p = planearRecordatorios([C({})], POL, new Map([['06|C1', '2026-12-10']]), hoy, 0);
    expect(p.mandar).toHaveLength(1);
  });
  it('el tope cuenta lo que ya se anotó hoy y deja fuera primero lo menos atrasado', () => {
    const cuentas = [C({ cliente_code: 'A', dias: 5 }), C({ cliente_code: 'B', dias: 40 }), C({ cliente_code: 'C', dias: 20 })];
    const p = planearRecordatorios(cuentas, { ...POL, topeDia: 3 }, new Map(), hoy, 1);
    expect(p.mandar.map((m) => m.cliente_code)).toEqual(['B', 'C']);
    expect(p.omitidos.tope).toBe(1);
    expect(planearRecordatorios(cuentas, { ...POL, topeDia: 3 }, new Map(), hoy, 5).mandar).toEqual([]);
  });
  it('en ensayo sale al buzón interno, y se guarda el correo del cliente', () => {
    const p = planearRecordatorios([C({})], { ...POL, ensayoA: 'credito@megadulces.com.mx' }, new Map(), hoy, 0);
    expect(p.mandar[0]).toMatchObject({ para: ['credito@megadulces.com.mx'], correos_cliente: ['cli@correo.com'], ensayo: true });
  });
});

describe('[CAU.5] el texto del correo', () => {
  it('dice cuánto, desde cuándo y la referencia, en texto y en HTML', () => {
    const m = mensajeRecordatorio({ nombre: 'CLIENTE <PRUEBA>', cliente_code: 'C3040', vencido: 7393.85, dias: 92, referencia: 'MD06C3040' });
    expect(m.asunto).toBe('Su estado de cuenta: saldo vencido de $7,393.85');
    expect(m.texto).toContain('92 días de atraso');
    expect(m.texto).toContain('escriba en la referencia o el concepto: MD06C3040');
    expect(m.html).toContain('<b style="font-family:monospace;font-size:1.15em">MD06C3040</b>');
    expect(m.html).toContain('CLIENTE &lt;PRUEBA&gt;');
    expect(m.html).not.toContain('<PRUEBA>');
  });
  it('sin referencia no inventa una, y un día es «día»', () => {
    const m = mensajeRecordatorio({ nombre: 'X', cliente_code: 'AAAA 99', vencido: 10, dias: 1, referencia: null });
    expect(m.texto).not.toContain('referencia o el concepto');
    expect(m.texto).toContain('1 día de atraso');
  });
});
