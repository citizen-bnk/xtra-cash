import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { LedgerService } from './ledger.service';
import { SettingsService } from './settings.service';

import { LaunchControlsService } from './launch-controls';
import { UsageReportService } from './usage-report.service';

@Global()
@Module({
  providers: [AuditService, LedgerService, SettingsService, LaunchControlsService, UsageReportService],
  exports: [AuditService, LedgerService, SettingsService, LaunchControlsService, UsageReportService],
})
export class CommonModule {}

