// Puzzle generation for the Zip game.
//
// A puzzle is built backwards from its own solution: first generate a random
// Hamiltonian path over the grid, then drop numbered checkpoints along it and
// add walls on edges the solution never crosses. This guarantees every puzzle
// is solvable.

export const DIFFICULTIES = {
  easy: { size: 5, numberCount: 5, wallCount: 0 },
  medium: { size: 6, numberCount: 7, wallCount: 4 },
  hard: { size: 7, numberCount: 9, wallCount: 8 },
}

export function cellIndex(row, col, size) {
  return row * size + col
}

export function edgeKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function shuffled(array, rng) {
  const out = array.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function neighbors(cell, size) {
  const row = Math.floor(cell / size)
  const col = cell % size
  const out = []
  if (row > 0) out.push(cell - size)
  if (row < size - 1) out.push(cell + size)
  if (col > 0) out.push(cell - 1)
  if (col < size - 1) out.push(cell + 1)
  return out
}

// Randomized DFS with a Warnsdorff-style heuristic: always extend toward the
// unvisited neighbor with the fewest onward options (random tiebreak). On a
// 7x7 grid this finds a Hamiltonian path in well under a millisecond.
function hamiltonianPath(size, rng) {
  const total = size * size
  const start = Math.floor(rng() * total)
  const visited = new Array(total).fill(false)
  const path = [start]
  visited[start] = true

  const degree = (cell) => neighbors(cell, size).filter((n) => !visited[n]).length

  while (path.length < total) {
    const tail = path[path.length - 1]
    const options = shuffled(
      neighbors(tail, size).filter((n) => !visited[n]),
      rng
    ).sort((a, b) => degree(a) - degree(b))
    if (options.length === 0) return null
    const next = options[0]
    visited[next] = true
    path.push(next)
  }
  return path
}

// Pick checkpoint positions along the solution path: always the two endpoints,
// with the rest spread across evenly sized segments (jittered within each) so
// numbers feel scattered but never bunch up.
function pickCheckpoints(pathLength, count, rng) {
  const positions = [0]
  const interior = count - 2
  const span = pathLength - 1
  for (let i = 1; i <= interior; i++) {
    const lo = Math.floor((span * i) / (interior + 1) - span / (2 * (interior + 1))) + 1
    const hi = Math.floor((span * i) / (interior + 1) + span / (2 * (interior + 1))) - 1
    const pos = Math.min(span - 1, Math.max(1, lo + Math.floor(rng() * (hi - lo + 1))))
    if (pos > positions[positions.length - 1]) positions.push(pos)
  }
  positions.push(span)
  return positions
}

export function generatePuzzle(difficulty = 'medium', rng = Math.random) {
  const { size, numberCount, wallCount } = DIFFICULTIES[difficulty] ?? DIFFICULTIES.medium

  let solution = null
  while (!solution) solution = hamiltonianPath(size, rng)

  const checkpointPositions = pickCheckpoints(solution.length, numberCount, rng)
  const numbers = new Map()
  checkpointPositions.forEach((pos, i) => numbers.set(solution[pos], i + 1))

  // Walls may only sit on edges the solution does not use, so they never break
  // solvability — they just prune alternate routes.
  const solutionEdges = new Set()
  for (let i = 1; i < solution.length; i++) {
    solutionEdges.add(edgeKey(solution[i - 1], solution[i]))
  }
  const candidates = []
  for (let cell = 0; cell < size * size; cell++) {
    for (const n of neighbors(cell, size)) {
      if (n > cell && !solutionEdges.has(edgeKey(cell, n))) {
        candidates.push(edgeKey(cell, n))
      }
    }
  }
  const walls = new Set(shuffled(candidates, rng).slice(0, wallCount))

  return {
    size,
    numbers, // Map<cellIndex, label>
    walls, // Set<edgeKey>
    solution,
    start: solution[0],
    totalNumbers: numbers.size,
  }
}
