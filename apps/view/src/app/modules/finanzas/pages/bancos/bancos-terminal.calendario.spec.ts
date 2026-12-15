import type { CobrosTerminalKeplerDto, EscrituraCobroTerminalDto } from '@megadulces/contracts';
import { AVISO_CALENDARIO_DIAS, lineaDelCalendario, pruebaEnPalabras } from './bancos-terminal';

// `[CB.136.1]` La línea del calendario del banco en Cobros de tarjeta. El caso medido el 2026-12-14: el calendario
// declarado llega al 31/12, la mayoría de lo escrito en diciembre lo probó el calendario, y desde el 1/01 la Suite
// iba a volver a probar sólo con el banco y el POS sin que la pantalla dijera nada.

const esc = (estado: EscrituraCobroTerminalDto['estado'], prueba?: EscrituraCobroTerminalDto['prueba']) =>
  ({ estado, ...(prueba ? { prueba } : {}) }) as EscrituraCobroTerminalDto;
const dto = (calendario: CobrosTerminalKeplerDto['calendario'], escrituras: EscrituraCobroTerminalDto[] = []) =>
  ({ calendario, escrituras }) as unknown as CobrosTerminalKeplerDto;
const CAL = { desde: '2026-10-11', hasta: '2026-12-31', inhabiles: ['2026-12-12', '2026-12-25'], sucursales: ['05', '07'] };
const ESCRITOS = [esc('escrito', 'calendario'), esc('escrito', 'calendario'), esc('escrito', 'combinacion'), esc('cedido', 'calendario')];

describe('[CB.136.1] la línea del calendario del banco', () => {
  it('⭐ a menos de tres semanas del fin, avisa y pide los inhábiles del año siguiente', () => {
    const l = lineaDelCalendario(dto(CAL, ESCRITOS), '2026-12-14');
    expect(l?.aviso).toBe(true);
    expect(l?.texto).toContain('31/12/26');
    expect(l?.texto).toContain('2027');
    expect(l?.texto).toContain('prueba 2 de 3 cobros escritos');
  });
  it('⭐ ya vencido, dice que se prueba sólo con el banco y el POS', () => {
    const l = lineaDelCalendario(dto(CAL, ESCRITOS), '2027-01-02');
    expect(l?.aviso).toBe(true);
    expect(l?.texto).toContain('terminó el 31/12/26');
    expect(l?.texto).toContain('sólo con el banco y el POS');
  });
  it('CONTROL: lejos del fin no avisa y nombra las sucursales', () => {
    const l = lineaDelCalendario(dto(CAL, ESCRITOS), '2026-11-01');
    expect(l?.aviso).toBe(false);
    expect(l?.texto).not.toContain('05');
    expect(l?.texto).toContain('prueba 2 de 3');
  });
  it('el borde: el día exacto del umbral avisa, el anterior no', () => {
    expect(lineaDelCalendario(dto(CAL), '2026-12-10')?.aviso).toBe(true); // 21 días
    expect(AVISO_CALENDARIO_DIAS).toBe(21);
    expect(lineaDelCalendario(dto(CAL), '2026-12-09')?.aviso).toBe(false);
  });
  it('⛔ sin calendario declarado y con la regla encendida, avisa', () => {
    const l = lineaDelCalendario(dto({ desde: null, hasta: null, inhabiles: [], sucursales: ['05'] }), '2026-12-14');
    expect(l?.aviso).toBe(true);
    expect(l?.texto).toContain('sólo con el banco y el POS');
  });
  it('sin ninguna sucursal encendida no avisa', () => {
    expect(lineaDelCalendario(dto({ ...CAL, sucursales: [] }), '2026-12-14')?.aviso).toBe(false);
  });
  it('⛔ si el servidor no mandó el calendario, no se dice nada', () => {
    expect(lineaDelCalendario(dto(undefined), '2026-12-14')).toBeNull();
  });
  it('sin la prueba de cada cobro no inventa la cuenta', () => {
    const l = lineaDelCalendario(dto(CAL, [esc('escrito'), esc('escrito')]), '2026-12-14');
    expect(l?.texto).not.toContain('de 0');
    expect(l?.texto).not.toContain('prueba');
  });
});

describe('[CB.136.1] con qué se probó un cobro, en palabras', () => {
  it('calendario, combinación o nada', () => {
    expect(pruebaEnPalabras(esc('escrito', 'calendario'))).toBe('el calendario del banco');
    expect(pruebaEnPalabras(esc('escrito', 'combinacion'))).toBe('el banco y el POS al centavo');
    expect(pruebaEnPalabras(esc('escrito'))).toBeNull();
  });
});
