import { useCallback, useRef } from 'react'

const CELL = 100 // SVG units per cell

// The whole board is one SVG: grid squares, walls on cell borders, the path as
// a fat rounded polyline through cell centers, and numbered circles on top.
// Pointer coordinates are mapped straight to cells so mouse and touch both
// work without per-cell event handlers.
export default function Board({ puzzle, path, pathSet, collected, won, moveTo }) {
  const svgRef = useRef(null)
  const draggingRef = useRef(false)
  const { size, numbers, walls } = puzzle
  const board = size * CELL

  const cellFromEvent = useCallback(
    (e) => {
      const rect = svgRef.current.getBoundingClientRect()
      const x = ((e.clientX - rect.left) / rect.width) * board
      const y = ((e.clientY - rect.top) / rect.height) * board
      const col = Math.floor(x / CELL)
      const row = Math.floor(y / CELL)
      if (row < 0 || row >= size || col < 0 || col >= size) return null
      // Ignore touches near cell borders so drags don't zigzag into
      // neighboring cells the user only grazed.
      const inX = (x % CELL) / CELL
      const inY = (y % CELL) / CELL
      if (inX < 0.15 || inX > 0.85 || inY < 0.15 || inY > 0.85) {
        const current = row * size + col
        return pathSet.has(current) || path[path.length - 1] === current ? current : null
      }
      return row * size + col
    },
    [board, size, pathSet, path]
  )

  const onPointerDown = (e) => {
    if (won) return
    draggingRef.current = true
    svgRef.current.setPointerCapture?.(e.pointerId)
    const cell = cellFromEvent(e)
    if (cell !== null) moveTo(cell)
  }
  const onPointerMove = (e) => {
    if (!draggingRef.current || won) return
    const cell = cellFromEvent(e)
    if (cell !== null) moveTo(cell)
  }
  const endDrag = () => {
    draggingRef.current = false
  }

  const center = (cell) => ({
    x: (cell % size) * CELL + CELL / 2,
    y: Math.floor(cell / size) * CELL + CELL / 2,
  })

  const points = path.map((c) => {
    const { x, y } = center(c)
    return `${x},${y}`
  })

  const wallSegments = [...walls].map((key) => {
    const [a, b] = key.split('|').map(Number)
    const ar = Math.floor(a / size)
    const ac = a % size
    // b > a, so the wall is either below (b = a + size) or to the right (b = a + 1).
    if (b === a + size) {
      const y = (ar + 1) * CELL
      return { key, x1: ac * CELL + 4, y1: y, x2: (ac + 1) * CELL - 4, y2: y }
    }
    const x = (ac + 1) * CELL
    return { key, x1: x, y1: ar * CELL + 4, x2: x, y2: (ar + 1) * CELL - 4 }
  })

  return (
    <svg
      ref={svgRef}
      className={`board${won ? ' board-won' : ''}`}
      viewBox={`0 0 ${board} ${board}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={endDrag}
    >
      {/* cells */}
      {Array.from({ length: size * size }, (_, cell) => {
        const x = (cell % size) * CELL
        const y = Math.floor(cell / size) * CELL
        return (
          <rect
            key={cell}
            x={x + 1.5}
            y={y + 1.5}
            width={CELL - 3}
            height={CELL - 3}
            rx={10}
            className={pathSet.has(cell) ? 'cell cell-visited' : 'cell'}
          />
        )
      })}

      {/* path */}
      {path.length > 1 && (
        <polyline
          className="trail"
          points={points.join(' ')}
          fill="none"
          strokeWidth={CELL * 0.55}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {path.length === 1 && (
        <circle className="trail-dot" cx={center(path[0]).x} cy={center(path[0]).y} r={CELL * 0.28} />
      )}

      {/* walls */}
      {wallSegments.map((w) => (
        <line key={w.key} className="wall" x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} strokeWidth={9} strokeLinecap="round" />
      ))}

      {/* numbered checkpoints */}
      {[...numbers.entries()].map(([cell, label]) => {
        const { x, y } = center(cell)
        const done = pathSet.has(cell)
        const isNext = !done && label === collected + 1
        return (
          <g key={cell} className={`checkpoint${done ? ' checkpoint-done' : ''}${isNext ? ' checkpoint-next' : ''}`}>
            <circle cx={x} cy={y} r={CELL * 0.3} />
            <text x={x} y={y} textAnchor="middle" dominantBaseline="central">
              {label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
