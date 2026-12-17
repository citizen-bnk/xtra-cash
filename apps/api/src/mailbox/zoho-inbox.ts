import { connect, type TLSSocket } from 'node:tls';
import { convert } from 'html-to-text';

// Read-only IMAP session. Literal lengths are consumed before parsing further
// server lines, so message content can never be interpreted as a command result.
export class ZohoInbox {
  private socket!: TLSSocket;
  private buffer = Buffer.alloc(0);
  private waiting?: () => void;
  private failure?: Error;
  private tag = 0;
  private wake() { this.waiting?.(); this.waiting=undefined; }
  private async more() {
    if(this.failure) throw this.failure;
    await new Promise<void>((resolve,reject)=>{
      this.waiting=resolve;
      if(this.failure){this.waiting=undefined;reject(this.failure);}
    });
    if(this.failure) throw this.failure;
  }
  private async line() {
    let i:number;
    while((i=this.buffer.indexOf('\r\n'))<0) {
      if(this.buffer.length>8_000_000) throw new Error('Response too large');
      await this.more();
    }
    const s=this.buffer.subarray(0,i).toString('utf8');
    this.buffer=this.buffer.subarray(i+2);return s;
  }
  private async literal(n:number) {
    if(n>2_000_000)throw new Error('Response too large');
    while(this.buffer.length<n)await this.more();
    const b=this.buffer.subarray(0,n);this.buffer=this.buffer.subarray(n);return b;
  }
  async open(address:string,password:string) {
    this.socket=connect({host:'imappro.zoho.com',port:993,servername:'imappro.zoho.com',rejectUnauthorized:true});
    this.socket.setTimeout(12000,()=>this.socket.destroy(new Error('Mailbox timed out')));
    this.socket.on('data',(b:Buffer)=>{this.buffer=Buffer.concat([this.buffer,b]);this.wake();});
    this.socket.on('error',e=>{this.failure=e;this.wake();});
    this.socket.on('close',()=>{this.failure??=new Error('Mailbox closed');this.wake();});
    const greeting=await this.line();
    if(!/^\* OK\b/i.test(greeting))throw new Error('Mailbox unavailable');
    const quote=(s:string)=>'"'+s.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';
    if(/[\r\n\0]/.test(address+password))throw new Error('Invalid credentials');
    await this.command('LOGIN '+quote(address)+' '+quote(password));
    await this.command('EXAMINE INBOX');
  }
  async command(command:string) {
    const tag='X'+String(++this.tag).padStart(5,'0');
    this.socket.write(tag+' '+command+'\r\n');
    const lines:string[]=[], literals:Buffer[]=[];
    for(let count=0;count<20000;count++){
      const line=await this.line();
      if(line.startsWith(tag+' ')){
        if(!line.startsWith(tag+' OK'))throw new Error('Mailbox command rejected');
        return {lines,literals};
      }
      if(/^\* BYE\b/i.test(line))throw new Error('Mailbox closed');
      lines.push(line);
      const match=line.match(/\{(\d+)\}$/);
      if(match)literals.push(await this.literal(Number(match[1])));
    }
    throw new Error('Mailbox response too large');
  }
  close(){this.socket?.destroy();}
}

function decodeWords(s:string) {
  return s.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,(_,charset:string,kind:string,data:string)=>{
    try {
      const b=kind.toLowerCase()==='b'?Buffer.from(data,'base64'):Buffer.from(data.replace(/_/g,' ').replace(/=([0-9a-f]{2})/gi,(_m,h:string)=>String.fromCharCode(parseInt(h,16))),'latin1');
      return new TextDecoder(charset).decode(b);
    }catch{return data;}
  });
}
export function headers(raw:string) {
  const result:Record<string,string>={};
  for(const line of raw.split(/\r?\n/).reduce<string[]>((a,l)=>{
    if(/^[ \t]/.test(l)&&a.length)a[a.length-1]+=' '+l.trim();else a.push(l);return a;
  },[])){
    const i=line.indexOf(':');if(i>0)result[line.slice(0,i).toLowerCase()]=decodeWords(line.slice(i+1).trim());
  }
  return result;
}
export function plainBody(raw:Buffer):string {
  function part(input:Buffer,depth:number):string {
    if(depth>8)return '';
    const split=input.indexOf('\r\n\r\n'), alt=input.indexOf('\n\n');
    const pos=split>=0?split:alt;if(pos<0)return '';
    const h=headers(input.subarray(0,pos).toString('utf8'));
    const body=input.subarray(pos+(split>=0?4:2));
    const type=h['content-type']??'text/plain';
    if(/attachment/i.test(h['content-disposition']??''))return '';
    if(/^multipart\//i.test(type)){
      const boundary=type.match(/boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
      if(!boundary)return '';
      const pieces=body.toString('latin1').split('--'+(boundary[1]??boundary[2]));
      return pieces.slice(1).filter(p=>!p.startsWith('--')).map(p=>part(Buffer.from(p.replace(/^\r?\n/,''),'latin1'),depth+1)).filter(Boolean).join('\n\n');
    }
    const html=/^text\/html\b/i.test(type);
    if(!html&&!/^text\/plain\b/i.test(type))return '';
    let data=body;
    const encoding=(h['content-transfer-encoding']??'').toLowerCase();
    if(encoding==='base64')data=Buffer.from(body.toString('ascii'),'base64');
    if(encoding==='quoted-printable')data=Buffer.from(body.toString('latin1').replace(/=\r?\n/g,'').replace(/=([0-9a-f]{2})/gi,(_m,x:string)=>String.fromCharCode(parseInt(x,16))),'latin1');
    const charset=type.match(/charset\s*=\s*"?([^";\s]+)/i)?.[1]??'utf-8';
    let decoded:string;
    try{decoded=new TextDecoder(charset).decode(data);}catch{decoded=data.toString('utf8');}
    return html ? convert(decoded.slice(0,200000),{wordwrap:false,selectors:[{selector:'img',format:'skip'}]}) : decoded;
  }
  return part(raw,0).slice(0,30000)||'No readable plain-text content in this message.';
}
