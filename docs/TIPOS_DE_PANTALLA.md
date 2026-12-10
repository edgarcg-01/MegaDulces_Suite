# Tipos de pantalla

> Siete formas para las pantallas de operación (`view` y `vendor`). Toda pantalla nueva **declara la suya
> antes de nacer** y se arma con la anatomía de su tipo. Complementa la [hoja corta](REGLAS_DE_INTERFAZ.md);
> si chocan, gana la hoja. **Tope: 5 KB.**
> Estado: **firmada por Edgar el 2026-12-07** (`[EA.2.7]`, B1 del [anexo de EA](IMPLEMENTACION/FASES/FASE_EA_ANEXO_QUE_NOS_FALTA_PARA_GENERAR_BUENAS_INTERFACES_2026-12-07.md)), después de leerla contra 41 pantallas reales. Cambiarla pide su firma.
> El portal (`/portal`) tiene otra gramática y queda fuera.

## Cómo se elige

1. **Decide la pregunta que trae la persona** (regla 2 de la hoja), no lo que ya hay en el código. Si viene
   a despachar pendientes es `bandeja`, aunque la acción ocurra en otro lado.
2. **Una pantalla, un tipo.** Si necesita dos, son dos pantallas, o la segunda va en una ventana encima
   (regla 8). Una pantalla vieja que mezcla declara el de su pregunta principal.
3. **Se declara** en [`scripts/tipos-de-pantalla.json`](../scripts/tipos-de-pantalla.json), con la ruta del
   componente: `"apps/view/src/app/modules/x/pages/y.component.ts": "bandeja"`. Lo revisa
   `npm run check:tipo-pantalla`.
4. Un contenedor con `<router-outlet>` no se declara: declara cada pantalla que pinta.

## Los siete

**`bandeja` — «¿qué me toca hacer?»** Aprobar, autorizar, atender, confirmar.
- Arriba: cuántos te tocan y el más urgente.
- Lleva: sólo lo pendiente, por urgencia o antigüedad; la acción en la fila, o en la ventana que abre la
  fila si hay que mirar antes de decidir; al resolver uno, el foco pasa al siguiente. Vacía: «Nada pendiente».
- No lleva: gráficas ni cifras de análisis; lo resuelto (va a su historial, a un clic).

**`lista` — «¿qué hay, qué pasó?»** Consultar un universo: existencia, movimientos, CFDI, reportes.
- Arriba: el universo (periodo, sucursal, base) y su total.
- Lleva: filtros; tabla densa; totales que se abren a sus renglones; buscar; exportar; una gráfica sólo si
  la tendencia es la respuesta.
- No lleva: acciones que cambian datos (eso es `bandeja` o `catalogo`).

**`detalle` — «¿cómo está este folio, cliente o producto?»** Un solo objeto.
- Arriba: quién es (nombre, folio, sucursal) y su estado, en palabras.
- Lleva: lo que define su estado, sin clic; de dónde viene y a dónde va, con sus folios; las acciones de ese
  objeto (también editarlo mientras es borrador).
- No lleva: listas de otros objetos; pestañas que escondan lo vital.

**`captura` — «¿cómo registro esto?»** Un formulario o los renglones de un documento: alta, solicitud,
pedido, permisos de un rol.
- Arriba: qué registras y en qué paso vas.
- Lleva: lo que el sistema ya sabe, propuesto; un paso por vez si pasa de ~7 campos; los renglones en una
  tabla editable con su total; validación al salir del campo; un botón principal; al guardar, el folio.
- No lleva: tira de cifras, edad del dato ni tablas de consulta.

**`catalogo` — «¿qué está dado de alta, y cómo lo corrijo?»** Datos maestros: puestos, unidades, rutas.
- Arriba: cuántos hay y cuántos están incompletos.
- Lleva: la tabla con buscar; dar de alta y editar en una ventana encima; dar de baja lejos de lo diario.
- No lleva: cifras de análisis; varios catálogos en pestañas (cada uno es su pantalla).

**`tablero` — «¿cómo vamos y dónde meto la mano?»** Cifras, mapa o monitor en vivo para decidir dónde
intervenir.
- Arriba: de 1 a 4 cifras que deciden, cada una con su universo y su edad.
- Lleva: contra qué se compara (meta, periodo anterior); cada cifra se abre a sus renglones; lo que está mal,
  señalado en su fila.
- No lleva: captura; cifras con las que nadie decide.

**`piso` — «¿qué sigue aquí?»** Con el teléfono a 390 px en bodega, tienda o camión: surtir, contar, cargar,
ubicar, escaneando o marcando a dedo.
- Arriba y grande: dónde estás (ubicación, folio, camión) y qué sigue.
- Lleva: un renglón a la vez; el campo de escaneo con el foco, si se escanea; respuesta grande a cada
  marca (bien, falta, otro producto); el botón al alcance del pulgar; sin señal, sigue y lo dice.
- No lleva: tablas anchas, filtros ni cifras de análisis.

## Qué pide cada tipo

| Tipo | Tira de cifras | Edad del dato | Tabla | Botón principal |
|---|---|---|---|---|
| `bandeja` | el conteo de pendientes | si el dato es vivo | sí | en la fila |
| `lista` | sólo totales del filtro | sí | sí | ninguno (exportar) |
| `detalle` | no | si el dato es vivo | sólo sus renglones | la acción del objeto |
| `captura` | no | no | sólo los renglones que capturas | guardar |
| `catalogo` | no | no | sí | dar de alta |
| `tablero` | sí, de 1 a 4 | sí | los renglones de la cifra | ninguno |
| `piso` | no | no | no | confirmar el paso |

`check:pantalla` lee esta tabla (A5): exige tira y edad sólo donde el tipo las pide; un «no» avisa, no frena.
