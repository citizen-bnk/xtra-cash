import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { LedgerService } from './ledger.service';
import { SettingsService } from './settings.service';

import { LaunchControlsService } from './launch-controls';

@Global()
@Module({
  providers: [AuditService, LedgerService, SettingsService, LaunchControlsService],
  exports: [AuditService, LedgerService, SettingsService, LaunchControlsService],
})
export class CommonModule {}
