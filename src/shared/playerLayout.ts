// Pure geometry helpers for laying out student player views. No Electron/DOM
// imports so this can be unit-tested directly.

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Choose a near-square grid (columns x rows) that fits `count` tiles, slightly
 * favouring more columns than rows (wider than tall), which suits video tiles.
 */
export function gridDimensions(count: number): { cols: number; rows: number } {
  if (count <= 0) return { cols: 0, rows: 0 }
  const cols = Math.ceil(Math.sqrt(count))
  const rows = Math.ceil(count / cols)
  return { cols, rows }
}

/**
 * Tile `count` rectangles inside a stage of (width x height), with `gap` pixels
 * between tiles and around the edges. Returns one Rect per tile, in order.
 */
export function gridLayout(
  count: number,
  width: number,
  height: number,
  gap = 6
): Rect[] {
  if (count <= 0 || width <= 0 || height <= 0) return []

  const { cols, rows } = gridDimensions(count)
  const cellW = Math.floor((width - gap * (cols + 1)) / cols)
  const cellH = Math.floor((height - gap * (rows + 1)) / rows)

  const rects: Rect[] = []
  for (let i = 0; i < count; i++) {
    const col = i % cols
    const row = Math.floor(i / cols)
    rects.push({
      x: gap + col * (cellW + gap),
      y: gap + row * (cellH + gap),
      width: Math.max(0, cellW),
      height: Math.max(0, cellH)
    })
  }
  return rects
}
