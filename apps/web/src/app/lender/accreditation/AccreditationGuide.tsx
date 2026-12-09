'use client';
import { useState } from 'react';
import { DOCUMENT_LABELS, REQUIRED_DOCUMENTS, type LenderOrg } from '@xtra/shared';
import { Alert, Button, Field, Input, Modal, useAction, useClient } from '@xtra/ui';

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
  const editable = ["DRAFT", "REJECTED"].includes(org.accreditationStatus);
  const missing = (Object.keys(DOCUMENT_LABELS) as (keyof typeof DOCUMENT_LABELS)[]).filter(type => {
    const latest = org.documents?.find(doc => doc.type === type);
    return latest?.status === "REJECTED" || (editable && !latest && REQUIRED_DOCUMENTS.includes(type));
  });
  const orderedQuestions = questions.filter(q => !org[q.key]?.trim()).concat(questions.filter(q => !!org[q.key]?.trim()));
  const question = editable ? orderedQuestions[step] : undefined;
  const type=missing[0];
  const reviewComment = org.documents?.find(doc => doc.type === type)?.reviewComment;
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
    if (editable || org.accreditationStatus === "UNDER_REVIEW") await client.lender.submitAccreditation(false);
    await onChange();
    onClose();
  });

  return <Modal open onClose={onClose} title={editable ? "Set up your lender profile" : "Update your documents"}><div className="space-y-4">
    {(save.error||upload.error||submit.error)&&<Alert tone="red">{save.error||upload.error||submit.error}</Alert>}
    {question ? <form key={question.key} className="space-y-3" onSubmit={event=>{event.preventDefault();setStep(step+1);}}>
      <p className="text-sm text-muted">Business details · {step+1} of {questions.length}</p>
      <Field label={question.prompt}><Input required={question.required} minLength={question.min} maxLength={question.max}
        type={question.key==='contactEmail'?'email':question.key==='contactPhone'?'tel':'text'}
        value={form[question.key]} onChange={e=>setForm({...form,[question.key]:e.target.value})}/></Field>
      <div className="flex gap-2"><Button type="submit">{!question.required&&!form[question.key]?'Skip':'Continue'}</Button>
      {step>0&&<Button type="button" variant="secondary" onClick={()=>setStep(step-1)}>Back</Button>}</div>
    </form> : editable && step===questions.length ? <div className="space-y-3">
      <p>Save your business details to continue.</p>
      <Button loading={save.loading} onClick={()=>save.run()}>Save and continue to documents</Button>
      <Button variant="secondary" onClick={()=>setStep(step-1)}>Back</Button>
    </div> : type ? <div className="space-y-3">
      {reviewComment && <Alert tone="amber">{reviewComment}</Alert>}
      <Field label={'Upload '+DOCUMENT_LABELS[type]} hint="PDF, JPG or PNG up to 4 MB. Your progress is saved after each upload.">
        <Input key={type} type="file" accept="application/pdf,image/jpeg,image/png" disabled={upload.loading} onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';if(file)upload.run(file);
        }}/>
      </Field>
      <p className="text-sm text-muted">{missing.length} required {missing.length===1?'document':'documents'} left.</p>
    </div> : <div className="space-y-3">
      <p>{org.accreditationStatus === "ACCREDITED" ? "Your required documents are up to date." : "Submit your documents for accreditation review."}</p>
      {editable&&!form.ncrNumber&&<p className="text-sm text-muted">Add your NCR number or use the assisted accreditation option below.</p>}
      {org.accreditationStatus === "ACCREDITED" ? <Button onClick={onClose}>Done</Button> : <Button disabled={editable && !form.ncrNumber} loading={submit.loading} onClick={()=>submit.run()}>{editable ? "Submit application" : "Submit corrections"}</Button>}
    </div>}
    <Button variant="secondary" onClick={onClose}>Manage profile manually</Button>
  </div></Modal>;
}
