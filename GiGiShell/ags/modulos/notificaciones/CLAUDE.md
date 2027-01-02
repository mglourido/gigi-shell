# CLAUDE.md — Notificaciones

Guía de área dentro de [AGS](../../CLAUDE.md). La guía funcional para quien usa o desarrolla notificaciones está en [docs/hyprland-modulos/notificaciones/README.md](../../../docs/hyprland-modulos/notificaciones/README.md).

## Mapa

- store.ts es la fachada del almacén. estado/ contiene estado compartido y persistencia.
- procesamiento/ normaliza e ingiere avisos. daemon/ integra AstalNotifd y comprueba el dueño del nombre D-Bus.
- rules/ contiene coincidencias, catálogo, validación y efectos. Las condiciones reciben dependencias por interfaz; rules/conditions.ts adapta servicios del sistema.
- popup/ presenta avisos transitorios, administra su pila y su visibilidad. panel/ presenta avisos activos e historial.
- autoDnd/ calcula y publica las condiciones de silencio automático. sonido/ arbitra la reproducción.
- history/ persiste Detectadas; cleanup/ ejecuta limpieza gobernada por reglas.
- settings/ implementa la sección Notificaciones dentro del panel general de Ajustes; no crea una ventana aparte.

## Trampas al editar

- En la vista agrupada, mantener la identidad del estado plegado por appName y pasar las notificaciones como Accessor a GrupoAplicacion. En la lista plana, el cambio de identidad del objeto es el mecanismo que refresca una fila marcada como leída; no añadir id al For sin revisar ese contrato.
- Los gestos de la tarjeta se ejecutan al soltar. Ocultar un botón mientras conserva el grab del puntero puede tumbar GTK. La fila de acciones debe reclamar secuencias en BUBBLE para que los botones hijos sigan recibiendo el clic.
- Pango aplica lines por párrafo: aplanar saltos antes de limitar líneas. Si cambia tipografía o padding del popup, volver a medir ALTURA_POPUP_LLENO.
- Los hints D-Bus deben leerse de forma selectiva. extractHints recorre y desempaqueta todos los valores; no usarlo para una clave suelta cuando el aviso puede llevar image-data.
- Los cambios de reglas deben pasar por el saneado al leer y escribir. Antes de calcular un cambio sobre notif-rules.json o notif-sistema.json, comprobar que el fichero editable se puede guardar sin perder datos.
- El saneado de disco no sustituye al aislamiento del render: cada notificación activa, fila de historial, regla y app se construye dentro de `protegido()` para que una entrada mala no quite las demás. Los editores que se rompen muestran una salida para volver a la lista, y las pestañas siguen accesibles.
- Mantener la regla de efectos declarativa en rules/efectos/; su descriptor define tipo, combinación, validación, resumen y control. Consultar rules/efectos/README.md al añadir uno.
- AstalNotifd conserva copias propias de las notificaciones. Cerrar una copia dentro de la emisión puede modificar la lista durante la señal; usar el cierre diferido ya centralizado.
- Para investigar una pestaña vacía, revisar primero quién posee org.freedesktop.Notifications. El aviso de conflicto y el procedimiento de recuperación están descritos en docs/SETUP.md §2.
