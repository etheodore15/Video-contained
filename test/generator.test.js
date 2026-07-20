import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DIFFICULTIES, edgeKey, generatePuzzle, neighbors } from '../src/game/generator.js'

for (const difficulty of Object.keys(DIFFICULTIES)) {
  test(`${difficulty}: generates valid, solvable puzzles`, () => {
    for (let i = 0; i < 50; i++) {
      const { size, numbers, walls, solution, start, totalNumbers } = generatePuzzle(difficulty)
      const total = size * size

      // Solution is a Hamiltonian path: covers every cell exactly once…
      assert.equal(solution.length, total)
      assert.equal(new Set(solution).size, total)
      // …with orthogonally adjacent consecutive cells that never cross a wall.
      for (let j = 1; j < solution.length; j++) {
        assert.ok(neighbors(solution[j - 1], size).includes(solution[j]))
        assert.ok(!walls.has(edgeKey(solution[j - 1], solution[j])))
      }

      // Checkpoints: 1 at the start, ascending along the solution, last at the end.
      assert.equal(numbers.get(start), 1)
      assert.equal(numbers.get(solution[total - 1]), totalNumbers)
      const labelsInPathOrder = solution.filter((c) => numbers.has(c)).map((c) => numbers.get(c))
      assert.deepEqual(labelsInPathOrder, Array.from({ length: totalNumbers }, (_, k) => k + 1))

      assert.equal(walls.size <= DIFFICULTIES[difficulty].wallCount, true)
    }
  })
}
