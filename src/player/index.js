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

  const unlit=material=>{
    if(!material)return new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide})
    const map=material.map||null
    if(map)map.colorSpace=T.SRGBColorSpace
    const basic=new T.MeshBasicMaterial({
      color:map?0xffffff:(material.color?.clone()||0xd4af37),
      map,alphaMap:material.alphaMap||null,transparent:Boolean(material.transparent),
      opacity:material.opacity??1,alphaTest:material.alphaTest??0,side:T.DoubleSide,
      vertexColors:Boolean(material.vertexColors),depthWrite:material.depthWrite??true,
      depthTest:material.depthTest??true,toneMapped:true
    })
    basic.name=material.name||''
    return basic
  }

  const bones=[]
  scene.traverse(object=>{
    if(object.isBone)bones.push(object)
    if(!object.isMesh)return
    object.frustumCulled=false
    object.visible=true
    object.castShadow=true
    object.receiveShadow=true
    const materials=Array.isArray(object.material)?object.material:[object.material]
    object.material=Array.isArray(object.material)?materials.map(unlit):unlit(object.material)
  })

  const bounds=new T.Box3().setFromObject(scene)
  const height=bounds.max.y-bounds.min.y
  const scale=(height>0&&Number.isFinite(height))?(1.75/height):1
  fitRoot.scale.setScalar(scale)
  fitRoot.position.y=Number.isFinite(bounds.min.y)?(-bounds.min.y*scale):0
  fitRoot.updateMatrixWorld(true)

  const findBone=(...patterns)=>{
    for(const p of patterns){
      const match=bones.find(b=>p.test(b.name.toLowerCase()))
      if(match)return match
    }
    const fallback=new T.Object3D()
    fallback.position.set(0,1,0)
    fitRoot.add(fallback)
    return fallback
  }

  const feetBones=[
    findBone(/foot.*l/,/l.*foot/,/ankle.*l/,/toe.*l/),
    findBone(/foot.*r/,/r.*foot/,/ankle.*r/,/toe.*r/)
  ]
  const hands=[
    findBone(/hand.*l/,/l.*hand/,/wrist.*l/),
    findBone(/hand.*r/,/r.*hand/,/wrist.*r/)
  ]
  const head=findBone(/head/,/neck/)

  const feet=[new T.Vector3(),new T.Vector3()]
  const eyes=new T.Vector3()
  const wrists=[new T.Vector3(),new T.Vector3()]
  const contactBones=[...feetBones,...hands]
  const contactPoints=contactBones.map(()=>new T.Vector3())
  const up=new T.Vector3(0,1,0)
  const localVelocity=new T.Vector3()
  const pace=createFlow()
  let worn=dusk
  const player={root,feet,eyes,wrists,action:null,cadence,pace,
    wallContacts,get outfit(){return worn},wear}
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

export function makePlayer(asset, shared = {}, look = {}) {
  return riggedPlayer(asset)
}