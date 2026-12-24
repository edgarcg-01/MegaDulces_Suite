# Fase MS.9 — Mesa de Servicio: programar, inicio y fin, salidas a sucursal y Bitácora de oficina

> Frente de la fase **MS** (Mesa de Servicio, ADR-081: «sumar un área es una fila»). Es el plan de la tarjeta #98 del
> Tablero PM, pasado al repo el 2026-12-24 para que Edgar lo firme. **Nada de esto está construido, y sin la firma de
> §0 no se escribe código.**
>
> Origen: `[MDT.4]` «Solicitudes a un área» (2026-11-18) → reorientado a la Mesa (D1, 2026-11-19) → ampliado a todas
> las áreas y a las salidas a sucursal (2026-11-25) → ampliado con la Bitácora de productividad de oficina (2026-12-21,
> §12).
>
> Los nombres de las personas viven en la tarjeta del Tablero, que es privada; este repo es público. El método que la
> gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO:  Que cada área de la Mesa programe su trabajo y marque la hora de inicio y de fin de cada atención; que sus
           salidas a sucursal queden programadas, registradas al llegar y justificadas al regresar; y que el personal
           de oficina registre también el trabajo que no es una solicitud y vea su productividad. Todo dentro de la
           Mesa, sin papel, sin una segunda bandeja y con un solo registro de tiempo.
MÉTRICA 1: Tiempo con hora de inicio y de fin — HOY: 0 de 93 registros de `servicedesk.work_log` (todos son minutos
           tecleados; medido el 2026-12-24). Salidas registradas — HOY: 0 (la Mesa no tiene el concepto de salida).
           → META: la fija Edgar al abrir (propuesta: ≥ 80 % de las salidas del piloto con la llegada marcada en el
           momento y la justificación revisada por el jefe del área).
MÉTRICA 2: Personas de oficina con su productividad medida en la Suite — HOY: 0 de 39 (activas por puesto en los 9
           departamentos de oficina; medido el 2026-12-24) → META: Contabilidad 1 y 2 sólo en la Suite y la Bitácora
           de Apps Script sin captura nueva; después, un área por rebanada.
MÉTRICA 3: Actividades en la categoría «Otro» — HOY en la Bitácora: 20.5 % (dato del autor del plan, hoja al
           2026-12-19, no remedido) → META: < 5 %.
CAPA TOPE: C4
ÁREA:      Plataforma (Mesa de Servicio) · usan las áreas de la Mesa, las 35 personas autorizadas para salir y el
           personal de oficina (muchas personas están en las dos listas)
DUEÑO:     por confirmar (D3)
ESTADO:    ⬜ plan fusionado por Edgar (PR #913, 2026-12-24) · E0 en curso (configuración, sin código) · para
           abrirla faltan dueño y cierre (D3, D5)
```

Medido en pg-prod en sólo lectura (`system_identifier` verificado) el 2026-12-24, salvo donde dice otra fecha o NO MEDIDO.

---

## 0. Ficha — antes de la primera línea de código

| | |
|---|---|
| **Acto** | Registrar con horas reales el trabajo de cada área de la Mesa: lo programado, lo atendido, la salida a sucursal y la actividad de oficina que no es una solicitud |
| **Quién** | Coordinación de cada área (programa y revisa); quien atiende (inicia y termina, en computadora y teléfono); las 35 personas autorizadas para salir (en el teléfono, en la sucursal); el personal de oficina (39); el jefe de cada área (revisa salidas y ve el total del área); Dirección (desempeño por persona) |
| **Cuándo** | Al firmarse. No es un evento con gente a la vez: se enciende por área |
| **Tamaño** | Grande: migración con tablas nuevas, varios papeles, pantallas de teléfono, cambia lo que hace la Mesa en uso y toca datos personales de trabajadores (D35) |
| **Datos** | Todos propios de la Mesa (`servicedesk.*`). La única entrada de fuera es la carga única del historial de la Bitácora, y sólo con D31 |
| **Heredado** | `servicedesk.work_log` (ya tiene `started_at` y `ended_at`, sin usar), el catálogo de categorías por área, la membresía por área, «Nueva área» (`[MS.8.3]`), el `BITACORA_PORT` (no-op preparado), las piezas de `[MDT.4]` (§10) |
| **Decisiones** | D1–D35 (§7). De Edgar: D3, D5, D15, D20–D29, D31, D34; de Legal: D35 |
| **Rebanadas** | E1 con E4 → E5 → E2/E3 → E6 → E7 (§3) |
| **Pruebas** | Migraciones contra Postgres real en transacción revertida, con negativas por nombre de restricción; reglas puras con mutantes; endpoints que escriben, contra base real con el payload de la pantalla; piloto de 2 semanas en las áreas que elija Edgar |
| **Firma de Edgar** | **Plan fusionado el 2026-12-24 (PR #913), sin comentario. La fase no se abre hasta que nombre dueño y cierre (D3, D5)** |

---

## 1. Qué problema resuelve

| Hecho (prod, sólo lectura, 2026-12-24) | Valor |
|---|---|
| La Mesa | **En prod y en uso** desde el 2026-10-03: 11 áreas (10 encendidas), 267 solicitudes de 68 personas |
| Tiempo registrado | 93 registros en `work_log` (TI 57, Compras 19, Mantenimiento 16, Aplicación de proyectos 1). **Ninguno trae hora de inicio ni de fin**, aunque la tabla tiene las dos columnas: todo son minutos tecleados |
| Programar y salida | **No existen**: la solicitud no tiene fecha programada y nada agrupa una salida |
| Sucursal en la solicitud | Ya existe (`warehouse_code`) |
| Personal de oficina | 39 personas activas en 9 departamentos; 23 ya son miembros de un área de la Mesa |
| Llave `SERVICIO_DESEMPENO` | No existe en ningún rol |
| Rol `direccion` | 3 personas activas, y una de ellas es jefe de zona (importa para D15) |
| La Bitácora de Apps Script | Hoja de Google con su propio padrón y contraseñas; Power BI lee de ella. Datos del autor del plan, no remedidos: 1,350 actividades, 20.5 % en «Otro», y Sistemas dejó de registrar ahí el 2026-10-02 |

Hoy el tiempo de la Mesa no se puede creer (se teclea) y el trabajo fuera de la oficina no se ve: nadie sabe cuánto
dura una salida ni qué se hizo en cada sucursal. El trabajo de oficina que no es una solicitud se registra en otra
aplicación, con otro padrón.

---

## 2. Qué NO incluye

- **Ubicación automática** (GPS o geocerca): la llegada la marca la persona al tocar «Llegué» (D10). La ubicación es de
  RH y exige aviso de privacidad.
- **Gastos del viaje** (siguen en Mis gastos) **ni vehículo o kilómetros** (fase FC).
- **Las categorías de las áreas nuevas**: las da el usuario.
- **Salidas de varias áreas juntas** (D8) y **trabajo sin señal**: «Llegué» necesita conexión.
- **La comparación entre personas** para la persona o su jefe (D4, D15). Cada quien ve lo suyo (D19) y el jefe ve el
  total de su área, sin nombres (D33).
- **Power BI** (D32, omitida): ni vistas, ni roles, ni credenciales de producción para una herramienta de fuera.
- **Medir a nadie por cámara, teclado o pantalla**: la productividad sale de lo que la persona registra y de lo que ya
  pasa en la Suite.
- **Escribir en Kepler o en ContPAQi**, ni **una quinta tabla de tareas** (`[OR.4]`, D21), ni **un registro de tiempo
  paralelo** a `work_log` (D30).
- **Correos programados** (D26) y **el personal de piso** (tienda, cajas, rutas: lo cubre la norma por puesto de MDT).
- **El ADR**: se escribe al abrir, con el número medido ese día (§7).

---

## 3. Cómo funciona (propuesta)

1. **La solicitud**, como hoy: una por área (D9) y con su sucursal.
2. **Programar** (E1): la coordinación le pone fecha, hora y quién la atiende. Sirve igual para una solicitud que alguien
   levantó que para una **tarea** que el área se programa sola (D13).
3. **Iniciar y Terminar** (E1): quien atiende toca «Iniciar» y «Terminar» y el tiempo queda con hora de inicio y de fin.
   Teclear minutos queda sólo para corregir, con motivo.
4. **La salida** (E2): la programa la coordinación de **un área** (D8), con fecha y hora, quién va (miembros del área) y
   las paradas en orden, una por sucursal, cada una con las solicitudes de esa sucursal.
5. **En la sucursal** (E2): «Llegué» y «Terminé», desde el teléfono y en el momento (D10). La hora la pone el servidor.
   La foto es opcional (D12).
6. **Al regresar** (E3): la salida muestra su tiempo, que es la atención en cada sucursal más los traslados. Quien salió
   escribe qué se hizo en cada parada, y **el jefe del área y Dirección la revisan** (D11): «Revisada» o «Con
   observación», con motivo.
7. **La actividad sin solicitud** (E4): una conciliación, una póliza o un reporte se registra con una categoría de tipo
   «actividad» de su área, en el mismo `work_log` (D30).
8. **«Mi bitácora»** (desde E1): cada persona ve lo suyo, por día y por semana (D19). El jefe revisa las salidas de su
   área una por una (D11) y ve el total de su área (D33). El acumulado por persona y la comparación entre personas son
   sólo de Dirección (D4, D15).

Cada parada lleva al menos una solicitud o tarea de esa sucursal: así cada tiempo de atención tiene algo que lo explica.

| Entrega | Qué gana la gente | Esfuerzo (estimado) |
|---|---|---|
| **E0 · Áreas nuevas** (sin código) | Las áreas que faltaban, creadas desde «Nueva área» y encendidas cuando tienen categorías | configuración |
| **E1 · Programar e Iniciar / Terminar**, en todas las áreas | El tiempo sale solo, con hora de inicio y de fin | M |
| **E2 · Salidas** | Programar la salida; «Llegué» y «Terminé» en cada sucursal, desde el teléfono | L |
| **E3 · Justificación y revisión** | La salida partida en atención por sucursal y traslados, explicada y revisada | M |
| **E4 · Actividad sin solicitud** | Registrar lo que no es una solicitud, con borrador y sin señal. Primera usuaria: Contabilidad 1 | M |
| **E5 · Productividad y metas** | «Cómo voy» en Mi trabajo, con el KPI del puesto contra su meta; el jefe ve el total de su área (D33) | M |
| **E6 · Historial de la Bitácora** | Lo capturado en la Bitácora se ve en la Suite: carga única, sólo con D31 | S |
| **E7 · Receta por área y retiro de la Bitácora** | Cada área de oficina entra con sus categorías y metas; después la Bitácora deja de recibir captura | S por área |

Orden propuesto: E1 con E4 (comparten «Iniciar / Terminar») → E5 → E2/E3 → E6 → E7.

---

## 4. Las áreas (E0)

| Área | Estado (2026-12-24) | Miembros (coordinación) | Falta |
|---|---|---|---|
| TI (Sistemas) | encendida, 13 categorías | 5 (5) | — |
| Mantenimiento | encendida, 11 categorías | 3 (2) | — |
| Compras (precios y productos) | encendida, 8 categorías | 1 (1) | confirmar que es la Compras que pide el usuario |
| Procesos administrativos | encendida, 8 categorías | 13 (3) | — |
| Presupuestos y Requerimientos | encendida, 3 categorías | 7 (2) | — (Finanzas es otra área, D16) |
| Aplicación de proyectos | encendida, 7 categorías | 2 (2) | — |
| Finanzas | encendida, 5 categorías | 7 (2) | — |
| Auditoría y prevención | encendida, **0 categorías**, no confidencial (D18) | 2 (1) | categorías |
| Crédito y cobranza | encendida, **0 categorías** | 1 (1) | categorías |
| Mercadotecnia | encendida, **0 categorías** | 2 (1) | categorías |
| Operación de sucursales | **apagada**, sin miembros (D14b) | 0 | jefe, personas y categorías |
| RH | **no existe** (frente MSH: confidencial, espera a Legal) | — | ver [`FASE_MSH`](FASE_MSH_MESA_DE_SERVICIO_HUMANOS.md) |

Un área encendida sin categorías no se ofrece en «Nueva solicitud»: nadie la ve todavía. Las áreas nuevas las creó
Sistemas el 2026-11-26 desde «Nueva área» (`[MS.8.3]`), apagadas, y se encendieron al tener coordinación.

---

## 5. Personas autorizadas para salir

Lista que compartió el usuario el 2026-11-25: **35 personas**. Los nombres, cuentas y puestos están en la tarjeta del
Tablero. Por área propuesta:

| Área propuesta | Personas |
|---|---|
| De zona (3 jefaturas de zona, 4 encargadas de sucursal, encargada de operaciones, supervisor de rutas y desarrollo de mercado): salen y cada una corresponde a un área (D14); cuál, D14b | 10 |
| Finanzas | 5 |
| Mercadotecnia | 4 |
| TI | 4 (2 por confirmar) |
| Auditoría y prevención | 3 |
| Aplicación de proyectos · Compras · RH | 2 cada una |
| Presupuestos · Crédito y cobranza · Mantenimiento | 1 cada una |

Cuentas (medido el 2026-11-26): 31 con cuenta activa, 3 sin cuenta activa y 1 que no se puede confirmar por el nombre
(MS.9.0.3).

---

## 6. Las capas

### C0 · Dato

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| MS.9.0.1 | **Medir el uso del vale de servicio** (D2) | ⬜ | La cuenta de lectura no ve el esquema `platform`: lo corre Edgar o da lectura |
| MS.9.0.2 | **Línea base**: tiempo con inicio y fin, salidas | ✅ 2026-12-24 | §1 |
| MS.9.0.3 | **Cuentas**: activar a las 3 personas sin cuenta, aclarar la dudosa y dar de alta a cada quien en su área | 🔨 | Consulta de cuentas y membresías |
| MS.9.0.4 | **E0 · Áreas nuevas** desde «Nueva área», ninguna confidencial (D18). Creadas el 2026-11-26; faltan las categorías de 3 y Operación de sucursales (D14b) | 🔨 | Configuración; se verifica leyendo prod |
| MS.9.0.5 | **Migración** (generada, idempotente, aditiva, RLS, `tenant_id` y auditoría). En `requests`: `scheduled_at`, `scheduled_by`, `scheduled_for`. Tablas nuevas: `servicedesk.trips`, `trip_people`, `trip_stops` y `trip_stop_requests`. En `work_log`: `trip_stop_id` y la fuente `inicio_fin`. En `queue_members`: el papel `jefe` (D11). CHECK: el regreso no es anterior a la salida; la ida de una parada no es anterior a su llegada; una parada por sucursal y salida | ⬜ | Postgres real en transacción revertida; cada negativa exige el nombre de su restricción; mutantes |
| MS.9.0.6 | **Llave `SERVICIO_DESEMPENO`**, por persona (D4, D15) | ⬜ | Sólo la tienen las personas que Edgar nombre |
| MS.9.0.7 | **Fase 0 de seguridad de la Bitácora**, fuera de la Suite: los hallazgos están en la tarjeta privada y no se detallan en este repo público mientras sigan abiertos. Después: correcciones, categorías de Contabilidad 1, limpieza y congelar el código | ⬜ | La prueba quien la mantiene, en una copia de la hoja. **No depende de Edgar ni de la Suite: va primero** |
| MS.9.0.8 | **Cruzar los usuarios de la Bitácora con la Suite**. Candidatos medidos el 2026-12-21: los 3 tienen cuenta, y las dos de Contabilidad ya son técnicas del área Finanzas | ⬜ | Contra la hoja de usuarios; lo que no cruce se declara |
| MS.9.0.9 | **Comparar lo que registra Contabilidad 2** (pólizas y cheques) contra lo que ya traen PV (`analytics.gl_polizas`) y PGP (entrada para D23) | ⬜ | Conteo por mes, hoja contra Suite |
| MS.9.0.10 | **Migración de E4** (D30): `work_log` admite una actividad sin solicitud. `request_id` deja de ser obligatorio cuando hay área y categoría; se agregan título, estado (en curso, terminada, cancelada), confidencial, el id de la Bitácora (único) y la auditoría que hoy no tiene. `categories` suma el tipo («solicitud» o «actividad»), «pide evidencia» y «confidencial». Quitar el NOT NULL obliga a recorrer quién lee `work_log` (ley 6): medido el 2026-12-21, en la base nada depende de ella y en el código la leen la ficha y el reporte, los dos por solicitud, y la escribe una sola función (§12.4) | ⬜ | Postgres real en transacción revertida y lectores recorridos |
| MS.9.0.11 | **Sin llaves nuevas de bitácora**: registrar = ser miembro activo del área; categorías = su coordinación; total del área = papel `jefe` (D33); por persona = `SERVICIO_DESEMPENO` (D4) | ⬜ | Quien no es miembro del área recibe 403 al registrar |
| MS.9.0.12 | **Carga única del historial** (E6), **sólo con D31**: lo de Sistemas con folio va como tiempo de su solicitud (`source = 'bitacora'`, que la tabla ya acepta); fotos al bucket (D24) | ⬜ | Conteo por persona y mes, hoja contra Suite, publicado; correrla dos veces no duplica |

⛔ Sin importer: todo es dato propio de la Mesa. La única excepción es MS.9.0.12, con la autorización escrita de Edgar (D31).

### C1 · Dominio (`libs/service-desk/src/lib/domain/`, puro)

| # | Item | Estado | Prueba |
|---|---|---|---|
| MS.9.1.1 | **Programar**: fecha futura; quien atiende es miembro activo del área; se reprograma antes de iniciar, con motivo | ⬜ | spec y mutantes |
| MS.9.1.2 | **Iniciar / Terminar**: nadie tiene dos atenciones abiertas a la vez; terminar exige haber iniciado; el tiempo sale de las horas; la corrección manual lleva motivo | ⬜ | idem |
| MS.9.1.3 | **Salida**: de un área (D8); quienes van son miembros; paradas en sucursales distintas, cada una con al menos una solicitud de esa área y sucursal | ⬜ | idem |
| MS.9.1.4 | **En sitio**: «Llegué» sólo con la salida en curso y una vez por parada; «Terminé» después de «Llegué»; hora del servidor (D10) | ⬜ | idem |
| MS.9.1.5 | **Justificación**: total = atención + traslados (cuadra por construcción); cada parada exige su nota; «Con observación» exige motivo (D11) | ⬜ | idem |
| MS.9.1.6 | **Expediente** (D4): salidas, horas de atención y de traslado, por persona | ⬜ | idem |
| MS.9.1.7 | **Mi bitácora** (D19): una persona sólo ve lo suyo, con duración, por día, y en una salida su atención por sucursal y los traslados aparte | ⬜ | negativa: nunca aparece la actividad de otra persona |
| MS.9.1.8 | **Actividad sin solicitud** (E4): 1 a 1,440 minutos; fecha no futura; categoría de tipo «actividad» de un área de la que es miembro; evidencia si la categoría la pide; no se borra, se cancela con motivo; confidencial por categoría o por actividad (D28); estados por un solo método del servidor (ley 3) | ⬜ | negativas: categoría de otra área, fecha futura, editar una terminada |
| MS.9.1.9 | **KPI por puesto** (E5): las fórmulas de la Bitácora pasan a una regla pura con sus casos como pruebas. Sin registros, «sin medir»; sin meta, «sin meta». Nunca verde por omisión | ⬜ | testigo: la Bitácora para las mismas fechas |
| MS.9.1.10 | **Productividad por persona y día** (E5), derivada al leer: `work_log` (con y sin solicitud), salidas, rutinas de MDT si D34 lo permite y ausencias de RH (D25). La ven la persona (la suya) y Dirección | ⬜ | la suma cuadra con «Mi bitácora» (ley 4) |
| MS.9.1.11 | **Total del área** (E5, D33): horas por categoría y semana, cuántas personas van en su meta y cuántas registraron; nunca el desglose por persona. Con menos personas con registro que el mínimo del área (2 por omisión, sin contar al jefe que mira) dice «pocas personas para mostrar», nunca cero | ⬜ | negativas: sin `user_id` ni nombres; el jefe y una persona más no muestran total |

### C2 · API (todo lo que escribe se prueba contra base real, con el payload de la pantalla)

| # | Item | ¿Escribe? |
|---|---|---|
| MS.9.2.1 | `POST service-desk/requests/:id/schedule` | sí |
| MS.9.2.2 | `POST service-desk/requests/:id/start` y `/finish` | sí |
| MS.9.2.3 | `POST service-desk/trips` y `PATCH service-desk/trips/:id` | sí |
| MS.9.2.4 | `POST trips/:id/depart`, `trips/:id/stops/:sid/arrive`, `…/leave` y `trips/:id/return` | sí |
| MS.9.2.5 | `POST trips/:id/justify` y `trips/:id/review` | sí |
| MS.9.2.6 | `GET service-desk/trips` (por área, persona, sucursal y fechas) y `GET service-desk/trips/:id` | no |
| MS.9.2.7 | `GET service-desk/record`, sólo con `SERVICIO_DESEMPENO` (negativas: un coordinador, un jefe y la propia persona reciben 403) | no |
| MS.9.2.9 | `GET service-desk/me/log` («Mi bitácora»): siempre de quien pregunta; no acepta `user_id` | no |
| MS.9.2.10 | `POST service-desk/activities` (con llave de idempotencia para la cola sin señal), `PATCH …/:id` (sólo en curso), `POST …/:id/finish`, `…/cancel` y `…/files` | sí |
| MS.9.2.11 | `GET service-desk/me/productivity` («Cómo voy») y `GET service-desk/areas/:id/productivity` (el total de MS.9.1.11, para el papel `jefe` y Dirección). Negativas: un técnico recibe 403 en la del área y la del área no trae `user_id` | no |

Todos los items están ⬜. La numeración es la de la tarjeta: no hay MS.9.2.8.

### C3 · UI (`apps/view/.../modules/servicio/`)

⛔ Antes del primer item: la skill `diseno`, las cinco preguntas por escrito y la sección «Observaciones de diseño UI —
revisión del plan» al final de este doc.

| # | Item | Entrega |
|---|---|---|
| MS.9.3.1 | Ficha: «Programar» e «Iniciar / Terminar» | E1 |
| MS.9.3.2 | Agenda de salidas del área: lista por fecha, alta y reprogramación | E2 |
| MS.9.3.3 | La salida en el teléfono: paradas en orden con «Llegué» y «Terminé», y foto opcional | E2 |
| MS.9.3.4 | Justificación al regresar, y revisión del jefe o de Dirección | E3 |
| MS.9.3.5 | Tiempo por salida: atención y traslados, por área, persona y sucursal | E3 |
| MS.9.3.6 | **Mi bitácora** (`/servicio/mi-bitacora`): por día y por semana, con el total del periodo | E1 |
| MS.9.3.7 | **«Registrar actividad»**: móvil primero, con borrador y cola sin señal | E4 |
| MS.9.3.8 | **Categorías de actividad** en Configuración, la misma pantalla de hoy con el tipo «actividad» | E4 |
| MS.9.3.9 | **«Cómo voy»** en Mi trabajo y **«Productividad de mi área»** para el jefe, sin nombres (D33) | E5 |

Todos los items están ⬜.

### C4 · Encender

| # | Item | Estado |
|---|---|---|
| MS.9.4.1 | Migraciones en prod una por una, **después del merge y antes de soltar** | ⬜ |
| MS.9.4.2 | Repartir los permisos y `SERVICIO_DESEMPENO`; las personas cierran sesión y vuelven a entrar | ⬜ |
| MS.9.4.3 | **Piloto de 2 semanas** en las áreas que elija Edgar (propuesta: Mantenimiento y una de las nuevas) | ⬜ |
| MS.9.4.4 | **Piloto de E4 con Contabilidad 1**: una semana; después de un día acordado registra sólo en la Suite (D27). Se apaga por área (ley 15) | ⬜ |
| MS.9.4.5 | **Contabilidad 2**, según D23 | ⬜ |
| MS.9.4.6 | **Receta por área**: (1) el jefe define 10–12 categorías con «Otro» limitado; (2) se anota lo que la Suite ya mide y no se captura; (3) rutinas a MDT si D34 lo permite; (4) metas en `analytics.kpi_thresholds`; (5) piloto de una persona una semana; (6) el resto. **RH: toda actividad nace confidencial**, con reportes sólo agregados | ⬜ |
| MS.9.4.7 | **Retiro de la Bitácora**: apagar la captura, archivar la hoja como consulta y retirar su padrón y contraseñas. Lo que lee Power BI no se apaga (D32): antes de cada corte se avisa a quien lo consulta. El `BITACORA_PORT` se queda sin ligar o se borra | ⬜ |

---

## 7. Decisiones

**Contestadas:**

| # | Decisión | Respuesta | Quién · cuándo |
|---|---|---|---|
| D1 | ¿Se respeta D8b (la Mesa es la cola de solicitudes a un área) o `[MDT.4]` se queda en `/vales`? | **Todo se reorienta a la Mesa** | Usuario · 2026-11-19 |
| D2 | ¿Qué pasa con el vale de servicio? | **Primero se mide su uso** (MS.9.0.1) | Usuario · 2026-11-19 |
| D4 | ¿Quién ve el desempeño por persona? | **Sólo Dirección**, con `SERVICIO_DESEMPENO`. La persona ve lo suyo (D19) | Usuario · 2026-11-19 |
| D8 | ¿Salidas de una o de varias áreas? | **De una sola área** | Usuario · 2026-11-25 |
| D9 | ¿Una solicitud por área o una que se reparte? | **Una por área** | Usuario · 2026-11-25 |
| D10 | ¿La llegada se marca en el momento o al regresar? | **En el momento** | Usuario · 2026-11-25 |
| D11 | ¿Quién revisa la justificación? | **El jefe del área y Dirección** | Usuario · 2026-11-25 |
| D12 | ¿La foto en cada sucursal es obligatoria? (reemplaza a D7) | **Opcional por ahora** | Usuario · 2026-11-25 |
| D13 | ¿«Programar una tarea» incluye la que nadie pidió (una auditoría, una visita)? | **Sí, como solicitud de su propia área**, a nombre de la sucursal | Usuario · 2026-11-25 |
| D14 | Las 10 personas de zona, ¿salen o reciben la salida? | **Salen, y cada una corresponde a un área** | Usuario · 2026-11-25 |
| D14b | ¿A qué área? | **Se crea Operación de sucursales.** El reparto por persona y su jefe los da el usuario | Usuario · 2026-11-25 (falta el reparto) |
| D16 | ¿Finanzas es la misma área que Presupuestos? | **No, es aparte** | Usuario · 2026-11-25 |
| D17 | ¿Quién es el jefe de Mantenimiento, Crédito y cobranza, RH y Presupuestos? | **Nombrados** (en la tarjeta) | Usuario · 2026-11-25 |
| D18 | ¿Auditoría y prevención es confidencial? | **Por ahora no**; marcarla después es configuración | Usuario · 2026-11-25 |
| D19 | ¿Cada persona puede ver su propio tiempo? | **Sí: «Mi bitácora».** Comparar entre personas sigue siendo sólo de Dirección | Usuario · 2026-11-26 |
| D30 | **Un solo registro de tiempo** (ley 9): el plan de la Bitácora proponía tres tablas nuevas (`platform.activity_*`) aparte de la Mesa | **Extender `work_log`**, sin tablas paralelas (evaluación en §12.4) | Usuario · 2026-12-22; **Edgar la ratifica en el ADR** |
| D32 | **Power BI leyendo la Suite**: sería dar credenciales de producción a una herramienta de fuera | ⏸️ **Omitida por el momento.** Power BI sigue leyendo la hoja y se queda con los datos al corte; se retoma como decisión aparte, sin credenciales de producción (regla 7, ley 8) | Usuario · 2026-12-21 |
| D33 | **¿El jefe ve la productividad de cada persona de su área?** El plan decía que sí; D4 dice que el desempeño por persona es sólo de Dirección | **Ajustada para no chocar con D4**, con la línea de D15: el trabajo, uno por uno; el acumulado por persona, sólo Dirección. El jefe ve **el total de su área sin nombres**, y sólo si registraron **al menos 2 personas sin contarlo a él** (si no, restando lo suyo vería al otro). El mínimo es un dato del área (ley 5) | Usuario · 2026-12-21 |

**Pendientes — cada una con su recomendación:**

| # | Decisión | Recomendación | Quién |
|---|---|---|---|
| **D3** | ¿Quién lo construye? El código de `[MDT.4]` vive en la máquina de su autor | El plan de la Bitácora propone como dueño técnico a una persona de Sistemas que ya trabaja en la Mesa (nombre en la tarjeta). Orden: E1 con E4 → E5 → E2/E3 → E6 → E7 | **Edgar** |
| **D5** | Abrir: ya no hay tope de fases 🔨; se exige el «sí», dueño, cierre comprometido y la fila en el estado de las fases | **E0 ya** (es configuración); E1 con E4 al firmar | **Edgar** |
| **D6** | Limpieza: ¿categoría de Mantenimiento o área propia? | Sigue como categoría hasta que tenga personal en la Suite | **Edgar** / jefe de Mantenimiento |
| **D15** | «Dirección» (D4, D11): el rol lo tienen 3 personas y una es jefe de zona | La llave se reparte **por persona** a quien Edgar nombre, no al rol | **Edgar** |
| **D20** | ¿Se capturan actividades a mano? | **Sí, con límites:** sólo lo que ninguna fuente registra | **Edgar** |
| **D21** | ¿Dónde viven las tareas que una persona le asigna a otra? | Las recurrentes, en la norma por puesto de MDT; las puntuales, como solicitud a la Mesa (D13). Sin una quinta tabla | **Edgar** |
| **D22** | ¿Categorías de actividad por departamento o por puesto? | **Por área de la Mesa**, en el mismo catálogo, con el tipo «actividad»; el puesto, para las metas | **Edgar** |
| **D23** | Pólizas y cheques de Contabilidad 2: ¿derivar, registrar o mixto? | **Mixto**, según MS.9.0.9 | **Edgar** |
| **D24** | Fotos del historial: ¿al bucket o enlace a Drive? | **Al bucket**, como MDT. Sólo si D31 dice sí | **Edgar** |
| **D25** | ¿Las ausencias salen de la Bitácora o de RH? | **De RH** (asistencia e incidencias) | **Edgar** |
| **D26** | ¿Se migra el correo semanal de KPI? | **Sólo pantalla al principio**; un correo, con su ADR | **Edgar** |
| **D27** | ¿Corte de todos a la vez o por persona? | **Por persona**, después de su semana de piloto | **Edgar** |
| **D28** | ¿Cómo se marcan las actividades confidenciales? | **Por categoría** (todo RH) **y por actividad** | **Edgar** |
| **D29** | ¿Historial completo o desde una fecha? | **Completo** (son pocas filas y sirven de testigo). Sólo si D31 dice sí | **Edgar** |
| **D31** | **Carga única del historial** (E6): leer una hoja de Google y escribirla en la Suite es un importer (regla 1) | **Autorizarla como carga única por corte**, idempotente por el id de la Bitácora y controlada con el conteo por persona y mes (precedentes: MDT D6, RH D4). Sin ella, la hoja queda como archivo de consulta | **Edgar, por escrito** |
| **D34** | ¿La productividad cuenta las rutinas de MDT? Sus tablas están en prod, pero sus llaves no están repartidas y la fase está ⏸️ | **E4 y E5 arrancan sin MDT** | **Edgar** |
| **D35** | **Privacidad**: medir la productividad de cada persona es tratar datos personales de los trabajadores | **A Legal, dentro del paquete de RH** ([`FASE_MSH`](FASE_MSH_MESA_DE_SERVICIO_HUMANOS.md)). El aviso tiene que existir antes de E5 | **Legal + Edgar** |

D20–D29 son las decisiones D3–D12 del plan de la Bitácora, renumeradas. Su D2 partía de un dato equivocado (§12.2) y
quedó como D34.

**Al abrir:** un ADR que ratifica D8b y fija «programar, tiempo con inicio y fin, salidas y actividad sin solicitud, en
todas las áreas de la Mesa, con un solo registro de tiempo (D30)». El número se mide ese día.

---

## 8. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Sin firma, dueño ni cierre | Edgar | D3, D5 | Firma de §0 |
| La Bitácora vigente tiene hallazgos de seguridad abiertos | Quien la mantiene | Detalle en la tarjeta privada | MS.9.0.7 ya, aunque MS.9 tarde |
| Dirección es un rol que tiene un jefe de zona | Edgar | 3 personas con el rol | D15 |
| Cuentas | RH / Sistemas | 3 personas sin cuenta activa y 1 dudosa | MS.9.0.3 |
| Categorías de 3 áreas nuevas | Usuario | Pendientes | Sin ellas el área no se ofrece |
| Sin señal en la sucursal | — | «Llegué» necesita conexión | Corregir con motivo al regresar; un modo sin señal va aparte |
| RH toca la misma librería | Edgar | MSH.4 (siembra de RH) espera su «sí» | Coordinar el orden si los dos se abren a la vez |
| Que `[MDT.4]` entre como estaba | Su autor + Edgar | Abriría la segunda bandeja que D1 descarta | Avisarle de D1 antes de que la suba |
| La carga del historial es un importer | Edgar | Regla 1 | D31 por escrito; sin ella, la hoja queda como archivo |
| Power BI se queda con los datos al corte | Usuario | D32 omitida | Avisar antes de cada corte; retomar D32 cuando se pida |
| Privacidad de la productividad por persona | Legal | Datos personales de trabajadores | D35 |
| No hay metas de productividad | Jefes de área | `analytics.kpi_thresholds` sólo tiene metas del cierre contable | Cargarlas en E5; sin meta se dice «sin meta» |
| La gente deja de registrar | Jefes de área | Ya pasó con Sistemas y con Contabilidad 2 en la Bitácora | Registro corto en el teléfono, borradores y derivar lo que ya existe (D20) |
| Personal de oficina que no es miembro de un área | Coordinación de cada área | Registrar exige ser miembro (MS.9.0.11): hoy 16 de 39 no lo son | Paso 0 de la receta: darlas de alta |

---

## 9. Dinero × esfuerzo

- **Dinero en juego: Bajo a Medio**, indirecto: el tiempo de quienes salen a sucursal y del personal de oficina, que hoy
  no se registra o se registra en otra aplicación. Monto NO MEDIDO.
- **Esfuerzo (estimado):** E1 M · E2 L · E3 M · E4 M · E5 M · E6 S · E7 S por área.
- **Prioridad por la tabla: 4** para el conjunto. **La seguridad va antes que todo:** MS.9.0.7 primero, y no es código de
  la Suite.

---

## 10. Lo que se aprovecha de `[MDT.4]`

| Pieza | Destino |
|---|---|
| Reglas puras de «a quién le toca», con 403 contra 409 | `libs/service-desk/src/lib/domain/`, adaptadas a los estados de la Mesa |
| El reloj (`reloj-caratula.ts`, `reloj-hora.component.ts`) | Primitivo compartido en `libs/ui-web` (ADR-056) |
| Diálogos de programar y de foto | La ficha de la Mesa y la pantalla de la salida |
| `work_areas`, `work_area_members` y `/work-areas` | **No se suben**: las colas ya son las áreas (D1) |

---

## 11. Definición de Terminado

- [ ] 1. Métricas de la cabecera **remedidas** después del piloto, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla, y el piloto con gente aprobado
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**
- [ ] 5. El reloj y las reglas en `libs/`, sin copia local
- [ ] 6. Tracker, log, estado de las fases y la fase MDT al día (`[MDT.4]` apunta aquí; D8b ratificada en el ADR)
- [ ] 7. **En prod y ya lo usó quien lo va a usar**, con los permisos y `SERVICIO_DESEMPENO` repartidos a quien corresponde
- [ ] 8. Contabilidad 1 y 2 registran sólo en la Suite y ven su productividad; «Otro» por debajo del 5 %; la Bitácora sin captura nueva; el jefe ve el total de su área sin nombres
- [ ] 9. **Ninguna advertencia abierta**: cada NO MEDIDO o riesgo es un candado o una firma de Edgar

---

## 12. La Bitácora de productividad de oficina (2026-12-21)

### 12.1 De dónde viene, y por qué entra aquí

Hoy la Bitácora es una aplicación de Apps Script sobre una hoja de Google, con su propio padrón y contraseñas, y Power
BI lee de esa hoja. El 2026-12-20 se redactó un plan para llevarla a la Suite para todo el personal de oficina, sobre
piezas que ya existen, con la Bitácora como puente mientras tanto (sólo arreglos).

Entra a MS.9 y no como fase aparte porque MS.9 ya tiene el tiempo con inicio y fin (E1) y «Mi bitácora» (D19), y la fase
MS ya preveía que la Suite fuera el sistema de registro de la bitácora de Sistemas
([`FASE_MS`](FASE_MS_MESA_DE_SERVICIO.md) §5). Dos registros de tiempo para la misma persona serían dos piezas para el
mismo acto (ley 9).

### 12.2 Lo que el plan decía y no es así (medido el 2026-12-21)

| El plan dice | Lo medido | Qué cambia |
|---|---|---|
| La Mesa está «probada en local; no en producción; en pausa» | **En prod y en uso.** El dato salió de la fila de MS en el estado de las fases, que estaba desactualizada (se corrige en el mismo PR que trae este doc) | Su D2 y la dependencia de su rebanada R5 desaparecen |
| MDT «no está en producción» | Sus tablas están en prod desde el 2026-11-14, pero sus llaves no están repartidas a los puestos y la fase está ⏸️. Uso: NO MEDIDO (la cuenta de lectura no ve `platform`) | D34 |
| Metas por puesto «sin cargar» | Hay 10 metas, todas del cierre contable; 0 de productividad | Se cargan en E5 |
| Tablas `platform.activity_*` y tres llaves `BITACORA_*` | Ya existen `work_log` (con `source` que acepta `'bitacora'`), el catálogo de categorías por área y la membresía por área | D30 y MS.9.0.11 |
| La carga del historial «no es un importador que se repite» | La regla 1 exige autorización explícita para cualquier importer | D31 |
| Vistas en `analytics` que Power BI lee directo | Sería una credencial de producción para una herramienta de fuera | D32, omitida |

Lo que el plan dice bien se confirmó: el contrato de tarea `[OR.4]` existe, `work_log` ya acepta la fuente `bitacora` y
el mismo tope de minutos, el prefijo BIT está libre, y `analytics.gl_polizas`, `budget.expense_obligations` y
`finance.recon_tasks` están en prod.

### 12.3 Cómo queda cada parte de la Bitácora

| En la Bitácora | En MS.9 |
|---|---|
| Actividades | Actividad sin solicitud en `work_log` (E4, D30) y, con D31, el historial (E6) |
| Categorías por rol, fijas en el código | Categorías de tipo «actividad» de cada área, que edita su coordinación (D22) |
| Tareas recurrentes / asignadas a otra persona | Norma por puesto de MDT (D21, D34) / solicitud a la Mesa del área (D13) |
| Flujo de Sistemas con folio | La Mesa, con folio SRV, como ya pasa hoy |
| Pólizas y cheques de Contabilidad 2 | Derivado de PV y PGP donde lo cubran; lo demás, como actividad (D23) |
| Pagos recurrentes | `budget.expense_obligations` y el calendario de pagos |
| Ausencias | Asistencia e incidencias de RH (D25) |
| Resumen semanal y correo de KPI | «Cómo voy» en Mi trabajo; correo sólo con su ADR (D26) |
| Lo que lee Power BI | Sigue como está, fuera de MS.9 (D32) |
| Padrón y contraseñas propios | `identity.users`; se retiran con E7 |

Las rebanadas del plan, aquí: su fase 0 = MS.9.0.7 (va primero); R0 = MS.9.0.8–9 y las decisiones; R1 = E1 con E4 y el
piloto MS.9.4.4; R2 = E5; R3 = E6 (sólo con D31); R4 = MS.9.0.9 y MS.9.4.5; R5 (Sistemas) ya no espera: su tiempo está
en la Mesa desde octubre; R6 = MS.9.4.6; R7 = MS.9.4.7.

### 12.4 ¿Una bitácora nueva? Evaluación (2026-12-21)

A pedido del usuario, comparada con D30 (prod en sólo lectura y `origin/main`):

| | **A · Extender `work_log`** (D30) | **B · Bitácora nueva aparte** (el plan) | **C · Bitácora nueva, único registro** |
|---|---|---|---|
| Qué es | La actividad sin solicitud entra al tiempo de la Mesa | Tablas propias; el tiempo de las solicitudes sigue en `work_log` | Tablas propias con todo el tiempo; la Mesa escribe ahí |
| Un registro de tiempo (ley 9) | Sí | **No**: quien atiende solicitudes registra en dos lugares y puede duplicar horas | Sí |
| Riesgo para la Mesa en uso | **Bajo, medido:** en la base nada depende de `work_log` (0 vistas, triggers o llaves que apunten a ella; RLS sólo por tenant); el código la lee en 2 lugares, por solicitud, y la escribe en 1 | Ninguno | **Alto:** mover sus registros y cambiar la escritura de la Mesa; borrar `work_log` pide la regla 5 |
| Quién registra | Miembros de un área (23 de 39); los demás se dan de alta y pueden recibir solicitudes del área | Por departamento o puesto, sin alta | Como B |
| Reloj y «Mi bitácora» | Uno | Dos, salvo reloj en `libs/` y vista común | Uno |
| Esfuerzo (estimado) | E4: M | Mayor | El mayor |

RH queda detenida en las tres por la privacidad (D28, D35), no por la tabla. A favor de B: la fase MS (§5) dejó a
Contabilidad 1 y 2 como «otro dominio».

**Elegida: A** (usuario, 2026-12-22; Edgar la ratifica en el ADR). B tendría sentido si se quiere la Bitácora como
producto aparte con dueño y calendario propios, o si el personal de oficina no debe ser parte de la cola de su área.

---

## 13. Cómo cambió el pedido

| # | Fecha · quién | Lo que se pidió | Efecto |
|---|---|---|---|
| 1 | 2026-11-18 · autor de `[MDT.4]` | «Que cualquier persona pueda pedirle un trabajo a un área y que el área deje la evidencia de lo que hizo, sin una sola hoja de papel», sobre `/vales` | Objetivo y papel cero |
| 2 | 2026-11-19 · usuario | «Tomamos la recomendación, todo se reorienta a la Mesa» | D1: las áreas son las colas de la Mesa |
| 3 | 2026-11-25 · usuario | «Quedará registrada y programada su salida y atención a cada sucursal y posteriormente se justificará el tiempo de servicio de cada salida», con las áreas que se agregan | El universo son todas las áreas; nace la salida |
| 4 | 2026-11-25 · usuario | «Para todas las áreas, incluyendo las que ya están, agrega la opción de hora de inicio y hora de finalización y de programar una tarea / orden de servicio» | E1 en todas las áreas; D8–D12; §5 |
| 5 | 2026-12-21 · usuario | Compartió el plan de la Bitácora de oficina y pidió «agregar lo nuevo al ya creado anteriormente» | E4–E7, D20–D35 y §12 |
| 6 | 2026-12-21/22 · usuario | «Omite D32», «mínimo 2 personas por área», «evalúa crear nueva bitácora» y «quédate con ampliar el registro de la Mesa» | D32 ⏸️, D33 con mínimo 2, §12.4 y D30 = A |
| 7 | 2026-12-24 · usuario | «Arma un PR detallado documentando todo de las tarjetas para que las pueda aprobar Edgar» | Este doc |

---

## 14. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-11-18 | Spec `[MDT.4]` sobre `/vales`; la entrega 1 quedó en local, sin commit | Autor de `[MDT.4]` |
| 2026-11-19 | Análisis contra la Mesa y prod. D1, D2 y D4 contestadas | Usuario + Claude |
| 2026-11-25 | Ampliada a todas las áreas y a las salidas. D8–D18 contestadas salvo D15 y el reparto de D14b; la lista de las 35 personas, cruzada contra prod | Usuario + Claude |
| 2026-11-26 | E0 en curso: Sistemas creó las áreas nuevas desde «Nueva área» y dio de alta a sus miembros. D19 («Mi bitácora») | Usuario + Claude |
| 2026-12-21 | Ampliada con la Bitácora de oficina (§12), revisada contra el repo y prod. D32 omitida y D33 ajustada para no chocar con D4, con mínimo de 2 personas sin contar al jefe | Usuario + Claude |
| 2026-12-22 | D30: el usuario elige extender `work_log` (§12.4) | Usuario |
| 2026-12-24 | Pasada del Tablero al repo para la firma de Edgar, sin nombres ni detalles de seguridad (repo público). Remedido en prod: §1, §4 y la cabecera | Claude |
| 2026-12-24 | Edgar fusionó el PR #913 sin comentario: el plan queda en el repo como aprobado. Siguen abiertas en la tarjeta #98 D3 y D5 (dueño y cierre) y las demás pendientes de §7. Remedido a las 12:25: sin cambios | Claude |
