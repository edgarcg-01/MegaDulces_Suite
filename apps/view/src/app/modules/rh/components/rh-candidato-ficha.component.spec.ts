import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { HrCandidatoFichaDto, HrCasilleroDto, HrDocumentoDto } from '@megadulces/contracts';
import { HR_AVANCE_SIN_MINIMOS } from '@megadulces/contracts';
import { ReclutamientoService } from '../reclutamiento.service';
import type { HrPedirDocumentosResultadoDto } from '@megadulces/contracts';
import { RhCandidatoFichaComponent, expedienteDe, historiaDe, listaParaCopiar, pediblesDe } from './rh-candidato-ficha.component';

/**
 * `[RH.2.3]` La ficha del candidato. Lo que se defiende: la historia junta los dos registros de una fusión, el
 * expediente dice qué falta, la lista negra pide motivo antes de salir, y quien no gestiona no ve cómo cambiar nada.
 */
const CASILLEROS: HrCasilleroDto[] = [
  { key: 'cv', label: 'Currículum vitae', obligatorio: true },
  { key: 'ine', label: 'INE', obligatorio: true },
  { key: 'licencia', label: 'Licencia de manejo', obligatorio: false },
];
const doc = (o: Partial<HrDocumentoDto>): HrDocumentoDto => ({
  llave: 'k', slot: 'cv', file_name: 'cv.pdf', content_type: 'application/pdf', url: 'https://firmada/k', en_bucket: true, origen: 'suite',
  recibido_en: null, subido_por_nombre: 'rh', vigente: true, retired_at: null, retired_by_name: null, retire_reason: null, ...o,
});
const ID = 'c0000000-0000-4000-8000-000000000001';
const OTRO = 'c0000000-0000-4000-8000-000000000002';
function ficha(o: Partial<HrCandidatoFichaDto> = {}): HrCandidatoFichaDto {
  return {
    id: ID, full_name: 'Ana Prueba', phone: '3511234567', phone_key: '3511234567', city_branch: 'Zamora', ciudad: 'Zamora', position_interest: 'Cajera',
    stage: 'entrevista_rh', stage_raw: 'entrevista_rh', source: 'portal', traffic_light: null, has_cv: true, no_rehire: false, is_spam: false,
    created_at: '2026-10-01T15:00:00Z', last_activity_at: null, deleted_at: null, deletion_reason: null,
    email: null, legacy_portal_id: null, job_posting_id: null, origin: null, bot_state: null, commute_time: null, availability: null,
    previous_employer: null, desired_salary: null, rfc: null, nss: null, relative_in_company: null, rehire_note: null, cv_url: null,
    cv_back_url: null, cv_format: null, license_url: null, documents: [doc({})], documentos_faltantes: ['ine'], requested_documents: [],
    application: null, aptitude_rubric: null, aptitude_eval: null, portal_data: {}, no_rehire_reason: null, no_rehire_by_name: null,
    no_rehire_at: null, spam_reason: null, spam_by_name: null, spam_at: null, merged_into_id: null, absorbidos: [],
    transiciones: [{ id: 't1', candidate_id: ID, stage_from: 'filtro_inicial', stage_to: 'entrevista_rh', hours_in_from: 5.5, changed_by_name: 'rh', changed_at: '2026-10-02T15:00:00Z' }],
    eventos: [{ id: 'e1', candidate_id: OTRO, event_type: 'contacto', channel: 'whatsapp', note: 'le escribió el bot', actor_name: 'bot', occurred_at: '2026-10-01T16:00:00Z' }],
    mismo_telefono: [], ...o,
  };
}

describe('[RH.2.3] reglas de la ficha', () => {
  it('la historia junta etapas y eventos, del más reciente al más viejo, y marca lo del registro fusionado', () => {
    const h = historiaDe(ficha());
    expect(h.map((x) => [x.tipo, x.texto, x.deOtroRegistro])).toEqual([
      ['etapa', 'Filtro Inicial → Entrevista Orientación Conductual', false],
      ['evento', 'Contacto', true],
    ]);
    expect(h[0].detalle).toBe('5.5 h en la etapa anterior');
  });

  it('[RH.3.3.4b] lo que se le puede pedir: sin el CV ni el reporte de la prueba; el texto para otro medio no dice «aquí»', () => {
    expect(pediblesDe([...CASILLEROS, { key: 'midot', label: 'Reporte', obligatorio: false }]).map((c) => c.key)).toEqual(['ine', 'licencia']);
    const t = listaParaCopiar(['INE', 'Acta de nacimiento']);
    expect(t).toContain('INE, Acta de nacimiento');
    expect(t).toContain('WhatsApp de reclutamiento');
    expect(t).not.toContain('aquí');
  });

  it('el expediente: por casillero, lo que falta, lo que no tiene casillero y lo retirado aparte', () => {
    const e = expedienteDe([doc({}), doc({ llave: 'x', slot: 'pasaporte' }), doc({ llave: 'r', slot: 'ine', vigente: false })], CASILLEROS, ['ine']);
    expect(e.filas.map((f) => [f.casillero.key, f.docs.length, f.falta])).toEqual([['cv', 1, false], ['ine', 0, true], ['licencia', 0, false]]);
    expect(e.otros.map((d) => d.llave)).toEqual(['x']);
    expect(e.retirados.map((d) => d.llave)).toEqual(['r']);
  });
});

describe('[RH.2.3] RhCandidatoFichaComponent', () => {
  let fix: ComponentFixture<RhCandidatoFichaComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const texto = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  const boton = (t: string) => [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement | undefined;

  async function render(f: HrCandidatoFichaDto, gestiona: boolean) {
    api = {
      moverEtapa: vi.fn(() => of(ficha({ stage: 'aptitudes', stage_raw: 'aptitudes' }))),
      noRecontratable: vi.fn(() => of(ficha({ no_rehire: true, no_rehire_reason: 'abandonó' }))),
      crearLiga: vi.fn(() => of({ url: 'https://suite/empleo/liga/tok', expires_at: '2026-10-20T00:00:00Z', mensaje: 'Hola Ana… https://suite/empleo/liga/tok',
        whatsapp_url: 'https://wa.me/523511234567?text=Hola' })),
      ficha: vi.fn(() => of(f)),
      pedirDocumentos: vi.fn(() => of(resultadoPedir)),
    };
    await TestBed.configureTestingModule({
      imports: [RhCandidatoFichaComponent],
      providers: [{ provide: ReclutamientoService, useValue: api }],
    }).compileComponents();
    fix = TestBed.createComponent(RhCandidatoFichaComponent);
    fix.componentRef.setInput('ficha', f);
    fix.componentRef.setInput('casilleros', CASILLEROS);
    fix.componentRef.setInput('gestiona', gestiona);
    fix.detectChanges();
    await fix.whenStable();
  }

  let resultadoPedir: HrPedirDocumentosResultadoDto;
  beforeEach(() => { resultadoPedir = { solicitados: ['ine'], enviado: true, motivo: 'enviado', mensaje: 'Docs', ultimo_mensaje_en: '2026-10-14T10:00:00Z' }; });
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ «Pasar a» la siguiente etapa llama al servidor y avisa con la ficha nueva', async () => {
    await render(ficha(), true);
    const nueva = vi.fn();
    fix.componentInstance.actualizada.subscribe(nueva);
    boton('Pasar a Aptitudes y Entrevista Técnica')?.click();
    expect(api['moverEtapa']).toHaveBeenCalledWith(ID, 'aptitudes', false);
    expect(nueva).toHaveBeenCalledWith(expect.objectContaining({ stage: 'aptitudes' }));
  });

  // ── [RH.27.1] (RH, 2026-12-04: «No dejar filtrar sin CV») ─────────────────────────────────────────────────
  const sinMinimos = () => throwError(() => new HttpErrorResponse({ status: 409, error: {
    statusCode: 409, code: HR_AVANCE_SIN_MINIMOS, motivos: ['No tiene CV en el expediente.'], message: 'Le falta lo mínimo para avanzar' } }));

  it('⭐ [RH.27.1] avanzar sin lo mínimo: dice qué falta, NO lo pinta como error, y «Pasarlo de todos modos» confirma', async () => {
    await render(ficha(), true);
    const nueva = vi.fn();
    fix.componentInstance.actualizada.subscribe(nueva);
    api['moverEtapa'] = vi.fn((_id: string, _s: string, confirm: boolean) => (confirm ? of(ficha({ stage: 'aptitudes', stage_raw: 'aptitudes' })) : sinMinimos()));
    boton('Pasar a Aptitudes y Entrevista Técnica')!.click();
    fix.detectChanges();
    expect(texto()).toContain('Le falta lo mínimo para pasar a Aptitudes y Entrevista Técnica:');
    expect(texto()).toContain('No tiene CV en el expediente.');
    expect(nueva).not.toHaveBeenCalled();                                   // ⛔ no se movió
    expect(fix.nativeElement.querySelector('.cf-banner.bad')).toBeNull();  // pregunta, no error
    boton('Pasarlo de todos modos')!.click();
    fix.detectChanges();
    expect(api['moverEtapa']).toHaveBeenLastCalledWith(ID, 'aptitudes', true);
    expect(nueva).toHaveBeenCalledWith(expect.objectContaining({ stage: 'aptitudes' }));
    expect(texto()).toContain('quedó anotado que lo decidiste tú');
    expect(texto()).not.toContain('Le falta lo mínimo para pasar');
  });

  it('⛔ [RH.27.1] «Cancelar» no mueve nada, y otro error sigue saliendo como error (no como pregunta)', async () => {
    await render(ficha(), true);
    api['moverEtapa'] = vi.fn(() => sinMinimos());
    boton('Pasar a Aptitudes y Entrevista Técnica')!.click();
    fix.detectChanges();
    boton('Cancelar')!.click();
    fix.detectChanges();
    expect(texto()).not.toContain('Le falta lo mínimo para pasar');
    expect(api['moverEtapa']).toHaveBeenCalledTimes(1);
    api['moverEtapa'] = vi.fn(() => throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Ya está en esa etapa.' } })));
    boton('Pasar a Aptitudes y Entrevista Técnica')!.click();
    fix.detectChanges();
    expect(fix.nativeElement.querySelector('.cf-banner.bad')?.textContent).toContain('Ya está en esa etapa.');
    expect(texto()).not.toContain('Le falta lo mínimo para pasar');
  });

  it('⭐ «Mandar liga para subir su CV» genera la liga y ofrece WhatsApp', async () => {
    await render(ficha(), true);
    boton('Mandar liga para subir su CV')!.click();
    fix.detectChanges();
    expect(api['crearLiga']).toHaveBeenCalledWith(ID, 'cv');
    const el = fix.nativeElement as HTMLElement;
    expect((el.querySelector('.cf-liga-url') as HTMLInputElement).value).toBe('https://suite/empleo/liga/tok');
    expect((el.querySelector('.cf-wa') as HTMLAnchorElement).href).toContain('https://wa.me/523511234567');
  });

  it('⭐ el cuestionario de liderazgo: resultado con el mismo cálculo del servidor; sin contestar, la liga', async () => {
    const doce = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 4]));
    await render(ficha({ portal_data: { cuestionarioLiderazgo: doce } }), true);
    expect(texto()).toContain('80%');
    expect(texto()).toContain('Liderazgo de Equipo');
    expect(texto()).toContain('califica');
    expect(boton('Mandar liga del cuestionario')).toBeUndefined(); // ya lo contestó
    TestBed.resetTestingModule();
    await render(ficha({ portal_data: { cuestionarioLiderazgo: { 1: 3, 2: 3 } } }), true);
    expect(texto()).toContain('Lleva 2 de 12 preguntas.');
    boton('Mandar liga del cuestionario')!.click();
    expect(api['crearLiga']).toHaveBeenCalledWith(ID, 'liderazgo');
  });

  it('⭐ aptitudes: muestra la evaluación del jefe, y la liga es para el jefe (no para el candidato)', async () => {
    await render(ficha({ aptitude_eval: { evaluador: 'Jefe Prueba', cargoEvaluador: 'Gerente', tiempo: '40 min', observaciones: 'Buen perfil',
      puntaje: 120, max: 150, pct: 80, banda: 'Recomendable', aprobado: true, completadaEn: '2026-10-13T16:00:00Z' } }), true);
    expect(texto()).toContain('120/150');
    expect(texto()).toContain('Recomendable');
    expect(texto()).toContain('Evaluó Jefe Prueba');
    boton('Mandar entrevista STAR al encargado')!.click();
    expect(api['crearLiga']).toHaveBeenCalledWith(ID, 'aptitudes');
    fix.detectChanges();
    expect(texto()).toContain('no al candidato');
  });

  it('el expediente dice qué falta', async () => {
    await render(ficha(), true);
    expect(texto()).toContain('Faltan 1 documento(s) obligatorio(s).');
    expect(texto()).toContain('INE · falta');
  });

  it('⛔ la lista negra no sale sin motivo', async () => {
    await render(ficha(), true);
    boton('No recontratable')?.click();
    fix.detectChanges();
    const marcar = boton('Marcar como no recontratable');
    expect(marcar).toBeTruthy();
    expect(marcar!.disabled).toBe(true);
    fix.componentInstance.motivo.set('abandonó el puesto');
    fix.detectChanges();
    expect(boton('Marcar como no recontratable')!.disabled).toBe(false);
    boton('Marcar como no recontratable')!.click();
    expect(api['noRecontratable']).toHaveBeenCalledWith(ID, true, 'abandonó el puesto');
  });

  it('⭐ [RH.3.3.4b] «Pedir documentos por WhatsApp»: lo que falta ya marcado; enviado = aviso y la ficha se recarga', async () => {
    await render(ficha(), true);
    const nueva = vi.fn();
    fix.componentInstance.actualizada.subscribe(nueva);
    boton('Pedir documentos por WhatsApp')!.click();
    fix.detectChanges();
    expect([...fix.componentInstance.pedidos()]).toEqual(['ine']); // falta la INE; la licencia es opcional y no se marca
    fix.componentInstance.alternarPedido('licencia', true);
    fix.detectChanges();
    boton('Pedir documentos')!.click();
    fix.detectChanges();
    expect(api['pedirDocumentos']).toHaveBeenCalledWith(ID, ['ine', 'licencia']);
    expect(texto()).toContain('Le mandé por WhatsApp la lista de 1 documento(s)');
    expect(nueva).toHaveBeenCalled();
  });

  it('⛔ [RH.3.3.4b] fuera de la ventana de 24 h: lo dice, explica cómo pedírselos y ofrece copiar la lista', async () => {
    await render(ficha(), true);
    resultadoPedir = { solicitados: ['ine'], enviado: false, motivo: 'fuera_de_ventana', mensaje: 'Docs', ultimo_mensaje_en: null };
    boton('Pedir documentos por WhatsApp')!.click();
    fix.detectChanges();
    boton('Pedir documentos')!.click();
    fix.detectChanges();
    expect(texto()).toContain('no se le pudo escribir por WhatsApp');
    expect(texto()).toContain('escriba «hola»');
    expect(boton('Copiar la lista')).toBeTruthy();
    // Al cambiar de candidato, el resultado de otro no se queda a la vista.
    fix.componentRef.setInput('ficha', ficha({ id: OTRO }));
    fix.detectChanges();
    expect(boton('Copiar la lista')).toBeUndefined();
  });

  it('⛔ NEGATIVA — quien sólo ve no tiene con qué cambiar nada', async () => {
    await render(ficha({ mismo_telefono: [{ id: OTRO, full_name: 'Ana', created_at: '2026-10-01T00:00:00Z', no_rehire: false }] }), false);
    for (const t of ['Corregir', 'No recontratable', 'Spam', 'Papelera', 'Fusionar aquí', 'Registrar', 'Retirar', 'Mandar liga para subir su CV',
      'Mandar liga del cuestionario', 'Mandar entrevista STAR al encargado', 'Pedir documentos por WhatsApp', 'No apto para el puesto',
      'Capturar resultados', 'Ver conversación']) expect(boton(t)).toBeUndefined();
    expect(texto()).not.toContain('Conversación con el bot');   // [RH.28.1] datos personales: sólo quien gestiona
    expect(texto()).not.toContain('Pasar a');
    expect(texto()).toContain('Mismo teléfono'); // pero sí lo ve
  });

  // ── [RH.28] Lo que RH pidió el 2026-11-24 ──────────────────────────────────────────────────────────────────

  it('⭐ [RH.28.6] «No apto para el puesto»: pide motivo, lo manda, y la ficha marcada lo dice (no «No recontratable»)', async () => {
    await render(ficha(), true);
    api['noApto'] = vi.fn(() => of(ficha({ stage: 'rechazado', no_rehire: true, no_rehire_reason: 'No apto para el puesto: sin experiencia' })));
    boton('No apto para el puesto')!.click();
    fix.detectChanges();
    expect(boton('Marcar como no apto')!.disabled).toBe(true);   // ⛔ sin motivo no sale
    fix.componentInstance.marcarNoApto();
    expect(api['noApto']).not.toHaveBeenCalled();
    fix.componentInstance.motivo.set('sin experiencia');
    fix.detectChanges();
    boton('Marcar como no apto')!.click();
    expect(api['noApto']).toHaveBeenCalledWith(ID, 'sin experiencia');
    TestBed.resetTestingModule();
    await render(ficha({ stage: 'rechazado', no_rehire: true, no_rehire_reason: 'No apto para el puesto: sin experiencia', no_rehire_by_name: 'rh' }), true);
    expect(texto()).toContain('No apto para el puesto.');
    expect(texto()).toContain('sin experiencia');
    expect(texto()).not.toContain('No recontratable');
    expect(boton('No apto para el puesto')).toBeUndefined();       // ya lo está
  });

  it('⭐ [RH.28.4] ya trabajó aquí / familiar: aviso a la vista con lo que dijo; «no» o vacío no avisan', async () => {
    await render(ficha({ rehire_note: 'Sí, en Zamora de cajera', relative_in_company: 'sí' }), false);
    const avisos = (fix.nativeElement as HTMLElement).querySelector('.cf-avisos')?.textContent ?? '';
    expect(avisos).toContain('Ya trabajó aquí: Sí, en Zamora de cajera');
    expect(avisos).toContain('Dijo que sí, sin dar detalles');
    TestBed.resetTestingModule();
    await render(ficha({ rehire_note: 'no', relative_in_company: null }), false);
    expect((fix.nativeElement as HTMLElement).querySelector('.cf-avisos')).toBeNull();
    expect(texto()).toContain('No se le preguntó');               // vacío no es «no»
  });

  it('⭐ [RH.28.3] la entrevista STAR se llama así y es para el encargado (WhatsApp sin número)', async () => {
    await render(ficha(), true);
    expect(texto()).toContain('Entrevista STAR (la contesta el encargado)');
    api['crearLiga'].mockReturnValue(of({ url: 'https://suite/empleo/liga/t2', expires_at: '2026-10-20T00:00:00Z', mensaje: 'm', whatsapp_url: 'https://wa.me/?text=m' }));
    boton('Mandar entrevista STAR al encargado')!.click();
    fix.detectChanges();
    expect(texto()).toContain('Mandar al encargado por WhatsApp');
  });

  it('⭐ [RH.28.5] psicométricas: lo capturado en Mega Talento se ve con su riesgo; sin nada no se inventa «sin riesgo»', async () => {
    await render(ficha({ portal_data: { psicoTests: { integritest: 'no_recomendado', stabilitest: 'riesgo_bajo', hrAvatar: 72 } } }), false);
    expect(texto()).toContain('No recomendado');
    expect(texto()).toContain('Riesgo bajo');
    expect(texto()).toContain('Medio-alto');
    expect(texto()).toContain('Alto riesgo');
    TestBed.resetTestingModule();
    await render(ficha({ portal_data: {}, documents: [doc({}), doc({ llave: 'm', slot: 'midot', file_name: 'reporte', url: 'https://podium.midot.com/x', en_bucket: false })] }), false);
    expect(texto()).toContain('Sin resultados capturados.');
    expect(texto()).not.toContain('Sin riesgo');
    expect(texto()).toContain('abre el portal del proveedor');
  });

  it('[RH.28.5] capturar manda sólo lo que cambió; ⛔ HR Avatar fuera de 0–100 no sale', async () => {
    await render(ficha({ portal_data: { psicoTests: { integritest: 'marginal', hrAvatar: 50 } } }), true);
    api['psicometricas'] = vi.fn(() => of(ficha()));
    const c = fix.componentInstance;
    c.abrirPsico();
    c.psico.hrAvatar = '120';
    c.guardarPsico();
    expect(api['psicometricas']).not.toHaveBeenCalled();
    c.psico.hrAvatar = '';
    c.psico.stabilitest = 'riesgo_alto';
    c.guardarPsico();
    expect(api['psicometricas']).toHaveBeenCalledWith(ID, { stabilitest: 'riesgo_alto', hr_avatar: null });
  });

  it('⭐ [RH.28.1] la conversación se carga al pedirla, en orden y con quién habló; sin teléfono lo dice', async () => {
    await render(ficha(), true);
    expect(api['conversacion']).toBeUndefined();
    api['conversacion'] = vi.fn(() => of({ total: 3, limite: 400, sin_telefono: false, mensajes: [
      { id: '1', direction: 'in', type: 'text', body: 'hola', created_at: '2026-10-01T15:00:00Z' },
      { id: '2', direction: 'out', type: 'text', body: '¿En qué ciudad vives?', created_at: '2026-10-01T15:01:00Z' },
      { id: '3', direction: 'in', type: 'image', body: null, created_at: '2026-10-01T15:02:00Z' },
    ] }));
    boton('Ver conversación')!.click();
    fix.detectChanges();
    expect(api['conversacion']).toHaveBeenCalledWith(ID);
    const burbujas = [...(fix.nativeElement as HTMLElement).querySelectorAll('.cf-chat li')].map((li) => [li.getAttribute('data-de'), li.querySelector('span')?.textContent]);
    expect(burbujas).toEqual([['in', 'hola'], ['out', '¿En qué ciudad vives?'], ['in', '[foto]']]);
    // Otra persona en la misma ficha: la conversación de antes no se queda a la vista.
    fix.componentRef.setInput('ficha', ficha({ id: OTRO }));
    fix.detectChanges();
    expect((fix.nativeElement as HTMLElement).querySelector('.cf-chat')).toBeNull();
    api['conversacion'].mockReturnValue(of({ total: 0, limite: 400, sin_telefono: true, mensajes: [] }));
    boton('Ver conversación')!.click();
    fix.detectChanges();
    expect(texto()).toContain('No tiene teléfono registrado');
  });

  it('en la papelera: sólo restaurar, y si fue por fusión lo dice', async () => {
    await render(ficha({ deleted_at: '2026-10-05T00:00:00Z', deletion_reason: 'fusionado' }), true);
    expect(boton('Restaurar')).toBeTruthy();
    expect(boton('No recontratable')).toBeUndefined();
    expect(texto()).toContain('lo que ya se copió al otro se queda allá');
  });
});
