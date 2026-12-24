import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';

export type Recovery = { kind:'navigate'|'retry'|'review'; label:string; href?:string };
export function prerequisite(message:string, code:string, href:string, label:string): never {
  throw new HttpException({message,code,recovery:{kind:'navigate',href,label} satisfies Recovery},HttpStatus.CONFLICT);
}

@Catch()
export class ActionableErrorsFilter implements ExceptionFilter {
  catch(error:unknown, host:ArgumentsHost) {
    const http=host.switchToHttp(), req=http.getRequest<Request>(), res=http.getResponse<Response>();
    const status=error instanceof HttpException ? error.getStatus() : 500;
    if (status>=500 && (req.path.startsWith('/webhooks/v1/moya/') || req.path==='/jobs/moya-health')) {
      const diagnostic=error as {name?:unknown;code?:unknown;constraint?:unknown;table?:unknown;cause?:{code?:unknown;constraint?:unknown;table?:unknown}};
      console.error(JSON.stringify({event:'moya_integration_unhandled',path:req.path,
        errorType:typeof diagnostic?.name==='string'?diagnostic.name:'Unknown',
        code:typeof (diagnostic?.code ?? diagnostic?.cause?.code)==='string'?(diagnostic.code ?? diagnostic.cause?.code):null,
        constraint:typeof (diagnostic?.constraint ?? diagnostic?.cause?.constraint)==='string'?(diagnostic.constraint ?? diagnostic.cause?.constraint):null,
        table:typeof (diagnostic?.table ?? diagnostic?.cause?.table)==='string'?(diagnostic.table ?? diagnostic.cause?.table):null}));
    }
    const raw=error instanceof HttpException ? error.getResponse() : null;
    const payload=typeof raw==='object' && raw ? raw as Record<string,unknown> : {};
    const rawMessage=typeof raw==='string' ? raw : payload.message;
    // Only explicitly classified, public-safe availability messages may be shown.
    const publicAvailability=status===503 && payload.code==='FEATURE_UNAVAILABLE' && typeof rawMessage==='string';
    const message=publicAvailability ? rawMessage as string : status>=500 ? 'Something went wrong while processing your request.' :
      Array.isArray(rawMessage) ? rawMessage.join(', ') : typeof rawMessage==='string' ? rawMessage : 'The request could not be completed.';
    const recovery=payload.recovery ?? (status>=500 || status===429
      ? {kind:req.method==='GET'?'retry':'review',label:req.method==='GET'?'Try again':'Review and try again'}
      : {kind:'review',label:'Review details'});
    res.status(status).json({statusCode:status,message,code:payload.code ?? 'HTTP_'+status,recovery});
  }
}
