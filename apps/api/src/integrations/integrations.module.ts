import { Global, Module } from '@nestjs/common';
import { MockCreditBureau, UnavailableCreditBureau } from './credit-bureau';
import { MockCardIssuer, UnavailableCardIssuer } from './card-issuer';
import { MockPaymentGateway, UnavailablePaymentGateway } from './payments';
import { DatabaseFileStorage } from './storage';
import { DB } from '../common/db.module';
import type { Db } from '../db/client';
import { isSimulationEnabled } from './simulation';

export const CREDIT_BUREAU = 'CREDIT_BUREAU';
export const CARD_ISSUER = 'CARD_ISSUER';
export const PAYMENT_GATEWAY = 'PAYMENT_GATEWAY';
export const FILE_STORAGE = 'FILE_STORAGE';

/** Simulation is opt-in outside tests and can never be enabled in a production runtime. */
export function useSimulationIntegrations(env: NodeJS.ProcessEnv = process.env): boolean {
  return isSimulationEnabled(env);
}

/** Swap the mock classes for real providers here — nothing else in the codebase changes. */
@Global()
@Module({
  providers: [
    { provide: CREDIT_BUREAU, useFactory: () => useSimulationIntegrations() ? new MockCreditBureau() : new UnavailableCreditBureau() },
    { provide: CARD_ISSUER, useFactory: () => useSimulationIntegrations() ? new MockCardIssuer() : new UnavailableCardIssuer() },
    { provide: PAYMENT_GATEWAY, useFactory: () => useSimulationIntegrations() ? new MockPaymentGateway() : new UnavailablePaymentGateway() },
    { provide: FILE_STORAGE, useFactory: (db: Db) => new DatabaseFileStorage(db), inject: [DB] },
  ],
  exports: [CREDIT_BUREAU, CARD_ISSUER, PAYMENT_GATEWAY, FILE_STORAGE],
})
export class IntegrationsModule {}
