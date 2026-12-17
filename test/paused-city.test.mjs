// The city's name stays in reach on the pause card: the menu's dialog keeps
// it above its backdrop while open (keep.js), and it shows in play and on
// the pause card alone, never over another card in the dialog.
import test from 'node:test'
import assert from 'node:assert/strict'
import { keeper } from '../src/game/input/keep.js'

// Just enough of a page: nodes that hold one another, and a dialog that opens.
function node(name, buttons = []) {
  const n = {name, parentNode:null, children:[], buttons,
    append(child) {
      if (child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child),1)
      child.parentNode = n
      n.children.push(child)
      n.moves = (n.moves||0)+1
    },
    contains(other) { for (let at = other; at; at = at.parentNode) if (at === n) return true; return false },
    querySelectorAll(query) { assert.equal(query,'button'); return n.buttons }}
  return n
}
function page() {
  const body = node('body'), dialog = node('dialog'), chip = node('chip',['toggle','manhattan','sunset'])
  dialog.open = false
  body.append(chip)
  let listOpen = false, closed = 0
  const back = () => { if (!listOpen) return false; listOpen = false; closed++; return true }
  return {body, dialog, chip, back, open(){ listOpen = true }, get listOpen(){ return listOpen }, get closed(){ return closed }}
}

test('keep: the piece is in the dialog while it is open, and back in the page after',()=>{
  const p = page(), kept = keeper(p.dialog,p.body)
  kept.keep(p.chip,p.back)
  assert.equal(p.chip.parentNode,p.body,'Shut: it stays in the page')
  p.dialog.open = true
  kept.place()
  assert.equal(p.chip.parentNode,p.dialog,'Open: in the dialog, above its backdrop')
  assert.equal(p.dialog.children.at(-1),p.chip,'After the card in the focus order')
  // Placing again moves nothing.
  const moves = p.dialog.moves
  kept.place()
  assert.equal(p.dialog.moves,moves)
  p.dialog.open = false
  kept.place()
  assert.equal(p.chip.parentNode,p.body)
  assert(!p.dialog.contains(p.chip))
})

test('keep: a move closes its list; Escape and B close the list before they resume',()=>{
  const p = page(), kept = keeper(p.dialog,p.body)
  kept.keep(p.chip,p.back)
  // A list open in play closes as the menu opens.
  p.open()
  p.dialog.open = true
  kept.place()
  assert.equal(p.listOpen,false)
  // In the menu: back() closes an open list and says so; with none open it lets the menu go on.
  p.open()
  assert.equal(kept.back(),true)
  assert.equal(p.listOpen,false)
  assert.equal(kept.back(),false)
  // A shut dialog has nothing to go back from.
  p.open()
  p.dialog.open = false
  assert.equal(kept.back(),false)
  assert.equal(p.listOpen,true)
})

test('keep: its buttons join the gamepad\'s way round the card only while in the dialog',()=>{
  const p = page(), kept = keeper(p.dialog,p.body)
  assert.deepEqual(kept.buttons(),[],'Nothing kept')
  kept.keep(p.chip,p.back)
  assert.deepEqual(kept.buttons(),[])
  p.dialog.open = true
  kept.place()
  assert.deepEqual(kept.buttons(),['toggle','manhattan','sunset'])
  kept.keep(null)
  assert.deepEqual(kept.buttons(),[])
})
