'use client';
import { Button, Modal, useAuth } from '@xtra/ui';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

type Notice = {id:string;path:string};
export function InboxReminder(){
  const {client,me}=useAuth();
  const router=useRouter(), pathname=usePathname();
  const [notice,setNotice]=useState<Notice|null>(null);
  useEffect(()=>{
    setNotice(null);
    if(!me || ['/lender/inbox','/app/partner-inbox'].includes(pathname))return;
    let active=true;
    async function check(){
      if(document.hidden||!navigator.onLine||document.querySelector('[role="dialog"],input:focus,textarea:focus'))return;
      try {
        const n=await client.request<Notice|null>('GET','/notifications/pending-mail');
        if(!active||!n?.id||!n.path.startsWith('/app/partner-inbox?')||document.hidden||document.querySelector('[role="dialog"]'))return;
        const key='xc-mail-reminder:'+me?.id;
        if(localStorage.getItem(key)===n.id)return;
        localStorage.setItem(key,n.id);
        setNotice(n);
      }catch{/* Network errors should not interrupt a transaction. */}
    }
    void check();
    const timer=window.setInterval(check,300000);
    document.addEventListener('visibilitychange',check);
    return ()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',check);};
  },[client,me?.id,pathname]);
  return <Modal open={!!notice} title="Unread message" onClose={()=>setNotice(null)}>
    <p className="mb-5 text-sm">A message is waiting in your XTRA-CASH inbox.</p>
    <div className="flex justify-end gap-2">
      <Button variant="secondary" onClick={()=>setNotice(null)}>Later</Button>
      <Button onClick={()=>{if(notice)router.push(notice.path);setNotice(null);}}>Read message</Button>
    </div>
  </Modal>;
}
