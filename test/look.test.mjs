import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,ShaderMaterial,CustomBlending,OneFactor,DstAlphaFactor,
  SrcAlphaFactor,OneMinusSrcAlphaFactor} from 'three'
import {look,levels} from '../src/render/look.js'

function stage(low=false){
  const ticks=[]
  const camera=new PerspectiveCamera(44,16/9,.1,7800)
  camera.position.set(0,2,10)
  camera.lookAt(0,2,0)
  camera.updateMatrixWorld()
  const ctx={low,camera,u:{time:{value:0},paint:{value:1}},tick:fn=>ticks.push(fn)}
  const style=look(ctx)
  const frame=(t,dt=1/60)=>{
    ctx.u.time.value=t
    for(const fn of ticks)fn(t,dt,camera)
  }
  return {ctx,style,frame}
}

test('quality levels scale every effect and low machines start lower',()=>{
  const {ctx,style,frame}=stage()
  assert.equal(style.level,2)
  assert.equal(stage(true).style.level,1)
  frame(0)
  assert.equal(ctx.u.tone.value.x,1)
  assert.equal(ctx.u.press.value.x,1)
  style.quality(0)
  frame(1/60)
  assert.equal(ctx.u.tone.value.x,0,'dots are shed')
  assert.equal(ctx.u.tone.value.y,0,'hatching is shed')
  assert.equal(ctx.u.press.value.z,0,'doubled plates are shed')
  assert.equal(ctx.u.grade.value.z,1,'the mirrored glass stays')
  assert.equal(style.quality(9),levels.length-1)
  for(const level of levels)assert.deepEqual(Object.keys(level),Object.keys(levels[0]))
})

test('no level lifts the shade or veils the far city',()=>{
  for(const level of levels){
    assert.equal(level.group,0,'shade keeps its depth')
    assert.equal(level.layers,0,'the far city keeps its drawing')
  }
  for(const low of [false,true]){
    const {ctx,style,frame}=stage(low)
    for(let n=0;n<levels.length;n++){
      style.quality(n)
      frame(n/60)
      assert.equal(ctx.u.grade.value.x,0)
      assert.equal(ctx.u.grade.value.w,0)
      assert.equal(ctx.u.mist.value.x,0)
    }
    style.set('group',1)
    frame(1)
    assert.equal(ctx.u.grade.value.x,1,'one gain can still be raised alone')
  }
})

test('one gain can be changed alone and the base rendering turns the print off',()=>{
  const {ctx,style,frame}=stage()
  style.set('hatch',.25)
  frame(0)
  assert.equal(ctx.u.tone.value.y,.25)
  assert.equal(ctx.u.tone.value.x,1)
  ctx.u.paint.value=0
  frame(1/60)
  for(const name of ['tone','grade'])assert.equal(ctx.u[name].value.x,0)
  assert.equal(ctx.u.mist.value.x,0)
  assert.equal('extra' in ctx.u,false,'screen-space effects are not exposed')
})

test('the layered air carries its gain and the hour of the day',()=>{
  const {ctx,style,frame}=stage()
  frame(0)
  assert.deepEqual(ctx.u.mist.value.toArray(),[0,0],'off until asked for; no hour is given: sunset')
  ctx.u.dusk={value:.4}
  style.set('layers',.5)
  frame(1/60)
  assert.deepEqual(ctx.u.mist.value.toArray(),[.5,.4])
  style.set('layers',0)
  frame(2/60)
  assert.equal(ctx.u.mist.value.x,0,'distance flats and haze steps are shed together')
})

test('a shaft of light adds its colour and marks only the scenery behind it',()=>{
  const {ctx}=stage()
  const material=ctx.beam(new ShaderMaterial())
  assert.equal(material.blending,CustomBlending)
  assert.equal(material.depthWrite,false,'no depth: no line is inked round it')
  assert.deepEqual([material.blendSrc,material.blendDst],[OneFactor,OneFactor],'colour is added')
  // Alpha out is the alpha behind times one plus the strength: the
  // runner, at zero, stays the runner, and scenery, at one, rises above one.
  assert.deepEqual([material.blendSrcAlpha,material.blendDstAlpha],[DstAlphaFactor,OneFactor])
  const sign=ctx.mark(new ShaderMaterial())
  assert.deepEqual([sign.blendSrc,sign.blendDst],[SrcAlphaFactor,OneMinusSrcAlphaFactor],'a painted sign covers')
  assert.deepEqual([sign.blendSrcAlpha,sign.blendDstAlpha],[DstAlphaFactor,OneFactor],'and is marked the same way')
  assert.equal(sign.depthWrite,false)
})

test('the render style has no comic overlay or impact-hold hooks',()=>{
  const {ctx,style}=stage()
  for(const name of ['extra','burst','dash','panel'])assert.equal(name in ctx.u,false)
  for(const name of ['flourish','held','cut'])assert.equal(name in style,false)
  assert.equal('flourish' in ctx,false)
})

test('the print is shed as the picture shrinks and returns as it grows back',()=>{
  const {style}=stage()
  const seen=[]
  for(const scale of [1,.9,.81,.75,.66,.75,.85,.9,.97,1])seen.push((style.fit(scale),style.level))
  assert.deepEqual(seen,[2,2,1,1,0,0,1,1,2,2])
  const low=stage(true).style
  low.fit(.66)
  assert.equal(low.level,0)
  low.fit(1)
  assert.equal(low.level,1,'a slow machine never climbs past its own level')
  low.fit(.66)
  low.quality(2)
  assert.equal(low.level,0,'a chosen level waits for the picture to grow back')
})
