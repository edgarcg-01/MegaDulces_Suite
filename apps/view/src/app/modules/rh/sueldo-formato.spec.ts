/** `[NE.4.4]` Formato del sueldo pactado. ⛔ Importes inventados: el repo es público. */
import { aCampo, aCentavos, leerFormulario, lecturaDeSueldos, pesos } from './sueldo-formato';

describe('[NE.4.4] sueldo-formato', () => {
  it('centavos a pesos, y lo que no es número se declara', () => {
    expect(pesos('250050')).toBe('$2,500.50');
    expect(pesos('7')).toBe('$0.07');
    expect(pesos(null)).toBe('sin dato');
    expect(pesos('abc')).toBe('sin dato');
  });

  it('lo tecleado a centavos: liberal con la forma, estricto con el significado', () => {
    expect(aCentavos('2,500')).toBe('250000');
    expect(aCentavos('$ 2500.5')).toBe('250050');
    expect(aCentavos('2500.05')).toBe('250005');
    expect(aCentavos('2500.555')).toBeNull();
    expect(aCentavos('-5')).toBeNull();
    expect(aCentavos('dos mil')).toBeNull();
    expect(aCampo('250050')).toBe('2500.50');
  });

  it('el formulario: el semanal es obligatorio y mayor que cero; el desglose vacío es cero', () => {
    const f = { weeklyPayMinor: '2500', baseMinor: '', pantryMinor: '100.25', punctualityMinor: '', attendanceMinor: '' };
    expect(leerFormulario(f)).toEqual({ ok: true, importes: { weeklyPayMinor: '250000', baseMinor: '0', pantryMinor: '10025', punctualityMinor: '0', attendanceMinor: '0' } });
    expect(leerFormulario({ ...f, weeklyPayMinor: '0' })).toEqual({ ok: false, rotulo: 'Pactado a la semana' });
    expect(leerFormulario({ ...f, pantryMinor: '1.234' })).toEqual({ ok: false, rotulo: 'Despensa' });
  });

  it('la frase de arriba distingue «sin carga» de «sin persona»', () => {
    const d = (conSueldo: number, sinPersona: number) => ({ al: '2030-01-01', vigentes: [], sinPersona: [], resumen: { conSueldo, sinPersona, semanalMinor: '0' } });
    expect(lecturaDeSueldos(d(0, 0))).toMatch(/esperan la carga única/);
    expect(lecturaDeSueldos(d(3, 0))).toBe('3 personas tienen sueldo vigente.');
    expect(lecturaDeSueldos(d(1, 2))).toBe('1 persona tiene sueldo vigente; 2 sueldos del Access esperan su persona en la Suite.');
  });
});
