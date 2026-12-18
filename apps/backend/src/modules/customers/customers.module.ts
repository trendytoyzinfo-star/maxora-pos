import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { ReferralsModule } from '../referrals/referrals.module';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({
  imports: [ReferralsModule, AuditModule],
  controllers: [CustomersController],
  providers: [CustomersService, BranchAccessService],
  exports: [CustomersService],
})
export class CustomersModule {}
