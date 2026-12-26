import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { HrHoyCandidatoDto, HrHoyDto, HrHoyPendienteId, HrTalentEtapa } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { authCon, permisos } from '../../../../testing/rh.fixture';
import { RhReclutamientoHoyComponent } from './rh-reclutamiento-hoy.component';

/**
 * `[RH.17.1]` R1 · la PRUEBA DE ORO del payload de «Hoy». Se escribió ANTES de pulir la pantalla y se corrió en verde
 * sobre el código de prod (`3229dd7ab`); después de cada cambio del pulido tiene que seguir idéntica.
 *
 * Usa el `ReclutamientoService` REAL con `HttpTestingController`: lo que se compara es lo que sale por la red
 * (método, URL y cuerpo), no lo que la pantalla le pide a un doble.
 *
 * ⛔ Los valores esperados están escritos A MANO desde los contratos (`HrCandidatoEventoNuevo`, `HrMoverEtapaBody`) y
 * el comentario de `planDe` (`hoy-formato.ts`), no copiados de una corrida. Negativa: cambiar en una copia la nota de
 * «No contestó» o quitar `confirm` pone esta prueba en rojo.
 */
const B = '/api/hr/talent/candidates';

type Req = [metodo: string, url: string, cuerpo: unknown];

const cand = (id: string, stage: HrTalentEtapa, o: Partial<HrHoyCandidatoDto> = {}): HrHoyCandidatoDto => ({
  id, full_name: `Prueba ${id}`, phone: '3511234567', position_interest: 'Cajera', city_branch: 'Zamora', stage,
  created_at: '2026-12-04T15:00:00Z', last_activity_at: null, origin: 'web', availability: null, commute_time: null, desired_salary: null,
  rehire_note: null, intentos_sin_respuesta: 0, documentos_faltantes: [], faltan_para_avanzar: [], ultimos: [], ...o,
});

describe('[RH.17.1] R1 · lo que «Hoy» manda al servidor (prueba de oro)', () => {
  let fix: ComponentFixture<RhReclutamientoHoyComponent>;
  let http: HttpTestingController;
  let red: Req[];

  const comp = () => fix.componentInstance;
  const boton = (t: string) => [...(fix.nativeElement as HTMLElement).querySelectorAll('button')]
    .find((b) => b.textContent?.replace(/\s+/g, ' ').trim().startsWith(t)) as HTMLButtonElement | undefined;
  const pulsar = (t: string) => { const b = boton(t); expect(b, `botón «${t}»`).toBeTruthy(); b!.click(); fix.detectChanges(); };

  /** Contesta cada request pendiente con `{}` y lo anota (sólo los que escriben). */
  const drenar = async (vueltas = 12) => {
    for (let i = 0; i < vueltas; i++) {
      await Promise.resolve(); await Promise.resolve();
      for (const r of http.match(() => true)) {
        if (r.request.method !== 'GET') red.push([r.request.method, r.request.urlWithParams, r.request.body]);
        r.flush(r.request.url.endsWith('/document-slots') ? [] : {});
      }
    }
  };
  /** Guarda YA lo que la tarjeta tenga por guardar (sin esperar los 5 s del «Deshacer») y deja salir la red. */
  const guardar = async () => {
    const p = (comp() as unknown as { guardarYa: () => Promise<void> }).guardarYa();
    await drenar();
    await p;
  };

  async function montar(p: HrHoyPendienteId, candidatos: HrHoyCandidatoDto[], claves = [Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR]) {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [RhReclutamientoHoyComponent],
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionsService, useValue: permisos(...claves) },
        { provide: AuthService, useValue: authCon(...claves) },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    red = [];
    fix = TestBed.createComponent(RhReclutamientoHoyComponent);
    fix.detectChanges();
    const hoy: HrHoyDto = { generado_en: '2026-12-04T15:00:00Z', cuota: 20, apartados: 0, dias_apartado: 30,
      pendientes: [{ id: p, total: candidatos.length, candidatos }] };
    http.expectOne('/api/hr/talent/today').flush(hoy);
    await drenar(2);
    fix.detectChanges();
    comp().empezar(p);
    fix.detectChanges();
  }

  afterEach(() => { http?.verify({ ignoreCancelled: true }); TestBed.resetTestingModule(); });

  it('«Le interesa» en Filtro: el contacto y luego el paso a Conductual', async () => {
    await montar('nuevos', [cand('a', 'filtro_inicial')]);
    pulsar('Le interesa');
    await guardar();
    expect(red).toEqual<Req[]>([
      ['POST', `${B}/a/events`, { event_type: 'contacto', channel: 'llamada', note: 'Le interesa' }],
      ['POST', `${B}/a/stage`, { stage: 'entrevista_rh' }],
    ]);
  });

  it('«Le interesa» en la última etapa del flujo: sólo el contacto, sin cambio de etapa', async () => {
    await montar('seguimiento', [cand('a', 'psicometria')]);
    pulsar('Le interesa');
    await guardar();
    expect(red).toEqual<Req[]>([['POST', `${B}/a/events`, { event_type: 'contacto', channel: 'llamada', note: 'Le interesa' }]]);
  });

  it('«No contestó» en el 1.er intento: un contacto con la nota EXACTA que cuenta los intentos', async () => {
    await montar('nuevos', [cand('a', 'filtro_inicial')]);
    pulsar('No contestó');
    await guardar();
    expect(red).toEqual<Req[]>([['POST', `${B}/a/events`, { event_type: 'contacto', channel: 'llamada', note: 'No contestó' }]]);
  });

  it('3.er intento + «Sí, cerrar»: el contacto, el rechazo y la nota con los intentos', async () => {
    await montar('seguimiento', [cand('a', 'filtro_inicial', { intentos_sin_respuesta: 2 })]);
    pulsar('No contestó');
    await guardar();
    expect(red).toEqual([]);                          // primero pregunta: nada sale
    pulsar('Sí, cerrar');
    await guardar();
    expect(red).toEqual<Req[]>([
      ['POST', `${B}/a/events`, { event_type: 'contacto', channel: 'llamada', note: 'No contestó' }],
      ['POST', `${B}/a/stage`, { stage: 'rechazado' }],
      ['POST', `${B}/a/events`, { event_type: 'nota', channel: 'portal', note: 'Se cerró: No contestó (3 intentos)' }],
    ]);
  });

  it('3.er intento + «Dejarlo para después»: sólo el contacto', async () => {
    await montar('seguimiento', [cand('a', 'filtro_inicial', { intentos_sin_respuesta: 2 })]);
    pulsar('No contestó');
    pulsar('Dejarlo para después');
    await guardar();
    expect(red).toEqual<Req[]>([['POST', `${B}/a/events`, { event_type: 'contacto', channel: 'llamada', note: 'No contestó' }]]);
  });

  it('«Agendé entrevista» desde Filtro: la entrevista con su día y hora, y el paso a Conductual', async () => {
    await montar('nuevos', [cand('a', 'filtro_inicial')]);
    pulsar('Agendé entrevista');
    const dia = comp().dias[0].value;
    comp().hora.set('10:00');
    pulsar('Guardar');
    await guardar();
    expect(red).toEqual<Req[]>([
      ['POST', `${B}/a/events`, { event_type: 'entrevista', channel: 'llamada', note: `Entrevista agendada: ${dia} 10:00` }],
      ['POST', `${B}/a/stage`, { stage: 'entrevista_rh' }],
    ]);
  });

  it('«Agendé entrevista» desde Conductual: sólo la entrevista', async () => {
    await montar('seguimiento', [cand('a', 'entrevista_rh')]);
    pulsar('Agendé entrevista');
    const dia = comp().dias[0].value;
    comp().hora.set('16:00');
    pulsar('Guardar');
    await guardar();
    expect(red).toEqual<Req[]>([['POST', `${B}/a/events`, { event_type: 'entrevista', channel: 'llamada', note: `Entrevista agendada: ${dia} 16:00` }]]);
  });

  it('«Ya no le interesa» + «Sueldo»: el rechazo y luego la nota con el motivo', async () => {
    await montar('nuevos', [cand('a', 'filtro_inicial')]);
    pulsar('Ya no le interesa');
    pulsar('Sueldo');
    await guardar();
    expect(red).toEqual<Req[]>([
      ['POST', `${B}/a/stage`, { stage: 'rechazado' }],
      ['POST', `${B}/a/events`, { event_type: 'nota', channel: 'portal', note: 'Se cerró: Sueldo' }],
    ]);
  });

  it('Expediente «Todo bien»: el paso a Aptitudes y la nota de revisado', async () => {
    await montar('expediente', [cand('a', 'entrevista_rh')]);
    pulsar('Todo bien');
    await guardar();
    expect(red).toEqual<Req[]>([
      ['POST', `${B}/a/stage`, { stage: 'aptitudes' }],
      ['POST', `${B}/a/events`, { event_type: 'nota', channel: 'portal', note: 'Expediente revisado: completo' }],
    ]);
  });

  it('Expediente «Un documento está mal»: no escribe nada (abre la ficha)', async () => {
    await montar('expediente', [cand('a', 'entrevista_rh')]);
    pulsar('Un documento está mal');
    await guardar();
    expect(red).toEqual([]);
  });

  it('«Mandar la liga al jefe»: una liga de aptitudes', async () => {
    await montar('jefe', [cand('a', 'aptitudes')]);
    pulsar('Mandar la liga al jefe');
    await drenar();
    expect(red).toEqual<Req[]>([['POST', `${B}/a/links`, { form: 'aptitudes' }]]);
  });

  it('[RH.27.1] sin lo mínimo + «Sólo anotar»: el contacto, sin etapa', async () => {
    await montar('nuevos', [cand('a', 'filtro_inicial', { faltan_para_avanzar: ['No tiene CV en el expediente.'] })]);
    pulsar('Le interesa');
    await guardar();
    expect(red).toEqual([]);
    pulsar('Sólo anotar, sin moverlo');
    await guardar();
    expect(red).toEqual<Req[]>([['POST', `${B}/a/events`, { event_type: 'contacto', channel: 'llamada', note: 'Le interesa' }]]);
  });

  it('[RH.27.1] sin lo mínimo + «Pasarlo de todos modos»: el paso de etapa lleva confirm', async () => {
    await montar('nuevos', [cand('a', 'filtro_inicial', { faltan_para_avanzar: ['No tiene CV en el expediente.'] })]);
    pulsar('Le interesa');
    pulsar('Pasarlo de todos modos');
    await guardar();
    expect(red).toEqual<Req[]>([
      ['POST', `${B}/a/events`, { event_type: 'contacto', channel: 'llamada', note: 'Le interesa' }],
      ['POST', `${B}/a/stage`, { stage: 'entrevista_rh', confirm: true }],
    ]);
  });

  it('«Deshacer» antes de los 5 s: no sale ningún request', async () => {
    await montar('nuevos', [cand('a', 'filtro_inicial'), cand('b', 'filtro_inicial')]);
    pulsar('No contestó');
    comp().deshacer();
    fix.detectChanges();
    await guardar();
    expect(red).toEqual([]);
  });

  it('un doble clic: un solo juego de requests (la segunda persona no recibe la respuesta)', async () => {
    await montar('nuevos', [cand('a', 'filtro_inicial'), cand('b', 'filtro_inicial')]);
    const b = boton('No contestó')!;
    b.click(); b.click();
    fix.detectChanges();
    boton('No contestó')?.click();
    await guardar();
    expect(red).toEqual<Req[]>([['POST', `${B}/a/events`, { event_type: 'contacto', channel: 'llamada', note: 'No contestó' }]]);
  });

  it('⛔ con sólo VER: cero requests que escriben, aunque se pulsen las teclas 1–4', async () => {
    await montar('nuevos', [cand('a', 'filtro_inicial')], [Permission.HR_RECRUITMENT_VER]);
    const el = fix.nativeElement as HTMLElement;
    for (const k of ['1', '2', '3', '4']) el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    fix.detectChanges();
    await guardar();
    expect(red).toEqual([]);
  });
});
