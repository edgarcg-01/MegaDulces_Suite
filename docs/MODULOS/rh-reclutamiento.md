# Recursos Humanos › Reclutamiento

## RH.13.6 · Reclutamiento que se lee de un vistazo (2026-11-13)

### Problema

Las cuatro pestañas tenían los datos, pero costaba leerlos:

- **Candidatos:** cada fila juntaba datos sueltos sin orden, todas las ciudades revueltas, y para elegir lista y etapa
  había 12 botones parecidos en dos renglones.
- **Resumen:** abría con una franja de 5 cifras en dos renglones, con rótulos de 11 px en mayúsculas, y ninguna llevaba
  a la lista. La tabla tenía 34 números subrayados en columnas regadas a todo lo ancho, y el subtítulo era el de
  Candidatos.
- **Revisiones:** mezclaba dos preguntas, qué registros hay que corregir y cuánto tarda cada etapa. Los duplicados eran
  un renglón corrido y el nombre en naranja sobre fondo rojo no alcanzaba el contraste mínimo (4.09 contra 4.5).
- **Vacantes:** publicadas y cerradas iban revueltas, cada renglón repetía «Publicada» y el formulario tenía 11 campos
  seguidos.

### Solución

Cada pestaña contesta **una** pregunta y abre con la respuesta:

- **Candidatos — ¿a quién atiendo?** Cada fila se lee de corrido: quién es, qué busca y dónde, cuánto lleva esperando
  (con «Atrasado» si pasó la meta), su teléfono en grupos de 3-3-4 que se copia entero, y cuándo se postuló. La fila
  entera abre la ficha. La lista va **por zona** (la ciudad, como en Mega Talento). Un menú «Ver» separa lo de trabajar
  del archivo y explica cada opción; las etapas son un embudo con su cifra, numeradas y con el desenlace aparte.
- **Resumen — ¿dónde se atora el proceso?** Una frase con el veredicto, el embudo con el reparto de cada paso (dentro
  de la meta, fuera de meta, sin moverse en más de 30 días), la tabla de ciudad por paso con más tono donde se junta
  más gente, y cuánto tarda cada paso contra su meta.
- **Revisiones — ¿qué hay que corregir?** Cuántos hay arriba; quien regresó estando marcado como no recontratable, en
  una tarjeta con el motivo; y los registros duplicados en una tabla por teléfono, con etapa, origen, fecha y CV.
- **Vacantes — ¿qué se publica y dónde?** Las publicadas primero y las cerradas aparte; el formulario en cuatro
  bloques: lo que se publica, dónde se contrata, detalle y publicación.

### Cómo se implementó

- Casi todo es pantalla. Lo único del servidor es un campo: la **zona** de cada candidato (`ciudad`), calculada con la
  misma regla que ya usaban el Resumen y el filtro de ciudad. Si el servidor no la manda, la lista va plana: la
  pantalla no tiene una segunda regla que algún día cuente distinto.
- El tiempo por paso se mudó de Revisiones al Resumen.
- En teléfono, la tabla por ciudad se desliza de lado con la ciudad fija. La regla global de tablas para móvil
  escondía de la 6ª columna en adelante y dejaba «Total» junto a «Filtro»; se deshace sólo para esta tabla.
- Pruebas: la vista de RH y el módulo de candidatos, sobre `main`, con sus pruebas negativas (lista plana sin zona,
  reparto que no da negativos, y que nunca diga «nada por revisar» si una lista no se pudo leer).

### Por qué así

Una pantalla que contesta dos preguntas no contesta bien ninguna. El embudo del Resumen es el mismo de Candidatos para
que se lea igual en las dos. El color nunca va solo: junto a la barra y a la tabla siempre están las cifras.

### Pendiente

- «Por atender»: la lista de lo que toca hoy necesita que el servidor cuente sobre todos los candidatos, no sólo los
  cargados.
- Cuántos se postularon a cada vacante: hoy el candidato guarda el puesto como texto libre, sin liga a la vacante.
- Cerrar el formulario de una vacante sin guardar pierde lo escrito (como antes).

## RH.13.3 · Buscar candidatos por ciudad y teléfono dentro de la frase (2026-11-12)

### Problema

El buscador de Candidatos pedía que cada palabra estuviera en algún dato, pero sólo miraba el **nombre** y el **puesto**.
El teléfono sólo se buscaba si TODA la consulta era un número, y la ciudad nunca. «ana 351» o «almacenista morelia»
daban cero resultados aunque las personas estuvieran en la lista, y una lista vacía se lee como «no hay nadie».

### Solución

Cada palabra se busca también en la **ciudad** y en el **teléfono**: «juan 443», «almacenista morelia» o «zamora» encuentran
a la persona. El texto del buscador ahora lo dice: «Nombre, puesto, ciudad o teléfono».

### Cómo se implementó

La búsqueda es la del servidor (`applySmartSearch`, el motor común de la Suite): sin acentos ni mayúsculas, cada palabra
filtra más. Se agregaron `city_branch` y `phone_key` (los últimos 10 dígitos del teléfono) a las columnas que mira. La vía
numérica se queda para un teléfono escrito con guiones. La prueba contra la base cubre nombre+teléfono, ciudad,
nombre+ciudad, una combinación que no existe (debe dar 0) y el teléfono con espacios y con guiones. Con las columnas de
antes, nombre+teléfono da 0: así se comprobó que la prueba detecta el defecto.

### Por qué así

En el servidor, no en la pantalla: la lista llega paginada, así que filtrar en la pantalla buscaría sólo en la página que
se ve y daría cuentas falsas.

## RH.17.1 · «Hoy»: lo que RH tiene que hacer en el día (2026-11-19)

### Problema

RH dejó de usar Reclutamiento porque le resultaba complicado. En la auditoría del 18-nov (prod, sólo lectura): la
entrada abría con 1,952 postulados, «Atrasado» en 85 de 100 filas, 0 rechazados, anotar una llamada costaba ~6 clics
y bajar casi dos pantallas, y no había manera de saber quién había llegado hoy.

### Solución

Una pestaña **Hoy**, la primera, a la que lleva el menú. Dice en cuatro renglones qué hay que hacer: **Llamar a los
nuevos · Dar seguimiento · Revisar expedientes completos · Pedir la evaluación al jefe**, cada uno con cuántos son, por
qué y los primeros nombres. «Empezar» los lleva **uno por uno**: los datos para la llamada, el botón para llamar o
escribir por WhatsApp y «¿Cómo te fue?» (Le interesa · No contestó · Agendé entrevista · Ya no le interesa). Cada
respuesta se guarda y pasa sola a la siguiente persona; «Deshacer» dura 5 segundos. Al tercer «No contestó» pregunta
si se cierra.

### Cómo quedó implementada

- Regla pura `libs/hr/src/lib/talent/logic/hoy.ts`: un candidato cae en un solo pendiente; lo que lleva más de 30
  días sin movimiento no es pendiente del día («apartados», se dicen aparte).
- `GET /hr/talent/today` (`HrTalentHoyService`), sólo lectura, con el mismo universo que «Postulados».
- Pantalla `rh-reclutamiento-hoy.component.ts`; lo que guarda cada respuesta está en `hoy-formato.ts` (`planDe`)
  y usa los endpoints de siempre (eventos y etapa). Sin permiso nuevo ni migración.

### Por qué así

- **Cuota de 20 por pendiente:** prod trae rezago de Mega Talento (846 activos fuera de su meta el 19-nov). Sin cuota,
  «Dar seguimiento: 846» abruma igual que la pantalla de antes; con cuota, la vista dice «20 para hoy de 846» y el
  rezago baja cada día. Dentro de «seguimiento» van primero los de actividad más reciente: son quienes más
  probablemente siguen interesados.
- **«Contactado» lo decide una persona**, no el bot: las notas automáticas no cuentan como que alguien le habló.
- **Guardar a los 5 s** permite «Deshacer» sin un endpoint de borrar (la historia es de sólo agregar).

## RH.28 · Lo que RH pidió para Reclutamiento (2026-11-24)

### Problema

RH pidió seis cosas que tenía en Mega Talento. Medido en la Suite y en prod (sólo lectura) ese día:

- **La conversación con el bot** se guardaba (242,910 mensajes de 3,068 teléfonos en `whatsapp.messages`, 5,494 en la
  última semana), pero ninguna pantalla la leía.
- **«Sin CV»** era una etiqueta de la fila, no un filtro.
- **La entrevista STAR** ya estaba migrada (la liga del jefe, `aptitude_eval`), pero se llamaba «Liga para el jefe que
  entrevista» y RH no la reconocía.
- **¿Ya trabajó aquí? ¿Familiar en la empresa?** el bot y la web los preguntaban y se guardaban, pero sólo como texto
  en «Datos»: sin aviso, sin filtro y sin distinguir un «no» de una respuesta real.
- **Las psicométricas** (IntegriTEST, StabiliTEST, HR Avatar) se capturaban en Mega Talento y la carga las trajo en
  `portal_data.psicoTests`, pero ninguna pantalla de la Suite las mostraba. El reporte del proveedor migró como liga a
  su portal, que pide su propia sesión.
- **«No apto para el puesto»** no existía: sólo «Rechazado», escondido en «Otra etapa…» y sin motivo.

### Solución

- **Conversación con el bot** en la ficha, para quien gestiona reclutamiento (datos personales), cargada al pedirla:
  postulante a la izquierda, bot a la derecha, los últimos 400 mensajes y cuántos hay en total.
- **Filtro «Solo»** en Candidatos: Sin CV · Ya trabajó aquí · Familiar en la empresa. «Sin CV» pasa a «Todos en
  proceso» porque «Postulados» deja fuera a quien no mandó CV.
- **Entrevista STAR (la contesta el encargado)**: el mismo flujo, con su nombre y «Mandar al encargado por WhatsApp».
- **Avisos** «Ya trabajó aquí» y «Familiar en la empresa» en la ficha (con lo que dijo) y en cada fila, con la regla de
  Mega Talento: «no», «ninguno», «N/A»… no avisan, y vacío es «no se le preguntó».
- **Psicométricas** en la ficha: se ven con su riesgo (alto si una sola prueba sale crítica) y se capturan o corrigen;
  lo migrado aparece solo. El reporte del proveedor dice cuando abre su portal.
- **«No apto para el puesto»** en la etapa de cada postulante: con motivo obligatorio lo pasa a Rechazado y no vuelve a
  entrar (descartado del todo, decisión de David), y queda en su historia.

### Implementada

- Contrato (`hr-talent.contract.ts`): `hrDeclaroQueSi` (y su versión SQL), `hrDetalleRespuesta`, psicométricas
  (`HR_INTEGRITEST`, `HR_STABILITEST`, `hrRiesgoPsicometrico`, `hrInterpretarHrAvatar`), `HrConversacionBotDto`,
  `HR_NO_APTO_PREFIJO`; la fila suma `reingreso`, `familiar` y `no_apto` (opcionales).
- Servidor: `GET candidates?aviso=sin_cv|reingreso|familiar`, `POST candidates/:id/not-fit`,
  `PUT candidates/:id/psychometrics` y `GET candidates/:id/conversation` (los tres con HR_RECRUITMENT_GESTIONAR).
  «No apto» usa la marca de no-vuelve-a-entrar que ya existía; las psicométricas, la llave de Mega Talento. Sin
  migración.
- Pantallas: `rh-candidatos.component.ts` y `rh-candidato-ficha.component.ts`.

### Por qué así

- **«No apto» reusa `no_rehire`** con su motivo marcado: así el aviso de reingreso por teléfono ya lo cacha si se vuelve
  a postular, sin otra columna. La pantalla dice «No apto», no «No recontratable».
- **La conversación sólo para quien gestiona**: trae familiares, sueldo y documentos. En Mega Talento el endpoint del
  bot no pedía credencial; aquí pasa por el permiso.
- **Sin «sin riesgo» inventado**: sin ninguna prueba capturada, la ficha dice «Sin resultados capturados».

## RH.27.1 · Avanzar de etapa sin lo mínimo (2026-12-04)

### Problema

RH volvió a anotar «No dejar filtrar sin CV». En `RH.28.2` se había leído como un **filtro de lista** («muéstrame los
que no tienen CV»), pero lo que pide es que **no se pase del filtro inicial a alguien sin CV**. La regla de «lo mínimo
para avanzar» ya existía (`revisarAvance`), pero sólo la usaba el avance automático del cuestionario: cuando RH movía a
alguien a mano, desde la ficha o desde «Hoy» («Le interesa», «Agendé entrevista», «Todo bien»), nada lo revisaba.

### Solución

**Avisar y confirmar, no bloquear** (decisión de David, 2026-12-04): quien trae el CV impreso no se queda atorado, pero
nadie avanza sin CV por descuido, y si avanza queda escrito quién lo decidió.

- **Ficha**: al «Pasar a…» o «Mover» hacia adelante sin lo mínimo, la ficha dice qué falta y ofrece «Pasarlo de todos
  modos» o «Cancelar».
- **Hoy**: lo que le falta se ve en la tarjeta **antes** de contestar. Si la respuesta lo pasaría de etapa, pregunta:
  «Sólo anotar, sin moverlo» (guarda el contacto o la entrevista y se queda en su etapa), «Pasarlo de todos modos» o
  «Cancelar». No se guarda nada hasta que RH decide.
- **Regresar, rechazar o volver a Filtro Inicial** no preguntan nada.

### Implementada

- Dominio: `exigeMinimos(desde, hacia)` en `libs/hr/src/lib/talent/logic/avance.ts` (sólo cuando AVANZA más allá de
  Filtro Inicial) + `revisarAvance` (sin CV, registro del bot a medias, banderas graves del dictamen).
- Contrato: `HrMoverEtapaBody { stage, confirm? }`, `HR_AVANCE_SIN_MINIMOS`, `HrAvanceSinMinimosError`; «Hoy» suma
  `faltan_para_avanzar`.
- Servidor: `POST candidates/:id/stage` sin `confirm` → **409 `AVANCE_SIN_MINIMOS`** con `motivos` (no mueve nada); con
  `confirm: true` mueve y deja la nota «Avanzó de etapa sin cumplir lo mínimo (lo decidió …)» en la misma transacción.
  Sin migración y sin permiso nuevo (sigue HR_RECRUITMENT_GESTIONAR).
- Pantallas: `rh-candidato-ficha.component.ts` y `rh-reclutamiento-hoy.component.ts`; la lógica de la tarjeta en
  `hoy-formato.ts` (`etapaQueAvanza`, `conConfirmacion`, `sinAvanzar`).

### Por qué así

- **El servidor decide, la pantalla pregunta**: si sólo la pantalla revisara, cualquier otro camino a la API se lo
  saltaría. Es el mismo patrón de «409 + confirmar» que ya usa el padrón de comisiones.
- **Avisar en vez de bloquear**: el sistema no sabe si el CV llegó en papel; quien decide es quien puede explicar la
  decisión, y la nota lo deja escrito.
- **Hoy pregunta antes de guardar**: Hoy guarda en dos pasos (la nota y luego la etapa); si el segundo fallara después
  del primero, el candidato quedaría a medias.
- **Sin el dato, la tarjeta sigue funcionando** (`faltanParaAvanzar()`): en la validación visual del 4-dic, con
  una API anterior a RH.27.1, la tarjeta de Hoy tronaba y desaparecían los botones para contestar. Si la API no manda
  `faltan_para_avanzar`, Hoy contesta como antes; el servidor de RH.27.1 igual responde 409 si falta lo mínimo.
