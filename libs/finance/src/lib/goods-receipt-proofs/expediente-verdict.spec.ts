import {
  CfdiCandidato, EntradaVeredicto, LlavesLiga, cuadra, diferenciasUuid, extraerUuid, hallazgosDe, ligarCfdi, notaQueExplica, notasParaFactura, relacionadosDeXml, traeRelacion, notasLados,
  promoverRfcImporte, proveedorEnContpaqi, veredictoExpediente, indexarCandidatos, candidatosPosibles,
} from './expediente-verdict';

const UUID = '6F2C1A9E-0B3D-4C55-9A10-7E21B44C09A1';

function cfdi(p: Partial<CfdiCandidato> = {}): CfdiCandidato {
  return {
    id: 'c1', uuid: UUID, serie: 'A', folio: '5521', fecha: '2026-09-21', fecha_timbrado: '2026-09-21',
    emisor_rfc: 'ACO101112411', emisor_nombre: 'AZTECA CONFITERIA', emisor_regimen: '601',
    receptor_rfc: 'LOGL851014AQ5', receptor_regimen: '612', uso_cfdi: 'G01', metodo_pago: 'PPD', forma_pago: '99',
    moneda: 'MXN', tipo_cambio: 1, subtotal: 48210.5, descuento: 0, total: 48210.5,
    total_trasladados: 0, total_retenidos: 0, iva_trasladado: 0, ieps_trasladado: 0, ieps_por_cuota: false,
    lugar_expedicion: '58000', estatus_sat: 'desconocido', ...p,
  };
}

function base(p: Partial<EntradaVeredicto> = {}): EntradaVeredicto {
  const c = p.cfdi === undefined ? cfdi() : p.cfdi;
  return {
    docTipo: 'factura',
    entrada: {
      monto: 48210.5, oc_folio: '0000291', fecha_recepcion: '2026-09-22', fecha_recepcion_usuario: 'USR-A',
      receipt_date: '2026-09-21', proveedor_nombre: 'AZTECA CONFITERIA, S.A. DE C.V.', interno: false,
    },
    cfdi: c,
    liga: c ? { metodo: 'uuid', exacta: true, candidatos: 1 } : null,
    ambiguos: 0,
    totalLeido: 48210.5,
    fechaDocumento: '2026-09-21',
    historial: { regimenes: { '601': 20 }, metodos: { PPD: 20 }, nombres: { 'AZTECA CONFITERIA': 20 } },
    ctx: { receptorRfc: 'LOGL851014AQ5', receptorRegimen: '612', listasSat: [] },
    hoy: '2026-10-06',
    ...p,
  };
}
const check = (v: ReturnType<typeof veredictoExpediente>, clave: string) => v.checks.find((c) => c.clave === clave);

describe('cuadra (< 0.25% Y < $200)', () => {
  it('pasa por debajo de las dos', () => expect(cuadra(199.99, 100000)).toBe(true));
  it('prueba negativa: exactamente $200 no pasa', () => expect(cuadra(200, 1000000)).toBe(false));
  it('prueba negativa: exactamente 0.25% no pasa', () => expect(cuadra(25, 10000)).toBe(false));
  it('en factura chica manda el porcentaje', () => expect(cuadra(150, 20000)).toBe(false));
  it('vale para los dos signos', () => expect(cuadra(-150, 100000)).toBe(true));
});

describe('veredictoExpediente', () => {
  it('factura perfecta pasa sola', () => {
    const v = veredictoExpediente(base());
    expect(v.cubo).toBe('auto');
    expect(v.motivos).toEqual([]);
    // F8 se declara sin medir (ContPAQi no trae el estatus), pero no bloquea.
    expect(check(v, 'F8_estatus')?.estado).toBe('sin_medir');
  });

  it('diferencia de $279 cae a revisar con el motivo dicho', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: 48210.5 - 279.15 }) }));
    expect(v.cubo).toBe('revisar');
    expect(v.diferencia).toBe(-279.15);
    expect(v.motivos[0]).toMatch(/menor/);
  });

  it('sin OC no hay excepción y dice quién capturó', () => {
    const v = veredictoExpediente(base({ entrada: { ...base().entrada, oc_folio: null } }));
    expect(v.cubo).toBe('revisar');
    expect(check(v, 'E2_oc')?.nota).toMatch(/USR-A/);
  });

  it('PUE con forma 99 no pasa', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ metodo_pago: 'PUE', forma_pago: '99' }), historial: null }));
    expect(check(v, 'F5_metodo_forma')?.estado).toBe('falla');
    expect(v.cubo).toBe('revisar');
  });

  it('PPD sin forma 99 no pasa', () => {
    expect(check(veredictoExpediente(base({ cfdi: cfdi({ forma_pago: '03' }) })), 'F5_metodo_forma')?.estado).toBe('falla');
  });

  it('método distinto del habitual del emisor no pasa', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ metodo_pago: 'PUE', forma_pago: '03' }) }));
    expect(check(v, 'F6_metodo')?.estado).toBe('falla');
  });

  it('emisor que usa los dos métodos acepta cualquiera', () => {
    const v = veredictoExpediente(base({
      cfdi: cfdi({ metodo_pago: 'PUE', forma_pago: '03' }),
      historial: { regimenes: { '601': 10 }, metodos: { PPD: 6, PUE: 4 }, nombres: { 'AZTECA CONFITERIA': 10 } },
    }));
    expect(check(v, 'F6_metodo')?.estado).toBe('ok');
  });

  it('régimen que no corresponde al tipo de persona no pasa', () => {
    expect(check(veredictoExpediente(base({ cfdi: cfdi({ emisor_regimen: '612' }) })), 'F4_regimen_emisor')?.estado).toBe('falla');
  });

  it('régimen alterno ya usado por el emisor sí pasa (612/621)', () => {
    const v = veredictoExpediente(base({
      cfdi: cfdi({ emisor_rfc: 'PFPF800101AB1', emisor_regimen: '612' }),
      historial: { regimenes: { '621': 11, '612': 9 }, metodos: { PPD: 20 }, nombres: { 'AZTECA CONFITERIA': 20 } },
    }));
    expect(check(v, 'F4_regimen_emisor')?.estado).toBe('ok');
  });

  it('nombre distinto en Kepler pasa si es el que ese RFC usa siempre', () => {
    const v = veredictoExpediente(base({
      entrada: { ...base().entrada, proveedor_nombre: 'TRESMONTES LUCHETTI (NUTRESA)' },
      cfdi: cfdi({ emisor_nombre: 'TRESMONTES LUCCHETTI MEXICO' }),
      historial: { regimenes: { '601': 9 }, metodos: { PPD: 9 }, nombres: { 'TRESMONTES LUCCHETTI MEXICO': 9 } },
    }));
    expect(check(v, 'F7_nombre')?.estado).toBe('ok');
  });

  it('prueba negativa: un emisor distinto sin historia no pasa por nombre', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ emisor_nombre: 'BOLSAS DE LOS ALTOS' }), historial: null }));
    expect(check(v, 'F7_nombre')?.estado).toBe('falla');
  });

  it('receptor distinto, uso distinto de G01, moneda extranjera y retenciones no pasan', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ receptor_rfc: 'XAXX010101000', uso_cfdi: 'G03', moneda: 'USD', total_retenidos: 50 }) }));
    for (const k of ['F1_receptor', 'F3_uso', 'F10_moneda', 'F11_retenciones']) expect(check(v, k)?.estado).toBe('falla');
  });

  it('factura cancelada nunca pasa sola', () => {
    expect(veredictoExpediente(base({ cfdi: cfdi({ estatus_sat: 'cancelado' }) })).cubo).toBe('revisar');
  });

  it('emisor en lista 69-B bloquea; en lista 69 sólo avisa', () => {
    const efos = veredictoExpediente(base({ ctx: { ...base().ctx, listasSat: [{ lista: '69-B', situacion: 'Definitivo' }] } }));
    expect(efos.cubo).toBe('revisar');
    const l69 = veredictoExpediente(base({ ctx: { ...base().ctx, listasSat: [{ lista: '69', situacion: 'FIRMES' }] } }));
    expect(l69.cubo).toBe('auto');
    expect(check(l69, 'F9_listas_sat')?.estado).toBe('aviso');
  });

  it('IEPS por cuota avisa pero no bloquea', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ ieps_trasladado: 120, ieps_por_cuota: true }) }));
    expect(v.cubo).toBe('auto');
    expect(check(v, 'F12_ieps_cuota')?.estado).toBe('aviso');
  });

  it('liga sugerida obliga a confirmar', () => {
    const v = veredictoExpediente(base({ liga: { metodo: 'total_fecha', exacta: false, candidatos: 1 } }));
    expect(v.cubo).toBe('revisar');
  });

  it('factura sin CFDI: reciente espera, vieja se revisa, ambigua se revisa', () => {
    expect(veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-10-05' })).cubo).toBe('sin_cfdi_aun');
    expect(veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-09-01' })).cubo).toBe('revisar');
    expect(veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-10-05', ambiguos: 3 })).cubo).toBe('revisar');
  });

  it('remisión: sólo cuadre, OC y fecha', () => {
    const ok = veredictoExpediente(base({ docTipo: 'remision', cfdi: null, totalLeido: 48210.5 }));
    expect(ok.cubo).toBe('auto');
    expect(ok.checks.every((c) => c.grupo === 'entrada')).toBe(true);
    expect(veredictoExpediente(base({ docTipo: 'remision', cfdi: null, totalLeido: null })).cubo).toBe('revisar');
  });

  it('sin documento y proveedor interno tienen su propio cubo', () => {
    expect(veredictoExpediente(base({ docTipo: 'ninguno' })).cubo).toBe('sin_documento');
    expect(veredictoExpediente(base({ entrada: { ...base().entrada, interno: true } })).cubo).toBe('fuera_de_alcance');
  });

  it('sin fecha de recepción (Wincaja) no pasa sola: se declara sin medir', () => {
    const v = veredictoExpediente(base({ entrada: { ...base().entrada, fecha_recepcion: null } }));
    expect(check(v, 'E3_recepcion')?.estado).toBe('sin_medir');
    expect(v.cubo).toBe('revisar');
  });
});

describe('ligarCfdi', () => {
  const llaves = (p: Partial<LlavesLiga> = {}): LlavesLiga => ({
    uuidLeido: null, folioLeido: null, rfcLeido: null, totalLeido: null, fechaLeida: null,
    rfcKepler: null, montoEntrada: 48210.5, fechaEntrada: '2026-09-21', asignadoId: null, ...p,
  });
  const otro = cfdi({ id: 'c2', uuid: '11111111-2222-3333-4444-555555555555', folio: '9000', total: 1000, emisor_rfc: 'BAL020930EL9' });

  it('la asignación ya confirmada gana', () => {
    const r = ligarCfdi(llaves({ asignadoId: 'c2', uuidLeido: UUID }), [cfdi(), otro]);
    expect(r.cfdi?.id).toBe('c2');
    expect(r.liga?.metodo).toBe('asignado');
  });

  it('UUID exacto', () => {
    const r = ligarCfdi(llaves({ uuidLeido: UUID.toLowerCase() }), [cfdi(), otro]);
    expect(r.liga).toEqual({ metodo: 'uuid', exacta: true, candidatos: 1 });
  });

  it('UUID con 2 caracteres mal leídos se corrige', () => {
    const mal = '6F2C1A9E-0B3D-4C55-9A10-7E21B44C0941'.replace('B44', '844');
    expect(diferenciasUuid(mal, UUID)).toBeLessThanOrEqual(3);
    const r = ligarCfdi(llaves({ uuidLeido: mal }), [cfdi(), otro]);
    expect(r.liga?.metodo).toBe('uuid_corregido');
  });

  it('prueba negativa: UUID corregible a DOS candidatos no elige', () => {
    const gemelo = cfdi({ id: 'c3', uuid: UUID.slice(0, 35) + 'F', folio: null, total: 1 });
    const mal = UUID.slice(0, 34) + 'ZZ';
    const r = ligarCfdi(llaves({ uuidLeido: mal }), [cfdi({ folio: null, total: 2 }), gemelo]);
    expect(r.cfdi).toBeNull();
    expect(r.ambiguos).toBe(2);
  });

  it('RFC con glifo del OCR + folio liga como exacta (dos llaves impresas)', () => {
    const r = ligarCfdi(llaves({ rfcLeido: 'ACO1011124I1', folioLeido: 'No. 5521' }), [cfdi(), otro]);
    expect(r.liga).toEqual({ metodo: 'rfc_folio', exacta: true, candidatos: 1 });
  });

  it('RFC de Kepler + importe de la entrada es sólo sugerencia', () => {
    const r = ligarCfdi(llaves({ rfcKepler: 'ACO101112411' }), [cfdi(), otro]);
    expect(r.liga).toEqual({ metodo: 'rfc_importe', exacta: false, candidatos: 1 });
  });

  it('total + fecha cercana cuando no hay RFC', () => {
    const r = ligarCfdi(llaves({ totalLeido: 48210.5, fechaLeida: '2026-09-22' }), [cfdi(), otro]);
    expect(r.liga?.metodo).toBe('total_fecha');
  });

  it('sin llaves no inventa', () => {
    expect(ligarCfdi(llaves(), [cfdi(), otro]).cfdi).toBeNull();
  });
});

describe('extraerUuid', () => {
  it('saca el UUID de la lectura cruda', () => expect(extraerUuid(`{"x":"folio fiscal ${UUID.toLowerCase()}"}`)).toBe(UUID));
  it('sin UUID devuelve null', () => expect(extraerUuid('sin nada')).toBeNull());
});

describe('[RE.35.2] liga RFC + importe, nota de crédito y vía remisión', () => {
  const liga = { metodo: 'rfc_importe' as const, exacta: false, candidatos: 1 };

  it('RFC + importe único de los dos lados pasa a exacta', () => {
    expect(promoverRfcImporte(liga, 1)).toEqual({ ...liga, exacta: true });
  });
  it('prueba negativa: si el proveedor entregó dos veces lo mismo, sigue sugerida', () => {
    expect(promoverRfcImporte(liga, 2)?.exacta).toBe(false);
  });
  it('prueba negativa: con dos CFDI candidatos no se promueve', () => {
    expect(promoverRfcImporte({ ...liga, candidatos: 2 }, 1)?.exacta).toBe(false);
  });
  it('no toca otras ligas', () => {
    const l = { metodo: 'total_fecha' as const, exacta: false, candidatos: 1 };
    expect(promoverRfcImporte(l, 1)).toBe(l);
  });

  it('proveedor en ContPAQi por RFC de Kepler o por nombre', () => {
    const c = [{ emisor_rfc: 'ACO101112411', emisor_nombre: 'AZTECA CONFITERIA' }];
    expect(proveedorEnContpaqi('OTRO NOMBRE', 'ACO101112411', c)).toBe(true);
    expect(proveedorEnContpaqi('AZTECA CONFITERIA SA DE CV', null, c)).toBe(true);
    expect(proveedorEnContpaqi('BOTANAS PAU', null, c)).toBe(false);
  });

  it('la nota de crédito que hace cuadrar explica la factura mayor', () => {
    const n = { uuid: 'NC-1', total: 738.26, fecha: '2026-09-30' };
    expect(notaQueExplica(738.26, 135772.88, '2026-09-25', [n])).toBe(n);
  });
  it('prueba negativa: una nota que no hace cuadrar no explica nada', () => {
    expect(notaQueExplica(738.26, 135772.88, '2026-09-25', [{ uuid: 'NC-1', total: 300, fecha: '2026-09-30' }])).toBeNull();
  });
  it('prueba negativa: con dos notas que cuadran no elige', () => {
    const n = { uuid: 'NC', total: 738.26, fecha: '2026-09-30' };
    expect(notaQueExplica(738.26, 135772.88, '2026-09-25', [n, { ...n, uuid: 'NC2' }])).toBeNull();
  });
  it('prueba negativa: una factura MENOR no se explica con nota de crédito', () => {
    expect(notaQueExplica(-738.26, 135772.88, '2026-09-25', [{ uuid: 'NC', total: 738.26, fecha: '2026-09-30' }])).toBeNull();
  });

  it('con la nota de crédito que relaciona la factura, la factura mayor pasa sola y la nota queda dicha', () => {
    const nota = { uuid: 'NC-1', total: 279.15, fecha: '2026-09-25', facturas: 1 };
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: 48210.5 + 279.15 }), notasRelacionadas: [nota] }));
    expect(v.cubo).toBe('auto');
    expect(v.notaCredito).toEqual({ uuid: 'NC-1', total: 279.15, fecha: '2026-09-25' });
    expect(check(v, 'E1_cuadre')?.nota).toMatch(/NC-1/);
  });

  it('factura sin CFDI de proveedor que no factura en ContPAQi: vía remisión, pasa con el total del papel', () => {
    const v = veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-09-01', proveedorEnContpaqi: false, totalLeido: 48210.5 }));
    expect(v.via).toBe('remision');
    expect(v.cubo).toBe('auto');
    expect(check(v, 'I1_liga')?.estado).toBe('aviso');
    expect(v.checks.some((c) => c.grupo === 'fiscal')).toBe(false);
  });
  it('vía remisión sin OC sigue sin pasar', () => {
    const v = veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-09-01', proveedorEnContpaqi: false, entrada: { ...base().entrada, oc_folio: null } }));
    expect(v.cubo).toBe('revisar');
  });
  it('prueba negativa: si el proveedor SÍ factura en ContPAQi, no se vuelve remisión', () => {
    const v = veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-09-01', proveedorEnContpaqi: true }));
    expect(v.via).toBe('factura');
    expect(v.cubo).toBe('revisar');
  });
  it('mientras se espera el CFDI no se manda a remisión', () => {
    expect(veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-10-05', proveedorEnContpaqi: false })).cubo).toBe('sin_cfdi_aun');
  });

  it('sin CFDI el motivo no se repite', () => {
    const v = veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-09-01' }));
    expect(v.motivos).toEqual(['No se encontró su CFDI en ContPAQi.']);
  });
  it('el uso CFDI distinto dice cuál trae y cuál se esperaba', () => {
    expect(veredictoExpediente(base({ cfdi: cfdi({ uso_cfdi: 'G03' }) })).motivos[0]).toMatch(/G03.*G01/);
  });
});

describe('[RE.35.5] hallazgo', () => {
  const sinAj = { operativo: 0, comercial: 0 };
  it('factura mayor sin nota ni devolución: cobrar nota de crédito', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: 48210.5 + 500 }) }));
    expect(hallazgosDe(v, sinAj)).toEqual(['cobrar_nc']);
  });
  it('con devolución en Kepler es entrega incompleta, no cobro', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: 48210.5 + 500 }) }));
    expect(hallazgosDe(v, { operativo: 500, comercial: 0 })).toEqual(['incompleta']);
  });
  it('prueba negativa: una factura MENOR no es cobro de nota de crédito', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: 48210.5 - 500 }) }));
    expect(hallazgosDe(v, sinAj)).toEqual([]);
  });
  it('fiscal mal + sin OC + ajuste comercial se acumulan', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ uso_cfdi: 'G03' }), entrada: { ...base().entrada, oc_folio: null } }));
    expect(hallazgosDe(v, { operativo: 0, comercial: 120 })).toEqual(['mal_emitida', 'sin_oc', 'comercial']);
  });
  it('nota de crédito ya aplicada se dice', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: 48210.5 + 279.15 }), notasRelacionadas: [{ uuid: 'NC', total: 279.15, fecha: '2026-09-25', facturas: 1 }] }));
    expect(hallazgosDe(v, sinAj)).toEqual(['nc_aplicada']);
  });
  it('sin documento no tiene hallazgo', () => {
    expect(hallazgosDe(veredictoExpediente(base({ docTipo: 'ninguno' })), sinAj)).toEqual([]);
  });
});

describe('[RE.50] candidatosPosibles: ligarCfdi da lo mismo con el índice que con la ventana entera', () => {
  // Generador determinista (sin Math.random): la prueba falla igual cada vez que falla.
  let s = 7;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const de = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const RFCS = ['ACO101112411', 'BIM011108DJ5', 'GAM9905137Y6', 'XAXX010101000', 'aco-101112-411'];
  const uuid = (i: number) => UUID.slice(0, 30) + String(100000 + i).slice(-6);
  const ventana = Array.from({ length: 400 }, (_, i) => cfdi({
    id: 'c' + i, uuid: uuid(i), folio: de(['5521', 'A-5521', '0007', '12', null as unknown as string]),
    emisor_rfc: de(RFCS), total: de([48210.5, 48211.2, 48209.6, 1500, 1499.4, 99.5, 100.49]),
    fecha: de(['2026-09-01', '2026-09-21', '2026-10-15', null as unknown as string]),
  }));
  const indice = indexarCandidatos(ventana);
  const enVentana = new Set(ventana);

  it('600 llaves al azar: mismo CFDI, misma liga y mismo «ambiguos»', () => {
    let conLiga = 0;
    for (let i = 0; i < 600; i++) {
      const k: LlavesLiga = {
        uuidLeido: rnd() < 0.3 ? (rnd() < 0.5 ? uuid(Math.floor(rnd() * 400)) : uuid(Math.floor(rnd() * 400)).replace(/.$/, 'Z').toLowerCase()) : null,
        folioLeido: rnd() < 0.6 ? de(['5521', 'FAC 5521', '7', '0012', 'X']) : null,
        rfcLeido: rnd() < 0.6 ? de([...RFCS, 'NO-ES-RFC']) : null,
        totalLeido: rnd() < 0.6 ? de([48210.5, 48210, 1500.9, 100, 7]) : null,
        fechaLeida: rnd() < 0.5 ? de(['2026-09-20', '2026-10-14', null as unknown as string]) : null,
        rfcKepler: rnd() < 0.7 ? de(RFCS) : null,
        montoEntrada: de([48210.5, 1500, 99, 5]),
        fechaEntrada: de(['2026-09-21', '2026-10-01', null as unknown as string]),
        asignadoId: rnd() < 0.1 ? 'c' + Math.floor(rnd() * 400) : null,
      };
      const todo = ligarCfdi(k, ventana);
      const indexado = ligarCfdi(k, candidatosPosibles(k, ventana, indice, (c) => enVentana.has(c)));
      expect(indexado).toEqual(todo);
      if (todo.cfdi) conLiga++;
    }
    // Control: la prueba no es trivial — una buena parte de las llaves sí liga algo.
    expect(conLiga).toBeGreaterThan(100);
  });

  it('control negativo: sin la cubeta de importe de al lado, alguna liga cambia', () => {
    const k: LlavesLiga = { uuidLeido: null, folioLeido: null, rfcLeido: null, totalLeido: 100, fechaLeida: '2026-09-21',
      rfcKepler: null, montoEntrada: 100, fechaEntrada: '2026-09-21', asignadoId: null };
    const solos = [cfdi({ id: 'z', uuid: uuid(999), total: 99.5, fecha: '2026-09-21', emisor_rfc: 'XAXX010101000' })];
    // 99.5 redondea a 100 (misma cubeta) y 100.49 a 100; el que prueba la cubeta de al lado es 100.9 → 101.
    const vecino = [cfdi({ id: 'v', uuid: uuid(998), total: 100.9, fecha: '2026-09-21', emisor_rfc: 'XAXX010101000' })];
    const idx = indexarCandidatos(vecino);
    expect(ligarCfdi(k, candidatosPosibles(k, vecino, idx, () => true))).toEqual(ligarCfdi(k, vecino));
    // Si la función sólo mirara la cubeta exacta, el vecino se perdería y la liga cambiaría:
    const sinVecina = { ...idx, porImporte: new Map([[100, idx.porImporte.get(100) ?? []]]) };
    expect(ligarCfdi(k, candidatosPosibles(k, vecino, sinVecina, () => true))).not.toEqual(ligarCfdi(k, vecino));
    expect(ligarCfdi(k, solos).cfdi?.id).toBe('z');
  });
});

/**
 * `[RE.58]` El OCR copió el UUID de ejemplo del prompt en 22 entradas de 15 proveedores, y las 22 se
 * ligaron «exactas» a la factura real de otro emisor. Datos SINTÉTICOS con la misma forma.
 */
describe('[RE.58] un UUID leído sólo liga a un emisor coherente con la entrada', () => {
  const ajena = cfdi({ id: 'ajena', emisor_rfc: 'DAJ830210XX1', emisor_nombre: 'DULCERA AJENA', total: 412000 });
  const k = (p: Partial<LlavesLiga> = {}): LlavesLiga => ({
    uuidLeido: UUID, folioLeido: null, rfcLeido: null, totalLeido: null, fechaLeida: null,
    rfcKepler: 'MME980101AB1', montoEntrada: 276935.19, fechaEntrada: '2026-10-20', asignadoId: null,
    nombreKepler: 'GOLOSINAS DEL NORTE SA DE CV', ...p,
  });

  it('CONTROL: sin el nombre de Kepler (papel suelto) el UUID liga como antes', () => {
    const { nombreKepler: _n, ...sinNombre } = k();
    expect(ligarCfdi(sinNombre, [ajena]).liga?.metodo).toBe('uuid');
  });
  it('emisor ajeno por RFC, nombre y total → no se liga', () => {
    expect(ligarCfdi(k(), [ajena]).cfdi).toBeNull();
  });
  it('tampoco por UUID «corregido» (hasta 3 caracteres)', () => {
    expect(ligarCfdi(k({ uuidLeido: UUID.slice(0, -1) + (UUID.endsWith('0') ? '1' : '0') }), [ajena]).cfdi).toBeNull();
  });
  it('RFC mal leído y mal capturado pero mismo nombre → sí liga (los 23 legítimos de prod)', () => {
    const buena = cfdi({ id: 'buena', emisor_rfc: 'GOND800101AB1', emisor_nombre: 'GOLOSINAS DEL NORTE', total: 5237 });
    expect(ligarCfdi(k({ rfcLeido: 'GQND800101AB1', rfcKepler: 'GOND800101A81', montoEntrada: 5236 }), [buena]).cfdi?.id).toBe('buena');
  });
  it('nombre distinto pero total igual al de la entrada → sí liga', () => {
    const buena = cfdi({ id: 'buena', emisor_rfc: 'XAXX010101000', emisor_nombre: 'RAZON SOCIAL NUEVA', total: 276935.19 });
    expect(ligarCfdi(k(), [buena]).cfdi?.id).toBe('buena');
  });
});

/** `[RE.59]` Nombre + importe: el RFC está mal en Kepler y el papel no dejó leer ni RFC ni folio ni total. */
describe('[RE.59] llave débil nombre + importe', () => {
  const suya = cfdi({ id: 'suya', emisor_rfc: 'MME950101AB1', emisor_nombre: 'GOLOSINAS DEL NORTE', total: 276935.17, fecha: '2026-10-19' });
  const k = (p: Partial<LlavesLiga> = {}): LlavesLiga => ({
    uuidLeido: null, folioLeido: 'S27755355', rfcLeido: null, totalLeido: 60606.38, fechaLeida: null,
    rfcKepler: 'PEXC620207AB1', montoEntrada: 276935.19, fechaEntrada: '2026-10-20', asignadoId: null,
    nombreKepler: 'GOLOSINAS DEL NORTE SA DE CV', ...p,
  });

  it('sugiere (no exacta) el CFDI del mismo emisor con el total de la entrada', () => {
    const r = ligarCfdi(k(), [suya]);
    expect(r.cfdi?.id).toBe('suya');
    expect(r.liga).toEqual({ metodo: 'nombre_importe', exacta: false, candidatos: 1 });
  });
  it('NEGATIVA: dos CFDI del emisor con ese total → no elige', () => {
    expect(ligarCfdi(k(), [suya, { ...suya, id: 'gemela', uuid: '99999999-2222-3333-4444-555555555555' }]).cfdi).toBeNull();
  });
  it('NEGATIVA: otro emisor con el mismo total → no liga', () => {
    expect(ligarCfdi(k(), [{ ...suya, emisor_nombre: 'DULCERA AJENA' }]).cfdi).toBeNull();
  });
  it('NEGATIVA: sin nombre de Kepler (papel suelto) la llave no existe', () => {
    const { nombreKepler: _n, ...sinNombre } = k();
    expect(ligarCfdi(sinNombre, [suya]).cfdi).toBeNull();
  });
});

describe('[RE.62] la nota de crédito se liga por CfdiRelacionados, no por importe', () => {
  // Montos sintéticos (el repo es público). Entrada 48,210.50; la factura viene 4,000 mayor (8.3%).
  const FACT = 48210.5 + 4000;
  const sinAj = { operativo: 0, comercial: 0 };
  const rel = (uuid: string, total: number, facturas = 1) => ({ uuid, total, fecha: '2026-10-01', facturas });
  const nota = (uuid: string, total: number, relacionados: string[], trae_relacion = relacionados.length > 0) =>
    ({ uuid, total, fecha: '2026-10-01', emisor_rfc: 'ACO101112411', relacionados, trae_relacion });

  it('NEGATIVA (el freno): una nota que sólo casa por importe NUNCA hace pasar sola la factura', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: FACT }), notaSugerida: { uuid: 'NC-IMPORTE', total: 4000, fecha: '2026-10-01' } }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('falla');
    expect(v.cubo).toBe('revisar');
    expect(v.notaCredito).toBeNull();
    expect(check(v, 'E1_cuadre')?.nota).toMatch(/Posible nota de crédito NC-IMPORTE.*no relaciona ninguna factura/);
    expect(hallazgosDe(v, sinAj)).toEqual([]);
  });

  it('dos notas que relacionan SÓLO esta factura se suman y la hacen pasar', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: FACT }), notasRelacionadas: [rel('NC-A', 2500), rel('NC-B', 1500)] }));
    expect(v.cubo).toBe('auto');
    expect(v.notaCredito).toEqual({ uuid: 'NC-A + NC-B', total: 4000, fecha: '2026-10-01' });
    expect(check(v, 'E1_cuadre')?.valor).toMatch(/2 notas/);
    expect(hallazgosDe(v, sinAj)).toEqual(['nc_aplicada']);
  });

  it('NEGATIVA: una nota que relaciona varias facturas no se descuenta, aunque su monto sea la diferencia exacta', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: FACT }), notasRelacionadas: [rel('NC-COMP', 4000, 3)] }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('falla');
    expect(v.notaCredito).toBeNull();
    expect(check(v, 'E1_cuadre')?.nota).toMatch(/NC-COMP .*relaciona 3 facturas/);
    // Con una compartida a la vista no se afirma el cobro.
    expect(hallazgosDe(v, sinAj)).toEqual([]);
    expect(v.notas.porCobrar).toBeNull();
  });

  it('su nota trae MÁS descuento que la diferencia: no cuadra, se dice cuánto queda y no es cobro', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: FACT }), notasRelacionadas: [rel('NC-GRANDE', 5000)] }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('falla');
    expect(check(v, 'E1_cuadre')?.nota).toMatch(/Con su nota de crédito NC-GRANDE \(\$5,000\.00\) queda \$1,000\.00 menor/);
    expect(hallazgosDe(v, sinAj)).toEqual([]);
  });

  it('su nota trae MENOS que la diferencia: se cobra sólo lo que falta', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: FACT }), notasRelacionadas: [rel('NC-CHICA', 1000)] }));
    expect(v.notas.porCobrar).toBe(3000);
    expect(hallazgosDe(v, sinAj)).toEqual(['cobrar_nc']);
  });

  it('sin ninguna nota: se cobra la diferencia completa (como antes)', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: FACT }) }));
    expect(v.notas.porCobrar).toBe(4000);
    expect(hallazgosDe(v, sinAj)).toEqual(['cobrar_nc']);
  });

  it('con relacionadas, la sugerida por importe se ignora', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: FACT }), notasRelacionadas: [rel('NC-REL', 4000)],
      notaSugerida: { uuid: 'NC-IMPORTE', total: 4000, fecha: '2026-10-01' } }));
    expect(v.notaCredito?.uuid).toBe('NC-REL');
    expect(v.notas.sugerida).toBeNull();
  });

  it('una factura que ya cuadra no toca notas; la vía remisión tampoco', () => {
    expect(veredictoExpediente(base({ notasRelacionadas: [rel('NC', 100)] })).notas.exclusivas).toEqual([]);
    const r = veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-09-01', proveedorEnContpaqi: false, totalLeido: FACT,
      notasRelacionadas: [rel('NC', 4000)] }));
    expect(r.via).toBe('remision');
    expect(r.notaCredito).toBeNull();
  });

  describe('notasParaFactura', () => {
    const f = { uuid: UUID.toLowerCase(), emisor_rfc: 'aco101112411', fecha: '2026-09-21' };
    it('liga por la relación del XML, sin importar mayúsculas ni el importe', () => {
      const s = notasParaFactura(f, 4000, 48210.5, [nota('NC-1', 3100, [UUID]), nota('NC-2', 900, [UUID, 'OTRA'])]);
      expect(s.relacionadas).toEqual([
        { uuid: 'NC-1', total: 3100, fecha: '2026-10-01', facturas: 1 },
        { uuid: 'NC-2', total: 900, fecha: '2026-10-01', facturas: 2 },
      ]);
      expect(s.sugerida).toBeNull();
    });
    it('NEGATIVA (el caso de prod): la nota de OTRA factura con el importe exacto no entra ni como sugerencia', () => {
      const s = notasParaFactura(f, 4000, 48210.5, [nota('NC-DE-OTRA', 4000, ['OTRA-FACTURA'])]);
      expect(s.relacionadas).toEqual([]);
      expect(s.sugerida).toBeNull();
    });
    it('NEGATIVA (la inestabilidad de prod): llega una nota nueva parecida de otra factura y el veredicto no cambia', () => {
      const antes = notasParaFactura(f, 4000, 48210.5, [nota('NC-SUELTA', 4000, [])]);
      const despues = notasParaFactura(f, 4000, 48210.5, [nota('NC-SUELTA', 4000, []), nota('NC-NUEVA', 3990, ['OTRA'])]);
      expect(antes.sugerida?.uuid).toBe('NC-SUELTA');
      expect(despues.sugerida?.uuid).toBe('NC-SUELTA');
    });
    it('sin relación en el XML: la de importe se sugiere, y sólo si es del mismo emisor', () => {
      expect(notasParaFactura(f, 4000, 48210.5, [nota('NC-SUELTA', 4000, [])]).sugerida?.uuid).toBe('NC-SUELTA');
      expect(notasParaFactura(f, 4000, 48210.5, [{ ...nota('NC-AJENA', 4000, []), emisor_rfc: 'BIM011108DJ5' }]).sugerida).toBeNull();
    });
    it('una nota que relaciona algo de otro tipo (anticipo) no se sugiere', () => {
      expect(notasParaFactura(f, 4000, 48210.5, [nota('NC-07', 4000, [], true)]).sugerida).toBeNull();
    });
  });
});

describe('[RE.62] relacionadosDeXml: el trozo CfdiRelacionados del XML de la nota', () => {
  // XML sintético con la forma del CFDI 4.0 (el trozo arranca en la primera «CfdiRelacionados»).
  const bloque = (tipo: string, ...uuids: string[]) =>
    `CfdiRelacionados TipoRelacion="${tipo}">${uuids.map((u) => `<cfdi:CfdiRelacionado UUID="${u}"/>`).join('')}</cfdi:`;
  const A = 'AAAAAAAA-0000-4000-8000-000000000001', B = 'BBBBBBBB-0000-4000-8000-000000000002', C = 'cccccccc-0000-4000-8000-000000000003';
  it('un bloque 01 con dos facturas', () => {
    expect(relacionadosDeXml(bloque('01', A, B))).toEqual([A, B]);
  });
  it('el 03 (devolución) también cuenta y el UUID sale en mayúsculas', () => {
    expect(relacionadosDeXml(bloque('03', C))).toEqual([C.toUpperCase()]);
  });
  it('NEGATIVA: 04 (sustitución) y 07 (anticipo) no son facturas que la nota rebaje', () => {
    expect(relacionadosDeXml(bloque('04', A))).toEqual([]);
    expect(relacionadosDeXml(bloque('07', A))).toEqual([]);
  });
  it('varios bloques: se queda con los 01/03 aunque el primero sea otro tipo (el caso 01 + 04 de prod)', () => {
    expect(relacionadosDeXml(bloque('04', A) + '><cfdi:' + bloque('01', B))).toEqual([B]);
    expect(relacionadosDeXml(bloque('01', A) + '><cfdi:' + bloque('01', B) + '><cfdi:' + bloque('01', A))).toEqual([A, B]);
  });
  it('sin trozo no relaciona nada; traeRelacion distingue «nada» de «otro tipo»', () => {
    expect(relacionadosDeXml(null)).toEqual([]);
    expect(traeRelacion(null)).toBe(false);
    expect(traeRelacion(bloque('07', A))).toBe(true);
  });
});

describe('[RE.63] notasLados: la rebaja está en Kepler, en el CFDI, en los dos o en ninguno', () => {
  const sinAj = { operativo: 0, comercial: 0 };
  const k = (folio: string, aplicado: number) => ({ tipo: '55' as const, folio, aplicado, fecha: '2026-10-01', motivo: null });
  const c = (uuid: string, total: number, facturas = 1) => ({ uuid, total, fecha: '2026-10-02', facturas });
  const v = () => veredictoExpediente(base());
  it('las dos: se dicen los dos totales y la diferencia CFDI − Kepler', () => {
    const l = notasLados([k('0000101', 900), k('0000102', 100)], [c('NC-1', 1170)]);
    expect(l.estado).toBe('ambas');
    expect(l.keplerTotal).toBe(1000);
    expect(l.cfdiTotal).toBe(1170);
    expect(l.diferencia).toBe(170);
    expect(hallazgosDe(v(), sinAj, l)).toEqual([]);
  });
  it('sólo CFDI: el proveedor la timbró y Kepler no la aplicó → aplicarla en Kepler', () => {
    const l = notasLados([], [c('NC-1', 500)]);
    expect(l.estado).toBe('solo_cfdi');
    expect(l.diferencia).toBeNull();
    expect(hallazgosDe(v(), sinAj, l)).toEqual(['nc_solo_cfdi']);
  });
  it('sólo Kepler: Kepler ya descontó y no hay CFDI de la nota → pedírsela al proveedor', () => {
    const l = notasLados([k('0000101', 900)], []);
    expect(l.estado).toBe('solo_kepler');
    expect(hallazgosDe(v(), sinAj, l)).toEqual(['nc_solo_kepler']);
  });
  it('NEGATIVA: sin factura ligada el lado del SAT NO se mide — no es «sólo Kepler»', () => {
    const l = notasLados([k('0000101', 900)], null);
    expect(l.estado).toBe('cfdi_no_medido');
    expect(l.cfdiTotal).toBeNull();
    expect(hallazgosDe(v(), sinAj, l)).toEqual([]);
  });
  it('ninguna (con o sin factura ligada) no da hallazgo', () => {
    expect(notasLados([], []).estado).toBe('ninguna');
    expect(notasLados([], null).estado).toBe('ninguna');
    expect(hallazgosDe(v(), sinAj, notasLados([], []))).toEqual([]);
  });
  it('una nota CFDI compartida con otras facturas se marca: su diferencia no es atribuible al peso', () => {
    expect(notasLados([k('0000101', 900)], [c('NC-COMP', 3000, 4)]).compartida).toBe(true);
    expect(notasLados([k('0000101', 900)], [c('NC-1', 900)]).compartida).toBe(false);
  });
  it('NEGATIVA: el lado de las notas NO cambia el cubo ni los demás hallazgos', () => {
    const vv = veredictoExpediente(base({ cfdi: cfdi({ total: 48210.5 + 500 }) }));
    expect(vv.cubo).toBe('revisar');
    expect(hallazgosDe(vv, sinAj, notasLados([], [c('NC-1', 300)]))).toEqual(['cobrar_nc', 'nc_solo_cfdi']);
    expect(veredictoExpediente(base()).cubo).toBe('auto');
  });
});

describe('[RE.63] los netos: ¿la nota de un solo lado cambia lo que se paga?', () => {
  const k = (aplicado: number) => ({ tipo: '55' as const, folio: '0000101', aplicado, fecha: null, motivo: null });
  const c = (total: number, facturas = 1) => ({ uuid: 'NC-1', total, fecha: null, facturas });
  it('sólo CFDI con la entrada capturada YA con el descuento: los netos cuadran (aplicarla en Kepler la duplicaría)', () => {
    // Patrón medido en prod: factura 100,000 − nota 5,000 = entrada 95,000 (montos sintéticos).
    const l = notasLados([], [c(5000)], { factura: 100000, entrada: 95000 });
    expect(l.estado).toBe('solo_cfdi');
    expect(l.netosCuadran).toBe(true);
    expect(l.difNeta).toBe(0);
  });
  it('sólo CFDI con la entrada completa: Kepler pagaría la nota de más (dif neta negativa)', () => {
    const l = notasLados([], [c(5000)], { factura: 100000, entrada: 100000 });
    expect(l.netosCuadran).toBe(false);
    expect(l.difNeta).toBe(-5000);
  });
  it('sólo Kepler con la factura completa: el proveedor factura neto más de lo que Kepler pagará', () => {
    const l = notasLados([k(9000)], [], { factura: 100000, entrada: 100000 });
    expect(l.estado).toBe('solo_kepler');
    expect(l.netoKepler).toBe(91000);
    expect(l.difNeta).toBe(9000);
    expect(l.netosCuadran).toBe(false);
  });
  it('NEGATIVA: con nota compartida o sin factura ligada el neto del CFDI no se afirma', () => {
    expect(notasLados([], [c(5000, 3)], { factura: 100000, entrada: 95000 }).netosCuadran).toBeNull();
    expect(notasLados([k(9000)], null, { factura: null, entrada: 100000 }).netosCuadran).toBeNull();
  });
});

describe('[RE.65] R-v4: el cuadre mira las notas de los dos lados, en netos (asimétrico)', () => {
  // Entrada de base: 48,210.50. Montos sintéticos.
  const k = (aplicado: number) => ({ tipo: '55' as const, folio: '0000101', aplicado, fecha: null, motivo: null });
  const c = (total: number, facturas = 1) => ({ uuid: 'NC-1', total, fecha: '2026-10-01', facturas });
  it('bruto cuadra, pero con la nota del CFDI Kepler pagaría MÁS: no pasa sola', () => {
    const v = veredictoExpediente(base({ notasRelacionadas: [c(4000)] }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('falla');
    expect(check(v, 'E1_cuadre')?.nota).toMatch(/Kepler pagaría \$4,000\.00 más/);
    expect(v.cubo).toBe('revisar');
  });
  it('bruto no cuadra (la factura ya venía neta) y los netos sí: pasa sola', () => {
    const v = veredictoExpediente(base({ cfdi: cfdi({ total: 48210.5 - 4000 }), notasKepler: [k(4000)] }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('ok');
    expect(check(v, 'E1_cuadre')?.valor).toMatch(/\(netos\)/);
    expect(v.cubo).toBe('auto');
  });
  it('NEGATIVA: Kepler pagaría MENOS (descontó y el proveedor no timbró su nota): no cambia, pasa sola', () => {
    const v = veredictoExpediente(base({ notasKepler: [k(4000)] }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('ok');
    expect(v.cubo).toBe('auto');
  });
  it('NEGATIVA: con una nota compartida el neto no se afirma y el cuadre bruto manda', () => {
    const v = veredictoExpediente(base({ notasRelacionadas: [c(4000, 3)] }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('ok');
    expect(v.cubo).toBe('auto');
  });
  it('NEGATIVA: la vía remisión no mira notas', () => {
    const v = veredictoExpediente(base({ cfdi: null, fechaDocumento: '2026-09-01', proveedorEnContpaqi: false, totalLeido: 48210.5, notasKepler: [k(4000)] }));
    expect(v.via).toBe('remision');
    expect(v.cubo).toBe('auto');
  });
});

describe('[RE.93] el descuento al pago explica la factura a precio de lista', () => {
  // Montos sintéticos (el repo es público). La entrada de Kepler va neta: lista × 0.9506 (3 % + 2 % en cascada).
  const sinAj = { operativo: 0, comercial: 0 };
  const LISTA = 50000;
  const NETO = 47530;
  const dap = [{ factor: 0.9506 }];
  const conEntrada = (p: Partial<EntradaVeredicto>) => base({ entrada: { ...base().entrada, monto: NETO }, ...p });

  it('factura (CFDI) a lista y Kepler con el neto: el total cuadra, pasa y NO pide cobrar nota de crédito', () => {
    const v = veredictoExpediente(conEntrada({ cfdi: cfdi({ total: LISTA }), descuentosAlPago: dap }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('ok');
    expect(check(v, 'E1_cuadre')?.nota).toMatch(/descuento que el proveedor toma al pagar \(4\.94%\).*precio de lista/);
    expect(check(v, 'E1_cuadre')?.valor).toMatch(/descuento al pago 4\.94%/);
    expect(v.notas.porCobrar).toBeNull();
    expect(hallazgosDe(v, sinAj)).toEqual([]);
    // La diferencia cruda se sigue publicando: es un hecho, no un veredicto.
    expect(v.diferencia).toBe(LISTA - NETO);
  });

  it('CONTROL: la misma factura sin descuento declarado sigue en «cobrar nota de crédito»', () => {
    const v = veredictoExpediente(conEntrada({ cfdi: cfdi({ total: LISTA }) }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('falla');
    expect(hallazgosDe(v, sinAj)).toEqual(['cobrar_nc']);
  });

  it('CONTROL: un descuento declarado que NO es el de esta diferencia no la explica', () => {
    const v = veredictoExpediente(conEntrada({ cfdi: cfdi({ total: LISTA }), descuentosAlPago: [{ factor: 0.97 }] }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('falla');
    expect(hallazgosDe(v, sinAj)).toEqual(['cobrar_nc']);
  });

  it('con varios declarados, el que cuadra explica', () => {
    const v = veredictoExpediente(conEntrada({ cfdi: cfdi({ total: LISTA }), descuentosAlPago: [{ factor: 0.97 }, ...dap] }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('ok');
  });

  it('vía remisión (sin CFDI, proveedor fuera de ContPAQi): el total leído del papel también', () => {
    const v = veredictoExpediente(conEntrada({ cfdi: null, docTipo: 'remision', totalLeido: LISTA, descuentosAlPago: dap }));
    expect(v.via).toBe('remision');
    expect(check(v, 'E1_cuadre')?.estado).toBe('ok');
    expect(check(v, 'E1_cuadre')?.nota).toMatch(/la remisión viene a precio de lista/);
  });

  it('una nota de crédito que relaciona esta factura va PRIMERO (es un documento)', () => {
    const v = veredictoExpediente(conEntrada({ cfdi: cfdi({ total: LISTA }), descuentosAlPago: dap,
      notasRelacionadas: [{ uuid: 'NC-X', total: LISTA - NETO, fecha: '2026-10-01', facturas: 1 }] }));
    expect(v.notaCredito?.uuid).toBe('NC-X');
    expect(check(v, 'E1_cuadre')?.nota).toMatch(/nota de crédito NC-X/);
  });

  it('una factura MENOR no se explica con un descuento (el descuento baja, no sube)', () => {
    const v = veredictoExpediente(conEntrada({ cfdi: cfdi({ total: NETO * 0.9506 }), descuentosAlPago: dap }));
    expect(check(v, 'E1_cuadre')?.estado).toBe('falla');
  });

  it('explicada por el descuento, ya no sugiere una nota que «casaría por importe»', () => {
    const v = veredictoExpediente(conEntrada({ cfdi: cfdi({ total: LISTA }), descuentosAlPago: dap,
      notaSugerida: { uuid: 'NC-IMPORTE', total: LISTA - NETO, fecha: '2026-10-01' } }));
    expect(v.notas.sugerida).toBeNull();
    expect(check(v, 'E1_cuadre')?.estado).toBe('ok');
  });
});
