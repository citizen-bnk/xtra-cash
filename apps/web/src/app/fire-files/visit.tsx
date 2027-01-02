'use client';
import { useEffect, useRef } from 'react';
import { FIRE_FILES_CAMPAIGN, type FireFilesChannel } from '@xtra/shared';
export function FireFilesVisit({channel,episode}:{channel:FireFilesChannel;episode:number}){
 const sent=useRef(false);
 useEffect(()=>{
  if(sent.current)return;sent.current=true;
  void fetch('/api/growth/fire-files/visit',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
   body:JSON.stringify({source:channel,medium:'organic_social',campaign:FIRE_FILES_CAMPAIGN,content:`ep${String(episode).padStart(2,'0')}`}),keepalive:true}).catch(()=>{});
 },[channel,episode]);
 return null;
}
