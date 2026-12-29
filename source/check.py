import re,html,sys,pathlib
HERE=pathlib.Path(__file__).parent
from html.parser import HTMLParser
def grab(path,start,end,skip=()):
    s=open(path).read()
    class P(HTMLParser):
        def __init__(s): super().__init__(); s.o=[]; s.sk=0; s.st=[]
        def handle_starttag(s,t,a):
            if t in('br','img','source','input','meta','link'): return
            c=dict(a).get('class') or ''
            k=s.sk or t in('script','style','svg') or any(x in c.split() for x in skip); s.st.append(s.sk); s.sk=bool(k)
        def handle_endtag(s,t):
            if s.st: s.sk=s.st.pop()
        def handle_data(s,d):
            if not s.sk: s.o.append(d)
    # source has one unclosed <p>; close it for the stack parser
    b=s[s.index(start):s.index(end)].replace('after the user proof is validated.\n<h3','after the user proof is validated.</p>\n<h3')
    p=P(); p.feed(b); return re.sub(r'\s+','',''.join(p.o))
a=grab(HERE/'content.html','<article','</article>'); b=grab(sys.argv[1],'<main','</main>',('anchor','track','lane-head','chapter-nav','chapter-title','motion-toggle','stage','fig','gauge','sound-toggle'))
a=a.replace('Nomatchingdocumentationfound.','')
print('characters',len(a),len(b),'IDENTICAL' if a==b else 'DIFFERENT')
if a!=b:
    i=next(i for i,(x,y) in enumerate(zip(a,b)) if x!=y); print(a[i-60:i+80]); print(b[i-60:i+80])
A=open(HERE/'content.html').read();B=open(sys.argv[1]).read()
ha=re.findall(r'href="(https?://[^"]+)"',A);hb=re.findall(r'href="(https?://[^"]+)"',B); print('external links',len(ha),len(hb),ha==hb)
ids=set(re.findall(r' id="([^"]+)"',B)); al=re.findall(r' id="([^"]+)"',B)
print('dup ids',len(al)-len(ids),'broken anchors',[h for h in re.findall(r'href="#([^"]+)"',B) if h not in ids], 'old section ids kept', all(i in ids for i in re.findall(r'<section[^>]* id="([^"]+)"',A)))
