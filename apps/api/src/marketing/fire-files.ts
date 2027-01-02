import { BadRequestException, Body, Controller, Get, Header, Injectable, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import { sql } from 'drizzle-orm';
import { fireFilesTag, FIRE_FILES_CHANNELS } from '@xtra/shared';
import { InjectDb } from '../common/db.module';
import type { Db } from '../db/client';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';

class VisitInput {
 @IsString() @MaxLength(20) source!: string;
 @IsString() @MaxLength(20) medium!: string;
 @IsString() @MaxLength(30) campaign!: string;
 @IsString() @MaxLength(4) content!: string;
}

@Injectable()
export class FireFilesService {
 constructor(@InjectDb() private db:Db, private audit:AuditService) {}
 async record(input:VisitInput) {
  const tag=fireFilesTag(input.source,input.medium,input.campaign,input.content);
  if(!tag) throw new BadRequestException('Unrecognised campaign tags');
  await this.db.execute(sql`INSERT INTO growth_fire_files_visits(day,channel,episode,visits)
   VALUES ((now() AT TIME ZONE 'Africa/Johannesburg')::date,${tag.channel},${tag.episode},1)
   ON CONFLICT(day,channel,episode) DO UPDATE SET visits=growth_fire_files_visits.visits+1`);
  return {ok:true};
 }
 async report(days:number) {
  const rows=await this.db.execute(sql`SELECT channel,episode,sum(visits)::float8 AS visits
    FROM growth_fire_files_visits WHERE day >= (now() AT TIME ZONE 'Africa/Johannesburg')::date - (${days}::int - 1)
    GROUP BY channel,episode ORDER BY episode,channel`);
  return {days, rows:rows.rows, source:'Tagged landing renders, not unique visitors, verified clicks, registrations or conversions. Refreshes and automated traffic may inflate these counts.'};
 }
 async register(actor:AuthUser) {
  await this.db.transaction(async tx=>{
   for(const channel of FIRE_FILES_CHANNELS){
    const id='fire-files-2027-'+channel;
    const result=await tx.execute(sql`INSERT INTO growth_campaigns(id,name,phase,channel,budget_cents)
     VALUES(${id},'Fire Files · organic rollout','CONSUMER',${channel.toUpperCase()},0) ON CONFLICT(id) DO NOTHING RETURNING id`);
    if(result.rows.length) await this.audit.log(actor,'growth.campaign_created','growth_campaign',id,undefined,tx);
   }
  });
  return {ok:true};
 }
}
@Controller('growth/fire-files')
export class FireFilesPublicController {
 constructor(private service:FireFilesService){}
 @Public() @Throttle({ default:{limit:20,ttl:60000} }) @Post('visit')
 record(@Body() input:VisitInput){return this.service.record(input);}
}
@Controller('admin/growth/fire-files') @Roles('ADMIN','SUPER_ADMIN')
export class FireFilesAdminController {
 constructor(private service:FireFilesService){}
 @Get() @Header('Cache-Control','private, no-store') report(@Query('days') days?:string){return this.service.report([7,30,90].includes(Number(days))?Number(days):30);}
 @Post('register') register(@CurrentUser() actor:AuthUser){return this.service.register(actor);}
}
