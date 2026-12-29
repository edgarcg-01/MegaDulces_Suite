import { validarRecibido } from '@megadulces/contracts';
import {
  anotarMes, armarPedido, cajasARegistrar, finDeMes, mesEnEtiqueta, nuevoEnCurso, quitarUltimaCaja, sumarCaja,
  textoCaja, textoRecibido, vaPorKilo, type ProductoEnCurso,
} from './recibir-oc';

const LLAVE = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const paleta = (o: Partial<ProductoEnCurso> = {}): ProductoEnCurso => ({
  ...nuevoEnCurso({
    sku: 'PQ1', nombre: 'Paleta de cajeta', caja: { unidad: 'CJA', uxc: 40 }, unidad_base: 'PZA', unidad_pedida: 'CJA',
    fuera_de_oc: false, liga_pendiente: false, codigo: '7509990011331',
  }, LLAVE),
  ...o,
});
const conCajas = (n: number, p = paleta()): ProductoEnCurso => Array.from({ length: n }).reduce<ProductoEnCurso>((a) => sumarCaja(a), p);

describe('finDeMes — el empaque dice el mes; se guarda su último día', () => {
  it('agosto, febrero bisiesto y febrero normal', () => {
    expect(finDeMes('2027-08')).toBe('2027-08-31');
    expect(finDeMes('2028-02')).toBe('2028-02-29');
    expect(finDeMes('2027-02')).toBe('2027-02-28');
    expect(finDeMes('2027-04')).toBe('2027-04-30');
  });
  it('lo que no es un mes no se adivina', () => {
    expect(finDeMes('2027-13')).toBeNull();
    expect(finDeMes('08/2027')).toBeNull();
    expect(finDeMes('')).toBeNull();
  });
  it('y la etiqueta lo vuelve a decir como el empaque', () => {
    expect(mesEnEtiqueta('2027-08')).toBe('AGO 27');
    expect(mesEnEtiqueta(null)).toBeNull();
  });
});

describe('la caducidad por caja (DR18, DR19)', () => {
  it('la primera caja espera su caducidad; al anotarla, la siguiente ya la trae propuesta', () => {
    let p = sumarCaja(paleta());
    expect(p.cajas[0].mes).toBeUndefined();
    p = anotarMes(p, '2027-08');
    expect(p.cajas[0].mes).toBe('2027-08');
    p = sumarCaja(p);
    expect(p.cajas[1].mes).toBe('2027-08');
  });
  it('otra caducidad cambia sólo esa caja, y desde ahí se propone la nueva', () => {
    let p = anotarMes(conCajas(3), '2027-08');
    p = anotarMes(p, '2027-11', 2);
    expect(p.cajas.map((c) => c.mes)).toEqual(['2027-08', '2027-08', '2027-11']);
    expect(sumarCaja(p).cajas[3].mes).toBe('2027-11');
  });
  it('«no trae caducidad» es una respuesta (null), no un hueco', () => {
    const r = armarPedido(anotarMes(conCajas(2), null), '00');
    expect(r.ok && r.pedido.cajas.every((c) => c.caducidad === null)).toBe(true);
  });
  it('quitar la última caja deshace un disparo de más', () => {
    expect(quitarUltimaCaja(conCajas(3)).cajas).toHaveLength(2);
  });
});

describe('armarPedido — lo que se manda al guardar', () => {
  it('3 cajas escaneadas: consecutivos 1..3, el último día del mes, escaneado y la llave del envío', () => {
    const r = armarPedido(anotarMes(conCajas(3), '2027-08'), '00');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pedido).toMatchObject({ request_key: LLAVE, sucursal: '00', sku: 'PQ1', conteo: 'escaneado', codigo_escaneado: '7509990011331' });
    expect(r.pedido.cajas).toEqual([1, 2, 3].map((n) => ({ consecutivo: n, caducidad: '2027-08-31' })));
    expect(validarRecibido(r.pedido)).toBeNull();
  });
  it('⛔ sin la caducidad de una caja no se guarda', () => {
    const r = armarPedido(conCajas(2), '00');
    expect(r).toEqual({ ok: false, motivo: 'Anota la caducidad de la caja.' });
  });
  it('⭐ el total tecleado completa con la caducidad propuesta (DR12)', () => {
    let p = anotarMes(conCajas(2), '2027-08');
    p = { ...p, totalTecleado: 48 };
    expect(cajasARegistrar(p)).toBe(48);
    const r = armarPedido(p, '00');
    expect(r.ok && r.pedido.conteo).toBe('tecleado');
    expect(r.ok && r.pedido.cajas.length).toBe(48);
    expect(r.ok && r.pedido.cajas.every((c, i) => c.consecutivo === i + 1 && c.caducidad === '2027-08-31')).toBe(true);
  });
  it('⭐ el total se teclea también con 10 cajas o menos (DR12, cambiada el 2026-12-26)', () => {
    for (const n of [2, 5, 10, 11]) {
      const r = armarPedido({ ...anotarMes(conCajas(1), '2027-08'), totalTecleado: n }, '00');
      expect(r.ok && [r.pedido.conteo, r.pedido.cajas.length]).toEqual(['tecleado', n]);
    }
  });
  it('⛔ sin escribir el total, o menor que lo ya escaneado, no se guarda', () => {
    const p = anotarMes(conCajas(3), '2027-08');
    expect(armarPedido({ ...p, totalTecleado: 0 }, '00')).toEqual({ ok: false, motivo: 'Escribe el total de cajas.' });
    expect(armarPedido({ ...p, totalTecleado: 2 }, '00')).toEqual({ ok: false, motivo: 'Ya escaneaste 3 cajas: el total las incluye y no puede ser menor.' });
    const igual = armarPedido({ ...p, totalTecleado: 3 }, '00'); // CONTROL: el mismo número sí
    expect(igual.ok && igual.pedido.cajas.length).toBe(3);
  });
  it('⛔ la MISMA llave en cada reintento (repetir no duplica)', () => {
    const p = anotarMes(conCajas(1), '2027-08');
    const a = armarPedido(p, '00');
    const b = armarPedido(p, '00');
    expect(a.ok && b.ok && a.pedido.request_key === b.pedido.request_key).toBe(true);
  });
  it('⭐ por kilo: 12,5 se manda 12.5 (el Andén de antes guardaba 125)', () => {
    const p = paleta({ caja: null, unidad_base: 'KG', unidad_pedida: 'KG', kilos: '12,5' });
    expect(vaPorKilo(p)).toBe(true);
    const r = armarPedido(p, '00');
    expect(r.ok && r.pedido.kilos).toBe(12.5);
    expect(r.ok && r.pedido.cajas).toEqual([]);
  });
  it('⛔ kilos ambiguos o vacíos no se mandan', () => {
    expect(armarPedido(paleta({ unidad_base: 'KG', kilos: '1,250' }), '00').ok).toBe(false);
    expect(armarPedido(paleta({ unidad_base: 'KG', kilos: '' }), '00').ok).toBe(false);
  });
  it('⛔ nada escaneado ni tecleado: no hay qué guardar', () => {
    expect(armarPedido(paleta(), '00').ok).toBe(false);
  });
  it('piezas sueltas sin cajas sí se guardan', () => {
    const r = armarPedido(paleta({ sueltas: 24 }), '00');
    expect(r.ok && r.pedido.sueltas).toBe(24);
  });
});

describe('los textos', () => {
  it('lo recibido de un producto, en palabras; nada es null (la pantalla pinta «—»)', () => {
    expect(textoRecibido({ cajas_recibidas: 1, kilos_recibidos: null })).toBe('1 caja');
    expect(textoRecibido({ cajas_recibidas: 3, kilos_recibidos: null })).toBe('3 cajas');
    expect(textoRecibido({ cajas_recibidas: 0, kilos_recibidos: 12.5 })).toBe('12.5 kg');
    expect(textoRecibido({ cajas_recibidas: 0, kilos_recibidos: null })).toBeNull();
  });
  it('la caja con la unidad del vocabulario', () => {
    expect(textoCaja({ unidad: 'CJA', uxc: 40 }, 'PZA')).toBe('Caja de 40 pz');
    expect(textoCaja(null, 'PZA')).toBeNull();
  });
});
