/**
 * `[PDV.SEG]` Los arreglos de la prueba de romper y de la auditoría de fraude (2026-12-17) que viven en funciones puras.
 * Lo que vive en la pantalla (F4 en los 15 s, el turno leído del libro al cobrar) se mira en la caja de práctica.
 */
import { esCorreccionInmediata, leerComando, VENTANA_CORRECCION_MS } from './caja-motor';
import { errorReferencia, formaPorTecla } from './caja-libro/formas-de-pago';
import { actoGavetaAbierta } from './caja-libro/actos-caja';
import { textoDelActo, totalExcepciones } from './caja-libro/excepciones-caja.service';

describe('[PDV.SEG] la corrección sin supervisor alcanza sólo para lo recién escaneado', () => {
  it('con lo escaneado pendiente, dentro de los 15 s, se corrige sin supervisor', () => {
    expect(esCorreccionInmediata({ indice: 0, en: 1000, pendiente: 2 }, 0, 1000 + VENTANA_CORRECCION_MS - 1)).toBe(true);
  });
  it('NEGATIVA: agotado lo escaneado (pendiente 0) ya pide supervisor, aunque sigan los 15 s', () => {
    expect(esCorreccionInmediata({ indice: 0, en: 1000, pendiente: 0 }, 0, 1001)).toBe(false);
  });
  it('NEGATIVA: otro renglón, o pasados los 15 s, pide supervisor', () => {
    expect(esCorreccionInmediata({ indice: 0, en: 1000, pendiente: 3 }, 1, 1001)).toBe(false);
    expect(esCorreccionInmediata({ indice: 0, en: 1000, pendiente: 3 }, 0, 1000 + VENTANA_CORRECCION_MS)).toBe(false);
  });
});

describe('[PDV.SEG] «1,000» antes del código', () => {
  it('se marca para preguntar; «1,884» a granel sigue siendo un peso', () => {
    expect(leerComando('1,000*33061')).toMatchObject({ cantidad: 1, comaDeMiles: '1,000' });
    expect(leerComando('1,884*17083')).toMatchObject({ cantidad: 1.884, comaDeMiles: '1,884' });
    expect(leerComando('2*33061')).not.toHaveProperty('comaDeMiles');
  });
});

describe('[PDV.SEG] la referencia del comprobante', () => {
  const debito = formaPorTecla('F3')!;
  it('NEGATIVA: un signo repetido o sin números no se acepta', () => {
    for (const r of ['0000', '----', 'AAAA', '1111-1111', 'ABCD']) expect(errorReferencia(debito, r), r).not.toBeNull();
  });
  it('una autorización o clave de rastreo real sí', () => {
    for (const r of ['012345', '4A7B21', 'BNET0123456789ABCDEF-01']) expect(errorReferencia(debito, r), r).toBeNull();
  });
});

describe('[PDV.SEG] S2 la gaveta abierta para un retiro o un corte', () => {
  it('la orden se anota con `orden: true`; la que ve el sensor, sin ella', () => {
    expect(actoGavetaAbierta('ANA', 'retiro', true).payload).toEqual({ practica: true, motivo: 'retiro', orden: true });
    expect(actoGavetaAbierta('ANA', 'retiro').payload).toEqual({ practica: true, motivo: 'retiro' });
  });
  it('la encargada lee qué fue, con palabras, y cuenta en el total', () => {
    const x = { warehouse_code: '04', actor: 'ANA', practica: true, kind: 'gaveta_abierta' as const, occurred_at: '2026-12-18T10:00:00Z',
      folio: null, accion: null, correccion_inmediata: false, producto: null, importe_con_impuestos: null };
    expect(textoDelActo({ ...x, motivo: 'retiro' })).toBe('Abrió la gaveta para un retiro y no lo hizo');
    expect(textoDelActo({ ...x, motivo: 'arqueo' })).toBe('Abrió la gaveta para el corte y no lo entregó');
    expect(textoDelActo({ ...x, motivo: null })).toBe('Abrió la gaveta a mano, sin cobrar ni retirar');
    const c = { warehouse_code: '04', actor: 'ANA', nombre: null, practica: true, tickets: 0, vendido_con_impuestos: 0,
      renglones_quitados: 0, quitado_con_impuestos: 0, correcciones_inmediatas: 0, tickets_cancelados: 0, cancelado_con_impuestos: 0,
      gaveta_aperturas: 0, gaveta_sin_orden: 0, retiros: 0, retirado: 0, ultimo_evento: '2026-12-18T10:00:00Z' };
    expect(totalExcepciones({ ...c, gaveta_sin_acto: 2 })).toBe(2);
    expect(totalExcepciones(c)).toBe(0);
  });
});
