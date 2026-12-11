# Administración › Personas › Vigentes, Asistencia y «Por revisar»

> `[AU.40]` `[AU.41]` `[AU.42]` · 2026-12-03 · 🔨 en código y probado, sin PR

## El problema

Medido en producción el 2026-12-03, en sólo lectura:

- **La lista mezclaba a las dadas de baja.** Arriba decía «1,258 en el padrón · 1,065 sin puesto · 996 nunca
  entraron», y en la primera página 27 de 50 filas eran cuentas dadas de baja. Entre las cuentas vigentes,
  «sin puesto» son 518 (88 con acceso a la Suite).
- **Los encabezados de la tabla salían a 16 px** en lugar de 11 px en mayúsculas, y la tabla no se apilaba
  en celular. Causa: PrimeNG 22 **ignora `styleClass`** en `p-table` y `p-tag`, así que esas clases nunca
  llegaban a la página. Hay 236 tablas más en la app con el mismo patrón (hallazgo aparte).
- **Para saber cómo va una persona había que ir a RH** y buscarla plaza por plaza. Además, sus
  incidencias no se podían buscar por su cuenta: la captura no guarda `user_id` (sólo 101 de 411 lo traen).
- **La misma persona tenía varias cuentas.** De 710 cuentas vigentes, 76 personas tenían 2 o más (171
  cuentas): en 58 sólo una entró a la Suite, en 6 entraron varias y en 12 ninguna. Suspender la cuenta que
  sobra antes de pasarle su reloj la saca de la asistencia: 59 de las 71 cuentas a suspender habían checado
  ese mes.

## La solución

1. **Filtro de Estado** que abre en «Vigentes» (activas + invitadas). Las cifras de arriba cuentan lo mismo
   que muestra el filtro, y lo dicen. Las dadas de baja siguen a un clic.
2. **Lista compacta:** una persona por renglón (usuario junto al nombre, departamento junto al puesto) y
   los encabezados como dice su CSS.
3. **Pestaña «Asistencia» en la ficha** (sólo para quien ve incidencias): las incidencias de los últimos 6
   meses en todas sus plazas, con lo que está por calificar, sus faltas y sus días de vacaciones; y sus firmas
   semanales. Es sólo lectura: capturar y calificar siguen en RH.
4. **«Por revisar»** (sólo para quien administra cuentas): la misma persona con más de una cuenta.
   - Donde entró una, ésa viene marcada; donde entraron varias, se puede **ver la huella** de cada cuenta
     (cuántas filas la mencionan en el sistema) antes de elegir.
   - «Se queda» **primero pasa el reloj** de la otra cuenta (el mismo «ligar» de RH › Relojes) y **sólo si
     pasó la suspende**. La confirmación dice exactamente qué va a pasar.
   - No se puede suspender un superadmin, ni la propia cuenta, ni una cuenta con reloj sin el permiso de
     relojes.

## Cómo quedó implementado

| Capa | Dónde | Qué |
|---|---|---|
| API | `libs/trade/src/lib/users/estados-filtro.ts` | `GET /users?status=` acepta varios estados separados por coma |
| API | `libs/hr/.../attendance-incidents.service.ts` · `deLaPersona()` | `GET hr/attendance/incidents/person?user_id=`: resuelve por los relojes ligados, no por `user_id` |
| API | `libs/trade/src/lib/users/duplicados.ts` + `users.service.ts` · `duplicados()`, `huella()` | `GET /users/padron/duplicados` y `GET /users/padron/huella?ids=` (sólo leen) |
| API | `users.service.ts` · `update()` | Cambiar `status` deja `estado_cambiado` en la Historia; nadie se suspende a sí mismo por `status`; el último superadmin también se protege por `status` |
| Pantalla | `admin-personas.component.ts` | Filtro de Estado, lista compacta, sección «Por revisar» |
| Pantalla | `persona-asistencia.component.ts`, `personas-duplicados.component.ts`, `unificar-cuentas.ts` | La pestaña y la sección; el orden «pasar reloj → suspender» es una función pura |

No hay migraciones. No hay endpoints nuevos que escriban: «Se queda» usa dos que ya existían.

## Por qué así

- **Las checadas pasadas siguen a la persona** al pasar el reloj: el lector de asistencia une las
  checadas por el enrolamiento, no por la cuenta (`attendance-reader.ts`). Por eso pasar el reloj es
  suficiente y no hay que mover historia.
- **El parecido es por nombre, no por un identificador**: en la base no hay RFC, CURP ni NSS. Por eso es una
  sospecha que una persona confirma, nunca una unión automática.
- **Donde varias entraron decide una persona con la huella a la vista.** En la fusión de septiembre
  (`[ID.36]`), la cuenta más vieja no era la que trabajaba.

## Cómo se probó

- Unitarias: filtro de estado 5/5, agrupado 10/10, orden de «Se queda» 8/8, pestaña 4/4; cada una con su
  prueba negativa en rojo. Módulo admin 47/47, usuarios 15/15, asistencia de RH 321/321.
- **Contra base real** (`unificar-cuentas.db.spec.ts`, Postgres local, todo en una transacción que se
  revierte): agrupa, pasa el reloj, suspende con evento, el padrón y las checadas siguen a la persona,
  la huella mide y rechaza lo que no debe, y nadie se suspende a sí mismo (prueba negativa en rojo).
- Contra producción, sólo lectura: la regla de agrupado da lo mismo que el barrido (76 · 171 · 6/58/12);
  la consulta de incidencias cuadra con la búsqueda por plaza.
- `check:pantalla -- admin`: 0 fallas nuevas; Personas cumple las 10 reglas.

## Segunda ronda (mismo día): ficha compacta, Asistencia completa y Expediente

`[AU.43]` `[AU.44]` `[AU.45]`

- **Ficha compacta:** puesto, departamento y jefe arriba; la cuenta (usuario, contraseña, sesiones) en un bloque
  plegable al final. No se quitó ningún campo.
- **Asistencia:** el horario que RH asignó en cada plaza (labora, comida, descanso), los últimos 7 días con la hora
  de entrada y salida, los cruces de 30 días, la jornada legal del año y un botón «Capturar» que abre el mismo
  formulario de RH. Retardos y faltas no se recalculan: los califica RH con sus tolerancias.
- **Expediente:** los 12 documentos de la persona (los mismos casilleros que Reclutamiento), cuáles faltan, verlos,
  subirlos y retirarlos con motivo. Tabla nueva `hr.person_documents` (migración `20261203164127_au45_expediente_persona`)
  y llaves propias `HR_EXPEDIENTE_VER` / `HR_EXPEDIENTE_GESTIONAR`, sin repartir.

Para probarlo en local: `node scripts/semilla-local-personas.js` (Ana tiene horario; Laura cruza entre dos plazas).

## Tercera ronda: la sucursal registra, Administración da el usuario

`[AU.46]`

**El problema.** La sucursal es la que sabe quién entró a trabajar, pero no tenía cómo decirlo. El pre-registro de
`[RH.23.1]` (quien checa en el reloj de MI sucursal sin ser nadie) existía en el servidor sin pantalla ni camino; quien
acaba de entrar y todavía no está en el reloj no tenía ninguno; y Administración no tenía una lista de a quién darle
usuario.

**La solución.**
- **Sucursal › Personal** (`/sucursal/personal`, llave `HR_PREREGISTRO_CAPTURAR`): «Checan y no tienen registro» con
  «Completar» (¿quién es? · nombre completo · puesto · departamento · horario), y «Dar de alta a alguien nuevo» (nombre
  y puesto). Lo dado de alta a mano queda en «todavía sin checador» y, cuando checa, se elige en «¿quién es?».
- **«Completar usuarios»** en Personas: lo que registraron las sucursales y no tiene perfil. «Darle usuario» abre su
  ficha de siempre; al tener perfil sale de la lista. Decisión de David: **todas** terminan con usuario.
- **Ponerle contraseña a una cuenta invitada la activa.** Antes quedaba guardada y la persona no podía entrar.

**Por qué así.** El horario se guarda por plaza + código del reloj (`hr.person_schedules`), así que a quien no tiene
código se le pide al ligarlo, sin tabla nueva. Antes de crear a alguien a mano se busca una persona vigente con el mismo
nombre: es como nacieron las cuentas dobles de «Por revisar».

**Cómo se probó.** `attendance-preregistro.db.spec` contra la base local: alta a mano (sin acceso, puesto, sucursal,
asiento), sus rojos (sin nombre, sin puesto, nombre repetido, cuenta sin sucursal), que luego se liga con sección y
horario, que aparece en «Completar usuarios» y sale con perfil, y que con contraseña queda `active`. Dos pruebas
negativas en rojo (sin el freno de duplicado; sin activar la invitada). Con la semilla local: la encargada de prueba ve
2 personas en 25 ms; «Completar usuarios» en 3 ms.

## La encargada no ve la parte de accesos

`[AU.47]`

**El problema.** La encargada tenía tres llaves de Administración y con ellas veía «Perfiles y permisos» y, en la ficha
de cualquiera de su sucursal, la pestaña «Acceso» y el bloque «Cuenta» (perfil, usuario, sesiones). Sólo de lectura,
pero no le corresponde.

**La solución.** Medido en prod antes de quitar nada: Perfiles, 0 visitas en 60 días → se quita `ROLES_VER` (migración
`20261204095848`). Personas sí la usa (15 de 60 días: es como ve a su gente, `[AU.1]`) → se queda, pero la ficha ya no
le ofrece «Acceso» ni «Cuenta» si no administra cuentas. Control de ruta es de Comercial y lo usa → no se toca.

**Cómo se probó.** La migración, dos veces y deshecha, en una transacción local; aplicada sólo en local. La ficha, con y
sin permiso de administrar cuentas, con prueba negativa en rojo. Con la API local y sesión nueva de la encargada de
prueba: ya no trae `ROLES_VER` y su lista de personas responde.

## La encargada completa nombre y puesto de su gente

`[AU.51]`

**El problema.** Sucursal › Personal sólo dejaba completar a quien checa sin estar ligado a nadie, y dar de alta a alguien
nuevo. Pero la mayoría ya estaba ligada: la carga de RH creó su cuenta sin usuario con el nombre del reloj (un nombre de pila,
como «Zoraida») y sin puesto. Esa gente sólo aparecía en «Tu personal», que era de lectura. Medido en prod el 2026-12-07: de 421
personas sin usuario, 219 tienen un nombre de una palabra y 420 no tienen puesto. Así Administración no les puede dar usuario.

**La solución.** En «Tu personal», quien no tiene usuario lleva «Corregir» (nombre completo y puesto). La lista abre con
a quien le faltan datos, marcados («falta nombre completo», «falta puesto»), y una casilla deja ver a todos.

**Cómo quedó implementado.** `POST /hr/attendance/enrollments/preregistro-persona/:userId` con la llave
`HR_PREREGISTRO_CAPTURAR`. El servidor pone el alcance: sólo gente de la sucursal de la cuenta (404 a la de otra), sólo
quien sigue sin usuario (a quien ya opera lo corrige Administración), y frena un nombre que ya es de otra persona
vigente aunque las palabras vengan en otro orden (`claveDeNombre`, la regla «orden» de «Por revisar»; el alta a mano
usa la misma). El departamento sale del puesto y el cambio queda en la Historia con su antes y después.

**Por qué así.** Renombrar es otra forma de fabricar una cuenta doble, por eso el freno de nombre. Y una cuenta con
acceso no se cambia desde la sucursal: es el mismo criterio que RH ya sigue en su ficha (`[RH.14.5]`).

**Cómo se probó.** Contra Postgres local, en una transacción que se deshace: apodo, sin puesto, otra sucursal, con
usuario, nombre repetido en otro orden (también en el alta a mano), corrección feliz, repetirla no deja otro asiento.
Prueba negativa: sin los frenos, la prueba sale roja. Pantalla: qué se marca, a quién se le ofrece «Corregir», el
payload y el rechazo del servidor dicho tal cual.

## Lo que falta

- **Aplicar la migración `20261204095848` en prod** (quita `ROLES_VER` a `encargado_tienda`): la autoriza Edgar.
- **Repartir `HR_PREREGISTRO_CAPTURAR`** a encargados y auxiliares en prod: lo decide Edgar (regla 20). Sin eso nadie
  ve Sucursal › Personal.
- La entrada de ayuda contextual de la pantalla (el diccionario lo está tocando otra sesión).
- **La migración del expediente en producción** y **a quién se reparten sus llaves**: los decide Edgar.

- Ver la pantalla en local y el PR.
- **Usar «Se queda» en producción** es una escritura sobre personas: la autoriza Edgar.
- «No son la misma persona» no se guarda (pide una tabla nueva y su migración).
- Las pruebas `.db.spec` no corren en el CI (no define `HR_DB_TEST_URL`).
- Expediente, nómina y sobres en la ficha: pendientes de decisión.
