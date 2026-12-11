import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LOCALE_ID } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { FinanzasAprobacionGastosComponent } from './finanzas-aprobacion-gastos.component';
import type { ExpedienteAtrasado, ExpedienteDelDia, GastosDelDia, RespuestaEsperanKepler, ResultadoBusquedaGastos, ValeEsperaKepler } from '../comprobaciones.service';
import type { ComprobacionEnLaCola } from '@megadulces/contracts';
import type { CancelacionEnLista, CancelacionesDeSolicitudes } from '@megadulces/contracts';
import { AuthService, type JwtPayload } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { BuscadorGastosEstado } from '../components/buscador-gastos.estado';
import { MessageService } from 'primeng/api';
import { ActivatedRoute, convertToParamMap } from '@angular/router';

/**
 * `[GX.20]` Candado de la pantalla de **Aprobación de gastos**.
 *
 * Además de comprobar el comportamiento, **compila el template**: `tsc` no mira adentro de
 * una plantilla de Angular, y montar el componente es la única compuerta de este lado.
 *
 * Lo que cuida de fondo es lo que haría desaparecer trabajo o mostrar un número equivocado:
 * que una pestaña no se trague expedientes de otra, que «Todos» no esconda un estado que no
 * conocemos, que el día no se corra por zona horaria, y que un error no se lea como «no hay
 * nada que aprobar».
 */

const F = (over: Partial<ExpedienteDelDia> = {}): ExpedienteDelDia => ({
  id: over.id ?? Math.random().toString(36).slice(2),
  folio_solicitud: '0009678',
  sucursal: '00',
  fecha_gasto: '2026-09-25',
  created_at: '2026-09-25',
  created_hora: '09:41',
  importe: 100,
  departamento: 'LOGISTICA',
  solicitante: 'LEONARDO CAZARES',
  concepto: 'Casetas ruta norte',
  proveedor: 'CAPUFE',
  clasificacion: 'fiscal',
  forma_pago: 'efectivo',
  forma_pago_detalle: 'caja chica',
  comentarios: null,
  created_by: 'maria.tesoreria',
  status: 'recibida',
  etapa: 'entrada',
  motivo_rechazo: null,
  revision_nota: null,
  validated_by: null,
  validated_at: null,
  requiere_evidencia: true,
  tiene_evidencia: false,
  evidencia_en_vivo: true,
  files: [{ role: 'comprobante_1', url: 'https://ejemplo/x.jpg', kind: 'image' }],
  ...over,
});

/** `[GX.88]` Un vale de OTRO día que sigue abierto. Por omisión, aprobado esperando su evidencia. */
const A = (over: Partial<ExpedienteAtrasado> = {}): ExpedienteAtrasado => ({
  ...F({ status: 'aprobada', etapa: 'aprobados', importe: 300, created_at: '2026-09-20', tiene_evidencia: false }),
  dias_atraso: 5,
  falta: { texto: 'Aprobado: espera que quien lo levantó suba la evidencia.', toca: 'levanto' },
  ...over,
} as ExpedienteAtrasado);

/** [PGP.122.23] La lista de cancelaciones, vacía, y una pedida. */
const SIN_CANCELACIONES = (): CancelacionesDeSolicitudes => ({ por_autorizar: [], decididas: [], sin_aprobar: [], dias: 30 });
const PEDIDA = (over: Partial<CancelacionEnLista> = {}): CancelacionEnLista => ({
  id: 'c1', proof_id: 'p1', folio_solicitud: '0000635', sucursal: '05', proveedor: 'GASOLINERA', importe: 1160, pidio: 'Ana Pérez',
  motivo: 'El viaje se canceló', pedida_at: '2026-12-08T16:00:00Z', status_vale: 'validada',
  plan: { accion: 'cancelar_en_kepler', folio: '0000635' }, decidida_por: null, decidida_at: null, estado: 'pending_approval', nota: null, ...over,
});

const DIA = (over: Partial<GastosDelDia> = {}): GastosDelDia => ({
  fecha: '2026-09-25',
  es_hoy: true,
  hoy: '2026-09-25',
  fecha_pedida: null,
  total: 4,
  monto_total: 185,
  etapas: {
    entrada: { n: 2, monto: 150 },
    aprobados: { n: 1, monto: 10 },
    rechazados: { n: 1, monto: 25 },
    sin_etapa: { n: 0, monto: 0 },
  },
  filas: [
    F({ id: 'a1', status: 'recibida', etapa: 'entrada', importe: 100, departamento: 'LOGISTICA' }),
    F({ id: 'a2', status: 'recibida', etapa: 'entrada', importe: 50, departamento: 'SISTEMAS' }),
    F({ id: 'c1', status: 'validada', etapa: 'aprobados', importe: 10, validated_by: 'maria', tiene_evidencia: true }),
    F({ id: 'r1', status: 'rechazada', etapa: 'rechazados', importe: 25, motivo_rechazo: 'falta el ticket' }),
  ],
  entrada: {
    total: 2, monto_total: 150,
    por_fecha: [{ clave: '2026-09-25', etiqueta: '2026-09-25', n: 2, monto: 150, ids: ['a1', 'a2'] }],
    por_departamento: [
      { clave: 'LOGISTICA', etiqueta: 'LOGISTICA', origen: 'capturado', n: 1, monto: 100, ids: ['a1'] },
      { clave: 'SISTEMAS', etiqueta: 'SISTEMAS', origen: 'capturado', n: 1, monto: 50, ids: ['a2'] },
    ],
  },
  entrada_truncada: false,
  atrasados: [A({ id: 'e1', status: 'aprobada', etapa: 'aprobados', importe: 300, tiene_evidencia: false })],
  atrasados_total: { n: 1, monto: 300 },
  atrasados_truncada: false,
  ...over,
});

/** `GET /finance/expenses/proofs/:id` — el detalle del vale, con sus archivos re-firmados. */
const RUTAS_NO_DETALLE = new Set(['del-dia', 'esperan-kepler', 'kepler-autorizacion', 'pendientes', 'buscar']);
const esDetalle = (r: { method: string; url: string }): boolean => {
  const m = /\/finance\/expenses\/proofs\/([^/?]+)$/.exec(r.url);
  return r.method === 'GET' && !!m && !RUTAS_NO_DETALLE.has(m[1]);
};

describe('FinanzasAprobacionGastosComponent', () => {
  let fix: ComponentFixture<FinanzasAprobacionGastosComponent>;
  let c: FinanzasAprobacionGastosComponent;
  let http: HttpTestingController;

  /**
   * Montar dispara DOS viajes: el día y las reaperturas que le toca decidir a quien mira
   * (`[GX.29]`). Van separados a propósito — el día es de HOY y las reaperturas de
   * cualquier fecha — así que la prueba responde los dos.
   */
  const montar = (d: GastosDelDia | null = DIA(), reap: unknown[] = []) => {
    fix = TestBed.createComponent(FinanzasAprobacionGastosComponent);
    c = fix.componentInstance;
    const req = http.expectOne((r) => r.url.includes('/finance/expenses/proofs/del-dia'));
    if (d) req.flush(d); else req.flush('boom', { status: 500, statusText: 'Server Error' });
    http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush(reap);
    fix.detectChanges();
    return req;
  };

  // El locale va como en `app.config.ts`. Sin esto el pipe de fecha corre en `en-US` y la
  // prueba comprobaria «Friday 25 de September» -- que no es lo que nadie ve en pantalla.
  beforeAll(() => registerLocaleData(localeEsMx));

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [FinanzasAprobacionGastosComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: LOCALE_ID, useValue: 'es-MX' }, BuscadorGastosEstado],
    });
    http = TestBed.inject(HttpTestingController);
  });

  // `[GX.96]` La cola de Kepler se pide al cargar, en su propio viaje. Las pruebas que no la miran
  // la contestan vacía aquí; las que sí, la contestan ellas (y aquí ya no queda nada pendiente).
  // `[PGP.79]` Cada carga del día pide también la solicitud de Kepler de sus vales, en su propio
  // viaje. Las pruebas que no son de Kepler no la responden: se vacía aquí, antes del verify.
  afterEach(() => {
    http.match((r) => r.url.includes('/esperan-kepler')).forEach((r) => { if (!r.cancelled) r.flush({ vales: [], truncado: false, medido: true }); });
    for (const r of http.match((x) => x.url.includes('/kepler-autorizacion'))) r.flush({});
    // Abrir un vale que no vino en la lista (o de hace rato) vuelve a pedir sus archivos firmados.
    for (const r of http.match(esDetalle)) if (!r.cancelled) r.flush({});
    // [PGP.122.6] Dónde se puede cancelar la solicitud capturada en Kepler: se pide una vez al cargar.
    for (const r of http.match((x) => x.url.endsWith('/finance/expenses/solicitudes/cancelacion'))) if (!r.cancelled) r.flush({ sucursales: [] });
    // [PGP.123] G-AUD.16: el panel de un vale validado que no viene de la cola pide su gasto (X-A-10) él mismo.
    for (const r of http.match((x) => x.url.endsWith('/gasto-kepler'))) if (!r.cancelled) r.flush(null);
    // [PGP.122.23] Las cancelaciones de solicitudes van en su propio viaje al cargar: las que no las miran, vacías.
    for (const r of http.match((x) => x.url.endsWith('/finance/expenses/cancelaciones'))) if (!r.cancelled) r.flush(SIN_CANCELACIONES());
    http.verify();
  });

  it('monta y arranca en la bandeja de hoy', () => {
    montar();
    expect(c.pestana()).toBe('entrada');
    expect(fix.nativeElement.textContent).toContain('Aprobación de gastos');
    // `[GX.105]` Las listas viven en una lista desplegable: sus opciones son `tabs`.
    const tabs = c.tabs.map((t) => t.label);
    // `[GX.60]` Lo aprobado y lo rechazado DESAPARECEN de esta pantalla (se mudaron al
    // Expediente). `[GX.88]` Se suma «Atrasados»: lo de días anteriores que sigue abierto.
    // `[PGP.123]` G.UI.1c: «Canceladas en Kepler», su propia lista (pedido de Francisco, 2026-11-16).
    // [PGP.122.23] «Solicitudes · cancelaciones» (pedido de Francisco, 2026-12-08).
    expect(tabs).toEqual(['Bandeja de hoy', 'Atrasados', 'Esperan a Kepler', 'Canceladas en Kepler', 'Solicitudes · cancelaciones']);
  });

  /**
   * `[PGP.122]` El `aria-label` del renglón reemplaza todo su contenido: la solicitud nacida en la Suite (sin folio
   * hasta escribirse en Kepler) se anunciaba «Ver el vale null» — medido con Playwright el 2026-11-18
   * (`e2e/solicitud-gasto`, rojo contra el frontend de entonces).
   */
  /**
   * `[PGP.122.6]` «Cancelar en Kepler…» de una solicitud CAPTURADA en Kepler va por su sucursal y folio (no por el vale,
   * que no la escribió); la que nació en la Suite va por el camino que la REGISTRA (`[PGP.122.23]` DS76: sale en
   * «Solicitudes · cancelaciones» y se le avisa a quien la pidió). Si Kepler no la deja, se dice y se queda en pantalla.
   */
  it('[PGP.122.6] cancelar la capturada en Kepler va por sucursal y folio; la de la Suite, por el camino que la registra', () => {
    montar();
    const add = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
    const vk = F({ id: 'vk', sucursal: '05', folio_solicitud: '0000077', status: 'validada' });
    c.abrir(vk);
    http.match((x) => x.url.includes('/kepler-autorizacion')).forEach((r) => r.flush({ vk: { estado: 'A', solicitud: 'XA1501-0000077', suite: null } }));
    c.cancelarKepler({ id: 'vk', motivo: 'Se pidió dos veces' });
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/solicitudes/kepler/05/0000077/cancelar'));
    expect(req.request.body).toEqual({ motivo: 'Se pidió dos veces' });
    req.flush({ sucursal: '05', folio: '0000077', estado: 'rechazada', rechazo: 'Ya tiene el gasto 0000700 en Kepler', vales_cerrados: 0 });
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'error', sticky: true, detail: expect.stringContaining('0000700') }));
    expect(c.abierto()?.id).toBe('vk'); // no se cierra: hay algo que resolver
    c.cancelarKepler({ id: 'vk', motivo: 'Se pidió dos veces' });
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/kepler/05/0000077/cancelar'))
      .flush({ sucursal: '05', folio: '0000077', estado: 'cancelada', rechazo: null, vales_cerrados: 1 });
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'info', summary: 'Cancelada en Kepler', detail: expect.stringContaining('el vale quedó rechazado') }));
    expect(c.abierto()).toBeNull();
    http.match((r) => r.url.includes('/finance/expenses/proofs/del-dia')).forEach((r) => r.flush(DIA()));
    http.match((r) => r.url.includes('/reaperturas/pendientes')).forEach((r) => r.flush([]));
    // [PGP.122.23] DS76: la que nació en la Suite, por el camino que la registra y avisa (la F3 va adentro).
    const vs = F({ id: 'vs', sucursal: '05', folio_solicitud: '0000091', status: 'validada' });
    c.abrir(vs);
    http.match((x) => x.url.includes('/kepler-autorizacion')).forEach((r) => r.flush({ vs: { estado: 'A', solicitud: 'XA1501-0000091', suite: null, nace_en_la_suite: { status: 'seen_in_ods', nota: null, siguiente: null, intentos: 1 } } }));
    c.cancelarKepler({ id: 'vs', motivo: 'Prueba del canario' });
    expect(http.match((r) => r.url.includes('/cancelar-en-kepler'))).toEqual([]);
    const des = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/cancelaciones/desde-aprobacion'));
    expect(des.request.body).toEqual({ proof_id: 'vs', motivo: 'Prueba del canario' });
    des.flush({ id: 'c9', proof_id: 'vs', estado: 'executed', resultado: 'Cancelada en Kepler, folio 0000091' });
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'info', summary: 'Solicitud cancelada', detail: expect.stringContaining('le avisamos a quien la pidió') }));
    expect(c.abierto()).toBeNull();
    http.match((r) => r.url.includes('/finance/expenses/proofs/del-dia')).forEach((r) => r.flush(DIA()));
    http.match((r) => r.url.includes('/reaperturas/pendientes')).forEach((r) => r.flush([]));
  });

  it('[PGP.122] el renglón se anuncia con el folio que se ve, y sin folio dice de quién y cuánto (nunca «null»)', () => {
    montar();
    expect(c.etiquetaDelVale({ folio_solicitud: '0000083', proveedor: 'Plomería Prueba', importe: 116 })).toBe('Ver el vale XA1501-0000083');
    const sinFolio = c.etiquetaDelVale({ folio_solicitud: null as unknown as string, proveedor: 'Plomería Prueba', importe: 116 });
    expect(sinFolio).toBe('Ver el vale sin folio de Plomería Prueba por $116.00');
    expect(c.etiquetaDelVale({ folio_solicitud: '', proveedor: null, importe: 50 })).toBe('Ver el vale sin folio por $50.00');
    for (const el of Array.from(fix.nativeElement.querySelectorAll('article.ap-item')) as HTMLElement[]) {
      expect(el.getAttribute('aria-label')).not.toMatch(/null|undefined/);
    }
  });

  describe('[GX.88] las dos pestañas: hoy y atrasados', () => {
    it('cada pestaña cuenta lo suyo', () => {
      montar();
      expect(c.conteo('entrada')).toEqual({ n: 2, monto: 150 });
      expect(c.conteo('atrasados')).toEqual({ n: 1, monto: 300 });
    });

    it('la bandeja sólo muestra lo de HOY que espera decisión', () => {
      montar();
      // c1 (validada) y r1 (rechazada) son de hoy pero ya se decidieron: no son trabajo.
      expect(c.visibles().map((f) => f.id)).toEqual(['a1', 'a2']);
    });

    it('Atrasados muestra lo de otros días, en el orden del servidor', () => {
      montar(DIA({
        atrasados: [
          A({ id: 'viejo', created_at: '2026-08-25', dias_atraso: 31 }),
          A({ id: 'menos', created_at: '2026-09-24', dias_atraso: 1 }),
        ],
        atrasados_total: { n: 2, monto: 600 },
      }));
      c.verPestana('atrasados');
      // El servidor ya los manda del más viejo al más nuevo: la pantalla no los reordena.
      expect(c.visibles().map((f) => f.id)).toEqual(['viejo', 'menos']);
    });

    /**
     * ⛔ El contador de Atrasados es el TOTAL real, no los renglones que llegaron. Si la lista se
     * cortó, contar renglones diría menos de lo que hay — y lo que no se cuenta no se atiende.
     */
    it('⛔ el contador de Atrasados es el total, aunque la lista venga cortada', () => {
      montar(DIA({ atrasados: [A({ id: 'x' })], atrasados_total: { n: 7, monto: 2100 }, atrasados_truncada: true }));
      expect(c.conteo('atrasados')).toEqual({ n: 7, monto: 2100 });
      c.verPestana('atrasados');
      fix.detectChanges();
      expect(fix.nativeElement.textContent).toContain('Se muestran 1 de 7 atrasados');
    });

    /**
     * ⛔ Un estado que el servidor no reconoció cae en `sin_etapa`. Tiene que seguir existiendo:
     * entra por la bandeja, contado y marcado.
     */
    it('un estado desconocido no desaparece: entra por la bandeja, y marcado', () => {
      montar(DIA({
        total: 1, monto_total: 7,
        etapas: { entrada: { n: 0, monto: 0 }, aprobados: { n: 0, monto: 0 }, rechazados: { n: 0, monto: 0 }, sin_etapa: { n: 1, monto: 7 } },
        filas: [F({ id: 'raro', status: 'pagada', etapa: 'sin_etapa', importe: 7 })],
        entrada: { total: 0, monto_total: 0, por_fecha: [], por_departamento: [] },
      }));
      expect(c.visibles().map((f) => f.id)).toEqual(['raro']);
      // Y se CUENTA: si no, el renglón estaría en la lista y el contador diría 0.
      expect(c.conteo('entrada')).toEqual({ n: 1, monto: 7 });
      expect(fix.nativeElement.textContent).toContain('estado desconocido');
    });

    /** ⛔ Un estado desconocido NO ofrece botones: no se sabe qué se le puede hacer. */
    it('un estado desconocido no ofrece acciones', () => {
      montar(DIA({
        total: 1, monto_total: 7,
        etapas: { entrada: { n: 0, monto: 0 }, aprobados: { n: 0, monto: 0 }, rechazados: { n: 0, monto: 0 }, sin_etapa: { n: 1, monto: 7 } },
        filas: [F({ id: 'raro', status: 'pagada', etapa: 'sin_etapa', importe: 7 })],
        entrada: { total: 0, monto_total: 0, por_fecha: [], por_departamento: [] },
      }));
      expect(c.accionesDe(c.visibles()[0])).toEqual([]);
      c.abrir(c.visibles()[0]);
      fix.detectChanges();
      expect(fix.nativeElement.textContent).toContain('no hay nada que decidir');
    });
  });

  describe('el filtro por departamento', () => {
    it('recorta la lista de lo que se firma', () => {
      montar();
      c.grupo.set('LOGISTICA');
      expect(c.visibles().map((f) => f.id)).toEqual(['a1']);
    });

    /** Arrastrarlo a Atrasados dejaría la lista recortada sin que se vea por qué. */
    it('se suelta al cambiar de pestaña', () => {
      montar();
      c.grupo.set('LOGISTICA');
      c.verPestana('atrasados');
      expect(c.grupo()).toBeNull();
      expect(c.visibles().map((f) => f.id)).toEqual(['e1']);
    });

    it('un grupo que ya no existe no vacía la lista', () => {
      montar();
      c.grupo.set('FANTASMA');
      expect(c.visibles().map((f) => f.id)).toEqual(['a1', 'a2']);
    });
  });

  /**
   * La barra de navegación de días se retiró por pedido del usuario (2026-09-25). `[GX.88]` no
   * la devuelve: lo de otros días se ve en Atrasados, sin tener que adivinar en qué día hay trabajo.
   */
  describe('la pantalla no ofrece controles de día', () => {
    it('no hay controles para cambiar de día', () => {
      montar();
      const html = fix.nativeElement.innerHTML as string;
      expect(html).not.toContain('ap-rail');
      expect(html).not.toContain('type="date"');
      expect(fix.nativeElement.querySelectorAll('input[type=date]').length).toBe(0);
    });

    /** ⛔ NEGATIVA de `[GX.67]`: el encabezado no vuelve a anunciar un día con nombre. */
    it('⛔ el encabezado no nombra un día: dice los dos alcances', () => {
      montar();
      const txt = fix.nativeElement.textContent as string;
      expect(txt).not.toContain('viernes 25 de septiembre');
      expect(txt).not.toContain('Los levantamientos del');
    });

    it('sólo pide hoy: nunca manda fecha', () => {
      const req = montar();
      expect(req.request.params.has('fecha')).toBe(false);
    });
  });

  /**
   * `[GX.88]` **Lo de días pasados vive en Atrasados.**
   *
   * Pedido del usuario (2026-10-30): *«un apartado en aprobar en donde estén los atrasados en
   * orden, que te diga cuáles son los que se quedaron atrasados»*. Antes (`[GX.67]`) sólo lo
   * SIN FIRMAR de otro día entraba a la bandeja, mezclado con lo de hoy; lo ya aprobado o con el
   * comprobante por revisar no aparecía en ningún lado (medido en prod: 5 vales, $78,804.91).
   */
  describe('[GX.88] los atrasados', () => {
    const CON_VIEJOS = () => DIA({
      hoy: '2026-09-25',
      etapas: { entrada: { n: 1, monto: 100 }, aprobados: { n: 0, monto: 0 },
        rechazados: { n: 0, monto: 0 }, sin_etapa: { n: 0, monto: 0 } },
      filas: [F({ id: 'hoy1', importe: 100, created_at: '2026-09-25', folio_solicitud: 'DEHOY' })],
      entrada: { total: 1, monto_total: 100, por_fecha: [], por_departamento: [] },
      atrasados: [
        A({ id: 'viejo1', status: 'recibida', etapa: 'entrada', importe: 50, created_at: '2026-07-01', folio_solicitud: 'DEJULIO',
          dias_atraso: 86, falta: { texto: 'Falta firmarlo: aprobarlo o rechazarlo.', toca: 'aprueba' } }),
        A({ id: 'prov1', status: 'aprobada', provisional: true, importe: 300, created_at: '2026-09-24', folio_solicitud: 'PROV',
          dias_atraso: 1, falta: { texto: 'Se aprobó como provisional: falta el comprobante definitivo para cerrarlo.', toca: 'levanto' } }),
      ],
      atrasados_total: { n: 2, monto: 350 },
    });

    it('lo de otro día NO se mezcla con la bandeja de hoy', () => {
      montar(CON_VIEJOS());
      expect(c.visibles().map((f) => f.id)).toEqual(['hoy1']);
      expect(fix.nativeElement.textContent).not.toContain('DEJULIO');
    });

    /** ⭐ El candado central: el vale de julio se VE en Atrasados y se puede abrir para decidirlo. */
    it('⭐ aparece en Atrasados y se puede ABRIR para firmarlo', () => {
      montar(CON_VIEJOS());
      c.verPestana('atrasados');
      fix.detectChanges();
      expect(fix.nativeElement.textContent).toContain('DEJULIO');
      (fix.nativeElement.querySelector('.ap-item') as HTMLElement).click();
      fix.detectChanges();
      expect(c.abierto()?.id).toBe('viejo1');
      expect(c.accionesDe(c.abierto())).toEqual(['aprobar', 'rechazar']);
    });

    /** El aprobado de otro día también: es lo que antes no aparecía en ningún lado. */
    it('⭐ el aprobado provisional de otro día se ve y ofrece darlo por comprobado', () => {
      montar(CON_VIEJOS());
      c.verPestana('atrasados');
      const prov = c.visibles().find((f) => f.id === 'prov1');
      expect(prov).toBeDefined();
      expect(c.accionesDe(prov ?? null)).toEqual(['comprobar', 'rechazar']);
    });

    it('cada atrasado dice cuántos días lleva, qué le falta y a quién le toca', () => {
      montar(CON_VIEJOS());
      c.verPestana('atrasados');
      fix.detectChanges();
      const filas = [...fix.nativeElement.querySelectorAll('.ap-atraso')].map((e: Element) => e.textContent?.replace(/\s+/g, ' ').trim());
      expect(filas[0]).toContain('86 días');
      expect(filas[0]).toContain('Falta firmarlo');
      expect(filas[0]).toContain('te toca');
      expect(filas[1]).toContain('1 día');
      expect(filas[1]).toContain('espera a quien lo levantó');
    });

    it('los días se dicen en palabras, y una fecha ilegible no se pinta como 0', () => {
      montar();
      expect(c.diasTexto(0)).toBe('hoy');
      expect(c.diasTexto(1)).toBe('1 día');
      expect(c.diasTexto(18)).toBe('18 días');
      expect(c.diasTexto(null)).toBe('sin fecha');
    });

    it('el renglón viejo muestra su día de captura; el de hoy no', () => {
      montar(CON_VIEJOS());
      expect(fix.nativeElement.querySelectorAll('.ap-dia-chip').length).toBe(0); // bandeja: sólo hoy
      c.verPestana('atrasados');
      fix.detectChanges();
      const chips = Array.from(fix.nativeElement.querySelectorAll('.ap-dia-chip')) as HTMLElement[];
      expect(chips.map((x) => x.textContent?.trim())).toEqual(['01/07/26', '24/09/26']);
    });

    /** ⛔ `hoy` sale del SERVIDOR. Con el reloj del navegador, otra zona marca mal los días. */
    it('«hoy» lo decide el servidor, no el navegador', () => {
      montar(CON_VIEJOS());
      expect(c.hoy()).toBe('2026-09-25');
      montar(DIA({ hoy: '2026-01-02', filas: [], etapas: { entrada: { n: 0, monto: 0 },
        aprobados: { n: 0, monto: 0 }, rechazados: { n: 0, monto: 0 }, sin_etapa: { n: 0, monto: 0 } } }));
      expect(c.hoy()).toBe('2026-01-02');
    });

    it('[GX.105] sin subtítulo: los dos alcances los dicen los nombres de las listas', () => {
      montar(CON_VIEJOS());
      expect(fix.nativeElement.querySelector('.surf-page-sub')).toBeNull();
      const nombres = c.tabs.map((t) => t.label);
      expect(nombres).toContain('Bandeja de hoy');
      expect(nombres).toContain('Atrasados');
    });

    it('sin atrasados, la pestaña lo dice con todas las letras', () => {
      montar(DIA({ atrasados: [], atrasados_total: { n: 0, monto: 0 } }));
      c.verPestana('atrasados');
      fix.detectChanges();
      expect(fix.nativeElement.textContent).toContain('No se quedó nada atrasado');
    });

    /**
     * ⛔ Medido en local el 2026-10-30: la view nueva contra una API sin actualizar. La respuesta
     * no trae `atrasados` y la plantilla tronaba al leer `atrasados_total.n`: Angular dejaba de
     * responder y «los clics no funcionaban». Lo mismo pasaría en prod si la view sale antes que la
     * API. La pantalla no truena, y tampoco dice «no hay»: dice que no se midió.
     */
    it('⛔ con una API vieja (sin atrasados) no truena: los declara sin medir, nunca 0', async () => {
      const vieja = DIA() as unknown as Record<string, unknown>;
      delete vieja['atrasados']; delete vieja['atrasados_total']; delete vieja['atrasados_truncada'];
      montar(vieja as unknown as GastosDelDia);
      expect(c.atrasadosMedidos()).toBe(false);
      c.verPestana('atrasados');
      fix.detectChanges();
      // `[GX.105]` La lista desplegable dice «sin medir»; su ngModel escribe en el ciclo siguiente.
      await fix.whenStable();
      fix.detectChanges();
      const txt = fix.nativeElement.textContent as string;
      expect(txt).toContain('no se puede saber si hay');
      expect(txt).not.toContain('No se quedó nada atrasado');
      expect(txt).toContain('sin medir');
      // Y la pantalla sigue viva: el clic en un renglón de la bandeja abre el vale.
      c.verPestana('entrada');
      fix.detectChanges();
      (fix.nativeElement.querySelector('.ap-item') as HTMLElement).click();
      fix.detectChanges();
      expect(c.abierto()?.id).toBe('a1');
    });
  });

  describe('lo que la pantalla no puede callar', () => {
    /**
     * ⛔ La bandeja de hoy vacía NO puede leerse como «no hay nada pendiente»: si hay atrasados,
     * se dice dónde están.
     */
    it('⛔ hoy vacío con atrasados: dice que lo anterior está en Atrasados', () => {
      montar(DIA({
        total: 0, monto_total: 0, filas: [],
        etapas: { entrada: { n: 0, monto: 0 }, aprobados: { n: 0, monto: 0 }, rechazados: { n: 0, monto: 0 }, sin_etapa: { n: 0, monto: 0 } },
        entrada: { total: 0, monto_total: 0, por_fecha: [], por_departamento: [] },
        atrasados: [A({ id: 'x' })], atrasados_total: { n: 1, monto: 300 },
      }));
      const txt = fix.nativeElement.textContent as string;
      expect(txt).toContain('Hoy no hay nada esperando tu firma');
      // `[GX.105]` Lo dice con un botón que lleva allá, con el número y el monto.
      expect(fix.nativeElement.querySelector('.ap-vacio .ap-ver-atr')?.textContent).toContain('Ver el atrasado · $300.00');
    });

    /**
     * ⛔ Una lista cortada en silencio se lee igual que una lista completa — y acá «completa»
     * significa «ya no hay nada que firmar», que es la conclusión contraria a la verdadera.
     */
    it('declara que la lista llegó al tope y hay más', () => {
      montar(DIA({ entrada_truncada: true }));
      expect(fix.nativeElement.textContent).toContain('hay más esperando firma');
    });

    it('y NO lo dice cuando la lista vino completa', () => {
      montar(DIA({ entrada_truncada: false }));
      expect(fix.nativeElement.textContent).not.toContain('hay más esperando firma');
    });

    /**
     * ⛔ El vacío se mide con la BANDEJA, no con `total`. Con `total` —que incluye lo ya
     * decidido del día— la pantalla diría «hay gastos» sobre una bandeja vacía.
     */
    it('dice que no hay nada que firmar aunque el día tenga gastos ya decididos', () => {
      montar(DIA({
        total: 3, monto_total: 300,
        etapas: { entrada: { n: 0, monto: 0 }, aprobados: { n: 3, monto: 300 },
          rechazados: { n: 0, monto: 0 }, sin_etapa: { n: 0, monto: 0 } },
        filas: [F({ id: 'ya1', status: 'validada', etapa: 'aprobados', importe: 300 })],
        entrada: { total: 0, monto_total: 0, por_fecha: [], por_departamento: [] },
      }));
      expect(fix.nativeElement.textContent).toContain('Hoy no hay nada esperando tu firma');
    });

    /** Un parámetro roto no puede verse igual que un día sin movimiento. */
    it('declara que la fecha pedida era ilegible', () => {
      montar(DIA({ fecha_pedida: '25/09/2026' }));
      expect(fix.nativeElement.textContent).toContain('no es una fecha');
    });

    /**
     * ⛔ Un error NO se pinta como «ese día no se levantó nada»: es otra afirmación, y la
     * equivocada deja dinero esperando sin que nadie lo sepa.
     */
    it('un error se dice, no se disfraza de día vacío', () => {
      montar(null);
      const txt = fix.nativeElement.textContent as string;
      expect(c.error()).toBeTruthy();
      expect(txt).toContain('No se pudo cargar el día');
      expect(txt).not.toContain('no hay nada esperando');
    });

    it('una bandeja vacía sin atrasados lo dice, sin mandar a otro lado', () => {
      montar(DIA({
        total: 0, monto_total: 0, filas: [],
        etapas: { entrada: { n: 0, monto: 0 }, aprobados: { n: 0, monto: 0 }, rechazados: { n: 0, monto: 0 }, sin_etapa: { n: 0, monto: 0 } },
        entrada: { total: 0, monto_total: 0, por_fecha: [], por_departamento: [] },
        atrasados: [], atrasados_total: { n: 0, monto: 0 },
      }));
      const txt = fix.nativeElement.textContent as string;
      expect(txt).toContain('Hoy no hay nada esperando tu firma');
      // Sin atrasados, el recuadro de vacío no manda a buscarlos allá.
      expect(fix.nativeElement.querySelector('.ap-vacio')?.textContent).not.toContain('está en Atrasados');
    });

    /** Las dos fechas son cosas distintas: cuándo se levantó y cuándo ocurrió el gasto. */
    it('cuando el gasto es de otro día, lo muestra aparte', () => {
      montar(DIA({ total: 1, filas: [F({ id: 'a1', created_at: '2026-09-25', fecha_gasto: '2026-09-18' })] }));
      expect(fix.nativeElement.textContent).toContain('gasto del 18/09/26');
    });

    it('marca el expediente que sigue esperando su evidencia', () => {
      montar();
      c.verPestana('atrasados');
      fix.detectChanges();
      expect(fix.nativeElement.textContent).toContain('falta la evidencia');
    });
  });

  /**
   * ⛔ El renglón NO trae botones. Un «Aprobar» al pie de una tarjeta deja autorizar dinero
   * sin haber abierto el comprobante — que es justo lo que esta pantalla existe para evitar.
   */
  describe('el vale se abre, no se firma desde la lista', () => {
    const botonesDeFila = () =>
      [...fix.nativeElement.querySelectorAll('.ap-item button')].map((b: Element) => b.textContent?.trim());

    it('ningún renglón trae botones de decisión', () => {
      montar();
      expect(botonesDeFila()).toEqual([]);
      c.verPestana('atrasados');
      fix.detectChanges();
      expect(botonesDeFila()).toEqual([]);
    });

    it('el renglón se abre con clic, y también con el teclado', () => {
      montar();
      const fila = fix.nativeElement.querySelector('.ap-item') as HTMLElement;
      expect(fila.getAttribute('role')).toBe('button');
      expect(fila.getAttribute('tabindex')).toBe('0');
      fila.click();
      fix.detectChanges();
      expect(c.abierto()?.id).toBe('a1');
      c.cerrarSiHaceFalta(false);
      expect(c.abierto()).toBeNull();
      fila.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      fix.detectChanges();
      expect(c.abierto()?.id).toBe('a1');
    });

    it('el panel muestra el vale completo: importe, folio y sus datos', () => {
      montar();
      c.abrir(c.visibles()[0]);
      fix.detectChanges();
      const txt = fix.nativeElement.textContent as string;
      expect(txt).toContain('$100.00');
      expect(txt).toContain('0009678');
      expect(txt).toContain('Casetas ruta norte');
      expect(txt).toContain('Evidencia');
    });

    it('la decisión vive en el panel, y sale del estado del vale', () => {
      montar();
      c.abrir(c.visibles()[0]);                      // recibida
      expect(c.accionesDe(c.abierto()!)).toEqual(['aprobar', 'rechazar']);
      c.verPestana('atrasados');
      c.abrir(c.visibles()[0]);                      // aprobada (de otro día)
      expect(c.accionesDe(c.abierto()!)).toEqual(['comprobar', 'rechazar']);
      // Lo cerrado ya no está en ninguna pestaña (`[GX.60]`); se abre desde el buscador. Sin acciones.
      c.abrir(F({ id: 'c1', status: 'validada', etapa: 'aprobados', validated_by: 'maria' }));
      expect(c.accionesDe(c.abierto()!)).toEqual([]);
      fix.detectChanges();
      expect(c.accionesDe(c.abierto())).toEqual([]);
    });

    /**
     * ⛔ Un rechazado también se abre (hoy, desde el buscador): mirar el vale no es lo mismo que
     * poder cambiarlo.
     */
    it('un vale rechazado se abre igual, con su motivo, y sin botones', () => {
      montar();
      c.abrir(F({ id: 'r1', status: 'rechazada', etapa: 'rechazados', motivo_rechazo: 'falta el ticket' }));
      fix.detectChanges();
      expect(c.abierto()?.id).toBe('r1');
      expect(c.accionesDe(c.abierto()!)).toEqual([]);
      expect(fix.nativeElement.textContent).toContain('falta el ticket');
      expect(botonesDeFila()).toEqual([]);
    });

    /**
     * ⚠️ Lo que el visor MUESTRA (documentos, sanitización de PDF, «no se pudo mostrar»
     * vs «no hay archivos») se prueba en `vale-gasto-peek.component.spec.ts`: es un
     * componente compartido con el Historial. Acá se prueba el CABLEADO — que esta página
     * le pase el vale correcto y las acciones que corresponden.
     */
    it('le pasa al visor el vale abierto y las acciones de su estado', () => {
      montar();
      c.abrir(c.visibles()[0]);
      fix.detectChanges();
      const peek = fix.nativeElement.querySelector('app-vale-gasto-peek');
      expect(peek).not.toBeNull();
      expect(c.abierto()?.id).toBe('a1');
      expect(c.accionesDe(c.abierto())).toEqual(['aprobar', 'rechazar']);
    });

    it('sin vale abierto, no le pasa acciones a nadie', () => {
      montar();
      expect(c.abierto()).toBeNull();
      expect(c.accionesDe(null)).toEqual([]);
    });
  });

  /**
   * `[GX.29]` **Lo que te piden reabrir.** Va fuera de las tres pestañas porque no es una
   * etapa del día: es de cualquier fecha y de una sola persona — la que firmó ese vale.
   */
  describe('las reaperturas que te toca decidir', () => {
    const REAP = {
      id: 's1', motivo: 'llegó la factura definitiva', solicita: 'tania',
      created_at: '2026-09-26T10:00:00Z', proof_id: 'a1', folio_solicitud: '0071199',
      proveedor: 'OXXO', status: 'validada', importe: 340,
    };

    /** ⭐ Un panel vacío permanente enseña a saltearlo: sin nada que decidir, no se pinta. */
    it('sin solicitudes, el panel no existe', () => {
      montar();
      expect(fix.nativeElement.querySelector('.ap-reap')).toBeNull();
    });

    it('con una solicitud, la muestra con su motivo y su monto', () => {
      montar(DIA(), [REAP]);
      const panel = fix.nativeElement.querySelector('.ap-reap');
      expect(panel).not.toBeNull();
      expect(panel.textContent).toContain('Te piden reabrir un vale');
      expect(panel.textContent).toContain('llegó la factura definitiva');
      expect(panel.textContent).toContain('0071199');
      expect(panel.textContent).toContain('lo pide tania');
    });

    it('conceder la reapertura la manda y recarga', () => {
      montar(DIA(), [REAP]);
      c.decidirReapertura(REAP, true);
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/reaperturas/s1/decidir'));
      expect(req.request.body).toEqual({ aprueba: true, nota: undefined });
      req.flush({ proof_id: 'a1', reabierto: true });
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
      expect(c.actuando()).toBeNull();
    });

    /**
     * ⭐ Negar sin decir por qué deja a quien pidió sin nada que corregir: vuelve a pedir
     * lo mismo, y la bandeja de quien firma se hace eterna.
     */
    it('negar sin motivo no manda nada', () => {
      montar(DIA(), [REAP]);
      const orig = globalThis.prompt;
      globalThis.prompt = () => '';
      try { c.decidirReapertura(REAP, false); } finally { globalThis.prompt = orig; }
      http.expectNone((r) => r.method === 'POST');
    });

    it('negar con motivo lo manda', () => {
      montar(DIA(), [REAP]);
      const orig = globalThis.prompt;
      globalThis.prompt = () => 'ese vale ya cerró con su factura';
      try { c.decidirReapertura(REAP, false); } finally { globalThis.prompt = orig; }
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/reaperturas/s1/decidir'));
      expect(req.request.body).toEqual({ aprueba: false, nota: 'ese vale ya cerró con su factura' });
      req.flush({ proof_id: 'a1', reabierto: false });
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
    });

    /**
     * ⚠️ Que falle la consulta de reaperturas NO puede impedir firmar los gastos de hoy:
     * son dos preguntas distintas y una no depende de la otra.
     */
    it('si las reaperturas fallan, el día se sigue viendo', async () => {
      fix = TestBed.createComponent(FinanzasAprobacionGastosComponent);
      c = fix.componentInstance;
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes'))
        .flush('boom', { status: 500, statusText: 'Server Error' });
      fix.detectChanges();
      // `[GX.105]` El nombre de la lista lo pinta la lista desplegable, un ciclo después (ngModel).
      await fix.whenStable();
      fix.detectChanges();
      expect(c.error()).toBe('');
      expect(c.reaperturas()).toEqual([]);
      expect(fix.nativeElement.textContent).toContain('Bandeja de hoy');
    });
  });

  describe('las acciones', () => {
    it('aprobar llama a su endpoint y recarga el día', () => {
      montar();
      c.abrir(c.visibles()[0]);
      c.aprobar({ vale: c.visibles()[0], provisional: false, comprobante_esperado_at: null });
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/a1/approve'));
      // ⭐ Sin marca, el cuerpo va VACÍO. Mandar `provisional: false` escribiría la
      // columna en cada aprobación normal, y un vale que nunca fue provisional quedaría
      // tocado por esta pantalla sin que nadie lo haya dicho.
      expect(req.request.body).toEqual({});
      req.flush({ ok: true });
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
      expect(c.actuando()).toBeNull();
      // El panel se cierra: el vale que se miraba ya no está en ese estado.
      expect(c.abierto()).toBeNull();
    });

    it('«dar por comprobado» es validate, el mismo que resuelve lo que no cuadró', () => {
      montar();
      c.verPestana('atrasados');
      c.darPorComprobado(c.visibles()[0]);
      http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/e1/validate')).flush({ ok: true });
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
    });

    /** Sin motivo, quien capturó recibe un «no» sin saber qué corregir. */
    it('rechazar sin motivo no manda nada', () => {
      montar();
      const orig = globalThis.prompt;
      globalThis.prompt = () => '';
      try { c.rechazar(c.visibles()[0]); } finally { globalThis.prompt = orig; }
      http.expectNone((r) => r.method === 'POST');
    });

    it('rechazar con motivo lo manda', () => {
      montar();
      const orig = globalThis.prompt;
      globalThis.prompt = () => 'falta el ticket';
      try { c.rechazar(c.visibles()[0]); } finally { globalThis.prompt = orig; }
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/a1/reject'));
      expect(req.request.body).toEqual({ motivo: 'falta el ticket' });
      req.flush({ ok: true });
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
    });

    it('si la acción falla, la fila se desbloquea y no se recarga el día en falso', () => {
      montar();
      c.aprobar({ vale: c.visibles()[0], provisional: false, comprobante_esperado_at: null });
      http.expectOne((r) => r.url.endsWith('/a1/approve')).flush({ message: 'ya no está recibida' }, { status: 400, statusText: 'Bad Request' });
      expect(c.actuando()).toBeNull();
      http.expectNone((r) => r.url.includes('/del-dia'));
    });

    /**
     * `[GX.30]` **La marca provisional.** El dinero sale igual; lo que cambia es que la
     * deuda documental queda declarada en vez de confundirse con un vale ya cerrado.
     */
    it('aprobar como provisional manda la marca y su fecha', () => {
      montar();
      c.aprobar({ vale: c.visibles()[0], provisional: true, comprobante_esperado_at: '2026-10-15' });
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/a1/approve'));
      expect(req.request.body).toEqual({ provisional: true, comprobante_esperado_at: '2026-10-15' });
      req.flush({ ok: true });
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
    });

    /**
     * ⚠️ Sin fecha NO se manda el campo: la pone el servidor (15 días). Mandar cadena
     * vacía haría que la columna quede en NULL y la deuda no envejezca nunca — o sea,
     * declarada pero invisible, que es peor que no declararla.
     */
    it('provisional sin fecha deja que la ponga el servidor', () => {
      montar();
      c.aprobar({ vale: c.visibles()[0], provisional: true, comprobante_esperado_at: null });
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/a1/approve'));
      expect(req.request.body).toEqual({ provisional: true });
      req.flush({ ok: true });
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
    });

    /** Lo cerrado no ofrece botones: no hay nada que hacerle. */
    it('un expediente cerrado no trae acciones', () => {
      montar();
      // Lo cerrado sólo se alcanza desde el buscador (`[GX.88]`): se abre igual, sin acciones.
      c.abrir(F({ id: 'c1', status: 'validada', etapa: 'aprobados', validated_by: 'maria' }));
      fix.detectChanges();
      expect(c.accionesDe(c.abierto()!)).toEqual([]);
      const txt = fix.nativeElement.textContent as string;
      expect(txt).toContain('no hay nada que decidir');
      expect(txt).toContain('Cerrado por');
      expect(txt).toContain('maria');
    });
  });
  /**
   * `[GX.65.4a]` **Nadie decide sobre su propio vale.** El servidor lo niega; la pantalla no
   * ofrece el botón y dice por qué. Sin la etiqueta, el vale abriría sin botones y parecería roto.
   */
  describe('[PGP.79] la solicitud en Kepler', () => {
    const suite = { resultado: 'escrito' as const, at: '2026-11-06T21:00:00Z', nota: null, firmo: 'Ana' };

    it('pide la solicitud de los vales de la bandeja Y de Atrasados, y el renglón la nombra como Kepler', () => {
      montar();
      const req = http.expectOne((r) => r.url.includes('/finance/expenses/kepler-autorizacion'));
      expect(req.request.params.get('ids')!.split(',').sort()).toEqual(['a1', 'a2', 'c1', 'e1', 'r1']);
      req.flush({
        a1: { solicitud: 'XA1501-0009678', estado: 'N', suite: null },
        a2: { solicitud: 'XA1501-0009678', estado: 'C', suite: null },
      });
      fix.detectChanges();
      const txt = fix.nativeElement.textContent as string;
      expect(txt).toContain('XA1501-0009678');
      expect(txt).toContain('Kepler: sin autorizar');
      expect(txt).toContain('Kepler: cancelada');
    });

    it('⛔ si la consulta a Kepler falla, el renglón lo DICE (no se calla ni se pinta «sin autorizar»)', () => {
      montar();
      http.expectOne((r) => r.url.includes('/kepler-autorizacion')).flush('boom', { status: 500, statusText: 'Server Error' });
      fix.detectChanges();
      const txt = fix.nativeElement.textContent as string;
      expect(txt).toContain('Kepler: no se pudo consultar');
      expect(txt).not.toContain('Kepler: sin autorizar');
    });

    it('el detalle del vale dice quién y cuándo la autorizó la Suite', () => {
      montar();
      http.expectOne((r) => r.url.includes('/kepler-autorizacion'))
        .flush({ a1: { solicitud: 'XA1501-0009678', estado: 'A', suite } });
      c.abrir(c.visibles()[0]);
      fix.detectChanges();
      expect(c.keplerDelAbierto()?.suite?.resultado).toBe('escrito');
      const txt = document.body.textContent as string;
      expect(txt).toContain('Solicitud en Kepler');
      expect(txt).toContain('Kepler: autorizada por la Suite');
      expect(txt).toMatch(/La Suite la autorizó en Kepler al aprobar el .* · firmó Ana\./);
    });

    it('aprobar dice qué pasó en Kepler; el «no se pudo» se queda en pantalla', () => {
      montar();
      const toast = fix.debugElement.injector.get(MessageService);
      const add = vi.spyOn(toast, 'add');
      c.aprobar({ vale: c.visibles()[0], provisional: false, comprobante_esperado_at: null });
      http.expectOne((r) => r.url.endsWith('/a1/approve'))
        .flush({ id: 'a1', status: 'validada', kepler: { estado: 'no_escrito', motivo: 'Kepler (00) no respondió' } });
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
      const k = add.mock.calls.map((x) => x[0]).find((m) => m.summary === 'No se autorizó en Kepler');
      expect(k?.sticky).toBe(true);
      expect(k?.detail).toContain('XA1501-0009678: Kepler (00) no respondió');
    });

    it('sin «kepler» en la respuesta (escritura apagada) no se inventa ningún aviso de Kepler', () => {
      montar();
      const add = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
      c.aprobar({ vale: c.visibles()[0], provisional: false, comprobante_esperado_at: null });
      http.expectOne((r) => r.url.endsWith('/a1/approve')).flush({ id: 'a1', status: 'validada' });
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
      expect(add.mock.calls.map((x) => x[0].summary)).toEqual(['Aprobado']);
    });
  });

  describe('[GX.65.4a] el vale propio', () => {
    const comoUsuario = (username: string, full_name?: string) =>
      TestBed.inject(AuthService).user.set({ sub: 'u1', username, full_name, exp: 0, iat: 0 } as JwtPayload & { full_name?: string });

    it('a su dueño no le ofrece Revisado ni Rechazar', () => {
      comoUsuario('maria.tesoreria');
      montar();
      expect(c.esMio(F({ created_by: 'maria.tesoreria' }))).toBe(true);
      expect(c.accionesDe(F({ status: 'recibida', created_by: 'maria.tesoreria' }))).toEqual([]);
    });

    /** ⛔ Prueba NEGATIVA: el vale de OTRA persona sigue ofreciendo decidir. */
    it('⛔ al vale de otra persona sí le ofrece decidir', () => {
      comoUsuario('jesus.carrillo', 'Jesús Carrillo');
      montar();
      expect(c.esMio(F({ created_by: 'maria.tesoreria' }))).toBe(false);
      expect(c.accionesDe(F({ status: 'recibida', created_by: 'maria.tesoreria' }))).toEqual(['aprobar', 'rechazar']);
    });

    it('lo reconoce aunque el vale guarde el nombre completo y no el username', () => {
      comoUsuario('jesus.carrillo', 'Jesús Carrillo');
      montar();
      expect(c.esMio(F({ created_by: 'JESÚS  CARRILLO' }))).toBe(true);
    });

    it('en la lista dice «Es tuyo: lo revisa otra persona»', () => {
      comoUsuario('maria.tesoreria');
      montar();
      // El fixture del día trae vales con created_by 'maria.tesoreria'.
      expect(fix.nativeElement.textContent).toContain('Es tuyo: lo revisa otra persona.');
    });

    it('sin sesión no marca nada como propio (lo decide el servidor)', () => {
      montar();
      expect(c.esMio(F({ created_by: 'maria.tesoreria' }))).toBe(false);
    });
  });

  /**
   * `[GX.73]` **La bandeja se refresca sola.** Reporte: quien aprueba no veía llegar los vales
   * nuevos hasta recargar. Lo que se cuida: que refresque sin parpadear, que NO le borre el filtro
   * de departamento a quien está trabajando (`cargar()` sí lo borra), que no refresque encima de
   * un vale abierto o de una firma en vuelo, y que un fallo no pise la bandeja buena.
   */
  describe('[GX.73] el refresco en segundo plano', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const pedidos = () => ({
      dia: http.expectOne((r) => r.url.includes('/finance/expenses/proofs/del-dia')),
      reap: http.expectOne((r) => r.url.includes('/reaperturas/pendientes')),
    });

    it('⭐ al minuto vuelve a pedir el día y las reaperturas, sin aviso de carga', () => {
      montar();
      vi.advanceTimersByTime(60_000);
      const { dia, reap } = pedidos();
      expect(c.cargando()).toBe(false);
      dia.flush(DIA({ total: 6 }));
      reap.flush([]);
      expect(c.datos()?.total).toBe(6);
    });

    it('⭐ conserva el filtro de departamento (cargar() lo borra; el refresco no)', () => {
      montar();
      c.grupo.set('LOGISTICA');
      vi.advanceTimersByTime(60_000);
      const { dia, reap } = pedidos();
      dia.flush(DIA());
      reap.flush([]);
      expect(c.grupo()).toBe('LOGISTICA');
    });

    it('si el departamento elegido ya no tiene nada, suelta el filtro (no deja atrapado)', () => {
      montar();
      c.grupo.set('SISTEMAS');
      vi.advanceTimersByTime(60_000);
      const { dia, reap } = pedidos();
      dia.flush(DIA({ entrada: { total: 1, monto_total: 100, por_fecha: [], por_departamento: [
        { clave: 'LOGISTICA', etiqueta: 'LOGISTICA', origen: 'capturado', n: 1, monto: 100, ids: ['a1'] },
      ] } }));
      reap.flush([]);
      expect(c.grupo()).toBeNull();
    });

    it('⛔ con un vale abierto NO refresca', () => {
      montar();
      c.abrir(F({ id: 'a1', status: 'recibida' }));
      vi.advanceTimersByTime(60_000);
      http.expectNone((r) => r.url.includes('/del-dia'));
    });

    it('⭐ un vale recién llegado en la lista se abre sin volver a pedir sus archivos', () => {
      montar();
      c.abrir(c.datos()!.filas[0]);
      http.expectNone(esDetalle);
    });

    it('⭐ un vale que NO vino en la lista (buscador) pide sus archivos firmados de nuevo', () => {
      montar();
      c.abrir(F({ id: 'b9', files: [{ role: 'cotizacion', url: 'https://ejemplo/viejo.pdf', kind: 'pdf' }] }));
      http.expectOne((r) => esDetalle(r) && r.url.endsWith('/b9'))
        .flush({ id: 'b9', files: [{ role: 'cotizacion', url: 'https://ejemplo/nuevo.pdf', kind: 'pdf' }] });
      expect(c.abierto()?.files[0].url).toBe('https://ejemplo/nuevo.pdf');
    });

    it('⭐ con el vale abierto 20 min, el refresco le vuelve a firmar los archivos (la firma dura 30)', () => {
      montar();
      c.abrir(c.datos()!.filas[0]);
      vi.advanceTimersByTime(19 * 60_000);
      http.expectNone(esDetalle);
      vi.advanceTimersByTime(60_000);
      http.expectOne((r) => esDetalle(r) && r.url.endsWith('/a1'))
        .flush({ id: 'a1', files: [{ role: 'comprobante_1', url: 'https://ejemplo/x2.jpg', kind: 'image' }] });
      expect(c.abierto()?.files[0].url).toBe('https://ejemplo/x2.jpg');
      http.expectNone((r) => r.url.includes('/del-dia')); // la lista sigue sin tocarse
    });

    it('si la respuesta llega cuando ya se abrió OTRO vale, no le pisa los archivos', () => {
      montar();
      c.abrir(F({ id: 'b9' }));
      const req = http.expectOne((r) => esDetalle(r) && r.url.endsWith('/b9'));
      c.abrir(c.datos()!.filas[1]);
      req.flush({ id: 'b9', files: [{ role: 'cotizacion', url: 'https://ejemplo/ajeno.pdf', kind: 'pdf' }] });
      expect(c.abierto()?.id).toBe('a2');
      expect(c.abierto()?.files[0].url).toBe('https://ejemplo/x.jpg');
    });

    it('⛔ con una firma en vuelo NO refresca', () => {
      montar();
      c.actuando.set('a1');
      vi.advanceTimersByTime(60_000);
      http.expectNone((r) => r.url.includes('/del-dia'));
    });

    it('⛔ un refresco que falla NO pisa la bandeja ni muestra error', () => {
      montar();
      vi.advanceTimersByTime(60_000);
      const { dia, reap } = pedidos();
      dia.flush('boom', { status: 500, statusText: 'Server Error' });
      reap.flush([]);
      expect(c.error()).toBe('');
      expect(c.datos()?.total).toBe(4);
    });
  });
  /**
   * `[GX.88]` **El buscador de gastos vive ARRIBA de las pestañas** (en el shell, que provee su
   * estado). Sus reglas se prueban en su propio spec; acá, el cableado con esta pantalla.
   */
  describe('[GX.88] el buscador de arriba (cableado)', () => {
    const estado = () => TestBed.inject(BuscadorGastosEstado);
    const conPermiso = () => TestBed.inject(PermissionsService).load({ FINANCE_EXPENSES_COMPROBAR: true }, 'tesoreria', 'jwt');

    /** `[GX.101]` La caja va junto al título: el encabezado SE QUEDA al buscar (si no, la caja se iría). */
    it('la caja del buscador va en el encabezado, junto al título', () => {
      conPermiso();
      montar();
      expect(fix.nativeElement.querySelector('.surf-page-head app-buscador-gastos input[type=search]')).not.toBeNull();
    });

    it('con una búsqueda activa, lo de abajo del encabezado se cambia por los resultados — el visor no', () => {
      conPermiso();
      montar();
      estado().busqueda.set('papeleria');
      fix.detectChanges();
      expect(c.buscandoArriba()).toBe(true);
      expect(fix.nativeElement.querySelector('.ap-listas')).toBeNull();
      expect(fix.nativeElement.querySelector('.surf-page-head app-buscador-gastos')).not.toBeNull();
      // Los resultados: la otra pieza del buscador, debajo del encabezado.
      expect(fix.nativeElement.querySelector('app-buscador-gastos:not(.es-caja)')).not.toBeNull();
      expect(fix.nativeElement.querySelector('app-vale-gasto-peek')).not.toBeNull();
      estado().limpiar();
      fix.detectChanges();
      expect(fix.nativeElement.querySelector('.ap-listas')).not.toBeNull();
    });

    /** ⭐ En Aprobación el vale elegido se DECIDE: se abre con las acciones de su estado. */
    it('⭐ el vale elegido en el buscador se abre aquí, con las decisiones de su estado', () => {
      conPermiso();
      montar();
      estado().abrir(F({ id: 'v1', folio_solicitud: '0010287', status: 'aprobada', etapa: 'aprobados' }));
      fix.detectChanges();
      expect(c.abierto()?.id).toBe('v1');
      expect(c.accionesDe(c.abierto())).toEqual(['comprobar', 'rechazar']);
    });

    /** Después de decidir sobre un vale encontrado, su renglón tiene que decir el estado nuevo. */
    it('al recargar, la búsqueda abierta también se pone al día', () => {
      conPermiso();
      montar();
      estado().busqueda.set('papeleria');
      c.cargar();
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
      http.expectOne((r) => r.url.includes('/finance/expenses/proofs/buscar')).flush(
        { q: 'papeleria', vales: [], vales_truncado: false, sin_vale: [], sin_vale_truncado: false, solicitudes_desde: null });
    });
  });

  /**
   * `[GX.96]` **Esperan a Kepler.** Lo revisado que no cierra ya no depende de quien lo capturó:
   * espera a que lo autoricen o generen su gasto en Kepler. Medido en prod el 2026-11-05: 62 así,
   * 13 con más de 30 días, y sólo los veía quien capturó. Más los hallazgos: canceladas con gasto.
   */
  describe('[GX.96] la pestaña Esperan a Kepler', () => {
    const K = (over: Partial<ValeEsperaKepler> = {}): ValeEsperaKepler => ({
      id: 'k1', folio_solicitud: '0000501', sucursal: '00', proveedor: 'PROVEEDOR DEMO', importe: 1000,
      created_by: 'demo.capturista', validated_by: 'DEMO APROBADOR', revisado_at: '2026-10-01T10:00:00.000Z',
      dias: 36, espera: 'falta_generar_gasto', hallazgo: false, kepler_estado: 'A', ...over,
    });
    const RESP = (over: Partial<RespuestaEsperanKepler> = {}): RespuestaEsperanKepler => ({
      vales: [K(), K({ id: 'k2', folio_solicitud: '0000502', espera: 'falta_autorizar', dias: 3, kepler_estado: 'N' }),
        K({ id: 'h1', folio_solicitud: '0000503', espera: null, hallazgo: true, kepler_estado: 'C' })],
      truncado: false, medido: true, ...over,
    });
    const colaKepler = () => http.expectOne((r) => r.url.includes('/finance/expenses/proofs/esperan-kepler'));
    const txt = () => fix.nativeElement.textContent as string;

    it('se pide al cargar y su conteo sale en la pestaña, sin entrar', () => {
      montar();
      colaKepler().flush(RESP());
      expect(c.tabs.map((t) => t.id)).toContain('kepler');
      // La cancelada va a su lista: las dos suman lo que trae la cola, sin repetir un vale.
      expect(c.conteo('kepler')).toEqual({ n: 2, monto: 2000 });
      expect(c.conteo('canceladas')).toEqual({ n: 1, monto: 1000 });
    });

    /**
     * `[PGP.123]` G.UI.3 — La cola es de comprobación: primero lo que se comprueba; lo que espera otra cosa (por
     * autorizar, canceladas con gasto) se pliega con su conteo. Antes iba todo en una lista por días y las canceladas
     * primero: quien comprueba buscaba sus 126 entre 18 por autorizar y 29 canceladas.
     */
    it('primero lo que se comprueba; lo que falta autorizar, plegado con su conteo; las canceladas, en su lista', () => {
      montar();
      colaKepler().flush(RESP());
      c.verPestana('kepler');
      fix.detectChanges();
      const t = txt();
      expect(t).toContain('1 por comprobar · $1,000.00');
      // Sin el cálculo del servidor (versión anterior) no se finge que se comprueba sola: se dice.
      expect(t).toContain('No se pudo calcular si se comprueban solas');
      expect(t).toContain('Falta que las autoricen en Kepler');
      const plegados = [...fix.nativeElement.querySelectorAll('details.ap-kep-pleg')] as HTMLDetailsElement[];
      expect(plegados.length).toBe(1);
      expect(plegados.every((d) => !d.open)).toBe(true);
      // `[PGP.123]` G.UI.1c: la cancelada ya no se pliega aquí (no espera nada de Kepler).
      expect(t).not.toContain('0000503');
      expect(t).not.toContain('¿salió dinero?');
    });

    /** El G.5 que calcula el servidor (G.9a), por vale. */
    const LISTO_CERRADA: ComprobacionEnLaCola = {
      comprobacion: { listo: true, fecha: '2026-11-10' }, gasto: null,
      escritura: { abierta: false, motivo: 'La escritura de gastos a Kepler todavía está apagada en esta base', detalle: 'interruptor' },
    };
    const LISTO_ABIERTA: ComprobacionEnLaCola = { ...LISTO_CERRADA, escritura: { abierta: true, motivo: null, detalle: null } };
    const DIFIEREN: ComprobacionEnLaCola = {
      ...LISTO_CERRADA,
      comprobacion: { listo: false, motivo: 'total_distinto', quien: 'sucursal', texto: 'El vale es por $347.59 y la solicitud por $518.00: se comprueba en Kepler' },
    };

    /**
     * ⛔ G.UI.3 — «La Suite las escribe» cuenta SÓLO lo que la Suite va a escribir. Lo listo en una base donde la
     * escritura está cerrada (hoy, todas) lo sigue capturando una persona: contarlo como de la Suite haría que nadie lo
     * comprobara.
     */
    it('⛔ los autorizados se parten por quién los mueve, y lo listo en una base cerrada NO es «la Suite las escribe»', () => {
      montar();
      colaKepler().flush(RESP({ vales: [
        K({ id: 'a1', folio_solicitud: '0000601', gasto_kepler: LISTO_CERRADA }),
        K({ id: 'a2', folio_solicitud: '0000602', importe: 518, gasto_kepler: DIFIEREN }),
        K({ id: 'a3', folio_solicitud: '0000603', sucursal: '02', importe: 250, gasto_kepler: LISTO_ABIERTA }),
      ] }));
      c.verPestana('kepler');
      fix.detectChanges();
      const t = txt();
      expect(t).toContain('3 por comprobar · $1,768.00');
      expect(t).toContain('listas para generar: 1 · con motivo: 2');
      // [PGP.123] G-AUD.15 (2026-11-23): primero lo que se resuelve aquí con un clic; después lo que mueve otra área.
      // (Antes iba al final: medido en prod, 33 vales de un clic a ~6 pantallas y el firmado hoy a ~10.)
      const titulos = [...fix.nativeElement.querySelectorAll('.ap-kep-h')].map((h: Element) => (h.textContent ?? '').trim());
      expect(titulos[0]).toContain('Listas para generar el gasto');
      expect(titulos[1]).toContain('Las comprueba la sucursal, en Kepler');
      expect(titulos[2]).toContain('Listas, pero en su base la Suite todavía no genera gastos');
      // G-AUD.20: lo que completa la cifra del selector se dice en el encabezado.
      expect(t).not.toContain('esperan autorización en Kepler: 0');
      // G.UI.6: el renglón dice qué le falta, con su consecuencia.
      expect(t).toContain('El vale es por $347.59 y la solicitud por $518.00: se comprueba en Kepler');
      expect(t).toContain('Lista para generar, pero la escritura de gastos a Kepler todavía está apagada en esta base');
      expect(t).toContain('Listo para generar su gasto en Kepler con un clic');
      // G.14 (D1/D2): el botón, ANTES del folio y con su cifra, sólo donde de verdad se puede (a3: listo y la base escribe).
      const botones = [...fix.nativeElement.querySelectorAll('.ap-kep-gen')] as HTMLButtonElement[];
      expect(botones.length).toBe(1);
      expect((botones[0].textContent ?? '').trim()).toBe('Generar gasto · $250.00');
      const fila = botones[0].closest('.ap-kep')!;
      expect(fila.firstElementChild).toBe(botones[0]);
      expect(fila.querySelector('.ap-kep-folio')?.textContent?.trim()).toBe('0000603');
      // ⛔ Lo listo en una base cerrada y lo que tiene motivo NO ofrecen el botón (su lugar queda vacío).
      expect(fix.nativeElement.querySelectorAll('.ap-kep-gen-vacio').length).toBe(2);
    });

    it('G.14: «Generar gasto» en la fila manda el POST de ESE vale, se apaga mientras escribe y dos clics no mandan dos', () => {
      montar();
      colaKepler().flush(RESP({ vales: [K({ id: 'g1', folio_solicitud: '0000700', importe: 99, gasto_kepler: LISTO_ABIERTA })] }));
      c.verPestana('kepler');
      fix.detectChanges();
      const b = fix.nativeElement.querySelector('.ap-kep-gen') as HTMLButtonElement;
      b.click();
      b.click();
      fix.detectChanges();
      const reqs = http.match((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/proofs/g1/reintentar-gasto'));
      expect(reqs.length).toBe(1);
      expect(c.actuando()).toBe('g1');
      expect((fix.nativeElement.querySelector('.ap-kep-gen') as HTMLButtonElement).disabled).toBe(true);
      reqs[0].flush({ id: 'g1', status: 'written', folio: '0000124', poliza: 'kdc22611/D/5', fecha: '2026-11-21', nota: null, intentos: 1, siguiente: null });
      colaKepler().flush(RESP({ vales: [] }));
      expect(c.actuando()).toBeNull();
    });

    /** G.UI.7 — La cancelada lleva un marcador; su texto es neutro. El folio es un enlace neutro (no el color de acción). */
    it('la cancelada con gasto lleva un marcador, no el renglón en rojo', () => {
      montar();
      colaKepler().flush(RESP());
      c.verPestana('canceladas');
      fix.detectChanges();
      expect(fix.nativeElement.querySelectorAll('.ap-kep.hallazgo').length).toBe(1);
      expect(fix.nativeElement.querySelector('.ap-kep-que.hallazgo')).toBeNull();
    });

    /** G.UI.8 — Las personas por su nombre; un actor del sistema, sin el código del tracker. */
    it('quién capturó y quién revisó, por su nombre', () => {
      montar();
      colaKepler().flush(RESP({ vales: [K({ capturo_nombre: 'Nombre Demo', reviso_nombre: null, validated_by: 'cierre GX.82 (aprobado con cotización)' })] }));
      c.verPestana('kepler');
      fix.detectChanges();
      const t = txt();
      expect(t).toContain('capturó Nombre Demo');
      expect(t).toContain('revisó el cierre automático (aprobado con cotización)');
      expect(t).not.toContain('GX.82');
    });

    it('lo que lleva más de 30 días se marca atorado', () => {
      montar();
      colaKepler().flush(RESP());
      c.verPestana('kepler');
      fix.detectChanges();
      expect(fix.nativeElement.querySelectorAll('.ap-kep-dias.atorado').length).toBe(1); // 36 días: k1
      c.verPestana('canceladas');
      fix.detectChanges();
      expect(fix.nativeElement.querySelectorAll('.ap-kep-dias.atorado').length).toBe(1); // el hallazgo, en su lista
    });

    /**
     * `[PGP.123]` G.UI.2 — La cancelada con gasto pregunta «¿salió dinero?»: su monto es el capturado, no el 0 que dejó
     * Kepler al cancelar (medido el 2026-11-15: vales de $712.43, $1,500 y $4,600 salían como «$0.00»).
     */
    it('⛔ una cancelada con gasto muestra lo capturado, dice el cero de Kepler y el total suma lo mismo', () => {
      montar();
      colaKepler().flush(RESP({ vales: [
        K(),
        K({ id: 'h2', folio_solicitud: '0000504', espera: null, hallazgo: true, kepler_estado: 'C',
          importe: 0, importe_capturado: 712.43, importe_fuente: 'solicitud_kepler' }),
      ] }));
      c.verPestana('canceladas');
      fix.detectChanges();
      const t = txt();
      expect(t).toContain('$712.43');
      expect(t).toContain('en Kepler quedó en $0.00');
      expect(c.conteo('canceladas')).toEqual({ n: 1, monto: 712.43 });
      expect(c.conteo('kepler')).toEqual({ n: 1, monto: 1000 });
    });

    it('si el servidor no manda lo capturado (versión anterior), la fila queda como antes', () => {
      montar();
      colaKepler().flush(RESP({ vales: [K({ id: 'h3', espera: null, hallazgo: true, kepler_estado: 'C', importe: 0 })] }));
      c.verPestana('canceladas');
      fix.detectChanges();
      expect(txt()).not.toContain('en Kepler quedó en');
      expect(c.conteo('canceladas')).toEqual({ n: 1, monto: 0 });
    });

    /** ⛔ No se pudo leer ≠ «nada espera»: el contador no dice 0 y la pestaña lo dice. */
    it('⛔ si la cola falla, la pestaña dice «sin medir» y no afirma que no hay nada', () => {
      montar();
      colaKepler().flush('boom', { status: 500, statusText: 'Server Error' });
      c.verPestana('kepler');
      fix.detectChanges();
      expect(c.keplerMedido()).toBe(false);
      expect(txt()).toContain('no se puede saber qué espera');
      expect(txt()).not.toContain('Ningún vale revisado espera a Kepler');
    });

    it('⛔ sin vistas de Kepler en el servidor (medido: false) tampoco afirma vacío', () => {
      montar();
      colaKepler().flush(RESP({ vales: [], medido: false }));
      c.verPestana('kepler');
      fix.detectChanges();
      expect(txt()).toContain('no se puede saber qué espera');
    });

    it('vacía y medida, lo dice con todas las letras', () => {
      montar();
      colaKepler().flush(RESP({ vales: [] }));
      c.verPestana('kepler');
      fix.detectChanges();
      expect(txt()).toContain('Ningún vale revisado espera a Kepler.');
    });

    it('una lista cortada lo declara', () => {
      montar();
      colaKepler().flush(RESP({ truncado: true }));
      c.verPestana('kepler');
      fix.detectChanges();
      expect(txt()).toContain('hay más');
    });

    const buscar = (q: string) => http.expectOne((r) => r.url.includes('/finance/expenses/proofs/buscar') && r.params.get('q') === q);
    const HALLADO = (vales: ExpedienteDelDia[]): ResultadoBusquedaGastos =>
      ({ q: '0000501', vales, vales_truncado: false, sin_vale: [], sin_vale_truncado: false, solicitudes_desde: null });

    /**
     * `[PGP.123]` G.UI.4 — El folio abre el vale en el panel SIN tocar la cola. Antes lo buscaba arriba: la búsqueda
     * reemplazaba la lista y al cerrar se perdía el lugar (~2 acciones extra por vale). Al cerrar, el foco vuelve a su renglón.
     */
    it('el folio abre el vale en el panel sin tocar la cola ni el buscador, y al cerrar el foco vuelve a su renglón', async () => {
      montar();
      colaKepler().flush(RESP());
      c.verPestana('kepler');
      fix.detectChanges();
      const boton = [...fix.nativeElement.querySelectorAll('.ap-kep-folio')].find((b: Element) => b.textContent?.trim() === '0000501') as HTMLButtonElement;
      boton.click();
      boton.click(); // un doble clic no abre dos veces
      buscar('0000501').flush(HALLADO([F({ id: 'k1', folio_solicitud: '0000501', status: 'validada' })]));
      fix.detectChanges();
      expect(c.abierto()?.id).toBe('k1');
      expect(TestBed.inject(BuscadorGastosEstado).busqueda()).toBe('');
      expect(c.pestana()).toBe('kepler');
      expect(fix.nativeElement.querySelectorAll('.ap-kep').length).toBe(2); // la cancelada vive en su lista
      c.cerrarSiHaceFalta(false);
      await new Promise((r) => setTimeout(r, 0));
      expect(document.activeElement).toBe(boton);
    });

    /**
     * `[PGP.122]` La solicitud nacida en la Suite que Kepler rechazó: en su sección, a la vista, con el motivo, y el renglón
     * SIN folio se abre (por su id). Antes: plegada en «No se pudo leer su estado en Kepler» y con «sin folio» como texto suelto.
     */
    it('[PGP.122] la solicitud que Kepler rechazó se ve con su motivo y se abre sin folio, por su id', () => {
      montar();
      const rech = K({ id: 'k9', folio_solicitud: null, proveedor: 'Plomería Prueba', importe: 116, espera: 'sin_medir', kepler_estado: null,
        nace_en_la_suite: { status: 'rejected_by_kepler', nota: 'Kepler no aceptó el acreedor GP001', siguiente: null, intentos: 1 } });
      colaKepler().flush(RESP({ vales: [rech] }));
      c.verPestana('kepler');
      fix.detectChanges();
      expect(txt()).toContain('Su solicitud todavía no está en Kepler');
      expect(txt()).toContain('Kepler: no la aceptó · Kepler no aceptó el acreedor GP001');
      expect(txt()).not.toContain('No se pudo leer su estado en Kepler');
      const boton = fix.nativeElement.querySelector('button[aria-label="Abrir el vale sin folio de Plomería Prueba por $116.00"]') as HTMLButtonElement;
      expect(boton).toBeTruthy();
      boton.click();
      buscar('k9').flush(HALLADO([F({ id: 'k9', folio_solicitud: null as unknown as string, status: 'validada' })]));
      expect(c.abierto()?.id).toBe('k9');
      // Con folio, se sigue anunciando y buscando por el folio.
      expect(c.etiquetaDeCola({ folio_solicitud: '0000501', proveedor: 'X', importe: 1 })).toBe('Abrir el vale 0000501');
      expect(c.etiquetaDeCola({ folio_solicitud: null, proveedor: null, importe: 50 })).toBe('Abrir el vale sin folio por $50.00');
    });

    it('si la búsqueda no trae el vale, lo dice y no abre otro', () => {
      montar();
      colaKepler().flush(RESP());
      const add = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
      c.abrirDesdeCola(K());
      buscar('0000501').flush(HALLADO([F({ id: 'otro', folio_solicitud: '0000501' })]));
      expect(c.abierto()).toBeNull();
      expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warn', summary: 'No se pudo abrir el vale' }));
    });

    /** G.UI.5 — El panel recibe el gasto del vale, si el vale espera su gasto; si no, el eslabón no se pinta. */
    it('el panel recibe el gasto (X-A-10) del vale abierto, sólo si espera su gasto', () => {
      montar();
      colaKepler().flush(RESP({ vales: [K({ gasto_kepler: DIFIEREN }), K({ id: 'k2', espera: 'falta_autorizar', kepler_estado: 'N' })] }));
      c.abrir(F({ id: 'k1', folio_solicitud: '0000501', status: 'validada' }));
      fix.detectChanges();
      expect(c.gastoDelAbierto()).toEqual(DIFIEREN);
      expect(document.body.textContent).toContain('Gasto en Kepler (X-A-10)');
      c.abrir(F({ id: 'k2', folio_solicitud: '0000502', status: 'validada' }));
      expect(c.gastoDelAbierto()).toBeUndefined();
      c.abrir(F({ id: 'fuera', status: 'validada' }));
      expect(c.gastoDelAbierto()).toBeUndefined();
    });

    /** G.9 — «Escribir el gasto ahora»: el POST, lo que quedó dicho en llano, y la cola se vuelve a pedir. */
    it('escribir el gasto ahora: dice cómo quedó y vuelve a pedir la cola', () => {
      montar();
      colaKepler().flush(RESP({ vales: [K({ gasto_kepler: LISTO_ABIERTA })] }));
      const add = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
      c.reintentarGasto('k1');
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/proofs/k1/reintentar-gasto'));
      req.flush({ id: 'k1', status: 'written', folio: '0000123', poliza: 'kdc22611/D/4', fecha: '2026-11-10', nota: null, intentos: 1, siguiente: null });
      // G-AUD.21: el aviso nombra la solicitud. G-AUD.18: la fila se va en el momento, antes de que vuelva la cola.
      expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', detail: 'Gasto de la solicitud 0000501: X-A-10 0000123 · póliza D 4 (nov 2026).' }));
      expect(c.esperanKepler()?.vales.some((v) => v.id === 'k1')).toBe(false);
      colaKepler().flush(RESP({ vales: [] }));
      expect(c.actuando()).toBeNull();
    });

    /** G-AUD.18 NEGATIVA: si no se escribió, la fila se queda (el aviso dice por qué). */
    it('⛔ «Todavía no se genera»: la fila NO se quita', () => {
      montar();
      colaKepler().flush(RESP({ vales: [K({ gasto_kepler: LISTO_ABIERTA })] }));
      c.reintentarGasto('k1');
      http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/proofs/k1/reintentar-gasto'))
        .flush({ id: 'k1', status: 'retry', folio: null, poliza: null, fecha: null, nota: 'Kepler no contestó', intentos: 1, siguiente: null });
      expect(c.esperanKepler()?.vales.some((v) => v.id === 'k1')).toBe(true);
      colaKepler().flush(RESP({ vales: [K({ gasto_kepler: LISTO_ABIERTA })] }));
    });

    /** G-AUD.14 — Un gasto que Kepler canceló: «Generar otra vez» gris, y el segundo clic confirma. */
    it('lo que Kepler canceló pide confirmar antes de escribir otro gasto', () => {
      montar();
      const CANCELADO: ComprobacionEnLaCola = { ...LISTO_ABIERTA, gasto: { id: 'k1', status: 'cancelled', folio: null, poliza: null, fecha: null,
        nota: 'Kepler canceló el gasto X-A-10 0000091 (póliza kdc22611/D/370): el vale vuelve a esperar su gasto; la Suite no lo reescribe sola («Reintentar el gasto»)', intentos: 1, siguiente: null } };
      colaKepler().flush(RESP({ vales: [K({ gasto_kepler: CANCELADO })] }));
      c.verPestana('kepler');
      fix.detectChanges();
      const botones = () => [...fix.nativeElement.querySelectorAll('.ap-kep button')].map((b: Element) => (b.textContent ?? '').trim());
      expect(botones().some((t) => t.startsWith('Generar gasto'))).toBe(false);
      expect(botones()).toContain('Generar otra vez · $1,000.00');
      expect(txt()).toContain('«Generar otra vez»');
      expect(txt()).not.toContain('Reintentar el gasto');
      // Primer clic: sólo pregunta. Nada viaja.
      (fix.nativeElement.querySelector('.ap-kep button.ap-kep-gen') as HTMLButtonElement).click();
      fix.detectChanges();
      http.expectNone((r) => r.url.endsWith('/reintentar-gasto'));
      expect(botones()).toContain('Sí, escribir otro · $1,000.00');
      // ⛔ El lugar del primer clic queda en «No»: un doble clic no escribe otro gasto (modern-web-guidance, dialog).
      expect((fix.nativeElement.querySelector('.ap-kep-conf button') as HTMLButtonElement).textContent?.trim()).toBe('No');
      // «No» lo deja como estaba.
      ([...fix.nativeElement.querySelectorAll('.ap-kep-conf button')].find((b: Element) => (b.textContent ?? '').trim() === 'No') as HTMLButtonElement).click();
      fix.detectChanges();
      expect(botones()).toContain('Generar otra vez · $1,000.00');
      http.expectNone((r) => r.url.endsWith('/reintentar-gasto'));
      // Confirmado: un POST.
      (fix.nativeElement.querySelector('.ap-kep button.ap-kep-gen') as HTMLButtonElement).click();
      fix.detectChanges();
      ([...fix.nativeElement.querySelectorAll('.ap-kep-conf button')].find((b: Element) => (b.textContent ?? '').includes('Sí, escribir otro')) as HTMLButtonElement).click();
      http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/proofs/k1/reintentar-gasto')).flush(null);
      colaKepler().flush(RESP({ vales: [] }));
    });

    it('G.16: la lectura distinta ofrece «Ya lo comparé · Generar» y manda lectura_comparada; «Generar gasto» no la manda', () => {
      const LECTURA: ComprobacionEnLaCola = { comprobacion: { listo: false, motivo: 'lectura_distinta', quien: 'sucursal', texto: 'La lectura del comprobante dice $6,000.00 y la solicitud $250.00: compáralos antes de generar el gasto' },
        escritura: { abierta: true, motivo: null, detalle: null }, gasto: null };
      montar();
      colaKepler().flush(RESP({ vales: [K({ id: 'l1', folio_solicitud: '0000801', importe: 250, gasto_kepler: LECTURA }), K({ id: 'g2', folio_solicitud: '0000802', gasto_kepler: LISTO_ABIERTA })] }));
      c.verPestana('kepler');
      fix.detectChanges();
      const botones = [...fix.nativeElement.querySelectorAll('.ap-kep-gen')] as HTMLButtonElement[];
      const comparar = botones.find((b) => /Ya lo comparé/.test(b.textContent ?? ''))!;
      expect((comparar.textContent ?? '').trim()).toBe('Ya lo comparé · Generar $250.00');
      expect(fix.nativeElement.textContent).toContain('compáralos antes de generar el gasto');
      comparar.click();
      const r1 = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/proofs/l1/reintentar-gasto'));
      expect(r1.request.body).toEqual({ lectura_comparada: true });
      r1.flush({ id: 'l1', status: 'written', folio: '0000130', poliza: 'kdc22611/D/7', fecha: '2026-11-21', nota: 'La lectura del comprobante decía $6000.00: la comparó X y generó el gasto', intentos: 1, siguiente: null });
      colaKepler().flush(RESP({ vales: [K({ id: 'g2', folio_solicitud: '0000802', gasto_kepler: LISTO_ABIERTA })] }));
      fix.detectChanges();
      (fix.nativeElement.querySelector('.ap-kep-gen') as HTMLButtonElement).click();
      const r2 = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/g2/reintentar-gasto'));
      expect(r2.request.body).toEqual({});
      r2.flush({ id: 'g2', status: 'written', folio: '0000131', poliza: 'kdc22611/D/8', fecha: '2026-11-21', nota: null, intentos: 1, siguiente: null });
      colaKepler().flush(RESP());
    });

    it('si no se escribe, dice el motivo del servidor (no un «listo» falso)', () => {
      montar();
      colaKepler().flush(RESP({ vales: [K({ gasto_kepler: LISTO_ABIERTA })] }));
      const add = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
      c.reintentarGasto('k1');
      http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/k1/reintentar-gasto'))
        .flush({ id: 'k1', status: 'pending', folio: null, poliza: null, fecha: null, nota: 'La escritura de gastos a Kepler todavía está apagada en esta base', intentos: 0, siguiente: null });
      expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warn', detail: 'La escritura de gastos a Kepler todavía está apagada en esta base' }));
      colaKepler().flush(RESP());
    });
  });

  /**
   * `[PGP.123]` G.UI.1c — **«Canceladas en Kepler»**, su propia lista (pedido de Francisco, 2026-11-16). Las canceladas
   * no esperan nada de Kepler: antes las que tenían gasto iban plegadas en la cola y las que no, en ninguna lista
   * (en prod: 14 vales, $267,457.05 capturados).
   */
  describe('[PGP.123] G.UI.1c la lista «Canceladas en Kepler»', () => {
    const K = (over: Partial<ValeEsperaKepler> = {}): ValeEsperaKepler => ({
      id: 'k1', folio_solicitud: '0000501', sucursal: '00', proveedor: 'PROVEEDOR DEMO', importe: 1000,
      created_by: 'demo.capturista', validated_by: 'demo.revisor', revisado_at: '2026-10-01T10:00:00.000Z',
      dias: 36, espera: 'falta_generar_gasto', hallazgo: false, kepler_estado: 'A', ...over,
    });
    const VALES = [
      K(),
      K({ id: 'h1', folio_solicitud: '0000503', espera: null, hallazgo: true, kepler_estado: 'C', importe: 0, importe_capturado: 712.43 }),
      K({ id: 's1', folio_solicitud: '0000505', espera: null, hallazgo: false, kepler_estado: 'C', importe: 0, importe_capturado: 5000 }),
    ];
    const colaKepler = () => http.expectOne((r) => r.url.includes('/finance/expenses/proofs/esperan-kepler'));
    const txt = () => fix.nativeElement.textContent as string;

    it('⛔ la cancelada SIN gasto también se ve, con lo capturado y su frase; partida de la que sí tenía gasto', () => {
      montar();
      colaKepler().flush({ vales: VALES, truncado: false, medido: true });
      c.verPestana('canceladas');
      fix.detectChanges();
      const t = txt();
      expect(t).toContain('2 canceladas por revisar · $5,712.43');
      expect(t).toContain('con su gasto ya generado: 1 · sin gasto: 1');
      expect(t).toContain('Con su gasto ya generado: ¿salió dinero?');
      expect(t).toContain('Sin gasto: ¿se volvió a capturar con otro folio?');
      // El renglón no repite el título de su sección: dice lo que dejó Kepler y quién capturó y revisó.
      expect((t.match(/¿salió dinero\?/g) ?? []).length).toBe(1);
      expect(t).toContain('$5,000.00');
      expect(t).toContain('en Kepler quedó en $0.00 · capturó');
      // Lo que no tiene: todavía no hay cómo darlas por revisadas, y se dice.
      expect(t).toContain('Todavía no hay cómo darlas por revisadas');
      expect(t).not.toContain('0000501');
    });

    it('ningún vale está en dos listas: las dos suman lo que trae la cola', () => {
      montar();
      colaKepler().flush({ vales: VALES, truncado: false, medido: true });
      const k = c.conteo('kepler'), x = c.conteo('canceladas');
      expect(k.n + x.n).toBe(VALES.length);
      expect(k).toEqual({ n: 1, monto: 1000 });
      expect(x).toEqual({ n: 2, monto: 5712.43 });
    });

    it('⛔ sin leer Kepler no afirma que no hay canceladas', () => {
      montar();
      colaKepler().flush('boom', { status: 500, statusText: 'Server Error' });
      c.verPestana('canceladas');
      fix.detectChanges();
      expect(txt()).toContain('no se puede saber qué se canceló');
      expect(txt()).not.toContain('Ningún vale comprobado tiene su solicitud cancelada');
    });

    it('vacía y medida, lo dice', () => {
      montar();
      colaKepler().flush({ vales: [K()], truncado: false, medido: true });
      c.verPestana('canceladas');
      fix.detectChanges();
      expect(txt()).toContain('Ningún vale comprobado tiene su solicitud cancelada en Kepler.');
    });

    /**
     * `[PGP.123]` G.UI.1e — Cerrar el caso: cada renglón ofrece lo que su pista permite (ligar, sólo a una recaptura libre;
     * rechazar, sólo si la recaptura ya tiene su vale) y siempre «Ya lo revisé». Lo revisado va plegado, con quién y qué.
     */
    const PISTA = (recapturas: { folio: string; estado: string; fecha: string | null; con_vale: boolean }[]) =>
      ({ forma_pago: 'efectivo', pagos: [], recapturas, gasto_vivo: null });
    const CERRABLES = [
      K({ id: 'l1', folio_solicitud: '0010142', espera: null, kepler_estado: 'C', importe: 0, importe_capturado: 5000, cancelada_revisada: null,
        pista_cancelada: PISTA([{ folio: '0010181', estado: 'N', fecha: '2026-10-07', con_vale: false }]) }),
      K({ id: 'r1', folio_solicitud: '0000503', espera: null, hallazgo: true, kepler_estado: 'C', importe: 0, importe_capturado: 712.43, cancelada_revisada: null,
        pista_cancelada: PISTA([{ folio: '0000600', estado: 'A', fecha: '2026-10-08', con_vale: true }]) }),
      K({ id: 'ok', folio_solicitud: '0000504', espera: null, hallazgo: true, kepler_estado: 'C', importe: 0, importe_capturado: 100,
        cancelada_revisada: { por: 'Nombre Demo', at: '2026-11-16T18:00:00.000Z', nota: 'Se capturó otra vez a mano' }, pista_cancelada: PISTA([]) }),
    ];
    const botones = () => [...fix.nativeElement.querySelectorAll('.ap-kep-acc button')].map((b: Element) => b.textContent?.trim());

    it('G.UI.1e: lo pendiente se cierra con lo que permite su pista; lo revisado va plegado, con quién y qué', () => {
      montar();
      colaKepler().flush({ vales: CERRABLES, truncado: false, medido: true });
      c.verPestana('canceladas');
      fix.detectChanges();
      expect(botones()).toEqual(['Rechazar por repetido', 'Ya lo revisé', 'Ligar a XA1501-0010181', 'Ya lo revisé']);
      expect(c.conteo('canceladas')).toEqual({ n: 2, monto: 5712.43 });
      expect(txt()).toContain('2 canceladas por revisar · $5,712.43');
      expect(txt()).toContain('revisadas: 1');
      expect(txt()).toContain('Revisó Nombre Demo el 16/11/26: Se capturó otra vez a mano');
      expect(txt()).toContain('ciérrala');
    });

    it('⛔ sin la migración (el servidor no manda la revisión) no ofrece cerrar, y lo dice', () => {
      montar();
      colaKepler().flush({ vales: CERRABLES.slice(0, 1).map((v) => ({ ...v, cancelada_revisada: undefined })), truncado: false, medido: true });
      c.verPestana('canceladas');
      fix.detectChanges();
      expect(botones()).toEqual([]);
      expect(txt()).toContain('Todavía no hay cómo darlas por revisadas');
    });

    it('abrir el cierre lleva el modo y el folio; al terminar, avisa y vuelve a pedir la cola', () => {
      montar();
      colaKepler().flush({ vales: CERRABLES, truncado: false, medido: true });
      c.verPestana('canceladas');
      fix.detectChanges();
      const ligar = [...fix.nativeElement.querySelectorAll('.ap-kep-acc button')].find((b: Element) => b.textContent?.includes('Ligar')) as HTMLButtonElement;
      ligar.click();
      expect(c.cierre()).toEqual({ vale: CERRABLES[0], modo: 'ligar', folio: '0010181' });
      const add = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
      c.alCerrarCancelada({ modo: 'ligar', id: 'l1', folio: '0010181' });
      expect(c.cierre()).toBeNull();
      expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', detail: 'El vale ahora es de la solicitud XA1501-0010181.' }));
      colaKepler().flush({ vales: [], truncado: false, medido: true });
    });
  });

  /**
   * `[GX.98]` La barra «Por departamento» con el departamento de Kepler, en Hoy y en Atrasados. Un
   * vale repartido entra en cada departamento con su parte («$750 de $1,250»).
   */
  describe('[GX.98] por departamento de Kepler', () => {
    const G = (clave: string, etiqueta: string, ids: string[], monto: number) => ({ clave, etiqueta, origen: 'kepler' as const, n: ids.length, monto, ids });
    const deps = (...xs: [string, string, number][]) => xs.map(([clave, nombre, importe]) => ({ clave, nombre, importe }));

    it('el renglón dice el departamento de Kepler, no «Sucursal NN»', () => {
      montar(DIA({ filas: [F({ id: 'a1', departamento: 'Sucursal 00', departamentos: deps(['A', 'MORELIA ABASTOS', 150]) })] }));
      expect(c.departamentosTexto(c.visibles()[0])).toBe('MORELIA ABASTOS');
    });

    it('repartido: el principal y «y N más»; la lista completa con sus partes', () => {
      const p = F({ departamentos: deps(['A', 'MORELIA', 750], ['B', 'CANINDO', 500]) });
      montar();
      expect(c.departamentosTexto(p)).toBe('MORELIA y 1 más');
      expect(c.departamentosTitulo(p)).toContain('CANINDO: $500.00');
    });

    it('⛔ sin departamento y sin leer se dicen distinto; un servidor viejo no inventa', () => {
      montar();
      expect(c.departamentosTexto(F({ departamentos: [] }))).toBe('sin departamento en Kepler');
      expect(c.departamentosTexto(F({ departamentos: null }))).toBe('departamento sin leer en Kepler');
      expect(c.departamentosTexto(F({ departamentos: undefined, solicitante: 'LOGISTICA' }))).toBe('LOGISTICA');
    });

    it('⭐ con un departamento elegido, el repartido muestra SU parte', () => {
      const repartido = F({ id: 'a1', importe: 1250, departamentos: deps(['A', 'MORELIA', 750], ['B', 'CANINDO', 500]) });
      montar(DIA({ filas: [repartido], entrada: { total: 1, monto_total: 1250, por_fecha: [],
        por_departamento: [G('dep:A', 'MORELIA', ['a1'], 750), G('dep:B', 'CANINDO', ['a1'], 500)] } }));
      c.grupo.set('dep:B');
      expect(c.parteEnGrupo(repartido)).toBe(500);
      c.grupo.set(null);
      expect(c.parteEnGrupo(repartido)).toBeNull();
    });

    it('un vale de un solo departamento no dice «de»: su parte es todo', () => {
      const uno = F({ id: 'a1', importe: 150, departamentos: deps(['A', 'MORELIA', 150]) });
      montar();
      c.grupo.set('dep:A');
      expect(c.parteEnGrupo(uno)).toBeNull();
    });

    it('Atrasados tiene su propia barra, y elegir un grupo filtra sus vales', () => {
      montar(DIA({
        atrasados: [A({ id: 'x1' }), A({ id: 'x2' })], atrasados_total: { n: 2, monto: 600 },
        atrasados_por_departamento: [G('dep:A', 'MORELIA', ['x1'], 300), G('dep:B', 'CANINDO', ['x2'], 300)],
      }));
      c.verPestana('atrasados');
      expect(c.gruposVisibles().map((g) => g.etiqueta)).toEqual(['MORELIA', 'CANINDO']);
      expect(c.totalSinGrupo()).toBe(2);
      c.grupo.set('dep:B');
      expect(c.visibles().map((v) => v.id)).toEqual(['x2']);
    });

    it('cambiar de pestaña suelta el grupo (no arrastra un filtro que no se ve)', () => {
      montar();
      c.grupo.set('dep:A');
      c.verPestana('atrasados');
      expect(c.grupo()).toBeNull();
    });

    it('un servidor viejo sin grupos de atrasados: no hay barra (no se inventan)', () => {
      montar(DIA({ atrasados: [A({ id: 'x1' })], atrasados_total: { n: 1, monto: 300 } }));
      c.verPestana('atrasados');
      expect(c.gruposVisibles()).toEqual([]);
    });
  });

  /**
   * `[GX.100]` **Decidir o actualizar no regresa al inicio.** Reportado por el usuario (2026-11-06):
   * después de aprobar o al tocar «Actualizar», la lista se cambiaba por «Cargando…», la vista saltaba
   * arriba y se perdía el departamento elegido.
   */
  describe('[GX.100] sin regresar al inicio', () => {
    const G = (clave: string, ids: string[]) => ({ clave, etiqueta: clave, origen: 'kepler' as const, n: ids.length, monto: 100, ids });
    const conGrupos = () => DIA({ entrada: { total: 2, monto_total: 150, por_fecha: [], por_departamento: [G('dep:A', ['a1']), G('dep:B', ['a2'])] } });

    it('⭐ después de aprobar, la lista NO se quita mientras llega la nueva', () => {
      montar(conGrupos());
      c.aprobar({ vale: c.visibles()[0], provisional: false, comprobante_esperado_at: null });
      http.expectOne((r) => r.url.endsWith('/a1/approve')).flush({ ok: true });
      expect(c.cargando()).toBe(false);
      expect(c.actualizando()).toBe(true);
      fix.detectChanges();
      expect(fix.nativeElement.textContent).not.toContain('Cargando…');
      expect(fix.nativeElement.querySelector('.ap-lista')).not.toBeNull();
      http.expectOne((r) => r.url.includes('/del-dia')).flush(conGrupos());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
      expect(c.actualizando()).toBe(false);
    });

    it('⭐ el departamento elegido se conserva al actualizar', () => {
      montar(conGrupos());
      c.grupo.set('dep:B');
      c.cargar(true);
      http.expectOne((r) => r.url.includes('/del-dia')).flush(conGrupos());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
      expect(c.grupo()).toBe('dep:B');
    });

    it('si el departamento elegido ya no tiene nada, se suelta (si no, no habría cómo quitarlo)', () => {
      montar(conGrupos());
      c.grupo.set('dep:B');
      c.cargar(true);
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA({ entrada: { total: 1, monto_total: 100, por_fecha: [], por_departamento: [G('dep:A', ['a1'])] } }));
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
      expect(c.grupo()).toBeNull();
    });

    /** ⛔ Una actualización que falla no borra la lista buena: se avisa y se queda lo de antes. */
    it('⛔ si la actualización silenciosa falla, la lista se queda y no aparece un error de pantalla', () => {
      montar();
      const antes = c.datos();
      c.cargar(true);
      http.expectOne((r) => r.url.includes('/del-dia')).flush('boom', { status: 500, statusText: 'Server Error' });
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
      expect(c.datos()).toBe(antes);
      expect(c.error()).toBe('');
      expect(c.actualizando()).toBe(false);
    });

    it('la primera carga sí avisa «Cargando…» (no hay nada que conservar)', () => {
      fix = TestBed.createComponent(FinanzasAprobacionGastosComponent);
      c = fix.componentInstance;
      fix.detectChanges();
      expect(c.cargando()).toBe(true);
      http.expectOne((r) => r.url.includes('/del-dia')).flush(DIA());
      http.expectOne((r) => r.url.includes('/reaperturas/pendientes')).flush([]);
    });
  });

  /**
   * `[GX.105]` **Las tres listas en una lista desplegable** (pedido del usuario, 2026-11-09). Al
   * entrar es SIEMPRE la bandeja de hoy; si está vacía y hay atrasados, el aviso ofrece ir a ellos:
   * con la lista cerrada sólo se ve la bandeja, y los atrasados quedarían escondidos detrás de un 0.
   */
  describe('[GX.105] la lista desplegable y la bandeja de hoy primero', () => {
    const HOY_VACIO = (over: Partial<GastosDelDia> = {}) => DIA({
      total: 0, monto_total: 0, filas: [],
      etapas: { entrada: { n: 0, monto: 0 }, aprobados: { n: 0, monto: 0 }, rechazados: { n: 0, monto: 0 }, sin_etapa: { n: 0, monto: 0 } },
      entrada: { total: 0, monto_total: 0, por_fecha: [], por_departamento: [] },
      atrasados: [A({ id: 'x1' }), A({ id: 'x2' })], atrasados_total: { n: 121, monto: 750284.07 },
      ...over,
    });
    /** Sin la lista de atrasados (un servidor viejo o una respuesta a medias): no se midieron. */
    const SIN_LISTA_DE_ATRASADOS = () => {
      const d = HOY_VACIO() as unknown as Record<string, unknown>;
      delete d['atrasados'];
      return d as unknown as GastosDelDia;
    };
    /** La lista desplegable cerrada: dice la lista que se ve, con su número y su monto. */
    const cerrada = () => fix.nativeElement.querySelector('.ap-listas p-select') as HTMLElement;
    const elegir = async (p: 'entrada' | 'atrasados' | 'kepler') => {
      c.verPestana(p);
      fix.detectChanges();
      await fix.whenStable(); // ngModel escribe el valor en el ciclo siguiente
      fix.detectChanges();
    };

    it('⛔ al entrar es siempre la bandeja de hoy, aunque esté vacía y haya atrasados', () => {
      montar(HOY_VACIO());
      expect(c.pestana()).toBe('entrada');
    });

    it('la bandeja vacía ofrece ir a los atrasados, con su número y su monto', () => {
      montar(HOY_VACIO());
      const boton = fix.nativeElement.querySelector('.ap-vacio .ap-ver-atr') as HTMLButtonElement;
      expect(boton.textContent).toContain('Ver los 121 atrasados · $750,284.07');
      boton.click();
      expect(c.pestana()).toBe('atrasados');
    });

    it('⛔ sin atrasados no hay botón: no se manda a buscar lo que no hay', () => {
      montar(HOY_VACIO({ atrasados: [], atrasados_total: { n: 0, monto: 0 } }));
      expect(fix.nativeElement.querySelector('.ap-ver-atr')).toBeNull();
    });

    it('⛔ con los atrasados sin medir tampoco: no se sabe si hay algo allá', () => {
      montar(SIN_LISTA_DE_ATRASADOS());
      expect(fix.nativeElement.querySelector('.ap-ver-atr')).toBeNull();
    });

    it('la pestaña que viene en la URL se respeta', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [FinanzasAprobacionGastosComponent],
        providers: [provideHttpClient(), provideHttpClientTesting(), { provide: LOCALE_ID, useValue: 'es-MX' }, BuscadorGastosEstado,
          { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ pestana: 'kepler' }) } } }],
      });
      http = TestBed.inject(HttpTestingController);
      montar(HOY_VACIO());
      expect(c.pestana()).toBe('kepler');
    });

    it('es UNA lista desplegable con nombre; ya no hay pestañas sin panel', () => {
      montar();
      expect(fix.nativeElement.querySelectorAll('.ap-listas p-select').length).toBe(1);
      expect(fix.nativeElement.querySelector('[aria-label="Qué lista ver"]')).not.toBeNull();
      expect(fix.nativeElement.querySelector('[role="tablist"]')).toBeNull();
    });

    /**
     * ⛔ Visto en la pantalla viva (2026-11-09): la lista desplegable llevaba la clase «ap-lista», que
     * es la de la lista de vales (flex en columna, min-width 0). Se iba a todo lo ancho, la etiqueta se
     * encogía a «A…» y la flecha caía a otra línea. Una prueba no mide pixeles, pero sí el choque.
     */
    it('⛔ la lista desplegable no comparte clase con la lista de vales', () => {
      montar();
      const select = fix.nativeElement.querySelector('.ap-listas p-select') as HTMLElement;
      expect(select.classList).not.toContain('ap-lista');
      expect([...fix.nativeElement.querySelectorAll('.ap-lista')].every((e: Element) => e.tagName === 'SECTION')).toBe(true);
    });

    it('cerrada dice la lista que se ve: en cero sin «$0.00»; con algo, el número y el monto', async () => {
      montar(HOY_VACIO());
      await elegir('entrada');
      expect(cerrada().querySelector('.ap-op-t')?.textContent?.trim()).toBe('Bandeja de hoy');
      expect(cerrada().querySelector('.ap-op-n')?.textContent?.trim()).toBe('0');
      expect(cerrada().querySelector('.ap-op-n')?.classList).toContain('vacio');
      expect(cerrada().querySelector('.ap-op-m')).toBeNull();
      expect(cerrada().textContent).not.toContain('$0.00');
      await elegir('atrasados');
      expect(cerrada().querySelector('.ap-op-t')?.textContent?.trim()).toBe('Atrasados');
      expect(cerrada().querySelector('.ap-op-n')?.textContent?.trim()).toBe('121');
      expect(cerrada().querySelector('.ap-op-m')?.textContent).toContain('750,284.07');
    });

    it('⛔ atrasados sin medir: la lista dice «— sin medir», nunca 0', async () => {
      montar(SIN_LISTA_DE_ATRASADOS());
      await elegir('atrasados');
      expect(cerrada().querySelector('.ap-op-n')?.textContent?.trim()).toBe('—');
      expect(cerrada().textContent).toContain('sin medir');
    });
  });

  /**
   * [PGP.122.23] «Solicitudes · cancelaciones»: lo que pide decisión cuenta en el selector y se avisa desde las otras listas;
   * sin la lista no se dice 0.
   */
  describe('[PGP.122.23] Solicitudes · cancelaciones', () => {
    const responder = (lista: CancelacionesDeSolicitudes | 'error') => {
      const req = http.expectOne((x) => x.url.endsWith('/finance/expenses/cancelaciones'));
      if (lista === 'error') req.flush('boom', { status: 500, statusText: 'Server Error' }); else req.flush(lista);
      fix.detectChanges();
    };

    it('cuenta las que esperan decisión, con su monto', () => {
      montar();
      responder({ ...SIN_CANCELACIONES(), por_autorizar: [PEDIDA(), PEDIDA({ id: 'c2', importe: 840 })] });
      expect(c.conteo('cancelaciones')).toEqual({ n: 2, monto: 2000 });
    });

    it('desde la bandeja se avisa que te piden cancelar, con su cifra y un camino', () => {
      montar();
      responder({ ...SIN_CANCELACIONES(), por_autorizar: [PEDIDA()] });
      expect(fix.nativeElement.textContent).toContain('Te piden cancelar 1 solicitud aprobada');
      const ver = [...fix.nativeElement.querySelectorAll('button')]
        .find((b) => (b as HTMLButtonElement).textContent?.includes('Ver cancelaciones')) as HTMLButtonElement;
      ver.click();
      fix.detectChanges();
      expect(c.pestana()).toBe('cancelaciones');
      // En su propia lista el aviso ya no se repite; se ve la solicitud.
      expect(fix.nativeElement.textContent).not.toContain('Te piden cancelar');
      expect(fix.nativeElement.textContent).toContain('0000635');
    });

    it('sin ninguna, no hay aviso', () => {
      montar();
      responder(SIN_CANCELACIONES());
      expect(fix.nativeElement.textContent).not.toContain('Te piden cancelar');
    });

    it('⛔ si la lista no llegó, no se afirma nada (ni 0 ni aviso)', () => {
      montar();
      responder('error');
      expect(c.cancelacionesSol()).toBeNull();
      expect(c.cancelacionesError()).toBeTruthy();
      expect(fix.nativeElement.textContent).not.toContain('Te piden cancelar');
    });
  });

  /**
   * `[PGP.122.23]` DS76 (Francisco, 2026-12-08, en la revisión local con «Papelería Tony»): «ya no se quiere» NO es un
   * rechazo. Rechazar le decía a quien la pidió «Te lo devolvieron… Captúralo de nuevo» y no dejaba registro de la
   * cancelación. Quien autoriza la cancela desde el vale: queda en «Solicitudes · cancelaciones» y se le avisa.
   */
  describe('[PGP.122.23] DS76: quien autoriza cancela la solicitud desde el vale', () => {
    const comoUsuario = (username: string, full_name?: string) =>
      TestBed.inject(AuthService).user.set({ sub: 'u1', username, full_name, exp: 0, iat: 0 } as JwtPayload & { full_name?: string });
    const nace = (status: string | null) => ({ status, nota: null, siguiente: null, intentos: 0 });
    /** Abre el vale y contesta su consulta a Kepler: `nace_en_la_suite` = null es una capturada en Kepler. */
    const abrirCon = (v: ExpedienteDelDia, n: ReturnType<typeof nace> | null) => {
      for (const r of http.match((x) => x.url.includes('/kepler-autorizacion'))) r.flush({});
      c.abrir(v);
      for (const r of http.match((x) => x.url.includes('/kepler-autorizacion'))) {
        r.flush({ [v.id]: { estado: null, solicitud: null, suite: null, ...(n ? { nace_en_la_suite: n } : {}) } });
      }
      fix.detectChanges();
      // La nacida en la Suite pide lo que su firma escribiría en Kepler; no es lo que se prueba aquí.
      for (const r of http.match((x) => /\/solicitudes\/[^/]+\/detalle$/.test(x.url))) r.flush('no', { status: 404, statusText: 'Not Found' });
      fix.detectChanges();
    };
    const SIN_FIRMAR = () => F({ id: 'vn', folio_solicitud: '', status: 'recibida', proveedor: 'PAPELERÍA TONY', importe: 348 });

    it('la solicitud de la Suite sin firmar ofrece «Cancelar solicitud…» además de aprobar y rechazar', () => {
      comoUsuario('jesus.carrillo', 'Jesús Carrillo');
      montar();
      abrirCon(SIN_FIRMAR(), nace('pending'));
      const acc = c.accionesDelVisor(c.abierto());
      expect(acc).toEqual(expect.arrayContaining(['aprobar', 'rechazar', 'cancelar_como_autoriza']));
      // En el panel, junto a Rechazar.
      const botones = [...document.body.querySelectorAll('button')].map((b) => b.textContent?.replace(/\s+/g, ' ').trim());
      expect(botones).toContain('Cancelar solicitud…');
    });

    /** ⛔ Pruebas NEGATIVAS: donde no aplica, no se ofrece (cada una ya tiene su propio camino). */
    it('⛔ no se ofrece en la capturada en Kepler, en la firmada ni en la propia', () => {
      comoUsuario('jesus.carrillo', 'Jesús Carrillo');
      montar();
      abrirCon(F({ id: 'vk', folio_solicitud: '0000077', status: 'recibida' }), null);
      expect(c.accionesDelVisor(c.abierto())).not.toContain('cancelar_como_autoriza');
      // Firmada: ya tiene folio en Kepler; se cancela con «Cancelar en Kepler…».
      abrirCon(F({ id: 'vf', folio_solicitud: '0000091', status: 'validada' }), nace('seen_in_ods'));
      expect(c.accionesDelVisor(c.abierto())).not.toContain('cancelar_como_autoriza');
      // Sin folio pero ya en camino a Kepler (la escritura salió): tampoco.
      abrirCon(F({ id: 'vw', folio_solicitud: '', status: 'recibida' }), nace('written'));
      expect(c.accionesDelVisor(c.abierto())).not.toContain('cancelar_como_autoriza');
      // La propia se cancela en «Mis gastos».
      comoUsuario('maria.tesoreria');
      abrirCon(SIN_FIRMAR(), nace('pending'));
      expect(c.accionesDelVisor(c.abierto())).not.toContain('cancelar_como_autoriza');
    });

    it('de punta a punta: el botón abre el motivo, manda el payload de la pantalla, avisa y recarga', () => {
      comoUsuario('jesus.carrillo', 'Jesús Carrillo');
      montar();
      const add = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
      abrirCon(SIN_FIRMAR(), nace('pending'));
      const boton = [...document.body.querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Cancelar solicitud…')) as HTMLButtonElement;
      boton.click();
      fix.detectChanges();
      expect(c.paraCancelar()?.id).toBe('vn');
      expect(document.body.textContent).toContain('Nadie la ha firmado: se cancela al confirmar y le avisamos a quien la pidió.');
      const txt = document.getElementById('cs-motivo') as HTMLTextAreaElement;
      txt.value = 'La solicitaron cancelar, ya no se compra';
      txt.dispatchEvent(new Event('input'));
      fix.detectChanges();
      const confirmar = [...document.body.querySelectorAll('p-dialog button')]
        .find((b) => b.textContent?.includes('Cancelar solicitud ·')) as HTMLButtonElement;
      confirmar.click();
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/cancelaciones/desde-aprobacion'));
      expect(req.request.body).toEqual({ proof_id: 'vn', motivo: 'La solicitaron cancelar, ya no se compra' });
      req.flush({ id: 'c7', proof_id: 'vn', estado: 'executed', resultado: 'Cancelada antes de firmarse: Kepler no la tenía' });
      fix.detectChanges();
      expect(add).toHaveBeenCalledWith(expect.objectContaining({
        severity: 'info', summary: 'Solicitud cancelada',
        detail: 'Cancelada antes de firmarse: Kepler no la tenía (la solicitud sin folio de PAPELERÍA TONY por $348.00 con IVA). Le avisamos a quien la pidió.',
      }));
      expect(c.paraCancelar()).toBeNull();
      expect(c.abierto()).toBeNull();
      // Recarga la bandeja (y con ella la lista de cancelaciones).
      http.expectOne((r) => r.url.includes('/finance/expenses/proofs/del-dia')).flush(DIA());
      http.match((r) => r.url.includes('/reaperturas/pendientes')).forEach((r) => r.flush([]));
    });

    it('si el servidor no deja, lo dice y el diálogo se queda con el motivo', () => {
      comoUsuario('jesus.carrillo', 'Jesús Carrillo');
      montar();
      abrirCon(SIN_FIRMAR(), nace('pending'));
      c.paraCancelar.set(c.abierto());
      fix.detectChanges();
      const txt = document.getElementById('cs-motivo') as HTMLTextAreaElement;
      txt.value = 'Ya no se necesita la compra';
      txt.dispatchEvent(new Event('input'));
      fix.detectChanges();
      ([...document.body.querySelectorAll('p-dialog button')]
        .find((b) => b.textContent?.includes('Cancelar solicitud ·')) as HTMLButtonElement).click();
      http.expectOne((r) => r.url.endsWith('/cancelaciones/desde-aprobacion'))
        .flush({ message: 'Esta solicitud ya se cerró.' }, { status: 409, statusText: 'Conflict' });
      fix.detectChanges();
      expect(c.paraCancelar()?.id).toBe('vn');
      expect(document.body.textContent).toContain('Esta solicitud ya se cerró.');
    });
  });
});

