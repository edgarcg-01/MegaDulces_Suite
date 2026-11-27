import { describe, it, expect } from 'vitest';
import {
  pestanaDe,
  contarPorPestana,
  ordenarPestana,
  SUCURSALES,
  canalesDe,
  seleccionDe,
  totalCanales,
  faltantesAlta,
  montoDe,
  armarAlta,
  mecanicasDe,
  pasosDelCiclo,
  accionesDe,
  siguientePaso,
  vigenciaCorta,
  fechaLarga,
  motivoDelError,
  SIN_CANALES,
  formaVacia,
  formaDe,
  periodoDe,
  cajasDe,
  sinCajas,
  cargoComun,
  faltantesPorBanda,
  SUCURSALES_FORMATO,
  type FormaAlta,
} from './mkt-acuerdos-ciclo';
import type { AcuerdoResumen, ArchivoExpediente } from './promo-agreements.service';

const fila = (o: Partial<AcuerdoResumen>): AcuerdoResumen => ({
  id: o.folio ?? 'x', folio: null, proveedor: 'P', apoyo: 'sell_out', mecanica: 'm', status: 'autorizado',
  vigencia_desde: '2026-11-01', vigencia_hasta: '2026-11-30', vigencia_hasta_texto: null,
  canales_total: 1, canales_con_evidencia: 0, evidencia_total: 0, ...o,
});

describe('[MKT.40] bandeja — la pestaña sale de la etapa del servidor', () => {
  it('cada etapa cae en su pestaña; por iniciar cuenta como activa', () => {
    expect(pestanaDe({ etapa: 'activa', status: 'autorizado' })).toBe('activas');
    expect(pestanaDe({ etapa: 'por_iniciar', status: 'autorizado' })).toBe('activas');
    expect(pestanaDe({ etapa: 'esperando_proveedor', status: 'vigente' })).toBe('esperando');
    expect(pestanaDe({ etapa: 'borrador', status: 'borrador' })).toBe('borradores');
    for (const e of ['cerrada', 'no_cumplio', 'cancelada'] as const) {
      expect(pestanaDe({ etapa: e, status: 'cerrado' })).toBe('cerradas');
    }
  });

  it('sin etapa (respuesta vieja) cae por estado, nunca se pierde', () => {
    expect(pestanaDe({ status: 'borrador' })).toBe('borradores');
    expect(pestanaDe({ status: 'cancelado' })).toBe('cerradas');
    expect(pestanaDe({ status: 'vigente' })).toBe('activas');
  });

  it('cuenta por pestaña y la suma es el total', () => {
    const l = [fila({ etapa: 'activa' }), fila({ etapa: 'esperando_proveedor' }), fila({ etapa: 'esperando_proveedor' }), fila({ etapa: 'borrador', status: 'borrador' })];
    expect(contarPorPestana(l)).toEqual({ activas: 1, esperando: 2, borradores: 1, cerradas: 0 });
  });

  it('esperando: más días primero · activas: la que termina antes primero', () => {
    const e = ordenarPestana([
      fila({ folio: 'MKT-0001', etapa: 'esperando_proveedor', dias_esperando: 3 }),
      fila({ folio: 'MKT-0002', etapa: 'esperando_proveedor', dias_esperando: 12 }),
    ], 'esperando');
    expect(e.map((a) => a.folio)).toEqual(['MKT-0002', 'MKT-0001']);
    const a = ordenarPestana([
      fila({ folio: 'MKT-0003', etapa: 'activa', vigencia_hasta: null, vigencia_hasta_texto: 'Hasta agotar existencias' }),
      fila({ folio: 'MKT-0004', etapa: 'activa', vigencia_hasta: '2026-11-25' }),
      fila({ folio: 'MKT-0005', etapa: 'activa', vigencia_hasta: '2026-11-22' }),
    ], 'activas');
    expect(a.map((x) => x.folio)).toEqual(['MKT-0005', 'MKT-0004', 'MKT-0003']);
  });
});

describe('[MKT.41] canales de la alta', () => {
  it('las 8 sucursales con su código vivo de dos dígitos, sin CEDIS', () => {
    expect(SUCURSALES).toHaveLength(8);
    expect(SUCURSALES.every((s) => /^0[1-8]$/.test(s.code))).toBe(true);
    expect(SUCURSALES.find((s) => s.name === 'Morelia Madero')?.code).toBe('07');
    expect(SUCURSALES.some((s) => s.code === '00')).toBe(false);
  });

  it('las 11 casillas del formato se vuelven el cuerpo del servidor y regresan igual', () => {
    const s = { sucursales: ['01', '03'], mayoreo: true, ruta: false, preventa: true };
    const cajas = { ...sinCajas(), sucursal: { '01': '10 cajas' }, vecinal: '24 pzas', mayoreo: { lp: '5', can: '', mor: '2.5' } };
    const c = canalesDe(s, cajas);
    expect(c).toEqual([
      { canal: 'mostrador', warehouse_code: '01', cajas_texto: '10 cajas', con_cargo: null },
      { canal: 'mostrador', warehouse_code: '03', cajas_texto: null, con_cargo: null },
      { canal: 'mayoreo', warehouse_code: null, cajas_lp: 5, cajas_can: null, cajas_mor: 2.5, con_cargo: null },
      { canal: 'preventa', warehouse_code: null, cajas_texto: '24 pzas', con_cargo: null },
    ]);
    const vuelta = seleccionDe(c);
    expect(vuelta.canales).toEqual(s);
    expect(vuelta.cajas.sucursal).toEqual({ '01': '10 cajas', '03': '' });
    expect(vuelta.cajas.mayoreo).toEqual({ lp: '5', can: '', mor: '2.5' });
    expect(vuelta.cajas.vecinal).toBe('24 pzas');
    expect(totalCanales(s)).toBe(4);
  });

  it('un borrador viejo con Mayoreo por sucursal se lee como la casilla marcada, sin perderse', () => {
    const v = seleccionDe([
      { canal: 'mayoreo', warehouse_code: '01' },
      { canal: 'mayoreo', warehouse_code: '02' },
      { canal: 'ruta', warehouse_code: '05', cajas_lp: '3' },
    ]);
    expect(v.canales).toEqual({ sucursales: [], mayoreo: true, ruta: true, preventa: false });
    expect(v.cajas.ruta.lp).toBe('3');
    expect(totalCanales(v.canales)).toBe(2);
  });
});

const forma = (o: Partial<FormaAlta> = {}): FormaAlta => ({
  ...formaVacia(),
  proveedor: 'Marca de prueba', fecha_negociacion: '2026-11-12',
  vigencia_desde: '2026-11-13', vigencia_hasta: '2026-11-18',
  mecanicas: ['2x1 en gelatinas', ''], recurso: 'cedis_nota_credito',
  canales: { ...SIN_CANALES, sucursales: ['01'] }, ...o,
});

describe('[MKT.41] armar la alta — lo que manda la pantalla', () => {
  it('forma completa: nada falta y el cuerpo es el contrato del servidor', () => {
    expect(faltantesAlta(forma())).toEqual([]);
    const dto = armarAlta(forma({ mecanicas: ['2x1 en gelatinas', ' 8% en flanes '] }));
    expect(dto).toMatchObject({
      empresa: 'Mega Dulces De Los Altos', proveedor: 'Marca de prueba', mecanica: '1. 2x1 en gelatinas\n2. 8% en flanes',
      vigencia_hasta: '2026-11-18', vigencia_hasta_texto: null, monto: null, recurso_otros: null,
      canales: [{ canal: 'mostrador', warehouse_code: '01', cajas_texto: null, con_cargo: null }],
      periodo: null, presupuesto_detalle: null, presupuesto_fecha: null, conceptos: null,
      distribucion_producto: null, distribucion_codigo: null, distribucion_cargo: null,
    });
  });

  it('[formato MKTN001] periodo, presupuesto, conceptos y distribución de cajas viajan al servidor', () => {
    const dto = armarAlta(forma({
      periodo: '11', presupuesto_detalle: ' Hasta el 18 de noviembre ', presupuesto_fecha: '2026-11-18',
      conceptos: 'Reporte de lo vendido y regalado; lo paga con nota de crédito',
      distribucion_producto: 'Gelatina de prueba', distribucion_codigo: '99001',
      canales: { sucursales: ['01'], mayoreo: false, ruta: true, preventa: false },
      cajas: { ...sinCajas(), sucursal: { '01': '4 cajas' }, ruta: { lp: '2', can: '1', mor: '' }, cargo: { '01': 'con_cargo', ruta: 'con_cargo' } },
    }));
    expect(dto).toMatchObject({
      periodo: 11, presupuesto_detalle: 'Hasta el 18 de noviembre', presupuesto_fecha: '2026-11-18',
      distribucion_producto: 'Gelatina de prueba', distribucion_codigo: '99001', distribucion_cargo: 'con_cargo',
      canales: [
        { canal: 'mostrador', warehouse_code: '01', cajas_texto: '4 cajas', con_cargo: true },
        { canal: 'ruta', warehouse_code: null, cajas_lp: 2, cajas_can: 1, cajas_mor: null, con_cargo: true },
      ],
    });
  });

  it('[formato MKTN001] con cargo / sin cargo va POR CANAL; el general sólo si todos coinciden', () => {
    const s = { sucursales: ['01', '03'], mayoreo: false, ruta: true, preventa: false };
    const c = { ...sinCajas(), cargo: { '01': 'con_cargo' as const, '03': 'con_cargo' as const, ruta: 'sin_cargo' as const } };
    expect(canalesDe(s, c).map((x) => x.con_cargo)).toEqual([true, true, false]);
    expect(cargoComun(s, c)).toBeNull();
    c.cargo.ruta = 'con_cargo';
    expect(cargoComun(s, c)).toBe('con_cargo');
    // Un canal sin anotar rompe el «todos»: no se inventa el cargo del que falta.
    expect(cargoComun({ ...s, preventa: true }, c)).toBeNull();
    // Un canal NO marcado no cuenta, aunque tenga algo anotado.
    expect(cargoComun(s, { ...c, cargo: { ...c.cargo, mayoreo: 'sin_cargo' } })).toBe('con_cargo');
    expect(cargoComun({ sucursales: [], mayoreo: false, ruta: false, preventa: false }, c)).toBeNull();
  });

  it('[P2] las sucursales van en el orden del formato, no en el de la Suite', () => {
    expect(SUCURSALES_FORMATO.map((s) => s.name)).toEqual([
      'Padre Hidalgo', '8 Esquinas', 'La Piedad Abastos', 'Yurécuaro', 'Morelia Abastos', 'Morelia Madero', 'Canindo', 'Zamora Centro',
    ]);
    // Lo guardado en otro orden se lee en el del formato.
    expect(seleccionDe([{ canal: 'mostrador', warehouse_code: '07' }, { canal: 'mostrador', warehouse_code: '01' }]).canales.sucursales).toEqual(['01', '07']);
  });

  it('lo que falta dice en qué banda se arregla', () => {
    const f = faltantesPorBanda(forma({ proveedor: '', recurso: null, mecanicas: [''] }));
    expect(f).toEqual([
      { texto: 'el proveedor', banda: 1 },
      { texto: 'al menos una mecánica', banda: 3 },
      { texto: 'qué prometió el proveedor', banda: 5 },
    ]);
  });

  it('periodo y cajas: vacío vale; texto, decimal en periodo o negativo en cajas se rechazan', () => {
    expect(periodoDe('')).toBeNull();
    expect(periodoDe('11')).toBe(11);
    expect(periodoDe('11.5')).toBe('invalido');
    expect(periodoDe('0')).toBe('invalido');
    expect(cajasDe('0')).toBe(0);
    expect(cajasDe('-1')).toBe('invalido');
    expect(faltantesAlta(forma({ periodo: 'nov' }))).toContain('un periodo en número entero (o vacío)');
    const mal = forma({ canales: { sucursales: [], mayoreo: true, ruta: false, preventa: false }, cajas: { ...sinCajas(), mayoreo: { lp: 'x', can: '', mor: '' } } });
    expect(faltantesAlta(mal)).toContain('las cajas de LP / CAN / MOR en número (o vacías)');
    // Una casilla NO marcada no se valida: lo tecleado ahí no viaja.
    const apagado = forma({ cajas: { ...sinCajas(), mayoreo: { lp: 'x', can: '', mor: '' } } });
    expect(faltantesAlta(apagado)).toEqual([]);
  });

  it('«hasta agotar» manda la condición y no la fecha (nunca las dos)', () => {
    const dto = armarAlta(forma({ hasta_agotar: true, vigencia_hasta: '2026-11-18' }));
    expect(dto.vigencia_hasta).toBeNull();
    expect(dto.vigencia_hasta_texto).toBe('Hasta agotar existencias');
  });

  it('monto: vacío = no se pactó (null); 0, negativo o texto → inválido, nunca $0', () => {
    expect(montoDe('')).toBeNull();
    expect(montoDe('$12,500.50')).toBe(12500.5);
    expect(montoDe('0')).toBe('invalido');
    expect(montoDe('-5')).toBe('invalido');
    expect(montoDe('abc')).toBe('invalido');
    expect(faltantesAlta(forma({ monto: '0' }))).toContain('un monto mayor a 0 (o vacío si no se pactó)');
  });

  it('dice QUÉ falta, en palabras de la pantalla', () => {
    const f = faltantesAlta(forma({ proveedor: ' ', mecanicas: ['', ' '], recurso: null, vigencia_hasta: '' }));
    expect(f).toEqual(['el proveedor', 'el fin de la vigencia (o «hasta agotar»)', 'al menos una mecánica', 'qué prometió el proveedor']);
    expect(faltantesAlta(forma({ vigencia_hasta: '2026-11-01' }))).toContain('que la vigencia termine después de empezar');
    expect(faltantesAlta(forma({ recurso: 'otros' }))).toContain('cuál es el «otro» recurso');
  });

  it('el texto guardado regresa a líneas para continuar el borrador', () => {
    expect(mecanicasDe('1. 2x1 en gelatinas\n2) 8% en flanes')).toEqual(['2x1 en gelatinas', '8% en flanes']);
    expect(mecanicasDe(null)).toEqual(['']);
  });

  it('un borrador guardado vuelve a la forma con todo lo del formato', () => {
    const dto = armarAlta(forma({ periodo: '11', conceptos: 'NC', cajas: { ...sinCajas(), sucursal: { '01': '3' }, cargo: { '01': 'sin_cargo' } } }));
    expect(dto.distribucion_cargo).toBe('sin_cargo');
    const f = formaDe({
      ...dto, id: 'b1', folio: null, supplier_id: null, apoyo: 'sell_out', status: 'borrador', etapa: 'borrador',
      authorized_by_username: null, authorized_at: null, created_by_username: null, created_at: null, closed_at: null,
      closed_by_username: null, cierre_motivo: null, cierre_nota: null, dias_esperando: null, codigos: [], archivos: [],
      canales: (dto.canales ?? []).map((c, i) => ({
        id: String(i), canal: c.canal, warehouse_code: c.warehouse_code ?? null, warehouse_name: null,
        cajas_texto: c.cajas_texto ?? null, cajas_lp: c.cajas_lp ?? null, cajas_can: c.cajas_can ?? null, cajas_mor: c.cajas_mor ?? null,
        con_cargo: c.con_cargo ?? null, evidence_required: 1, evidence_count: 0, evidence_last_at: null, completo: false,
      })),
    } as never);
    expect(f.periodo).toBe('11');
    expect(f.conceptos).toBe('NC');
    expect(f.cajas.cargo['01']).toBe('sin_cargo');
    expect(f.cajas.sucursal['01']).toBe('3');
    expect(f.canales.sucursales).toEqual(['01']);
  });

  it('un borrador con el cargo sólo general (primera versión) lo reparte a sus canales', () => {
    const f = formaDe({
      proveedor: 'P', mecanica: '1. m', recurso: 'otros', distribucion_cargo: 'con_cargo',
      canales: [
        { id: '1', canal: 'mostrador', warehouse_code: '01', con_cargo: null },
        { id: '2', canal: 'mayoreo', warehouse_code: null, con_cargo: false },
      ],
    } as never);
    expect(f.cajas.cargo).toEqual({ '01': 'con_cargo', mayoreo: 'sin_cargo' });
  });
});

describe('[MKT.42] expediente — pasos y acciones según la etapa', () => {
  it('pasos: el actual marcado; «no cumplió» corta el ciclo en vez de pintarlo cerrado', () => {
    expect(pasosDelCiclo('activa').map((p) => p.estado)).toEqual(['hecho', 'hecho', 'actual', 'pendiente', 'pendiente']);
    expect(pasosDelCiclo('cerrada').every((p) => p.estado === 'hecho')).toBe(true);
    const nc = pasosDelCiclo('no_cumplio');
    expect(nc[4]).toEqual({ label: 'No cumplió', estado: 'cortado' });
    expect(nc.slice(0, 4).map((p) => p.estado)).toEqual(['hecho', 'hecho', 'hecho', 'hecho']);
  });

  it('acciones: borrador se autoriza; por iniciar se cancela; activa/esperando se cierran o «no cumplió»', () => {
    expect(accionesDe('borrador', true)).toMatchObject({ autorizar: true, cerrar: false, cancelar: false, noCumplio: false });
    expect(accionesDe('por_iniciar', true)).toMatchObject({ autorizar: false, cancelar: true, noCumplio: false });
    expect(accionesDe('esperando_proveedor', true)).toMatchObject({ cerrar: true, noCumplio: true, cancelar: false, subirCumplimiento: true });
  });

  it('terminadas y quien sólo ve: ninguna acción', () => {
    for (const e of ['cerrada', 'no_cumplio', 'cancelada'] as const) {
      expect(Object.values(accionesDe(e, true)).some(Boolean)).toBe(false);
    }
    expect(Object.values(accionesDe('activa', false)).some(Boolean)).toBe(false);
  });

  it('lo primero que se lee: qué falta para avanzar', () => {
    const arch = (kind: ArchivoExpediente['kind']) => [{ kind } as ArchivoExpediente];
    const base = { vigencia_desde: '2026-11-13', vigencia_hasta: '2026-11-18', dias_esperando: 5 };
    expect(siguientePaso({ ...base, etapa: 'borrador', archivos: [] })).toMatch(/Falta la aprobación/);
    expect(siguientePaso({ ...base, etapa: 'borrador', archivos: arch('negociacion') })).toMatch(/Lista para autorizar/);
    expect(siguientePaso({ ...base, etapa: 'esperando_proveedor', archivos: [] })).toBe('Falta la prueba de que el proveedor cumplió · 5 días esperando.');
    expect(siguientePaso({ ...base, etapa: 'esperando_proveedor', archivos: arch('cumplimiento') })).toMatch(/ciérrala/);
  });
});

describe('formatos', () => {
  it('fechas sin correrse un día y vigencias cortas', () => {
    expect(fechaLarga('2026-11-13')).toBe('13 nov 2026');
    expect(fechaLarga(null)).toBe('—');
    // Un momento se lee en hora local (la del navegador), no en UTC.
    const t = new Date(2026, 10, 13, 19, 30);
    expect(fechaLarga(t.toISOString())).toBe('13 nov 2026');
    expect(vigenciaCorta({ vigencia_desde: '2026-11-13', vigencia_hasta: '2026-11-18', vigencia_hasta_texto: null })).toBe('13 nov → 18 nov');
    expect(vigenciaCorta({ vigencia_desde: '2026-11-13', vigencia_hasta: null, vigencia_hasta_texto: 'Hasta agotar' })).toBe('13 nov → hasta agotar');
  });

  it('el motivo del 409 del servidor llega a la persona', () => {
    expect(motivoDelError({ error: { message: 'Falta la aprobación del proveedor.' } }, 'x')).toBe('Falta la aprobación del proveedor.');
    expect(motivoDelError({ error: { message: ['a', 'b'] } }, 'x')).toBe('a · b');
    expect(motivoDelError(null, 'genérico')).toBe('genérico');
  });
});
