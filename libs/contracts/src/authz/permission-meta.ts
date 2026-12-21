import { Permission } from './permissions';

export interface PermissionMetaEntry {
  label: string;
  description: string;
  category: string;
}

/**
 * Metadata de presentación de cada permiso (label legible, descripción y
 * categoría). Fuente única compartida por el editor de permisos
 * (`admin-roles-permissions`) y la vista de roles (`admin-roles-grid`).
 *
 * Debe cubrir TODAS las claves del enum `Permission`; si se agrega un permiso
 * al enum, agregar su entrada aquí o saldrá con la key cruda en "Otros".
 */
export const PERMISSION_META: Record<string, PermissionMetaEntry> = {
  // Usuarios
  [Permission.USUARIOS_VER]: { label: 'Consultar Usuarios', description: 'Permite listar y ver el perfil de otros usuarios.', category: 'Usuarios' },
  [Permission.USUARIOS_GESTIONAR]: { label: 'Gestionar Usuarios', description: 'Alta, baja y edición de usuarios.', category: 'Usuarios' },
  [Permission.USUARIOS_PASSWORDS]: { label: 'Resetear Contraseñas', description: 'Permite cambiar contraseñas de cualquier usuario.', category: 'Usuarios' },
  [Permission.USUARIOS_ASIGNAR_RUTA]: { label: 'Asignar Rutas', description: 'Permite definir la agenda semanal de rutas para el equipo.', category: 'Usuarios' },

  // Reportes
  [Permission.REPORTES_VER_PROPIO]: { label: 'Ver Reportes Propios', description: 'Acceso básico a sus propios indicadores.', category: 'Reportes' },
  [Permission.REPORTES_VER_EQUIPO]: { label: 'Ver Reportes de Equipo', description: 'Acceso a indicadores de subordinados directos.', category: 'Reportes' },
  [Permission.REPORTES_VER_GLOBAL]: { label: 'Ver Reporte Global', description: 'Acceso total a la data de la compañía. Concede manage:all.', category: 'Reportes' },
  [Permission.REPORTES_EXPORTAR]: { label: 'Exportar Data (Excel/CSV)', description: 'Permite descargar crudos de información.', category: 'Reportes' },
  [Permission.REPORTES_GESTIONAR]: { label: 'Gestionar Reportes', description: 'Permite eliminar reportes almacenados en el sistema.', category: 'Reportes' },

  // Operación en campo
  [Permission.VISITAS_REGISTRAR]: { label: 'Registrar Visitas', description: 'Habilita el formulario de check-in/visto bueno.', category: 'Operación' },
  [Permission.VISITAS_VER]: { label: 'Ver Visitas', description: 'Acceso al listado y detalle de visitas registradas.', category: 'Operación' },
  [Permission.VISITAS_AUDITAR]: { label: 'Auditar Visitas', description: 'Permite validar y cerrar visitas de otros.', category: 'Operación' },
  [Permission.CAPTURE_TICKET_USE]: { label: 'Captura con Ticket (OCR)', description: 'Autollenar productos del exhibidor con foto del ticket vía IA.', category: 'Operación' },

  // Configuración
  [Permission.CATALOGO_GESTIONAR]: { label: 'Gestionar Catálogos', description: 'Control de conceptos, zonas y ubicaciones.', category: 'Configuración' },
  [Permission.PLANOGRAMAS_GESTIONAR]: { label: 'Gestionar Planogramas', description: 'Creación de marcas y jerarquías de productos.', category: 'Configuración' },
  [Permission.TIENDAS_VER]: { label: 'Ver Tiendas', description: 'Acceso al módulo de tiendas y sus detalles.', category: 'Configuración' },
  [Permission.TIENDAS_CREAR]: { label: 'Crear Tiendas', description: 'Permite registrar nuevas tiendas desde la captura de visitas.', category: 'Configuración' },
  [Permission.STORE_LIVE_VER]: { label: 'Monitor Tienda en Vivo', description: 'Acceder al monitor de tickets y cajas en tiempo real (Proyecto TDA).', category: 'Tienda' },
  [Permission.STORE_LABELS_VER]: { label: 'Etiquetas de anaquel', description: 'Generar e imprimir etiquetas de precio de anaquel (Proyecto Tienda).', category: 'Tienda' },
  [Permission.STORE_LABELS_COMPARTIR]: { label: 'Compartir cambios de precio', description: 'Enviar el aviso de cambios de precio a las sucursales y descargar la lista (Compras). Quien sólo ve la lista de su tienda no lo necesita.', category: 'Tienda' },
  [Permission.STORE_ARQUEO_CAPTURAR]: { label: 'Capturar Arqueo Ciego', description: 'La cajera cuenta el efectivo por denominación sin ver el esperado y sella el corte/relevo (Proyecto Tienda).', category: 'Tienda' },
  [Permission.STORE_ARQUEO_VER]: { label: 'Ver Arqueos Ciegos', description: 'Consultar los arqueos ciegos capturados en la sucursal (Proyecto Tienda).', category: 'Tienda' },
  [Permission.STORE_ARQUEO_RUTA_CAPTURAR]: { label: 'Capturar Arqueo de Rutas (RD/RV)', description: 'Recibir y contar el efectivo que entrega el vendedor de ruta (reparto RD y vecinal RV) en la sucursal. Solo ve las rutas dadas de alta en SU tienda. Distinto de Capturar Arqueo Ciego: ese es el de la caja de mostrador.', category: 'Tienda' },
  [Permission.STORE_ARQUEO_SIN_CAJA_CAPTURAR]: { label: 'Capturar Conteo de efectivo (sin caja)', description: 'Contar efectivo que no pertenece a una caja (caja fuerte, fondo de cambio, conteo de supervision): sucursal, quien cuenta y motivo obligatorio. No se compara contra un esperado: queda como constancia.', category: 'Tienda' },
  [Permission.STORE_ANALYTICS_VER]: { label: 'Análisis de ventas', description: 'Ver el análisis de venta de la tienda en sus cuatro secciones (Tráfico · Productos y proveedores · Clientes · Promociones): venta, tickets, ticket promedio, partidas por ticket, margen, unidades y clientes del período elegido, su tendencia diaria, el desglose por sucursal, el top de productos, y la evolución del mismo rango semana por semana, por día de la semana, mes, trimestre y año.', category: 'Tienda' },
  [Permission.HR_ATTENDANCE_CHECAR]: { label: 'Checador de asistencia (kiosco)', description: 'Registrar entradas y salidas en la pantalla de asistencia de una sucursal. Es la clave de una cuenta de DISPOSITIVO (checador_kiosco), no de una persona: el empleado se identifica en la pantalla. La pantalla se construye en CH.0.10.', category: 'Tienda' },
  [Permission.HR_ATTENDANCE_VER]: { label: 'Ver asistencia', description: 'Ver checadas, horarios y la asistencia por persona de cada sitio de checado (retardos con la bolsa semanal, faltas, horas), y la cola de alertas que deja el agente.', category: 'Recursos Humanos' },
  [Permission.HR_ATTENDANCE_GESTIONAR]: { label: 'Gestionar asistencia', description: 'Decidir las alertas del agente (aprobar, rechazar, descartar), ponerle su horario a una persona y editar los horarios de cada sitio. Correr la revisión a mano.', category: 'Recursos Humanos' },
  [Permission.HR_INCIDENTS_CAPTURAR]: { label: 'Capturar incidencias', description: 'Entregar vacaciones, permisos, incapacidades, horas extra u horario distinto. Lo capturado todavía no mueve el número: lo tiene que calificar otra persona.', category: 'Recursos Humanos' },
  [Permission.HR_INCIDENTS_CALIFICAR]: { label: 'Calificar incidencias', description: 'Decidir si una incidencia capturada cuenta (calificar) o no (rechazar, con motivo), y quitar una ya calificada (con motivo). Lo que captura quien califica entra ya calificado.', category: 'Recursos Humanos' },
  [Permission.HR_INCIDENTS_AUDITAR]: { label: 'Auditar incidencias', description: 'Revisar las incidencias de semanas ya cerradas. Nunca sobre una que la misma persona capturó o calificó: la base lo impide aunque la persona tenga las tres claves.', category: 'Recursos Humanos' },
  [Permission.HR_PREREGISTRO_CAPTURAR]: { label: 'Completar el registro de los nuevos del checador', description: 'Ver a quien se dio de alta en el checador de TU sucursal y todavía no tiene nombre en la Suite, y capturar su nombre completo, puesto, sección y horario. Queda por validar de RH. Sólo tu sucursal; no da acceso a la Suite a nadie.', category: 'Recursos Humanos' },
  [Permission.HR_DEVICES_GESTIONAR]: { label: 'Administrar relojes checadores', description: 'Dar de alta, editar o pausar un reloj, aplicar los lotes que llegaron sin aplicar, y mandar órdenes a los relojes (renombrar a alguien, volver a darlo de alta con su respaldo). Las órdenes las ejecuta el lector en el equipo físico.', category: 'Recursos Humanos' },
  [Permission.HR_RECRUITMENT_VER]: { label: 'Ver reclutamiento', description: 'Ver candidatos (postulados, spam, no recontratables, papelera) con su expediente e historia, las vacantes, los duplicados por teléfono, quién se volvió a postular estando marcado y el tiempo promedio en cada etapa.', category: 'Recursos Humanos' },
  [Permission.HR_RECRUITMENT_GESTIONAR]: { label: 'Gestionar reclutamiento', description: 'Mover candidatos de etapa, registrar contactos, entrevistas y notas, marcar como no recontratable (con motivo) o spam, fusionar duplicados, mandar a la papelera y restaurar, y publicar o desactivar vacantes. Nada se borra.', category: 'Recursos Humanos' },
  [Permission.HR_EXPEDIENTE_VER]: { label: 'Ver el expediente de las personas', description: 'Ver y descargar los documentos de una persona (CV, INE, CURP, RFC, NSS, comprobante, acta, cuenta bancaria, aviso de privacidad, licencia, prueba, contrato) desde su ficha en Personas. Son datos personales.', category: 'Recursos Humanos' },
  [Permission.HR_EXPEDIENTE_GESTIONAR]: { label: 'Gestionar el expediente de las personas', description: 'Subir documentos al expediente de una persona y retirar los equivocados (con motivo; no se borran).', category: 'Recursos Humanos' },
  [Permission.HR_PERIOD_CLOSE]: { label: 'Cerrar semana de asistencia', description: 'Cerrar la semana jueves→miércoles para prenómina: guarda la foto del cálculo y bloquea cambios en esa semana. Reabrirla exige motivo y no borra la foto.', category: 'Recursos Humanos' },
  [Permission.HR_NOMINA_CALENDARIO]: { label: 'Poblar el calendario de nómina', description: 'Llenar el calendario de semanas de nómina tomándolo de ContPAQi. Es el único verbo del frente de nómina que no toca a ninguna persona: no muestra nombres, no cambia identidades y no pide firma, sólo arma las semanas y reporta las fechas que no caen en viernes. Repetirlo no duplica nada.', category: 'Recursos Humanos' },
  [Permission.HR_NOMINA_CHEQUES]: { label: 'Lista de cheques de nómina', description: 'Llevar la lista de quién cobra la nómina por cheque, con su motivo y desde cuándo, y confirmar o descartar cada semana a quién se le hace cheque. El importe sale solo del recibo timbrado; nada se imprime sin esta confirmación.', category: 'Recursos Humanos' },
  [Permission.HR_NOMINA_COSTO_VER]: { label: 'Costo de nómina', description: 'Ver cuánto cuesta la nómina por mes, sucursal y área —percepciones más cuotas patronales— y bajar hasta la persona, su semana y su recibo. Sólo lee: muestra sueldos por persona.', category: 'Recursos Humanos' },
  [Permission.HR_SUELDO_GESTIONAR]: { label: 'Sueldo pactado', description: 'Ver el sueldo pactado de cada persona —lo que recibe a la semana entre banco y efectivo, con su desglose— y cambiarlo desde una fecha: el vigente se cierra el día anterior y la historia no se edita. También ligar con su persona los sueldos que llegaron del Access sin ella. Muestra sueldos por persona.', category: 'Recursos Humanos' },
  [Permission.HR_NOMINA_GESTIONAR]: { label: 'Ligar personas con la nómina', description: 'Ligar el código con que el sistema de nómina nombra a cada persona con su cuenta en la Suite, y consultar por qué los que no ligaron no ligaron. El empate es por nombre y queda marcado como provisional; nunca se pisa un enlace que apunta a otra persona.', category: 'Recursos Humanos' },
  [Permission.HR_CAJA_AHORRO_VER]: { label: 'Ver la caja de ahorro', description: 'Ver el padrón con lo que el recibo descontó a cada persona, su historia movimiento por movimiento, las semanas de la ventana con su estado y lo que se asentaría de cada una, y en qué va el reverso de una semana. No escribe nada. ⛔ Lo que muestra no es un saldo: las entregas del fondo no se registran en ningún lado.', category: 'Recursos Humanos' },
  [Permission.HR_CAJA_AHORRO_ASENTAR]: { label: 'Asentar la semana de la caja de ahorro', description: 'Pasar al libro los descuentos de una semana. Entra entera o no entra, y repetirlo no duplica; con un solo conflicto se rechaza y no escribe una sola línea. Es de Tesorería: aquí sí se mueve dinero en los libros.', category: 'Recursos Humanos' },
  [Permission.HR_CAJA_AHORRO_REVERTIR]: { label: 'Pedir deshacer una semana de la caja de ahorro', description: 'PEDIR que se deshaga una semana ya asentada: deja una solicitud por asiento, con motivo, y no revierte nada todavía. Pedirlo dos veces no crea dos solicitudes. Quien pide no puede firmar: hace falta la otra clave.', category: 'Recursos Humanos' },
  [Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA]: { label: 'Firmar la reversa de la caja de ahorro', description: 'FIRMAR las reversas pedidas: es el acto que escribe el asiento contrario en el libro. La base rechaza que firme la misma persona que la pidió, y entonces no se firma ninguna de la semana.', category: 'Recursos Humanos' },
  [Permission.HR_CAJA_AHORRO_PADRON]: { label: 'Administrar el padrón de la caja de ahorro', description: 'Inscribir a una persona en el fondo (el número de ahorrador lo asigna el sistema), dictar y cambiar su cuota semanal, suspenderla por incapacidad y darla de baja. Es lo que decide a quién se le descuenta de aquí en adelante; no mueve dinero ni asienta ninguna semana.', category: 'Recursos Humanos' },
  [Permission.STORE_PRICE_CHECK_VER]: { label: 'Verificador de precios', description: 'Consultar en mostrador el precio de venta de un producto por clave o código de barras, con respaldo offline (Proyecto Tienda). Sólo precio de venta: no expone costo ni margen.', category: 'Tienda' },
  [Permission.STORE_STOCKOUT_CAPTURAR]: { label: 'Reportar faltantes de piso', description: 'Reportar desde el mostrador lo que un cliente pidió y no había: agotado, no se maneja en la plaza, no está en el catálogo, o el código no pasó al escanear (Proyecto Tienda). Es captura, no consulta: no expone la bandeja de Compras.', category: 'Tienda' },
  [Permission.STORE_STOCKOUT_VER]: { label: 'Ver faltantes de la sucursal', description: 'Consultar lo reportado como faltante en la sucursal y la lista de códigos que más fallan al escanear, para la herramienta de caja (Proyecto Tienda).', category: 'Tienda' },
  [Permission.STORE_POS_VOID_CAPTURAR]: { label: 'Registrar retiro de producto del ticket', description: 'Registrar que se autorizó quitar o reducir un renglón del ticket en caja: qué producto, cuánto y por qué. Lo captura quien AUTORIZA (es su firma), porque Kepler exige su contraseña pero no guarda el hecho en ningún lado.', category: 'Tienda' },
  [Permission.STORE_POS_VOID_VER]: { label: 'Ver bitácora de retiros en caja', description: 'Consultar los renglones retirados del ticket por sucursal, caja y supervisor. Señal antifraude: sirve a supervisión de tienda y a prevención de pérdidas.', category: 'Tienda' },
  [Permission.STORE_POS_CAJA_REGISTRAR]: { label: 'Dar de alta y de baja cajas de mostrador', description: 'Registrar una caja de la Suite en una sucursal y darla de baja con motivo. Ata el equipo a la sucursal y a su numeración de eventos; una caja dada de baja no se revive.', category: 'Tienda' },
  [Permission.STORE_POS_FACTURA_ATENDER]: { label: 'Atender los pedidos de factura del QR', description: 'Ver los pedidos de factura que dejan los clientes desde el QR del ticket de la caja, con sus datos para facturar en Kepler, y dar el folio fiscal del CFDI para que la Suite lo confirme con el SAT.', category: 'Tienda' },
  [Permission.STORE_POS_LIMITE_FIJAR]: { label: 'Fijar el límite de efectivo de las cajas', description: 'Fijar desde hoy el aviso y el máximo de efectivo en la gaveta de las cajas de una sucursal, o de una caja en particular, y quitarlos. Cada turno se queda con el límite que regía al abrir.', category: 'Tienda' },
  [Permission.STORE_POS_LIBRO_SUBIR]: { label: 'Subir el libro de la caja', description: 'Que la caja suba sus ventas, cobros y retiros a la central con la sesión de quien esté en ella, y lea hasta dónde llegó. No deja corregir ni borrar nada: el libro sólo se agrega.', category: 'Tienda' },
  [Permission.ROLES_CONFIGURAR]: { label: 'Configurar Roles y Funciones', description: 'ACCESO CRÍTICO: edita este panel de permisos para cualquier rol.', category: 'Configuración' },
  [Permission.SCORING_CONFIG_VER]: { label: 'Ver Config. Puntuación', description: 'Visualizar la configuración y parámetros de scoring.', category: 'Configuración' },
  [Permission.SCORING_CONFIG_GESTIONAR]: { label: 'Gestionar Config. Puntuación', description: 'Editar parámetros, versiones y puntuaciones del scoring.', category: 'Configuración' },

  // Seguimiento
  [Permission.VER_SEGUIMIENTO]: { label: 'Ver Seguimiento', description: 'Acceso al módulo de seguimiento de visitas y rutas en campo.', category: 'Seguimiento' },
  [Permission.RUTAS_VER]: { label: 'Ver Rutas', description: 'Apartado de análisis de rutas: tiendas por ruta, tiempos de visita y trazabilidad del recorrido.', category: 'Seguimiento' },
  [Permission.COMMERCIAL_MAP_VER]: { label: 'Ver Mapa Comercial', description: 'Mapa de tiendas con exhibidores Mega Dulces vs competencia + historial de exhibiciones por tienda.', category: 'Seguimiento' },
  [Permission.COMMERCIAL_MAP_PROSPECTS_VER]: { label: 'Ver Tiendas de Oportunidad', description: 'Capa de prospección: PdV reales (INEGI DENUE) que aún no son clientes, en el mapa comercial.', category: 'Seguimiento' },
  [Permission.COMMERCIAL_MAP_PROSPECTS_GESTIONAR]: { label: 'Gestionar Prospección', description: 'Cosechar de DENUE, deduplicar, descartar y convertir tiendas de oportunidad + configurar SCIAN/área.', category: 'Seguimiento' },

  // Comercial — clientes, almacenes, pricing, inventario
  [Permission.COMMERCIAL_CUSTOMERS_VER]: { label: 'Ver Clientes', description: 'Consultar la cartera de clientes B2B.', category: 'Comercial' },
  [Permission.COMMERCIAL_CUSTOMERS_GESTIONAR]: { label: 'Gestionar Clientes', description: 'Alta, edición y baja de clientes B2B.', category: 'Comercial' },
  [Permission.COMMERCIAL_CUSTOMERS_BAJA]: { label: 'Dar de baja un cliente', description: 'Dar de baja una ficha del maestro en las nueve bases, y reactivarla. Separada de Gestionar Clientes porque alcanza al maestro entero, no a la cartera local.', category: 'Comercial' },
  [Permission.COMMERCIAL_CUSTOMERS_CORREGIR]: { label: 'Corregir la ficha de un cliente', description: 'Corregir las casillas de identidad de una ficha del maestro -- nombre, direccion, telefonos, RFC, CURP, correo y codigo postal -- en las nueve bases. Separada de Gestionar Clientes porque alcanza al maestro entero: la alcanzan 10 puestos, entre ellos cajero y marketing.', category: 'Comercial' },
  [Permission.COMMERCIAL_WAREHOUSES_VER]: { label: 'Ver Almacenes', description: 'Consultar almacenes y centros de distribución.', category: 'Comercial' },
  [Permission.COMMERCIAL_WAREHOUSES_GESTIONAR]: { label: 'Gestionar Almacenes', description: 'Alta y edición de almacenes (incluye almacén default).', category: 'Comercial' },
  [Permission.COMMERCIAL_PRICING_VER]: { label: 'Ver Precios', description: 'Consultar listas de precios y precios por cliente.', category: 'Comercial' },
  [Permission.COMMERCIAL_PRICING_GESTIONAR]: { label: 'Gestionar Precios', description: 'Crear listas y cargar/editar precios de productos.', category: 'Comercial' },
  [Permission.COMMERCIAL_PRICE_EXPERIMENT_VER]: { label: 'Ver Experimentos de precio', description: 'Resultados y lista de captura del experimento de aterrizaje psicológico del precio.', category: 'Comercial' },
  [Permission.COMMERCIAL_PRICE_EXPERIMENT_GESTIONAR]: { label: 'Diseñar Experimentos de precio', description: 'Diseñar y asignar un experimento: decide qué precios se mueven y sobre qué venta. Separado de Gestionar Precios a propósito.', category: 'Comercial' },
  [Permission.COMMERCIAL_MARGIN_ENGINE_VER]: { label: 'Ver Motor de margen', description: 'Triage de precio por SKU y plaza: que se puede hacer, cuanto vale y con que certeza. Publica costo, margen realizado y fuga de descuento -- por eso NO viaja con Ver Precios, que lo tienen clientes y personal de campo.', category: 'Comercial' },
  [Permission.COMMERCIAL_INVENTORY_VER]: { label: 'Ver Existencia y apartados', description: 'La existencia por sucursal del ERP (ODS) más lo que apartan los pedidos de la app. Para el censo con lotes y caducidades es EXISTENCIA_VER.', category: 'Comercial' },
  // La descripción dice la FUENTE a propósito: es lo que distingue esta pantalla de la de ajustes.
  [Permission.EXISTENCIA_VER]: { label: 'Ver Existencia', description: 'Matriz de existencia producto × almacén, derivada del ERP (ODS). Vive en Almacén y en Compras.', category: 'Comercial' },
  [Permission.EXISTENCIA_GESTIONAR]: { label: 'Exportar Existencia', description: 'Descargar el dataset completo de existencia valuado a costo (toda la red).', category: 'Comercial' },
  [Permission.COMMERCIAL_INVENTORY_AJUSTAR]: { label: 'Ajustar Inventario', description: 'Registrar movimientos y ajustes de stock.', category: 'Comercial' },
  [Permission.COMMERCIAL_INVENTORY_CONTAR]: { label: 'Contar (inventario físico)', description: 'Registrar conteos ciegos en un folio de inventario físico (rol contador).', category: 'Comercial · Inventario físico' },
  [Permission.COMMERCIAL_INVENTORY_SUPERVISAR]: { label: 'Supervisar inventario físico', description: 'Abrir folios, ver avance/discrepancias y resolver. No reconcilia (rol supervisor).', category: 'Comercial · Inventario físico' },
  [Permission.COMMERCIAL_INVENTORY_RECONCILIAR]: { label: 'Reconciliar inventario físico', description: 'Autorizar el ajuste del saldo al físico contado y cerrar el folio (rol jefe).', category: 'Comercial · Inventario físico' },
  [Permission.COMMERCIAL_INVENTORY_CANCELAR_CONTEO]: { label: 'Cancelar folio de conteo', description: 'Abandonar un inventario fisico sin aplicarlo, para destrabar el almacen congelado. NO ajusta stock: eso es Reconciliar.', category: 'Comercial · Inventario físico' },
  [Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA]: { label: 'Firmar el acta del 13+13', description: 'Firmar el acta de un inventario 13+13 cuando cumple sus 5 condiciones (Dirección). El capitán del folio la firma sin esta clave. Cierra el conteo; no ajusta existencia.', category: 'Comercial · Inventario físico' },
  [Permission.COMMERCIAL_INVENTORY_HABILITAR_REAL]: { label: 'Encender el inventario real de una sucursal', description: 'Encender o apagar, por sucursal, que se pueda abrir un inventario total real (no de prueba). Se enciende cuando el simulacro de esa sucursal está aprobado. Los folios de prueba y los cíclicos no se frenan.', category: 'Comercial · Inventario físico' },
  [Permission.COMMERCIAL_EXPIRY_VER]: { label: 'Ver Caducidades', description: 'Consultar las hojas de Control de Caducidades (inspección de anaquel).', category: 'Comercial' },
  [Permission.COMMERCIAL_EXPIRY_CAPTURAR]: { label: 'Capturar Caducidades', description: 'Crear/editar hojas de Control de Caducidades y enviarlas (alimenta FEFO).', category: 'Comercial' },
  [Permission.COMMERCIAL_INVENTORY_ASIGNAR]: { label: 'Asignar personas al folio', description: 'Asignar contadores y supervisores a un folio de inventario específico.', category: 'Comercial · Inventario físico' },
  [Permission.COMMERCIAL_INVENTORY_RECIBIR]: { label: 'Auditar recepción (caducidad)', description: 'Capturar lote/caducidad con foto+OCR en la recepción y recibir el semáforo 🟢🟡🔴. La autorización de un rojo requiere Supervisar.', category: 'Comercial · Inventario físico' },
  [Permission.COMMERCIAL_PREVENTION_VER]: { label: 'Ver Prevención de inventarios', description: 'Consultar expedientes de investigación de diferencias y la línea de tiempo del SKU.', category: 'Comercial · Inventario físico' },
  [Permission.COMMERCIAL_PREVENTION_GESTIONAR]: { label: 'Gestionar Prevención de inventarios', description: 'Abrir expedientes, clasificar la causa raíz y resolver (segregado de contar/reconciliar).', category: 'Comercial · Inventario físico' },

  // Comercial — pedidos y cobros
  [Permission.COMMERCIAL_ORDERS_VER]: { label: 'Ver Pedidos', description: 'Consultar pedidos y su detalle.', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_ORDERS_CREAR]: { label: 'Crear Pedidos', description: 'Levantar pedidos en borrador.', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_ORDERS_CONFIRMAR]: { label: 'Confirmar Pedidos', description: 'Pasar pedidos de borrador a confirmado (reserva stock).', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_ORDERS_CANCELAR]: { label: 'Cancelar Pedidos', description: 'Cancelar pedidos y liberar el stock reservado.', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_ORDERS_FULFILL]: { label: 'Surtir Pedidos', description: 'Marcar pedidos como surtidos (consume stock).', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_PICKING_VER]: { label: 'Ver Surtido', description: 'Consultar el pool de pedidos por surtir y las olas de surtido.', category: 'Almacén · Surtido' },
  [Permission.COMMERCIAL_PICKING_GESTIONAR]: { label: 'Gestionar Surtido', description: 'Armar olas de surtido, asignarlas a un surtidor y cancelarlas.', category: 'Almacén · Surtido' },
  [Permission.COMMERCIAL_PAYMENTS_REGISTRAR]: { label: 'Registrar Cobros', description: 'Registrar pagos de pedidos (cash en beta).', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_PAYMENTS_VERIFICAR]: { label: 'Verificar Cobros', description: 'Verificar cobros de última milla contra el corte del repartidor.', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_PAYMENTS_REVERSAR]: { label: 'Reversar Cobros', description: 'Reversar/anular un cobro registrado por error.', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_RIDER_LIQUIDATION_GESTIONAR]: { label: 'Liquidar Repartidor', description: 'Gestionar el corte de caja y liquidación del repartidor de última milla.', category: 'Comercial · Pedidos' },
  [Permission.VENDOR_APP_ACCESS]: { label: 'Acceso a App Vendedor', description: 'Permite entrar a la app de vendedor standalone (cartera, levantar pedidos, visitas y captura).', category: 'Comercial · Pedidos' },

  // Comercial — promociones
  [Permission.COMMERCIAL_PROMOTIONS_VER]: { label: 'Ver Promociones', description: 'Consultar campañas y promociones vigentes.', category: 'Comercial · Promociones' },
  [Permission.COMMERCIAL_PROMOTIONS_GESTIONAR]: { label: 'Gestionar Promociones', description: 'Crear y editar promociones y campañas.', category: 'Comercial · Promociones' },

  // MKT — acuerdos con proveedor (formato MKTN001)
  [Permission.MKT_AGREEMENTS_VER]: { label: 'Ver Acuerdos con proveedor', description: 'Consultar los acuerdos promocionales negociados (formato MKTN001): mecánica, canales participantes, expediente y avance. El alcance decide qué plazas se ven.', category: 'MKT · Acuerdos' },
  [Permission.MKT_AGREEMENTS_GESTIONAR]: { label: 'Gestionar Acuerdos con proveedor', description: 'Levantar el formato MKTN001, editarlo, autorizarlo (asigna folio) y cerrarlo. Incluye ver el monto negociado y el presupuesto.', category: 'MKT · Acuerdos' },
  [Permission.MKT_AGREEMENT_EVIDENCE_SUBIR]: { label: 'Subir evidencia de promoción', description: 'Adjuntar la evidencia de ejecución (foto de exhibición, cenefa, anaquel) al expediente de su propia plaza. No permite crear ni autorizar acuerdos.', category: 'MKT · Acuerdos' },

  // Telemarketing (el ERP y el rol de prod lo llaman asi)
  [Permission.COMMERCIAL_TELEVENTA_VER]: { label: 'Ver Telemarketing', description: 'Acceso de lectura al módulo de telemarketing / call center: resumen del canal (facturación del ERP + actividad), cola de leads y reservas.', category: 'Telemarketing' },
  [Permission.COMMERCIAL_TELEVENTA_OPERATE]: { label: 'Operar Telemarketing', description: 'Trabajar el pool: tomar cliente, registrar llamada, levantar pedido.', category: 'Telemarketing' },
  [Permission.COMMERCIAL_QUOTES_VER]: { label: 'Ver Cotizaciones', description: 'Lectura de las cotizaciones de mayoreo: folio, cliente, vigencia, total y estado (borrador / enviada / aceptada / rechazada / vencida).', category: 'Telemarketing' },
  [Permission.COMMERCIAL_QUOTES_GESTIONAR]: { label: 'Gestionar Cotizaciones', description: 'Crear y editar cotizaciones de mayoreo: capturar la lista del cliente, poner precio (incluido por debajo de lista), enviar, y cerrarla como aceptada o rechazada.', category: 'Telemarketing' },
  [Permission.COMMERCIAL_QUOTES_PRECIO_LISTA]: { label: 'Cotizar sólo a precio 1 (sin mayoreo)', description: 'Prende o apaga «Solo precio 1 (sin mayoreo)» en una cotización y lo fija por cliente. Sin este permiso se ve el valor pero no se cambia: el del cliente se aplica solo.', category: 'Telemarketing' },
  [Permission.COMMERCIAL_QUOTES_VER_ALL]: { label: 'Ver cotizaciones de TODOS', description: 'Ve las cotizaciones de todas las personas de sus sucursales. Sin este permiso, cada quien ve y trabaja sólo las cotizaciones que hizo.', category: 'Telemarketing' },

  // Logística
  [Permission.LOGISTICS_FLEET_VER]: { label: 'Ver Flotilla', description: 'Consultar unidades, choferes y personal de logística.', category: 'Logística' },
  [Permission.LOGISTICS_ROUTE_EXPENSES_VER]: { label: 'Ver gasto de flota', description: 'El gasto de las rutas factura por factura, con litros y $/litro. Reemplaza la hoja CONTROL DE GASTOS RD.', category: 'Logística' },
  [Permission.LOGISTICS_ROUTE_EXPENSES_GESTIONAR]: { label: 'Capturar gasto de flota', description: 'Capturar, corregir y reclasificar el gasto de ruta (incluye los que llegaron SIN CLASIFICAR).', category: 'Logística' },
  [Permission.LOGISTICS_FLEET_GESTIONAR]: { label: 'Gestionar Flotilla', description: 'Alta y edición de unidades y personal de logística.', category: 'Logística' },
  [Permission.LOGISTICS_SHIPMENTS_VER]: { label: 'Ver Embarques', description: 'Consultar embarques y su estado.', category: 'Logística' },
  [Permission.LOGISTICS_SHIPMENTS_GESTIONAR]: { label: 'Gestionar Embarques', description: 'Crear y avanzar embarques en su máquina de estados.', category: 'Logística' },
  [Permission.LOGISTICS_GUIA_REPARTO_VER]: { label: 'Ver e imprimir la guía de reparto', description: 'La hoja de ruta del chofer: los viajes del día de su sucursal y, por parada, domicilio de entrega, bultos y folios de pedido, embarque y factura. Sin importes.', category: 'Logística' },
  [Permission.LOGISTICS_GUIDES_VER]: { label: 'Ver Guías', description: 'Consultar guías de entrega y destinatarios.', category: 'Logística' },
  [Permission.LOGISTICS_GUIDES_GESTIONAR]: { label: 'Gestionar Guías', description: 'Crear y editar guías y sus destinatarios.', category: 'Logística' },
  [Permission.LOGISTICS_EXPENSES_VER]: { label: 'Ver Costos', description: 'Consultar costos y gastos del viaje.', category: 'Logística' },
  [Permission.LOGISTICS_EXPENSES_GESTIONAR]: { label: 'Gestionar Costos', description: 'Registrar y editar costos del viaje.', category: 'Logística' },
  [Permission.LOGISTICS_PAYROLL_VER]: { label: 'Ver Liquidaciones', description: 'Consultar liquidaciones y períodos de pago.', category: 'Logística' },
  [Permission.LOGISTICS_PAYROLL_GESTIONAR]: { label: 'Gestionar Liquidaciones', description: 'Calcular y cerrar liquidaciones por período.', category: 'Logística' },
  [Permission.LOGISTICS_PAGOS_VER]: { label: 'Ver Pagos de viaje', description: 'Consultar los viajes por completar, lo que cobra cada persona en la catorcena (comisión, viáticos y carga por caja) y las tarifas con su historial.', category: 'Logística' },
  [Permission.LOGISTICS_COSTO_UNIDAD_VER]: { label: 'Ver Costo por unidad', description: 'Consultar el costo de cada unidad de Transportes contra su presupuesto (gasto de Kepler, km del GPS, comisiones por guía), la bandeja de gastos sin unidad, el presupuesto y la reposición.', category: 'Logística' },
  [Permission.LOGISTICS_COSTO_UNIDAD_GESTIONAR]: { label: 'Gestionar Costo por unidad', description: 'Asignar gastos de Kepler a su unidad, editar la ficha y el presupuesto, capturar la nómina administrativa y el odómetro. Incluye ver salarios y nómina administrativa.', category: 'Logística' },
  [Permission.LOGISTICS_PAGOS_GESTIONAR]: { label: 'Gestionar Pagos de viaje', description: 'Capturar quién fue en cada viaje, su horario y quién cargó, y armar el vale de comisiones y viáticos de cada persona.', category: 'Logística' },
  [Permission.LOGISTICS_CONFIG_GESTIONAR]: { label: 'Configurar Logística', description: 'Parámetros financieros (factores, costo por km).', category: 'Logística' },
  [Permission.LOGISTICS_TARIFAS_AUTORIZAR]: { label: 'Autorizar tarifas de logística', description: 'Cambiar, borrar o desactivar una tarifa ya fijada (comisión por ruta, viáticos, maniobra de carga). Capturarla la primera vez no lo necesita.', category: 'Logística' },
  [Permission.LOGISTICS_CARTAPORTE_VER]: { label: 'Ver Carta Porte', description: 'Consultar documentos Carta Porte timbrados.', category: 'Logística' },
  [Permission.LOGISTICS_CARTAPORTE_GESTIONAR]: { label: 'Timbrar Carta Porte', description: 'Validar y timbrar Carta Porte (CFDI Traslado) ante el SAT.', category: 'Logística' },

  // ── Fase AZ — permisos jerárquicos nuevos ─────────────────────────────
  [Permission.PLATFORM_AGENTE_PREGUNTAR]: { label: 'Pregúntale a la Suite', description: 'Hacerle preguntas al agente de la Suite, que lee toda la base de producción (nómina y banco incluidos) y los documentos del proyecto. Sólo lee: no escribe nada.', category: 'Configuración' },
  [Permission.PLATFORM_HEALTH_VER]: { label: 'Ver Salud de la plataforma', description: 'Estado de la base de datos (motor, version, alertas) y el tablero de carriles/cron. Es infraestructura, no administracion de personas: no abre ni el padron ni los puestos.', category: 'Configuración' },
  [Permission.FINANCE_EXPENSE_AREAS_GESTIONAR]: { label: 'Gestionar Áreas de gasto', description: 'El catalogo de areas de gasto de Finanzas y a quien se le asigna cada una. Antes lo abria el permiso de administrar usuarios.', category: 'Finanzas' },
  [Permission.COMMERCIAL_PROMOTERS_GESTIONAR]: { label: 'Gestionar Promotores de marca', description: 'Que promotor revisa que marcas (caducidades). Ver lo propio va con Ver Caducidades; esto es la asignacion.', category: 'Comercial' },
  [Permission.ROLES_VER]: { label: 'Ver Roles', description: 'Consultar roles y sus permisos (solo lectura).', category: 'Configuración' },
  [Permission.COMMERCIAL_ANALYTICS_VER]: { label: 'Ver Analítica Comercial', description: 'Command center, salidas, ventas por ruta, dead-stock, salud de inventario, cliente 360 e histórico de venta. (Sell-Out tiene su propio permiso.)', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_PROFITABILITY_VER]: { label: 'Ver Rentabilidad', description: 'Sólo la cascada de margen (MR): margen por sucursal/marca/producto, palancas por proveedor y valuación de inventario. Abre COSTO y margen, que el resto de la analítica no muestra.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_SELLOUT_VER]: { label: 'Ver Sell-Out por empresa', description: 'Solo el reporte Sell-Out por empresa (RS): matriz producto × sucursal con cajas y monto, + XLSX/PDF. No abre el resto de la analítica.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_SELLOUT_ANALYSIS_VER]: { label: 'Ver Análisis (Sell-Out BI)', description: 'El sub-módulo Análisis sobre la venta de Sell-Out: explica el cambio (causa raíz), pregúntale en español y radar de anomalías. Misma verdad que el reporte, otra forma de interrogarla.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_SELLOUT_TARGETS_GESTIONAR]: { label: 'Gestionar metas de venta', description: 'Capturar y editar los objetivos de venta por mes (total/sucursal/canal) que el sub-módulo Análisis compara contra lo real. Leer las metas va con el permiso de ver Análisis.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_SALIDAS_VER]: { label: 'Ver Salidas por producto', description: 'Solo el reporte Salidas por producto (ventas/existencia/costos por sucursal × producto) + XLSX.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_ROUTE_SALES_VER]: { label: 'Ver Ventas por ruta', description: 'Solo el reporte Ventas por ruta (mensual sucursal × ruta) + XLSX.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_ROUTE_COUNT_REGISTRAR]: { label: 'Registrar conteo de camión', description: 'Capturar el inventario físico de un camión de Ruta Directa. No es una lectura: el conteo RESETEA el saldo publicado de esa ruta y manda a cero lo que no lista.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_COMMISSIONS_VER]: { label: 'Ver comisiones de ruta', description: 'Las corridas de comisión quincenal de Ruta Directa y su detalle por chofer y supervisor. Es nómina: separado de Ventas por ruta a propósito.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_COMMISSIONS_GESTIONAR]: { label: 'Calcular comisiones de ruta', description: 'Calcular la corrida del periodo y configurar padrón, tabulador, bonos y nómina del supervisor. No aprueba ni paga.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_COMMISSIONS_APROBAR]: { label: 'Aprobar comisiones de ruta', description: 'Autorizar la corrida calculada, o anular una ya aprobada. Nadie aprueba una corrida que calculó él mismo.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_COMMISSIONS_PAGAR]: { label: 'Marcar pagadas las comisiones de ruta', description: 'Registrar que la corrida aprobada ya se depositó. Sólo pasa de aprobada a pagada.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_COMMISSIONS_CONCILIAR]: { label: 'Explicar diferencias de comisiones de ruta', description: 'Elegir con qué solicitud de gasto tecleada se compara cada solicitud que armaría la Suite y escribir por qué difiere cada renglón. No calcula, no aprueba ni paga.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_COMMISSIONS_REVISAR]: { label: 'Revisar la catorcena de comisiones de ruta', description: 'Dar el visto bueno a la corrida de una catorcena, o devolverla diciendo por qué, antes de que Dirección la apruebe. No calcula, no aprueba ni paga.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_COMMISSIONS_IMPUTAR]: { label: 'Decidir a dónde va cada solicitud de comisiones de ruta', description: 'Elegir en qué sucursal se pide cada solicitud de comisiones y con qué proyecto (presupuesto) y departamento de Kepler, desde una catorcena. No explica diferencias, no aprueba ni paga.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_ROUTE_PROFIT_VER]: { label: 'Ver rentabilidad de Ruta Directa', description: 'Si la ruta gana dinero: utilidad bruta, kilómetros del GPS y el gasto del departamento. Publica nómina y comisiones del área, por eso va separado de Ventas por ruta.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_SALES_DOCS_VER]: { label: 'Ver Facturación de Telemarketing', description: 'Facturas de telemarketing del ERP (U/D/8) y su anexo imprimible con pagaré. No incluye Pedidos.', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_TICKETS_VER]: { label: 'Ver Tickets de venta', description: 'Buscar cualquier folio de venta (ticket de mostrador, telemarketing, credito o pedido propio) y reimprimirlo en formato ticket o carta, con el descuento desglosado. Solo lectura: no altera nada en el ERP.', category: 'Comercial' },
  [Permission.COMMERCIAL_CUSTOMERS360_VER]: { label: 'Ver Clientes 360', description: 'Solo la ficha analítica Clientes 360 (compra agregada del ERP por cliente y sus productos).', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_HISTORICAL_VER]: { label: 'Ver Histórico de venta', description: 'Solo el histórico de venta del ERP (diario, top productos, por zona, ranking, margen por categoría).', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_DEADSTOCK_VER]: { label: 'Ver Stock muerto', description: 'Solo el reporte de stock muerto (productos sin rotación).', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_INVHEALTH_VER]: { label: 'Ver Salud de inventario', description: 'Solo el reporte de salud de inventario (días de cobertura + status por producto × almacén).', category: 'Comercial · Analítica' },
  [Permission.COMMERCIAL_ERP_PROMOS_VER]: { label: 'Ver Descuentos de caja (Kepler)', description: 'Solo la vista de promociones vigentes del ERP (Kepler). Distinto de gestionar promociones propias.', category: 'Comercial · Promociones' },
  [Permission.COMMERCIAL_VENDOR_SALES_VER]: { label: 'Ver Ventas de vendedor', description: 'Solo el reporte de ventas de vendedor (parte comercial del ticket OCR: por tienda/captura/ruta).', category: 'Comercial' },
  [Permission.COMMERCIAL_CARTERA_VER]: { label: 'Ver Cartera', description: 'Consultar la cartera de ventas y la asignación de rutas a vendedores.', category: 'Comercial · Cartera' },
  [Permission.COMMERCIAL_MONITOREO_VECINAL_VER]: { label: 'Ver Monitoreo vecinal', description: 'Ver la actividad de vendedores, surtidores y cajeras de la preventa vecinal: clientes visitados, pedidos surtidos y revisados, tiempos y ubicación.', category: 'Comercial · Cartera' },
  [Permission.COMMERCIAL_CARTERA_GESTIONAR]: { label: 'Gestionar Cartera', description: 'Asignar rutas y orden de visita a los vendedores.', category: 'Comercial · Cartera' },
  [Permission.COMMERCIAL_ROUTE_WAREHOUSE_GESTIONAR]: { label: 'Cambiar sucursal de surtido de ruta', description: 'Elegir de qué sucursal se surte una ruta de su tipo (vecinal o directa). Mueve la existencia que ve el vendedor, la tienda a la que reporta su arqueo y la sucursal del alta de sus clientes nuevos.', category: 'Comercial · Cartera' },
  [Permission.COMMERCIAL_PRODUCTS_VER]: { label: 'Ver Productos', description: 'Consultar el catálogo comercial de productos.', category: 'Comercial' },
  [Permission.COMMERCIAL_PRODUCTS_GESTIONAR]: { label: 'Gestionar Productos', description: 'Alta y edición del catálogo comercial de productos.', category: 'Comercial' },
  [Permission.COMMERCIAL_THOT_VER]: { label: 'Ver Thot / IA', description: 'Chat comercial e inteligencia de recomendación (Thot).', category: 'Comercial · Thot' },
  [Permission.COMMERCIAL_THOT_GESTIONAR]: { label: 'Gestionar Thot / IA', description: 'Curar contenido y recomendaciones del motor Thot.', category: 'Comercial · Thot' },
  [Permission.COMMERCIAL_INTELLIGENCE_VER]: { label: 'Ver inteligencia interna', description: 'Tableros internos: hallazgos, diagnósticos, acciones, autonomía y señales agregadas. NO para clientes B2B.', category: 'Comercial · Thot' },
  [Permission.TRADE_ROUTE_PLAN_VER]: { label: 'Ver Agenda de Rutas', description: 'Consultar la agenda diaria de rutas del equipo de campo.', category: 'Seguimiento' },
  [Permission.TRADE_ROUTE_PLAN_GESTIONAR]: { label: 'Gestionar Agenda de Rutas', description: 'Definir y editar la asignación diaria de rutas al equipo.', category: 'Seguimiento' },
  [Permission.LOGISTICS_TRANSFERS_VER]: { label: 'Ver Traspasos', description: 'Consultar traspasos y movimientos que no son venta (consolidación/recepción).', category: 'Logística' },
  [Permission.PORTAL_B2B_ACCESS]: { label: 'Acceso a Portal B2B', description: 'Permite entrar al portal de autoservicio para clientes B2B.', category: 'Portal B2B' },

  // ── Proyecto Finanzas ──────────────────────────────────────────────────
  [Permission.FINANCE_INCOME_VER]: { label: 'Ver Ingresos Contables', description: 'Proyecto Finanzas: ingresos contables (pólizas de venta 401), desglose por canal y plaza, y cuadre contra el hecho de venta y la cobranza.', category: 'Finanzas' },
  [Permission.FINANCE_CORTES_VER]: { label: 'Ver Cortes/Sucursales', description: 'Proyecto Finanzas: cortes de caja POS de cada sucursal (cliente CONTADO), los cobros aplicados a cada corte, su saldo pendiente y el cuadre contra el arqueo del turno.', category: 'Finanzas' },
  [Permission.FINANCE_CORTES_CONVERTIR]: { label: 'Convertir tickets sin factura', description: 'Proyecto Finanzas: confirmar un día de una sucursal para que la Suite escriba en Kepler la factura no fiscal (UD1201) de cada ticket de contado que ninguna factura cubrió, con su póliza en el mes del ticket (ADR-129).', category: 'Finanzas' },
  [Permission.FINANCE_CORTES_TIMBRAR_GLOBAL]: { label: 'Timbrar la factura global', description: 'Proyecto Finanzas: pedir desde Cortes la factura global de contado de un día y una sucursal. Kepler la hace, con su póliza, y la timbra ante el SAT: para deshacerla hay que cancelarla.', category: 'Finanzas' },
  [Permission.FINANCE_EXPENSES_VER]: { label: 'Ver Egresos Contables', description: 'Proyecto Finanzas: egresos contables (pólizas de gastos 6xx y compras 5xx), desglose por cuenta/beneficiario y drill a documentos.', category: 'Finanzas' },
  [Permission.FINANCE_AI_CHAT]: { label: 'Chat AI de Finanzas (Maat)', description: 'Conversar con Maat: consultas sobre balanza, egresos, proveedores y hallazgos. Solo lectura de datos.', category: 'Finanzas' },
  [Permission.FINANCE_FINDINGS_GESTIONAR]: { label: 'Gestionar Hallazgos y Conocimiento', description: 'Confirmar/descartar hallazgos del motor de patrones y curar la base de conocimiento de Maat.', category: 'Finanzas' },
  [Permission.FINANCE_BANK_VER]: { label: 'Ver Bancos (conciliación)', description: 'Módulo Bancos: estados de cuenta clasificados, tablero Concentrado, ¿Cuadra?, conciliación banco↔Kepler y cuadre de saldos.', category: 'Finanzas' },
  [Permission.FINANCE_BANK_GESTIONAR]: { label: 'Gestionar Bancos', description: 'Subir estados de cuenta, reclasificar movimientos, editar catálogo/reglas de clasificación, correr matching y enviar diferencias a hallazgos.', category: 'Finanzas' },
  [Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR]: { label: 'Confirmar compras con tarjeta', description: 'Bancos › Compras con tarjeta: confirmar (o corregir) el reparto entre departamentos de una compra con la tarjeta empresarial —gasolina y casetas— que la Suite ya armó; la Suite escribe entonces en Kepler la solicitud, el gasto y el pago. Sin esta confirmación no se escribe nada.', category: 'Finanzas' },
  [Permission.FINANCE_BANK_TRASPASO_CONFIRMAR]: { label: 'Confirmar traspasos a Kepler', description: 'Bancos › Traspasos: confirmar un traspaso entre cuentas propias que la Suite no pudo resolver sola, para que escriba su N-A-26 en Kepler con la póliza del mes del movimiento. Lo que la Suite SÍ resuelve sola (cuenta nombrada o llave) no pasa por aquí.', category: 'Finanzas' },
  [Permission.FINANCE_BANK_COBRO_CLIENTE_REGISTRAR]: { label: 'Registrar cobros de clientes en Kepler', description: 'Bancos › Cobros de clientes: registrar en Kepler el cobro de un depósito que la Suite reconoció (cliente y factura exactos). Kepler da de alta el cobro y lo timbra ante el SAT; la vuelta atrás es cancelarlo en Kepler. Además debe estar encendido en la sucursal.', category: 'Finanzas' },
  [Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE]: { label: 'Atender cobros de clientes sin timbre', description: 'Aviso en la campana y en Bancos › Cobros de clientes cuando un cobro que la Suite registró en Kepler sigue sin timbre a las 48 horas. Kepler no lo vuelve a timbrar: se cancela en Kepler y se registra a mano.', category: 'Finanzas' },
  [Permission.FINANCE_BANK_IDENTIFICAR_TIENDAS]: { label: 'Identificar depósitos de sucursales', description: 'Depósitos por identificar: ver los depósitos del banco que son venta de una sucursal y decir de cuál y de qué día. No muestra saldos ni escribe en Kepler.', category: 'Finanzas' },
  [Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES]: { label: 'Identificar depósitos de clientes', description: 'Depósitos por identificar: ver los depósitos del banco que son pago de un cliente y decir de cuál. No muestra saldos ni escribe en Kepler.', category: 'Finanzas' },
  [Permission.FINANCE_BANK_IDENTIFICAR_RESTO]: { label: 'Identificar todos los depósitos', description: 'Depósitos por identificar: ver las tres listas (sucursales, clientes y el resto) y decir que un depósito no es venta: un traspaso, un préstamo o una devolución. No muestra saldos ni escribe en Kepler.', category: 'Finanzas' },
  [Permission.FINANCE_COLLECTIONS_VER]: { label: 'Ver Cobranza (comprobantes)', description: 'Módulo Cobranza: lista de cobros de Kepler (UA0501), adjuntar la ficha de depósito (imagen/PDF), correr OCR y ver el cuadre de monto.', category: 'Finanzas' },
  [Permission.FINANCE_CARTERA_TELEFONOS]: { label: 'Corregir teléfonos de la cartera', description: 'Cambiar el teléfono del cliente directo en Kepler (en cada sucursal donde está dado de alta) y guardar el del vendedor. Escribe en el ERP: sólo funciona con la escritura encendida para esa sucursal.', category: 'Finanzas' },
  [Permission.FINANCE_PEDIDOS_AUTORIZAR]: { label: 'Autorizar pedidos de telemarketing', description: 'Bandeja «Por autorizar» de Crédito de clientes: autorizar, rechazar o pasar a Dirección General un pedido de telemarketing que no pasó solo, y regresar uno autorizado solo mientras no se surta. Autorizar y regresar escriben en Kepler: sólo funciona con la escritura encendida para esa sucursal.', category: 'Finanzas' },
  [Permission.FINANCE_RESTOS_CERRAR]: { label: 'Cerrar restos de centavos de clientes', description: 'Cerrar en Kepler el resto de centavos que queda en una factura ya cobrada (hasta $10), con el Ajuste Abono que el ERP ya trae, en vez de capturar un cobro de centavos que dice que entró dinero y no entró. Escribe en el ERP: sólo funciona con la escritura encendida para esa sucursal. No emite factura: lo que la factura siga debiendo ante el SAT queda registrado.', category: 'Finanzas' },
  [Permission.FINANCE_RECEIVABLES_VER]: { label: 'Ver Crédito de clientes', description: 'Módulo Cartera / Partidas vivas: estado de cuenta CxC read-only de Kepler (kdue) — saldo, vencido y aging por cliente, con drill al auxiliar por documento.', category: 'Finanzas' },
  [Permission.FINANCE_COLLECTIONS_GESTIONAR]: { label: 'Gestionar Cobranza', description: 'Validar o rechazar los comprobantes de depósito adjuntados a los cobros.', category: 'Finanzas' },
  [Permission.FINANCE_PAYMENTS_VER]: { label: 'Ver Pagos a Proveedor (comprobantes)', description: 'Módulo Pagos: lista de pagos a proveedor de Kepler (XD2501), adjuntar el comprobante de transferencia (imagen/PDF), correr OCR y ver el cuadre de monto. También gatea el Calendario de Pagos y los Compromisos financieros (Fase TP).', category: 'Finanzas' },
  [Permission.FINANCE_PAYMENTS_GESTIONAR]: { label: 'Gestionar Pagos a Proveedor', description: 'Validar o rechazar los comprobantes de transferencia adjuntados a los pagos. También asigna/reprograma/prepara pagos en el Calendario de Pagos y autoriza Compromisos financieros (Fase TP).', category: 'Finanzas' },
  [Permission.FINANCE_CHARGE_CONTRACTS_GESTIONAR]: { label: 'Gestionar contratos de cargos del banco', description: 'Los contratos que sustentan lo que el banco cobra solo (arrendamiento, crédito, seguro, cuotas de comisión): confirmar o rechazar lo que el sistema propone, dar de alta uno nuevo, corregir una propuesta, subir su PDF y terminarlo. Con el contrato confirmado, el cargo de cada mes entra al Calendario ya autorizado (DCR5). Permiso restringido a Tesorería y Finanzas — no lo incluye "Gestionar Pagos a Proveedor".', category: 'Finanzas' },
  [Permission.FINANCE_CORTE_LIBERAR]: { label: 'Desbloquear facturas «por confirmar»', description: 'En el Calendario de Pagos, desbloquea a mano una factura de sucursal de antes del corte del 1-oct que el candado deja «por confirmar» porque Oficinas tiene una copia, un pago o una nota por su importe. Se ve la evidencia y se escribe el motivo; al desbloquearla, sus copias de Oficinas sin pagar quedan bloqueadas para que la misma deuda no se pague dos veces. Permiso restringido a Tesorería y Finanzas — no lo incluye "Gestionar Pagos a Proveedor".', category: 'Finanzas' },
  [Permission.FINANCE_PAYMENT_CALENDAR_AUTORIZAR]: { label: 'Autorizar Calendario de Pagos', description: 'Libera el lote de pagos del día (separado de quien lo prepara) y aprueba/rechaza cambios de cuenta bancaria de proveedor. Permiso restringido — no lo incluye "Gestionar Pagos a Proveedor".', category: 'Finanzas' },
  [Permission.FINANCE_CFDI_NORMA_DECIDIR]: { label: 'Decidir facturas fuera de norma fiscal', description: 'En «Facturas fuera de norma», decide si una factura recibida con uso S01 (sin efectos fiscales) o con un régimen distinto de 612 se usa o no se usa, con su motivo, y revoca una decisión. Sin esa decisión el Calendario de Pagos no la autoriza. Basta una firma, de Administración o de Contabilidad.', category: 'Finanzas' },
  [Permission.FINANCE_CAJA_VER]: { label: 'Ver Caja General', description: 'Modulo Caja General: libro de ingresos y egresos de efectivo, arqueo por denominacion y saldo corrido. La plataforma es la fuente principal del efectivo (Fase CG).', category: 'Finanzas' },
  [Permission.FINANCE_CAJA_GESTIONAR]: { label: 'Capturar en Caja General', description: 'Registrar fichas de efectivo, comprobantes de gasto y depositos, con su cuenta y concepto de Kepler. NO autoriza el corte.', category: 'Finanzas' },
  [Permission.FINANCE_CAJA_VENTANILLA]: { label: 'Trabajar Caja General en la Ventanilla', description: 'En Caja General abre la Ventanilla (pagar es registrar, lo que entra se cuenta por pieza, lo no explicado va a Suspenso) en lugar de Captura. Es el cambio de forma de trabajar: no da acceso por si sola, requiere ademas ver, capturar o autorizar la caja.', category: 'Finanzas' },
  [Permission.FINANCE_CAJA_AUTORIZAR]: { label: 'Autorizar corte de Caja General', description: 'Cierra y autoriza el corte de caja (separado de quien captura) y confirma el mapa de cuentas hacia el concepto de Kepler. Permiso restringido -- no lo incluye "Capturar en Caja General".', category: 'Finanzas' },
  [Permission.FINANCE_CAOS_VER]: { label: 'Ver Caja Fuerte (CAOS)', description: 'Reporte de movimientos de la caja fuerte de efectivo CAOS: depositos y dispensaciones por denominacion, por usuario, con su referencia. Solo lectura (Fase CS).', category: 'Finanzas' },
  [Permission.FINANCE_CAOS_VINCULOS_VER]: { label: 'Ver vinculos de la Caja Fuerte (CAOS)', description: 'Supervision: a que movimientos de Caja General se vinculo cada deposito o retiro de CAOS, cuanto tomo cada uno y cuanto queda libre. Solo lectura.', category: 'Finanzas' },
  [Permission.FINANCE_HOJA_GASTOS_CERRAR]: { label: 'Cerrar la hoja de gastos de zona', description: 'Autoriza por la zona la hoja de gastos diarios (la que antes se llenaba en Excel) y la manda a finanzas; puede cancelarla antes de que finanzas la apruebe. Quien la cierra no la aprueba.', category: 'Finanzas' },
  // ⚠️ `[VE.1]` Estas dos descripciones contaban la Fase TP —capacidad de pago y gastos que
  // alimentan el Calendario— y se quedaron ahí mientras el módulo crecía (Fase PU / ADR-066):
  // hoy también trae el plan de ventas 13×4, el estado de resultados contra el real del ODS, el
  // flujo de efectivo y las campañas. Quien reparte desde `/admin/roles` lee ESTO para decidir,
  // así que una descripción vieja no es un detalle de redacción: es dar una llave sin saber
  // qué abre.
  [Permission.PRESUPUESTOS_VER]: { label: 'Ver Presupuestos', description: 'Módulo Presupuestos (/presupuesto): plan de ventas por periodo 13x4, presupuesto de gastos, estado de resultados del ejercicio contra el real, flujo de efectivo, campañas, y la capacidad de pago autorizada por fecha (con su historial) que alimenta el Calendario de Pagos. Solo lectura.', category: 'Finanzas' },
  [Permission.PRESUPUESTOS_GESTIONAR]: { label: 'Gestionar Presupuestos', description: 'Crear el ejercicio presupuestal y mandarlo a firma, capturar o proponer el plan de ventas y de gastos, materializarlo a partidas, mover el ledger de 5 estados (reservar/comprometer/ejercer/pagar) y FIJAR LA CAPACIDAD DE PAGO POR FECHA, que es el tope dentro del cual el Calendario de Pagos puede programar. PREPARA; NO aprueba — aprobar el ejercicio es "Aprobar Presupuestos", una clave aparte ([PVI.10]).', category: 'Finanzas' },
  [Permission.PRESUPUESTOS_APROBAR]: { label: 'Aprobar Presupuestos', description: 'Aprueba el ejercicio presupuestal y lo hace vigente: lo que estaba pendiente pasa a aprobado, se materializan sus partidas y a partir de ahí gobierna el gasto. Permiso restringido — NO lo incluye "Gestionar Presupuestos", que prepara. Sigue sin poderse auto-aprobar la propia captura.', category: 'Finanzas' },
  [Permission.PRESUPUESTOS_INGRESOS_SUBIR]: { label: 'Subir el estimado de ingresos', description: 'Subir desde Presupuesto › Ingresos el Excel con lo que se espera cobrar cada día, y descartarlo si salió mal. Queda como borrador: no cambia los topes de pago hasta que alguien con "Aprobar Presupuestos" lo pone vigente.', category: 'Finanzas' },
  [Permission.DEV_PROJECTS_VER]: { label: 'Ver proyectos de desarrollo', description: 'Desarrolladores › Proyectos: consultar la bitácora de proyectos del equipo de desarrollo (objetivo, adjuntos, responsable y estado). Solo lectura.', category: 'Desarrolladores' },
  [Permission.DEV_PROJECTS_GESTIONAR]: { label: 'Dar de alta y editar proyectos de desarrollo', description: 'Desarrolladores › Proyectos: dar de alta un proyecto (folio DEV-AAAA-NNNN), escribir o dictar su objetivo, adjuntar documentos, fotos y videos, asignarlo a un desarrollador y cambiar su estado.', category: 'Desarrolladores' },
  [Permission.SERVICIO_REPORTAR]: { label: 'Reportar un problema o necesidad', description: 'Mesa de Servicio: reportar un problema o pedir algo (queda con folio SRV-AAAA-NNNNN) y ver, comentar, confirmar o reabrir SOLO lo propio. No da acceso a la bandeja de atención ni a las solicitudes de otras personas.', category: 'Mesa de Servicio' },
  [Permission.SERVICIO_ATENDER]: { label: 'Atender solicitudes de servicio', description: 'Mesa de Servicio: ver la bandeja de la cola, tomar solicitudes, escribir notas internas (el solicitante no las ve), cambiar el estado, resolver y registrar tiempo trabajado.', category: 'Mesa de Servicio' },
  [Permission.DEFINICIONES_VER]: { label: 'Ver definiciones de negocio', description: 'Ver las preguntas de negocio que el sistema tiene abiertas o contestadas (qué decide cada una, quién la contesta y su respuesta vigente). No contesta: cada pregunta la contesta su dueño.', category: 'Configuración' },
  [Permission.DEFINICIONES_CONTESTAR]: { label: 'Contestar las definiciones a tu nombre', description: 'Abrir tu bandeja de preguntas de negocio y contestar las que te asignaron. Sólo las tuyas: el sistema rechaza contestar una pregunta de otra persona.', category: 'Configuración' },
  [Permission.COMMERCIAL_ALTA_CLIENTES]: { label: 'Dar de alta clientes', description: 'Capturar la solicitud de alta de un cliente (desde su constancia del SAT o a mano), ver las de tu sucursal y ligarlas con la clave que les dio Kepler.', category: 'Comercial' },
  [Permission.COMMERCIAL_ALTA_CLIENTES_CREDITO]: { label: 'Aprobar crédito de clientes nuevos', description: 'Decidir el límite de crédito, el plazo y el descuento que pidió una solicitud de alta, con motivo. Es dinero: queda quién lo decidió y cuándo.', category: 'Comercial' },
  [Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER]: { label: 'Dar de alta clientes en Kepler', description: 'Escribir la ficha del cliente directo en las bases de Kepler (las 9 sucursales y el concentrador) desde una solicitud lista. Escribe en el ERP: sólo funciona con la escritura encendida para esa sucursal.', category: 'Comercial' },
  [Permission.COMPRAS_OC_CANCELAR]: { label: 'Cancelar OC en Kepler', description: 'Cancelar desde Abiertas en Kepler una orden de compra pendiente y sin vale de entrada, con motivo. Escribe en Kepler igual que cancelarla ahí: la OC queda cancelada y su requisición vuelve a quedar abierta.', category: 'Compras' },
  [Permission.COMPRAS_OC_EDITAR]: { label: 'Editar cantidades de OC en Kepler', description: 'Cambiar desde Abiertas en Kepler las cantidades de una orden de compra pendiente y sin vale de entrada, con motivo. Escribe en el ERP.', category: 'Compras' },
  [Permission.COMPRAS_REQUISICION_CANCELAR]: { label: 'Cancelar requisición en Kepler', description: 'Cancelar en Kepler, desde la ficha de la requisición y con motivo, una requisición de compra que ya no tiene orden de compra viva. Escribe en Kepler igual que cancelarla ahí, y en la Suite la requisición queda cancelada con el motivo y quién.', category: 'Compras' },
  [Permission.COMMERCIAL_ALTA_CLIENTES_VER]: { label: 'Consultar altas de clientes', description: 'Ver la bandeja de solicitudes de alta de tus sucursales, su ficha para Kepler y su constancia. Sólo consulta: no captura, no liga con Kepler, no cancela y no decide crédito.', category: 'Comercial' },
  [Permission.DEFINICIONES_GESTIONAR]: { label: 'Repartir definiciones de negocio', description: 'Asignar quién contesta cada pregunta de negocio, fijarle plazo o descartarla con motivo. No contesta por otro: para contestar, se la asigna.', category: 'Configuración' },
  [Permission.TAREAS_PUESTO_ENTREGAR]: { label: 'Entregar mis tareas del manual', description: 'Ver las tareas que el manual de tu puesto te pide hoy y entregarlas con su evidencia (fotos, documento o lo escrito). Sólo las tuyas: un punto cuenta como hecho cuando tiene evidencia, no con la marca.', category: 'Recursos Humanos' },
  [Permission.TAREAS_PUESTO_EQUIPO_VER]: { label: 'Ver las tareas de mi equipo', description: 'Ver el avance del día de las personas cuyo puesto depende del tuyo en el organigrama (y de tu sucursal, si tienes una): qué entregaron, qué falta y qué venció. No entrega por ellas.', category: 'Recursos Humanos' },
  [Permission.TAREAS_PUESTO_NORMA_GESTIONAR]: { label: 'Editar el manual de tareas por puesto', description: 'Cambiar los puntos de control de una tarea del manual. No se pisa: queda una versión nueva con fecha y motivo, y cada entrega guarda la versión con la que se juzgó.', category: 'Recursos Humanos' },
  [Permission.VALE_SERVICIO_LEVANTAR]: { label: 'Levantar vales de servicio', description: 'Levantar un vale de servicio (qué se necesita, dónde y para qué área) y ver los tuyos: los que pediste y los que te asignaron. Un vale asignado a ti lo puedes trabajar y cerrar.', category: 'Vales de servicio' },
  [Permission.VALE_SERVICIO_ATENDER]: { label: 'Atender vales de servicio', description: 'Ver la cola de vales abiertos y tomar uno: queda a tu nombre y en proceso. Cerrar un vale exige escribir el trabajo que se hizo.', category: 'Vales de servicio' },
  [Permission.VALE_SERVICIO_GESTIONAR]: { label: 'Coordinar vales de servicio', description: 'Ver todos los vales, asignarlos o reasignarlos, cancelar cualquiera y reabrir uno cerrado con su motivo. Todo queda en el historial del vale.', category: 'Vales de servicio' },
  [Permission.SERVICIO_COORDINAR]: { label: 'Coordinar la Mesa de Servicio', description: 'Mesa de Servicio: asignar y reasignar solicitudes, confirmar o cambiar la prioridad (solo aquí se fija Alta y Urgente), ver los reportes de cumplimiento y administrar colas, categorías y plazos del SLA.', category: 'Mesa de Servicio' },
  [Permission.FINANCE_RECON_ASIGNAR]: { label: 'Asignar tareas de conciliación', description: 'Repartir y reasignar a Finanzas los movimientos sin conciliar en Kepler (reparto automático + asignación manual). Ver/resolver la propia tarea usa los permisos de Bancos.', category: 'Finanzas' },
  [Permission.FINANCE_RECON_RECIBIR]: { label: 'Recibe tareas de conciliación (área Finanzas)', description: 'Marca al rol como parte del equipo de Finanzas al que el motor reparte tareas de conciliación. Quítalo y ese rol deja de recibir tareas.', category: 'Finanzas' },
  [Permission.FINANCE_EXPENSES_VER_ALL]: { label: 'Ver gastos de TODOS los departamentos', description: 'Comprobación de gastos: ve los gastos de todas las áreas. Sin este permiso, el usuario solo ve los gastos de las áreas que se le asignaron.', category: 'Finanzas' },
  [Permission.FINANCE_EXPENSES_COMPROBAR]: { label: 'Comprobar gastos (validar/rechazar)', description: 'Comprobación de gastos: validar o rechazar la comprobación adjunta a un gasto. Capturar/subir el comprobante NO requiere este permiso.', category: 'Finanzas' },
  [Permission.FINANCE_EXPENSES_CAPTURAR]: { label: 'Capturar comprobante de gasto', description: 'Comprobación de gastos: subir el folio del gasto (Kepler) y su comprobante, y ver sus propias capturas. NO da acceso a la bandeja de revisión ni a validar/rechazar.', category: 'Finanzas' },
  [Permission.FINANCE_EXPENSES_IMPUESTOS]: { label: 'Pedir impuestos y SUA', description: 'Mis gastos › Pedir un gasto: pedir el pago de impuestos, ISN, SUA e INFONAVIT (cuentas 760–763 y 601-015) con el documento de la autoridad. Sólo Contabilidad (DS60). Sin este permiso esos conceptos se ven deshabilitados.', category: 'Finanzas' },
  [Permission.FINANCE_EXPENSES_HISTORIAL_TODOS]: { label: 'Ver el historial de gastos de TODOS', description: 'Historial de gastos: además de lo propio, ve la pestaña «Todos» (los levantamientos de toda la empresa, por día) y abre el vale de cualquier persona. Sin este permiso sólo lo ven los administradores de la plataforma. Se otorga por persona, no por rol.', category: 'Finanzas' },
  [Permission.FISCAL_LISTAS_VER]: { label: 'Ver Listas SAT (EFOS 69-B / Art. 69)', description: 'Proyecto Finanzas: bandeja de proveedores del tenant que aparecen en las listas negras del SAT (EFOS 69-B, Art. 69) y RFCs con problema estructural, con drill a documentos.', category: 'Finanzas' },
  [Permission.FISCAL_LISTAS_GESTIONAR]: { label: 'Gestionar Listas SAT', description: 'Triage de coincidencias EFOS/Art.69, disparar el cruce/validación y refrescar las listas del SAT.', category: 'Finanzas' },
  [Permission.FISCAL_CFDI_VER]: { label: 'Ver CFDI', description: 'Almacén de CFDI 4.0 descargados del SAT: cabecera, impuestos, método de pago, estatus.', category: 'Finanzas' },
  [Permission.FISCAL_REP_RECLAMAR]: { label: 'Reclamar REP a proveedores', description: 'Marca a un proveedor como «REP reclamado» con las facturas que se le pidieron, y lo deshace con su motivo.', category: 'Finanzas' },
  [Permission.FISCAL_CONCILIACION_VER]: { label: 'Ver Conciliación fiscal', description: 'Conciliación PUE/PPD ↔ REP (saldo insoluto, PPD sin complemento de pago) y CFDI ↔ póliza contable.', category: 'Finanzas' },
  [Permission.FISCAL_DIOT_VER]: { label: 'Ver DIOT / IVA', description: 'DIOT (operaciones con terceros) y conciliación de IVA con flujo efectivo (PUE/PPD).', category: 'Finanzas' },
  [Permission.FISCAL_CONTAB_VER]: { label: 'Ver Contabilidad electrónica', description: 'Generar los XML que exige el SAT: catálogo de cuentas y balanza de comprobación.', category: 'Finanzas' },
  [Permission.FISCAL_PURCHASE_BOOK_VER]: { label: 'Ver Libro de Compras', description: 'Las facturas del mes con su cuadre, el estado del trámite y la póliza que se le entrega a ContPAQi.', category: 'Finanzas' },
  [Permission.FISCAL_PURCHASE_BOOK_GESTIONAR]: { label: 'Gestionar Libro de Compras', description: 'Incluir o excluir facturas del mes, generar el TXT de la póliza y mover el trámite (entregado / aplicado).', category: 'Finanzas' },
  [Permission.FISCAL_CONTPAQI_BRIDGE_VER]: { label: 'Ver Puente ContPAQi', description: 'Los egresos de banco agrupados por (cuenta, día) tal como saldrían de póliza, y de los que no salen, el motivo y de quién es el arreglo.', category: 'Finanzas' },
  [Permission.FISCAL_CONTPAQI_BRIDGE_CATEGORIZAR]: { label: 'Categorizar egresos en el Puente ContPAQi', description: 'Poner categoría a un egreso de banco que no la tiene, y dejar la regla para todos los pagos al mismo beneficiario. No cambia categorías que ya existen.', category: 'Finanzas' },
  [Permission.FISCAL_CONTPAQI_BRIDGE_GESTIONAR]: { label: 'Gestionar Puente ContPAQi', description: 'Generar y entregar el archivo de pólizas de egreso a ContPAQi. Sin reglas firmadas por el contador no hay nada que entregar.', category: 'Finanzas' },
  [Permission.FISCAL_CONTAB_GESTIONAR]: { label: 'Gestionar código agrupador SAT', description: 'Editar el mapeo cuenta mayor → código agrupador del SAT (catálogo de cuentas 100% válido).', category: 'Finanzas' },
  [Permission.FISCAL_DESCARGA_VER]: { label: 'Ver Descarga masiva CFDI', description: 'Bandeja de solicitudes de descarga masiva de CFDI ante el SAT (estado + paquetes).', category: 'Finanzas' },
  [Permission.FISCAL_DESCARGA_GESTIONAR]: { label: 'Gestionar Descarga masiva CFDI', description: 'Crear solicitudes de descarga masiva de CFDI (dispara el pipeline con la e.firma).', category: 'Finanzas' },
  [Permission.FISCAL_CREDENCIALES_GESTIONAR]: { label: 'Gestionar credenciales SAT (e.firma)', description: 'Alta/baja de la e.firma del contribuyente en la bóveda cifrada (muy sensible).', category: 'Finanzas' },
  [Permission.FISCAL_FACTURAR_VER]: { label: 'Ver Facturación', description: 'Bandeja de facturas emitidas (CFDI 4.0) y descarga de su XML.', category: 'Finanzas' },
  [Permission.FISCAL_FACTURAR_GESTIONAR]: { label: 'Emitir / cancelar facturas', description: 'Timbrar CFDI 4.0 (global o nominativa) vía PAC, cancelar ante el SAT y configurar el emisor.', category: 'Finanzas' },
  [Permission.FISCAL_IMPUESTOS_VER]: { label: 'Ver Impuestos provisionales', description: 'Cálculo de pagos provisionales (ISR/IVA) del período. Solo lectura.', category: 'Finanzas' },
  [Permission.FISCAL_MATERIALIDAD_VER]: { label: 'Ver Expediente de materialidad', description: 'Dossier de materialidad por RFC de proveedor (soporte ante EFOS/Art. 69). Solo lectura.', category: 'Finanzas' },
  [Permission.FISCAL_MATERIALIDAD_GESTIONAR]: { label: 'Gestionar materialidad', description: 'Confirmar o descartar la asignación CFDI↔operación (el enlace que respalda la deducción).', category: 'Finanzas' },

  // ── Supervisor de Movimientos (cuadre) — ADR-029 ──────────────────────
  [Permission.RECONCILIATION_VER]: { label: 'Ver Cuadre de Movimientos', description: 'Bandeja de descuadres del supervisor: caja (arqueos), inventario y cruces. Solo lectura.', category: 'Almacén' },
  [Permission.RECONCILIATION_GESTIONAR]: { label: 'Gestionar Descuadres', description: 'Confirmar/descartar descuadres, asignar causa (merma/robo/error) y correr el escaneo de cuadre.', category: 'Almacén' },

  // ── Compras / Reabastecimiento (Fase RA — ADR-030) ────────────────────
  [Permission.COMPRAS_PEDIDO_VER]: { label: 'Ver Pedido', description: 'Existencia crítica, sugerido de compra y workbook del comprador. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_PEDIDO_GESTIONAR]: { label: 'Gestionar Pedido', description: 'Exportar/armar el pedido, ajustar parámetros globales y unidad, y usar el asistente Thot de compras.', category: 'Compras' },
  [Permission.COMPRAS_RED_VER]: { label: 'Ver Red de abasto', description: 'Topología de red (CEDIS→sucursal, DRP). Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_RED_GESTIONAR]: { label: 'Gestionar Red de abasto', description: 'Fijar el CEDIS que surte a cada sucursal.', category: 'Compras' },
  [Permission.COMPRAS_REQUISICIONES_VER]: { label: 'Ver Requisiciones', description: 'Lista y detalle de requisiciones de compra. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_REQUISICIONES_GESTIONAR]: { label: 'Gestionar Requisiciones', description: 'Crear requisiciones, recalcular sus costos, marcarlas ordenadas y recibirlas. NO incluye autorizarlas: aprobar y rechazar son una llave aparte.', category: 'Compras' },
  [Permission.COMPRAS_REQUISICIONES_AUTORIZAR]: { label: 'Autorizar Requisiciones', description: 'Aprobar o rechazar una requisición, de una o en lote. Es la decisión de comprometer el dinero, separada de armar el pedido. Se otorga por persona, no por rol.', category: 'Compras' },
  [Permission.COMPRAS_KEPLER_ESCRITURA]: { label: 'Encender la escritura a Kepler', description: 'Encender o apagar, por sucursal y tipo (compra o traspaso), que la Suite escriba requisiciones en Kepler, y fijar su tope diario. Vale al instante, sin desplegar. Se otorga por persona.', category: 'Compras' },
  [Permission.COMPRAS_ORDENES_VER]: { label: 'Ver Órdenes de compra', description: 'Lista y detalle de órdenes de compra (OC) y recepciones. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_ORDENES_GESTIONAR]: { label: 'Gestionar Órdenes de compra', description: 'Generar OC, cancelar y registrar recepciones (mueve stock).', category: 'Compras' },
  [Permission.COMPRAS_ENTRADAS_VER]: { label: 'Ver Órdenes de entrada', description: 'Recepción de mercancía + evidencia/comprobantes. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_ENTRADAS_GESTIONAR]: { label: 'Gestionar Órdenes de entrada', description: 'Subir evidencia, correr OCR y adjuntar la remisión/factura a la entrada.', category: 'Compras' },
  [Permission.COMPRAS_ENTRADAS_VALIDAR]: { label: 'Validar Órdenes de entrada', description: 'Validar o rechazar la evidencia (remisión). Permiso especial restringido — no lo tiene "Gestionar".', category: 'Compras' },
  // RE.20.5 — la CLAVE del permiso no se toca (vive en identity.role_permissions); cambia la
  // etiqueta, que es lo que lee quien reparte permisos.
  // RE.20.1 — la pantalla que gateaba se fusionó con el Listado de entradas y ahora la protege
  // `COMPRAS_ENTRADAS_VER`. Este permiso queda SIN uso: se deja en el catálogo (retirarlo obliga
  // a tocar `identity.role_permissions` en prod) y se dice que no abre nada, para que nadie lo
  // reparta creyendo que sí.
  [Permission.COMPRAS_360_VER]: { label: 'Ver Costo por compra (retirado)', description: 'Sin uso desde RE.20.1: la pantalla se fusionó con el Listado de entradas y hoy la gatea "Ver Entradas". Dar este permiso no abre nada.', category: 'Compras' },
  [Permission.COMPRAS_COSTO_NETO_VER]: { label: 'Ver Costo por proveedor', description: 'La misma cifra agregada por proveedor (landed cost): compras − descuento efectivo. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_COSTO_ESTANDAR_VER]: { label: 'Ver Costo estandar', description: 'El costo de la ficha de Kepler (el que fija el precio de venta) contra el costo de reposicion del ERP, por sucursal y SKU. Solo lectura: se corrige en Kepler.', category: 'Compras' },
  [Permission.CATALOGO_LEVANTAR]: { label: 'Levantar fichas de producto', description: 'Catalogo digital: escanear el codigo de un producto de sus sucursales (la de su perfil o las de su alcance; nadie la elige), confirmarlo y tomar las fotos guiadas desde el celular. No ve costo, precio ni margen; no aprueba ni corrige datos.', category: 'Compras' },
  [Permission.CATALOGO_FICHAS_REVISAR]: { label: 'Revisar fichas de producto', description: 'Catalogo digital: la bandeja Por revisar. Ver lo que levanto el personal (fotos contra el dato de Kepler) y publicarlo, pedir otra foto o descartarlo. Nadie publica lo que el mismo levanto.', category: 'Compras' },
  [Permission.COMPRAS_TEMPORADAS_VER]: { label: 'Ver Temporadas', description: 'El calendario de temporadas (San Valentin, Dia de Muertos, Navidad...) con su ventana de venta, y los productos que la venta propone para cada una. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_TEMPORADAS_GESTIONAR]: { label: 'Gestionar Temporadas', description: 'Confirmar las fechas de una temporada y confirmar o descartar sus productos (si vuelve cada anio y si se repone). Lo propuesto no frena nada; lo confirmado queda listo para que el sugerido de Pedido lo use (todavia no lo usa).', category: 'Compras' },
  [Permission.COMPRAS_CALENDARIO_VER]: { label: 'Ver Calendario de compras', description: 'Las reglas de revision de cada proveedor (corporativo, zona o sucursal; dias de la semana, del mes o cada N dias) y su estado de hoy: rezagada, toca hoy o al dia, leido de las ordenes y entradas de Kepler. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_CALENDARIO_GESTIONAR]: { label: 'Marcar el dia en el Calendario de compras', description: 'Decir que a un proveedor se le pidio fuera de Kepler, o que hoy no se pide (con motivo y, si se pospone, nueva fecha). No define reglas.', category: 'Compras' },
  [Permission.COMPRAS_CALENDARIO_CICLO]: { label: 'Definir ciclos del Calendario de compras', description: 'Definir, cambiar, dar de baja o sacar del ciclo la regla de revision de un proveedor (quien revisa, donde y cuando). Lo hace la gerencia de compras.', category: 'Compras' },
  [Permission.COMPRAS_CITAS_VER]: { label: 'Ver Citas con proveedores', description: 'La agenda de reuniones con proveedores (cita con ejecutivo, revision de negocio, plan de trabajo): la semana, quien va, los temas, las que pasaron sin minuta y la minuta de cada una. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_CITAS_AGENDAR]: { label: 'Agendar Citas con proveedores', description: 'Agendar, reprogramar o cancelar (con motivo) una reunion con un proveedor, decir quien va y escribir su minuta. Lo hacen Compras, Mercadotecnia y Tesoreria.', category: 'Compras' },
  [Permission.COMPRAS_COSTO_DECIDIR]: { label: 'Decidir el costo de una aplicacion', description: 'En un renglon aplicado a otro costo que el de su OC: aceptar el costo (la OC siguiente nace con el), reclamar la nota de credito por la diferencia o marcar promocion con fecha de fin. Queda quien y por que. Lo hace Compras.', category: 'Compras' },
  [Permission.COMPRAS_AVISO_ENTREGA]: { label: 'Avisos de entrega', description: 'Emparejar la factura del proveedor con sus OC antes de que llegue el camion: la Suite propone renglon por renglon (codigo, cantidad y escala), la persona confirma o corrige, y lo confirmado queda en camino. Cancelar pide motivo. No escribe en Kepler.', category: 'Compras' },
  [Permission.COMPRAS_DESCUENTOS_VER]: { label: 'Ver Descuentos y apoyos', description: 'Ajustes de compra (X-D-40/55), descuentos/apoyos y facturas duplicadas. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_DESCUENTOS_GESTIONAR]: { label: 'Gestionar Descuentos', description: 'Empujar facturas duplicadas a la bandeja de hallazgos.', category: 'Compras' },
  [Permission.COMPRAS_HALLAZGOS_VER]: { label: 'Ver Hallazgos', description: 'Bandeja de hallazgos de reabastecimiento (agotados/bajo reorden). Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_HALLAZGOS_GESTIONAR]: { label: 'Gestionar Hallazgos', description: 'Correr el scanner de reabastecimiento a demanda.', category: 'Compras' },
  [Permission.COMPRAS_PROVEEDORES_VER]: { label: 'Ver Proveedores', description: 'Proveedores con lead time, mínimo en cajas y parámetros de pedido. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_PROVEEDORES_GESTIONAR]: { label: 'Gestionar Proveedores', description: 'Editar lead time, mínimo en cajas y parámetros de pedido del proveedor.', category: 'Compras' },
  [Permission.COMPRAS_CATEGORIAS_VER]: { label: 'Ver Categorías', description: 'Categorías de compra con conteos y duplicados. Solo lectura.', category: 'Compras' },
  [Permission.COMPRAS_CATEGORIAS_GESTIONAR]: { label: 'Gestionar Categorías', description: 'Fusionar, renombrar y auto-deduplicar categorías de compra.', category: 'Compras' },
  [Permission.COMPRAS_OBLIGACIONES_VER]: { label: 'Ver Obligaciones a proveedor', description: 'Módulo Obligaciones: cuentas por pagar a proveedores de mercancía (saldo pendiente, vencimiento, negociación) que alimentan el Calendario de Pagos de Finanzas.', category: 'Compras' },
  [Permission.COMPRAS_OBLIGACIONES_GESTIONAR]: { label: 'Gestionar Obligaciones a proveedor', description: 'Capturar y autorizar obligaciones a proveedor, y marcar un proveedor como crítico (con motivo).', category: 'Compras' },
  [Permission.COMPRAS_PLAZOS_AUTORIZAR]: { label: 'Autorizar plazos de pago a proveedor', description: 'Fijar el plazo pactado con el proveedor: días de crédito y si corren desde la factura o desde la recepción. Lo negocian el comprador o dirección; no lo tiene Gestionar Obligaciones.', category: 'Compras' },

  // ── Permisos que faltaban en el editor de permisos ────────────────────
  [Permission.SUPERVISOR_AI_VER]: { label: 'Ver Supervisor AI', description: 'Consultar el supervisor de ejecución AI (parte diario, auditoría de fotos, hallazgos de ruta).', category: 'Seguimiento' },
  [Permission.SUPERVISOR_AI_APROBAR]: { label: 'Aprobar acciones del Supervisor AI', description: 'Aprobar o rechazar las acciones propuestas por el supervisor AI (nivel co-piloto).', category: 'Seguimiento' },
  [Permission.ROUTE_CONTROL_VER]: { label: 'Ver Control de ruta', description: 'Consultar los tickets de venta/carga/combustible del cierre de ruta de vendedores.', category: 'Comercial' },
  [Permission.ROUTE_TICKET_CAPTURE]: { label: 'Capturar tickets de ruta', description: 'Registrar tickets del cierre de ruta (venta/carga/combustible).', category: 'Comercial' },
  [Permission.LOGISTICS_HOME_DISPATCH]: { label: 'Reparto a domicilio (legacy)', description: 'Permiso viejo de reparto — reemplazado por Despachar/Entregar. Se conserva para compatibilidad hasta la limpieza.', category: 'Reparto' },

  // ── Reparto / Última Milla (proyecto propio — ADR-027) ────────────────
  [Permission.REPARTO_DESPACHAR]: { label: 'Despachar reparto', description: 'Persona de tienda: captura el folio, asigna repartidor + moto, ve el tracking y los KPIs de entrega a domicilio.', category: 'Reparto' },
  [Permission.REPARTO_ENTREGAR]: { label: 'Entregar (repartidor)', description: 'Repartidor: ve su ruta y paradas, cierra la entrega con evidencia + cobro, y hace su arqueo ciego de fin de día.', category: 'Reparto' },

  // WhatsApp (Fase F). Sin entrada acá, estos dos permisos salían con la clave
  // cruda en "Otros" y `[ID.21]` no los podía encontrar por nombre.
  [Permission.WHATSAPP_BOT_VER]: { label: 'Ver conversaciones de WhatsApp', description: 'Acceso de lectura al bot conversacional: chats, pedidos iniciados por WhatsApp y estado de la sesión.', category: 'Comunicación' },
  [Permission.WHATSAPP_BOT_GESTIONAR]: { label: 'Operar el bot de WhatsApp', description: 'Responder, tomar el control de una conversación y configurar plantillas y flujos del bot.', category: 'Comunicación' },

  // ── Comercial — Carga / Movimientos (features propias) ────────────────
  [Permission.COMMERCIAL_CARGA_VER]: { label: 'Ver Carga', description: 'Consultar el estado de carga al camión de las líneas de pedido. Solo lectura.', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_CARGA_GESTIONAR]: { label: 'Gestionar Carga', description: 'Marcar líneas como cargadas / no cargadas al camión (individual o en lote).', category: 'Comercial · Pedidos' },
  [Permission.COMMERCIAL_MOVEMENTS_VER]: { label: 'Ver Movimientos', description: 'Diario de movimientos de stock (entradas/salidas/traspasos) con drill a documento. Solo lectura.', category: 'Comercial' },
  [Permission.COMMERCIAL_MOVEMENTS_GESTIONAR]: { label: 'Auditar Movimientos', description: 'Marcar/desmarcar un documento de movimiento como auditado.', category: 'Comercial' },

  // ── Almacén — Análisis BI ─────────────────────────────────────────────
  [Permission.ALMACEN_KEPLER_REINTENTAR]: { label: 'Reintentar una escritura a Kepler (Almacén)', description: 'En Por capturar en Kepler, vuelve a mandar a Kepler el SURTIDO, CHECADO o EMBARCADO que la Suite no pudo escribir (rechazado o en duda). Sólo actúa con el interruptor de la sucursal encendido.', category: 'Comercial' },
  [Permission.ALMACEN_PEDIDOS_VER]: { label: 'Ver tablero de pedidos (Almacén)', description: 'Pedidos de Kepler (telemarketing y sucursal) por estatus y periodo, con su detalle por renglón (/almacen/pedidos). Solo lectura.', category: 'Comercial' },
  [Permission.ALMACEN_PEDIDOS_PREVENTA_VER]: { label: 'Ver tablero de pedidos: sólo preventa (Almacén)', description: 'El tablero de /almacen/pedidos recortado a los pedidos de preventa (PD-) de su sucursal, con su etapa e importe y el detalle en la Mesa de Control. No ve los de Telemarketing ni los de mostrador. Si también tiene «Ver tablero de pedidos», manda ésa. Solo lectura.', category: 'Comercial' },
  [Permission.PREVENTA_COBRAR_EN_KEPLER]: { label: 'Cobrar la preventa en Kepler (escribe el ticket)', description: 'Desde Revisión de pedidos, con el pedido de preventa ya revisado, la Suite escribe en Kepler el ticket de la caja de la ruta y su factura no fiscal, y los liga al pedido. Pide la caja abierta hoy y el interruptor de la sucursal encendido. ESCRIBE en Kepler.', category: 'Comercial' },
  [Permission.PREVENTA_ABRIR_CAJA_KEPLER]: { label: 'Abrir la caja de la ruta en Kepler', description: 'Desde Tienda › Cajas abiertas, la encargada en turno abre en Kepler la caja de la ruta vecinal a nombre de la cajera que elige y confirma el fondo entregado. Pide que su usuario esté ligado a su clave de encargada de Kepler y el interruptor de la sucursal encendido. ESCRIBE en Kepler.', category: 'Comercial' },
  [Permission.PREVENTA_GUIAS_GESTIONAR]: { label: 'Guías de carga de preventa', description: 'Ver los pedidos de preventa que cada repartidor o vendedor pescó para entregar e imprimir (o reimprimir) la guía de carga por ruta que el repartidor firma (/almacen/pedidos/guias).', category: 'Comercial' },
  [Permission.ALMACEN_UBICACIONES_VER]: { label: 'Ver ubicaciones (Almacén)', description: 'Consultar dónde está cada producto por presentación (caja, paquete, pieza) en bodega y tienda, el excedente en reservas y la bitácora (/almacen/ubicaciones). Solo lectura.', category: 'Comercial' },
  [Permission.ALMACEN_UBICACIONES_ACOMODAR]: { label: 'Acomodar mercancía (Ubicaciones)', description: 'Trabajo de piso: escanear al acomodar, mandar el excedente a reserva con su fecha de entrada, mover entre ubicaciones y cumplir las tareas de rotación PEPS.', category: 'Comercial' },
  [Permission.ALMACEN_LLEGADAS_VER]: { label: 'Ver llegadas al andén (Almacén)', description: 'Qué camiones llegaron a cada sucursal, qué mercancía traían y si se les capturó la caducidad, incluidos los que Kepler ya recibió y nadie abrió en Entradas (/almacen/inventory/llegadas). Solo lectura.', category: 'Comercial' },
  [Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR]: { label: 'Registrar salidas de bodega (Almacén)', description: 'Pantalla de salidas de bodega (/almacen/salidas-bodega): registra lo que sale de la bodega para surtir el piso (producto, cantidad con su unidad y caducidad) y cancela con motivo lo que se registró por error. No mueve existencia ni escribe en Kepler.', category: 'Comercial' },
  [Permission.ALMACEN_SALIDAS_BODEGA_VER]: { label: 'Ver salidas de bodega (Almacén)', description: 'Consulta la lista de salidas de bodega de su sucursal por día: qué salió, cuánto, con qué caducidad, quién lo sacó y qué se canceló (/almacen/salidas-bodega). Solo lectura.', category: 'Comercial' },
  [Permission.ALMACEN_UBICACIONES_GESTIONAR]: { label: 'Gestionar ubicaciones', description: 'Catálogo de ubicaciones: captura masiva (por rango y por Excel), lugar fijo y mínimo/máximo por presentación, bloquear, dar de baja, recodificar y fusionar. Todo queda en la bitácora.', category: 'Comercial' },
  [Permission.ALMACEN_ETIQUETAS_CAJA]: { label: 'Etiquetas de caja (Almacén)', description: 'Pantalla de etiquetas de caja (/almacen/etiquetas): la cola de órdenes de entrada de Kepler de su sucursal, enviar a imprimir en la TSC y reimprimir con los mismos datos; ve los defectos del catálogo de Kepler en lo recibido.', category: 'Comercial' },
  [Permission.ALMACEN_CHECADO_GESTIONAR]: { label: 'Checar pedidos (Almacén)', description: 'Pantalla de checado (/almacen/checar): toma el siguiente pedido surtido que ya está en SURTIDO en Kepler (nunca uno que la persona surtió), escanea todo, arma y etiqueta las cajas de paquetería.', category: 'Comercial' },
  [Permission.ALMACEN_EMBARQUE_GESTIONAR]: { label: 'Cargar unidades (Almacén)', description: 'Pantalla de embarque (/almacen/embarque): deja lo checado en su posición de embarque, asigna el pedido a la unidad antes de cargar, sube cada bulto escaneando su etiqueta sobre la estiba y termina la carga sólo con todo arriba (la carreta se libera sola).', category: 'Comercial' },
  [Permission.ALMACEN_SURTIDO_COORDINAR]: { label: 'Coordinar el surtido (Almacén)', description: 'Consola de surtido (/almacen/surtido-consola): prioriza la fila (urgentes y hora de salida por destino), libera o cancela surtidos y ajusta el umbral de la tanda por almacén.', category: 'Comercial' },
  [Permission.ALMACEN_BI_VER]: { label: 'Ver Análisis BI (Almacén)', description: 'Espacio de indicadores cruzados del almacén (/almacen/analisis-bi). Solo lectura.', category: 'Comercial' },
  [Permission.AUTOABASTO_VER]: { label: 'Ver Autoabasto', description: 'Mesa de trabajo del almacenista y el encargado: qué falta, cuánto pedir y para cuándo (/almacen/autoabasto). Solo lectura.', category: 'Comercial' },
  [Permission.AUTOABASTO_SOLICITAR]: { label: 'Preparar solicitudes de abasto', description: 'Prepara solicitudes al comprador y propone cambios de mínimos, reorden y máximos. NO autoriza.', category: 'Comercial' },
  [Permission.AUTOABASTO_AUTORIZAR]: { label: 'Autorizar abasto (dentro del tope)', description: 'Autoriza solicitudes y cambios de parámetro que NO exceden el tope de inventario. Encargado de sucursal.', category: 'Comercial' },
  [Permission.AUTOABASTO_EXCEDER_TOPE]: { label: 'Autorizar por encima del tope', description: 'Única llave que permite pasar el tope de inventario. Dirección comercial o general. No se otorga de paquete.', category: 'Comercial' },
  [Permission.AUTOABASTO_POLITICA]: { label: 'Cambiar política de abasto', description: 'Mueve el umbral de temporalidad (±50%) y los calendarios de temporada. Dirección general y comercial.', category: 'Comercial' },
  [Permission.SUCURSAL_PENDIENTES_VER]: { label: 'Ver Pendientes de sucursal', description: 'Todo lo que la Suite tiene abierto de la sucursal, en una pantalla (/sucursal/pendientes). Cada cola se muestra sólo si el puesto puede abrir la pantalla donde se resuelve. Solo lectura.', category: 'Comercial' },
  [Permission.NIVELACION_VER]: { label: 'Ver Nivelación de inventarios', description: 'Excedentes y traspasos propuestos entre sucursales (/almacen/nivelacion). Solo lectura.', category: 'Comercial' },
  [Permission.NIVELACION_GESTIONAR]: { label: 'Gestionar traspasos', description: 'Solicita, confirma o rechaza traspasos entre sucursales. Incluye al almacén de origen.', category: 'Comercial' },

  // ── Fase CV — Catálogo interno (absorbido de 0SistemasMD/catalogo-kp) ──
  [Permission.CATALOGO_INTERNO_VER]: { label: 'Ver Catálogo Interno', description: 'Consultar el catálogo interno de mostrador: existencia y precio por sucursal.', category: 'Catálogo Interno' },
  [Permission.CATALOGO_INTERNO_COSTOS_VER]: { label: 'Ver Costos del Catálogo', description: 'Ver costo, margen y valor de inventario en el catálogo interno.', category: 'Catálogo Interno' },
};

/**
 * Orden canónico de las categorías para mostrarlas agrupadas de forma estable.
 */
export const PERMISSION_CATEGORY_ORDER: readonly string[] = [
  'Usuarios',
  'Reportes',
  'Operación',
  'Configuración',
  'Seguimiento',
  'Comercial',
  'Comercial · Analítica',
  'Comercial · Cartera',
  'Comercial · Pedidos',
  'Comercial · Promociones',
  // `[MKT.1/6]` Los acuerdos con proveedor son su PROYECTO propio (`/mkt`), no una
  // pantalla de Comercial -- pero la categoria agrupa el selector de `persona-acceso`, y
  // ahi se lee al lado de Promociones, que es lo que la gente busca cuando viene por esto.
  'MKT · Acuerdos',
  'Comercial · Thot',
  'Comercial · Inventario físico',
  // `[AU.6]` Estas tres FALTABAN y las usan 27 permisos (Compras 23, Almacén 2, Surtido 2).
  // No era cosmético: `admin-roles-grid` arma sus grupos con `PERMISSION_CATEGORY_ORDER.filter()`
  // y `.map()`, así que una categoría ausente de esta lista **no se renderiza** — los 23 permisos
  // del proyecto Compras no aparecían en la vista de roles ni contaban en su cobertura. Lo destapó
  // el candado nuevo `permission-meta.spec.ts` en su primera corrida.
  'Almacén',
  'Almacén · Surtido',
  'Compras',
  'Catálogo Interno',
  'Telemarketing',
  'Logística',
  'Reparto',
  'Finanzas',
  'Tienda',
  // Fase RH (ADR-084): sin esta línea sus permisos no se renderizan en `admin-roles-grid` ([AU.6]).
  'Recursos Humanos',
  'Portal B2B',
  'Comunicación',
  'Desarrolladores',
  // `[MS.1.4]` Mesa de Servicio (Fase MS, ADR-081): sin esta línea sus 3 permisos NO se renderizan en
  // `admin-roles-grid` (arma sus grupos con `PERMISSION_CATEGORY_ORDER.filter()`) — mismo defecto de [AU.6].
  'Mesa de Servicio',
  // `[MDT.2.3]` Vales de servicio (Fase MDT): sin esta línea sus 3 permisos no se pintan en `admin-roles-grid`.
  'Vales de servicio',
  'Otros',
];

/** Total de permisos definidos en el enum (denominador de cobertura). */
export const TOTAL_PERMISSIONS = Object.values(Permission).length;
