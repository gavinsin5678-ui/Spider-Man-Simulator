import {Document} from '@gltf-transform/core'
import sharp from 'sharp'
import {Matrix4,Quaternion,Vector3} from 'three'

export async function placeholder(){
  const doc=new Document(),scene=doc.createScene('Scene'),buffer=doc.createBuffer('placeholder')
  const bones=[],byName=new Map()
  function bone(name,parent,local){
    const node=doc.createNode(name).setTranslation(local)
    if(parent)parent.node.addChild(node)
    else scene.addChild(node)
    const position=new Vector3(...local)
    if(parent)position.add(parent.position)
    const entry={node,name,position}
    bones.push(entry)
    byName.set(name,node)
    return entry
  }
  const root=bone('root',null,[0,0,0])
  const hip=bone('hip',root,[0,.91,0])
  const spine1=bone('spine_01',hip,[0,.12,0])
  const spine2=bone('spine_02',spine1,[0,.15,0])
  const spine3=bone('spine_03',spine2,[0,.16,0])
  const neck=bone('neck',spine3,[0,.16,0])
  bone('head',neck,[0,.13,0])
  const sides=[]
  for(const [suffix,side] of [['_l',1],['_r',-1]]){
    const upperLeg=bone('upperleg'+suffix,hip,[side*.105,-.04,0])
    const lowerLeg=bone('lowerleg'+suffix,upperLeg,[0,-.39,0])
    const twist=bone('lowerleg_twist'+suffix,lowerLeg,[0,-.19,0])
    const foot=bone('foot'+suffix,twist,[0,-.10,0])
    bone('ball'+suffix,foot,[0,0,.13])
    const shoulder=bone('shoulder'+suffix,spine3,[side*.22,.02,0])
    const upperArm=bone('upperarm'+suffix,shoulder,[side*.10,0,0])
    const lowerArm=bone('lowerarm'+suffix,upperArm,[side*.24,0,0])
    const hand=bone('hand'+suffix,lowerArm,[side*.22,0,0])
    sides.push({suffix,side,upperLeg,lowerLeg,twist,foot,shoulder,lowerArm,hand})
    for(const [i,digit] of ['index','middle','ring','pinky','thumb'].entries()){
      const start=digit==='thumb'?[side*.045,-.012,.025]:[side*(i-2)*.018,-.012,.045]
      let parent=hand
      for(let joint=1;joint<=3;joint++){
        parent=bone(`${digit}_0${joint}${suffix}`,parent,
          joint===1?start:[side*.006,0,.027])
      }
      bone(`${digit}_end${suffix}`,parent,[side*.004,0,.018])
    }
  }

  const position=[],normal=[],uv=[],joints=[],weights=[],indices=[]
  function ellipsoid(center,radii,boneName,rotation=new Quaternion(),segments=10,rings=8){
    const boneIndex=bones.findIndex(entry=>entry.name===boneName)
    if(boneIndex<0)throw new Error(`Unknown placeholder joint: ${boneName}`)
    const offset=position.length/3,origin=new Vector3(...center)
    for(let row=0;row<=rings;row++){
      const theta=Math.PI*row/rings
      for(let col=0;col<=segments;col++){
        const phi=2*Math.PI*col/segments
        const unit=new Vector3(Math.sin(theta)*Math.cos(phi),Math.cos(theta),Math.sin(theta)*Math.sin(phi))
        const point=new Vector3(unit.x*radii[0],unit.y*radii[1],unit.z*radii[2])
          .applyQuaternion(rotation).add(origin)
        const n=new Vector3(unit.x/radii[0],unit.y/radii[1],unit.z/radii[2])
          .applyQuaternion(rotation).normalize()
        position.push(point.x,point.y,point.z)
        normal.push(n.x,n.y,n.z)
        uv.push(col/segments,1-row/rings)
        joints.push(boneIndex,0,0,0)
        weights.push(1,0,0,0)
      }
    }
    for(let row=0;row<rings;row++)for(let col=0;col<segments;col++){
      const a=offset+row*(segments+1)+col,b=a+segments+1,c=b+1,d=a+1
      if(row)indices.push(a,d,b)
      if(row<rings-1)indices.push(b,d,c)
    }
  }
  function segment(a,b,radius,boneName,depth=radius){
    const start=new Vector3(...a),end=new Vector3(...b),axis=end.clone().sub(start)
    const rotation=new Quaternion().setFromUnitVectors(new Vector3(0,1,0),axis.clone().normalize())
    ellipsoid(start.add(end).multiplyScalar(.5).toArray(),
      [radius,axis.length()*.58,depth],boneName,rotation,10,8)
  }

  ellipsoid([0,.91,0],[.20,.14,.12],'hip')
  ellipsoid([0,1.25,0],[.22,.33,.13],'spine_03')
  ellipsoid([0,1.61,0],[.075,.10,.08],'neck')
  ellipsoid([0,1.76,.005],[.125,.155,.115],'head')
  for(const {suffix,side} of sides){
    const x=side*.105
    segment([x,.87,0],[x,.48,0],.09,'upperleg'+suffix,.105)
    segment([x,.48,0],[x,.10,0],.069,'lowerleg'+suffix,.08)
    ellipsoid([x,.09,.055],[.067,.045,.145],'foot'+suffix)
    ellipsoid([x,.13,.02],[.068,.036,.07],'lowerleg_twist'+suffix)
    ellipsoid([x,.055,.17],[.04,.024,.062],'ball'+suffix)
    ellipsoid([side*.245,1.38,0],[.105,.105,.12],'shoulder'+suffix)
    segment([side*.28,1.38,0],[side*.52,1.38,0],.067,'upperarm'+suffix,.075)
    segment([side*.52,1.38,0],[side*.73,1.38,0],.052,'lowerarm'+suffix,.057)
    ellipsoid([side*.78,1.38,.015],[.063,.045,.032],'hand'+suffix)
    for(const [i,digit] of ['index','middle','ring','pinky','thumb'].entries()){
      const baseX=side*(.775+(digit==='thumb'?.045:(i-2)*.018))
      const z=digit==='thumb'?.04:.07
      for(let joint=1;joint<=3;joint++){
        const name=`${digit}_0${joint}${suffix}`
        ellipsoid([baseX+side*.007*joint,1.368,z+.027*joint],
          [.012-joint*.002,.012,.018],name,new Quaternion(),6,4)
      }
      ellipsoid([baseX+side*.03,1.368,z+.105],[.007,.009,.012],
        `${digit}_end${suffix}`,new Quaternion(),6,4)
    }
  }

  const image=await sharp(Buffer.from([
    60,220,205,255, 35,170,165,255,
    235,105,95,255, 55,75,140,255
  ]),{raw:{width:2,height:2,channels:4}}).png().toBuffer()
  const texture=doc.createTexture('placeholder-color').setImage(image).setMimeType('image/png')
  const material=doc.createMaterial('placeholder-material').setBaseColorTexture(texture)
  const mesh=doc.createMesh('placeholder-body')
  const primitive=doc.createPrimitive().setMaterial(material)
  function accessor(name,array,type){
    return doc.createAccessor(name).setArray(array).setType(type).setBuffer(buffer)
  }
  primitive.setAttribute('POSITION',accessor('positions',new Float32Array(position),'VEC3'))
  primitive.setAttribute('NORMAL',accessor('normals',new Float32Array(normal),'VEC3'))
  primitive.setAttribute('TEXCOORD_0',accessor('uvs',new Float32Array(uv),'VEC2'))
  primitive.setAttribute('JOINTS_0',accessor('joints',new Uint16Array(joints),'VEC4'))
  primitive.setAttribute('WEIGHTS_0',accessor('weights',new Float32Array(weights),'VEC4'))
  primitive.setIndices(accessor('indices',new Uint32Array(indices),'SCALAR'))
  mesh.addPrimitive(primitive)
  const model=doc.createNode('Carla').setMesh(mesh)
  const skin=doc.createSkin('placeholder-skeleton').setSkeleton(root.node)
  for(const {node} of bones)skin.addJoint(node)
  model.setSkin(skin)
  scene.addChild(model)
  const inverseBind=[]
  for(const {position:at} of bones)
    inverseBind.push(...new Matrix4().makeTranslation(-at.x,-at.y,-at.z).toArray())
  skin.setInverseBindMatrices(accessor('inverse-bind-matrices',new Float32Array(inverseBind),'MAT4'))

  const animation=doc.createAnimation('Walk')
  const times=accessor('walk-times',new Float32Array([0,.5,1]),'SCALAR')
  for(const [name,phase] of [['upperleg_l',0],['upperleg_r',Math.PI]]){
    const values=[]
    for(const t of [0,.5,1]){
      const angle=Math.sin(t*Math.PI*2+phase)*.24
      values.push(Math.sin(angle/2),0,0,Math.cos(angle/2))
    }
    const output=accessor(name+'-walk-rotation',new Float32Array(values),'VEC4')
    const sampler=doc.createAnimationSampler(name+'-walk').setInput(times).setOutput(output).setInterpolation('LINEAR')
    animation.addSampler(sampler)
    animation.addChannel(doc.createAnimationChannel(name+'-walk').setTargetNode(byName.get(name))
      .setTargetPath('rotation').setSampler(sampler))
  }
  return doc
}
