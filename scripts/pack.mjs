// Assemble the classic suit and city paintings in one scene resource. The
// armored suit and any additional people get independent on-demand packs.
import {existsSync} from 'node:fs'
import {writeFile,mkdir,readdir,rm} from 'node:fs/promises'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {dedup,meshopt,prune,resample} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})

async function encode(doc){
  doc.setLogger(new Logger(Logger.Verbosity.ERROR))
  await doc.transform(prune(),dedup(),resample(),
    meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
  return Buffer.from(await io.writeBinary(doc))
}

function canonicalBone(name){
  const short=name.split(':').at(-1).replace(/^mixamorig\d*/i,'').replace(/^\d+/,'').replace(/_\d+$/,'')
  const key=short.toLowerCase().replace(/[^a-z0-9]/g,'')
  const aliases={
    hips:'hip',hip:'hip',root:'root',rootjoint:'root',
    bip001pelvis:'hip',
    spine:'spine_02',spine1:'spine_03',spine2:'spine_03',
    bip001spine:'spine_02',bip001spine1:'spine_03',
    neck:'neck',bip001neck:'neck',head:'head',bip001head:'head',
    leftshoulder:'shoulder_l',leftclavicle:'shoulder_l',shoulderleft:'shoulder_l',
    rightshoulder:'shoulder_r',rightclavicle:'shoulder_r',shoulderright:'shoulder_r',
    leftarm:'upperarm_l',leftupperarm:'upperarm_l',upperarmleft:'upperarm_l',
    rightarm:'upperarm_r',rightupperarm:'upperarm_r',upperarmright:'upperarm_r',
    leftforearm:'lowerarm_l',leftlowerarm:'lowerarm_l',lowerarmleft:'lowerarm_l',
    rightforearm:'lowerarm_r',rightlowerarm:'lowerarm_r',lowerarmright:'lowerarm_r',
    lefthand:'hand_l',handleft:'hand_l',righthand:'hand_r',handright:'hand_r',
    leftupleg:'upperleg_l',leftthigh:'upperleg_l',thighleft:'upperleg_l',
    rightupleg:'upperleg_r',rightthigh:'upperleg_r',thighright:'upperleg_r',
    leftleg:'lowerleg_l',leftcalf:'lowerleg_l',calfleft:'lowerleg_l',
    rightleg:'lowerleg_r',rightcalf:'lowerleg_r',calfright:'lowerleg_r',
    leftfoot:'foot_l',footleft:'foot_l',rightfoot:'foot_r',footright:'foot_r',
    lefttoe:'ball_l',lefttoebase:'ball_l',righttoe:'ball_r',righttoebase:'ball_r'
  }
  if(aliases[key])return aliases[key]
  const bip=short.match(/^Bip001 ([LR]) (Thigh|Calf|Foot|Toe0|Clavicle|UpperArm|Forearm|Hand|Finger\d+)$/i)
  if(bip){
    const side=bip[1].toLowerCase()==='l'?'l':'r',part=bip[2].toLowerCase()
    if(part==='thigh')return `upperleg_${side}`
    if(part==='calf')return `lowerleg_${side}`
    if(part==='foot')return `foot_${side}`
    if(part==='toe0')return `ball_${side}`
    if(part==='clavicle')return `shoulder_${side}`
    if(part==='upperarm')return `upperarm_${side}`
    if(part==='forearm')return `lowerarm_${side}`
    if(part==='hand')return `hand_${side}`
    const digits=part.slice(6)
    const number=Number(digits[0])
    const digit=['thumb','index','middle','ring','pinky'][number]
    const segment=digits.length>1?2:1
    return `${digit}_0${segment}_${side}`
  }
  return name
}

async function suit(path){
  const doc=await io.read(path)
  const root=doc.getRoot()
  const skins=root.listSkins()
  if(skins.length!==1)throw Error('Expected one suit skeleton: '+path)
  const [skin]=skins
  for(const node of root.listNodes()){
    const mesh=node.getMesh()
    if(!mesh)continue
    const weighted=mesh.listPrimitives().some(primitive=>
      primitive.getAttribute('JOINTS_0')&&primitive.getAttribute('WEIGHTS_0'))
    if(weighted&&!node.getSkin())node.setSkin(skin)
  }
  for(const bone of skin.listJoints())bone.setName(canonicalBone(bone.getName()))
  for(const animation of root.listAnimations())animation.dispose()
  const {descriptor,bytes}=split(await encode(doc))
  const bound=descriptor.nodes.filter(node=>node.mesh!==undefined)
  if(!descriptor.skins?.length||!bound.length||descriptor.animations?.length||
    !descriptor.extensionsRequired.includes('EXT_meshopt_compression'))
    throw Error('Unexpected suit rig '+path+': '+JSON.stringify({
      meshes:bound.length,skins:descriptor.skins?.length||0,
      animations:descriptor.animations?.length||0,required:descriptor.extensionsRequired
    }))
  const joints=new Set(descriptor.skins[0].joints.map(index=>descriptor.nodes[index]?.name))
  const required=['root','hip','spine_02','spine_03','neck','head']
  for(const side of ['_l','_r']){
    required.push(`shoulder${side}`,`upperarm${side}`,`lowerarm${side}`,`hand${side}`,
      `upperleg${side}`,`lowerleg${side}`,`foot${side}`,`ball${side}`)
    for(const digit of ['thumb','index','middle','ring','pinky'])
      required.push(`${digit}_01${side}`,`${digit}_02${side}`)
  }
  const missing=required.filter(name=>!joints.has(name))
  if(missing.length)throw Error('Suit rig is missing joints: '+missing.join(', '))
  if(bound.some(node=>descriptor.meshes[node.mesh].primitives.some(primitive=>
    primitive.attributes.JOINTS_0===undefined||primitive.attributes.WEIGHTS_0===undefined)))
    throw Error('Suit mesh has no joint weights: '+path)
  descriptor.skins=[descriptor.skins[0]]
  for(const node of bound)node.skin=0
  return {descriptor,bytes}
}

// The scene index contains the glTF description. Only the embedded buffer
// follows the paintings, without a model container or any external URIs.
function split(bytes){
  const end=20+bytes.readUInt32LE(12)
  const descriptor=JSON.parse(bytes.subarray(20,end))
  if(bytes.toString('ascii',end+4,end+7)!=='BIN'||
    bytes.readUInt32LE(end)+end+8!==bytes.length||
    [...descriptor.buffers,...descriptor.images].some(x=>x.uri))throw Error('Invalid scene block')
  return {descriptor,bytes:bytes.subarray(end+8)}
}

async function pack(){
  const {descriptor,bytes}=await suit('art/people/classic.glb')
  const paintings=[],images=[]
  async function add(name,path){
    if(paintings.some(([key])=>key===name))throw Error('Duplicate painting '+name)
    const image=await sharp(path).webp({quality:96,alphaQuality:100,smartSubsample:true}).toBuffer()
    paintings.push([name,image.length])
    images.push(image)
    console.log(name,Math.round(image.length/1024)+' KiB')
  }
  await add('sundown','art/sundown.webp')
  await add('east','art/east.webp')
  await add('flight','art/flight.webp')
  const index=Buffer.from(JSON.stringify({paintings,descriptor}))
  const header=Buffer.alloc(4)
  header.writeUInt32LE(index.length)
  const pack=Buffer.concat([header,index,...images,bytes])
  await mkdir('out',{recursive:true})
  await writeFile('out/pack.bin',pack)
  console.log('Scene',Math.round(pack.length/1024)+' KiB')
}

// The armored suit and any additional people are fetched as separate packs.
async function people(){
  const names=(await readdir('out/scans/people').catch(()=>[])).filter(f=>/^[a-z]+\.glb$/.test(f)).sort()
  await rm('out/people',{recursive:true,force:true})
  await mkdir('out/people',{recursive:true})
  const armored=await suit('art/people/armored.glb')
  const armoredIndex=Buffer.from(JSON.stringify({paintings:[],descriptor:armored.descriptor}))
  const armoredHeader=Buffer.alloc(4)
  armoredHeader.writeUInt32LE(armoredIndex.length)
  await writeFile('out/people/iron-spider.bin',Buffer.concat([armoredHeader,armoredIndex,armored.bytes]))
  console.log('iron-spider',Math.round((armoredHeader.length+armoredIndex.length+armored.bytes.length)/1024)+' KiB')
  for(const file of names){
    const doc=await io.read('out/scans/people/'+file)
    for(const animation of doc.getRoot().listAnimations())animation.dispose()
    const {descriptor,bytes}=split(await encode(doc))
    if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||descriptor.images.length!==1||
      descriptor.animations?.length||
      !descriptor.extensionsRequired.includes('EXT_meshopt_compression'))throw Error('Unexpected person '+file)
    const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
    const header=Buffer.alloc(4)
    header.writeUInt32LE(index.length)
    const pack=Buffer.concat([header,index,bytes])
    await writeFile('out/people/'+file.replace('.glb','.bin'),pack)
    console.log(file.replace('.glb',''),Math.round(pack.length/1024)+' KiB')
  }
}

await pack()
await people()
