import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import type { BandejaDeSemanasHttp, ReversoDeSemanaHttp, SemanaDeAhorroHttp, SemanaEnLaBandejaHttp } from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroComponent } from './rh-caja-de-ahorro.component';

/**
 * `[CAH.1.2]` **La bandeja de semanas de caja de ahorro.**
 *
 * Lo que se prueba es lo que puede estar mal sin que se vea en pantalla: una cifra que suma el
 * universo equivocado, un botón que aparece para quien no puede, y el doble clic.
 */
const semana = (x: Partial<SemanaEnLaBandejaHttp>): SemanaEnLaBandejaHttp => ({
  semana: '2026-10-17', personas: 10, ahorro: '100000', prestamo: '50000',
  conflictos: 0, asentados: 0, deberia: 10, estado: 'lista', ...x,
});

const bandeja = (semanas: SemanaEnLaBandejaHttp[], ultima: string | null = '2026-10-17'): BandejaDeSemanasHttp =>
  ({ semanas, desde: '2026-06-13', ultimaSemanaConDato: ultima, datoRecibidoEl: '2026-10-30T15:36:28.000Z' });

const detalle = (x: Partial<SemanaDeAhorroHttp> = {}): SemanaDeAhorroHttp => ({
  semana: '2026-10-17',
  asientos: [{ employeeCode: '1234', nombre: 'Ana López', semana: '2026-10-17', concepto: '056',
    centavos: '15000', periodFrom: '2026-10-17', periodTo: '2026-10-23', paidOn: '2026-10-23', documentos: ['d1'] }],
  conflictos: [], copiasDescartadas: 0, puedeAsentarse: true,
  totales: { ahorro: '15000', prestamo: '0' }, renglonesLeidos: 1, ...x,
});

interface Doble {
  registrar: ReturnType<typeof vi.fn>;
  semana: ReturnType<typeof vi.fn>;
}

async function montar(opciones: {
  semanas?: SemanaEnLaBandejaHttp[];
  ultima?: string | null;
  puedeAsentar?: boolean;
  det?: SemanaDeAhorroHttp;
  registro?: Subject<unknown>;
}) {
  const doble: Doble = {
    semana: vi.fn(() => of(opciones.det ?? detalle())),
    registrar: vi.fn(() => opciones.registro ?? of({ semana: '2026-10-17', asentados: 1, yaEstaban: 0, entradas: [] })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroComponent],
    providers: [
      { provide: CajaDeAhorroService, useValue: { ...doble, bandeja: () => of(bandeja(opciones.semanas ?? [], opciones.ultima === undefined ? '2026-10-17' : opciones.ultima)) } },
      { provide: PermissionsService, useValue: { has: (p: string) => !!opciones.puedeAsentar && p === Permission.HR_CAJA_AHORRO_ASENTAR } },
    ],
  });
  // ⛔ Los servicios de PrimeNG van REALES: `p-toast` y `p-confirmDialog` se suscriben a sus
  // observables al nacer, y un doble sin ellos revienta el montaje antes de probar nada.
  const confirmacion = new ConfirmationService();
  vi.spyOn(confirmacion, 'confirm').mockImplementation((c) => { c.accept?.(); return confirmacion; });
  TestBed.overrideComponent(RhCajaDeAhorroComponent, {
    set: { providers: [{ provide: ConfirmationService, useValue: confirmacion }, MessageService] },
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  return { fix, cmp: fix.componentInstance, doble };
}

describe('[CAH.1.2] la bandeja de caja de ahorro', () => {
  describe('las cifras de arriba', () => {
    it('⛔ «Falta registrar» suma SÓLO lo que falta: ni lo registrado ni lo detenido', async () => {
      const { cmp } = await montar({ semanas: [
        semana({ semana: '2026-10-17', ahorro: '100000', prestamo: '50000', estado: 'lista' }),
        semana({ semana: '2026-10-10', ahorro: '900000', prestamo: '0', estado: 'asentada', asentados: 10 }),
        semana({ semana: '2026-10-03', ahorro: '700000', prestamo: '0', estado: 'detenida', conflictos: 2 }),
        semana({ semana: '2026-09-26', ahorro: '20000', prestamo: '0', estado: 'parcial', asentados: 4 }),
      ] });
      const k = cmp.kpis();
      expect(k[0].value).toBe(2);                     // lista + parcial
      expect(k[1].value).toBe(1);                     // detenida
      expect(k[2].value).toBe('$1,700.00');           // 100000 + 50000 + 20000
    });

    it('las detenidas se marcan en mal, y sin detenidas no', async () => {
      const con = await montar({ semanas: [semana({ estado: 'detenida', conflictos: 1 })] });
      expect(con.cmp.kpis()[1].tone).toBe('bad');
      const sin = await montar({ semanas: [semana({ estado: 'lista' })] });
      expect(sin.cmp.kpis()[1].tone).toBe('default');
    });

    it('un importe ilegible no tumba la cifra ni se cuenta como cero callado', async () => {
      const { cmp } = await montar({ semanas: [
        semana({ ahorro: 'no es un número', prestamo: '0' }),
        semana({ semana: '2026-10-10', ahorro: '30000', prestamo: '0' }),
      ] });
      expect(cmp.kpis()[2].value).toBe('$300.00');
    });
  });

  describe('⛔ el aviso de que el dato dejó de llegar', () => {
    it('sale cuando la última semana con dato ya quedó vieja', async () => {
      const { fix } = await montar({ semanas: [semana({})], ultima: '2026-01-10' });
      expect((fix.nativeElement as HTMLElement).querySelector('.ca-aviso')).not.toBeNull();
    });

    it('⛔ y el vacío NO dice lo mismo si nunca llegó dato que si nadie ahorró', async () => {
      const nunca = await montar({ semanas: [], ultima: null });
      expect(nunca.cmp.pistaDelVacio()).toContain('todavía no trae');
      const hubo = await montar({ semanas: [], ultima: '2026-10-17' });
      expect(hubo.cmp.pistaDelVacio()).toContain('Ninguna semana');
    });
  });

  describe('quién puede registrar', () => {
    it('⛔ sin el permiso de asentar, el botón NO existe (no está sólo apagado)', async () => {
      const { fix, cmp } = await montar({ semanas: [semana({})], puedeAsentar: false });
      cmp.abrir(semana({}));
      fix.detectChanges();
      await fix.whenStable();
      fix.detectChanges();
      const textos = [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].map((b) => b.textContent ?? '');
      expect(textos.some((t) => t.includes('Registrar'))).toBe(false);
    });

    it('con el permiso, el botón aparece', async () => {
      const { fix, cmp } = await montar({ semanas: [semana({})], puedeAsentar: true });
      cmp.abrir(semana({}));
      fix.detectChanges();
      await fix.whenStable();
      fix.detectChanges();
      const textos = [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].map((b) => b.textContent ?? '');
      expect(textos.some((t) => t.includes('Registrar la semana'))).toBe(true);
    });
  });

  describe('registrar', () => {
    it('⛔ el doble clic NO registra dos veces', async () => {
      const nunca = new Subject<unknown>();      // la respuesta no llega: el botón sigue en vuelo
      const { cmp, doble } = await montar({ semanas: [semana({})], puedeAsentar: true, registro: nunca });
      cmp.confirmar(detalle());
      cmp.confirmar(detalle());
      expect(doble.registrar).toHaveBeenCalledTimes(1);
    });

    // ⛔⛔ **Esta prueba cambió de afirmación en `[CAH.1.3]`, a propósito.** Nació exigiendo que
    // la confirmación dijera «no se puede deshacer desde aquí», que era verdad mientras el acto
    // de deshacer no existía. Con el reverso construido esa frase pasó a ser **falsa**, y una
    // prueba que exige una mentira es peor que no tenerla. Conserva su intención —la
    // confirmación dice la verdad sobre deshacer— y exige lo que ahora es cierto: que cuesta
    // dos firmas. La afirmación vieja queda exigida al revés, para que no vuelva sola.
    it('⛔ la confirmación dice lo que cuesta deshacerlo, y ya NO que no se puede', async () => {
      let visto = '';
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [RhCajaDeAhorroComponent],
        providers: [
          { provide: CajaDeAhorroService, useValue: { bandeja: () => of(bandeja([semana({})])), semana: () => of(detalle()), registrar: () => of({ semana: '2026-10-17', asentados: 1, yaEstaban: 0, entradas: [] }) } },
          { provide: PermissionsService, useValue: { has: () => true } },
        ],
      });
      const confirmacion = new ConfirmationService();
      vi.spyOn(confirmacion, 'confirm').mockImplementation((c) => { visto = c.message ?? ''; return confirmacion; });
      TestBed.overrideComponent(RhCajaDeAhorroComponent, {
        set: { providers: [{ provide: ConfirmationService, useValue: confirmacion }, MessageService] },
      });
      await TestBed.compileComponents();
      const fix = TestBed.createComponent(RhCajaDeAhorroComponent);
      fix.detectChanges();
      fix.componentInstance.confirmar(detalle());
      expect(visto).toContain('dos firmas de dos personas distintas');
      expect(visto).not.toContain('No se puede deshacer');
      expect(visto).toContain('$150.00');
    });
  });

  describe('el estado se lee en palabras, no por color', () => {
    it('cada estado tiene su palabra y su severidad', async () => {
      const { cmp } = await montar({ semanas: [] });
      expect(cmp.estado(semana({ estado: 'detenida' }))).toBe('Detenida');
      expect(cmp.severidad(semana({ estado: 'detenida' }))).toBe('danger');
      expect(cmp.estado(semana({ estado: 'asentada' }))).toBe('Registrada');
      expect(cmp.estado(semana({ estado: 'parcial' }))).toBe('A medias');
      expect(cmp.estado(semana({ estado: 'lista' }))).toBe('Lista');
    });

    it('⛔ un botón apagado dice POR QUÉ, nunca queda mudo', async () => {
      const { cmp } = await montar({ semanas: [] });
      expect(cmp.porQueNo(detalle({ conflictos: [{ employeeCode: '1', semana: '2026-10-17', concepto: '056', codigo: 'importe_distinto', motivo: 'dos importes', documentos: [] }] }))).toContain('resolver');
      expect(cmp.porQueNo(detalle({ asientos: [] }))).toContain('No hay nada');
      expect(cmp.porQueNo(detalle({ puedeAsentarse: false }))).toContain('Ya está registrada');
    });
  });
});

// ── `[CAH.1.3]` Deshacer una semana ────────────────────────────────────────────────────────────
//
// ⛔⛔ **Por qué estas pruebas son el único instrumento del bloque nuevo.** Medido el 2026-12-12
// sembrando defectos a propósito en la plantilla: `check:pantalla -- rh` dio **verde** con un
// `<p-esto-no-existe />` y también con `{{ metodoQueNoExisteEnLaClase(r) }}`. No es que aborte:
// `tipaBien()` usa `ts.createProgram`, TypeScript pelado, y **TypeScript nunca mira la plantilla
// de un componente de Angular** — es una cadena dentro del decorador. El otro instrumento,
// `check-template-types.js`, sí usa `ngtsc`, pero hoy no llega a la fase de plantillas: aborta
// con 26 errores de `compras` que son trabajo sin commitear de otra sesión.
//
// Montar el componente de verdad y recorrer la plantilla es lo que queda, y alcanza: una llamada
// a un método que no existe revienta al renderizar.

const reverso = (x: Partial<ReversoDeSemanaHttp> = {}): ReversoDeSemanaHttp => ({
  semana: '2026-10-17', estado: 'asentada',
  asientos: [{ entryId: 'e1', empleado: '1234', nombre: 'Ana López', concepto: '056',
    centavos: '15000', yaRevertido: false, reversaPedida: false }],
  porPedir: 1, porAutorizar: 0, yaRevertidos: 0,
  centavosPorRevertir: '15000', centavosRevertidos: '0',
  motivo: null, pedidaPor: null, ...x,
});

/** Una semana que YA está en el libro: es la única que se puede deshacer. */
const enElLibro = (x: Partial<SemanaEnLaBandejaHttp> = {}) =>
  semana({ estado: 'asentada', asentados: 10, deberia: 10, ...x });

async function montarReverso(o: {
  rev?: ReversoDeSemanaHttp;
  llaves?: string[];
  yo?: string;
  pedido?: Subject<unknown>;
  firma?: Subject<unknown>;
  sem?: SemanaEnLaBandejaHttp;
}) {
  const doble = {
    bandeja: () => of(bandeja([o.sem ?? enElLibro()])),
    semana: () => of(detalle()),
    registrar: () => of({ semana: '2026-10-17', asentados: 1, yaEstaban: 0, entradas: [] }),
    reverso: vi.fn(() => of(o.rev ?? reverso())),
    pedirReversa: vi.fn(() => o.pedido ?? of({ semana: '2026-10-17', pedidas: 1, yaEstaban: 0, autorizadas: 0 })),
    firmarReversa: vi.fn(() => o.firma ?? of({ semana: '2026-10-17', pedidas: 0, yaEstaban: 0, autorizadas: 1 })),
  };
  const llaves = o.llaves ?? [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroComponent],
    providers: [
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => llaves.includes(p) } },
      { provide: AuthService, useValue: { user: () => ({ username: o.yo ?? 'otra.persona' }) } },
    ],
  });
  const confirmacion = new ConfirmationService();
  vi.spyOn(confirmacion, 'confirm').mockImplementation((c) => { c.accept?.(); return confirmacion; });
  TestBed.overrideComponent(RhCajaDeAhorroComponent, {
    set: { providers: [{ provide: ConfirmationService, useValue: confirmacion }, MessageService] },
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const cmp = fix.componentInstance;
  cmp.abrir(o.sem ?? enElLibro());
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  return { fix, cmp, doble, confirmacion };
}

const textos = (fix: { nativeElement: unknown }) =>
  [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].map((b) => b.textContent ?? '');

describe('[CAH.1.3] deshacer una semana', () => {
  describe('⛔ la plantilla del bloque se RECORRE: es el único instrumento que lo ve', () => {
    it('una semana en el libro muestra su estado de reverso, en palabras', async () => {
      const { fix, cmp } = await montarReverso({ rev: reverso({ estado: 'asentada' }) });
      expect(cmp.yaEnElLibro()).toBe(true);
      const html = (fix.nativeElement as HTMLElement).textContent ?? '';
      expect(html).toContain('Deshacer esta semana');
      expect(html).toContain('Registrada');
      expect(html).toContain('se pueden deshacer');
    });

    it('⛔ una semana que NO está en el libro no pide el reverso siquiera', async () => {
      const { cmp, doble, fix } = await montarReverso({ sem: semana({ estado: 'lista', asentados: 0 }) });
      expect(cmp.yaEnElLibro()).toBe(false);
      expect(doble.reverso).not.toHaveBeenCalled();
      expect((fix.nativeElement as HTMLElement).textContent ?? '').not.toContain('Deshacer esta semana');
    });

    // ⛔⛔ **El hueco que este caso tapa.** Medido el 2026-12-12 sembrando `<p-esto-no-existe />`
    // en esta misma plantilla: `check:pantalla -- rh` dijo «tipa (0 errores semanticos)»,
    // `check-template-types.js` no llegó a mirarla, y **las otras 29 pruebas pasaron en verde**.
    // Angular sí lo dice —`NG0304` por `console.error`— pero no frena nada, así que el aviso
    // se pierde entre la salida. Acá se lee ese canal y se exige que esté callado.
    it('⛔ ningún elemento ni binding desconocido: se lee el NG0304 que nadie mira', async () => {
      const quejas: string[] = [];
      const espia = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { quejas.push(a.map(String).join(' ')); });
      try {
        await montarReverso({
          rev: reverso({ estado: 'reversa_pedida', porPedir: 1, porAutorizar: 1, motivo: 'se cargó mal', pedidaPor: 'ana.lopez' }),
          llaves: [Permission.HR_CAJA_AHORRO_REVERTIR, Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA],
          yo: 'beto.ruiz',
        });
      } finally { espia.mockRestore(); }
      const malas = quejas.filter((q) => /NG0304|NG0303|is not a known element|not a known property/.test(q));
      expect(malas).toEqual([]);
    });

    it('cada estado del reverso se dice distinto, y «a medias» no se promedia', async () => {
      const { cmp } = await montarReverso({});
      expect(cmp.enUnaFrase(reverso({ estado: 'sin_asentar' }))).toContain('no hay nada que deshacer');
      expect(cmp.enUnaFrase(reverso({ estado: 'revertida', yaRevertidos: 3, centavosRevertidos: '45000' }))).toContain('$450.00');
      expect(cmp.enUnaFrase(reverso({ estado: 'reversa_pedida', porAutorizar: 2 }))).toContain('segunda firma');
      expect(cmp.enUnaFrase(reverso({ estado: 'mixta', yaRevertidos: 1, porPedir: 2 }))).toContain('a medias');
      expect(cmp.estadoDelReverso(reverso({ estado: 'reversa_pedida' }))).toBe('Espera otra firma');
    });
  });

  describe('⛔⛔ quien pidió NO puede firmar: lo exige la base, no la pantalla', () => {
    it('con la llave de firmar, pero siendo quien pidió, el botón NO está', async () => {
      const { fix, cmp } = await montarReverso({
        rev: reverso({ estado: 'reversa_pedida', porPedir: 0, porAutorizar: 1, motivo: 'se cargó mal', pedidaPor: 'ana.lopez' }),
        llaves: [Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA], yo: 'ana.lopez',
      });
      expect(cmp.puedeFirmar()).toBe(false);
      expect(textos(fix).some((t) => t.includes('Firmar y deshacer'))).toBe(false);
      expect(cmp.porQueNoFirmo()).toContain('otra persona');
    });

    it('la misma persona escrita distinto sigue siendo la misma', async () => {
      const { cmp } = await montarReverso({
        rev: reverso({ estado: 'reversa_pedida', porPedir: 0, porAutorizar: 1, pedidaPor: ' Ana.Lopez ' }),
        llaves: [Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA], yo: 'ana.lopez',
      });
      expect(cmp.puedeFirmar()).toBe(false);
    });

    it('otra persona SÍ ve el botón, y lee el motivo antes de firmar', async () => {
      const { fix, cmp } = await montarReverso({
        rev: reverso({ estado: 'reversa_pedida', porPedir: 0, porAutorizar: 1, motivo: 'se cargó mal', pedidaPor: 'ana.lopez' }),
        llaves: [Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA], yo: 'beto.ruiz',
      });
      expect(cmp.puedeFirmar()).toBe(true);
      expect(textos(fix).some((t) => t.includes('Firmar y deshacer'))).toBe(true);
      const html = (fix.nativeElement as HTMLElement).textContent ?? '';
      expect(html).toContain('se cargó mal');
      expect(html).toContain('ana.lopez');
    });

    it('⛔ con `pedidaPor` en nulo se deja intentar: esconderlo dejaría la semana sin salida', async () => {
      const { cmp } = await montarReverso({
        rev: reverso({ estado: 'reversa_pedida', porPedir: 0, porAutorizar: 1, pedidaPor: null }),
        llaves: [Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA], yo: 'beto.ruiz',
      });
      expect(cmp.puedeFirmar()).toBe(true);
    });
  });

  describe('sin la llave no se ve el acto', () => {
    it('⛔ sin ninguna de las dos llaves, ningún botón de deshacer existe', async () => {
      const { fix, cmp } = await montarReverso({
        rev: reverso({ estado: 'reversa_pedida', porPedir: 1, porAutorizar: 1 }), llaves: [],
      });
      expect(cmp.puedePedir()).toBe(false);
      expect(cmp.puedeFirmar()).toBe(false);
      const t = textos(fix);
      expect(t.some((x) => x.includes('Pedir que se deshaga'))).toBe(false);
      expect(t.some((x) => x.includes('Firmar y deshacer'))).toBe(false);
    });

    it('con la llave de pedir aparece pedir, y NO firmar', async () => {
      const { fix, cmp } = await montarReverso({ llaves: [Permission.HR_CAJA_AHORRO_REVERTIR] });
      expect(cmp.puedePedir()).toBe(true);
      expect(textos(fix).some((x) => x.includes('Pedir que se deshaga'))).toBe(true);
      expect(textos(fix).some((x) => x.includes('Firmar y deshacer'))).toBe(false);
    });

    it('⛔ sin nada que pedir, tampoco se ofrece pedir', async () => {
      const { cmp } = await montarReverso({
        rev: reverso({ estado: 'revertida', porPedir: 0, yaRevertidos: 1, centavosRevertidos: '15000' }),
        llaves: [Permission.HR_CAJA_AHORRO_REVERTIR],
      });
      expect(cmp.puedePedir()).toBe(false);
    });
  });

  describe('pedir', () => {
    it('⛔ sin motivo NO se pide: la base lo rechazaría y sería un viaje perdido', async () => {
      const { cmp, doble } = await montarReverso({ llaves: [Permission.HR_CAJA_AHORRO_REVERTIR] });
      cmp.abrirPedido();
      cmp.motivo.set('   ');
      expect(cmp.motivoListo()).toBe(false);
      cmp.pedir(reverso());
      expect(doble.pedirReversa).not.toHaveBeenCalled();
    });

    it('⛔ el doble clic NO pide dos veces', async () => {
      const nunca = new Subject<unknown>();
      const { cmp, doble } = await montarReverso({ llaves: [Permission.HR_CAJA_AHORRO_REVERTIR], pedido: nunca });
      cmp.abrirPedido();
      cmp.motivo.set('se cargó mal');
      cmp.pedir(reverso());
      cmp.pedir(reverso());
      expect(doble.pedirReversa).toHaveBeenCalledTimes(1);
    });

    it('el motivo viaja sin espacios de más, y después se limpia', async () => {
      const { cmp, doble } = await montarReverso({ llaves: [Permission.HR_CAJA_AHORRO_REVERTIR] });
      cmp.abrirPedido();
      cmp.motivo.set('  se cargó mal  ');
      cmp.pedir(reverso());
      expect(doble.pedirReversa).toHaveBeenCalledWith('2026-10-17', 'se cargó mal');
      expect(cmp.motivo()).toBe('');
      expect(cmp.pidiendoMotivo()).toBe(false);
    });

    it('⛔ el motivo de una semana no se arrastra a otra', async () => {
      const { cmp } = await montarReverso({ llaves: [Permission.HR_CAJA_AHORRO_REVERTIR] });
      cmp.abrirPedido();
      cmp.motivo.set('se cargó mal');
      cmp.abrir(enElLibro({ semana: '2026-10-10' }));
      expect(cmp.motivo()).toBe('');
      expect(cmp.pidiendoMotivo()).toBe(false);
    });
  });

  describe('firmar', () => {
    it('⛔ la confirmación dice CUÁNTO vuelve atrás, no sólo cuántos renglones', async () => {
      let visto = '';
      const { cmp, confirmacion } = await montarReverso({
        rev: reverso({ estado: 'reversa_pedida', porPedir: 0, porAutorizar: 2, centavosPorRevertir: '45000', pedidaPor: 'ana.lopez' }),
        llaves: [Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA], yo: 'beto.ruiz',
      });
      vi.spyOn(confirmacion, 'confirm').mockImplementation((c) => { visto = c.message ?? ''; return confirmacion; });
      cmp.confirmarFirma(reverso({ porAutorizar: 2, centavosPorRevertir: '45000' }));
      expect(visto).toContain('$450.00');
      expect(visto).toContain('2 movimientos');
      expect(visto).toContain('firma');
    });

    it('⛔ el doble clic NO firma dos veces', async () => {
      const nunca = new Subject<unknown>();
      const { cmp, doble } = await montarReverso({
        rev: reverso({ estado: 'reversa_pedida', porPedir: 0, porAutorizar: 1, pedidaPor: 'ana.lopez' }),
        llaves: [Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA], yo: 'beto.ruiz', firma: nunca,
      });
      cmp.confirmarFirma(reverso({ porAutorizar: 1 }));
      cmp.confirmarFirma(reverso({ porAutorizar: 1 }));
      expect(doble.firmarReversa).toHaveBeenCalledTimes(1);
    });
  });

  describe('⛔ lo que la pantalla PROMETE al registrar ya no es falso', () => {
    it('la confirmación de registrar dice que deshacerlo pide dos firmas', async () => {
      let visto = '';
      const { cmp, confirmacion } = await montarReverso({ llaves: [Permission.HR_CAJA_AHORRO_ASENTAR] });
      vi.spyOn(confirmacion, 'confirm').mockImplementation((c) => { visto = c.message ?? ''; return confirmacion; });
      cmp.confirmar(detalle());
      expect(visto).toContain('dos firmas');
      expect(visto).not.toContain('No se puede deshacer');
    });

    it('⛔ y una semana que YA está en el libro no ofrece registrarla otra vez', async () => {
      const { fix } = await montarReverso({ llaves: [Permission.HR_CAJA_AHORRO_ASENTAR] });
      expect(textos(fix).some((t) => t.includes('Registrar la semana'))).toBe(false);
    });
  });
});
