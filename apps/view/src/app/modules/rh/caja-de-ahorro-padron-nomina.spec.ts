import { cuotaPropuestaPara, personasParaInscribir } from './caja-de-ahorro-padron-formato';
import type { PadronDelFondoHttp, PorInscribirHttp } from '@megadulces/contracts';

/**
 * `[CAH.1.0e]` — Inscribirse parte de la lista de nómina (Edgar, 2026-12-23). Lo que se prueba es lo
 * que se puede equivocar sin que se note mirando: de quién se escoge y qué cuota se propone.
 */
const padron = (p: Partial<PadronDelFondoHttp> = {}): PadronDelFondoHttp => ({
  socios: [], activos: 0, suspendidos: 0, dadosDeBaja: 0, descuentanSinSerSocios: 0,
  ventana: null, porInscribir: [], ...p,
});
function pendiente(p: Partial<PorInscribirHttp> = {}): PorInscribirHttp {
  return { employeeCode: '1200', nombre: 'Rosa Gil', ultimaSemana: '2026-12-11', ultimoDescuentoMinor: '20000', ...p };
}

describe('[CAH.1.0e] de quién se escoge al inscribir', () => {
  it('⭐⭐ ofrece la nómina vigente que no es socia, no sólo a quien ya trae descuento', () => {
    const p = padron({
      porInscribir: [pendiente({ employeeCode: '1200', nombre: 'Rosa Gil' })],
      nominaSinInscribir: [
        { employeeCode: '1200', nombre: 'Rosa Gil' },
        { employeeCode: '3400', nombre: 'Ana Ruiz' },     // nueva: todavía sin descuento
      ],
    });
    expect(personasParaInscribir(p).map((x) => x.employeeCode)).toEqual(['3400', '1200']);
  });

  it('por nombre, y sin repetir a nadie aunque la lista llegue con una clave dos veces', () => {
    const p = padron({
      nominaSinInscribir: [
        { employeeCode: '9', nombre: 'Zoila Mar' },
        { employeeCode: '5', nombre: 'Ángel Paz' },
        { employeeCode: '9', nombre: 'Zoila Mar' },
      ],
    });
    expect(personasParaInscribir(p)).toEqual([
      { employeeCode: '5', nombre: 'Ángel Paz' },
      { employeeCode: '9', nombre: 'Zoila Mar' },
    ]);
  });

  it('⛔ con una API anterior, que no manda la nómina, ofrece al menos a quien ya trae descuento', () => {
    const p = padron({ porInscribir: [pendiente({ employeeCode: '77', nombre: 'Luis Soto' })] });
    expect(personasParaInscribir(p)).toEqual([{ employeeCode: '77', nombre: 'Luis Soto' }]);
  });

  it('⛔ una lista de nómina VACÍA no se rellena con los del recibo: vacía es «toda la nómina ya está inscrita»', () => {
    const p = padron({ porInscribir: [pendiente()], nominaSinInscribir: [] });
    expect(personasParaInscribir(p)).toEqual([]);
  });

  it('sin padrón leído, no ofrece a nadie', () => {
    expect(personasParaInscribir(null)).toEqual([]);
  });
});

describe('[CAH.1.0e] la cuota que se propone al escoger', () => {
  const p = padron({
    porInscribir: [pendiente({ employeeCode: '1200', ultimoDescuentoMinor: '25050' })],
    nominaSinInscribir: [{ employeeCode: '1200', nombre: 'Rosa Gil' }, { employeeCode: '3400', nombre: 'Ana Ruiz' }],
  });

  it('⭐ a quien ya ahorra se le propone su último descuento, en pesos listos para el campo', () => {
    expect(cuotaPropuestaPara('1200', p)).toBe('250.50');
  });

  it('⛔ a quien es nueva no se le inventa cuota: la dice su inscripción', () => {
    expect(cuotaPropuestaPara('3400', p)).toBe('');
  });

  it('un descuento que no se lee en centavos no se propone', () => {
    const q = padron({ porInscribir: [pendiente({ employeeCode: '1200', ultimoDescuentoMinor: null })] });
    expect(cuotaPropuestaPara('1200', q)).toBe('');
  });
});
