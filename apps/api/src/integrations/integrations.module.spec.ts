import { ServiceUnavailableException } from '@nestjs/common';
import { useSimulationIntegrations } from './integrations.module';
import { isSimulationEnabled } from './simulation';
import { UnavailableCardIssuer } from './card-issuer';
import { UnavailableCreditBureau } from './credit-bureau';
import { UnavailablePaymentGateway } from './payments';

describe('live integrations fail closed', () => {
  it('never enables simulation adapters in a production runtime', () => {
    expect(useSimulationIntegrations({ NODE_ENV: 'production', ENABLE_SIMULATION: 'true' })).toBe(false);
    expect(isSimulationEnabled({ NODE_ENV: 'production', ENABLE_SIMULATION: 'true' })).toBe(false);
  });

  it('enables adapters only for tests or explicit non-production simulation', () => {
    expect(useSimulationIntegrations({ NODE_ENV: 'test' })).toBe(true);
    expect(useSimulationIntegrations({ NODE_ENV: 'development', ENABLE_SIMULATION: 'true' })).toBe(true);
    expect(useSimulationIntegrations({ NODE_ENV: 'development', ENABLE_SIMULATION: 'false' })).toBe(false);
  });

  it('does not report fake payment, credit, or card success when providers are absent', async () => {
    await expect(new UnavailablePaymentGateway().collect())
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(new UnavailableCreditBureau().fetchScore())
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(new UnavailableCardIssuer().issueVirtualCard())
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
