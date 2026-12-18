'use client';
import { useEffect, useState } from 'react';
import { FileText, Eye, RefreshCw } from 'lucide-react';
import type { LenderDocument } from '@xtra/shared';
import { Alert, Button, Modal, StatusBadge } from './components';
import { useAction, useClient } from './api';
import { RecordActions, type RecordAction } from './record-actions';

export function LenderDocumentRecord({doc, endpoint, onChange, onReplace, reviewActions=[]}: {
  doc:LenderDocument; endpoint:string; onChange:()=>unknown; onReplace?:()=>void; reviewActions?:RecordAction[];
}) {
  const client=useClient();
  const [panel,setPanel]=useState<'preview'|'summary'|'delete'|null>(null);
  const [objectUrl,setObjectUrl]=useState('');
  const [mime,setMime]=useState('');
  const [result,setResult]=useState(doc);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  useEffect(()=>()=>{if(objectUrl) URL.revokeObjectURL(objectUrl);},[objectUrl]);
  async function preview() {
    setPanel('preview');setError('');setObjectUrl('');setLoading(true);
    try {
      const blob=await client.blob(doc.url);
      const type=blob.type.split(';')[0];
      if(!['application/pdf','image/png','image/jpeg'].includes(type)) throw new Error('This file type cannot be previewed.');
      setMime(type);setObjectUrl(URL.createObjectURL(blob));
    } catch(e) {setError(e instanceof Error?e.message:'Could not load the preview.');}
    finally {setLoading(false);}
  }
  const process=useAction(async()=>{
    setPanel('summary');setResult(doc);
    const updated=await client.request<LenderDocument>('POST',endpoint+'/process',{});
    setResult(updated);await onChange();
  });
  const remove=useAction(async()=>{
    await client.request('DELETE',endpoint);
    setPanel(null);await onChange();
  });
  const actions:RecordAction[]=[
    {label:'Preview',icon:Eye,onSelect:()=>void preview()},
    ...(onReplace?[{label:'Replace',icon:RefreshCw,onSelect:onReplace}]:[]),
    {label:'Process with AI',icon:RefreshCw,onSelect:()=>{setError('');void process.run();}},
    ...(doc.extracted?[{label:'Read AI summary',onSelect:()=>{setResult(doc);setPanel('summary');}}]:[]),
    ...reviewActions,
    {label:'Delete file',onSelect:()=>setPanel('delete')},
  ];
  function close(){setPanel(null);setObjectUrl('');setError('');}
  return <div className="flex min-w-0 items-center gap-2 border-b border-line py-3 sm:flex-wrap">
    <FileText size={18} className="shrink-0 text-brand-purple"/>
    <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{doc.fileName}</p>
      <p className="text-xs text-muted">v{doc.version??1} · {new Date(doc.createdAt).toLocaleDateString()}</p></div>
    <div className="hidden sm:block"><StatusBadge status={doc.status}/></div>
    <span className="shrink-0 sm:hidden"><StatusBadge status={doc.status}/></span>
    <Button className="hidden sm:inline-flex" size="sm" variant="secondary" onClick={()=>void preview()}><Eye size={15}/> Preview</Button>
    {onReplace&&<Button className="hidden sm:inline-flex" size="sm" variant="secondary" onClick={onReplace}>Replace</Button>}
    <div className="shrink-0"><RecordActions actions={actions} label={'Actions for '+doc.fileName}/></div>
    <Modal open={panel==='preview'} title={doc.fileName} onClose={close}>
      {loading&&<p className="text-sm">Loading preview…</p>}
      {error&&<Alert tone="red">{error}</Alert>}
      {objectUrl&&(mime==='application/pdf'
        ? <iframe title="Document preview" src={objectUrl+'#toolbar=0'} className="h-[65dvh] w-full rounded-lg border border-line"/>
        : <img src={objectUrl} alt="Document preview" className="max-h-[65dvh] w-full object-contain"/>)}
    </Modal>
    <Modal open={panel==='summary'} title="Document analysis" onClose={close}>
      {process.loading?<p className="text-sm">Reading the document securely…</p>:process.error?<Alert tone="red">{process.error}</Alert>:result.extracted?
        <div className="space-y-3"><p className="text-sm">{result.extracted.summary}</p>
          <p className="text-xs text-muted">Extracted information requires review.</p>
          <dl className="space-y-2">{Object.entries(result.extracted.fields).filter(([,v])=>v!==null&&v!=='').map(([k,v])=>
            <div key={k} className="border-b border-line pb-1 text-sm"><dt className="text-muted">{k.replace(/[A-Z]/g,c=>' '+c)}</dt><dd className="break-words font-medium">{Array.isArray(v)?v.join(', '):String(v)}</dd></div>)}</dl>
        </div>:<p className="text-sm text-muted">{result.analysisNote||'No analysis is available yet.'}</p>}
    </Modal>
    <Modal open={panel==='delete'} title="Delete this file?" onClose={close}>
      <p className="text-sm">This permanently removes the file and its analysis. This cannot be undone.</p>
      {remove.error&&<Alert tone="red">{remove.error}</Alert>}
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={close}>Cancel</Button>
        <Button loading={remove.loading} onClick={()=>void remove.run()}>Delete file</Button></div>
    </Modal>
  </div>;
}
