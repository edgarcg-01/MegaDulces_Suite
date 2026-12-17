import { cuadrarLibro, type PersonaDelLibro } from './libro-del-ahorrador';

/**
 * `[CAH.1.1b]` R1 — El cuadre del libro con envíos al fondo. Sin contarlos, el primer envío dejaba
 * la suma cero en «no aplica» o, peor, en rojo: el fondo ya no es sólo lo que se le debe.
 */
const persona = (o: Partial<PersonaDelLibro> = {}): PersonaDelLibro => ({
  employeeCode: '0123', nombre: 'Persona', ahorroEnCuenta: 20_000n, prestamoEnCuenta: 0n,
  ahorroEnAsientos: 20_000n, prestamoEnAsientos: 0n, enRecibo: 20_000n, semanas: 1, ultimaSemana: '2026-01-03', ...o,
});

describe('[CAH.1.1b] el cuadre del libro con envíos al fondo', () => {
  it('con el envío registrado, la suma cero sigue cuadrando y lo retenido sin enviar baja', () => {
    // Se retuvieron 200 y se enviaron 200: el fondo queda en cero.
    const r = cuadrarLibro([persona()], 0n, 0, 20_000n);
    expect(r.controles.sumaCero.cuadra).toBe(true);
    expect(r.retenidoNoEnviado).toBe(0n);
    expect(r.enviadoAlFondo).toBe(20_000n);
  });

  it('envío parcial: lo que falta por enviar es lo retenido menos lo enviado', () => {
    const r = cuadrarLibro([persona(), persona({ employeeCode: '0456' })], -20_000n, 0, 20_000n);
    expect(r.controles.sumaCero.cuadra).toBe(true);
    expect(r.retenidoNoEnviado).toBe(20_000n);
  });

  it('⛔ si el fondo dice otra cosa que personas menos enviado, NO cuadra', () => {
    const r = cuadrarLibro([persona()], 0n, 0, 15_000n);
    expect(r.controles.sumaCero).toMatchObject({ cuadra: false, diferencia: 5_000n });
  });

  it('sin envíos, se comporta como antes', () => {
    expect(cuadrarLibro([persona()], -20_000n, 0).enviadoAlFondo).toBe(0n);
    expect(cuadrarLibro([persona()], -20_000n, 0).controles.sumaCero.cuadra).toBe(true);
  });
});
