#version 300 es
// Un triángulo que cubre la pantalla, sin búfer de vértices. `uv` con origen ARRIBA a la
// izquierda, igual que las filas de las texturas subidas (fila 0 = arriba de la imagen).
out vec2 uv;
void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    uv = vec2(p.x, 1.0 - p.y);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
