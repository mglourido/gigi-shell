#version 300 es
// Las dos transiciones, portadas de pocket-dots (shaders/wallfx.frag). Este shader no sabe CUÁNDO
// cambia un píxel: lo dicen los mapas (mapa.rs para el contagio, perfil.py para el perfil). Todo
// efecto extra vale 0 en t = 0 y t = 1, así que el relevo con awww no se ve.
//
//   CONTAGIO (modo 0), cualquier fondo: colonias que se comen el fondo viejo; cada celda recién
//   cambiada arde un instante en la brasa, un brillo fino acompaña al frente y salta alguna chispa.
//
//   PERFIL (modo 1), un fondo con personaje: el fondo viejo se aparta un poco, una línea fina en
//   la tinta traza el contorno del personaje (dos plumas desde arriba), el personaje se rellena
//   desde ese contorno y el resto del mundo sale de él.
//
// `viejo` y `nuevo` ya vienen recortados a la salida (imagenes::cubrir); los mapas del perfil
// viven en el espacio de la imagen nueva entera, de ahí `recorte`.
precision highp float;

in vec2 uv;
out vec4 color;

uniform sampler2D viejo;
uniform sampler2D nuevo;
uniform highp sampler2D mapa;   // contagio: R32F, sin filtrar · perfil: campo RGB8, filtrado
uniform sampler2D liso;         // contagio: R16F, filtrado · perfil: línea RGB8
uniform int modo;
uniform vec2 tamMapa;           // texels de `mapa` (y de `liso` en perfil)
uniform vec2 pantalla;          // px físicos de la salida
uniform vec4 recorte;           // uv de mapa = xy + uv de pantalla · zw
uniform float t;
uniform float fade;
uniform float glow;
uniform float semilla;
uniform vec3 brasa;
uniform vec3 tinta;

const float PI = 3.14159265;
const float VIDA = 0.05;        // cuánto arde una celda recién cambiada, en área
const float CELDA = 4.0;        // px de las celdas del perfil, las mismas que las del contagio
const float SD_RANGO = 16.0;    // campo.B abarca ±SD_RANGO px de mapa (perfil.py)
const float GROSOR = 2.0;       // px físicos de la línea (1,5 lógicos en pocket-dots)

float escena(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + semilla * 13.17) * 43758.5453); }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

// ───────────────────────────── contagio ─────────────────────────────

float llegada(vec2 c) {
    ivec2 i = ivec2(clamp(c, vec2(0.0), tamMapa - 1.0));
    return texelFetch(mapa, i, 0).r;
}

vec3 contagio() {
    float energia = sin(PI * t);
    float T = escena(t) * (1.0 + VIDA + 0.01) - 0.01;
    float s = texture(liso, uv).r;
    vec2 celda = floor(uv * tamMapa);
    float a = llegada(celda);
    float chispa = hash(celda);
    vec3 caliente = mix(brasa, vec3(1.0), 0.18);
    vec3 c;
    if (a > T) {
        c = texture(viejo, uv).rgb;
        // una chispa: una celda suelta justo delante del frente se enciende un instante
        float delante = a - T;
        if (chispa > 0.985 && delante < 0.02)
            c = mix(c, caliente, (1.0 - delante / 0.02) * 0.8 * glow * step(0.0, T));
    } else {
        // el fondo nuevo se asienta desde un poco más cerca
        float z = 1.0 + 0.025 * (1.0 - escena(t));
        c = texture(nuevo, 0.5 + (uv - 0.5) / z).rgb;
        bool borde = max(max(llegada(celda + vec2(1.0, 0.0)), llegada(celda - vec2(1.0, 0.0))),
                         max(llegada(celda + vec2(0.0, 1.0)), llegada(celda - vec2(0.0, 1.0)))) > T;
        float vida = clamp((T - a) / VIDA, 0.0, 1.0);
        float arde = (1.0 - vida) * (1.0 - vida) * (borde ? 1.0 : 0.55);
        c = mix(c, caliente, arde * (0.55 + 0.45 * chispa) * 0.85 * glow);
    }
    // el brillo fino que acompaña al frente, a los dos lados
    return c + brasa * 0.22 * glow * energia * exp(-abs(s - T) / 0.006);
}

// ───────────────────────────── perfil ─────────────────────────────

vec2 camara(vec2 p, float z) { return 0.5 + (p - 0.5) / z; }
vec2 enMapa(vec2 p, float z) { return recorte.xy + camara(p, z) * recorte.zw; }

// Superficie de 16 bits en G (alto) y B (bajo) de `liso`, interpolada a mano: el filtro bilineal
// mezclaría los dos bytes por separado.
float s16(vec2 texel) {
    vec4 f = texelFetch(liso, ivec2(clamp(texel, vec2(0.0), tamMapa - 1.0)), 0);
    return (floor(f.g * 255.0 + 0.5) * 256.0 + floor(f.b * 255.0 + 0.5)) / 65535.0;
}
float superficie(vec2 tuv) {
    vec2 p = tuv * tamMapa - 0.5;
    vec2 i = floor(p), f = p - i;
    return mix(mix(s16(i), s16(i + vec2(1.0, 0.0)), f.x),
               mix(s16(i + vec2(0.0, 1.0)), s16(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec3 perfil() {
    // Dos cámaras, apenas: el personaje se asienta desde un poco más cerca que su fondo.
    float zPj = 1.0 + 0.03 * (1.0 - escena(t));
    float zFondo = 1.0 + 0.015 * (1.0 - escena(t));
    vec4 f = texture(mapa, enMapa(uv, zPj));
    float sdPx = (f.b * 2.0 - 1.0) * SD_RANGO * pantalla.x * zPj / (tamMapa.x * recorte.z);
    // Fuera de cualquier rama: las derivadas no están definidas en flujo divergente.
    float ancho = max(fwidth(sdPx), 1e-3);
    float dentro = clamp(0.5 - sdPx / ancho, 0.0, 1.0);

    // El fondo viejo se aparta un poco: un quinto más oscuro, un cuarto más gris.
    float atras = escena(t / 0.18);
    vec3 esc = texture(viejo, uv).rgb;
    esc = mix(esc, vec3(luma(esc)), 0.25 * atras) * (1.0 - 0.2 * atras);

    // Celdas de 4 px: cada una decide por su centro; la silueta en sí sigue lisa.
    vec2 rejilla = pantalla / CELDA;
    vec2 cuv = (floor(uv * rejilla) + 0.5) / rejilla;

    // El personaje se rellena desde su contorno (cuando la línea está casi trazada)...
    float Td = escena((t - 0.32) / 0.32) * 1.02 - 0.01;
    vec3 cDentro = texture(mapa, enMapa(cuv, zPj)).g <= Td ? texture(nuevo, camara(uv, zPj)).rgb : esc;
    // ...y luego el mundo sale de él.
    float Tf = escena((t - 0.45) / 0.50) * 1.02 - 0.01;
    vec3 cFuera = superficie(enMapa(cuv, zFondo)) <= Tf ? texture(nuevo, camara(uv, zFondo)).rgb : esc;
    vec3 c = mix(cFuera, cDentro, dentro);

    // La línea: fina y tranquila, en la tinta; se va cuando el personaje ya está.
    float trazo = escena((t - 0.02) / 0.33);
    float lp = texture(liso, enMapa(uv, zPj)).r;
    float apaga = 1.0 - escena((t - 0.45) / 0.25);
    float nucleo = clamp(0.5 - (abs(sdPx) - GROSOR * 0.5) / ancho, 0.0, 1.0);
    if (lp > 0.0 && lp <= trazo && apaga > 0.0)
        c = mix(c, tinta, nucleo * 0.75 * apaga);
    return c;
}

void main() {
    vec3 c = clamp(modo == 1 ? perfil() : contagio(), 0.0, 1.0);
    // Wayland espera alfa premultiplicado.
    color = vec4(c * fade, fade);
}
