import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {markup} from '../src/game/input/menu.js'

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('no in-game screen or card displays credits or external software mentions',()=>{
  const page=read('index.html')
  const styles=read('src/screen.css')
  const result=read('src/game/routes/panel.js')
  const ink=read('src/game/input/ink.js')
  const cards=[markup(),result,ink]

  assert.doesNotMatch(page,/made-with|RenderBoy|renderboy\.dev/)
  assert.doesNotMatch(styles,/made-with|renderboy|RenderBoy/)
  for(const card of cards)
    assert.doesNotMatch(card,/class="credit"|RenderBoy|GitHub|github\.com|renderboy\.dev/)
})
