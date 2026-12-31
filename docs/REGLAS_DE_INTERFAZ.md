# Reglas de interfaz — la hoja corta

> Lo que cumple **toda** pantalla nueva o cambiada. Resume el [estándar](ESTANDAR_DE_INTERFACES.md) —que
> manda si chocan— y [`DESIGN.md`](../DESIGN.md); el porqué y los casos viven allá. Al escribir texto, el
> [vocabulario](VOCABULARIO_DE_PANTALLA.md). **Tope: 6 KB.** Si crece, se quita algo.
> Estado: firmada por Edgar el 2026-12-07 (`[EA.2.1]`); reglas 1 y 7 ampliadas con su sí el 2026-12-30.
> Cambiarla pide su firma.

## Antes de generar

1. **Escribe la ficha** (en el doc de fase o el commit): qué ve la persona y en qué orden · qué no ve · qué
   accesibilidad necesita (teléfono a 390 px, lector, escritorio) · con qué otro proceso se liga · si este
   proceso la debe mostrar · quién sigue y cómo se entera · qué puede salir distinto y cuál es su salida ·
   qué número va a mejorar.
2. **Una pregunta por pantalla.** Si al escribirla necesitas «y», son dos.
3. **Busca la pieza antes de escribirla** (skill `diseno` §5). No copies a la pantalla vecina.

## Estructura

4. **Arriba, la respuesta; abajo, la evidencia.** La tira de cifras lleva sólo lo que decide (1 a 4), nunca
   relleno.
5. **Un solo botón principal**, con el color de acción. Lo destructivo, lejos y sin ese color.
6. **Lo que define el estado se ve sin clic y completo:** nada vital plegado, ningún dato cortado con «…».
   Todo total se abre a sus renglones ahí mismo.
7. **Lo que el sistema ya sabe no se le pregunta a nadie:** se propone hecho **sólo si nada lo contradice**, y
   la persona decide la excepción, con nombre. Lo dudoso llega sin marcar y dice qué no cuadra. El siguiente
   paso, listo y con el foco.
8. **Ver, actuar y corregir en la misma pantalla.** Lo secundario, en una ventana encima, nunca arriba de la
   tarea.
9. **Neutro por defecto.** `--action` sólo para el botón principal; `--bad` sólo para lo que está mal y pide
   algo. «Bien» y «falta» con palabra e icono, sin color. Excepción: el dinero que entra o sale, verde o rojo
   en el texto del monto.
10. **Sólo tokens:** tamaños `--fs-*`, colores y espacios de `tokens.css`. Se ve bien en claro, oscuro y Alto
    Contraste.
11. **Teléfono:** objetivos de 44 px, sin desplazamiento horizontal, el botón principal al alcance del
    pulgar, el teclado correcto (`inputmode`). Lo que dice dónde se captura (ubicación, folio, cliente) va
    grande y arriba, y su cambio se anuncia.

## Texto

12. **Tuteo**, español de México, mayúscula sólo al inicio («Iniciar sesión»).
13. **Botón = verbo + objeto**, tres palabras o menos («Guardar conteo», «Archivar (2)»), sin nota que
    explique qué hace.
14. **Aviso = una línea: qué pasó y qué hacer** («Sin conexión. Revisa el WiFi y reintenta.»). El título
    nunca es «Error»: dice qué no se pudo («No se guardó el conteo»).
15. **Ningún párrafo explica cómo funciona o cómo se calcula algo.** Lo que sí se dice, en el rótulo, es el
    universo del número: periodo, sucursales, base. Su lectura es una línea con las palabras de quien la
    usa: «De $X, Kepler reconoce $Y: difieren $Z».
16. **Subtítulo de página:** diez palabras o ninguno. Nunca narra la tabla de abajo.
17. **Una palabra por concepto en toda la app**, la del [vocabulario](VOCABULARIO_DE_PANTALLA.md). Una
    sucursal se nombra, nunca se numera (`| sucursal`).
18. **Nunca en pantalla:** nombres de tablas, columnas o esquemas · códigos internos (ADR-, D35, P-06,
    `[XX.n]`) · identificadores · palabras de ingeniería (ODS, motor, feed, carril, latido, testigo,
    derivado, ingesta, API, caché, versión del servidor) · lenguaje de proyecto («esta fase», «todavía no»,
    «por ahora») · emojis · MAYÚSCULAS de énfasis.
19. **Lo que no se pudo medir se dice con un estado, no con una explicación:** «—» o «Sin dato» en gris;
    «Actualizado hace 9 h» con más peso que lo reciente. Nunca un cero ni un verde, y nunca por qué falló
    el sistema.
20. **Error del servidor, siempre por `motivoHttp`** (`modules/almacen/shared/http-motivo.ts`), nunca
    `err.message` ni `error.message` tal cual. El API escribe sus mensajes sin nombres de campo.
21. **Todo monto dice su base** (con IVA, sin IVA, con impuestos, a precio) **y toda cantidad su unidad**,
    también en el rótulo de la celda que se lee en el teléfono (`data-label`).

## Al terminar

22. **Contesta otra vez la ficha con la pantalla hecha, y mírala** a 390 px y en escritorio, en claro y en
    oscuro. Lo que no viste se declara «sin validación visual».
