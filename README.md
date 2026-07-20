# Zip — a path puzzle

A React clone of LinkedIn's **Zip** game.

Drag a single continuous path from **1** through every numbered checkpoint in
order, filling **every square** on the board. Walls block movement between
cells. Drag backwards along your path (or press Backspace) to undo; arrow keys
work too.

## How puzzles are made

Every puzzle is generated from its own solution, so it is always solvable:

1. A random Hamiltonian path is generated over the grid (randomized DFS with a
   Warnsdorff-style heuristic).
2. Numbered checkpoints are dropped along the path — always at both endpoints,
   with the rest jittered across even segments.
3. Walls are placed only on edges the solution never crosses, so they prune
   alternate routes without ever breaking the puzzle.

## Difficulties

| Difficulty | Grid | Numbers | Walls |
| ---------- | ---- | ------- | ----- |
| Easy       | 5×5  | 5       | 0     |
| Medium     | 6×6  | 7       | 4     |
| Hard       | 7×7  | 9       | 8     |

## Running

```bash
npm install
npm run dev      # dev server
npm run build    # production build
npm test         # generator unit tests
```

Built with React 18 + Vite. The board is a single SVG; mouse, touch, and
keyboard are all supported.
