/**
 * `[RE.101.2]` El RFC de ContPAQi como TERCERA llave del motor del expediente: se SUMA al leído y al de Kepler, nunca
 * los reemplaza. Casos con la forma de los medidos en prod el 2026-12-13 (RFC y folios SINTÉTICOS: el repo es público):
 *
 *  - Kepler trae OTRO RFC del proveedor y ContPAQi el bueno: el folio del papel liga EXACTO por RFC + folio, donde antes
 *    sólo había sugerencia por nombre e importe (o nada).
 *  - Kepler trae el bueno y ContPAQi uno viejo: sigue ligando igual (por eso se suma y no se reemplaza).
 *  - Sin RFC de ContPAQi, todo queda como antes.
 */
import {
  CfdiCandidato, LlavesLiga, candidatosPosibles, indexarCandidatos, ligarCfdi, proveedorEnContpaqi, rfcsDeLaEntrada,
} from './expediente-verdict';
import { desempate, ordenarCandidatas } from './emparejar-papel';
import { rfcComparable } from './receipt-match';

const RFC_BUENO = 'CTP990101AB2';   // con el que factura (el de ContPAQi)
const RFC_OTRO = 'KEP000101AA1';    // el que Kepler tiene capturado: de forma válida, pero no es el del emisor
const UUID = '6F2C1A9E-0B3D-4C55-9A10-7E21B44C0A01';

function cfdi(p: Partial<CfdiCandidato> = {}): CfdiCandidato {
  return {
    id: 'c1', uuid: UUID, serie: 'A', folio: '4471', fecha: '2026-12-10', fecha_timbrado: '2026-12-10',
    emisor_rfc: RFC_BUENO, emisor_nombre: 'ALIMENTOS SINTETICOS', emisor_regimen: '601',
    receptor_rfc: 'LOGL851014AQ5', receptor_regimen: '612', uso_cfdi: 'G01', metodo_pago: 'PPD', forma_pago: '99',
    moneda: 'MXN', tipo_cambio: 1, subtotal: 1234.56, descuento: 0, total: 1234.56,
    total_trasladados: 0, total_retenidos: 0, iva_trasladado: 0, ieps_trasladado: 0, ieps_por_cuota: false,
    lugar_expedicion: '58000', estatus_sat: 'desconocido', ...p,
  };
}

/** El papel: el folio se leyó; el RFC y el total no (lo común en las facturas que quedaban «por confirmar»). */
function llaves(p: Partial<LlavesLiga> = {}): LlavesLiga {
  return {
    uuidLeido: null, folioLeido: '4471', rfcLeido: null, totalLeido: null, fechaLeida: null,
    rfcKepler: RFC_OTRO, montoEntrada: 1234.56, fechaEntrada: '2026-12-10', asignadoId: null,
    nombreKepler: 'DULCES DE PRUEBA', ...p,
  };
}

describe('[RE.101.2] rfcsDeLaEntrada: los RFC con que el proveedor puede firmar', () => {
  it('suma leído, Kepler y ContPAQi; descarta lo que no tiene forma de RFC y no repite el mismo escrito distinto', () => {
    expect(rfcsDeLaEntrada({ rfcLeido: null, rfcKepler: RFC_OTRO, rfcContpaqi: RFC_BUENO })).toEqual([rfcComparable(RFC_OTRO), rfcComparable(RFC_BUENO)]);
    expect(rfcsDeLaEntrada({ rfcLeido: null, rfcKepler: 'ctp-990101-ab2', rfcContpaqi: RFC_BUENO })).toHaveLength(1);
    expect(rfcsDeLaEntrada({ rfcLeido: 'NO ES RFC', rfcKepler: 'XYZ', rfcContpaqi: null })).toEqual([]);
    expect(rfcsDeLaEntrada({ rfcLeido: null, rfcKepler: RFC_OTRO })).toHaveLength(1);
  });
});

describe('[RE.101.2] ligarCfdi con el RFC de ContPAQi', () => {
  const cands = [cfdi(), cfdi({ id: 'c2', uuid: UUID.replace(/01$/, '02'), folio: '4471', emisor_rfc: 'ZZZ010101ZZ9', emisor_nombre: 'OTRO EMISOR', total: 77 })];

  it('CONTROL: sin él, Kepler con otro RFC y el folio de otro emisor repetido, no liga nada', () => {
    const r = ligarCfdi(llaves(), cands);
    expect(r.cfdi).toBeNull();
  });

  it('con él, liga EXACTO por RFC + folio, y al CFDI de su emisor (no al otro con el mismo folio)', () => {
    const r = ligarCfdi(llaves({ rfcContpaqi: RFC_BUENO }), cands);
    expect(r.cfdi?.id).toBe('c1');
    expect(r.liga).toEqual({ metodo: 'rfc_folio', exacta: true, candidatos: 1 });
  });

  it('antes era sugerencia por nombre e importe; ahora exacta por RFC + folio (la transición medida en prod)', () => {
    const conNombre = llaves({ nombreKepler: 'ALIMENTOS SINTETICOS SA DE CV' });
    expect(ligarCfdi(conNombre, cands).liga).toMatchObject({ metodo: 'nombre_importe', exacta: false });
    expect(ligarCfdi({ ...conNombre, rfcContpaqi: RFC_BUENO }, cands).liga).toMatchObject({ metodo: 'rfc_folio', exacta: true });
  });

  it('Kepler trae el bueno y ContPAQi uno viejo: sigue ligando igual (se suma, no se reemplaza)', () => {
    const r = ligarCfdi(llaves({ rfcKepler: RFC_BUENO, rfcContpaqi: RFC_OTRO }), cands);
    expect(r.cfdi?.id).toBe('c1');
    expect(r.liga).toMatchObject({ metodo: 'rfc_folio', exacta: true });
  });

  it('un UUID leído del CFDI de su emisor liga aunque el nombre y el importe no se parezcan (RE.58 lo aceptaba sólo por el RFC de Kepler)', () => {
    const k = llaves({ uuidLeido: UUID, folioLeido: null, montoEntrada: 5 });
    expect(ligarCfdi(k, cands).cfdi).toBeNull();
    expect(ligarCfdi({ ...k, rfcContpaqi: RFC_BUENO }, cands).liga).toMatchObject({ metodo: 'uuid', exacta: true });
  });

  it('si los dos RFC tienen un CFDI con el mismo folio, no elige: cae a la llave siguiente (folio + total)', () => {
    const dos = [cfdi(), cfdi({ id: 'c3', uuid: UUID.replace(/01$/, '03'), emisor_rfc: RFC_OTRO, total: 999 })];
    const sinTotal = ligarCfdi(llaves({ rfcContpaqi: RFC_BUENO, montoEntrada: 1 }), dos);
    expect(sinTotal.cfdi).toBeNull();
    expect(sinTotal.ambiguos).toBe(2);
    const conTotal = ligarCfdi(llaves({ rfcContpaqi: RFC_BUENO, totalLeido: 999 }), dos);
    expect(conTotal.cfdi?.id).toBe('c3');
    expect(conTotal.liga?.metodo).toBe('folio_total');
  });
});

describe('[RE.101.2] candidatosPosibles sigue dando lo mismo que la ventana entera, con la tercera llave', () => {
  let s = 11;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const de = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const RFCS = [RFC_BUENO, RFC_OTRO, 'ACO101112411', 'XAXX010101000', 'ctp-990101-ab2'];
  const uuid = (i: number) => UUID.slice(0, 30) + String(100000 + i).slice(-6);
  const ventana = Array.from({ length: 400 }, (_, i) => cfdi({
    id: 'c' + i, uuid: uuid(i), folio: de(['4471', 'A-4471', '0007', '12', null as unknown as string]),
    emisor_rfc: de(RFCS), emisor_nombre: de(['ALIMENTOS SINTETICOS', 'OTRO EMISOR', 'DULCES DE PRUEBA']),
    total: de([1234.56, 1235.2, 1233.9, 1500, 99.5]), fecha: de(['2026-11-20', '2026-12-10', '2027-01-05', null as unknown as string]),
  }));
  const indice = indexarCandidatos(ventana);
  const enVentana = new Set(ventana);

  it('600 llaves al azar con RFC de ContPAQi: mismo CFDI, misma liga, mismo «ambiguos»; y la tercera llave sí cambia ligas', () => {
    let conLiga = 0;
    let cambiaPorContpaqi = 0;
    for (let i = 0; i < 600; i++) {
      const k: LlavesLiga = {
        uuidLeido: rnd() < 0.2 ? uuid(Math.floor(rnd() * 400)) : null,
        folioLeido: rnd() < 0.7 ? de(['4471', 'FAC 4471', '7', '0012']) : null,
        rfcLeido: rnd() < 0.3 ? de([...RFCS, 'NO-ES-RFC']) : null,
        totalLeido: rnd() < 0.4 ? de([1234.56, 1500.9, 99, 7]) : null,
        fechaLeida: rnd() < 0.4 ? de(['2026-12-09', '2027-01-04', null as unknown as string]) : null,
        rfcKepler: rnd() < 0.7 ? de([...RFCS, 'MAL']) : null,
        montoEntrada: de([1234.56, 1500, 99, 5]),
        fechaEntrada: de(['2026-12-10', '2027-01-05', null as unknown as string]),
        asignadoId: rnd() < 0.05 ? 'c' + Math.floor(rnd() * 400) : null,
        nombreKepler: rnd() < 0.6 ? de(['ALIMENTOS SINTETICOS', 'NADA QUE VER', null as unknown as string]) : undefined,
        rfcContpaqi: rnd() < 0.8 ? de([...RFCS, 'MAL']) : null,
      };
      const todo = ligarCfdi(k, ventana);
      expect(ligarCfdi(k, candidatosPosibles(k, ventana, indice, (c) => enVentana.has(c)))).toEqual(todo);
      if (todo.cfdi) conLiga++;
      if (JSON.stringify(ligarCfdi({ ...k, rfcContpaqi: null }, ventana)) !== JSON.stringify(todo)) cambiaPorContpaqi++;
    }
    // Controles: la prueba no es trivial — muchas llaves ligan, y en varias la liga depende del RFC de ContPAQi.
    expect(conLiga).toBeGreaterThan(100);
    expect(cambiaPorContpaqi).toBeGreaterThan(20);
  });
});

describe('[RE.101.2] proveedorEnContpaqi: el RFC de ContPAQi también prueba que el proveedor factura', () => {
  const ventana = [{ emisor_rfc: RFC_BUENO, emisor_nombre: 'ALIMENTOS SINTETICOS' }];
  it('Kepler con otro RFC y otro nombre: sin el de ContPAQi no se sabe; con él, sí factura', () => {
    expect(proveedorEnContpaqi('DULCES DE PRUEBA', RFC_OTRO, ventana)).toBe(false);
    expect(proveedorEnContpaqi('DULCES DE PRUEBA', RFC_OTRO, ventana, RFC_BUENO)).toBe(true);
    expect(proveedorEnContpaqi('DULCES DE PRUEBA', null, ventana, RFC_BUENO)).toBe(true);
  });
  it('NEGATIVA: un RFC de ContPAQi que no está en la ventana no inventa que factura', () => {
    expect(proveedorEnContpaqi('DULCES DE PRUEBA', RFC_OTRO, ventana, 'ZZZ010101ZZ9')).toBe(false);
  });
});

describe('[RE.101.2] desempate por el folio del proveedor: el RFC de ContPAQi sólo suma', () => {
  const papel = { rfc: RFC_BUENO, proveedor: 'ALIMENTOS SINTETICOS', fecha: '2026-12-10', total: 1234.56 };
  const entrada = { proveedor_nombre: 'DULCES DE PRUEBA', receipt_date: '2026-12-10', monto: 1234.56, deposits: 0 };

  it('Kepler con otro RFC: antes «es otro proveedor»; con el de ContPAQi igual al papel, es el proveedor', () => {
    expect(desempate({ ...entrada, proveedor_rfc: RFC_OTRO }, papel).proveedor_ok).toBe(false);
    expect(desempate({ ...entrada, proveedor_rfc: RFC_OTRO, proveedor_rfc_contpaqi: RFC_BUENO }, papel).proveedor_ok).toBe(true);
  });

  it('nunca resta: si el de ContPAQi no coincide, decide el de Kepler como antes (y sin RFC de Kepler, el nombre)', () => {
    expect(desempate({ ...entrada, proveedor_rfc: RFC_BUENO, proveedor_rfc_contpaqi: RFC_OTRO }, papel).proveedor_ok).toBe(true);
    expect(desempate({ ...entrada, proveedor_rfc: 'MAL', proveedor_rfc_contpaqi: RFC_OTRO }, papel).proveedor_ok).toBeNull();
    expect(desempate({ ...entrada, proveedor_rfc: null, proveedor_rfc_contpaqi: RFC_OTRO }, { ...papel, proveedor: 'DULCES DE PRUEBA' }).proveedor_ok).toBe(true);
  });

  it('ordena primero a la entrada cuyo proveedor factura con el RFC del papel', () => {
    const r = ordenarCandidatas([
      { ...entrada, folio: 'A', proveedor_rfc: RFC_OTRO, proveedor_rfc_contpaqi: null },
      { ...entrada, folio: 'B', proveedor_rfc: RFC_OTRO, proveedor_rfc_contpaqi: RFC_BUENO },
    ], papel);
    expect(r.map((x) => x.folio)).toEqual(['B', 'A']);
  });
});
