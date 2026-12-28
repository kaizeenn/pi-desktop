// Dijalankan di "dunia" JavaScript terpisah: halaman tidak bisa melihat atau mengubahnya.
// Hasilnya untuk dibaca model, jadi berbahasa Inggris.
globalThis.piPage ??= (() => {
  // Nomor elemen tetap sama selama halamannya belum berganti, supaya setelah tindakan cukup perubahannya yang dikirim.
  const numbers = new WeakMap()
  const elements = new Map()
  let shown = new Set()
  /** Isi halaman yang terakhir diterima tiap percakapan. */
  const told = {}
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO', 'OBJECT'])
  const ACTIVE = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [contenteditable=""], [contenteditable=true], [onclick], [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=option], [role=combobox], [role=textbox], [role=searchbox]'
  const tidy = (text) => (text ?? '').replace(/\s+/g, ' ').trim()
  const cut = (text, max = 120) => (text.length > max ? `${text.slice(0, max)}…` : text)
  const visible = (el) => el.checkVisibility?.({ visibilityProperty: true, checkVisibilityCSS: true }) ?? el.getClientRects().length > 0

  function nameOf(el) {
    const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => id && el.getRootNode().getElementById?.(id)?.textContent).join(' ')
    const field = /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)
    const options = [
      el.getAttribute('aria-label'), by, field ? [...(el.labels ?? [])].map((l) => l.innerText).join(' ') : el.innerText,
      el.placeholder, el.title, el.querySelector?.('img[alt]')?.alt, el.querySelector?.('title')?.textContent, el.alt,
      /^(submit|button|reset)$/.test(el.type) ? el.value || el.type : '', field ? el.name : ''
    ]
    return cut(options.map(tidy).find(Boolean) ?? '')
  }
  function kindOf(el) {
    const role = el.getAttribute('role')
    if (role) return role
    if (el.tagName === 'A') return 'link'
    if (el.tagName === 'INPUT') return /^(submit|button|reset|image)$/.test(el.type) ? 'button' : /^(checkbox|radio|file|range|color)$/.test(el.type) ? el.type : `${el.type} field`
    return { BUTTON: 'button', SELECT: 'dropdown', TEXTAREA: 'text field', SUMMARY: 'button' }[el.tagName] ?? (el.isContentEditable ? 'text field' : 'clickable')
  }
  function describe(el) {
    let text = `${kindOf(el)} "${nameOf(el)}"`
    if (/^(checkbox|radio)$/.test(el.type)) text += el.checked ? ' (checked)' : ''
    else if (el.type === 'password') text += el.value ? ' (filled)' : ''
    else if (el.tagName === 'SELECT') text += ` = "${tidy(el.selectedOptions[0]?.text)}" options: ${[...el.options].slice(0, 30).map((o) => tidy(o.text)).join(' | ')}`
    else if (/^(INPUT|TEXTAREA)$/.test(el.tagName) && !/^(submit|button|reset|image|file)$/.test(el.type) && el.value) text += ` = "${cut(tidy(el.value))}"`
    if (el.disabled) text += ' (disabled)'
    return text
  }

  function read() {
    shown = new Set()
    let out = ''
    const line = () => void (out && !out.endsWith('\n') && (out += '\n'))
    const walk = (node) => {
      if (node.nodeType === 3) {
        const text = node.data.replace(/\s+/g, ' ')
        if (text.trim() || (text && !/\s$/.test(out))) out += /\s$/.test(out) ? text.trimStart() : text
        return
      }
      if (node.nodeType !== 1 && node.nodeType !== 11) return
      if (node.nodeType === 1) {
        const tag = node.tagName.toUpperCase()
        if (tag === 'BR') return line()
        if (SKIP.has(tag) || !visible(node)) return
        const display = getComputedStyle(node).display
        const block = !/^(inline|contents|ruby)/.test(display)
        if (node.matches(ACTIVE)) {
          let number = numbers.get(node)
          if (!number) {
            number = elements.size + 1
            numbers.set(node, number)
            elements.set(number, new WeakRef(node))
          }
          shown.add(number)
          if (block) line()
          out += `${/\s$|^$/.test(out) ? '' : ' '}[${number}] ${describe(node)} `
          return
        }
        if (tag === 'IMG') return void (tidy(node.alt) && (out += ` (image: ${cut(tidy(node.alt))}) `))
        if (tag === 'IFRAME') {
          line()
          let inner
          try {
            inner = node.contentDocument?.body
          } catch {}
          if (inner) walk(inner)
          else out += `(embedded page: ${cut(node.src)})`
          return line()
        }
        if (block) line()
        const heading = /^H([1-6])$/.exec(tag)
        if (heading) out += `${'#'.repeat(+heading[1])} `
        else if (tag === 'LI') out += '- '
        for (const child of node.shadowRoot ? node.shadowRoot.childNodes : tag === 'SLOT' && node.assignedNodes().length ? node.assignedNodes() : node.childNodes) walk(child)
        if (tag === 'TD' || tag === 'TH') out += ' | '
        else if (block) line()
        return
      }
      node.childNodes.forEach(walk)
    }
    if (document.body) walk(document.body)
    return out.replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim()
  }

  /** Baris yang hilang dan yang baru sejak `before`. */
  function changes(before, after) {
    const count = new Map()
    for (const line of before.split('\n')) count.set(line, (count.get(line) ?? 0) + 1)
    const added = after.split('\n').filter((line) => {
      const left = count.get(line)
      if (left) count.set(line, left - 1)
      return !left
    })
    const gone = before.split('\n').reverse().filter((line) => count.get(line) && count.set(line, count.get(line) - 1)).reverse()
    return [...gone.map((line) => `- ${cut(line, 100)}`), ...added.map((line) => `+ ${line}`)].join('\n')
  }
  /** `part`: Pi hanya akan menerima sebagian. `after`: ini hasil tindakan, jadi cukup yang berubah bila halamannya panjang. */
  function look(chat, part, after) {
    const text = read()
    const before = told[chat]
    if (!part) told[chat] = text
    const place = { top: Math.round(scrollY), view: innerHeight, height: document.documentElement.scrollHeight }
    if (after && before !== undefined && text.length > 1500) {
      const changed = changes(before, text)
      if (changed.length < text.length * 0.6) return { ...place, changed }
    }
    return { ...place, text }
  }

  const find = (ref) => {
    const el = elements.get(ref)?.deref()
    if (!elements.has(ref)) throw `There is no element [${ref}]. Use action "read" to get current element numbers.`
    if (!el?.isConnected || !shown.has(ref)) throw `Element [${ref}] is gone because the page changed. Use action "read" again.`
    return el
  }
  const reveal = (el) => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  const middle = (el) => {
    const r = el.getClientRects()[0] ?? el.getBoundingClientRect()
    // Bagian yang terlihat saja: elemen bisa lebih besar dari layar.
    const between = (from, to, max) => (Math.max(0, from) + Math.min(max, to)) / 2
    return [between(r.left, r.right, innerWidth), between(r.top, r.bottom, innerHeight)]
  }

  // Kursor Pi: hanya gambar, tidak pernah menghalangi klik, dan tidak ikut terbaca.
  let cursor = null
  let at = null
  let fading = 0
  function pointer() {
    if (!cursor?.isConnected) {
      const svg = (name, set, inside) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', name)
        for (const key in set) el.setAttribute(key, set[key])
        return inside?.appendChild(el) ?? el
      }
      cursor = document.createElement('div')
      cursor.setAttribute('aria-hidden', 'true')
      cursor.style.cssText = 'all:initial!important;position:fixed!important;inset:0 auto auto 0!important;margin:0!important;padding:0!important;border:0!important;background:none!important;overflow:visible!important;width:0!important;height:0!important;pointer-events:none!important;z-index:2147483647!important;transition:opacity .4s!important'
      const art = svg('svg', { width: 62, height: 44, viewBox: '0 0 62 44' })
      art.style.cssText = 'position:absolute;left:-2px;top:-2px;overflow:visible;filter:drop-shadow(0 2px 4px #0006)'
      svg('circle', { cx: 2, cy: 2, r: 16, fill: 'none', stroke: '#8b5cf6', 'stroke-width': 3, opacity: 0 }, art)
      svg('path', { d: 'M2 2 7.5 22l4.6-7.6 8.6-2Z', fill: '#8b5cf6', stroke: '#fff', 'stroke-width': 2, 'stroke-linejoin': 'round' }, art)
      svg('rect', { x: 18, y: 18, width: 27, height: 19, rx: 9.5, fill: '#8b5cf6', stroke: '#fff', 'stroke-width': 1.5 }, art)
      const name = svg('text', { x: 31.5, y: 31.8, fill: '#fff', 'text-anchor': 'middle', 'font-family': 'sans-serif', 'font-size': 12, 'font-weight': 700 }, art)
      name.textContent = 'Pi'
      cursor.attachShadow({ mode: 'closed' }).append(art)
      cursor.art = art
      document.documentElement.append(cursor)
      try {
        cursor.popover = 'manual'
      } catch {}
    }
    try {
      // Lapisan paling atas, juga di atas dialog halaman yang baru terbuka.
      cursor.hidePopover()
      cursor.showPopover()
    } catch {}
    cursor.style.setProperty('opacity', '1', 'important')
    clearTimeout(fading)
    fading = setTimeout(() => cursor.style.setProperty('opacity', '0', 'important'), 12000)
    return cursor
  }
  const place = ([x, y]) => `translate(${x}px, ${y}px)`
  /** Gerakkan kursor; hasilnya letak akhir dan lamanya. `from` adalah letak terakhir di halaman sebelumnya. */
  function glide(to, from) {
    const start = at ?? from ?? [innerWidth * 0.6, innerHeight * 0.6]
    const el = pointer()
    const far = Math.hypot(to[0] - start[0], to[1] - start[1])
    const ms = far < 2 ? 0 : Math.round(Math.max(220, Math.min(700, far * 1.1)))
    el.style.setProperty('transform', place(to), 'important')
    if (ms) el.animate([{ transform: place(start) }, { transform: place(to) }], { duration: ms, easing: 'cubic-bezier(.3,.1,.2,1)' })
    at = to
    return { x: to[0], y: to[1], fromX: start[0], fromY: start[1], ms }
  }
  function ripple() {
    cursor?.art.firstChild.animate([{ opacity: 0.95, r: '3px' }, { opacity: 0, r: '24px' }], { duration: 480, easing: 'ease-out' })
  }
  const point = (x, y) => {
    if (!(x >= 0 && y >= 0 && x < innerWidth && y < innerHeight)) throw `The point ${x},${y} is outside the visible page (${innerWidth}x${innerHeight}). Use coordinates from the latest screenshot.`
    return [x, y]
  }
  const under = ([x, y]) => {
    let el = document.elementFromPoint(x, y)
    while (el?.shadowRoot?.elementFromPoint(x, y) && el.shadowRoot.elementFromPoint(x, y) !== el) el = el.shadowRoot.elementFromPoint(x, y)
    return el
  }
  /** Elemen yang diseret sistem sendiri (drag and drop HTML) ditirukan di sini, karena mouse buatan tidak bisa memulainya. */
  function carry(from, to) {
    const item = under(from)?.closest('[draggable=true], a[href], img:not([draggable=false])')
    if (!item) return false
    const data = new DataTransfer()
    const fire = (el, Kind, type, [clientX, clientY], more) =>
      el?.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, composed: true, view: window, clientX, clientY, isPrimary: true, pointerType: 'mouse', ...more }))
    fire(item, PointerEvent, 'pointerdown', from, { buttons: 1 })
    fire(item, MouseEvent, 'mousedown', from, { buttons: 1 })
    if (fire(item, DragEvent, 'dragstart', from, { dataTransfer: data })) {
      const goal = under(to)
      fire(goal, DragEvent, 'dragenter', to, { dataTransfer: data })
      // Tujuan menerima dengan membatalkan dragover, sama seperti pada seretan sungguhan.
      if (!fire(goal, DragEvent, 'dragover', to, { dataTransfer: data })) fire(goal, DragEvent, 'drop', to, { dataTransfer: data })
      fire(item, DragEvent, 'dragend', to, { dataTransfer: data })
    }
    fire(under(to), PointerEvent, 'pointerup', to)
    fire(under(to), MouseEvent, 'mouseup', to)
    return true
  }

  function touch(el) {
    reveal(el)
    el.animate?.([{ outline: '3px solid #a78bfa', outlineOffset: '2px' }, { outline: '3px solid transparent', outlineOffset: '8px' }], 900)
  }
  function click(el) {
    touch(el)
    const r = el.getBoundingClientRect()
    const at = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0 }
    for (const type of ['pointerover', 'pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      if (type === 'pointerup') el.focus?.({ preventScroll: true })
      const Kind = type.startsWith('pointer') ? PointerEvent : MouseEvent
      el.dispatchEvent(new Kind(type, { ...at, buttons: /down$/.test(type) ? 1 : 0, pointerType: 'mouse', isPrimary: true, detail: 1 }))
    }
    el.click()
  }
  function fill(el, text) {
    touch(el)
    el.focus()
    if (el.isContentEditable) {
      getSelection().selectAllChildren(el)
      document.execCommand('insertText', false, text)
      return
    }
    if (el.disabled || el.readOnly) throw 'This field cannot be edited.'
    if (!('value' in el) || /^(checkbox|radio|file|submit|button|reset|image)$/.test(el.type)) throw 'This element is not a text field.'
    el.value = text
    if (el.value !== text && text) throw `The field did not accept this value (field type: ${el.type}).`
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: text, inputType: 'insertText' }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const CODES = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, ' ': 32 }
  function press(key, el) {
    let target = el ?? document.activeElement ?? document.body
    while (target.shadowRoot?.activeElement) target = target.shadowRoot.activeElement
    const parts = key === '+' ? ['+'] : key.split('+')
    const main = parts.pop()
    const name = { space: ' ', esc: 'Escape', return: 'Enter' }[main.toLowerCase()] ?? main
    // Tombol tiruan tidak mengeluarkan halaman dari layar penuh, tidak seperti Esc sungguhan.
    if (name.toLowerCase() === 'escape' && document.fullscreenElement) return void document.exitFullscreen()
    const has = (...names) => parts.some((p) => names.includes(p.toLowerCase()))
    const keyCode = CODES[name] ?? name.toUpperCase().charCodeAt(0)
    const init = {
      key: name, code: name.length === 1 && /[a-z]/i.test(name) ? `Key${name.toUpperCase()}` : name === ' ' ? 'Space' : name, keyCode, which: keyCode,
      bubbles: true, cancelable: true, composed: true, ctrlKey: has('ctrl', 'control'), shiftKey: has('shift'), altKey: has('alt'), metaKey: has('meta', 'cmd')
    }
    const go = target.dispatchEvent(new KeyboardEvent('keydown', init)) && (name.length > 1 && name !== 'Enter' ? true : target.dispatchEvent(new KeyboardEvent('keypress', init)))
    // Tombol buatan tidak punya akibat bawaan, jadi yang paling umum ditirukan.
    if (go && name === 'Enter') {
      if (target.tagName === 'INPUT' && target.form) target.form.requestSubmit(target.form.querySelector('[type=submit], button:not([type=button], [type=reset])') ?? undefined)
      else if (/^(A|BUTTON|SUMMARY)$/.test(target.tagName)) target.click()
    }
    target.dispatchEvent(new KeyboardEvent('keyup', init))
  }

  const ACT = {
    click: (a) => click(find(a.ref)),
    type(a) {
      const el = find(a.ref)
      fill(el, String(a.text ?? ''))
      if (a.submit) press('Enter', el)
    },
    select(a) {
      const el = find(a.ref)
      const want = tidy(a.text).toLowerCase()
      const option = [...(el.options ?? [])].find((o) => tidy(o.text).toLowerCase() === want || o.value.toLowerCase() === want)
      if (!option) throw el.options ? `No option "${a.text}". Options: ${[...el.options].map((o) => tidy(o.text)).join(' | ')}` : 'This element is not a dropdown. Use "click" instead.'
      touch(el)
      option.selected = true
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    press: (a) => press(String(a.text ?? 'Enter'), a.ref ? find(a.ref) : undefined),
    scroll(a) {
      if (a.ref) return touch(find(a.ref))
      const step = innerHeight * 0.85
      scrollBy({ top: a.text === 'up' ? -step : a.text === 'top' ? -1e9 : a.text === 'bottom' ? 1e9 : step, behavior: 'instant' })
    }
  }
  const guarded = (work) => {
    try {
      return JSON.stringify({ ok: work() ?? '' })
    } catch (e) {
      return JSON.stringify({ error: String(e?.message ?? e) })
    }
  }
  return {
    read: (chat, part, after) => guarded(() => look(chat, part, after)),
    act: (a) => guarded(() => ACT[a.action](a)),
    /** Bawa kursor ke elemen atau titik yang dituju. */
    aim: (a, from) => guarded(() => {
      if (!a.ref) return glide(point(a.x, a.y), from)
      reveal(find(a.ref))
      return glide(middle(find(a.ref)), from)
    }),
    /** Titik tujuan `drag`, tanpa menggulir supaya asalnya tidak bergeser. */
    goal: (a) => guarded(() => {
      const [x, y] = a.toRef ? middle(find(a.toRef)) : point(a.toX, a.toY)
      return { x: point(x, y)[0], y }
    }),
    glide: (x, y) => guarded(() => glide([x, y])),
    ripple: () => guarded(ripple),
    rest: (from) => guarded(() => {
      if (from) glide([Math.min(from[0], innerWidth - 1), Math.min(from[1], innerHeight - 1)], from)
    }),
    hide: () => guarded(() => cursor?.style.setProperty('opacity', '0', 'important')),
    carry: (from, to) => guarded(() => carry(from, to)),
    labelAt: (x, y) => guarded(() => {
      const el = under([x, y])
      const near = el?.closest(ACTIVE) ?? el
      return near ? nameOf(near) || kindOf(near) : ''
    }),
    label: (ref) => guarded(() => nameOf(find(ref)) || kindOf(find(ref)))
  }
})()
