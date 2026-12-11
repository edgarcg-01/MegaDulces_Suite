import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MessageService } from 'primeng/api';
import type { ProductLocationsList } from '@megadulces/contracts';
import { AlmacenUbicacionesComponent, resumenDeContenido } from './almacen-ubicaciones.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { BinLocationService } from '../bin-location.service';
import { ComercialService } from '../../comercial/comercial.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[UB.VN.7]` **Contenido: el número del renglón y la lista hablan del mismo universo.**
 *
 * ⛔ El defecto que esto cierra: el número salía de `GET /warehouse/locations` (correcto) y la lista
 * de una consulta del RACK entero cortada en 50 y filtrada al nivel DESPUÉS. El encabezado decía 28
 * y la lista pintaba 4, sin que nada lo explicara. Medido en prod el 2026-12-07: 22 de 115 racks
 * pasan de 50 productos (el mayor, 97) y 121 niveles cuelgan de ellos.
 */

const PH = { id: 'w-ph', code: '01', name: 'Padre Hidalgo' };

const BIN = (code: string) => ({
  id: 'b-' + code, warehouse_id: PH.id, warehouse_code: '01', code, label: null, tipo: 'surtido',
  estado: 'activa', renglones: 0, unidades: 0, familia: 'ubicacion',
});

const FILA = (id: string, lugar: string) => ({
  product_id: id, sku: id, nombre: 'Prod ' + id, surtido_fijo: [], asignaciones: 1,
  lugares: [{ papel: 'surtido_bodega', code: lugar, presentacion: 1, rotulo: null }],
});

const LISTA = (filas: ReturnType<typeof FILA>[], total: number) =>
  ({ warehouse: PH, ficha_kepler: true, universo: 100, total, sin_ubicacion: 0, con_tienda: 0, con_bodega: 0,
    con_venta: 1, ubicaciones_bodega: 3, orden: 'nombre', limit: 50, offset: 0, filas }) as unknown as ProductLocationsList;

function montar(opts: { lista?: ProductLocationsList; asignados?: number; bins?: ReturnType<typeof BIN>[] } = {}) {
  const catalogo = {
    list: vi.fn(() => of({ warehouse: PH, ubicaciones: [{ code: 'BA051', productos_asignados: opts.asignados ?? 28 }] })),
    products: vi.fn(() => of(opts.lista ?? LISTA([FILA('p1', 'BA051'), FILA('p2', 'BA051')], 2))),
    removeAssignment: vi.fn((id: string) => of({ id, quitada: true })),
  };
  const svc = {
    listBins: vi.fn(() => of(opts.bins ?? [BIN('BA051')])),
    locations: vi.fn(() => of([])),
    unlocated: vi.fn(() => of([])),
    binContents: vi.fn(() => of([])),
  };
  TestBed.configureTestingModule({
    imports: [AlmacenUbicacionesComponent],
    providers: [
      MessageService,
      { provide: AlmacenUbicacionesCatalogoService, useValue: catalogo },
      { provide: BinLocationService, useValue: svc },
      { provide: ComercialService, useValue: { listWarehouses: () => of([PH]) } },
      { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01', permissions: { [Permission.ALMACEN_UBICACIONES_GESTIONAR]: true } }) } },
      { provide: PermissionsService, useValue: { isAdmin: () => false, has: () => false } },
    ],
  });
  const fix = TestBed.createComponent(AlmacenUbicacionesComponent);
  fix.detectChanges();
  const c = fix.componentInstance;
  const el = fix.nativeElement as HTMLElement;
  const pausa = async () => {
    await fix.whenStable();
    for (let i = 0; i < 8; i++) await Promise.resolve();
    fix.detectChanges();
  };
  const texto = () => el.textContent?.replace(/\s+/g, ' ') ?? '';
  const abrirBA051 = async () => {
    await pausa();
    const b = c.filas().find((f) => f.code === 'BA051')!;
    c.abrir(b);
    await pausa();
  };
  return { fix, c, catalogo, svc, texto, pausa, abrirBA051 };
}

describe('[UB.VN.7] el contenido de un nivel se pide por nivel', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
  });

  it('⭐ pide el NIVEL exacto al servidor, nunca el rack entero', async () => {
    const { catalogo, abrirBA051 } = montar();
    await abrirBA051();
    expect(catalogo.products).toHaveBeenCalledWith(PH.id, expect.objectContaining({ bin: 'BA051' }));
    expect(catalogo.products).not.toHaveBeenCalledWith(PH.id, expect.objectContaining({ rack: 'BA05' }));
  });

  it('⭐ NO filtra en el navegador: pinta lo que el servidor devolvió para ese nivel', async () => {
    // Un producto cuyo `lugares` no nombra BA051: con el filtro viejo desaparecía de la lista.
    const { texto, abrirBA051 } = montar({ lista: LISTA([FILA('p9', 'TA011')], 1) });
    await abrirBA051();
    expect(texto()).toContain('Prod p9');
    expect(texto()).not.toContain('no tiene ningún producto con su lugar aquí');
  });

  it('el rótulo nombra el nivel del que habla', async () => {
    const { texto, abrirBA051 } = montar();
    await abrirBA051();
    expect(texto()).toContain('Los 2 de BA051');
  });

  it('si se topa, lo dice con palabras', async () => {
    const { texto, abrirBA051 } = montar({ lista: LISTA([FILA('p1', 'BA051'), FILA('p2', 'BA051')], 97) });
    await abrirBA051();
    expect(texto()).toContain('Se muestran 2 de 97');
  });

  it('NEGATIVA: cuando se muestra todo, no aparece ningún aviso de tope', async () => {
    const { texto, abrirBA051 } = montar();
    await abrirBA051();
    expect(texto()).not.toContain('Se muestran');
  });

  it('un nivel sin productos lo dice, y no inventa un tope', async () => {
    const { texto, abrirBA051 } = montar({ lista: LISTA([], 0), asignados: 0 });
    await abrirBA051();
    expect(texto()).toContain('BA051 no tiene ningún producto con su lugar aquí');
    expect(texto()).not.toContain('Se muestran');
  });
});

/**
 * `[UB.VN.10]` **El buscador del catálogo es el buscador ÚNICO del repo.**
 *
 * ⛔ El defecto que esto cierra: `filasVisibles` concatenaba `code + label + tipoLabel`, bajaba a
 * minúsculas y hacía `.includes(q)` — un solo bloque literal. Quien tecleaba las palabras en otro
 * orden, o con acento, veía la lista vacía y concluía que la ubicación no estaba dada de alta.
 * Ahora usa `coincideBusqueda` (fase BU), que normaliza acentos y exige cada token en cualquier
 * orden. Medido el 2026-12-07: era una de las 3 fallas selladas de esta pantalla (`D.8`).
 */
describe('[UB.VN.10] el buscador de ubicaciones acepta las palabras en cualquier orden', () => {
  const BINS = [
    { ...BIN('BA051'), label: 'Pasillo A' },
    { ...BIN('BA052'), label: 'Pasillo Botánica' },
    { ...BIN('TF011'), label: null },
  ];
  const codigos = async () => {
    const m = montar({ bins: BINS });
    await m.pausa();
    m.c.soloConProducto.set(false); // la pantalla abre filtrada a «Con producto»; acá se mide el buscador, no el filtro.
    return (q: string) => { m.c.busqueda.set(q); return m.c.filasVisibles().map((f) => f.code); };
  };

  it('⭐ encuentra con las palabras al revés: «053 BA» y «BA 053» dan lo mismo', async () => {
    const buscar = await codigos();
    expect(buscar('ba051')).toEqual(['BA051']);
    expect(buscar('051 ba')).toEqual(['BA051']);
  });

  it('⭐ no se traba con el acento: «botanica» encuentra «Botánica»', async () => {
    const buscar = await codigos();
    expect(buscar('botanica')).toEqual(['BA052']);
  });

  it('un token del código y otro del rótulo casan juntos', async () => {
    const buscar = await codigos();
    expect(buscar('pasillo 052')).toEqual(['BA052']);
  });

  it('una ubicación sin rótulo (`label` nulo) no rompe la búsqueda', async () => {
    const buscar = await codigos();
    expect(buscar('tf011')).toEqual(['TF011']);
  });

  it('NEGATIVA: lo que no está no aparece, y el buscador vacío muestra todo', async () => {
    const buscar = await codigos();
    expect(buscar('zzz')).toEqual([]);
    expect(buscar('')).toEqual(['BA051', 'BA052', 'TF011']);
  });
});

/**
 * `[UB.CR.5]` **«Ninguna tiene producto» y «todavía no sé qué tienen» se leen igual.**
 *
 * Medido en prod el 2026-12-10: Padre Hidalgo tiene 471 ubicaciones y 466 sin ningún producto
 * asignado (98.9 %). Esa mitad del almacén no se veía: la lista arranca con `soloConProducto` en
 * `true`. Quien reparte producto nuevo abre esta pantalla justamente para eso, así que la cifra
 * va arriba — pero sólo cuando el conteo llegó, porque un cero inventado sobre un almacén que
 * todavía no cargó dice lo contrario de la verdad (ADR-056).
 */
describe('[UB.CR.5] las dos mitades del universo, antes de la lista', () => {
  it('⛔ NEGATIVA: sin conteo cargado NO publica un cero, declara que no está medido', () => {
    const [ubic, dentro] = resumenDeContenido(471, 0, false);
    expect(ubic.value).toBe(471);
    expect(dentro.value).toBe('sin medir');
    expect(dentro.state).toBe('no_medido');
    expect(dentro.stateNote).toBeTruthy();
    // El cero jamás aparece como cifra cuando no hay medición.
    expect(resumenDeContenido(471, 0, false).some((m) => m.value === 0)).toBe(false);
  });

  it('⭐ con conteo, dice las DOS mitades y suman el universo — Padre Hidalgo el 2026-12-10', () => {
    const [con, sin] = resumenDeContenido(471, 5, true);
    expect(con.value).toBe(5);
    expect(sin.value).toBe(466);
    expect(Number(con.value) + Number(sin.value)).toBe(471);
    expect(con.sub).toBe('de 471 ubicaciones activas');
  });

  it('⛔⛔ NEGATIVA, el caso de prod: las DADAS DE BAJA no engordan «sin nada asignado»', () => {
    // La Piedad Abastos el 2026-12-11: 394 en total, 24 de baja (el pasillo TF), 354 con producto.
    // Con las bajas adentro la pantalla decía 40 lugares libres; vivos hay 16.
    const r = resumenDeContenido(370, 354, true, 24);
    const [con, sin, bajas] = r;
    expect(sin.value).toBe(16);
    expect(sin.value).not.toBe(40);
    expect(con.sub).toBe('de 370 ubicaciones activas');
    expect(bajas.label).toBe('Dadas de baja');
    expect(bajas.value).toBe(24);
    // Las tres cifras son de universos distintos y ninguna se come a otra.
    expect(Number(con.value) + Number(sin.value)).toBe(370);
  });

  it('sin ninguna de baja no agrega la tercera cifra: no se publica un cero que no hace falta', () => {
    expect(resumenDeContenido(370, 354, true, 0).length).toBe(2);
    expect(resumenDeContenido(370, 354, true).length).toBe(2);
  });

  /**
   * ⛔⛔ La función sola no basta: el defecto de prod no estaba en ella sino en QUIÉN la llama.
   * Probar `resumenDeContenido(370, …)` con el número ya correcto absuelve a un componente que le
   * pasa 394. Por eso esta prueba monta la pantalla con una baja real y lee la cifra pintada.
   */
  it('⛔⛔ NEGATIVA en la PANTALLA: con una ubicación de baja, la tira no la cuenta como libre', async () => {
    const { c, pausa } = montar({
      bins: [BIN('BA051'), { ...BIN('TF261'), estado: 'baja' }],
      asignados: 28,
    });
    await pausa();
    expect(c.ubicacionesReales().length).toBe(2);
    expect(c.ubicacionesActivas().length).toBe(1);
    expect(c.ubicacionesDeBaja().length).toBe(1);
    const r = c.resumen();
    const sin = r.find((m) => m.label === 'Sin nada asignado');
    const bajas = r.find((m) => m.label === 'Dadas de baja');
    // BA051 tiene 28 productos: activa y con producto. TF261 está de baja: no es lugar libre.
    expect(sin?.value).toBe(0);
    expect(bajas?.value).toBe(1);
    expect(r.find((m) => m.label === 'Con producto asignado')?.sub).toBe('de 1 ubicaciones activas');
  });

  it('marca la mitad vacía sólo cuando es la mayoría', () => {
    expect(resumenDeContenido(471, 5, true)[1].tone).toBe('warn');
    expect(resumenDeContenido(10, 8, true)[1].tone).toBeUndefined();
  });

  it('⛔ NEGATIVA: ningún rótulo promete lugar — no existe el dato de capacidad', () => {
    const textos = [...resumenDeContenido(471, 5, true), ...resumenDeContenido(471, 0, false)]
      .flatMap((m) => [m.label, m.sub ?? '', m.stateNote ?? '', String(m.value)])
      .join(' ')
      .toLowerCase();
    expect(textos).not.toContain('lugar libre');
    expect(textos).not.toContain('hay lugar');
    expect(textos).not.toContain('cabe');
    expect(textos).not.toContain('capacidad');
    expect(textos).not.toContain('disponible');
  });

  it('⛔ NEGATIVA: nunca cuenta negativo si llegaran más con producto que ubicaciones', () => {
    expect(resumenDeContenido(3, 5, true)[1].value).toBe(0);
  });
});
