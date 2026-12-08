import type { CondicionActa13, Estado13 } from '../components/trece-mas-trece.api';
import { CONTEXT_HELP } from '../../../shared/context-help/context-help.dictionary';
import {
  esSupervisorDelFolio, hayTercerConteoPendiente, lineasDeTareas, minutosDesde, nombreDeTipo, nombreDeVeredicto, textoDeCondicion, textoDelMotor,
  MINUTOS_DE_TOMADA_VIEJA, tomadasViejas, totalQueEspera, veredictoDelActa, llaveDeAnaquel, queHaceElContador, MOTIVOS_PARA_SOLTAR,
  textoDelCorte, estaEnPreconteo, renglonesSiSePuedeRecontar,
} from './trece-panel.logic';

/**
 * `[ICR.13+13.O6.C3]` El panel del supervisor del 13+13, sin DOM: *«¿qué detiene el acta ahora?»*. Lo que se prueba es
 * que la respuesta sea la PRIMERA causa, que lo no medido se diga NO MEDIDA (nunca «cumple»), y que lo que espera se
 * cuente sin cantidades.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const c = (numero: 1 | 2 | 3 | 4 | 5, medida: boolean, cumple: boolean, detalle = `detalle ${numero}`): CondicionActa13 => ({ numero, nombre: `Condición ${numero}`, medida, cumple, detalle });
const todas = (cambios: Partial<Record<1 | 2 | 3 | 4 | 5, CondicionActa13>> = {}) => ([1, 2, 3, 4, 5] as const).map((n) => cambios[n] ?? c(n, true, true));

describe('[ICR.13+13.O6.C3] el veredicto del acta', () => {
  it('cumple sólo si el servidor lo dice Y las cinco están medidas y cumplidas', () => {
    expect(veredictoDelActa({ cumple: true, condiciones: todas() })).toMatchObject({ tono: 'cumple', numero: null });
  });

  it('la PRIMERA que detiene, en el orden del acta (aunque el servidor las mande desordenadas)', () => {
    const conds = todas({ 2: c(2, true, false, '3 tareas pendientes'), 4: c(4, true, false) }).reverse();
    expect(veredictoDelActa({ cumple: false, condiciones: conds })).toEqual({ tono: 'falta', titulo: 'Falta: Condición 2', detalle: '3 tareas pendientes', numero: 2 });
  });

  it('⛔ la 1 abierta deja sin medir a la 2: se dice la 1 (la causa), no la 2 (el síntoma)', () => {
    const conds = todas({ 1: c(1, true, false, 'abiertos: BR01'), 2: c(2, false, false) });
    expect(veredictoDelActa({ cumple: false, condiciones: conds })).toMatchObject({ tono: 'falta', numero: 1, detalle: 'abiertos: BR01' });
  });

  it('⛔ una condición no medida es NO MEDIDA, nunca «cumple», aunque el servidor dijera cumple', () => {
    const conds = todas({ 3: c(3, false, false, 'sin muestra revisada: no medida') });
    expect(veredictoDelActa({ cumple: false, condiciones: conds })).toMatchObject({ tono: 'no_medida', titulo: 'NO MEDIDA: Condición 3', numero: 3 });
    // Un servidor que contradice sus condiciones no se cree: manda la condición.
    expect(veredictoDelActa({ cumple: true, condiciones: conds }).tono).toBe('no_medida');
    // ⛔ El caso que abre la puerta (regla 8): la condición viene «cumple: true» SIN estar medida y el acta dice
    // cumple. Si sólo se mirara `cumple`, el panel publicaría «El acta cumple» sin exactitud medida.
    const sinMedir = todas({ 3: c(3, false, true, 'sin muestra revisada') });
    expect(veredictoDelActa({ cumple: true, condiciones: sinMedir })).toMatchObject({ tono: 'no_medida', titulo: 'NO MEDIDA: Condición 3', numero: 3 });
  });

  it('⛔ sin acta o sin condiciones: NO MEDIDA, no «cumple» ni «falta»', () => {
    expect(veredictoDelActa(null).tono).toBe('no_medida');
    expect(veredictoDelActa({ cumple: true, condiciones: [] }).tono).toBe('no_medida');
    // No cumple y nada lo explica: se declara, no se inventa una causa.
    expect(veredictoDelActa({ cumple: false, condiciones: todas() })).toMatchObject({ tono: 'no_medida', numero: null });
  });

  it('cada condición se dice en palabras, nunca sólo con color', () => {
    expect(textoDeCondicion({ medida: true, cumple: true })).toBe('Cumple');
    expect(textoDeCondicion({ medida: true, cumple: false })).toBe('Falta');
    expect(textoDeCondicion({ medida: false, cumple: true })).toBe('NO MEDIDA');
  });
});

describe('[ICR.13+13.O6.C3] lo que espera', () => {
  const tareas: Estado13['tareas'] = [
    { tipo: 'barrido', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
    { tipo: 'muestra', pendiente: 0, tomada: 0, hecha: 13, cancelada: 0 },
    { tipo: 'tercer_conteo', pendiente: 2, tomada: 1, hecha: 0, cancelada: 0 },
    { tipo: 'dirigido', pendiente: 0, tomada: 0, hecha: 0, cancelada: 4 },
    { tipo: 'algo_nuevo', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
  ];
  it('primero lo que espera (en el orden de lectura), después lo ya hecho; un tipo sólo con canceladas no sale', () => {
    expect(lineasDeTareas(tareas).map((l) => [l.tipo, l.espera])).toEqual([['tercer_conteo', 3], ['barrido', 1], ['algo_nuevo', 1], ['muestra', 0]]);
    expect(totalQueEspera(tareas)).toBe(5);
  });
  it('un tipo que el servidor agregue después se dice tal cual, no se esconde', () => {
    expect(nombreDeTipo('algo_nuevo')).toBe('algo_nuevo');
    expect(nombreDeTipo('tercer_conteo')).toBe('Terceros conteos');
  });
  it('«Hacer un tercer conteo» sólo con uno PENDIENTE (tomado por otro no cuenta)', () => {
    expect(hayTercerConteoPendiente(tareas)).toBe(true);
    expect(hayTercerConteoPendiente([{ tipo: 'tercer_conteo', pendiente: 0, tomada: 2, hecha: 0, cancelada: 0 }])).toBe(false);
    expect(hayTercerConteoPendiente(null)).toBe(false);
  });
});

describe('[ICR.13+13.O6.C3] las tomadas hace mucho', () => {
  const ahora = Date.parse('2026-12-08T15:00:00Z');
  const t = (id: string, desde: string | null) => ({ tarea_id: id, tipo: 'dirigido', user_id: 'u' + id, nombre: id === 'c' ? null : 'Persona ' + id, desde });
  it('más de 15 minutos, la más vieja primero; ⛔ la que no trae hora también sale (al final)', () => {
    const r = tomadasViejas([t('a', '2026-12-08T14:50:00Z'), t('b', '2026-12-08T14:20:00Z'), t('c', null), t('d', '2026-12-08T14:44:00Z')], ahora);
    expect(r.map((x) => [x.tarea_id, x.minutos])).toEqual([['b', 40], ['d', 16], ['c', null]]);
    expect(r.find((x) => x.tarea_id === 'c')?.quien).toBe('Sin nombre');
  });
  it('exactamente 15 minutos todavía no es vieja (CONTROL del límite)', () => {
    expect(tomadasViejas([t('a', '2026-12-08T14:45:00Z')], ahora)).toEqual([]);
  });
  it('una hora ilegible no se vuelve cero', () => {
    expect(minutosDesde('no-es-hora', ahora)).toBeNull();
    expect(minutosDesde(null, ahora)).toBeNull();
    expect(minutosDesde('2026-12-08T16:00:00Z', ahora)).toBe(0);
  });
});

describe('[ICR.13+13.O6.C3] personas y motor', () => {
  it('sólo el supervisor DE ESTE folio recibe «Soltar» y el tercer conteo', () => {
    const sup = [{ user_id: 'u1', nombre: 'Sup' }];
    expect(esSupervisorDelFolio(sup, 'u1')).toBe(true);
    expect(esSupervisorDelFolio(sup, 'u2')).toBe(false);
    expect(esSupervisorDelFolio(sup, null)).toBe(false);
    expect(esSupervisorDelFolio(null, 'u1')).toBe(false);
  });
  it('los veredictos de muestra en palabras', () => {
    expect(nombreDeVeredicto('en_curso')).toBe('En revisión');
    expect(nombreDeVeredicto('recuento_completo')).toBe('Recuento completo');
  });
  it('⛔ el motor fuera de día dice NO MEDIDO con lo que falta y sobra; sin dato, también', () => {
    expect(textoDelMotor({ al_dia: true, faltan: 0, sobran: 0 }).al_dia).toBe(true);
    const mal = textoDelMotor({ al_dia: false, faltan: 2, sobran: 1 });
    expect(mal).toMatchObject({ al_dia: false });
    expect(mal.texto).toMatch(/^NO MEDIDO: .*faltan 2 tareas, sobran 1/);
    expect(textoDelMotor(null).texto).toMatch(/^NO MEDIDO/);
  });
});

describe('[ICR.13+13.O6.C3] la ayuda del panel (diccionario, regla P)', () => {
  const tema = CONTEXT_HELP['inventario-13-13'];
  const terminos = (tema?.groups ?? []).flatMap((g) => g.entries.map((e) => e.term));

  it('existe, no repite términos y cada definición dice algo', () => {
    expect(tema).toBeDefined();
    expect(new Set(terminos).size).toBe(terminos.length);
    for (const g of tema.groups ?? []) for (const e of g.entries) expect(e.def.trim().length, e.term).toBeGreaterThan(20);
  });

  // ⛔ Cada tipo de tarea que el panel nombra tiene su definición: un tipo nuevo sin ayuda pone esto en rojo.
  it.each([
    ['tercer_conteo', 'Tercer conteo'],
    ['dirigido', 'Recuento dirigido'],
    ['busqueda', 'Búsqueda'],
    ['muestra', 'Muestra'],
    ['escalamiento', 'Recuento de escalados'],
    ['recuento_completo', 'Recuento completo'],
    ['anaquel', 'Recuento de anaquel'],
    ['barrido', 'Barrido'],
  ])('el tipo %s (que el panel nombra) está definido como «%s»', (tipo, termino) => {
    expect(nombreDeTipo(tipo)).not.toBe(tipo);
    expect(terminos).toContain(termino);
  });

  it('⛔ la ayuda no promete lo que la pantalla niega: no dice que el supervisor reparte ni que ve diferencias', () => {
    const todo = JSON.stringify(tema);
    expect(todo).toContain('el supervisor no las asigna');
    expect(todo).toContain('No muestra el teórico ni las diferencias mientras se cuenta');
    // El límite de «tomada vieja» que la ayuda dice es el que el panel usa.
    expect(terminos).toContain(`Tomada hace más de ${MINUTOS_DE_TOMADA_VIEJA} minutos`);
  });
});

describe('[ICR.13+13.SOLTAR] soltar un anaquel', () => {
  it('la llave distingue la vuelta, y un anaquel sin id no choca con otro', () => {
    expect(llaveDeAnaquel({ aisle_id: 'a1', pass: 1 })).not.toBe(llaveDeAnaquel({ aisle_id: 'a1', pass: 2 }));
    expect(llaveDeAnaquel({ aisle_id: null, pass: 1 })).toBe('sin-anaquel:1');
  });
  it('⛔ lo que hace el contador sale del tablero; sin tablero no se afirma «contando»', () => {
    const racks = [{ code: 'TD06', holder: { user_id: 'c1' } }, { code: 'TE03', holder: null }];
    expect(queHaceElContador('c1', racks)).toBe('contando TD06');
    expect(queHaceElContador('c2', racks)).toBe('sin anaquel');
    expect(queHaceElContador('c1', null)).toBe('sin terminar');
  });
  it('los motivos son los del detalle del folio', () => {
    expect([...MOTIVOS_PARA_SOLTAR]).toEqual(['Ya no puede seguir', 'Se fue a otra tarea', 'Terminó su turno']);
  });
});

describe('[ICR.PB.4] el aviso del corte', () => {
  it('dice la foto, si congeló, los sellos y lo que quedó a medias', () => {
    expect(textoDelCorte({ expected_items: 3189, anaqueles_preconteados: 28, anaqueles_a_medias: 0, freeze_movements: true }))
      .toBe('3189 productos en la foto de Kepler · tienda congelada · 28 sellos por revisar');
    expect(textoDelCorte({ expected_items: 5, anaqueles_preconteados: 1, anaqueles_a_medias: 2, freeze_movements: false }))
      .toBe('5 productos en la foto de Kepler · tienda SIN congelar · 1 sello por revisar · 2 anaquel(es) a medias: se terminan como cualquier otro');
  });
  it('preconteo = sólo el estado open', () => {
    expect(estaEnPreconteo('open')).toBe(true);
    expect(estaEnPreconteo('counting')).toBe(false);
    expect(estaEnPreconteo(null)).toBe(false);
  });
});

describe('[ICR.13+13.RC] el recuento completo lo ordena el supervisor, persona por persona', () => {
  const rc = { hasta: 26, automatico: false, elegibles: [{ user_id: 'u1', nombre: 'Ana', renglones: 9 }] };

  it('ofrece recontar sólo a quien el servidor declara elegible, con sus renglones', () => {
    expect(renglonesSiSePuedeRecontar(rc, 'u1')).toBe(9);
    expect(renglonesSiSePuedeRecontar(rc, 'u2')).toBeNull();
  });

  it('NEGATIVA: en un folio con la regla vieja (automático) no se ofrece a nadie, aunque venga en la lista', () => {
    expect(renglonesSiSePuedeRecontar({ ...rc, automatico: true }, 'u1')).toBeNull();
  });

  it('una API de antes de RC (sin el campo) no ofrece nada', () => {
    expect(renglonesSiSePuedeRecontar(undefined, 'u1')).toBeNull();
    expect(renglonesSiSePuedeRecontar(null, 'u1')).toBeNull();
  });
});
