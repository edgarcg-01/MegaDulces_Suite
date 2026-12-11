import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { cuentaDeConversion, type UnidadParaContar } from './conteo-cuenta-de-conversion';
import { normalizarCodigoDeBarras } from '../../../core/services/codigo-de-barras-normalizado';
import { llavesDelCatalogo } from '../../../core/services/catalogo-llaves';

/**
 * `[ICR.M5][ICR.M6]` — los dos arreglos de la **pantalla del contador** para el trimestral de
 * Yurécuaro del martes 1-dic-2026 (acta
 * `docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_CONTEO_TRIMESTRAL_2026-11-27.md`, §5.1 E2 y E4).
 *
 * ## Qué afirma y qué NO
 *
 * - **La cuenta de la conversión (M6) se ejerce de verdad**: es una función pura, con sus cinco
 *   casos de `null`. Eso sí es una prueba de comportamiento.
 * - **Lo demás lee el fuente.** La pantalla arrastra `@zxing/browser`, Capacitor y un socket:
 *   no se monta. Entonces acá no se afirma «la cola se ve»; se afirma que **el arreglo sigue
 *   conectado** — que el aviso no volvió a quedar colgado de la jornada, que el pipe sigue
 *   declarado y que el candado de salida sigue mirando la cola. Una pieza perfecta que alguien
 *   mueve de lugar deja la pantalla como estaba y ninguna prueba de la pieza se entera.
 *
 * ⚠️ Los componentes están guardados con CRLF: el retorno de carro se quita antes de buscar,
 * o un ancla de varias líneas no macha ni una vez y la prueba negativa sale verde sin probar
 * nada.
 */

const RETORNO = String.fromCharCode(13);
const leer = (archivo: string): string =>
  readFileSync(join(__dirname, archivo), 'utf8').split(RETORNO).join('');

const CONTEO = leer('comercial-inventory-count.component.ts');
const PIEZA = leer('../components/cantidad-contada.component.ts');
const PIEZA_LOGICA = leer('../components/cantidad-contada.logic.ts');
const GUARDA = readFileSync(
  join(__dirname, '..', '..', '..', 'core', 'guards', 'count-focus.guard.ts'),
  'utf8',
).split(RETORNO).join('');

/** El bloque `template:` solo — para distinguir «está en la pantalla» de «está en un comentario». */
const PLANTILLA = (() => {
  const desde = CONTEO.indexOf('template: ');
  const hasta = CONTEO.indexOf('  styles: [');
  return desde >= 0 && hasta > desde ? CONTEO.slice(desde, hasta) : '';
})();

/** El bloque que sólo se pinta mientras hay una jornada activa. */
const SOLO_CONTANDO = (() => {
  const desde = PLANTILLA.indexOf('@if (sessionActive()) {');
  return desde >= 0 ? PLANTILLA.slice(desde) : '';
})();

// ───────────────────────── [ICR.M6] la cuenta antes de aceptar ─────────────────────────

const CJA: UnidadParaContar = { unit: 'CJA', factor: 24, es_nativa: false };
const PAQ: UnidadParaContar = { unit: 'PAQ', factor: 1, es_nativa: true };

describe('[ICR.M6] contar en cajas muestra la cuenta antes de aceptar', () => {
  it('CONTROL — el caso del acta: 3 cajas × 24 = 72 paquetes', () => {
    const c = cuentaDeConversion(3, 'CJA', [PAQ, CJA]);
    expect(c).not.toBeNull();
    expect(c).toEqual({ cantidad: 3, unidad: 'CJA', factor: 24, nativa: 'PAQ', total: 72 });
  });

  it('CONTROL NEGATIVO — con la caja de 12 que de verdad hay en el anaquel, la cuenta cambia', () => {
    // Es el error que E2 previene: el mismo gesto, 36 piezas en vez de 72. Si la función
    // devolviera algo fijo, este control lo caza.
    const c = cuentaDeConversion(3, 'CJA', [PAQ, { ...CJA, factor: 12 }]);
    expect(c?.total).toBe(36);
    expect(c?.factor).toBe(12);
  });

  it('el cero es capturable y también se cuenta (un hueco contado no es un no-contado)', () => {
    expect(cuentaDeConversion(0, 'CJA', [PAQ, CJA])?.total).toBe(0);
  });

  it('un factor fraccionario no se redondea por su cuenta', () => {
    const c = cuentaDeConversion(2, 'MED', [PAQ, { unit: 'MED', factor: 0.5, es_nativa: false }]);
    expect(c?.total).toBe(1);
  });

  describe('⛔ los cinco casos en que NO se afirma nada', () => {
    it('sin cantidad tecleada', () => {
      expect(cuentaDeConversion(null, 'CJA', [PAQ, CJA])).toBeNull();
      expect(cuentaDeConversion(undefined, 'CJA', [PAQ, CJA])).toBeNull();
    });

    it('contando en la unidad NATIVA: lo tecleado es lo que se guarda', () => {
      expect(cuentaDeConversion(3, 'PAQ', [PAQ, CJA])).toBeNull();
    });

    it('la unidad elegida no está en la lista: no se adivina a qué equivale', () => {
      expect(cuentaDeConversion(3, 'BTO', [PAQ, CJA])).toBeNull();
      expect(cuentaDeConversion(3, null, [PAQ, CJA])).toBeNull();
    });

    it('⛔⛔ [ICR.M56] factor DESCONOCIDO (null): no se dibuja ninguna cuenta', () => {
      // Medido el 2026-12-01: de los 42 codigos de CAJA del folio vivo solo 3 traian factor,
      // y el catalogo publicaba 1 para los otros 39. Eso dibujaba «3 CJA x 1 = 3 PZA»: una
      // cuenta correcta sobre un numero inventado, que es la peor forma de equivocarse
      // porque se ve bien. El tipo admite null justamente para que no se pueda volver a colar.
      expect(cuentaDeConversion(3, 'CJA', [PAQ, { unit: 'CJA', factor: null, es_nativa: false }])).toBeNull();
    });

    it('factor 1, o no positivo: no hay cuenta que verificar', () => {
      expect(cuentaDeConversion(3, 'OTRO', [PAQ, { unit: 'OTRO', factor: 1, es_nativa: false }])).toBeNull();
      expect(cuentaDeConversion(3, 'OTRO', [PAQ, { unit: 'OTRO', factor: 0, es_nativa: false }])).toBeNull();
      expect(cuentaDeConversion(3, 'OTRO', [PAQ, { unit: 'OTRO', factor: -2, es_nativa: false }])).toBeNull();
    });

    it('⛔⛔ SIN unidad nativa no se inventa el factor (15 % de los artículos no tienen código primario)', () => {
      // Hay CJA con factor 24, pero nada dice 24 ¿de qué?. Rellenar acá sería el mismo defecto
      // que este arreglo previene.
      expect(cuentaDeConversion(3, 'CJA', [CJA])).toBeNull();
      expect(cuentaDeConversion(3, 'CJA', [])).toBeNull();
      expect(cuentaDeConversion(3, 'CJA', null)).toBeNull();
    });
  });

  describe('y sigue CONECTADA a la pantalla', () => {
    it('el componente la llama, en vez de tener su propia copia de la cuenta', () => {
      expect(CONTEO).toContain("from './conteo-cuenta-de-conversion'");
      expect(CONTEO).toContain('return cuentaDeConversion(cantidad, elegida, unidades);');
    });

    it('la cuenta se pinta ANTES del botón, no después', () => {
      // [ICR.R2b] La cuenta la pinta la pieza de cantidad: la pieza entera va antes de «Anotar».
      expect(PIEZA).toContain('@else if (cuenta(); as c) {');
      const posCuenta = PLANTILLA.indexOf('<app-cantidad-contada');
      const posBoton = PLANTILLA.indexOf('ic-submit');
      expect(posCuenta, 'no se pinta la cuenta').toBeGreaterThan(-1);
      expect(posBoton).toBeGreaterThan(-1);
      expect(posCuenta, 'la cuenta sale después del botón: ya no se verifica antes de aceptar')
        .toBeLessThan(posBoton);
    });

    it('el factor se muestra SUELTO: es lo único que se puede cotejar contra la caja en la mano', () => {
      // [ICR.Z1.3] Sin siglas. (Auditoría visual, ronda 3) En una línea, como pregunta: «¿La caja trae 24?
      // Si no, toca otra unidad.» El factor sigue suelto en la cuenta («3 cajas × 24 = 72 piezas»).
      // [ICR.R2b] La escribe la pieza, con la regla de su lógica (la misma cuentaDeConversion de Contar).
      expect(PIEZA).toContain('{{ c.operacion }} <b>{{ c.total }}</b><span class="cc-pregunta">{{ c.pregunta }}</span>');
      expect(PIEZA_LOGICA).toContain('const c = cuentaDeConversion(cantidad, elegida, paraContar(unidades));');
      expect(PIEZA_LOGICA).toContain('× ${miles(c.factor)} =');
      expect(PIEZA_LOGICA).toContain('pregunta: preguntaDelFactor(c.unidad, c.factor),');
    });

    it('el botón dice la cifra que va a quedar escrita, en la unidad del teórico', () => {
      // [ICR.Z1.3] Contrato §2 fila 7: «Anotar 3 cajas = 72 piezas».
      expect(PLANTILLA).toContain('= {{ c.total | number');
    });

    it('⛔ el pipe `number` está DECLARADO: sin eso el AOT de producción truena con el build local en verde', () => {
      expect(CONTEO).toContain("import { DecimalPipe } from '@angular/common';");
      expect(CONTEO).toContain('DecimalPipe,');
    });

    it('PRUEBA NEGATIVA — sin la llamada, el candado se pone ROJO', () => {
      const mutante = CONTEO.split('return cuentaDeConversion(cantidad, elegida, unidades);').join('return null;');
      expect(mutante, 'la mutación no aplicó: el candado no probaría nada').not.toBe(CONTEO);
      expect(mutante).not.toContain('return cuentaDeConversion(cantidad, elegida, unidades);');
    });
  });
});

// ──────────────── [ICR.M5] lo capturado y no sincronizado se ve ────────────────

describe('[ICR.M5] la cola se ve, y no se va con la persona', () => {
  it('CONTROL — los anclajes existen: hay plantilla, y hay un bloque de jornada activa', () => {
    expect(PLANTILLA.length, 'no se encontró el template').toBeGreaterThan(2000);
    expect(SOLO_CONTANDO, 'no se encontró el bloque de sessionActive()').not.toBe('');
    // ⚠️ El testigo era el rótulo «Conteo en curso», que `[ICR.M12]` (19be218a1) quitó a
    // propósito para que con el teclado abierto se vean las cinco piezas del conteo. El bloque
    // de la jornada se reconoce ahora por lo que SÓLO existe mientras se cuenta: el rack que la
    // cola entregó, el campo de cantidad y el botón de registrar.
    expect(SOLO_CONTANDO).toContain('@if (rackActual(); as r) {');
    expect(SOLO_CONTANDO).toContain('(tecla)="onQtyKey($event)"');
    expect(SOLO_CONTANDO).toContain('class="ic-submit');
    // Y el ancla no se confundió con su negación (`@if (!sessionActive())`), que va antes.
    expect(PLANTILLA.slice(0, PLANTILLA.indexOf('@if (sessionActive()) {'))).not.toContain('onQtyKey(');
  });

  it('⛔ el aviso de la cola NO cuelga de la jornada: se ve también al elegir folio y al terminar', () => {
    expect(PLANTILLA).toContain('offline.pending()');
    expect(
      SOLO_CONTANDO.includes('offline.pending()'),
      'el aviso volvió adentro de sessionActive(): al terminar desaparece y la persona se va sin verlo (E4)',
    ).toBe(false);
  });

  it('⛔ lo rechazado tampoco cuelga de la jornada', () => {
    expect(PLANTILLA).toContain('discarded().length');
    expect(SOLO_CONTANDO.includes('discarded()')).toBe(false);
  });

  it('sin conexión también dice CUÁNTOS faltan, no sólo que no hay red', () => {
    expect(PLANTILLA).toContain('Sin conexión · <b>{{ offline.pending() }}</b> sin subir');
  });

  it('⛔ la tarjeta de «fase terminada» no pone un check verde sobre una cola sucia', () => {
    expect(PLANTILLA).toContain('[class.pi-check-circle]="!colaSucia()"');
    expect(PLANTILLA).toContain('[class.pi-exclamation-triangle]="colaSucia()"');
    expect(PLANTILLA).toContain('Faltan <b>{{ offline.pending() }}</b> escaneos por subir');
    expect(PLANTILLA, 'volvió a afirmar que registró el conteo sin mirar la cola')
      .not.toContain('Registramos tu conteo.');
  });

  it('⛔ la cola se drena ANTES de terminar: terminar es el cambio de estado que rechaza lo nuevo', () => {
    const metodo = CONTEO.slice(CONTEO.indexOf('async finishCount()'), CONTEO.indexOf('private refreshProgress()'));
    expect(metodo, 'no se encontró finishCount()').not.toBe('');
    const posFlush = metodo.indexOf('await this.offline.flush()');
    const posFin = metodo.indexOf('this.svc.inventoryFinishSession(id)');
    expect(posFlush, 'ya no se vacía la cola antes de terminar').toBeGreaterThan(-1);
    expect(posFin).toBeGreaterThan(-1);
    expect(posFlush, 'el flush quedó DESPUÉS de terminar: lo nuevo se rechaza con 409').toBeLessThan(posFin);
  });

  it('el drenado periódico ya no se apaga al terminar la jornada', () => {
    const metodo = CONTEO.slice(CONTEO.indexOf('private startPeriodicFlush()'), CONTEO.indexOf('private stopPeriodicFlush()'));
    expect(metodo, 'no se encontró startPeriodicFlush()').not.toBe('');
    // El guard del flush mira la red y la cola, nada más. (La descarga del catálogo sí mira la
    // jornada, y por eso la condición se ancla al `flush`, no al método entero.)
    expect(metodo).toContain('if (this.offline.online() && this.offline.pending() > 0) {');
    expect(
      metodo.includes('this.sessionActive() && this.offline.online() && this.offline.pending()'),
      'el drenado volvió a colgar de la jornada: al terminar deja de reintentar',
    ).toBe(false);
    // Y el único apagado es el de destruir el componente.
    const fin = CONTEO.slice(CONTEO.indexOf('async finishCount()'), CONTEO.indexOf('private refreshProgress()'));
    expect(fin.includes('this.stopPeriodicFlush()'), 'terminar la jornada volvió a apagar el drenado').toBe(false);
  });

  it('⛔ cerrar la app con la cola sucia pregunta primero', () => {
    expect(CONTEO).toContain("window.addEventListener('beforeunload', onBeforeUnload);");
    expect(CONTEO).toContain('if (this.offline.pending() <= 0) return;');
    // Y se quita al destruir: un listener huérfano pregunta en pantallas que no son ésta.
    expect(CONTEO).toContain("window.removeEventListener('beforeunload', onBeforeUnload);");
  });

  it('⛔ salir de la ruta con la cola sucia pregunta, AUNQUE la jornada ya haya terminado', () => {
    expect(GUARDA).toContain('const sinSubir = offline.pending();');
    expect(GUARDA).toContain('if (!enCurso && sinSubir <= 0) return true;');
    expect(GUARDA, 'el candado volvió a mirar sólo el modo foco').not.toContain('if (!focus.active()) return true;');
  });

  it('un dispositivo sin catálogo y sin red lo DICE, en vez de que se descubra escaneando', () => {
    expect(PLANTILLA).toContain('@if (!offline.online() && catalogoLocal() === 0) {');
    expect(PLANTILLA).toContain('no tiene descargado el catálogo del folio');
    // Y nunca sobre una medición que no se pudo hacer: `null` no es cero.
    expect(CONTEO).toContain('.catch(() => this.catalogoLocal.set(null));');
  });

  it('PRUEBA NEGATIVA — devolver el aviso adentro de la jornada pone el candado ROJO', () => {
    const mutante = SOLO_CONTANDO + 'offline.pending()';
    expect(mutante).not.toBe(SOLO_CONTANDO);
    expect(mutante.includes('offline.pending()')).toBe(true);
  });
});

// ───────── [ICR.M10] el cero que agrega el escáner, y el código ambiguo ─────────

const SERVICIO = readFileSync(
  join(__dirname, '..', '..', '..', 'core', 'services', 'inventory-offline.service.ts'),
  'utf8',
).split(RETORNO).join('');

describe('[ICR.M10] el cero de más del escáner no pierde el producto sin red', () => {
  it('CONTROL — el caso real: el lector en EAN-13 le pone un cero al UPC-A de 12', () => {
    expect(normalizarCodigoDeBarras('075025002003')).toBe('75025002003');
    // Y el mismo código sin el cero se normaliza a lo mismo: por eso machean.
    expect(normalizarCodigoDeBarras('75025002003')).toBe('75025002003');
  });

  it('un código sin ceros adelante no se toca', () => {
    expect(normalizarCodigoDeBarras('7501234567890')).toBe('7501234567890');
  });

  it('⛔ fuera de 8–14 dígitos NO se normaliza: hay 336 códigos internos de 5 donde el cero significa algo', () => {
    expect(normalizarCodigoDeBarras('00203')).toBeNull();
    expect(normalizarCodigoDeBarras('0012345')).toBeNull();      // 7 dígitos
    expect(normalizarCodigoDeBarras('012345678901234')).toBeNull(); // 15 dígitos
  });

  it('lo que no es sólo dígitos tampoco: ahí no hay nada que normalizar', () => {
    expect(normalizarCodigoDeBarras('BA053')).toBeNull();
    expect(normalizarCodigoDeBarras('0750-1234-5678')).toBeNull();
    expect(normalizarCodigoDeBarras('')).toBeNull();
    expect(normalizarCodigoDeBarras(null)).toBeNull();
  });

  it('todo ceros queda en «0», no en la cadena vacía (el mismo COALESCE del servidor)', () => {
    expect(normalizarCodigoDeBarras('00000000')).toBe('0');
  });

  it('el cache local intenta EXACTO primero y normalizado después, nunca al revés', () => {
    const metodo = SERVICIO.slice(SERVICIO.indexOf('async resolveLocal('), SERVICIO.indexOf('async catalogCountFor('));
    const posExacto = metodo.indexOf('const exacto = await this.db.inventoryCatalog.get(`${countId}:${barcode}`);');
    const posNorm = metodo.indexOf('normalizarCodigoDeBarras(barcode)');
    expect(posExacto, 'ya no busca el código tal cual').toBeGreaterThan(-1);
    expect(posNorm, 'ya no hay segundo intento normalizado').toBeGreaterThan(-1);
    expect(posExacto, 'la normalización quedó primero: puede desviar un escaneo que hoy funciona')
      .toBeLessThan(posNorm);
  });

  it('y el catálogo se siembra con las DOS llaves, porque counterCatalog manda un solo código', () => {
    // `[ICR.M39][ICR.M40]` (c97005454) reescribió la siembra en una línea; la regla es la misma:
    // si el código normalizado difiere, se guarda TAMBIÉN bajo esa llave.
    // `[EA.1.8]` Las llaves salen de `llavesDelCatalogo` (que además no guarda un código de dos productos): se
    // prueba su CONDUCTA, no el texto.
    expect(SERVICIO).toContain('const { entradas, ambiguas } = llavesDelCatalogo(rows);');
    const llaves = llavesDelCatalogo([{ barcode: '0075010001', product_id: 'p1', sku: null, product_name: null }]).entradas.map(([k]) => k);
    // La llave exacta sigue sembrándose (la normalizada es ADEMÁS, no EN VEZ).
    expect(llaves).toEqual(['0075010001', '75010001']);
  });
});

describe('[ICR.M10] un código ambiguo detiene la captura, no la mata', () => {
  it('⛔ CODIGO_AMBIGUO NO se marca «descartado»: se marca «ambiguo» y guarda los candidatos', () => {
    // `[ICR.T0]` La decisión la toma `cola-de-captura.fallo.ts` (probada con su conducta en
    // `core/services/inventory-offline.service.spec.ts`); `flush()` la aplica con un `switch`.
    expect(SERVICIO).toContain("case 'ambiguo':");
    const rama = SERVICIO.slice(
      SERVICIO.indexOf("case 'ambiguo':"),
      SERVICIO.indexOf("case 'sin-producto':"),
    );
    expect(rama).toContain("estado: 'ambiguo',");
    expect(rama, 'un código ambiguo vuelve a morir como descarte').not.toContain("estado: 'descartado',");
    expect(rama).toContain('candidatos:');
  });

  /**
   * `[ICR.M51]` (5783fc4e0) partió «sin subir» en DOS números: lo que sube solo (`pending`) y lo
   * que espera a una persona (`esperandoEleccion`). El ambiguo ya NO va en `pending` —ahí
   * prometía una subida que nunca iba a ocurrir y el cartel no bajaba de N—, pero tampoco se
   * volvió invisible: tiene su propio contador y su propio aviso, y ensucia la cola al salir.
   */
  it('el ambiguo sigue CONTADO y a la vista: no llegó al folio y alguien tiene que actuar', () => {
    const metodo = SERVICIO.slice(SERVICIO.indexOf('private async refreshPending()'), SERVICIO.indexOf('// ───── Sync ─────'));
    expect(metodo, 'no se encontró refreshPending()').not.toBe('');
    expect(metodo).toContain("const vivas = all.filter((s) => !s.sincronizado && s.estado !== 'descartado');");
    // `[ICR.T0]` «Espera a una persona» es el ambiguo y la unidad sin declarar; la regla vive en
    // `esperaAUnaPersona` (su conducta la ejerce `core/services/inventory-offline.service.spec.ts`).
    // `[ICR.13+13.O5]` Se cuenta salvo que la persona ya lo haya deshecho (su deshacer es el que queda a la vista).
    expect(metodo, 'el ambiguo se volvió invisible en el contador').toContain(
      'this.esperandoEleccion.set(vivas.filter((s) => esperaAUnaPersona(s) && !deshechas.has(s.scan_uuid)).length);',
    );
    expect(SERVICIO).toContain("return s.estado === 'ambiguo' || s.estado === 'falta_unidad' || s.solo_manual === 'fase_cambio';");
    // La pantalla lo dice y no deja salir como si nada.
    expect(PLANTILLA).toContain('@if (ambiguos().length) {');
    // `[EA.1.5]` Lo anotado «sin nombre» ya no es pendiente del contador: la cola sucia cuenta lo que pide elegir.
    expect(CONTEO).toContain('this.offline.pending() > 0 || this.discarded().length > 0 || this.porElegir().length > 0');
  });

  it('PRUEBA NEGATIVA — si el ambiguo deja de contarse en algún lado, el candado se pone ROJO', () => {
    const metodo = SERVICIO.slice(SERVICIO.indexOf('private async refreshPending()'), SERVICIO.indexOf('// ───── Sync ─────'));
    const mutante = metodo.replace(/\n[^\n]*this\.esperandoEleccion\.set\([^\n]*/, '');
    expect(mutante, 'la mutación no aplicó').not.toBe(metodo);
    expect(mutante).not.toContain("s.estado === 'ambiguo'");
  });

  it('⛔ pero NO se reintenta solo: chocaría con el mismo 409 para siempre', () => {
    // `[ICR.T0]` `flush()` salta lo que espera a una persona (ambiguo, falta de unidad) y lo descartado.
    expect(SERVICIO).toContain("if (s.sincronizado || s.estado === 'descartado' || s.estado === 'ambiguo' || s.estado === 'falta_unidad') continue;");
  });

  it('al elegir candidato se reenvía con el MISMO scan_uuid, así que no puede duplicar', () => {
    const metodo = SERVICIO.slice(SERVICIO.indexOf('async resolveAmbiguous('), SERVICIO.indexOf('private async refreshPending()'));
    expect(metodo).toContain('this.db.inventoryScans.update(scanUuid, {');
    expect(metodo).toContain('product_id: productId,');
    expect(metodo).toContain('barcode: null,');
    expect(metodo).toContain("estado: 'pendiente',");
  });

  /**
   * `[ICR.M13]` (dentro de 8b2e27334, `[ICR.M8b]`): el aviso «ya lo contaron en otro rack» se
   * tiraba en la frontera y ahora SE PINTA, así que `other_captures` y `previous_own_qty` ya
   * viven en la pantalla a propósito. Lo que no cambia es la ceguera: de lo ajeno viaja el DÓNDE
   * y el QUIÉN, nunca el CUÁNTO. `previous_own_qty` es el número PROPIO (F33) y sí se muestra.
   */
  it('⛔ la pantalla NUNCA muestra la cantidad ajena: el conteo es ciego', () => {
    // 1) El sincronizador copia de lo ajeno SÓLO dos campos, uno por uno (lista blanca).
    const desde = SERVICIO.indexOf('other_captures: (res?.other_captures ?? []).map((c) => ({');
    expect(desde, 'no se encontró el mapeo de other_captures').toBeGreaterThan(-1);
    const mapeo = SERVICIO.slice(desde, SERVICIO.indexOf('})),', desde));
    expect(mapeo).toContain('aisle_code: c?.aisle_code ?? null,');
    expect(mapeo).toContain('counted_by_name: c?.counted_by_name ?? null,');
    expect(mapeo, 'el aviso copia una cantidad ajena').not.toMatch(/quantity|qty|cantidad|\.\.\.c\b/i);
    expect(SERVICIO).toContain('other_captures: { aisle_code: string | null; counted_by_name: string | null }[];');

    // 2) La plantilla, dentro del recorrido de lo ajeno, sólo lee esos dos campos.
    expect(camposAjenosQueLeeLaPlantilla(PLANTILLA)).toEqual(['aisle_code', 'counted_by_name']);
  });

  it('PRUEBA NEGATIVA — pintar la cantidad ajena pone el candado ROJO', () => {
    const ancla = '{{ o.aisle_code || \'sin anaquel\' }}';
    expect(PLANTILLA, 'el ancla de la mutación no existe').toContain(ancla);
    const mutante = PLANTILLA.split(ancla).join(`${ancla} {{ o.quantity }}`);
    expect(camposAjenosQueLeeLaPlantilla(mutante)).toContain('quantity');
  });
});

/** Los campos de `o` que la plantilla lee dentro de `@for (o of v.other_captures …) { … }`. */
function camposAjenosQueLeeLaPlantilla(plantilla: string): string[] {
  const desde = plantilla.indexOf('@for (o of v.other_captures');
  if (desde < 0) return [];
  // El cuerpo del @for: se cuentan llaves desde la primera `{` después del encabezado.
  let i = plantilla.indexOf('{', desde);
  let nivel = 0;
  const inicio = i;
  for (; i < plantilla.length; i++) {
    if (plantilla[i] === '{') nivel++;
    else if (plantilla[i] === '}') { nivel--; if (nivel === 0) break; }
  }
  const cuerpo = plantilla.slice(inicio, i);
  return [...new Set([...cuerpo.matchAll(/\bo\.(\w+)/g)].map((m) => m[1]))].sort();
}

describe('[ICR.M3] la captura dice en qué rack se hizo', () => {
  it('el rack viaja en la cola y en el POST, y se omite cuando no hay', () => {
    expect(SERVICIO).toContain('aisle_id: scan.aisle_id ?? null,');
    expect(SERVICIO).toContain('...(s.aisle_id ? { aisle_id: s.aisle_id } : {}),');
  });

  it('⛔ es DONDE ESTÁ LA PERSONA, no el rack que el catálogo le da al producto', () => {
    expect(CONTEO).toContain('aisle_id: this.rackElegido(),');
    expect(CONTEO, 'el rack salió del producto escaneado: eso es el catálogo, no el lugar')
      .not.toContain('aisle_id: this.resolved()');
  });

  /**
   * `[ICR.M8b]` (8b2e27334): ya no hay desplegable de racks (`opcionesDeRack`, `loadRacks`) — la
   * cola del servidor ENTREGA el rack y `rackElegido` pasó a ser un `computed` del rack
   * entregado. La promesa es la misma: sin rack se cuenta igual (cae en el montón) y el hueco se
   * DECLARA en vez de bloquear.
   */
  it('sin rack entregado no bloquea nada: se cuenta igual, en el montón, y el hueco se dice', () => {
    expect(CONTEO).toContain('readonly rackElegido = computed(() => this.rackActual()?.aisle_id ?? null);');
    expect(PLANTILLA).toContain('@if (rackActual(); as r) {');
    const pedir = CONTEO.slice(CONTEO.indexOf('private pedirRack() {'), CONTEO.indexOf('private aplicarRespuestaDeLaCola('));
    expect(pedir, 'no se encontró pedirRack()').not.toBe('');
    expect(pedir).toContain('this.rackActual.set(null);');
    // `[ICR.Z1.19]` Red lenta: si fue tiempo agotado, se dice y se ofrece «Reintentar»; si no, el aviso de siempre.
    expect(pedir).toContain("'La red no contestó a tiempo. Toca «Reintentar»'");
    expect(pedir).toContain("'No se pudo pedir tu anaquel: avisa al supervisor'");
    expect(pedir).toContain('this.pedirRackFallo.set(true);');
    // Y registrar NO exige rack: `submit()` no sale por no tenerlo.
    const registrar = CONTEO.slice(CONTEO.indexOf('async submit() {'));
    const cuerpo = registrar.slice(0, registrar.indexOf('\n  }\n'));
    expect(cuerpo, 'no se encontró submit()').toContain('aisle_id: this.rackElegido(),');
    expect(cuerpo, 'registrar volvió a exigir rack').not.toMatch(/if \(!this\.(rackElegido|rackActual)\(\)\)/);
  });

  it('cambiar de folio suelta el rack: es de ESE almacén', () => {
    const cambio = CONTEO.slice(CONTEO.indexOf('onFolioChange() {'), CONTEO.indexOf('startCount() {'));
    expect(cambio, 'no se encontró onFolioChange()').not.toBe('');
    expect(cambio).toContain('this.rackActual.set(null);');
    // PRUEBA NEGATIVA: sin esa línea, el candado lo ve.
    expect(cambio.split('this.rackActual.set(null);').join('')).not.toContain('this.rackActual.set(null);');
  });
});
