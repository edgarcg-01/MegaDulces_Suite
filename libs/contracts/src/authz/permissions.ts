/**
 * `[ID.28]` — LA definición del catálogo de permisos. Única, para todo el repo.
 *
 * ── Por qué vive acá y no en `platform-core` ─────────────────────────────────
 * `libs/contracts` es `scope:shared` / `type:util` y **no importa NestJS**: es
 * la única etiqueta de la que dependen a la vez `scope:api` y los 3 frontends.
 * `platform-core` es `scope:platform` y arrastraría NestJS a un bundle de
 * Angular. No es preferencia: es la razón por la que había copias.
 *
 * ── Lo que había antes, medido ───────────────────────────────────────────────
 * **Cinco** copias del enum, con deriva visible:
 *   · `libs/platform-core`  175 claves  (el backend)
 *   · `apps/view`           175 claves  (idénticas clave por clave, verificado)
 *   · `apps/vendor`          63 claves  → drift de 112
 *   · `apps/portal`          54 claves  → drift de 121
 *   · `libs/shared-auth`     36 claves  → 18 de ellas **no existen** en el enum
 *                                         canónico, y **cero archivos la importan**
 * Y el smoke de paridad sólo comparaba back ↔ `apps/view`, o sea justamente las
 * dos que ya coincidían: **las tres copias drifteadas no las miraba nadie.**
 *
 * ⚠️ Al agregar un permiso hay que cablearlo acá + en `authz-tree` + en el gate
 * por clave (ADR-054: el permiso es una CLAVE, no una tupla acción/sujeto — no
 * hay mapas de subject/action que actualizar). Y `[LC.6.2]`: **declararlo en el
 * enum no es entregarlo** — hasta que un rol vivo lo conceda en prod, el módulo
 * no está entregado.
 */
export enum Permission {
  // Módulo: Usuarios
  USUARIOS_VER = 'USUARIOS_VER',
  USUARIOS_GESTIONAR = 'USUARIOS_GESTIONAR',
  USUARIOS_PASSWORDS = 'USUARIOS_PASSWORDS',
  USUARIOS_ASIGNAR_RUTA = 'USUARIOS_ASIGNAR_RUTA',

  // Módulo: Reportes y KPI
  REPORTES_VER_PROPIO = 'REPORTES_VER_PROPIO',
  REPORTES_VER_EQUIPO = 'REPORTES_VER_EQUIPO',
  REPORTES_VER_GLOBAL = 'REPORTES_VER_GLOBAL',
  REPORTES_EXPORTAR = 'REPORTES_EXPORTAR',
  REPORTES_GESTIONAR = 'REPORTES_GESTIONAR',

  // Módulo: Operación en Campo (Auditoría)
  VISITAS_REGISTRAR = 'VISITAS_REGISTRAR',
  VISITAS_VER = 'VISITAS_VER',
  VISITAS_AUDITAR = 'VISITAS_AUDITAR',

  // Módulo: Administración (Catálogos y Sistema)
  CATALOGO_GESTIONAR = 'CATALOGO_GESTIONAR',
  PLANOGRAMAS_GESTIONAR = 'PLANOGRAMAS_GESTIONAR',
  TIENDAS_VER = 'TIENDAS_VER',
  TIENDAS_CREAR = 'TIENDAS_CREAR',
  ROLES_CONFIGURAR = 'ROLES_CONFIGURAR',
  SCORING_CONFIG_VER = 'SCORING_CONFIG_VER',
  SCORING_CONFIG_GESTIONAR = 'SCORING_CONFIG_GESTIONAR',

  // Módulo: Seguimiento
  VER_SEGUIMIENTO = 'VER_SEGUIMIENTO',

  // Módulo: Rutas (análisis: tiendas por ruta, tiempos de visita, trazabilidad)
  RUTAS_VER = 'RUTAS_VER',

  // Módulo: Mapa Comercial (exhibidores Mega Dulces vs competencia en mapa + historial por tienda)
  COMMERCIAL_MAP_VER = 'COMMERCIAL_MAP_VER',

  // Módulo: Prospección DENUE (tiendas de oportunidad descubiertas en INEGI DENUE)
  COMMERCIAL_MAP_PROSPECTS_VER = 'COMMERCIAL_MAP_PROSPECTS_VER',
  COMMERCIAL_MAP_PROSPECTS_GESTIONAR = 'COMMERCIAL_MAP_PROSPECTS_GESTIONAR',

  // Módulo: Supervisor AI de ejecución (Horus) — parte diario, auditoría visual, fraude (co-piloto)
  SUPERVISOR_AI_VER = 'SUPERVISOR_AI_VER',
  SUPERVISOR_AI_APROBAR = 'SUPERVISOR_AI_APROBAR',

  // Módulo: Tienda — monitor de tickets de venta en vivo (proyecto TDA)
  STORE_LIVE_VER = 'STORE_LIVE_VER',
  // Módulo: Tienda — etiquetera de anaquel (impresión de etiquetas)
  STORE_LABELS_VER = 'STORE_LABELS_VER',
  // Módulo: Tienda — etiquetera › Cambios de precio: COMPARTIR la lista (`[ETQ-AVISOS.3]`). Mandar el
  // aviso a las sucursales y descargar la lista. Es una acción de ESCRITURA que llega a OTRAS
  // plazas, así que no se cuelga de VER (lo tienen cajeras y encargados de tienda): quien sólo
  // ve la lista de su tienda no debe poder avisarle a las demás. Se reparte por migración a
  // quienes hoy ven la etiquetera Y operan Compras — no «de paquete».
  STORE_LABELS_COMPARTIR = 'STORE_LABELS_COMPARTIR',
  // Módulo: Tienda — arqueo ciego de caja para cajeras (captura + ver). Superficie
  // acotada del arqueo del Supervisor de Movimientos (sin el motor de reconciliación).
  STORE_ARQUEO_CAPTURAR = 'STORE_ARQUEO_CAPTURAR',
  STORE_ARQUEO_VER = 'STORE_ARQUEO_VER',
  /**
   * `[CB.132.3]` — «Referencia de depósito»: con qué número deposita la tienda el efectivo de un día de
   * venta (`SSMMDDV`, DEF1 + D7). Llave APARTE de `STORE_ARQUEO_VER` a propósito: la referencia también la
   * necesitan Finanzas y Tesorería —que NO tienen la del arqueo (medido en prod el 2026-12-26)— para armar
   * el cartel de la caja y contestar dudas. Se reparte a quien deposita (`cajero`, `encargado_tienda`,
   * `auxiliar_tienda`, `piso_tienda`) y a quien concilia (`finanzas`, `finanzas_operativo`, `tesoreria`).
   */
  STORE_DEPOSITO_REFERENCIA_VER = 'STORE_DEPOSITO_REFERENCIA_VER',
  /**
   * SM.36 — Arqueo de las rutas (RD/RV): la entrega del vendedor de ruta en la
   * tienda. Permiso APARTE de STORE_ARQUEO_CAPTURAR a proposito: ese lo tienen
   * tambien `cajero` y `piso_tienda` (medido en prod), y recibir el dinero de
   * una ruta es acto de encargada, no de mostrador. Se reparte solo a
   * `encargado_tienda` y `auxiliar_tienda`.
   */
  STORE_ARQUEO_RUTA_CAPTURAR = 'STORE_ARQUEO_RUTA_CAPTURAR',
  /**
   * SM.47 — «Conteo de efectivo»: un arqueo SIN caja (solo sucursal, quien cuenta y
   * motivo). Para la encargada de sucursal, Finanzas y el jefe de zona. Aparte de
   * STORE_ARQUEO_CAPTURAR por la misma razon que el de rutas: ese lo tiene la cajera.
   */
  STORE_ARQUEO_SIN_CAJA_CAPTURAR = 'STORE_ARQUEO_SIN_CAJA_CAPTURAR',
  // Módulo: Tienda — análisis semanal de venta por sucursal (ISO week, WoW + tendencia)
  STORE_ANALYTICS_VER = 'STORE_ANALYTICS_VER',
  // Módulo: RH / Asistencia — el acto de checar en el kiosco de una sucursal (Fase CH).
  // Cuenta de DISPOSITIVO (`checador_kiosco`, una por sitio), no de persona: el empleado
  // se identifica en la pantalla, no con esta credencial. Restrictivo: no se reparte a
  // ningún rol existente. ⚠️ La pantalla que gatea es `[CH.0.10]` y todavía no existe.
  HR_ATTENDANCE_CHECAR = 'HR_ATTENDANCE_CHECAR',
  // Módulo: RH / Asistencia — Fase RH (ADR-084), lo que antes vivía en Mega Talento. Las
  // pantallas son `[RH.1.7]` y todavía no existen: estas claves gatean la API desde `[RH.1.5]`/
  // `[RH.1.6]` y se REPARTEN con las pantallas (mientras, `SIN_REPARTIR` del candado de reparto).
  // Ver/gestionar la asistencia: checadas, horarios, la cola de alertas del agente.
  HR_ATTENDANCE_VER = 'HR_ATTENDANCE_VER',
  HR_ATTENDANCE_GESTIONAR = 'HR_ATTENDANCE_GESTIONAR',
  // Incidencias en tres claves a propósito: separación de funciones. Quien captura entrega, quien
  // califica decide si cuenta, y quien audita revisa lo cerrado — y nunca lo que capturó o calificó.
  HR_INCIDENTS_CAPTURAR = 'HR_INCIDENTS_CAPTURAR',
  HR_INCIDENTS_CALIFICAR = 'HR_INCIDENTS_CALIFICAR',
  HR_INCIDENTS_AUDITAR = 'HR_INCIDENTS_AUDITAR',
  // Cerrar (y reabrir, con motivo) la semana jueves→miércoles para prenómina.
  HR_PERIOD_CLOSE = 'HR_PERIOD_CLOSE',
  // Dar de alta y pausar relojes, y mandarles órdenes (renombrar, restaurar a alguien). Fuera de
  // los grupos «de paquete»: una orden se ejecuta en el equipo físico de una plaza.
  HR_DEVICES_GESTIONAR = 'HR_DEVICES_GESTIONAR',
  // `[RH.23]` Pre-registro desde la sucursal: el encargado o su auxiliar completa nombre, puesto, sección y horario de
  // quien se dio de alta en el checador de SU sucursal (el servidor acota por su `warehouse_code`). RH lo valida
  // después. No abre `/rh` ni da acceso a nada más: la persona queda sin acceso a la Suite.
  HR_PREREGISTRO_CAPTURAR = 'HR_PREREGISTRO_CAPTURAR',
  // Módulo: RH / Nómina — frente NE, `[NE.2.3]`. Ligar el código con que un sistema de nómina
  // nombra a una persona (ContPAQi hoy; el padrón viejo cuando entre) con la persona de la Suite,
  // y consultar por qué los que no ligaron no ligaron. ⚠️ Una sola clave porque consultar y
  // registrar son el mismo acto y la superficie es chica. Se REPARTE con la pantalla de `[NE.2.5]`
  // (mientras, `SIN_REPARTIR` del candado de reparto): un alias equivocado liga a una persona con
  // el sueldo de otra, así que no se concede antes de que haya dónde revisarlo.
  HR_NOMINA_GESTIONAR = 'HR_NOMINA_GESTIONAR',
  // Módulo: RH / Nómina — frente NE, `[NE.2.6]` / **D12**. Partida de la de arriba el 2026-11-25,
  // y la razón se midió: con UNA sola clave para los cinco verbos, el frente entero quedó
  // desplegado en prod y **sin poder producir una fila** —las tres tablas en 0— porque la clave
  // espera a una pantalla que a su vez espera a que la API esté probada. Un círculo.
  // ⭐ Esta clave gatea SÓLO el verbo que **no toca personas**: poblar el calendario de semanas
  // de nómina derivándolo de ContPAQi (idempotente; omite y reporta lo que no cae en viernes).
  // No muestra nombres, no escribe identidad y no pide firma, así que **no necesita pantalla
  // para repartirse con seguridad** — lo que sí necesita es que el PM lo autorice (D12).
  // ⛔ Lo que NO entra acá y se queda en `HR_NOMINA_GESTIONAR`: el puente (escribe identidad por
  // empate de NOMBRE) y la cola (muestra nombres y pide firma). Ésos sí esperan la pantalla.
  HR_NOMINA_CALENDARIO = 'HR_NOMINA_CALENDARIO',
  // Módulo: RH / Nómina — `[NE.3.3]` / `[PGP.172]` R1. Llevar la lista de quién cobra la nómina por
  // cheque (con motivo y vigencia) y confirmar o descartar, semana por semana, lo que la Suite
  // propone (D6 (a), Edgar, 2026-12-14). Ver, decidir y llevar la lista son el mismo acto de RH.
  // Imprimir el cheque es de Tesorería y va con su propia clave en R2.
  HR_NOMINA_CHEQUES = 'HR_NOMINA_CHEQUES',
  // Módulo: RH / Nómina — `[NE.3.4]` R2. Ver el costo de nómina (percepciones + cuotas patronales)
  // por mes, sucursal y área, y bajar hasta la persona, su semana y su recibo. Sólo lee. Muestra
  // sueldos por persona: la reciben Dirección y RH y nadie más (D4, Edgar, 2026-12-15).
  HR_NOMINA_COSTO_VER = 'HR_NOMINA_COSTO_VER',
  // Módulo: RH / Nómina — `[NE.4.4]` R4. El sueldo pactado de cada persona (lo que recibe a la
  // semana, banco + efectivo) con vigencia: verlo, cambiarlo desde una fecha y ligar a una persona
  // los sueldos que llegaron del Access sin persona. Ver y cambiar son una sola clave porque las
  // reciben las mismas dos personas: RH lo cambia y Dirección lo ve (Edgar, 2026-12-17).
  HR_SUELDO_GESTIONAR = 'HR_SUELDO_GESTIONAR',
  // Módulo: RH / Reclutamiento — `[RH.2.2]`, lo que antes vivía en el portal de Mega Talento.
  // VER lee candidatos y vacantes; GESTIONAR mueve de etapa, registra eventos, marca (no
  // recontratable, spam), fusiona duplicados, manda a la papelera y publica vacantes. La pantalla es
  // `[RH.2.3]`: hasta entonces gatean la API y están en `SIN_REPARTIR` del candado de reparto.
  HR_RECRUITMENT_VER = 'HR_RECRUITMENT_VER',
  HR_RECRUITMENT_GESTIONAR = 'HR_RECRUITMENT_GESTIONAR',
  // `[AU.45]` El EXPEDIENTE de una persona (CV, INE, CURP, RFC, NSS, cuenta bancaria, contrato…): datos personales
  // sensibles, por eso con llaves PROPIAS y no con las de Personas. Nacen SIN repartir: hasta que Edgar decida a quién,
  // sólo los roles de plataforma las pasan.
  HR_EXPEDIENTE_VER = 'HR_EXPEDIENTE_VER',
  HR_EXPEDIENTE_GESTIONAR = 'HR_EXPEDIENTE_GESTIONAR',

  // Módulo: RH / Caja de ahorro — frente CAH, `[CAH.1.2]`. **DOS llaves, no una**, y la razón está
  // medida en este mismo repo: `[NE.2.6]` quedó desplegado en prod y sin poder producir una fila
  // porque UNA sola clave gateaba los cinco verbos y esperaba a una pantalla que esperaba a la API.
  // ⭐ `VER` sólo LEE lo que se asentaría (derivado del ODS): no escribe nada, así que se reparte
  // de una vez a los cuatro papeles que D4 nombra (tesorería, RH, contabilidad, dirección).
  // ⭐ `ASENTAR` escribe en el libro. El asiento es DERIVADO del recibo —no se promedia, no se
  // elige, y repetirlo no duplica (índice único de `cashbook.entries`)— y la semana entra entera o
  // no entra. Se reparte a **tesorería**, que es quien D4 (firmada el 2026-12-11) dice que aplica
  // la semana; medido en prod ese día: 2 personas vivas, y ya tiene las tres claves del libro.
  // ⚠️ Deuda con nombre, declarada y no tapada: todavía NO existe el acto que revierte una semana
  // asentada (`[CAH.1.3]`). Hasta que exista, deshacer exige un reverso a mano en el libro.
  // ⭐ `REVERTIR` y `AUTORIZAR_REVERSA` son el acto que deshace una semana (`[CAH.1.3]`), y van
  // partidas porque **la base exige que sean dos PERSONAS distintas**, no dos permisos:
  // `cashbook.authorize_request` falla con `cashbook_autoriza_quien_registra` (B10, B43) si quien
  // firma es quien pidió. Darle las dos a una sola persona no la deja revertir sola: la deja sin
  // poder terminar. ⛔ No se reusan `FINANCE_CAJA_GESTIONAR`/`FINANCE_CAJA_AUTORIZAR`: ésas son
  // del cajón de efectivo, y quien revierte una semana de ahorro no tiene por qué tocarlo.
  HR_CAJA_AHORRO_VER = 'HR_CAJA_AHORRO_VER',
  HR_CAJA_AHORRO_ASENTAR = 'HR_CAJA_AHORRO_ASENTAR',
  HR_CAJA_AHORRO_REVERTIR = 'HR_CAJA_AHORRO_REVERTIR',
  HR_CAJA_AHORRO_AUTORIZAR_REVERSA = 'HR_CAJA_AHORRO_AUTORIZAR_REVERSA',
  // ⭐⭐ `PADRON` administra QUIÉNES son socios: inscribir, dictar y cambiar la cuota, suspender
  // por incapacidad y dar de baja (`[CAH.1.0a-d]`). Va aparte de `ASENTAR` porque son dos riesgos
  // distintos: asentar mueve dinero de una semana ya descontada; el padrón decide a quién se le
  // descuenta de aquí en adelante. Los cuatro actos comparten una sola llave a propósito: son la
  // misma decisión —la membresía— y partirlos en cuatro dejaría a una persona sin poder corregir
  // lo que ella misma dio de alta. ⛔ Ninguno de los cuatro mueve un peso: eso sigue siendo
  // `ASENTAR` y, para la entrega, `[CAH.1.1c]`.
  HR_CAJA_AHORRO_PADRON = 'HR_CAJA_AHORRO_PADRON',
  // ⭐ `REGLAS` fija las reglas del préstamo: la tasa de cada plazo (socio y no socio) y el tope por
  // persona, cada una desde una fecha (`[CAH.1.4r]`). Va aparte porque es OTRA autoridad: la
  // decide Dirección, no quien opera la semana ni quien inscribe. No mueve un peso ni otorga nada.
  HR_CAJA_AHORRO_REGLAS = 'HR_CAJA_AHORRO_REGLAS',
  // `[CAH.1.4p]` Pedir un préstamo de caja de ahorro: deja el préstamo «por autorizar», con el aval
  // firmado. NO entrega dinero ni lo autoriza: autorizar y entregar son otras dos llaves, de otras dos
  // personas (R2, tres personas distintas antes de que salga el dinero). También cancela lo que se
  // pidió y todavía no se autoriza.
  HR_CAJA_AHORRO_PRESTAMO_PEDIR = 'HR_CAJA_AHORRO_PRESTAMO_PEDIR',
  // `[CAH.1.4a]` Autorizar o no un préstamo pedido: lo firma Finanzas (D4). Compromete el dinero del
  // fondo hasta que la autorización vence; NO lo entrega. La base rechaza que autorice quien pidió.
  HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR = 'HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR',
  // `[CAH.1.4b]` Marcar la transferencia de un préstamo autorizado, ligarla después a su movimiento del
  // banco y marcar vencidos los que no se entregaron a tiempo: Tesorería. La base rechaza que entregue
  // quien pidió o quien autorizó.
  HR_CAJA_AHORRO_PRESTAMO_ENTREGAR = 'HR_CAJA_AHORRO_PRESTAMO_ENTREGAR',
  // `[CAH.1.4d]` Ver el cobro de los préstamos por nómina (qué captura Nóminas cada semana, lo que el
  // recibo cobró contra lo esperado) y dar por saldado el que el recibo ya cubrió.
  HR_CAJA_AHORRO_PRESTAMO_COBRAR = 'HR_CAJA_AHORRO_PRESTAMO_COBRAR',
  // `[CAH.1.4e]` Ser testigo del efectivo de la caja de ahorro: atestiguar y firmar cada entrega en
  // efectivo y cada arqueo de su caja (Servicios al Personal, Edgar 2026-12-28). No mueve dinero.
  HR_CAJA_AHORRO_TESTIGO = 'HR_CAJA_AHORRO_TESTIGO',

  // Módulo: Tienda — verificador de precios de mostrador (kiosco con lector de barras).
  // Sólo lectura de precio de venta: nunca costo ni margen. Los endpoints que consume
  // (`/api/kp/*`, `/api/sucursales`) son `@Public()` porque también los lee el kiosco sin
  // sesión; esta clave gatea la PANTALLA, que es lo que se le da a una persona.
  STORE_PRICE_CHECK_VER = 'STORE_PRICE_CHECK_VER',

  // Módulo: Tienda — Lista de faltantes (`[FLT]`). El kiosco donde el piso reporta la venta que
  // NO ocurrió: "no hay", "no lo trabajamos", "el código no pasó". Es el único instrumento capaz
  // de registrar ese hecho — una venta que no pasó no deja rastro en ninguna fuente.
  //
  // Dos claves porque parten dos oficios, igual que el arqueo (CAPTURAR/VER) y las caducidades:
  //  · CAPTURAR — la cajera/anaquelista reporta. Es lo único que necesita para trabajar, y se le
  //    da a la cuenta de mostrador, que corre SIN sesión de persona.
  //  · VER      — el encargado mira lo reportado en su sucursal y la lista de códigos que fallan.
  // La bandeja de Compras NO usa estas claves: reusa `COMPRAS_HALLAZGOS_VER/GESTIONAR`, que es la
  // misma persona que ya trabaja Hallazgos y Reclamos.
  STORE_STOCKOUT_CAPTURAR = 'STORE_STOCKOUT_CAPTURAR',
  STORE_STOCKOUT_VER = 'STORE_STOCKOUT_VER',

  // Módulo: Tienda — Bitácora de renglones retirados del ticket (`[BP]`). Medido el 2026-09-28
  // contra las 9 ramas y en vivo en una caja: cuando el cajero quita un producto del ticket,
  // Kepler EXIGE contraseña de supervisor (`POS.k_passRow=1`) y después **no lo escribe en
  // ningún lado** — `pv_aut_cambios.kpl` sólo lee para validar, la marca "ELIMINADO" vive en
  // memoria, y el guardado rechaza cualquier renglón en cantidad 0. Cero coincidencias en las
  // 46 columnas de texto de `kdm2`. Tampoco hay parámetro que prender: `kdconfig` trae el
  // catálogo completo de 48 y ninguno es de bitácora. Por eso el dato nace de una persona.
  //
  // Dos claves porque parten dos oficios, igual que faltantes y arqueo:
  //  · CAPTURAR — quien AUTORIZA el retiro lo registra. Es su firma, no la del cajero.
  //  · VER      — supervisión de tienda y prevención de pérdidas, que es el consumidor natural
  //    de una señal antifraude.
  STORE_POS_VOID_CAPTURAR = 'STORE_POS_VOID_CAPTURAR',
  STORE_POS_VOID_VER = 'STORE_POS_VOID_VER',

  // Módulo: Tienda — la caja de mostrador local primero (`[PDV.R0b]`, ADR-135). Dos claves porque son dos oficios:
  //  · CAJA_REGISTRAR — dar de alta una caja en una sucursal y darla de baja: ata un equipo a una sucursal y a una
  //    numeración. La encargada, no la cajera.
  //  · LIBRO_SUBIR — subir el libro de eventos de la caja y leer hasta dónde llegó. Lo hace la caja con la sesión de
  //    quien esté en ella: los mismos papeles que hoy capturan el arqueo (STORE_ARQUEO_CAPTURAR).
  STORE_POS_CAJA_REGISTRAR = 'STORE_POS_CAJA_REGISTRAR',
  STORE_POS_LIBRO_SUBIR = 'STORE_POS_LIBRO_SUBIR',
  // `[PDV.AUT]` AUT.3 R2 — fijar y quitar el límite de efectivo en la gaveta de las cajas (aviso y máximo), por
  // sucursal o por caja. DL2 (Edgar, 2026-12-15): lo fija quien supervisa —supervisor y Dirección—, no la encargada.
  STORE_POS_LIMITE_FIJAR = 'STORE_POS_LIMITE_FIJAR',
  // `[PDV.VAL]` R2 de la factura por QR — atender en la sucursal los pedidos de factura que dejan los clientes desde el QR de
  // su ticket: ver sus datos para facturar en Kepler y dar el folio fiscal del CFDI (D2 a: la sucursal del ticket).
  STORE_POS_FACTURA_ATENDER = 'STORE_POS_FACTURA_ATENDER',
  // `[PDV.QR]` DH — autorizar en la caja lo que la cajera no puede sola (quitar, cancelar, devolver, recibir un retiro), con el
  // QR del propio teléfono o, de respaldo, un PIN. Es de quien supervisa la sucursal; la cajera no se autoriza a sí misma.
  STORE_POS_AUTORIZAR = 'STORE_POS_AUTORIZAR',
  // `[PDV.PV]` DM — ver «Punto de venta»: ventas, tickets y turnos de las cajas de la Suite, con lo que debe haber en la
  // gaveta. Por eso no es de la cajera, que cuenta a ciegas.
  STORE_POS_PANEL_VER = 'STORE_POS_PANEL_VER',

  // Módulo: Comercial — Clientes B2B (Fase B)
  COMMERCIAL_CUSTOMERS_VER = 'COMMERCIAL_CUSTOMERS_VER',
  COMMERCIAL_CUSTOMERS_GESTIONAR = 'COMMERCIAL_CUSTOMERS_GESTIONAR',
  COMMERCIAL_CUSTOMERS_BAJA = 'COMMERCIAL_CUSTOMERS_BAJA',
  COMMERCIAL_CUSTOMERS_CORREGIR = 'COMMERCIAL_CUSTOMERS_CORREGIR',

  // Módulo: Comercial — Almacenes y Pricing
  COMMERCIAL_WAREHOUSES_VER = 'COMMERCIAL_WAREHOUSES_VER',
  COMMERCIAL_WAREHOUSES_GESTIONAR = 'COMMERCIAL_WAREHOUSES_GESTIONAR',
  COMMERCIAL_PRICING_VER = 'COMMERCIAL_PRICING_VER',
  COMMERCIAL_PRICING_GESTIONAR = 'COMMERCIAL_PRICING_GESTIONAR',
  // [PR.D2] El experimento de precio. Permiso PROPIO y separado de PRICING: diseñar un
  // experimento decide qué precios se van a mover y sobre qué venta, así que no viaja
  // de paquete con "ver listas de precios".
  COMMERCIAL_PRICE_EXPERIMENT_VER = 'COMMERCIAL_PRICE_EXPERIMENT_VER',
  COMMERCIAL_PRICE_EXPERIMENT_GESTIONAR = 'COMMERCIAL_PRICE_EXPERIMENT_GESTIONAR',
  /**
   * `[PR.V1]` El motor de margen. SOLO lectura: no hay _GESTIONAR porque Kepler es read-only
   * (ADR-040) y el precio lo captura una persona alla. Y NO reusa COMMERCIAL_PRICING_VER, que
   * en prod lo tienen 3 usuarios customer_b2b -que son CLIENTES- mas 35 de campo: esta pantalla
   * publica costo, margen realizado y la fuga de descuento de todo el catalogo.
   */
  COMMERCIAL_MARGIN_ENGINE_VER = 'COMMERCIAL_MARGIN_ENGINE_VER',

  // Módulo: Comercial — Inventario
  COMMERCIAL_INVENTORY_VER = 'COMMERCIAL_INVENTORY_VER',
  COMMERCIAL_INVENTORY_AJUSTAR = 'COMMERCIAL_INVENTORY_AJUSTAR',
  // Inventario físico (Fase I): jerarquía contador → supervisor → reconciliador
  COMMERCIAL_INVENTORY_CONTAR = 'COMMERCIAL_INVENTORY_CONTAR',
  COMMERCIAL_INVENTORY_SUPERVISAR = 'COMMERCIAL_INVENTORY_SUPERVISAR',
  COMMERCIAL_INVENTORY_RECONCILIAR = 'COMMERCIAL_INVENTORY_RECONCILIAR',
  COMMERCIAL_INVENTORY_ASIGNAR = 'COMMERCIAL_INVENTORY_ASIGNAR',
  // Fase WMS-REC.16 — ABANDONAR un folio de conteo NO es aplicarlo. Hasta acá las dos
  // acciones colgaban de RECONCILIAR, o sea que la accion SEGURA (cancelar: no toca stock)
  // estaba encerrada detras de la PELIGROSA (reconciliar: ajusta el saldo al fisico contado).
  // Medido el 2026-09-28 en produccion: eso dejo a `INV-2026-00009` congelando Padre Hidalgo
  // 100 dias, y a 4 de las 5 personas que entran al Anden sin forma de destrabarse.
  // Molde TP.6: clave propia, FUERA de todo MODULE_GROUP — se reparte por migracion, no
  // 'de paquete'. Quien tiene RECONCILIAR sigue pudiendo cancelar: el gate acepta cualquiera
  // de las dos, asi que nadie pierde nada.
  // ⛔ NO va en `AUTHZ_TREE`, y no es un olvido: se intento y el candado SN.4 lo rechazo con
  //    razon — `physical-inventory` apunta a /almacen/inventory/sessions, que exige SUPERVISAR,
  //    asi que listarla ahi le ofreceria a su portador una pagina que le rebota. Esta llave no
  //    abre una pantalla: habilita UNA accion dentro del Anden. Se asigna desde /admin/roles,
  //    que enumera por PERMISSION_META, no por el arbol.
  COMMERCIAL_INVENTORY_CANCELAR_CONTEO = 'COMMERCIAL_INVENTORY_CANCELAR_CONTEO',
  // `[ICR.13+13.F]` (D-FIRMA, Edgar 2026-12-08) El acta de un 13+13 la firma el capitán del folio O Dirección.
  // Al capitán lo dice el folio (`captain_user_id`); a Dirección, esta clave, que se reparte por migración al
  // rol `direccion`. Abre el panel 13+13 (sin cantidades) para firmar; no supervisa ni recuenta.
  COMMERCIAL_INVENTORY_FIRMAR_ACTA = 'COMMERCIAL_INVENTORY_FIRMAR_ACTA',
  // `[ICR.R6c]` (D43, Edgar 2026-12-16) Encender o apagar el inventario real de una sucursal: un TOTAL que no es de prueba
  // sólo se abre donde está encendido, y se enciende cuando el simulacro de esa sucursal está aprobado. Nace sin
  // repartir: la tienen sólo admin y superadmin (acceso total), hasta que Edgar decida a qué papel se le da.
  COMMERCIAL_INVENTORY_HABILITAR_REAL = 'COMMERCIAL_INVENTORY_HABILITAR_REAL',
  // Auditor de recepción por caducidad (Fase WMS-REC, ADR-044): captura foto+OCR + semáforo en la puerta
  COMMERCIAL_INVENTORY_RECIBIR = 'COMMERCIAL_INVENTORY_RECIBIR',
  // Control de Caducidades (Fase P2.6): inspección de anaquel + captura de caducidad → FEFO
  COMMERCIAL_EXPIRY_VER = 'COMMERCIAL_EXPIRY_VER',
  COMMERCIAL_EXPIRY_CAPTURAR = 'COMMERCIAL_EXPIRY_CAPTURAR',
  // Prevención de Inventarios (Fase PREV): expediente de investigación de diferencias (segregado de conteo/reconcile)
  COMMERCIAL_PREVENTION_VER = 'COMMERCIAL_PREVENTION_VER',
  COMMERCIAL_PREVENTION_GESTIONAR = 'COMMERCIAL_PREVENTION_GESTIONAR',

  // Módulo: Comercial — Pedidos y Cobros (Sprint B.2, declarados acá para tener el set completo)
  COMMERCIAL_ORDERS_VER = 'COMMERCIAL_ORDERS_VER',
  COMMERCIAL_ORDERS_CREAR = 'COMMERCIAL_ORDERS_CREAR',
  COMMERCIAL_ORDERS_CONFIRMAR = 'COMMERCIAL_ORDERS_CONFIRMAR',
  COMMERCIAL_ORDERS_CANCELAR = 'COMMERCIAL_ORDERS_CANCELAR',
  COMMERCIAL_ORDERS_FULFILL = 'COMMERCIAL_ORDERS_FULFILL',
  COMMERCIAL_PAYMENTS_REGISTRAR = 'COMMERCIAL_PAYMENTS_REGISTRAR',
  // Fase LM — Última milla: verificar/reversar cobros + gestionar corte de caja del repartidor
  COMMERCIAL_PAYMENTS_VERIFICAR = 'COMMERCIAL_PAYMENTS_VERIFICAR',
  COMMERCIAL_PAYMENTS_REVERSAR = 'COMMERCIAL_PAYMENTS_REVERSAR',
  COMMERCIAL_RIDER_LIQUIDATION_GESTIONAR = 'COMMERCIAL_RIDER_LIQUIDATION_GESTIONAR',

  // Fase SU — Surtido por olas (ADR-067). Vive en el proyecto ALMACÉN, no en Comercial: el pool
  // y la ola son trabajo de piso, no de venta. Sólo se declaran los que gatean algo HOY; el del
  // surtidor (tomar la ola y confirmar líneas) nace con su endpoint en SU.4 — un permiso que no
  // gatea nada es ruido en /admin/roles y nadie sabe si repartirlo ([LC.6.2]).
  COMMERCIAL_PICKING_VER = 'COMMERCIAL_PICKING_VER',
  COMMERCIAL_PICKING_GESTIONAR = 'COMMERCIAL_PICKING_GESTIONAR',

  // Módulo: Comercial — Promociones (Fase G.2)
  COMMERCIAL_PROMOTIONS_VER = 'COMMERCIAL_PROMOTIONS_VER',
  COMMERCIAL_PROMOTIONS_GESTIONAR = 'COMMERCIAL_PROMOTIONS_GESTIONAR',

  // Módulo: MKT — Acuerdos promocionales con proveedor, el formato MKTN001 (`[MKT.1]`).
  // Par PROPIO y no derivado de COMMERCIAL_PROMOTIONS_*: ésas gobiernan el motor de PRECIO que
  // aplica reglas a un pedido; éstas gobiernan el CONVENIO firmado con el proveedor, con su
  // presupuesto, su evidencia y su autorización. Distinto dueño y distinto ciclo de vida.
  MKT_AGREEMENTS_VER = 'MKT_AGREEMENTS_VER',
  MKT_AGREEMENTS_GESTIONAR = 'MKT_AGREEMENTS_GESTIONAR',
  // Tercera clave, FUERA del par: subir la foto de la exhibición es lo que hace la plaza, y no
  // debe arrastrar consigo poder crear ni autorizar un acuerdo (mismo criterio que
  // `FINANCE_PAYMENT_CALENDAR_AUTORIZAR` en TP.6: preparar ≠ autorizar).
  MKT_AGREEMENT_EVIDENCE_SUBIR = 'MKT_AGREEMENT_EVIDENCE_SUBIR',
  // `[PAM.1.7]` El plan anual del proveedor (R1.3, D48): comprometerlo, ajustarlo, cerrarlo, cancelarlo y corregir
  // a qué renglón va un acuerdo. Sólo la jefatura: capturar el borrador lo hace quien gestiona Acuerdos, y
  // comprometer es el acto que vuelve el plan una promesa del proveedor (preparar ≠ autorizar, como TP.6).
  MKT_SUPPLIER_PLANS_AUTORIZAR = 'MKT_SUPPLIER_PLANS_AUTORIZAR',

  // Módulo: Comercial — Telemarketing (Fase E; antes "Televenta" / "Remote Manager")
  COMMERCIAL_TELEVENTA_VER = 'COMMERCIAL_TELEVENTA_VER',
  COMMERCIAL_TELEVENTA_OPERATE = 'COMMERCIAL_TELEVENTA_OPERATE',

  // Submódulo: Telemarketing — Cotizaciones de mayoreo (Fase E.12).
  // Par PROPIO y no derivado de COMMERCIAL_TELEVENTA_*: cotizar es ofrecer un precio, y quien
  // trabaja la cola de llamadas no necesariamente tiene autorizado mover precio. Separarlos
  // ahora es gratis; separarlos después de haberlos repartido juntos no lo es ([LC.6.2]).
  COMMERCIAL_QUOTES_VER = 'COMMERCIAL_QUOTES_VER',
  COMMERCIAL_QUOTES_GESTIONAR = 'COMMERCIAL_QUOTES_GESTIONAR',
  // [COT.21] Sin esta llave cada quien ve sólo las cotizaciones que hizo. Es de Dirección General.
  COMMERCIAL_QUOTES_VER_ALL = 'COMMERCIAL_QUOTES_VER_ALL',
  // [COT.55] Prender o apagar «Solo precio 1 (sin mayoreo)» en una cotización y fijarlo por cliente.
  // De supervisores y Dirección (Edgar, 2026-11-23); quien captura ve el valor pero no lo mueve.
  COMMERCIAL_QUOTES_PRECIO_LISTA = 'COMMERCIAL_QUOTES_PRECIO_LISTA',

  // Fase V — Vendedor de campo con OCR de ticket
  CAPTURE_TICKET_USE = 'CAPTURE_TICKET_USE',

  // Acceso a la app de vendedor standalone (gate administrable desde /admin/roles)
  VENDOR_APP_ACCESS = 'VENDOR_APP_ACCESS',

  // Módulo: Comercial — Cierre de ruta (tickets venta/carga/combustible)
  ROUTE_TICKET_CAPTURE = 'ROUTE_TICKET_CAPTURE', // vendedor: subir/ver sus tickets
  ROUTE_CONTROL_VER = 'ROUTE_CONTROL_VER', // admin: ver todos + reportes de ruta

  // Módulo: Logística — Flotilla y choferes (Fase J)
  LOGISTICS_FLEET_VER = 'LOGISTICS_FLEET_VER',
  LOGISTICS_FLEET_GESTIONAR = 'LOGISTICS_FLEET_GESTIONAR',

  // RD.4 — gasto de flota de Ruta Directa (logistics.route_expenses). Permiso propio:
  // el gasto se captura contra la RUTA y lo lleva quien administra la flota, no quien
  // consulta unidades. GESTIONAR = capturar, corregir y reclasificar.
  LOGISTICS_ROUTE_EXPENSES_VER = 'LOGISTICS_ROUTE_EXPENSES_VER',
  LOGISTICS_ROUTE_EXPENSES_GESTIONAR = 'LOGISTICS_ROUTE_EXPENSES_GESTIONAR',

  // Módulo: Logística — Embarques (state machine)
  LOGISTICS_SHIPMENTS_VER = 'LOGISTICS_SHIPMENTS_VER',
  LOGISTICS_SHIPMENTS_GESTIONAR = 'LOGISTICS_SHIPMENTS_GESTIONAR',
  // [EMB.56] La guía de reparto: la hoja de ruta del chofer, sin dinero (el chofer no cobra).
  // Es la ÚNICA clave del rol `chofer`; los roles que ya ven embarques la reciben también.
  LOGISTICS_GUIA_REPARTO_VER = 'LOGISTICS_GUIA_REPARTO_VER',

  // Módulo: Logística — Guías + destinatarios
  LOGISTICS_GUIDES_VER = 'LOGISTICS_GUIDES_VER',
  LOGISTICS_GUIDES_GESTIONAR = 'LOGISTICS_GUIDES_GESTIONAR',
  // Fase LM-K — despacho a domicilio desde folio Kepler (persona de tienda captura + asigna)
  LOGISTICS_HOME_DISPATCH = 'LOGISTICS_HOME_DISPATCH',

  // Módulo: Logística — Costos del viaje
  LOGISTICS_EXPENSES_VER = 'LOGISTICS_EXPENSES_VER',
  LOGISTICS_EXPENSES_GESTIONAR = 'LOGISTICS_EXPENSES_GESTIONAR',

  // Módulo: Logística — Liquidaciones y períodos
  LOGISTICS_PAYROLL_VER = 'LOGISTICS_PAYROLL_VER',
  LOGISTICS_PAYROLL_GESTIONAR = 'LOGISTICS_PAYROLL_GESTIONAR',

  // [EMB.43] Módulo: Logística — Pagos de viaje (comisión, viáticos y carga por caja). Permiso
  // propio: quien arma la catorcena (Logística) no es quien administra embarques ni gastos.
  // VER = la bandeja, la catorcena y las tarifas; GESTIONAR = capturar tripulación, horario y
  // cargadores, y armar el vale de cada persona.
  LOGISTICS_PAGOS_VER = 'LOGISTICS_PAGOS_VER',
  LOGISTICS_PAGOS_GESTIONAR = 'LOGISTICS_PAGOS_GESTIONAR',

  // [FCU.3.9] Módulo: Logística — Costo por unidad (lo que hacía la hoja «TRANSPORTES 2026»).
  // VER = el tablero, el detalle, la bandeja, el presupuesto y la reposición; GESTIONAR = asignar
  // gastos de Kepler a su unidad, editar la ficha y el presupuesto, capturar nómina administrativa
  // y odómetro. ⚠️ Salarios y nómina administrativa sólo se VEN con GESTIONAR (dato sensible).
  LOGISTICS_COSTO_UNIDAD_VER = 'LOGISTICS_COSTO_UNIDAD_VER',
  LOGISTICS_COSTO_UNIDAD_GESTIONAR = 'LOGISTICS_COSTO_UNIDAD_GESTIONAR',

  // Módulo: Logística — Configuración financiera (factores, costo km)
  LOGISTICS_CONFIG_GESTIONAR = 'LOGISTICS_CONFIG_GESTIONAR',
  // [EMB.28.1] Cambiar una tarifa YA FIJADA (comisión por ruta, viático, maniobra de carga):
  // capturarla la primera vez es de _CONFIG_GESTIONAR; cambiarla, borrarla o desactivarla, de
  // éste. FUERA de todo MODULE_GROUP (molde TP.6 / RE.30): se reparte por migración.
  LOGISTICS_TARIFAS_AUTORIZAR = 'LOGISTICS_TARIFAS_AUTORIZAR',

  // Módulo: Logística — Carta Porte 3.1 (CFDI Traslado vía PAC)
  LOGISTICS_CARTAPORTE_VER = 'LOGISTICS_CARTAPORTE_VER',
  LOGISTICS_CARTAPORTE_GESTIONAR = 'LOGISTICS_CARTAPORTE_GESTIONAR',

  // ── Reparto / Última Milla (proyecto propio — ADR-027) ────────────────
  // Dominio autosuficiente: NO depende de ORDERS_*/PAYMENTS_*/LOGISTICS_*.
  // DESPACHAR = persona de tienda (captura folio, asigna repartidor+moto, ve
  // tracking y KPIs). ENTREGAR = repartidor (ve su ruta, cierra parada, cobra,
  // arqueo ciego). Reemplazan el uso prestado de LOGISTICS_HOME_DISPATCH +
  // COMMERCIAL_ORDERS_FULFILL + COMMERCIAL_PAYMENTS_REGISTRAR + LOGISTICS_SHIPMENTS_VER.
  REPARTO_DESPACHAR = 'REPARTO_DESPACHAR',
  REPARTO_ENTREGAR = 'REPARTO_ENTREGAR',

  // ── Comercial — Carga al camión (feature propia, no arrastra Pedidos) ──
  COMMERCIAL_CARGA_VER = 'COMMERCIAL_CARGA_VER',
  COMMERCIAL_CARGA_GESTIONAR = 'COMMERCIAL_CARGA_GESTIONAR',

  // ── Comercial — Diario de movimientos de stock (feature propia, no Inventario) ──
  COMMERCIAL_MOVEMENTS_VER = 'COMMERCIAL_MOVEMENTS_VER',
  COMMERCIAL_MOVEMENTS_GESTIONAR = 'COMMERCIAL_MOVEMENTS_GESTIONAR',

  // ── Fase AZ — permisos jerárquicos (App → Proyecto → Módulo) ──────────
  // Nacen al partir permisos que antes gateaban varios módulos a la vez, para
  // que cada módulo tenga los suyos. Backfill determinista en la migración.
  // Ver docs/IMPLEMENTACION/FASES/FASE_AZ_AUTHZ_JERARQUICO.md.
  ROLES_VER = 'ROLES_VER',
  // `[AZ.2]` Tres pantallas que colgaban de `USUARIOS_GESTIONAR` y NO son administrar personas.
  // El permiso de dar de alta gente abria ademas la salud de la base de datos, el catalogo de
  // areas de gasto de Finanzas y los promotores de marca: tres oficios distintos, tres riesgos
  // distintos. Se reparten a quien hoy tiene `USUARIOS_GESTIONAR` (estado vivo), asi que nadie
  // pierde acceso; lo que cambia es que a partir de ahora se pueden dar por separado.
  PLATFORM_HEALTH_VER = 'PLATFORM_HEALTH_VER',
  // `[PAS.2.1]` Pregúntale a la Suite (ADR-137): el agente lee TODO prod con un rol de sólo lectura
  // (nómina, banco incluidos). Por eso la llave es propia y sólo se reparte a Edgar y Dirección (D1).
  PLATFORM_AGENTE_PREGUNTAR = 'PLATFORM_AGENTE_PREGUNTAR',
  FINANCE_EXPENSE_AREAS_GESTIONAR = 'FINANCE_EXPENSE_AREAS_GESTIONAR',
  COMMERCIAL_PROMOTERS_GESTIONAR = 'COMMERCIAL_PROMOTERS_GESTIONAR',
  // COMMERCIAL_ANALYTICS_VER = paraguas del Command Center + endpoints agregados
  // (overview/network/top-*/erp-*). Cada REPORTE tiene su propio permiso abajo
  // para poder acotar un rol a un solo reporte sin abrir todo el analytics.
  COMMERCIAL_ANALYTICS_VER = 'COMMERCIAL_ANALYTICS_VER',
  COMMERCIAL_SELLOUT_VER = 'COMMERCIAL_SELLOUT_VER',
  // `[MR.PERM]` Rentabilidad (`/comercial/rentabilidad`, Fase MR) era el ÚNICO reporte de esta
  // familia sin permiso propio: lo abría el paraguas `COMMERCIAL_ANALYTICS_VER`, o sea que dárselo
  // a alguien para que viera el margen le abría además Command Center, Ventas generales y Wincaja.
  // Es la regla que esta misma sección ya declaraba —«cada REPORTE tiene su propio permiso abajo»—
  // y que a esta pantalla no se le había aplicado. Se reparte a quien hoy tiene el paraguas, leído
  // del estado vivo: nadie pierde acceso.
  COMMERCIAL_PROFITABILITY_VER = 'COMMERCIAL_PROFITABILITY_VER',
  // BI — sub-modulo "Analisis" (Sell-Out BI): explica el cambio, preguntale,
  // radar de anomalias. Lee el mismo SellOutReport; se reparte a los roles que
  // ya tienen COMMERCIAL_SELLOUT_VER (mig 20260907130000). El reporte base no se toca.
  COMMERCIAL_SELLOUT_ANALYSIS_VER = 'COMMERCIAL_SELLOUT_ANALYSIS_VER',
  // BI.9 — capturar/editar metas de venta (commercial.sales_targets). Leerlas va con
  // ANALYSIS_VER; escribirlas es management -> permiso GESTIONAR propio.
  COMMERCIAL_SELLOUT_TARGETS_GESTIONAR = 'COMMERCIAL_SELLOUT_TARGETS_GESTIONAR',
  COMMERCIAL_SALIDAS_VER = 'COMMERCIAL_SALIDAS_VER',
  COMMERCIAL_ROUTE_SALES_VER = 'COMMERCIAL_ROUTE_SALES_VER',
  // RD.31 — registrar el CONTEO FISICO de un camion. Permiso PROPIO y no colgado de
  // ROUTE_SALES_VER: un conteo no es una lectura, es lo que MUEVE el inventario publicado de
  // esa ruta (resetea el saldo y manda a cero lo que no lista). Quien cuenta el camion no es
  // necesariamente quien cuenta el almacen, asi que tampoco se reusa INVENTORY_CONTAR.
  COMMERCIAL_ROUTE_COUNT_REGISTRAR = 'COMMERCIAL_ROUTE_COUNT_REGISTRAR',
  // RD.6 — comisiones de Ruta Directa. Permiso PROPIO y no colgado de ROUTE_SALES_VER:
  // ver cuánto vendió una ruta y ver cuánto cobra su chofer son dos cosas distintas, y
  // esto último es nómina. GESTIONAR = calcular y configurar (padrón, tabulador, bonos).
  // `[RD.101]` (D6, firmada por Edgar): aprobar y marcar pagada YA NO cuelgan de GESTIONAR.
  // Calcula Comercial, aprueba Dirección, paga Finanzas — y nadie aprueba lo que calculó.
  COMMERCIAL_COMMISSIONS_VER = 'COMMERCIAL_COMMISSIONS_VER',
  COMMERCIAL_COMMISSIONS_GESTIONAR = 'COMMERCIAL_COMMISSIONS_GESTIONAR',
  COMMERCIAL_COMMISSIONS_APROBAR = 'COMMERCIAL_COMMISSIONS_APROBAR',
  COMMERCIAL_COMMISSIONS_PAGAR = 'COMMERCIAL_COMMISSIONS_PAGAR',
  // `[RD.C2.5]` Explicar por qué difiere lo tecleado de lo que armaría la Suite. No calcula,
  // no aprueba ni paga: es el trabajo de Prevención al cotejar las solicitudes de la catorcena.
  COMMERCIAL_COMMISSIONS_CONCILIAR = 'COMMERCIAL_COMMISSIONS_CONCILIAR',
  // `[RD.C2.6]` Decidir a qué sucursal, proyecto (presupuesto) y departamento de Kepler va cada
  // solicitud de comisiones. No explica diferencias, no aprueba ni paga.
  COMMERCIAL_COMMISSIONS_IMPUTAR = 'COMMERCIAL_COMMISSIONS_IMPUTAR',
  // `[RD.C1.6]` Prevención da su visto bueno a la corrida de una catorcena, o la devuelve con su
  // motivo. Sin visto bueno, Dirección no la aprueba (lo frena un disparador en la base).
  COMMERCIAL_COMMISSIONS_REVISAR = 'COMMERCIAL_COMMISSIONS_REVISAR',
  // `[RD.57]` /comercial/ruta-directa/rentabilidad — ¿la ruta GANA dinero?, que no es
  // la misma pregunta que cuánto vendió ni que cuánto cobra su chofer. Permiso PROPIO y
  // no COMMERCIAL_ROUTE_SALES_VER: esta pantalla publica el gasto del departamento, que
  // incluye nómina, SUA y comisiones ($3.2M de la familia `personal` en 2026), y los
  // supervisores de ruta tienen ROUTE_SALES. Tampoco cuelga de COMMISSIONS_VER: ahí se
  // ve lo que cobra cada persona, acá el resultado de la operación.
  COMMERCIAL_ROUTE_PROFIT_VER = 'COMMERCIAL_ROUTE_PROFIT_VER',
  // /comercial/documentos (AX.2, facturas de venta + anexo imprimible). Nació
  // reusando COMMERCIAL_ORDERS_VER, así que no se podía asignar sin dar Pedidos
  // ni quitar sin quitarlos. Backfill ← ORDERS_VER en 20260825120000.
  COMMERCIAL_SALES_DOCS_VER = 'COMMERCIAL_SALES_DOCS_VER',
  // /comercial/tickets (Fase TK) — buscar CUALQUIER folio de venta y reimprimirlo.
  // Permiso PROPIO y no COMMERCIAL_SALES_DOCS_VER, aunque se reparta calcando a ése:
  // aquel gatea SOLO telemarketing (U/D/8) y éste alcanza además el ticket de mostrador
  // (U/D/10, 30k docs/30d) y los pedidos propios. Compartirlos haría imposible dar uno
  // sin el otro — el mismo error que AX ya pagó al nacer reusando ORDERS_VER.
  // Reparto ← SALES_DOCS_VER en la migración 20260918140000.
  COMMERCIAL_TICKETS_VER = 'COMMERCIAL_TICKETS_VER',
  // Traspasos NO tiene permiso propio nuevo: reusa el ya existente
  // LOGISTICS_TRANSFERS_VER (la ruta /logistica/traspasos ya lo usa).
  COMMERCIAL_CUSTOMERS360_VER = 'COMMERCIAL_CUSTOMERS360_VER',
  COMMERCIAL_HISTORICAL_VER = 'COMMERCIAL_HISTORICAL_VER',
  COMMERCIAL_DEADSTOCK_VER = 'COMMERCIAL_DEADSTOCK_VER',
  COMMERCIAL_INVHEALTH_VER = 'COMMERCIAL_INVHEALTH_VER',
  // Existencia — la matriz producto × almacén, en vivo desde el ODS. Vive en DOS proyectos
  // (Almacén y Compras) con UN solo permiso, calcando el precedente de Caducidades
  // (/almacen/inventory/caducidades + /tienda/caducidades comparten COMMERCIAL_EXPIRY_VER).
  // SIN prefijo de proyecto a propósito: un ALMACEN_* sería falso — vive en los dos, y ese
  // prefijo no existe (Almacén reusa COMMERCIAL_*). Precedentes de nombre pelado: RUTAS_VER,
  // RECONCILIATION_VER.
  // _GESTIONAR gatea el EXPORT del dataset valuado (privilegio real: es la existencia de toda
  // la red a costo). No gatea una bandeja de arbitraje de unidad porque esa bandeja NO EXISTE
  // todavía — verificado, no supuesto; se agrega cuando exista.
  EXISTENCIA_VER = 'EXISTENCIA_VER',
  EXISTENCIA_GESTIONAR = 'EXISTENCIA_GESTIONAR',
  // Análisis BI — el espacio de indicadores cruzados de Almacén (/almacen/analisis-bi).
  // Permiso PROPIO y no un COMMERCIAL_* reusado: el módulo existe sólo en Almacén (a diferencia
  // de EXISTENCIA_*, que vive en dos proyectos y por eso va sin prefijo), y compartirlo con
  // INVHEALTH/DEADSTOCK haría imposible dar el BI sin dar esas dos pantallas, ni quitarlo sin
  // quitarlas. Precedentes de clave con prefijo propio de superficie: STORE_*, REPARTO_*.
  // Sin _GESTIONAR: la pantalla todavía no escribe nada, y un gate sin acción que gatear es un
  // permiso muerto (ADR-054). Se agrega cuando exista la acción.
  ALMACEN_BI_VER = 'ALMACEN_BI_VER',
  // `[GP.1]` Tablero de pedidos Kepler U-D-40 (/almacen/pedidos). Clave PROPIA y no
  // COMMERCIAL_PICKING_VER: el tablero lo ven telemarketing y facturación, y con la de surtido
  // también se les abría Reparto › Surtido. Sin _GESTIONAR: el tablero sólo lee (ADR-086).
  ALMACEN_PEDIDOS_VER = 'ALMACEN_PEDIDOS_VER',
  // `[MCP.39]` El MISMO Tablero, recortado a la preventa (`PD-`) de las sucursales del alcance. Para la
  // caja de la ruta vecinal, que revisa, cobra e imprime la guía de esos pedidos y necesita ver en qué
  // etapa va cada uno, pero no los de Telemarketing ni los de mostrador. El recorte lo hace el SERVIDOR
  // (no consulta Kepler); con ALMACEN_PEDIDOS_VER manda ésa. Nace SIN repartir: se da por persona desde
  // Personas › Acceso (medido el 2026-12-05: `cajero` tiene 28 personas activas y sólo una lo pidió).
  ALMACEN_PEDIDOS_PREVENTA_VER = 'ALMACEN_PEDIDOS_PREVENTA_VER',
  // `[GP.12.3]` «Reintentar» una escritura a Kepler (SURTIDO, CHECADO, EMBARCADO) que la Suite no pudo hacer, en
  // /almacen/pedidos-por-capturar. Clave PROPIA por acto (ley 8): ver la bandeja es ALMACEN_PEDIDOS_VER (lectura);
  // reintentar manda otra vez una escritura al ERP. Nace SIN repartir: a quién se da lo decide Edgar.
  ALMACEN_KEPLER_REINTENTAR = 'ALMACEN_KEPLER_REINTENTAR',
  // `[MCP.5]` Guías de carga de preventa (Fase MCP, ADR-089) — /almacen/pedidos/guias. Clave PROPIA:
  // la imprime la CAJERA (que no tiene ninguna clave de pedidos: medido, `cajero` sólo tiene el
  // arqueo) y en MCP.7 recibe contra ella la liquidación del repartidor. Se reparte por migración
  // a quien ya cuenta la caja (roles con STORE_ARQUEO_CAPTURAR), en la misma entrega ([LC.6.2]).
  PREVENTA_GUIAS_GESTIONAR = 'PREVENTA_GUIAS_GESTIONAR',
  // `[MCP.40.2.2]` Cobrar la preventa en Kepler: la Suite ESCRIBE el ticket de caja del pedido revisado y su factura no
  // fiscal (anexo TK, ADR-132). Llave de ACCIÓN y propia (D15): escribir en el ERP no es lo mismo que ver la guía. Nace SIN
  // repartir: se da por persona a quien cobra (la cajera de la ruta vecinal), y sin el interruptor encendido no escribe.
  PREVENTA_COBRAR_EN_KEPLER = 'PREVENTA_COBRAR_EN_KEPLER',
  // `[MCP.71]` Abrir en Kepler la caja de la ruta (anexo TK §19, D-71.2): sustituye a la contraseña del gerente en Kepler, así
  // que va aparte de la de cobrar. Nace SIN repartir: sólo las encargadas, por persona.
  PREVENTA_ABRIR_CAJA_KEPLER = 'PREVENTA_ABRIR_CAJA_KEPLER',
  // `[MCP.72]` Devoluciones de preventa (anexo DV): registrar es de la caja; autorizar, de la encargada y la auxiliar. Van aparte
  // porque nadie autoriza lo que registró. Nacen SIN repartir: por persona, no por rol (`encargado_tienda` lo tienen otros puestos).
  PREVENTA_DEVOLUCION_REGISTRAR = 'PREVENTA_DEVOLUCION_REGISTRAR',
  PREVENTA_DEVOLUCION_AUTORIZAR = 'PREVENTA_DEVOLUCION_AUTORIZAR',
  // `[UB.0]` Ubicaciones de mercancía (Fase UB, ADR-090) — /almacen/ubicaciones. Claves PROPIAS y
  // no COMMERCIAL_INVENTORY_*: hoy las ubicaciones cuelgan de INVENTORY_VER/RECIBIR/ASIGNAR, y
  // ASIGNAR es la clave que arma los EQUIPOS DE CONTEO — reusarla dejaría que quien arma equipos
  // también recodifique el almacén. Tres niveles porque son tres trabajos distintos:
  //  · VER        — consultar dónde está cada producto (compras, telemarketing, facturación…).
  //  · ACOMODAR   — el piso: escanear al acomodar, mover, excedente a reserva, cumplir tareas.
  //  · GESTIONAR  — el catálogo: captura masiva, lugar fijo por presentación, mantenimiento, bajas.
  // Se reparten por migración en la misma entrega (20261008*_ub0_ubicaciones_permisos), no quedan
  // sólo declaradas ([LC.6.2]).
  ALMACEN_UBICACIONES_VER = 'ALMACEN_UBICACIONES_VER',
  ALMACEN_UBICACIONES_ACOMODAR = 'ALMACEN_UBICACIONES_ACOMODAR',
  ALMACEN_UBICACIONES_GESTIONAR = 'ALMACEN_UBICACIONES_GESTIONAR',
  // `[WMS-REC.22]` Llegadas al andén (/almacen/inventory/llegadas): qué camiones llegaron, qué
  // traían y si se les capturó la caducidad, en todas las sucursales. Nace SIN repartir a
  // propósito: hoy sólo la ve el modo god (superadmin y admin pasan todas las claves). Que sea una
  // clave y no un candado por rol deja dársela mañana a otro puesto desde Roles, sin tocar código.
  ALMACEN_LLEGADAS_VER = 'ALMACEN_LLEGADAS_VER',
  // `[ICR.SB.1]` Salidas de bodega (/almacen/salidas-bodega): el almacenista registra lo que saca de la
  // bodega para surtir el piso (producto, cantidad con su unidad, caducidad) y lo cancela con motivo si se
  // equivocó. Dos claves: quien registra y quien sólo consulta la lista (el gerente). Repartidas por
  // migración en la misma entrega (anexo de preconteo § M8, decisiones de Edgar del 2026-12-20).
  ALMACEN_SALIDAS_BODEGA_REGISTRAR = 'ALMACEN_SALIDAS_BODEGA_REGISTRAR',
  ALMACEN_SALIDAS_BODEGA_VER = 'ALMACEN_SALIDAS_BODEGA_VER',
  // `[GP.3c]` Consola de surtido: quién prioriza la fila (urgentes, hora de salida por destino),
  // libera o cancela un surtido y ajusta el umbral de la tanda. Clave PROPIA y no
  // COMMERCIAL_PICKING_GESTIONAR: ésa la tiene el surtidor, y el que surte no se prioriza a sí
  // mismo. Decisión de Francisco (2026-10-08): coordinador de embarques, encargado de tienda y
  // supervisor (la Gerencia de Zona ya es superadmin).
  ALMACEN_SURTIDO_COORDINAR = 'ALMACEN_SURTIDO_COORDINAR',
  // `[GP.4]` Checar pedidos surtidos: rastrillar, armar las cajas P y etiquetar. Clave PROPIA: el
  // checador nunca checa lo que él surtió (P4), y eso lo cuida el sistema por pedido, no el perfil.
  // Rol `checador` + `almacenista` (mig 20261008143820).
  ALMACEN_CHECADO_GESTIONAR = 'ALMACEN_CHECADO_GESTIONAR',
  // `[GP.15.4]` Cargar la unidad por escaneo (/almacen/embarque): posiciones de embarque, asignar el pedido checado
  // a la unidad, subir cada bulto a su estiba y terminar la carga. Clave PROPIA (quien carga no es quien checa).
  // Mig 20261214155909 la da a `almacenista` y `coordinador_embarques`; el reparto en prod es de Edgar.
  ALMACEN_EMBARQUE_GESTIONAR = 'ALMACEN_EMBARQUE_GESTIONAR',
  // `[RE.ETQ.2.4]` Etiquetas de caja de la orden de entrada (/almacen/etiquetas, TSC TE200): ver la cola,
  // enviar a imprimir y reimprimir. Clave PROPIA: hoy la recepción cuelga de COMMERCIAL_INVENTORY_RECIBIR
  // (el Andén), que en Suc 08 no tiene nadie (medido: 0 almacenistas ahí; reciben los encargados de tienda),
  // y reusarla daría el Andén a quien sólo pega etiquetas. Una clave, que hace (no hay sólo-ver: la pantalla
  // existe para imprimir). Se reparte por migración en la misma entrega ([LC.6.2], regla 20).
  ALMACEN_ETIQUETAS_CAJA = 'ALMACEN_ETIQUETAS_CAJA',
  // ── Autoabasto y Nivelación (Fase AB) — /almacen/autoabasto y /almacen/nivelacion.
  //
  // Claves PROPIAS, no COMPRAS_* reusadas, por una razón de negocio y una medida:
  //  · de negocio — el módulo es del ALMACENISTA y del ENCARGADO; el comprador *recibe* la
  //    solicitud y la gestiona en Compras. Reusar COMPRAS_* volvería a mezclar las dos
  //    audiencias que la fase existe para separar.
  //  · medida — COMPRAS_VER está repartido en 0 de 37 roles (platform_test), así que colgarse
  //    de él dejaría el módulo inalcanzable el día uno, que es justo el bug de LC.6.2.
  //
  // SOLICITAR ≠ AUTORIZAR a propósito (§2 del pedido), y EXCEDER_TOPE es una TERCERA llave, no
  // un AUTORIZAR más grande: el tope de inventario sólo lo pasa dirección comercial o general.
  // Por eso queda FUERA de cualquier MODULE_GROUP — no se otorga "de paquete", igual que
  // FINANCE_PAYMENT_CALENDAR_AUTORIZAR (TP.6), que es el precedente vivo del mismo criterio.
  AUTOABASTO_VER = 'AUTOABASTO_VER',
  AUTOABASTO_SOLICITAR = 'AUTOABASTO_SOLICITAR',
  AUTOABASTO_AUTORIZAR = 'AUTOABASTO_AUTORIZAR',
  AUTOABASTO_EXCEDER_TOPE = 'AUTOABASTO_EXCEDER_TOPE',
  // Mover el umbral del ±50% y los calendarios de temporada. Deciden dirección general y
  // comercial; proponen gerencia de zona, encargado y almacenista (decisión del PM #12).
  AUTOABASTO_POLITICA = 'AUTOABASTO_POLITICA',
  // Nivelación: separado de AUTOABASTO_* porque su público incluye al almacén de ORIGEN, que
  // confirma o rechaza un traspaso sin tener nada que ver con el autoabasto del destino.
  NIVELACION_VER = 'NIVELACION_VER',
  NIVELACION_GESTIONAR = 'NIVELACION_GESTIONAR',
  // `[AB.46]` El módulo «Pendientes de sucursal» (`/sucursal`). Abre la PANTALLA; cada cola de adentro
  // sigue exigiendo la llave de la pantalla que la resuelve (`sucursal-pendientes.registry.ts`).
  SUCURSAL_PENDIENTES_VER = 'SUCURSAL_PENDIENTES_VER',
  // Páginas independientes que estaban bajo un permiso compartido:
  COMMERCIAL_ERP_PROMOS_VER = 'COMMERCIAL_ERP_PROMOS_VER',   // /mkt/erp-promos (promos del ERP)
  COMMERCIAL_VENDOR_SALES_VER = 'COMMERCIAL_VENDOR_SALES_VER', // /comercial/vendor-sales (ventas de vendedor)
  COMMERCIAL_CARTERA_VER = 'COMMERCIAL_CARTERA_VER',
  COMMERCIAL_CARTERA_GESTIONAR = 'COMMERCIAL_CARTERA_GESTIONAR',
  /** `[MV.1]` Monitoreo vecinal: lo que hace cada vendedor, surtidor y cajera de la preventa. */
  COMMERCIAL_MONITOREO_VECINAL_VER = 'COMMERCIAL_MONITOREO_VECINAL_VER',
  // `[MCP.3.11]` Cambiar la sucursal de surtido de una ruta (commercial.route_warehouses), SIN el resto
  // de administrar cartera. Es lo que el supervisor de ventas necesita en «Asignar rutas». El servidor
  // sigue recortando por tipo de ruta (el vecinal sólo toca vecinales).
  COMMERCIAL_ROUTE_WAREHOUSE_GESTIONAR = 'COMMERCIAL_ROUTE_WAREHOUSE_GESTIONAR',
  COMMERCIAL_PRODUCTS_VER = 'COMMERCIAL_PRODUCTS_VER',
  COMMERCIAL_PRODUCTS_GESTIONAR = 'COMMERCIAL_PRODUCTS_GESTIONAR',
  COMMERCIAL_THOT_VER = 'COMMERCIAL_THOT_VER',
  COMMERCIAL_THOT_GESTIONAR = 'COMMERCIAL_THOT_GESTIONAR',
  // `[AUTHZ-HARD.1]` Superficie INTERNA de inteligencia (hallazgos/diagnósticos/acciones/autonomía/
  // señales agregadas). Antes esas lecturas colgaban de ORDERS_VER/CUSTOMERS_VER, que `customer_b2b`
  // tiene → un cliente veía el back-office. Se separa en su propia clave, que el cliente NO recibe.
  COMMERCIAL_INTELLIGENCE_VER = 'COMMERCIAL_INTELLIGENCE_VER',
  TRADE_ROUTE_PLAN_VER = 'TRADE_ROUTE_PLAN_VER',
  TRADE_ROUTE_PLAN_GESTIONAR = 'TRADE_ROUTE_PLAN_GESTIONAR',
  LOGISTICS_TRANSFERS_VER = 'LOGISTICS_TRANSFERS_VER',
  PORTAL_B2B_ACCESS = 'PORTAL_B2B_ACCESS',

  // ── Proyecto Finanzas (egresos contables, CxP, hallazgos) ─────────────
  // Separado de ventas: un rol contable no debe arrastrar permisos comerciales.
  FINANCE_EXPENSES_VER = 'FINANCE_EXPENSES_VER',
  // [IG.1.4] El otro lado del libro: ingresos contables (pólizas 401). Permiso PROPIO y no un
  // alias de egresos — hay roles que deben ver la venta sin ver el gasto, y al revés.
  FINANCE_INCOME_VER = 'FINANCE_INCOME_VER',
  // [CSU.1] Cortes/Sucursales: corte de caja POS → cobro → arqueo del turno, por sucursal.
  // Sólo lectura; se reparte a quien ya ve los ingresos contables.
  FINANCE_CORTES_VER = 'FINANCE_CORTES_VER',
  // [CSU.41] Convertir en Kepler los tickets de contado que ninguna factura cubrió (UD1201, ADR-129): confirmar un
  // día-sucursal y la Suite lo escribe. Propia y no VER: ver es leer; esto escribe un documento con póliza en el ERP.
  // ⛔ D7 (anexo TF): a quién se reparte lo decide Edgar. Sin repartirla en prod, el módulo no está entregado (regla 20).
  FINANCE_CORTES_CONVERTIR = 'FINANCE_CORTES_CONVERTIR',
  // [CSU.GL.4] Pedirle a Kepler la factura global de contado de un día, que Kepler TIMBRA ante el SAT (sin vuelta atrás; sólo la
  // cancelación). Propia y no CONVERTIR: aquélla escribe facturas no fiscales, y la hace Ingresos; ésta, Contabilidad (D4).
  FINANCE_CORTES_TIMBRAR_GLOBAL = 'FINANCE_CORTES_TIMBRAR_GLOBAL',
  // MAAT (ADR-028) — chat AI de finanzas + gestión de hallazgos/conocimiento
  FINANCE_AI_CHAT = 'FINANCE_AI_CHAT',
  FINANCE_FINDINGS_GESTIONAR = 'FINANCE_FINDINGS_GESTIONAR',
  // Conciliación bancaria (CB / ADR-033) — permiso propio del módulo Bancos.
  FINANCE_BANK_VER = 'FINANCE_BANK_VER',
  FINANCE_BANK_GESTIONAR = 'FINANCE_BANK_GESTIONAR',
  // [CB-TR] Confirmar un traspaso entre cuentas propias para que la Suite escriba el `N-A-26` en
  // Kepler. Propia y no `FINANCE_BANK_GESTIONAR`, por lo mismo que `FINANCE_CORTES_CONVERTIR`: ése
  // sube estados de cuenta y reclasifica movimientos —trabajo sobre nuestros libros—, y esto
  // escribe un documento con póliza en el ERP. ⛔ Medido en prod el 2026-12-05: las MISMAS 37
  // personas tenían VER y GESTIONAR (cero de sólo lectura), así que quien podía abrir Bancos podía
  // escribir en Kepler — `marketing` y `gerente_compras` incluidos.
  FINANCE_BANK_TRASPASO_CONFIRMAR = 'FINANCE_BANK_TRASPASO_CONFIRMAR',
  // [CB.112] Confirmar el reparto de una compra con la tarjeta empresarial (DTJ5) para que la Suite escriba en Kepler
  // su solicitud X-A-15, su gasto X-A-10 y su pago X-D-26. Propia por lo mismo que la de los traspasos: escribe tres
  // documentos con póliza en el ERP. Y distinta de ella: confirmar un traspaso no decide a qué departamento va la
  // gasolina.
  FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR = 'FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR',
  // [CAU.1.3] Registrar el cobro de un cliente desde un depósito del banco: la Suite le pide a Kepler el alta de un cobro
  // CFDI U-A-7 y Kepler lo TIMBRA ante el SAT (sin vuelta atrás; sólo la cancelación). D4 de [CC.38]: llave propia por
  // el acto, a credito_cobranza. Además exige el interruptor de la sucursal, que nace apagado.
  FINANCE_BANK_COBRO_CLIENTE_REGISTRAR = 'FINANCE_BANK_COBRO_CLIENTE_REGISTRAR',
  // [CAU.1.6] Atender los cobros que la Suite registró en Kepler y Kepler no timbró: el aviso de la campana a las 48 h.
  // Edgar, 2026-12-15: a Crédito y Cobranza y a Tesorería.
  FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE = 'FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE',
  // [CSU.51] «Depósitos por identificar»: decir de quién es un depósito del banco. Tres llaves porque son tres papeles (D10,
  // 2026-12-16): la gestora, las sucursales; telemarketing y Crédito, sus clientes; Tesorería, el resto (ve las tres listas y
  // es la única que dice «no es venta»). Ninguna abre Bancos ni trae un saldo, y ninguna escribe en Kepler.
  FINANCE_BANK_IDENTIFICAR_TIENDAS = 'FINANCE_BANK_IDENTIFICAR_TIENDAS',
  FINANCE_BANK_IDENTIFICAR_CLIENTES = 'FINANCE_BANK_IDENTIFICAR_CLIENTES',
  FINANCE_BANK_IDENTIFICAR_RESTO = 'FINANCE_BANK_IDENTIFICAR_RESTO',
  // [CAU.8.3] «Depósitos» (Crédito): ver qué cobro de crédito todavía no está en el banco. Sólo lee. D23, firmada por Edgar
  // el 2026-12-21: Crédito y Cobranza, Finanzas operativo, Tesorería y Dirección. Llave propia para no darle Depósitos a
  // Telemarketing (que tiene la de identificar clientes).
  FINANCE_CREDITO_DEPOSITOS_VER = 'FINANCE_CREDITO_DEPOSITOS_VER',
  // Comprobantes de Cobranza (CC) — adjuntar ficha de depósito + OCR a un cobro
  // de Kepler (UA0501). VER = capturista adjunta; GESTIONAR = revisor valida/rechaza.
  FINANCE_COLLECTIONS_VER = 'FINANCE_COLLECTIONS_VER',
  FINANCE_COLLECTIONS_GESTIONAR = 'FINANCE_COLLECTIONS_GESTIONAR',
  // Comprobantes de Pago a Proveedor (CC ext) — adjuntar comprobante de
  // transferencia + OCR a un pago de Kepler (XD2501). VER = capturista adjunta;
  // GESTIONAR = revisor valida/rechaza.
  FINANCE_PAYMENTS_VER = 'FINANCE_PAYMENTS_VER',
  FINANCE_PAYMENTS_GESTIONAR = 'FINANCE_PAYMENTS_GESTIONAR',
  // Fase TP.6 (ADR-064) — separación de funciones: quien PREPARA el lote del Calendario de
  // Pagos (FINANCE_PAYMENTS_GESTIONAR) NO es quien lo AUTORIZA. Permiso deliberadamente NO
  // incluido en ningún MODULE_GROUP (para que no se otorgue "de paquete") — se reparte por
  // migración a roles de gerencia/dirección. Mismo permiso autoriza el cambio de cuenta
  // bancaria de un proveedor (TP.7) — un solo "autorizador" de Finanzas para todo el módulo.
  FINANCE_PAYMENT_CALENDAR_AUTORIZAR = 'FINANCE_PAYMENT_CALENDAR_AUTORIZAR',
  // `[PGP.229]` Decidir si una factura recibida fuera de norma fiscal (uso S01, régimen distinto de 612) se usa o no
  // (anexo NF). Sin esa decisión el Calendario no la autoriza. Clave PROPIA y fuera de todo MODULE_GROUP, como
  // FINANCE_PAYMENT_CALENDAR_AUTORIZAR: basta una firma, de Administración o de Contabilidad (D-NF2), y se reparte
  // por migración sólo a `contabilidad` y `direccion` (Francisco, 2026-11-26).
  FINANCE_CFDI_NORMA_DECIDIR = 'FINANCE_CFDI_NORMA_DECIDIR',
  // `[PGP.213]` Los contratos que sustentan los cargos que el banco cobra solo (anexo CR, DCR1: «el sistema propone,
  // Tesorería confirma»): proponer, dar de alta, corregir una propuesta, confirmar, terminar, rechazar y subir su PDF.
  // Clave PROPIA: `FINANCE_PAYMENTS_GESTIONAR` la tienen también Marketing, Compras, Crédito y Contabilidad (medido en
  // prod el 2026-11-26). Ver los contratos es `FINANCE_PAYMENTS_VER`. Fuera de todo MODULE_GROUP (molde TP.6): se reparte
  // por migración a tesoreria, finanzas_operativo y finanzas (Francisco, 2026-11-26).
  FINANCE_CHARGE_CONTRACTS_GESTIONAR = 'FINANCE_CHARGE_CONTRACTS_GESTIONAR',
  // `[PGP.257]` Liberar a mano una factura de sucursal «por confirmar» (corte del 1-oct) con su motivo; al liberarla, sus
  // copias de Oficinas sin pagar quedan bloqueadas (sólo se paga una). Es el candado contra el pago doble: clave PROPIA,
  // no `FINANCE_PAYMENTS_GESTIONAR` (la tienen 10 roles). Se reparte por migración a tesoreria, finanzas y
  // finanzas_operativo (Francisco, 2026-12-08).
  FINANCE_CORTE_LIBERAR = 'FINANCE_CORTE_LIBERAR',
  // Fase CG (ADR-070) — Caja General: la plataforma pasa a ser la FUENTE PRINCIPAL de los
  // ingresos y egresos de efectivo (hoy se capturan en el Access `Control`). Permisos PROPIOS:
  // hasta ahora los 15 endpoints de /finanzas/caja colgaban de FINANCE_BANK_VER, que es de
  // Bancos. VER = consulta; GESTIONAR = captura el movimiento; AUTORIZAR = cierra el corte.
  // AUTORIZAR va deliberadamente FUERA de todo MODULE_GROUP (molde TP.6): capturar ≠ autorizar,
  // y un permiso que se otorga "de paquete" no separa funciones.
  FINANCE_CAJA_VER = 'FINANCE_CAJA_VER',
  FINANCE_CAJA_GESTIONAR = 'FINANCE_CAJA_GESTIONAR',
  FINANCE_CAJA_AUTORIZAR = 'FINANCE_CAJA_AUTORIZAR',
  // `[LE.6.9]` Quien la tiene ve la VENTANILLA en `/finanzas/caja-general` en lugar de Captura (D34:
  // un solo sistema por persona). Es el interruptor del cambio: se reparte persona por persona
  // mientras se prueba y a todos el día del cambio. No da acceso por sí sola: la ruta sigue pidiendo
  // VER, GESTIONAR o AUTORIZAR, y la API las suyas. Fuera de todo MODULE_GROUP.
  FINANCE_CAJA_VENTANILLA = 'FINANCE_CAJA_VENTANILLA',
  // CAOS — caja fuerte de efectivo (sistema externo, Fase CS). Sólo lectura por ahora: el reporte
  // de movimientos (depósitos/dispensaciones por denominación). Permiso propio y no un alias de
  // FINANCE_CAJA_VER porque es otro circuito de efectivo (bóveda virtual, dispensaciones).
  FINANCE_CAOS_VER = 'FINANCE_CAOS_VER',
  // `[CGA-A.57]` A qué movimientos de Caja General se vinculó cada movimiento de CAOS. Aparte de
  // FINANCE_CAOS_VER porque esa la tienen 12 puestos (surtidor y marketing incluidos) y ésta es de
  // supervisión: dirección, finanzas y tesorería (Edgar, 2026-10-28).
  FINANCE_CAOS_VINCULOS_VER = 'FINANCE_CAOS_VINCULOS_VER',
  // `[CGA-A.65]` Cerrar (autorizar por la zona) la hoja de gastos de zona, o cancelarla antes de que
  // finanzas la apruebe. Es la firma «Autorización del jefe de zona» del Excel: clave propia y no
  // FINANCE_EXPENSES_CAPTURAR, que tienen 16 puestos. La aprobación de finanzas es
  // FINANCE_EXPENSES_COMPROBAR (D18 de la Fase LE).
  FINANCE_HOJA_GASTOS_CERRAR = 'FINANCE_HOJA_GASTOS_CERRAR',
  // Cartera de clientes / Partidas vivas (CXC / ADR-048) — estado de cuenta CxC
  // read-only sobre Kepler (kdue). VER = consultar cartera + aging + drill por cliente.
  FINANCE_RECEIVABLES_VER = 'FINANCE_RECEIVABLES_VER',
  /** `[CXC.48]` Corregir teléfonos de la cartera: el del cliente se escribe en Kepler (kdud.c7, cada base donde está); el del vendedor queda en la Suite. */
  FINANCE_CARTERA_TELEFONOS = 'FINANCE_CARTERA_TELEFONOS',
  /** `[GP.A.2]` Autorizar, regresar, rechazar o pasar a Dirección un pedido TELEMARK (bandeja «Por autorizar»). Autorizar y regresar escriben `kdm1.c11` en Kepler. */
  FINANCE_PEDIDOS_AUTORIZAR = 'FINANCE_PEDIDOS_AUTORIZAR',
  /** `[GP.R.2]` Cerrar restos de centavos de clientes con el Ajuste Abono `U-A-30` de Kepler (hasta $10, D-R1), en vez del «Cobro» de centavos que dice que entró dinero y no entró. ⛔ No emite CFDI: la factura PPD queda con su insoluto ante el SAT y el registro lo declara. */
  FINANCE_RESTOS_CERRAR = 'FINANCE_RESTOS_CERRAR',
  // MA (ADR-028/016) — reparto de tareas de conciliación (líder de Finanzas).
  FINANCE_RECON_ASIGNAR = 'FINANCE_RECON_ASIGNAR',
  // MA — marca "recibe tareas de conciliación": define el pool del área de Finanzas
  // al que el motor reparte (solo el equipo real, no cualquiera con acceso a Bancos).
  FINANCE_RECON_RECIBIR = 'FINANCE_RECON_RECIBIR',
  // GX.8 Comprobación de Gastos — scoping por departamento (área). Sin VER_ALL el
  // usuario ve SOLO sus áreas asignadas (users.finance_expense_area_ids); con él, todas.
  FINANCE_EXPENSES_VER_ALL = 'FINANCE_EXPENSES_VER_ALL',
  // Comprobar (validar/rechazar) un gasto. Separado de la captura (FINANCE_EXPENSES_VER).
  FINANCE_EXPENSES_COMPROBAR = 'FINANCE_EXPENSES_COMPROBAR',
  // Capturar: subir folio + comprobante SIN acceso a la bandeja de revisión (rol capturista).
  FINANCE_EXPENSES_CAPTURAR = 'FINANCE_EXPENSES_CAPTURAR',
  // `[PGP.122.19]` Pedir el pago de impuestos y del SUA desde «Mis gastos» (cuentas 760–763 y 601-015). DS60 (Francisco,
  // 2026-12-02): sólo los perfiles de Contabilidad. El servidor la exige al pedir; sin ella el concepto se ve deshabilitado.
  FINANCE_EXPENSES_IMPUESTOS = 'FINANCE_EXPENSES_IMPUESTOS',
  // [GX.71] Ver el HISTORIAL de gastos de toda la empresa (pestaña «Todos» de
  // /finanzas/gastos-historial). Desde [GX.26] era sólo god-mode; esta llave lo abre a una
  // PERSONA sin hacerla superadmin. FUERA de todo MODULE_GROUP y de todo rol — se reparte por
  // persona (identity.user_permissions), mismo criterio que la firma de [GX.17]: darlo a un rol
  // le abriría el gasto de toda la empresa a gente que nadie nombró.
  FINANCE_EXPENSES_HISTORIAL_TODOS = 'FINANCE_EXPENSES_HISTORIAL_TODOS',

  // ── Presupuestos (Fase TP — ADR-064) ──────────────────────────────────
  // Módulo NUEVO: capacidad de pago por fecha + gastos autorizados. Dueño real:
  // rol legado `coordinador_presupuestos`. Separado de FINANCE_PAYMENTS_* porque
  // Presupuestos y Tesorería son responsables distintos del mismo proceso.
  PRESUPUESTOS_VER = 'PRESUPUESTOS_VER',
  PRESUPUESTOS_GESTIONAR = 'PRESUPUESTOS_GESTIONAR',
  // `[PVI.10]` Tercera clave, FUERA del par y FUERA del `MODULE_GROUP` `presupuestos` (molde
  // TP.6): **preparar ≠ autorizar**. Hasta acá `POST budgets/:id/approve` exigía
  // `PRESUPUESTOS_GESTIONAR`, la misma llave que editar — tanto que la descripción de esa clave
  // decía textual «crear **y aprobar** el ejercicio presupuestal». El único freno era no poder
  // auto-aprobar la propia captura, que separa PERSONAS, no FACULTADES.
  //
  // ⚠️ **Medido en prod el 2026-10-09, y el número incomoda: repartirla NO separa a nadie HOY.**
  // `PRESUPUESTOS_GESTIONAR` lo tienen `direccion` (2 personas) y `superadmin` (8) — exactamente
  // los mismos roles que ya tienen `FINANCE_PAYMENT_CALENDAR_AUTORIZAR`, o sea que el precedente
  // "restringido" cubre la misma población. Y 8 de esos 10 son `superadmin`, que **saltea toda
  // comprobación de permiso por NOMBRE DE ROL** (`RolesGuard:102`), así que ningún diseño de
  // permisos los acota.
  //
  // ⭐ Se crea igual, y la razón es de oportunidad, no de efecto inmediato: el hueco real es que
  // **nadie PREPARA** — `finanzas` tiene sólo `VER` y no existe un rol con `GESTIONAR` que no sea
  // Dirección. El día que Finanzas reciba `GESTIONAR` —que es lo que falta— la separación tiene
  // que existir YA; crearla después, con la llave vieja repartida, es la deuda que `[LC.6.2]`
  // documentó. Separarlos ahora es gratis; separarlos después no.
  PRESUPUESTOS_APROBAR = 'PRESUPUESTOS_APROBAR',
  // `[PU.22]` Subir el estimado de ingresos como BORRADOR (no mueve nada hasta que Dirección lo pone vigente con APROBAR). Propia y no
  // GESTIONAR: ésa también fija los topes de pago y mueve partidas, y Finanzas sólo entrega el archivo (decisión de Edgar, 2026-12-15).
  PRESUPUESTOS_INGRESOS_SUBIR = 'PRESUPUESTOS_INGRESOS_SUBIR',

  // ── Supervisor de Movimientos (cuadre / reconciliación) — ADR-029 ─────
  RECONCILIATION_VER = 'RECONCILIATION_VER',
  RECONCILIATION_GESTIONAR = 'RECONCILIATION_GESTIONAR',

  // ── Compras / Reabastecimiento (Fase RA — ADR-030) ────────────────────
  // Permiso INDIVIDUAL por submódulo de /compras (VER lee · GESTIONAR escribe).
  // Pedido = existencia crítica + sugerido + workbook + asistente Thot + settings.
  COMPRAS_PEDIDO_VER = 'COMPRAS_PEDIDO_VER',
  COMPRAS_PEDIDO_GESTIONAR = 'COMPRAS_PEDIDO_GESTIONAR',
  // Red de abasto (DRP): topología CEDIS→sucursal.
  COMPRAS_RED_VER = 'COMPRAS_RED_VER',
  COMPRAS_RED_GESTIONAR = 'COMPRAS_RED_GESTIONAR',
  // Requisiciones (HITL): crear/aprobar/rechazar/ordenar/recibir.
  COMPRAS_REQUISICIONES_VER = 'COMPRAS_REQUISICIONES_VER',
  COMPRAS_REQUISICIONES_GESTIONAR = 'COMPRAS_REQUISICIONES_GESTIONAR',
  /**
   * `[RQ.12]` **AUTORIZAR una requisición: aprobar, rechazar y el lote de las dos.**
   *
   * Pedido de Edgar (2026-10-08): *"necesito que toda requisición sea aprobada por
   * arizbeth_gonzalez… es la única que puede autorizar y que el proceso siga"*.
   *
   * ⛔ **No se pudo resolver recortando `COMPRAS_REQUISICIONES_GESTIONAR`**, que era el camino
   * obvio: esa llave gatea OCHO endpoints —crear, armar en lote, recalcular costos, aprobar,
   * rechazar, lote, ordenar y recibir— y la tienen **29 personas en 9 roles**. Recortarla habría
   * dejado a 28 de ellas sin poder armar un pedido, que es justo lo contrario de *"que el proceso
   * siga"*. Por eso la DECISIÓN se separa de la OPERACIÓN: autorizar es esta llave; crear,
   * recalcular, ordenar y recibir se quedan en `GESTIONAR`, donde los opera quien hoy los opera
   * (medido: `aide_piceno` marcó 5 recepciones y 2 órdenes).
   *
   * ⭐ **Va FUERA de todo `MODULE_GROUP` y de todo rol — se reparte POR PERSONA**
   * (`identity.user_permissions`), mismo criterio que `FINANCE_EXPENSES_HISTORIAL_TODOS` y que el
   * `FINANCE_CAJA_AUTORIZAR` que ya vive repartido así en prod. El motivo no es estilo: hay **dos**
   * `gerente_compras` —`arizbeth_gonzalez` y `fernanda_hernandez`— así que darla al rol se la daría
   * también a quien nadie nombró. Medido: de 47 requisiciones decididas, Arizbeth decidió **38
   * (81 %)**; Fernanda, ninguna.
   *
   * ⚠️ **El god-mode de plataforma sigue pasando** (ADR-054: se resuelve por ROL, no por el mapa),
   * así que los 7 superadmins activos + `superoot` pueden autorizar aunque no tengan esta llave.
   * Es la salida de emergencia cuando ella no está, y se DECLARA en vez de taparse.
   */
  COMPRAS_REQUISICIONES_AUTORIZAR = 'COMPRAS_REQUISICIONES_AUTORIZAR',
  /**
   * `[PQ.20]` **Encender o apagar la escritura de la Suite en Kepler**, por sucursal y tipo, y su
   * tope diario (`commercial.kepler_push_switch`). Es la palanca que antes era el secreto k3s +
   * reiniciar `api`. Fuera de todo rol y de todo `MODULE_GROUP`: se reparte POR PERSONA. Al nacer
   * no la tiene nadie; el god-mode de plataforma (admin/superadmin) pasa, y es quien la opera.
   */
  COMPRAS_KEPLER_ESCRITURA = 'COMPRAS_KEPLER_ESCRITURA',
  // Órdenes de compra (OC) + recepciones (OE).
  COMPRAS_ORDENES_VER = 'COMPRAS_ORDENES_VER',
  COMPRAS_ORDENES_GESTIONAR = 'COMPRAS_ORDENES_GESTIONAR',
  // Órdenes de entrada (recepción de mercancía) + evidencia/OCR. VALIDAR = permiso
  // especial restringido para validar/rechazar la remisión (NO lo incluye GESTIONAR).
  COMPRAS_ENTRADAS_VER = 'COMPRAS_ENTRADAS_VER',
  COMPRAS_ENTRADAS_GESTIONAR = 'COMPRAS_ENTRADAS_GESTIONAR',
  COMPRAS_ENTRADAS_VALIDAR = 'COMPRAS_ENTRADAS_VALIDAR',
  // Análisis (solo lectura).
  COMPRAS_360_VER = 'COMPRAS_360_VER',
  COMPRAS_COSTO_NETO_VER = 'COMPRAS_COSTO_NETO_VER',
  // `[CE.3]` Costo estandar del catalogo de Kepler (el que FIJA el precio), contra el costo de
  // reposicion del ERP. Clave PROPIA y no `COMPRAS_COSTO_NETO_VER` reusada: el hermano publica
  // el landed cost por proveedor (lo que salio de la chequera) y esto publica el DATO MAESTRO
  // con el que se pone precio. Distinto dueno: quien lo corrige edita el catalogo, no la compra.
  COMPRAS_COSTO_ESTANDAR_VER = 'COMPRAS_COSTO_ESTANDAR_VER',
  // `[NP.7.L.7b]` Catálogo digital — LEVANTAR fichas desde el celular (`/levantamiento`): escanear,
  // confirmar el código y tomar las fotos. No ve costo, precio ni margen. UNIVERSAL (Francisco, 2026-11-02):
  // a todo rol con personas, como `SERVICIO_REPORTAR`; la sucursal la da el perfil o se elige (D25).
  CATALOGO_LEVANTAR = 'CATALOGO_LEVANTAR',
  // `[NP.7.L.15]` Catálogo digital — REVISAR lo levantado: publicar, pedir otra foto o descartar. Clave PROPIA:
  // no se reusa `CATALOGO_GESTIONAR` (abre /dashboard/admin/catalogs) ni se hereda de `CATALOGO_LEVANTAR`.
  CATALOGO_FICHAS_REVISAR = 'CATALOGO_FICHAS_REVISAR',
  // `[CPK.1.3]` Costos y precios a Kepler (D4, validada por Edgar el 2026-12-20): PROPONER un cambio de costo, markup o
  // precio (Compras) y APROBARLO (Jefe de Compras, Dirección, Jefe de Mercadotecnia). Dos claves PROPIAS y separadas:
  // quien propone no decide (también lo frena la base), y ninguna va a un MODULE_GROUP: se reparten por migración.
  COMMERCIAL_PRICE_CHANGE_PROPONER = 'COMMERCIAL_PRICE_CHANGE_PROPONER',
  COMMERCIAL_PRICE_CHANGE_APROBAR = 'COMMERCIAL_PRICE_CHANGE_APROBAR',
  // `[PQ.94]` Compras › Temporadas: VER el calendario de temporadas y los productos que propone la venta;
  // GESTIONAR = confirmar las fechas y confirmar o descartar productos (D35: Compras, Mercadotecnia y Dirección).
  // Claves PROPIAS: la temporada frena el sugerido de Pedido, y quien la decide no es sólo quien pide.
  COMPRAS_TEMPORADAS_VER = 'COMPRAS_TEMPORADAS_VER',
  COMPRAS_TEMPORADAS_GESTIONAR = 'COMPRAS_TEMPORADAS_GESTIONAR',
  // `[PQ.3.4]` Compras › Calendario de compras (anexo C §10, DC7): VER las reglas de revisión y su estado de hoy;
  // GESTIONAR = marcar el día («se pidió fuera de Kepler», «hoy no se pide»); CICLO = definir, dar de baja o sacar
  // del ciclo una regla (DC8: la gerencia de compras). Claves PROPIAS: `COMPRAS_PEDIDO_VER` lo tienen 29 roles
  // (cajeros, rutas…), demasiado ancho para esto.
  COMPRAS_CALENDARIO_VER = 'COMPRAS_CALENDARIO_VER',
  COMPRAS_CALENDARIO_GESTIONAR = 'COMPRAS_CALENDARIO_GESTIONAR',
  COMPRAS_CALENDARIO_CICLO = 'COMPRAS_CALENDARIO_CICLO',
  // `[PQ.3.8]` Compras › Proveedores › Citas (anexo C §9.1, DC41): la agenda de reuniones con el proveedor (cita con
  // ejecutivo, revisión de negocio, plan de trabajo). Agendan Compras, Mercadotecnia y Tesorería; Dirección consulta.
  COMPRAS_CITAS_VER = 'COMPRAS_CITAS_VER',
  COMPRAS_CITAS_AGENDAR = 'COMPRAS_CITAS_AGENDAR',
  // `[PQ.157]` Decidir el costo de un renglón aplicado a otro costo que el de su OC: aceptarlo, reclamar la nota
  // de crédito o marcar promoción (anexo R §3d–§3e). Clave PROPIA: `COMPRAS_ENTRADAS_VALIDAR` la tienen también
  // los encargados de tienda, Finanzas y Tesorería, y el costo lo decide Compras (Francisco, 2026-11-26).
  COMPRAS_COSTO_DECIDIR = 'COMPRAS_COSTO_DECIDIR',
  // `[PQ.149]` El aviso de entrega (anexo P §4): emparejar la factura del proveedor con sus OC antes del camión —la
  // Suite propone, la persona confirma o corrige— y cancelarlo con motivo. Compromete cantidades en la Suite; no
  // escribe en Kepler. Clave PROPIA y SIN REPARTIR: a qué puestos va lo decide Edgar (DP1 dice quién empareja).
  COMPRAS_AVISO_ENTREGA = 'COMPRAS_AVISO_ENTREGA',
  // Descuentos y apoyos (ajustes X-D-40/55) + facturas duplicadas.
  COMPRAS_DESCUENTOS_VER = 'COMPRAS_DESCUENTOS_VER',
  COMPRAS_DESCUENTOS_GESTIONAR = 'COMPRAS_DESCUENTOS_GESTIONAR',
  // Hallazgos de reabastecimiento (bandeja + scanner).
  COMPRAS_HALLAZGOS_VER = 'COMPRAS_HALLAZGOS_VER',
  COMPRAS_HALLAZGOS_GESTIONAR = 'COMPRAS_HALLAZGOS_GESTIONAR',
  // Proveedores (lead time + mínimo en cajas + parámetros de pedido).
  COMPRAS_PROVEEDORES_VER = 'COMPRAS_PROVEEDORES_VER',
  COMPRAS_PROVEEDORES_GESTIONAR = 'COMPRAS_PROVEEDORES_GESTIONAR',
  // Categorías de compra (normalización/fusión).
  COMPRAS_CATEGORIAS_VER = 'COMPRAS_CATEGORIAS_VER',
  COMPRAS_CATEGORIAS_GESTIONAR = 'COMPRAS_CATEGORIAS_GESTIONAR',
  // Obligaciones a proveedor de mercancía (Fase TP — ADR-064): la "cuenta por pagar"
  // que alimenta el Calendario de Pagos. Permiso propio (no COMPRAS_ORDENES_*: una OC
  // es unidades/costo pactado, esto es saldo pendiente con vencimiento negociable).
  COMPRAS_OBLIGACIONES_VER = 'COMPRAS_OBLIGACIONES_VER',
  COMPRAS_OBLIGACIONES_GESTIONAR = 'COMPRAS_OBLIGACIONES_GESTIONAR',
  // [RE.30] Fijar el plazo de pago PACTADO con el proveedor (días + desde factura/recepción).
  // Llave aparte de _GESTIONAR a propósito: el auxiliar OPERA las obligaciones (y extiende el
  // plazo de UNA factura cuando llega con plazo adicional), pero el plazo lo NEGOCIAN el
  // comprador o dirección (Francisco, 2026-09-29). FUERA de todo MODULE_GROUP — no se otorga
  // "de paquete", mismo criterio que FINANCE_PAYMENT_CALENDAR_AUTORIZAR (TP.6).
  COMPRAS_PLAZOS_AUTORIZAR = 'COMPRAS_PLAZOS_AUTORIZAR',

  // ── Fiscal (auditoría CFDI / cumplimiento SAT — libs/fiscal) ──────────
  // FISCAL.0/1 = motor de listas SAT (EFOS 69-B, Art. 69) + validación RFC.
  FISCAL_LISTAS_VER = 'FISCAL_LISTAS_VER',
  FISCAL_LISTAS_GESTIONAR = 'FISCAL_LISTAS_GESTIONAR',
  // FISCAL.2 = bóveda de credenciales SAT (e.firma/CIEC) — muy sensible.
  FISCAL_CREDENCIALES_GESTIONAR = 'FISCAL_CREDENCIALES_GESTIONAR',
  // FISCAL.4 = descarga masiva de CFDI (WS SAT).
  FISCAL_DESCARGA_VER = 'FISCAL_DESCARGA_VER',
  FISCAL_DESCARGA_GESTIONAR = 'FISCAL_DESCARGA_GESTIONAR',
  // FISCAL.4.2 = almacén CFDI 4.0 (parser + fiscal.cfdis).
  FISCAL_CFDI_VER = 'FISCAL_CFDI_VER',
  // FISCAL.5 = conciliación CFDI↔póliza + PUE/PPD↔REP (saldo insoluto).
  FISCAL_CONCILIACION_VER = 'FISCAL_CONCILIACION_VER',
  // [PGP.259] = marcar «REP reclamado» a un proveedor (y deshacerlo). Lo hace Contabilidad.
  FISCAL_REP_RECLAMAR = 'FISCAL_REP_RECLAMAR',
  // FISCAL.8 = DIOT + conciliación de IVA (efectivamente pagado).
  FISCAL_DIOT_VER = 'FISCAL_DIOT_VER',
  // FISCAL.9 = contabilidad electrónica (XMLs SAT: catálogo + balanza).
  FISCAL_CONTAB_VER = 'FISCAL_CONTAB_VER',
  // FE.11 = gestión del mapeo cuenta mayor → código agrupador SAT.
  FISCAL_CONTAB_GESTIONAR = 'FISCAL_CONTAB_GESTIONAR',
  // LC (ADR-052) = Libro de Compras: el trámite mensual de la póliza que se le
  // entrega a ContPAQi. Permiso PROPIO — no se hereda de contabilidad electrónica
  // ni de Pólizas: quien arma el libro no es necesariamente quien emite los XML
  // del SAT, y el árbol de authz exige que cada permiso viva en un solo módulo.
  FISCAL_PURCHASE_BOOK_VER = 'FISCAL_PURCHASE_BOOK_VER',
  FISCAL_PURCHASE_BOOK_GESTIONAR = 'FISCAL_PURCHASE_BOOK_GESTIONAR',
  // CP.8 (ADR-040) = el PUENTE a ContPAQi: la bandeja que muestra qué egresos se
  // armarían como póliza y, de los que no, por qué y de quién es el arreglo.
  // Permiso PROPIO por el mismo criterio que el Libro de Compras: quien revisa el
  // puente de egresos no es necesariamente quien arma el libro mensual, y el árbol
  // de authz exige que cada permiso viva en un solo módulo.
  // ⛔ `GESTIONAR` existe desde ahora aunque todavía no haya nada que entregar: el
  // día que se firme una regla, la puerta de entregar ya está separada de la de
  // mirar. Repartirlo después, con el botón vivo, es cuando se cometen los errores.
  FISCAL_CONTPAQI_BRIDGE_VER = 'FISCAL_CONTPAQI_BRIDGE_VER',
  FISCAL_CONTPAQI_BRIDGE_GESTIONAR = 'FISCAL_CONTPAQI_BRIDGE_GESTIONAR',
  // [CP.8.80] Categorizar un egreso de banco SIN categoría desde el puente (y recordarlo por beneficiario).
  // Propio, no `FINANCE_BANK_GESTIONAR`: ése además sube estados de cuenta y edita cuentas (decisión del PM,
  // 2026-10-22). Sólo llena lo vacío: una categoría que ya existe se cambia en Finanzas.
  FISCAL_CONTPAQI_BRIDGE_CATEGORIZAR = 'FISCAL_CONTPAQI_BRIDGE_CATEGORIZAR',
  // FE = facturación electrónica (emisión/timbrado CFDI 4.0 vía PAC SW/Conectia).
  FISCAL_FACTURAR_VER = 'FISCAL_FACTURAR_VER',
  FISCAL_FACTURAR_GESTIONAR = 'FISCAL_FACTURAR_GESTIONAR',
  // FISCAL.18 = impuestos provisionales (feature propia, ya no toma prestado DIOT).
  FISCAL_IMPUESTOS_VER = 'FISCAL_IMPUESTOS_VER',
  // FISCAL.10.1 = expediente de materialidad por RFC (feature propia, ya no toma prestado LISTAS).
  FISCAL_MATERIALIDAD_VER = 'FISCAL_MATERIALIDAD_VER',
  // MAT.1 = confirmar/descartar la asignación CFDI↔operación (evidencia de materialidad).
  FISCAL_MATERIALIDAD_GESTIONAR = 'FISCAL_MATERIALIDAD_GESTIONAR',

  // ── Fase F — Comercio conversacional por WhatsApp (ADR-006/007/034) ────
  // VER = ver conversaciones + la bandeja de pedidos WhatsApp. GESTIONAR =
  // confirmar pedidos de la bandeja, tomar handoff, responder manual. Anclados
  // a REPARTO_DESPACHAR (quien opera el reparto). El bot NO cobra: el motor
  // decide el dinero, el humano confirma (ADR-016/034).
  WHATSAPP_BOT_VER = 'WHATSAPP_BOT_VER',
  WHATSAPP_BOT_GESTIONAR = 'WHATSAPP_BOT_GESTIONAR',

  // ── Fase CV — Catálogo interno (mostrador), absorbido desde el repo
  // standalone 0SistemasMD/catalogo-kp. COSTOS_VER separado de VER a
  // propósito: ver existencia/precio no implica ver cuánto cuesta o cuánto
  // se gana — dato más sensible, mismo criterio que costo/margen en otros
  // módulos comerciales. Pendiente de que Edgar confirme a qué role_name(s)
  // se les asigna cada uno (ver PR).
  CATALOGO_INTERNO_VER = 'CATALOGO_INTERNO_VER',
  CATALOGO_INTERNO_COSTOS_VER = 'CATALOGO_INTERNO_COSTOS_VER',

  // ── Desarrolladores › Proyectos (Fase DEV, 2026-10-01) ────────────────
  // Bitácora de ideas/proyectos del equipo de desarrollo: cada idea se da de
  // alta como una orden (folio DEV-AAAA-NNNN) con objetivo, evidencia
  // (documentos, fotos, video, dictado) y un responsable del equipo.
  DEV_PROJECTS_VER = 'DEV_PROJECTS_VER',
  DEV_PROJECTS_GESTIONAR = 'DEV_PROJECTS_GESTIONAR',

  // ── Mesa de Servicio (Fase MS, ADR-081, 2026-10-02) ───────────────────
  // Tickets de servicio: cualquier persona reporta un problema o necesidad; el ticket es la
  // tarea de quien lo atiende. TRES claves, y la diferencia importa:
  //  · REPORTAR  — reportar y ver/comentar LO PROPIO (self-scoped: el id sale del JWT, nunca del
  //                body). Se reparte a todo rol con personas. NO es un destino del mapa de la
  //                suite: vive en un módulo sin ruta, y se alcanza con un botón del header, para
  //                no quitarle la entrada directa a `/projects` a los roles de un solo destino.
  //  · ATENDER   — bandeja de la cola: tomar, nota interna, cambiar estado, resolver, tiempo.
  //  · COORDINAR — asignar/reasignar, cambiar prioridad, reportes, catálogos y plazos.
  SERVICIO_REPORTAR = 'SERVICIO_REPORTAR',
  SERVICIO_ATENDER = 'SERVICIO_ATENDER',
  SERVICIO_COORDINAR = 'SERVICIO_COORDINAR',
  // `[DP.2.1]` Definiciones de negocio (Fase DP): la regla que falta se PREGUNTA en el sistema.
  // VER lee todas las preguntas con su respuesta vigente; GESTIONAR reparte dueño y plazo y
  // descarta. CONTESTAR abre la bandeja propia y se reparte a todo rol con personas (como
  // SERVICIO_REPORTAR): la llave abre la puerta, y el servidor exige además que quien contesta sea
  // el DUEÑO de la pregunta (`assigned_to`).
  DEFINICIONES_VER = 'DEFINICIONES_VER',
  DEFINICIONES_GESTIONAR = 'DEFINICIONES_GESTIONAR',
  DEFINICIONES_CONTESTAR = 'DEFINICIONES_CONTESTAR',
  // `[MDT.2.5]` Tareas por puesto (Fase MDT, migración de MDTask): el manual de cada puesto, como dato.
  //  · ENTREGAR      — ver y entregar MIS tareas del día con su evidencia. A todo rol con personas
  //                    (como SERVICIO_REPORTAR): la norma del puesto decide qué le toca a cada quien.
  //  · EQUIPO_VER    — el avance de la gente a mi cargo. A los roles cuyo puesto tiene puestos a
  //                    cargo (derivado de la cadena de mando); el servidor limita a SU cadena.
  //  · NORMA_GESTIONAR — editar el manual (nueva versión de los puntos): Dirección y RH.
  TAREAS_PUESTO_ENTREGAR = 'TAREAS_PUESTO_ENTREGAR',
  TAREAS_PUESTO_EQUIPO_VER = 'TAREAS_PUESTO_EQUIPO_VER',
  TAREAS_PUESTO_NORMA_GESTIONAR = 'TAREAS_PUESTO_NORMA_GESTIONAR',
  // `[MDT.2.3]` Vale de servicio (Fase MDT, D8/D8b): la constancia de un servicio que una persona atiende y
  // firma. NO es la Mesa de Servicio. Quien tiene un vale ASIGNADO lo trabaja sin llave extra.
  //  · LEVANTAR  — levantar un vale y ver los míos (los que pedí o me asignaron).
  //  · ATENDER   — ver la cola de abiertos y tomar uno.
  //  · GESTIONAR — asignar, reasignar, cancelar cualquiera y reabrir con motivo; ve todos.
  VALE_SERVICIO_LEVANTAR = 'VALE_SERVICIO_LEVANTAR',
  VALE_SERVICIO_ATENDER = 'VALE_SERVICIO_ATENDER',
  VALE_SERVICIO_GESTIONAR = 'VALE_SERVICIO_GESTIONAR',
  // `[ALC]` Alta de clientes (/comercial/alta-clientes): desde la constancia del SAT o a mano.
  // Dos claves porque son dos oficios (decisión de Francisco, 2026-11-04):
  //  · ALTA_CLIENTES — capturar y ver solicitudes: caja, encargados, auxiliar de tienda,
  //    vendedores, gerente y Dirección.
  //  · ALTA_CLIENTES_CREDITO — decidir crédito, plazo y descuento (es dinero): Crédito y
  //    Cobranza y, en su ausencia, la Gerencia Administrativa y Financiera y Dirección General.
  //  · ALTA_CLIENTES_VER `[ALC.0.6]` — sólo consultar la bandeja (no captura, no liga, no
  //    cancela, no decide crédito): las gestoras de Crédito y Cobranza (Francisco, 2026-11-06).
  COMMERCIAL_ALTA_CLIENTES = 'COMMERCIAL_ALTA_CLIENTES',
  COMMERCIAL_ALTA_CLIENTES_CREDITO = 'COMMERCIAL_ALTA_CLIENTES_CREDITO',
  COMMERCIAL_ALTA_CLIENTES_VER = 'COMMERCIAL_ALTA_CLIENTES_VER',
  COMMERCIAL_ALTA_CLIENTES_KEPLER = 'COMMERCIAL_ALTA_CLIENTES_KEPLER',
  /** `[PQ.110]` Cancelar una OC (X-A-35) en Kepler desde /compras/oc-abiertas. Escribe en el ERP: aparte de GESTIONAR. */
  COMPRAS_OC_CANCELAR = 'COMPRAS_OC_CANCELAR',
  /** `[PQ.160]` Editar las cantidades de una OC (X-A-35) en Kepler desde /compras/oc-abiertas, con motivo. Escribe en el ERP. Los mismos roles que COMPRAS_OC_CANCELAR. */
  COMPRAS_OC_EDITAR = 'COMPRAS_OC_EDITAR',
  /**
   * `[KR.7]` Cancelar una requisición de compra (X-A-30) en Kepler desde su ficha. Escribe en el ERP. Los
   * mismos seis roles que `COMPRAS_OC_CANCELAR`; llave aparte porque el rótulo de aquélla dice «OC».
   */
  COMPRAS_REQUISICION_CANCELAR = 'COMPRAS_REQUISICION_CANCELAR',
}
