# kakko/ のフォントを作り直すスクリプト(fonttools と brotli が必要)。
# all.css は Google Fonts の css2 API に text=()/[]金 をつけて取得したもの。src/*.bin はその中のフォント。
import re, io, glob, os, json
from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen
from fontTools.subset import Subsetter, Options
CH='()/[]'
res={}
for path in sorted(glob.glob('src/*.bin')):
    key=os.path.basename(path)[:-4]
    if key=='NotoSansJP-300': continue  # 同じファイル(可変フォント)
    f=TTFont(path)
    cmap=f.getBestCmap(); gs=f.getGlyphSet()
    def bb(ch):
        p=BoundsPen(gs); gs[cmap[ord(ch)]].draw(p); return p.bounds
    k=bb('金'); ck=(k[1]+k[3])/2
    shifts={}
    for ch in CH:
        b=bb(ch); shifts[ch]=round(ck-(b[1]+b[3])/2)
    # 小さくして、かっこ・スラッシュだけ残す
    opt=Options(); opt.layout_features=[]; opt.name_IDs=['*']; opt.name_legacy=True; opt.notdef_outline=True; opt.hinting=False
    sub=Subsetter(opt); sub.populate(text=CH); sub.subset(f)
    cmap=f.getBestCmap(); glyf=f['glyf']
    for ch,dy in shifts.items():
        g=glyf[cmap[ord(ch)]]
        if g.numberOfContours>0:
            c=g.coordinates
            for i in range(len(c)): c[i]=(c[i][0], c[i][1]+dy)
            g.recalcBounds(glyf)
    fam=key.split('-')[0]
    newfam='Tsumiki Kakko '+fam
    for rec in f['name'].names:
        if rec.nameID in (1,16): rec.string=newfam
        elif rec.nameID==4: rec.string=newfam
        elif rec.nameID==6: rec.string=newfam.replace(' ','')+'-'+key.split('-')[1]
    f.flavor='woff2'
    out=f'out/kakko-{key}.woff2'
    f.save(out)
    res[key]={'shifts':shifts,'size':os.path.getsize(out)}
print(json.dumps(res,indent=0))
