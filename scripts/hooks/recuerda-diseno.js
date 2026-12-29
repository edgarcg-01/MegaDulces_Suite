#!/usr/bin/env node
/**
 * Hook PostToolUse — `[EA.2.9]` la primera vez que una sesión toca una PANTALLA, le recuerda el criterio de
 * diseño del repo, sin que nadie tenga que acordarse de pedírselo.
 *
 * ⭐ POR QUÉ EXISTE (2026-12-07, pedido de Edgar: «necesito que cada sesión se dé cuenta de esto»). El criterio
 * ya estaba escrito: la hoja corta, el vocabulario, los tipos de pantalla y las skills `diseno` y
 * `auditoria-diseno`. Aun así, la sesión del inventario 13+13 escribió su ficha, pasó todas sus compuertas y
 * llegó con tres afirmaciones falsas en pantalla. Las encontró un agente con ojos nuevos que recorrió la
 * pantalla entera. Una regla que sólo vive en la prosa depende de que alguien la lea; ésta se le pone enfrente
 * a la sesión en el momento en que toca el archivo.
 *
 * Lo que hace: si el archivo editado es de una pantalla (componente, plantilla o estilos de `apps/` o un
 * componente de `libs/`), devuelve `additionalContext` con la lista corta. **Una vez por sesión**: repetirla
 * en cada edición sería ruido, y el ruido enseña a no leer.
 *
 * ⚠️ No frena nada, y si algo falla no estorba (sale 0 sin decir nada). Lo que frena son las compuertas.
 * La prueba negativa: `node scripts/hooks/recuerda-diseno.js --self-test`.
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

const TEXTO = (archivo) =>
  `Tocaste una pantalla (${archivo}). Criterio de diseño del repo, una vez por sesión:\n` +
  '- Carga la skill `diseno` y lee ENTERAS docs/REGLAS_DE_INTERFAZ.md, docs/VOCABULARIO_DE_PANTALLA.md y docs/TIPOS_DE_PANTALLA.md.\n' +
  '- La pantalla tiene UN tipo (bandeja, lista, detalle, captura, catalogo, tablero o piso) y se arma con su anatomía.\n' +
  '- Un estado nuevo se recorre en TODA la pantalla: cada sección, la tira de cifras, los permisos y las listas que lo muestran.\n' +
  '- Cada texto que promete una consecuencia («se cuenta otra vez») se contrasta con el servidor antes de escribirlo.\n' +
  '- Un solo botón con el color de acción; nunca repetido en cada renglón. Botones de tres palabras o menos.\n' +
  '- Lo que el sistema ya sabe no se le pregunta ni se le hace descubrir a la persona. Toda cifra dice su universo y toda cantidad su unidad.\n' +
  '- Antes de commitear: la ficha de cinco preguntas sobre la pantalla ENTERA, y una auditoría de un agente nuevo (skill `auditoria-diseno`) sobre la pantalla entera, no el diff.';

/** La marca de «ya se le dijo a esta sesión». Sin `session_id` no hay marca: se avisa cada vez antes que nunca. */
function marcaDe(sessionId, dir = os.tmpdir()) {
  return sessionId ? path.join(dir, `claude-recuerda-diseno-${String(sessionId).replace(/[^\w-]/g, '')}`) : null;
}

/** La decisión entera, en un lugar, para que la prueba negativa ejerza la misma función. */
function decidir(entrada, dir = os.tmpdir()) {
  const archivo = entrada?.tool_input?.file_path || entrada?.tool_input?.path || '';
  if (!esPantalla(archivo)) return null;
  const marca = marcaDe(entrada?.session_id, dir);
  if (marca && fs.existsSync(marca)) return null;
  if (marca) fs.writeFileSync(marca, new Date().toISOString());
  const corto = String(archivo).replace(/\\/g, '/').replace(/^.*?(apps|libs)\//, '$1/');
  return {
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: TEXTO(corto) },
  };
}

function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recuerda-diseno-'));
  const ui = 'C:\\repo\\apps\\view\\src\\app\\modules\\x\\pages\\y.component.ts';
  const casos = [
    ['pantalla, primera vez', { session_id: 's1', tool_input: { file_path: ui } }, true],
    ['misma pantalla, misma sesión', { session_id: 's1', tool_input: { file_path: ui } }, false],
    ['otra sesión', { session_id: 's2', tool_input: { file_path: ui } }, true],
    ['plantilla html', { session_id: 's3', tool_input: { file_path: 'apps/vendor/src/app/a.component.html' } }, true],
    ['componente en libs', { session_id: 's4', tool_input: { file_path: 'libs/ui/src/lib/t.component.ts' } }, true],
    ['spec de pantalla', { session_id: 's5', tool_input: { file_path: 'apps/view/src/app/y.component.spec.ts' } }, false],
    ['servicio del backend', { session_id: 's6', tool_input: { file_path: 'libs/commercial/src/lib/x.service.ts' } }, false],
    ['un doc', { session_id: 's7', tool_input: { file_path: 'docs/REGLAS_DE_INTERFAZ.md' } }, false],
    ['sin archivo', { session_id: 's8', tool_input: {} }, false],
  ];
  let ok = true;
  for (const [nom, e, espera] of casos) {
    const r = decidir(e, dir);
    const dio = !!r;
    const bien = dio === espera && (!r || /auditoria-diseno/.test(r.hookSpecificOutput.additionalContext));
    ok = ok && bien;
    console.log(`  ${bien ? '✔' : '✖'} ${nom.padEnd(30)} -> ${dio ? 'avisa' : 'calla'}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(ok ? '\n  ✔ avisa una vez por sesión y sólo en pantallas' : '\n  ✖ CONTROL fallido');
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

module.exports = { esPantalla, decidir };
