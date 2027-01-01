const $ = selector => document.querySelector(selector)
const drop = $('#drop'), picker = $('#file'), preview = $('#preview')
const caption = $('#caption'), statusBox = $('#status'), form = $('form')
const promptText = $('#prompt').innerHTML
let photo
function select(file) {
  if ($('fieldset').disabled) return
  statusBox.textContent = ''
  if (photo) URL.revokeObjectURL(preview.src)
  photo = undefined
  picker.value = ''
  if (file && (!['image/jpeg','image/png','image/webp'].includes(file.type) ||
      !file.size || file.size > 5242880)) {
    statusBox.textContent = 'Choose a JPG, PNG or WebP up to 5 MB.'
  } else photo = file
  $('#scene').hidden = !!photo
  preview.hidden = $('#remove').hidden = !photo
  if (photo) {
    preview.src = URL.createObjectURL(photo)
    $('#prompt').textContent = 'Change photo'
    $('#details').textContent = (photo.size / 1048576).toFixed(2) + ' MB'
  } else {
    preview.removeAttribute('src')
    $('#prompt').innerHTML = promptText
    $('#details').textContent = 'JPG, PNG or WebP · Up to 5 MB'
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
function card({id,caption}) {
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
    modal.showModal()
  }
  return button
}
$('#close').onclick = () => modal.close()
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
