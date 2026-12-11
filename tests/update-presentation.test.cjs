const test = require('node:test'), assert = require('node:assert/strict')
const { updatePercent } = require('./download-loader.cjs')()('src/services/updatePresentation.ts')

test('update progress includes zero and never displays invalid percentages', () => {
  assert.equal(updatePercent(0), 0); assert.equal(updatePercent(-3), 0)
  assert.equal(updatePercent(140), 100); assert.equal(updatePercent(NaN), 0)
  assert.equal(updatePercent(Infinity), 0); assert.equal(updatePercent(49.9), 49.9)
})
