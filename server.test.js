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
