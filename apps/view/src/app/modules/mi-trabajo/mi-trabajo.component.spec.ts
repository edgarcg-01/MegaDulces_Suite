import type { Mock, MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import type { AccesoMedido, MeContext, MePendiente, MeWork, MeZona, MisAccesos } from '@megadulces/contracts';
import { UsoService } from '../../core/services/uso.service';
import { MiTrabajoComponent } from './mi-trabajo.component';
import { AuthService, JwtPayload } from '../../core/services/auth.service';
import { PermissionsService } from '../../core/services/permissions.service';
import { MeContextService } from '../../core/services/me-context.service';
import { DataScopeService, MyScope } from '../../core/services/data-scope.service';
import { StoreSocketService } from '../tienda/store-socket.service';
import { Permission } from '../../core/constants/permissions';

/**
 * `[SN.3]` `[SN.8]` `[SN.9]` — Lo que la PANTALLA hace por persona, no lo que el mapa devuelve
 * (eso ya lo prueba `suite-map.spec.ts` en `libs/contracts`). Acá se comprueba lo que se vuelve un
 * rebote, una mentira o un callejón sin salida:
 *
 *  · el almacenista con UNA puerta entra directo (paridad con la landing vieja) — y con `stay`
 *    se queda y ve su tarjeta;
 *  · permisos `sin_cargar` pintan skeleton, no "no tienes nada" (ADR-056: dos `{}` distintos);
 *  · cero puertas con permisos cargados = estado DECLARADO, sin el redirect ciego a captures;
 *  · el error de red del contexto es un error, no "Sin puesto asignado";
 *  · el puesto NULL se declara, no se inventa desde el rol;
 *  · las tarjetas son enlaces reales (`<a href>`): teclado, ctrl+clic, botón medio;
 *  · `[SN.8]` lo que está A TU NOMBRE no se mezcla con una cola compartida, una bandeja en cero
 *    no se pinta, y una bandeja que no se pudo contar se DECLARA en vez de bajar a cero;
 *  · `[SN.9]` el buscador filtra módulos Y pendientes, ignora acentos, acepta tokens en cualquier
 *    orden, encuentra por el nombre de un MÓDULO interior, y Enter abre el primer resultado;
 *  · `[SN.11]` el trabajo tiene columna propia y no desaparece cuando está vacío (su vacío ES el
 *    hecho de que nadie reparte trabajo nominal), la tarjeta dice en qué rama del árbol vive, y la
 *    frescura del conteo sale de `medido_at` del servidor — nunca de restar el reloj del navegador.
 */

const CTX_BASE: MeContext = {
  user_id: 'u1',
  username: 'qa',
  nombre: 'Persona de Prueba',
  role_name: 'almacenista',
  kind: 'interno',
  warehouse_code: '03',
  zona: null,
  department: { code: 'almacen', name: 'Almacén' },
  position: { code: 'almacenista', name: 'Almacenista' },
};

const SCOPE_BASE: MyScope = {
  user_id: 'u1',
  role_name: 'almacenista',
  dimensions: {
    warehouse: { mode: 'own', modeWrite: 'own', source: 'role', options: [{ value: '03', label: '8 ESQUINAS' }] },
    zone: { mode: 'all', modeWrite: 'all', source: 'role', options: [] },
  },
};

const SIN_TRABAJO: MeWork = {
  tareas: [],
  pendientes: [],
  no_medido: [],
  tiene_responsabilidades: false,
  delegacion: { activa: false, claves: [], ocultas: 0 },
  ciclos: [],
  // `[JZ.3]` Sin reparto de venta por zona no hay bloque. `null` es el caso de las 119
  // personas que no son jefe de zona: el default honesto para los fixtures.
  zonas: [],
  consolidado: null,
  medido_at: '2026-09-11T12:00:00.000Z',
};

/**
 * `[SN.29]` Factoría de bandejas para los fixtures.
 *
 * Nace de un dolor concreto: al agregar `umbral_dias`/`flujo`/`veredicto` se rompieron **6 pruebas
 * de golpe**, todas por lo mismo — cada fixture repetía el objeto entero a mano, así que un campo
 * nuevo obliga a tocar cada literal. Con la factoría, el próximo campo se agrega en un lugar.
 *
 * Los valores por omisión describen una cola SANA (`al_dia`, sale tanto como entra): así, una
 * prueba que quiera verificar un veredicto tiene que PEDIRLO explícitamente, y ninguna se pone
 * verde por accidente sobre un default alarmante.
 */
function bandeja(p: Partial<MePendiente> & Pick<MePendiente, 'id' | 'label'>): MePendiente {
  return {
    detalle: '',
    ruta: '/almacen/cuadre',
    sin_acceso: null,
    icono: 'pi pi-flag',
    total: 1,
    mas_viejo_at: '2026-09-11T00:00:00.000Z',
    umbral_dias: 7,
    flujo: { entradas_7d: 1, entradas_30d: 4, cerradas_30d: 4 },
    veredicto: 'al_dia',
    alcance: 'bandeja',
    ambito: 'red',
    ...p,
  };
}

const TRABAJO_MIXTO: MeWork = {
  medido_at: '2026-09-11T12:00:00.000Z',
  no_medido: [],
  tareas: [],
  tiene_responsabilidades: false,
  delegacion: { activa: false, claves: [], ocultas: 0 },
  ciclos: [],
  zonas: [],
  consolidado: null,
  pendientes: [
    bandeja({ id: 'caducidades-mias', label: 'Revisiones de caducidad a tu nombre', detalle: 'sin enviar', ruta: '/tienda/caducidades', icono: 'pi pi-clock', mas_viejo_at: '2026-08-01T00:00:00.000Z', total: 2, alcance: 'mio' }),
    bandeja({ id: 'cuadre', label: 'Descuadres por revisar', detalle: 'caja e inventario', mas_viejo_at: '2026-08-01T00:00:00.000Z', total: 1865 }),
  ],
};

/** `[SN.15]` Una tarea REAL asignada, con su vencimiento, y otra que la persona no puede abrir. */
const TRABAJO_ASIGNADO: MeWork = {
  medido_at: '2026-09-11T12:00:00.000Z',
  no_medido: [],
  pendientes: [],
  tiene_responsabilidades: false,
  delegacion: { activa: false, claves: [], ocultas: 0 },
  ciclos: [],
  zonas: [],
  consolidado: null,
  tareas: [
    {
      fuente: 'finance.recon_tasks', label: 'Conciliaciones a tu nombre', detalle: 'te las repartió Maat',
      ruta: '/finanzas/tareas', sin_acceso: null, icono: 'pi pi-inbox', total: 3,
      mas_viejo_at: '2026-09-01T00:00:00.000Z', vence_at: '2026-09-09T00:00:00.000Z', vencidas: 3,
      no_responde: [],
    },
    {
      fuente: 'commercial.inventory_count_assignments', label: 'Conteos de inventario asignados a ti',
      detalle: 'sesiones en vuelo', ruta: null,
      sin_acceso: 'Te la asignaron, pero tu permiso no abre /almacen/inventory/count. Pídeselo a Sistemas.',
      icono: 'pi pi-list-check', total: 1, mas_viejo_at: '2026-09-05T00:00:00.000Z',
      vence_at: null, vencidas: null, no_responde: ['estado propio: el ciclo de vida esta en commercial.inventory_counts.status'],
    },
  ],
};

interface Montaje {
  perms?: Permission[];
  role?: string;
  cargado?: boolean;
  ctx$?: Observable<MeContext>;
  scope$?: Observable<MyScope | null>;
  work$?: Observable<MeWork>;
  stay?: boolean;
  /**
   * `[SN.40]` Lo que el servidor midió que esta persona abre. Sin esto, el doble no contesta y la
   * fila se queda con el respaldo del navegador — que es el comportamiento real mientras la
   * llamada está en vuelo. `'error'` simula la falla: `UsoService` la traga y devuelve lo vacío.
   */
  accesos?: AccesoMedido[] | 'error';
  /** `[EA.1.5]` Las consultas del inventario se contestan a mano (si no, `montar` las contesta vacías). */
  inventarioAMano?: boolean;
  /** `[ICR.SEG.8]` La lista de seguimiento se contesta a mano (si no, `montar` la contesta vacía). */
  seguimientoAMano?: boolean;
}

const con = (...p: Permission[]): Record<string, boolean> => Object.fromEntries(p.map((k) => [k, true]));

/** `[SN.40]` Un observable que nunca emite: la llamada que todavía está en vuelo. */
const NUNCA = new Observable<never>(() => undefined);

describe('MiTrabajoComponent · lo que ve cada persona', () => {
  let fix: ComponentFixture<MiTrabajoComponent>;
  let navigate: MockInstance;
  const html = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  const q = <T extends Element>(sel: string) => (fix.nativeElement as HTMLElement).querySelectorAll<T>(sel);
  /** `[SN.25]` La tarjeta apaisada pasó a ser la celda de la grilla rígida. */
  const tarjetas = () => q<HTMLAnchorElement>('a.mt-cell');
  /** `[SN.11]` La píldora pasó a fila: dos columnas, el trabajo con su propio espacio. */
  const pendientes = () => q<HTMLAnchorElement>('a.mt-task');

  /**
   * `[SN.26]` La hoja de estilos del componente, leída del ARCHIVO y sin comentarios.
   *
   * ⚠️ No sirve `document.styleSheets`: en jsdom los estilos del componente no llegan al DOM, y la
   * primera versión de estas pruebas encontraba **cero reglas** y se ponía verde sin medir nada
   * (ADR-056: cero coincidencias no es cero infracciones). Los comentarios se quitan porque
   * **citan** las reglas retiradas — sin eso la prueba juzgaría la explicación, no el código.
   */
  function cssDelComponente(): string {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs') as typeof import('fs');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const path = require('path') as typeof import('path');
    return fs
      .readFileSync(path.join(__dirname, 'mi-trabajo.component.css'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
  }

  /** Escribe en el buscador y refresca la vista. */
  function buscar(texto: string) {
    const input = (fix.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input.mt-search-input')!;
    input.value = texto;
    input.dispatchEvent(new Event('input'));
    fix.detectChanges();
  }

  /**
   * `[JZ.4]` Espía de `work()`. Existe para poder afirmar sobre el ARGUMENTO con el que se pidió
   * el dato y no sobre el estado final del componente — la lección de `[JZ.1]`: el estado final
   * sale verde aunque la consulta haya salido con el periodo equivocado.
   */
  let espiaWork: Mock;
  /** `[JZ.5]` El socket de tienda, con un `ticket$` que la prueba puede empujar a mano. */
  let ticket$: Subject<{ warehouse_code: string }>;
  let espiaConnect: Mock;
  let espiaZona: Mock;

  async function montar(m: Montaje = {}) {
    const permisos = con(...(m.perms ?? []));
    const role = m.role ?? 'almacenista';
    const user = signal<JwtPayload | null>({ sub: 'u1', username: 'qa', role_name: role, permissions: permisos, exp: 0, iat: 0 });
    const perms = new PermissionsService();
    if (m.cargado !== false) perms.load(permisos, role, 'jwt');

    if (m.stay) window.history.replaceState({ stay: true }, '', '/projects');
    else window.history.replaceState(null, '', '/projects');

    await TestBed.configureTestingModule({
      imports: [MiTrabajoComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { user, logout: vi.fn() } },
        { provide: PermissionsService, useValue: perms },
        {
          provide: MeContextService,
          useValue: {
            mine: () => m.ctx$ ?? of(CTX_BASE),
            work: (espiaWork = vi.fn((p?: string) => {
              void p;
              return m.work$ ?? of(SIN_TRABAJO);
            })),
            workZona: (espiaZona = vi.fn(() =>
              of({ zonas: [ZONA_PIEDAD], consolidado: null, motivo: null, medido_at: '2026-09-15T18:00:00.000Z' }),
            )),
            reset: vi.fn(),
          },
        },
        { provide: DataScopeService, useValue: { mine: () => m.scope$ ?? of(SCOPE_BASE) } },
        {
          /*
           * `[SN.40]` El doble de la medición de uso.
           *
           * ⚠️ Por defecto **no contesta** (`NUNCA`), que es el estado real mientras la llamada
           * está en vuelo: así las pruebas viejas —las que escriben en `localStorage`— siguen
           * ejerciendo el respaldo del navegador, que es justo lo que afirman.
           */
          provide: UsoService,
          useValue: {
            registrarApertura: vi.fn(),
            medirWebVitals: vi.fn(),
            reset: vi.fn(),
            misAccesos: () =>
              m.accesos === undefined
                ? NUNCA
                : of<MisAccesos>({
                    medido_at: '2026-10-05T18:00:00.000Z',
                    ventana_dias: 90,
                    // `'error'` ⇒ `UsoService` ya tragó la falla: lo que llega es la forma vacía.
                    propias: m.accesos === 'error'
                      ? 0
                      : m.accesos.filter((a) => a.origen === 'mio').length,
                    accesos: m.accesos === 'error' ? [] : m.accesos,
                  }),
          },
        },
        {
          provide: StoreSocketService,
          useValue: {
            ticket$: (ticket$ = new Subject()),
            connected: signal(true),
            connect: (espiaConnect = vi.fn()),
            disconnect: vi.fn(),
          },
        },
      ],
    }).compileComponents();

    const router = TestBed.inject(Router);
    navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fix = TestBed.createComponent(MiTrabajoComponent);
    fix.detectChanges();
    // `[EA.1.5]` La auto-entrada espera a las consultas del inventario: por omisión contestan «sin folios».
    if (!m.inventarioAMano) {
      for (const r of TestBed.inject(HttpTestingController).match((req) => /\/commercial\/inventory\/counts\/(mine|trece\/mios)$/.test(req.url))) r.flush([]);
    }
    // `[ICR.SEG.8]` La auto-entrada también espera la lista de seguimiento: por omisión contesta «sin lista».
    if (!m.seguimientoAMano) {
      for (const r of TestBed.inject(HttpTestingController).match((req) => req.url.endsWith('/commercial/inventory/follow-up-tasks/mine'))) r.flush([]);
    }
    await fix.whenStable();
    fix.detectChanges();
  }

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  // ── Puertas ───────────────────────────────────────────────────────────────

  // ── `[NP.7]` «Levantar productos» desde la pantalla de entrada ─────────────────────────────────
  // En la primera captura en prod nadie lo encontraba: el botón de cámara vive en el header de las áreas,
  // que «Mi trabajo» no monta. Se mide con la pantalla PINTADA (no buscando texto en la plantilla).
  const botonLevantar = () => [...(fix.nativeElement as HTMLElement).querySelectorAll('header button')]
    .find((b) => (b.textContent ?? '').includes('Levantar productos')) as HTMLButtonElement | undefined;

  it('[NP.7] con CATALOGO_LEVANTAR la cabecera trae «Levantar productos» y lleva a /levantamiento', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.CATALOGO_LEVANTAR], stay: true });
    const b = botonLevantar();
    expect(b).toBeTruthy();
    b!.click();
    expect(navigate).toHaveBeenCalledWith(['/levantamiento']);
  });

  it('[NP.7] ⛔ NEGATIVA — sin CATALOGO_LEVANTAR el botón no se pinta', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true });
    expect(botonLevantar()).toBeUndefined();
  });

  it('el almacenista (RECIBIR + SUPERVISAR) tiene UNA puerta → entra directo a /almacen', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR] });
    expect(navigate).toHaveBeenCalledWith(['/almacen']);
  });

  it('…pero si pidió QUEDARSE (state.stay) no navega, y ve su tarjeta con los módulos que sí abre', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR], stay: true });
    expect(navigate).not.toHaveBeenCalled();
    const cards = tarjetas();
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain('Almacén');
    /*
     * `[SN.25]` `[SN.28]` **El recorte por permisos es de ESTA persona, no del módulo.** Almacén
     * tiene 12 submódulos y con RECIBIR + SUPERVISAR se abren 2.
     *
     * ⚠️ `[SN.28]` retiró el recuento de la pantalla (el renglón decía dos cosas opuestas según
     * la fila), así que esta prueba quedó roja pidiendo un texto que ya no existe. El invariante
     * NO cambió —el mapa sigue recortado por persona— sólo dejó de ser visible, así que se mide
     * donde vive: en el dato que alimenta la tarjeta.
     */
    const comp = fix.componentInstance as unknown as {
      espaciosTodos(): Array<{ entradas: Array<{ route: string; nSub: number }> }>;
    };
    const almacen = comp
      .espaciosTodos()
      .flatMap((s) => s.entradas)
      .find((e) => e.route === '/almacen');
    expect(almacen?.nSub).toBe(2);
    // Es un enlace de verdad: href puesto por routerLink.
    expect(cards[0].getAttribute('href')).toBe('/almacen');
    // Y no ofrece lo que no puede abrir.
    expect(html()).not.toContain('Compras');
  });

  it('permisos sin_cargar → skeleton, NO "no tienes nada", y no navega', async () => {
    await montar({ perms: [], cargado: false });
    expect(q('.ls-sk').length).toBeGreaterThan(0);
    expect(html()).not.toContain('Tu cuenta no tiene ningún espacio');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('cero puertas con permisos cargados → estado DECLARADO con salida, sin redirect a captures', async () => {
    await montar({ perms: [], role: 'piso_tienda' });
    expect(navigate).not.toHaveBeenCalled();
    expect(html()).toContain('Tu cuenta no tiene ningún espacio asignado');
    expect(html()).toContain('qa (piso_tienda)');
    expect(html()).toContain('Cerrar sesión');
  });

  it('la cuenta de kiosco (HR_ATTENDANCE_CHECAR, sin pantalla) cae al estado declarado', async () => {
    await montar({ perms: [Permission.HR_ATTENDANCE_CHECAR], role: 'checador_kiosco' });
    expect(navigate).not.toHaveBeenCalled();
    expect(html()).toContain('Tu cuenta no tiene ningún espacio asignado');
    expect(tarjetas().length).toBe(0);
  });

  it('el admin de plataforma ve los 8 espacios (6 activos + 2 propuestos con su P-xx) y el planned sólo declarado', async () => {
    await montar({ perms: [], role: 'superadmin' });
    expect(navigate).not.toHaveBeenCalled();
    // 7 desde Fase DEV («Sistemas, Servicios y Mantenimiento» se activó con Desarrolladores);
    // 8 desde [RH.1.7] («Recursos Humanos» se activó con Personal).
    expect(q('section.mt-space').length).toBe(8);
    expect(html()).toContain('P-03');
    expect(html()).toContain('P-06');
    expect(html()).toContain('Configuración de la suite');
    expect(q('#espacio-recursos-humanos').length).toBe(1);
    // El planned no es sección: es una línea al pie.
    expect(q('#espacio-operacion-por-zonas').length).toBe(0);
    expect(html()).toContain('Espacios sin funciones todavía');
    expect(html()).toContain('Operación por zonas');
  });

  it('quien sólo captura incidencias ve «Recursos Humanos › Personal» y entra a /rh', async () => {
    await montar({ perms: [Permission.HR_INCIDENTS_CAPTURAR], role: 'rh_captura', stay: true });
    const hrefs = Array.from(tarjetas()).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/rh']);
    expect(html()).toContain('Recursos Humanos');
    expect(html()).toContain('Personal');
  });

  it('el vendedor no ve el back-office de Ventas aunque tenga la clave', async () => {
    await montar({ perms: [Permission.COMMERCIAL_ORDERS_VER, Permission.COMMERCIAL_EXPIRY_VER], role: 'vendedor', stay: true });
    const hrefs = Array.from(tarjetas()).map((a) => a.getAttribute('href'));
    expect(hrefs).not.toContain('/comercial');
    // …pero sí lo que sí es suyo (caducidades abre Punto de Venta y Almacén).
    expect(hrefs).toEqual(expect.arrayContaining(['/tienda', '/almacen']));
    expect(html()).toContain('Punto de Venta');
  });

  /*
   * `[SN.25]` `[SN.28]` **La segunda línea de un módulo propio: ninguna.**
   *
   * Tres contratos en tres rondas. `[SN.25]` retiró el «tres módulos y un +N» —el corte era POR
   * POSICIÓN y escondía 71 de 101 submódulos sin poder tocarse— y lo cambió por el recuento
   * («21 submódulos»). `[SN.28]` retiró también el recuento, por una razón distinta: **el mismo
   * renglón decía dos cosas opuestas**, «de Finanzas» en un atajo y «21 submódulos» en un módulo,
   * con el mismo gris y la misma posición. Y el número no ayudaba a decidir: entre «22
   * submódulos» y «1 submódulo» no cambia a dónde hacés clic.
   *
   * ⚠️ Esta prueba se quedó pidiendo el contrato de `[SN.25]` y por eso estaba roja. Ahora fija el
   * de `[SN.28]`, con las dos formas viejas prohibidas para que ninguna vuelva por la puerta de
   * atrás.
   */
  it('un módulo propio no lleva segunda línea: ni «+N», ni el recuento de submódulos', async () => {
    await montar({ perms: [], role: 'superadmin' });
    const finanzas = Array.from(tarjetas()).find((a) => a.getAttribute('href') === '/finanzas');
    expect(finanzas).toBeTruthy();
    expect(finanzas!.classList.contains('is-alias')).toBe(false);
    expect(finanzas!.querySelector('.mt-cell-sb')).toBeNull();
    expect(finanzas!.textContent).not.toMatch(/\d+ submódulos/);
    expect(finanzas!.textContent).not.toMatch(/· \+\d+/);
  });

  // ── Mi contexto ───────────────────────────────────────────────────────────

  it('Mi contexto: nombre en la cabecera, puesto, área, alcance (de me/scope) y periodo', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true });
    expect(html()).toContain('Persona de Prueba');
    expect(html()).toContain('Almacenista');
    expect(html()).toContain('8 ESQUINAS');
    expect(html()).toContain('todas las zonas');
    expect(html()).toMatch(/Periodo/);
  });

  it('puesto NULL → "Sin puesto asignado" (declarado, nunca derivado del rol)', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, ctx$: of({ ...CTX_BASE, position: null, department: null }) });
    expect(html()).toContain('Sin puesto asignado');
    expect(html()).not.toContain('Almacenista');
  });

  it('alcance no resoluble se declara como "sin determinar", no como "sin alcance"', async () => {
    await montar({
      perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true,
      scope$: of({ ...SCOPE_BASE, dimensions: { warehouse: { mode: 'own', modeWrite: 'own', source: 'role', options: [], resolvable: false } } }),
    });
    expect(html()).toContain('sin determinar (ficha incompleta)');
    expect(html()).not.toContain('sin alcance');
  });

  it('error de red en el contexto → se dice el error, NUNCA "Sin puesto asignado"', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, ctx$: throwError(() => ({ status: 0 })) });
    expect(html()).toContain('Sin conexión con el servidor');
    expect(html()).toContain('Reintentar');
    expect(html()).not.toContain('Sin puesto asignado');
    // Y la operación sigue disponible: el contexto caído no esconde las puertas.
    expect(tarjetas().length).toBe(1);
  });

  it('la cabecera de Dirección NO se estrena: lo pendiente se declara con sus P-xx', async () => {
    await montar({ perms: [], role: 'superadmin' });
    expect(html()).not.toContain('Esto ve Dirección General');
    expect(html()).toContain('pendientes de definición');
    expect(html()).toContain('P-01');
    expect(html()).toContain('P-11');
    /*
     * `[SN.15]` P-06 ya NO es incondicional. Era «reparto nominal: pendiente de definición», y el
     * reparto EXISTE (151 tareas vivas en prod). Lo que sigue pendiente es de qué responde cada
     * puesto — `identity.position_responsibilities` vacía— y es lo único que P-06 puede reclamar.
     */
    expect(html()).toContain('P-06');
    expect(html()).toContain('De qué responde cada puesto');
  });

  it('si el puesto YA tiene responsabilidades, la pantalla deja de reclamar P-06', async () => {
    await montar({
      perms: [], role: 'superadmin',
      work$: of({ ...SIN_TRABAJO, tiene_responsabilidades: true }),
    });
    // Ojo: `P-06` a secas sigue apareciendo como insignia del espacio "Dirección General", que es
    // otra cosa. Lo que tiene que desaparecer es el reclamo del PIE del trabajo.
    expect(html()).not.toContain('De qué responde cada puesto');
    expect(html()).toContain('A tu nombre es lo que alguien te asignó');
  });

  // ── [SN.8] Mi trabajo: pendientes ─────────────────────────────────────────

  it('lo que está A TU NOMBRE no se mezcla con la cola compartida', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_MIXTO) });
    expect(html()).toContain('A tu nombre');
    // `[SN.30]` Ya no son "colas compartidas": aca solo llega lo que esta persona responde.
    expect(html()).toContain('De las que respondes');
    const ps = pendientes();
    expect(ps.length).toBe(2);
    // El "a tu nombre" va primero y se marca distinto.
    expect(ps[0].classList).toContain('is-mine');
    expect(ps[0].getAttribute('href')).toBe('/tienda/caducidades');
    expect(ps[1].classList).not.toContain('is-mine');
    expect(ps[1].textContent).toContain('1,865');
    /*
     * `[SN.30]` El rotulo dice que la actividad es TUYA, no que sea de todos. Antes decia
     * "Colas compartidas: las abre tu permiso, nadie las tiene asignadas" y con la regla nueva
     * eso es falso: si esta en la lista es porque respondes de ella.
     */
    const tag = Array.from(q<HTMLElement>('.mt-grupo-tag')).find((t) => t.textContent?.includes('respondes'));
    expect(tag?.getAttribute('title')).toContain('Actividades de las que respondes');
    expect(tag?.getAttribute('title')).not.toContain('Colas compartidas');
  });

  it('sin pendientes → se dice, no se pintan cajas en cero', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true });
    expect(pendientes().length).toBe(0);
    expect(html()).toContain('Sin pendientes en tus bandejas');
    /*
     * `[SN.30]` El bloque no desaparece y ahora dice POR QUE. `SIN_TRABAJO` trae
     * `tiene_responsabilidades: false`, que es el caso de 94 de 122 personas en prod: la columna
     * esta vacia porque nadie definio de que responden, no porque el sistema haya fallado.
     */
    expect(html()).toContain('Nadie definió de qué respondes');
    // Y se aclara que el acceso NO cambia: son dos ejes distintos ([OR.1b]).
    expect(html()).toContain('tener acceso y tener la responsabilidad son dos');
  });

  // ── [SN.15] Tareas asignadas: la tercera pregunta ─────────────────────────

  /*
   * Hasta SN.14 la pantalla afirmaba «Nadie te asignó trabajo hoy» SIEMPRE, apoyada en una
   * medición del 10-sep que decía que las tablas de asignación estaban en cero. Medido de nuevo
   * el 11-sep contra prod: 151 tareas vivas sobre 38 de 118 personas. Estos casos son el candado
   * de que la frase no vuelva a ser un literal.
   */
  it('una tarea ASIGNADA se muestra a tu nombre, y ya no se dice que nadie te asignó nada', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_ASIGNADO) });
    expect(html()).toContain('Conciliaciones a tu nombre');
    expect(html()).not.toContain('No tienes trabajo a tu nombre');
    // El vencimiento vencido se dice y se marca; no se disfraza de antigüedad.
    expect(html()).toContain('venció hace');
    expect(q<HTMLElement>('.mt-task-vence.is-vencido').length).toBe(1);
  });

  it('tarea asignada SIN el permiso de su ruta: se muestra, pero NO como enlace', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_ASIGNADO) });
    const bloqueada = q<HTMLElement>('.mt-task.is-bloqueada');
    expect(bloqueada.length).toBe(1);
    // Es la clave del caso: aparece (no se esconde) y no invita a un 403 (no es <a href>).
    expect(bloqueada[0].tagName).toBe('P');
    expect(bloqueada[0].textContent).toContain('tu permiso no abre');
  });

  // ── [SN.16] Trabajo cíclico: la tira de meses ─────────────────────────────

  /** Los tres estados que importan + el mes sin datos, con las cifras reales de prod. */
  const CON_CICLO: MeWork = {
    ...SIN_TRABAJO,
    ciclos: [
      {
        id: 'conciliacion-egresos',
        label: 'Conciliación de egresos',
        detalle: 'los retiros del mes, contra las pólizas del 102 de Kepler',
        icono: 'pi pi-arrow-up-right',
        pendientes: 3,
        /*
         * `[SN.30]` Era `false` (un ciclo "compartido" que la pantalla rotulaba como ajeno). Ese
         * caso ya no existe: el backend solo manda lo que esta persona responde. Las pruebas de
         * la TIRA (enlace con el mes, `sin_datos` sin enlace, punto por estado) son sobre el
         * organismo, no sobre la propiedad, asi que van con el caso normal: es tuyo.
         */
        es_mio: true,
        periodos: [
          { periodo: '2026-01', estado: 'en_proceso', faltan: 2386, motivo: '1111 casados, 2386 sin casar contra Kepler.', ruta: '/finanzas/bancos', queryParams: { view: 'cuadre', period: '2026-01' } },
          { periodo: '2026-02', estado: 'sin_empezar', faltan: 2864, motivo: '2864 egresos y la conciliación no se ha corrido.', ruta: '/finanzas/bancos', queryParams: { view: 'cuadre', period: '2026-02' } },
          { periodo: '2026-06', estado: 'sin_datos', faltan: null, motivo: 'No hay estado de cuenta cargado de este mes.', ruta: null, queryParams: null },
          { periodo: '2026-07', estado: 'al_dia', faltan: 0, motivo: 'Los 800 egresos casaron contra Kepler.', ruta: '/finanzas/bancos', queryParams: { view: 'cuadre', period: '2026-07' } },
        ],
      },
    ],
  };

  it('la tira lleva a la pantalla CON el mes ya puesto', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(CON_CICLO) });
    expect(html()).toContain('Conciliación de egresos');
    const celdas = q<HTMLAnchorElement>('a.ps-mes');
    // 3 de los 4 periodos navegan; el de `sin_datos` no es enlace (ver caso siguiente).
    expect(celdas.length).toBe(3);
    expect(celdas[0].getAttribute('href')).toBe('/finanzas/bancos?view=cuadre&period=2026-01');
  });

  /*
   * La prueba negativa que da sentido a toda la fase: medido en prod, junio y julio NO tienen
   * estado de cuenta cargado. Si se pintaran como "sin conciliar" le estaríamos inventando
   * trabajo a alguien que no tiene con qué hacerlo, y el enlace lo mandaría a una pantalla que no
   * le puede contestar nada.
   */
  it('un mes SIN DATOS no es enlace, no cuenta como pendiente, y dice por qué', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(CON_CICLO) });
    const vacio = q<HTMLElement>('.ps-mes.is-vacio');
    expect(vacio.length).toBe(1);
    expect(vacio[0].tagName).toBe('SPAN');
    expect(vacio[0].getAttribute('title')).toContain('No hay estado de cuenta');
    // Y el resumen lo nombra aparte: 1 sin empezar · 1 a medias · 1 al día · 1 sin datos.
    expect(html()).toContain('sin datos');
    expect(html()).not.toContain('4 sin empezar');
  });

  it('los tres estados con trabajo se distinguen por su punto, no por el fondo', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(CON_CICLO) });
    expect(q<HTMLElement>('.ps-mes.e-en_proceso').length).toBe(1);
    expect(q<HTMLElement>('.ps-mes.e-sin_empezar').length).toBe(1);
    expect(q<HTMLElement>('.ps-mes.e-al_dia').length).toBe(1);
  });

  it('⛔ [SN.30] el ciclo que NO es tuyo ya no se rotula como compartido: NO SE MUESTRA', async () => {
    /*
     * Antes esta prueba exigia que el ciclo ajeno apareciera bajo "Por periodo" con el titulo
     * "no respondes tu de el". Edgar (2026-09-14): *"si no tiene responsabilidades no se le
     * muestra nada"*. El concepto de "cola compartida" se cayo entero, asi que el backend ya no
     * lo manda y el grupo "Por periodo" no tiene que existir en pantalla.
     */
    const ajeno: MeWork = {
      ...SIN_TRABAJO,
      ciclos: [{ ...CON_CICLO.ciclos[0], es_mio: false }],
      // `delegacion` NO es null: las responsabilidades SI se pudieron leer, asi que no aplica la
      // valvula de falla abierta y el ciclo ajeno no tiene donde caer.
      delegacion: { activa: true, claves: ['finanzas.conciliacion_ingresos'], ocultas: 1, retiradas: [] },
    };
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(ajeno) });
    expect(Array.from(q<HTMLElement>('.mt-grupo-tag')).some((t) => t.textContent?.includes('Por periodo'))).toBe(false);
    expect(q<HTMLElement>('app-periodo-strip').length).toBe(0);
  });

  it('⛔ [SN.30] pero si NO se pudo leer el reparto, se falla ABIERTO y se dice', async () => {
    /*
     * La valvula de `[SN.22]`: vaciar la pantalla por una falla transitoria seria peor que mostrar
     * de mas. Cuando `delegacion` llega `null` el backend manda todo y la pantalla lo rotula como
     * lo que es -- no pudo confirmar que sea tuyo -- en vez de afirmar que lo es.
     */
    const sinPoderLeer: MeWork = {
      ...SIN_TRABAJO,
      ciclos: [{ ...CON_CICLO.ciclos[0], es_mio: false }],
      tiene_responsabilidades: null,
      delegacion: null,
    };
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(sinPoderLeer) });
    expect(q<HTMLElement>('app-periodo-strip').length).toBe(1);
    expect(html()).toContain('sin poder confirmar que es tuyo');
    expect(html()).toContain('No se pudo leer tu reparto');
  });

  /*
   * `[SN.20]` A quien se le delegó el trabajo ve el SUYO y nada más. Ivonne es sólo ingresos y
   * Mayra sólo egresos, las dos con el mismo puesto. «Mi trabajo» no es un menú de permisos: es la
   * lista de lo que te delegaron, y el módulo sigue abierto para las dos.
   */
  it('a quien se le delegó, la pantalla muestra sólo lo suyo', async () => {
    const soloIngresos: MeWork = {
      ...SIN_TRABAJO,
      ciclos: [
        { ...CON_CICLO.ciclos[0], id: 'conciliacion-bancos-ingresos', label: 'Conciliación de bancos · ingresos', es_mio: true },
        { ...CON_CICLO.ciclos[0], id: 'conciliacion-caja-ingresos', label: 'Conciliación de caja · ingresos', es_mio: true },
      ],
    };
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(soloIngresos) });
    // Sus dos tiras, las dos marcadas, arriba en «A tu nombre».
    expect(q<HTMLElement>('.ps.is-mine').length).toBe(2);
    expect(html()).not.toContain('No tienes trabajo a tu nombre');
    /*
     * Y NADA del otro lado. ⚠️ Se asierta sobre el TÍTULO del ciclo, no sobre la palabra suelta:
     * "egresos" también aparece dentro de los motivos de cada mes ("2,864 egresos y la conciliación
     * no se ha corrido"), así que un `not.toContain('egresos')` fallaba sin que hubiera ningún
     * ciclo ajeno en pantalla.
     */
    const titulos = Array.from(q<HTMLElement>('.ps-l')).map((e) => e.textContent ?? '');
    expect(titulos.every((t) => t.includes('ingresos'))).toBe(true);
    expect(titulos.some((t) => t.includes('egresos'))).toBe(false);
    expect(Array.from(q<HTMLElement>('.mt-grupo-tag')).some((t) => t.textContent?.includes('Por periodo'))).toBe(false);
  });

  it('⛔ [SN.30] a quien NO se le delegó nada NO se le muestra nada (se invierte la salvaguarda de [SN.21])', async () => {
    /*
     * ⭐ Esta prueba exigia LO CONTRARIO y por eso vale la pena dejar el rastro: `[SN.21]` puso una
     * salvaguarda —«si nada de lo que ves es tuyo, no se filtra nada»— para no dejar pantallas
     * vacias. Medido despues: como el 77% del padron no tiene reparto, esa excepcion **era el caso
     * normal**, y era justo la que producia el titular de 2,082 de un superadmin que no responde de
     * ninguna de esas colas.
     *
     * Edgar (2026-09-14): *"si no tiene responsabilidades no se le muestra nada"*. El backend ya no
     * manda lo ajeno; si igual llegara, la pantalla no debe inventarle un grupo donde ponerlo.
     */
    const sinReparto: MeWork = { ...SIN_TRABAJO, ciclos: [] };
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(sinReparto) });
    expect(q<HTMLElement>('app-periodo-strip').length).toBe(0);
    expect(Array.from(q<HTMLElement>('.mt-grupo-tag')).some((t) => t.textContent?.includes('Por periodo'))).toBe(false);
    // Y la columna vacia DICE por que, en vez de parecer un error del sistema.
    expect(html()).toContain('Nadie definió de qué respondes');
  });

  /*
   * `[SN.21]` — Lo que el reparto le hizo a la lista se DICE. Una lista recortada en silencio se
   * lee igual que una completa, y entonces «ya no hay nada» y «lo demás no es tuyo» se confunden.
   */
  it('una lista acotada por el reparto lo declara, y dice cuánto quedó fuera', async () => {
    await montar({
      perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true,
      work$: of({
        ...SIN_TRABAJO,
        ciclos: [{ ...CON_CICLO.ciclos[0], id: 'conciliacion-caja-ingresos', es_mio: true }],
        delegacion: { activa: true, claves: ['finanzas.conciliacion_ingresos'], ocultas: 3 },
      } as MeWork),
    });
    expect(html()).toContain('acotada a lo que responde tu reparto');
    expect(html()).toContain('3 colas más');
    // Y se aclara que nadie perdió acceso: la responsabilidad ordena, no cierra puertas.
    expect(html()).toContain('las sigues abriendo desde su pantalla');
  });

  it('sin recorte no se dice nada: no se habla de un filtro que no se aplicó', async () => {
    await montar({
      perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true,
      work$: of({ ...SIN_TRABAJO, delegacion: { activa: true, claves: ['almacen.cuadre'], ocultas: 0 } } as MeWork),
    });
    expect(html()).not.toContain('acotada a lo que responde tu reparto');
  });

  /*
   * `[SN.21]` — La auto-entrada deja de pasar por encima del trabajo propio.
   *
   * Con UN solo destino la landing navegaba sola, así que Ivonne y Mayra nunca veían la pantalla
   * que se hizo para ellas. Medido: 18 personas tienen exactamente 1 destino y sólo 3 tienen algo
   * propio, así que el atajo se conserva para las otras 15 — eso es lo que prueba el primer caso
   * de este archivo, que sigue verde.
   */
  it('con UNA puerta pero trabajo a tu nombre, la app NO te saca de la pantalla', async () => {
    await montar({
      perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR],
      work$: of({ ...SIN_TRABAJO, ciclos: [{ ...CON_CICLO.ciclos[0], es_mio: true }] } as MeWork),
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(q<HTMLElement>('.ps.is-mine').length).toBe(1);
  });

  it('con UNA puerta y el trabajo SIN MEDIR, tampoco se auto-entra: no se sabe si hay algo tuyo', async () => {
    await montar({
      perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR],
      work$: throwError(() => ({ status: 500 })),
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(html()).toContain('No se pudo consultar tu trabajo pendiente');
  });

  it('un conteo acotado dice a qué universo pertenece; uno sin ficha lo DECLARA', async () => {
    const conAmbito: MeWork = {
      ...SIN_TRABAJO,
      pendientes: [
        bandeja({ id: 'compras-hallazgos', label: 'Hallazgos de reabastecimiento', detalle: 'del barrido nocturno', ruta: '/compras/hallazgos', mas_viejo_at: '2026-08-01T00:00:00.000Z', total: 21940, ambito: 'red_sin_ficha' }),
      ],
    };
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(conAmbito) });
    // Se cuenta toda la red porque la ficha no tiene sucursal, y se dice. Acotar a [] daría 0.
    expect(html()).toContain('toda la red');
    expect(html()).not.toContain('tu sucursal');
  });

  it('una bandeja que no se pudo contar se DECLARA, no baja a cero', async () => {
    await montar({
      perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true,
      work$: of({
        medido_at: '2026-09-11T12:00:00.000Z',
        pendientes: [],
        no_medido: [{ id: 'cuadre', label: 'Descuadres por revisar', motivo: 'relation does not exist' }],
      } satisfies MeWork),
    });
    expect(html()).toContain('Sin medir');
    expect(html()).toContain('Descuadres por revisar');
    expect(html()).toContain('no se muestra en cero');
  });

  it('error al consultar el trabajo → error, no "sin pendientes"', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: throwError(() => ({ status: 500 })) });
    expect(html()).toContain('No se pudo consultar tu trabajo pendiente');
    expect(html()).not.toContain('Sin pendientes');
  });

  // ── [SN.9] Buscador ───────────────────────────────────────────────────────

  it('filtra los módulos y esconde los espacios que se quedan sin nada', async () => {
    await montar({ perms: [], role: 'superadmin' });
    const total = tarjetas().length;
    expect(total).toBeGreaterThan(10);
    buscar('compras');
    // ⚠️ Acá decía `tarjetas().length < total`, y **comparaba dos poblaciones distintas**: sin
    // texto `a.mt-cell` son las entradas de los espacios; con texto son ésas MÁS los submódulos
    // que casan (`.is-sub`), que sólo se pintan al buscar. Con suficientes submódulos de Compras
    // el filtrado empata al total y la prueba se pone roja sin que nada esté mal — pasó al
    // agregar `/compras/costo-estandar`.
    //
    // ⚠️ Tampoco sirve exigir que el TEXTO de cada celda diga «compras»: el haystack de una
    // entrada incluye sus módulos y su origen (a propósito — «bancos» tiene que encontrar
    // Finanzas), así que hay entradas que casan legítimamente sin mostrar la palabra.
    //
    // La comparación que sí es como con como: las entradas de espacio (`a.mt-cell` que NO son
    // `.is-sub`) antes y después de buscar. Ésas son la misma población en los dos momentos.
    const entradas = () => Array.from(q<HTMLAnchorElement>('a.mt-cell:not(.is-sub)'));
    expect(entradas().length).toBeLessThan(total);
    expect(entradas().length).toBeGreaterThan(0);
    expect(Array.from(tarjetas()).every((a) => (a.textContent ?? '').length > 0)).toBe(true);
    // Espacios sin coincidencias no se pintan.
    expect(q('section.mt-space').length).toBeLessThan(6);
  });

  it('ignora acentos y acepta los tokens en cualquier orden', async () => {
    await montar({ perms: [], role: 'superadmin' });
    buscar('analisis');
    const conAcento = tarjetas().length;
    expect(conAcento).toBeGreaterThan(0);
    buscar('rutas analisis');
    expect(tarjetas().length).toBeGreaterThan(0);
    // El módulo se llama «Análisis de rutas»; la tarjeta que lo contiene, «Venta al detalle».
    expect(html()).toContain('Venta al detalle');
  });

  it('encuentra un proyecto por el nombre de un MÓDULO de adentro', async () => {
    await montar({ perms: [], role: 'superadmin' });
    buscar('bancos');
    const hrefs = Array.from(tarjetas()).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/finanzas');
  });

  it('Enter abre el primer resultado', async () => {
    await montar({ perms: [], role: 'superadmin' });
    buscar('contabilidad');
    const primera = tarjetas()[0].getAttribute('href');
    const input = (fix.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input.mt-search-input')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fix.detectChanges();
    expect(navigate).toHaveBeenCalledWith([primera]);
  });

  it('el buscador también filtra los pendientes', async () => {
    await montar({ perms: [], role: 'superadmin', work$: of(TRABAJO_MIXTO) });
    expect(pendientes().length).toBe(2);
    buscar('descuadres');
    expect(pendientes().length).toBe(1);
    expect(pendientes()[0].textContent).toContain('1,865');
  });

  it('una búsqueda sin coincidencias se dice, no deja la pantalla en blanco', async () => {
    await montar({ perms: [], role: 'superadmin' });
    buscar('zzzz');
    expect(tarjetas().length).toBe(0);
    expect(html()).toContain('Nada coincide con');
    expect(html()).toContain('Limpiar búsqueda');
  });

  // ── [SN.10] Lo que la captura del 2026-09-11 destapó ──────────────────────

  it('ninguna tarjeta usa la jerga de relleno «Atajo · vive en su espacio»', async () => {
    await montar({ perms: [], role: 'superadmin' });
    // Salía 12 veces, truncada, con el mismo peso visual que la información real.
    expect(html()).not.toContain('vive en su espacio');
    expect(html()).not.toContain('Atajo');
  });

  /*
   * ⚠️ `[SN.28]` cambió el texto de «de Finanzas» a «Finanzas» (el renglón pasó a tener UN
   * significado: de dónde sale), y esta prueba quedó pidiendo el prefijo viejo. Lo que importa y
   * se conserva es el invariante: los dos «Hallazgos» del mismo espacio **tienen que poder
   * distinguirse**, y este renglón es lo único que los distingue.
   */
  it('dos módulos homónimos en el mismo espacio se distinguen por su proyecto de origen', async () => {
    await montar({ perms: [], role: 'superadmin' });
    const hallazgos = Array.from(tarjetas()).filter((a) => (a.textContent ?? '').includes('Hallazgos'));
    expect(hallazgos.length).toBeGreaterThanOrEqual(2);
    const textos = hallazgos.map((a) => a.textContent ?? '');
    expect(textos.some((t) => t.includes('Finanzas'))).toBe(true);
    expect(textos.some((t) => t.includes('Compras'))).toBe(true);
    // ⛔ El invariante de verdad: ninguno queda indistinguible de otro.
    expect(new Set(textos).size).toBe(textos.length);
  });

  it('la segunda línea no repite el título', async () => {
    await montar({ perms: [], role: 'superadmin' });
    for (const a of Array.from(tarjetas())) {
      const titulo = a.querySelector('.mt-cell-nm')?.textContent?.trim() ?? '';
      const cuerpo = a.querySelector('.mt-cell-sb')?.textContent?.trim() ?? '';
      if (cuerpo) expect(cuerpo.toLowerCase()).not.toBe(titulo.toLowerCase());
    }
  });

  it('los módulos enlazados no comparten todos el icono de su proyecto', async () => {
    await montar({ perms: [], role: 'superadmin' });
    const iconos = Array.from(tarjetas())
      .map((a) => a.querySelector('.mt-cell-ico')?.className ?? '')
      .filter(Boolean);
    // Antes `entryIcon` devolvía SIEMPRE el del proyecto: cinco módulos de `trade` salían iguales.
    expect(new Set(iconos).size).toBeGreaterThan(iconos.length / 2);
  });

  // ── [SN.25] Cómo se presentan los módulos ─────────────────────────────────

  /*
   * El hallazgo que dio forma a este rediseño: 10 de las 22 tarjetas NO son módulos, son un
   * submódulo de otro módulo sacado a la portada — y llevaban el mismo cuerpo, tamaño y peso que
   * un módulo de 21 submódulos. Por eso había dos «Hallazgos» idénticos uno al lado del otro.
   */
  /*
   * ⚠️ `[SN.28]` quitó el prefijo «de »: el renglón quedó con UN solo significado —de dónde
   * sale— así que ya no necesita una preposición que lo desambigüe de un recuento. Lo que esta
   * prueba cuida sigue igual: todo atajo DECLARA su origen y ninguno queda mudo.
   */
  it('un acceso directo se distingue de un módulo, y dice de dónde sale', async () => {
    await montar({ perms: [], role: 'superadmin' });
    const alias = q<HTMLElement>('a.mt-cell.is-alias');
    expect(alias.length).toBeGreaterThan(5);
    for (const a of Array.from(alias)) {
      const sb = a.querySelector('.mt-cell-sb')?.textContent?.trim() ?? '';
      // ⛔ Nunca vacío: un atajo sin origen es indistinguible del módulo que imita.
      expect(sb.length).toBeGreaterThan(0);
      // Y nunca el recuento, que es lo que `[SN.28]` retiró por decir lo contrario en el mismo lugar.
      expect(sb).not.toMatch(/submódulos?$/);
    }
  });

  /*
   * `[SN.28]` **UN renglón, UN significado — medido sobre TODAS las tarjetas, no sobre una.**
   *
   * El defecto que esto cierra: la segunda línea decía «de Finanzas» en un atajo y «21
   * submódulos» en un módulo, mismo gris, misma posición, sentido contrario. La regla nueva es que
   * ese renglón existe **sólo** cuando la pregunta sigue abierta, o sea en un atajo.
   *
   * ⚠️ La prueba que vivía acá exigía justo lo contrario (que los módulos propios SÍ llevaran el
   * recuento) y quedó roja cuando el contrato cambió. Se reemplaza en vez de borrarse para no
   * perder el guardia del «+N», que es un residuo distinto y sigue prohibido.
   */
  it('la segunda línea de la tarjeta sólo aparece en los atajos, nunca en un módulo propio', async () => {
    await montar({ perms: [], role: 'superadmin' });
    const todas = Array.from(tarjetas());
    expect(todas.length).toBeGreaterThan(10); // ⛔ sin esto, cero tarjetas pasa como cero infracciones
    const conSegundaLinea = todas.filter((a) => a.querySelector('.mt-cell-sb'));
    expect(conSegundaLinea.length).toBeGreaterThan(5);
    for (const a of conSegundaLinea) expect(a.classList.contains('is-alias')).toBe(true);
    // Y ya no queda ningún «+N»: era el residuo que escondía el 70% del catálogo.
    expect(html()).not.toMatch(/·\s*\+\d+/);
  });

  /*
   * ⛔ La prueba que sostiene la honestidad de «Tus accesos»: arranca VACÍA. Si no hay nada que
   * mostrar no se dibuja una caja prometiendo accesos que no existen.
   */
  it('«Tus accesos» no se dibuja mientras no hayas abierto nada', async () => {
    localStorage.removeItem('mt.accesos.v1');
    await montar({ perms: [], role: 'superadmin' });
    expect(q('.mt-freq').length).toBe(0);
    expect(html()).not.toContain('Tus accesos');
  });

  /*
   * `[SN.28]` **El uso elige QUIÉNES, el mapa decide EN QUÉ ORDEN.**
   *
   * ⚠️ Esta prueba pedía «lo más reciente primero» y quedó roja cuando `[SN.28]` congeló el orden.
   * El motivo del cambio: con orden por recencia la fila **se reacomodaba cada vez que abrías
   * algo** —medido entre dos capturas del mismo día, los mismos seis destinos en otro orden—, que
   * es lo que NN/g mide que rompe la memoria espacial, y es el mismo argumento con el que esta
   * fase congeló la rejilla de abajo. Se estaba aplicando la regla de un lado de la pantalla y no
   * del otro.
   *
   * Lo que se conserva: la PERTENENCIA (cuáles aparecen) sigue siendo tuya, y no se repite.
   */
  it('…y aparece con lo que abriste, sin repetir y en un orden que no se mueve', async () => {
    localStorage.setItem('mt.accesos.v1', JSON.stringify(['finanzas', 'compras', 'finanzas']));
    await montar({ perms: [], role: 'superadmin' });
    const textos = [...q<HTMLAnchorElement>('a.mt-chip')].map((c) => c.textContent ?? '');
    expect(textos.length).toBe(2); // el duplicado se cae
    expect(textos.join(' ')).toContain('Finanzas');
    expect(textos.join(' ')).toContain('Compras');
    // ⛔ El orden lo fija el mapa, así que abrir Finanzas de nuevo NO la manda al frente.
    const comp = fix.componentInstance as unknown as {
      espaciosTodos(): Array<{ entradas: Array<{ id: string }> }>;
    };
    const enElMapa = comp.espaciosTodos().flatMap((s) => s.entradas).map((e) => e.id);
    const esperado = ['finanzas', 'compras']
      .sort((a, b) => enElMapa.indexOf(a) - enElMapa.indexOf(b));
    const vistos = [...q<HTMLAnchorElement>('a.mt-chip')]
      .map((c) => (c.getAttribute('href') ?? '').replace('/', ''));
    expect(vistos).toEqual(esperado);
    localStorage.removeItem('mt.accesos.v1');
  });

  /*
   * ── `[SN.40]` «Tus accesos» deja el navegador ──────────────────────────────────────────────
   *
   * Hasta el 2026-10-05 la fila salía de `localStorage`: un solo navegador, perdida al limpiar
   * datos, y ordenada por *lo último que abriste*. El registro de clics existía desde el 11 de
   * septiembre y **nadie lo leía** (medido en prod: 3,677 aperturas de 84 personas, cero
   * consumidores). Estas pruebas fijan las tres cosas que el cambio promete.
   */
  it('[SN.40] la fila sale de la MEDICIÓN del servidor, no del navegador', async () => {
    // El navegador recuerda una cosa y el servidor midió otra: tiene que ganar el servidor.
    localStorage.setItem('mt.accesos.v1', JSON.stringify(['finanzas']));
    await montar({
      perms: [],
      role: 'superadmin',
      accesos: [
        { id: 'compras', clics: 40, ultimo_at: null, origen: 'mio', personas: 1 },
        { id: 'almacenes', clics: 9, ultimo_at: null, origen: 'mio', personas: 1 },
      ],
    });
    const chips = [...q<HTMLAnchorElement>('a.mt-chip')].map((c) => c.textContent ?? '');
    expect(chips.length).toBe(2);
    expect(chips.join(' ')).not.toContain('Finanzas');
    expect(html()).toContain('lo que más abres');
    localStorage.removeItem('mt.accesos.v1');
  });

  /*
   * ⛔ El atajo PRESTADO lo dice. Medido en prod: 64 de 148 personas activas no tienen un solo
   * clic y sólo 15 de 84 llenan los seis con historia propia, así que para la mayoría la fila se
   * arma con lo que abre su puesto. Presentarlo como propio es el «laberinto» que la crítica a la
   * App Library describe — cosas en lugares sorprendentes, sin explicación.
   *
   * ⚠️ Se comprueba en el NOMBRE ACCESIBLE, no en la clase CSS: quien usa lector de pantalla tiene
   * que oír la diferencia, y un borde punteado no se oye.
   */
  it('[SN.40] un atajo que viene del puesto o del área se anuncia como sugerido', async () => {
    await montar({
      perms: [],
      role: 'superadmin',
      accesos: [
        { id: 'compras', clics: 40, ultimo_at: null, origen: 'mio', personas: 1 },
        { id: 'almacenes', clics: 12, ultimo_at: null, origen: 'puesto', personas: 3 },
        { id: 'finanzas', clics: 5, ultimo_at: null, origen: 'departamento', personas: 2 },
      ],
    });
    const chips = [...q<HTMLAnchorElement>('a.mt-chip')];
    const etiqueta = (id: string) =>
      chips.find((c) => (c.getAttribute('href') ?? '').includes(id))?.getAttribute('aria-label');
    expect(etiqueta('almacen')).toContain('lo abre tu puesto');
    expect(etiqueta('finanzas')).toContain('lo abre tu área');
    // ⛔ Lo tuyo NO se anuncia como sugerido: si todo llevara etiqueta, la etiqueta no diría nada.
    expect(etiqueta('compras')).toBeNull();
    expect(chips.filter((c) => c.classList.contains('mt-chip-sug')).length).toBe(2);
    // Y el rótulo de la fila reconoce la mezcla en vez de llamarla «lo que más abrís».
    expect(html()).toContain('lo tuyo y lo de tu equipo');
  });

  /*
   * ⛔ Si la medición falla, la fila NO desaparece: cae a lo que recuerda el navegador. La landing
   * es la primera pantalla de todo el mundo y perder los atajos por un 500 sería cambiar un dato
   * pobre por un hueco.
   */
  it('[SN.40] si la medición falla, la fila cae a lo que recuerda el navegador', async () => {
    localStorage.setItem('mt.accesos.v1', JSON.stringify(['finanzas', 'compras']));
    await montar({ perms: [], role: 'superadmin', accesos: 'error' });
    const chips = q<HTMLAnchorElement>('a.mt-chip');
    expect(chips.length).toBe(2);
    expect(html()).toContain('lo último que abriste');
    localStorage.removeItem('mt.accesos.v1');
  });

  /*
   * `[SN.26]` El atajo **no puede costar más alto que las puertas a las que atajo**. Medido a
   * 1440×874 (la laptop con la que Edgar lo revisó): la columna derecha pedía 836 px sobre 732
   * disponibles, y los mosaicos 4:3 se llevaban 146 de esos 732 para repetir tarjetas que ya
   * estaban en pantalla. Esta prueba fija el contrato de forma —línea, no retícula— para que nadie
   * los devuelva a un bloque alto sin volver a medir el presupuesto.
   */
  it('los accesos van en una línea de chips, no en una retícula de mosaicos', async () => {
    localStorage.setItem('mt.accesos.v1', JSON.stringify(['finanzas', 'compras']));
    await montar({ perms: [], role: 'superadmin' });
    expect(q('.mt-chips').length).toBe(1);
    // La retícula de 4:3 no vuelve por la puerta de atrás.
    expect(q('.mt-tiles').length).toBe(0);
    expect(q('a.mt-tile').length).toBe(0);
    localStorage.removeItem('mt.accesos.v1');
  });

  /*
   * `[SN.26]` El acceso directo **tiene que verse**. Se hundía con `--layout-bg`, que arriba de
   * 100rem es EXACTAMENTE el fondo de la isla del grupo: 11 de 22 tarjetas sin contraste de relleno
   * contra su propio contenedor. La distinción vive en tipo y contraste (DESIGN.md Q.5), no en un
   * relleno que lo desaparece — así que la clase ya no puede traer `background` propio.
   */
  /*
   * `[SN.27]` `[SN.28]` **El hueco no estaba en la celda, estaba en el GRUPO** — y la multicolumna
   * tampoco lo cerró.
   *
   * `[SN.27]` puso los espacios en `columns:` porque cada uno ocupaba una franja de ancho completo
   * y uno de 2 tarjetas dejaba 3 huecos a su derecha (52% de ocupación a 1920, 63% a 1440). Pero
   * la multicolumna reparte por ALTURA, y las alturas de los 7 espacios van de 106 a 386 px: el
   * desnivel medido entre columnas fue de 146 px con 2, **436 con 3** y 218 con 4. No hay número
   * de columnas que lo reparta parejo, porque los bloques son indivisibles y muy dispares.
   *
   * `[SN.28]` quitó el reparto: la rejilla es de 12 columnas y cada espacio es una CELDA con su
   * tramo (`tramoEspacio`), calculado sobre cuántos espacios ve ESA persona, de modo que toda fila
   * suma exactamente 12 y el borde inferior queda plano por construcción.
   *
   * ⚠️ Esta aserción pedía `columns:` y quedó en rojo cuando `[SN.28]` cambió el mecanismo: el CSS
   * se migró y la prueba no. Ahora fija el contrato nuevo, y lo fija en sus DOS mitades —la rejilla
   * declarada y el tramo por celda— porque jsdom no calcula layout y con una sola la regresión
   * pasaría muda.
   */
  it('los espacios son celdas de una rejilla de 12, no franjas ni columnas que reparten por alto', async () => {
    await montar({ perms: [], role: 'superadmin' });
    const cont = q<HTMLElement>('.mt-espacios');
    expect(cont.length).toBe(1);
    expect(cont[0].querySelectorAll('section.mt-space').length).toBeGreaterThan(3);
    expect(cssDelComponente()).toMatch(
      /\.mt-espacios\s*\{[^}]*grid-template-columns\s*:\s*repeat\(12/,
    );
    // ⛔ Y la multicolumna no vuelve por la puerta de atrás: era la causa del desnivel.
    expect(cssDelComponente()).not.toMatch(/\.mt-espacios\s*\{[^}]*[^-]columns\s*:/);
    // Cada espacio declara su tramo en línea; sin esto la rejilla existe y nadie la ocupa.
    const conTramo = [...cont[0].querySelectorAll<HTMLElement>('section.mt-space')]
      .filter((s) => /span \d+/.test(s.style.gridColumn ?? ''));
    expect(conTramo.length).toBe(cont[0].querySelectorAll('section.mt-space').length);
  });

  /*
   * `[SN.28]` **Toda fila suma 12, para cualquier cantidad de espacios.** Es la aritmética que
   * sostiene el borde plano, y depende de cuántos espacios ve cada persona —una cajera ve 2,
   * Sistemas ve 7— así que se comprueba el rango entero, no el caso que se tenía a mano.
   */
  it('el tramo de los espacios completa filas de 12 para cualquier cantidad visible', async () => {
    await montar({ perms: [], role: 'superadmin' });
    const comp = fix.componentInstance as unknown as {
      tramoEspacio(i: number, total: number): string;
    };
    for (let total = 1; total <= 12; total++) {
      let fila = 0;
      for (let i = 0; i < total; i++) {
        const n = Number(/span (\d+)/.exec(comp.tramoEspacio(i, total))?.[1]);
        expect(n).toBeGreaterThan(0);
        fila += n;
        if (fila === 12) fila = 0;
        expect(fila).toBeLessThan(12);
      }
      expect(fila).toBe(0); // la última fila cerró: no quedó un tramo colgando
    }
  });

  it('un acceso directo se distingue por tipo, no por un relleno que lo borra', () => {
    const reglas = cssDelComponente().match(/\.is-alias\b[^{}]*\{[^}]*\}/g) ?? [];
    // ⛔ Sin esto la prueba pasa EN VACÍO: cero coincidencias se lee igual que cero infracciones.
    expect(reglas.length).toBeGreaterThan(0);
    for (const r of reglas) expect(r).not.toMatch(/background/);
  });

  it('el buscador encuentra SUBMÓDULOS y lleva directo, no sólo al módulo que los contiene', async () => {
    await montar({ perms: [], role: 'superadmin' });
    buscar('clientes 360');
    const subs = q<HTMLAnchorElement>('a.mt-cell.is-sub');
    expect(subs.length).toBeGreaterThan(0);
    // Lleva al submódulo, no a la puerta del módulo.
    expect(subs[0].getAttribute('href')).not.toBe('/comercial');
    expect(subs[0].textContent).toContain('de Ventas');
  });

  it('cada grupo de pendientes lleva su propia etiqueta dentro', async () => {
    await montar({ perms: [], role: 'superadmin', work$: of(TRABAJO_MIXTO) });
    const grupos = q<HTMLElement>('.mt-grupo');
    expect(grupos.length).toBe(2);
    // La etiqueta vive DENTRO del grupo: al envolver no se queda en la fila de arriba.
    for (const g of Array.from(grupos)) {
      expect(g.querySelector('.mt-grupo-tag')).toBeTruthy();
      expect(g.querySelector('a.mt-task')).toBeTruthy();
    }
  });

  // ── [SN.11] Dos columnas: el trabajo deja de ser una tira ─────────────────

  it('la columna de trabajo existe y se distingue de la de espacios, aunque no haya pendientes', async () => {
    await montar({ perms: [], role: 'superadmin' });
    expect(q('section.mt-work').length).toBe(1);
    expect(q('section.mt-spaces').length).toBe(1);
    // Cada columna encabeza lo suyo; el trabajo no cuelga de la rejilla de puertas.
    expect(html()).toContain('Tu trabajo');
    expect(html()).toContain('Tus espacios');
    // Y las puertas siguen siendo enlaces reales dentro de su propia zona de scroll.
    expect(q('.mt-scroll a.mt-cell').length).toBe(tarjetas().length);
  });

  /*
   * `[SN.25]` La migaja del árbol ya no se pinta arriba del nombre: en una celda de 52 px no caben
   * las dos, y por ir primero se leía antes que el título. No se perdió — vive en el `title`, que es
   * lo que esta prueba ahora protege. Si alguien la quita de ahí también, se pone roja.
   */
  it('la rama del árbol no compite con el nombre, pero sigue disponible al señalar', async () => {
    await montar({ perms: [], role: 'superadmin' });
    const celda = (href: string) => Array.from(tarjetas()).find((a) => a.getAttribute('href') === href);
    expect(celda('/dashboard')?.getAttribute('title')).toContain('Ventas › Venta al detalle');
    // El grupo completo de Telemarketing tiene un tercer nivel que repite el nombre de la entrada.
    expect(celda('/telemarketing')?.getAttribute('title')).toContain('Atención telefónica');
    // Y ya no se pinta como renglón propio: era lo que competía con el título.
    expect(q('.mt-card-group').length).toBe(0);
  });

  it('las cifras llevan separador de miles', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_MIXTO) });
    const n = Array.from(q<HTMLElement>('.mt-task-n')).map((e) => e.textContent?.trim());
    expect(n).toContain('1,865');
    expect(n).not.toContain('1865');
  });

  it('la hora del conteo sale del servidor (medido_at); si no vino, se declara', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_MIXTO) });
    expect(html()).toContain('contado a las');
    // Se muestra una HORA, no un "hace N minutos" restando el reloj del navegador (ADR-056).
    expect(html()).not.toMatch(/hace \d+ min/);
    const meta = (fix.nativeElement as HTMLElement).querySelector('.mt-col-meta span[title]');
    expect(meta?.getAttribute('title')).toContain('2026-09-11T12:00:00.000Z');
  });

  it('sin medido_at usable, la frescura se DECLARA en vez de inventarse', async () => {
    await montar({
      perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true,
      work$: of({ ...SIN_TRABAJO, medido_at: '' }),
    });
    expect(html()).toContain('hora de conteo no declarada');
    expect(html()).not.toContain('contado a las');
  });

  it('la bandeja que no se pudo contar lleva su motivo, no sólo su nombre', async () => {
    await montar({
      perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true,
      work$: of({
        medido_at: '2026-09-11T12:00:00.000Z',
        pendientes: [],
        no_medido: [{ id: 'cuadre', label: 'Descuadres por revisar', motivo: 'relation does not exist' }],
      } satisfies MeWork),
    });
    const declarado = (fix.nativeElement as HTMLElement).querySelector('.mt-declarado');
    expect(declarado?.textContent).toContain('Descuadres por revisar');
    expect(declarado?.querySelector('span[title]')?.getAttribute('title')).toBe('relation does not exist');
  });

  it('el contexto no repite puesto y área cuando son lo mismo', async () => {
    await montar({
      perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true,
      ctx$: of({ ...CTX_BASE, position: { code: 'sis', name: 'Sistemas' }, department: { code: 'sis', name: 'Sistemas' } }),
    });
    const tira = (fix.nativeElement as HTMLElement).querySelector('.mt-ctx')?.textContent ?? '';
    expect(tira).toContain('Sistemas');
    expect(tira.match(/Sistemas/g)?.length).toBe(1);
  });

  /*
   * `[SN.29]` ── El veredicto en pantalla ────────────────────────────────────────────────────────
   *
   * La lógica del veredicto se prueba en `libs/contracts/src/http/veredicto.spec.ts`. Acá se prueba
   * lo OTRO: que la pantalla no vuelva a dejar todas las filas iguales, y que no convierta un
   * «no se pudo medir» en un «cero».
   */
  const TRABAJO_CON_VEREDICTOS: MeWork = {
    ...SIN_TRABAJO,
    pendientes: [
      bandeja({
        id: 'cuadre', label: 'Descuadres por revisar', detalle: 'caja e inventario',
        total: 2409, mas_viejo_at: '2026-07-08T00:00:00.000Z', umbral_dias: 7,
        flujo: { entradas_7d: 209, entradas_30d: 648, cerradas_30d: 0 }, veredicto: 'congelada',
      }),
      bandeja({
        id: 'flota-alertas', label: 'Alertas de flota abiertas', detalle: 'sin señal',
        ruta: '/logistica/rastreo', total: 9, umbral_dias: 1,
        flujo: { entradas_7d: 9, entradas_30d: 7205, cerradas_30d: null }, veredicto: 'al_dia',
      }),
    ],
  };

  it('la cola congelada lleva su insignia y la sana NO lleva ninguna', async () => {
    // Si las dos la llevaran, volverían a verse iguales — que es el defecto de origen: la pantalla
    // le daba el mismo tratamiento a 2,409 sin resolver jamás y a 9 abiertas de hoy.
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_CON_VEREDICTOS) });
    const insignias = Array.from(q<HTMLElement>('.mt-veredicto')).map((e) => e.textContent?.trim());
    expect(insignias).toEqual(['congelada']);
    expect(q('a.mt-task.is-v-congelada')).toHaveLength(1);
    expect(q('a.mt-task.is-v-al_dia')).toHaveLength(1);
  });

  it('⛔ `cerradas_30d: null` se declara «sin medir», NUNCA se pinta como «0 resueltas»', async () => {
    // Es la confusión que ADR-056 prohíbe: «la fuente no lo puede contestar» y «nadie cerró
    // ninguna» son afirmaciones opuestas. `logistics.fleet_alerts` no tiene `updated_at`.
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_CON_VEREDICTOS) });
    const flujos = Array.from(q<HTMLElement>('.mt-task-flujo')).map((e) => e.textContent?.trim() ?? '');
    expect(flujos.some((f) => f.includes('salidas sin medir'))).toBe(true);
    expect(flujos.some((f) => f.includes('0 resueltas'))).toBe(true); // la congelada SÍ midió su 0
    // Y la que no pudo medir no dice un número de resueltas.
    const flota = flujos.find((f) => f.includes('salidas sin medir')) ?? '';
    expect(flota).not.toMatch(/\d+ resueltas/);
  });

  it('las colas congeladas se declaran al pie con lo que les falta: un dueño', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_CON_VEREDICTOS) });
    const pie = (fix.nativeElement as HTMLElement).querySelector('.mt-congeladas')?.textContent ?? '';
    expect(pie).toContain('congelada');
    expect(pie).toContain('dueño');
  });

  it('⛔ el número de 40 px es LO TUYO, no la suma de las colas compartidas', async () => {
    /*
     * El defecto que disparó `[SN.29]`: `totalPendientes()` sumaba `deBandeja()`, o sea por
     * construcción lo único de la pantalla que no es de nadie. En la captura real, 1 era tuyo y
     * 2,082 no — y el 89.6% de ese 2,082 era una sola cola que jamás resolvió una fila.
     */
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_MIXTO) });
    const titular = (fix.nativeElement as HTMLElement).querySelector('.mt-titular-n')?.textContent?.trim();
    // TRABAJO_MIXTO: 2 propias (caducidades) + 1,865 compartidas (cuadre).
    expect(titular).toBe('2');
    expect(titular).not.toBe('1,865');
    const sub = (fix.nativeElement as HTMLElement).querySelector('.mt-titular-txt')?.textContent ?? '';
    expect(sub).toContain('a tu nombre');
    // Lo que respondes no desaparece: baja al subtítulo, con su unidad dicha.
    expect(sub).toContain('1,865');
    /*
     * `[SN.31]` Decía `'cola compartida'` y con `[SN.30]` ese término quedó FALSO: si una fila
     * llega a esta lista es porque esta persona responde de ella. El defecto apareció midiendo
     * qué ve un jefe de zona, cuya única fila decía «126 en 1 cola compartida» sobre algo suyo.
     */
    expect(sub).toContain('actividad que respondes');
    expect(sub).not.toContain('compartida');
  });

  it('un 0 propio se pinta y se atenúa: la ausencia de reparto es el hecho medido', async () => {
    await montar({ perms: [Permission.COMMERCIAL_INVENTORY_RECIBIR], stay: true, work$: of(TRABAJO_CON_VEREDICTOS) });
    const n = (fix.nativeElement as HTMLElement).querySelector('.mt-titular-n');
    expect(n?.textContent?.trim()).toBe('0');
    expect(n?.classList.contains('is-cero')).toBe(true);
  });

  /* ═══ `[JZ.3]` Cómo va tu zona ══════════════════════════════════════════════════════════ */

  /**
   * La zona de LA PIEDAD tal como la mide prod el 15-sep-2026, con el caso que importa metido
   * adentro: una ruta que **dejó de reportar** (el patrón ZAMORA/Wincaja) y otra que su permiso
   * no abre (el caso real de Ivette Cruz, jefa de zona sin `COMMERCIAL_ROUTE_SALES_VER`).
   */
  const ZONA_PIEDAD: MeZona = {
    zona: 'LA PIEDAD RD',
    periodo: 'mes', corte: null, incluye_dia_en_curso: true,
    desde: '2026-09-01', hasta: '2026-09-15',
    desde_comparado: '2026-08-01', hasta_comparado: '2026-08-15',
    monto: 10_214_832, comparado: 9_640_000, variacion_pct: 0.0596,
    // La Ruta 501 no reporta desde el 12-ago: su venta de agosto NO entra en la comparación.
    no_comparado: { canales: 1, monto_anterior: 163_878 },
    bloques: [
      {
        grupo: 'tienda', label: 'Tus tiendas',
        monto: 8_066_000, comparado: 8_162_000, variacion_pct: -0.0118, peso: 0.79,
        no_comparado: null,
        excluidos: [],
        canales: [
          { id: '01', label: '01 · Padre Hidalgo', detalle: 'contra 4,897,182 del mismo tramo',
            grupo: 'tienda', monto: 4_827_899, comparado: 4_897_182, variacion_pct: -0.0141,
            ultima_venta: '2026-09-15', sin_medir: null, ruta: '/tienda/live', queryParams: null,
            sin_acceso: null },
        ],
      },
      {
        grupo: 'vecinal', label: 'Tus rutas vecinales',
        monto: 944_740, comparado: 1_021_340, variacion_pct: -0.075, peso: 0.09,
        no_comparado: null,
        excluidos: [{ label: 'RUTA VECINAL PH (histórico Wincaja)', motivo: 'es la serie histórica de esta ruta, antes del corte: sumarla la contaría dos veces' }],
        canales: [
          { id: '1V001', label: 'RUTA VECINAL PH 01', detalle: 'contra 470,232 del mismo tramo',
            grupo: 'vecinal', monto: 402_593, comparado: 470_232, variacion_pct: -0.144,
            ultima_venta: '2026-09-15', sin_medir: null, ruta: '/comercial/ventas-por-ruta',
            queryParams: { route: '01|WIN-1V001' }, sin_acceso: null },
        ],
      },
      {
        grupo: 'ruta', label: 'Tus rutas',
        monto: 2_148_825, comparado: 1_477_725, variacion_pct: 0.4541, peso: 0.21,
        no_comparado: { canales: 1, monto_anterior: 163_878 },
        excluidos: [{ label: 'RUTA 29', motivo: 'está en el catálogo de la zona y no tiene almacén que venda' }],
        canales: [
          { id: 'RUTA-28', label: 'Ruta 28', detalle: 'contra 207,621 del mismo tramo',
            grupo: 'ruta', monto: 337_976, comparado: 207_621, variacion_pct: 0.6279,
            ultima_venta: '2026-09-14', sin_medir: null, ruta: '/comercial/ventas-por-ruta',
            queryParams: { route: '01|WIN-28' }, sin_acceso: null },
          { id: 'RUTA-501', label: 'Ruta 501', detalle: 'contra 163,878 del mismo tramo',
            grupo: 'ruta', monto: null, comparado: 163_878, variacion_pct: null,
            ultima_venta: '2026-08-12', sin_medir: 'sin venta registrada desde el 12-ago',
            ruta: '/comercial/ventas-por-ruta', queryParams: { route: '06|WIN-501' }, sin_acceso: null },
          { id: 'RUTA-22', label: 'Ruta 22', detalle: 'contra 217,413 del mismo tramo',
            grupo: 'ruta', monto: 307_537, comparado: 217_413, variacion_pct: 0.4145,
            ultima_venta: '2026-09-14', sin_medir: null, ruta: null, queryParams: null,
            sin_acceso: 'Respondes de esto y tu permiso no abre /comercial/ventas-por-ruta (falta COMMERCIAL_ROUTE_SALES_VER).' },
        ],
      },
    ],
  };

  const CON_ZONA: MeWork = { ...SIN_TRABAJO, zonas: [ZONA_PIEDAD] };
  const canales = () => q<HTMLElement>('.mt-canal');

  it('⛔ una ruta sin venta en el tramo dice DESDE CUÁNDO, y jamás −100%', async () => {
    /*
     * La razón de ser del bloque. Medido en prod: las 5 rutas de ZAMORA vendieron $824k en julio
     * y no registran un peso desde el 11-12 de agosto — y no es una caída, es la pierna Wincaja
     * del sell-out que dejó de llegar (las de LA PIEDAD, que venden por otro canal, llegan al día
     * sin hueco). Un jefe que lee −100 % sale a buscar al vendedor equivocado.
     */
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const texto = html();
    expect(texto).toContain('sin venta registrada desde el 12-ago');
    expect(texto).toContain('sin medir');
    expect(texto).not.toContain('−100.0%');
    expect(texto).not.toContain('-100.0%');
  });

  it('el canal que tu permiso no abre se muestra SIN enlace y con el motivo', async () => {
    // Caso real: Ivette Cruz es jefa de zona de LA PIEDAD y no tiene COMMERCIAL_ROUTE_SALES_VER.
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const bloqueada = Array.from(canales()).find((e) => e.textContent?.includes('Ruta 22'))!;
    expect(bloqueada.tagName).toBe('P');            // no es <a>: no lleva a un 403
    expect(bloqueada.textContent).toContain('COMMERCIAL_ROUTE_SALES_VER');
  });

  it('la ruta enlaza a /comercial/ventas-por-ruta YA FILTRADA', async () => {
    // Es la mitad que `[JZ.1]` hizo posible: sin el filtro por URL el enlace abriría el reporte
    // completo y el jefe tendría que volver a buscar la ruta que acaba de ver.
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const a = Array.from(q<HTMLAnchorElement>('a.mt-canal')).find((e) => e.textContent?.includes('Ruta 28'))!;
    /*
     * ⛔ El valor es el que el filtro de la pantalla ACEPTA (`"<sucursal>|<route_code>"`), no el
     * código de almacén. `[JZ.1]` mandaba `RUTA-28` y la tabla abría **vacía**: la prueba afirmaba
     * sobre el argumento que viajaba, no sobre el valor que el backend reconoce. Verificado contra
     * prod: los 17 valores que arma el puente existen en el filtro.
     */
    expect(a.getAttribute('href')).toBe('/comercial/ventas-por-ruta?route=01%7CWIN-28');
  });

  it('⛔ lo ambiguo o sin almacén NO se suma, y se dice por qué', async () => {
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const texto = html();
    expect(texto).toContain('RUTA 29');
    expect(texto).toContain('no se suma');
  });

  it('⛔ NEGATIVA — sin reparto de venta por zona el bloque NO existe', async () => {
    // `[SN.30]`: «si no tiene responsabilidades no se le muestra nada». 119 de 122 personas.
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(SIN_TRABAJO) });
    expect(canales().length).toBe(0);
    expect(html()).not.toContain('en lo que va del mes');
  });

  it('⛔ lo que NO entró en la comparación se dice, no desaparece del subtotal', async () => {
    /*
     * El defecto que lo obligó, medido contra prod: ZAMORA publicaba **−42.2 %** sumando su
     * tienda de este mes contra la tienda MÁS tres rutas del anterior. Con el pareo el total baja
     * a −10.7 %, que es cierto — pero callar las 3 rutas que valían medio millón sería la otra
     * mitad de la mentira.
     */
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const t = (fix.nativeElement as HTMLElement).querySelector('.mt-titular.is-zona')?.textContent ?? '';
    expect(t).toContain('quedan fuera de la comparación');
    expect(t).toContain('163,878');
  });

  it('⛔ el tramo RECORTADO por rezago de la fuente se dice, con nombre y días', async () => {
    /*
     * La mentira que lo obligó, medida en prod: MORELIA ABASTOS publicaba **−26.1 %** comparando
     * 10 días de septiembre contra 15 de agosto, porque `wincaja_*` no entregaba desde el 10.
     * Con el tramo parejo la zona **sube 17.1 %**. Recortar y callarlo cambiaría una mentira por
     * un silencio: el número de arriba ya no cubre lo que el jefe cree que cubre.
     */
    const rezagada: MeWork = {
      ...SIN_TRABAJO,
      zonas: [{
        ...ZONA_PIEDAD,
        hasta: '2026-09-10',
        hasta_comparado: '2026-08-10',
        incluye_dia_en_curso: false,
        corte: { hasta_nominal: '2026-09-15', dias_sin_entregar: 5, fuentes: ['wincaja_mostrador'] },
      }],
    };
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(rezagada) });
    const t = (fix.nativeElement as HTMLElement).querySelector('.mt-titular.is-zona')?.textContent ?? '';
    expect(t).toContain('Tramo recortado al 2026-09-10');
    expect(t).toContain('wincaja_mostrador');
    expect(t).toContain('5 días sin entregar');
    // Y el aviso del día en curso NO aparece: el recorte ya lo dejó fuera del tramo.
    expect(t).not.toContain('va a medias');
  });

  it('el selector de grano vuelve a PEDIR el dato, no recorta en el navegador', async () => {
    /*
     * Cada grano tiene su propio COMPARADOR y lo calcula el servidor (día contra el mismo día de
     * la semana, semana contra los 7 cerrados anteriores, mes contra el mismo tramo). Recortar en
     * el cliente daría el mismo total contra el tramo equivocado — el error más difícil de ver.
     */
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const botones = Array.from(q<HTMLButtonElement>('button.mt-periodo'));
    expect(botones.map((b) => b.textContent?.trim())).toEqual(['Día', 'Semana', 'Mes']);
    expect(botones.find((b) => b.textContent?.trim() === 'Mes')?.classList).toContain('is-on');

    // La carga inicial pidió 'mes', que es el default declarado.
    expect(espiaWork).toHaveBeenCalledWith('mes');

    botones.find((b) => b.textContent?.trim() === 'Semana')!.click();
    fix.detectChanges();
    // ⛔ Lo que importa: se volvió a PEDIR, y con el grano nuevo.
    expect(espiaWork).toHaveBeenCalledTimes(2);
    expect(espiaWork).toHaveBeenLastCalledWith('semana');

    // Y volver a hacer clic en el mismo grano NO gasta otra consulta.
    botones.find((b) => b.textContent?.trim() === 'Semana')!.click();
    fix.detectChanges();
    expect(espiaWork).toHaveBeenCalledTimes(2);
  });

  /* ═══ `[JZ.5]` El WebSocket de tienda mantiene vivo el bloque ══════════════════════════ */

  it('un ticket de MI zona vuelve a pedir SOLO la zona, no las 14 mediciones', async () => {
    /*
     * El WS se aprovecha como DISPARADOR, no como fuente. Medido en prod: el stream cubre las 8
     * tiendas al minuto pero sus totales no son los del fact (la sucursal 06 da 49.7 %, porque el
     * stream es de mostrador y ella tambien vende credito). Tomar el total del stream publicaria
     * una cifra que no es ni el mostrador ni la venta.
     */
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    expect(espiaWork).toHaveBeenCalledTimes(1);
    expect(espiaZona).not.toHaveBeenCalled();

    ticket$.next({ warehouse_code: '01' });
    expect(espiaZona).toHaveBeenCalledTimes(1);
    expect(espiaZona).toHaveBeenCalledWith('mes');
    // ⛔ Lo que importa: NO se volvió a pedir el reporte completo.
    expect(espiaWork).toHaveBeenCalledTimes(1);
  });

  it('⛔ NEGATIVA — un ticket de OTRA zona no refresca nada', async () => {
    /*
     * No es una optimizacion: quien no tiene `warehouse_code` en su ficha entra al room del tenant
     * COMPLETO (StoreGateway) y recibe los tickets de las 8 sucursales — dos de los tres jefes de
     * zona estan en ese caso. Sin filtrar, la venta de Zamora refrescaria la portada de Morelia.
     */
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    ticket$.next({ warehouse_code: '05' }); // Zamora Centro: no es de LA PIEDAD
    ticket$.next({ warehouse_code: 'MD-30' }); // Morelia Abastos: tampoco
    expect(espiaZona).not.toHaveBeenCalled();
  });

  it('⛔ NEGATIVA — sin bloque de zona no se abre ningún socket', async () => {
    // Son 3 personas de 122: abrir una conexión para las otras 119 sería pagar por escuchar algo
    // que no van a mostrar.
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(SIN_TRABAJO) });
    expect(espiaConnect).not.toHaveBeenCalled();
  });

  it('el «en vivo» va SOLO sobre tiendas: el stream no publica una sola ruta', async () => {
    /*
     * Medido: `warehouse_code LIKE 'RUTA%'` devuelve CERO filas en analytics.store_live_tickets,
     * nunca. Una etiqueta que afirma más de lo que cubre es peor que no tenerla.
     */
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const tags = Array.from(q<HTMLElement>('.mt-grupo-tag'));
    const tiendas = tags.find((t) => t.textContent?.includes('Tus tiendas'))!;
    const rutas = tags.find((t) => t.textContent?.includes('Tus rutas'))!;
    expect(tiendas.querySelector('.mt-vivo')).not.toBeNull();
    expect(rutas.querySelector('.mt-vivo')).toBeNull();
  });

  it('⛔ VECINAL se muestra APARTE, con su propio bloque y su propio subtotal', async () => {
    /*
     * Edgar: «hay que mostrar vecinal aparte». Hasta `[JZ.6]` no aparecían en ninguna parte —no
     * tienen almacén `RUTA-*` propio, así que `[JZ.2]` las declaraba `sin_almacen`— y son
     * **$944,740 en LA PIEDAD** del 1 al 16 de septiembre. Aparte es un BLOQUE dentro de la zona:
     * cuelgan de la sucursal madre, así que su zona es la misma que la de las tiendas.
     */
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const tags = Array.from(q<HTMLElement>('.mt-grupo-tag')).map((t) => t.textContent ?? '');
    expect(tags.some((t) => t.includes('Tus tiendas'))).toBe(true);
    expect(tags.some((t) => t.includes('Tus rutas vecinales'))).toBe(true);
    // ⛔ Y NO se funde con «Tus rutas»: son dos subtotales distintos.
    expect(tags.some((t) => t.includes('Tus rutas') && !t.includes('vecinales'))).toBe(true);
    expect(html()).toContain('RUTA VECINAL PH 01');
  });

  it('la serie histórica de una ruta NO se suma, y se dice por qué', async () => {
    // `VEC-PH-H` termina el 26-jun y `1V001`/`1V002` arrancan el 27: es la MISMA ruta antes del
    // corte. Sumarla con sus sucesoras duplicaría el histórico.
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const t = html();
    expect(t).toContain('histórico Wincaja');
    expect(t).toContain('la contaría dos veces');
  });

  it('el titular de la zona dice contra qué tramo se comparó', async () => {
    // Comparar contra el mes anterior COMPLETO haría que el día 15 siempre "baje" ~50 %. El
    // tramo comparado viaja en la respuesta justamente para poder mostrarlo.
    await montar({ perms: [Permission.COMMERCIAL_ROUTE_SALES_VER], stay: true, work$: of(CON_ZONA) });
    const t = (fix.nativeElement as HTMLElement).querySelector('.mt-titular.is-zona')?.textContent ?? '';
    expect(t).toContain('10.21 MDP');
    expect(t).toContain('+6.0%');
    expect(t).toContain('2026-08-15');
  });

  // ── `[SN.33]` El desglose de una bandeja ──────────────────────────────────

  /** Una cola de salud de datos con tres filas nombradas, como la manda el servidor. */
  const CON_DESGLOSE: MeWork = {
    ...SIN_TRABAJO,
    tiene_responsabilidades: true,
    pendientes: [
      bandeja({
        id: 'salud-datos',
        label: 'Fuentes de datos con falla',
        detalle: 'bases, réplicas y feeds que dejaron de actualizarse · sin resolver',
        ruta: '/admin/db-health',
        icono: 'pi pi-database',
        total: 11,
        umbral_dias: 1,
        veredicto: 'atrasada',
        mas_viejo_at: '2026-09-12T02:01:37.780Z',
        desglose: [
          { id: 'wincaja_feed', label: 'Feed Wincaja (venta POS)', nivel: 'critical', desde: '2026-09-12T06:01:04.693Z', nota: 'última venta 18/09 · 2 sucursales' },
          { id: 'wincaja_cedis_stale', label: 'Wincaja — CEDIS Irapuato', nivel: 'warn', desde: '2026-09-19T18:00:15.184Z', nota: null },
          // ⛔ La fuente NO declaró gravedad. Ver la prueba de abajo.
          { id: 'mudo', label: 'Fuente sin gravedad declarada', nivel: null, desde: null, nota: null },
        ],
        desglose_truncado: 8,
      }),
    ],
  };

  it('`[SN.33]` la bandeja se DESGLOSA: un renglón por fuente, con su gravedad', async () => {
    await montar({ perms: [Permission.USUARIOS_GESTIONAR], stay: true, work$: of(CON_DESGLOSE) });
    const filas = q<HTMLElement>('.mt-desglose .mt-dg');
    // 3 fuentes + el renglón que declara lo recortado.
    expect(filas.length).toBe(4);
    const t = html();
    expect(t).toContain('Feed Wincaja (venta POS)');
    expect(t).toContain('última venta 18/09 · 2 sucursales');
    expect(t).toContain('crítico');
    expect(t).toContain('aviso');
  });

  it('⛔ `[SN.33]` los renglones del desglose NO son enlaces: la pantalla que resuelve es una sola', async () => {
    await montar({ perms: [Permission.USUARIOS_GESTIONAR], stay: true, work$: of(CON_DESGLOSE) });
    // Si fueran <a>, la portada tendría 4 puertas nuevas llevando todas al mismo lugar.
    expect(q<HTMLElement>('.mt-desglose a').length).toBe(0);
    // Y el enlace de la bandeja sigue existiendo, uno solo.
    expect(Array.from(pendientes()).filter((a) => a.getAttribute('href')?.includes('db-health')).length).toBe(1);
  });

  it('⛔ `[SN.33]` una fuente SIN gravedad declarada no se pinta como «aviso»', async () => {
    // Rellenar una columna de severidad con la opción más benigna es la forma más barata de que
    // un crítico se lea como un aviso. Se dice que no hay nivel.
    await montar({ perms: [Permission.USUARIOS_GESTIONAR], stay: true, work$: of(CON_DESGLOSE) });
    const niveles = Array.from(q<HTMLElement>('.mt-dg-nivel')).map((n) => n.textContent?.trim());
    expect(niveles).toContain('sin nivel');
    expect(niveles.filter((n) => n === 'aviso').length).toBe(1);
  });

  it('`[SN.33]` lo RECORTADO se declara, no desaparece', async () => {
    await montar({ perms: [Permission.USUARIOS_GESTIONAR], stay: true, work$: of(CON_DESGLOSE) });
    // 11 abiertas, 3 pintadas: una lista truncada en silencio se lee igual que una completa.
    expect(html()).toContain('+8 más');
  });

  it('⛔ `[SN.33]` PRUEBA NEGATIVA — una bandeja SIN desglose no pinta una lista vacía', async () => {
    // `desglose` ausente significa «esta cola no se desglosa», no «se desglosó y salió vacía».
    await montar({ perms: [Permission.RECONCILIATION_VER], stay: true, work$: of(TRABAJO_MIXTO) });
    expect(q<HTMLElement>('.mt-desglose').length).toBe(0);
  });

  // ── `[SN.34]` «Tus espacios» NO se recorta por departamento ───────────────

  /*
   * Acá vivían tres pruebas que exigían lo contrario: que Sistemas NO viera «Administración y
   * Finanzas». Se dieron vuelta el mismo día, con la corrección de Edgar: *«te dije que me
   * ocultaras finanzas pero sólo lo de mi trabajo, no el módulo»*. El recorte había caído en la
   * columna de NAVEGACIÓN en vez de la de trabajo — le quitó la puerta, no la cola.
   *
   * ⛔ Queda como prueba de que el revert se sostiene: si alguien vuelve a colgar un recorte por
   * departamento de esta columna, esto se pone rojo.
   */
  it('⛔ `[SN.34]` Sistemas SÍ ve «Administración y Finanzas»: quien tiene la llave ve la puerta', async () => {
    await montar({
      role: 'superadmin',
      perms: [Permission.USUARIOS_GESTIONAR],
      stay: true,
      ctx$: of({ ...CTX_BASE, role_name: 'superadmin', department: { code: 'sistemas', name: 'Sistemas' }, position: { code: 'sistemas', name: 'Jefatura de Sistemas' } }),
    });
    const titulos = Array.from(q<HTMLElement>('.mt-space-title')).map((h) => h.textContent ?? '');
    expect(titulos.some((t) => t.includes('Administración y Finanzas'))).toBe(true);
    expect(titulos.some((t) => t.includes('Comercial'))).toBe(true);
  });

  // ── `[SN.35]` «A tu nombre», apagado hasta nuevo aviso ────────────────────

  /** Un superadmin de Sistemas con las dos mitades llenas: 2 a su nombre y 1 cola suya. */
  const CTX_SISTEMAS = {
    ...CTX_BASE,
    role_name: 'superadmin',
    department: { code: 'sistemas', name: 'Sistemas' },
    position: { code: 'sistemas', name: 'Jefatura de Sistemas' },
  };
  const TRABAJO_DE_SISTEMAS: MeWork = {
    ...SIN_TRABAJO,
    tiene_responsabilidades: true,
    tareas: [
      {
        fuente: 'finance.recon_tasks',
        label: 'Conciliaciones a tu nombre',
        detalle: 'diferencias que Maat te repartió',
        ruta: '/finanzas/tareas',
        sin_acceso: null,
        icono: 'pi pi-inbox',
        total: 1,
        mas_viejo_at: '2026-07-24T20:27:55.822Z',
        vence_at: null,
        vencidas: null,
      } as MeTarea,
    ],
    pendientes: [
      bandeja({ id: 'caducidades-mias', label: 'Revisiones de caducidad a tu nombre', ruta: '/tienda/caducidades', total: 4, alcance: 'mio' }),
      bandeja({ id: 'salud-datos', label: 'Fuentes de datos con falla', ruta: '/admin/db-health', icono: 'pi pi-database', total: 7, umbral_dias: 1, veredicto: 'atrasada' }),
    ],
  };

  it('`[SN.35]` a Sistemas le queda SÓLO la cola que responde: lo nominal no se pinta', async () => {
    await montar({ role: 'superadmin', perms: [Permission.USUARIOS_GESTIONAR], stay: true, ctx$: of(CTX_SISTEMAS), work$: of(TRABAJO_DE_SISTEMAS) });
    const t = html();
    expect(t).not.toContain('Conciliaciones a tu nombre');
    expect(t).not.toContain('Revisiones de caducidad a tu nombre');
    // Y lo que SÍ responde sigue entero.
    expect(t).toContain('Fuentes de datos con falla');
    expect(Array.from(q<HTMLElement>('.mt-grupo-tag')).some((x) => (x.textContent ?? '').includes('A tu nombre'))).toBe(false);
  });

  it('⛔ `[SN.35]` el titular NO publica «0 a tu nombre» mientras oculta 5', async () => {
    // Recortar y seguir publicando la cifra no es un recorte: es una afirmación falsa. Se prefiere
    // no publicarla a publicarla mal (ADR-056).
    await montar({ role: 'superadmin', perms: [Permission.USUARIOS_GESTIONAR], stay: true, ctx$: of(CTX_SISTEMAS), work$: of(TRABAJO_DE_SISTEMAS) });
    expect(q<HTMLElement>('.mt-titular').length).toBe(0);
    expect(html()).not.toContain('pendientes a tu nombre');
  });

  it('`[SN.35]` y lo oculto se DECLARA, con su motivo', async () => {
    await montar({ role: 'superadmin', perms: [Permission.USUARIOS_GESTIONAR], stay: true, ctx$: of(CTX_SISTEMAS), work$: of(TRABAJO_DE_SISTEMAS) });
    const t = html();
    expect(t).toContain('oculto por decisión de Dirección');
    // ⛔ Y dice que NO se borró nada: si no, «oculto» se lee como «se perdió».
    expect(t).toContain('No se borró nada');
  });

  it('⛔ `[SN.35]` PRUEBA NEGATIVA — a OTRO departamento no se le apaga nada', async () => {
    // 151 tareas vivas sobre 38 personas: apagarlo global dejaría a 37 sin ver lo que les asignaron.
    await montar({
      role: 'superadmin',
      perms: [Permission.USUARIOS_GESTIONAR],
      stay: true,
      ctx$: of({ ...CTX_SISTEMAS, department: { code: 'direccion_zona', name: 'Dirección de Zona' } }),
      work$: of(TRABAJO_DE_SISTEMAS),
    });
    const t = html();
    expect(t).toContain('Conciliaciones a tu nombre');
    expect(t).toContain('pendientes a tu nombre');
    expect(t).not.toContain('oculto por decisión de Dirección');
  });

  it('⛔ `[SN.34]` sin departamento conocido, los espacios se pintan igual', async () => {
    // Sigue valiendo tras el revert, y por otra razón: ahora NADA de esta columna depende del
    // departamento, así que un contexto que todavía no llegó no puede recortar nada.
    await montar({
      role: 'superadmin',
      perms: [Permission.USUARIOS_GESTIONAR],
      stay: true,
      ctx$: of({ ...CTX_BASE, role_name: 'superadmin', department: null, position: null }),
    });
    const titulos = Array.from(q<HTMLElement>('.mt-space-title')).map((h) => h.textContent ?? '');
    expect(titulos.some((t) => t.includes('Administración y Finanzas'))).toBe(true);
  });

  /*
   * `[MS.3.8]` La cola de tickets sin asignar se juzga en MINUTOS HÁBILES, no en días, y el plazo se ajusta en la
   * configuración. La pantalla tiene que decir contra QUÉ plazo y cuánto lleva esperando — un «atrasada» sin su
   * vara es una opinión (y «1 día» habría sido mentira: el plazo es de una hora).
   */
  describe('[MS.3.8] cola sin asignar — plazo en minutos hábiles', () => {
    const SIN_ASIGNAR: MeWork = {
      medido_at: '2026-10-02T18:00:00.000Z',
      no_medido: [],
      tareas: [],
      tiene_responsabilidades: true,
      delegacion: { activa: false, claves: [], ocultas: 0 },
      ciclos: [],
      zonas: [],
      consolidado: null,
      pendientes: [
        bandeja({
          id: 'servicio-sin-asignar', label: 'Solicitudes de servicio sin asignar', ruta: '/servicio/bandeja', icono: 'pi pi-inbox',
          total: 3, umbral_dias: null, umbral_minutos_habiles: 60, espera_minutos_habiles: 135, veredicto: 'atrasada',
        }),
      ],
    };

    it('⭐ el motivo del veredicto dice el plazo EN MINUTOS HÁBILES y cuánto lleva esperando', async () => {
      await montar({ role: 'superadmin', perms: [Permission.SERVICIO_ATENDER], stay: true, work$: of(SIN_ASIGNAR) });
      const v = q<HTMLElement>('.mt-veredicto')[0];
      expect(v).toBeTruthy();
      const motivo = v.getAttribute('title') ?? '';
      expect(motivo).toContain('2 h 15 min');
      expect(motivo).toContain('1 hora de horario hábil');
      expect(motivo).not.toContain('día');
      expect(motivo).not.toContain('null');
    });

    it('⛔ NEGATIVA — la misma pantalla con un plazo en días sigue hablando en días', async () => {
      const enDias: MeWork = {
        ...SIN_ASIGNAR,
        pendientes: [bandeja({ id: 'cuadre', label: 'Descuadres por revisar', umbral_dias: 7, veredicto: 'atrasada' })],
      };
      await montar({ role: 'superadmin', perms: [Permission.RECONCILIATION_VER], stay: true, work$: of(enDias) });
      const motivo = q<HTMLElement>('.mt-veredicto')[0]?.getAttribute('title') ?? '';
      expect(motivo).toContain('7 días');
      expect(motivo).not.toContain('horario hábil');
    });

    it('si la espera no se pudo medir lo dice («más de»), no inventa una cifra', async () => {
      const sinEspera: MeWork = {
        ...SIN_ASIGNAR,
        pendientes: [{ ...SIN_ASIGNAR.pendientes[0], espera_minutos_habiles: null }],
      };
      await montar({ role: 'superadmin', perms: [Permission.SERVICIO_ATENDER], stay: true, work$: of(sinEspera) });
      const motivo = q<HTMLElement>('.mt-veredicto')[0]?.getAttribute('title') ?? '';
      expect(motivo).toContain('más de esperando');
      expect(motivo).not.toContain('NaN');
    });
  });

  // ── `[ICR.13+13.O6.C3]` La entrada al recuento del 13+13 ──────────────────────────────────────
  // Un recontador de fuera no trae la clave de contar ni la de supervisar: su única puerta es este aviso, y sale
  // de sus ASIGNACIONES (`trece/mios`), no de sus permisos. Se mide con la pantalla pintada.
  describe('[ICR.13+13.O6.C3] entrada al recuento del 13+13', () => {
    const F = { id: 'f13', folio: 'INV-2026-00042', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false };
    // `[ICR.R5a]` (D40, cambio autorizado por Edgar) Desde D40 «Mi trabajo» pregunta también por el conteo propio a quien no
    // trae la clave: por omisión contesta «sin folio», como `montar` cuando el inventario no va a mano.
    const contestar = (cuerpo: object | null, falla?: { status: number; statusText: string }) => {
      for (const m of TestBed.inject(HttpTestingController).match((req) => req.url.endsWith('/commercial/inventory/counts/mine'))) m.flush([]);
      const r = TestBed.inject(HttpTestingController).expectOne((req) => req.url.endsWith('/commercial/inventory/counts/trece/mios'));
      if (falla) r.flush({ message: 'x' }, falla);
      else r.flush(cuerpo);
      fix.detectChanges();
    };
    const entradas = () => [...q<HTMLAnchorElement>('a.mt-conteo')];

    it('⭐ se pregunta SIN la clave de contar, y a quien recuenta lo lleva a «Recontar»', async () => {
      await montar({ role: 'auxiliar', perms: [], stay: true, inventarioAMano: true });
      // `[ICR.R5a]` (D40) Sin la clave CONTAR también se pregunta por conteos propios (la asignación es la llave); y por
      // recuentos, como siempre. Antes de D40 esta línea esperaba que NO se preguntara.
      TestBed.inject(HttpTestingController).expectOne((req) => req.url.endsWith('/commercial/inventory/counts/mine')).flush([]);
      contestar([{ ...F, papeles: ['recounter'] }]);
      expect(entradas().length).toBe(1);
      expect(entradas()[0].textContent).toContain('Te toca recontar en La Piedad Abastos');
      expect(entradas()[0].textContent).toContain('INV-2026-00042');
      expect(entradas()[0].getAttribute('href')).toBe('/almacen/inventory/recuento');
    });

    it('quien sólo supervisa va a SU panel, y el aviso no le dice que recuenta', async () => {
      await montar({ role: 'auxiliar', perms: [], stay: true, inventarioAMano: true });
      contestar([{ ...F, papeles: ['supervisor'] }]);
      expect(entradas().length).toBe(1);
      expect(entradas()[0].textContent).toContain('Supervisas el inventario en La Piedad Abastos');
      expect(entradas()[0].textContent).not.toContain('Te toca recontar');
      expect(entradas()[0].getAttribute('href')).toBe('/almacen/inventory/sessions/f13/trece');
    });

    it('con dos folios gana aquel donde recuenta (es donde tiene trabajo esperando)', async () => {
      await montar({ role: 'auxiliar', perms: [], stay: true, inventarioAMano: true });
      contestar([{ ...F, id: 'otro', folio: 'INV-2026-00041', papeles: ['supervisor'] }, { ...F, papeles: ['recounter'] }]);
      expect(entradas().length).toBe(1);
      expect(entradas()[0].textContent).toContain('INV-2026-00042');
      expect(entradas()[0].getAttribute('href')).toBe('/almacen/inventory/recuento');
    });

    it('CONTROL: sin folios no se pinta nada', async () => {
      await montar({ role: 'auxiliar', perms: [], stay: true, inventarioAMano: true });
      contestar([]);
      expect(entradas().length).toBe(0);
    });

    it('[ICR.FL.E1] si la consulta falla no hay puerta, se dice con «Reintentar», y el resto de la página sigue', async () => {
      await montar({ role: 'auxiliar', perms: [], stay: true, inventarioAMano: true });
      contestar(null, { status: 500, statusText: 'Server Error' });
      expect(entradas().length).toBe(0);
      expect(q('.mt-inv-fallo')[0]?.textContent).toContain('No se pudo revisar si te toca un inventario.');
      expect((fix.nativeElement as HTMLElement).querySelector('.mt-page')).not.toBeNull();
    });

    /*
     * ⛔ `[EA.1.5]` (S5-1, recorrido a 390 px) Con UNA sola puerta la app sacaba sola a la persona a esa puerta —para
     * un almacenista, «Existencia y apartados», que lee la existencia de Kepler— ANTES de mirar si tenía un folio de
     * inventario: el recontador de un 13+13 aterrizaba en el teórico, en un conteo ciego, sin ver su aviso.
     */
    const UNA_PUERTA = [Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR];

    it('⛔ [EA.1.5] con una sola puerta y un folio donde recuenta, entra a «Recontar», no a su puerta', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true });
      expect(navigate, 'decidió sin saber si tiene un folio de inventario').not.toHaveBeenCalled();
      contestar([{ ...F, papeles: ['recounter'] }]);
      expect(navigate).toHaveBeenCalledWith(['/almacen/inventory/recuento']);
      expect(navigate).not.toHaveBeenCalledWith(['/almacen']);
    });

    it('⛔ [EA.1.5] el supervisor del 13+13 con una sola puerta entra a SU panel', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true });
      contestar([{ ...F, papeles: ['supervisor'] }]);
      expect(navigate).toHaveBeenCalledWith(['/almacen/inventory/sessions', 'f13', 'trece']);
    });

    it('CONTROL [EA.1.5]: sin folios entra a su puerta como siempre', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true });
      contestar([]);
      expect(navigate).toHaveBeenCalledWith(['/almacen']);
    });

    it('⛔ [EA.1.6] si la consulta del inventario FALLA no se auto-entra: no se sabe si cuenta a ciegas', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true });
      contestar(null, { status: 500, statusText: 'Server Error' });
      expect(navigate, 'con la consulta caída la mandó a su puerta (la existencia de Kepler)').not.toHaveBeenCalled();
    });

    /*
     * ⛔ `[ICR.SEG.8]` (simulación a 390 px con el bundle de prod, 2026-12-11) La designada a recontar el seguimiento de
     * Abastos tiene UNA puerta: la app la sacaba a esa puerta antes de saber que tenía una lista esperando.
     */
    const seguimiento = (cuerpo: object | null, falla?: { status: number; statusText: string }) => {
      const r = TestBed.inject(HttpTestingController).expectOne((req) => req.url.endsWith('/commercial/inventory/follow-up-tasks/mine'));
      if (falla) r.flush({ message: 'x' }, falla);
      else r.flush(cuerpo);
      fix.detectChanges();
    };

    it('⛔ [ICR.SEG.8] con una sola puerta y una lista de seguimiento, entra a «Seguimiento», no a su puerta', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true, seguimientoAMano: true });
      contestar([]);
      expect(navigate, 'decidió sin saber si tiene una lista de seguimiento').not.toHaveBeenCalled();
      seguimiento([{ folio: 'INV-2026-00027', due_at: '2026-12-17T05:59:59Z' }]);
      expect(navigate).toHaveBeenCalledWith(['/almacen/inventory/seguimiento']);
      expect(navigate).not.toHaveBeenCalledWith(['/almacen']);
    });

    it('⛔ [ICR.SEG.8] si la consulta del seguimiento FALLA no se auto-entra', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true, seguimientoAMano: true });
      contestar([]);
      seguimiento(null, { status: 500, statusText: 'Server Error' });
      expect(navigate, 'con la consulta caída la mandó a su puerta').not.toHaveBeenCalled();
    });

    /*
     * ⭐ `[ICR.R5a]` (D40, Edgar 2026-12-16) Estar asignado abre «Contar», también sin la clave y también en preconteo.
     * Antes, «Mi trabajo» sólo preguntaba por el conteo propio a quien traía CONTAR: el contador asignado sin la clave
     * nunca veía la puerta (se tapó repartiendo la clave a mano, 51 personas en prod).
     */
    const mine = (cuerpo: object | null, falla?: { status: number; statusText: string }) => {
      const r = TestBed.inject(HttpTestingController).expectOne((req) => req.url.endsWith('/commercial/inventory/counts/mine'));
      if (falla) r.flush({ message: 'x' }, falla);
      else r.flush(cuerpo);
      fix.detectChanges();
    };

    it('⭐ [ICR.R5a] el contador asignado SIN la clave ve «Contar» con su folio, y con una sola puerta entra a contar', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true });
      mine([{ folio: 'INV-2026-00030' }]);
      contestar([]);
      expect(entradas().length).toBe(1);
      expect(entradas()[0].textContent).toContain('Te toca contar');
      expect(entradas()[0].getAttribute('href')).toBe('/almacen/inventory/count');
      expect(navigate).toHaveBeenCalledWith(['/almacen/inventory/count']);
    });

    it('⛔ [ICR.FL.E1] quien ya terminó de contar entra a «Recontar», con una sola tarjeta (práctica de Padre Hidalgo)', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true });
      mine([{ folio: F.folio, finished: true }]);
      contestar([{ ...F, papeles: ['counter'], recounts_ready: 3, racks_open: 0 }]);
      expect(entradas().length).toBe(1);
      expect(entradas()[0].textContent).toContain('Hay 3 recuentos que puedes hacer');
      expect(navigate).toHaveBeenCalledWith(['/almacen/inventory/recuento']);
      expect(navigate).not.toHaveBeenCalledWith(['/almacen/inventory/count']);
    });

    it('[ICR.R5a] sin la clave y sin asignación el servidor contesta 403: es «sin folio», y la auto-entrada sigue a su puerta', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true });
      mine(null, { status: 403, statusText: 'Forbidden' });
      contestar([]);
      expect(entradas().length).toBe(0);
      expect(navigate).toHaveBeenCalledWith(['/almacen']);
    });

    it('⛔ [ICR.R5a] un 500 sí es falla: no se sabe si cuenta, y no se auto-entra', async () => {
      await montar({ perms: UNA_PUERTA, inventarioAMano: true });
      mine(null, { status: 500, statusText: 'Server Error' });
      contestar([]);
      expect(navigate, 'con la consulta caída la mandó a su puerta').not.toHaveBeenCalled();
    });

    it('CONTROL [ICR.R5a]: quien SÍ trae la clave y recibe 403 sigue siendo una falla (no debería pasar), y no se auto-entra', async () => {
      await montar({ perms: [...UNA_PUERTA, Permission.COMMERCIAL_INVENTORY_CONTAR], inventarioAMano: true });
      mine(null, { status: 403, statusText: 'Forbidden' });
      contestar([]);
      expect(navigate).not.toHaveBeenCalled();
    });
  });
});
