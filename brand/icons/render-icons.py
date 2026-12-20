#!/usr/bin/env python3
"""Derive monochrome store icons and contact-safe marks from approved fire art."""
import sys
from pathlib import Path
from PIL import Image, ImageOps
src,out=map(Path,sys.argv[1:])
out.mkdir(parents=True,exist_ok=True)
fire=Image.open(src/'XTRA-CASH-Fire-Mark.png').convert('RGBA')
mono=ImageOps.autocontrast(ImageOps.grayscale(fire),cutoff=1)
# Light grayscale keeps the wallet legible at store-search sizes.
mono=mono.point(lambda n: 104+int(n*151/255))
gray=Image.merge('RGBA',(mono,mono,mono,fire.getchannel('A')))
white=Image.new('RGBA',fire.size,(255,255,255,255)); white.putalpha(fire.getchannel('A'))
gray.save(out/'Wallet-Fire-Grayscale-Transparent.png',optimize=True)
white.save(out/'Wallet-Fire-White-Transparent.png',optimize=True)
def icon(canvas, target, graphic, bg=None, mode='RGBA'):
    image=Image.new('RGBA',(canvas,canvas),bg or (0,0,0,0))
    pix=graphic.resize((round(target*graphic.width/graphic.height),target),Image.Resampling.LANCZOS)
    image.alpha_composite(pix,((canvas-pix.width)//2,(canvas-target)//2))
    return image.convert(mode)
master=icon(1024,764,gray,(20,20,20,255),'RGB')
master.save(out/'Apple-App-Store-1024.png',optimize=True)
master.resize((512,512),Image.Resampling.LANCZOS).convert('RGBA').save(out/'Google-Play-512.png',optimize=True)
master.resize((216,216),Image.Resampling.LANCZOS).save(out/'Grayscale-Store-216.png',optimize=True)
master.resize((512,512),Image.Resampling.LANCZOS).save(out/'Grayscale-Store-512.png',optimize=True)
master.resize((180,180),Image.Resampling.LANCZOS).save(out/'Apple-Touch-180.png',optimize=True)
icon(1024,592,gray).save(out/'Android-Adaptive-Grayscale-Foreground.png',optimize=True)
notif=Image.open(src/'XTRA-CASH-Android-Notification-Icon.png').convert('RGBA')
notif.save(out/'Android-Notification-White-96.png',optimize=True)
notif.resize((48,48),Image.Resampling.LANCZOS).save(out/'Notification-White-48.png',optimize=True)
notif.resize((24,24),Image.Resampling.LANCZOS).save(out/'Notification-White-24.png',optimize=True)
