import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { dusk, outfit } from './wardrobe.js'
import { wallContacts } from './climb.js'
import { cadence } from './cadence.js'
import { createFlow } from './flow.js'

const loader = new GLTFLoader()

function styleGlb(scene) {
  const unlit = material => {
    if (!material) return new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide })
    const map = material.map || null
    if (map) map.colorSpace = T.SRGBColorSpace
    const basic = new T.MeshBasicMaterial({
      color: map ? 0xffffff : (material.color?.clone() || 0xd4af37),
      map,
      alphaMap: material.alphaMap || null,
      transparent: Boolean(material.transparent),
      opacity: material.opacity ?? 1,
      alphaTest: material.alphaTest ?? 0,
      side: T.DoubleSide,
      vertexColors: Boolean(material.vertexColors),
      depthWrite: material.depthWrite ?? true,
      depthTest: material.depthTest ?? true,
      toneMapped: true
    })
    basic.name = material.name || ''
    return basic
  }

  scene.traverse(object => {
    if (!object.isMesh) return
    object.frustumCulled = false
    object.visible = true
    object.castShadow = true
    object.receiveShadow = true
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    object.material = Array.isArray(object.material) ? materials.map(unlit) : unlit(object.material)
  })

  const holder = new T.Group()
  holder.add(scene)
  holder.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(scene)
  const height = bounds.max.y - bounds.min.y
  const scale = (height > 0 && Number.isFinite(height)) ? (1.75 / height) : 1
  holder.scale.setScalar(scale)
  holder.position.y = Number.isFinite(bounds.min.y) ? (-bounds.min.y * scale) : 0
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

  function setModel(key, url) {
    if (models[key]) {
      if (activeModel) fitRoot.remove(activeModel)
      activeModel = models[key]
      fitRoot.add(activeModel)
      return
    }
    loader.load(url, gltf => {
      const holder = styleGlb(gltf.scene)
      models[key] = holder
      if (currentSuitKey === key) {
        if (activeModel) fitRoot.remove(activeModel)
        activeModel = holder
        fitRoot.add(activeModel)
      }
    })
  }

  // Detect whether this player instance is the Iron Spider or Classic suit
  const isArmored = Boolean(asset?.scene?.name?.toLowerCase().includes('iron') ||
    asset?.scene?.children?.some(c => c.name?.toLowerCase().includes('iron')))
  let currentSuitKey = isArmored ? 'armored' : 'classic'
  setModel('classic', './models/classic.glb')
  if (isArmored) setModel('armored', './models/armored.glb')

  // Expose global switcher so the menu toggle can swap suits instantaneously
  globalThis.switchHeroSuit = key => {
    currentSuitKey = key === 'armored' ? 'armored' : 'classic'
    setModel(currentSuitKey, currentSuitKey === 'armored' ? './models/armored.glb' : './models/classic.glb')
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