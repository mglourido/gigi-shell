# Escritorio ancla: ir y volver (`gigishell/ancla-escritorio.lua`)

`SUPER + SHIFT + S` marca el escritorio actual como **ancla** (repetido ahí mismo, la desmarca) y
`SUPER + S` es el vaivén: **fuera** del ancla te lleva a ella apuntando de dónde venías; **en** ella te
devuelve a ese sitio. `vuelta` se reescribe en cada salto hacia el ancla: «volver» es el sitio del **último**
salto, no un historial.

- **Sustituyó al workspace especial `magic`**, que no estaba roto pero parecía muerto: `misc.close_special_on_empty`
  lo destruye al quedarse vacío y un especial vacío que se abre no dibuja nada, sin error. Si alguien lo
  quiere de vuelta, el porqué y los dispatchers están en el comentario de `keybinds.lua`.
- **El estado va a un fichero, no a un local de Lua**: un `hyprctl reload` (AGS dispara uno al tocar
  `absorberSuperSinAtajo`, entre otros) borraría el ancla sin que se note hasta que el atajo no fuera a
  ninguna parte. Vive en `$XDG_RUNTIME_DIR/gigishell-ancla-escritorio` (tmpfs): **por sesión**. En
  `~/.config` sobreviviría a un reinicio y saltarías a un escritorio de ayer. AGS lo lee (solo lectura, `ags/servicios/escritorios/ancla.ts`) para pintar un punto bajo el número del escritorio ancla en la barra: si cambias el formato del fichero, cambia también su `interpretar`.
- **Fail-open hacia «el atajo no hace nada»**: todo en `pcall`; fichero ilegible, contenido a medias o API
  con `nil` degradan a «no hay ancla». Saltar a un escritorio cualquiera por leer mal un número movería al
  usuario sin pedirlo. Un id `<= 0` cuenta como ninguno; los especiales quedan fuera (como en
  `limite-ventanas.lua` y `compactar.lua`).
- **Cada gesto avisa en pantalla** (`util.notificar`, 2 s): anclar es invisible por definición y callar
  reproduce el fallo del scratchpad («pulso y no sé si pasó algo»). `opts.crudo` quita el prefijo
  `[GiGiShell Lua]`, que existe para distinguir un fallo del config de un aviso ajeno y en una confirmación
  rutinaria se lee como error; los avisos de fallo conservan el prefijo.
