// Panel cari dan ganti milik editor, menggantikan panel bawaan CodeMirror.
import { closeSearchPanel, findNext, findPrevious, getSearchQuery, replaceAll, replaceNext, SearchQuery, setSearchQuery } from '@codemirror/search'
import type { EditorView, Panel } from '@codemirror/view'
import { t } from './i18n'
import { paths } from './icons'

const MOST = 999
type Tags = Pick<HTMLElementTagNameMap, 'button' | 'div' | 'input' | 'span'>
function make<K extends keyof Tags>(tag: K, props: Partial<Tags[K]>, ...children: Node[]): Tags[K] {
  const el = document.createElement(tag) as Tags[K]
  Object.assign(el, props)
  el.append(...children)
  return el
}
function button(name: string, label: string, run: () => unknown, icon?: string) {
  const el = make('button', { type: 'button', name, title: label, onclick: () => void run() })
  el.setAttribute('aria-label', label)
  // Isinya tetap dari icons.ts, bukan dari file yang dibuka.
  if (icon) el.innerHTML = `<svg width="15" height="15" class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[icon]}"/></svg>`
  else el.textContent = label
  return el
}

export function searchPanel(view: EditorView): Panel {
  let query = getSearchQuery(view.state)
  const input = (name: string, label: string) => {
    const el = make('input', { name, placeholder: label, autocomplete: 'off', spellcheck: false, oninput: commit })
    el.setAttribute('aria-label', label)
    return el
  }
  const toggle = (name: string, text: string, label: string) => {
    const el = button(name, label, () => (el.setAttribute('aria-pressed', String(el.getAttribute('aria-pressed') !== 'true')), commit()))
    el.textContent = text
    return el
  }
  const on = (el: HTMLElement) => el.getAttribute('aria-pressed') === 'true'
  const [find, change] = [input('search', t('Cari')), input('replace', t('Ganti dengan'))]
  find.setAttribute('main-field', 'true')
  const [letters, word, regex] = [toggle('case', 'Aa', t('huruf besar/kecil')), toggle('word', 'ab', t('kata utuh')), toggle('re', '.*', 'regex')]
  const count = make('span', { className: 'findCount' })
  count.setAttribute('role', 'status')
  function commit() {
    const next = new SearchQuery({ search: find.value, replace: change.value, caseSensitive: on(letters), wholeWord: on(word), regexp: on(regex) })
    if (!next.eq(query)) view.dispatch({ effects: setSearchQuery.of(next) })
  }
  function show() {
    ;[find.value, change.value] = [query.search, query.replace]
    letters.setAttribute('aria-pressed', String(query.caseSensitive))
    word.setAttribute('aria-pressed', String(query.wholeWord))
    regex.setAttribute('aria-pressed', String(query.regexp))
  }
  function tally() {
    let [total, at] = [0, 0]
    const { main } = view.state.selection
    if (query.valid) {
      const cursor = query.getCursor(view.state)
      for (let hit = cursor.next(); !hit.done && total < MOST; hit = cursor.next()) {
        total++
        if (hit.value.from === main.from && hit.value.to === main.to) at = total
      }
    }
    count.textContent = !query.search ? '' : !query.valid ? '!' : `${at || (total ? '?' : 0)}/${total}${total === MOST ? '+' : ''}`
    count.classList.toggle('none', !!query.search && !total)
  }
  const row = (...children: Node[]) => make('div', { className: 'findRow' }, ...children)
  const rows = [
    row(
      make('div', { className: 'findBox' }, find, count, letters, word, regex),
      button('prev', `${t('sebelumnya')} (Shift+Enter)`, () => findPrevious(view), 'up'),
      button('next', `${t('berikutnya')} (Enter)`, () => findNext(view), 'down'),
      button('close', `${t('Tutup')} (Esc)`, () => closeSearchPanel(view), 'x')
    )
  ]
  if (!view.state.readOnly)
    rows.push(row(make('div', { className: 'findBox' }, change), button('replaceOne', t('Ganti'), () => replaceNext(view)), button('replaceAll', t('Ganti semua'), () => replaceAll(view))))
  const dom = make('div', { className: 'findPanel' }, ...rows)
  dom.onkeydown = (e) => {
    const key = `${e.ctrlKey || e.metaKey ? 'Ctrl ' : ''}${e.key.toLowerCase()}`
    const inField = e.target === find || e.target === change
    if (key === 'escape') closeSearchPanel(view)
    else if (key === 'f3' || key === 'Ctrl g' || (key === 'enter' && e.target === find)) (e.shiftKey ? findPrevious : findNext)(view)
    else if (key === 'enter' && inField) replaceNext(view)
    else if (key === 'Ctrl f') find.select()
    else return
    e.preventDefault()
  }
  show()
  tally()
  return {
    dom,
    top: true,
    mount: () => find.select(),
    update(update) {
      const next = getSearchQuery(update.state)
      const fresh = !next.eq(query)
      query = next
      if (fresh) show()
      if (fresh || update.docChanged || update.selectionSet) tally()
    }
  }
}
