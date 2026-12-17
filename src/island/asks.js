// What the page asks of its workers for the city itself. The first of it is
// asked twice: ahead, before the page's own stages, and again when a stage
// needs the answer, which takes the first one over if the messages are
// equal (pool.js). Both write them here, so they are.
// path: a file's address; pads: vertex fields padded (render/pad.js).
export function asks({index,path,low,pads = false}) {
  const {grid,bands,files} = index, base = String(path(files.base)), far = String(path(files.far))
  return {
    base:() => ({kind:'base',url:base}),
    // The far outlines of regions of tiles, whole; simple: their boxes
    // only, with the towers.
    far:(regions,simple = false) => ({kind:'far',url:far,grid,bands,pads,regions:regions.map(r => r.cells),...simple ? {simple:true,towers:true} : {}}),
    // entry: a tile's, from the index; detail: which of its layers.
    tile:(entry,detail = 'base') => ({kind:'tile',url:String(path(entry[2])),bands,base,low,pads,detail}),
    // A tile that could not be built: its boxes from the far tier.
    solid:(i,j) => ({kind:'solid',url:far,grid,bands,i,j})
  }
}
