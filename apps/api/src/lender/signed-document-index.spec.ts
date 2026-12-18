import {ProviderOnboardingService} from './provider-onboarding';

it('indexes signed agreements into the lender file register using original signed PDFs',async()=>{
 const actor={id:'operator',roles:['SUPER_ADMIN']} as never;
 const put=jest.fn().mockResolvedValue('private-file');
 const agency={download:jest.fn().mockResolvedValue(Buffer.from('%PDF-agency'))};
 const platform={renderForAdminShare:jest.fn().mockResolvedValue({bytes:Buffer.from('%PDF-legal')})};
 const audit={log:jest.fn()};
 const query=jest.fn().mockImplementation(async(q:string)=>{
   if(q.includes("SELECT c.id,'agency'"))return {rows:[
    {id:'a',source:'agency',type:'XTRACASH_AGENCY_SAAS',title:'Agency',version:'1',signed_by:'Israel, Pule',signed_at:new Date()},
    {id:'p',source:'legal',type:'NDA_NON_CIRCUMVENTION',title:'NDA',version:'1',signed_by:'Israel',signed_at:new Date()}]};
   if(q.includes('INSERT INTO lender_agreements'))return {rows:[{id:'file'}]};
   return {rows:[]};
 });
 const service=new ProviderOnboardingService({query} as never,{put} as never,audit as never,platform as never,agency as never);
 await service.agreements(actor,'lender');
 expect(agency.download).toHaveBeenCalledWith(actor,'lender','a','pdf',false);
 expect(platform.renderForAdminShare).toHaveBeenCalledWith(actor,'p','lender');
 expect(put.mock.calls.map(c=>c[0].toString())).toEqual(['%PDF-agency','%PDF-legal']);
 expect(query.mock.calls.find(([q])=>q.includes("status='SUPERSEDED'"))?.[1]).toEqual(['lender',['agency:a','legal:p']]);
 expect(audit.log).toHaveBeenCalledTimes(2);
});
