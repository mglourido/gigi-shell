-- Perfil para una GPU AMD de sobremesa; no fuerza variables de driver que Mesa resuelve.
-- Elección de perfil por equipo: docs/SETUP.md#perfil-de-gpu.

hl.config({
  cursor = {
    -- amdgpu admite el cursor por hardware: evita recomponer por mover el ratón.
    no_hardware_cursors = false,
  },
})
