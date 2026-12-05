'use client';
import { useState } from 'react';
import { DOCUMENT_LABELS, REQUIRED_DOCUMENTS, type LenderOrg } from '@xtra/shared';
import { Alert, Button, Card, Field, Input, useAction, useClient } from '@xtra/ui';

const questions=[
 { key:'name',prompt:'What is the registered name of your lending business?', required:true, min:2,max:120 },
 { key:'tradingName',prompt:'What name does your business trade under?', required:false,min:0,max:120 },
 { key:'registrationNumber',prompt:'What is your company registration number?', required:false,min:0,max:40 },
 { key:'ncrNumber',prompt:'What is your NCR registration number?', required:false,min:0,max:40 },
 { key:'contactEmail',prompt:'Which email address should appear on your lender profile?', required:true,min:0,max:254 },
 { key:'contactPhone',prompt:'What is your business contact number?', required:true,min:10,max:15 },
] as const;

export function AccreditationGuide({org,onClose,onChange}:{org:LenderOrg;onClose:()=>void;onChange:()=>Promise<unknown>}) {
  const client=useClient();
  const [form,setForm]=useState({name:org.name,tradingName:org.tradingName??'',registrationNumber:org.registrationNumber??'',ncrNumber:org.ncrNumber??'',contactEmail:org.contactEmail,contactPhone:org.contactPhone});
  const [step,setStep]=useState(0);
  const missing=REQUIRED_DOCUMENTS.filter(type=>!org.documents?.some(doc=>doc.type===type&&doc.status!=='REJECTED'));
  const question=questions[step];
  const type=missing[0];
  const save=useAction(async ()=>{
    await client.lender.saveOrg({...form,tradingName:form.tradingName||undefined,registrationNumber:form.registrationNumber||undefined,ncrNumber:form.ncrNumber||undefined});
    setStep(questions.length+1);
    await onChange();
  });
  const upload=useAction(async (file:File)=>{
    await client.lender.uploadDocument(type!,file,file.name);
    await onChange();
  });
  const submit=useAction(async ()=>{
    await client.lender.submitAccreditation(false);
    await onChange();
    onClose();
  });

  return <Card className="space-y-4">
    <h2 className="text-lg font-bold">Guided lender application</h2>
    {(save.error||upload.error||submit.error)&&<Alert tone="red">{save.error||upload.error||submit.error}</Alert>}
    {question ? <form key={question.key} className="space-y-3" onSubmit={event=>{event.preventDefault();setStep(step+1);}}>
      <p className="text-sm text-muted">Business details · {step+1} of {questions.length}</p>
      <Field label={question.prompt}><Input required={question.required} minLength={question.min} maxLength={question.max}
        type={question.key==='contactEmail'?'email':question.key==='contactPhone'?'tel':'text'}
        value={form[question.key]} onChange={e=>setForm({...form,[question.key]:e.target.value})}/></Field>
      <div className="flex gap-2"><Button type="submit">{!question.required&&!form[question.key]?'Skip':'Continue'}</Button>
      {step>0&&<Button type="button" variant="secondary" onClick={()=>setStep(step-1)}>Back</Button>}</div>
    </form> : step===questions.length ? <div className="space-y-3">
      <dl className="space-y-2 text-sm">{questions.map(q=><div key={q.key}><dt className="font-semibold">{q.prompt}</dt><dd>{form[q.key]||'To confirm'}</dd></div>)}</dl>
      <Button loading={save.loading} onClick={()=>save.run()}>Save and continue to documents</Button>
      <Button variant="secondary" onClick={()=>setStep(step-1)}>Back</Button>
    </div> : type ? <div className="space-y-3">
      <Field label={'Upload '+DOCUMENT_LABELS[type]} hint="PDF, JPG or PNG up to 4 MB. Your progress is saved after each upload.">
        <Input key={type} type="file" accept="application/pdf,image/jpeg,image/png" disabled={upload.loading} onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';if(file)upload.run(file);
        }}/>
      </Field>
      <p className="text-sm text-muted">{missing.length} required {missing.length===1?'document':'documents'} left.</p>
    </div> : <div className="space-y-3">
      <p>Your required documents are uploaded. Submit them for accreditation review.</p>
      {!form.ncrNumber&&<p className="text-sm text-muted">Add your NCR number or use the assisted accreditation option below.</p>}
      <Button disabled={!form.ncrNumber} loading={submit.loading} onClick={()=>submit.run()}>Submit application</Button>
    </div>}
    <Button variant="secondary" onClick={onClose}>Save for later or manage profile manually</Button>
  </Card>;
}
