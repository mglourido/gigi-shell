import { test } from "node:test"
import assert from "node:assert/strict"
import { parsearFormatos, resolucionMaxima } from "../../../../ags/servicios/camara/formatosDatos.ts"

// Formato de `v4l2-ctl --list-formats-ext`.
const FORMATOS = `ioctl: VIDIOC_ENUM_FMT
	Type: Video Capture

	[0]: 'YUYV' (YUYV 4:2:2)
		Size: Discrete 640x480
			Interval: Discrete 0.033s (30.000 fps)
		Size: Discrete 1280x720
			Interval: Discrete 0.100s (10.000 fps)
		Size: Discrete 640x480
	[1]: 'MJPG' (Motion-JPEG, compressed)
		Size: Discrete 1920x1080
`

test("formatos: sin repetidos, de mayor a menor y sin el «compressed»", () => {
  const f = parsearFormatos(FORMATOS)
  assert.deepEqual(f, [
    { codigo: "YUYV", descripcion: "YUYV 4:2:2", resoluciones: ["1280x720", "640x480"] },
    { codigo: "MJPG", descripcion: "Motion-JPEG", resoluciones: ["1920x1080"] },
  ])
  assert.equal(resolucionMaxima(f), "1920x1080")
  assert.equal(resolucionMaxima([]), null)
  assert.deepEqual(parsearFormatos("basura\n\t\tSize: Discrete 10x10\n"), [])
})

test("un FourCC con espacio o sufijo no regala sus resoluciones al formato anterior", () => {
  const f = parsearFormatos(`${FORMATOS}	[2]: 'Y16 ' (16-bit Greyscale)
		Size: Discrete 320x240
	[3]: 'AR15-BE' (15-bit ARGB 1-5-5-5 BE)
		Size: Discrete 160x120
`)
  assert.deepEqual(f.map((x) => [x.codigo, x.resoluciones.join(",")]), [
    ["YUYV", "1280x720,640x480"], ["MJPG", "1920x1080"], ["Y16", "320x240"], ["AR15-BE", "160x120"],
  ])
})
