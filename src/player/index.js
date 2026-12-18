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

function riggedPlayer(asset,shared){
  const scene=asset.scene
  const root=new T.Group()
  root.name='Rook'
  const fitRoot=new T.Group()
  root.add(fitRoot)
  fitRoot.add(scene)
  const source=scene.getObjectByProperty('isSkinnedMesh',true)
  if(!source)throw new Error('Suit has no skinned mesh')
  const bounds=new T.Box3().setFromObject(scene)
  const height=bounds.max.y-bounds.min.y
  if(!(height>0))throw new Error('Suit has invalid dimensions')
  const scale=1.75/height
  fitRoot.scale.setScalar(scale)
  fitRoot.position.y=-bounds.min.y*scale
  fitRoot.updateMatrixWorld(true)
  const controllerRoot=new T.Group()
  controllerRoot.position.copy(scene.position)
  controllerRoot.quaternion.copy(scene.quaternion)
  fitRoot.add(controllerRoot)
  root.updateMatrixWorld(true)
  const skeleton=source.skeleton
  const actualBones=[...skeleton.bones]
  const actualSet=new Set(actualBones)
  const sceneInverse=scene.matrixWorld.clone().invert()
  const restWorld=new Map(actualBones.map(bone=>[
    bone,sceneInverse.clone().multiply(bone.matrixWorld)
  ]))
  const proxyByActual=new Map(actualBones.map(bone=>{
    const proxy=new T.Bone()
    proxy.name=bone.name
    return [bone,proxy]
  }))
  const bones=[...proxyByActual.values()]
  const bind=[]
  const actualRest=actualBones.map((actual,i)=>{
    let ancestor=actual.parent
    while(ancestor&&!actualSet.has(ancestor))ancestor=ancestor.parent
    const proxy=proxyByActual.get(actual)
    if(ancestor)proxyByActual.get(ancestor).add(proxy)
    else controllerRoot.add(proxy)
    const world=restWorld.get(actual)
    const local=ancestor
      ? restWorld.get(ancestor).clone().invert().multiply(world)
      : world.clone()
    local.decompose(proxy.position,proxy.quaternion,proxy.scale)
    proxy.scale.set(1,1,1)
    const p=new T.Vector3(),q=new T.Quaternion()
    world.decompose(p,q,new T.Vector3())
    p.multiplyScalar(scale)
    bind.push(new T.Matrix4().compose(p,q,new T.Vector3(1,1,1)))
    return {actual,proxy,quaternion:actual.quaternion.clone(),proxyQuaternion:null}
  })
  const index=Object.fromEntries(bones.map((bone,i)=>[bone.name,i]))
  const addBone=(name,parentName)=>{
    if(index[name]!==undefined)return
    const parentIndex=index[parentName]
    if(parentIndex===undefined)throw new Error('Suit rig is missing '+parentName)
    const bone=new T.Bone()
    bone.name=name
    bones[parentIndex].add(bone)
    index[name]=bones.length
    bones.push(bone)
    bind.push(bind[parentIndex].clone())
  }
  addBone('spine_01','hip')
  addBone('spine_02','spine_01')
  addBone('spine_03','spine_02')
  addBone('neck','spine_03')
  addBone('head','neck')
  for(const side of ['_l','_r']){
    addBone(`shoulder${side}`,'spine_03')
    addBone(`upperarm${side}`,`shoulder${side}`)
    addBone(`lowerarm${side}`,`upperarm${side}`)
    addBone(`hand${side}`,`lowerarm${side}`)
    addBone(`upperleg${side}`,'hip')
    addBone(`lowerleg${side}`,`upperleg${side}`)
    addBone(`foot${side}`,`lowerleg${side}`)
    addBone(`ball${side}`,`foot${side}`)
    for(const digit of ['thumb','index','middle','ring','pinky']){
      addBone(`${digit}_01${side}`,`hand${side}`)
      addBone(`${digit}_02${side}`,`${digit}_01${side}`)
      addBone(`${digit}_03${side}`,`${digit}_02${side}`)
    }
  }
  const table={bones,bind,index}
  const uniforms={
    sun:u(new T.Vector3(.26,.225,-.94).normalize()),paint:u(1),wind:u(.65),
    night:u(0),lit:u(1),time:u(0),...shared,
    art:u(print()),twill:u(denim()),costume:u(0),
    look:u(new T.Vector4()),motion:u(new T.Vector4()),recognition:u(new T.Vector3()),
    flow:u(new T.Vector3()),curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))
  }
  const unlit=material=>{
    const map=material.map||null
    if(map)map.colorSpace=T.SRGBColorSpace
    const basic=new T.MeshBasicMaterial({
      color:material.color?.clone()||new T.Color(0xffffff),
      map,alphaMap:material.alphaMap||null,transparent:material.transparent,
      opacity:material.opacity,alphaTest:material.alphaTest,side:material.side,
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
  const animate=movement({table,root,uniforms,feet,eyes})
  for(const joint of actualRest){
    joint.proxyQuaternion=joint.proxy.quaternion.clone()
  }
  const follow=hairSpring(table,root)
  const hold=poseHold(bones)
  const direct=director()
  const wrists=[new T.Vector3(),new T.Vector3()]
  const player={root,feet,eyes,wrists,action:null,wallContacts:wallContacts(table),
    cadence,pace:hold.pace,get outfit(){return worn},wear}
  let worn=dusk
  function wear(set){
    if(typeof set==='string')set=outfit(set)
    worn=set||dusk
  }
  function update(t,dt,speed,reset,action){
    player.action=action
    action=direct(action,dt,reset)
    hold.restore()
    animate(t,dt,speed,reset,action)
    follow(dt,reset,uniforms.curlLag.value)
    if(hold.apply(t,dt,reset,action,feet.stunt))root.updateMatrixWorld(true)
    for(const joint of actualRest){
      const delta=joint.proxyQuaternion.clone().invert().multiply(joint.proxy.quaternion)
      joint.actual.quaternion.copy(joint.quaternion).multiply(delta).normalize()
    }
    root.updateMatrixWorld(true)
    for(let i=0;i<2;i++){
      const hand=actualRest.find(joint=>joint.actual.name===`hand${i===0?'_l':'_r'}`)?.actual
      if(!hand)throw new Error('Suit rig is missing hand')
      hand.getWorldPosition(wrists[i])
    }
    feet.stroke=0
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
  if(asset.scene.userData.riggedSuit)return riggedPlayer(asset,shared)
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
