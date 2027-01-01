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
      headers:{'X-Caption':encodeURIComponent(caption.value.trim())}})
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
    }
    statusBox.textContent = message
  } catch { statusBox.textContent = 'Upload could not be confirmed. Check your connection.' }
  finally {
    $('fieldset').disabled = false
    $('#send span').textContent = 'Upload photo'
  }
}
$('#again').onclick = () => location.reload()
