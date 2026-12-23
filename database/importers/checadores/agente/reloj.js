// api/agente/reloj.js
//
// EL CICLO DE VIDA DE UN RELOJ: descubrir → stream en vivo → backfill.
//
// ══ POR QUÉ HACEN FALTA LOS DOS, STREAM Y BACKFILL ══
//
// El stream (`getRealTimeLogs`) es lo que da el "en vivo": el reloj queda
// registrado para eventos y EMPUJA cada checada en el momento. Pero no es una
// fuente confiable por sí solo — si el agente estuvo caído media hora, esos
// eventos no se guardaron en ningún lado y se perdieron para siempre.
//
// El backfill es la red de seguridad: una lectura VERIFICADA del log completo.
// El protocolo ZK no permite pedir "solo lo nuevo", siempre se baja todo, y en
// 8-Esquinas eso son ~50 mil registros (≈2 MB). Por eso corre cada hora y no
// cada 5 minutos: intentarlo cada 5 min no cierra de forma confiable y lo único
// que se logra es encimar corridas.
//
// ══ UN RELOJ = UNA SESIÓN ══
//
// Los ZKTeco aceptan UNA SOLA sesión TCP en el 4370. El stream ocupa el socket.
// Para el backfill hay que DETENER el stream, hacer la lectura, y volver a
// levantarlo. Nunca los dos a la vez: si se intenta, el reloj deja de contestar
// y se ve exactamente igual que si estuviera apagado.

const { fmt, conectar, cerrar, leerVerificado, normalizarChecadas, normalizarUsuarios, motivo, serieCoincide } =
  require('./zk/lectura-verificada');
const { escucharAvisosDelReloj } = require('./zk/eventos');
const { leerUsuarios } = require('./zk/lector-zk');
const { descubrir } = require('./descubrir');
const { ErrorEnvio } = require('./enviar');
const { ejecutarComando } = require('./escritura');
const { leerHoraReloj, ponerHoraReloj, decidirAjusteHora, describirDesfase } = require('./zk/hora');

// Las órdenes (eliminar/renombrar) ya NO se preguntan cada minuto: la Suite AVISA (`avisos.js`, `[RH.1.3]`, 11-nov)
// y el reloj las atiende en cuanto su candado está libre (`pedirComandos` + `soltarCandado`). Al conectarse se
// atiende lo pendiente: lo que llegó mientras no había sesión no se pierde.

/** Tope para UN comando completo: leer padrón + escribir + releer. */
const LIMITE_ESCRITURA_MS = 3 * 60 * 1000;

const TAM_LOTE = 500;

/**
 * Al reenviar en un backfill, se retrocede un poco antes de la marca de agua.
 * Dos razones concretas: los relojes se corren de hora (se han visto minutos de
 * diferencia contra el servidor) y un evento del stream pudo llegar con la hora
 * del reloj ya movida. Reenviar de más es gratis —la API deduplica— y reenviar
 * de menos es un hueco que nadie va a notar.
 */
const MARGEN_MS = 36 * 60 * 60 * 1000;   // 36 h

/**
 * Tope para UN comando del reloj. Menos que `pollSeg` (30 s) a propósito: si el
 * vigía pudiera tardar más que su propio intervalo, las vueltas se encimarían.
 */
const LIMITE_COMANDO_MS = 15000;

/** Tope para el adiós cortés. Ver `soltarSocket`. */
const LIMITE_CIERRE_MS = 5000;

/**
 * Tope para abrir sesión. Más holgado que un comando suelto: `conectar` incluye
 * el TCP connect (que puede tardar lo suyo hasta un equipo apagado), el saludo y,
 * si el reloj lo pide, la autenticación.
 */
const LIMITE_CONEXION_MS = 45000;

/**
 * Tope para una lectura verificada completa. Muy holgado porque `leerVerificado`
 * reintenta por dentro y baja el log entero; lo que se corta con esto no es una
 * lectura lenta, es una colgada. Sigue muy por debajo de `backfillMin` (60 min),
 * así que nunca se encima con la siguiente vuelta.
 */
const LIMITE_BACKFILL_MS = 10 * 60 * 1000;

/**
 * Cada cuánto se le recuerda a la nube que este reloj sigue vivo. Por debajo de
 * los 10 min con los que el semáforo pone amarillo, para que un reloj sano se
 * vea verde de forma sostenida y el amarillo vuelva a ser una señal.
 */
const LATIDO_MS = 5 * 60 * 1000;

/**
 * `[RH.17.1]` Tope para leer SOLO la lista de usuarios (no el registro de checadas). Son 72 bytes por persona: unos
 * cientos de personas son decenas de KB, nada contra los ~2 MB del registro completo.
 */
const LIMITE_USUARIOS_MS = 60 * 1000;

/** `[RH.17.1]` Si la lista no se pudo leer o mandar, se vuelve a intentar hasta pasado esto (no en cada vuelta del vigía). */
const REINTENTO_USUARIOS_MS = 5 * 60 * 1000;

/**
 * `[RH.30.2]` Cada cuánto se relee la lista aunque el conteo no se mueva: ponerle el nombre a quien se registró con puro
 * número no cambia `userCounts`. Sólo se MANDA si algo cambió.
 */
const LISTA_CADA_MS = 10 * 60 * 1000;

/**
 * `[RH.30.2]` Tope de la espera cuando el reloj no contesta la lista. Cada lectura fallida tira la sesión, así que un
 * reloj que nunca la conteste no puede perder su conexión cada 5 min por una revisión: la espera se duplica hasta aquí.
 */
const REINTENTO_USUARIOS_MAX_MS = 60 * 60 * 1000;

/** `[RH.30.2]` La lista como texto comparable, sin importar el orden en que la dé el reloj. */
const huellaDe = (usuarios) => JSON.stringify(usuarios.map((u) => [u.codigo, u.nombre]).sort());

/**
 * `[RH.26.3]` Cada cuánto el vigía le pregunta la hora al reloj (y se la corrige si va corrida). Los dos saltos de
 * Zamora Catedral fueron de noche: con 10 min, una fecha perdida a medianoche está bien antes de que abra la tienda.
 */
const HORA_CADA_MS = 10 * 60 * 1000;
// `[RH.31.1]` Entre dos relecturas por una caída, al menos esto: una relectura suelta la sesión, y en un cambio de turno
// releer en cuanto vuelve dejaría al reloj leyéndose sin parar y sin avisos en vivo.
const PAUSA_RELECTURA_MS = 2 * 60 * 1000;
// `[RH.31.3]` Rechazos seguidos del MISMO lote (con la API sana) antes de partirlo para aislar el renglón malo.
const RECHAZOS_PARA_AISLAR = 3;
// `[RH.31.3]` Una checada que espera envío más que esto ya no es «en camino»: el latido lo dice como error.
const COLA_ATRASADA_MS = 15 * 60 * 1000;

/**
 * ══ POR QUÉ TODO COMANDO AL RELOJ LLEVA TOPE DE TIEMPO ══
 *
 * node-zklib promete un timeout y NO lo cumple. `zklibtcp.writeMessage` arma su
 * temporizador DENTRO del callback de `socket.write` (zklibtcp.js:96):
 *
 *     this.socket.write(msg, null, async (err) => {
 *       if (err) { reject(err) }
 *       else if (this.timeout) { timer = await setTimeout(...) }
 *     });
 *
 * Cuando el socket queda medio abierto —el otro extremo dejó de contestar pero
 * nunca mandó FIN ni RST, que es lo que pasa al caerse el enlace de una plaza—
 * ese callback no corre nunca: el temporizador no se arma y la promesa NUNCA se
 * resuelve. Y `createSocket` llama a `socket.setTimeout()` sin poner escucha del
 * evento 'timeout' (zklibtcp.js:44), así que Node tampoco destruye el socket.
 *
 * Eso costó cuatro relojes mudos el 24/08/2026 (CEDIS, 192.168.0.196 y
 * Oficinas·comida a las 19:12; 8-Esquinas a las 20:03). El vigía se quedó en el
 * `await`, `fallosKeepalive` no subió, no hubo reconexión y no salió latido. El
 * proceso seguía vivo y los otros seis relojes trabajando, así que ni el
 * servicio ni el log delataban nada: el portal simplemente los dio por mudos 18
 * horas después.
 *
 * `Promise.race` NO cancela a la perdedora: el `await` original sigue colgado y
 * el socket sigue inservible. Por eso quien atrapa el vencimiento tiene que
 * destruir el socket (`destruirSocket`), o el siguiente comando se cuelga igual.
 */
function conLimite(promesa, ms, queEs) {
  // La promesa colgada rechaza tarde —al destruirse el socket— y para entonces
  // ya nadie la escucha. Sin este catch, cada vencimiento dejaría una
  // `unhandledRejection` en el log.
  promesa.catch(() => undefined);
  let t;
  return Promise.race([
    promesa,
    new Promise((_, rechaza) => {
      t = setTimeout(() => rechaza(new Error(`${queEs} no contestó en ${Math.round(ms / 1000)} s`)), ms);
    }),
  ]).finally(() => clearTimeout(t));
}

/**
 * Cierre a la mala. `cerrar()` es cortés: le manda CMD_EXIT al reloj, y ese
 * comando viaja por el MISMO socket que puede estar colgado. Cuando el socket ya
 * no contesta, lo único que sirve es tirarlo.
 */
/**
 * `[RH.31.5]` Hasta dónde sube la marca de agua con un lote: la checada más nueva que sea POSIBLE (desde 2001 y no más
 * de un día adelante). Antes era la última del lote tal cual: una sola checada fechada en 2099 dejaba la marca en el
 * futuro, y desde ahí todo backfill filtraba lo de verdad (marca − 36 h) y no mandaba nada. Null = no la mueve.
 */
function marcaDelLote(filas, ahora = Date.now()) {
  const tope = fmt(new Date(ahora + 24 * 60 * 60 * 1000)).fechaHora;
  const posibles = filas.map((f) => f.fechaHora).filter((f) => f >= '2001-01-01' && f <= tope).sort();
  return posibles.length ? posibles[posibles.length - 1] : null;
}

function destruirSocket(zk) {
  try { if (zk && zk.zklibTcp && zk.zklibTcp.socket) zk.zklibTcp.socket.destroy(); }
  catch { /* ya no estaba */ }
}

class RelojJob {
  constructor(reloj, deps) {
    this.reloj = { ...reloj };            // { serie, ip, puerto, commKey, sucursalId, alias }
    this.cola = deps.cola;
    this.enviador = deps.enviador;
    this.intervalos = deps.intervalos;
    this.log = (m) => deps.log(`[${this.etiqueta}] ${m}`);

    this.zk = null;
    this.corriendo = false;
    this.ocupado = false;                 // mutex: stream y backfill no conviven
    this.vigilando = false;               // una vuelta del vigía a la vez
    this.fallosKeepalive = 0;
    this.timers = {};
    this.ultimoError = null;
    this.infoReloj = null;
    // `[RH.26.3]` La hora del equipo, revisada y corregida por el vigía. Ver `revisarHora`.
    this.horaNoAntesDe = 0;               // la primera vuelta del vigía la revisa: recién conectado es cuando más importa
    // `[RH.17.1]` La lista de usuarios (nombres) a la Suite en cuanto cambia. Ver `refrescarUsuarios`.
    this.usuariosVistos = null;           // userCounts que ya se mandó (o con el que se abrió la sesión)
    this.codigosConocidos = null;         // números que venían en la última lista mandada; null = aún no se manda
    this.codigosSinLista = new Set();     // números que avisaron checada y no estaban en la lista
    this.usuariosEnEspera = false;
    this.usuariosNoAntesDe = 0;
    // `[RH.30.2]` La revisión de la lista: se enciende al abrir sesión (`reconectar`) y luego va cada `LISTA_CADA_MS`.
    this.listaNoAntesDe = Infinity;
    this.huellaLista = null;              // la última lista que la Suite recibió; null = ninguna desde que arrancó
    this.listaRecienMandada = false;      // `[RH.30.8]` el backfill acaba de mandar la lista: la reconexión que sigue no la relee
    this.fallosLista = 0;
    // `[RH.31.1]` Lo checado con la sesión caída: la marca de agua que había al caer, hasta que una relectura lo encola.
    this.releerDesde = null;
    // `[RH.31.10]` Pedido a mano por el entorno (HR_AGENT_RELEER_DESDE): la primera lectura completa manda desde esa
    // fecha. Caso: PH perdió del 15 al 19-dic por un cable, y al volver la marca ya iba en el 21 (ventana de 36 h).
    // Usa el mismo carril que una caída: se borra en cuanto lo leído llegó a la cola. Reenviar de más no duplica.
    const pedido = this.intervalos?.releerDesde || {};
    const desdePedido = pedido[this.reloj.serie] || pedido[this.reloj.ip] || pedido[this.reloj.alias] || null;
    if (desdePedido) {
      this.releerDesde = desdePedido;
      this.log(`relectura pedida: la primera lectura completa manda desde ${desdePedido}`);
    }
    this.ultimoBackfillEn = 0;
    // `[RH.31.4]` La lectura inicial (al arrancar el proceso): ¿ya tocaba? ¿ya salió bien?
    this.backfillInicialPedido = false;
    this.backfillInicialHecho = false;
  }

  get etiqueta() { return this.reloj.alias || this.reloj.sucursalId || this.reloj.serie; }

  // ── Arranque / paro ──────────────────────────────────────────────
  async arrancar(retrasoBackfillMs = 0) {
    this.corriendo = true;
    await this.reconectar('arranque');
    // Los backfills se escalonan: si los 8 relojes bajan su log completo al
    // mismo tiempo, se saturan la red de la plaza y el enlace de salida.
    this.timers.backfill = setTimeout(() => {
      this.backfillInicialPedido = true;
      this.backfill().catch((e) => this.log(`backfill: ${motivo(e)}`));
      // `[RH.1.3]` La relectura de cada hora sólo para el reloj que NO avisa: el que avisa tiene al árbitro del vigía
      // (relee sólo si registró más checadas de las que avisó). Deuda con nombre para los que no avisan.
      this.timers.backfillRepe = setInterval(() => {
        // `[RH.31.4]` Hasta que la lectura inicial salga bien, también en los que avisan: si el reloj no contestaba al
        // arrancar, antes nunca se volvía a intentar y lo checado antes del arranque no llegaba.
        if (this.soltarAvisos && this.backfillInicialHecho) return;
        this.backfill().catch((e) => this.log(`backfill: ${motivo(e)}`));
      }, this.intervalos.backfillMin * 60000);
    }, retrasoBackfillMs);
  }

  // ── Comandos hacia el reloj (eliminar / renombrar usuarios) ─────────
  //
  // Van por la MISMA sesión del vigía y con el MISMO candado (`ocupado`): un ZK
  // acepta una sola sesión, y un comando encimado con una lectura es lo que lo
  // deja mudo. Si el candado está tomado (backfill en curso) se espera a la
  // siguiente vuelta; el comando no se pierde, sigue pendiente en la API.
  /**
   * La Suite avisó que hay una orden para este reloj (o el lector se puso al día). Se marca y se atiende ya si el
   * candado está libre; si no, la atiende quien lo suelte (`soltarCandado`). Ninguna orden espera a un reloj.
   */
  pedirComandos() {
    this.comandosEnEspera = true;
    this.atenderComandos().catch((e) => this.log(`comandos: ${motivo(e)}`));
  }

  /** Suelta el candado del reloj y, si una orden llegó mientras estaba tomado, la atiende enseguida. */
  soltarCandado() {
    this.ocupado = false;
    if (this.comandosEnEspera && this.corriendo) {
      setImmediate(() => this.atenderComandos().catch((e) => this.log(`comandos: ${motivo(e)}`)));
    }
  }

  async atenderComandos() {
    if (!this.corriendo || !this.zk || this.ocupado) return;   // la marca queda: la atiende quien suelte el candado
    this.comandosEnEspera = false;
    const pendientes = await this.enviador.comandosPendientes(this.reloj.serie);
    if (!pendientes.length) return;
    if (!this.zk || this.ocupado) { this.comandosEnEspera = true; return; }   // se tomó el candado mientras se preguntaba

    this.ocupado = true;
    let sesionRota = false;
    try {
      for (const cmd of pendientes) {
        let resultado;
        try {
          resultado = await conLimite(
            ejecutarComando(this.zk, cmd, (m) => this.log(m)), LIMITE_ESCRITURA_MS, `el comando ${cmd.tipo}`);
        } catch (e) {
          // Error de sesión (timeout, socket caído): se reporta, se tira la
          // sesión y se reconecta. El comando vuelve a pendiente en la API.
          resultado = { estado: 'error', detalle: `sesión con el reloj: ${motivo(e)}` };
          sesionRota = true;
        }
        this.log(`${resultado.estado === 'hecho' ? '✏️' : '⚠'} ${cmd.tipo} #${cmd.empleadoCodigo}: ${resultado.detalle}`);
        try { await this.enviador.reportarComando(cmd.id, resultado); }
        catch (e) { this.log(`no se pudo reportar el comando ${cmd.id}: ${motivo(e)}`); }
        if (sesionRota) break;
      }
    } finally {
      if (sesionRota) destruirSocket(this.zk);
      this.soltarCandado();
    }
    if (sesionRota && this.corriendo) await this.reconectar('después de un comando');
  }

  async detener() {
    this.corriendo = false;
    for (const t of Object.values(this.timers)) { clearTimeout(t); clearInterval(t); }
    this.timers = {};
    await this.soltarSocket();
  }

  /** `[RH.1.3]` Una checada que el reloj avisó: a la cola ya (`origen = 'aviso'`), sin releer nada. */
  alChecada(c) {
    if (this.primerAviso) { this.primerAviso = false; this.log('📣 el reloj avisa cada checada (sin releer su memoria)'); }
    this.avisosSinCuadrar = (this.avisosSinCuadrar || 0) + 1;
    const filas = normalizarChecadas([c]);
    // `[RH.17.1]` El aviso trae el número, no el nombre. Un número que no venía en la última lista (o si aún no se
    // manda ninguna) pide la lista en la siguiente vuelta del vigía: el aviso llega por el mismo socket, y leer aquí
    // encimaría dos comandos en un reloj que sólo acepta uno a la vez.
    for (const f of filas) {
      if ((!this.codigosConocidos || !this.codigosConocidos.has(f.codigo)) && !this.codigosSinLista.has(f.codigo)) {
        this.codigosSinLista.add(f.codigo);
        this.usuariosEnEspera = true;
      }
    }
    const encoladas = this.cola.encolar(this.reloj.serie, filas, 'aviso');
    if (encoladas) this.programarEnvio();
  }

  /** `[RH.17.1]` Solo la lista de usuarios del reloj, por la sesión abierta. Aparte para poder simularla en la prueba. */
  leerListaUsuarios() {
    return leerUsuarios(this.zk);
  }

  /** `[RH.26.3]` La hora del equipo, por la sesión abierta. Aparte (como la lista) para poder simularla en la prueba. */
  leerHoraDelReloj() {
    return leerHoraReloj(this.zk);
  }

  /** `[RH.26.3]` Le pone `fecha` al equipo, por la sesión abierta. */
  ponerHoraDelReloj(fecha) {
    return ponerHoraReloj(this.zk, fecha);
  }

  /**
   * `[RH.26.3]` QUE LA FECHA DEL RELOJ SE ARREGLE SOLA. Cada `HORA_CADA_MS` el vigía le pregunta la hora al equipo; si
   * va más de 2 min corrida (`decidirAjusteHora`), le pone la del servidor y la RELEE: el log dice lo que el equipo
   * contesta después, no lo que se le mandó. Va con el candado `ocupado`, como los comandos: un ZK acepta un comando a
   * la vez. Lo que NO arregla: las checadas que ya se guardaron con la fecha corrida.
   *
   * Si no se pudo leer la hora, no se corrige a ciegas: se dice y se reintenta en la siguiente ventana. Sólo un tiempo
   * agotado tira la sesión (deja el socket inservible, igual que en el vigía); cualquier otro error se reporta y sigue.
   */
  async revisarHora() {
    if (!this.corriendo || !this.zk || this.ocupado || Date.now() < this.horaNoAntesDe) return;
    this.horaNoAntesDe = Date.now() + HORA_CADA_MS;
    this.ocupado = true;
    let sesionRota = false;
    try {
      const antes = await conLimite(this.leerHoraDelReloj(), LIMITE_COMANDO_MS, 'la hora del reloj');
      this.horaReloj = antes;
      const d = decidirAjusteHora(antes, new Date());
      if (d.accion === 'servidor_no_confiable') {
        this.log('⚠ la hora del SERVIDOR es anterior a dic-2026: no se le corrige la hora a ningún reloj hasta que se arregle');
        return;
      }
      if (d.accion !== 'corregir') return;
      if (this.intervalos.corregirHora === false) {
        this.log(`⚠ el reloj va ${describirDesfase(d.desfaseSeg)} y corregirlo está apagado (HR_AGENT_CORREGIR_HORA=0)`);
        return;
      }
      await conLimite(this.ponerHoraDelReloj(new Date()), LIMITE_COMANDO_MS, 'poner la hora');
      const despues = await conLimite(this.leerHoraDelReloj(), LIMITE_COMANDO_MS, 'releer la hora');
      this.horaReloj = despues;
      const d2 = decidirAjusteHora(despues, new Date());
      if (d2.accion === 'nada') {
        this.log(`🕒 hora corregida: el reloj iba ${describirDesfase(d.desfaseSeg)} ` +
          `(decía ${fmt(antes).fechaHora}; ahora dice ${fmt(despues).fechaHora})`);
      } else {
        this.log(`⚠ se le puso la hora al reloj y sigue ${d2.desfaseSeg == null ? 'sin poderse leer' : describirDesfase(d2.desfaseSeg)}: ` +
          'revisar el equipo (pila del reloj o su configuración)');
      }
    } catch (e) {
      sesionRota = /no contestó en/.test(motivo(e));
      this.log(`⚠ hora del reloj: ${motivo(e)}`);
    } finally {
      if (sesionRota) destruirSocket(this.zk);
      this.soltarCandado();
    }
    if (sesionRota && this.corriendo) await this.reconectar('después de revisar la hora');
  }

  /**
   * `[RH.17.1]` LOS NOMBRES, EN CUANTO CAMBIAN. Lee SOLO la lista de usuarios del reloj (no el registro de checadas) y
   * la manda a la Suite en un lote sin checadas; la API cambia «Empleado N» por el nombre real.
   *
   * Por qué hace falta: el aviso de cada checada trae el número, no el nombre, y la lista sólo viajaba con la lectura
   * completa. Desde `[RH.1.3]` los relojes que avisan ya no hacen la relectura de cada hora, así que la lista sólo salía
   * al arrancar el agente. Medido en prod el 19-nov-2026: la última lista de 9 de los 12 relojes era del 12-nov, y 11
   * personas que se dieron de alta después salían en /rh/asistencia como «Empleado 109».
   *
   * Va con el candado `ocupado`, igual que los comandos (que ya leen la lista por esta misma sesión). Si falla, no se
   * da por mandada: se reintenta pasados `REINTENTO_USUARIOS_MS`.
   *
   * `[RH.30.2]` `soloSiCambio` (la revisión al reconectar y cada 10 min): lee, y si es la misma lista que la Suite ya
   * recibió, no manda nada.
   */
  async refrescarUsuarios(porque, info, { soloSiCambio = false } = {}) {
    if (!this.corriendo || !this.zk || this.ocupado) return;   // queda en espera: la toma la siguiente vuelta
    this.ocupado = true;
    const pedidos = [...this.codigosSinLista];
    let usuarios = null;
    let sesionRota = false;
    try {
      usuarios = normalizarUsuarios(await conLimite(this.leerListaUsuarios(), LIMITE_USUARIOS_MS, 'la lista de usuarios'));
    } catch (e) {
      // Igual que en los comandos: un error a media lectura deja el socket inservible.
      sesionRota = true;
      const espera = Math.min(REINTENTO_USUARIOS_MS * 2 ** this.fallosLista, REINTENTO_USUARIOS_MAX_MS);
      this.fallosLista++;
      this.usuariosNoAntesDe = Date.now() + espera;
      this.log(`⚠ lista de usuarios (${porque}): ${motivo(e)} — se reintenta en ${espera / 60000} min`);
    } finally {
      if (sesionRota) destruirSocket(this.zk);
      this.soltarCandado();
    }
    if (sesionRota) {
      if (this.corriendo) await this.reconectar('después de leer la lista de usuarios');
      return;
    }

    this.fallosLista = 0;
    const huella = huellaDe(usuarios);
    const mandar = !soloSiCambio || huella !== this.huellaLista;
    try {
      if (mandar) {
        await this.enviador.enviarLote({
          serie: this.reloj.serie,
          ip: this.reloj.ip,
          origen: 'agente',
          infoReloj: { logCounts: info.logCounts, userCounts: info.userCounts },
          usuarios,
          checadas: [],
          completa: false,
        });
      }
    } catch (e) {
      // Un error que no se reintenta (409: reloj sin dar de alta) ya quedó archivado en la API; repetirlo cada 5 min
      // solo llenaría `ingest_batches`. Lo demás (red, 5xx, llave) se reintenta.
      if (!(e instanceof ErrorEnvio && !e.reintentable)) {
        this.usuariosEnEspera = true;
        this.usuariosNoAntesDe = Date.now() + REINTENTO_USUARIOS_MS;
        this.log(`⚠ no se pudo mandar la lista de usuarios (${porque}): ${motivo(e)} — se reintenta en ${REINTENTO_USUARIOS_MS / 60000} min`);
        return;
      }
      this.log(`⚠ lista de usuarios (${porque}): ${motivo(e)}`);
    }
    this.usuariosVistos = info.userCounts;
    this.huellaLista = huella;
    this.listaNoAntesDe = Date.now() + LISTA_CADA_MS;
    // Los números que pidieron la lista cuentan como conocidos aunque no vinieran en ella: así un número raro no
    // vuelve a pedirla en cada checada.
    this.codigosConocidos = new Set([...usuarios.map((u) => u.codigo), ...pedidos]);
    for (const c of pedidos) this.codigosSinLista.delete(c);
    this.usuariosEnEspera = this.codigosSinLista.size > 0;
    this.usuariosNoAntesDe = 0;
    if (mandar) this.log(`👤 lista de usuarios a la Suite (${porque}): ${usuarios.length}`);
  }

  async soltarSocket() {
    if (this.soltarAvisos) { this.soltarAvisos(); this.soltarAvisos = null; }
    const zk = this.zk;
    this.zk = null;
    if (!zk) return;
    // El adiós va por el socket que quizá esté colgado. Sin tope, SOLTAR el
    // socket colgaba a `reconectar()` con el mutex `ocupado` tomado — y el reloj
    // quedaba mudo exactamente por la razón que se estaba tratando de arreglar.
    try {
      await conLimite(cerrar(zk), LIMITE_CIERRE_MS, 'el cierre de sesión');
    } catch (e) {
      this.log(`cierre forzado: ${motivo(e)}`);
    } finally {
      destruirSocket(zk);
    }
  }

  // ── Conexión + stream en vivo ────────────────────────────────────
  async reconectar(porque) {
    if (!this.corriendo) return;
    if (this.ocupado) return;
    this.ocupado = true;
    try {
      await this.soltarSocket();
      clearInterval(this.timers.keepalive);

      // Descubrimiento por serie: si la IP cambió, aquí se reencuentra.
      let ubicacion;
      try {
        ubicacion = await descubrir(this.reloj, (m) => this.log(m.trim()));
      } catch (e) {
        this.ultimoError = motivo(e);
        this.log(`❌ ${this.ultimoError}`);
        await this.enviador.latido(this.reloj.serie, { ip: this.reloj.ip, error: this.ultimoError });
        this.programarReintento();
        return;
      }
      if (ubicacion.cambio) this.reloj.ip = ubicacion.ip;

      // El tope va por fuera igual que en el vigía: el saludo también viaja por
      // `writeMessage`, y `timeoutMs` es la promesa incumplida de node-zklib.
      // Un `conectar` colgado aquí deja tomado el mutex `ocupado` para siempre,
      // que es peor que un vigía colgado: ya ni el reintento vuelve a entrar.
      const conexion = conectar(this.reloj.ip, {
        puerto: this.reloj.puerto, commKey: this.reloj.commKey, timeoutMs: 20000,
      });
      try {
        this.zk = await conLimite(conexion, LIMITE_CONEXION_MS, 'el saludo al reloj');
      } catch (e) {
        // ══ EL DESTRUCTOR VA SOLO EN EL CAMINO DE FALLO ══════════════
        //
        // Si el saludo vence, la conexión todavía puede completarse DESPUÉS y
        // dejar una sesión abierta contra el equipo. Un ZK acepta UNA sola, así
        // que ese socket huérfano nos cerraría la puerta a nosotros mismos.
        //
        // La versión anterior enganchaba aquí un `.then` que comparaba
        // `this.zk !== zk` para decidir si tirarlo, y estaba MAL: ese handler se
        // encola antes que la reanudación del `await`, así que corría cuando
        // `this.zk` todavía era null y daba "no es la mía" SIEMPRE. Resultado:
        // destruía la sesión que se acababa de abrir bien. El 27/08/2026 eso
        // tenía a los doce relojes reconectando ~1,000 veces al día y el camino
        // en vivo MUERTO —cero detecciones del vigía en toda la jornada—; la
        // asistencia solo entraba por el backfill horario y la pantalla iba
        // hasta una hora atrás. Verde en el semáforo, y atrasada.
        //
        // Colgarlo del `catch` quita el problema de raíz: aquí solo se llega
        // cuando de verdad no nos quedamos con la sesión.
        conexion.then((tardio) => destruirSocket(tardio), () => undefined);
        throw e;
      }

      try {
        this.infoReloj = await conLimite(this.zk.getInfo(), LIMITE_COMANDO_MS, 'getInfo de arranque');
        // Punto de partida del detector: cada checada nueva hace crecer este número y eso es lo que dispara la lectura.
        // Al ARRANCAR el proceso, lo que el reloj tiene se da por visto: lo anterior lo recupera el backfill inicial.
        //
        // `[RH.31.1]` Al RECONECTAR, NO. Antes se pisaba con el conteo de ahora, y lo que se checó con la sesión caída
        // quedaba «visto» sin haberse leído nunca: el árbitro ya no lo veía subir y la relectura horaria se salta en
        // los relojes que avisan. Así se perdieron la tarde del 15-dic y dos huecos del 16 en PH (medido en prod el
        // 17-dic: 48 checadas contra 110-150 de un día normal). Ahora se conserva el conteo de antes de la caída:
        // el vigía ve la diferencia y relee la memoria desde la marca que había al caer (`releerDesde`).
        if (this.infoReloj && Number.isFinite(this.infoReloj.logCounts)) {
          const ahora = this.infoReloj.logCounts;
          const antes = this.conteoVisto;
          if (antes == null) {
            this.conteoVisto = ahora;
          } else if (ahora < antes) {
            // La memoria del reloj se vació (o se cambió el equipo): contar desde aquí, o el árbitro queda ciego.
            this.log(`⚠ el reloj tiene ${ahora} checadas y ya se habían visto ${antes}: ¿le vaciaron la memoria? Se cuenta desde aquí.`);
            this.conteoVisto = ahora;
          } else if (ahora > antes) {
            this.releerDesde = this.releerDesde || this.cola.marca(this.reloj.serie)?.ultima_fecha_hora || null;
            this.log(`⚠ con la sesión caída el reloj registró ${ahora - antes} checada(s): se van a releer de su memoria.`);
          }
        }
        // `[RH.17.1]` Igual con los usuarios: lo que cambie desde aquí, el vigía lo manda. Lo que cambió con la sesión
        // caída lo cubre la revisión de la lista que se enciende abajo (`[RH.30.2]`).
        if (this.infoReloj && Number.isFinite(this.infoReloj.userCounts)) {
          this.usuariosVistos = this.infoReloj.userCounts;
        }
      } catch { this.infoReloj = null; }
      // `[RH.30.2]` Con sesión nueva, la primera vuelta del vigía relee la lista: quien se registró con la sesión caída
      // ya venía contado arriba, y antes no llegaba a la Suite hasta que checaba.
      // `[RH.30.8]` Salvo que el backfill la acabe de mandar: releerla sería otro minuto con el reloj ocupado, para nada.
      if (this.listaRecienMandada) this.listaRecienMandada = false;
      else this.listaNoAntesDe = 0;

      this.fallosKeepalive = 0;
      this.ultimoError = null;
      // `[RH.31.4]` La lectura inicial ya tocaba y no salió (el reloj no contestaba): en cuanto vuelve la sesión, se
      // reintenta — con pausa, para no encadenar lecturas que fallan.
      if (this.backfillInicialPedido && !this.backfillInicialHecho && Date.now() - (this.ultimoBackfillEn || 0) >= PAUSA_RELECTURA_MS) {
        setImmediate(() => this.backfill('lectura inicial pendiente').catch((e) => this.log(`backfill: ${motivo(e)}`)));
      }
      this.log(`🟢 vigilando ${this.reloj.ip} (${porque})`);
      // Con sesión nueva se atiende lo que haya pendiente (lo que llegó mientras no había): lo hace `soltarCandado`.
      this.comandosEnEspera = true;
      await this.enviador.latido(this.reloj.serie, {
        ip: this.reloj.ip,
        infoReloj: this.infoReloj ? { logCounts: this.infoReloj.logCounts, userCounts: this.infoReloj.userCounts } : undefined,
      });

      // `[RH.1.3]` El reloj AVISA cada checada por esta misma sesión (medido el 11-nov: CEZU y 3266 sí). Lo avisado
      // entra a la cola en el momento; el vigía queda como pulso de la sesión y ÁRBITRO (ver `vigilar`).
      if (this.intervalos.avisos !== false) {
        this.avisosSinCuadrar = 0;
        this.duda = false;
        this.primerAviso = true;
        this.soltarAvisos = escucharAvisosDelReloj(this.zk, { log: (m) => this.log(m), alChecada: (c) => this.alChecada(c) });
      }

      // EL VIGÍA: consulta el conteo del reloj cada pollSeg. Barato (getInfo es
      // un comando chico). Mantiene viva la sesión (los ZK la cierran si no se usa)
      // y es el ÁRBITRO de los avisos: si el conteo sube más de lo avisado, se
      // relee la memoria completa (y si el reloj no avisa, así entra todo).
      this.timers.keepalive = setInterval(
        () => this.vigilar(), (this.intervalos.pollSeg || 30) * 1000
      );
    } catch (e) {
      this.ultimoError = motivo(e);
      this.log(`❌ no se pudo abrir la sesión: ${this.ultimoError}`);
      await this.enviador.latido(this.reloj.serie, { ip: this.reloj.ip, error: this.ultimoError });
      this.programarReintento();
    } finally {
      this.soltarCandado();
    }
  }

  programarReintento() {
    clearTimeout(this.timers.reintento);
    const ms = this.enviador.siguienteEspera();
    this.timers.reintento = setTimeout(() => this.reconectar('reintento'), ms);
  }

  /**
   * EL VIGÍA — detecta el movimiento nuevo y de paso mantiene viva la sesión.
   *
   * Cada pollSeg consulta `getInfo()`. Hace dos cosas con una sola llamada:
   *   1. Keepalive: los ZK cierran la sesión inactiva sin avisar; este comando
   *      la mantiene. Dos fallos seguidos y se reconecta desde cero.
   *   2. Detección: si el reloj declara MÁS checadas que la última vez, alguien
   *      marcó → se baja el log y se empuja lo nuevo. Si el número no cambió, no
   *      se lee nada: el reloj no se toca de más y la red de la plaza queda
   *      libre. Ésta es la parte que hace que la asistencia entre sola.
   *
   * El resultado de getInfo se VALIDA antes de creerle: un logCounts absurdo se
   * trata como fallo de sesión, no como dato, para no disparar una lectura ni
   * publicar "el reloj tiene 3 mil millones de checadas" en el semáforo.
   */
  async vigilar() {
    if (!this.zk || this.ocupado) return;
    // Reentrada: con el tope de 15 s una vuelta no debería alcanzar a la
    // siguiente, pero el `await` de abajo puede irse a un backfill largo y el
    // intervalo sigue disparando. Dos vigías encimados sobre el mismo socket es
    // justo lo que un ZK no tolera.
    if (this.vigilando) return;
    this.vigilando = true;
    let info;
    try {
      info = await conLimite(this.zk.getInfo(), LIMITE_COMANDO_MS, 'el vigía');
      const sano = info && Number.isFinite(info.logCounts) &&
                   info.logCounts >= 0 && info.logCounts < 10_000_000 &&
                   Number.isFinite(info.userCounts) && info.userCounts < 100_000;
      if (!sano) throw new Error('getInfo devolvió números incoherentes');
      this.infoReloj = info;
      this.fallosKeepalive = 0;
    } catch (e) {
      this.fallosKeepalive++;
      this.log(`vigía ${this.fallosKeepalive}/2: ${motivo(e)}`);
      // Un vencimiento deja el socket inservible: la promesa de node-zklib sigue
      // colgada y cualquier comando que se mande después se cuelga igual. Se
      // reconecta de inmediato, sin esperar al segundo fallo.
      if (this.fallosKeepalive >= 2 || /no contestó en/.test(motivo(e))) {
        // `reconectar` toma el mutex `ocupado` de forma síncrona, así que no
        // hace falta soltar `vigilando` antes: ninguna vuelta se cuela.
        await this.reconectar('sesión perdida');
      }
      return;
    } finally {
      this.vigilando = false;
    }

    if (this.conteoVisto != null && info.logCounts > this.conteoVisto) {
      const subio = info.logCounts - this.conteoVisto;
      // `[RH.1.3]` EL ÁRBITRO de los avisos. Si el reloj avisa y lo avisado cubre lo que subió, ya está en la cola:
      // no se relee nada. Si falta, se da UNA vuelta de gracia (el aviso pudo venir en camino) y después se relee la
      // memoria completa — y se DICE, porque un aviso perdido es justo lo que este árbitro existe para contar.
      if (this.soltarAvisos) {
        if ((this.avisosSinCuadrar || 0) >= subio) {
          this.avisosSinCuadrar = 0;
          this.duda = false;
          this.conteoVisto = info.logCounts;
        } else if (this.releerDesde && Date.now() - (this.ultimoBackfillEn || 0) < PAUSA_RELECTURA_MS) {
          // `[RH.31.1]` Lo checado durante la caída no se avisó nunca: no hace falta la vuelta de gracia. Pero si se
          // acaba de releer (la sesión se cayó POR el backfill), se espera un poco: en un cambio de turno, releer cada
          // minuto dejaría al reloj sin avisos. El conteo no se mueve, así que nada se da por visto mientras.
          return;
        } else if (!this.duda && !this.releerDesde) {
          this.duda = true;
        } else {
          this.log(`⚠ árbitro: el reloj registró ${subio} y avisó ${this.avisosSinCuadrar || 0} — releyendo su memoria`);
          this.avisosSinCuadrar = 0;
          this.duda = false;
          await this.backfill('aviso perdido');
          return;
        }
      } else {
        this.log(`+${subio} checada(s) nueva(s) — bajando…`);
        await this.backfill('movimiento nuevo');
        return;
      }
    }

    // `[RH.17.1]` ¿Alguien se dio de alta (o de baja) en el reloj, o checó un número que no venía en la lista? Se manda
    // la lista de usuarios ahora, no hasta el siguiente arranque del agente.
    if (this.usuariosVistos == null) this.usuariosVistos = info.userCounts;
    const cambioUsuarios = info.userCounts !== this.usuariosVistos;
    const pedida = cambioUsuarios || this.usuariosEnEspera;
    const tocaRevisar = Date.now() >= this.listaNoAntesDe;   // `[RH.30.2]`
    if ((pedida || tocaRevisar) && Date.now() >= this.usuariosNoAntesDe) {
      await this.refrescarUsuarios(
        cambioUsuarios ? `usuarios en el reloj: ${this.usuariosVistos} → ${info.userCounts}`
          : this.usuariosEnEspera ? 'checó un número que no estaba en la lista' : 'revisión de la lista',
        info, { soloSiCambio: !pedida });
      if (!this.zk) return;   // se rompió la sesión y ya se reconectó (o quedó el reintento): esta vuelta termina aquí
    }

    // `[RH.26.3]` La fecha del equipo se corrige sola (cada 10 min, no en cada vuelta).
    await this.revisarHora();
    if (!this.zk) return;

    // ══ LATIDO PERIÓDICO ════════════════════════════════════════════
    //
    // Antes el latido solo salía al reconectar o al hacer backfill, y el
    // backfill es CADA HORA. Un reloj sano donde nadie checa —media mañana en
    // una plaza chica— pasaba cincuenta minutos de cada sesenta marcado como
    // "con retraso" en el portal, porque el semáforo pone amarillo a los 10 min
    // sin señal. Con la franja en amarillo casi siempre, el amarillo dejó de
    // querer decir algo y nadie volvió a mirarla.
    //
    // Ahora que el vigía ya está aquí cada 30 s preguntándole al reloj, mandar
    // el latido cuesta una petición chica cada 5 min. Sirve para tres cosas: el
    // verde vuelve a significar verde, un reloj trabado se ve en 10 min en vez
    // de en 2 h, y el vigilante global de index.js tiene señal fresca con la
    // cual medir.
    if (this.enviador.callado(this.reloj.serie) >= LATIDO_MS) {
      // `[RH.31.3]` Con la cola atorada el latido NO sale limpio: un latido sin error pone el semáforo en verde.
      const problema = this.problemaDeCola();
      await this.enviador.latido(this.reloj.serie, {
        ip: this.reloj.ip,
        infoReloj: { logCounts: info.logCounts, userCounts: info.userCounts },
        ...(problema ? { error: problema } : {}),
      });
    }
  }

  /**
   * Se agrupa unos segundos antes de mandar. En el cambio de turno entran 40
   * checadas en dos minutos; mandarlas una por una son 40 peticiones HTTPS
   * desde el enlace de una plaza. Con 5 s de espera siguen llegando muy por
   * debajo de los 90 s que se prometieron, y salen en uno o dos envíos.
   */
  programarEnvio() {
    if (this.timers.envio) return;
    this.timers.envio = setTimeout(() => {
      this.timers.envio = null;
      this.vaciarCola().catch((e) => this.log(`envío: ${motivo(e)}`));
    }, (this.intervalos.agrupaSeg || 5) * 1000);
  }

  // ── Envío ────────────────────────────────────────────────────────
  /**
   * Manda lo que haya pendiente de este reloj. Solo se marca como enviado lo
   * que la API confirmó: si el envío falla a medias, esas filas siguen en la
   * cola y salen en el siguiente intento.
   */
  async vaciarCola(extra = {}) {
    // Un solo vaciado a la vez por reloj. Sin esto, el temporizador del stream
    // y el vaciado del backfill pueden leer LAS MISMAS filas de la cola y
    // mandarlas dos veces: la API las deduplica, pero el conteo de "aceptadas"
    // que se reporta dejaría de significar algo.
    if (this.enviando) { this.reenviarAlTerminar = true; return 0; }
    this.enviando = true;
    let total = 0;
    try {
      total = await this.vaciarColaInterno(extra);
    } finally {
      this.enviando = false;
      if (this.reenviarAlTerminar) {
        this.reenviarAlTerminar = false;
        this.programarEnvio();
      }
    }
    return total;
  }

  async vaciarColaInterno(extra = {}) {
    let total = 0;
    // ══ LA LISTA DE USUARIOS VIAJA AUNQUE NO HAYA CHECADAS (29/09/2026) ══
    // Antes solo iba pegada al primer lote con checadas: si el respaldo no
    // traía checadas nuevas, la lista no se mandaba, y quien se acababa de
    // registrar en el reloj no aparecía en el sistema hasta que coincidiera un
    // respaldo con marcas nuevas (Ale #100 tardó casi tres meses). Ahora, sin
    // checadas pendientes, sale un lote vacío que solo trae el padrón.
    if (extra.usuarios && extra.usuarios.length && !this.cola.pendientes(this.reloj.serie, 1).length) {
      await this.enviador.enviarLote({
        serie: this.reloj.serie,
        ip: this.reloj.ip,
        origen: 'agente',
        infoReloj: this.infoReloj ? {
          logCounts: this.infoReloj.logCounts,
          userCounts: this.infoReloj.userCounts,
          horaReloj: this.horaReloj ? this.horaReloj.toISOString() : undefined,
        } : undefined,
        usuarios: extra.usuarios,
        checadas: [],
        completa: !!extra.completa,
      });
      return 0;
    }
    for (;;) {
      const tam = this.tamLote || TAM_LOTE;   // `[RH.31.3]` más chico mientras se aísla un renglón que la API rechaza
      const filas = this.cola.pendientes(this.reloj.serie, tam);
      if (!filas.length) { this.aislando = false; this.tamLote = null; break; }
      const esUltimo = filas.length < tam;
      try {
        const r = await this.enviador.enviarLote({
          serie: this.reloj.serie,
          ip: this.reloj.ip,
          origen: 'agente',
          infoReloj: this.infoReloj ? {
            logCounts: this.infoReloj.logCounts,
            userCounts: this.infoReloj.userCounts,
            horaReloj: this.horaReloj ? this.horaReloj.toISOString() : undefined,
          } : undefined,
          usuarios: extra.usuarios && total === 0 ? extra.usuarios : undefined,
          checadas: filas.map((f) => ({ codigo: f.codigo, fechaHora: f.fechaHora, tipo: f.tipo })),
          completa: !!extra.completa && esUltimo,
        });
        this.cola.confirmar(filas.map((f) => f.id));
        this.cola.subirMarca(this.reloj.serie, marcaDelLote(filas), !!extra.completa);
        total += filas.length;
        this.enviador.reiniciarEspera();
        if (r.pausado) {
          this.log(`⏸ el padrón tiene este reloj EN PAUSA: la API guardó el lote pero no lo aplicó.`);
          break;
        }
      } catch (e) {
        if (e instanceof ErrorEnvio && !e.reintentable) {
          // La API ya archivó el lote crudo; reintentar solo llenaría
          // `ingesta_lotes` de copias. Se confirma para que la cola avance y se
          // deja el aviso, que es lo que hay que resolver a mano.
          this.cola.confirmar(filas.map((f) => f.id));
          this.log(`⚠ ${e.message}`);
          this.log('  El dato NO se perdió: quedó guardado en la API sin aplicar. ' +
                   'Se aplica solo cuando el reloj esté dado de alta (reprocesar lotes).');
          continue;
        }
        // `[RH.31.3]` La API CONTESTÓ y rechazó el lote (no es la red ni la llave): puede ser un renglón envenenado.
        if (await this.aislarRechazo(e, filas)) continue;
        // Reintentable: se deja en la cola y se vuelve más tarde. Esto es lo
        // que hace que un corte de internet de una hora no cueste checadas.
        const ms = this.enviador.siguienteEspera();
        this.log(`⚠ ${motivo(e)} — quedan ${filas.length}+ en la cola, reintento en ${Math.round(ms / 1000)}s`);
        clearTimeout(this.timers.envio);
        this.timers.envio = setTimeout(() => {
          this.timers.envio = null;
          this.vaciarCola().catch(() => undefined);
        }, ms);
        return total;
      }
    }
    return total;
  }

  /**
   * `[RH.31.3]` UN RENGLÓN NO FRENA LA COLA. La cola manda en orden de llegada; si la API rechaza un lote SIEMPRE
   * (un 500 por un dato envenenado), antes se reintentaba para siempre y todo lo que el reloj checara después quedaba
   * detrás, con el semáforo en verde porque el latido del vigía seguía saliendo sin error.
   *
   * Tras `RECHAZOS_PARA_AISLAR` rechazos seguidos del mismo lote, y sólo si la API está sana (contesta el padrón), se
   * parte el lote a la mitad hasta dar con el renglón; ése se APARTA (no se borra) y la cola sigue. Si la API no
   * contesta, es una caída y no un dato malo: se espera como siempre, sin apartar nada.
   *
   * Devuelve true si hay que reintentar ya (sin espera); false = esperar como siempre.
   */
  async aislarRechazo(e, filas) {
    const status = e instanceof ErrorEnvio ? e.status : 0;
    if (!status || status === 401 || status === 403) return false;   // red o llave: no es un dato malo
    const primero = filas[0].id;
    if (!this.aislando) {
      this.rechazo = this.rechazo && this.rechazo.id === primero ? { id: primero, veces: this.rechazo.veces + 1 } : { id: primero, veces: 1 };
      if (this.rechazo.veces < RECHAZOS_PARA_AISLAR) return false;
    }
    if (!(await this.enviador.apiResponde())) return false;
    this.rechazo = null;
    if (filas.length > 1) {
      this.aislando = true;
      this.tamLote = Math.ceil(filas.length / 2);
      this.log(`⚠ la API rechaza el lote (${status}) y está sana: se parte en lotes de ${this.tamLote} para dar con el renglón`);
      return true;
    }
    const f = filas[0];
    this.cola.apartar([f.id], `la API contestó ${status}: ${String(e.message || '').slice(0, 200)}`);
    this.log(`⚠ APARTADA la checada ${f.codigo} ${f.fechaHora}: la API la rechaza (${status}). La cola sigue; queda guardada aquí.`);
    this.aislando = false;
    this.tamLote = null;
    await this.enviador.latido(this.reloj.serie, { ip: this.reloj.ip, error: this.problemaDeCola() });
    return true;
  }

  /**
   * `[RH.31.3]` Lo que la cola de este reloj tiene que decirle al semáforo, o null si está al día. Va como ERROR en el
   * latido: el semáforo ya pone «atrasado» un reloj con error, y `last_error` es lo que Relojes enseña.
   */
  problemaDeCola() {
    const r = this.cola.resumen ? this.cola.resumen(this.reloj.serie) : null;
    if (!r) return null;
    const partes = [];
    if (r.apartadas) partes.push(`${r.apartadas} checada(s) apartadas: la API las rechaza (ver el registro del lector)`);
    const edad = r.desde ? Date.now() - new Date(r.desde).getTime() : 0;
    if (r.esperan && edad >= COLA_ATRASADA_MS) partes.push(`${r.esperan} checada(s) esperan envío desde hace ${Math.round(edad / 60000)} min`);
    return partes.length ? partes.join(' · ') : null;
  }

  // ── Backfill ─────────────────────────────────────────────────────
  /**
   * Lectura VERIFICADA del log completo. Si no se puede verificar contra
   * `info.logCounts`, `leerVerificado` lanza y no se encola nada: nunca se
   * carga una lectura parcial.
   */
  async backfill(porque = 'programado') {
    if (!this.corriendo || this.ocupado) return;
    this.ocupado = true;
    const t0 = Date.now();
    this.ultimoBackfillEn = t0;   // `[RH.31.1]` la pausa entre relecturas (ver el árbitro en `vigilar`)
    try {
      // La sesión del vigía ocupa el socket. Se suelta ANTES de leer: los ZK
      // aceptan UNA sola sesión a la vez.
      clearInterval(this.timers.keepalive);
      await this.soltarSocket();

      this.log(`backfill (${porque}): leyendo el log completo…`);
      // También lleva tope, y por lo mismo: `leerVerificado` abre su propio
      // socket y pasa por el mismo `writeMessage` que puede no resolver nunca.
      // Colgarse AQUÍ es lo más caro de todo — se queda con el mutex `ocupado`,
      // así que el vigía deja de mirar el reloj y el reintento no vuelve a
      // entrar. El tope es holgado a propósito: el backfill de 8-Esquinas son
      // ~50 mil registros y se ha visto tardar más de un minuto.
      const lectura = await conLimite(
        leerVerificado(this.reloj.ip, {
          puerto: this.reloj.puerto, commKey: this.reloj.commKey,
          log: (m) => this.log(m.trim()),
        }),
        LIMITE_BACKFILL_MS, 'la lectura verificada'
      );

      if (lectura.serie && !serieCoincide(this.reloj.serie, lectura.serie)) {
        throw new Error(`ESTA IP YA NO ES ESTE RELOJ: esperaba ${this.reloj.serie} y contesta ` +
          `${lectura.serie}. No se encola nada para no atribuir las marcas a otra plaza.`);
      }
      this.infoReloj = lectura.info;
      this.horaReloj = lectura.horaReloj;
      // Ya está subido lo que el reloj tiene hasta este conteo: el vigía no debe
      // volver a dispararse hasta que el número CREZCA otra vez.
      if (Number.isFinite(lectura.info?.logCounts)) this.conteoVisto = lectura.info.logCounts;

      const todas = normalizarChecadas(lectura.logs);
      // Filtrado incremental: sin esto se reenviarían las ~50 mil checadas del
      // reloj cada hora. La API las descartaría igual, pero serían 2 MB de
      // subida por reloj por hora desde el enlace de la plaza.
      const marca = this.cola.marca(this.reloj.serie);
      // `[RH.31.1]` Si hubo una caída, desde la marca que había AL CAER: lo avisado después ya subió la marca, y una
      // caída de más de 36 h quedaría fuera de la ventana. `releerDesde` sólo se borra cuando la lectura llegó a la cola.
      const releerDesde = this.releerDesde;
      const desde = [marca?.ultima_fecha_hora, releerDesde].filter(Boolean).sort()[0] || null;
      let nuevas = todas;
      if (desde) {
        let corte = new Date(new Date(desde).getTime() - MARGEN_MS);
        // `[RH.31.11]` El piso fijo: al menos los últimos `pisoDias` días, aunque la marca vaya adelante. Cubre lo que el
        // detector de caídas no ve — un reinicio con la caída en curso olvida `releerDesde`, y lo avisado en vivo sube la
        // marca por encima del hueco. No cuesta red: la cola no acepta lo que ya tiene (UNIQUE), y guarda 30 días.
        const pisoDias = Number(this.intervalos?.pisoDias) || 0;
        if (pisoDias > 0) {
          const piso = new Date(Date.now() - pisoDias * 86400000);
          if (piso < corte) corte = piso;
        }
        const corteTxt = fmt(corte).fechaHora;
        nuevas = todas.filter((c) => c.fechaHora >= corteTxt);
      }

      const encoladas = this.cola.encolar(this.reloj.serie, nuevas, 'backfill');
      // Ya está en la cola (que sobrevive a un reinicio): la caída quedó cubierta, aunque el envío tarde.
      if (this.releerDesde === releerDesde) this.releerDesde = null;
      this.log(`backfill: ${todas.length} en el reloj · ${nuevas.length} desde la marca · ` +
               `${encoladas} nuevas a la cola (${Math.round((Date.now() - t0) / 1000)}s)`);

      const usuarios = normalizarUsuarios(lectura.users);
      await this.vaciarCola({ completa: true, usuarios });
      // `[RH.30.8]` Esa lista ya llegó: cuenta como la última revisada, y la reconexión de abajo no la vuelve a leer.
      this.huellaLista = huellaDe(usuarios);
      this.listaNoAntesDe = Date.now() + LISTA_CADA_MS;
      this.listaRecienMandada = true;
      this.backfillInicialHecho = true;   // `[RH.31.4]`

      if (lectura.horaReloj) {
        const desfase = Math.round((lectura.horaReloj.getTime() - Date.now()) / 1000);
        if (Math.abs(desfase) > 120) {
          this.log(`⚠ el reloj va ${desfase > 0 ? 'adelantado' : 'atrasado'} ${Math.abs(desfase)}s. ` +
            'La tolerancia se está aplicando sobre una hora falsa: el vigía se la corrige en su siguiente vuelta.');
        this.horaNoAntesDe = 0;   // `[RH.26.3]` no esperar los 10 min: que el vigía la revise en cuanto vuelva la sesión
        }
      }
    } catch (e) {
      this.ultimoError = motivo(e);
      this.log(`❌ backfill: ${this.ultimoError}`);
      await this.enviador.latido(this.reloj.serie, { ip: this.reloj.ip, error: this.ultimoError });
    } finally {
      this.soltarCandado();
      // Vuelve el stream. Si esto falla, `reconectar` deja programado su propio
      // reintento — el reloj no se queda sin nadie que lo vigile.
      if (this.corriendo) await this.reconectar('después del backfill');
    }
  }
}

module.exports = { RelojJob, marcaDelLote, TAM_LOTE, MARGEN_MS, RECHAZOS_PARA_AISLAR, COLA_ATRASADA_MS };
