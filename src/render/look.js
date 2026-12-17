import {Vector2,Vector4,MathUtils,CustomBlending,AddEquation,OneFactor,DstAlphaFactor,
  SrcAlphaFactor,OneMinusSrcAlphaFactor} from 'three'

const {clamp}=MathUtils

// Every printed effect has one gain. A level is a preset of all of them,
// so a slow machine can shed the print before it sheds resolution.
//   screen  dots on half-lit and lamplit surfaces    hatch  lines in shadow
//   ink     contour and crease lines                  plates colour layers out of register
//   ghost   doubled plates on fast motion             group  tone families, warm light, violet shade
//   rim     hot edge of a cast shadow, lit corners    glass  sky mirrored in dark panes
//   rooms   varied lamp colours behind windows        layers stepped haze between skylines
//   glow    screened halo of lamps and signs
// The tone groups and the layered air are off at every level: they lift
// the shade into a pale violet and veil the far city, and the evening
// loses its dark canyons and its contrast. look.set() can still raise them.
export const levels=[
  {screen:0,hatch:0,ink:.6,plates:.7,ghost:0,group:0,rim:.6,glass:1,rooms:1,layers:0,glow:0},
  {screen:.8,hatch:.8,ink:1,plates:1,ghost:.7,group:0,rim:1,glass:1,rooms:1,layers:0,glow:.7},
  {screen:1,hatch:1,ink:1,plates:1,ghost:1,group:0,rim:1,glass:1,rooms:1,layers:0,glow:1}
]
// Distance between dots as a fraction of the picture height.
const pitch=1/96
export function look(ctx){
  const {u,camera}=ctx
  const gain={...levels[2]}
  const tone=u.tone={value:new Vector4()}
  const grade=u.grade={value:new Vector4()}
  const press=u.press={value:new Vector4()}
  // The gain of the layered air, and the hour without the shade of a canyon.
  const mist=u.mist={value:new Vector2()}
  let level=2

  let chosen=2,ceiling=2
  function quality(n){
    chosen=clamp(Math.round(n),0,levels.length-1)
    level=Math.min(chosen,ceiling)
    Object.assign(gain,levels[level])
    return level
  }
  // The frame clock shrinks the picture when a machine falls behind.
  // The print goes with it: screens and doubled plates first, then the
  // halos and accents. scale is the side of the picture as a share of
  // its full size. The print returns once the picture has grown back.
  function fit(scale){
    const next=scale<.7?0:scale<.8?Math.min(ceiling,1):scale<.88?1:scale<.96?Math.max(ceiling,1):2
    if(next===ceiling)return
    ceiling=next
    quality(chosen)
  }
  ctx.tick(()=>{
    const paint=u.paint.value
    const fov=2*Math.tan(camera.fov*Math.PI/360)
    tone.value.set(gain.screen*paint,gain.hatch*paint,fov*pitch,gain.rooms*paint)
    grade.value.set(gain.group*paint,gain.rim*paint,gain.glass*paint,gain.layers*paint)
    press.value.set(gain.ink,gain.plates,gain.ghost,gain.glow)
    mist.value.set(gain.layers*paint,u.dusk?.value??0)
  })
  // ctx.beam(material) makes a material a shaft of light for the picture:
  // a column, a ray, a gate of light drawn by any part of the game. Its
  // colour is added to what is behind it, and the picture knows where it
  // shines: the colour plates stay in register there, and none of it is
  // dragged into the strokes of a wall going by. The shader writes the
  // light already multiplied by its strength, with that strength, from
  // 0 to 1, as alpha. No line is inked round it: it writes no depth.
  function beam(material){
    return Object.assign(material,{transparent:true,depthWrite:false,blending:CustomBlending,blendEquation:AddEquation,
      blendSrc:OneFactor,blendDst:OneFactor,blendSrcAlpha:DstAlphaFactor,blendDstAlpha:OneFactor})
  }
  // ctx.mark(material) is the same for a sign painted over the picture,
  // a ring to fly through or an arrow: it covers what is behind it by
  // its alpha as paint does, and the picture treats it as it treats a
  // shaft. The shader writes its colour and, as alpha, its cover.
  function sign(material){
    return Object.assign(beam(material),{blendSrc:SrcAlphaFactor,blendDst:OneMinusSrcAlphaFactor})
  }
  quality(ctx.low?1:2)
  ctx.beam=beam
  ctx.mark=sign
  ctx.look={
    gain,levels,quality,fit,
    get level(){return level},
    set(name,value){if(name in gain)gain[name]=+value},
  }
  if(typeof __CAPTURE__!=='undefined'&&__CAPTURE__)globalThis.look=ctx.look
  return ctx.look
}
