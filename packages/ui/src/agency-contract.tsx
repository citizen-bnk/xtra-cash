'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Input, Modal, Textarea } from './components';
import { useAction, useApi, useAuth, useClient } from './api';
import { SignatureInput } from './signature-input';
import { AgreementPdfViewer } from './agreement-pdf-viewer';

type ContractView = {
  planned: boolean; enabled: boolean; id?: string; digest?: string;
  template?: { version:string; terms:string; legalApprovalRef:string };
  sourceCandidate?: {version:string;sha256:string;url:string};
  preview?: { version:string; terms:string; lenderName:string; lenderCompany?:string; ncrNumber?:string };
  side?: 'LENDER' | 'PLATFORM'; canSign?: boolean;
  snapshot?: { version:string; terms:string; lenderName:string; lenderCompany:string; ncrNumber:string;
    lenderRepresentative:string; platformRepresentative:string; lenderAuthorityRef:string; platformAuthorityRef:string; legalApprovalRef:string; sourceSha256?:string };
  pendingAuthorization?: {side:'LENDER'|'PLATFORM';expiresAt:string}|null;
  signatures?: {side:'LENDER'|'PLATFORM';signedAt:string}[];
};
export function AgencyContract({ lenderId }: {lenderId?:string}) {
  const client = useClient();
  const {me}=useAuth();
  const readOnly=!!lenderId&&!me?.roles.includes('SUPER_ADMIN');
  const url=lenderId ? '/admin/lenders/'+lenderId+'/agency-contract' : '/lender/agency-contract';
  const view=useApi(c=>c.request<ContractView>('GET',url),[url]);
  useEffect(()=>{
    const refresh=()=>{if(document.visibilityState==='visible') void view.reload();};
    const timer=window.setInterval(refresh,20000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[view.reload]);
  const [downloadError,setDownloadError]=useState('');
  const [forwardOpen,setForwardOpen]=useState(false);
  const [email,setEmail]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [forwarded,setForwarded]=useState(false);
  const forward=useAction(async()=>{
    await client.request('POST',url+'/'+d?.id+'/forward',{email,confirmed});
    setForwardOpen(false);setForwarded(true);setEmail('');setConfirmed(false);
  });
  async function refreshRecords() {
    await view.reload();
    if (lenderId) window.dispatchEvent(new Event('xtra-agreement-updated'));
  }
  const d=view.data, s=d?.snapshot;
  const request=useAction(async(id:string)=>{
    await client.request('POST','/admin/agency-contracts/'+id+'/request-signature',{});
    await view.reload();
    return true;
  });
  const [requested,setRequested]=useState(false);
  async function save(format:'pdf'|'docx') {
    setDownloadError('');
    try {
      const blob=await client.blob(url+'/'+d?.id+'/export/'+format);
      const link=document.createElement('a');
      const object=URL.createObjectURL(blob);
      link.href=object;link.download='xtra-cash-agency-agreement.'+format;
      link.click();setTimeout(()=>URL.revokeObjectURL(object),10_000);
    } catch(e) { setDownloadError(e instanceof Error ? e.message : 'The agreement could not be downloaded.'); }
  }
  if (!d?.planned) return view.error ? <Alert tone="red">{view.error}<Button variant="secondary" onClick={()=>view.reload()}>Retry contract status</Button></Alert> : null;
  const signed=d.signatures?.length??0;
  return <Card className="space-y-4" id="agency-agreement">
    <h2 className="font-bold">Lender agency agreement</h2>
    <Alert tone="amber">This lender uses a separate payment provider. Signing does not open a wallet or activate lending, payouts or collections.</Alert>
    {!s && !!lenderId && <div className="space-y-2">
      <p className="text-sm font-semibold">{d.enabled ? 'Ready to prepare' : 'Electronic signing is disabled'}</p>
      <p className="text-sm text-muted">{d.enabled
        ? 'Prepare the agreement below. Select the XTRA-CASH signatory, review the document and confirm both parties’ authority and legal review. The lender signs first.'
        : 'An authorised platform operator must enable electronic signing before an agreement can be issued.'}</p>
    </div>}
    {!s && !lenderId && <div className="space-y-2">
      <p className="text-sm">Your XTRA-CASH signatory will prepare and issue this agreement. You will then be able to review and sign it here.</p>
      <Button variant="secondary" onClick={()=>view.reload()} loading={view.loading}>Check signing status</Button>
    </div>}
    {!s && d.preview && <details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">Preview your agreement draft</summary>
      <p className="my-2 text-sm">{d.preview.lenderName} · {d.preview.lenderCompany} · {d.preview.ncrNumber} · template {d.preview.version}</p>
      <p className="my-2 text-sm text-muted">Generated from your profile. This preview is not issued for signature.</p>
      <div className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-sm" tabIndex={0}>{d.preview.terms}</div>
    </details>}
    {s && <>
      <p className="text-sm"><strong>{s.lenderName}</strong> · {s.lenderCompany} · {s.ncrNumber}</p>
      <p className="text-sm">Version {s.version} · {signed === 2 ? 'Both parties signed' : signed === 1 ? 'Waiting for XTRA-CASH to sign' : 'Waiting for lender to sign'}</p>
      {d.pendingAuthorization&&<Alert tone="amber">{d.pendingAuthorization.side==='LENDER'?'Lender':'XTRA-CASH'} signature authorised, awaiting application. This signature has not yet been applied.</Alert>}
      <dl className="text-sm leading-relaxed">
        <dt className="font-semibold">Lender signatory</dt><dd>{s.lenderRepresentative} · {s.lenderAuthorityRef}</dd>
        <dt className="mt-2 font-semibold">XTRA-CASH signatory</dt><dd>{s.platformRepresentative} · {s.platformAuthorityRef}</dd>
        <dt className="mt-2 font-semibold">Legal approval</dt><dd>{s.legalApprovalRef}</dd>
      </dl>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted">Agreement details</summary>
        <p className="mt-2 break-all text-xs text-muted">Agreement ID: {d.id}<br/>SHA-256: {d.digest}</p>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <AgreementPdfViewer previewPath={url+'/'+d.id+'/preview'} downloadPath={url+'/'+d.id+'/export/pdf'}
          filename={'xtra-cash-agreement-'+s.version+'.pdf'} label={signed?'View signed PDF':'View PDF'}/>
        <Button variant="secondary" onClick={()=>save('pdf')}>Download PDF</Button>
        {!s.sourceSha256 && <Button variant="secondary" onClick={()=>save('docx')}>Download Word copy</Button>}
        {!lenderId && signed===2 && <Button variant="secondary" onClick={()=>{setForwarded(false);setForwardOpen(true);}}>Forward by email</Button>}
        <Button variant="secondary" onClick={()=>view.reload()} loading={view.loading}>Refresh status</Button>
        {!!lenderId && !readOnly && d.enabled && signed<2 && d.id && <Button loading={request.loading} onClick={async()=>{
          if(await request.run(d.id!)) setRequested(true);
        }}>Request {signed===0?'lender signature':'countersignature'}</Button>}
      </div>
      {forwarded && <Alert tone="green">The email provider accepted the signed PDF for delivery.</Alert>}
      {forwardOpen && <Modal open title="Forward signed agreement" onClose={()=>{if(!forward.loading)setForwardOpen(false);}}>
        <form className="space-y-4" onSubmit={e=>{e.preventDefault();void forward.run();}}>
          <Field label="Recipient email"><Input type="email" required value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email"/></Field>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I authorise sharing this signed agreement with this recipient.</label>
          {forward.error && <Alert tone="red">{forward.error}</Alert>}
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={()=>setForwardOpen(false)}>Cancel</Button>
          <Button type="submit" loading={forward.loading} disabled={!confirmed||!email}>Send PDF</Button></div>
        </form>
      </Modal>}
      {requested && <Alert tone="green">Signing request processed. Check the agreement activity for delivery status.</Alert>}
      {request.error && <Alert tone="red">{request.error}</Alert>}
      {downloadError && <Alert tone="red">{downloadError}</Alert>}
      {!readOnly && d.canSign && d.id && d.digest && <Sign key={d.id} url={url} id={d.id} digest={d.digest}
        name={d.side==='PLATFORM'?s.platformRepresentative:s.lenderRepresentative} hasAuthorization={!!d.pendingAuthorization&&d.pendingAuthorization.side===d.side} onChange={()=>{
          view.setData({...d,canSign:false,pendingAuthorization:null,signatures:[...(d.signatures??[]),{side:d.side!,signedAt:new Date().toISOString()}]});
          void refreshRecords();
        }}/>}
    </>}
    {!!lenderId && !readOnly && d.enabled && signed<2 && <Issue key={d.id??'new'} url={url} previous={s} template={d.template} digest={d.digest} onChange={refreshRecords}/>}
  </Card>;
}

function Sign(props:{url:string;id:string;digest:string;name:string;hasAuthorization:boolean;onChange:()=>unknown}) {
  const [open,setOpen]=useState(false);
  return <>
    <Button onClick={()=>setOpen(true)}>{props.hasAuthorization?'Apply my signature':'Sign agreement'}</Button>
    {open&&<SignWizard {...props} onClose={()=>setOpen(false)}/>}
  </>;
}

function SignWizard({url,id,digest,name,hasAuthorization,onChange,onClose}:{
  url:string;id:string;digest:string;name:string;hasAuthorization:boolean;onChange:()=>unknown;onClose:()=>void;
}) {
  const client=useClient();
  const {me,refreshMe}=useAuth();
  const [password,setPassword]=useState('');
  const reauthenticate=useAction(async()=>{
    if(!me?.email)throw new Error('Sign in with your account again to continue.');
    await client.auth.login(me.email,password);
    const current=await refreshMe();
    if(!current||current.id!==me.id)throw new Error('Use the same account to sign this agreement.');
    setPassword('');action.setError(null);
  });
  const [accept,setAccept]=useState(false);
  const [signature,setSignature]=useState('');
  const [saveProfile,setSaveProfile]=useState(false);
  const [initials,setInitials]=useState('');
  const [useAuthorization,setUseAuthorization]=useState(hasAuthorization);
  const [preview,setPreview]=useState('');
  const [previewError,setPreviewError]=useState('');
  const [previewLoading,setPreviewLoading]=useState(false);
  useEffect(()=>()=>{if(preview) URL.revokeObjectURL(preview);},[preview]);
  async function showPreview() {
    setPreviewLoading(true);setPreviewError('');
    try {setPreview(URL.createObjectURL(await client.blob(url+'/'+id+'/preview')));}
    catch(e){setPreviewError(e instanceof Error?e.message:'Unable to open the agreement.');}
    finally{setPreviewLoading(false);}
  }
  const action=useAction(async()=>{
    await client.request('POST',url+(useAuthorization?'/apply-authorized':'/sign'),
      useAuthorization?{contractId:id,digest,accept,initials:initials||undefined}:{contractId:id,digest,accept,signature,saveProfile,initials:initials||undefined});
    await onChange();onClose();
  });
  return <Modal open title={preview?'Agreement preview':'Sign agreement'} onClose={()=>{if(!action.loading)onClose();}}>
    {preview?<div className="space-y-3">
      <iframe title="Agreement PDF preview" src={preview} className="h-[60dvh] w-full rounded-lg border"/>
      <Button variant="secondary" onClick={()=>setPreview('')}>Back to signing</Button>
    </div>:<div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{name}</p>
        <Button variant="ghost" size="sm" loading={previewLoading} onClick={()=>void showPreview()}>View agreement</Button>
      </div>
      {previewError&&<Alert tone="red">{previewError}</Alert>}
      {useAuthorization?<div className="space-y-2">
        <Alert tone="amber">A signature was authorised earlier but has not been applied.</Alert>
        <Button variant="secondary" size="sm" onClick={()=>{setUseAuthorization(false);setAccept(false);}}>Use a different signature</Button>
      </div>:<>
        <SignatureInput onChange={setSignature}/>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saveProfile} onChange={e=>setSaveProfile(e.target.checked)}/> Save signature to my profile</label>
      </>}
      <Field label="Initials (optional)">
        <Input value={initials} maxLength={8} pattern="[A-Za-z]{1,8}" placeholder="Your initials"
          onChange={e=>setInitials(e.target.value.replace(/[^a-z]/gi,'').toUpperCase())}/>
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input className="mt-1" type="checkbox" checked={accept} onChange={e=>setAccept(e.target.checked)}/>
        I am authorised to sign and consent to applying my signature and any initials to this agreement version.
      </label>
      {action.error&&<Alert tone="red">{action.error}</Alert>}
      {action.error?.toLowerCase().includes('sign in again')&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void reauthenticate.run();}}>
        <Field label="Account password"><Input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></Field>
        {reauthenticate.error&&<Alert tone="red">{reauthenticate.error}</Alert>}
        <Button type="submit" variant="secondary" loading={reauthenticate.loading} disabled={!password}>Sign in again</Button>
      </form>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" disabled={action.loading} onClick={onClose}>Cancel</Button>
        <Button loading={action.loading} disabled={!accept||(!useAuthorization&&!signature)} onClick={()=>void action.run()}>Sign agreement</Button>
      </div>
    </div>}
  </Modal>;
}

function Issue(props:{url:string;digest?:string;previous?:ContractView['snapshot'];template?:ContractView['template'];onChange:()=>unknown}) {
  const [open,setOpen]=useState(false);
  return <>
    <Button variant="secondary" onClick={()=>setOpen(true)}>{props.digest?'Prepare replacement version':'Prepare approved agreement'}</Button>
    {open && <IssueWizard {...props} onClose={()=>setOpen(false)}/>}
  </>;
}

function IssueWizard({url,digest,previous,template,onChange,onClose}:{
  url:string;digest?:string;previous?:ContractView['snapshot'];template?:ContractView['template'];onChange:()=>unknown;onClose:()=>void;
}) {
  const client=useClient();
  const {me,refreshMe}=useAuth();
  const [password,setPassword]=useState('');
  const [confirmedSession,setConfirmedSession]=useState(false);
  const reauthenticate=useAction(async()=>{
    if(!me?.email)throw new Error('Your account email is unavailable. Close this window and sign in again.');
    await client.auth.login(me.email,password);
    const current=await refreshMe();
    if(!current || current.id!==me.id)throw new Error('Please sign in with the same administrator account.');
    setPassword('');setConfirmedSession(true);
  });
  const choices=useApi(c=>c.request<{lender:{id:string;name:string;email:string|null}|null;platform:{id:string;name:string;email:string|null}[];defaultPlatformId:string;documentTitle:string;sourceCandidate?:ContractView['sourceCandidate']}>('GET',url+'/signatories'),[url]);
  const [step,setStep]=useState(0);
  const [platformId,setPlatformId]=useState('');
  const [version,setVersion]=useState<string|null>(null);
  const [terms,setTerms]=useState<string|null>(null);
  const [source,setSource]=useState('');
  const [fileName,setFileName]=useState('');
  const [fileError,setFileError]=useState('');
  const [lenderAuthority,setLenderAuthority]=useState(false);
  const [platformAuthority,setPlatformAuthority]=useState(false);
  const [legal,setLegal]=useState(false);
  function resetApprovals() {setLenderAuthority(false);setPlatformAuthority(false);setLegal(false);}
  const candidate=choices.data?.sourceCandidate;
  const selectedId=platformId||choices.data?.defaultPlatformId||'';
  const platform=choices.data?.platform.find(p=>p.id===selectedId);
  const currentVersion=version??previous?.version??candidate?.version??template?.version??'';
  const currentTerms=terms??previous?.terms??template?.terms??'';
  const total=8;
  async function selectSource(file?:File) {
    resetApprovals();
    setSource('');setFileName('');setFileError('');
    if(!file)return;
    try {
      if(file.size>2_000_000)throw new Error('Choose a PDF under 2 MB.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw new Error('Choose a valid PDF.');
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
      if(candidate&&hash!==candidate.sha256)throw new Error('This PDF does not match the reference fingerprint.');
      const encoded=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');
        reader.onerror=()=>reject(new Error('The file could not be read.'));
        reader.readAsDataURL(file);
      });
      if(!encoded)throw new Error('The file could not be read.');
      setSource(encoded);setFileName(file.name);
    } catch(e) {setFileError(e instanceof Error?e.message:'The file could not be read.');}
  }
  const issue=useAction(async()=>{
    if(!confirmedSession||!choices.data?.lender||!platform||!lenderAuthority||!platformAuthority||!legal) return false;
    try { await client.request('POST',url+'/issue',{
      version:currentVersion,terms:candidate?'The complete agreement and schedules are contained in the attached original PDF identified by its SHA-256 fingerprint. Both named representatives must review the original before signing.':currentTerms,
      approved:true,platformUserId:selectedId,...(source?{sourcePdfBase64:source}:{}),...(digest?{replaceDigest:digest}:{})
    }); } catch(error) {
      if(error instanceof Error && /sign in again|authenticated|session/i.test(error.message)) setConfirmedSession(false);
      throw error;
    }
    await onChange();onClose();return true;
  });
  const canNext=step===0?!!choices.data:
    step===1?!!choices.data?.lender:
    step===2?!!platform:
    step===3?currentVersion.trim().length>=2&&(candidate?!!source&&currentVersion===candidate.version:currentTerms.trim().length>=150):
    step===4?lenderAuthority:step===5?platformAuthority:step===6?legal:false;
  return <Modal open title={digest?'Prepare replacement agreement':'Prepare agreement'} onClose={()=>{if(!issue.loading)onClose();}}>
    <div className="space-y-4">
      <div className="space-y-1">
        <div className="flex justify-between text-xs text-muted"><span>Agreement setup</span><span>{step+1} of {total}</span></div>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={step+1} className="h-1.5 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-violet-600 transition-all" style={{width:((step+1)/total*100)+'%'}}/>
        </div>
      </div>
      {choices.error&&<Alert tone="red">{choices.error}<Button variant="secondary" onClick={()=>choices.reload()}>Retry</Button></Alert>}
      {step===0&&<div className="space-y-2"><h3 className="text-lg font-semibold">Which agreement?</h3>
        <label className="flex items-center gap-3 rounded-xl border border-line p-3"><input type="radio" checked readOnly name="agreementType"/>Agency & software services</label>
        <p className="text-sm text-muted">{choices.data?.documentTitle??'Loading agreement details…'}</p></div>}
      {step===1&&<div className="space-y-2"><h3 className="text-lg font-semibold">Who signs for the lender?</h3>
        <p className="rounded-xl border border-line p-3 font-medium">{choices.data?.lender?.name??'No active lender representative'}</p>
        <p className="text-sm text-muted">From the lender’s registered account. Update the lender profile if this is incorrect.</p></div>}
      {step===2&&<div className="space-y-2"><h3 className="text-lg font-semibold">Who signs for XTRA-CASH?</h3>
        <select aria-label="XTRA-CASH signatory" className="h-11 w-full rounded-xl border border-line bg-white px-3" value={selectedId} onChange={e=>{setPlatformId(e.target.value);resetApprovals();}}>
          <option value="" disabled>Select a signatory</option>
          {choices.data?.platform.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></div>}
      {step===3&&<div className="space-y-3"><h3 className="text-lg font-semibold">Which document will be signed?</h3>
        <Field label="Version"><Input value={currentVersion} readOnly={!!candidate} onChange={e=>{setVersion(e.target.value);resetApprovals();}} maxLength={80}/></Field>
        {candidate?<><a className="text-sm font-semibold underline" href={candidate.url} target="_blank" rel="noreferrer">Review original PDF</a>
          <Field label="Original PDF"><Input type="file" accept="application/pdf" onChange={e=>void selectSource(e.target.files?.[0])}/></Field>
          {fileName&&<p className="text-sm text-emerald-700">Verified file · {fileName}</p>}
          {fileError&&<Alert tone="red">{fileError}</Alert>}</>:
          <Field label="Approved terms"><Textarea rows={7} value={currentTerms} onChange={e=>{setTerms(e.target.value);resetApprovals();}} maxLength={22000}/></Field>}
      </div>}
      {step===4&&<div className="space-y-3"><h3 className="text-lg font-semibold">Is the lender representative authorised?</h3>
        <p className="text-sm text-muted">{choices.data?.lender?.name} must have the lender’s written authority for this agreement.</p>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={lenderAuthority} onChange={e=>setLenderAuthority(e.target.checked)}/> I verified the lender’s signing authority.</label></div>}
      {step===5&&<div className="space-y-3"><h3 className="text-lg font-semibold">Is the XTRA-CASH representative authorised?</h3>
        <p className="text-sm text-muted">{platform?.name} must have XTRA-CASH’s written authority.</p>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={platformAuthority} onChange={e=>setPlatformAuthority(e.target.checked)}/> I verified XTRA-CASH’s signing authority.</label></div>}
      {step===6&&<div className="space-y-3"><h3 className="text-lg font-semibold">Has legal review been completed?</h3>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={legal} onChange={e=>setLegal(e.target.checked)}/> Counsel approved this version and applicable conflict disclosures were completed.</label></div>}
      {step===7&&<div className="space-y-2"><h3 className="text-lg font-semibold">Ready to issue?</h3>
        <p className="text-sm font-medium">{choices.data?.documentTitle}</p>
        <p className="text-sm">Version · {currentVersion}</p>
        <p className="text-sm">Lender · {choices.data?.lender?.name}</p>
        <p className="text-sm">XTRA-CASH · {platform?.name}</p>
        <p className="text-sm text-muted">The lender signs first. The named XTRA-CASH representative countersigns afterward. Reference IDs are generated on issue.</p>
        {candidate&&<a className="text-sm font-semibold underline" href={candidate.url} target="_blank" rel="noreferrer">Review original PDF</a>}
        {confirmedSession?<div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-emerald-700">Signed in again. You can issue this agreement.</p>
          <Button variant="secondary" size="sm" onClick={()=>setConfirmedSession(false)}>Sign in again</Button></div>:
          <form className="space-y-2 rounded-xl border border-line p-3" onSubmit={e=>{e.preventDefault();void reauthenticate.run();}}>
            <p className="text-sm">Sign in again to confirm this action. Your prepared agreement stays open.</p>
            <p className="text-xs text-muted">{me?.email}</p>
            <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></Field>
            {reauthenticate.error&&<Alert tone="red">{reauthenticate.error}</Alert>}
            <Button type="submit" loading={reauthenticate.loading} disabled={!password}>Sign in again</Button>
          </form>}
      </div>}
      {issue.error&&<Alert tone="red">{issue.error}</Alert>}
      <div className="flex justify-between gap-2 pt-2">
        <Button variant="secondary" disabled={issue.loading} onClick={()=>step===0?onClose():setStep(step-1)}>{step===0?'Cancel':'Back'}</Button>
        {step<total-1?<Button disabled={!canNext} onClick={()=>setStep(step+1)}>Continue</Button>:
          <Button loading={issue.loading} disabled={!confirmedSession||!lenderAuthority||!platformAuthority||!legal||!platform} onClick={()=>void issue.run()}>Issue for lender signature</Button>}
      </div>
    </div>
  </Modal>;
}
