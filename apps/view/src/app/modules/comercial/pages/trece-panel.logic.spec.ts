import type { CondicionActa13, Estado13 } from '../components/trece-mas-trece.api';
import { CONTEXT_HELP } from '../../../shared/context-help/context-help.dictionary';
import {
  esSupervisorDelFolio, hayTercerConteoPendiente, lineasDeTareas, minutosDesde, nombreDeTipo, nombreDeVeredicto, textoDeCondicion, textoDelMotor,
  MINUTOS_DE_TOMADA_VIEJA, tomadasViejas, totalQueEspera, veredictoDelActa, llaveDeAnaquel, queHaceElContador, MOTIVOS_PARA_SOLTAR,
  textoDelCorte, estaEnPreconteo, renglonesSiSePuedeRecontar,
  avanceDelPreconteo, textoDelPreconteo, destinoDelSelloRoto, textoDelSelloRoto,
  enLaManoDelTablero, queHaceElRecontador, estaLibre, puedeIrAComer, sigueEnElFolio, ultimoCierre, topeALaVez, textoDeComida, TEXTO_PUEDE_IR_A_COMER,
  type EnLaMano, type PersonaDelPiso,
  atoradasDelPanel, nombreDeUnaTarea, textoDeExcepcion,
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

  it('[ICR.RD14] lo informativo no detiene el acta, no cuenta como condición y se lee donde se firma', () => {
    const rep: CondicionActa13 = { numero: 3, nombre: 'Exactitud del inventario', medida: true, cumple: true, detalle: '60.0 %: 3 de 5 productos', informativa: true };
    expect(veredictoDelActa({ cumple: true, condiciones: [c(1, true, true), c(2, true, true), rep] })).toEqual({
      tono: 'cumple', titulo: 'El acta cumple sus 2 condiciones.', detalle: 'Exactitud del inventario 60.0 %: 3 de 5 productos', numero: null,
    });
    // Sin contar: detiene la 1, no la exactitud sin medir.
    const sin = { ...rep, medida: false, cumple: false, detalle: 'no medida: falta contar' };
    expect(veredictoDelActa({ cumple: false, condiciones: [sin, c(1, true, false, 'nadie ha empezado a contar'), c(2, false, false)] })).toMatchObject({ tono: 'falta', numero: 1 });
    expect(textoDeCondicion(rep)).toBe('Reporte');
    expect(textoDeCondicion(sin)).toBe('NO MEDIDA');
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
  it('dice cuántos productos, si congeló, los sellos y lo que quedó a medias, sin explicar cómo funciona', () => {
    expect(textoDelCorte({ expected_items: 3189, anaqueles_preconteados: 28, anaqueles_a_medias: 0, freeze_movements: true }))
      .toBe('3189 productos por contar · tienda congelada · 28 sellos por revisar');
    expect(textoDelCorte({ expected_items: 1, anaqueles_preconteados: 1, anaqueles_a_medias: 1, freeze_movements: false }))
      .toBe('1 producto por contar · la tienda sigue vendiendo · 1 sello por revisar · 1 anaquel a medias');
    expect(textoDelCorte({ expected_items: 5, anaqueles_preconteados: 0, anaqueles_a_medias: 2, freeze_movements: true }))
      .toBe('5 productos por contar · tienda congelada · 0 sellos por revisar · 2 anaqueles a medias');
    // (segunda auditoría, regla 18) Ni mayúsculas de grito, ni «(es)», ni jerga, ni explicación.
    for (const c of [{ expected_items: 5, anaqueles_preconteados: 1, anaqueles_a_medias: 2, freeze_movements: false }]) {
      const t = textoDelCorte(c);
      for (const mal of ['SIN', '(es)', 'foto de Kepler', 'se terminan']) expect(t).not.toContain(mal);
    }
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

describe('[ICR.PB.4] (segunda auditoría) el preconteo dice de cuántos', () => {
  const r = (status: string, de: boolean, pass = 1) => ({ pass, status, de_la_reserva: de });
  it('cuenta sólo la bodega que se precuenta (de_la_reserva), en la vuelta 1', () => {
    const a = avanceDelPreconteo({ racks: [r('done', true), r('taken', true), r('free', true), r('free', false), r('done', true, 2)], reserva: { medida: true, tipos: ['bodega'] } });
    expect(a).toEqual({ medido: true, sin_reserva: false, cerrados: 1, contandose: 1, total: 3 });
    expect(textoDelPreconteo(a)).toEqual({ texto: '1 de 3 anaqueles de bodega cerrados · 1 contándose', alerta: false });
    expect(textoDelPreconteo({ ...a, contandose: 0, total: 1 }).texto).toBe('1 de 1 anaquel de bodega cerrado');
  });
  it('⛔ sin reserva nadie puede contar, y se dice; sin el campo (API vieja), no medido', () => {
    const sin = avanceDelPreconteo({ racks: [r('free', false)], reserva: { medida: true, tipos: [] } });
    expect(textoDelPreconteo(sin)).toEqual({ texto: 'Nadie tiene la bodega reservada: nadie puede precontar. Resérvala en el folio.', alerta: true });
    expect(textoDelPreconteo(avanceDelPreconteo({ racks: [r('done', true)] })).alerta).toBe(true);
    expect(avanceDelPreconteo(null).medido).toBe(false);
    expect(textoDelPreconteo(avanceDelPreconteo({ racks: [], reserva: { medida: true, tipos: ['bodega'] } })).texto).toBe('Ningún anaquel es sólo de bodega: no hay nada que precontar.');
  });
});

describe('[ICR.PB.4] (segunda auditoría, rojo 1) a dónde va un anaquel con el sello roto', () => {
  const cont = [{ user_id: 'a', termino: '2026-12-07T20:00:00Z' }, { user_id: 'b', termino: null }];
  it('sin reserva, a la cola; con reserva viva, a quien la tiene; con reserva de quien ya terminó, a nadie', () => {
    expect(destinoDelSelloRoto([], cont)).toBe('cola');
    expect(destinoDelSelloRoto(['b'], cont)).toBe('reserva');
    expect(destinoDelSelloRoto(['a', 'b'], cont)).toBe('reserva');
    expect(destinoDelSelloRoto(['a'], cont)).toBe('sin_dueno');
  });
  it('⛔ sin la reserva leída no se afirma, y quien no está entre los contadores no se da por terminado', () => {
    expect(destinoDelSelloRoto(null, cont)).toBe('no_medido');
    expect(destinoDelSelloRoto(['zz'], cont)).toBe('reserva');
  });
  it('la frase dice la verdad en cada caso', () => {
    expect(textoDelSelloRoto('sin_dueno', 'BD02')).toBe('Se borra lo contado en BD02, y nadie lo puede contar: quien tiene la bodega ya terminó. Quita la reserva.');
    expect(textoDelSelloRoto('cola', 'BD02')).not.toMatch(/nadie/);
    expect(textoDelSelloRoto('no_medido', 'BD02')).toBe('Se borra lo contado en BD02.');
  });
});

// ─── [ICR.13+13.E8] Ayudando en otro anaquel · [ICR.13+13.COMIDA] Libre para ir a comer ───────────────────────────────────
/** El tablero de Abastos: Laura tiene TE04; la cola le dio a Claudia el nivel 3 de TE04 cuando terminó el suyo. */
const racks13 = [
  { aisle_id: 'a4', pass: 1, code: 'TE04', holder: { user_id: 'laura' } },
  { aisle_id: 'a5', pass: 1, code: 'TE05', holder: { user_id: 'david' } },
  { aisle_id: 'a6', pass: 1, code: 'TE06', holder: null },
];
const nivel = (user_id: string, aisle_id: string, code: string, n: number) => ({ user_id, aisle_id, code, pass: 1, bin_id: `${aisle_id}-${n}`, bin_code: `${code}${n}`, nivel: n });
const mano = (m: Partial<EnLaMano> = {}): EnLaMano => ({
  niveles: [nivel('claudia', 'a4', 'TE04', 3)],
  recuentos: [],
  cierres: [{ user_id: 'claudia', ultimo: '2026-12-08T18:40:00.000Z' }, { user_id: 'pepe', ultimo: '2026-12-08T18:10:00.000Z' }],
  ...m,
});

describe('[ICR.13+13.E8] quien ayuda en el anaquel de otra persona', () => {
  it('⛔ ya no sale «sin anaquel»: dice el anaquel y el nivel donde ayuda', () => {
    expect(queHaceElContador('claudia', racks13, mano())).toBe('ayudando en TE04 · nivel 3');
  });
  it('varios niveles del mismo anaquel se resumen en una línea', () => {
    const m = mano({ niveles: [nivel('claudia', 'a4', 'TE04', 4), nivel('claudia', 'a4', 'TE04', 3)] });
    expect(queHaceElContador('claudia', racks13, m)).toBe('ayudando en TE04 · niveles 3 y 4');
  });
  it('con anaquel propio y ayuda en otro, dice las dos cosas', () => {
    const m = mano({ niveles: [nivel('david', 'a4', 'TE04', 5)] });
    expect(queHaceElContador('david', racks13, m)).toBe('contando TE05 · ayudando en TE04 · nivel 5');
  });
  it('los niveles de SU anaquel no son ayuda (el anaquel le pasó al terminar la dueña)', () => {
    const m = mano({ niveles: [nivel('laura', 'a4', 'TE04', 1)] });
    expect(queHaceElContador('laura', racks13, m)).toBe('contando TE04');
  });
  it('sin `en_la_mano` (una API anterior) dice lo de siempre, y sin tablero no afirma nada', () => {
    expect(queHaceElContador('claudia', racks13)).toBe('sin anaquel');
    expect(queHaceElContador('claudia', null, mano())).toBe('sin terminar');
    expect(enLaManoDelTablero({ racks: [] })).toBeNull();
    expect(enLaManoDelTablero({ en_la_mano: { niveles: [], recuentos: [] } })).toBeNull();
    expect(enLaManoDelTablero({ en_la_mano: mano() })).toEqual(mano());
  });
});

describe('[ICR.13+13.COMIDA] libre para ir a comer', () => {
  it('libre sólo sin NADA en la mano: ni anaquel, ni nivel vivo, ni recuento', () => {
    expect(estaLibre('pepe', racks13, mano())).toBe(true);
    expect(estaLibre('laura', racks13, mano())).toBe(false); // anaquel tomado
    expect(estaLibre('claudia', racks13, mano())).toBe(false); // nivel vivo en TE04
    expect(estaLibre('pepe', racks13, mano({ recuentos: [{ user_id: 'pepe', tomados: 1 }] }))).toBe(false); // recuento tomado
  });
  it('⛔ sin tablero o sin `en_la_mano` no se sabe: nunca «libre»', () => {
    expect(estaLibre('pepe', null, mano())).toBeNull();
    expect(estaLibre('pepe', racks13, null)).toBeNull();
    expect(puedeIrAComer({ user_id: 'pepe' }, racks13, null)).toBe(false);
  });
  it('⛔ CONTROL: con un recuento tomado NO sale libre ni en la línea; el mismo caso sin el recuento, sí', () => {
    const conRecuento = mano({ recuentos: [{ user_id: 'pepe', tomados: 1 }] });
    expect(puedeIrAComer({ user_id: 'pepe', termino: null }, racks13, conRecuento)).toBe(false);
    expect(queHaceElRecontador('pepe', racks13, conRecuento)).toBe('recontando');
    const pepe = (m: EnLaMano): PersonaDelPiso => ({ user_id: 'pepe', nombre: 'Pepe', en_el_piso: true, comida: puedeIrAComer({ user_id: 'pepe' }, racks13, m), ultimo: ultimoCierre('pepe', m) });
    expect(textoDeComida([pepe(conRecuento)])).toBeNull();
    // El control: la regla SÍ puede decir que sí (no es un instrumento que siempre contesta «no»).
    expect(puedeIrAComer({ user_id: 'pepe', termino: null }, racks13, mano())).toBe(true);
    expect(textoDeComida([pepe(mano())])).toBe('Buen momento para mandar a comer a: Pepe · no más de 1 a la vez');
  });
  it('quien terminó, o quien todavía no cierra nada (arranque del conteo), no se propone', () => {
    expect(puedeIrAComer({ user_id: 'pepe', termino: '2026-12-08T19:00:00.000Z' }, racks13, mano())).toBe(false);
    expect(puedeIrAComer({ user_id: 'nueva', termino: null }, racks13, mano())).toBe(false);
    expect(estaLibre('nueva', racks13, mano())).toBe(true);
  });
  it('[E9] quien terminó lo suyo y recuenta lo ajeno sigue en el folio; quien terminó y no volvió a hacer nada, no', () => {
    const termino = '2026-12-08T18:00:00.000Z';
    const despues = mano({ cierres: [{ user_id: 'pepe', ultimo: '2026-12-08T18:30:00.000Z' }] });
    expect(sigueEnElFolio({ user_id: 'pepe', termino }, racks13, despues)).toBe(true);
    expect(puedeIrAComer({ user_id: 'pepe', termino }, racks13, despues)).toBe(true);
    const conTarea = mano({ recuentos: [{ user_id: 'pepe', tomados: 1 }], cierres: [] });
    expect(sigueEnElFolio({ user_id: 'pepe', termino }, racks13, conTarea)).toBe(true);
    expect(puedeIrAComer({ user_id: 'pepe', termino }, racks13, conTarea)).toBe(false);
    const antes = mano({ cierres: [{ user_id: 'pepe', ultimo: '2026-12-08T17:50:00.000Z' }] });
    expect(sigueEnElFolio({ user_id: 'pepe', termino }, racks13, antes)).toBe(false);
    expect(sigueEnElFolio({ user_id: 'pepe', termino: null }, racks13, null)).toBe(true);
  });
  it('el texto de la fila es corto y sin mayúsculas de énfasis', () => {
    expect(TEXTO_PUEDE_IR_A_COMER).toBe('libre · puede ir a comer');
  });
});

describe('[ICR.13+13.COMIDA] la línea escalonada: no más de una de cada tres a la vez', () => {
  it('el tope es una de cada tres de quienes siguen en el folio, y al menos una', () => {
    expect([0, 1, 2, 3, 5, 6, 8, 9, 13].map(topeALaVez)).toEqual([1, 1, 1, 1, 1, 2, 2, 3, 4]);
  });
  it('primero quien acaba de cerrar; quien terminó no cuenta para el tope; nadie libre = nada', () => {
    const p = (user_id: string, nombre: string, comida: boolean, ultimo: string | null, en_el_piso = true): PersonaDelPiso => ({ user_id, nombre, en_el_piso, comida, ultimo });
    const piso = [
      p('c', 'Claudia', true, '2026-12-08T18:10:00.000Z'),
      p('d', 'David', true, '2026-12-08T18:40:00.000Z'),
      p('e', 'Ema', false, null),
      p('f', 'Fer', false, null),
      p('g', 'Gil', false, null),
      p('h', 'Hugo', false, null),
      p('t', 'Toño', false, '2026-12-08T17:00:00.000Z', false), // terminó: no cuenta
    ];
    expect(textoDeComida(piso)).toBe('Buen momento para mandar a comer a: David, Claudia · no más de 2 a la vez');
    expect(textoDeComida(piso.map((x) => ({ ...x, comida: false })))).toBeNull();
    expect(textoDeComida([])).toBeNull();
  });
  it('quien es contador y recontador a la vez se cuenta una sola vez', () => {
    const doble: PersonaDelPiso[] = [
      { user_id: 'c', nombre: 'Claudia', en_el_piso: false, comida: false, ultimo: '2026-12-08T18:10:00.000Z' },
      { user_id: 'c', nombre: 'Claudia', en_el_piso: true, comida: true, ultimo: '2026-12-08T18:10:00.000Z' },
    ];
    expect(textoDeComida(doble)).toBe('Buen momento para mandar a comer a: Claudia · no más de 1 a la vez');
  });
});

describe('[ICR.13+13.E14] la excepción a «quien contó algo no lo recuenta», en palabras', () => {
  it('lo que nadie puede recontar: qué es y dónde, quién lo contó (lo podría hacer con excepción) y a quién ya se le autorizó', () => {
    const a = atoradasDelPanel([
      { tarea_id: 't1', tipo: 'muestra', que: 'Chocolate grande · TE048', candidatos: [{ user_id: 'c1', nombre: 'Ana' }, { user_id: 'c2', nombre: null }], autorizados: [] },
      { tarea_id: 't2', tipo: 'barrido', que: 'TE04', candidatos: [], autorizados: [{ user_id: 'c1', nombre: 'Ana' }] },
      { tarea_id: 't3', tipo: 'nuevo_tipo', que: null, candidatos: [], autorizados: [] },
    ]);
    expect(a).toEqual([
      { tarea_id: 't1', titulo: 'Muestra · Chocolate grande · TE048', candidatos: [{ user_id: 'c1', nombre: 'Ana' }, { user_id: 'c2', nombre: 'Sin nombre' }], autorizados: '' },
      { tarea_id: 't2', titulo: 'Barrido · TE04', candidatos: [], autorizados: 'Ana' },
      // Un tipo que el servidor agregue después se dice tal cual, sin «undefined».
      { tarea_id: 't3', titulo: 'nuevo_tipo', candidatos: [], autorizados: '' },
    ]);
    // CONTROL: una API vieja (sin el campo) no inventa nada.
    expect(atoradasDelPanel(undefined)).toEqual([]);
    expect(nombreDeUnaTarea('tercer_conteo')).toBe('Tercer conteo');
  });

  it('una excepción autorizada en una línea: quién recuenta qué, quién la autorizó y por qué; sin ids', () => {
    const x = { nombre: 'Ana', tipo: 'dirigido', que: 'Chocolate grande', por_nombre: 'Sara', motivo: 'Sin más gente disponible' };
    expect(textoDeExcepcion(x)).toBe('Ana recuenta lo que contó (Recuento dirigido · Chocolate grande). Autorizó Sara: Sin más gente disponible');
    expect(textoDeExcepcion({ ...x, nombre: null, por_nombre: null, que: null })).toBe('Sin nombre recuenta lo que contó (Recuento dirigido). Autorizó sin nombre: Sin más gente disponible');
  });
});
