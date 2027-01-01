const $ = selector => document.querySelector(selector)
const drop = $('#drop'), picker = $('#file'), preview = $('#preview')
const caption = $('#caption'), statusBox = $('#status'), form = $('form')
const promptText = $('#prompt').innerHTML
const hint = 'JPG, PNG or WebP up to 30 MB. Large photos resize automatically.'
$('#details').textContent = hint
picker.accept = 'image/*'
const maxUpload = 5 * 1024 * 1024
async function prepare(file) {
  const image = new Image()
  image.src = URL.createObjectURL(file)
  try {
    await image.decode()
    const w = image.naturalWidth, h = image.naturalHeight
    if (!w || !h) throw Error()
    if (file.size <= maxUpload && w*h <= 25000000 && Math.max(w,h) <= 12000 &&
        ['image/jpeg','image/png','image/webp'].includes(file.type)) return file
    const canvas = document.createElement('canvas')
    for (const edge of [2560,1920,1280]) {
      const scale = Math.min(1,edge/Math.max(w,h))
      canvas.width = Math.max(1,Math.round(w*scale))
      canvas.height = Math.max(1,Math.round(h*scale))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(image,0,0,canvas.width,canvas.height)
      const blob = await new Promise(done=>canvas.toBlob(done,'image/jpeg',0.89))
      if (blob?.size && blob.size <= maxUpload) return blob
    }
    throw Error()
  } finally { URL.revokeObjectURL(image.src) }
}
let photo
async function select(file) {
  if ($('fieldset').disabled) return
  statusBox.textContent = ''
  if (photo) URL.revokeObjectURL(preview.src)
  photo = undefined
  picker.value = ''
  if (file) {
    const heic = /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
    if (!file.size || file.size > 30*1024*1024) {
      statusBox.textContent = 'Choose a non-empty photo up to 30 MB.'
    } else if (!heic && !/^image\/(jpe?g|png|webp|avif)$/i.test(file.type) &&
        !/\.(jpe?g|png|webp|avif)$/i.test(file.name)) {
      statusBox.textContent = 'Choose a JPG, PNG or WebP photo.'
    } else {
      $('fieldset').disabled = true
      $('#details').textContent = statusBox.textContent = 'Preparing photo…'
      try {
        photo = await prepare(file)
        statusBox.textContent = ''
      } catch {
        statusBox.textContent = heic ? 'This browser cannot open this HEIC photo. Save a JPG copy and select it here.' :
          'Could not open this photo. Try a smaller JPG copy.'
      } finally { $('fieldset').disabled = false }
    }
  }
  $('#scene').hidden = !!photo
  preview.hidden = $('#remove').hidden = !photo
  if (photo) {
    preview.src = URL.createObjectURL(photo)
    $('#prompt').textContent = 'Change photo'
    $('#details').textContent = (photo === file ? '' : 'Prepared for upload · ') + (photo.size / 1048576).toFixed(2) + ' MB'
  } else {
    preview.removeAttribute('src')
    $('#prompt').innerHTML = promptText
    $('#details').textContent = statusBox.textContent || hint
  }
}
drop.onclick = () => picker.click()
picker.onchange = () => select(picker.files[0])
$('#remove').onclick = () => { select(); drop.focus() }
drop.ondragover = event => { event.preventDefault(); drop.classList.add('over') }
drop.ondragleave = () => drop.classList.remove('over')
drop.ondrop = event => {
  event.preventDefault()
  drop.classList.remove('over')
  select(event.dataTransfer.files[0])
}
caption.oninput = () => { $('#count').textContent = caption.value.length + ' / 280' }
form.onsubmit = async event => {
  event.preventDefault()
  if (!photo || !caption.value.trim()) {
    statusBox.textContent = photo ? 'Write a caption.' : 'Choose a photo first.'
    return (photo ? caption : drop).focus()
  }
  $('fieldset').disabled = true
  $('#send span').textContent = 'Uploading…'
  statusBox.textContent = ''
  try {
    const res = await fetch('/api/uploads',{method:'POST',body:photo,
      headers:{'X-Visibility':'public','X-Caption':encodeURIComponent(caption.value.trim())}})
    const {message} = await res.json()
    if (res.ok) {
      $('fieldset').disabled = false
      select()
      form.reset()
      caption.oninput()
      form.hidden = true
      $('h1').textContent = res.status === 200 ? 'Demo complete' : 'Photo uploaded'
      $('p').hidden = true
      statusBox.className = 'success'
      $('#again').hidden = false
      $('#again').focus()
      loadGallery()
    }
    statusBox.textContent = message
  } catch { statusBox.textContent = 'Upload could not be confirmed. Check your connection.' }
  finally {
    $('fieldset').disabled = false
    $('#send span').textContent = 'Publish photo'
  }
}
$('#again').onclick = () => location.reload()
const photos = $('#photos'), notice = $('#notice'), more = $('#more'), modal = $('dialog')
let cursor, request
const deletePhoto = $('#deletePhoto')
function card({id,caption,canDelete}) {
  const button = document.createElement('button')
  const img = new Image()
  img.loading = 'lazy'
  img.alt = ''
  img.src = '/api/gallery/' + id
  const label = document.createElement('span')
  label.textContent = caption
  button.append(img,label)
  button.onclick = () => {
    $('dialog img').src = img.src
    $('dialog div').textContent = caption
    deletePhoto.hidden = !canDelete
    deletePhoto.dataset.id = id
    $('#deleteStatus').textContent = ''
    modal.showModal()
  }
  return button
}
$('#close').onclick = () => modal.close()
deletePhoto.onclick = async () => {
  const id = deletePhoto.dataset.id
  if (!confirm('Permanently delete this photo and its caption? This cannot be undone.')) return
  deletePhoto.disabled = true
  $('#deleteStatus').textContent = 'Deleting…'
  try {
    const response = await fetch('/api/gallery/'+id,{method:'DELETE'})
    const {message} = await response.json()
    if (response.ok) {
      if (deletePhoto.dataset.id === id) modal.close()
      await loadGallery()
      if (form.hidden) statusBox.textContent = ''
      $('#refresh').focus()
    } else if (deletePhoto.dataset.id === id) $('#deleteStatus').textContent = message
  } catch {
    if (deletePhoto.dataset.id === id) $('#deleteStatus').textContent = 'Deletion unconfirmed. Refresh the gallery to check.'
  } finally { deletePhoto.disabled = false }
}
async function loadGallery(append=false) {
  request?.abort()
  const current = request = new AbortController()
  notice.textContent = 'Loading photos…'
  more.disabled = true
  try {
    const res = await fetch('/api/gallery' + (append ? '?before='+cursor : ''),{signal:current.signal})
    if (!res.ok) throw Error()
    const {items,more:hasMore} = await res.json()
    if (current !== request) return
    if (!append) photos.replaceChildren()
    photos.append(...items.map(card))
    cursor = items.at(-1)?.id
    more.hidden = !hasMore
    notice.textContent = photos.childElementCount ? '' : 'No public photos yet. Share the first one!'
  } catch {
    if (current === request) notice.textContent = 'Could not load photos. Tap Refresh to retry.'
  } finally {
    if (current === request) more.disabled = false
  }
}
more.onclick = () => loadGallery(true)
$('#refresh').onclick = () => loadGallery()
loadGallery()
