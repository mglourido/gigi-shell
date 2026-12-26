#!/usr/bin/env bash
# Setup único: obtiene un refresh_token de Spotify y lo guarda en texto plano en
# ~/.config/gigishell/spotify-creds.json (chmod 600). Específico del escritorio ags.
# Se usa desde Ajustes > Comportamiento > Spotify o, a mano, desde un terminal.
set -euo pipefail

REDIRECT="http://127.0.0.1:8888/callback"
# Los dos scopes de playback son para llevar la reproducción a este equipo desde el
# widget de la barra (Spotify Connect): leer los dispositivos y activar este. Si
# cambias esta lista hay que volver a ejecutar este script: el refresh_token guardado
# conserva para siempre los scopes con los que se emitió.
SCOPES="user-library-read user-library-modify user-read-playback-state user-modify-playback-state"
CREDS_FILE="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/spotify-creds.json"
CALLBACK_PID=""
TMP_RESULT=""
TMP_CREDS=""

limpiar_temporales() {
  if [[ -n "$CALLBACK_PID" ]]; then
    kill "$CALLBACK_PID" 2>/dev/null || true
    wait "$CALLBACK_PID" 2>/dev/null || true
  fi
  [[ -z "$TMP_RESULT" ]] || rm -f -- "$TMP_RESULT"
  [[ -z "$TMP_CREDS" ]] || rm -f -- "$TMP_CREDS"
}
trap limpiar_temporales EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

command -v python3 >/dev/null || { echo "Falta python3"; exit 1; }
command -v curl >/dev/null || { echo "Falta curl"; exit 1; }

# Ajustes > Comportamiento > Spotify (`servicios/spotify/vinculacion.ts`) lanza este script
# con las dos variables puestas. Van por ENTORNO y nunca por argumentos: el secret se
# vería en `ps`. Sin ellas (uso desde terminal) se piden por teclado.
if [[ -n "${SPOTIFY_CLIENT_ID:-}" && -n "${SPOTIFY_CLIENT_SECRET:-}" ]]; then
  CLIENT_ID="$SPOTIFY_CLIENT_ID"
  CLIENT_SECRET="$SPOTIFY_CLIENT_SECRET"
else
  echo "Crea una app en https://developer.spotify.com/dashboard"
  echo "y añade EXACTAMENTE este Redirect URI: ${REDIRECT}"
  echo
  read -rp "Spotify Client ID: " CLIENT_ID
  read -rsp "Spotify Client Secret: " CLIENT_SECRET; echo
fi

enc() { python3 -c 'import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"; }

AUTH_URL="https://accounts.spotify.com/authorize?client_id=${CLIENT_ID}&response_type=code&redirect_uri=$(enc "$REDIRECT")&scope=$(enc "$SCOPES")"

echo "Esperando la autorización de Spotify (máximo 5 minutos)…"
TMP_RESULT=$(mktemp)
python3 - <<'PY' > "$TMP_RESULT" &
import http.server, json, urllib.parse
resultado = {"code": "", "error": ""}
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        resultado["code"] = q.get("code", [""])[0]
        resultado["error"] = q.get("error", [""])[0]
        correcto = bool(resultado["code"])
        self.send_response(200); self.end_headers()
        mensaje = ("Listo. Puedes cerrar esta pestana." if correcto
                   else "Autorizacion cancelada o fallida. Puedes cerrar esta pestana.")
        self.wfile.write(mensaje.encode())
    def log_message(self, *a): pass
servidor = http.server.HTTPServer(("127.0.0.1", 8888), H)
servidor.timeout = 300
# handle_request() devuelve None siempre: el plazo agotado se sabe por handle_timeout.
servidor.handle_timeout = lambda: resultado.update(error="timeout")
servidor.handle_request()
print(json.dumps(resultado))
PY
CALLBACK_PID=$!

echo "Abriendo el navegador para autorizar…"
xdg-open "$AUTH_URL" >/dev/null 2>&1 || echo "Abre manualmente: $AUTH_URL"
if ! wait "$CALLBACK_PID"; then
  echo "Falló el servidor local de autorización de Spotify." >&2
  exit 1
fi
CALLBACK_PID=""
RESULTADO=$(cat "$TMP_RESULT")

CODE=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1]).get("code", ""))' "$RESULTADO")
ERROR=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1]).get("error", ""))' "$RESULTADO")

if [[ -z "$CODE" ]]; then
  if [[ "$ERROR" == "timeout" ]]; then
    echo "La autorización de Spotify agotó el tiempo de espera (5 minutos)." >&2
  elif [[ -n "$ERROR" ]]; then
    echo "La autorización de Spotify fue cancelada o rechazada ($ERROR)." >&2
  else
    echo "Spotify no devolvió un código de autorización." >&2
  fi
  exit 1
fi

echo "Autorización recibida; solicitando el token…"

# El secreto entra por la entrada estándar: como argumento lo vería cualquiera con `ps`.
if ! RESP=$(printf '%s' "$CLIENT_SECRET" | curl -sS --connect-timeout 10 --max-time 30 \
  -X POST https://accounts.spotify.com/api/token \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=authorization_code" \
  -d "code=${CODE}" \
  -d "redirect_uri=${REDIRECT}" \
  -d "client_id=${CLIENT_ID}" \
  --data-urlencode "client_secret@-" 2>/dev/null); then
  echo "Falló la conexión con Spotify o agotó el tiempo de espera; no se guardaron credenciales." >&2
  exit 1
fi

TOKEN_DATA=$(printf '%s' "$RESP" | python3 -c '
import json,sys
try:
    datos = json.load(sys.stdin)
except (json.JSONDecodeError, ValueError):
    datos = {}
if not isinstance(datos, dict):
    datos = {}
print(json.dumps({"refresh_token": datos.get("refresh_token", ""),
                  "error": datos.get("error", "")}))')
# Los tokens y el secreto van a python por la entrada o el entorno, no como argumentos.
REFRESH=$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("refresh_token", ""))' <<<"$TOKEN_DATA")
if [[ -z "$REFRESH" ]]; then
  ERROR=$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("error", ""))' <<<"$TOKEN_DATA")
  if [[ -n "$ERROR" ]]; then
    echo "Spotify rechazó el canje del código ($ERROR); no se obtuvo refresh_token." >&2
  else
    echo "Spotify no devolvió refresh_token; no se guardaron credenciales." >&2
  fi
  exit 1
fi

JSON=$(CID="$CLIENT_ID" SECRETO="$CLIENT_SECRET" REFRESCO="$REFRESH" python3 -c 'import json,os; e=os.environ; print(json.dumps({"client_id":e["CID"],"client_secret":e["SECRETO"],"refresh_token":e["REFRESCO"]}))')

umask 077
mkdir -p "$(dirname "$CREDS_FILE")"
TMP_CREDS=$(mktemp "${CREDS_FILE}.XXXXXX")
printf '%s\n' "$JSON" > "$TMP_CREDS"
chmod 600 "$TMP_CREDS"
mv -f -- "$TMP_CREDS" "$CREDS_FILE"
echo "Credenciales guardadas en ${CREDS_FILE} (texto plano, chmod 600)."
