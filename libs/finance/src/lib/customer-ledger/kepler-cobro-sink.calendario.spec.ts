import { calendarioDeTerminalEncendido } from './kepler-cobro-sink.adapter';

/** `[CB.102.3]` El interruptor de la regla de calendario del detector, por sucursal: apagado salvo «encendida» exacto. */
describe('[CB.102.3] calendarioDeTerminalEncendido', () => {
  it('sólo «encendida», y sólo en su sucursal', () => {
    expect(calendarioDeTerminalEncendido('01', { KEPLER_COBRO_TERMINAL_CALENDARIO_01: 'encendida' }).ok).toBe(true);
    for (const v of [undefined, '', 'true', 'ENCENDIDA']) expect(calendarioDeTerminalEncendido('01', { KEPLER_COBRO_TERMINAL_CALENDARIO_01: v }).ok).toBe(false);
    expect(calendarioDeTerminalEncendido('06', { KEPLER_COBRO_TERMINAL_CALENDARIO_01: 'encendida' }).ok).toBe(false);
  });
  it('⛔ escribir encendido no enciende el calendario', () => {
    expect(calendarioDeTerminalEncendido('01', { KEPLER_COBRO_TERMINAL_ESCRITURA_01: 'encendida' }).ok).toBe(false);
  });
});
