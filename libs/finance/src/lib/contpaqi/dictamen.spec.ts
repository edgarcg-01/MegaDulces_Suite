import { dictaminar, dictaminarArchivo, resumenDictamen, type ContextoDictamen, type PolizaADictaminar } from './dictamen';
import type { MotivoNorma } from '@megadulces/contracts/finance/norma-fiscal-cfdi';

/**
 * `[CP.8.95]` Candado del dictamen. Puro: sin base, sin Nest.
 *
 * ⭐ El primer caso es el CONTROL POSITIVO: una póliza limpia con todo el contexto tiene que salir `lista` y sin
 * hallazgos. Sin él, un dictamen que bloqueara TODO pasaría cada caso de abajo y se vería igual de verde.
 *
 * Después, cada regla se dispara con UNA mutación de la póliza limpia, y las que dependen de una ventana o un
 * umbral llevan también el caso que NO debe dispararlas. Los RFC y UUID son de mentira (el repo es público).
 */
const U1 = 'AAAAAAAA-1111-4111-8111-000000000001';
const U2 = 'BBBBBBBB-2222-4222-8222-000000000002';
const EMPRESA = 'EMP010101AB1';
const PROV = 'PRO010101AB2';
const BANCO = '1020020000';
const CTA_PROV = '2120000413';
const GASTO = '5200800000';

type Asiento = PolizaADictaminar['asiento'];
const mov = (cuenta: string, abono: boolean, importe: number) => ({ cuenta, abono, importe, concepto: 'X', seg_negocio: 0 });

const poliza = (cambios: Partial<Asiento> = {}, uuids: string[] = [U1], clave = 'pago|1'): PolizaADictaminar => ({
  clave,
  uuids,
  asiento: {
    tipo_poliza: 2,
    fecha: '2026-09-15',
    concepto: 'PAGO PROVEEDOR DE PRUEBA',
    total: 1160,
    movimientos: [mov(CTA_PROV, false, 1160), mov(BANCO, true, 1160)],
    ...cambios,
  },
});

const cfdi = (cambios: Record<string, unknown> = {}) => ({
  tipo: 'I', emisor_rfc: PROV, receptor_rfc: EMPRESA, total: 1160, fecha: '2026-09-01', moneda: 'MXN', retenidos: 0,
  estatus_sat: 'vigente', sustituto: null, mixta: false, relacion: null, ...cambios,
});

// [PGP.227] Por default, cada CFDI del contexto tiene su norma leída y en regla (null = se puede asociar).
const enNorma = (cfdis: ContextoDictamen['cfdis']) => new Map<string, MotivoNorma | null>([...(cfdis ?? new Map()).keys()].map((u): [string, null] => [u, null]));
const contexto = (cambios: Partial<ContextoDictamen> = {}): ContextoDictamen => ({
  periodo: '2026-09',
  hoy: '2026-10-29',
  rfcEmpresa: EMPRESA,
  catalogo: new Map([CTA_PROV, BANCO, '5020000413', GASTO].map((c) => [c, { afectable: true, baja: false }])),
  cfdis: new Map([[U1, cfdi()]]),
  polizasDeElla: [],
  diariosDeElla: [],
  uuidEnEgresos: new Map(),
  asociacionesAl: '2026-10-29',
  ejercicios: new Map([[2026, { cerrado: false }]]),
  provisiones: new Map(),
  anticipos: new Map(),
  rfcDeCuenta: new Map([[CTA_PROV, new Set([PROV])]]),
  efos: new Set(),
  ...cambios,
  frenosNorma: 'frenosNorma' in cambios ? cambios.frenosNorma ?? null : enNorma(cambios.cfdis === undefined ? new Map([[U1, cfdi()]]) : cambios.cfdis),
});

const reglas = (d: { hallazgos: { regla: string }[] }) => d.hallazgos.map((x) => x.regla);
const sev = (d: { hallazgos: { regla: string; severidad: string }[] }, regla: string) =>
  d.hallazgos.find((x) => x.regla === regla)?.severidad;

describe('[CP.8.95] dictamen de una póliza', () => {
  it('⭐ control positivo: la póliza limpia sale lista y sin hallazgos', () => {
    const [d] = dictaminarArchivo([poliza()], contexto());
    expect(d.hallazgos).toEqual([]);
    expect(d.veredicto).toBe('lista');
  });

  describe('aritmética', () => {
    it('descuadre bloquea', () => {
      const d = dictaminar(poliza({ movimientos: [mov(CTA_PROV, false, 1160), mov(BANCO, true, 1159.99)] }), contexto());
      expect(sev(d, 'descuadre')).toBe('bloquea');
      expect(d.veredicto).toBe('bloqueada');
    });
    it('importe cero o negativo bloquea', () => {
      const p = poliza({ total: 0, movimientos: [mov(CTA_PROV, false, 0), mov(BANCO, true, 0)] });
      expect(sev(dictaminar(p, contexto()), 'importe_invalido')).toBe('bloquea');
    });
    it('fracción de centavo bloquea aunque cuadre al centavo', () => {
      const d = dictaminar(poliza({ movimientos: [mov(CTA_PROV, false, 1160.001), mov(BANCO, true, 1160.001)] }), contexto());
      expect(reglas(d)).not.toContain('descuadre');
      expect(sev(d, 'fraccion_de_centavo')).toBe('bloquea');
    });
    it('un egreso con dos abonos al banco se revisa', () => {
      const p = poliza({ movimientos: [mov(CTA_PROV, false, 1160), mov(BANCO, true, 1000), mov(BANCO, true, 160)] });
      expect(sev(dictaminar(p, contexto()), 'pata_de_banco')).toBe('revisar');
    });
  });

  describe('catálogo', () => {
    it('cuenta no afectable, de baja, inexistente y mal formada bloquean', () => {
      const cat = new Map(contexto().catalogo);
      cat.set(CTA_PROV, { afectable: false, baja: false });
      expect(sev(dictaminar(poliza(), contexto({ catalogo: cat })), 'cuenta_no_afectable')).toBe('bloquea');
      cat.set(CTA_PROV, { afectable: true, baja: true });
      expect(sev(dictaminar(poliza(), contexto({ catalogo: cat })), 'cuenta_de_baja')).toBe('bloquea');
      cat.delete(CTA_PROV);
      expect(sev(dictaminar(poliza(), contexto({ catalogo: cat })), 'cuenta_inexistente')).toBe('bloquea');
      const corta = poliza({ movimientos: [mov('2120', false, 1160), mov(BANCO, true, 1160)] });
      expect(sev(dictaminar(corta, contexto()), 'cuenta_mal_formada')).toBe('bloquea');
    });
    it('⛔ sin catálogo no pasa en verde: se pide revisar', () => {
      const d = dictaminar(poliza(), contexto({ catalogo: null }));
      expect(sev(d, 'catalogo_no_medido')).toBe('revisar');
      expect(d.veredicto).toBe('revisar');
    });
  });

  describe('fecha', () => {
    it('fuera del periodo, futura e inválida bloquean', () => {
      expect(sev(dictaminar(poliza({ fecha: '2026-08-31' }), contexto()), 'fecha_fuera_del_periodo')).toBe('bloquea');
      expect(sev(dictaminar(poliza(), contexto({ hoy: '2026-09-10' })), 'fecha_futura')).toBe('bloquea');
      expect(sev(dictaminar(poliza({ fecha: '2026-09-31' }), contexto()), 'fecha_invalida')).toBe('bloquea');
    });
    it('[CP.9.4] ejercicio cerrado, ausente o sin leer piden revisar (ContPAQi sí acepta la póliza); el abierto no', () => {
      const cerrado = contexto({ ejercicios: new Map([[2026, { cerrado: true }]]) });
      expect(sev(dictaminar(poliza(), cerrado), 'ejercicio_cerrado')).toBe('revisar');
      expect(dictaminar(poliza(), cerrado).veredicto).toBe('revisar');
      expect(sev(dictaminar(poliza(), contexto({ ejercicios: new Map([[2025, { cerrado: false }]]) })), 'ejercicio_inexistente')).toBe('revisar');
      expect(sev(dictaminar(poliza(), contexto({ ejercicios: null })), 'ejercicio_no_medido')).toBe('revisar');
      // Control: que OTRO ejercicio esté cerrado no toca a ésta.
      const otro = contexto({ ejercicios: new Map([[2026, { cerrado: false }], [2025, { cerrado: true }]]) });
      expect(reglas(dictaminar(poliza(), otro)).filter((r) => r.startsWith('ejercicio'))).toEqual([]);
    });
  });

  describe('formato', () => {
    it('un salto de línea o un carácter fuera de latin1 bloquea', () => {
      expect(sev(dictaminar(poliza({ concepto: 'PAGO\nPROVEEDOR' }), contexto()), 'caracter_invalido')).toBe('bloquea');
      expect(sev(dictaminar(poliza({ concepto: 'PAGO “COMILLAS”' }), contexto()), 'caracter_invalido')).toBe('bloquea');
    });
    it('los acentos y la eñe sí se pueden escribir', () => {
      expect(reglas(dictaminar(poliza({ concepto: 'PAGO DE CAMIÓN A PEÑA' }), contexto()))).not.toContain('caracter_invalido');
    });
    it('un concepto de más de 100 caracteres sólo avisa: no cambia el veredicto', () => {
      const d = dictaminar(poliza({ concepto: 'X'.repeat(101) }), contexto());
      expect(sev(d, 'concepto_recortado')).toBe('aviso');
      expect(d.veredicto).toBe('lista');
    });
  });

  describe('CFDI', () => {
    const conCfdi = (c: Record<string, unknown>) => contexto({ cfdis: new Map([[U1, cfdi(c)]]) });
    it('cancelado bloquea y dice cuál lo sustituye', () => {
      const d = dictaminar(poliza(), conCfdi({ estatus_sat: 'cancelado', sustituto: U2.toLowerCase() }));
      expect(sev(d, 'cfdi_cancelado')).toBe('bloquea');
      expect(d.hallazgos.find((x) => x.regla === 'cfdi_cancelado')?.mensaje).toContain(U2);
    });
    it('emitido a otro RFC bloquea', () => {
      expect(sev(dictaminar(poliza(), conCfdi({ receptor_rfc: 'OTR010101AB3' })), 'cfdi_de_otro_receptor')).toBe('bloquea');
    });
    it('UUID mal formado bloquea; desconocido se revisa', () => {
      expect(sev(dictaminar(poliza({}, ['NO-ES-UUID']), contexto()), 'uuid_mal_formado')).toBe('bloquea');
      expect(sev(dictaminar(poliza({}, [U2]), contexto()), 'cfdi_desconocido')).toBe('revisar');
    });
    it('tipo inesperado, otra moneda, retención y dos emisores se revisan', () => {
      expect(sev(dictaminar(poliza(), conCfdi({ tipo: 'P' })), 'cfdi_tipo_inesperado')).toBe('revisar');
      expect(sev(dictaminar(poliza(), conCfdi({ moneda: 'USD' })), 'cfdi_en_otra_moneda')).toBe('revisar');
      expect(sev(dictaminar(poliza(), conCfdi({ retenidos: 116 })), 'cfdi_con_retencion')).toBe('revisar');
      const dos = contexto({ cfdis: new Map([[U1, cfdi()], [U2, cfdi({ emisor_rfc: 'OTR010101AB3' })]]) });
      expect(sev(dictaminar(poliza({}, [U1, U2]), dos), 'cfdi_de_varios_emisores')).toBe('revisar');
    });
    it('sin estatus del SAT sólo avisa', () => {
      const d = dictaminar(poliza(), conCfdi({ estatus_sat: 'desconocido' }));
      expect(sev(d, 'cfdi_sin_estatus_sat')).toBe('aviso');
      expect(d.veredicto).toBe('lista');
    });
    it('⛔ sin CFDI leídos no pasa en verde', () => {
      expect(dictaminar(poliza(), contexto({ cfdis: null })).veredicto).toBe('revisar');
    });

    describe('[PGP.227] la norma fiscal del CFDI', () => {
      const s01: MotivoNorma = {
        regla: 'sin_efectos_fiscales', veredicto: 'requiere_autorizacion',
        texto: 'Uso S01 (sin efectos fiscales): necesita la autorización de Administración o Contabilidad',
      };
      const conFreno = (m: MotivoNorma | null, c: Record<string, unknown> = {}) =>
        contexto({ cfdis: new Map([[U1, cfdi(c)]]), frenosNorma: new Map([[U1, m]]) });
      it('control: en norma no dice nada (la póliza limpia sigue lista)', () => {
        const d = dictaminar(poliza(), conFreno(null));
        expect(reglas(d)).not.toContain('cfdi_fuera_de_norma');
        expect(d.veredicto).toBe('lista');
      });
      it('⭐ la S01 sin decisión BLOQUEA y dice dónde se decide', () => {
        const d = dictaminar(poliza(), conFreno(s01));
        expect(sev(d, 'cfdi_fuera_de_norma')).toBe('bloquea');
        const m = d.hallazgos.find((x) => x.regla === 'cfdi_fuera_de_norma')?.mensaje ?? '';
        expect(m).toContain(U1);
        expect(m).toContain('S01');
        expect(m).toContain('Facturas fuera de norma');
        expect(d.veredicto).toBe('bloqueada');
      });
      it('decidida «no se usa» (informativa) también bloquea', () => {
        const no: MotivoNorma = { regla: 'regimen', veredicto: 'solo_informativa', texto: 'Decidido «no se usa» por conta' };
        expect(sev(dictaminar(poliza(), conFreno(no)), 'cfdi_fuera_de_norma')).toBe('bloquea');
      });
      it('la cancelada y la emitida no se dicen dos veces: ya las frenan cfdi_cancelado y cfdi_de_otro_receptor', () => {
        const canc: MotivoNorma = { regla: 'cancelada', veredicto: 'solo_informativa', texto: 'El SAT la tiene cancelada' };
        const d = dictaminar(poliza(), conFreno(canc, { estatus_sat: 'cancelado' }));
        expect(reglas(d)).toContain('cfdi_cancelado');
        expect(reglas(d)).not.toContain('cfdi_fuera_de_norma');
        const rol: MotivoNorma = { regla: 'rol', veredicto: 'solo_informativa', texto: 'Es una factura emitida por nosotros' };
        expect(reglas(dictaminar(poliza(), conFreno(rol)))).not.toContain('cfdi_fuera_de_norma');
      });
      it('⛔ sin la norma leída no pasa en verde: se revisa', () => {
        const d = dictaminar(poliza(), contexto({ frenosNorma: null }));
        expect(sev(d, 'norma_no_medida')).toBe('revisar');
        expect(d.veredicto).toBe('revisar');
        const parcial = dictaminar(poliza(), contexto({ frenosNorma: new Map() }));
        expect(parcial.hallazgos.find((x) => x.regla === 'norma_no_medida')?.mensaje).toContain('1 de 1');
      });
      it('una póliza sin CFDI no pide la norma', () => {
        expect(reglas(dictaminar(poliza({}, []), contexto({ frenosNorma: null })))).not.toContain('norma_no_medida');
      });
    });
  });

  describe('proveedor', () => {
    it('emisor en la lista 69-B se revisa', () => {
      expect(sev(dictaminar(poliza(), contexto({ efos: new Set([PROV]) })), 'emisor_en_69b')).toBe('revisar');
    });
    it('la cuenta del proveedor es de otro RFC: se revisa', () => {
      const rc = new Map([[CTA_PROV, new Set(['OTR010101AB3'])]]);
      expect(sev(dictaminar(poliza(), contexto({ rfcDeCuenta: rc })), 'proveedor_rfc_distinto')).toBe('revisar');
    });
  });

  describe('criterio (cómo lo asienta contabilidad)', () => {
    const conNota = (relacion: string | null) =>
      contexto({ cfdis: new Map([[U1, cfdi()], [U2, cfdi({ tipo: 'E', total: 100, relacion })]]) });
    it('un pago con notas se revisa, y dice si el XML no trae la relación', () => {
      const sin = dictaminar(poliza({}, [U1, U2]), conNota(null));
      expect(sev(sin, 'lleva_notas')).toBe('revisar');
      expect(sin.hallazgos.find((x) => x.regla === 'lleva_notas')?.mensaje).toContain('no dicen en su XML');
      const con = dictaminar(poliza({}, [U1, U2]), conNota('01'));
      expect(con.hallazgos.find((x) => x.regla === 'lleva_notas')?.mensaje).not.toContain('no dicen en su XML');
    });
    it('anticipo por aplicar se revisa; un residuo de centavos, no', () => {
      expect(sev(dictaminar(poliza(), contexto({ anticipos: new Map([['000413', 5000]]) })), 'anticipo_por_aplicar')).toBe('revisar');
      expect(reglas(dictaminar(poliza(), contexto({ anticipos: new Map([['000413', 0.5]]) })))).not.toContain('anticipo_por_aplicar');
    });
    describe('doble registro (provisión por cuenta e importe, como el armado)', () => {
      const aCompra = poliza({ movimientos: [mov('5020000413', false, 1160), mov(BANCO, true, 1160)] });
      const prov = (fecha: string, centavos = 116000) => contexto({ provisiones: new Map([[`${CTA_PROV}|${centavos}`, [fecha]]]) });
      it('provisionada y cargada a compra se revisa', () => {
        expect(sev(dictaminar(aCompra, prov('2026-09-05')), 'doble_registro')).toBe('revisar');
      });
      it('una provisión posterior al pago, o de otro importe, no cuenta', () => {
        expect(reglas(dictaminar(aCompra, prov('2026-09-20')))).not.toContain('doble_registro');
        expect(reglas(dictaminar(aCompra, prov('2026-09-05', 99900)))).not.toContain('doble_registro');
      });
      it('si se paga contra 2120, la provisión se está cerrando: nada', () => {
        expect(reglas(dictaminar(poliza(), prov('2026-09-05')))).not.toContain('doble_registro');
      });
      it('⭐ un GASTO (52xx, sin sufijo) encuentra al proveedor por su RFC', () => {
        const gasto = poliza({ movimientos: [mov(GASTO, false, 1160), mov(BANCO, true, 1160)] });
        expect(sev(dictaminar(gasto, prov('2026-09-05')), 'doble_registro')).toBe('revisar');
      });
    });
    it('redondeo: hasta $1 avisa, más se revisa', () => {
      expect(sev(dictaminar(poliza({ redondeo: 0.5 }), contexto()), 'redondeo')).toBe('aviso');
      expect(sev(dictaminar(poliza({ redondeo: -2 }), contexto()), 'redondeo')).toBe('revisar');
    });
    it('falta el traspaso de IVA: se revisa', () => {
      expect(sev(dictaminar(poliza({ iva_traspaso: 'no_emitido' }), contexto()), 'iva_traspaso_pendiente')).toBe('revisar');
    });
    it('⛔ sin provisiones ni anticipos leídos no pasa en verde', () => {
      const d = dictaminar(poliza(), contexto({ provisiones: null, anticipos: null }));
      expect(reglas(d)).toEqual(expect.arrayContaining(['provision_no_medida', 'anticipo_no_medido']));
      expect(d.veredicto).toBe('revisar');
    });
  });

  describe('archivo: duplicados', () => {
    const deElla = (k: string, fecha: string, importe = 1160, cuenta = CTA_PROV) => ({
      k, fecha, renglones: [{ cuenta, abono: false, importe }, { cuenta: BANCO, abono: true, importe }],
    });
    it('ya capturada por contabilidad (±3 días) bloquea', () => {
      const [d] = dictaminarArchivo([poliza()], contexto({ polizasDeElla: [deElla('2026|9|2|77', '2026-09-17')] }));
      expect(sev(d, 'ya_capturada')).toBe('bloquea');
    });
    it('a 4 días ya no es la misma', () => {
      const [d] = dictaminarArchivo([poliza()], contexto({ polizasDeElla: [deElla('2026|9|2|77', '2026-09-19')] }));
      expect(reglas(d)).not.toContain('ya_capturada');
    });
    it('dos candidatas: desempata la cuenta del proveedor; si no desempata, se revisa', () => {
      const una = [deElla('2026|9|2|77', '2026-09-15', 1160, '2120009999'), deElla('2026|9|2|78', '2026-09-15')];
      const [a] = dictaminarArchivo([poliza()], contexto({ polizasDeElla: una }));
      expect(a.hallazgos.find((x) => x.regla === 'ya_capturada')?.mensaje).toContain('78');
      const dos = [deElla('2026|9|2|77', '2026-09-15'), deElla('2026|9|2|78', '2026-09-15')];
      const [b] = dictaminarArchivo([poliza()], contexto({ polizasDeElla: dos }));
      expect(sev(b, 'posible_ya_capturada')).toBe('revisar');
    });
    it('una póliza de contabilidad se usa una sola vez', () => {
      const ds = dictaminarArchivo([poliza({}, [U1], 'pago|1'), poliza({}, [U2], 'pago|2')],
        contexto({ polizasDeElla: [deElla('2026|9|2|77', '2026-09-15')], cfdis: new Map([[U1, cfdi()], [U2, cfdi()]]) }));
      expect(ds.filter((d) => reglas(d).includes('ya_capturada'))).toHaveLength(1);
      expect(ds.every((d) => reglas(d).includes('banco_repetido_en_archivo'))).toBe(true);
    });
    it('el CFDI en otra póliza de egreso se revisa; en la suya propia, no', () => {
      const otra = contexto({ uuidEnEgresos: new Map([[U1, ['2026|8|2|10']]]) });
      expect(sev(dictaminarArchivo([poliza()], otra)[0], 'cfdi_ya_pagado')).toBe('revisar');
      const propia = contexto({ uuidEnEgresos: new Map([[U1, ['2026|9|2|77']]]), polizasDeElla: [deElla('2026|9|2|77', '2026-09-15')] });
      expect(reglas(dictaminarArchivo([poliza()], propia)[0])).not.toContain('cfdi_ya_pagado');
    });
    it('[CP.9.4] la réplica con más de un día pide revisar las pólizas con CFDI; la de ayer no; sin fecha, no medido', () => {
      const vieja = contexto({ asociacionesAl: '2026-10-27' }); // hoy es 2026-10-29: dos días
      expect(sev(dictaminarArchivo([poliza()], vieja)[0], 'replica_rancia')).toBe('revisar');
      expect(reglas(dictaminarArchivo([poliza()], contexto({ asociacionesAl: '2026-10-28' }))[0])).not.toContain('replica_rancia');
      expect(sev(dictaminarArchivo([poliza()], contexto({ asociacionesAl: null }))[0], 'replica_no_medido')).toBe('revisar');
      // Sin CFDI no hay asociación que perderse.
      expect(reglas(dictaminarArchivo([poliza({}, [])], vieja)[0])).not.toContain('replica_rancia');
    });
    it('el mismo CFDI en dos pólizas del archivo se revisa (puede ser un pago en parcialidades)', () => {
      const ds = dictaminarArchivo([poliza({}, [U1], 'pago|1'), poliza({ fecha: '2026-09-16' }, [U1], 'pago|2')], contexto());
      expect(ds.every((d) => sev(d, 'uuid_repetido_en_archivo') === 'revisar')).toBe(true);
    });
    it('⛔ sin las pólizas de contabilidad no pasa en verde', () => {
      expect(dictaminarArchivo([poliza()], contexto({ polizasDeElla: null }))[0].veredicto).toBe('revisar');
    });
  });

  describe('[CP.8.92] archivo: traspasos ya capturados en diario', () => {
    const ORIGEN = BANCO;
    const DESTINO = '1020210000';
    const OTRO = '1020080000';
    const cat = new Map([ORIGEN, DESTINO, OTRO].map((c) => [c, { afectable: true, baja: false }]));
    // Como la arma `traspasos.ts`: diario, fin de mes, cargos a las destino y después los abonos a la origen.
    const traspasos = (pares: [string, number][], clave = 'traspaso|1'): PolizaADictaminar => ({
      clave,
      uuids: [],
      asiento: {
        tipo_poliza: 3,
        fecha: '2026-09-30',
        concepto: 'TRASPASOS ENTRE CUENTAS PRUEBA',
        total: pares.reduce((s, [, i]) => s + i, 0),
        movimientos: [...pares.map(([d, i]) => mov(d, false, i)), ...pares.map(([, i]) => mov(ORIGEN, true, i))],
      },
    });
    const diarioDeElla = (k: string, pares: [string, number][], origen = ORIGEN) => ({
      k, fecha: '2026-09-30',
      renglones: [...pares.map(([d, i]) => ({ cuenta: d, abono: false, importe: i })), ...pares.map(([, i]) => ({ cuenta: origen, abono: true, importe: i }))],
    });
    const ctx = (diariosDeElla: ReturnType<typeof diarioDeElla>[] | null) => contexto({ catalogo: cat, diariosDeElla });

    it('⭐ control: sin traspasos de ella la póliza de diario sale lista', () => {
      const [d] = dictaminarArchivo([traspasos([[DESTINO, 500], [OTRO, 300]])], ctx([]));
      expect(d.hallazgos).toEqual([]);
      expect(d.veredicto).toBe('lista');
    });
    it('todos sus traspasos ya están en su póliza de diario: bloquea', () => {
      const [d] = dictaminarArchivo([traspasos([[DESTINO, 500], [OTRO, 300]])], ctx([diarioDeElla('2026|9|3|40', [[OTRO, 300], [DESTINO, 500]])]));
      expect(sev(d, 'ya_capturada')).toBe('bloquea');
      expect(d.hallazgos.find((x) => x.regla === 'ya_capturada')?.mensaje).toContain('40');
    });
    it('⛔ con UNO ya capturado se frena la póliza entera: entregarla duplicaría ése', () => {
      const [d] = dictaminarArchivo([traspasos([[DESTINO, 500], [OTRO, 300]])], ctx([diarioDeElla('2026|9|3|40', [[DESTINO, 500]])]));
      expect(sev(d, 'ya_capturada_en_parte')).toBe('bloquea');
      expect(d.hallazgos.find((x) => x.regla === 'ya_capturada_en_parte')?.mensaje).toMatch(/^1 de 2/);
    });
    it('el mismo importe a otra destino, o desde otra origen, no es el mismo traspaso', () => {
      expect(dictaminarArchivo([traspasos([[DESTINO, 500]])], ctx([diarioDeElla('2026|9|3|40', [[OTRO, 500]])]))[0].veredicto).toBe('lista');
      expect(dictaminarArchivo([traspasos([[DESTINO, 500]])], ctx([diarioDeElla('2026|9|3|40', [[DESTINO, 500]], OTRO)]))[0].veredicto).toBe('lista');
    });
    it('un traspaso de ella se usa una sola vez: dos iguales nuestros contra uno suyo es «en parte»', () => {
      const [d] = dictaminarArchivo([traspasos([[DESTINO, 500], [DESTINO, 500]])], ctx([diarioDeElla('2026|9|3|40', [[DESTINO, 500]])]));
      expect(sev(d, 'ya_capturada_en_parte')).toBe('bloquea');
    });
    it('⛔ sin sus pólizas de diario no pasa en verde', () => {
      const [d] = dictaminarArchivo([traspasos([[DESTINO, 500]])], ctx(null));
      expect(sev(d, 'captura_previa_no_medida')).toBe('revisar');
    });
    it('la regla del egreso no toca un traspaso: una póliza de EGRESO de ella con el mismo banco e importe no lo frena', () => {
      const egresoDeElla = { k: '2026|9|2|77', fecha: '2026-09-30', renglones: [{ cuenta: GASTO, abono: false, importe: 500 }, { cuenta: ORIGEN, abono: true, importe: 500 }] };
      const [d] = dictaminarArchivo([traspasos([[DESTINO, 500]])], contexto({ catalogo: cat, diariosDeElla: [], polizasDeElla: [egresoDeElla] }));
      expect(reglas(d)).not.toContain('ya_capturada');
      expect(d.veredicto).toBe('lista');
    });
  });

  describe('[CP.8.91] archivo: póliza agrupada de egreso (comisiones)', () => {
    const COMISION = '5200650000';
    const cat = new Map([BANCO, COMISION, CTA_PROV].map((c) => [c, { afectable: true, baja: false }]));
    // Como la arma `comisiones.ts`: el cargo agregado y un abono al banco por movimiento, a fin de mes.
    const comisiones = (abonos: number[], clave = 'comisiones|1'): PolizaADictaminar => ({
      clave,
      uuids: [],
      agrupada: true,
      asiento: {
        tipo_poliza: 2, fecha: '2026-09-30', concepto: 'PAGO COMISIONES PRUEBA',
        total: abonos.reduce((s, i) => s + i, 0),
        movimientos: [mov(COMISION, false, abonos.reduce((s, i) => s + i, 0)), ...abonos.map((i) => mov(BANCO, true, i))],
      },
    });
    const suya = (k: string, abonos: number[], cargo = COMISION, fecha = '2026-09-30') => ({
      k, fecha, renglones: [{ cuenta: cargo, abono: false, importe: abonos.reduce((s, i) => s + i, 0) }, ...abonos.map((i) => ({ cuenta: BANCO, abono: true, importe: i }))],
    });
    const ctx = (polizasDeElla: ReturnType<typeof suya>[] | null) => contexto({ catalogo: cat, polizasDeElla });

    it('⭐ control: sin pólizas suyas la agrupada sale lista', () => {
      const [d] = dictaminarArchivo([comisiones([5, 0.8, 12])], ctx([]));
      expect(d.hallazgos).toEqual([]);
      expect(d.veredicto).toBe('lista');
    });
    it('todos sus movimientos ya están en su «PAGO COMISIONES» del mes: bloquea', () => {
      const [d] = dictaminarArchivo([comisiones([5, 0.8, 12])], ctx([suya('2026|9|2|300', [12, 5, 0.8])]));
      expect(sev(d, 'ya_capturada')).toBe('bloquea');
      expect(d.hallazgos.find((x) => x.regla === 'ya_capturada')?.mensaje).toContain('300');
    });
    it('⛔ con UNO ya capturado se frena entera', () => {
      const [d] = dictaminarArchivo([comisiones([5, 0.8, 12])], ctx([suya('2026|9|2|300', [12])]));
      expect(sev(d, 'ya_capturada_en_parte')).toBe('bloquea');
      expect(d.hallazgos.find((x) => x.regla === 'ya_capturada_en_parte')?.mensaje).toMatch(/^1 de 3/);
    });
    it('un egreso suyo del mismo banco e importe pero con otra cuenta de cargo (un pago a proveedor) no es la suya', () => {
      expect(dictaminarArchivo([comisiones([5, 12])], ctx([suya('2026|9|2|301', [5, 12], CTA_PROV)]))[0].veredicto).toBe('lista');
    });
    it('la del mes anterior no cuenta: los cargos fijos se repiten cada mes', () => {
      expect(dictaminarArchivo([comisiones([5, 12])], ctx([suya('2026|8|2|299', [5, 12], COMISION, '2026-08-31')]))[0].veredicto).toBe('lista');
    });
    it('cada renglón suyo se usa una vez: tres de 5.00 contra dos suyos es «en parte»', () => {
      const [d] = dictaminarArchivo([comisiones([5, 5, 5])], ctx([suya('2026|9|2|300', [5, 5])]));
      expect(sev(d, 'ya_capturada_en_parte')).toBe('bloquea');
    });
    it('⛔ sin sus pólizas no pasa en verde', () => {
      expect(sev(dictaminarArchivo([comisiones([5, 12])], ctx(null))[0], 'captura_previa_no_medida')).toBe('revisar');
    });
    it('⛔ sin la marca de agrupada, los mismos renglones son un egreso con varios abonos: se revisa y no se busca así', () => {
      const p = { ...comisiones([5, 12]), agrupada: false };
      const [d] = dictaminarArchivo([p], ctx([suya('2026|9|2|300', [5, 12])]));
      expect(sev(d, 'pata_de_banco')).toBe('revisar');
      expect(reglas(d)).not.toContain('ya_capturada');
    });
  });

  it('el resumen cuenta pólizas por veredicto y por regla', () => {
    const ds = dictaminarArchivo([poliza({}, [U1], 'pago|1'), poliza({ fecha: '2026-08-01' }, [U1], 'pago|2')], contexto());
    const r = resumenDictamen(ds);
    expect(r.polizas).toBe(2);
    expect(r.por_veredicto).toEqual({ lista: 0, revisar: 1, bloqueada: 1 });
    expect(r.por_regla.uuid_repetido_en_archivo).toEqual({ severidad: 'revisar', polizas: 2 });
    expect(r.por_regla.fecha_fuera_del_periodo.polizas).toBe(1);
  });
});
