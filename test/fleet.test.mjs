import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {traffic as cityTraffic,movingCars} from '../src/world/street/fleet.js'
import {readPlan,onPhone} from '../src/island/plan.js'
import {traffic as islandTraffic} from '../src/island/traffic/routes.js'

const plan = readPlan(JSON.parse(readFileSync(new URL('../data/island/plan.json',import.meta.url),'utf8')))

// A runner's path: steps of a physics tick at up to 70 m/s, turning, now
// and then set down somewhere else (a restart, a teleport), over several
// signal cycles, with ticks on either side of each cycle's change.
function* run(places,seconds,seed=11) {
  let s = seed
  const random = () => (s = (s*16807)%2147483647)/2147483647
  const at = {x:0,y:0,z:0}
  let heading = 0, speed = 0, t = 29.9
  const goTo = () => { const [x,z] = places[Math.floor(random()*places.length)]; at.x = x+40*random(); at.z = z+40*random() }
  goTo()
  for (let k = 0; k < seconds*60; k++) {
    t += 1/60
    if (random() < .002) goTo()
    if (random() < .01) speed = 70*random()**2
    heading += (random()-.5)*.2
    at.x += Math.cos(heading)*speed/60
    at.z += Math.sin(heading)*speed/60
    yield [t,at]
  }
}

const bytes = a => Buffer.from(a.buffer,a.byteOffset,a.byteLength)

// The narrowed search keeps the same queues as the full one: the same cars,
// in the same order, in the same places at the same speeds.
function same(t,places,seconds,radius) {
  const n = t.cars.length
  const full = {out:new Float32Array(4*n),speed:new Float32Array(n),ids:[]}
  const narrow = {out:new Float32Array(4*n),speed:new Float32Array(n),ids:[]}
  const near = t.positions.narrow()
  let calls = 0, cars = 0
  for (const [time,at] of run(places,seconds)) {
    t.positions(full.out,time,null,full.speed,null,at,radius,full.ids)
    t.positions(narrow.out,time,null,narrow.speed,null,at,radius,narrow.ids,near)
    assert.deepEqual(narrow.ids,full.ids,'t '+time)
    // Every pose written, near or not: the same queues pass the search.
    assert.ok(bytes(narrow.out).equals(bytes(full.out)),'poses at t '+time)
    assert.ok(bytes(narrow.speed).equals(bytes(full.speed)),'speeds at t '+time)
    calls++
    cars += full.ids.length
  }
  return cars/calls
}

test('the island\'s colliders search near the runner and find the same cars as a search of the whole island', () => {
  const places = [[0,0],...plan.junctions.filter((j,k) => k%37 === 0).map(j => [j.x,j.z])]
  for (const p of [plan,onPhone(plan)]) {
    const cars = same(islandTraffic(p),places,25,100)
    assert.ok(cars > 3,'cars near the runner: '+cars.toFixed(1))
  }
  // A small radius, where a queue's own stretch and the next differ most.
  same(islandTraffic(plan),places,20,8)
})

test('so do Sunset City\'s, and its runner\'s bodies are the same', () => {
  const places = [[0,0],[94,294],[-200,-300],[300,-100],[12,-108],[-150,400]]
  for (const borough of [false,true]) {
    const cars = same(cityTraffic(borough),places,60,100)
    assert.ok(cars > 3,'cars near the runner: '+cars.toFixed(1))
    same(cityTraffic(borough),places,60,8)
  }
  // The colliders themselves: bodies, poses and velocities.
  const narrow = movingCars(), full = movingCars()
  for (const [t,at] of run(places,30,5)) {
    const a = narrow(t,at,100).map(b => ({...b}))
    const b = full(t,{x:at.x,y:at.y,z:at.z},100).map(b => ({...b}))
    assert.deepEqual(a,b)
  }
  // A place that is no place searches as the full search does.
  const t = cityTraffic(false), n = t.cars.length, near = t.positions.narrow(), ids = [], all = []
  for (const at of [{x:NaN,z:0},{x:0,z:Infinity}]) {
    t.positions(new Float32Array(4*n),40,null,null,null,at,100,ids,near)
    t.positions(new Float32Array(4*n),40,null,null,null,at,100,all)
    assert.deepEqual(ids,all)
  }
})
