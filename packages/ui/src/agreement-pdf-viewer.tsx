'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, Modal } from './components';
import { useAction, useClient } from './api';

export function AgreementPdfViewer({previewPath,downloadPath,filename='signed-agreement.pdf',label='View PDF'}:{
  previewPath:string;downloadPath:string;filename?:string;label?:string;
}) {
  const client=useClient();
  const [open,setOpen]=useState(false);
  const [object,setObject]=useState('');
  useEffect(()=>()=>{if(object)URL.revokeObjectURL(object);},[object]);
  const preview=useAction(async()=>{
    const blob=await client.blob(previewPath);
    setObject(URL.createObjectURL(blob));setOpen(true);
  });
  const download=useAction(async()=>{
    const blob=await client.blob(downloadPath);
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=filename;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  });
  return <>
    <Button size="sm" variant="secondary" loading={preview.loading} onClick={()=>void preview.run()}>{label}</Button>
    {preview.error&&<Alert tone="red">{preview.error}</Alert>}
    {open&&<Modal open title="Agreement PDF" onClose={()=>{setOpen(false);setObject('');}}>
      <div className="space-y-3">
        <iframe title="Agreement PDF" src={object} className="h-[60dvh] w-full rounded-lg border"/>
        <div className="flex flex-wrap justify-end gap-2">
          <a href={object} target="_blank" rel="noopener noreferrer" className="rounded-lg border px-3 py-2 text-sm">Open in new tab</a>
          <Button loading={download.loading} onClick={()=>void download.run()}>Download PDF</Button>
        </div>
        {download.error&&<Alert tone="red">{download.error}</Alert>}
      </div>
    </Modal>}
  </>;
}
