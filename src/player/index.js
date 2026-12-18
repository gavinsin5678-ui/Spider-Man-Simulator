import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { dusk, outfit } from './wardrobe.js'
import { wallContacts } from './climb.js'
import { cadence } from './cadence.js'
import { createFlow } from './flow.js'

const loader = new GLTFLoader()
const classicUrl = new URL('../../art/people/classic.glb', import.meta.url).href
const armoredUrl = new URL('../../art/people/armored.glb', import.meta.url).href

function styleGlb(scene, suitKey) {
  const unlit = material => {
    if (!material) return new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide })
    const map = material.map || null
    if (map) map.colorSpace = T.SRGBColorSpace
    const basic = new T.MeshBasicMaterial({
      color: map ? 0xffffff : (material.color?.clone() || 0xd4af37),
      map,
      alphaMap: material.alphaMap || null,
      transparent: false,
      opacity: 1,
      side: T.DoubleSide,
      vertexColors: Boolean(material.vertexColors),
      toneMapped: true
    })
    basic.name = material.name || ''
    return basic
  }

  // Keep ONLY the hero character meshes; discard Sketchfab diorama web-parachutes & Kingpin props
  const keepPattern = suitKey === 'armored'
    ? /ironspider/i
    : /hero_spiderman/i

  const rawMeshes = []
  scene.traverse(object => {
    if (!object.isMesh || !object.geometry) return
    const meshName = `${object.name} ${object.geometry.name || ''}`
    if (!keepPattern.test(meshName)) return
    const geo = object.geometry.clone()
    geo.deleteAttribute('skinIndex')
    geo.deleteAttribute('skinWeight')
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    const nextMat = Array.isArray(object.material) ? materials.map(unlit) : unlit(object.material)
    const mesh = new T.Mesh(geo, nextMat)
    mesh.frustumCulled = false
    rawMeshes.push(mesh)
  })

  const holder = new T.Group()
  if (rawMeshes.length) {
    const cleanGroup = new T.Group()
    for (const m of rawMeshes) cleanGroup.add(m)

    // Flip 180 degrees upright (Sketchfab models exported upside-down along Y)
    cleanGroup.rotation.z = Math.PI
    cleanGroup.updateMatrixWorld(true)

    const totalBox = new T.Box3().setFromObject(cleanGroup)
    const size = new T.Vector3()
    totalBox.getSize(size)
    const maxDim = Math.max(size.x, size.y, size.z)
    const scale = (maxDim > 0 && Number.isFinite(maxDim)) ? (1.75 / maxDim) : 1

    holder.scale.setScalar(scale)
    holder.position.set(
      -((totalBox.min.x + totalBox.max.x) * 0.5) * scale,
      -totalBox.min.y * scale,
      -((totalBox.min.z + totalBox.max.z) * 0.5) * scale
    )
    holder.add(cleanGroup)
  }
  holder.updateMatrixWorld(true)
  return holder
}

function riggedPlayer(asset) {
  const root = new T.Group()
  root.name = 'Rook'
  const body = new T.Group()
  const fitRoot = new T.Group()
  root.add(body)
  body.add(fitRoot)

  let activeModel = null
  const models = {}
  const loading = {}

  function ensureSuit(key) {
    const target = key === 'armored' ? 'armored' : 'classic'
    if (models[target]) {
      if (activeModel !== models[target]) {
        if (activeModel) fitRoot.remove(activeModel)
        activeModel = models[target]
        fitRoot.add(activeModel)
      }
      return
    }
    if (loading[target]) return
    loading[target] = true
    const url = target === 'armored' ? armoredUrl : classicUrl
    loader.load(url, gltf => {
      const holder = styleGlb(gltf.scene, target)
      models[target] = holder
      if (currentSuitKey === target) {
        if (activeModel) fitRoot.remove(activeModel)
        activeModel = holder
        fitRoot.add(activeModel)
      }
    }, undefined, err => console.error('Suit load error:', url, err))
  }

  let currentSuitKey = 'classic'
  ensureSuit('classic')
  ensureSuit('armored')

  globalThis.switchHeroSuit = key => {
    currentSuitKey = key === 'armored' ? 'armored' : 'classic'
    ensureSuit(currentSuitKey)
  }

  const makeSocket = (x, y, z) => {
    const obj = new T.Object3D()
    obj.position.set(x, y, z)
    fitRoot.add(obj)
    return obj
  }
  const feetBones = [makeSocket(-0.15, 0.05, 0), makeSocket(0.15, 0.05, 0)]
  const hands = [makeSocket(-0.35, 1.0, 0.1), makeSocket(0.35, 1.0, 0.1)]
  const head = makeSocket(0, 1.62, 0.05)

  const feet = [new T.Vector3(), new T.Vector3()]
  const eyes = new T.Vector3()
  const wrists = [new T.Vector3(), new T.Vector3()]
  const contactBones = [...feetBones, ...hands]
  const contactPoints = contactBones.map(() => new T.Vector3())
  const up = new T.Vector3(0, 1, 0)
  const localVelocity = new T.Vector3()
  const pace = createFlow()
  let worn = dusk
  const player = {
    root, feet, eyes, wrists, action: null, cadence, pace,
    wallContacts, get outfit() { return worn }, wear
  }
  let lastYaw = root.rotation.y
  let yawReady = false
  function wear(set) {
    if (typeof set === 'string') set = outfit(set)
    worn = set || dusk
  }
  function update(t, dt, speed, reset, action) {
    player.action = action
    // Sync active 3D suit automatically with wardrobe.suit ('classic' | 'armored')
    const desiredSuit = action?.wardrobe?.suit || action?.suit || globalThis.wardrobe?.suit
    if (desiredSuit && desiredSuit !== currentSuitKey) {
      currentSuitKey = desiredSuit === 'armored' ? 'armored' : 'classic'
      ensureSuit(currentSuitKey)
    }
    if (reset) pace.reset()
    pace.step(dt, action, true)
    const velocity = action?.velocity
    if (velocity) localVelocity.copy(velocity)
    else localVelocity.set(0, 0, 0)
    localVelocity.applyAxisAngle(up, -root.rotation.y)
    const mode = action?.mode
    let turn = 0
    if (!yawReady || reset) {
      lastYaw = root.rotation.y
      yawReady = true
    } else if (dt > 0) {
      const difference = root.rotation.y - lastYaw
      turn = Math.atan2(Math.sin(difference), Math.cos(difference)) / dt
      lastYaw = root.rotation.y
    }
    const divePitch = action?.dive ? 0.46 : mode === 'air' && velocity?.y < -8 ? 0.2 : 0
    const swingPitch = mode === 'swing' ? 0.12 * T.MathUtils.clamp((Math.abs(speed) - 10) / 35, 0, 1) : 0
    const pitch = divePitch + swingPitch
    const roll = mode === 'swing' || mode === 'air' ? T.MathUtils.clamp(-turn * 0.035, -0.38, 0.38) : 0
    const yaw = mode === 'swing' ? T.MathUtils.clamp(Math.atan2(localVelocity.x,
      Math.max(1, Math.abs(localVelocity.z))) * 0.12, -0.14, 0.14) : 0
    const blend = reset ? 1 : 1 - Math.exp(-Math.max(0, dt) * 9)
    body.rotation.x += (pitch - body.rotation.x) * blend
    body.rotation.y += (yaw - body.rotation.y) * blend
    body.rotation.z += (roll - body.rotation.z) * blend
    root.updateMatrixWorld(true)
    for (let i = 0; i < 2; i++) feetBones[i].getWorldPosition(feet[i])
    for (let i = 0; i < 2; i++) hands[i].getWorldPosition(wrists[i])
    head.getWorldPosition(eyes)
    feet.contact = 0
    feet.act = null
    feet.stroke = 0
  }
  function wallContacts() {
    for (let i = 0; i < contactBones.length; i++) contactBones[i].getWorldPosition(contactPoints[i])
    return contactPoints
  }
  player.update = update
  if (typeof __CAPTURE__ !== 'undefined' && __CAPTURE__) {
    player.bones = []
    globalThis.rook = player
  }
  return player
}

export function makePlayer(asset, shared = {}, look = {}) {
  return riggedPlayer(asset)
}
