import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { DiferenciaDeProducto, IndicadorICR, InformeDelInventario } from '@megadulces/contracts';
import { ComercialInventoryInformeFinalComponent } from './comercial-inventory-informe-final.component';
import { barrasDelPuente, leerImporte, pesos, pesosConSigno, pintar, porciento, renglonesDeFirma } from './comercial-inventory-informe-final.logic';

/**
 * `[ICR.Z.K]` La pantalla del informe final: el resumen en la primera pantalla, lo no medido dicho (nunca $0),
 * el índice que no navega fuera, el rastro por producto, lo que el impreso dice que no trae, y las firmas.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const ID = '33333333-3333-3333-3333-333333333333';
const nm = (motivo: string): IndicadorICR<never> => ({ medido: false, motivo, universo: 'universo de prueba', parcial: null });
const m = <T>(valor: T): IndicadorICR<T> => ({ medido: true, valor, universo: 'universo de prueba' });

const P1: DiferenciaDeProducto = {
  item_id: 'i1', sku: 'SKUP1', nombre: 'Paleta P1', unidad: 'PZA', causa_code: 'merma', causa: 'Merma desconocida', libro: 20, contado: 12, diferencia: -8,
  costo_unitario_sin_iva: 100, valor_sin_iva: -800, que_se_hace: { codigo: 'salida_e_investigacion', texto: 'Salida N-D-30 por 8 PZA. Investigación abierta.', documento: 'N-D-30', investigar: true },
};

function informe(over: { estado?: string; firmado?: boolean; editable?: boolean; codigos?: InformeDelInventario['merma']['codigos_por_corregir'] } = {}): InformeDelInventario {
  const firmado = over.firmado ?? false;
  return {
    lectura: { ok: true, leido_en: '2026-12-02T21:00:00.000Z' },
    count_id: ID,
    version: m({
      version: 1, estado: firmado ? 'firmado' : 'sin_guardar', cambios: null, huella_actual: 'a'.repeat(64), huella_firmada: firmado ? 'a'.repeat(64) : null,
      difiere_de_lo_firmado: false,
      firmas: firmado ? [{ papel: 'capitan', rotulo: 'Capitán del inventario', persona: 'Rocío', user_id: 'u1', firmado_en: '2026-12-02T20:00:00.000Z', nota: null }] : [],
      faltan: firmado ? ['encargado', 'prevencion', 'contraloria', 'direccion_general'] : ['capitan', 'encargado', 'prevencion', 'contraloria', 'direccion_general'],
      versiones_anteriores: [],
    }),
    portada: {
      titulo: 'Informe de inventario físico total · Yurécuaro · 2026-12-02', sucursal: '04', almacen: 'Yurécuaro', folio: 'INV-2026-00021', corte_en: '2026-12-02T06:00:00.000Z',
      corte_origen: 'corte', metodo: 'Doble conteo ciego.', estado: over.estado ?? 'Cerrado · falta el acuse de Kepler', version: 1, distribucion: [], clasificacion: 'Confidencial',
    },
    resumen: {
      conclusion: ['El inventario cerró con una diferencia neta de −$304.00 a costo sin IVA.', 'La bruta fue $1,748.00.', 'Se cerraron 7 de 7 ubicaciones.'],
      libro_sin_iva: m(2726), contado_sin_iva: m(2742),
      neta: m({ sin_iva: -304, pct_del_inventario: -11.15, base: 'ajuste_del_cierre', aparte_sin_iva: 320 }),
      pct_de_la_venta: nm('Kepler no tiene un inventario total anterior de la sucursal'),
      bruta: m({ sin_iva: 1748, pct_del_inventario: 64.12 }),
      bruta_explicada: m({ pct: 50.3, explicada_sin_iva: 1040, bruta_sin_iva: 2068 }),
      exactitud: m({ pct: 80, dentro: 8, contados: 10, tolerancia_pct: 5, exacta_pct: 10, exactos: 1 }),
      linea_base: nm('sin inventario anterior'),
      semaforo: [{ control: 'Cobertura', estado: 'verde', texto: '7 de 7.' }, { control: 'Muestras', estado: 'no_medido', texto: 'NO MEDIDO: no hay muestras.' }],
      pedidos_a_direccion: ['Aprobar (segunda firma) el ajuste de este inventario.'],
      acciones_principales: nm('no hay hallazgos abiertos registrados'),
    },
    alcance: {
      conclusion: 'Se recorrieron 7 de 7 ubicaciones.', cobertura: m({ pct: 100, cerradas: 7, total: 7, tomadas: 0, libres: 0, nunca_entregadas: 0 }),
      renglones: m({ renglones: 10, con_libro_positivo: 7, con_libro_negativo: 2, fuera_del_libro: 1 }), equipo: m({ personas: 6, horas: 3, capturas: 20 }),
      metodo: ['Conteo ciego.'], exclusiones: nm('nadie declaró'), contado_fuera_del_ajuste: m([]), documentos_en_transito: m(1),
    },
    libro_al_conteo: {
      conclusion: 'Del libro al contado.',
      puente: m({ libro_sin_iva: 2726, contado_sin_iva: 2742, pasos: [
        { tipo: 'faltante', causa_code: 'merma', causa: 'Merma desconocida', renglones: 3, valor_sin_iva: -906 },
        { tipo: 'sobrante', causa_code: 'negativo_kepler', causa: 'Negativo de Kepler', renglones: 2, valor_sin_iva: 600 },
      ] }),
      por_departamento: m([{ grupo: 'DULCES', renglones: 2, libro_sin_iva: 2096, contado_sin_iva: 1200, neta_sin_iva: -896, bruta_sin_iva: 896, bruta_pct_del_libro: 42.7 }]),
      por_area: nm('el libro de Kepler es por producto, no por ubicación'),
    },
    merma: {
      conclusion: 'Merma desconocida −$784.00.', por_clase: m([]), merma_conocida_por_ubicacion: m([]), desconocida_por_categoria: nm('sin categoría'),
      desconocida_por_familia: nm('sin familia'), top_20: m([P1]), riesgo_alto_costo: m([]), riesgo_faltante_repetido: m([]), riesgo_sin_venta: m([]),
      riesgo_tamano_chico: nm('el sistema no tiene el tamaño'), administrativos: m([]), promociones_con_existencia: m([]),
      codigos_por_corregir: over.codigos ?? m({ responsable: 'Compras: corrige el catálogo en Kepler después del conteo.', codigos: [] }),
    },
    hallazgos: { conclusion: 'Todavía no hay hallazgos registrados.', hallazgos: m([]), expedientes: m([]), editable: over.editable ?? !firmado },
    calidad: {
      conclusion: 'Se cerró todo el mapa.', cobertura: m({ pct: 100, cerradas: 7, total: 7, tomadas: 0, libres: 0, nunca_entregadas: 0 }), muestras: nm('no hay muestras'),
      cambio_entre_vueltas: m({ pct: 10, cambiaron: 1, con_dos_vueltas: 10 }), recuentos: m({ enviados: 2, encontrados: 1, no_estaban: 1, pct_confirmado: 50 }),
      pasan_a_cero: m({ renglones: 1, valor_sin_iva: 96, sin_costo: 0 }), pasados_a_cero_tras_recuento: m({ renglones: 1 }), sobrantes: m({ renglones: 1, valor_sin_iva: 120 }),
      negativos_a_lo_contado: m({ renglones: 2 }), con_causa: m({ pct: 100, con_causa: 9, con_diferencia: 9 }), actas_firmadas: m({ firmas: 2, ultima_en: null }),
      segregacion: m({ reconcilio_quien_conto: false }), horas_corte_a_ajuste: nm('falta el acuse'), tipos_cambiados_despues_del_corte: m([]),
    },
    productividad: { conclusion: 'Ritmo.', ritmo: nm('pocas capturas'), tiempo_por_ubicacion: nm('sin ubicaciones'), intervenciones: m({ liberaciones: 1, cantidades_fijadas_a_mano: 0 }), cuadrilla: nm('sin ritmo') },
    registro: {
      conclusion: 'El ajuste a Kepler es de −$304.00.', lotes: m([]), neto_sin_iva: m(-304), bruto: m({ entradas_sin_iva: 722, salidas_sin_iva: 1026 }), se_resuelve_capturando: m(1),
      aprobaciones: nm('nadie ha aprobado'), productos_sin_costo: m(0), terminado: m({ terminado: false, falta: ['acuse'] }), nota_fiscal: 'Validar con el asesor.',
    },
    comparativo: { conclusion: 'No hay contra qué comparar.', anterior: nm('sin inventario anterior'), otras_sucursales: nm('no hay otros'), referencia_externa: { merma_pct_de_venta: 1.6, fuente: 'NRF', advertencia: 'A precio, no a costo.' } },
    anexos: { diferencias: m([{ ...P1, clase: 'desconocida', departamento: 'DULCES', categoria: null, familia: null }]), actas_de_cobertura: m([]), definiciones: [{ termino: 'Neta', significa: 'Sobrantes menos faltantes.' }] },
    no_medido: [{ seccion: '1 · Resumen ejecutivo', cifra: 'Diferencia como % de la venta', motivo: 'Kepler no tiene un inventario total anterior de la sucursal' }],
  };
}

describe('[ICR.Z.K] lógica del informe', () => {
  it('pesos con signo tipográfico y dos decimales; porcentaje con su signo', () => {
    expect(pesos(-304)).toBe('−$304.00');
    expect(pesosConSigno(320)).toBe('+$320.00');
    expect(porciento(-3.04, 2)).toBe('−3.04 %');
  });
  it('⛔ NO MEDIDO nunca es $0: «No medido» con su motivo, y la parte medida rotulada aparte', () => {
    const c = pintar<number>({ medido: false, motivo: 'sin costo', universo: 'u', parcial: 12 }, pesos);
    expect(c).toMatchObject({ medido: false, texto: 'No medido', motivo: 'sin costo', parcial: '$12.00' });
    expect(pintar<number>(null, pesos).texto).toBe('No medido');
  });
  it('barras del puente desde 0, en la misma escala a los dos lados', () => {
    const b = barrasDelPuente({ libro_sin_iva: 0, contado_sin_iva: 0, pasos: [
      { tipo: 'faltante', causa_code: 'm', causa: 'Merma', renglones: 1, valor_sin_iva: -800 },
      { tipo: 'sobrante', causa_code: null, causa: null, renglones: 1, valor_sin_iva: 200 },
    ] });
    expect(b.map((x) => x.largo)).toEqual([100, 25]);
    expect(b[1].causa).toBe('Sin causa asignada');
    expect(barrasDelPuente(null)).toEqual([]);
  });
  it('importe tecleado como sea (Postel); vacío = no medido; basura = no se manda', () => {
    expect(leerImporte('$ -1,250.50')).toBe(-1250.5);
    expect(leerImporte('−300')).toBe(-300);
    expect(leerImporte('  ')).toBeNull();
    expect(leerImporte('doce')).toBeUndefined();
  });
  it('las cinco firmas en orden, con hueco donde falta', () => {
    const r = renglonesDeFirma([{ papel: 'prevencion', rotulo: 'P', persona: 'Ana', user_id: 'u', firmado_en: 'x', nota: null }]);
    expect(r.map((x) => x.papel)).toEqual(['capitan', 'encargado', 'prevencion', 'contraloria', 'direccion_general']);
    expect(r.filter((x) => x.firma).length).toBe(1);
  });
});

describe('[ICR.Z.K] ComercialInventoryInformeFinalComponent', () => {
  let http: HttpTestingController;
  const montar = async (i: InformeDelInventario) => {
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryInformeFinalComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: ID })) } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryInformeFinalComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith(`/counts/${ID}/informe`)).flush(i);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  };
  afterEach(() => http?.verify());

  it('⭐ el resumen ejecutivo abre la pantalla: tres frases y la neta con su base', async () => {
    const f = await montar(informe());
    const el = f.nativeElement as HTMLElement;
    const resumen = el.querySelector('#inf-resumen') as HTMLElement;
    expect(resumen.querySelectorAll('.inf-conclusion li').length).toBe(3);
    expect(resumen.textContent).toContain('−$304.00 a costo sin IVA');
    expect(resumen.textContent).toContain('−11.15 % del inventario');
    expect(el.querySelector('app-metric-strip')).not.toBeNull();
  });

  it('⛔ CONTROL: lo no medido dice «No medido» y su motivo, nunca $0', async () => {
    const f = await montar(informe());
    const resumen = (f.nativeElement as HTMLElement).querySelector('#inf-resumen') as HTMLElement;
    expect(resumen.textContent).toContain('No medido');
    expect(resumen.textContent).toContain('Kepler no tiene un inventario total anterior de la sucursal');
    expect(resumen.textContent).not.toContain('$0.00');
    // El semáforo dice el estado en palabras (el color no es el único portador).
    expect(resumen.querySelector('.inf-sem-no_medido')?.textContent).toContain('No medido');
  });

  it('el índice tiene las 11 secciones y no navega fuera de la página', async () => {
    const f = await montar(informe());
    const links = [...(f.nativeElement as HTMLElement).querySelectorAll('.inf-indice a')] as HTMLAnchorElement[];
    expect(links.length).toBe(11);
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    links[3].dispatchEvent(ev);
    f.detectChanges();
    expect(ev.defaultPrevented).toBe(true);
    expect(links[3].getAttribute('aria-current')).toBe('true');
  });

  it('cada producto abre su rastro; el rastro no se imprime y el impreso dice dónde verlo', async () => {
    const f = await montar(informe());
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.inf-solo-impreso')?.textContent).toContain('se ve en pantalla');
    const boton = el.querySelector('#inf-merma .inf-tg') as HTMLButtonElement;
    expect(boton.getAttribute('aria-expanded')).toBe('false');
    boton.click();
    f.detectChanges();
    expect(boton.getAttribute('aria-expanded')).toBe('true');
    const fila = el.querySelector('#inf-merma .inf-trail-row') as HTMLElement;
    expect(fila.classList).toContain('no-print');
    expect(fila.querySelector('app-inventory-trail')).not.toBeNull();
    http.expectOne((r) => r.url.includes(`/counts/${ID}/items/i1/trail`)).flush({ lectura: { ok: false, error: 'prueba' } });
  });

  it('las barras del puente: una por causa, desde cero, la mayor al 100 %', async () => {
    const f = await montar(informe());
    const fills = [...(f.nativeElement as HTMLElement).querySelectorAll('.inf-barra-fill')] as HTMLElement[];
    expect(fills.map((x) => x.style.width)).toEqual(['100%', '66%']);
    expect(fills[0].classList).toContain('inf-falta');
  });

  it('folio cerrado sin firmas: se puede firmar; folio abierto: no', async () => {
    const f = await montar(informe());
    expect((f.nativeElement as HTMLElement).textContent).toContain('Firmar');
    TestBed.resetTestingModule();
    const g = await montar(informe({ estado: 'Abierto (counting): cifras estimadas' }));
    const acciones = (g.nativeElement as HTMLElement).querySelector('.inf-acciones') as HTMLElement;
    expect(acciones.textContent).not.toContain('Firmar');
  });

  it('[ICR.Z1.17] códigos de barras: un renglón por código con lo que dice el catálogo, lo que era, veces y quién', async () => {
    const f = await montar(informe({ codigos: m({ responsable: 'Compras: corrige el catálogo en Kepler después del conteo.', codigos: [
      { barcode: '7501000111222', tipo: 'cruzado', reconoce_como: [{ sku: '0010', nombre: 'Kinder chico' }], era: { sku: '0020', nombre: 'Kinder grande' }, veces: 3, quienes: [{ nombre: 'Laura', veces: 3 }] },
      { barcode: '7509999', tipo: 'sin_ficha', reconoce_como: [], era: { sku: '0030', nombre: 'Paleta' }, veces: 1, quienes: [{ nombre: 'Ana', veces: 1 }] },
    ] }) }));
    const filas = [...(f.nativeElement as HTMLElement).querySelectorAll('.inf-codigos tbody tr')] as HTMLElement[];
    expect(filas.length).toBe(2);
    expect(filas[0].textContent).toContain('Kepler lo reconoce como Kinder chico (SKU 0010)');
    expect(filas[0].textContent).toContain('Era Kinder grande');
    expect(filas[0].textContent).toContain('3 veces');
    expect(filas[0].textContent).toContain('Laura (3 veces)');
    expect(filas[1].textContent).toContain('No existe en Kepler');
    expect((f.nativeElement as HTMLElement).querySelector('#inf-merma')?.textContent).toContain('Responsable: Compras');
  });

  it('[ICR.Z1.17] ⛔ ninguno: lo DICE; sin códigos escaneados: NO MEDIDO (nunca se omite)', async () => {
    const f = await montar(informe());
    expect((f.nativeElement as HTMLElement).querySelector('.inf-codigos-vacio')?.textContent).toContain('Ningún código de barras marcó otro producto.');
    TestBed.resetTestingModule();
    const g = await montar(informe({ codigos: nm('el folio no guardó ningún código de barras escaneado') }));
    const merma = (g.nativeElement as HTMLElement).querySelector('#inf-merma') as HTMLElement;
    expect(merma.textContent).toContain('Códigos de barras por corregir en Kepler');
    expect(merma.textContent).toContain('No medido: el folio no guardó ningún código de barras escaneado');
    expect(merma.querySelector('.inf-codigos-vacio')).toBeNull();
  });

  it('⛔ versión firmada: no se registran hallazgos, lo dice y ofrece abrir la versión siguiente', async () => {
    const f = await montar(informe({ firmado: true }));
    const el = f.nativeElement as HTMLElement;
    const sec = el.querySelector('#inf-hallazgos') as HTMLElement;
    expect(sec.textContent).not.toContain('Registrar hallazgo');
    expect(sec.textContent).toContain('La versión 1 está firmada');
    expect(el.querySelector('.inf-acciones')?.textContent).toContain('Abrir versión nueva');
    const firmas = el.querySelectorAll('.inf-firma');
    expect(firmas.length).toBe(5);
    expect(firmas[0].textContent).toContain('Rocío');
    expect(firmas[1].textContent).toContain('Sin firma');
  });
});
