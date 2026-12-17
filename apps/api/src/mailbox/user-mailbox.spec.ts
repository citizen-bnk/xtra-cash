import { ForbiddenException } from '@nestjs/common';
import { UserMailbox } from './user-mailbox';
import type { AuthUser } from '../common/auth';

describe('mailbox access',()=>{
  const service=new UserMailbox({} as never,{} as never);
  const lender={id:'lender',roles:['LENDER']} as AuthUser;
  it('rejects lender access before reading or connecting any mailbox',async()=>{
    await expect(service.status(lender)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.connect(lender,{address:'lender@example.com',password:'test'})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.list(lender)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.read(lender,'1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.disconnect(lender)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
