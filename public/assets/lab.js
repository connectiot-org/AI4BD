'use strict'
{
  const all = (sel, root = document) => [...root.querySelectorAll(sel)]
  const statusOf = (form) => form.querySelector('.status')
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const busy = async (form, fn) => {
    if (form.dataset.busy) return
    form.dataset.busy = 'yes'
    const buttons = all('button', form)
    buttons.forEach((b) => (b.disabled = true))
    try { await fn() } finally {
      delete form.dataset.busy
      buttons.forEach((b) => (b.disabled = false))
    }
  }
  const request = async (url, options) => {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) })
    const result = await response.json().catch(() => ({}))
    if (!response.ok || !result.ok) throw new Error(result.message || 'Please try again.')
    return result
  }
  const actions = (body) => request('/actions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AI4BD': '1' }, body: JSON.stringify(body) })
  // Reports: "Save draft" submits the same form with mode=draft.
  for (const b of all('[data-draft]'))
    b.onclick = () => {
      const form = b.form
      if (!form.reportValidity()) return
      form.elements.mode.value = 'draft'
      form.requestSubmit()
    }
  // CSV import: the file is read locally and validated on the server.
  for (const input of all('[data-csv]'))
    input.onchange = async () => {
      const file = input.files[0]
      const target = input.form.querySelector('[data-csv-target]')
      if (!file) return
      if (file.size > 120000) { input.value = ''; target.value = ''; alert('Use a CSV file smaller than 120 KB.'); return }
      target.value = await file.text()
    }
  // One-time credentials (temporary passwords, recovery codes) are rendered by
  // the browser from the response and never re-rendered by the server.
  const credentials = (form, result) => {
    const status = statusOf(form)
    const rows = result.credentials ? [{ email: result.credentials.address, studentId: result.credentials.studentId, password: result.credentials.password }] : []
    for (const row of result.created || []) rows.push({ email: row.email, studentId: row.studentId, password: row.password, line: row.line })
    let html = ''
    if (rows.length)
      html += '<div class="lab-credentials"><strong>Temporary passwords — shown once. Issue each one to its student privately.</strong>' +
        rows.map((r) => `<p><span>${esc(r.email)}${r.studentId ? ' · ' + esc(r.studentId) : ''}</span><code data-copy-text="${esc(r.password)}">${esc(r.password)}</code></p>`).join('') + '</div>'
    const rejected = (result.errors || [])
    if (rejected.length) html += '<p>Rejected rows:</p><ul>' + rejected.map((e) => `<li>Line ${Number(e.line)}: ${esc(e.message)}</li>`).join('') + '</ul>'
    if (result.recoveryCodes)
      html += '<div class="lab-credentials"><strong>Recovery codes — shown once. Keep them somewhere safe.</strong>' +
        result.recoveryCodes.map((c) => `<code data-copy-text="${esc(c)}">${esc(c)}</code>`).join(' ') + '</div><p><a class="btn" href="/admin">Continue to the dashboard</a></p>'
    status.classList.remove('error')
    status.innerHTML = (result.message ? `<p>${esc(result.message)}</p>` : '') + html
    for (const code of all('[data-copy-text]', status)) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'textbutton'
      b.textContent = 'Copy'
      b.onclick = () => navigator.clipboard.writeText(code.dataset.copyText)
      code.after(b)
    }
  }
  for (const form of all('form.post')) {
    const action = form.dataset.action
    if (!['lab.student', 'lab.passwordReset', 'lab.import', 'lab.mfaSetup', 'lab.mfaConfirm'].includes(action)) continue
    form.onsubmit = (event) => {
      event.preventDefault()
      if (!form.reportValidity()) return
      if (form.classList.contains('confirm') && !confirm('Confirm this change?')) return
      busy(form, async () => {
        const body = Object.fromEntries(new FormData(form))
        const status = statusOf(form)
        status.classList.remove('error')
        status.textContent = 'Saving…'
        try {
          const result = await actions(body)
          if (action === 'lab.mfaSetup') {
            const host = form.closest('[data-mfa-setup]')
            host.innerHTML = '<p>Add this secret to your authenticator app (Authy, Google Authenticator, 1Password…), then confirm with the code it shows.</p>' +
              '<code class="lab-secret">' + esc(result.secret) + '</code><p class="hint-line">Link for apps that accept it: <code>' + esc(result.uri) + '</code></p>' +
              '<form class="post" method="post" action="/actions" data-action="lab.mfaConfirm"><input type="hidden" name="action" value="lab.mfaConfirm">' +
              '<label>Authenticator code<input type="text" name="code" required inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label>' +
              '<button type="submit" class="btn">Confirm and finish</button><div class="status" role="status" aria-live="polite"></div></form>'
            const confirm = host.querySelector('form')
            // After confirmation the secret and the code field are replaced by the result, so the
            // one-time recovery codes are the only thing left on screen.
            confirm.onsubmit = (e) => { e.preventDefault(); busy(confirm, async () => { try { const r = await actions({ action: 'lab.mfaConfirm', code: confirm.elements.code.value }); credentials(confirm, r); host.replaceChildren(statusOf(confirm)) } catch (error) { const s = statusOf(confirm); s.classList.add('error'); s.textContent = error.message } }) }
            return
          }
          credentials(form, result)
        } catch (error) {
          status.classList.add('error')
          status.textContent = error.message
        }
      })
    }
  }
  // Private file uploads: the bytes go to /files with the same-origin marker;
  // the server decides the type from the signature and checks ownership.
  const upload = async (file, fields, status) => {
    const headers = { 'X-AI4BD': '1', 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }
    for (const [k, v] of Object.entries(fields)) if (v) headers['X-File-' + k] = encodeURIComponent(v)
    return request('/files', { method: 'POST', headers, body: file })
  }
  for (const b of all('[data-upload]')) {
    b.onclick = () => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = b.dataset.accept || ''
      input.onchange = async () => {
        const file = input.files[0]
        if (!file) return
        b.disabled = true
        try { await upload(file, { Purpose: b.dataset.upload }); location.reload() }
        catch (error) { alert(error.message); b.disabled = false }
      }
      input.click()
    }
  }
  for (const form of all('[data-upload-form]')) {
    form.onsubmit = (event) => {
      event.preventDefault()
      const file = form.elements.file.files[0], status = statusOf(form)
      if (!file) { status.textContent = 'Choose a file.'; return }
      busy(form, async () => {
        status.textContent = 'Uploading…'
        try {
          await upload(file, { Purpose: form.dataset.uploadForm, Title: form.elements.title.value, Category: form.elements.category.value, Student: form.dataset.student || '' })
          location.reload()
        } catch (error) { status.classList.add('error'); status.textContent = error.message }
      })
    }
  }
}
