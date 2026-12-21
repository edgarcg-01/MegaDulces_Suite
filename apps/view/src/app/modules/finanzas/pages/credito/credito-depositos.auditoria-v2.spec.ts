import { describe, expect, it } from 'vitest';
import { warehouseName, type DepositoCobro } from '@megadulces/contracts';
import {
  avisoDeCuenta, avisosDeCuentas, avisosNoMedido, etiquetaDe, explicacion, filtrar, notaDeAbono, opcionesSucursal, respuesta, resumir,
  sumar, tituloExport, universo,
} from './credito-depositos.shared';

/**
 * `[CAU.8.3]` Lo que corrigió la segunda auditoría de «Depósitos» (2026-12-21, v2). Archivo aparte para no tocar las pruebas que
 * ya estaban en `main`.
 */

const HOY = '2026-12-21';
const R = (monto: number, debil = false) => ({ cuenta: 'BBVA 6721', fecha: '2026-12-02', monto, concepto: null, pareo: debil ? 'importe-fecha' : 'motor-tes', debil, ligado_en: null });

function cobro(p: Partial<DepositoCobro> & { folio: string }): DepositoCobro {
  return {
    sucursal: '01', fecha: '2026-12-01', fecha_documento: '2026-12-01', dias: 20, cliente_code: 'C1', cliente_nombre: 'Cliente uno',
    vendedor_code: 'V1', vendedor_nombre: 'Vendedor uno', monto: 100, cuenta: '6721', cuenta_nombre: 'BBVA 6721',
    cuenta_bancos: 'BBVA 6721', libro_hasta: '2026-12-18', clase: 'en_banco', estado: 'en_banco', motivo: null, renglones: [R(100)], posibles: [],
    antes_del_rango: false, ...p,
  } as DepositoCobro;
}

const LISTA: DepositoCobro[] = [
  cobro({ folio: 'A', clase: 'falta_depositar', renglones: [], monto: 10 }),
  cobro({ folio: 'B', clase: 'falta_ligar', renglones: [], monto: 20, antes_del_rango: true, fecha: '2026-09-01' }),
  cobro({ folio: 'C', clase: 'no_se_sabe', motivo: 'banco_sin_cargar', renglones: [], sucursal: '06', monto: 30, cuenta_bancos: 'BB 3660' }),
  cobro({ folio: 'D', clase: 'no_se_sabe', motivo: 'banco_sin_cargar', renglones: [], sucursal: '01', monto: 40, cuenta_bancos: 'BB 3660' }),
  cobro({ folio: 'E' }),
  cobro({ folio: 'F', renglones: [R(100, true)] }),
];

describe('[CAU.8.3] auditoría v2: el titular contesta qué NO está en el banco (hallazgo 4)', () => {
  it('cuenta todo lo sin confirmar y de qué se compone, con lo de antes', () => {
    expect(respuesta(resumir(LISTA), '2026-10-22', HOY))
      .toBe('4 cobros sin confirmar en el banco, $100.00 con impuestos: falta depositar 1, falta ligar 1, todavía no se sabe 2. 1 es de antes del 22 oct.');
  });

  it('CONTROL: «sin confirmar» + «en el banco» da el total', () => {
    const r = resumir(LISTA);
    expect(r.sin_confirmar.cobros + r.en_banco.cobros).toBe(r.total.cobros);
    expect(sumar(LISTA.filter((c) => c.clase !== 'en_banco')).monto).toBe(r.sin_confirmar.monto);
  });

  it('todo en el banco, pero con probables: lo dice', () => {
    expect(respuesta(resumir([cobro({ folio: 'E' })]), '2026-10-22', HOY)).toBe('Todos los cobros de estas fechas ya están en el banco.');
    expect(respuesta(resumir([cobro({ folio: 'F', renglones: [R(100, true)] })]), '2026-10-22', HOY)).toContain('es probable, no seguro');
    expect(respuesta(resumir([]), '2026-10-22', HOY)).toBe('No hay cobros de crédito en estas fechas.');
  });
});

describe('[CAU.8.3] auditoría v2: el pareo débil se dice «probable» (hallazgo 1)', () => {
  it('la etiqueta, la explicación y la cuenta de probables', () => {
    expect(etiquetaDe(LISTA[5])).toBe('En el banco, probable');
    expect(etiquetaDe(LISTA[4])).toBe('En el banco');
    expect(explicacion(LISTA[5], HOY)).toContain('pase débil');
    expect(resumir(LISTA).probables).toBe(1);
  });
});

describe('[CAU.8.3] auditoría v2: el aviso de la cuenta sigue a la sucursal y se recorre (hallazgo 5)', () => {
  const cuentas = [{ cuenta_bancos: 'BB 3660', libro_hasta: '2026-08-31', dias_habiles: 80, sucursales: ['01', '06'], sin_revisar: { cobros: 2, monto: 70 } }];

  it('con todas las sucursales cuenta los dos; con una, sólo el suyo; si no tiene, no avisa', () => {
    expect(avisosDeCuentas(cuentas, LISTA)[0].sin_revisar).toEqual({ cobros: 2, monto: 70 });
    const s06 = avisosDeCuentas(cuentas, filtrar(LISTA, { clase: 'todos', sucursal: '06' }));
    expect(s06[0]).toMatchObject({ sucursales: ['06'], sin_revisar: { cobros: 1, monto: 30 } });
    expect(avisoDeCuenta(s06[0], 'BAJIO 3660', HOY)).toContain(warehouseName('06'));
    expect(avisosDeCuentas(cuentas, [cobro({ folio: 'E' })])).toEqual([]);
  });
});

describe('[CAU.8.3] auditoría v2: el número junto a la sucursal es el de la tarjeta elegida (hallazgo 6)', () => {
  it('con «Todavía no se sabe» cuenta esa clase; con «todos», todos los cobros', () => {
    expect(opcionesSucursal(LISTA, 'no_se_sabe').find((o) => o.value === '06')?.count).toBe(1);
    expect(opcionesSucursal(LISTA, 'todos')[0].count).toBe(6);
    expect(opcionesSucursal(LISTA, 'en_banco').find((o) => o.value === '01')?.count).toBe(2);
  });
});

describe('[CAU.8.3] auditoría v2: textos que afirmaban de más (hallazgos 8, 11 y 12)', () => {
  const resp = { desde: '2026-10-22', hasta: HOY, hoy: HOY, conciliacion_desde: '2026-08-01' };

  it('el universo dice «crédito» y «no confirmados», no «siguen sin estar»', () => {
    const u = universo(resp, null);
    expect(u).toContain('Cobros de crédito');
    expect(u).toContain('todavía no están confirmados en el banco');
  });

  it('el título del Excel no promete lo de antes en «En el banco» y lleva la búsqueda', () => {
    expect(tituloExport('En el banco', 'en_banco', '', resp)).not.toContain('de antes');
    expect(tituloExport('Falta depositar', 'falta_depositar', ' juan ', resp)).toContain('búsqueda «juan»');
    expect(tituloExport('Falta depositar', 'falta_depositar', '', resp)).toContain('de antes (desde el 1 ago)');
  });

  it('un abono mayor que el cobro lo dice; un abono igual, nada', () => {
    expect(notaDeAbono(cobro({ folio: 'X', monto: 100, renglones: [R(3000)] }), { monto: 3000, debil: false })).toContain('trae también otros cobros');
    expect(notaDeAbono(cobro({ folio: 'X', monto: 100 }), { monto: 100, debil: false })).toBeNull();
  });

  it('una lectura que falló se dice; sin fallas, nada', () => {
    expect(avisosNoMedido(['vendedores', 'posibles'])).toHaveLength(2);
    expect(avisosNoMedido([])).toEqual([]);
  });

  it('«En otra cuenta» dice a qué clase de cuenta entró', () => {
    expect(explicacion(cobro({ folio: 'O', clase: 'otro', estado: 'en_caja_general', renglones: [] }), HOY)).toContain('Caja General');
    expect(explicacion(cobro({ folio: 'O', clase: 'otro', estado: 'puente', renglones: [] }), HOY)).toContain('cuenta puente');
  });
});
