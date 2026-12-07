/**
 * Hand-drawn strokes. Points are in pad CSS pixels with a per-point width,
 * so the pad and the high-resolution export draw exactly the same curves.
 */
export interface StrokePoint {
  x: number
  y: number
  /** Line width at this point, px. */
  w: number
}

export interface Stroke {
  points: StrokePoint[]
  color: string
}

export interface PenState {
  last: { x: number; y: number; t: number; w: number } | null
}

/**
 * Width for the next point: stylus pressure when available, otherwise speed
 * (fast strokes get thinner, like real ink), smoothed to avoid jitter.
 */
export function nextWidth(pen: PenState, x: number, y: number, t: number, base: number, pressure: number, isPen: boolean): number {
  let target: number
  if (isPen && pressure > 0) {
    target = base * (0.35 + pressure * 1.3)
  } else if (pen.last) {
    const dt = Math.max(1, t - pen.last.t)
    const speed = Math.hypot(x - pen.last.x, y - pen.last.y) / dt // px per ms
    target = base * Math.min(1.35, Math.max(0.45, 1.35 - speed * 0.5))
  } else {
    target = base
  }
  return pen.last ? pen.last.w * 0.65 + target * 0.35 : target
}

const mid = (a: StrokePoint, b: StrokePoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** Draws strokes with quadratic smoothing through segment midpoints. */
export function drawStrokes(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, strokes: Stroke[]) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const { points, color } of strokes) {
    ctx.strokeStyle = color
    ctx.fillStyle = color
    if (points.length === 1) {
      const p = points[0]
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.w / 2, 0, Math.PI * 2)
      ctx.fill()
      continue
    }
    for (let i = 1; i < points.length; i++) {
      const a = i === 1 ? points[0] : mid(points[i - 2], points[i - 1])
      const ctrl = points[i - 1]
      const b = i === points.length - 1 ? points[i] : mid(points[i - 1], points[i])
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.quadraticCurveTo(ctrl.x, ctrl.y, b.x, b.y)
      ctx.lineWidth = (ctrl.w + points[i].w) / 2
      ctx.stroke()
    }
  }
}
