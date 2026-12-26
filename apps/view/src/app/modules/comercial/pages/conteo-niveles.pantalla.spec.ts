/**
 * `[ICR.Z1.3]` La pantalla del contador: las reglas del nivel siguen CONECTADAS (la pantalla arrastra
 * `@zxing/browser` y Capacitor y no se monta en una prueba: se lee su fuente, como `conteo-anaquel.spec`).
 * Cada afirmación tiene su prueba NEGATIVA: se rompe la fuente a propósito y la afirmación truena.
 */
import { readFileSync } from 'node:fs';
import { posicionAtras, posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RETORNO = String.fromCharCode(13);
const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(RETORNO).join('');
/** [ICR.R2b] La cantidad se captura en la pieza de todo el inventario: lo que exigía el campo de Contar se exige ahí. */
const PIEZA = readFileSync(join(__dirname, '../components/cantidad-contada.component.ts'), 'utf8').split(RETORNO).join('');
const plantillaDe = (fuente: string): string => {
  const desde = fuente.indexOf('template: ');
  const hasta = fuente.indexOf('  styles: [');
  const t = desde >= 0 && hasta > desde ? fuente.slice(desde, hasta) : '';
  return t.replace(/<!--[\s\S]*?-->/g, '');
};
const metodoDe = (fuente: string, desde: string, hasta: string): string => {
  const i = fuente.indexOf(desde);
  const j = fuente.indexOf(hasta, i + 1);
  return i >= 0 && j > i ? fuente.slice(i, j) : '';
};

/** ⛔ La etiqueta de un nivel cambia de nivel y NUNCA se toma como producto, por las tres puertas. */
function afirmarEtiquetaNoEsProducto(fuente: string) {
  const enter = metodoDe(fuente, '  onCodeEnter() {', '  private resolveCode() {');
  expect(enter, 'no se encontró onCodeEnter()').not.toBe('');
  const i = enter.indexOf('this.atenderEtiqueta(this.code())');
  expect(i, 'el Enter del código no intercepta la etiqueta').toBeGreaterThan(-1);
  expect(i, 'la etiqueta se busca como producto ANTES de interceptarla').toBeLessThan(enter.indexOf('this.resolveCode()'));
  const camara = metodoDe(fuente, '  private onScanned(raw: string) {', '  stopScan() {');
  expect(camara.indexOf('this.atenderEtiqueta(raw)'), 'la cámara toma la etiqueta como producto').toBeGreaterThan(-1);
  expect(camara.indexOf('this.atenderEtiqueta(raw)')).toBeLessThan(camara.indexOf('this.resolveCode()'));
  const submit = metodoDe(fuente, '  async submit() {', '  private focusCode()');
  const g = submit.indexOf('this.atenderEtiqueta(barcode)');
  expect(g, 'registrar guarda una etiqueta como producto').toBeGreaterThan(-1);
  expect(g).toBeLessThan(submit.indexOf('await this.offline.queueScan('));
  // Y la captura viaja con su nivel.
  expect(submit).toContain('bin_id: binId,');
}

describe('[ICR.Z1.3] escanear la etiqueta del nivel cambia de nivel sin tomarla como producto', () => {
  it('la pantalla real', () => afirmarEtiquetaNoEsProducto(CONTEO));
  it('NEGATIVA — sin la intercepción en el Enter del código, truena', () => {
    expect(() => afirmarEtiquetaNoEsProducto(CONTEO.replace('if (this.atenderEtiqueta(this.code())) return;', ''))).toThrow();
  });
  it('NEGATIVA — sin el nivel en la captura, truena', () => {
    expect(() => afirmarEtiquetaNoEsProducto(CONTEO.split('bin_id: binId,').join(''))).toThrow();
  });
});

/** La tira de niveles arriba, con estado por icono y texto (no sólo color) y el fallback de un toque. */
function afirmarTira(fuente: string) {
  const p = plantillaDe(fuente);
  expect(p).toContain('@for (n of tira(); track n.bin_id)');
  expect(p).toContain('(click)="elegirNivel(n)"');
  expect(p).toContain('[attr.aria-label]="textoNivel(n)"');
  expect(p).toContain('[attr.aria-pressed]="n.actual"');
  expect(p, 'el nivel no se ve junto al anaquel').toContain('@if (rotuloNivel(); as rn)');
  expect(p, 'falta la instrucción de una línea').toContain('{{ instruccion() }}');
}

describe('[ICR.Z1.3] la tira de niveles y «qué hacer ahora»', () => {
  it('la pantalla real', () => afirmarTira(CONTEO));
  it('NEGATIVA — sin el toque de respaldo, truena', () => {
    expect(() => afirmarTira(CONTEO.replace('(click)="elegirNivel(n)"', ''))).toThrow();
  });
});

/**
 * «Terminé» con niveles sin contar abre UNA ventana.
 * ⛔ `[ICR.13+13.O5]` (D4) **Un nivel es vacío sólo si alguien lo confirma.** Esta afirmación exigía el defecto
 * (`repartirSinVisitar(…nivelesEscaneados())` y `enviarCierre(vaciosSolos)`: lo escaneado y sin captura se declaraba
 * vacío solo). Se invierte: se pregunta TODO nivel sin captura; «Todos están vacíos» marca y no cierra; cierra el
 * botón que nombra los niveles.
 */
function afirmarVentanaDeNiveles(fuente: string) {
  const terminar = metodoDe(fuente, '  async terminarRack() {', '  private abrirPreguntaNiveles(');
  expect(terminar, 'no se encontró terminarRack()').not.toBe('');
  // `[ICR.Z1.16]` Con el anaquel compartido se preguntan sólo MIS niveles (`tiraMia` = la tira sin los ajenos).
  expect(terminar).toContain('const preguntar = nivelesSinVisitar(this.tiraMia());');
  // (segunda revisión, H-F) Y la pregunta pasa antes por la cola del teléfono (`preguntarLoQueFalta`), también aquí.
  expect(terminar, '«Terminé» cierra sin preguntar por los niveles sin captura').toContain('if (preguntar.length) { void this.preguntarLoQueFalta(id, preguntar); return; }');
  expect(terminar, 'se cierra sin decirle al servidor que cuenta por nivel').toContain('void this.enviarCierre([]);');
  // Nada declara un vacío sin preguntar: ni la función, ni el registro de etiquetas escaneadas.
  for (const resto of ['repartirSinVisitar', 'nivelesEscaneados', 'marcarEscaneado', 'vaciosSolos', 'vaciosYaSabidos'])
    expect(fuente, `volvió «${resto}»: un nivel escaneado se declararía vacío sin preguntar`).not.toContain(resto);
  const p = plantillaDe(fuente);
  expect(p).toContain('<dialog #nivelesDialog');
  expect(p).toContain("(click)=\"responderNivel(n, 'vacio')\"");
  expect(p).toContain("(click)=\"responderNivel(n, 'falta')\"");
  // «Todos están vacíos» es secundario, sólo con más de un nivel, y se apaga al marcar (un doble toque no confirma).
  const todos = p.indexOf('(click)="tocarTodosVacios()"');
  expect(todos, 'falta «Todos están vacíos»').toBeGreaterThan(-1);
  const botonTodos = p.slice(posicionAtras(p, '<button', todos), posicionDe(p, '</button>', todos));
  expect(botonTodos).toContain('Todos están vacíos');
  expect(botonTodos, '«Todos están vacíos» volvió a ser el botón principal').toContain('severity="secondary" [outlined]="true"');
  expect(botonTodos).toContain('[disabled]="!!textoConfirmar()"');
  expect(p.slice(posicionAtras(p, '@if (', todos), todos)).toContain('@if (faltan.length > 1) {');
  // El que marca NO cierra…
  const tocar = metodoDe(fuente, '  tocarTodosVacios() {', '  confirmarVacios() {');
  expect(tocar, 'no se encontró tocarTodosVacios()').not.toBe('');
  expect(tocar).toContain('this.respuestasNiveles.set(marcarTodosVacios(preguntados));');
  expect(tocar, '«Todos están vacíos» cierra el anaquel en un toque').not.toContain('enviarCierre');
  expect(tocar, '«Todos están vacíos» cierra la ventana').not.toContain('this.preguntaNiveles.set(null)');
  // …y el Enter del lector no cae sobre el botón que confirma: el foco vuelve al campo de escaneo.
  expect(tocar).toContain('this.nivelesEscaneo?.nativeElement?.focus()');
  // …cierra el botón que NOMBRA los niveles, y sale en otro lugar (abajo de la lista).
  const confirmar = p.indexOf('(click)="confirmarVacios()"');
  expect(confirmar, 'falta el botón que confirma los vacíos').toBeGreaterThan(-1);
  expect(confirmar, 'el botón que confirma quedó donde estaba «Todos están vacíos»').toBeGreaterThan(p.indexOf('</ul>', todos));
  expect(p.slice(posicionAtras(p, '@if (', confirmar), posicionDe(p, '</button>', confirmar))).toContain('@if (textoConfirmar(); as t) {');
  expect(p.slice(confirmar, posicionDe(p, '</button>', confirmar))).toContain('{{ t }}');
  expect(fuente).toContain('return p && todosMarcadosVacios(p, this.respuestasNiveles()) ? textoConfirmarVacios(p) : null;');
  const cierra = metodoDe(fuente, '  confirmarVacios() {', '  cancelarPreguntaNiveles() {');
  expect(cierra).toContain('if (!preguntados || !todosMarcadosVacios(preguntados, this.respuestasNiveles())) return;');
  expect(cierra).toContain('void this.enviarCierre(');
  // Contestar nivel por nivel pasa por la regla probada (`responderUnNivel`): repetir «Vacío» no decide.
  const responder = metodoDe(fuente, '  responderNivel(n: NivelDeLaTira, r: RespuestaDeNivel) {', '  tocarTodosVacios() {');
  expect(responder).toContain('responderUnNivel(preguntados, this.respuestasNiveles(), n.bin_id, r)');
  expect(fuente, 'el 409 NIVELES_SIN_DECLARAR no vuelve a preguntar').toContain("cuerpo?.code === 'NIVELES_SIN_DECLARAR'");
  // Lo ya confirmado en este intento viaja junto con lo que se conteste después (si no, el servidor lo vuelve a pedir sin fin).
  expect(responder).toContain('...this.vaciosConfirmados, ...d.niveles_vacios');
  expect(cierra).toContain('...this.vaciosConfirmados, ...preguntados.map((n) => n.bin_id)');
}

describe('[ICR.Z1.3][ICR.13+13.O5] la ventana de niveles sin contar: un vacío lo confirma una persona', () => {
  it('la pantalla real', () => afirmarVentanaDeNiveles(CONTEO));
  it('NEGATIVA — cerrar sin preguntar truena', () => {
    expect(() => afirmarVentanaDeNiveles(CONTEO.replace('void this.preguntarLoQueFalta(id, preguntar)', 'void 0'))).toThrow(/cierra sin preguntar/);
  });
  it('NEGATIVA — si «Terminé» sólo pregunta a veces (la condición se afloja), truena', () => {
    // La mutación `preguntar.length > 99` pasaba sin que nada la viera: la afirmación sólo buscaba la llamada.
    const mutante = CONTEO.replace('if (preguntar.length) { void this.preguntarLoQueFalta(id, preguntar); return; }', 'if (preguntar.length > 99) { void this.preguntarLoQueFalta(id, preguntar); return; }');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarVentanaDeNiveles(mutante)).toThrow(/cierra sin preguntar/);
  });
  it('NEGATIVA (H-F) — si la primera pregunta de «Terminé» vuelve a saltarse la cola del teléfono, truena', () => {
    const mutante = CONTEO.replace('if (preguntar.length) { void this.preguntarLoQueFalta(id, preguntar); return; }', 'if (preguntar.length) { this.abrirPreguntaNiveles(preguntar); return; }');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarVentanaDeNiveles(mutante)).toThrow(/cierra sin preguntar/);
  });
  it('NEGATIVA (D4) — si «Todos están vacíos» vuelve a cerrar en un toque, truena', () => {
    const mutante = CONTEO.replace('this.respuestasNiveles.set(marcarTodosVacios(preguntados));', 'this.respuestasNiveles.set(marcarTodosVacios(preguntados));\n    void this.enviarCierre(preguntados.map((n) => n.bin_id));');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarVentanaDeNiveles(mutante)).toThrow(/cierra el anaquel en un toque/);
  });
  it('NEGATIVA (D4) — si vuelven los «vacíos solos» de lo escaneado, truena', () => {
    const mutante = CONTEO.replace('const preguntar = nivelesSinVisitar(this.tiraMia());', 'const preguntar = nivelesSinVisitar(this.tiraMia());const vaciosSolos = preguntar.splice(1);');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarVentanaDeNiveles(mutante)).toThrow(/sin preguntar/);
  });
  it('NEGATIVA (D4) — si «Todos están vacíos» vuelve a ser el botón principal, truena', () => {
    const mutante = CONTEO.replace('severity="secondary" [outlined]="true" class="ic-niveles-todos"', 'class="ic-niveles-todos"');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarVentanaDeNiveles(mutante)).toThrow(/botón principal/);
  });
  it('NEGATIVA (D4) — si el botón que confirma no exige que todo esté marcado, truena', () => {
    const mutante = CONTEO.replace('if (!preguntados || !todosMarcadosVacios(preguntados, this.respuestasNiveles())) return;', 'if (!preguntados) return;');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarVentanaDeNiveles(mutante)).toThrow();
  });
});

/**
 * ⛔ `[ICR.13+13.O5]` (D5) **El teléfono no cierra el anaquel con capturas por subir.** «Terminé» (y «Sí, está
 * vacío») esperan al envío en curso, mandan lo pendiente, CUENTAN lo que quedó y sólo con cero cierran; el cierre
 * viaja con el número que se leyó (`por_subir`), que el servidor exige en cero en un 13+13.
 *
 * (revisión a ciegas, H3) **Sólo un 13+13 se detiene.** En un folio de dos vueltas el anaquel cierra como siempre:
 * una captura que el servidor nunca contesta no deja a ese teléfono sin poder cerrar ningún anaquel.
 */
function afirmarCierreAlDia(fuente: string) {
  const compuerta = metodoDe(fuente, '  private async alDiaParaCerrar(', '  async confirmarVacio() {');
  expect(compuerta, 'no se encontró alDiaParaCerrar()').not.toBe('');
  const subir = compuerta.indexOf('await this.offline.flush({ esperar: true })');
  const contar = compuerta.indexOf('porSubir = (await this.offline.resumenDelFolio(id)).pendientes;');
  expect(subir, 'no espera al envío en curso antes de cerrar').toBeGreaterThan(-1);
  expect(contar, 'no cuenta lo que quedó por subir').toBeGreaterThan(subir);
  expect(compuerta, 'la compuerta detiene también a un folio de dos vueltas: sólo un 13+13 se detiene')
    .toContain('const aviso = this.esTrece() ? avisoPorSubir(porSubir, boton) : null;');
  expect(compuerta).toContain('this.avisoAlCerrar.set(aviso);');
  expect(compuerta, 'la compuerta no devuelve el número que leyó').toContain('return { ok: !aviso, porSubir };');
  // «Terminé»: la compuerta va ANTES de preguntar por los niveles y de cerrar.
  const terminar = metodoDe(fuente, '  async terminarRack() {', '  private abrirPreguntaNiveles(');
  const puerta = terminar.indexOf('const alDia = await this.alDiaParaCerrar(id, true);');
  expect(puerta, '«Terminé» no pasa por la compuerta').toBeGreaterThan(-1);
  expect(terminar.indexOf('if (!alDia.ok) return;'), '«Terminé» sigue aunque falte subir').toBeGreaterThan(puerta);
  expect(terminar.indexOf('if (!alDia.ok) return;')).toBeLessThan(terminar.indexOf('nivelesSinVisitar('));
  expect(terminar.indexOf('if (!alDia.ok) return;')).toBeLessThan(terminar.indexOf('this.enviarCierre('));
  // El cierre: vuelve a contar justo antes de mandar, y declara el número que LEYÓ (no una constante).
  const cierre = metodoDe(fuente, '  private async enviarCierre(', '  soltarRack() {');
  expect(cierre, 'no se encontró enviarCierre()').not.toBe('');
  const recuenta = cierre.indexOf('const alDia = await this.alDiaParaCerrar(id, false);');
  expect(recuenta, 'el cierre no vuelve a contar antes de mandar').toBeGreaterThan(-1);
  const frena = cierre.indexOf('if (!alDia.ok) {');
  expect(frena, 'el cierre manda aunque el recuento diga que falta subir').toBeGreaterThan(recuenta);
  expect(frena).toBeLessThan(cierre.indexOf('this.svc.rackFinish('));
  expect(cierre, 'el cierre no declara cuántas le faltan por subir').toContain('{}), por_subir: alDia.porSubir ?? undefined })');
  // «Sí, está vacío» pasa por la misma compuerta, y el aviso nombra ESE botón.
  const vacio = metodoDe(fuente, '  async confirmarVacio() {', '  async terminarRack() {');
  const puertaVacio = vacio.indexOf("const alDia = await this.alDiaParaCerrar(id, true, 'Sí, está vacío');");
  expect(puertaVacio, '«Está vacío» no pasa por la compuerta').toBeGreaterThan(-1);
  const frenaVacio = vacio.indexOf('if (!alDia.ok) {');
  expect(frenaVacio, '«Está vacío» cierra aunque falte subir').toBeGreaterThan(puertaVacio);
  expect(frenaVacio).toBeLessThan(vacio.indexOf('this.svc.rackFinish('));
  expect(vacio, '«Está vacío» no declara cuántas le faltan por subir').toContain('{ vacio: true, por_subir: alDia.porSubir ?? undefined }');
  // (revisión a ciegas, H6) Con tiempo límite: una petición colgada dejaba los dos botones girando.
  expect(vacio, '«Sí, está vacío» no tiene tiempo límite').toContain('.pipe(timeout(15_000), takeUntilDestroyed(this.destroyRef))');
  // El aviso: con texto, role="alert", fuera de la condición que esconde «Terminé».
  const p = plantillaDe(fuente);
  const aviso = p.indexOf('@if (avisoAlCerrar(); as ac) {');
  expect(aviso, 'no se dice que faltan capturas por subir').toBeGreaterThan(-1);
  expect(p.slice(aviso, aviso + 220)).toContain('role="alert"');
  expect(p.slice(aviso, aviso + 220)).toContain('{{ ac }}');
}

describe('[ICR.13+13.O5] (D5) «Terminé» no cierra con capturas por subir', () => {
  it('la pantalla real', () => afirmarCierreAlDia(CONTEO));
  it('NEGATIVA — si deja de esperar al envío en curso, truena', () => {
    const mutante = CONTEO.replace('await this.offline.flush({ esperar: true })', 'await this.offline.flush()');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCierreAlDia(mutante)).toThrow(/no espera al envío/);
  });
  it('NEGATIVA — si «Terminé» cierra aunque falte subir, truena', () => {
    const mutante = CONTEO.replace('if (!alDia.ok) return;', '');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCierreAlDia(mutante)).toThrow(/sigue aunque falte subir/);
  });
  it('NEGATIVA — si el cierre deja de declarar lo que falta por subir, truena', () => {
    const mutante = CONTEO.replace('{}), por_subir: alDia.porSubir ?? undefined })', '{}) })');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCierreAlDia(mutante)).toThrow(/no declara/);
  });
  it('NEGATIVA (H3) — si el cierre vuelve a mandar la constante 0 en lugar del número leído, truena', () => {
    const mutante = CONTEO.replace('{}), por_subir: alDia.porSubir ?? undefined })', '{}), por_subir: 0 })');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCierreAlDia(mutante)).toThrow(/no declara/);
  });
  it('NEGATIVA (H3) — si la compuerta vuelve a detener a un folio de dos vueltas, truena', () => {
    const mutante = CONTEO.replace('const aviso = this.esTrece() ? avisoPorSubir(porSubir, boton) : null;', 'const aviso = avisoPorSubir(porSubir, boton);');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCierreAlDia(mutante)).toThrow(/sólo un 13\+13 se detiene/);
  });
  it('NEGATIVA — si «Está vacío» se salta la compuerta, truena', () => {
    const mutante = CONTEO.replace("const alDia = await this.alDiaParaCerrar(id, true, 'Sí, está vacío');", 'const alDia = { ok: true, porSubir: 0 };');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCierreAlDia(mutante)).toThrow(/«Está vacío» no pasa/);
  });
  it('NEGATIVA (H6) — si «Sí, está vacío» se queda sin tiempo límite, truena', () => {
    const vacio = metodoDe(CONTEO, '  async confirmarVacio() {', '  async terminarRack() {');
    expect(vacio).not.toBe('');
    const mutante = CONTEO.replace(vacio, () => vacio.replace('.pipe(timeout(15_000), takeUntilDestroyed(this.destroyRef))', '.pipe(takeUntilDestroyed(this.destroyRef))'));
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCierreAlDia(mutante)).toThrow(/no tiene tiempo límite/);
  });
});

/**
 * ⛔ `[ICR.13+13.O5]` (revisión a ciegas, H1 y H8) **Un nivel cuya captura se quedó en el teléfono NO se pregunta
 * «¿vacío?».** Cuando el servidor dice que faltan niveles, la pantalla mira primero su cola: si alguno de esos
 * niveles tiene una captura que no ha entrado (espera a que la persona diga el producto o la unidad, o fue
 * rechazada), lo dice y no pregunta. Y si el servidor nombra un nivel que esta tira no trae, la tira se refresca.
 */
function afirmarNoPreguntaPorLoContado(fuente: string) {
  const cierre = metodoDe(fuente, '  private async enviarCierre(', '  soltarRack() {');
  expect(cierre, 'el rechazo por niveles pregunta «¿vacío?» sin mirar la cola del teléfono')
    .toContain('if (faltan.length) { void this.preguntarLoQueFalta(id, faltan); return; }');
  expect(cierre, 'si el servidor nombra un nivel que la tira no trae, la tira no se refresca')
    .toContain("if (cuerpo?.code === 'NIVEL_VACIO_CON_CAPTURAS' || cuerpo?.code === 'NIVELES_SIN_DECLARAR') this.pedirRack();");
  const m = metodoDe(fuente, '  private async preguntarLoQueFalta(', '  private async enviarCierre(');
  expect(m, 'no se encontró preguntarLoQueFalta()').not.toBe('');
  const lee = m.indexOf('sinEntrar = await this.offline.sinEntrarFor(id);');
  const aparta = m.indexOf('const conCaptura = nivelesConCapturaSinEntrar(faltan, sinEntrar, rack);');
  const rama = m.indexOf('if (conCaptura.length) {');
  // (segunda revisión, H-F) Si la cola NO se pudo leer, no se pregunta «¿vacío?» a ciegas: se dice y no se cierra.
  const noLeyo = m.indexOf('this.avisoAlCerrar.set(avisoColaSinLeer());');
  expect(noLeyo, 'si la cola del teléfono no se pudo leer, de todos modos pregunta «¿vacío?»').toBeGreaterThan(lee);
  expect(noLeyo).toBeLessThan(aparta);
  expect(m.slice(noLeyo, aparta), 'si la cola del teléfono no se pudo leer, de todos modos pregunta «¿vacío?»').toContain('return;');
  const dice = m.indexOf('this.avisoAlCerrar.set(avisoCapturaSinEntrar(conCaptura));');
  const pregunta = m.indexOf('this.abrirPreguntaNiveles(faltan);');
  expect(lee, 'no lee las capturas que este teléfono tiene sin entrar').toBeGreaterThan(-1);
  expect(aparta, 'no aparta los niveles con una captura sin entrar').toBeGreaterThan(lee);
  expect(rama).toBeGreaterThan(aparta);
  expect(dice, 'no dice qué nivel tiene la captura sin entrar').toBeGreaterThan(rama);
  expect(pregunta, 'ya no pregunta por los niveles que sí faltan').toBeGreaterThan(dice);
  expect(m.slice(dice, pregunta), 'con una captura sin entrar, de todos modos pregunta «¿vacío?»').toContain('return;');
  // Lo confirmado en ese intento ya no vale: el anaquel no cierra hasta que la captura entre o se deshaga.
  expect(m.slice(rama, dice)).toContain('this.vaciosConfirmados = [];');
  // (segunda revisión, H-F) «Sí, está vacío»: antes de cerrar mira la cola; con una captura de este anaquel sin
  // entrar, o sin poder leerla, no cierra. Y si el aviso es «falta subir», la pregunta se queda abierta: el aviso
  // nombra «Sí, está vacío» y ese botón tiene que seguir a la vista.
  const vacio = metodoDe(fuente, '  async confirmarVacio() {', '  async terminarRack() {');
  const cuenta = vacio.indexOf('sinEntrar = capturasSinEntrarDelAnaquel(await this.offline.sinEntrarFor(id), actual);');
  const decide = vacio.indexOf("const avisoCola = sinEntrar === null ? avisoColaSinLeer('Sí, está vacío') : avisoAnaquelConCapturaSinEntrar(sinEntrar);");
  const frena = vacio.indexOf('if (avisoCola) {');
  const cierra = vacio.indexOf('this.svc.rackFinish(');
  expect(cuenta, '«Sí, está vacío» no mira las capturas que este teléfono tiene sin entrar').toBeGreaterThan(-1);
  expect(decide, '«Sí, está vacío» no mira las capturas que este teléfono tiene sin entrar').toBeGreaterThan(cuenta);
  expect(frena, '«Sí, está vacío» cierra con una captura sin entrar').toBeGreaterThan(decide);
  expect(frena).toBeLessThan(cierra);
  expect(vacio.slice(frena, cierra), '«Sí, está vacío» cierra con una captura sin entrar').toContain('return;');
  const faltaSubir = vacio.slice(posicionDe(vacio, 'if (!alDia.ok) {'), cuenta);
  expect(faltaSubir, 'el aviso nombra «Sí, está vacío» y la pregunta se cerró: ese botón ya no está a la vista').not.toContain('this.confirmandoVacio.set(false)');
  // (segunda revisión, H-H) El servidor dice «ese anaquel ya no lo tienes tú»: se pide el que sí toca.
  const cierreNormal = metodoDe(fuente, '  private async enviarCierre(', '  soltarRack() {');
  expect(cierreNormal, 'con «no tienes ese rack tomado» la pantalla se queda en un anaquel que ya no es suyo').toContain('if (esRackNoTomado(e)) this.pedirRack();');
  expect(vacio, 'con «no tienes ese rack tomado» la pantalla se queda en un anaquel que ya no es suyo').toContain('if (esRackNoTomado(e)) this.pedirRack();');
}

describe('[ICR.13+13.O5] (revisión a ciegas) un nivel con una captura que no ha entrado no se pregunta «¿vacío?»', () => {
  it('la pantalla real', () => afirmarNoPreguntaPorLoContado(CONTEO));
  it('NEGATIVA — si el rechazo por niveles vuelve a preguntar directo, truena', () => {
    const mutante = CONTEO.replace('if (faltan.length) { void this.preguntarLoQueFalta(id, faltan); return; }', 'if (faltan.length) { this.abrirPreguntaNiveles(faltan); return; }');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarNoPreguntaPorLoContado(mutante)).toThrow(/sin mirar la cola/);
  });
  it('NEGATIVA — si con una captura sin entrar de todos modos pregunta, truena', () => {
    const m = metodoDe(CONTEO, '  private async preguntarLoQueFalta(', '  private async enviarCierre(');
    expect(m).not.toBe('');
    const mutante = CONTEO.replace(m, () => m.replace("this.senal('error');\n      return;\n    }", "this.senal('error');\n    }"));
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarNoPreguntaPorLoContado(mutante)).toThrow(/de todos modos pregunta/);
  });
  it('NEGATIVA (H-F) — si con la cola sin leer de todos modos pregunta, truena', () => {
    const mutante = CONTEO.replace('this.avisoAlCerrar.set(avisoColaSinLeer());', 'void 0;');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarNoPreguntaPorLoContado(mutante)).toThrow(/no se pudo leer, de todos modos pregunta/);
  });
  it('NEGATIVA (H-F) — si «Sí, está vacío» deja de mirar la cola, truena', () => {
    const mutante = CONTEO.replace('if (avisoCola) {', 'if (avisoCola && Date.now() < 0) {');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarNoPreguntaPorLoContado(mutante)).toThrow(/cierra con una captura sin entrar/);
  });
  it('NEGATIVA (H-H) — si «no tienes ese rack tomado» deja de pedir el anaquel, truena', () => {
    const mutante = CONTEO.split('if (esRackNoTomado(e)) this.pedirRack();').join('void 0;');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarNoPreguntaPorLoContado(mutante)).toThrow(/un anaquel que ya no es suyo/);
  });
  it('NEGATIVA (H8) — si NIVELES_SIN_DECLARAR deja de refrescar la tira, truena', () => {
    const mutante = CONTEO.replace("if (cuerpo?.code === 'NIVEL_VACIO_CON_CAPTURAS' || cuerpo?.code === 'NIVELES_SIN_DECLARAR') this.pedirRack();", "if (cuerpo?.code === 'NIVEL_VACIO_CON_CAPTURAS') this.pedirRack();");
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarNoPreguntaPorLoContado(mutante)).toThrow(/la tira no se refresca/);
  });
});

/**
 * ⛔ `[ICR.13+13.O5]` (D3) **En un 13+13 la captura sólo suma: «Corregir» no se enseña.** Reemplaza todo lo que la
 * persona anotó de ese producto en el anaquel, sin mirar el nivel, y el servidor lo rechaza (`SOLO_SUMA_EN_13_13`).
 */
function afirmarSoloSuma(fuente: string) {
  const p = plantillaDe(fuente);
  const corregir = p.indexOf('(click)="corregirDelFeed(e)"');
  expect(corregir, 'no se encontró «Corregir»').toBeGreaterThan(-1);
  expect(p.split('(click)="corregirDelFeed(e)"').length - 1, '«Corregir» se pinta en más de un lugar').toBe(1);
  // La condición MÁS CERCANA que lo envuelve es «no es un 13+13».
  const condicion = p.lastIndexOf('@if (', corregir);
  expect(p.slice(condicion, corregir), '«Corregir» se pinta también en un 13+13').toMatch(/^@if \(!esTrece\(\)( && !e\.enOtrosNiveles)?\) \{\s*<button /);
  // Y sale del método del folio elegido, que llega con «mis folios».
  expect(fuente).toContain('readonly esTrece = computed(() => this.folios().find((f) => f.id === this.selectedFolioId())?.method === METODO_13_13);');
  const cargar = metodoDe(fuente, '  private loadFolios() {', '  onFolioChange() {');
  expect(cargar, 'el método del folio no se guarda al cargar').toContain('method: c.method ?? null,');
  // Por si llega por otro camino: el método mismo se niega.
  const metodo = metodoDe(fuente, '  corregirDelFeed(e: FilaDelFeed) {', '  async sumarAviso(');
  expect(metodo).toContain('if (this.esTrece()) return;');
}

describe('[ICR.13+13.O5] (D3) «Corregir» no se enseña en un 13+13', () => {
  it('la pantalla real', () => afirmarSoloSuma(CONTEO));
  it('NEGATIVA — pintar «Corregir» siempre truena', () => {
    const mutante = CONTEO.replace('@if (!esTrece() && !e.enOtrosNiveles) {', '@if (true) {');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarSoloSuma(mutante)).toThrow(/también en un 13\+13/);
  });
  it('NEGATIVA — si el método del folio no se guarda, truena', () => {
    const mutante = CONTEO.replace('method: c.method ?? null,', '');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarSoloSuma(mutante)).toThrow(/no se guarda/);
  });
});

/**
 * ⛔ `[ICR.13+13.O5]` (T2) **«Anotar» no se queda girando.** Si la base del teléfono no guarda la captura, el botón
 * se suelta, NO se pinta «Anotado», y sale «No se guardó» con `role="alert"`.
 */
function afirmarAnotarNoGira(fuente: string) {
  const submit = metodoDe(fuente, '  async submit() {', '  private focusCode()');
  const intento = submit.indexOf('    try {\n      await this.offline.queueScan({');
  expect(intento, 'guardar la captura no está protegido').toBeGreaterThan(-1);
  const falla = submit.indexOf('    } catch {', intento);
  expect(falla, 'guardar la captura no tiene qué hacer si falla').toBeGreaterThan(intento);
  const rama = submit.slice(falla, posicionDe(submit, '\n    }\n', falla));
  expect(rama, 'si la base falla, «Anotar» se queda girando').toContain('this.submitting.set(false);');
  expect(rama, 'si la base falla, no se dice').toContain('this.noSeGuardo.set(true);');
  expect(rama).toContain('this.anotado.set(null);');
  expect(rama).toContain("this.senal('error');");
  expect(rama, 'si la base falla, sigue como si se hubiera guardado').toContain('return;');
  // Todo lo que afirma «se anotó» va DESPUÉS de haber guardado.
  expect(falla).toBeLessThan(submit.indexOf('this.capturasPropias.update('));
  expect(falla).toBeLessThan(submit.indexOf('this.anotado.set({'));
  expect(falla).toBeLessThan(submit.indexOf("this.senal('anotado')"));
  // Un intento nuevo empieza limpio.
  expect(submit.indexOf('this.noSeGuardo.set(false);')).toBeGreaterThan(-1);
  expect(submit.indexOf('this.noSeGuardo.set(false);')).toBeLessThan(intento);
  const p = plantillaDe(fuente);
  const aviso = p.indexOf('@if (noSeGuardo()) {');
  expect(aviso, 'no hay aviso de «No se guardó»').toBeGreaterThan(-1);
  expect(p.slice(aviso, aviso + 260)).toContain('role="alert"');
  expect(p.slice(aviso, aviso + 260)).toContain('No se guardó');
  // Junto al botón: antes de «Anotar», no perdido al final de la pantalla.
  expect(aviso).toBeLessThan(p.indexOf('class="ic-submit"'));
  expect(p.indexOf('class="ic-submit"') - aviso).toBeLessThan(600);
}

describe('[ICR.13+13.O5] (T2) si la base del teléfono falla, «Anotar» no se queda girando', () => {
  it('la pantalla real', () => afirmarAnotarNoGira(CONTEO));
  // ⚠️ `sumarAviso` también guarda con `try { await this.offline.queueScan(` y va ANTES en el archivo: los mutantes se
  //    arman a partir de `submit()`, o romperían el método equivocado y la negativa pasaría sin probar nada.
  const desdeSubmit = () => CONTEO.indexOf('  async submit() {');
  it('NEGATIVA — si el botón no se suelta al fallar, truena', () => {
    const i = CONTEO.indexOf('    } catch {', CONTEO.indexOf('    try {\n      await this.offline.queueScan({', desdeSubmit()));
    expect(desdeSubmit()).toBeGreaterThan(-1);
    expect(i).toBeGreaterThan(desdeSubmit());
    const mutante = CONTEO.slice(0, i) + CONTEO.slice(i).replace('this.submitting.set(false);', '');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarAnotarNoGira(mutante)).toThrow(/se queda girando/);
  });
  it('NEGATIVA — si guardar deja de estar protegido, truena', () => {
    const i = desdeSubmit();
    const mutante = CONTEO.slice(0, i) + CONTEO.slice(i).replace('    try {\n      await this.offline.queueScan({', '    {\n      await this.offline.queueScan({');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarAnotarNoGira(mutante)).toThrow(/no está protegido/);
  });
  it('NEGATIVA — si al fallar se pinta «Anotado» de todos modos (no regresa), truena', () => {
    const i = CONTEO.indexOf('    } catch {', CONTEO.indexOf('    try {\n      await this.offline.queueScan({', desdeSubmit()));
    const mutante = CONTEO.slice(0, i) + CONTEO.slice(i).replace("this.senal('error');\n      return;", "this.senal('error');");
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarAnotarNoGira(mutante)).toThrow(/sigue como si se hubiera guardado/);
  });
});

/** Auditoría: el Enter del lector no confirma una cantidad, y la cantidad no se recorta al máximo. */
function afirmarCantidadSegura(fuente: string, pieza: string = PIEZA) {
  const p = plantillaDe(fuente);
  // [ICR.R2b] La cantidad es la pieza, y la pieza no tiene tope: un [max] recorta un código a 1,000,000 y lo deja entrar.
  expect(p).toContain('<app-cantidad-contada');
  expect(plantillaDe(pieza), 'la pieza recorta lo tecleado').not.toMatch(/\[max\]|\smax=|maxlength/);
  // (auditoría R2b) Una sola fuente: la cantidad es el número de lo tecleado. Dos señales a mano dejaban «Anotar 2.5 cja»
  // activo con el campo diciendo «entero».
  expect(fuente).toContain('readonly qty = computed(() => numeroDeLaCantidad(this.textoCantidad(), this.admiteDecimalesAhora()));');
  expect(fuente, 'volvió una cantidad que se fija a mano').not.toMatch(/this\.qty\.set\(/);
  // Cada tecla del campo llega a onQtyKey: sin eso, el Enter del lector confirma un código como cantidad.
  expect(p).toContain('(tecla)="onQtyKey($event)"');
  expect(plantillaDe(pieza)).toContain('(keydown)="tecla.emit($event)"');
  const tecla = metodoDe(fuente, '  onQtyKey(event: KeyboardEvent) {', '  /**');
  expect(tecla).toContain('pareceEscaneoEnCantidad(this.teclasEnCantidad, this.qty())');
  expect(tecla.indexOf('this.codigoEnCantidad()')).toBeLessThan(tecla.indexOf('this.submit()'));
  // Con lector, el teclado en pantalla no se abre sobre el escaneo ([ICR.PB.4e]: el botón «SKU» abre el numérico).
  expect(p).toContain("[attr.inputmode]=\"tecladoNumerico() ? 'numeric' : tecladoEnCodigo() ? 'text' : 'none'\"");
  // [ICR.Z1.21] Con el teclado de la app, el campo de cantidad no abre el del teléfono.
  expect(p).toContain('[tecladoDelSistema]="!tecladoApp()"');
  expect(plantillaDe(pieza)).toContain("!tecladoDelSistema() ? 'none'");
}

describe('[ICR.Z1.3] criterios de Edgar: lector, cantidad y teclado', () => {
  it('la pantalla real', () => afirmarCantidadSegura(CONTEO));
  it('NEGATIVA — volver a poner [max] truena', () => {
    expect(() => afirmarCantidadSegura(CONTEO, PIEZA.replace('<input #campo type="search"', '<input #campo type="search" [max]="1000000"'))).toThrow();
  });
  it('NEGATIVA — si el lector deja de llegar a onQtyKey, truena', () => {
    expect(() => afirmarCantidadSegura(CONTEO.replace('(tecla)="onQtyKey($event)"', ''))).toThrow();
  });
});

/** Auditoría: la pregunta del doble toque es modal y un escaneo no la contesta. */
function afirmarDobleToque(fuente: string) {
  const p = plantillaDe(fuente);
  expect(p).toContain('<dialog #dobleDialog');
  expect(p).toContain('(keydown.enter)="alEscanearEnDoble()"');
  const escaneo = metodoDe(fuente, '  alEscanearEnDoble() {', '  /** «Sumar»');
  expect(escaneo).toContain("this.senal('error')");
  expect(escaneo, 'un escaneo contesta la pregunta').not.toContain('sumarDobleToque');
  expect(fuente).toContain("this.senal('anotado')");
}

describe('[ICR.Z1.3] el doble toque es modal y no se contesta escaneando', () => {
  it('la pantalla real', () => afirmarDobleToque(CONTEO));
  it('NEGATIVA — si el escaneo suma, truena', () => {
    expect(() => afirmarDobleToque(CONTEO.replace("this.senal('error');\n    this.dobleEscaneo", "this.sumarDobleToque();\n    this.dobleEscaneo"))).toThrow();
  });
});

/** Contrato §2 filas 5, 9, 11 y 12 y §1 (tableta), y la auditoría del PM. */
function afirmarContrato(fuente: string) {
  const p = plantillaDe(fuente);
  // Fila 5: la unidad como botones (los de la pieza, [ICR.R2b]), «Otra» abre el selector completo.
  expect(plantillaDe(PIEZA)).toContain('role="group" aria-label="¿En qué contaste?"');
  expect(p).toContain('(unidadTocada)="tocarUnidad($event)"');
  expect(p).toContain('<button ccOtra type="button"');
  expect(p).toContain('@if (otraUnidadAbierta()) {');
  // Fila 9: la tira se oculta con producto en curso (el teclado abierto no la necesita).
  expect(p).toContain('@if (tira().length && !resolved()) {');
  // Fila 11: un solo chip; los avisos detrás de él.
  expect(p).toContain('Falta que hagas algo ({{ faltaAlgo() }})');
  expect(p.split('@if (verFalta()) {').length - 1, 'los avisos volvieron a apilarse fuera del chip').toBe(2);
  // Fila 12: ⛔ [EA.1.7] TODO lo de ESTE anaquel, por nivel (ya no «los últimos 5»), sin etiquetas de color.
  expect(p).toContain('@for (e of g.renglones; track e.base.scan_uuid)');
  expect(fuente).not.toContain('return filas.slice(0, 5);');
  expect(p, 'volvieron las etiquetas de color de la vuelta').not.toContain('<p-tag');
  // Fila 3: presentación, sin SKU.
  expect(p).toContain('@if (presentacion(); as pr)');
  // §1: en vertical una columna; el costado sólo en horizontal.
  expect(fuente).toContain('@media (min-width: 56.25rem) and (orientation: landscape)');
}

describe('[ICR.Z1.3] contrato de pantalla: unidad en botones, un chip, lo anotado aquí y tableta', () => {
  it('la pantalla real', () => afirmarContrato(CONTEO));
  it('NEGATIVA — la tira con producto en curso truena', () => {
    expect(() => afirmarContrato(CONTEO.replace('@if (tira().length && !resolved()) {', '@if (tira().length) {'))).toThrow();
  });
  it('NEGATIVA — [EA.1.7] volver a topar lo anotado truena', () => {
    const mutante = CONTEO.replace('@for (e of g.renglones; track e.base.scan_uuid)', '@for (e of g.renglones.slice(0, 5); track e.base.scan_uuid)');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarContrato(mutante)).toThrow();
  });
  it('NEGATIVA — el costado en vertical truena', () => {
    expect(() => afirmarContrato(CONTEO.replace(' and (orientation: landscape)', ''))).toThrow();
  });
});

// `[ICR.13+13.O5]` (tercera revisión a ciegas, 6) Deshacer refresca «Falta que hagas algo»: la bandeja seguía
// preguntando «¿Cuál era?» por una fila que ya no estaba en la cola, o que la persona acababa de deshacer.
function afirmarDeshacerRefrescaLaBandeja(fuente: string) {
  const m = metodoDe(fuente, '  async deshacerUltima(f: FilaDelFeed) {', "summary: 'No se pudo deshacer'");
  expect(m, 'no se encontró «deshacerUltima»').not.toBe('');
  const resumen = m.lastIndexOf('this.refrescarResumen();');
  expect(resumen).toBeGreaterThan(-1);
  const cola = m.slice(resumen);
  expect(cola, 'tras deshacer, la bandeja de «¿Cuál era?» no se vuelve a leer').toContain('this.refreshAmbiguos();');
  expect(cola, 'tras deshacer, la lista de rechazadas no se vuelve a leer').toContain('this.refreshDiscarded();');
  // (cuarta revisión a ciegas, 1) Un deshacer que el servidor no ha aplicado se ve, y dice que es un deshacer: la
  // lista lo pintaba como una captura más («12 · producto… todavía no entra al folio»).
  expect(plantillaDe(fuente), 'la fila de un deshacer rechazado no dice que es un deshacer').toContain('@if (esDeshacer(d)) {Deshacer de }<b>{{ d.quantity }}</b>');
  expect(fuente).toContain('esDeshacer(d: unknown): boolean {');
}

describe('[ICR.13+13.O5] (tercera revisión a ciegas) deshacer refresca «Falta que hagas algo»', () => {
  it('la pantalla real', () => afirmarDeshacerRefrescaLaBandeja(CONTEO));
  it('NEGATIVA — sin volver a leer la bandeja truena', () => {
    expect(() => afirmarDeshacerRefrescaLaBandeja(CONTEO.replace('      this.refreshAmbiguos();\n      this.refreshDiscarded();\n    } catch {', '    } catch {'))).toThrow();
  });
  it('NEGATIVA — la fila de un deshacer pintada como una captura truena', () => {
    expect(() => afirmarDeshacerRefrescaLaBandeja(CONTEO.replace('@if (esDeshacer(d)) {Deshacer de }', ''))).toThrow();
  });
});
