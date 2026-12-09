import {
  alcanceDelAcreedor, avisoDeFechas, comentarioDeLaSolicitud, cuentaFueraDeAlcance, evidenciaEsElSat, faltaParaPedir, fechaReal, rfcCompatible,
  lineaAmpara, puedePedir, referenciaDelComprobante, totalesDeLaSolicitud, type EstadoSolicitudGasto,
  basesDeQuienPide, correoValido, cuentaDePago, fechaDePago, hayInformacionDePago, PLAZOS_DE_PAGO,
  conceptoDistintoDeCedis, rubroDeCuenta, lecturaParaGuardar, fechaLeidaProponible, conceptoSinCuenta, motivoParaNoOfrecer,
  esCuentaDeActivo, vidaFiscalEnMeses, importePorUnidad, activoLimpio, faltaDelActivo, UMBRAL_ACTIVO_POR_UNIDAD, activoEnUnaLinea,
  esCuentaDeImpuesto, impuestoNoPermitido, MOTIVO_SOLO_CONTABILIDAD, repartirPorPonderacion, ponderacionDe, faltaDelImpuesto,
  periodoValido, periodoEnKepler, impuestoLimpio, periodoDeTexto, referenciaDePago, acreedorDeLaAutoridad, avisosDeLaLectura,
  type LeidoDelFormatoDePago,
  reciboDeImpuesto, frenoDelRecibo, textoDeLaSolicitud, VENTANA_DEL_RECIBO, DIAS_DUPLICADO_AUTORIDAD, type DuplicadoProbable,
  anoDelProyecto, proyectoDeOtroAno, basesSinPresupuestoSiguiente, marcarProyectosDelAno, frenadaPorProyecto,
} from './solicitud-gasto.contract';

/** Una solicitud completa y válida: la base de cada caso, que después se rompe en UNA cosa. */
const buena = (): EstadoSolicitudGasto => ({
  sucursal: '08', acreedor: 'GA022',
  renglones: [{ concepto: '240', proyecto: '2-15-26-02', departamento: '1-02-32-15', importe: 4740, cuenta: '602-008' }],
  iva: 758.4, fecha_solicitud: '2026-11-13',
  comprobante: { tipo: 'ticket', folio: '1198', fecha: '2026-11-12' },
  forma_pago: 'transferencia', forma_pago_detalle: '882301',
  archivos: [{ role: 'comprobante_1', live: true }],
});

describe('[PGP.122] alcanceDelAcreedor — DS3, firmado por Francisco el 2026-11-14', () => {
  it('entra el gasto operativo G…, incluidos GNF… (viáticos y arrastre) y los GN que no son nómina', () => {
    for (const c of ['GA022', 'GFS001', 'GG015', 'GNFC002', 'GN003', 'gfs001']) expect(alcanceDelAcreedor(c), c).toEqual({ dentro: true });
  });
  // `[PGP.122.22]` La nómina ENTRA desde el 2026-12-04 (Edgar: «que puedan subir las nóminas»).
  // Antes estaba en la lista de abajo; moverla de lista es el cambio, y esta prueba es la que lo fija.
  it('⭐ la nómina (GN001) entra, por decisión de Edgar del 2026-12-04', () => {
    for (const c of ['GN001', 'gn001', ' GN001 ']) expect(alcanceDelAcreedor(c), c).toEqual({ dentro: true });
  });
  it('⛔ NEGATIVA — comisiones bancarias, tarjetas, préstamos, compras y sucursales se quedan en Kepler', () => {
    for (const c of ['GB004', 'TC001', 'A0001', 'C0001', 'TI001', '', null]) expect(alcanceDelAcreedor(c).dentro, String(c)).toBe(false);
  });
});

describe('[PGP.122] cuentaFueraDeAlcance — lo que no es gasto aunque pase por la solicitud', () => {
  it('capital de créditos queda fuera; SUA e impuestos ya no: los pide Contabilidad ([PGP.122.19], DS60)', () => {
    expect(cuentaFueraDeAlcance('210-001')).toMatch(/Kepler/);
    for (const c of ['601-015', '761-001', '762-001', '763-001']) expect(cuentaFueraDeAlcance(c), c).toBeNull();
  });
  it('[PGP.122.17] el activo fijo (150) ya entra (DS47): con su propio formulario, no fuera de alcance', () => {
    for (const c of ['150-002', '150-009', '150']) expect(cuentaFueraDeAlcance(c), c).toBeNull();
  });
  it('el gasto entra, incluida la nómina-hermana 601-001 que no es SUA', () => {
    for (const c of ['602-008', '611-006', '601-001', '603-001', '1500-001', null]) expect(cuentaFueraDeAlcance(c), String(c)).toBeNull();
  });
});

describe('[PGP.122] R14 conceptoDistintoDeCedis — la cuenta del concepto aquí contra la de CEDIS', () => {
  const capitan = { codigo: '074', nombre: 'CAPITAN DE MARCA.', cuenta: '102' };
  const capitanCedis = { nombre: 'CAPITAN DE MARCA.', cuenta: '606-014' };
  it('el caso medido: el 074 va a 102 (caja) en 01 y a 606-014 (gasto) en 00 → bloquea, y dice cuentas y quién lo corrige', () => {
    const m = conceptoDistintoDeCedis(capitan, capitanCedis, '01');
    expect(m).toMatch(/CAPITAN DE MARCA \(074\)/);
    expect(m).toMatch(/102/);
    expect(m).toMatch(/606-014/);
    expect(m).toMatch(/Contabilidad/);
  });
  it('el nombre se compara sin punto final, espacios ni mayúsculas: sigue siendo el mismo concepto', () => {
    expect(conceptoDistintoDeCedis({ ...capitan, nombre: ' capitan  de marca ' }, capitanCedis, '06')).toMatch(/Contabilidad/);
  });
  it('el mismo rubro con otra subcuenta (la caja propia de La Piedad) entra', () => {
    expect(conceptoDistintoDeCedis({ codigo: '012', nombre: 'CAJA GENERAL LPA.', cuenta: '102-0142' }, { nombre: 'CAJA GENERAL LPA.', cuenta: '102-0042' }, '02')).toBeNull();
    expect(conceptoDistintoDeCedis({ codigo: '240', nombre: 'X', cuenta: '602-008' }, { nombre: 'X', cuenta: '602-008' }, '08')).toBeNull();
  });
  it('el mismo código con OTRO nombre es otro concepto (el 246: «Traspaso salida» en 00, «Degustación» en 02) → entra', () => {
    expect(conceptoDistintoDeCedis({ codigo: '246', nombre: 'DEGUSTACION A CLIENTES', cuenta: '606-006' }, { nombre: 'TRASPASO SALIDA', cuenta: '515-002' }, '02')).toBeNull();
  });
  it('sin contra qué comparar entra: CEDIS mismo, CEDIS sin el concepto o sin cuenta, o el concepto sin cuenta aquí', () => {
    expect(conceptoDistintoDeCedis(capitan, capitanCedis, '00')).toBeNull();
    expect(conceptoDistintoDeCedis(capitan, null, '01')).toBeNull();
    expect(conceptoDistintoDeCedis(capitan, { nombre: 'CAPITAN DE MARCA.', cuenta: '  ' }, '01')).toBeNull();
    expect(conceptoDistintoDeCedis({ codigo: '512', nombre: 'PAPEL HIGIENICO.', cuenta: '' }, { nombre: 'PAPEL HIGIENICO.', cuenta: '608-008' }, '08')).toBeNull();
  });
  it('rubroDeCuenta: lo anterior al primer guion', () => {
    expect(rubroDeCuenta('606-014')).toBe('606');
    expect(rubroDeCuenta(' 102-0142 ')).toBe('102');
    expect(rubroDeCuenta('102')).toBe('102');
    expect(rubroDeCuenta(null)).toBe('');
  });
});

describe('[PGP.122] totalesDeLaSolicitud — en centavos, como Kepler (c16 = Σ renglones + IVA)', () => {
  it('suma sin errores de punto flotante', () => {
    expect(totalesDeLaSolicitud([{ importe: 0.1 }, { importe: 0.2 }], 0.05)).toEqual({ subtotal: 0.3, iva: 0.05, total: 0.35 });
    expect(totalesDeLaSolicitud([{ importe: 4740 }], 758.4)).toEqual({ subtotal: 4740, iva: 758.4, total: 5498.4 });
  });
});

describe('[PGP.122] avisoDeFechas — DS15: fecha de solicitud y fecha del documento', () => {
  it('el mismo día no es retroactiva; un día antes sí (el gasto ya se hizo)', () => {
    expect(avisoDeFechas('2026-11-13', '2026-11-13')).toEqual({ ok: true, retroactiva: false });
    expect(avisoDeFechas('2026-11-12', '2026-11-13')).toEqual({ ok: true, retroactiva: true });
    expect(avisoDeFechas('2026-10-14', '2026-11-13')).toEqual({ ok: true, retroactiva: true });
  });
  it('más de 30 días u otro año: no bloquea, pide motivo', () => {
    expect(avisoDeFechas('2026-10-13', '2026-11-13')).toMatchObject({ ok: false, bloquea: false });
    expect(avisoDeFechas('2025-12-31', '2026-01-02')).toMatchObject({ ok: false, bloquea: false, motivo: expect.stringMatching(/2025/) });
  });
  it('⛔ NEGATIVA — un documento posterior a la solicitud, o sin fecha, bloquea', () => {
    expect(avisoDeFechas('2026-11-14', '2026-11-13')).toMatchObject({ ok: false, bloquea: true });
    expect(avisoDeFechas(null, '2026-11-13')).toMatchObject({ ok: false, bloquea: true });
    expect(avisoDeFechas('13/11/2026', '2026-11-13')).toMatchObject({ ok: false, bloquea: true });
  });
});

describe('[PGP.122] lineaAmpara — el formato que confirmó Francisco', () => {
  it('AMPARA <tipo> <folio> DEL dd/mm/aaaa, en 60 caracteres', () => {
    expect(lineaAmpara({ tipo: 'cfdi', folio: 'F-393/7537', fecha: '2026-11-09' })).toBe('AMPARA CFDI F-393/7537 DEL 09/11/2026');
    expect(lineaAmpara({ tipo: 'ticket', folio: null, fecha: '2026-11-09' })).toBe('AMPARA TICKET S/F DEL 09/11/2026');
    expect(lineaAmpara({ tipo: 'cotizacion', folio: 'COT 12', fecha: '2026-11-20' })).toBe('AMPARA COTIZACION COT 12 DEL 20/11/2026');
  });
  it('si no cabe se recorta el folio, nunca la fecha', () => {
    const l = lineaAmpara({ tipo: 'cotizacion', folio: 'X'.repeat(80), fecha: '2026-11-09' })!;
    expect(l.length).toBeLessThanOrEqual(60);
    expect(l.endsWith(' DEL 09/11/2026')).toBe(true);
  });
  it('⛔ NEGATIVA — sin fecha no hay renglón AMPARA (no se inventa)', () => {
    expect(lineaAmpara({ tipo: 'cfdi', folio: 'F-1', fecha: null })).toBeNull();
    expect(lineaAmpara(null)).toBeNull();
  });
});

describe('[PGP.122] referencia y comentario', () => {
  it('la referencia es el folio del comprobante en 20 caracteres', () => {
    expect(referenciaDelComprobante({ tipo: 'ticket', folio: '  1084  58666 ' })).toBe('1084 58666');
    expect(referenciaDelComprobante({ tipo: 'cfdi', folio: 'A'.repeat(30) })).toHaveLength(20);
  });
  it('el comentario arma lo que hoy se teclea: concepto, periodo y unidad', () => {
    expect(comentarioDeLaSolicitud({ concepto: 'Combustible ventas', del: '2026-09-28', al: '2026-10-04', unidad: 'RAM 4000' }))
      .toBe('Combustible ventas DEL 28/09 AL 04/10 RAM 4000');
    expect(comentarioDeLaSolicitud({ concepto: 'Luz', nota: 'Recibo de octubre' })).toBe('Recibo de octubre');
  });
});

describe('[PGP.122] rfcCompatible — el RFC del catálogo de Kepler suele estar mal capturado (ERP_KEPLER §3.z.4)', () => {
  it('igual, con guiones o a ≤ 2 ediciones: compatible', () => {
    expect(rfcCompatible('XAXX010101000', 'XAXX010101000')).toBe(true);
    expect(rfcCompatible('XAXX-010101-000', 'xaxx010101000')).toBe(true);
    expect(rfcCompatible('CCA010101AB1', 'AAA010101AB1')).toBe(true); // dos letras cambiadas (el caso medido, con un RFC de prueba)
  });
  it('un catálogo sin RFC con forma de RFC no contradice nada', () => {
    expect(rfcCompatible('', 'XAXX010101000')).toBe(true);
    expect(rfcCompatible('AAA-010101-B', 'XAXX010101000')).toBe(true);
  });
  it('⛔ NEGATIVA — otro emisor (≥ 3 ediciones) o factura sin RFC: incompatible', () => {
    expect(rfcCompatible('XAXX010101000', 'BBBB990101AB1')).toBe(false);
    expect(rfcCompatible('XAXX010101000', '')).toBe(false);
  });
});

describe('[PGP.122] fechaReal — una fecha imposible es un 400 con su motivo, no un 500', () => {
  it('las que existen en el calendario pasan (bisiesto incluido)', () => {
    for (const d of ['2026-02-28', '2024-02-29', '2026-11-30', '2026-12-31']) expect(fechaReal(d), d).toBe(true);
  });
  it('⛔ NEGATIVA — imposibles o mal escritas', () => {
    for (const d of ['2026-02-30', '2026-11-31', '2026-13-01', '2025-02-29', '26-11-01', '2026-1-01', '', null, undefined]) expect(fechaReal(d), String(d)).toBe(false);
  });
  it('la compuerta la rechaza (bloquea) y el comentario no la escribe en Kepler', () => {
    expect(faltaParaPedir({ ...buena(), comprobante: { tipo: 'ticket', folio: '1', fecha: '2026-02-30' } }).map((x) => x.id)).toContain('fecha_documento');
    expect(comentarioDeLaSolicitud({ concepto: 'Renta', del: '2026-02-30', al: '2026-03-31' })).not.toMatch(/30\/02/);
  });
});

describe('[PGP.122] faltaParaPedir — la compuerta que leen el botón y el 400', () => {
  it('la solicitud completa pasa', () => {
    expect(faltaParaPedir(buena())).toEqual([]);
    expect(puedePedir(buena())).toBe(true);
  });
  it('⛔ NEGATIVA — cada hueco se nombra, uno por uno', () => {
    const casos: Array<[string, Partial<EstadoSolicitudGasto>, string]> = [
      ['sin acreedor', { acreedor: '' }, 'acreedor'],
      // `[PGP.122.22]` Era la nómina; ahora entra, así que el hueco de alcance lo ilustra una comisión bancaria.
      ['comisión bancaria', { acreedor: 'GB004' }, 'alcance'],
      ['sin renglones', { renglones: [] }, 'renglones'],
      ['renglón sin proyecto', { renglones: [{ concepto: '240', proyecto: '', departamento: '1-02-32-15', importe: 10 }] }, 'renglon'],
      ['proyecto que no cabe', { renglones: [{ concepto: '240', proyecto: '12345678901', departamento: '1-02-32-15', importe: 10 }] }, 'renglon'],
      ['importe con tres decimales', { renglones: [{ concepto: '240', proyecto: 'P', departamento: 'D', importe: 1037.875 }] }, 'importe'],
      ['importe cero', { renglones: [{ concepto: '240', proyecto: 'P', departamento: 'D', importe: 0 }] }, 'importe'],
      // [PGP.122.19] El SUA ya no está fuera para todos: sin la clave de Contabilidad, falta «impuesto».
      ['cuenta de SUA sin la clave de Contabilidad', { renglones: [{ concepto: '047', proyecto: 'P', departamento: 'D', importe: 10, cuenta: '601-015' }] }, 'impuesto'],
      ['IVA mayor que el 16 %', { iva: 900 }, 'iva'],
      ['IVA negativo', { iva: -1 }, 'iva'],
      ['sin comprobante', { comprobante: null }, 'comprobante'],
      ['documento futuro', { comprobante: { tipo: 'ticket', folio: '1', fecha: '2026-11-20' } }, 'fecha_documento'],
      ['documento viejo sin motivo', { comprobante: { tipo: 'ticket', folio: '1', fecha: '2026-09-01' } }, 'motivo_fecha'],
      ['sin forma de pago', { forma_pago: '' }, 'forma_pago'],
      ['tarjeta con 19 dígitos', { forma_pago: 'tarjeta', forma_pago_detalle: '4111111111111111111' }, 'forma_pago_detalle'],
      ['sin archivo', { archivos: [] }, 'evidencia'],
    ];
    for (const [nombre, cambio, id] of casos) {
      const f = faltaParaPedir({ ...buena(), ...cambio });
      expect(f.map((x) => x.id), nombre).toContain(id);
    }
  });
  it('un documento viejo CON motivo pasa (no bloquea, pide explicarlo)', () => {
    expect(faltaParaPedir({ ...buena(), comprobante: { tipo: 'ticket', folio: '1', fecha: '2026-09-01' }, motivo_fecha: 'llegó tarde el ticket' })).toEqual([]);
  });
  it('con el CFDI casado al SAT no se pide foto: el documento fiscal es la evidencia', () => {
    const cfdi = { tipo: 'cfdi' as const, folio: 'F-393/7537', fecha: '2026-11-12', uuid: '6F9A1B2C-3D4E-4F50-8A1B-2C3D4E5F6A7B' };
    expect(evidenciaEsElSat(cfdi)).toBe(true);
    expect(faltaParaPedir({ ...buena(), comprobante: cfdi, archivos: [] })).toEqual([]);
  });
  it('⛔ NEGATIVA — una factura SIN uuid casado sí pide su archivo', () => {
    expect(evidenciaEsElSat({ tipo: 'cfdi', folio: 'F-1', fecha: '2026-11-12' })).toBe(false);
    expect(faltaParaPedir({ ...buena(), comprobante: { tipo: 'cfdi', folio: 'F-1', fecha: '2026-11-12' }, archivos: [] }).map((x) => x.id)).toContain('evidencia');
  });
  it('DS17 — al pedir, la referencia de la transferencia y el número de cheque llegan al pagar: no se exigen', () => {
    expect(faltaParaPedir({ ...buena(), forma_pago: 'transferencia', forma_pago_detalle: '' })).toEqual([]);
    expect(faltaParaPedir({ ...buena(), forma_pago: 'cheque', forma_pago_detalle: null })).toEqual([]);
  });
  it('⛔ NEGATIVA DS17 — si se escribe, se valida su forma; y tarjeta u «otro» siguen pidiendo su dato', () => {
    expect(faltaParaPedir({ ...buena(), forma_pago: 'cheque', forma_pago_detalle: 'AB-12' }).map((x) => x.id)).toEqual(['forma_pago_detalle']);
    expect(faltaParaPedir({ ...buena(), forma_pago: 'tarjeta', forma_pago_detalle: '' }).map((x) => x.id)).toEqual(['forma_pago_detalle']);
    expect(faltaParaPedir({ ...buena(), forma_pago: 'otro', forma_pago_detalle: '' }).map((x) => x.id)).toEqual(['forma_pago_detalle']);
  });
  it('una cotización (Pedir antes de gastar) alcanza como archivo', () => {
    expect(faltaParaPedir({ ...buena(), comprobante: { tipo: 'cotizacion', folio: null, fecha: '2026-11-13' }, archivos: [{ role: 'cotizacion_1' }] })).toEqual([]);
  });
});

// ── [PGP.122.24] El presupuesto de otro año (2026-12-08) ─────────────────────────────────────────
// Dos vales de la 00 ($16,136.50) se firmaron con proyectos de diciembre de 2025 y Kepler los
// rechazó; la regla vivía sólo en el armador, a la hora de firmar. Ahora la dice el formulario.

describe('[PGP.122.24] anoDelProyecto — el año que dice el código, y sólo si de verdad es un año', () => {
  it('lee el año de la forma d-dd-AA-MM, el que usan las 9 bases', () => {
    expect(anoDelProyecto('1-44-25-12', 2026)).toBe(2025);
    expect(anoDelProyecto('1-44-26-02', 2026)).toBe(2026);
    expect(anoDelProyecto(' 2-15-26-02 ', 2026)).toBe(2026);
  });
  it('lee también la forma de La Piedad, ddd-MM-AA (142-12-25 es diciembre de 2025)', () => {
    expect(anoDelProyecto('142-12-25', 2026)).toBe(2025);
    expect(anoDelProyecto('142-02-26', 2026)).toBe(2026);
  });
  it('⛔ NEGATIVA — los proyectos que NO llevan año no se leen como uno (la regla vieja los frenaba)', () => {
    // 1-02-30-00 («mes 00»), 1-03-50-00 (2050) y 1-10-02-01 (2002): proyectos fijos, con uso real en 2026.
    for (const c of ['1-02-30-00', '1-03-50-00', '1-10-02-01']) expect(anoDelProyecto(c, 2026), c).toBeNull();
    for (const c of ['', 'P', '12345678901', null, undefined, '1-44-26-13']) expect(anoDelProyecto(c, 2026), String(c)).toBeNull();
  });
});

describe('[PGP.122.24] proyectoDeOtroAno — el freno, con su motivo', () => {
  it('el proyecto de 2025 en una solicitud de 2026 se dice, con los dos años', () => {
    expect(proyectoDeOtroAno('1-44-25-12', '2026-12-04')).toBe('el proyecto 1-44-25-12 es de 2025 y la solicitud de 2026');
    expect(proyectoDeOtroAno('142-12-25', '2026-01-05')).toBe('el proyecto 142-12-25 es de 2025 y la solicitud de 2026');
  });
  it('el del mismo año, uno sin año o una fecha que no se puede leer, no frenan', () => {
    expect(proyectoDeOtroAno('1-44-26-02', '2026-12-04')).toBeNull();
    expect(proyectoDeOtroAno('1-02-30-00', '2026-12-04')).toBeNull();
    expect(proyectoDeOtroAno('1-44-25-12', '')).toBeNull();
    expect(proyectoDeOtroAno('1-44-25-12', null)).toBeNull();
  });
  it('⛔ NEGATIVA — faltaParaPedir nombra el renglón y dice qué elegir', () => {
    const f = faltaParaPedir({ ...buena(), renglones: [
      { concepto: '240', proyecto: '2-15-26-02', departamento: '1-02-32-15', importe: 2370 },
      { concepto: '240', proyecto: '1-44-25-12', departamento: '1-02-32-15', importe: 2370 },
    ] });
    expect(f).toHaveLength(1);
    expect(f[0].id).toBe('proyecto');
    expect(f[0].motivo).toBe('en el renglón 2, el proyecto 1-44-25-12 es de 2025 y la solicitud de 2026: elige el presupuesto de 2026');
  });
  it('el mismo renglón con un proyecto sin año pasa', () => {
    expect(faltaParaPedir({ ...buena(), renglones: [{ concepto: '240', proyecto: '1-02-30-00', departamento: '1-02-32-15', importe: 4740 }] })).toEqual([]);
  });
});

describe('[PGP.122.24] basesSinPresupuestoSiguiente — la alarma del cambio de año', () => {
  const cat = [{ sucursal: '00', c1: '1-44-26-12' }, { sucursal: '00', c1: '1-44-27-01' }, { sucursal: '05', c1: '1-44-26-12' }, { sucursal: '05', c1: '1-03-50-00' }];
  it('en diciembre nombra las bases abiertas sin ni un presupuesto del año siguiente', () => {
    expect(basesSinPresupuestoSiguiente('2026-12-08', ['00', '05', '07'], cat)).toEqual({ ano: 2027, bases: ['05', '07'] });
    expect(basesSinPresupuestoSiguiente('2026-12-31', ['00'], cat)).toEqual({ ano: 2027, bases: [] });
  });
  it('⛔ NEGATIVA — un proyecto sin año (1-03-50-00) no cuenta como presupuesto del año siguiente', () => {
    expect(basesSinPresupuestoSiguiente('2026-12-08', ['05'], cat)?.bases).toEqual(['05']);
  });
  it('fuera de diciembre, sin bases abiertas o sin catálogo leído: null (no se sabe, no «todo bien»)', () => {
    expect(basesSinPresupuestoSiguiente('2026-11-30', ['05'], cat)).toBeNull();
    expect(basesSinPresupuestoSiguiente('2027-01-02', ['05'], cat)).toBeNull();
    expect(basesSinPresupuestoSiguiente('2026-12-08', [], cat)).toBeNull();
    expect(basesSinPresupuestoSiguiente('2026-12-08', ['05'], [])).toBeNull();
  });
});

describe('[PGP.122.24] marcarProyectosDelAno — el selector marca con la fecha de LA SOLICITUD', () => {
  const cat = [{ codigo: '1-44-25-12', nombre: 'DIC' }, { codigo: '1-44-26-02', nombre: 'FEB' }, { codigo: '1-02-30-00', nombre: 'FIJO' }];
  it('al pedir (hoy, 2026) marca lo de 2025 con su motivo; lo del año y lo que no lleva año, no', () => {
    expect(marcarProyectosDelAno(cat, '2026-12-08')).toEqual([
      { codigo: '1-44-25-12', nombre: 'DIC', de_otro_ano: 'Es el presupuesto de 2025: elige uno de 2026' },
      { codigo: '1-44-26-02', nombre: 'FEB' }, { codigo: '1-02-30-00', nombre: 'FIJO' },
    ]);
  });
  it('⛔ NEGATIVA — una solicitud de 2026 corregida en enero de 2027 se marca contra 2026, no contra hoy', () => {
    // Marcar contra hoy deshabilitaría justo lo único que el servidor acepta para ella (lo de 2026).
    const r = marcarProyectosDelAno([...cat, { codigo: '1-44-27-01', nombre: 'ENE' }], '2026-12-30');
    expect(r.filter((p) => !p.de_otro_ano).map((p) => p.codigo)).toEqual(['1-44-26-02', '1-02-30-00']);
    expect(r.find((p) => p.codigo === '1-44-27-01')?.de_otro_ano).toBe('Es el presupuesto de 2027: elige uno de 2026');
  });
});

describe('[PGP.122.24] frenadaPorProyecto — lo que la frenó es el proyecto', () => {
  it('la nota del armador y la de Kepler que nombra el proyecto', () => {
    expect(frenadaPorProyecto('Renglón 3: el proyecto 1-44-25-12 es de 2025 y la solicitud de 2026: elige el presupuesto de 2026')).toBe(true);
    expect(frenadaPorProyecto('Renglón 1: proyecto inválido «» (1 a 10 caracteres, sin comillas)')).toBe(true);
    expect(frenadaPorProyecto('el proyecto 9-99-26-12 no está en su catálogo')).toBe(true);
  });
  it('⛔ NEGATIVA — otro motivo, ninguna nota, o la que deja la propia corrección: no', () => {
    expect(frenadaPorProyecto('Kepler no aceptó el acreedor GP001')).toBe(false);
    expect(frenadaPorProyecto(null)).toBe(false);
    expect(frenadaPorProyecto('Proyecto corregido por Ana: renglón 3 1-44-25-12 → 1-44-26-02')).toBe(false);
  });
});

// ── S.17 (Francisco, 2026-11-16): base, plazo e información de pago ─────────────────────────────


/** Una CLABE con su dígito de control bien (calculado con la regla de Banxico) y la misma con el último dígito mal. */
const CLABE_BUENA = '012180001234567899';
const CLABE_MALA = '012180001234567890';
const ABIERTAS = ['05', '07', '08', '00', '07'];

describe('[PGP.122] S.17 basesDeQuienPide — DS27: la base sale de los almacenes de quien pide', () => {
  it('con todas: las abiertas, ordenadas y sin repetir', () => {
    expect(basesDeQuienPide(ABIERTAS, { modo: 'all', valores: [], resoluble: true })).toEqual({ bases: ['00', '05', '07', '08'], alcance: 'todas' });
  });
  it('con varias: sólo las suyas que estén abiertas (el cajero de 07 y 08)', () => {
    expect(basesDeQuienPide(ABIERTAS, { modo: 'listed', valores: ['07', '08', '03'], resoluble: true })).toEqual({ bases: ['07', '08'], alcance: 'varias' });
  });
  it('con una: esa, fija (se dice «una» aunque no esté abierta: la pantalla explica que no se ha abierto)', () => {
    expect(basesDeQuienPide(ABIERTAS, { modo: 'own', valores: ['05'], resoluble: true })).toEqual({ bases: ['05'], alcance: 'una' });
    expect(basesDeQuienPide(ABIERTAS, { modo: 'own', valores: ['03'], resoluble: true })).toEqual({ bases: [], alcance: 'una' });
  });
  it('⛔ NEGATIVA — sin almacén en su ficha o sin alcance: ninguna, NUNCA las nueve (sería pedir de más)', () => {
    expect(basesDeQuienPide(ABIERTAS, { modo: 'own', valores: [], resoluble: false })).toEqual({ bases: [], alcance: 'sin_almacen' });
    expect(basesDeQuienPide(ABIERTAS, { modo: 'listed', valores: [], resoluble: true })).toEqual({ bases: [], alcance: 'sin_almacen' });
    expect(basesDeQuienPide(ABIERTAS, { modo: 'none', valores: [], resoluble: true })).toEqual({ bases: [], alcance: 'ninguna' });
    expect(basesDeQuienPide(ABIERTAS, null)).toEqual({ bases: [], alcance: 'ninguna' });
  });
});

describe('[PGP.122] S.17 fechaDePago — DS30: el plazo vuelve fecha de pago (c18)', () => {
  const hoy = '2026-11-16';
  it('los plazos a un toque empiezan de contado', () => {
    expect(PLAZOS_DE_PAGO[0]).toBe(0);
  });
  it('de contado es hoy, aunque la factura sea vieja (no se dice «venció»)', () => {
    expect(fechaDePago({ dias: 0, desde: '2026-10-02', hoy })).toEqual({ fecha: hoy, vencio: null, desde: 'hoy' });
  });
  it('con días, desde la fecha de la factura; sin documento, desde hoy', () => {
    expect(fechaDePago({ dias: 30, desde: '2026-11-10', hoy })).toEqual({ fecha: '2026-12-10', vencio: null, desde: 'documento' });
    expect(fechaDePago({ dias: 15, desde: null, hoy })).toEqual({ fecha: '2026-12-01', vencio: null, desde: 'hoy' });
  });
  it('⛔ NEGATIVA — ya vencido: se pide para hoy y se dice cuándo venció (el servidor descarta una fecha pasada)', () => {
    expect(fechaDePago({ dias: 7, desde: '2026-10-20', hoy })).toEqual({ fecha: hoy, vencio: '2026-10-27', desde: 'documento' });
  });
  it('⛔ NEGATIVA — un plazo absurdo se acota (0 a 120) y una fecha imposible cuenta desde hoy', () => {
    expect(fechaDePago({ dias: -5, desde: '2026-11-10', hoy }).fecha).toBe(hoy);
    expect(fechaDePago({ dias: 9999, desde: null, hoy }).fecha).toBe('2027-03-16');
    expect(fechaDePago({ dias: 7, desde: '2026-02-30', hoy })).toEqual({ fecha: '2026-11-23', vencio: null, desde: 'hoy' });
  });
});

describe('[PGP.122] S.17 cuentaDePago y correoValido — DS31: lo que va al banco tiene forma', () => {
  it('la CLABE con su dígito de control, con espacios o guiones al teclearla', () => {
    expect(cuentaDePago('0121 8000 1234 5678 99')).toEqual({ ok: true, cuenta: CLABE_BUENA, tipo: 'clabe' });
    expect(cuentaDePago('4152-3134-0000-1234')).toEqual({ ok: true, cuenta: '4152313400001234', tipo: 'tarjeta' });
    expect(cuentaDePago('12345678901234')).toEqual({ ok: true, cuenta: '12345678901234', tipo: 'cuenta' });
    expect(cuentaDePago('   ')).toBeNull();
  });
  it('⛔ NEGATIVA — el error de dedo en la CLABE, letras o un largo que no es cuenta', () => {
    expect(cuentaDePago(CLABE_MALA)).toMatchObject({ ok: false });
    expect(cuentaDePago('BBVA 0121800012')).toMatchObject({ ok: false });
    expect(cuentaDePago('123456789')).toMatchObject({ ok: false });
    expect(cuentaDePago('12345678901234567890')).toMatchObject({ ok: false });
  });
  it('el correo: una sola dirección con su dominio', () => {
    expect(correoValido('pagos@proveedor.com.mx')).toBe(true);
    for (const malo of ['pagos@proveedor', 'pagosproveedor.com', 'a@b.c', 'uno@a.com, dos@b.com', 'con espacio@a.com', '']) expect(correoValido(malo)).toBe(false);
  });
  it('la compuerta: vacía no estorba; mal escrita bloquea y dice qué corregir', () => {
    expect(faltaParaPedir({ ...buena(), pago: { cuenta: '', banco: '', correo: '' } })).toEqual([]);
    expect(faltaParaPedir({ ...buena(), pago: { cuenta: CLABE_BUENA, banco: 'BBVA', correo: 'pagos@proveedor.com.mx' } })).toEqual([]);
    expect(hayInformacionDePago({ cuenta: ' ', correo: null })).toBe(false);
    expect(hayInformacionDePago({ correo: 'pagos@proveedor.com.mx' })).toBe(true);
  });
  it('⛔ NEGATIVA — la compuerta nombra cada dato mal escrito', () => {
    const ids = faltaParaPedir({ ...buena(), pago: { cuenta: CLABE_MALA, banco: 'X'.repeat(41), correo: 'pagos@' } }).map((x) => x.id);
    expect(ids).toEqual(['pago_cuenta', 'pago_banco', 'pago_correo']);
  });
});

/**
 * `[PGP.122.13]` Lo que propuso el lector se guarda con la solicitud (`capture_meta.lectura`) para MEDIR cuánto corrige la
 * gente la fecha leída: sin eso, el 2026-11-21 sólo se sabía que la fuente final era «persona» en 8 de 9 solicitudes.
 * Nunca decide nada; lo que llega de la pantalla se limpia antes de guardarse.
 */
describe('[PGP.122.13] lecturaParaGuardar', () => {
  it('guarda los cuatro datos de la lectura, tal cual', () => {
    expect(lecturaParaGuardar({ fecha: '2026-11-21', fecha_impresa: '21/11/26', total: 3000, folio: '102933', subtotal: 1, rfc: 'X' }))
      .toEqual({ fecha: '2026-11-21', fecha_impresa: '21/11/26', total: 3000, folio: '102933' });
  });
  it('⛔ limpia lo que no es: fecha sin forma ISO, total no numérico, textos largos o vacíos', () => {
    expect(lecturaParaGuardar({ fecha: '21/11/2026', fecha_impresa: 'x'.repeat(60), total: 'mucho', folio: '  ' }))
      .toEqual({ fecha: null, fecha_impresa: 'x'.repeat(40), total: null, folio: null });
    expect(lecturaParaGuardar({ total: Number.NaN })).toBeNull();
  });
  it('sin lectura (ilegible, o un servidor anterior) no se guarda nada', () => {
    expect(lecturaParaGuardar(null)).toBeNull();
    expect(lecturaParaGuardar(undefined)).toBeNull();
    expect(lecturaParaGuardar('2026-11-21')).toBeNull();
    expect(lecturaParaGuardar({ fecha: null, fecha_impresa: null, total: null, folio: null })).toBeNull();
  });
  it('el total en cero sí es una lectura (no se confunde con «nada leído»)', () => {
    expect(lecturaParaGuardar({ total: 0 })).toEqual({ fecha: null, fecha_impresa: null, total: 0, folio: null });
  });
});

/**
 * `[PGP.122.13]` Las dos primeras usuarias (2026-11-21) recibieron una fecha propuesta con el AÑO mal. La lectura sólo se
 * propone si cae en los últimos 30 días: un año mal leído queda a 365 días o más y nunca llega a la pantalla.
 */
describe('[PGP.122.13] fechaLeidaProponible — la fecha leída sólo se propone si es de los últimos 30 días', () => {
  const hoy = '2026-11-21';
  it('hoy y hasta 30 días atrás, sí', () => {
    expect(fechaLeidaProponible('2026-11-21', hoy)).toBe('2026-11-21');
    expect(fechaLeidaProponible('2026-11-11', hoy)).toBe('2026-11-11');
    expect(fechaLeidaProponible('2026-10-22', hoy)).toBe('2026-10-22');
  });
  it('⭐ el AÑO mal leído no se propone: el anterior, uno lejano («21/11/26» leído AÑO/MES/DÍA) ni el siguiente', () => {
    expect(fechaLeidaProponible('2025-11-21', hoy)).toBeNull();
    expect(fechaLeidaProponible('2021-11-26', hoy)).toBeNull();
    expect(fechaLeidaProponible('2027-11-21', hoy)).toBeNull();
  });
  it('a 31 días, o de mañana, no', () => {
    expect(fechaLeidaProponible('2026-10-21', hoy)).toBeNull();
    expect(fechaLeidaProponible('2026-11-22', hoy)).toBeNull();
  });
  it('el cambio de año no estorba: el ticket del 30 de diciembre leído el 3 de enero sí se propone', () => {
    expect(fechaLeidaProponible('2025-12-30', '2026-01-03')).toBe('2025-12-30');
  });
  it('sin fecha, sin forma ISO o con un día que no existe: null', () => {
    expect(fechaLeidaProponible(null, hoy)).toBeNull();
    expect(fechaLeidaProponible('', hoy)).toBeNull();
    expect(fechaLeidaProponible('21/11/2026', hoy)).toBeNull();
    expect(fechaLeidaProponible('2026-02-31', hoy)).toBeNull();
    expect(fechaLeidaProponible('2026-11-20', 'hoy')).toBeNull();
  });
});

/**
 * `[PGP.122.14]` Lo que «Pedir un gasto» no ofrece se DICE, no se esconde: el 2026-11-21 se buscó el 364 «PC VERIFICADOR DE
 * PRECIO» y no salía nada. El catálogo trae todo y cada concepto que no se puede pedir viene con su motivo.
 */
describe('[PGP.122.14] lo que no se ofrece se dice, con su motivo', () => {
  it('conceptoSinCuenta: sin cuenta en el catálogo de ese servidor, el motivo; con cuenta, null', () => {
    expect(conceptoSinCuenta('', '01')).toBe('Le falta la cuenta contable en el catálogo de Kepler de 01: se podrá pedir cuando Contabilidad la ponga');
    expect(conceptoSinCuenta('  ', '01')).toMatch(/Kepler de 01/);
    expect(conceptoSinCuenta(null, '06')).toMatch(/Kepler de 06/);
    expect(conceptoSinCuenta('601-002', '01')).toBeNull();
  });
  it('[PGP.122.17] el 364 «PC VERIFICADOR DE PRECIO» (150-002) ya se ofrece: es de activo y pide su formulario (DS47)', () => {
    expect(cuentaFueraDeAlcance('150-002')).toBeNull();
    expect(esCuentaDeActivo('150-002')).toBe(true);
  });
  it('motivoParaNoOfrecer: el de alcance (o sin cuenta) primero, después R14; null si se ofrece', () => {
    expect(motivoParaNoOfrecer({ fuera_de_alcance: 'A', distinto_de_cedis: 'B' })).toBe('A');
    expect(motivoParaNoOfrecer({ fuera_de_alcance: null, distinto_de_cedis: 'B' })).toBe('B');
    expect(motivoParaNoOfrecer({ fuera_de_alcance: null })).toBeNull();
    expect(motivoParaNoOfrecer({ fuera_de_alcance: '', distinto_de_cedis: '' })).toBeNull();
  });
});

/**
 * `[PGP.122.17]` La compra de un activo (anexo S §20). DS53: es activo lo que pasa de $5,000 por unidad y dura más de 12
 * meses; DS55: cada unidad es un activo; DS56: el resguardo no se pide aquí (lo asigna Control de Activos en el alta).
 */
describe('[PGP.122.19] los impuestos y el SUA (anexo S §22)', () => {
  it('esCuentaDeImpuesto: 760–763 y 601-015, con o sin subcuenta; nada más', () => {
    for (const c of ['760', '760-001', '761-002', '761-003', '762-001', '763-001', '601-015', ' 601-015 ']) expect(esCuentaDeImpuesto(c), c).toBe(true);
    for (const c of ['601-001', '7600-1', '150-002', '602-008', '210-001', '', null]) expect(esCuentaDeImpuesto(c), String(c)).toBe(false);
  });

  it('impuestoNoPermitido: sin la clave lo dice; con ella, o si no es impuesto, nada (DS60)', () => {
    expect(impuestoNoPermitido('601-015', false)).toBe(MOTIVO_SOLO_CONTABILIDAD);
    expect(impuestoNoPermitido('763-001', undefined)).toBe(MOTIVO_SOLO_CONTABILIDAD);
    expect(impuestoNoPermitido('601-015', true)).toBeNull();
    expect(impuestoNoPermitido('602-008', false)).toBeNull();
  });

  it('⭐ repartirPorPonderacion: al centavo, la suma da el total exacto (DS66)', () => {
    expect(repartirPorPonderacion(100, [1, 1, 1])).toEqual([33.34, 33.33, 33.33]);
    expect(repartirPorPonderacion(1000, [25, 75])).toEqual([250, 750]);
    // El SUA de 10-2026 se repartió en 15 renglones: con cualquier ponderación la suma vuelve al total.
    const pesos = [7, 11.4, 3, 4, 3, 3, 1, 4, 15.2, 8.2, 10, 2.8, 12.4, 5, 7];
    const r = repartirPorPonderacion(500032.72, pesos) as number[];
    expect(Math.round(r.reduce((a, x) => a + x, 0) * 100)).toBe(50003272);
    expect(r.every((x) => Math.abs(x * 100 - Math.round(x * 100)) < 1e-6)).toBe(true); // centavos exactos (tolerancia de coma flotante)
  });

  it('⛔ repartirPorPonderacion: no inventa un reparto con pesos o total inválidos', () => {
    expect(repartirPorPonderacion(100, [])).toBeNull();
    expect(repartirPorPonderacion(100, [50, 0])).toBeNull();
    expect(repartirPorPonderacion(100, [50, -1])).toBeNull();
    expect(repartirPorPonderacion(0, [1])).toBeNull();
  });

  it('ponderacionDe: la proporción de un reparto anterior, en %', () => {
    expect(ponderacionDe([250, 750])).toEqual([25, 75]);
    // Suma exactamente 100: el centavo de porcentaje que sobra va al primero (antes daba 99.99).
    expect(ponderacionDe([1, 1, 1])).toEqual([33.34, 33.33, 33.33]);
    expect(ponderacionDe([0, 5, 5])).toEqual([0, 50, 50]);
    expect(ponderacionDe([37042.36, 24694.9, 1, 1]).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10);
    expect(ponderacionDe([0, 0])).toEqual([0, 0]);
  });

  it('periodo: YYYY-MM válido y en Kepler MM-AAAA; impuestoLimpio recorta', () => {
    expect(periodoValido('2026-10')).toBe(true);
    for (const p of ['2026-13', '10-2026', '2026-1', '', null]) expect(periodoValido(p), String(p)).toBe(false);
    expect(periodoEnKepler('2026-10')).toBe('10-2026');
    expect(impuestoLimpio({ periodo: ' 2026-10 ', referencia: '0426  88PK 8700 5162 1222', fecha_limite: '2026-11-17', folio: '', otro: 1 }))
      .toEqual({ periodo: '2026-10', referencia: '0426 88PK 8700 5162 1222', fecha_limite: '2026-11-17', folio: null });
    expect(impuestoLimpio(null)).toBeNull();
  });

  const SUA = { renglones: [{ cuenta: '601-015' }, { cuenta: '601-015' }] };
  const DATOS = { periodo: '2026-10', referencia: 'M27KJ81A-4CC2-2-GKLQ', fecha_limite: '2026-11-17', folio: '773198' };
  const DOC = { tipo: 'formato_pago' as const, periodo: '2026-10', folio: '773198' };
  const motivos = (x: Parameters<typeof faltaDelImpuesto>[0]) => faltaDelImpuesto(x).map((f) => f.motivo);

  it('faltaDelImpuesto: sin renglones de impuesto no pide nada; completo, tampoco', () => {
    expect(faltaDelImpuesto({ renglones: [{ cuenta: '602-008' }] })).toEqual([]);
    expect(faltaDelImpuesto({ ...SUA, comprobante: DOC, impuesto: DATOS, iva: 0, puede_impuestos: true })).toEqual([]);
  });

  it('⛔ faltaDelImpuesto: sin la clave sólo dice que es de Contabilidad (DS60)', () => {
    expect(motivos({ ...SUA, comprobante: DOC, impuesto: DATOS, iva: 0, puede_impuestos: false })).toEqual([MOTIVO_SOLO_CONTABILIDAD]);
  });

  it('⛔ faltaDelImpuesto: cada hueco con su motivo', () => {
    const m = motivos({ renglones: [{ cuenta: '601-015' }, { cuenta: '602-008' }], comprobante: { tipo: 'ticket' }, impuesto: { periodo: '10-2026', referencia: '', fecha_limite: null }, iva: 16, puede_impuestos: true }).join(' | ');
    expect(m).toContain('el renglón 2 es de gasto');
    expect(m).toContain('el documento de un impuesto es el de la autoridad');
    expect(m).toContain('no lleva IVA');
    expect(m).toContain('falta el periodo');
    expect(m).toContain('falta la línea de captura');
    expect(m).toContain('falta la fecha límite');
    expect(motivos({ ...SUA, comprobante: DOC, impuesto: { ...DATOS, referencia: 'x'.repeat(81) }, iva: 0, puede_impuestos: true })[0]).toContain('no cabe (80');
  });

  it('⭐ lineaAmpara del formato de pago: «PERIODO: MM-AAAA · folio» (DS63), cabe en 60', () => {
    expect(lineaAmpara(DOC)).toBe('PERIODO: 10-2026 · 773198');
    expect(lineaAmpara({ tipo: 'formato_pago', periodo: '2026-10' })).toBe('PERIODO: 10-2026');
    expect((lineaAmpara({ tipo: 'formato_pago', periodo: '2026-10', folio: 'x'.repeat(80) }) as string).length).toBeLessThanOrEqual(60);
    expect(lineaAmpara({ tipo: 'formato_pago', periodo: null, fecha: '2026-11-13' })).toBeNull();
  });

  it('faltaParaPedir: un impuesto completo de Contabilidad pasa, sin fecha del papel y sin IVA', () => {
    const imp = { ...buena(), acreedor: 'GS008', iva: 0, renglones: [{ concepto: '047', proyecto: '1-00-26-02', departamento: '1-08-00-00', importe: 500032.72, cuenta: '601-015' }],
      comprobante: DOC, impuesto: DATOS, puede_impuestos: true, fecha_solicitud: '2026-11-13' };
    expect(faltaParaPedir(imp)).toEqual([]);
    expect(faltaParaPedir({ ...imp, puede_impuestos: false }).map((f) => f.id)).toEqual(['impuesto']);
  });
});
describe('[PGP.122.17] el renglón de activo', () => {
  it('activoEnUnaLinea: qué es, cuántas unidades (con lo de cada una si son varias) y dónde, para quien firma', () => {
    expect(activoEnUnaLinea({ descripcion: 'PC verificador, marca X', cantidad: 1, lugar: 'Piso de venta' }, 9000)).toBe('Compra de activo: PC verificador, marca X · 1 unidad · Piso de venta');
    expect(activoEnUnaLinea({ descripcion: 'Silla ejecutiva', cantidad: 3, lugar: null }, 18000)).toBe('Compra de activo: Silla ejecutiva · 3 unidades de $6,000.00');
    // Sin importe no se inventa lo de cada una.
    expect(activoEnUnaLinea({ descripcion: 'Silla', cantidad: 2, lugar: '' }, null)).toBe('Compra de activo: Silla · 2 unidades');
  });
  const bien = (extra = {}) => ({ tipo: 'bien' as const, descripcion: 'PC verificador de precio, marca X, modelo Y', cantidad: 1, lugar: null, ...extra });
  it('esCuentaDeActivo: sólo la 150, con o sin subcuenta', () => {
    expect(['150', '150-002', ' 150-011 '].every(esCuentaDeActivo)).toBe(true);
    expect(['1500-001', '601-002', '', null].some((c) => esCuentaDeActivo(c))).toBe(false);
  });
  it('vidaFiscalEnMeses: 1200 ÷ tasa; sin tasa o en cero (terrenos), null', () => {
    expect([30, 10, 25, 5].map(vidaFiscalEnMeses)).toEqual([40, 120, 48, 240]);
    expect([0, null, undefined, NaN].map((t) => vidaFiscalEnMeses(t as number))).toEqual([null, null, null, null]);
  });
  it('importePorUnidad: al centavo; sin cantidad entera positiva, null', () => {
    expect(importePorUnidad(15000, 3)).toBe(5000);
    expect(importePorUnidad(10000, 3)).toBe(3333.33);
    expect([importePorUnidad(100, 0), importePorUnidad(100, 1.5), importePorUnidad(null, 1)]).toEqual([null, null, null]);
  });
  it('activoLimpio: sólo los cuatro campos, textos recortados; lo que no es objeto, null', () => {
    expect(activoLimpio({ tipo: 'bien', descripcion: '  PC   nueva ', cantidad: '2', lugar: ' ', otro: 1 })).toEqual({ tipo: 'bien', descripcion: 'PC nueva', cantidad: 2, lugar: null });
    expect(activoLimpio({ tipo: 'otro' })?.tipo).toBeNull();
    expect(activoLimpio('x')).toBeNull();
  });
  it('un renglón que no es de activo no pide nada', () => {
    expect(faltaDelActivo({ cuenta: '601-002', importe: 100, activo: null }, 1)).toEqual([]);
  });
  it('⭐ el de activo: primero, ¿bien nuevo o reparación? — una reparación, refacción o consumible es gasto', () => {
    expect(faltaDelActivo({ cuenta: '150-002', importe: 8500, activo: null }, 1)[0].motivo).toMatch(/bien nuevo o es una reparación/);
    expect(faltaDelActivo({ cuenta: '150-002', importe: 8500, activo: bien({ tipo: 'gasto' }) }, 1)[0].motivo).toMatch(/es gasto, no activo/);
  });
  it('⭐ DS53: con $5,000 o menos por unidad es gasto; con más, pasa', () => {
    expect(UMBRAL_ACTIVO_POR_UNIDAD).toBe(5000);
    expect(faltaDelActivo({ cuenta: '150-002', importe: 5000, activo: bien() }, 2)[0].motivo).toContain('en el renglón 2, por $5,000.00 cada uno es gasto');
    expect(faltaDelActivo({ cuenta: '150-002', importe: 15000, activo: bien({ cantidad: 3 }) }, 1)[0].motivo).toContain('por $5,000.00 cada uno');
    expect(faltaDelActivo({ cuenta: '150-002', importe: 15003, activo: bien({ cantidad: 3 }) }, 1)).toEqual([]);
    expect(faltaDelActivo({ cuenta: '150-002', importe: 8500, activo: bien() }, 1)).toEqual([]);
  });
  it('qué es y cuántos son obligatorios; cuántos, entero de 1 a 999', () => {
    const m = (a: object) => faltaDelActivo({ cuenta: '150-001', importe: 90000, activo: bien(a) }, 1).map((f) => f.motivo).join(' | ');
    expect(m({ descripcion: '  ' })).toMatch(/falta qué es el bien/);
    expect(m({ cantidad: 0 })).toMatch(/cuántos tiene que ser/);
    expect(m({ cantidad: 2.5 })).toMatch(/cuántos tiene que ser/);
    expect(m({ cantidad: 1000 })).toMatch(/cuántos tiene que ser/);
    expect(m({ descripcion: 'x'.repeat(201) })).toMatch(/no cabe/);
  });
  it('faltaParaPedir lo junta con lo demás (la misma compuerta que el botón y el 400)', () => {
    const base = { sucursal: '00', acreedor: 'GA022', iva: 0, fecha_solicitud: '2026-11-22', comprobante: { tipo: 'cotizacion' as const, folio: '1', fecha: '2026-11-22', uuid: null }, forma_pago: 'transferencia', archivos: [{ role: 'comprobante_1' }] };
    const r = { concepto: '364', proyecto: 'P1', departamento: 'D1', importe: 3000, cuenta: '150-002' };
    const ids = (x: object) => faltaParaPedir({ ...base, renglones: [{ ...r, ...x }] } as never).filter((f) => f.id === 'activo').map((f) => f.motivo);
    expect(ids({ activo: null })).toHaveLength(1);
    expect(ids({ activo: bien() })[0]).toContain('por $3,000.00 cada uno es gasto');
    expect(ids({ importe: 9000, activo: bien() })).toEqual([]);
  });
});

describe('[PGP.122.19] el lector del documento de la autoridad (DS65): lo que convierte el código', () => {
  it('⭐ el periodo impreso se vuelve YYYY-MM en sus formas de los documentos', () => {
    expect(periodoDeTexto('10-2026').periodo).toBe('2026-10');
    expect(periodoDeTexto('10/2026').periodo).toBe('2026-10');
    expect(periodoDeTexto('2026/10').periodo).toBe('2026-10');
    expect(periodoDeTexto('202610').periodo).toBe('2026-10');
    expect(periodoDeTexto('PERIODO: 09-2026').periodo).toBe('2026-09');
    expect(periodoDeTexto('OCTUBRE 2026').periodo).toBe('2026-10');
    expect(periodoDeTexto('Septiembre de 2026').periodo).toBe('2026-09');
    expect(periodoDeTexto('OCT-26').periodo).toBe('2026-10');
  });
  it('el bimestre se vuelve su ÚLTIMO mes y se marca para revisarlo', () => {
    expect(periodoDeTexto('5o bimestre 2026')).toEqual({ periodo: '2026-10', bimestral: true });
    expect(periodoDeTexto('Bimestre 03/2026')).toEqual({ periodo: '2026-06', bimestral: true });
    expect(periodoDeTexto('quinto bimestre 2026')).toEqual({ periodo: null, bimestral: false });
  });
  it('no adivina: un mes que no existe, sin año o vacío da null', () => {
    expect(periodoDeTexto('13-2026').periodo).toBeNull();
    expect(periodoDeTexto('OCTUBRE').periodo).toBeNull();
    expect(periodoDeTexto('').periodo).toBeNull();
    expect(periodoDeTexto(null).periodo).toBeNull();
  });
  it('la línea de captura: mayúsculas y sin espacios; los guiones impresos se conservan', () => {
    expect(referenciaDePago('0426 1a2b 3C4D-5E6F')).toBe('04261A2B3C4D-5E6F');
    expect(referenciaDePago('0426.7')).toBeNull();
    expect(referenciaDePago('REF#123')).toBeNull();
    expect(referenciaDePago('9'.repeat(81))).toBeNull();
    expect(referenciaDePago('  ')).toBeNull();
  });

  const cat = [
    { clave: 'GS007', nombre: 'SERVICIO DE ADMINISTRACION TRIBUTARIA', rfc: null, usos: 0 },
    { clave: 'GS008', nombre: 'SISTEMA UNICO DE AUTODETERMINACION (SUA)', rfc: null, usos: 0 },
    { clave: 'GS009', nombre: 'SECRETARIA DE FINANZAS DEL ESTADO DE GUANAJUATO', rfc: null, usos: 0 },
    { clave: 'GS010', nombre: 'SECRETARIA DE FINANZAS DE MICHOACAN', rfc: null, usos: 0 },
    { clave: 'GF002', nombre: 'FONACOT INSTITUTO DEL FONDO NACIONAL PARA EL CONSUMO DE LOS', rfc: 'x', usos: 0 },
    { clave: 'GM010', nombre: 'MUNICIPIO DE CELAYA GTO', rfc: 'x', usos: 0 },
    { clave: 'GJ013', nombre: 'JUNTA MUNICIPAL DE AGUA POTABLE DE CELAYA GTO', rfc: null, usos: 0 },
    { clave: 'GC001', nombre: 'COMITE DE AGUA POTABLE DEL MUNICIPIO DE YURECUARO', rfc: null, usos: 0 },
  ];
  const clave = (tipo: LeidoDelFormatoDePago['tipo'], entidad: string | null = null) => acreedorDeLaAutoridad({ tipo, entidad }, cat)?.clave ?? null;
  it('⭐ el acreedor sale de la autoridad, como en el catálogo de la 00', () => {
    expect(clave('sat')).toBe('GS007');
    expect(clave('imss')).toBe('GS008');
    expect(clave('fonacot')).toBe('GF002');
    expect(clave('estatal', 'Michoacán de Ocampo')).toBe('GS010');
    expect(clave('estatal', 'Guanajuato')).toBe('GS009');
    expect(clave('municipal', 'Celaya')).toBe('GM010');
  });
  it('sin acreedor propio, sin entidad o con dos posibles no propone nada (se elige a mano)', () => {
    expect(clave('infonavit')).toBeNull();
    expect(clave('estatal')).toBeNull();
    expect(clave('otro')).toBeNull();
    expect(clave(null)).toBeNull();
    expect(clave('municipal', 'Yurécuaro')).toBeNull();
    expect(acreedorDeLaAutoridad({ tipo: 'sat', entidad: null }, [...cat, { clave: 'GS099', nombre: 'SAT RECARGOS', rfc: null, usos: 0 }])).toBeNull();
  });

  const leido = (o: Partial<LeidoDelFormatoDePago> = {}): LeidoDelFormatoDePago => ({
    autoridad: 'IMSS', tipo: 'imss', entidad: null, periodo: '2026-10', periodo_impreso: '10-2026', importe: 1000,
    desglose: [{ concepto: 'IMSS', importe: 600 }, { concepto: 'RCV', importe: 400 }], fecha_limite: '2026-11-17',
    fecha_limite_impresa: '17/11/2026', referencia: 'ABC123', clabe: null, folio: null, registro: null, ...o,
  });
  it('una lectura completa y al día no tiene avisos', () => {
    expect(avisosDeLaLectura(leido(), { hoy: '2026-11-10' })).toEqual([]);
  });
  it('⭐ avisa lo que hay que revisar: el desglose que no suma, la línea vencida, lo que no se leyó', () => {
    expect(avisosDeLaLectura(leido({ importe: 1100 }), { hoy: '2026-11-10' })[0]).toContain('El desglose suma $1,000.00 y el total dice $1,100.00');
    expect(avisosDeLaLectura(leido(), { hoy: '2026-11-18' })[0]).toContain('ya pasó');
    const sin = avisosDeLaLectura(leido({ importe: null, periodo: null, referencia: null, fecha_limite: null, desglose: [] }), { hoy: '2026-11-10' });
    expect(sin).toHaveLength(4);
    expect(avisosDeLaLectura(leido(), { hoy: '2026-11-10', bimestral: true, clabe_rechazada: true, varios_formatos: true, es_recibo_de_pago: true })).toHaveLength(4);
  });
  it('un peso de diferencia por redondeo no es aviso', () => {
    expect(avisosDeLaLectura(leido({ importe: 1000.9 }), { hoy: '2026-11-10' })).toEqual([]);
  });
});

describe('[PGP.122.20] el recibo de un impuesto ya pagado (DS69): no pide un pago', () => {
  // Los emisores y las descripciones tal como vienen en los CFDI recibidos (medido en prod, 12 meses, 2026-12-04).
  const ISN = { emisor_nombre: 'GOBIERNO DEL ESTADO DE MICHOACAN', descripciones: [' IMPUESTO SOBRE EROGA. POR REMUNERACION A L TRAB. '] };
  const REFRENDO = { emisor_nombre: 'GOBIERNO DEL ESTADO DE MICHOACAN', descripciones: [' REFRENDO ANUAL DE CALCOMANIA (AÑO 2026)'] };
  const CERTIFICADO = { emisor_nombre: 'Gobierno del Estado de Guanajuato', descripciones: ['006609785731 Exp Cert Lib Grav Anot EnLínea.2602'] };
  const IMSS = { emisor_nombre: 'INSTITUTO MEXICANO DEL SEGURO SOCIAL', descripciones: ['Cuotas IMSS '] };
  const INFONAVIT = { emisor_nombre: 'Instituto del Fondo Nacional de la Vivienda para los Trabajadores', descripciones: ['AMORTIZACION', 'Aportacion s/Credito'] };
  const ya: DuplicadoProbable = {
    donde: 'kepler', id: null, sucursal: '08', folio: '0000416', fecha: '2026-11-13', total: 16349, nota: 'PERIODO: 10-2026',
    gasto: { folio: '0000380', fecha: '2026-11-17' },
  };

  it('⭐ el impuesto sobre nómina, las cuotas del IMSS y el INFONAVIT son recibos de un impuesto', () => {
    expect(reciboDeImpuesto(ISN)).toEqual({ tipo: 'isn', que: 'del impuesto sobre nómina' });
    expect(reciboDeImpuesto(IMSS)?.tipo).toBe('imss');
    expect(reciboDeImpuesto(INFONAVIT)?.tipo).toBe('infonavit');
  });
  it('⛔ NEGATIVA — el refrendo y los certificados del mismo gobierno (la misma clave SAT 93161700) siguen siendo gasto', () => {
    expect(reciboDeImpuesto(REFRENDO)).toBeNull();
    expect(reciboDeImpuesto(CERTIFICADO)).toBeNull();
  });
  it('⛔ NEGATIVA — «nómina» en la factura de un proveedor (no de un gobierno) no es un impuesto', () => {
    expect(reciboDeImpuesto({ emisor_nombre: 'SERVICIOS DE MAQUILA DE NOMINA SA DE CV', descripciones: ['Timbrado de nómina'] })).toBeNull();
    expect(reciboDeImpuesto(null)).toBeNull();
    expect(reciboDeImpuesto({ emisor_nombre: 'GOBIERNO DEL ESTADO DE MICHOACAN', descripciones: null })).toBeNull();
  });
  it('⛔ NEGATIVA (revisión del PR) — emisor Y descripción: ni una multa del IMSS ni un despacho «de finanzas y nómina»', () => {
    // Una multa o un capital constitutivo del IMSS no son «las cuotas» (el aviso diría algo falso).
    expect(reciboDeImpuesto({ emisor_nombre: 'INSTITUTO MEXICANO DEL SEGURO SOCIAL', descripciones: ['Capital constitutivo'] })).toBeNull();
    expect(reciboDeImpuesto({ emisor_nombre: 'Instituto del Fondo Nacional de la Vivienda para los Trabajadores', descripciones: ['Constancia'] })).toBeNull();
    // Un proveedor privado con «FINANZAS» en el nombre que factura su servicio de nómina no es el impuesto.
    expect(reciboDeImpuesto({ emisor_nombre: 'ASESORIA EN FINANZAS Y NOMINA SC', descripciones: ['Servicio de cálculo de nómina'] })).toBeNull();
    // Cada guarda sola: un despacho que factura «el cálculo del impuesto sobre nómina» (lo frena el emisor) y una constancia
    // del gobierno que menciona la nómina sin ser el impuesto (la frena la descripción).
    expect(reciboDeImpuesto({ emisor_nombre: 'CONSULTORES EN FINANZAS SC', descripciones: ['Cálculo del impuesto sobre nómina'] })).toBeNull();
    expect(reciboDeImpuesto({ emisor_nombre: 'GOBIERNO DEL ESTADO DE MICHOACAN', descripciones: ['CONSTANCIA DE NO ADEUDO NOMINA'] })).toBeNull();
    // Y el impuesto sigue reconocido con el emisor de la Secretaría de Finanzas.
    expect(reciboDeImpuesto({ emisor_nombre: 'SECRETARIA DE FINANZAS Y ADMINISTRACION', descripciones: ['IMPUESTO SOBRE NOMINA'] })?.tipo).toBe('isn');
  });
  it('la solicitud encontrada se nombra en una línea: base/folio, fecha, periodo, importe y su gasto', () => {
    expect(textoDeLaSolicitud(ya)).toBe('X-A-15 08/0000416 del 13/11/2026 (PERIODO: 10-2026), $16,349.00 con impuestos; gasto X-A-10 08/0000380 del 17/11/2026');
    expect(textoDeLaSolicitud({ ...ya, gasto: null, nota: null })).toBe('X-A-15 08/0000416 del 13/11/2026, $16,349.00 con impuestos; sin gasto ligado');
    // ⛔ NEGATIVA — sin el dato (un servidor anterior no lo manda) no se afirma «todavía sin gasto».
    expect(textoDeLaSolicitud({ donde: 'kepler', id: null, folio: '0000416', fecha: '2026-11-13', total: 16349 })).toBe('X-A-15 0000416 del 13/11/2026, $16,349.00 con impuestos');
    expect(textoDeLaSolicitud({ donde: 'suite', id: 'x', sucursal: '00', folio: null, fecha: '2026-12-02', total: 500 })).toBe('vale de la Suite, todavía sin folio de Kepler del 02/12/2026, $500.00 con impuestos');
  });
  it('⭐ con su solicitud encontrada, el freno la nombra y bloquea (lleva a su aviso)', () => {
    const f = frenoDelRecibo(reciboDeImpuesto(ISN), [ya]);
    expect(f?.id).toBe('recibo');
    expect(f?.motivo).toBe('la factura es el recibo del impuesto sobre nómina, ya pagado: no se pide otra vez. Su solicitud: X-A-15 08/0000416 del 13/11/2026 (PERIODO: 10-2026), $16,349.00 con impuestos; gasto X-A-10 08/0000380 del 17/11/2026');
  });
  it('sin su solicitud también bloquea, y en el SUA dice por qué casi nunca se encuentra por importe', () => {
    expect(frenoDelRecibo(reciboDeImpuesto(IMSS), [])?.motivo).toContain('el SUA se pide por base y junta varios registros patronales');
    expect(frenoDelRecibo(reciboDeImpuesto(ISN), [])?.motivo).not.toContain('SUA');
    expect(frenoDelRecibo(reciboDeImpuesto(ISN), [])?.motivo).toContain('No se encontró su solicitud');
  });
  it('⛔ NEGATIVA — si la búsqueda falló (null) no dice «no se encontró»: dice que no se pudo revisar', () => {
    const f = frenoDelRecibo(reciboDeImpuesto(ISN), null);
    expect(f?.motivo).toContain('No se pudo revisar su solicitud');
    expect(f?.motivo).not.toContain('No se encontró');
  });
  it('lo que no es recibo de un impuesto no se frena', () => {
    expect(frenoDelRecibo(reciboDeImpuesto(REFRENDO), [ya])).toBeNull();
    expect(frenoDelRecibo(null, null)).toBeNull();
  });
  it('las ventanas medidas: la solicitud va de 4 a 37 días antes del recibo; el aviso de la autoridad mira 60 días', () => {
    expect(VENTANA_DEL_RECIBO).toEqual({ antes: 60, despues: 5 });
    expect(DIAS_DUPLICADO_AUTORIDAD).toBe(60);
  });
});
