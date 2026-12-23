# Avisos de Steam sin acumularse (`gigishell/avisos-steam.lua`)

Los avisos de amigos («X está jugando a…») son ventanas X11 normales con título `notificationtoasts_*`, no
notificaciones: no pasan por AGS y el límite hay que ponerlo en el compositor. Issues #388 y #389.

- **Clic central sobre un aviso**: lo cierra y durante 10 s no sale ninguno más. Otro clic reinicia la cuenta.
- **Máximo dos a la vez**: el tercero no sale.
- **Relevo**: al aparecer el segundo, al primero le quedan 3 s como mucho. Si cualquiera de los dos se cierra
  antes, el timer se cancela; una pareja nueva empieza de cero.
- **Lo bloqueado se pierde**: no hay cola, no reaparece al acabar el silencio.

## Decisiones

- **Un aviso bloqueado se cierra y además nace en `special:avisos-steam`**, un escritorio que nadie muestra.
  `window.close` solo es una petición (`WM_DELETE_WINDOW`) que Steam atiende cuando quiere: sin la regla
  `steam-avisos-bloqueados` se vería un destello. **Nunca `window.kill`**: mata el proceso, o sea Steam entero.
- **La regla usa `workspace` porque solo se aplica al abrir**, así que encenderla (`set_enabled`) no toca los
  avisos ya visibles; `opacity` es dinámica y los ocultaría. **`move` fuera de la pantalla no funciona**:
  Hyprland recorta la posición al monitor y `-20000 -20000` acaba en `0,0`, a la vista (medido en 0.57.2).
- **El bind de `mouse:274` es `non_consuming`** (`keybinds.lua`): el clic sigue llegando a la ventana. Sin eso,
  la rueda dejaría de pegar y de abrir enlaces en todo el escritorio.
- **`hyprctl reload` vacía la lista**: los avisos abiertos en ese momento no cuentan ni se cierran con la
  rueda; duran segundos.
