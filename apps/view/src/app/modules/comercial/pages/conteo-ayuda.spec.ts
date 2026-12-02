/**
 * `[ICR.Z1.16]` Ayuda automática por niveles, en la pantalla del contador: los textos EXACTOS de la
 * decisión 22 y las reglas de quién cuenta cada nivel.
 */
import {
  avisoALaDuena, avisosNuevos, duenoAjenoDelNivel, listaDeNiveles, llaveDelAviso, mensajeDeRechazoDeNivel,
  primerPasoDeAyuda, rangoDeNiveles, repartoDeLaAyuda, sinVisitarMios, textoDeAyuda, textoDeMiParte,
  textoNivelDeOtro, tiraConDuenos, TEXTO_RECONTADOR, type AyudaDeLaCola, type NivelDeAyuda, type RepartoDeLaCola,
} from './conteo-ayuda';
import { clasificarFalloDeCaptura } from '../../../core/services/cola-de-captura.fallo';

const n = (i: number): NivelDeAyuda => ({ bin_id: `b${i}`, code: `TC06${i}`, nivel: i });
const ayuda: AyudaDeLaCola = {
  aisle_id: 'R', code: 'TC06', pass: 1,
  mis_niveles: [n(5), n(4)],
  dueno: { user_id: 'laura', nombre: 'Laura' },
  niveles_del_dueno: [n(1), n(2), n(3)],
  desde: '2026-12-02T10:00:00Z',
};
const reparto: RepartoDeLaCola = {
  partido: true, mis_niveles: ['b1', 'b2', 'b3'],
  otros: [{ user_id: 'pedro', nombre: 'Pedro', niveles: [n(4), n(5)], desde: '2026-12-02T10:00:00Z', cerrado: false }],
};

describe('[ICR.Z1.16] los textos exactos de la decisión 22', () => {
  it('quien ayuda: «Ayuda en TC06: niveles 4 y 5 (Laura cuenta del 1 al 3)» y a dónde ir primero', () => {
    expect(textoDeAyuda(ayuda)).toBe('Ayuda en TC06: niveles 4 y 5 (Laura cuenta del 1 al 3)');
    expect(primerPasoDeAyuda(ayuda)).toBe('Ve al anaquel TC06 y escanea la etiqueta del nivel 4');
  });
  it('la dueña: «Te ayuda Pedro con los niveles 4 y 5»; con uno solo, «con el nivel 5»', () => {
    expect(avisoALaDuena(reparto.otros[0])).toBe('Te ayuda Pedro con los niveles 4 y 5');
    expect(avisoALaDuena({ nombre: 'Pedro', niveles: [n(5)] })).toBe('Te ayuda Pedro con el nivel 5');
  });
  it('el nivel de otro: «Ese nivel lo cuenta Pedro»; recontador con el texto literal', () => {
    expect(textoNivelDeOtro('Pedro')).toBe('Ese nivel lo cuenta Pedro');
    expect(textoNivelDeOtro(null)).toBe('Ese nivel lo cuenta otra persona');
    expect(TEXTO_RECONTADOR).toBe('Ya no quedan anaqueles por repartir: ve con tu supervisor por la lista de recuento');
  });
  it('listas y rangos en palabras del piso', () => {
    expect(listaDeNiveles([n(5)])).toBe('nivel 5');
    expect(listaDeNiveles([n(5), n(3), n(4)])).toBe('niveles 3, 4 y 5');
    expect(rangoDeNiveles([n(1)])).toBe('el 1');
    expect(rangoDeNiveles([n(1), n(2)])).toBe('el 1 y el 2');
    expect(rangoDeNiveles([n(3), n(1)])).toBe('los niveles 1 y 3');
    expect(rangoDeNiveles([n(1), n(2), n(3), n(4)])).toBe('del 1 al 4');
    // Sin lo del dueño, sin paréntesis (no se inventa).
    expect(textoDeAyuda({ ...ayuda, niveles_del_dueno: [] })).toBe('Ayuda en TC06: niveles 4 y 5');
  });
  it('«Terminé» con el anaquel compartido dice quién sigue', () => {
    expect(textoDeMiParte({ aisle_id: 'R', pass: 1, niveles: { total: 2, contados: 1, vacios: 1 }, paso_a: null, sigue_contando: [{ user_id: 'laura', nombre: 'Laura', niveles: [n(1), n(2), n(3)] }] }, 'TC06'))
      .toBe('Cerraste tus niveles de TC06. Laura sigue con los niveles 1, 2 y 3.');
    expect(textoDeMiParte({ aisle_id: 'R', pass: 1, niveles: { total: 1, contados: 1, vacios: 0 }, paso_a: null, sigue_contando: [] }, 'TC06'))
      .toBe('Cerraste tus niveles de TC06.');
  });
});

describe('[ICR.Z1.16] cada nivel tiene UN dueño', () => {
  it('el teléfono sabe antes de mandar que el nivel 4 es de Pedro; los míos y un anaquel sin partir, no', () => {
    expect(duenoAjenoDelNivel('b4', reparto)).toBe('Pedro');
    expect(duenoAjenoDelNivel('b2', reparto)).toBeNull();
    expect(duenoAjenoDelNivel('b4', { partido: false, mis_niveles: [], otros: [] })).toBeNull();
    expect(duenoAjenoDelNivel('b4', null)).toBeNull();
  });
  it('quien ayuda ve los niveles de la dueña como suyos de ella', () => {
    const r = repartoDeLaAyuda(ayuda);
    expect(duenoAjenoDelNivel('b1', r)).toBe('Laura');
    expect(duenoAjenoDelNivel('b5', r)).toBeNull();
  });
  it('la tira dice de quién es cada nivel, y «Terminé» sólo pregunta por los míos', () => {
    const tira = [1, 2, 3, 4, 5].map((i) => ({ bin_id: `b${i}`, estado: i === 1 ? 'contado' : 'pendiente' }));
    expect(tiraConDuenos(tira, reparto).map((x) => x.de_otro)).toEqual([null, null, null, 'Pedro', 'Pedro']);
    expect(sinVisitarMios(tira, reparto).map((x) => x.bin_id)).toEqual(['b2', 'b3']);
    // ⛔ CONTROL: sin reparto, pregunta por todos los pendientes (como hoy).
    expect(sinVisitarMios(tira, null).map((x) => x.bin_id)).toEqual(['b2', 'b3', 'b4', 'b5']);
  });
  it('el 409 del servidor se traduce con el nombre; otro código no es asunto de esta función', () => {
    expect(mensajeDeRechazoDeNivel({ error: { code: 'NIVEL_DE_OTRO', dueno: { nombre: 'Pedro' } } })).toBe('Ese nivel lo cuenta Pedro');
    expect(mensajeDeRechazoDeNivel({ error: { code: 'RACK_NO_ES_TUYO' } })).toBeNull();
    expect(mensajeDeRechazoDeNivel(null)).toBeNull();
  });
});

describe('[ICR.Z1.16] el aviso a la dueña sale UNA vez por reparto', () => {
  const rack = { aisle_id: 'R', pass: 1, reparto };
  it('nuevo la primera vez; visto, ya no; un reparto distinto se vuelve a anunciar', () => {
    const a = avisosNuevos(rack, new Set());
    expect(a.map((x) => x.texto)).toEqual(['Te ayuda Pedro con los niveles 4 y 5']);
    expect(avisosNuevos(rack, new Set([a[0].llave]))).toEqual([]);
    const otro = { ...rack, reparto: { ...reparto, otros: [{ ...reparto.otros[0], niveles: [n(5)] }] } };
    expect(avisosNuevos(otro, new Set([a[0].llave]))).toHaveLength(1);
    expect(llaveDelAviso('R', 1, reparto.otros[0])).toBe(a[0].llave);
  });
  it('quien ya cerró sus niveles no se anuncia; sin partir, nada', () => {
    expect(avisosNuevos({ ...rack, reparto: { ...reparto, otros: [{ ...reparto.otros[0], cerrado: true }] } }, new Set())).toEqual([]);
    expect(avisosNuevos({ aisle_id: 'R', pass: 1, reparto: null }, new Set())).toEqual([]);
  });
});

describe('[ICR.Z1.16] la captura que el servidor rechaza por NIVEL_DE_OTRO', () => {
  it('no se reintenta sola (como la segregación) y conserva el texto del servidor', () => {
    const r = clasificarFalloDeCaptura({ status: 409, error: { statusCode: 409, code: 'NIVEL_DE_OTRO', message: 'Ese nivel lo cuenta Pedro.' } });
    expect(r).toEqual({ destino: 'segregacion', motivo: 'Ese nivel lo cuenta Pedro.' });
  });
  it('⛔ CONTROL: otro 409 sin ese código sigue siendo «rechazado»', () => {
    expect(clasificarFalloDeCaptura({ status: 409, error: { statusCode: 409, code: 'RACK_NO_ES_TUYO', message: 'x' } }).destino).toBe('rechazado');
  });
});
