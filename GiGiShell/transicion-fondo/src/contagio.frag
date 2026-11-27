#version 300 es
// Contagio, portado de pocket-dots (shaders/wallfx.frag, modo 0). Este shader no sabe CUÁNDO
// cambia un píxel: lo dice el mapa (mapa.rs). Todo efecto extra va multiplicado por sin(πt) o
// condicionado a T, así que vale 0 en t = 0 y t = 1: el relevo con awww no se ve.
precision highp float;

in vec2 uv;
out vec4 color;

uniform sampler2D viejo;
uniform sampler2D nuevo;
uniform highp sampler2D mapa;   // R32F, celda a celda, sin filtrar
uniform sampler2D liso;         // R16F, filtrado: el brillo del frente
uniform vec2 celdas;
uniform float t;
uniform float fade;
uniform float glow;
uniform float semilla;
uniform vec3 brasa;

const float PI = 3.14159265;
const float VIDA = 0.05;        // cuánto arde una celda recién cambiada, en área

float escena(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + semilla * 13.17) * 43758.5453); }
float llegada(vec2 c) {
    ivec2 i = ivec2(clamp(c, vec2(0.0), celdas - 1.0));
    return texelFetch(mapa, i, 0).r;
}

void main() {
    float energia = sin(PI * t);
    float T = escena(t) * (1.0 + VIDA + 0.01) - 0.01;
    float s = texture(liso, uv).r;
    vec2 celda = floor(uv * celdas);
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
    c += brasa * 0.22 * glow * energia * exp(-abs(s - T) / 0.006);
    c = clamp(c, 0.0, 1.0);
    // Wayland espera alfa premultiplicado.
    color = vec4(c * fade, fade);
}
