# Características de GiGiShell

Para empezar a usar los paneles y funciones del shell, consulta la [guía de uso de AGS](ags/README.md).

```
GiGiShell
├── Barra
│   ├── Escritorios con miniatura en vivo (binario Rust)
│   ├── Widget de Spotify con ondas reactivas (opcional: cuenta + cava)
│   ├── Bandeja del sistema
│   ├── Indicadores: batería, RAM, temperatura, disco, red, Bluetooth, audio, micrófono
│   ├── Indicadores: actualizaciones, USB, cámara, grabación/captura de pantalla, gestos, alarma
│   ├── Menú del logo Arch
│   └── Mantener despierto (Wake up), con opción de bloquear el apagado del equipo
├── Orion (lanzador)
│   ├── Se abre con SUPER+ALT+ESPACIO o, sin teclado, con el botón «Abrir» de Ajustes > Orion
│   ├── Buscador avanzado de apps y ejecutables
│   ├── Explorador de rutas: listar, autocompletar, renombrar, mandar a la papelera
│   ├── Favoritos, historial y apps en juego
│   ├── Sonando: controles, volumen de la app y dónde suena (Este PC, móvil, altavoz…)
│   ├── Navegador de atajos (lee el Lua en vivo)
│   ├── Cambiador de temas y fondos (franjas horarias, grupos)
│   ├── Desinstalar apps
│   └── Estadísticas del sistema (CPU, RAM, GPU integrada y dedicada en uso)
├── Buscador rápido de apps (Rofi)
├── Panel de emojis
├── Portapapeles con historial y miniaturas
├── Ajustes rápidos: Wi-Fi y Ethernet, Bluetooth, audio, pantalla, cámara
├── Notificaciones (muy avanzadas)
│   ├── Panel agrupado + historial
│   ├── Motor de reglas: coincidir, reescribir, silenciar
│   ├── Popups, sonidos y duración por app
│   ├── No molestar automático
│   ├── Skin propio para avisos del sistema
│   └── Respaldo con AGS caído (binario Rust)
├── Calendario
│   ├── Eventos con avisos
│   ├── Google Calendar (opcional)
│   ├── Alarmas
│   ├── Temporizador
│   └── Cronómetro
├── OSD de volumen, brillo y micrófono
├── Punto dulce por altavoz y micrófono: marca del volumen óptimo (clic derecho en su barra) y botón para volver a él
├── Menú de energía + cuenta atrás
├── Vista de escritorios (SUPER+Tab)
├── Fondos
│   ├── Franjas horarias y grupos programados
│   ├── Fondos de vídeo en bucle (mp4, webm, gif…, con mpvpaper)
│   ├── Acento adaptativo al fondo
│   ├── Ficha de cada fondo en Orion: quitarle el énfasis o elegir sus colores
│   ├── Corrección de imagen por fondo (brillo, contraste, saturación, gamma, tono, temperatura, desenfoque)
│   ├── Velocidad, tope de fps y volumen por vídeo
│   ├── Transición «contagio» (binario Rust)
│   └── Transición «perfil» con IA de recorte BiRefNet (opcional, ~7,5 GB de RAM al prepararla), con cola de preparación y aviso al terminar
├── Ajustes
│   ├── Cuenta: foto de perfil, inicio de sesión automático
│   ├── Idioma, región, fecha y hora, ubicación
│   ├── Pantalla: resolución, Hz, escala, VRR, fps máximos de animaciones (normal / jugando), luz nocturna, horarios, modos de luz y brillo (se activan en Quick Settings)
│   ├── Inactividad: apagar pantalla, bloquear, suspender, hibernar
│   ├── Personalización: diseño, comportamiento (incluye vincular Spotify y el tope de reservas de memoria del shell), acento, daltonismo
│   ├── Desplazamiento suave con la rueda, activado por defecto y configurable en Diseño → Apariencia
│   ├── Wallpapers
│   ├── Ratón, touchpad y teclado (incluye F1–F12 como teclas de función en teclados hid_apple, y teclado virtual con botón en la barra)
│   ├── Impresoras
│   ├── Cámara (opcional) y modo gestos (opcional)
│   ├── Energía: perfiles TLP, modo ahorro, hibernación, tapa, botón de encendido
│   ├── Juegos: optimización del shell, congelar tareas de fondo
│   ├── Orion
│   ├── Portapapeles
│   ├── Apps al inicio
│   ├── Apps predeterminadas
│   ├── Almacenamiento y liberar espacio (limpieza avanzada, autolimpieza)
│   ├── Notificaciones
│   ├── Seguridad
│   │   ├── Vigilancia de eventos
│   │   ├── Escaneos y firmas de antivirus
│   │   └── Protección de archivos (opcional, apagada de fábrica)
│   ├── Ficheros de ajustes editados a mano: con errores no se pisan (aviso); ilegibles, van a copias de seguridad
│   ├── Actualizaciones: búsqueda manual de paquetes (pacman, AUR) y de GiGiShell, y actualizar todo, por origen o solo lo importante
│   ├── Supervisión y sistema
│   ├── Rutas de configuración por servicio (KDE, MIME, udev, módulos, logind, SDDM y sudo), las mismas del instalador
│   └── Atajos de teclado
├── Seguridad
│   ├── Monitor de eventos (binario Rust)
│   ├── Antivirus ClamAV (análisis en curso con cancelación, archivos sin analizar, historial de amenazas, actualizar o borrar firmas, borrar la caché del escáner)
│   ├── Escáner de Descargas
│   ├── Consulta a VirusTotal por huella antes que ClamAV (opcional, con clave gratuita; nunca sube archivos)
│   ├── Aviso al lanzar desde Orion o rofi algo marcado como amenaza
│   ├── Lanzador aislado (Firejail)
│   ├── Protección de archivos (BPF LSM, opcional)
│   ├── Diálogo de contraseña de root (polkit)
│   └── Bloqueo de pantalla (hyprlock)
├── USB seguro
│   ├── Regla udev contra copias a medias
│   ├── Avisos de conexión sin duplicados
│   ├── Expulsar y reparar
│   └── Autoreparación del sistema de archivos
├── Energía
│   ├── Perfiles TLP conmutables
│   ├── Modo ahorro
│   ├── Suspensión e hibernación
│   ├── Tapa del portátil
│   └── Congelar tareas al jugar
├── Ventanas
│   ├── Reparto inteligente
│   ├── Tope por escritorio
│   ├── Anclaje al escritorio de origen
│   ├── Traer la ventana de una app ya abierta al relanzarla
│   ├── Escritorio ancla (con su punto bajo el número en la barra)
│   ├── Steam single-instance
│   ├── Avisos de Steam: máximo dos a la vez; clic central los cierra y silencia 10 s
│   └── Detección de juegos
├── Captura y grabación de pantalla (aviso con «Abrir ubicación»: el gestor de archivos con el archivo seleccionado)
├── Brillo (respaldo Rust con AGS caído)
├── Comprobación de arranque
├── Prioridad de CPU opcional para el panel con Ananicy
├── Perfiles por equipo (laptop/desktop): Kitty, Firefox, GPU
├── Tema oscuro de apps KDE/Qt
└── Instalador, symlinks y preflight
```
