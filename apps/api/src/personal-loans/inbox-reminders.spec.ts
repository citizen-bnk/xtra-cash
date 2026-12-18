import { ActivityNotifications, notificationUrl } from './activity-notifications';

describe('inbox alerts',()=>{
  const id='decafbad-0000-4000-a000-012345678901';
  const path='/app/partner-inbox?case='+id+'&message='+id;
  it('preserves exact destinations for new and legacy inbox alerts',()=>{
    for(const dest of [path,'/app/partner-inbox?case='+id,'/app/partner-inbox?application='+id+'&lender='+id+'&message='+id]){
      const url=new URL(notificationUrl(dest));
      expect(url.pathname+url.search).toBe(dest);
    }
    expect(()=>notificationUrl(path+'&next=https://example.org')).toThrow();
  });
  it('only surfaces a pending internal destination for the signed-in user',async()=>{
    const query=jest.fn().mockResolvedValueOnce({rows:[{id,path}]}).mockResolvedValueOnce({rows:[{id,path:'//example.org'}]});
    const service=new ActivityNotifications({query} as never);
    await expect(service.pendingMail({id,supportSessionId:id} as never)).resolves.toBeNull();
    expect(query).not.toHaveBeenCalled();
    await expect(service.pendingMail({id} as never)).resolves.toEqual({id,path});
    expect(query).toHaveBeenCalledWith(expect.stringContaining('pending_inbox_mail'),[id]);
    await expect(service.pendingMail({id} as never)).resolves.toEqual({});
  });
});
