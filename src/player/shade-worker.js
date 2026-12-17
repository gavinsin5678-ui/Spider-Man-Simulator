// The figure's shadow index, simplified off the page's thread (shade.js).
import { simpler } from './simplify.js'

self.onmessage = async ({data:{id,index,position}}) => {
  try {
    const out = await simpler(index,position)
    self.postMessage({id,index:out},[out.buffer])
  } catch {
    self.postMessage({id,index:null})
  }
}
