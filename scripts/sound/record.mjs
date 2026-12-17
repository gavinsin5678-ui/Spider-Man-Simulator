// npm run sound [-- music|city]
// No samples, VSTs, Python packages or network. ffmpeg supplies libmp3lame.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { guard, durations, lengths, starts } from '../../src/sound/scene.js'

const rate = 48000
const toSamples = t => Math.round(t*rate)
const out = fileURLToPath(new URL('../../out/sound/',import.meta.url))
mkdirSync(out,{recursive:true})
const probe=spawnSync('ffmpeg',['-version'],{stdio:'ignore'})
if(probe.error && probe.error.code!=='ENOENT')throw probe.error
if(!probe.error && probe.status!==0)throw new Error('Could not verify ffmpeg availability')
const hasFfmpeg=!probe.error

function writeSilent(name,frames,channels){
  const path=out+name+'.mp3'
  // Keep the CI fallback compact; sound.js expands this marked WAV at load time.
  const dataBytes=rate*channels*2
  const marker=Buffer.from('swingverse-silent')
  const padding=marker.length%2
  const dataOffset=52+marker.length+padding
  if(dataOffset+dataBytes-8>0xffffffff)throw new Error('Silent WAV is too large')
  const wav=Buffer.alloc(dataOffset+dataBytes)
  wav.write('RIFF',0)
  wav.writeUInt32LE(wav.length-8,4)
  wav.write('WAVEfmt ',8)
  wav.writeUInt32LE(16,16)
  wav.writeUInt16LE(1,20)
  wav.writeUInt16LE(channels,22)
  wav.writeUInt32LE(rate,24)
  wav.writeUInt32LE(rate*channels*2,28)
  wav.writeUInt16LE(channels*2,32)
  wav.writeUInt16LE(16,34)
  wav.write('LIST',36)
  wav.writeUInt32LE(marker.length,40)
  marker.copy(wav,44)
  wav.write('data',dataOffset-8)
  wav.writeUInt32LE(dataBytes,dataOffset-4)
  writeFileSync(path,wav)
  console.log(path+` (silent WAV fallback for ${frames/rate}s clip; ffmpeg unavailable)`)
}

// Guard bands keep the MP3 synthesis windows continuous across each
// individual loop boundary, including the first and last bars.
function pad(dest,channels,start) {
  const length = channels[0].length
  const offset = toSamples(start)
  const size = toSamples(guard)
  for (const [ch,samples] of channels.entries()) {
    for (let i=-size; i<length+size; i++) {
      const fade = Math.min(1,(i+size)/480,(length+size-i-1)/480)
      dest[(offset+i)*channels.length+ch] = samples[(i+length)%length]*fade
    }
  }
}

async function encode(name,samples,channels,kbps) {
  const path = out+name+'.mp3'
  const recording = out+name+'-'+process.pid+'.mp3'
  const ff = spawn('ffmpeg',['-nostdin','-v','error','-y',
    '-f','f32le','-ar',String(rate),'-ac',String(channels),'-i','-',
    '-c:a','libmp3lame','-abr',channels===1?'1':'0','-b:a',kbps+'k','-compression_level','0',recording],
    {stdio:['pipe','inherit','inherit']})
  ff.stdin.end(Buffer.from(samples.buffer))
  const [status] = await once(ff,'close')
  if (status!==0) throw new Error('MP3 encode failed')
  renameSync(recording,path)
  console.log(path)
}

const only = process.argv[2]
if (!only || only==='music') {
  if(!hasFfmpeg)writeSilent('rooftops',toSamples(lengths.music),2)
  else {
    const { score } = await import('./score.mjs')
    const stereo = new Float32Array(toSamples(lengths.music)*2)
    pad(stereo,score(),guard)
    // Bass and drums need fewer bits than the minutes they fill: about 3.4 MB.
    await encode('rooftops',stereo,2,128)
  }
}
if (!only || only==='city') {
  if(!hasFfmpeg)writeSilent('crossings',toSamples(lengths.city),1)
  else {
    const { foley } = await import('./foley.mjs')
    const bank = new Float32Array(toSamples(lengths.city))
    const { lift, drive } = await import('./score.mjs')
    const sounds = {...foley(),lift:lift(),drive:drive()}
    for (const [name,length] of Object.entries(durations)) {
      if (sounds[name]?.length!==toSamples(length)) throw new Error('Bad clip duration for '+name)
      pad(bank,[sounds[name]],starts[name])
    }
    // Average bitrate leaves space for more detail in impacts and the
    // flight music, borrowing bits from the quieter ambient beds.
    await encode('crossings',bank,1,83)
  }
}
