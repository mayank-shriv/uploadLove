const http = require('node:http')
const {randomBytes,createHash} = require('node:crypto')
const fs = require('node:fs')
const sharp = require('sharp')
const { MongoClient, ObjectId } = require('mongodb')

const maxBytes = 5 * 1024 * 1024
const types = {jpeg:'image/jpeg', png:'image/png', webp:'image/webp'}
const assets = new Map(Object.entries({
  '/':['index.html','text/html'], '/style.css':['style.css','text/css'],
  '/app.js':['app.js','text/javascript'], '/scene.svg':['scene.svg','image/svg+xml']
}).map(([url,[name,type]]) => [url,[fs.readFileSync(__dirname + '/public/' + name),type]]))

async function sanitize(bytes, mime) {
  const input = sharp(bytes, {limitInputPixels: 25000000, failOn:'warning'})
  const meta = await input.metadata()
  if (types[meta.format] !== mime || meta.pages > 1 ||
      meta.width > 12000 || meta.height > 12000) throw Error()
  // Re-encode pixels only. Sharp strips EXIF and other original metadata.
  const {data,info} = await input.rotate().resize(2560,2560,{fit:'inside',withoutEnlargement:true})
    .webp({quality:85}).toBuffer({resolveWithObject:true})
  if (data.length > 12 * 1024 * 1024) throw Error()
  return {image:data, mime:'image/webp', width:info.width, height:info.height}
}

function createServer(save, origin, demo=false, gallery) {
  const attempts = new Map()
  let active = 0
  function allowed(ip) {
    const now = Date.now()
    let bucket = attempts.get(ip)
    if (!bucket || now >= bucket.until) {
      if (attempts.size >= 10000) {
        for (const [key,b] of attempts) if (now >= b.until) attempts.delete(key)
        if (attempts.size >= 10000) return false
      }
      bucket = {until:now + 60000, count:0}
      attempts.set(ip,bucket)
    }
    return ++bucket.count <= 10
  }
  return http.createServer({requestTimeout:30000, headersTimeout:10000}, async (req,res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Cache-Control','no-store')
    function reply(status,message) {
      if (!req.complete && status >= 400) req.resume()
      res.writeHead(status,{'Content-Type':'application/json'})
      res.end(JSON.stringify({message}))
    }
    if (req.method === 'GET' && assets.has(req.url)) {
      const [body,type] = assets.get(req.url)
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8'})
      return res.end(demo && req.url==='/' ? body.toString().replace('Anyone can see your photo and caption.', 'Demo only. Photos are discarded after validation.') : body)
    }
    const expected = typeof origin === 'function' ? origin() : origin
    const secure = expected.startsWith('https:')
    const cookieName = secure ? '__Host-framebox' : 'framebox'
    const token = (req.headers.cookie || '').split(/;\s*/)
      .find(item=>item.startsWith(cookieName+'='))?.slice(cookieName.length+1)
    const digest = value => createHash('sha256').update(value).digest('hex')
    const owner = /^[a-f0-9]{64}$/.test(token || '') ? digest(token) : null
    if (req.method === 'GET' && req.url.startsWith('/api/gallery')) {
      const list = /^\/api\/gallery(?:\?before=([a-f0-9]{24}))?$/.exec(req.url)
      const image = /^\/api\/gallery\/([a-f0-9]{24})$/.exec(req.url)
      try {
        if (list) {
          const filter = {public:true}
          if (list[1]) filter._id = {$lt:new ObjectId(list[1])}
          const rows = demo ? [] : await gallery.find(filter,{projection:{caption:1,owner:1}})
            .sort({_id:-1}).limit(13).toArray()
          const items = rows.slice(0,12).map(row=>({
            id:String(row._id),caption:row.caption,canDelete:!!owner && row.owner===owner
          }))
          res.writeHead(200,{'Content-Type':'application/json'})
          return res.end(JSON.stringify({items,more:rows.length>12}))
        }
        if (image && !demo) {
          const doc = await gallery.findOne({_id:new ObjectId(image[1]),public:true},
            {projection:{image:1},promoteBuffers:true})
          if (doc) {
            res.writeHead(200,{'Content-Type':'image/webp'})
            return res.end(doc.image)
          }
        }
        return reply(404,'Not found.')
      } catch { return reply(503,'Gallery unavailable. Try again shortly.') }
    }
    const removal = req.method === 'DELETE' && /^\/api\/gallery\/([a-f0-9]{24})$/.exec(req.url)
    if (!removal && (req.url !== '/api/uploads' || req.method !== 'POST')) return reply(404,'Not found.')
    if (req.headers.origin !== expected || req.headers.host !== new URL(expected).host) return reply(403,'Invalid origin.')
    if (!allowed(req.socket.remoteAddress)) return reply(429,'Try again in a minute.')
    if (removal) {
      if (!owner || demo) return reply(403,'Use the browser that published this photo.')
      try {
        const result = await gallery.deleteOne({_id:new ObjectId(removal[1]),public:true,owner})
        if (!result.deletedCount) return reply(404,'Photo unavailable or owned by another browser.')
        return reply(200,'Photo deleted.')
      } catch { return reply(503,'Could not delete this photo. Try again later.') }
    }
    if (active >= 3) return reply(503,'Busy. Please retry shortly.')
    const mime = req.headers['content-type']
    if (!Object.values(types).includes(mime)) return reply(415,'Choose a JPEG, PNG or WebP.')
    const size = Number(req.headers['content-length'])
    if (!Number.isInteger(size) || size < 1) return reply(400,'Image required.')
    if (size > maxBytes) return reply(413,'Maximum size is 5 MB.')
    let caption
    try { caption = decodeURIComponent(req.headers['x-caption'] || '').trim() } catch {}
    if (!caption || caption.length > 280 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(caption))
      return reply(400,'Write a caption of 1–280 characters.')
    active++
    try {
      const parts = []
      for await (const part of req) parts.push(part)
      const photo = await sanitize(Buffer.concat(parts),mime)
      // Older tabs were promised private uploads. Only the new form opts in.
      const publish = req.headers['x-visibility'] === 'public'
      const doc = {...photo,caption,public:publish,createdAt:new Date()}
      const fresh = publish && !demo && !owner ? randomBytes(32).toString('hex') : null
      if (publish && !demo) doc.owner = owner || digest(fresh)
      try { await save(doc) }
      catch { return reply(503,'Could not save your photo. Please try again.') }
      if (fresh) res.setHeader('Set-Cookie',cookieName+'='+fresh+
        '; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000'+(secure ? '; Secure' : ''))
      reply(demo ? 200 : 201,demo ? 'Photo validated. Nothing was saved in demo mode.' :
        publish ? 'Your photo is now in the public gallery.' : 'Your photo and caption were saved.')
    } catch { reply(422,'Choose a valid, single-frame photo up to 25 megapixels.') }
    finally { active-- }
  })
}

// Never log driver messages or connection strings.
function startupMessage(error) {
  for (let e = error, depth = 0; e && depth < 5; e = e.cause, depth++) {
    if (e.code === 18 || e.codeName === 'AuthenticationFailed' ||
        (e.code === 8000 && /bad auth|authentication failed/i.test(e.message)))
      return 'MongoDB authentication failed. Check the database user, password and authSource.'
    if (e.name === 'MongoParseError' || e.name === 'URIError')
      return 'Invalid MONGODB_URI. Check URI format and password encoding.'
    if (['ENOTFOUND','ENODATA','EAI_AGAIN','ESERVFAIL'].includes(e.code))
      return 'MongoDB DNS lookup failed. Check the cluster hostname and DNS.'
  }
  if (error?.name === 'MongoServerSelectionError')
    return 'MongoDB server selection failed. Check cluster availability, network access, IP access list and TLS.'
  return 'Startup failed. Check APP_ORIGIN, PORT and MongoDB configuration.'
}

async function start() {
  const demo = process.argv.includes('--demo')
  const port = demo ? 3100 : Number(process.env.PORT || 3000)
  const origin = (!demo && process.env.APP_ORIGIN) || 'http://127.0.0.1:' + port
  if (new URL(origin).origin !== origin || (!origin.startsWith('https://') && origin !== 'http://127.0.0.1:'+port)) throw Error()
  const local = origin.startsWith('http:')
  if (process.env.NODE_ENV === 'production' && local) throw Error()
  let client, collection
  if (!demo) {
    if (!process.env.MONGODB_URI || process.env.MONGODB_URI.includes('REPLACE_WITH_NEW_PASSWORD')) {
      console.error('Set MONGODB_URI before starting the service.')
      process.exitCode = 1
      return
    }
    client = new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:5000,timeoutMS:15000})
    await client.connect()
    collection = client.db().collection('uploads')
  }
  const server = createServer(doc => demo ? undefined : collection.insertOne(doc),origin,demo,collection)
  server.listen(port,local ? '127.0.0.1' : '0.0.0.0',()=>console.log('Framebox running at '+origin))
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close(()=>client?.close()))
}
if (require.main === module) start().catch(error=>{console.error(startupMessage(error));process.exit(1)})
module.exports = {createServer, startupMessage}
