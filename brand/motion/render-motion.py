#!/usr/bin/env python3
"""Render status clips from the approved 720px campaign MP4 and fire-only PNG."""
import math, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
campaign, mark, dst = map(Path, sys.argv[1:])
dst.mkdir(parents=True, exist_ok=True)
base = ['ffmpeg','-hide_banner','-loglevel','error','-y']
encode=['-an','-threads','2','-c:v','libx264','-pix_fmt','yuv420p','-crf','22','-movflags','+faststart']
def run(args): subprocess.run(base+args,check=True)
def clip(name, offset, duration, effect):
    run(['-ss',offset,'-t',duration,'-i',str(campaign),'-filter_complex_threads','1',
         '-filter_complex',effect]+encode+[str(dst/(name+'.mp4'))])
crop='crop=540:540:90:27,scale=320:320:flags=lanczos,fps=24'
clip('burning','0','1.20',f'[0:v]{crop},split[f][r];[r]reverse[rev];[f][rev]concat=n=2:v=1:a=0')
clip('cooling','1.26','1.28',f'[0:v]{crop}')
still=dst/'_ice.png'
run(['-ss','3.29','-i',str(campaign),'-vf',crop,'-frames:v','1','-threads','1',str(still)])
ice=Image.open(still).convert('RGB'); still.unlink()
def render_steam():
    proc=subprocess.Popen(base+['-f','rawvideo','-pix_fmt','rgb24','-s','320x320','-r','24','-i','-']+encode+[str(dst/'frozen.mp4')],stdin=subprocess.PIPE)
    for i in range(48):
        t=i/24
        vapor=Image.new('RGBA',ice.size); draw=ImageDraw.Draw(vapor,'RGBA')
        for j,(x,y,d) in enumerate([(83,231,0.0),(145,258,.11),(217,236,.17),(245,197,.27),(103,157,.34),(188,177,.42)]):
            p=(t-d)/1.54
            if 0 < p < 1:
                a=int(112*math.sin(math.pi*p)**1.65)
                pts=[]
                for k in range(26):
                    q=k/25; lift=p*60+42*q
                    pts.append((x+math.sin(q*4+t*4+j)*8*q+p*(j%3-1)*20,y-lift))
                draw.line(pts,fill=(185,232,255,a),width=max(2,int(8-4*p)),joint='curve')
        vapor=vapor.filter(ImageFilter.GaussianBlur(3.4))
        frame=ice.copy(); frame.paste(vapor,(0,0),vapor)
        proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    if proc.wait(): raise RuntimeError('Could not render the frozen state')
render_steam()
art=Image.open(mark).convert('RGB')
art.thumbnail((320,320),Image.Resampling.LANCZOS)
art.save(dst/'fire-static.png',optimize=True)
