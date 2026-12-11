import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import type { DetalleDeLaSolicitud, ProyectoCorregido, ProyectosParaCorregir } from '@megadulces/contracts';
import { CorregirProyectoDialogComponent, opcionesDeProyecto, propuestaInicial } from './corregir-proyecto-dialog.component';
import { SolicitudGastoService } from '../solicitud-gasto.service';
import type { ValeEsperaKepler } from '../comprobaciones.service';

/**
 * `[PGP.122.24]` — El diálogo que corrige el proyecto de una solicitud que no llegó a Kepler (el caso: dos vales de CEDIS
 * firmados con presupuestos de 2025, 2026-12-08). Lo que cuida: que el renglón frenado abra con la propuesta medida (y
 * nunca con algo que el selector no ofrece), que no se mande sin proyecto en cada renglón, que viaje SÓLO lo que cambió,
 * que el error del servidor se diga con su texto, y que «Cancelar» con un cambio pregunte antes de tirarlo.
 * Datos sintéticos (repo público).
 */
const CATALOGO: ProyectosParaCorregir = {
  sucursal: '00', fecha_solicitud: '2026-12-04', departamentos: [{ codigo: '1-01-44-00', nombre: 'DEPTO DEMO' }],
  proyectos: [
    { codigo: '1-44-25-12', nombre: 'PRESUPUESTO DIC DEMO', de_otro_ano: 'Es el presupuesto de 2025: elige uno de 2026' },
    { codigo: '1-44-26-02', nombre: 'PRESUPUESTO FEB DEMO' },
    { codigo: '1-02-30-00', nombre: 'FIJO DEMO' },
  ],
};

const REN = (over: Partial<DetalleDeLaSolicitud['renglones'][number]> = {}): DetalleDeLaSolicitud['renglones'][number] => ({
  linea: 1, concepto: '240', nombre: 'CONCEPTO DEMO', cuenta: '602-008', proyecto: '1-02-30-00', departamento: '1-01-44-00', importe: 100, ...over,
});
const DETALLE = (renglones = [REN(), REN({ linea: 2, proyecto: '1-44-25-12', importe: 2500,
  proyecto_de_otro_ano: 'el proyecto 1-44-25-12 es de 2025 y la solicitud de 2026',
  proyecto_sugerido: { codigo: '1-44-26-02', nombre: 'PRESUPUESTO FEB DEMO', usos: 44, de: 47 } })]): DetalleDeLaSolicitud => ({
  id: 'v1', sucursal: '00', acreedor: { clave: 'GZ001', nombre: 'ACREEDOR DEMO' }, renglones, iva: 416, total: 3016,
  documento: { tipo: 'ticket', folio: '1', fecha: '2026-12-03', uuid: null }, fecha_solicitud: '2026-12-04',
});
const VALE = { id: 'v1', folio_solicitud: null, sucursal: '00', proveedor: 'PROVEEDOR DEMO', importe: 3016,
  nace_en_la_suite: { status: 'rejected_by_kepler', nota: 'Renglón 2: el proyecto 1-44-25-12 es de 2025', siguiente: null, intentos: 1 } } as unknown as ValeEsperaKepler;

describe('[PGP.122.24] opcionesDeProyecto y propuestaInicial', () => {
  it('lo de otro año va al final, deshabilitado y con su motivo', () => {
    const o = opcionesDeProyecto(CATALOGO);
    expect(o.map((x) => x.codigo)).toEqual(['1-44-26-02', '1-02-30-00', '1-44-25-12']);
    expect(o[2]).toMatchObject({ bloqueado: true, motivo: 'Es el presupuesto de 2025: elige uno de 2026' });
    expect(o[0]).toMatchObject({ bloqueado: false, motivo: null, etiqueta: 'PRESUPUESTO FEB DEMO · 1-44-26-02' });
  });
  it('el renglón frenado abre con la propuesta; los demás, con el suyo', () => {
    expect(propuestaInicial(DETALLE().renglones, opcionesDeProyecto(CATALOGO))).toEqual({ 1: '1-02-30-00', 2: '1-44-26-02' });
  });
  it('el proyecto que el renglón ya trae y la sucursal ya no tiene se agrega deshabilitado, para que el selector lo pinte', () => {
    const o = opcionesDeProyecto(CATALOGO, ['1-02-30-00', '1-77-26-01']);
    expect(o.at(-1)).toEqual({ codigo: '1-77-26-01', etiqueta: '1-77-26-01', motivo: 'Ya no está en el catálogo de esta sucursal', bloqueado: true });
    expect(o.filter((x) => x.codigo === '1-02-30-00')).toHaveLength(1);
    expect(opcionesDeProyecto(null, ['1-77-26-01'])).toEqual([]);
    expect(propuestaInicial([REN({ proyecto: '1-77-26-01' })], o)).toEqual({ 1: '1-77-26-01' });
  });
  it('⛔ NEGATIVA — nunca se propone lo que el selector no deja elegir (una propuesta de otro año o que la base ya no tiene)', () => {
    const r = REN({ linea: 2, proyecto: '1-44-25-12', proyecto_de_otro_ano: 'x', proyecto_sugerido: { codigo: '1-44-25-12', nombre: null, usos: 3, de: 3 } });
    expect(propuestaInicial([r], opcionesDeProyecto(CATALOGO))).toEqual({ 2: null });
    expect(propuestaInicial([{ ...r, proyecto_sugerido: { codigo: '9-99-26-01', nombre: null, usos: 1, de: 1 } }], opcionesDeProyecto(CATALOGO))).toEqual({ 2: null });
  });
});

describe('[PGP.122.24] CorregirProyectoDialogComponent', () => {
  let c: CorregirProyectoDialogComponent;
  let fix: ReturnType<typeof TestBed.createComponent<CorregirProyectoDialogComponent>>;
  let svc: { detalle: ReturnType<typeof vi.fn>; proyectosParaCorregir: ReturnType<typeof vi.fn>; corregirProyecto: ReturnType<typeof vi.fn> };
  let hechos: ProyectoCorregido[];

  const montar = (detalle = DETALLE()) => {
    svc.detalle.mockReturnValue(of(detalle));
    fix = TestBed.createComponent(CorregirProyectoDialogComponent);
    c = fix.componentInstance;
    hechos = [];
    c.hecho.subscribe((e) => hechos.push(e));
    fix.componentRef.setInput('vale', VALE);
    fix.componentRef.setInput('open', true);
    fix.detectChanges();
  };

  beforeEach(async () => {
    svc = {
      detalle: vi.fn(() => of(DETALLE())),
      proyectosParaCorregir: vi.fn(() => of(CATALOGO)),
      corregirProyecto: vi.fn(() => of({ id: 'v1', cambios: [{ renglon: 2, antes: '1-44-25-12', despues: '1-44-26-02' }],
        kepler: { id: 'v1', status: 'written', folio: '0000123', nota: null, intentos: 2, siguiente: null } })),
    };
    await TestBed.configureTestingModule({
      imports: [CorregirProyectoDialogComponent],
      providers: [{ provide: SolicitudGastoService, useValue: svc }],
    }).compileComponents();
  });

  it('al abrir lee el detalle y los proyectos de ESA solicitud (no el catálogo de quien pide), y propone el presupuesto medido', () => {
    montar();
    expect(svc.detalle).toHaveBeenCalledWith('v1');
    expect(svc.proyectosParaCorregir).toHaveBeenCalledWith('v1');
    expect(c.rotulo()).toBe('Corregir y enviar a Kepler');
    expect(c.elegido()).toEqual({ 1: '1-02-30-00', 2: '1-44-26-02' });
    expect(c.falta()).toBeNull();
    const txt = (fix.nativeElement as HTMLElement).ownerDocument.body.textContent ?? '';
    expect(txt).toContain('El proyecto 1-44-25-12 es de 2025 y la solicitud de 2026');
    expect(txt).toContain('lo usa este departamento en 44 de 47 renglones de sus solicitudes en Kepler, en los últimos 90 días');
    expect(txt).toContain('$2,500.00 sin IVA');
  });

  it('⭐ manda SÓLO lo que cambió y avisa a la página con lo que contestó el servidor', () => {
    montar();
    c.enviar();
    expect(svc.corregirProyecto).toHaveBeenCalledWith('v1', { cambios: [{ renglon: 2, proyecto: '1-44-26-02' }] });
    expect(hechos).toHaveLength(1);
    expect(hechos[0].kepler?.status).toBe('written');
    expect(c.open()).toBe(false);
  });

  it('⛔ NEGATIVA — sin propuesta, el renglón frenado pide su proyecto y no se manda nada', () => {
    const d = DETALLE();
    d.renglones[1].proyecto_sugerido = null;
    montar(d);
    expect(c.falta()).toBe('el proyecto del renglón 2');
    expect(c.rotulo()).toBe('Falta: el proyecto del renglón 2');
    c.enviar();
    expect(svc.corregirProyecto).not.toHaveBeenCalled();
    c.elegir(2, '1-02-30-00');
    expect(c.falta()).toBeNull();
  });

  it('⛔ sin cambios no hay nada que mandar', () => {
    montar(DETALLE([REN()]));
    expect(c.falta()).toBe('cambiar un proyecto');
  });

  it('el error del servidor se dice con su texto, y el diálogo sigue abierto', () => {
    montar();
    svc.corregirProyecto.mockReturnValue(throwError(() => ({ status: 409, error: { message: 'Kepler ya tiene esta solicitud: su proyecto se cambia en Kepler' } })));
    c.enviar();
    expect(c.error()).toBe('Kepler ya tiene esta solicitud: su proyecto se cambia en Kepler');
    expect(c.open()).toBe(true);
    expect(hechos).toHaveLength(0);
  });

  it('mientras carga, el botón dice «Cargando…» (no «Falta: la solicitud»), y el renglón frenado lleva su motivo al lector', () => {
    const pendiente = new Subject<ProyectosParaCorregir>();
    svc.proyectosParaCorregir.mockReturnValue(pendiente);
    montar();
    expect(c.rotulo()).toBe('Cargando…');
    pendiente.next(CATALOGO);
    pendiente.complete();
    fix.detectChanges();
    const doc = (fix.nativeElement as HTMLElement).ownerDocument;
    expect(doc.querySelector('[aria-labelledby="cp-ren-2"]')?.getAttribute('aria-describedby')).toBe('cp-mal-2 cp-evid-2');
    expect(doc.querySelector('[aria-labelledby="cp-ren-1"]')?.hasAttribute('aria-describedby')).toBe(false);
    expect(doc.getElementById('cp-mal-2')?.textContent).toContain('es de 2025');
  });

  it('si no se pudo leer la solicitud, lo dice y no deja mandar', () => {
    svc.proyectosParaCorregir.mockReturnValue(throwError(() => ({ status: 0 })));
    montar();
    expect(c.errorCarga()).toMatch(/No hubo respuesta del servidor al leer la solicitud/);
    expect(c.falta()).toBe('la solicitud');
    expect(c.rotulo()).toBe('Falta: la solicitud');
  });

  it('«Cancelar» con un cambio pregunta; sin cambios, cierra', () => {
    montar();
    c.pedirCerrar();
    expect(c.open()).toBe(false);
    montar();
    c.elegir(2, '1-02-30-00');
    c.pedirCerrar();
    expect(c.confirmClose()).toBe(true);
    expect(c.open()).toBe(true);
  });
});
