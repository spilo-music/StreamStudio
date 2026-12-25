import {
  defaultEffects,
  CameraKind,
  DisplayKind,
  MovieKind,
  ImageKind,
  TextKind,
  ColorKind,
  layerRect,
  type Layer
} from './SceneCollection'

function bitmap(layer: Layer) {
  if (layer.kind === ImageKind) return layer.value
  const canvas = document.createElement('canvas')
  canvas.width = 672
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Cannot create bitmap')
  if (layer.kind === ColorKind) {
    ctx.fillStyle = layer.value
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  } else {
    ctx.fillStyle = 'white'
    ctx.shadowColor = 'black'
    ctx.shadowBlur = 6
    ctx.font = 'bold 44px sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText(layer.value, 8, 48, 656)
  }
  return canvas.toDataURL()
}

export function sceneLayers(scene: { layers: Layer[]; title: string }) {
  const visible = scene.layers.filter((l) => l.visible)
  if (scene.title && !scene.layers.some((l) => l.kind === TextKind))
    visible.unshift({ name: '', kind: TextKind, visible: true, locked: true, value: scene.title })
  return visible.map((l) => {
    const kind =
      l.kind === CameraKind
        ? 'Camera'
        : l.kind === MovieKind
          ? 'Movie'
          : [ImageKind, ColorKind, TextKind].includes(l.kind)
            ? 'Bitmap'
            : 'Screen'
    if (l.kind === DisplayKind && !l.value)
      throw new Error('Select a display in the source scene for ' + l.name)
    if (!l.value && [CameraKind, MovieKind, ImageKind].includes(l.kind))
      throw new Error('Open Properties and choose a source for ' + l.name)
    return {
      name: l.name,
      rect: layerRect(l),
      effects: { ...defaultEffects, ...l.effects },
      ...(kind === 'Movie' ? { gain: (l.volume ?? 100) / 100 } : {}),
      kind,
      value: kind === 'Bitmap' ? bitmap(l) : l.value
    }
  })
}
