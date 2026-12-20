#!/usr/bin/env python3
"""Render compact XTRA marks, not an isolated X. Notification RGB is white."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
out=Path(sys.argv[1]); out.mkdir(parents=True,exist_ok=True)
font=Path(sys.argv[2]) if len(sys.argv)>2 else '/usr/share/fonts/truetype/artifacts/inter/Inter_700Bold.ttf'
m=8; size=96
mask=Image.new('L',(m*size,m*size))
d=ImageDraw.Draw(mask)
def box(x0,y0,x1,y1): return tuple(v*m for v in (x0,y0,x1,y1))
d.rounded_rectangle(box(7,31,89,77),radius=8*m,outline=255,width=5*m)
d.line([(12*m,26*m),(20*m,19*m),(78*m,19*m)],width=5*m,fill=255,joint='curve')
fam=ImageFont.truetype(str(font),24*m)
d.text((48*m,54*m),'XTRA',font=fam,fill=255,stroke_width=int(.35*m),anchor='mm')
alpha=mask.resize((size,size),Image.Resampling.LANCZOS)
white=Image.new('RGBA',(size,size),(255,255,255,255)); white.putalpha(alpha)
white.save(out/'XTRA-CASH-Android-Notification-Icon.png',optimize=True)
color=Image.new('RGB',(size,size),'#120D22')
color.paste('#FFA53D',(0,0,size,size),alpha)
color.save(out/'XTRA-CASH-Favicon.png',optimize=True)
# At 16px, a reduced wordmark is more legible than an outlined wallet.
tiny=Image.new('RGB',(128,128),'#120D22')
td=ImageDraw.Draw(tiny); tf=ImageFont.truetype(str(font),40)
td.text((64,63),'XTRA',font=tf,fill='#FFA53D',stroke_width=1,anchor='mm')
color.save(out/'XTRA-CASH-Favicon.ico',sizes=[(16,16),(32,32),(48,48)],
           append_images=[tiny.resize((16,16),Image.Resampling.LANCZOS)])
