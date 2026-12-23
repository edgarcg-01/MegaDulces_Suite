// database/importers/checadores/agente/config.js
//
// Fase RH · [RH.1.3] — la configuración del lector de relojes, desde el ENTORNO (secreto de k8s,
// como los demás carriles de `ingesta`). Aparte de `index.js` para poder probarla sin cargar el
// protocolo de los relojes ni la cola SQLite.
//
//   HR_AGENT_API_URL       la entrada compatible de la Suite, p. ej.
//                          http://api:10000/api/hr/attendance/ingest/mt   (dentro del clúster)
//   HR_INGEST_KEY          la misma llave que la API (`HR_INGEST_KEY`): viaja en X-Agente-Token
//   HR_AGENT_DATA_DIR      volumen persistente: cola.db + padron.json
//   HR_AGENT_SITE          opcional: acota el padrón a un sitio de checado
//   HR_AGENT_SERIES        opcional: series separadas por coma (qué relojes le tocan a ESTA copia)
//   HR_AGENT_BACKFILL_MIN · HR_AGENT_PADRON_MIN · HR_AGENT_VIGILANCIA_MIN   (opcionales)
//   HR_AGENT_CORREGIR_HORA opcional: «0» apaga que el vigía le corrija la hora a los relojes ([RH.26.3])
//   HR_AGENT_RELEER_DESDE  opcional: «reloj=AAAA-MM-DD,…» — la primera lectura completa de ESE reloj tras arrancar
//                          manda desde esa fecha y no sólo desde su marca de agua ([RH.31.10]). «reloj» es su serie,
//                          su IP o su alias. Un renglón mal escrito se ignora (no tumba al lector).
//   HR_AGENT_PISO_DIAS     opcional (default 7): cada lectura completa manda AL MENOS los últimos N días, aunque la
//                          marca de agua vaya adelante ([RH.31.11]). Lo ya encolado no se repite. «0» lo apaga.

const path = require('path');

/**
 * `[RH.31.10]` «192.168.10.2=2026-12-14,ABC123=2026-12-10» → { '192.168.10.2': '2026-12-14 00:00:00', … }.
 * Lo que no tenga la forma reloj=AAAA-MM-DD (fecha real) se ignora: un error de dedo no puede dejar sin lector a
 * los demás relojes. El formato del valor es el de la marca de agua de la cola, para compararse con ella como texto.
 */
function releerDesdeDelEntorno(texto) {
  const out = {};
  for (const par of String(texto || '').split(',')) {
    const m = /^\s*([^=\s]+)\s*=\s*(\d{4})-(\d{2})-(\d{2})\s*$/.exec(par);
    if (!m) continue;
    const [, reloj, a, mes, d] = m;
    const f = new Date(Number(a), Number(mes) - 1, Number(d));
    if (f.getFullYear() !== Number(a) || f.getMonth() !== Number(mes) - 1 || f.getDate() !== Number(d)) continue;
    out[reloj] = `${a}-${mes}-${d} 00:00:00`;
  }
  return out;
}

/** Lee y valida la configuración. Lanza con el nombre de lo que falta: nunca arranca a medias. */
function configDelEntorno(env = process.env, base = __dirname) {
  const apiUrl = String(env.HR_AGENT_API_URL || '').trim().replace(/\/+$/, '');
  const token = String(env.HR_INGEST_KEY || '').trim();
  const faltan = [!apiUrl && 'HR_AGENT_API_URL', !token && 'HR_INGEST_KEY'].filter(Boolean);
  if (faltan.length) throw new Error(`Faltan ${faltan.join(' y ')} en el entorno.`);
  if (!/^https?:\/\//.test(apiUrl)) throw new Error(`HR_AGENT_API_URL debe empezar con http:// o https:// (llegó «${apiUrl}»).`);
  const dir = String(env.HR_AGENT_DATA_DIR || path.join(base, '.datos')).trim();
  const series = String(env.HR_AGENT_SERIES || '').split(',').map((x) => x.trim()).filter(Boolean);
  const num = (k, def) => {
    const v = Number(env[k]);
    return Number.isFinite(v) && v > 0 ? v : def;
  };
  return {
    apiUrl, token, dir,
    colaDb: path.join(dir, 'cola.db'),
    padronJson: path.join(dir, 'padron.json'),
    sucursalId: String(env.HR_AGENT_SITE || '').trim(),
    relojes: series,
    intervalos: {
      backfillMin: num('HR_AGENT_BACKFILL_MIN', 60),     // NO 5: bajar el log completo de 12 relojes no cierra en 5 min
      keepaliveSeg: 45,                                  // los ZK cierran la sesión inactiva
      agrupaSeg: 5,                                      // espera antes de mandar, para agrupar el cambio de turno
      padronMin: num('HR_AGENT_PADRON_MIN', 30),         // SIN USO desde [RH.1.3] (11-nov): el padrón se relee por aviso de la Suite (avisos.js)
      vigilanciaMin: num('HR_AGENT_VIGILANCIA_MIN', 30), // sin que la API acepte NADA en este rato, se sale (k8s lo levanta)
      // [RH.1.3] El reloj avisa cada checada (11-nov: probado en CEZU y 3266). HR_AGENT_AVISOS=0 vuelve al vigía de antes.
      avisos: String(env.HR_AGENT_AVISOS ?? '').trim() !== '0',
      // [RH.26.3] El vigía le pone la hora del servidor al reloj que va más de 2 min corrido. HR_AGENT_CORREGIR_HORA=0 lo apaga.
      corregirHora: String(env.HR_AGENT_CORREGIR_HORA ?? '').trim() !== '0',
      // [RH.31.10] Una relectura más larga, por reloj, para recuperar lo que una caída larga dejó fuera de la ventana.
      releerDesde: releerDesdeDelEntorno(env.HR_AGENT_RELEER_DESDE),
      // [RH.31.11] El piso fijo: cada lectura completa repone sola lo que falte de los últimos N días (default 7).
      pisoDias: String(env.HR_AGENT_PISO_DIAS ?? '').trim() === '0' ? 0 : num('HR_AGENT_PISO_DIAS', 7),
    },
  };
}

module.exports = { configDelEntorno, releerDesdeDelEntorno };
