const test = require('node:test')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const {createServer, startupMessage} = require('./server')
const {once} = require('node:events')

test('startup diagnostics classify failures without exposing driver messages', () => {
  for (const [error, expected] of [
    [{code:8000, message:'bad auth: private-marker'}, /authentication failed/],
    [{cause:{code:'ENOTFOUND'}}, /DNS/],
    [{name:'MongoServerSelectionError'}, /server selection/],
    [{name:'MongoParseError'}, /Invalid MONGODB_URI/],
    [{code:8000}, /Startup failed/]
  ]) {
    const message = startupMessage({message:'private-marker', ...error})
    assert.match(message, expected)
    assert.doesNotMatch(message, /private-marker/)
  }
})

async function setup(t,save) {
  const server = createServer(save,() => 'http://127.0.0.1:'+server.address().port)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  return (body,headers={},path='/api/uploads') => fetch(base+path,{
    method:body?'POST':'GET',body,headers:{origin:base,'content-type':'image/png',
      'x-caption':encodeURIComponent('  Morning 🌄  '),...headers}})
}
const make = () => sharp({create:{width:40,height:32,channels:3,background:'red'}})
test('valid images become metadata-free WebP with a plain caption',async t=>{
  const docs=[]
  const send=await setup(t,d=>docs.push(d))
  for(const format of ['png','jpeg','webp']){
    const data=await make().withMetadata().toFormat(format).toBuffer()
    const res=await send(data,{'content-type':'image/'+format})
    assert.equal(res.status,201)
    const doc=docs.at(-1)
    assert.equal(doc.caption,'Morning 🌄')
    const meta=await sharp(doc.image).metadata()
    assert.equal(meta.format,'webp')
    assert.equal(meta.exif,undefined)
  }
  assert.equal(docs.length,3)
  assert.equal((await send()).status,404)
  const home=await send(undefined,{},'/')
  assert.match(home.headers.get('content-security-policy'),/frame-ancestors 'none'/)
  assert.match(await home.text(),/Upload a photo/)
})
test('bad input never reaches storage',async t=>{
  let writes=0
  const send=await setup(t,()=>writes++)
  const img=await make().png().toBuffer()
  for(const [body,headers,code] of [
    [img,{origin:'https://other.example'},403],
    [img,{'x-caption':'%20'},400],[img,{'x-caption':'x'.repeat(281)},400],
    [img,{'x-caption':'%zz'},400],[img,{'content-type':'image/svg+xml'},415],
    [img,{'content-type':'image/jpeg'},422],['<svg/>',{},422],
    [Buffer.alloc(5242881),{},413]
  ]) assert.equal((await send(body,headers)).status,code)
  assert.equal(writes,0)
})
test('errors stay private and attempts are limited',async t=>{
  const send=await setup(t,()=>{throw Error('private detail')})
  const res=await send(await make().png().toBuffer())
  assert.equal(res.status,503)
  assert.doesNotMatch(await res.text(),/private detail/)
  for(let i=0;i<9;i++) await send('x',{'x-caption':''})
  assert.equal((await send('x')).status,429)
})

test('demo validates without writing',async t=>{
  const server=createServer(()=>{},()=>base,true)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  assert.match(await (await fetch(base)).text(),/Demo only/)
  const res=await fetch(base+'/api/uploads',{method:'POST',body:await make().png().toBuffer(),
    headers:{origin:base,'content-type':'image/png','x-caption':'demo'}})
  assert.equal(res.status,200)
  assert.match(await res.text(),/Nothing was saved/)
})

test('only explicitly published photos appear in pages or direct links',async t=>{
  const {ObjectId}=require('mongodb')
  const docs=[{_id:new ObjectId(),caption:'legacy'}]
  const gallery={
    find(filter,options){
      assert.equal(filter.public,true)
      assert.deepEqual(options.projection,{caption:1,owner:1})
      const rows=docs.filter(d=>d.public && (!filter._id || d._id.toString()<filter._id.$lt.toString())).reverse()
      return {sort:()=>({limit:n=>({toArray:()=>rows.slice(0,n)})})}
    },
    findOne:filter=>docs.find(d=>d._id.equals(filter._id) && d.public===filter.public)
  }
  const server=createServer(d=>docs.push({...d,_id:new ObjectId()}),()=>base,false,gallery)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const api=base+'/api/gallery'
  const body=await make().png().toBuffer()
  for(const visibility of [{},{'x-visibility':'public'}]){
    const res=await fetch(base+'/api/uploads',{method:'POST',body,headers:{
      origin:base,'content-type':'image/png','x-caption':'sky',...visibility}})
    assert.equal(res.status,201)
  }
  for(const d of docs.slice(0,2)) assert.equal((await fetch(api+'/'+d._id)).status,404)
  const photo=docs[2]
  assert.deepEqual(await (await fetch(api)).json(),{items:[{id:String(photo._id),caption:'sky',canDelete:false}],more:false})
  const image=await fetch(api+'/'+photo._id)
  assert.equal(image.headers.get('content-type'),'image/webp')
  assert.deepEqual(Buffer.from(await image.arrayBuffer()),photo.image)
  for(let i=0;i<12;i++) docs.push({...photo,_id:new ObjectId()})
  const page=await (await fetch(api)).json()
  assert.equal(page.items.length,12)
  assert.equal(page.more,true)
  const next=await (await fetch(api+'?before='+page.items.at(-1).id)).json()
  assert.equal(next.items.length,1)
  assert.equal(next.more,false)
  assert.equal((await fetch(api+'?before=invalid')).status,404)
})

test('only the publishing browser can delete a public photo once',async t=>{
  const {ObjectId}=require('mongodb')
  const docs=[]
  const gallery={
    find:()=>({sort:()=>({limit:()=>({toArray:()=>docs})})}),
    deleteOne(filter){
      const index=docs.findIndex(d=>d._id.equals(filter._id) && d.public===filter.public && d.owner===filter.owner)
      return {deletedCount:index<0 ? 0 : docs.splice(index,1).length}
    }
  }
  const server=createServer(d=>docs.push({...d,_id:new ObjectId()}),()=>base,false,gallery)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const body=await make().png().toBuffer()
  const upload=async()=>{
    const res=await fetch(base+'/api/uploads',{method:'POST',body,headers:{
      origin:base,'content-type':'image/png','x-caption':'test','x-visibility':'public'}})
    assert.equal(res.status,201)
    const cookie=res.headers.get('set-cookie')
    assert.match(cookie,/HttpOnly; SameSite=Strict/)
    return cookie.split(';')[0]
  }
  const first=await upload(),second=await upload()
  const url=base+'/api/gallery'
  const {items}=await (await fetch(url,{headers:{cookie:first}})).json()
  assert.deepEqual(items.map(x=>x.canDelete),[true,false])
  assert.equal(JSON.stringify(items).includes(docs[0].owner),false)
  const remove=(cookie,origin=base)=>fetch(url+'/'+items[0].id,{method:'DELETE',headers:{cookie,origin}})
  assert.equal((await remove('')).status,403)
  assert.equal((await remove(second)).status,404)
  assert.equal((await remove(first,'https://other.example')).status,403)
  assert.equal(docs.length,2)
  assert.equal((await remove(first)).status,200)
  assert.equal((await remove(first)).status,404)
  assert.equal(docs.length,1)
})
