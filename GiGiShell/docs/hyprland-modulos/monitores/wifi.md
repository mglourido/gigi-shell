# WiFi monitor (`wifi-monitor.sh`)

Avisa de desconexión, reconexión y portal cautivo. **Una vez con interfaz es 100 % dirigido por eventos**:
bloquea en `nmcli monitor` (D-Bus de NetworkManager) y no sondea nada.

**Tres desenlaces al arrancar, y distinguirlos importa** (sale de un `exec-once` a la vez que NetworkManager):

1. `nmcli` da interfaz → vigila.
2. **No hay hardware wifi** → sale **en silencio** (sobremesa sin wifi: un popup rojo en cada login por un
   hardware inexistente enseña a ignorar los críticos). Se mira `/sys/class/net/<if>/wireless`, que publica
   el kernel y no depende de NM, así que no reintroduce la carrera.
3. **Hay antena pero NM no la publica** → reintenta 30 s (`WAIT_SECS`) y solo entonces avisa, que ahí sí es un
   problema real. Avisar de «no hay WiFi» habiéndola (perder la carrera) era mentir y dejaba la sesión sin
   monitor.

- **`Connectivity is now 'X'` refleja la conectividad primaria de NM, no la de la wifi**: con cable y wifi a
  la vez el evento puede venir del cable, así que ante cualquier cambio se reconsulta por interfaz
  (`IP4-CONNECTIVITY` de `$IFACE`) y solo se avisa de portal cautivo si es el de la wifi.
- **`LC_ALL=C` en la lectura de `nmcli monitor`**: sus palabras clave (`connected`/`disconnected`) son fijas
  en inglés; lo que ve el usuario sigue en español (funciones `notify_*`).
- Si `nmcli monitor` muere (NM se reinicia), el bucle exterior lo relanza.
