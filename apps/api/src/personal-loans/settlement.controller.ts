import type { Response } from "express";
import { RequiresLiveFeature } from '../common/launch-controls';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  Header,
  UnauthorizedException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { timingSafeEqual } from "crypto";
import { CurrentUser, Public, Roles, type AuthUser } from "../common/auth";
import { parse } from "../payday/payday.dto";
import { SettlementService } from "./settlement.service";
import { MoneyConnector, providerEvent } from "./money-connector";
import {
  approveInput,
  lenderSignInput,
  acceptInput,
  beneficiaryInput,
  withdrawInput,
  updateReview,
  externalPaymentInput,
} from "./settlement.dto";
@Controller("personal-loans")
export class SettlementController {
  constructor(private service: SettlementService) {}
  @Get("configuration") configuration() {
    return this.service.configuration();
  }
  @Get("applications/:id") detail(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
  ) {
    return this.service.detail(a, id);
  }
  @Roles("SUPER_ADMIN") @Post("applications/:id/request-signature") @Throttle({default:{limit:5,ttl:60000}})
  requestSignature(@CurrentUser() a:AuthUser,@Param('id') id:string){return this.service.requestLoanSignature(a,id);}
  @Get("applications/:id/agreement-pdf") @Header("Cache-Control","private, no-store")
  async agreementPdf(@CurrentUser() a:AuthUser,@Param("id") id:string,@Res() res:Response){
    const bytes=await this.service.agreementPdf(a,id);
    res.type('application/pdf').setHeader('Content-Disposition','attachment; filename="xtra-cash-loan-agreement.pdf"').send(Buffer.from(bytes));
  }
  @Roles("ADMIN", "SUPER_ADMIN", "LENDER")
  @Post("applications/:id/approve")
  approve(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.service.approve(a, id, parse(approveInput, body));
  }
  @Roles("LENDER") @Post("applications/:id/lender-sign") @Throttle({default:{limit:5,ttl:60000}})
  lenderSign(@CurrentUser() a:AuthUser,@Param('id') id:string,@Body() body:unknown){
    return this.service.signForLender(a,id,parse(lenderSignInput,body));
  }
  @Roles("ADMIN", "SUPER_ADMIN", "LENDER")
  @Post("applications/:id/information")
  information(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.service.requestInformation(
      a,
      id,
      parse(updateReview, body).message,
    );
  }
  @Post("applications/:id/respond") respond(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.service.respond(a, id, parse(updateReview, body).message);
  }
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post("applications/:id/accept")
  accept(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.service.accept(a, id, parse(acceptInput, body));
  }
  @Post("applications/:id/cancel") cancel(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
  ) {
    return this.service.cancel(a, id);
  }
  @RequiresLiveFeature('loanDisbursements') @Roles("ADMIN", "SUPER_ADMIN") @Post("applications/:id/fund") fund(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
  ) {
    return this.service.fund(a, id);
  }
  @Roles('ADMIN', 'SUPER_ADMIN', 'LENDER') @Post('applications/:id/external-payment') externalPayment(
    @CurrentUser() a: AuthUser, @Param('id') id: string, @Body() body: unknown,
  ) {
    return this.service.confirmExternalPayment(a, id, parse(externalPaymentInput, body));
  }
}
@Controller("wallet")
export class WalletController {
  constructor(private service: SettlementService) {}
  @Get() wallet(@CurrentUser() a: AuthUser) {
    return this.service.wallet(a);
  }
  @Get("banks") banks() {
    return this.service.banks();
  }
  @Throttle({ default: { limit: 5, ttl: 60000 } }) @Post("link-requests") requestLink(@CurrentUser() a: AuthUser, @Body() body: unknown) {
    return this.service.requestBankLink(a, body);
  }
  @Throttle({ default: { limit: 5, ttl: 60000 } }) @Post("beneficiaries") bank(
    @CurrentUser() a: AuthUser,
    @Body() body: unknown,
  ) {
    return this.service.addBank(a, parse(beneficiaryInput, body));
  }
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post("beneficiaries/:id/verify")
  verify(@CurrentUser() a: AuthUser, @Param("id") id: string) {
    return this.service.verifyBank(a, id);
  }
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @RequiresLiveFeature('walletWithdrawals') @Post("withdrawals")
  withdraw(@CurrentUser() a: AuthUser, @Body() body: unknown) {
    return this.service.withdraw(a, parse(withdrawInput, body));
  }
}
@Controller("money")
export class MoneyController {
  constructor(
    private service: SettlementService,
    private connector: MoneyConnector,
  ) {}
  @Roles("ADMIN", "SUPER_ADMIN") @Get("operations") operations() {
    return this.service.operations();
  }
  @Roles("ADMIN", "SUPER_ADMIN") @Get("reconciliation") reconciliation() {
    return this.service.reconciliation();
  }
  @Roles("ADMIN", "SUPER_ADMIN") @Post("process") process() {
    return this.service.process();
  }
  @Roles('ADMIN', 'SUPER_ADMIN') @Get('operations/:id/destination') manualDestination(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.service.manualWithdrawalDestination(actor, id);
  }
  @Roles('ADMIN', 'SUPER_ADMIN') @Post('operations/:id/manual-withdrawal') manualWithdrawal(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    return this.service.decideManualWithdrawal(actor, id, body);
  }
  @Public() @Post("webhook") @HttpCode(200) webhook(
    @Req() req: any,
    @Headers("x-money-timestamp") timestamp: string,
    @Headers("x-money-signature") signature: string,
    @Body() body: unknown,
  ) {
    if (!Buffer.isBuffer(req.rawBody)) throw new UnauthorizedException();
    this.connector.verifySignature(req.rawBody, timestamp, signature);
    return this.service.settle(parse(providerEvent, body));
  }
  @Public() @Get("process") cron(@Headers("authorization") auth: string) {
    const expected = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ""}`),
      given = Buffer.from(auth ?? "");
    if (
      !process.env.CRON_SECRET ||
      given.length !== expected.length ||
      !timingSafeEqual(given, expected)
    )
      throw new UnauthorizedException();
    if (!this.service.configuration().enabled)
      return { checked: 0, activationPending: true };
    return this.service.process();
  }
}
