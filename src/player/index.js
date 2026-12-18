import * as T from 'three'
import { cuttingTable } from './atelier.js'
import { movement } from './movement.js'
import { figure } from './figure.js'
import { tailor, spool } from './tailor.js'
import { hair, hairSpring } from './hair.js'
import { shoes } from './shoes.js'
import { print } from './print.js'
import { denim, redye } from './denim.js'
import { dusk, outfit, dress, COAT, NONE, acrobatSuit } from './wardrobe.js'
import { layers, depth } from './layers.js'
import { cavities } from './occlusion.js'
import { droplets } from './wet.js'
import { wallContacts } from './climb.js'
import { cadence, poseHold } from './cadence.js'
import { director } from './phases.js'
import { figureShadows } from './shade.js'
import { createFlow } from './flow.js'

const u = value => ({value})

// Release the temporary cutting patterns and scan geometry before play.
function assemble(asset, uniforms, look) {
  const table = cuttingTable(asset)
  uniforms.scan = u(table.source.material.map)
  figure(table, look)
  table.wear(COAT)
  tailor(table)
  table.wear(NONE)
  const style = look.hair ?? hair
  style(table)
  shoes(table)
  table.wear(NONE)
  const actor = table.finish(layers(uniforms, look.portrait, look.accent))
  if (look.accent) accent(actor, look.accent)
  cavities(actor.geometry)
  actor.castShadow = true
  actor.customDepthMaterial = depth(uniforms)

  // Track each outlet with the same two weights as the tailored cuff.
  const exits = [1,-1].map(side => {
    const {p,w} = spool(table,side)
    const sockets = []
    for(let i=0; i<w.length; i+=2){
      const index = table.index[w[i]]
      const point = p.clone().multiplyScalar(.001).applyMatrix4(actor.skeleton.boneInverses[index])
      sockets.push({point,bone:table.bones[index],weight:w[i+1]})
    }
    return sockets
  })
  return { actor, bones:table.bones, bind:table.bind, exits }
}

function riggedPlayer(asset){
  const scene=asset.scene
  const root=new T.Group()
  root.name='Rook'
  const body=new T.Group()
  const fitRoot=new T.Group()
  root.add(body)
  body.add(fitRoot)
  fitRoot.add(scene)
  root.updateMatrixWorld(true)
  const source=scene.getObjectByProperty('isSkinnedMesh',true)
  if(!source)throw new Error('Suit has no skinned mesh')
  const bounds=new T.Box3().setFromObject(scene)
  const height=bounds.max.y-bounds.min.y
  if(!(height>0))throw new Error('Suit has invalid dimensions')
  const scale=1.75/height
  fitRoot.scale.setScalar(scale)
  fitRoot.position.y=-bounds.min.y*scale
  fitRoot.updateMatrixWorld(true)
  const bones=[...source.skeleton.bones]
  const byName=new Map(bones.map(bone=>[bone.name.toLowerCase(),bone]))
  const bone=name=>{
    const result=byName.get(name)
    if(!result)throw new Error(`Suit rig is missing ${name}`)
    return result
  }
  const feetBones=[bone('foot_l'),bone('foot_r')]
  const hands=[bone('hand_l'),bone('hand_r')]
  const head=bone('head')
  const unlit=material=>{
    const map=material.map||null
    if(map)map.colorSpace=T.SRGBColorSpace
    const basic=new T.MeshBasicMaterial({
      color:map?0xffffff:material.color?.clone()||0xd4af37,
      map,alphaMap:material.alphaMap||null,transparent:material.transparent,
      opacity:material.opacity,alphaTest:material.alphaTest,side:T.DoubleSide,
      vertexColors:material.vertexColors,depthWrite:material.depthWrite,
      depthTest:material.depthTest,toneMapped:true
    })
    basic.name=material.name
    return basic
  }
  scene.traverse(object=>{
    if(!object.isMesh)return
    object.frustumCulled=false
    object.visible=true
    object.castShadow=true
    object.receiveShadow=true
    const materials=Array.isArray(object.material)?object.material:[object.material]
    object.material=Array.isArray(object.material)?materials.map(unlit):unlit(object.material)
  })
  const feet=[new T.Vector3(),new T.Vector3()]
  const eyes=new T.Vector3()
  const wrists=[new T.Vector3(),new T.Vector3()]
  const contactBones=[...feetBones,...hands]
  const contactPoints=contactBones.map(()=>new T.Vector3())
  const up=new T.Vector3(0,1,0)
  const localVelocity=new T.Vector3()
  const pace=createFlow()
  const player={root,feet,eyes,wrists,action:null,cadence,pace,
    wallContacts,get outfit(){return worn},wear}
  let worn=dusk
  let lastYaw=root.rotation.y
  let yawReady=false
  function wear(set){
    if(typeof set==='string')set=outfit(set)
    worn=set||dusk
  }
  function update(t,dt,speed,reset,action){
    player.action=action
    if(reset)pace.reset()
    pace.step(dt,action,true)
    const velocity=action?.velocity
    if(velocity)localVelocity.copy(velocity)
    else localVelocity.set(0,0,0)
    localVelocity.applyAxisAngle(up,-root.rotation.y)
    const mode=action?.mode
    let turn=0
    if(!yawReady||reset){
      lastYaw=root.rotation.y
      yawReady=true
    }else if(dt>0){
      const difference=root.rotation.y-lastYaw
      turn=Math.atan2(Math.sin(difference),Math.cos(difference))/dt
      lastYaw=root.rotation.y
    }
    const divePitch=action?.dive ? .46 : mode==='air'&&velocity?.y < -8 ? .2 : 0
    const swingPitch=mode==='swing' ? .12*T.MathUtils.clamp((Math.abs(speed)-10)/35,0,1) : 0
    const pitch=divePitch+swingPitch
    const roll=mode==='swing'||mode==='air'?T.MathUtils.clamp(-turn*.035,-.38,.38):0
    const yaw=mode==='swing'?T.MathUtils.clamp(Math.atan2(localVelocity.x,
      Math.max(1,Math.abs(localVelocity.z)))*.12,-.14,.14):0
    const blend=reset?1:1-Math.exp(-Math.max(0,dt)*9)
    body.rotation.x+=(pitch-body.rotation.x)*blend
    body.rotation.y+=(yaw-body.rotation.y)*blend
    body.rotation.z+=(roll-body.rotation.z)*blend
    root.updateMatrixWorld(true)
    for(let i=0;i<2;i++)feetBones[i].getWorldPosition(feet[i])
    for(let i=0;i<2;i++)hands[i].getWorldPosition(wrists[i])
    head.getWorldPosition(eyes)
    feet.contact=0
    feet.act=null
    feet.stroke=0
  }
  function wallContacts(){
    for(let i=0;i<contactBones.length;i++)contactBones[i].getWorldPosition(contactPoints[i])
    return contactPoints
  }
  player.update=update
  if(typeof __CAPTURE__!=='undefined'&&__CAPTURE__){
    player.bones=bones
    globalThis.rook=player
  }
  return player
}

// A person's own colour on the jacket's turquoise details (Rook keeps hers).
// The parts are listed so a new outfit can paint them again after dyeing.
const pool = [0x3c,0xde,0xd3]
function accent(actor, hex) {
  const pigment = actor.geometry.getAttribute('pigment').array
  const own = [hex>>16,hex>>8&255,hex&255].map(v=>v/255), at = []
  for (let i = 0; i < pigment.length; i += 4) {
    if (pool.every((v,k) => Math.abs(pigment[i+k]*255-v) < .5)) {
      at.push(i)
      pigment.set(own,i)
    }
  }
  actor.userData.accent = {at, own}
}

// Work in local space with the feet on the floor and forward along +Z.
// `look` is a person other than Rook: their face, skin, hair and painted
// features (see people/). Without one, the player is Rook.
export function makePlayer(asset, shared = {}, look = {}) {
  if(asset.scene.userData.riggedSuit)return riggedPlayer(asset)
  const root = new T.Group()
  root.name = 'Rook'
  root.add(asset.scene)
  // A person may stand a little taller or shorter: the drawn figure only.
  if (look.height) asset.scene.scale.setScalar(look.height)
  const uniforms = {
    sun:u(new T.Vector3(.26,.225,-.94).normalize()), paint:u(1), wind:u(.65),
    night:u(0), lit:u(1), time:u(0), ...shared,
    art:u(print()), twill:u(denim()), costume:u(0),
    look:u(new T.Vector4()), motion:u(new T.Vector4()), recognition:u(new T.Vector3()),
    flow:u(new T.Vector3()), curlLag:u(new T.Vector3()), damp:u(new T.Vector2(-1e4,0))
  }
  const {actor,bones,bind,exits} = assemble(asset,uniforms,look)
  // Its own shadow from fewer triangles, once play has begun (shade.js).
  figureShadows.add(actor)
  const feet = [new T.Vector3(), new T.Vector3()]
  const eyes = new T.Vector3()
  const table = {bones,bind}
  const animate = movement({table,root,uniforms,feet,eyes})
  const follow = hairSpring(table,root)
  const hold = poseHold(bones)
  const direct = director()
  const wrists = [new T.Vector3(), new T.Vector3()]
  const where = new T.Vector3()
  const draft = new T.Vector3()
  const up = new T.Vector3(0,1,0)
  let spray
  const player={root,update,wear,feet,eyes,wrists,action:null,wallContacts:wallContacts(table),cadence,pace:hold.pace,
    get outfit(){return worn}}
  // An outfit repaints the colours as cut, once, when it changes. The
  // first change keeps a copy of them; until then the figure is untouched.
  let worn = dusk, cut = null
  function wear(set) {
    if (typeof set === 'string') set = outfit(set)
    set ||= dusk
    if (set === worn) return
    const pigment = actor.geometry.getAttribute('pigment')
    cut ??= pigment.array.slice()
    dress(pigment.array,cut,actor.userData.parts,set)
    const own = actor.userData.accent
    if (own) for (const i of own.at) pigment.array.set(own.own,i)
    pigment.needsUpdate = true
    if (set.trousers !== worn.trousers) redye(uniforms.twill.value,set)
    uniforms.costume.value = +(set === acrobatSuit)
    worn = set
  }
  // The offline capture build can measure the rig between replayed ticks.
  if(typeof __CAPTURE__!=='undefined' && __CAPTURE__) {
    player.bones=bones
    globalThis.rook=player
  }
  function update(t,dt,speed,reset,action) {
    player.action=action
    // The solvers read the motor's state through one place: see phases.js.
    action=direct(action,dt,reset)
    hold.restore()
    animate(t,dt,speed,reset,action)
    follow(dt,reset,uniforms.curlLag.value)
    if(hold.apply(t,dt,reset,action,feet.stunt)) root.updateMatrixWorld(true)
    const velocity = action?.velocity || where.set(0,0,speed).applyAxisAngle(up,root.rotation.y)
    draft.lerp(velocity,reset ? 1 : 1-Math.exp(-dt*13))
    uniforms.flow.value.copy(draft).applyAxisAngle(up,-root.rotation.y)
    for(let i=0; i<2; i++) {
      wrists[i].setScalar(0)
      for(const {point,bone,weight} of exits[i]){
        wrists[i].addScaledVector(where.copy(point).applyMatrix4(bone.matrixWorld),weight)
      }
    }
    feet.stroke=0
    if(action?.mode==='swim' || spray?.active || (reset && spray)) {
      spray ??= droplets(root,bones,feet,uniforms)
      spray.update(t,dt,reset,action)
    }
  }
  return player
}
