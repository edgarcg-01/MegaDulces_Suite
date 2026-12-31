#!/usr/bin/env node
/**
 * Hook `[EA.2.9]` + `[EA.2.10]` — le pone enfrente a la sesión el criterio de diseño del repo cuando PIENSA en
 * una interfaz, cuando la DIBUJA y cuando TOCA su código, sin que nadie tenga que acordarse de pedírselo.
 *
 * ⭐ POR QUÉ EXISTE (2026-12-07, pedido de Edgar: «necesito que cada sesión se dé cuenta de esto»). El criterio
 * ya estaba escrito: la hoja corta, el vocabulario, los tipos de pantalla y las skills `diseno` y
 * `auditoria-diseno`. Aun así, la sesión del inventario 13+13 escribió su ficha, pasó todas sus compuertas y
 * llegó con tres afirmaciones falsas en pantalla. Una regla que sólo vive en la prosa depende de que alguien la
 * lea; ésta se le pone enfrente a la sesión.
 *
 * ⭐⭐ POR QUÉ SE AMPLIÓ (2026-12-31, Edgar: «necesito que esta idea se clave en las sesiones cada que piensen en
 * armar una interfaz»). La primera versión avisaba DESPUÉS de tocar el código, y sólo el código. Dos maquetas de
 * esa semana, «Recibir compra» y «Equivalencias del proveedor», nacieron como artefactos: nunca tocaron un
 * componente, así que el aviso nunca salió, y las dos traían cifras que no cuadraban y pantallas que no decían qué
 * sigue. Ahora hay tres momentos:
 *
 *   pensar  → `UserPromptSubmit`: el mensaje pide o habla de armar, mejorar o revisar una interfaz.
 *   dibujar → `PreToolUse`: la sesión va a crear un artefacto o una maqueta, antes de crearla.
 *   tocar   → `PostToolUse`: la sesión editó una pantalla de `apps/` o un componente de `libs/`.
 *
 * Cada momento avisa **una vez por sesión**: repetirlo en cada edición sería ruido, y el ruido enseña a no leer.
 * El criterio largo se dice en el primero que ocurra; los siguientes sólo dicen lo propio de su momento.
 *
 * ⚠️ No frena nada, y si algo falla no estorba (sale 0 sin decir nada). Lo que frena son las compuertas y, al subir una
 * maqueta sin ficha ni revisión, `frena-maqueta.js` (`[EA.2.11]`).
 * ⚠️ El repo es público: aquí no van cifras del negocio ni enlaces privados.
 * La prueba negativa: `npm run hooks:recuerda-diseno:self`.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

/** ¿El archivo es parte de una pantalla? Un `.spec.ts` no lo es: la expresión exige que TERMINE en `component.ts`. */
function esPantalla(ruta) {
  const r = String(ruta || '').replace(/\\/g, '/');
  if (/(^|\/)apps\/(view|vendor|portal|ruta)\/src\/.+\.(component\.ts|html|scss|css)$/.test(r)) return true;
  return /(^|\/)libs\/.+\.component\.ts$/.test(r);
}

/**
 * ¿La herramienta va a publicar algo que una persona va a mirar (un artefacto, una maqueta)? Leer uno no cuenta.
 *
 * ⚠️ Medido el 2026-12-31: Claude Code presenta TODAS las de artefactos con `tool_name: "Artifact"`, también las que
 * sólo leen. El nombre verdadero llega en `tool_input.mcp_call.tool_name`; en la nativa lo dice `action`. Filtrar por
 * `tool_name` avisaba al listar archivos y gastaba ahí el único aviso de la sesión.
 */
function esMaqueta(herramienta, datos) {
  const real = datos?.mcp_call?.tool_name || herramienta;
  if (real === 'Artifact') return !datos?.action || /^(publish|create|update|edit)/.test(datos.action);
  return /^(mcp__claude-artifacts__(create_from_type|publish_files|publish_version|edit_version)|mcp__stitch__(create_project|generate_screen_from_text|generate_variants|edit_screens))$/.test(String(real || ''));
}

/** Sin acentos y en minúsculas: Edgar escribe rápido, y «diseño» llega también como «disñeo» o «diseno». */
const llano = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * ¿El mensaje piensa en una interfaz? Basta UNA palabra que sólo se usa para eso (interfaz, maqueta, diseño de
 * pantalla…). «Pantalla», «botón» o «formulario» solos no bastan —se usan al reportar un dato o
 * un error—: piden además un verbo de construir o de juzgar. «Vista» y «tablero» no cuentan: aquí casi siempre son la
 * vista de la base y el tablero del PM. Lo pegado (`<pasted_content>`) y los avisos del
 * sistema no son lo que pidió la persona, así que no cuentan.
 *
 * Las palabras salen de medirlo contra los mensajes reales de 40 sesiones (2026-12-31), no de imaginarlas: la primera
 * versión callaba con «la inetrfaz sigue siendo complicada» y con «muéstrame cómo quedarían las pantallas».
 */
function piensaEnInterfaz(mensaje) {
  const t = llano(mensaje)
    .replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, ' ')
    .replace(/<(system-reminder|task-notification)[\s\S]*?<\/\1[^>]*>/g, ' ');
  if (/\b(i[a-z]{2,7}fa(z|ces|se)|maquetas?|mockups?|wireframes?|prototipos?|ux|frontend|redis(en|ne)\w*|dashboards?)\b/.test(t)) return true;
  if (/\bdis(en|ne)\w*\b/.test(t) && !/\bdis(en|ne)\w* (de |del )?(la |el |una |un )?(base|tabla|esquema|migracion|indice|consulta)\b/.test(t)) return true;
  const pieza = /\b(pantallas?|modulos? nuevos?|botones|boton|formularios?|paneles|panel|menu|dialogos?|artefactos?|reporte visual)\b/;
  const acto = /\b(arma\w*|crea\w*|haz\w*|hace\w*|haga\w*|genera\w*|construy\w*|agrega\w*|pon\w*|quita\w*|mejora\w*|corrige\w*|corregi\w*|simplifica\w*|acomoda\w*|cambia\w*|evalua\w*|audita\w*|revisa\w*|muestra\w*|muestrame|queda\w*|sigue con|necesito|quiero|falta\w*|se ve|no se entiende|fea|feo)\b/;
  return pieza.test(t) && acto.test(t);
}

/** El criterio, corto. Las cuatro preguntas son de estructura: ningún color contesta una. */
const CRITERIO =
  'CRITERIO DE INTERFAZ DEL REPO (una vez por sesión). Diseñar es estructura, no colores.\n' +
  'La persona no usa una pantalla: sigue un trabajo. Dibuja el RECORRIDO completo, no la pantalla suelta, y que cada paso conteste cuatro preguntas sin que nadie explique:\n' +
  '  1. ¿Qué acabo de hacer? Lo dice con sus datos (qué, a quién, cuánto), no «se guardó».\n' +
  '  2. ¿En qué va? El avance del documento, con sus folios, y cada folio se abre.\n' +
  '  3. ¿Qué sigue? Un solo botón principal que lleva al siguiente paso.\n' +
  '  4. ¿Cómo regreso? A lo que estaba haciendo, no a un menú.\n' +
  'Ejemplo: hice mi pedido → me dice qué compré y me propone ver mi requisición → ahí, ver mi orden de compra o hacer otro pedido.\n' +
  'ANTES de generar: recorre cómo se hace HOY ese trabajo (pantalla viva o código, y uso medido) y di en qué paso cae lo nuevo; una pantalla nueva justifica por qué no cabe en la que ya existe. Contesta por escrito la ficha de ocho preguntas (skill `diseno` §0b): qué ve y en qué orden, qué no ve, alcance, ligas, si le toca, quién sigue y cómo se entera, qué puede salir distinto, qué número va a mejorar. En lo mediano y lo grande, sin el «sí» de Edgar a la ficha no hay código.\n' +
  'MIDE EL VOLUMEN: pantallas de scroll, botones y cifras a la vista. La meta es que quepa en una pantalla. Lo seguro se resuelve solo y sólo se cuenta; cada corrección empieza por quitar algo.\n' +
  'NO PASA si: un número no cuadra con su lista · «no cargó» se ve igual que «no hay nada» · lo dudoso viene ya marcado · una respuesta no dice qué va a pasar · lo que sale distinto no tiene botón ni responsable · le falta un dato y se inventó en vez de decirlo.\n' +
  'ANTES de enseñarla: pásale SÓLO las capturas a un agente nuevo, sin explicarle, y que diga qué es, qué haría, qué no entiende, qué no cuadra y cuánto tiene que leer para terminar. Corrige eso primero. Di «Miré: …» y «No miré: …».\n' +
  'Carga la skill `diseno` y lee enteras docs/REGLAS_DE_INTERFAZ.md, docs/VOCABULARIO_DE_PANTALLA.md y docs/TIPOS_DE_PANTALLA.md. Para juzgar una que ya existe, la skill `auditoria-diseno`.';

const AL_DIBUJAR =
  'Vas a crear o cambiar algo que una persona va a mirar. Si es una maqueta de la suite, antes de subirla:\n' +
  '- La ficha de ocho preguntas está en un `ficha.md` junto a la maqueta, con su renglón «Revisión:»; sin eso no se sube. La maqueta recorre el trabajo de principio a fin, no una pantalla.\n' +
  '- Trae los casos que salen distinto: vacío, no cargó, no se guardó, detenido y llegó de menos o de más.\n' +
  '- Contaste su scroll, sus botones y sus cifras, y quitaste lo que no ayuda a decidir.\n' +
  '- Sumaste cada cifra contra su lista. Los datos inventados se declaran como inventados.\n' +
  '- Un agente nuevo vio sólo las capturas (skill `auditoria-diseno`) y ya corregiste lo que no entendió.\n' +
  'Si no es una interfaz (un documento, un reporte), ignora esto.';

const AL_TOCAR = (archivo) =>
  `Tocaste una pantalla (${archivo}):\n` +
  '- La pantalla tiene UN tipo (bandeja, lista, detalle, captura, catalogo, tablero o piso) y se arma con su anatomía.\n' +
  '- Un estado nuevo se recorre en TODA la pantalla: cada sección, la tira de cifras, los permisos y las listas que lo muestran.\n' +
  '- Cada texto que promete una consecuencia («se cuenta otra vez») se contrasta con el servidor antes de escribirlo.\n' +
  '- Un solo botón con el color de acción; nunca repetido en cada renglón. Botones de tres palabras o menos.\n' +
  '- Lo que el sistema ya sabe no se le pregunta ni se le hace descubrir a la persona. Toda cifra dice su universo y toda cantidad su unidad.\n' +
  '- Antes de commitear: la ficha de ocho preguntas (skill `diseno` §0b) sobre la pantalla ENTERA, y una auditoría de un agente nuevo (skill `auditoria-diseno`) sobre la pantalla entera, no el diff.';

/** La marca de «esto ya se le dijo a esta sesión». Sin `session_id` no hay marca: se avisa cada vez antes que nunca. */
function marcaDe(sessionId, que, dir = os.tmpdir()) {
  return sessionId ? path.join(dir, `claude-recuerda-diseno-${que}-${String(sessionId).replace(/[^\w-]/g, '')}`) : null;
}

/** `true` la primera vez que se pregunta por esa marca en la sesión; la deja puesta. */
function primeraVez(sessionId, que, dir) {
  const marca = marcaDe(sessionId, que, dir);
  if (!marca) return true;
  if (fs.existsSync(marca)) return false;
  fs.writeFileSync(marca, new Date().toISOString());
  return true;
}

/** La decisión entera, en un lugar, para que la prueba negativa ejerza la misma función. */
function decidir(entrada, dir = os.tmpdir()) {
  const evento = entrada?.hook_event_name || (entrada?.prompt !== undefined ? 'UserPromptSubmit' : 'PostToolUse');
  const archivo = entrada?.tool_input?.file_path || entrada?.tool_input?.path || '';
  let momento = null;
  let propio = '';
  if (evento === 'UserPromptSubmit') {
    if (piensaEnInterfaz(entrada?.prompt)) momento = 'pensar';
  } else if (evento === 'PreToolUse') {
    if (esMaqueta(entrada?.tool_name, entrada?.tool_input)) [momento, propio] = ['dibujar', AL_DIBUJAR];
  } else if (esPantalla(archivo)) {
    [momento, propio] = ['tocar', AL_TOCAR(String(archivo).replace(/\\/g, '/').replace(/^.*?(apps|libs)\//, '$1/'))];
  }
  if (!momento || !primeraVez(entrada?.session_id, momento, dir)) return null;
  const partes = [primeraVez(entrada?.session_id, 'criterio', dir) ? CRITERIO : '', propio].filter(Boolean);
  if (!partes.length) return null;
  return { hookSpecificOutput: { hookEventName: evento, additionalContext: partes.join('\n\n') } };
}

function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recuerda-diseno-'));
  const ui = 'C:\\repo\\apps\\view\\src\\app\\modules\\x\\pages\\y.component.ts';
  const post = (s, f) => ({ hook_event_name: 'PostToolUse', session_id: s, tool_name: 'Edit', tool_input: f ? { file_path: f } : {} });
  const pre = (s, h, datos = {}) => ({ hook_event_name: 'PreToolUse', session_id: s, tool_name: h, tool_input: datos });
  // la forma en que llegan de verdad las de artefactos: todas se llaman «Artifact»
  const art = (s, h, action) => pre(s, 'Artifact', { action, mcp_call: { tool_name: `mcp__claude-artifacts__${h}`, tool_input: {} } });
  const di = (s, p) => ({ hook_event_name: 'UserPromptSubmit', session_id: s, prompt: p });
  const L = /CRITERIO DE INTERFAZ/;
  // [nombre, entrada, ¿avisa?, ¿qué trae?, ¿qué NO trae?]
  const casos = [
    // tocar código
    ['pantalla, primera vez', post('s1', ui), true, /CRITERIO[\s\S]*Tocaste una pantalla[\s\S]*auditoria-diseno/],
    ['misma pantalla, misma sesión', post('s1', ui), false],
    ['otra sesión', post('s2', ui), true, L],
    ['plantilla html', post('s3', 'apps/vendor/src/app/a.component.html'), true, L],
    ['componente en libs', post('s4', 'libs/ui/src/lib/t.component.ts'), true, L],
    ['spec de pantalla', post('s5', 'apps/view/src/app/y.component.spec.ts'), false],
    ['servicio del backend', post('s6', 'libs/commercial/src/lib/x.service.ts'), false],
    ['un doc', post('s7', 'docs/REGLAS_DE_INTERFAZ.md'), false],
    ['sin archivo', post('s8'), false],
    // pensar: mensajes como los escribe una persona, con prisa y sin acentos
    ['pide una interfaz', di('p1', 'arma una interfaz para recibir compras'), true, L],
    ['segunda vez en la sesión', di('p1', 'ahora otra interfaz'), false],
    ['«disñeo» con el dedo corrido', di('p2', 'que mas nos falta para el disñeo de esto'), true, L],
    ['mejorar una pantalla', di('p3', 'mejora la pantalla de pagos, no se entiende'), true, L],
    ['pide una maqueta', di('p4', 'hazme la maqueta de bandeja'), true, L],
    ['botón que falta', di('p5', 'falta un boton para regresar a pedir'), true, L],
    ['«inetrfaz» con las letras cambiadas', di('p12', 'la inetrfaz sigue siendo complicada'), true, L],
    ['pide verla', di('p13', 'muéstrame cómo quedarían las pantallas de crédito'), true, L],
    ['pide un artefacto', di('p14', 'muestrame un artefacto de como quedaria'), true, L],
    ['reporta un dato, no un diseño', di('p6', 'cuantas ordenes hay abiertas en morelia'), false],
    ['nombra la pantalla sin pedirla', di('p7', 'el total de esa pantalla es de ayer?'), false],
    ['diseño de base de datos', di('p8', 'revisa el diseño de la tabla de pagos en postgres'), false],
    ['un prefacio no es una interfaz', di('p15', 'lee el prefacio y la interfecha del reporte'), false],
    ['migración y push', di('p9', 'aplica la migracion y haz push'), false],
    ['sólo lo pegado habla de interfaz', di('p10', 'guarda esto <pasted_content id="1">diseño de interfaces del ERP</pasted_content id="1"> en el tracker'), false],
    ['mensaje vacío', di('p11', ''), false],
    // dibujar
    ['crea un artefacto', pre('d1', 'mcp__claude-artifacts__create_from_type'), true, /CRITERIO[\s\S]*alguien|CRITERIO[\s\S]*una persona va a mirar/],
    ['actualiza el mismo', pre('d1', 'mcp__claude-artifacts__publish_files'), false],
    ['lee un artefacto', pre('d2', 'mcp__claude-artifacts__read_artifact'), false],
    ['forma real: leer', art('d4', 'get_artifact', 'read'), false],
    ['forma real: listar archivos', art('d4', 'list_files', 'read'), false],
    ['forma real: publicar, tras leer', art('d4', 'publish_files', 'publish'), true, /una persona va a mirar/],
    ['la nativa, al leer', pre('d5', 'Artifact', { action: 'read' }), false],
    ['la nativa, al publicar', pre('d5', 'Artifact', { file_path: 'x.html' }), true, L],
    ['corre un comando', pre('d3', 'Bash'), false],
    // la misma sesión pasa por los tres: el criterio largo se dice una vez, y cada momento dice lo suyo
    ['1º piensa', di('t1', 'diseña la interfaz de cobros'), true, L],
    ['2º dibuja, sin repetir', pre('t1', 'Artifact'), true, /una persona va a mirar/, L],
    ['3º toca, sin repetir', post('t1', ui), true, /Tocaste una pantalla/, L],
  ];
  let ok = true;
  for (const [nom, e, espera, trae, noTrae] of casos) {
    const r = decidir(e, dir);
    const texto = r ? r.hookSpecificOutput.additionalContext : '';
    const bien = !!r === espera && (!trae || trae.test(texto)) && (!noTrae || !noTrae.test(texto)) && (!r || r.hookSpecificOutput.hookEventName === e.hook_event_name);
    ok = ok && bien;
    console.log(`  ${bien ? '✔' : '✖'} ${nom.padEnd(34)} -> ${r ? 'avisa' : 'calla'}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(ok ? `\n  ✔ ${casos.length} casos: avisa al pensar, al dibujar y al tocar; una vez cada uno` : '\n  ✖ CONTROL fallido');
  process.exit(ok ? 0 : 1);
}

if (require.main === module) {
  if (process.argv.includes('--self-test')) selfTest();
  let crudo = '';
  process.stdin.on('data', (d) => (crudo += d));
  process.stdin.on('end', () => {
    try {
      const r = decidir(JSON.parse(crudo || '{}'));
      if (r) process.stdout.write(JSON.stringify(r));
    } catch {
      /* si no entiendo la entrada o no puedo escribir la marca, no estorbo */
    }
    process.exit(0);
  });
}

module.exports = { esPantalla, esMaqueta, piensaEnInterfaz, decidir };
