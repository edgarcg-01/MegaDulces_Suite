#!/usr/bin/env node
/**
 * `[AUD.1]` — **Auditoría de UNA pantalla contra las reglas binding de `DESIGN.md`.**
 *
 * ── Por qué existe ───────────────────────────────────────────────────────────────────────
 * Las cinco compuertas de CSS (`check:templates`, `estilos`, `motion`, `tokens`, `tables`)
 * miden **propiedades del archivo**: que el literal cierre, que el color sea un token, que la
 * animación no pase de 350 ms. Ninguna mide si la pantalla **cumple el contrato de producto**:
 * si abre con el veredicto, si separa cargando de vacío de error, si declara la edad del dato,
 * si su rejilla se recorre con el teclado.
 *
 * Eso se venía revisando a mano, pantalla por pantalla, y a mano se escapa: `Flota RD` publicó
 * CERO unidades desde su estreno y nadie lo vio hasta que un humano miró la pantalla
 * (`[RD.60.3]`); el configurador del bono se borró en un refactor y el defecto llegó al usuario
 * (`[RD.UI.2.2]`). Una revisión que sólo ocurre cuando alguien se acuerda no es una revisión.
 *
 * ── Qué mide, y qué NO ───────────────────────────────────────────────────────────────────
 * Mide lo que se puede leer del código con certeza: la presencia de los primitivos que
 * `DESIGN.md` marca binding, y la forma de la rejilla. **No mide** si la pantalla se entiende —
 * eso sigue necesitando ojos. Lo que hace es que los ojos lleguen a una pantalla que ya pasó
 * lo mecánico, en vez de gastarse en encontrarlo.
 *
 * ⛔ Y no mide el TIEMPO: el gate de «menos de 1 segundo» se mide contra la base, no contra el
 * archivo. Vive en `check-pantalla-tiempo.js`, que corre dentro del pod porque desde una
 * laptop la latencia de red contamina la cifra.
 *
 * Uso:
 *   node scripts/check-pantalla.js comercial-comisiones        # una
 *   node scripts/check-pantalla.js --todas                     # el barrido
 *   node scripts/check-pantalla.js --self-test                 # prueba negativa
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'apps/view/src/app/modules');
const RAIZ = path.resolve(__dirname, '..');
const DEUDA_FILE = path.join(__dirname, 'check-pantalla.deuda.json');

/** Ruta relativa al repo, SIEMPRE con barra normal. */
const rel = (f) => path.relative(RAIZ, f).replace(/\\/g, '/');

/**
 * `[AUD.3]` — **DEUDA DECLARADA**, sellada el 2026-10-19: 247 pantallas, 629 fallas.
 *
 * No se silencian: se CUENTAN y se imprimen en cada corrida. Lo que frena es una falla
 * **NUEVA** — porque hacer fallar el push de quien tocó una pantalla ajena es exactamente
 * cómo se apagan las compuertas, y acá la deuda está repartida entre ~10 sesiones y meses.
 *
 * ⚠️ **Se guarda `ruta → [ids de regla]`, no sólo la ruta — y ahí diverge del precedente**
 * (`check-keyboard-nav.deuda.json` y `check-busqueda.deuda.json` guardan una lista plana).
 * El motivo es propio de esta compuerta: allá una pantalla falla o no falla, acá puede fallar
 * **por diez reglas distintas**. Con una lista plana, una pantalla que ya debe `§2` podría
 * sumarle `Q.1` mañana y pasar invisible — la compuerta la daría por conocida. Guardando los
 * ids, lo nuevo es nuevo aunque el archivo ya estuviera en la lista.
 *
 * Se re-sella con `--sellar-deuda`. ⛔ Sellar NO es arreglar: sube el piso y hay que decir por
 * qué en el commit. Lo legítimo es que la lista BAJE.
 */
function leerDeuda() {
  try { return JSON.parse(fs.readFileSync(DEUDA_FILE, 'utf8')); } catch { return {}; }
}

/**
 * `[EA.2.8]` — **La receta depende del TIPO de pantalla** (A5 del anexo de EA, 2026-12-07).
 *
 * Hasta acá se le pedía a TODA pantalla la misma receta: tira de cifras arriba (Q.1) y edad del dato
 * (§9). A un login, a la captura de un pedido o a la pantalla de surtir con el teléfono, eso les
 * pedía piezas que su tipo **no lleva**, y la deuda lo pagaba: de 254 pantallas selladas, 166 deben
 * Q.1 y 194 deben §9. Una compuerta que exige lo que no corresponde enseña a sellar sin leer.
 *
 * ⭐ La regla NO se copia acá: se LEE de la tabla firmada «Qué pide cada tipo» de
 * `docs/TIPOS_DE_PANTALLA.md`. Si Edgar cambia una celda, cambia la compuerta; si una celda trae algo
 * que no se entiende, la tabla entera se declara NO MEDIDA y se aplica la receta de siempre (la más
 * estricta: nunca esconde una falla).
 *
 * Una pantalla SIN tipo declarado (`scripts/tipos-de-pantalla.json`) sigue con la receta de siempre.
 */
const TIPOS_FILE = path.join(__dirname, 'tipos-de-pantalla.json');
const DOC_TIPOS = path.join(RAIZ, 'docs/TIPOS_DE_PANTALLA.md');

/** Las filas de «Qué pide cada tipo» → `{ tipo: { tira, edad: 'no'|'siempre'|'si-vivo', tabla } }`. */
function pideDelDoc(texto) {
  const pide = {};
  for (const m of texto.matchAll(/^\|\s*`([a-z]+)`\s*\|(.*)$/gm)) {
    const [tira, edad, tabla] = m[2].split('|').map((c) => c.trim().toLowerCase());
    const e = edad === 'no' ? 'no' : edad === 'sí' ? 'siempre' : /vivo/.test(edad || '') ? 'si-vivo' : null;
    if (!tira || !e || !tabla) throw new Error(`la fila de \`${m[1]}\` no se entiende: «${m[2].trim()}»`);
    pide[m[1]] = { tira: tira !== 'no', edad: e, tabla: tabla !== 'no' };
  }
  if (!Object.keys(pide).length) throw new Error('no encontré la tabla «Qué pide cada tipo»');
  return pide;
}

function leerTipos() {
  try {
    const pide = pideDelDoc(fs.readFileSync(DOC_TIPOS, 'utf8'));
    const mapa = JSON.parse(fs.readFileSync(TIPOS_FILE, 'utf8')).pantallas || {};
    const raro = Object.entries(mapa).find(([, t]) => !pide[t]);
    if (raro) throw new Error(`«${raro[1]}» (${raro[0]}) no tiene fila en la tabla`);
    return { mapa, pide, motivo: null };
  } catch (e) {
    return { mapa: {}, pide: {}, motivo: e.message };
  }
}
const TIPOS = leerTipos();
/** Lo que pide el tipo declarado de esta pantalla, o `null` si no declara (receta de siempre). */
const pideDe = (f) => TIPOS.pide[TIPOS.mapa[rel(f)]] || null;

/** «El dato es vivo»: la pantalla trae datos del servidor. Era el `soloSi` de §9 y lo sigue siendo. */
const VIVO = (s) => /signal<|httpResource|\.subscribe\(/.test(s);

/**
 * `[UI.Q0]` — **Cuántas preguntas contesta la pantalla**, contadas por tablas de primer nivel.
 *
 * ⛔ Nace de un intento FALLIDO que conviene dejar escrito, porque el siguiente lo va a repetir.
 * Lo que se quería instrumentar era `Q.5` (jerarquía: primario / secundario / terciario). Se midió
 * la razón entre textos atenuados y enfatizados sobre las 585 pantallas que usan la escala de tipo.
 * El testigo era el caso que la skill `diseno` ya traía documentado: el diálogo «Tu jornada» de
 * Caja General, **41 atenuados contra 5 enfatizados**. A nivel de archivo esa misma pantalla da
 * razón **2.2**, que es la MEDIANA del repo (181 pantallas entre 1 y 2; 114 entre 2 y 3). O sea:
 * **la compuerta le habría dado verde a la pantalla que motivó la regla.** El defecto vive en una
 * región visual que no coincide con ningún límite sintáctico, dentro de un template de 606 KB.
 * `Q.5` no es instrumentable por archivo y se sigue cumpliendo a mano.
 *
 * ⚠️ De paso quedó medido que los tokens que la skill nombra para esto están viejos: dice `--fs-xl`
 * y `--fs-2xl`, que en todo el repo tienen 14 y 1 uso. La escala viva es display/h1/h2/h3/lg/body/
 * sm/xs/micro/nano.
 *
 * Lo que SÍ se cuenta es la enfermedad que hace imposible la jerarquía: la **conflación**
 * (`diseno` §3a, cura = partir). Una pantalla contesta UNA pregunta, y cada tabla de primer nivel
 * es otra pregunta. Medido el 2026-12-27 sobre 631 pantallas: 316 sin tabla, 169 con una, 75 con
 * dos, 34 con tres — y **37 con cuatro o más**, encabezadas por `finanzas-caja-general` con
 * **13 tablas, 9 diálogos y 606 KB en un solo archivo**. Dos tablas son legítimas (maestro y
 * detalle); cuatro ya son cuatro preguntas.
 */
const TABLAS = (s) => (s.match(/<p-table\b/g) || []).length;

/**
 * `[UI.D13]` — **El doble clic no repite** (ley 13 de `CLAUDE.md`; `diseno` §3d, idempotencia visual).
 *
 * Un botón que escribe en la base y no se bloquea en el primer clic cobra dos veces. La ley estaba
 * marcada ⬜ —intención, se cumple a mano— y **ninguna compuerta del repo medía esto**.
 *
 * ⚠️ Dos falsos positivos medidos y corregidos ANTES de sellar la regla, que explican su forma:
 *  1. Identificar el botón por el NOMBRE del handler marcaba `cerrarDetalle()` —navegación— como
 *     mutación: 5 de 5 «hallazgos» de `almacen-revision-preventa` eran eso. Por eso no se mira el
 *     nombre: se abre el CUERPO del método y se exige una escritura HTTP real.
 *  2. `.delete(` no distingue `http.delete()` de `Set.delete()`. Con esa forma, `toggleCollapse` y
 *     `alternarAnio` —dos togglers de interfaz— salían como botones de dinero. Por eso `delete`
 *     sólo cuenta como `http.delete(` o `.delete<` (llamada tipada); `post`, `put` y `patch` son
 *     seguros porque ninguna estructura de JS los tiene.
 *
 * Medido el 2026-12-27 con la forma final: **73 botones de escritura con guardia contra 13 sin**,
 * repartidos en 7 pantallas. El más caro, verificado a mano: `approve(r)` y `reject(r)` de
 * `finanzas-cuentas-pago`, dos `pButton` sin `[disabled]` que hacen `POST …/aprobar` sobre cuentas
 * de pago de proveedores.
 */
const ESCRITURA = /\.(post|put|patch)\s*[<(]|\bhttp\.delete\s*[<(]|\.delete\s*</i;

/** El cuerpo del método `nombre` contando llaves; `''` si no está declarado en este archivo. */
function cuerpoDe(s, nombre) {
  const re = new RegExp('(?:async\\s+)?(?:protected\\s+|private\\s+|public\\s+)?' + nombre + '\\s*\\([^)]*\\)\\s*(?::[^{]+)?\\{');
  const m = re.exec(s);
  if (!m) return '';
  let i = m.index + m[0].length, prof = 1;
  while (i < s.length && prof > 0) { const c = s[i]; if (c === '{') prof++; else if (c === '}') prof--; i++; }
  return s.slice(m.index, i);
}

/** Los `(click)` cuyo handler escribe en la base y NO se bloquean en el primer clic. */
function sinGuardiaDeDobleClic(s) {
  const lineas = s.split('\n');
  const malos = [];
  for (let i = 0; i < lineas.length; i++) {
    const m = /\(click\)\s*=\s*"([A-Za-z_$][\w$]*)\s*\(/.exec(lineas[i]);
    if (!m) continue;
    const cu = cuerpoDe(s, m[1]);
    if (!cu || !ESCRITURA.test(cu)) continue;
    const ctx = lineas.slice(Math.max(0, i - 6), i + 7).join(' ');
    const enPlantilla = /\[disabled\]|\[loading\]/.test(ctx);
    const enCodigo = /if\s*\(\s*this\.\w+\(\)\s*\)\s*return|if\s*\(\s*this\.\w+\s*\)\s*return/.test(cu);
    if (!enPlantilla && !enCodigo) malos.push(m[1] + ' (línea ' + (i + 1) + ')');
  }
  return malos;
}

/**
 * Las reglas. Cada una dice de dónde sale, qué busca y **por qué importa** — un hallazgo sin
 * su porqué se lee como capricho y se ignora.
 */
const REGLAS = [
  {
    id: 'Q.1', nombre: 'answer-first', heredable: true,
    busca: (s) => /<app-metric-strip|<app-metric-card/.test(s),
    por: 'La pantalla abre con el veredicto, no con el grid crudo. Sin MetricStrip lo primero que ve el usuario son N filas.',
    pieza: 'tira',
  },
  {
    id: '§2', nombre: 'matriz de estados', heredable: true,
    busca: (s) => /<app-load-state/.test(s),
    por: 'Sin LoadState, «cargando», «vacío» y «error de red» se pintan igual — y el usuario no sabe si reintentar.',
  },
  {
    id: '§9', nombre: 'frescura del dato', heredable: true,
    busca: (s) => /<app-freshness-pill/.test(s),
    por: 'Dato volátil sin edad declarada se lee como «al día». Es el defecto que costó seis días de precios viejos.',
    soloSi: VIVO,
    pieza: 'edad',
  },
  {
    id: 'P', nombre: 'ayuda contextual', heredable: true,
    busca: (s) => /<app-context-help/.test(s),
    por: 'Pantalla con jerga derivada (veredictos, cobertura, umbrales) necesita su entrada del diccionario versionado.',
    soloSi: (s) => /veredicto|cobertura|umbral|sin_fuente|no_comparable|comisiona/.test(s),
    aviso: true,
  },
  {
    id: 'O.4', nombre: 'rejilla en p-table',
    busca: (s) => !/^\s*<table/m.test(s) || /<p-table/.test(s),
    por: 'Sin p-table no hay pSelectableRow: el teclado (D.7), el header fijo y la 1a columna congelada quedan fuera de alcance.',
  },
  {
    id: 'D.7', nombre: 'teclado en la rejilla',
    busca: (s) => !/<p-table/.test(s) || /\[pSelectableRow\]|<button/.test(s),
    por: 'Una rejilla que no se recorre con flechas obliga a tabular fila por fila, o a usar el mouse.',
  },
  {
    id: 'D.8', nombre: 'busqueda canonica',
    busca: (s) => !/toLowerCase\(\)\.includes\(/.test(s),
    por: 'toLowerCase().includes() ignora acentos, no admite varias palabras y es sensible al orden. Va applySmartSearch o coincideBusqueda.',
  },
  {
    id: 'D.4c', nombre: 'tablist solo si son pestanas',
    busca: (s) => !/role="tablist"/.test(s) || /role="tabpanel"/.test(s),
    por: 'Un role=tablist sin tabpanel miente al lector de pantalla: casi siempre es un selector de una opcion (radiogroup).',
  },
  {
    id: '#9', nombre: 'responsividad por contenedor', heredable: true,
    busca: (s) => /@container|dt-stack|dt-scope/.test(s),
    por: 'La pantalla se embebe a anchos distintos segun el sidebar. Sin @container ni dt-stack no declara que hace en angosto.',
    aviso: true,
  },
  {
    id: 'TBL', nombre: 'definicion fija escondida en un title',
    // ⛔ La primera version contaba TODOS los title y marcaba 7 en Comisiones. Estaba mal
    // planteada: mezclaba dos cosas distintas. Un [title]='tipDias(l)' lleva los numeros de
    // ESE renglon -- es EVIDENCIA, y su casa es un side-peek, no el diccionario. Un
    // title='texto fijo' es una DEFINICION: la misma para todas las filas, y hoy solo la
    // alcanza quien tiene mouse. Se cuenta solo la segunda, que es la que la regla P sabe
    // adonde mandar.
    busca: (s) => (s.match(/[ \n\t]title="[^"]{20,}"/g) || []).length === 0,
    por: 'Una definicion FIJA dentro de un title solo existe para quien tiene mouse. Va al diccionario (regla P).',
    aviso: true,
  },
  // `[EA.2.8]` Las tres que nacen del tipo: sólo corren en una pantalla que DECLARA el suyo y señalan la
  // pieza que la tabla firmada no le pide a ese tipo. ⛔ Son AVISO, no falla: «no» en la tabla dice «no se
  // exige», no «se prohíbe». Medido el 2026-12-07 sobre las 21 declaradas: de 4 avisos, 2 eran piezas que
  // el propio tipo pide con otro nombre (Puestos cuenta «cuántos hay y cuántos incompletos»; Surtir usa la
  // edad del dato para decir «sin señal»). Frenar con eso enseña a saltarse la compuerta (D4 del anexo).
  {
    id: 'TIP.1', aviso: true, nombre: 'tira de cifras que el tipo no lleva',
    soloTipo: (p) => !p.tira,
    busca: (s) => !/<app-metric-strip|<app-metric-card/.test(s),
    por: 'Su tipo no pide tira de cifras (docs/TIPOS_DE_PANTALLA.md): ¿cada cifra se gana el lugar? Arriba va quién es, qué registras o dónde estás.',
  },
  {
    id: 'TIP.2', aviso: true, nombre: 'edad del dato que el tipo no lleva',
    soloTipo: (p) => p.edad === 'no',
    busca: (s) => !/<app-freshness-pill/.test(s),
    por: 'Su tipo no pide edad del dato: ¿dice algo que la persona necesite, como «sin señal»? Lo que se captura no envejece mientras se mira.',
  },
  {
    id: 'TIP.3', aviso: true, nombre: 'tabla en un tipo sin tabla',
    soloTipo: (p) => !p.tabla,
    busca: (s) => !/<p-table|^\s*<table/m.test(s),
    por: 'Su tipo no lleva tabla: va en el teléfono a 390 px, un renglón a la vez. ¿Cabe sin desplazar de lado?',
  },
  {
    id: 'Q.0', nombre: 'una pantalla, una pregunta',
    busca: (s) => TABLAS(s) < 4,
    por: 'Cuatro tablas de primer nivel son cuatro preguntas: la pantalla se parte (diseno §3a, cura = partir). Sin un sujeto único no hay primario que jerarquizar — y es la razón por la que Q.5 no se puede medir acá.',
  },
  {
    id: 'D.13', nombre: 'el doble clic no repite',
    busca: (s) => sinGuardiaDeDobleClic(s).length === 0,
    por: 'Un botón que escribe en la base y no se bloquea en el primer clic cobra dos veces (ley 13). Va [disabled] atado a la señal de en-curso, o un return temprano en el método.',
  },
];

/**
 * ¿Esta regla corre en esta pantalla? `p` es lo que pide su tipo, o `null` si no declara.
 * Sin tipo: la receta de siempre. Con tipo: Q.1 y §9 obedecen a la tabla, y las TIP sólo corren ahí.
 */
function aplica(r, s, p) {
  if (r.soloTipo) return !!p && r.soloTipo(p);
  if (p && r.pieza === 'tira') return p.tira;
  if (p && r.pieza === 'edad') return p.edad === 'siempre' || (p.edad === 'si-vivo' && VIVO(s));
  return !r.soloSi || r.soloSi(s);
}


/**
 * `[AUD.2]` — **Chequeo SEMANTICO: el archivo no sólo parsea, TIPA.**
 *
 * ⛔ Nace de un defecto que llegó al build del usuario. Un `d as CommissionRunDetail` sobre el
 * payload del preview pasó las cinco compuertas de CSS, pasó el parseo con el compilador de TS,
 * pasó esta misma auditoría de reglas — y murió en `Build & typecheck` con `TS2352`. La causa:
 * **validar que un archivo PARSEA no es validar que TIPA.** Un `as` es sintaxis perfecta y
 * mentira semántica.
 *
 * Importa más de lo que parece en este repo: ⛔⛔ no se compila ni se levanta nada en local
 * (regla dura), así que el único que tipaba era el CI. Entre escribir el error y verlo pasan
 * un push y varios minutos — o, como pasó, lo ve el usuario antes que el CI.
 *
 * ⚠️ Cuesta ~10 s: carga el programa entero (1,075 archivos) para resolver los `paths` de
 * `tsconfig.base.json`. Por eso NO corre en el barrido `--todas` (serían 40 minutos): corre
 * cuando se audita UNA pantalla, que es justo cuando se la está tocando.
 */
function tipaBien(file) {
  const ts = require('typescript');
  const base = path.resolve(__dirname, '..');
  const cfg = ts.readConfigFile(path.join(base, 'tsconfig.base.json'), ts.sys.readFile);
  if (cfg.error) return { ok: null, motivo: 'no se pudo leer tsconfig.base.json' };
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, base);
  const abs = path.resolve(file);
  const prog = ts.createProgram([abs], { ...parsed.options, noEmit: true, skipLibCheck: true });
  const sf = prog.getSourceFile(abs);
  if (!sf) return { ok: null, motivo: 'el compilador no cargó el archivo' };
  const d = prog.getSemanticDiagnostics(sf);
  return {
    ok: d.length === 0,
    errores: d.slice(0, 5).map((x) => {
      const p = x.file.getLineAndCharacterOfPosition(x.start);
      return `TS${x.code} linea ${p.line + 1}: ${ts.flattenDiagnosticMessageText(x.messageText, ' ')}`;
    }),
  };
}

function pantallas() {
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.component\.ts$/.test(e.name) && !/\.spec\.ts$/.test(e.name)) out.push(p);
    }
  })(ROOT);
  return out;
}

/** Sólo las PÁGINAS: un componente de `components/` es una pieza, no una pantalla. */
const esPagina = (p) => /[\\/]pages[\\/]/.test(p);

const DEUDA = leerDeuda();
/** ¿Esta falla ya estaba declarada para ESTA pantalla? */
const esDeuda = (f, id) => (DEUDA[rel(f)] || []).includes(id);

/**
 * ⛔ **La decisión completa de «esto es una falla NUEVA», en UN lugar, para que la prueba negativa la
 * pueda ejercer.** El primer intento de esa prueba verificaba `esPagina()` por separado y se quedaba
 * VERDE al quitarle el guardia al contador: probaba el predicado, no la decisión. Al vivir la decisión
 * acá y usarse en los dos lados, el `--self-test` ve el mismo rojo que vería un dev.
 *
 * Una falla sólo es NUEVA si está en una PÁGINA (el sello sólo contiene páginas) y no estaba declarada.
 */
const esNueva = (f, id) => esPagina(f) && !esDeuda(f, id);

/**
 * `[CAU.8.6]` Una página que ALOJA otra página (una ruta que da a la misma pieza un lugar en otro menú) se audita con las
 * piezas de la alojada: lo que la persona ve es esa página. Sólo un nivel y sólo páginas (`/pages/`) importadas con ruta
 * relativa y usadas por su selector en la plantilla: un diálogo, un peek o una pieza de `components/` no prestan nada.
 * ⛔ Sólo se heredan las reglas de PRESENCIA (`heredable`: que la pieza esté). Las de PROHIBICIÓN (D.8, O.4, D.7…) miran sólo
 * el archivo propio: heredarlas le cobraba a Bancos y a Asistencia los defectos de las páginas que alojan (2 fallas NUEVAS ajenas).
 * ⛔ Y sólo hereda la página que NO trae datos propios (`VIVO`) y aloja UNA sola página: la que sólo da un lugar a otra.
 * *Caso: Crédito › Cobros de clientes aloja la vista de Bancos y salía sin tira, sin estados y sin edad, que sí tiene.*
 */
function conAlojadas(file, s) {
  // Una página que trae sus propios datos responde por sus propias piezas: heredar ahí aflojaba la compuerta en 8 pantallas
  // (Bancos, Gastos, Embarques…) que alojan vistas con tira o estados en una sola de sus pestañas.
  if (VIVO(s)) return s;
  const alojadas = [];
  for (const m of s.matchAll(/import\s*\{[^}]*\}\s*from\s*'(\.{1,2}\/[^']+\.component)'/g)) {
    const p = path.resolve(path.dirname(file), `${m[1]}.ts`);
    if (!esPagina(p) || !fs.existsSync(p)) continue;
    const h = fs.readFileSync(p, 'utf8');
    const sel = /selector:\s*'([^']+)'/.exec(h)?.[1];
    if (sel && s.includes(`<${sel}`)) alojadas.push(h);
  }
  // Sólo el envoltorio de UNA página: un selector de varias vistas (Costos, Gastos) heredaría la tira de cualquiera de ellas
  // aunque la que abre no la tenga.
  return alojadas.length === 1 ? `${s}\n${alojadas[0]}` : s;
}

function auditar(file, p = pideDe(file)) {
  const propio = fs.readFileSync(file, 'utf8');
  const conPiezas = conAlojadas(file, propio);
  const fallas = [];
  const avisos = [];
  for (const r of REGLAS) {
    const s = r.heredable ? conPiezas : propio;
    if (!aplica(r, s, p)) continue;
    if (r.busca(s)) continue;
    (r.aviso ? avisos : fallas).push(r);
  }
  return { fallas, avisos };
}

// ── Prueba negativa ────────────────────────────────────────────────────────────────────────
// Una compuerta que nunca vio un rojo es una intención. Se le da una pantalla inventada que
// viola TODO y se exige que las cace; y una que cumple, para que no marque falsos.
if (process.argv.includes('--self-test')) {
  const mala = `@Component({ template: \`<div><table><tr><td>x</td></tr></table>
    <div role="tablist"></div>
    <p-table></p-table><p-table></p-table><p-table></p-table><p-table></p-table>
    <button (click)="aprobar()">Aprobar</button></div>\`, }) class X {
    f = this.rows.filter(r => r.n.toLowerCase().includes(q));
    aprobar() { this.http.post('/api/x/aprobar', {}).subscribe(); } }`;
  const buena = `@Component({ template: \`<app-metric-strip /><app-load-state>
    <app-freshness-pill measures="data" /><p-table class="dt-stack"><tr [pSelectableRow]="r"></tr></p-table>
    <button [disabled]="enCurso()" (click)="aprobar()">Aprobar</button>
    </app-load-state>\`, }) class Y { x = signal(null);
    aprobar() { this.http.post('/api/x/aprobar', {}).subscribe(); } }`;
  const cazadas = REGLAS.filter((r) => aplica(r, mala, null) && !r.busca(mala));
  const falsos = REGLAS.filter((r) => aplica(r, buena, null) && !r.busca(buena));
  console.log(`  pantalla INVENTADA que viola todo -> ${cazadas.length} regla(s) cazadas: ${cazadas.map((r) => r.id).join(', ')}`);
  console.log(`  pantalla que CUMPLE              -> ${falsos.length} falso(s) positivo(s): ${falsos.map((r) => r.id).join(', ') || 'ninguno'}`);
  /**
   * La segunda prueba negativa: **sólo una página puede tener una falla NUEVA.** Sin esto, el modo
   * `-- <módulo>` contaba como NUEVA cada falla de un diálogo o un peek, que el sello no puede cubrir
   * (68 contra 0 en el mismo árbol, el 2026-11-26). Se verifica la REGLA, no un caso: que `esPagina`
   * separe las dos poblaciones, y que la del sello sea la misma que audita el barrido.
   */
  const dePagina = path.join(RAIZ, 'apps/view/src/app/modules/finanzas/pages/bancos/x.component.ts');
  const noPagina = path.join(RAIZ, 'apps/view/src/app/modules/finanzas/components/x-dialog.component.ts');
  // ⛔ Se ejerce `esNueva`, la MISMA función que cuenta: si alguien le quita el guardia, esto se pone rojo.
  const poblacionOk = esNueva(dePagina, 'Q.1') === true && esNueva(noPagina, 'Q.1') === false;
  console.log(`  esNueva() en pagina / en no-pagina -> ${esNueva(dePagina, 'Q.1')} / ${esNueva(noPagina, 'Q.1')} (sólo la pagina puede ser NUEVA)`);
  /**
   * `[EA.2.8]` La tercera: **la receta depende del tipo, y la tabla se lee del documento FIRMADO.**
   * Cada caso pide un id exacto: si alguien le quita a `aplica()` la rama del tipo, Q.1 vuelve a caer
   * sobre la captura y el caso se pone rojo; si le quita la de §9 «siempre», el tablero sin señal pasa.
   */
  const ids = (s, p) => REGLAS.filter((r) => (!r.aviso || r.soloTipo) && aplica(r, s, p) && !r.busca(s)).map((r) => r.id).sort().join(',');
  let pide = null;
  let docOk = false;
  try {
    pide = pideDelDoc(fs.readFileSync(DOC_TIPOS, 'utf8'));
    docOk = Object.keys(pide).length === 7 && pide.lista.edad === 'siempre' && pide.bandeja.edad === 'si-vivo'
      && pide.captura.tira === false && pide.piso.tabla === false && pide.tablero.tira === true;
  } catch (e) { console.log(`  ✖ la tabla del documento no se lee: ${e.message}`); }
  let rota = false;
  try { pideDelDoc('| `lista` | sí | a veces | sí | ninguno |\n'); } catch { rota = true; }
  const lista = `@Component({ template: \`<app-load-state><p-table [pSelectableRow]="r"></p-table></app-load-state>\` }) class L { x = signal<number>(1); }`;
  const casos = pide ? [
    ['captura viva sin tira ni edad', lista, pide.captura, ''],
    ['bandeja viva sin edad', lista, pide.bandeja, 'Q.1,§9'],
    ['tablero SIN dato vivo y sin edad', lista.replace('signal<number>(1)', '1'), pide.tablero, 'Q.1,§9'],
    ['captura con tira de cifras', lista.replace('<app-load-state>', '<app-load-state><app-metric-strip/>'), pide.captura, 'TIP.1'],
    ['catalogo con edad del dato', lista.replace('<app-load-state>', '<app-load-state><app-freshness-pill/>'), pide.catalogo, 'TIP.2'],
    ['piso con p-table', lista, pide.piso, 'TIP.3'],
    ['sin tipo: la receta de siempre', lista, null, 'Q.1,§9'],
  ] : [];
  let tiposOk = docOk && rota && casos.length === 7;
  for (const [nom, s, p, esperado] of casos) {
    const vio = ids(s, p);
    const bien = vio === esperado;
    tiposOk = tiposOk && bien;
    // Las TIP avisan y no frenan: si alguien les quita el `aviso`, el barrido se pone rojo por ruido.
    if (esperado.startsWith('TIP') && !REGLAS.find((r) => r.id === esperado).aviso) tiposOk = false;
    console.log(`  ${bien ? '✔' : '✖'} ${nom.padEnd(34)} -> ${vio || 'nada'}${bien ? '' : `  (esperaba ${esperado || 'nada'})`}`);
  }
  console.log(`  tabla del doc leída / fila rota rechazada -> ${docOk} / ${rota}`);
  /**
   * `[CAU.8.6]` La cuarta: **una página que aloja otra página hereda sus piezas; una que aloja una pieza de `components/`,
   * no.** Con archivos de verdad en una carpeta temporal: si alguien le quita a `conAlojadas` el guardia de `esPagina`, el
   * segundo caso hereda y se pone rojo; si quita la herencia, el primero.
   */
  let alojaOk = false;
  try {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'check-pantalla-'));
    const escribir = (rel_, txt) => { const p = path.join(tmp, rel_); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); return p; };
    const piezas = `<app-metric-strip /><app-load-state><app-freshness-pill measures="data" /></app-load-state>`;
    escribir('pages/b/alojada.component.ts', `@Component({ selector: 'x-alojada', template: \`${piezas}\` }) class B { x = signal<number>(1); f = this.r.filter((r) => r.n.toLowerCase().includes(q)); }`);
    escribir('components/pieza.component.ts', `@Component({ selector: 'x-pieza', template: \`${piezas}\` }) class C { x = signal<number>(1); }`);
    const host = (imp, sel, propio = 'm = 1;') => `import { Z } from '${imp}';\n@Component({ template: \`<${sel} />\` }) class H { ${propio} }`;
    const conPagina = escribir('pages/a/host.component.ts', host('../b/alojada.component', 'x-alojada'));
    const conPieza = escribir('pages/a/host2.component.ts', host('../../components/pieza.component', 'x-pieza'));
    escribir('pages/b/otra.component.ts', `@Component({ selector: 'x-otra', template: \`<p>x</p>\` }) class D { m = 1; }`);
    const conDos = escribir('pages/a/host4.component.ts', `import { Z } from '../b/alojada.component';\nimport { W } from '../b/otra.component';\n@Component({ template: \`<x-alojada /><x-otra />\` }) class H { m = 1; }`);
    const conDatos = escribir('pages/a/host3.component.ts', host('../b/alojada.component', 'x-alojada', 'm = signal<number>(1);'));
    const hereda = auditar(conPagina, null).fallas.map((r) => r.id).join(',');
    const noHereda = auditar(conPieza, null).fallas.map((r) => r.id).join(',');
    const propios = auditar(conDatos, null).fallas.map((r) => r.id).join(',');
    const dos = auditar(conDos, null).fallas.map((r) => r.id).join(',');
    alojaOk = hereda === '' && noHereda.includes('Q.1') && noHereda.includes('§2') && propios.includes('Q.1') && dos.includes('Q.1');
    console.log(`  ${alojaOk ? '✔' : '✖'} aloja una página / una pieza / con datos propios / dos páginas -> ${hereda || 'nada'} / ${noHereda || 'nada'} / ${propios || 'nada'} / ${dos || 'nada'}`);
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (e) { console.log(`  ✖ la prueba de la página alojada no corrió: ${e.message}`); }
  /**
   * `[UI.Q0/D13]` ⛔ **Un umbral de conteo no prueba una regla NUEVA.** `cazadas.length >= 5` ya se
   * cumplía antes de que Q.0 y D.13 existieran: si mañana alguien rompe `sinGuardiaDeDobleClic()`,
   * el conteo sigue dando 5 y el control pasa en verde — el mismo defecto que esta compuerta
   * documenta en `Q.1` (medir que la pieza EXISTE no es medir la regla). Por eso las dos nuevas se
   * exigen **por su id**, y se exige además que NO caigan sobre la pantalla que cumple: la `buena`
   * tiene una tabla (no cuatro) y un botón de escritura CON `[disabled]`, que es la forma correcta.
   */
  const nuevasOk = ['Q.0', 'D.13'].every((id) => cazadas.some((r) => r.id === id))
    && !['Q.0', 'D.13'].some((id) => falsos.some((r) => r.id === id));
  console.log(`  Q.0 y D.13 cazadas en la mala / ausentes en la buena -> ${nuevasOk}`);
  const ok = cazadas.length >= 5 && falsos.length === 0 && poblacionOk && tiposOk && alojaOk && nuevasOk;
  console.log(ok ? '\n  ✔ la compuerta ve el rojo, no inventa, y no llama NUEVA a lo que nunca sello' : '\n  ✖ CONTROL fallido');
  process.exit(ok ? 0 : 1);
}

const arg = process.argv.slice(2).find((a) => !a.startsWith('--')) || null;
/**
 * ⛔ **SIN ARGUMENTO ES EL BARRIDO, y ese cambio es lo que la vuelve compuerta.**
 *
 * Antes, sin nombre de pantalla, salía con `exit 1` y el texto «no encontré ninguna pantalla».
 * `gate-push.js` invoca TODA compuerta sin argumentos: habría leído ese 1 como rojo, no habría
 * extraído ninguna ruta de ese texto, y el rojo habría caído en la rama «deuda preexistente, no
 * la trajiste vos» → el push pasaba en verde. Es, textual, el defecto que `gate-push` documenta
 * en `rutasQueNombra()` y que ya costó una vez.
 */
const todas = !arg || process.argv.includes('--todas');
const objetivo = pantallas().filter((p) => (todas ? esPagina(p) : p.includes(arg)));

if (!objetivo.length) {
  console.error(`  no encontré ninguna pantalla con "${arg || ''}".`);
  process.exit(1);
}


// ── Sellar: regenera el archivo de deuda con el estado de hoy ─────────────────────────────
/**
 * `[UI.Q0/D13]` — **`--solo=Q.0,D.13` sella SÓLO las reglas que se nombran.**
 *
 * ⛔ Nace de agregar dos reglas el 2026-12-27. `--sellar-deuda` a secas re-sella TODO lo que falla
 * hoy, y en ese momento el barrido traía 76 fallas nuevas: 43 de las dos reglas recién escritas y
 * **33 de deriva de reglas viejas** —pantallas creadas después del sello de octubre que nadie
 * declaró—. Sellar a secas habría escondido esas 33 bajo el commit de otra cosa, que es
 * exactamente lo que la ley 16 prohíbe: la sesión que implementa no toca listas de excepciones
 * ajenas. Con `--solo`, quien agrega una regla sella su propia línea base y deja a la vista lo que
 * no es suyo.
 *
 * ⚠️ Esta rama **sólo agrega ids**: nunca quita una falla ya declarada ni borra un renglón. Para
 * que la lista BAJE —lo único legítimo— se re-sella entero con `--sellar-deuda` a secas.
 */
if (process.argv.includes('--sellar-deuda')) {
  const solo = (process.argv.find((a) => a.startsWith('--solo=')) || '').slice(7).split(',').filter(Boolean);
  const mapa = solo.length ? leerDeuda() : {};
  for (const f of pantallas().filter(esPagina).sort()) {
    const { fallas } = auditar(f);
    const ids = solo.length ? fallas.map((r) => r.id).filter((id) => solo.includes(id)) : fallas.map((r) => r.id);
    if (!ids.length) continue;
    if (!solo.length) { mapa[rel(f)] = ids; continue; }
    mapa[rel(f)] = [...new Set([...(mapa[rel(f)] || []), ...ids])];
  }
  if (solo.length) {
    const ord = {};
    for (const k of Object.keys(mapa).sort()) ord[k] = mapa[k];
    Object.keys(mapa).forEach((k) => delete mapa[k]);
    Object.assign(mapa, ord);
    console.log(`\n  --solo=${solo.join(',')}: se agregan ids de esas reglas y NO se toca ninguna otra.`);
  }
  fs.writeFileSync(DEUDA_FILE, JSON.stringify(mapa, null, 2) + '\n', 'utf8');
  const n = Object.values(mapa).reduce((a, v) => a + v.length, 0);
  console.log(`\n  Sellado: ${Object.keys(mapa).length} pantalla(s) · ${n} falla(s) → ${rel(DEUDA_FILE)}`);
  console.log('  ⛔ Sellar NO es arreglar. Decí en el commit por qué sube el piso.\n');
  process.exit(0);
}

let conFallas = 0;
let totalFallas = 0;
let nuevas = 0;
/** Los que NO son página: se auditan y se muestran, pero el sello no los cubre (ver abajo). */
const fueraDelSello = [];
let fallasFueraDelSello = 0;
for (const f of objetivo.sort()) {
  const { fallas, avisos } = auditar(f);
  const nom = path.basename(f).replace('.component.ts', '');
  // `[AUD.2]` El chequeo de tipos, solo al auditar UNA pantalla: cuesta ~10 s y en el barrido
  // serian 40 minutos. Es justo cuando se la esta tocando que importa.
  if (!todas) {
    const t = tipaBien(f);
    if (t.ok === false) {
      conFallas++; totalFallas += t.errores.length;
      console.log(`
  ✖ ${nom} — NO TIPA (esto muere en Build & typecheck):`);
      for (const e of t.errores) console.log(`      ✖ ${e}`);
    } else if (t.ok === null) {
      // Lo que no se pudo medir se DECLARA, nunca se da por bueno (ADR-056).
      console.log(`
  ⓘ ${nom}: tipos NO MEDIDOS — ${t.motivo}`);
    } else {
      console.log(`  ✔ ${nom}: tipa (0 errores semanticos)`);
    }
  }
  if (!fallas.length && !avisos.length) { if (!todas) console.log(`  ✔ ${nom}: cumple las ${REGLAS.length} reglas`); continue; }
  if (fallas.length) { conFallas++; totalFallas += fallas.length; }

  /**
   * ⛔⛔ **Sólo una PÁGINA puede tener una falla «NUEVA», porque el sello sólo contiene páginas.**
   *
   * El barrido audita `esPagina(p)` y `--sellar-deuda` siembra el sello con esa MISMA población. Pero
   * `check:pantalla -- <módulo>` filtra por `p.includes(arg)`, que además de las páginas trae diálogos,
   * peeks, tabs y demás componentes del módulo. Ninguno de ésos puede estar en el sello **por
   * construcción**, así que cada falla suya se contaba como NUEVA para siempre, y el pie afirmaba de
   * ellos algo falso: «estas reglas no fallaban en esas pantallas al 2026-10-19» — nunca se midieron
   * ese día.
   *
   * *Medido el 2026-11-26, con el mismo árbol y en el mismo minuto:* `-- finanzas` daba **68 fallas
   * NUEVAS en 26 archivos**, y `--todas` daba **0 NUEVAS** (331 páginas, 594 fallas, 594 en deuda).
   * De esos 26 archivos, **0 estaban en `/pages/`**. Dos de ellos (`caja-pasos`, `pagos-tabs`) nacieron
   * ANTES del sello y no se tocaron ni una vez desde entonces: no había regresión que encontrar.
   *
   * ⭐ Y era peor que un rojo: la skill `diseno` manda correr justo el modo por módulo, así que la
   * compuerta salía ROJA a mano y VERDE en el push (`gate-push` la invoca sin argumentos → barrido).
   * Una compuerta que parpadea enseña a ignorarla.
   *
   * Lo que NO se hace acá: esconder esas fallas. Se siguen imprimiendo —son reales y vale verlas
   * mientras se trabaja el módulo— pero no cuentan como NUEVAS ni frenan el push, porque no tienen
   * contra qué compararse. Para que cuenten, el sello tendría que cubrirlas, y eso es otra decisión.
   */
  const frescas = fallas.filter((r) => esNueva(f, r.id));
  nuevas += frescas.length;
  if (!esPagina(f) && fallas.length) { fueraDelSello.push(rel(f)); fallasFueraDelSello += fallas.length; }

  // En el barrido sólo se imprime lo que frena; a mano se imprime todo, que es cuando se
  // está trabajando la pantalla y se quiere ver el cuadro entero.
  if (todas && !frescas.length) continue;

  /**
   * ⛔ **La RUTA va en el renglón, y sólo cuando hay falla NUEVA.** `gate-push.js` extrae
   * rutas de esta salida con un regex para atribuirle el hallazgo a quien empuja. Imprimir
   * sólo el nombre del componente (lo que hacía antes) dejaba 0 rutas extraídas, y entonces
   * el rojo se le atribuía a «otro» y no frenaba a nadie. Y si la ruta apareciera también
   * cuando la falla es vieja, frenaría a quien pasó cerca de una pantalla que no rompió.
   */
  const cabecera = frescas.length ? `✖ ${nom}  ·  ${rel(f)}` : `⚠ ${nom}`;
  console.log(`\n  ${cabecera}`);
  for (const r of fallas) {
    const marca = esDeuda(f, r.id) ? '·' : '✖';
    const nota = esDeuda(f, r.id) ? '  (deuda declarada)' : '';
    console.log(`      ${marca} ${r.id.padEnd(5)} ${r.nombre.padEnd(30)} ${r.por}${nota}`);
  }
  if (!todas) for (const r of avisos) console.log(`      ⚠ ${r.id.padEnd(5)} ${r.nombre.padEnd(30)} ${r.por}`);
}

// ── Lo que la deuda ya no necesita: avisa, no rompe ───────────────────────────────────────
if (todas) {
  const podables = [];
  for (const [ruta, ids] of Object.entries(DEUDA)) {
    const abs = path.join(RAIZ, ruta);
    if (!fs.existsSync(abs)) { podables.push(`${ruta} (ya no existe)`); continue; }
    const vivas = new Set(auditar(abs).fallas.map((r) => r.id));
    const curadas = ids.filter((id) => !vivas.has(id));
    if (curadas.length) podables.push(`${ruta} → ${curadas.join(', ')}`);
  }
  if (podables.length) {
    console.log(`\n  ✅ ${podables.length} pantalla(s) de la deuda mejoraron:`);
    for (const p of podables.slice(0, 10)) console.log(`     · ${p}`);
    if (podables.length > 10) console.log(`     · …y ${podables.length - 10} más`);
    console.log('     Re-sellá con: npm run check:pantalla -- --sellar-deuda\n');
  }
}

if (fueraDelSello.length) {
  console.log(`\n  ⓘ ${fueraDelSello.length} de los auditados NO son página (diálogos, peeks, tabs): el sello sólo cubre`);
  console.log('     páginas, así que sus fallas se muestran pero no cuentan como NUEVAS ni frenan el push.');
}

/**
 * ⛔ Las tres cuentas no se enciman y suman `totalFallas`. **`enDeuda` es sólo de páginas**: las de un
 * componente que no es página no están declaradas en ningún lado —el sello no las puede contener—, así que
 * llamarlas «deuda declarada» sería la misma afirmación falsa, movida de lugar.
 */
const enDeuda = totalFallas - nuevas - fallasFueraDelSello;
const fuera = fallasFueraDelSello ? ` · ${fallasFueraDelSello} fuera del sello (no son página)` : '';
console.log(`\n  ${objetivo.length} pantalla(s) · ${conFallas} con falla(s) · ${totalFallas} falla(s) · ${enDeuda} en deuda declarada${fuera} · ${nuevas} NUEVA(S)`);

if (nuevas) {
  console.error(`\n❌ ${nuevas} falla(s) NUEVA(S) de contrato de producto (DESIGN.md).`);
  console.error('   No es deuda ajena: estas reglas no fallaban en esas pantallas al 2026-10-19.');
  console.error('   Si la pantalla de verdad no puede cumplirla, decí por qué y sellá la deuda.\n');
  process.exit(1);
}
process.exit(0);
