<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  clampToView,
  clipSegment,
  computeViewport,
  containsPoint,
  HandleNames,
  keepInside,
  resizeRotated,
  rotatePoint,
  rotatedBounds,
  toCanvas,
  toScreen
} from '@Renderer/Services/PreviewGeometry'
import type { HandleName, Rect } from '@Renderer/Services/PreviewGeometry'
import { snapMove, snapResize } from '@Renderer/Services/SnapGuides'
import type { Guide } from '@Renderer/Services/SnapGuides'
import { useSourceStore } from '@Renderer/Stores/SourceStore'

const props = defineProps<{ fit: boolean; profile?: { width: number; height: number } }>()

interface DragState {
  name: string
  handle: HandleName | null
  startClientX: number
  startClientY: number
  rotation: number
  startRect: Rect
}

const sources = useSourceStore()
const { layout, entries, selectedName, canvasWidth, canvasHeight } = storeToRefs(sources)

const root = ref<HTMLDivElement | null>(null)
const size = ref({ width: 0, height: 0 })
const hovering = ref(false)
const guides = ref<Guide[]>([])
const readout = ref('')
let observer: ResizeObserver | null = null
let drag: DragState | null = null
let pendingRect: Rect | null = null
let pendingName = ''
let sending = false
let poll: ReturnType<typeof setInterval> | null = null
let measureFrame = 0

const viewport = computed(() => {
  const { width, height } = props.profile ?? {
    width: canvasWidth.value,
    height: canvasHeight.value
  }
  const outer = computeViewport(size.value.width, size.value.height, width, height, props.fit)
  const inner = computeViewport(width, height, canvasWidth.value, canvasHeight.value, true)
  return {
    scale: outer.scale * inner.scale,
    offsetX: outer.offsetX + inner.offsetX * outer.scale,
    offsetY: outer.offsetY + inner.offsetY * outer.scale
  }
})

const selectedItem = computed(() => layout.value.find((item) => item.name === selectedName.value))

const editable = computed(() => {
  const item = selectedItem.value
  return item !== undefined && item.visible && !item.locked
})

const box = computed(() => {
  const item = selectedItem.value
  if (item === undefined || !item.visible) {
    return null
  }
  return toScreen(viewport.value, item)
})

const visibleBox = computed(() => {
  const rect = box.value
  if (!rect) return null
  return selectedItem.value?.rotation
    ? { left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height }
    : clampToView(rect, size.value.width, size.value.height)
})

const boxStyle = computed(() => {
  const view = visibleBox.value
  if (view === null) {
    return {}
  }
  return {
    transform: 'rotate(' + String(selectedItem.value?.rotation ?? 0) + 'deg)',
    left: String(view.left) + 'px',
    top: String(view.top) + 'px',
    width: String(view.right - view.left) + 'px',
    height: String(view.bottom - view.top) + 'px'
  }
})

const HandleMargin = 4

const handles = computed(() => {
  const view = visibleBox.value
  if (view === null || !editable.value) {
    return []
  }
  const columns = { w: view.left, c: (view.left + view.right) / 2, e: view.right }
  const rows = { n: view.top, c: (view.top + view.bottom) / 2, s: view.bottom }
  const place: Record<HandleName, [number, number]> = {
    nw: [columns.w, rows.n],
    n: [columns.c, rows.n],
    ne: [columns.e, rows.n],
    e: [columns.e, rows.c],
    se: [columns.e, rows.s],
    s: [columns.c, rows.s],
    sw: [columns.w, rows.s],
    w: [columns.w, rows.c]
  }
  const angle = selectedItem.value?.rotation ?? 0
  const rect = box.value
  if (!rect) return []
  return HandleNames.map((name) => {
    const point = rotatePoint(rect, place[name][0], place[name][1], angle)
    return {
      name,
      x: angle ? point.x : keepInside(point.x, HandleMargin, size.value.width),
      y: angle ? point.y : keepInside(point.y, HandleMargin, size.value.height)
    }
  })
})

const GuideColors = { center: '#ff2fd6', edge: '#22d3ee', source: '#facc15' } as const

const guideLines = computed(() =>
  guides.value.flatMap((guide) => {
    const { scale, offsetX, offsetY } = viewport.value
    const vertical = guide.axis === 'x'
    const limitAlong = vertical ? size.value.height : size.value.width
    const limitAcross = vertical ? size.value.width : size.value.height
    const origin = vertical ? offsetY : offsetX
    const span = clipSegment(origin + guide.start * scale, origin + guide.end * scale, limitAlong)
    const across = (vertical ? offsetX : offsetY) + guide.position * scale
    if (span === null || across < 0 || across > limitAcross) {
      return []
    }
    const [along, farEnd] = span
    const length = farEnd - along
    return [
      {
        key: `${guide.axis}:${String(guide.position)}:${guide.kind}`,
        kind: guide.kind,
        label: guide.kind === 'center' ? 'Center' : '',
        color: GuideColors[guide.kind],
        style: vertical
          ? {
              left: `${String(Math.round(across))}px`,
              top: `${String(along)}px`,
              width: '1px',
              height: `${String(length)}px`
            }
          : {
              left: `${String(along)}px`,
              top: `${String(Math.round(across))}px`,
              width: `${String(length)}px`,
              height: '1px'
            }
      }
    ]
  })
)

const readoutStyle = computed(() => {
  const rect = box.value
  if (rect === null) {
    return {}
  }
  const below = rect.y + rect.height + 8
  const top = below + 20 > size.value.height ? Math.max(rect.y - 26, 2) : below
  return {
    left: `${String(Math.min(Math.max(rect.x, 2), Math.max(size.value.width - 150, 2)))}px`,
    top: `${String(top)}px`
  }
})

const lockedBox = computed(() => selectedItem.value?.locked === true)

const cursorClass = computed(() => (hovering.value ? 'cursor-move' : 'cursor-default'))

const handleCursor: Record<HandleName, string> = {
  nw: 'cursor-nwse-resize',
  n: 'cursor-ns-resize',
  ne: 'cursor-nesw-resize',
  e: 'cursor-ew-resize',
  se: 'cursor-nwse-resize',
  s: 'cursor-ns-resize',
  sw: 'cursor-nesw-resize',
  w: 'cursor-ew-resize'
}

function measure(): void {
  const element = root.value
  if (element === null) {
    return
  }
  const width = element.clientWidth
  const height = element.clientHeight
  if (width !== size.value.width || height !== size.value.height) {
    size.value = { width, height }
  }
}

function scheduleMeasure(): void {
  if (measureFrame !== 0) {
    return
  }
  measureFrame = requestAnimationFrame(() => {
    measureFrame = 0
    measure()
  })
}

function pointToCanvas(event: PointerEvent): { x: number; y: number } {
  const bounds = root.value?.getBoundingClientRect()
  return toCanvas(
    viewport.value,
    event.clientX - (bounds?.left ?? 0),
    event.clientY - (bounds?.top ?? 0)
  )
}

function hitTest(x: number, y: number): string | null {
  for (const entry of entries.value) {
    const item = layout.value.find((candidate) => candidate.name === entry.name)
    if (!item?.visible) continue
    const point = rotatePoint(item, x, y, -item.rotation)
    if (containsPoint(item, point.x, point.y)) {
      return item.name
    }
  }
  return null
}

async function flush(): Promise<void> {
  if (sending) {
    return
  }
  sending = true
  while (pendingRect !== null) {
    const rect = pendingRect
    const name = pendingName
    pendingRect = null
    await sources.setGeometry(name, rect)
  }
  sending = false
}

function queue(name: string, rect: Rect): void {
  sources.previewGeometry(name, rect)
  pendingName = name
  pendingRect = rect
  void flush()
}

function begin(event: PointerEvent, name: string, handle: HandleName | null, rect: Rect): void {
  drag = {
    name,
    handle,
    rotation: selectedItem.value?.rotation ?? 0,
    startClientX: event.clientX,
    startClientY: event.clientY,
    startRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  }
  root.value?.focus({ preventScroll: true })
  if (event.isTrusted) root.value?.setPointerCapture(event.pointerId)
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) {
    return
  }
  const point = pointToCanvas(event)
  const name = hitTest(point.x, point.y)
  sources.select(name, event.metaKey || event.ctrlKey)
  if (event.metaKey || event.ctrlKey) return
  if (name === null) {
    return
  }
  const item = layout.value.find((candidate) => candidate.name === name)
  if (item !== undefined && !item.locked) {
    begin(event, name, null, item)
  }
}

function onHandleDown(event: PointerEvent, handle: HandleName): void {
  const item = selectedItem.value
  if (event.button !== 0 || item === undefined || !editable.value) {
    return
  }
  event.stopPropagation()
  begin(event, item.name, handle, item)
}

function onPointerMove(event: PointerEvent): void {
  if (drag === null) {
    const point = pointToCanvas(event)
    const name = hitTest(point.x, point.y)
    const item = layout.value.find((candidate) => candidate.name === name)
    hovering.value = item !== undefined && !item.locked
    return
  }
  const scale = viewport.value.scale
  const deltaX = (event.clientX - drag.startClientX) / scale
  const deltaY = (event.clientY - drag.startClientY) / scale
  const targets = layout.value
    .filter((item) => item.visible && item.name !== drag?.name)
    .map((item) => rotatedBounds(item, item.rotation))
  if (drag.handle === null) {
    const moved = {
      ...drag.startRect,
      x: drag.startRect.x + deltaX,
      y: drag.startRect.y + deltaY
    }
    const bounds = rotatedBounds(moved, drag.rotation)
    const result = event.altKey
      ? { rect: bounds, guides: [] }
      : snapMove(bounds, targets, canvasWidth.value, canvasHeight.value, scale)
    show(
      drag.name,
      { ...moved, x: moved.x + result.rect.x - bounds.x, y: moved.y + result.rect.y - bounds.y },
      result.guides
    )
    return
  }
  const free = resizeRotated(
    drag.startRect,
    drag.handle,
    deltaX,
    deltaY,
    !event.shiftKey,
    drag.rotation
  )
  const result =
    event.altKey || drag.rotation !== 0
      ? { rect: free, guides: [] }
      : snapResize(
          free,
          drag.startRect,
          drag.handle,
          !event.shiftKey,
          targets,
          canvasWidth.value,
          canvasHeight.value,
          scale
        )
  show(drag.name, result.rect, result.guides)
}

function show(name: string, rect: Rect, found: Guide[]): void {
  guides.value = found
  readout.value = `${String(Math.round(rect.width))} × ${String(Math.round(rect.height))}  at  ${String(Math.round(rect.x))}, ${String(Math.round(rect.y))}`
  queue(name, rect)
}

function cancelDrag() {
  if (drag) queue(drag.name, drag.startRect)
  onLostCapture()
}
function key(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    cancelDrag()
    return
  }
  const item = selectedItem.value
  if (
    !item ||
    !editable.value ||
    drag ||
    !['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)
  )
    return
  event.preventDefault()
  event.stopPropagation()
  const step = event.shiftKey ? 10 : 1
  const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
  const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
  queue(item.name, {
    x: item.x + dx * step,
    y: item.y + dy * step,
    width: item.width,
    height: item.height
  })
}

function onPointerUp(event: PointerEvent): void {
  if (drag === null) {
    return
  }
  drag = null
  clearGuides()
  if (root.value?.hasPointerCapture(event.pointerId) === true) {
    root.value.releasePointerCapture(event.pointerId)
  }
}

function clearGuides(): void {
  guides.value = []
  readout.value = ''
}

function onLostCapture(): void {
  drag = null
  clearGuides()
}

function onPointerLeave(): void {
  hovering.value = false
}

onMounted(() => {
  measure()
  poll = setInterval(() => {
    if (drag === null && !sending && pendingRect === null) {
      void sources.refreshLayout()
    }
  }, 500)
  observer = new ResizeObserver(scheduleMeasure)
  if (root.value !== null) {
    observer.observe(root.value)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  if (measureFrame !== 0) {
    cancelAnimationFrame(measureFrame)
  }
  if (poll !== null) {
    clearInterval(poll)
  }
})
</script>

<template>
  <div
    ref="root"
    class="absolute inset-0 touch-none select-none overflow-hidden"
    :class="cursorClass"
    tabindex="0"
    aria-label="Edit preview"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="cancelDrag"
    @keydown="key"
    @lostpointercapture="onLostCapture"
    @pointerleave="onPointerLeave"
  >
    <div
      v-if="box !== null"
      class="pointer-events-none absolute"
      :class="
        lockedBox
          ? 'border-2 border-dashed border-[#e5484d]'
          : 'border-2 border-solid border-[#e5484d]'
      "
      :style="boxStyle"
    />
    <div
      v-for="line in guideLines"
      :key="line.key"
      class="pointer-events-none absolute"
      :style="{ ...line.style, backgroundColor: line.color }"
    >
      <span
        v-if="line.label !== ''"
        class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded px-1.5 py-0.5 text-2xs font-semibold text-white"
        :style="{ backgroundColor: line.color }"
        >{{ line.label }}</span
      >
    </div>
    <div
      v-if="readout !== ''"
      class="pointer-events-none absolute rounded bg-black/75 px-2 py-0.5 text-2xs text-white"
      :style="readoutStyle"
    >
      {{ readout }}
    </div>
    <span
      v-for="handle in handles"
      :key="handle.name"
      class="absolute h-2 w-2 rounded-[2px] bg-[#e5484d]"
      :class="handleCursor[handle.name]"
      :style="{ left: String(handle.x - 4) + 'px', top: String(handle.y - 4) + 'px' }"
      @pointerdown="onHandleDown($event, handle.name)"
    />
  </div>
</template>
