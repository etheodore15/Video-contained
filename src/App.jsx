import { useEffect } from 'react'
import Board from './components/Board.jsx'
import { neighbors } from './game/generator.js'
import { useZipGame } from './game/useZipGame.js'

function formatTime(seconds) {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function App() {
  const game = useZipGame('medium')
  const { puzzle, path, pathSet, collected, seconds, won, difficulty, moveTo, undo, clear, newGame } = game

  const filled = path.length
  const total = puzzle.size * puzzle.size

  // Dev-only hook for end-to-end tests; stripped from production builds.
  if (import.meta.env.DEV) {
    window.__ZIP_DEBUG = { solution: puzzle.solution, size: puzzle.size }
  }

  // Arrow keys move the tail of the path; Backspace undoes a step.
  useEffect(() => {
    const onKey = (e) => {
      if (won) return
      const tail = path[path.length - 1]
      const size = puzzle.size
      const delta = { ArrowUp: -size, ArrowDown: size, ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (e.key === 'Backspace') {
        e.preventDefault()
        undo()
        return
      }
      if (delta === undefined) return
      e.preventDefault()
      const target = tail + delta
      if (target >= 0 && target < total && neighbors(tail, size).includes(target)) {
        moveTo(target)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [path, puzzle, won, total, moveTo, undo])

  return (
    <div className="app">
      <header className="header">
        <h1>
          Zip<span className="logo-dot">.</span>
        </h1>
        <p className="tagline">Connect the numbers in order. Fill every square.</p>
      </header>

      <div className="hud">
        <div className="stat">
          <span className="stat-label">Time</span>
          <span className="stat-value">{formatTime(seconds)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Numbers</span>
          <span className="stat-value">
            {collected}/{puzzle.totalNumbers}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Squares</span>
          <span className="stat-value">
            {filled}/{total}
          </span>
        </div>
      </div>

      <div className="board-wrap">
        <Board puzzle={puzzle} path={path} pathSet={pathSet} collected={collected} won={won} moveTo={moveTo} />
        {won && (
          <div className="win-overlay">
            <div className="win-card">
              <div className="win-emoji">🎉</div>
              <h2>Zipped it!</h2>
              <p>
                Solved in <strong>{formatTime(seconds)}</strong>
              </p>
              <button className="btn btn-primary" onClick={() => newGame()}>
                Play again
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="controls">
        <button className="btn" onClick={undo} disabled={won || path.length <= 1}>
          ↩ Undo
        </button>
        <button className="btn" onClick={clear} disabled={won || path.length <= 1}>
          ✕ Clear
        </button>
        <button className="btn btn-primary" onClick={() => newGame()}>
          ✦ New puzzle
        </button>
      </div>

      <div className="difficulty">
        {['easy', 'medium', 'hard'].map((d) => (
          <button
            key={d}
            className={`chip${difficulty === d ? ' chip-active' : ''}`}
            onClick={() => newGame(d)}
          >
            {d[0].toUpperCase() + d.slice(1)}
          </button>
        ))}
      </div>

      <footer className="footer">
        Drag from <strong>1</strong> to draw a path through every square, hitting the numbers in order.
        Drag backwards (or press Backspace) to undo. Walls block the way.
      </footer>
    </div>
  )
}
