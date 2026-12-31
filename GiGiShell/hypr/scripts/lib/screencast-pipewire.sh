# shellcheck shell=bash

# Screencasts del portal. Un cast activo = nodo PipeWire Video/Source creado por
# xdg-desktop-portal-* que esté `running` O tenga un link `active` hacia un
# consumidor. Exigir actividad es importante: Discord/Electron puede dejar un
# nodo `idle` huérfano al cerrar la sesión y su mera existencia no significa que
# siga capturando. Se excluyen las cámaras (v4l2/libcamera) para que la webcam no
# encienda el icono. Cuando se puede, se resuelve la app consumidora siguiendo el
# link hasta su nodo Stream/Input/Video; si no, la etiqueta cae a "Pantalla".
# Patrones fijados con datos reales en la Task 1 (Discord compartiendo):
#   nodo del portal   -> media.class=Video/Source, node.name="xdg-desktop-portal-hyprland"
#   webcam (a excluir)-> media.class=Video/Source, node.name="v4l2_input.*"
#   consumidor        -> media.class=Stream/Input/Video, node.name="Discord"
#                        (application.name viene VACÍO: el nombre está en node.name)
#   enlace            -> link.output.node=<portal> / link.input.node=<consumidor>, NÚMEROS
fuentes_portal() {
    pw-dump 2>/dev/null | jq -r '
      ([ .[]
         | select(.type == "PipeWire:Interface:Node")
         | (.info.props // {}) as $props
         | select(($props["media.class"] // "") == "Video/Source")
         | select((($props["node.name"] // "") | test("^v4l2_|^libcamera"; "i")) | not)
         | select(($props["node.name"] // "") | test("xdg-desktop-portal|xdpw"; "i"))
         | { id: ($props["object.id"] // empty),
             running: ((.info.state // "") == "running") } ]) as $sources
      | ($sources | map(.id)) as $source_ids
      | if ($sources | length) == 0 then empty else
          # id del nodo consumidor -> nombre a mostrar
          ([ .[]
             | select(.type == "PipeWire:Interface:Node")
             | (.info.props // {}) as $props
             | select(($props["media.class"] // "") | test("Stream/Input/Video"))
             | { key: (($props["object.id"] // 0) | tostring),
                 value: ([$props["application.name"], $props["node.name"], $props["application.process.binary"]]
                         | map(select(type == "string" and length > 0))
                         | .[0] // "Pantalla") } ]
           | from_entries) as $consumers
          | ([ .[]
               | select(.type == "PipeWire:Interface:Link")
               | select((.info.state // "") == "active")
               | (.info.props // {}) as $props
               | select(($source_ids | index($props["link.output.node"])) != null)
               | ($consumers[($props["link.input.node"] | tostring)] // "Pantalla") ]
             | unique) as $apps
          | (if ($apps | length) > 0 then $apps
             elif ($sources | any(.running)) then ["Pantalla"]
             else [] end)
          | .[]
          | "share\t" + .
        end'
}

# ── Eventos relevantes de PipeWire ───────────────────────────────────────────
# `pw-mon -p` separa cada evento con una línea vacía. awk conserva los ids de los
# nodos de screencast y sus links para reconocer también eventos parciales y
# eliminaciones, que ya no traen todas las propiedades. Solo emite una señal por
# cambio de ese subgrafo; volumen, micrófono y el resto del audio se ignoran.
eventos_video_pipewire() {
    LC_ALL=C pw-mon -N -a -p 2>/dev/null | awk '
      BEGIN { RS = ""; ORS = "" }

      function object_id(block, lines, count, i, line) {
        count = split(block, lines, "\n")
        for (i = 1; i <= count; i++) {
          line = lines[i]
          if (line ~ /^[[:space:]]*id:[[:space:]]*[0-9]+/) {
            sub(/^[[:space:]]*id:[[:space:]]*/, "", line)
            sub(/[^0-9].*$/, "", line)
            return line + 0
          }
        }
        return -1
      }

      function property_id(block, key, lines, count, i, line, pos, value) {
        count = split(block, lines, "\n")
        for (i = 1; i <= count; i++) {
          line = lines[i]
          pos = index(line, key " = ")
          if (pos > 0) {
            value = substr(line, pos + length(key) + 3)
            gsub(/["[:space:]]/, "", value)
            if (value ~ /^[0-9]+$/)
              return value + 0
          }
        }
        return -1
      }

      {
        block = $0
        id = object_id(block)
        is_node = block ~ /type: PipeWire:Interface:Node/
        is_link = block ~ /type: PipeWire:Interface:Link/
        is_removed = block ~ /(^|\n)removed:/

        if (is_node &&
            ((block ~ /media.class = "Stream\/Input\/Video"/) ||
             (block ~ /media.class = "Video\/Source"/ &&
              block ~ /node.name = "(xdg-desktop-portal|xdpw)/)))
          video_nodes[id] = 1

        if (is_link) {
          output_node = property_id(block, "link.output.node")
          input_node = property_id(block, "link.input.node")
          if ((output_node in video_nodes) || (input_node in video_nodes))
            video_links[id] = 1
        }

        relevant = (id in video_nodes) || (id in video_links)
        if (is_removed) {
          delete video_nodes[id]
          delete video_links[id]
        }

        if (relevant) {
          print "video\n"
          fflush()
        }
      }
    '
}
