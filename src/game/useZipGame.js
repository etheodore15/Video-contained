import { useCallback, useEffect, useRef, useState } from 'react'
import { edgeKey, generatePuzzle, neighbors } from './generator.js'

// State and rules for one game: the path always begins on cell "1", grows one
// adjacent cell at a time, may retrace itself to backtrack, may not cross
// walls, and may only enter a numbered cell when it is the next number due.
export function useZipGame(initialDifficulty = 'medium') {
  const [difficulty, setDifficulty] = useState(initialDifficulty)
  const [puzzle, setPuzzle] = useState(() => generatePuzzle(initialDifficulty))
  const [path, setPath] = useState(() => [puzzle.start])
  const [seconds, setSeconds] = useState(0)
  const [running, setRunning] = useState(false)
  const [won, setWon] = useState(false)

  const pathSet = new Set(path)
  const collected = path.reduce((n, cell) => n + (puzzle.numbers.has(cell) ? 1 : 0), 0)

  useEffect(() => {
    if (!running || won) return
    const id = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [running, won])

  const checkWin = useCallback(
    (nextPath) => {
      if (nextPath.length !== puzzle.size * puzzle.size) return false
      let count = 0
      for (const cell of nextPath) if (puzzle.numbers.has(cell)) count++
      return count === puzzle.totalNumbers
    },
    [puzzle]
  )

  // The single legality gate for extending the path by one cell.
  const canStep = useCallback(
    (from, to, currentPath, currentCollected) => {
      if (currentPath.includes(to)) return false
      if (!neighbors(from, puzzle.size).includes(to)) return false
      if (puzzle.walls.has(edgeKey(from, to))) return false
      const label = puzzle.numbers.get(to)
      if (label !== undefined && label !== currentCollected + 1) return false
      return true
    },
    [puzzle]
  )

  // Route the drag target into the path. Revisiting an earlier path cell
  // truncates back to it; otherwise we walk toward the target one cell at a
  // time (straight lines only), stopping at the first illegal step so fast
  // drags still fill in the cells they swept over.
  const moveTo = useCallback(
    (target) => {
      if (won) return
      setPath((prev) => {
        const idx = prev.indexOf(target)
        if (idx !== -1) return idx === prev.length - 1 ? prev : prev.slice(0, idx + 1)

        const next = prev.slice()
        let count = next.reduce((n, c) => n + (puzzle.numbers.has(c) ? 1 : 0), 0)
        const size = puzzle.size
        let guard = size * 2
        while (next[next.length - 1] !== target && guard-- > 0) {
          const tail = next[next.length - 1]
          const tr = Math.floor(tail / size)
          const tc = tail % size
          const gr = Math.floor(target / size)
          const gc = target % size
          let step
          if (tc === gc) step = tail + (gr > tr ? size : -size)
          else if (tr === gr) step = tail + (gc > tc ? 1 : -1)
          else break // diagonal drag: wait until the pointer lines up
          if (!canStep(tail, step, next, count)) break
          next.push(step)
          if (puzzle.numbers.has(step)) count++
        }
        if (next.length === prev.length) return prev
        setRunning(true)
        if (checkWin(next)) {
          setWon(true)
          setRunning(false)
        }
        return next
      })
    },
    [won, puzzle, canStep, checkWin]
  )

  const undo = useCallback(() => {
    if (won) return
    setPath((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev))
  }, [won])

  const clear = useCallback(() => {
    if (won) return
    setPath([puzzle.start])
  }, [won, puzzle])

  const newGame = useCallback((nextDifficulty) => {
    const diff = nextDifficulty ?? difficulty
    const fresh = generatePuzzle(diff)
    setDifficulty(diff)
    setPuzzle(fresh)
    setPath([fresh.start])
    setSeconds(0)
    setRunning(false)
    setWon(false)
  }, [difficulty])

  return {
    puzzle,
    path,
    pathSet,
    collected,
    seconds,
    won,
    difficulty,
    moveTo,
    undo,
    clear,
    newGame,
  }
}
