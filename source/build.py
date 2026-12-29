#!/usr/bin/env python3
"""Assembles index.html from content.html (the original documentation, never edited) and writes fingerprinted assets."""
import re, hashlib, pathlib, shutil, html
ROOT = pathlib.Path(__file__).parent
OUT = ROOT.parent if (ROOT.parent/'vercel.json').exists() else ROOT/'dist'
src = (ROOT/'content.html').read_text()

CHAPTERS = [  # same groups the original app.js used
    ('foundations', 'Foundations', 'overview', 'paper'), ('hardware', 'Hardware security', 'tee', 'deep'),
    ('platform', 'Platform attestation', 'nonce', 'sand'), ('policy-chapter', 'Security policy', 'server-validation', 'paper'),
    ('server', 'Server engineering', 'auth-architecture', 'deep'), ('sources', 'Source material', 'references', 'paper')]
ART = {'foundations': 'light', 'hardware': 'dark', 'platform': 'dark', 'policy-chapter': 'dark', 'server': 'dark'}  # tone of the picture behind the title

# Who acts in each documented step. (from, to); the same lane twice means the work stays there.
LANES = {
    'tee-internals': (['Your app', 'Android Keystore', 'KeyMint'], [(0,1),(1,1),(1,2),(2,2),(2,0)]),
    'key-attestation': (['Your server', 'The app', 'Android Keystore'], [(0,0),(1,2),(2,1),(1,0),(0,0)]),
    'meta-attestation': (['Your server', 'Quest app', 'Meta'], [(0,0),(0,1),(1,2),(2,1),(1,0),(0,2),(2,0),(0,0)]),
}
STATE = {'Verified':'good','SelfSigned':'warn','Unverified':'bad','Failed':'bad','Advanced':'good','Basic':'warn','NotTrusted':'bad'}

nav = re.findall(r'<a href="#([\w-]+)">(.*?)</a>', src[src.index('<nav aria-label'):src.index('</nav>')])
raw = {m[1]: m[0] for m in re.findall(r'(<section class="doc-section[^"]*" id="([\w-]+)">.*?</section>)', src, re.S)}
assert [n[0] for n in nav] == list(raw), 'navigation and sections disagree'
order = list(raw)
text = lambda s: html.unescape(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', s))).strip()
slug = lambda s: re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
heads = {}
def words(s):  # wraps each word so a line can rise out of the water; the text itself is unchanged
    return re.sub(r'[^\s<>]+(?![^<]*>)', lambda m: f'<span class="w"><span>{m[0]}</span></span>', s)

# Working figures. They sit beside the original text and use its terms; check.py ignores them.
CERT = lambda x, i: f'<g class="cert" style="--i:{i}" transform="translate({x} 34)"><rect class="sheet" width="112" height="150" rx="8"/><path class="lines" d="M18 96h76M18 108h76M18 120h52"/><g class="stamp"><circle cx="56" cy="50" r="24"/><path d="M56 26v6M56 68v6M32 50h6M74 50h6M39 33l4 4M69 63l4 4M73 33l-4 4M43 63l-4 4"/><circle class="dot" cx="56" cy="50" r="8"/></g><rect class="scan" x="4" y="4" width="104" height="3" rx="1.5"/></g>'
LAYERS = ['TEE', 'StrongBox', 'Android key attestation', 'Meta application attestation', 'Meta user verification', 'Entitlement', 'Your backend session']
LIFE = ['Creation', 'Attestation', 'Registration', 'Proof of possession', 'Rotation', 'Revocation']
FIGURES = {
 'security-layers': ('div class="table-wrap"', '', '<figure class="fig fig-layers" data-fig="layers"><svg viewBox="0 0 640 400" role="group" aria-label="Seven security layers, from hardware at the bottom to your backend at the top">' + ''.join(f'<g class="layer" tabindex="0" role="button" aria-label="{t}" data-i="{i}" style="--i:{i}"><g class="tile" transform="translate(60 {300 - i * 42})"><path class="left" d="M0 40v14l150 40V80z"/><path class="right" d="M300 40v14l-150 40V80z"/><path class="top" d="M0 40L150 0l150 40-150 40z"/><path class="etch" d="{p}"/></g><path class="lead" pathLength="100" d="M{360} {340 - i * 42}h44"/><text x="414" y="{345 - i * 42}">{t}</text></g>' for i, (t, p) in enumerate(zip(LAYERS, ['M112 40l38-10 38 10-38 10zM60 40l22-6M240 40l-22-6M150 20v-6', 'M100 40l50-13 50 13-50 13zM122 40l28-7 28 7-28 7z', 'M90 34l40-11 40 11M110 46l40-11 40 11M130 58l40-11', 'M110 40a40 11 0 1 0 80 0a40 11 0 1 0-80 0M136 41l10 5 20-12', 'M128 34a22 6 0 1 0 44 0a22 6 0 1 0-44 0M106 54q44-22 88 0', 'M112 40l60-16 16 4-60 16zM150 46l24-6', 'M96 42l54-15 54 15-54 15zM126 42l54-15M96 42l24 7M150 57V50']))) + '</svg><p class="fig-say" role="status"></p></figure>'),
 'key-lifecycle': ('h3', 'Creation', '<figure class="fig fig-life" data-fig="life"><svg viewBox="0 0 640 300" role="group" aria-label="The six stages of a key, as a loop"><ellipse class="orbit" cx="320" cy="146" rx="232" ry="100"/><ellipse class="orbit-run" cx="320" cy="146" rx="232" ry="100" pathLength="100"/><g class="key" transform="translate(320 146)"><g class="key-in"><circle r="25" cx="-34"/><circle r="10" cx="-36" class="eye"/><path d="M-9-7H62v14H50v13H40V7H31v9H22V7H-9z"/></g></g>' + ''.join(f'<g class="node" tabindex="0" role="button" aria-label="{t}" data-i="{i}" transform="translate({x} {y})"><circle r="17"/><circle r="6" class="pip"/><text y="{ty}" text-anchor="middle">{t}</text></g>' for i, (t, x, y, ty) in enumerate(zip(LIFE, [204, 436, 552, 436, 204, 88], [59.5, 59.5, 146, 232.5, 232.5, 146], [-28, -28, 42, 42, 42, 42]))) + '</svg></figure>'),
 'combined-signals': ('h3', 'Why this is better than one giant check', '<figure class="fig fig-signals" data-fig="signals"><svg viewBox="0 0 640 270" role="img" aria-label="Three separate checks feeding one session decision">' + ''.join(f'<g class="feed" data-k="{k}"><rect x="16" y="{22 + i * 82}" width="196" height="60" rx="14"/><text x="38" y="{57 + i * 82}">{t}</text><path class="pipe" d="M212 {52 + i * 82}C330 {52 + i * 82} 330 134 {438} 134"/><path class="flow-run" pathLength="100" d="M212 {52 + i * 82}C330 {52 + i * 82} 330 134 {438} 134"/></g>' for i, (k, t) in enumerate([('identity', 'Account proof'), ('app', 'Package digest'), ('device', 'Device integrity')])) + '<g class="session"><rect class="frame" x="444" y="44" width="176" height="180" rx="8"/><path class="arch" d="M488 224v-66a44 44 0 0 1 88 0v66z"/><g class="doors"><path class="door-l" d="M488 224v-66a44 44 0 0 1 44-44v110z"/><path class="door-r" d="M576 224v-66a44 44 0 0 0-44-44v110z"/></g><text x="532" y="76" text-anchor="middle">Session</text></g></svg><div class="fig-bar states"><button type="button" data-k="identity" aria-pressed="false">Fail account proof</button><button type="button" data-k="app" aria-pressed="false">Wrong package digest</button><button type="button" data-k="device" aria-pressed="false">NotTrusted</button></div><p class="fig-say" role="status"></p></figure>'),
 'certificate-chain': ('h3', 'Checks that matter', '<figure class="fig fig-chain" data-fig="chain"><svg viewBox="0 0 640 218" role="img" aria-label="A chain of four certificates, from the attested key to the trusted root">' + CERT(6,0) + CERT(178,1) + CERT(350,2) + CERT(522,3).replace('class="cert"', 'class="cert root"') + ''.join(f'<g class="link" style="--i:{i}" transform="translate({x} 108)"><rect x="-26" y="-9" width="32" height="18" rx="9"/><rect x="-6" y="-9" width="32" height="18" rx="9"/></g>' for i, x in enumerate([148, 320, 492])) + '</svg><div class="fig-bar"><button type="button" class="fig-go">Run the checks</button><p class="fig-say" role="status"></p></div></figure>'),
 'nonce': ('h3', 'Good nonce behavior', '<figure class="fig fig-nonce" data-fig="nonce" data-state="none"><svg viewBox="0 0 640 210" role="img" aria-label="A nonce travels from the client to the server, which accepts it once"><path class="surface" d="M0 150q20-8 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0"/><g class="end"><rect x="24" y="52" width="104" height="72" rx="22"/><rect x="40" y="68" width="72" height="34" rx="14"/><circle cx="58" cy="85" r="4"/><circle cx="94" cy="85" r="4"/></g><path class="route" d="M140 88C240 20 380 20 480 88"/><g class="end server"><rect x="500" y="24" width="116" height="126" rx="6"/><circle class="track-ring" cx="558" cy="88" r="33"/><circle class="life" cx="558" cy="88" r="33" pathLength="100"/><circle class="slot" cx="558" cy="88" r="17"/></g><g class="bead"><circle r="13"/><circle class="hole" r="5"/></g></svg><div class="fig-bar"><button type="button" class="fig-go">Create a nonce</button><p class="fig-say" role="status"></p></div></figure>'),
 'verified-boot': ('h3', 'deviceLocked', '<figure class="fig fig-boot" data-fig="boot" data-state="Verified"><svg viewBox="0 0 640 190" role="img" aria-label="The boot chain, from the hardware protected root through the bootloader to the verified partitions">' + ''.join(f'<g class="stage-{i}" transform="translate({x} 40)"><g class="block"><path class="top" d="M0 24L60 0l60 24-60 24z"/><path class="left" d="M0 24v52l60 24V48z"/><path class="right" d="M120 24v52l-60 24V48z"/><path class="etch" d="M22 24l38-15 38 15-38 15z"/></g><text x="60" y="132" text-anchor="middle">{t}</text></g>' for i, (x, t) in enumerate([(20, 'Hardware root'), (190, 'Bootloader'), (360, 'Partitions'), (500, 'rootOfTrust')])) + ''.join(f'<path class="join join-{i}" pathLength="100" d="M{a} 90h{b}"/>' for i, (a, b) in enumerate([(144, 42), (314, 42), (482, 16)])) + '</svg><div class="fig-bar states">' + ''.join(f'<button type="button" data-set="{k}" aria-pressed="{str(k == "Verified").lower()}">{k}</button>' for k in ['Verified', 'SelfSigned', 'Unverified', 'Failed']) + '</div><p class="fig-say" role="status"></p></figure>'),
 'strongbox': ('h3', 'TEE compared with StrongBox', '<figure class="fig fig-iso" data-fig="iso"><svg viewBox="0 0 640 230" aria-hidden="true"><g class="tee-side"><path class="plate" d="M20 128L160 72l140 56-140 56z"/><path class="plate-edge" d="M20 128v14l140 56 140-56v-14l-140 56z"/>' + ''.join(f'<g class="cube" style="--i:{(i*5+j*3)%7}" transform="translate({88+i*26-j*26} {104+i*10.4+j*10.4})"><path class="top" d="M0 0l24-9.600 24 9.600-24 9.600z"/><path class="left" d="M0 0v18l24 9.600V9.600z"/><path class="right" d="M48 0v18l-24 9.600V9.600z"/></g>' for i in range(3) for j in range(3) if not (i == 2 and j < 2) ) + '<g class="secure" transform="translate(178 118)"><path class="right" d="M0 0l40 16v30L0 30z"/><path class="left" d="M80 0L40 16v30l40-16z"/><path class="top" d="M0 0l40-16 40 16-40 16z"/></g><path class="signal" pathLength="100" d="M108 160L198 124"/></g><g class="box-side" transform="translate(470 40)">' + ''.join(f'<g class="slab" style="--i:{i}" transform="translate(0 {96-i*19})"><path class="left" d="M0 20v12l70 28V48z"/><path class="right" d="M140 20v12L70 60V48z"/><path class="top" d="M0 20L70-8l70 28-70 28z"/><ellipse class="bore" cx="70" cy="20" rx="24" ry="9.600"/></g>' for i in range(5)) + '</g><path class="bus-base" d="M300 142h70l40 18h60"/><path class="bus" pathLength="100" d="M300 142h70l40 18h60"/></svg></figure>'),
}

def lanes(block, sid):
    names, steps = LANES[sid]; n = len(names); c = lambda i: (i + .5) / n * 100
    it = iter(steps)
    def row(m):
        a, b = next(it)
        kind = 'self' if a == b else ('right' if b > a else 'left')
        lo, hi = min(c(a), c(b)), max(c(a), c(b))
        return (f'<div class="step" data-kind="{kind}">{m[1]}<div class="track" aria-hidden="true" style="--n:{n};--a:{c(a):.3f}%;--b:{c(b):.3f}%;--lo:{lo:.3f}%;--len:{hi-lo:.3f}%"><i class="wire"></i><b class="packet"></b></div></div>')
    body = re.sub(r'<div>(<span>\d+</span><p>.*?</p>)</div>', row, block, flags=re.S)
    assert next(it, None) is None
    head = ''.join(f'<span>{x}</span>' for x in names)
    return body.replace('<div class="flow">', f'<div class="flow lanes" style="--n:{n}"><div class="lane-head" aria-hidden="true"><button type="button" class="step-through" hidden>Step through</button><div class="lane-names">{head}</div></div>', 1)

def section(sid):
    s = raw[sid]
    # deep links on every h3 that is a real subsection (cards inside grids get one too)
    heads[sid] = []
    def h3(m):
        base = f'{sid}-{slug(text(m[1]))}'; hid = base; k = 2
        while hid in [h[0] for h in heads[sid]]: hid = f'{base}-{k}'; k += 1
        heads[sid].append((hid, text(m[1])))
        return f'<h3 id="{hid}">{m[1]}<a class="anchor" href="#{hid}" aria-label="Link to {html.escape(text(m[1]))}"></a></h3>'
    s = re.sub(r'<h3>(.*?)</h3>', h3, s, flags=re.S)
    if sid in FIGURES:
        tag, head, fig = FIGURES[sid]; k = re.search('<' + re.escape(tag) if '=' in tag else rf'<h3[^>]*>{re.escape(head)}<', s) or re.search('<div aria-label="Scrollable technical table"', s); assert k, sid
        s = s[:k.start()] + fig + s[k.start():]
    s = re.sub(r'<h2>(.*?)</h2>', lambda m: f'<h2>{m[1]}<a class="anchor" href="#{sid}" aria-label="Link to {html.escape(text(m[1]))}"></a></h2>', s, count=1, flags=re.S)
    if sid in LANES: s = re.sub(r'<div class="flow">.*?</div>\s*</div>', lambda m: lanes(m[0], sid), s, count=1, flags=re.S)
    def table(m):
        t = m[0]; firsts = [text(x) for x in re.findall(r'<tr>\s*<t[dh]>(.*?)</t[dh]>', t, re.S)]
        ident = [x for x in firsts if re.fullmatch(r'[a-z]+(_[a-z0-9]+)+|[a-z]+([A-Z][a-z]+)+|exp|nonce|timestamp|version|purpose|origin|Advanced|Basic|NotTrusted', x)]
        cls = ' class="fields"' if len(ident) > len(firsts) * .6 else ''
        t = re.sub(r'(<tr>\s*<(t[dh]))>(\w+)(</t[dh]>)', lambda k: f'{k[1]} data-state="{STATE[k[3]]}">{k[3]}{k[4]}' if k[3] in STATE else k[0], t)
        if sid == 'testing': t = re.sub(r'<td>(Reject)', r'<td data-state="bad">\1', t)
        cols = len(re.findall(r'<t[dh]', re.search(r'<tr>.*?</tr>', t, re.S)[0]))
        return t.replace('<table>', f'<table{cls} data-cols="{cols}">')
    s = re.sub(r'<table>.*?</table>', table, s, flags=re.S)
    # colour the one request example without changing a character of it
    def req(m):
        c = m[1]
        k = re.fullmatch(r'(https://[^/]+)(/[^?]+)\?(\w+)=(&lt;\w+&gt;)&amp;(\w+)=(&lt;\w+&gt;)', c); assert k, c
        return (f'<pre><code><span class="c-host">{k[1]}</span><span class="c-path">{k[2]}</span>?<span class="c-key">{k[3]}</span>=<span class="c-val">{k[4]}</span>&amp;<span class="c-key">{k[5]}</span>=<span class="c-val">{k[6]}</span></code></pre>')
    return re.sub(r'<pre><code>(.*?)</code></pre>', req, s, flags=re.S)

# ----- opening scene: the original overview, split across the scroll -----
o = raw['overview']
rise = lambda t: words(t)
intro = re.search(r'<div class="hero-intro">(.*)</div>\s*<h2 class="foundation-heading">', o, re.S)[1]
cover = re.search(r'<h2 class="foundation-heading">(.*?)</h2>', o)[1]
cards = re.findall(r'<div class="summary-card">\s*<h2>(.*?)</h2>\s*(<p>.*?</p>)\s*</div>', o, re.S)
callout = re.search(r'<div class="callout">(.*?)</div>', o, re.S)[1]
targets = ['tee', 'strongbox', 'key-attestation', 'meta-attestation']; assert len(cards) == 4
intro = re.sub(r'(<h1>)(.*?)(</h1>)', lambda m: m[1] + words(m[2]) + m[3], intro, flags=re.S)
steps = [f'<div class="scene-step hero-intro" data-step="0" id="depth-0">{intro}</div>']
for i, (h, p) in enumerate(cards):
    lead = f'<h2 class="foundation-heading">{cover}</h2>' if i == 0 else ''
    steps.append(f'<div class="scene-step" data-step="{i+1}" id="depth-{i+1}" data-side="{"right" if i % 2 else "left"}"><div class="scene-copy">{lead}<h3 class="scene-title"><a href="#{targets[i]}">{words(h)}</a></h3>{p}</div></div>')
steps.append(f'<div class="scene-step" data-step="5" id="depth-5" data-side="left"><div class="scene-copy rule">{re.sub(r'(<p>)(.*?)(</p>)', lambda m: m[1] + words(m[2]) + m[3], callout, flags=re.S)}</div></div>')

names = ['Overview'] + [text(h) for h, _ in cards] + [text(re.search(r'<strong>(.*?)</strong>', callout)[1])]
gauge = '<nav class="gauge" aria-label="Depth"><div><svg viewBox="0 0 24 300" aria-hidden="true"><path class="tube" d="M12 6v288"/><path class="mark" d="M2 0q2.500-3 5 0t5 0 5 0 5 0"/></svg><ol>' + ''.join(f'<li><a href="#depth-{i}"><span>{n}</span></a></li>' for i, n in enumerate(names)) + '</ol></div></nav>'
bounds = [order.index(c[2]) for c in CHAPTERS] + [len(order)]
chapters = [(c, order[bounds[i]:bounds[i+1]]) for i, c in enumerate(CHAPTERS)]
label = dict(nav)

def aside(cid, name, ids):
    li = ''.join(f'<li><a href="#{i}">{label[i]}</a>' + (('<ul>' + ''.join(f'<li><a href="#{h}">{html.escape(t)}</a></li>' for h, t in heads[i]) + '</ul>') if heads.get(i) else '') + '</li>' for i in ids if i != 'overview')
    return f'<aside class="chapter-nav"><nav aria-label="{name} sections"><p class="chapter-nav-title">{name}</p><ol>{li}</ol><div class="position"><span></span><a class="prev" aria-label="Previous section"><svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg></a><a class="next" aria-label="Next section"><svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg></a></div></nav></aside>'

main = ''
for (cid, name, first, tone), ids in chapters:
    body = '\n'.join(section(i) for i in ids if i != 'overview')
    art = f'<picture><source media="(max-width:700px)" srcset="@@img/chapter-{cid}-s.webp@@"><img src="@@img/chapter-{cid}.webp@@" alt="" width="1920" height="760" loading="lazy" decoding="async"></picture>' if cid in ART else ''
    main += f'''<div class="chapter" data-tone="{tone}" id="chapter-{cid}" data-name="{name}">
<div class="chapter-head{'' if art else ' plain'}"{f' data-art="{ART[cid]}" data-window="{cid}"' if art else ''}>{art}<p class="chapter-title">{name}</p></div>
<div class="chapter-grid">{aside(cid, name, ids)}
<div class="chapter-body">
{body}
</div></div></div>
'''

def bar():
    out = ''
    for (cid, name, first, tone), ids in chapters:
        if len(ids) == 1: out += f'<li><a class="bar-item" href="#{ids[0]}">{name}</a></li>'; continue
        links = ''.join(f'<li><a href="#{i}">{label[i]}</a></li>' for i in ids)
        out += f'<li class="has-menu"><button class="bar-item" type="button" aria-expanded="false" aria-controls="menu-{cid}">{name}<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg></button><ul class="menu" id="menu-{cid}">{links}</ul></li>'
    return out
sheet = ''.join(f'<details name="contents"><summary>{c[1]}<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg></summary><ul>' + ''.join(f'<li><a href="#{i}">{label[i]}</a></li>' for i in ids) + '</ul></details>' for c, ids in chapters)

page = f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="{re.search(r'<meta content="([^"]*)" name="description"', src)[1]}">
<meta name="theme-color" content="#e9b99d">
<title>{re.search(r'<title>(.*?)</title>', src)[1]}</title>
<link rel="icon" href="@@img/icon.svg@@" type="image/svg+xml">
<link rel="preload" href="@@fonts/host-grotesk.woff2@@" as="font" type="font/woff2" crossorigin>
<link rel="preload" as="image" href="@@img/scene-0.webp@@" media="(min-aspect-ratio:17/20)" fetchpriority="high">
<link rel="preload" as="image" href="@@img/scene-0-tall.webp@@" media="(max-aspect-ratio:17/20)" fetchpriority="high">
<script>(function(d){{d.classList.add('js');try{{if(localStorage.getItem('theme')==='night')d.dataset.theme='night'}}catch(e){{}}}})(document.documentElement)</script>
<link rel="stylesheet" href="@@styles.css@@">
</head>
<body>
<a class="skip-link" href="#about">Skip to documentation</a>
<header class="site-header" data-tone="scene">
<a class="brand-name" href="#overview">L1rson108<span>.</span></a>
<nav class="bar" aria-label="Documentation navigation"><ul>{bar()}</ul></nav>
<div class="header-tools">
<button class="search-open" type="button" aria-haspopup="dialog" aria-keyshortcuts="/ Control+k Meta+k" aria-label="Search documentation"><svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="7.5" cy="7.5" r="5.5"/><path d="M12 12l4.5 4.5"/></svg><span>Search</span><kbd>/</kbd></button>
<button class="theme-toggle" type="button" aria-pressed="false" aria-label="Dark pages"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><path class="fill" d="M2.5 10a7.5 7.5 0 0 0 15 0z"/></svg></button>
<button class="contents-open" type="button" aria-haspopup="dialog">Contents</button>
</div>
</header>
<main id="content">
<section class="doc-section overview" id="overview" data-tone="scene">
<div class="stage" aria-hidden="true"><picture class="poster"><source media="(max-aspect-ratio:17/20)" srcset="@@img/scene-0-tall.webp@@"><img src="@@img/scene-0.webp@@" alt="" width="1600" height="900" fetchpriority="high"></picture><canvas></canvas></div>
{chr(10).join(steps)}
{gauge}
<div class="motion-rail"><button class="sound-toggle" type="button" aria-pressed="false"><svg viewBox="0 0 28 16" aria-hidden="true"><path d="M1 8q3-6 6 0t6 0 6 0 6 0"/></svg><span>Sound off</span></button><button class="motion-toggle" type="button" aria-pressed="false">Pause motion</button></div>
</section>
{main}</main>
<footer class="site-footer" data-tone="deep">
<div class="footer-art" data-window="footer" aria-hidden="true"><img src="@@img/chapter-footer.webp@@" alt="" width="1920" height="760" loading="lazy" decoding="async"></div>
<div class="footer-row"><a class="brand-name" href="#overview">L1rson108<span>.</span></a>
<p>Android and VR security</p><p>Technical documentation</p><p>Android / Quest / Multiplayer</p><p>Original research: November 2026</p>
<a class="to-top" href="#overview">Back to top</a></div>
</footer>
<dialog class="contents" aria-label="Contents"><div class="dialog-top"><p>Contents</p><button type="button" class="close">Close</button></div>{sheet}</dialog>
<dialog class="search" aria-label="Search documentation"><form method="dialog" role="search"><label class="sr" for="doc-search">Search documentation</label><svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="7.5" cy="7.5" r="5.5"/><path d="M12 12l4.5 4.5"/></svg><input id="doc-search" type="search" placeholder="Search terms" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="search-results" aria-autocomplete="list"><button type="submit" class="close">Close</button></form><p class="search-feedback" role="status"></p><ul id="search-results" role="listbox" aria-label="Search results"></ul></dialog>
<div class="sr" role="status" id="announce"></div>
<script type="module" src="@@app.js@@"></script>
</body>
</html>
'''

# ----- fingerprint assets, then resolve references inside css/js/html -----
assets = OUT/'assets'; shutil.rmtree(assets, ignore_errors=True); assets.mkdir(parents=True)
urls = {}
def emit(name, data):
    p = pathlib.Path(name); h = hashlib.sha256(data).hexdigest()[:10]; f = f'{p.stem}.{h}{p.suffix}'
    (assets/f).write_bytes(data); urls[name] = f; return f
for p in sorted((ROOT/'static').rglob('*')):
    if p.is_file(): emit(str(p.relative_to(ROOT/'static')), p.read_bytes())
sub = lambda s, pre: re.sub(r'@@([^@]+)@@', lambda m: pre + urls[m[1]], s)
emit('sound.js', (ROOT/'sound.js').read_bytes())
emit('scene.js', (ROOT/'scene.bundle.js').read_bytes())
emit('styles.css', sub((ROOT/'styles.css').read_text(), '').encode())
emit('app.js', sub((ROOT/'app.js').read_text(), './').encode())
(OUT/'index.html').write_text(sub(page, 'assets/'))
print('built', OUT, {k: len((assets/v).read_bytes()) for k, v in urls.items() if k.endswith(('.js', '.css'))}, len(page))
