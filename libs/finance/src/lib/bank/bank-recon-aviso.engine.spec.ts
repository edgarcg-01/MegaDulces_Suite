import { COMISIONES_AUTO_DIAS_DEFAULT, COMISIONES_AUTO_DIAS_TOPE, decidirCorrida, decidirEscrituraDeComisiones, decidirTerminarDeFinanzas, diasDelAutomatismo, firmaVacia, huellaNoMedida, motivosAgrupados, periodosAEvaluar, periodosDelAviso, textoFirma, type FirmaPeriodo } from './bank-recon-aviso.engine';

/**
 * `[CB.53]` — Candado del disparador por aviso.
 *
 * Lo que este candado cuida son las dos formas en que un motor por evento falla **sin avisar**:
 *
 *  1. **Corre de más.** El carril de ingesta emite su aviso cada vez que el CDC toca `kdm1`, o
 *     sea muchas veces al día. Sin firma, cada aviso dispararía una corrida completa (medido en
 *     prod: 2.41 s sólo en cargar el lado Kepler, 0.45 s el lado banco).
 *  2. **Corre de menos.** Si sólo se re-evaluara el mes en curso, los movimientos que Kepler
 *     captura tarde —mediana 2–5 días, **máximo 19** medido en octubre— aparecerían cuando su
 *     mes ya nunca se vuelve a mirar, y no encontrarían pareja jamás. Ése es el caso que
 *     `periodosAEvaluar` cubre y el que la prueba negativa de abajo exige.
 */

const firma = (p: Partial<FirmaPeriodo> = {}): FirmaPeriodo => ({ ...firmaVacia, kepFilas: 10, bancoFilas: 5, ...p });

describe('[CB.53] qué periodos re-evalúa cada aviso', () => {
  it('a mitad de mes basta con el mes en curso', () => {
    expect(periodosAEvaluar('2026-10-25')).toEqual(['2026-10']);
  });

  it('⚠️ en los primeros días también el mes anterior: Kepler captura hasta 19 días tarde', () => {
    expect(periodosAEvaluar('2026-10-05')).toEqual(['2026-10', '2026-09']);
  });

  it('el día del corte todavía incluye el mes anterior', () => {
    expect(periodosAEvaluar('2026-10-20')).toEqual(['2026-10', '2026-09']);
    expect(periodosAEvaluar('2026-10-21')).toEqual(['2026-10']);
  });

  it('en enero el mes anterior es diciembre del año pasado', () => {
    expect(periodosAEvaluar('2027-01-03')).toEqual(['2027-01', '2026-12']);
  });

  it('una fecha que no es una fecha falla fuerte, no devuelve un periodo inventado', () => {
    expect(() => periodosAEvaluar('hoy')).toThrow(/fecha inválida/);
  });

  it('PRUEBA NEGATIVA: con el corte en 0 (como si el lag no existiera) el mes anterior deja de mirarse', () => {
    // Es exactamente el defecto que la ventana evita: el documento que Kepler captura el día 3
    // con fecha del mes pasado no vuelve a tener quien lo busque.
    expect(periodosAEvaluar('2026-10-03', 0)).toEqual(['2026-10']);
  });
});

describe('[CB.53] cuándo merece correr', () => {
  it('corre cuando la firma cambió', () => {
    const d = decidirCorrida({ habilitado: true, corriendo: false, firma: firma(), ultimaFirma: 'otra' });
    expect(d.correr).toBe(true);
    expect(d.motivo).toBe('cambio');
  });

  it('no corre si la firma es la misma — y lo dice', () => {
    const f = firma();
    const d = decidirCorrida({ habilitado: true, corriendo: false, firma: f, ultimaFirma: textoFirma(f) });
    expect(d.correr).toBe(false);
    expect(d.motivo).toBe('sin_cambios');
    expect(d.detalle).toContain('no se movió');
  });

  it('⭐ la firma distingue un cambio de IMPORTE aunque el conteo sea idéntico', () => {
    const antes = firma({ kepCentavos: 100_00 });
    const despues = firma({ kepCentavos: 100_01 });
    expect(textoFirma(antes)).not.toBe(textoFirma(despues));
    expect(decidirCorrida({ habilitado: true, corriendo: false, firma: despues, ultimaFirma: textoFirma(antes) }).correr).toBe(true);
  });

  it('⭐ y un movimiento nuevo del lado BANCO también la mueve, no sólo los de Kepler', () => {
    const antes = firma({ bancoFilas: 5 });
    const despues = firma({ bancoFilas: 6 });
    expect(decidirCorrida({ habilitado: true, corriendo: false, firma: despues, ultimaFirma: textoFirma(antes) }).correr).toBe(true);
  });

  it('apagado no corre, y el motivo NO se confunde con «no había nada»', () => {
    const d = decidirCorrida({ habilitado: false, corriendo: false, firma: firma(), ultimaFirma: '' });
    expect(d.correr).toBe(false);
    expect(d.motivo).toBe('apagado');
  });

  it('con una corrida en curso el aviso se descarta, con su propio motivo', () => {
    const d = decidirCorrida({ habilitado: true, corriendo: true, firma: firma(), ultimaFirma: '' });
    expect(d.correr).toBe(false);
    expect(d.motivo).toBe('ya_corriendo');
  });

  it('un periodo sin datos de ningún lado tiene su propio motivo, no «sin cambios»', () => {
    const d = decidirCorrida({ habilitado: true, corriendo: false, firma: firmaVacia, ultimaFirma: '' });
    expect(d.correr).toBe(false);
    expect(d.motivo).toBe('sin_datos');
  });

  it('los cuatro motivos de NO correr son distintos entre sí (ninguno es un return mudo)', () => {
    const motivos = new Set([
      decidirCorrida({ habilitado: false, corriendo: false, firma: firma(), ultimaFirma: '' }).motivo,
      decidirCorrida({ habilitado: true, corriendo: true, firma: firma(), ultimaFirma: '' }).motivo,
      decidirCorrida({ habilitado: true, corriendo: false, firma: firmaVacia, ultimaFirma: '' }).motivo,
      decidirCorrida({ habilitado: true, corriendo: false, firma: firma(), ultimaFirma: textoFirma(firma()) }).motivo,
    ]);
    expect(motivos.size).toBe(4);
    expect([...motivos].every((m) => m !== 'cambio')).toBe(true);
  });

  it('PRUEBA NEGATIVA: sin mirar la firma, todo aviso correría — el caso que el debounce evita', () => {
    const f = firma();
    const sinDebounce = { habilitado: true, corriendo: false, firma: f, ultimaFirma: '' };
    expect(decidirCorrida(sinDebounce).correr).toBe(true);
    // …y con la firma ya registrada, el MISMO aviso repetido no vuelve a correr.
    expect(decidirCorrida({ ...sinDebounce, ultimaFirma: textoFirma(f) }).correr).toBe(false);
  });
});

describe('[CB.79] periodosDelAviso: lo que nombra un aviso de Bancos', () => {
  it('lee los periodos del aviso, sin repetir', () => {
    expect(periodosDelAviso(JSON.stringify({ origen: 'libro', periodos: ['2026-08', '2026-09', '2026-08'] }))).toEqual(['2026-08', '2026-09']);
  });
  it('[negativa] basura no suma periodos ni truena', () => {
    expect(periodosDelAviso('no es json')).toEqual([]);
    expect(periodosDelAviso(JSON.stringify({ origen: 'libro' }))).toEqual([]);
    expect(periodosDelAviso(JSON.stringify({ periodos: ['2026-13', '26-08', 7, null, '2026-8'] }))).toEqual([]);
    expect(periodosDelAviso(undefined)).toEqual([]);
  });
});

/**
 * `[CB.62.20]` La Suite escribe sus comisiones al llegar el dato, no por reloj (Edgar, 2026-12-03).
 *
 * ⛔ Lo que estas pruebas protegen no es el camino feliz: es que **el dial de conciliar no encienda
 * la escritura en el ERP**. Son dos permisos distintos y se piden aparte.
 */
describe('[CB.62.20] decidirEscrituraDeComisiones', () => {
  it('⭐ con el dial propio encendido y dato nuevo, escribe', () => {
    const d = decidirEscrituraDeComisiones({ auto: true, corrioElMotor: true });
    expect(d.correr).toBe(true);
    expect(d.motivo).toBe('corre');
  });

  it('⛔⛔ la prueba negativa que importa: sin su dial NO escribe, aunque la conciliación haya corrido', () => {
    const d = decidirEscrituraDeComisiones({ auto: false, corrioElMotor: true });
    expect(d.correr).toBe(false);
    expect(d.motivo).toBe('apagado');
    expect(d.detalle).toContain('ENABLE_COMISIONES_AUTO');
  });

  it('⛔ sin dato nuevo no escribe: no hay comisiones nuevas que escribir', () => {
    const d = decidirEscrituraDeComisiones({ auto: true, corrioElMotor: false });
    expect(d.correr).toBe(false);
    expect(d.motivo).toBe('el_motor_no_corrio');
  });

  it('⛔ apagado y sin dato: gana el apagado, para que el log diga la causa de fondo', () => {
    expect(decidirEscrituraDeComisiones({ auto: false, corrioElMotor: false }).motivo).toBe('apagado');
  });

  it('cada caso trae su detalle: un motivo sin explicación no se puede leer en el log', () => {
    for (const auto of [true, false]) {
      for (const corrioElMotor of [true, false]) {
        expect(decidirEscrituraDeComisiones({ auto, corrioElMotor }).detalle.length).toBeGreaterThan(10);
      }
    }
  });
});

/**
 * `[CB.62.24]` La ventana del automatismo.
 *
 * ⛔ El caso que esto cuida ya pasó: con el default de la propuesta (14 días) el motor escribía
 * `0 de 0` en cada aviso durante semanas, porque el trabajo estaba más atrás de su ventana.
 */
describe('[CB.62.24] diasDelAutomatismo', () => {
  it('sin variable, el default cubre el atraso y no los 14 días de la propuesta', () => {
    expect(diasDelAutomatismo(undefined)).toBe(COMISIONES_AUTO_DIAS_DEFAULT);
    expect(COMISIONES_AUTO_DIAS_DEFAULT).toBeGreaterThan(14);
  });

  it('respeta un valor puesto a mano', () => {
    expect(diasDelAutomatismo('30')).toBe(30);
  });

  it('⛔ topa: una variable mal escrita no manda a leer un año de descarga en cada aviso', () => {
    expect(diasDelAutomatismo('99999')).toBe(COMISIONES_AUTO_DIAS_TOPE);
  });

  it('⛔ basura, cero y negativo caen al default, nunca a cero días', () => {
    for (const v of ['', '  ', 'sesenta', '0', '-5', 'NaN']) {
      expect(diasDelAutomatismo(v)).toBe(COMISIONES_AUTO_DIAS_DEFAULT);
    }
  });

  it('un decimal se trunca, no redondea hacia arriba', () => {
    expect(diasDelAutomatismo('45.9')).toBe(45);
  });
});

describe('[CB.62.24] decidirTerminarDeFinanzas', () => {
  it('con su dial y dato nuevo, corre', () => {
    const d = decidirTerminarDeFinanzas({ auto: true, corrioElMotor: true });
    expect(d.correr).toBe(true);
    expect(d.motivo).toBe('corre');
  });

  it('⛔ apagado por default: su dial es PROPIO, no el de generar', () => {
    const d = decidirTerminarDeFinanzas({ auto: false, corrioElMotor: true });
    expect(d.correr).toBe(false);
    expect(d.motivo).toBe('apagado');
    expect(d.detalle).toContain('ENABLE_COMISIONES_TERMINAR_AUTO');
  });

  it('⛔ sin dato nuevo no corre', () => {
    expect(decidirTerminarDeFinanzas({ auto: true, corrioElMotor: false }).motivo).toBe('el_motor_no_corrio');
  });

  it('⛔ los dos diales son independientes: encender uno no decide por el otro', () => {
    expect(decidirEscrituraDeComisiones({ auto: true, corrioElMotor: true }).correr).toBe(true);
    expect(decidirTerminarDeFinanzas({ auto: false, corrioElMotor: true }).correr).toBe(false);
  });

  it('cada caso trae su detalle', () => {
    for (const auto of [true, false]) {
      for (const corrioElMotor of [true, false]) {
        expect(decidirTerminarDeFinanzas({ auto, corrioElMotor }).detalle.length).toBeGreaterThan(10);
      }
    }
  });
});

/**
 * `[CB.62.29]` **Que el motor diga por qué escribió cero.**
 *
 * El 2026-12-04 el automatismo publicó «0 de 16 escritos · 16 no, con su motivo en el resultado» durante un día
 * entero: el motivo estaba calculado y se tiraba. Saber que el freno era el tope del carril equivocado costó
 * medir prod a mano. Un motor que no dice por qué no actuó es indistinguible de uno roto.
 */
describe('[CB.62.29] motivosAgrupados', () => {
  it('el mismo freno repetido se lee como UN renglón con su cuenta', () => {
    const r = [
      { estado: 'apagado', motivo: 'Solicitud: Tope diario del servidor 01 alcanzado: 11 de 1 solicitudes al acreedor GB004 hoy' },
      { estado: 'apagado', motivo: 'Solicitud: Tope diario del servidor 08 alcanzado: 21 de 1 solicitudes al acreedor GB004 hoy' },
      { estado: 'apagado', motivo: 'Solicitud: Tope diario del servidor 06 alcanzado: 15 de 1 solicitudes al acreedor GB001 hoy' },
    ];
    const t = motivosAgrupados(r);
    expect(t).toContain('(3)');
    expect(t).toContain('apagado');
    expect(t).toContain('Tope diario');
    // Un solo renglón: el folio, la sucursal y el conteo no parten el grupo.
    expect(t.split(' · ')).toHaveLength(1);
  });

  it('⛔ PRUEBA NEGATIVA: dos frenos DISTINTOS no se agrupan en uno', () => {
    const t = motivosAgrupados([
      { estado: 'apagado', motivo: 'Solicitud: Tope diario del servidor 01 alcanzado: 11 de 1 solicitudes al acreedor GB004 hoy' },
      { estado: 'rechazado', motivo: 'La cuenta 1604 todavía la captura Finanzas: no tiene fecha de cambio de manos (D3)' },
    ]);
    expect(t.split(' · ')).toHaveLength(2);
    expect(t).toContain('rechazado');
  });

  it('⛔ PRUEBA NEGATIVA: sin motivos devuelve vacío, no un texto que suene a explicación', () => {
    expect(motivosAgrupados([])).toBe('');
    expect(motivosAgrupados([{ estado: 'escrito' }])).toBe('');
  });

  it('el más frecuente va primero y la lista se topa', () => {
    const muchos = [
      ...Array.from({ length: 5 }, () => ({ estado: 'apagado', motivo: 'Tope diario del servidor 01 alcanzado: 3 de 1 solicitudes hoy' })),
      { estado: 'rechazado', motivo: 'El gasto 0000150 ya no tiene saldo: su CxP está cerrada' },
      { estado: 'rechazado', motivo: 'El gasto 0000152 no trae renglones de comisión en el ODS' },
      { estado: 'rechazado', motivo: 'El IVA no coincide: el gasto 0000336 trae $39.77 y los cargos suman $39.76' },
      { estado: 'rechazado', motivo: 'La cuenta 1604 todavía la captura Finanzas' },
    ];
    const t = motivosAgrupados(muchos, 2);
    expect(t.startsWith('apagado')).toBe(true);
    expect(t).toContain('(5)');
    expect(t.split(' · ')).toHaveLength(2);
  });

  it('un motivo kilométrico no se lleva el log entero', () => {
    const largo = 'x'.repeat(500);
    expect(motivosAgrupados([{ estado: 'rechazado', motivo: largo }]).length).toBeLessThan(200);
  });
});

/**
 * `[CB.62.30]` **La configuración de escritura es parte de la firma.**
 *
 * El 2026-12-04, con los dos lados del dato quietos, se abrió el tope diario de las 8 sucursales de 1 a 20
 * y el motor contestó `sin_cambios` durante 11 minutos seguidos: 140 cargos listos ($20,077.34) esperando
 * un permiso que ya tenían. Sólo entraron al reiniciar el pod, que borra la firma de memoria.
 */
describe('[CB.62.30] la firma incluye la configuración de escritura', () => {
  const firma30 = (p: Partial<FirmaPeriodo> = {}): FirmaPeriodo =>
    ({ ...firmaVacia, kepFilas: 10, bancoFilas: 5, cfgHuella: 'aaa', ...p });

  it('cambiar SÓLO el tope (la huella) hace correr al motor, con el dato quieto', () => {
    const antes = textoFirma(firma30({ cfgHuella: 'tope1' }));
    const d = decidirCorrida({
      habilitado: true, corriendo: false,
      firma: firma30({ cfgHuella: 'tope20' }),   // el dato NO se movió: sólo la configuración
      ultimaFirma: antes,
    });
    expect(d.correr).toBe(true);
    expect(d.motivo).toBe('cambio');
  });

  it('⛔ PRUEBA NEGATIVA: con la configuración IGUAL y el dato quieto, sigue sin correr', () => {
    const misma = firma30({ cfgHuella: 'tope20' });
    const d = decidirCorrida({
      habilitado: true, corriendo: false, firma: misma, ultimaFirma: textoFirma(misma),
    });
    expect(d.correr).toBe(false);
    expect(d.motivo).toBe('sin_cambios');
  });

  it('⛔ la huella viaja en el texto de la firma (si no, el campo no sirve de nada)', () => {
    expect(textoFirma(firma30({ cfgHuella: 'HUELLA-X' }))).toContain('HUELLA-X');
    expect(textoFirma(firma30({ cfgHuella: 'a' }))).not.toBe(textoFirma(firma30({ cfgHuella: 'b' })));
  });

  it('la firma vacía trae la huella vacía, y no finge que la configuración no cambió', () => {
    expect(firmaVacia.cfgHuella).toBe('');
  });
});

/**
 * `[CB.62.32]` **Una huella de cero filas es una medición fallida, no un estado.**
 *
 * Medido en prod el 2026-12-04, media hora después de desplegar `[CB.62.30]`: la firma traía
 * `…|d41d8cd98f00b204e9800998ecf8427e`, que es md5 de la cadena vacía. El agregado corría sin tenant y RLS
 * le devolvía CERO filas (como `postgres`, 144; como `app_runtime` sin tenant, 0). La huella era constante,
 * así que el arreglo estaba **inerte y en silencio**. Se vio en el log, no en una prueba: RLS no se simula acá.
 */
describe('[CB.62.32] una huella que no se pudo medir se declara', () => {
  it('md5 de la cadena vacía NO cuenta como huella', () => {
    expect(huellaNoMedida('d41d8cd98f00b204e9800998ecf8427e')).toBe(true);
  });

  it('nula o vacía tampoco', () => {
    expect(huellaNoMedida(null)).toBe(true);
    expect(huellaNoMedida(undefined)).toBe(true);
    expect(huellaNoMedida('   ')).toBe(true);
  });

  it('⛔ PRUEBA NEGATIVA: una huella de verdad SÍ cuenta (si no, avisaría siempre y nadie la leería)', () => {
    expect(huellaNoMedida('9e107d9d372bb6826bd81d3542a419d6')).toBe(false);
    expect(huellaNoMedida('tope20')).toBe(false);
  });
});
