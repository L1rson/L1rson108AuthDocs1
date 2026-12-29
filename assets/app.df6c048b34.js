const $ = (q, el = document) => el.querySelector(q)
const $$ = (q, el = document) => [...el.querySelectorAll(q)]
const root = document.documentElement
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const store = {
  get(key) { try { return localStorage.getItem(key) } catch { return null } },
  set(key, value) { try { localStorage.setItem(key, value) } catch { /* private mode: the choice lasts for this visit */ } }
}
const header = $('.site-header')
const overview = $('#overview')
const chapters = $$('.chapter')
const sections = $$('.doc-section')
const titles = new Map($$('.bar a').map(a => [a.hash.slice(1), a.textContent]))
const nameOf = section => titles.get(section.id)
const chapterOf = el => el.closest('.chapter')?.dataset.name ?? 'Foundations'

/* ---------- theme ---------- */
const themeButton = $('.theme-toggle')
const showTheme = () => themeButton.setAttribute('aria-pressed', String(root.dataset.theme === 'night'))
themeButton.addEventListener('click', () => {
  if (root.dataset.theme === 'night') delete root.dataset.theme
  else root.dataset.theme = 'night'
  store.set('theme', root.dataset.theme ?? 'paper')
  showTheme()
})
showTheme()

/* ---------- header menus ---------- */
const menuButtons = $$('.has-menu > button')
const hover = matchMedia('(hover: hover)')
let leaveTimer
function setMenu(button) {
  clearTimeout(leaveTimer)
  for (const b of menuButtons) b.setAttribute('aria-expanded', String(b === button))
}
for (const button of menuButtons) {
  const item = button.parentElement
  let openedByHover = 0
  item.addEventListener('pointerenter', e => { if (hover.matches && e.pointerType === 'mouse') { if (button.getAttribute('aria-expanded') !== 'true') openedByHover = performance.now(); setMenu(button) } })
  item.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') leaveTimer = setTimeout(() => setMenu(null), 160) })
  button.addEventListener('click', () => {
    if (performance.now() - openedByHover < 350) return
    setMenu(button.getAttribute('aria-expanded') === 'true' ? null : button)
  })
  item.addEventListener('keydown', e => {
    const links = $$('.menu a', item), at = links.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') { e.preventDefault(); setMenu(button); requestAnimationFrame(() => links[(at + 1) % links.length].focus()) }
    if (e.key === 'ArrowUp' && at >= 0) { e.preventDefault(); (links[at - 1] ?? button).focus() }
  })
  item.addEventListener('focusout', e => { if (!item.contains(e.relatedTarget)) button.setAttribute('aria-expanded', 'false') })
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('.has-menu')) setMenu(null) })
document.addEventListener('keydown', e => {
  const open = menuButtons.find(b => b.getAttribute('aria-expanded') === 'true')
  if (e.key === 'Escape' && open) { setMenu(null); if (open.parentElement.contains(document.activeElement)) open.focus() }
})

/* ---------- moving around ---------- */
const dialogs = { search: $('dialog.search'), contents: $('dialog.contents') }
function land(target, flash) {
  target.scrollIntoView({ behavior: 'instant', block: 'start' })
  target.tabIndex = -1
  target.focus({ preventScroll: true })
  target.style.outline = 'none'
  if (flash) { target.classList.remove('found'); void target.offsetWidth; target.classList.add('found') }
  track()
}
let wiping = null
function go(id, { flash = false, push = true } = {}) {
  const target = document.getElementById(id)
  if (!target) return
  if (push && location.hash !== `#${id}`) history.pushState(null, '', `#${id}`)
  const crossing = (current?.closest('.chapter') ?? null) !== target.closest('.chapter')
  wiping?.skipTransition()
  // leaving the live scene is instant: reading comes first
  const wipe = crossing && current !== overview && target !== overview
  if (wipe && document.startViewTransition && !reduced.matches && !document.hidden) {
    wiping = document.startViewTransition(() => land(target, flash))
    wiping.ready.catch(() => {}); wiping.finished.catch(() => {}).then(() => { wiping = null })
  } else land(target, flash)
}
document.addEventListener('click', e => {
  const link = e.target.closest('a[href^="#"]')
  if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  if (link.classList.contains('skip-link')) return
  e.preventDefault()
  setMenu(null)
  if (dialogs.contents.open) dialogs.contents.close()
  go(link.hash.slice(1), { flash: link.classList.contains('anchor') })
})

/* ---------- reading position ---------- */
const navLinks = $$('.bar .menu a, .bar a.bar-item, dialog.contents li a, .chapter-nav ol > li > a')
const headings = $$('.chapter .doc-section h3[id]')
const subLinks = new Map($$('.chapter-nav ul a').map(a => [a.hash.slice(1), a]))
function showPlace(place, i) {
  $('span', place).textContent = `${String(i + 1).padStart(2, '0')} / ${sections.length}`
  for (const [q, n] of [['.prev', sections[i - 1]], ['.next', sections[i + 1]]]) { const a = $(q, place); a.hidden = !n; if (n) a.href = `#${n.id}` }
}
for (const c of chapters) showPlace($('.position', c), sections.indexOf($('.doc-section', c)))
let current = null, currentHeading = null, tone = ''
const below = () => scene.api && scene.host === stage ? scene.api.dark : scene.depth > .3
function track() {
  const line = header.offsetHeight + 60
  let active = sections[0]
  for (const s of sections) { if (s.getBoundingClientRect().top <= line) active = s; else break }
  if (innerHeight + scrollY >= root.scrollHeight - 4) active = sections.at(-1)
  if (active !== current) {
    current = active
    for (const a of navLinks) a.hash === `#${active.id}` ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current')
    const place = $('.position', active.closest('.chapter') ?? undefined)
    if (active !== overview) showPlace(place, sections.indexOf(active))
    for (const li of $$('.chapter-nav ol > li')) li.classList.toggle('open', li.firstElementChild.hash === `#${active.id}`)
    const chapter = chapterOf(active)
    for (const item of $$('.bar-item')) item.classList.toggle('here', item.textContent === chapter && active !== overview)
  }
  const box = active.closest('.chapter')?.getBoundingClientRect()
  if (box) header.style.setProperty('--p', Math.min(1, Math.max(0, (innerHeight * .5 - box.top) / box.height)).toFixed(3))
  let head = null
  for (const h of $$('h3[id]', active)) if (h.getBoundingClientRect().top <= line + 20) head = h
  if (head !== currentHeading) {
    subLinks.get(currentHeading?.id)?.classList.remove('at'); currentHeading = head
    subLinks.get(head?.id)?.classList.add('at')
  }
  const under = chapters.findLast(c => c.getBoundingClientRect().top <= header.offsetHeight / 2)
  // above the waterline the header is dark on light; below it the reverse
  const next = under ? under.dataset.tone : (below() ? 'deep' : 'scene')
  header.classList.toggle('docs', !!under)
  if (next !== tone) header.dataset.tone = tone = next
}
/* ---------- previous and next ---------- */
sections.forEach((s, i) => {
  if (s === overview || sections[i + 1]?.closest('.chapter') === s.closest('.chapter')) return // once, where a chapter ends
  const nav = document.createElement('nav')
  nav.className = 'around'
  nav.setAttribute('aria-label', `Around ${nameOf(s)}`)
  for (const [n, rel, text] of [[sections[i - 1], 'prev', 'Previous section'], [sections[i + 1], 'next', 'Next section']]) {
    if (!n) continue
    const a = document.createElement('a'), small = document.createElement('small')
    a.href = `#${n.id}`; a.className = rel; small.textContent = text
    a.append(small, nameOf(n)); nav.append(a)
  }
  s.append(nav)
})

/* ---------- tables on narrow screens keep their column names ---------- */
for (const table of $$('table')) {
  const names = $$('thead th', table).map(th => th.textContent)
  if (names.length) for (const row of $$('tbody tr', table)) [...row.children].forEach((cell, i) => { cell.dataset.label = names[i] })
}

/* ---------- step through a sequence ---------- */
for (const flow of $$('.lanes')) {
  const steps = $$('.step', flow), button = $('.step-through', flow)
  let at = -1
  const show = i => { steps.forEach((s, k) => s.classList.toggle('on', k === i)); at = i }
  button.hidden = false
  const next = d => {
    const i = (at + d + steps.length) % steps.length
    show(at < 0 && d < 0 ? steps.length - 1 : i)
    button.textContent = at === steps.length - 1 ? 'Start again' : 'Next step'
    $('#announce').textContent = `${at + 1}. ${$('p', steps[at]).textContent}`
  }
  button.addEventListener('click', () => next(1))
  button.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); next(1) }
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); next(-1) }
  })
  flow.addEventListener('run', async () => { // plays once when it comes into view, and yields to the reader
    let mine = true; const stop = () => { mine = false }
    for (const e of ['pointerenter', 'click', 'keydown']) flow.addEventListener(e, stop, { once: true })
    for (let i = 0; i < steps.length && mine; i++) { show(i); await new Promise(f => setTimeout(f, 780)) }
    if (mine) show(-1)
  }, { once: true })
  button.parentElement.removeAttribute('aria-hidden'); $('.lane-names', flow).setAttribute('aria-hidden', 'true')
  steps.forEach((s, i) => s.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && at !== i) { show(i); button.textContent = i === steps.length - 1 ? 'Start again' : 'Next step' } }))
}

/* ---------- copy ---------- */
async function copyText(value) {
  if (navigator.clipboard && isSecureContext) return navigator.clipboard.writeText(value)
  const area = document.createElement('textarea')
  area.value = value; area.readOnly = true; area.style.cssText = 'position:fixed;opacity:0'
  document.body.append(area); area.select()
  const ok = document.execCommand('copy'); area.remove()
  if (!ok) throw new Error('Unable to copy')
}
for (const block of $$('pre')) {
  const code = $('code', block), button = document.createElement('button')
  let timer
  button.type = 'button'; button.className = 'copy-code'; button.textContent = 'Copy'; button.setAttribute('aria-label', 'Copy code')
  button.addEventListener('click', async () => {
    try { await copyText(code.textContent); button.textContent = 'Copied'; button.dataset.state = 'done' } catch { button.textContent = 'Copy failed'; button.dataset.state = 'fail' }
    $('#announce').textContent = button.textContent
    clearTimeout(timer); timer = setTimeout(() => { button.textContent = 'Copy'; delete button.dataset.state }, 1800)
  })
  block.append(button)
}

/* ---------- search ---------- */
const input = $('#doc-search'), list = $('#search-results'), feedback = $('.search-feedback')
const fold = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
let index = null, results = [], picked = 0
function buildIndex() {
  const out = []
  const clean = el => { const c = el.cloneNode(true); c.querySelectorAll('.anchor, .around, .copy-code, .lane-head, .track').forEach(x => x.remove()); c.querySelectorAll('td, th, p, strong, span, small, div, li, a').forEach(x => x.after(' ')); return c.textContent.replace(/\s+/g, ' ').trim() }
  for (const s of sections) {
    const parts = [{ id: s.id, head: '', text: '' }]
    const walk = node => {
      for (const el of node.children) {
        if (el.matches('.stage, .motion-toggle, .around, h1, h2')) continue
        if (el.matches('h3')) { parts.push({ id: el.id || s.id, head: clean(el), text: '' }); continue }
        if (el.querySelector('h3')) { walk(el); continue }
        parts.at(-1).text += ' ' + clean(el)
      }
    }
    walk(s)
    const name = nameOf(s), full = $('h1, h2', s).textContent.replace(/#$/, '')
    const whole = fold(clean(s) + ' ' + name)
    for (const p of parts) out.push({ ...p, text: p.text.trim(), section: s.id, name, chapter: chapterOf(s), fName: fold(`${name} ${full}`), fHead: fold(p.head), fText: fold(p.text), whole })
  }
  return out
}
function query(q) {
  const tokens = fold(q.trim()).split(/\s+/).filter(Boolean)
  if (!tokens.length) return { tokens, hits: sections.map(s => ({ id: s.id, name: nameOf(s), chapter: chapterOf(s), head: '', text: '' })), count: sections.length }
  const hits = [], matched = new Set()
  for (const e of index) {
    let score = 0, all = true
    for (const t of tokens) {
      const word = new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
      const inName = !e.head && e.fName.includes(t), inHead = e.fHead.includes(t), inText = e.fText.includes(t)
      if (!inName && !inHead && !inText) { all = false; break }
      score += (inName ? (word.test(e.fName) ? 40 : 14) : 0) + (inHead ? (word.test(e.fHead) ? 24 : 9) : 0) + (inText ? (word.test(e.fText) ? 5 : 1) : 0)
    }
    if (!all) continue
    const phrase = tokens.join(' ')
    if (!e.head && (e.fName.startsWith(phrase))) score += 40
    if (e.fHead.startsWith(phrase)) score += 22
    if (tokens.length > 1 && e.fText.includes(phrase)) score += 9
    hits.push({ ...e, score }); matched.add(e.section)
  }
  // words spread across a section still find the section
  for (const e of index) if (!e.head && !matched.has(e.section) && tokens.every(t => e.whole.includes(t))) { hits.push({ ...e, score: 1 }); matched.add(e.section) }
  hits.sort((a, b) => b.score - a.score)
  return { tokens, hits: hits.slice(0, 40), count: matched.size }
}
function marked(el, text, tokens) {
  const f = fold(text)
  if (f.length !== text.length || !tokens.length) { el.append(text); return el }
  const spans = []
  for (const t of tokens) for (let i = f.indexOf(t); i >= 0; i = f.indexOf(t, i + t.length)) spans.push([i, i + t.length])
  spans.sort((a, b) => a[0] - b[0])
  let at = 0
  for (const [a, b] of spans) { if (a < at) continue; const m = document.createElement('mark'); m.textContent = text.slice(a, b); el.append(text.slice(at, a), m); at = b }
  el.append(text.slice(at)); return el
}
function snippet(text, tokens) {
  const f = fold(text), hit = Math.min(...tokens.map(t => f.indexOf(t)).filter(i => i >= 0))
  if (!Number.isFinite(hit)) return text.length > 130 ? text.slice(0, text.lastIndexOf(' ', 130)) + '…' : text
  let a = Math.max(0, hit - 45); if (a) a = text.indexOf(' ', a) + 1
  let b = Math.min(text.length, a + 150); if (b < text.length) b = text.lastIndexOf(' ', b)
  return (a ? '…' : '') + text.slice(a, b) + (b < text.length ? '…' : '')
}
function render() {
  const { tokens, hits, count } = query(input.value)
  results = hits; picked = 0
  feedback.textContent = !tokens.length ? `${count} sections` : count ? `${count} ${count === 1 ? 'section' : 'sections'} matching your search` : 'No matching documentation found.'
  list.replaceChildren(...hits.map((r, i) => {
    const li = document.createElement('li'), t = document.createElement('div'), title = document.createElement('span'), where = document.createElement('small')
    li.role = 'option'; li.id = `result-${i}`; t.className = 'r-title'
    marked(title, r.head || r.name, tokens); where.textContent = r.head ? r.name : r.chapter
    t.append(title, where); li.append(t)
    if (r.text && tokens.length) { const p = document.createElement('p'); p.className = 'r-text'; li.append(marked(p, snippet(r.text, tokens), tokens)) }
    li.addEventListener('click', () => open(i)); li.addEventListener('pointermove', () => { if (picked !== i) pick(i, false) })
    return li
  }))
  list.scrollTop = 0; pick(0)
}
function pick(i, scroll = true) {
  list.children[picked]?.setAttribute('aria-selected', 'false')
  picked = i; const li = list.children[i]
  if (!li) { input.removeAttribute('aria-activedescendant'); return }
  li.setAttribute('aria-selected', 'true'); input.setAttribute('aria-activedescendant', li.id)
  if (scroll) li.scrollIntoView({ block: 'nearest' })
}
function open(i) { const r = results[i]; if (!r) return; dialogs.search.close(); go(r.id, { flash: !!input.value.trim() }) }
function openSearch() {
  if (dialogs.search.open) { input.select(); return }
  if (dialogs.contents.open) dialogs.contents.close()
  index ??= buildIndex(); setMenu(null); dialogs.search.showModal(); input.focus(); input.select(); render()
}
input.addEventListener('input', render)
input.addEventListener('keydown', e => {
  const n = results.length
  if (e.key === 'ArrowDown' && n) { e.preventDefault(); pick((picked + 1) % n) }
  else if (e.key === 'ArrowUp' && n) { e.preventDefault(); pick((picked - 1 + n) % n) }
  else if (e.key === 'Enter') { e.preventDefault(); open(picked) }
  else if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; render() }
})
$('.search-open').addEventListener('click', openSearch)
document.addEventListener('keydown', e => {
  const el = document.activeElement, typing = el.matches('input, textarea, select') || el.isContentEditable
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !e.altKey && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); openSearch() }
})
for (const d of Object.values(dialogs)) d.addEventListener('click', e => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close() } })
$('.contents-open').addEventListener('click', () => {
  const link = $(`dialog.contents a[href="#${current.id}"]`)
  if (link) link.closest('details').open = true
  dialogs.contents.showModal()
})
$('dialog.contents .close').addEventListener('click', () => dialogs.contents.close())

/* ---------- the opening scene ---------- */
const scene = { depth: 0, api: null, host: null, visible: false, paused: store.get('motion') === 'off' }
const steps = $$('.scene-step'), stage = $('.stage'), canvas = $('canvas', stage), motionButton = $('.motion-toggle'), gauge = $('.gauge')
canvas.className = 'world'
const stills = [['./scene-0.6d1da5b34d.webp', './scene-0-tall.edecb50103.webp'], ['./scene-1.14d69e2205.webp', './scene-1-tall.1dc1a3dce2.webp'], ['./scene-2.563098f931.webp', './scene-2-tall.7189ec44d2.webp'], ['./scene-3.4a5f9f87e6.webp', './scene-3-tall.80e158fa8f.webp'], ['./scene-4.521428f15d.webp', './scene-4-tall.e9af44ef90.webp'], ['./scene-5.accb4b8dfd.webp', './scene-5-tall.bc6df1624f.webp']]
let tops = []
function measure() { const y = scrollY; tops = steps.map(s => s.getBoundingClientRect().top + y) }
function readDepth() {
  const y = scrollY; let i = 0
  while (i < tops.length - 2 && y >= tops[i + 1]) i++
  scene.depth = Math.min(5, Math.max(0, i + (y - tops[i]) / (tops[i + 1] - tops[i])))
}
function paintCopy() {
  if (root.classList.contains('stills')) return
  steps.forEach((s, i) => {
    const d = Math.abs(scene.depth - i), o = Math.max(0, Math.min(1, 1 - (d - .2) / .17))
    s.style.opacity = o; s.style.visibility = o ? 'visible' : 'hidden'; if (o > .15) s.classList.add('in'); else if (!o) s.classList.remove('in')
  })
}
function useStills() {
  // the stills are shorter than the scroll scene, so hold the reader's place
  const inScene = tops.length && scrollY < overview.offsetHeight - innerHeight / 2, step = steps[Math.round(scene.depth)], before = chapters[0].getBoundingClientRect().top
  scene.api?.dispose(); scene.api = null; canvas.remove()
  root.classList.remove('live'); root.classList.add('stills')
  const tall = innerWidth / innerHeight < .85 ? 1 : 0
  steps.forEach((s, i) => { s.style.cssText = `--still:url("${new URL(stills[i][tall], import.meta.url)}")` })
  if (inScene && scrollY) step.scrollIntoView({ behavior: 'instant' })
  else if (!inScene && tops.length) scrollBy({ top: chapters[0].getBoundingClientRect().top - before, behavior: 'instant' })
  measure(); readDepth(); track()
}
function syncMotion() {
  root.classList.toggle('motion-off', scene.paused)
  motionButton.setAttribute('aria-pressed', String(scene.paused)); motionButton.textContent = scene.paused ? 'Resume motion' : 'Pause motion'
  if (!scene.api) return
  scene.api.setPaused(scene.paused)
  scene.host && !document.hidden ? scene.api.start() : scene.api.stop()
}
motionButton.addEventListener('click', () => { scene.paused = !scene.paused; store.set('motion', scene.paused ? 'off' : 'on'); syncMotion() })

// One renderer serves the whole site. Its canvas moves to whichever window is on screen:
// the opening scene first, then the head of each chapter, then the footer.
const hosts = [stage, ...$$('[data-window]')], onScreen = new Set()
let swap = 0, ripple = 0
function hostProgress(el) { const b = el.getBoundingClientRect(); return Math.min(1, Math.max(0, (innerHeight - b.top) / (innerHeight + b.height))) }
function chooseHost() {
  const next = hosts.find(h => onScreen.has(h)) ?? null
  if (next === scene.host || !scene.api) return
  scene.host = next
  const turn = ++swap
  canvas.classList.remove('on')
  if (!next) { scene.api.stop(); return }
  // draw the first frame in place before revealing it over the still
  next === stage ? stage.append(canvas) : next.querySelector('.chapter-title') ? next.insertBefore(canvas, next.querySelector('.chapter-title')) : next.append(canvas)
  scene.api.window(next.dataset.window ?? null)
  scene.api.resize(next.clientWidth, next.clientHeight, devicePixelRatio)
  if (next === stage) scene.api.setProgress(scene.depth, true); else scene.api.setWindow(hostProgress(next), true)
  syncMotion()
  requestAnimationFrame(() => requestAnimationFrame(() => { if (turn === swap) canvas.classList.add('on') }))
}
let loading = false
async function loadScene() {
  if (loading || scene.api || root.classList.contains('stills')) return
  loading = true
  try {
    const [{ createScene }] = await Promise.all([import('./scene.eb2bf367b5.js'), document.fonts.load('600 20px "Host Grotesk"'), document.fonts.load('20px "Commit Mono"')])
    const small = innerWidth < 800 || (navigator.hardwareConcurrency ?? 8) <= 4
    const api = createScene(canvas, { small, onTooSlow: useStills, onWater: under => sound?.surface(under), onSurface: () => { if (scene.api) { gauge.classList.toggle('dark', scene.api.dark); track() } } })
    api.resize(stage.clientWidth, stage.clientHeight, devicePixelRatio)
    api.setProgress(scene.depth, true); api.prime()
    await api.ready()
    scene.api = api
    if (scrollY < 10) api.intro()
    root.classList.add('live'); chooseHost(); syncMotion()
  } catch (error) { useStills() }
}
if (reduced.matches) useStills()
else {
  measure(); readDepth(); paintCopy()
  const io = new IntersectionObserver(entries => {
    for (const e of entries) e.isIntersecting ? onScreen.add(e.target) : onScreen.delete(e.target)
    if (onScreen.size && !scene.api) { const idle = window.requestIdleCallback ?? (f => setTimeout(f, 200)); document.readyState === 'complete' ? idle(loadScene) : addEventListener('load', () => idle(loadScene), { once: true }) }
    if (scene.api) chooseHost()
  })
  for (const h of hosts) io.observe(h)
  document.addEventListener('visibilitychange', syncMotion)
  addEventListener('pointermove', e => {
    if (!scene.host || !scene.api || e.pointerType !== 'mouse') return
    const b = scene.host.getBoundingClientRect()
    if (e.clientY < b.top - 40 || e.clientY > b.bottom + 40) return
    scene.api.setPointer((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2)
  }, { passive: true })
  addEventListener('pointerdown', e => { if (scene.host && !e.target.closest('a, button, dialog')) scene.api?.press() }, { passive: true })
  const ro = new ResizeObserver(() => { measure(); if (scene.host) scene.api?.resize(scene.host.clientWidth, scene.host.clientHeight, devicePixelRatio) })
  for (const h of hosts) ro.observe(h)
}

/* ---------- sound: off until asked for, and only loaded then ---------- */
const soundButton = $('.sound-toggle'); let sound = null, hearing = false
soundButton.addEventListener('click', async () => {
  hearing = !hearing
  soundButton.setAttribute('aria-pressed', String(hearing)); $('span', soundButton).textContent = hearing ? 'Sound on' : 'Sound off'
  if (hearing) { sound ??= (await import('./sound.337bc7de65.js')).createSound(); if (hearing) { sound.on(); sound.surface(!!scene.api?.under); sound.station(Math.round(scene.depth)) } } else sound?.off()
})
document.addEventListener('visibilitychange', () => { if (hearing) document.hidden ? sound?.off() : sound?.on() })

/* ---------- figures ---------- */
const chime = i => { if (hearing) sound?.tick(i) }
const press = (el, fn) => { el.addEventListener('click', fn); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } }) }
for (const fig of $$('.fig-layers')) {
  const layers = $$('.layer', fig), rows = $$('tbody tr', fig.closest('section')), say = $('.fig-say', fig); let at = -1
  const set = i => { if (i === at) return; at = i; layers.forEach((l, k) => { l.classList.toggle('on', k === i); l.classList.toggle('up', i >= 0 && k > i) }); rows.forEach((r, k) => r.classList.toggle('lit', k === i)); say.textContent = i < 0 ? '' : rows[i].children[1].textContent }
  layers.forEach((l, i) => { l.addEventListener('pointerenter', () => set(i)); l.addEventListener('focus', () => set(i)); press(l, () => { set(i); chime(i) }) })
  rows.forEach((r, i) => r.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') set(i) }))
  fig.addEventListener('run', async () => { for (let i = 0; i < 7 && at === i - 1; i++) { set(i); await wait(430) } if (at === 6) { await wait(500); if (at === 6) set(0) } }, { once: true })
}
for (const fig of $$('.fig-life')) {
  const nodes = $$('.node', fig), heads = $$('h3', fig.closest('section'))
  nodes.forEach((n, i) => press(n, () => { chime(i); go(heads[i].id, { flash: true }) }))
  addEventListener('scroll', () => { if (!fig.classList.contains('near') && current?.id !== 'key-lifecycle') return; nodes.forEach((n, i) => n.classList.toggle('on', heads[i] === currentHeading)) }, { passive: true })
}
for (const fig of $$('.fig-signals')) {
  const say = $('.fig-say', fig), text = [...fig.closest('section').querySelectorAll('p')].map(p => p.textContent).find(t => t.startsWith('If account proof fails')).split('. '), lines = { identity: text[0], app: text[1], device: text[2] }
  const show = () => { const bad = $$('button[data-k][aria-pressed="true"]', fig).map(b => b.dataset.k); $$('.feed', fig).forEach(f => f.classList.toggle('bad', bad.includes(f.dataset.k))); fig.classList.toggle('shut', bad.length > 0); say.textContent = bad.map(k => lines[k] + '.').join(' ') }
  fig.addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (!b) return; b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); chime(b.getAttribute('aria-pressed') === 'true' ? 0 : 4); show() })
}
const wait = ms => new Promise(f => setTimeout(f, reduced.matches ? 0 : ms))
for (const fig of $$('.fig-chain')) {
  const go = $('.fig-go', fig), say = $('.fig-say', fig), certs = $$('.cert', fig), links = $$('.link', fig)
  const checks = $$('.detail-list > div', fig.closest('section'))
  let run = 0
  const start = async () => {
    const me = ++run, on = () => me === run
    for (const el of [...certs, ...links]) el.classList.remove('ok', 'busy')
    const mark = i => { checks.forEach((c, k) => c.classList.toggle('checking', k === i)); say.textContent = checks[i] ? $('strong', checks[i]).textContent : '' }
    mark(0)
    for (let i = 0; i < 4; i++) { certs[i].classList.add('busy'); await wait(640); if (!on()) return; certs[i].classList.add('ok'); chime(i); links[i]?.classList.add('ok'); if (i === 3) mark(1) }
    for (let i = 2; i < checks.length; i++) { await wait(950); if (!on()) return; mark(i) }
    await wait(1400); if (on()) { mark(-1); go.textContent = 'Run again' }
  }
  go.addEventListener('click', start); fig.addEventListener('run', start, { once: true })
}
for (const fig of $$('.fig-nonce')) {
  const go = $('.fig-go', fig), say = $('.fig-say', fig); let timer, busy = false
  const move = (name, ms) => { fig.classList.remove('issue', 'accept', 'bounce'); void fig.offsetWidth; fig.classList.add(name); return wait(ms) }
  const set = (state, text, label) => { fig.dataset.state = state; say.textContent = text; go.textContent = label }
  go.addEventListener('click', async () => {
    if (busy) return; busy = true
    const state = fig.dataset.state
    if (state === 'none' || state === 'expired' || state === 'rejected') {
      set('pending', 'Pending', 'Submit it')
      clearTimeout(timer); timer = setTimeout(() => { if (fig.dataset.state === 'pending') { fig.classList.remove('issue'); set('expired', 'Expired', 'Create a nonce') } }, 12000)
      await move('issue', 900)
    } else if (state === 'pending') { clearTimeout(timer); set('consumed', 'Accepted. The challenge is consumed.', 'Submit it again'); await move('accept', 1000) }
    else { await move('bounce', 1150); say.textContent = 'Rejected. Already used.'; go.textContent = 'Create a nonce'; fig.dataset.state = 'consumed'; fig.classList.remove('bounce', 'accept'); fig.dataset.state = 'rejected' }
    busy = false
  })
}
for (const fig of $$('.fig-boot')) {
  const say = $('.fig-say', fig), rows = $$('tbody tr', fig.closest('section'))
  const set = name => { fig.dataset.state = name; for (const b of $$('[data-set]', fig)) b.setAttribute('aria-pressed', String(b.dataset.set === name)); say.textContent = rows.find(r => r.children[0].textContent === name).children[1].textContent }
  fig.addEventListener('click', e => { const b = e.target.closest('[data-set]'); if (b) set(b.dataset.set) })
  set('Verified')
}

/* ---------- things that happen once, as they arrive ---------- */
if (!reduced.matches) {
  const once = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { e.target.classList.add('seen'); once.unobserve(e.target) } })
  for (const el of $$('.chapter h2, .chapter-title, .detail-list, .mistake-list, .reference-list')) once.observe(el)
  const play = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting && !scene.paused) { e.target.dispatchEvent(new Event('run')); play.unobserve(e.target) } }, { threshold: .6 })
  for (const el of $$('.lanes, .fig-chain, .fig-layers')) play.observe(el)
}
const near = new IntersectionObserver(es => { for (const e of es) e.target.classList.toggle('near', e.isIntersecting) })
for (const el of $$('.fig, .architecture-strip')) near.observe(el)
reduced.addEventListener('change', () => { if (reduced.matches) useStills() })

let pending = false
function onScroll() {
  if (pending) return
  pending = true
  requestAnimationFrame(() => { pending = false; readDepth(); if (scrollY < overview.offsetHeight + innerHeight) { paintCopy(); scene.api?.setProgress(scene.depth); if (hearing) sound?.station(Math.round(scene.depth)); gauge.style.setProperty('--d', scene.depth.toFixed(3)); if (!scene.api) gauge.classList.toggle('dark', scene.depth > .3) } if (scene.host?.dataset.window) scene.api?.setWindow(hostProgress(scene.host)); track() })
}
addEventListener('scroll', onScroll, { passive: true })
addEventListener('resize', () => { if (tops.length) measure(); onScroll() })

if (location.hash.length > 1) { const t = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t) t.scrollIntoView({ behavior: 'instant' }) }
readDepth(); track()
document.fonts?.ready.then(() => { measure(); onScroll() })
