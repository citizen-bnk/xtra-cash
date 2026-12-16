'use client';

import { useRef, useState } from 'react';
import { useApi } from './api';
import { Button } from './components';

async function signatureFromFile(file:File):Promise<string> {
  if(!['image/png','image/jpeg'].includes(file.type) || file.size>5*1024*1024)
    throw new Error('Choose a PNG or JPEG image under 5 MB.');
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    if(!image.naturalWidth || !image.naturalHeight || image.naturalWidth>12000 || image.naturalHeight>12000)
      throw new Error('This image is too large. Choose a smaller signature image.');
    const scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));
    const source=document.createElement('canvas');
    source.width=Math.max(1,Math.round(image.naturalWidth*scale));
    source.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=source.getContext('2d',{willReadFrequently:true});
    if(!ctx) throw new Error('Image processing is unavailable in this browser.');
    ctx.drawImage(image,0,0,source.width,source.height);
    const pixels=ctx.getImageData(0,0,source.width,source.height);
    let left=source.width,top=source.height,right=-1,bottom=-1,ink=0;
    for(let y=0;y<source.height;y++) for(let x=0;x<source.width;x++){
      const i=(y*source.width+x)*4, a=pixels.data[i+3];
      const darkness=255-Math.min(pixels.data[i],pixels.data[i+1],pixels.data[i+2]);
      if(a>20 && darkness>35){
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);ink++;
      }
    }
    if(ink<20 || right<left || bottom<top) throw new Error('No signature was detected. Choose a clear image of your signature.');
    const output=document.createElement('canvas');output.width=640;output.height=180;
    const out=output.getContext('2d');
    if(!out) throw new Error('Image processing is unavailable in this browser.');
    const width=right-left+1,height=bottom-top+1,fit=Math.min(608/width,148/height);
    out.drawImage(source,left,top,width,height,(640-width*fit)/2,(180-height*fit)/2,width*fit,height*fit);
    const png=output.toDataURL('image/png');
    if(png.length>180000) throw new Error('This image is too detailed. Use a clear signature on a plain background.');
    return png;
  } finally { URL.revokeObjectURL(url); }
}

export function SignatureInput({ onChange }: { onChange: (value: string) => void }) {
  const saved = useApi(c => c.request<{ signature: string | null }>('GET', '/me/signature'));
  const canvas = useRef<HTMLCanvasElement>(null);
  const previous = useRef<{x:number;y:number} | null>(null);
  const generation=useRef(0);
  const [reuse, setReuse] = useState(false);
  const [uploaded,setUploaded]=useState('');
  const [error,setError]=useState('');
  async function upload(file?:File) {
    if(!file)return;
    const current=++generation.current;
    setError('');
    try {
      const png=await signatureFromFile(file);
      if(current!==generation.current)return;
      setUploaded(png);onChange(png);
    }catch(e){if(current===generation.current)setError(e instanceof Error?e.message:'Could not read this image.');}
  }
  return <fieldset className="space-y-2">
    <legend className="text-sm font-semibold">Your signature</legend>
    {saved.data?.signature && <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={reuse} onChange={event => {
        generation.current++;setError('');setUploaded('');
        setReuse(event.target.checked);
        onChange(event.target.checked ? saved.data?.signature ?? '' : '');
      }} /> Use my saved signature
    </label>}
    {reuse && saved.data?.signature ? <img src={saved.data.signature} alt="Your saved signature" className="h-20 rounded-xl border bg-white object-contain" /> :
      <div className="space-y-2 rounded-xl border border-line bg-white p-2">
        {uploaded ? <img src={uploaded} alt="Uploaded signature preview" className="h-24 w-full object-contain"/> :
        <canvas ref={canvas} width={640} height={180} aria-label="Draw your signature" className="block h-24 w-full touch-none"
          onPointerDown={e => {
            generation.current++;
            e.currentTarget.setPointerCapture(e.pointerId);
            const r = e.currentTarget.getBoundingClientRect();
            previous.current = {x:(e.clientX-r.left)*640/r.width,y:(e.clientY-r.top)*180/r.height};
          }}
          onPointerMove={e => {
            const from = previous.current, ctx = e.currentTarget.getContext('2d');
            if (!from || !ctx) return;
            const r = e.currentTarget.getBoundingClientRect();
            const to = {x:(e.clientX-r.left)*640/r.width,y:(e.clientY-r.top)*180/r.height};
            ctx.strokeStyle = '#32134b'; ctx.lineWidth = 3; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
            previous.current = to;
            onChange(e.currentTarget.toDataURL('image/png'));
          }}
          onLostPointerCapture={() => { previous.current = null; }} />}
        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer rounded-lg border px-3 py-1.5 text-sm font-semibold">
            Upload signature
            <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={e=>{void upload(e.target.files?.[0]);e.currentTarget.value='';}}/>
          </label>
          <Button type="button" size="sm" variant="ghost" onClick={() => {
            generation.current++;setUploaded('');setError('');
            canvas.current?.getContext('2d')?.clearRect(0,0,640,180);
            onChange('');
          }}>Clear</Button>
        </div>
        {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
      </div>}
    <p className="text-xs text-muted">Draw, upload a PNG or JPEG, or use your saved signature.</p>
  </fieldset>;
}
