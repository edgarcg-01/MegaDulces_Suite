import { Module } from '@nestjs/common';
import { CommercialCustomersService } from './commercial-customers.service';
import { CustomerStatusService } from './customer-status.service';
import { CommercialCustomersController } from './commercial-customers.controller';

@Module({
  controllers: [CommercialCustomersController],
  providers: [CommercialCustomersService, CustomerStatusService],
  exports: [CommercialCustomersService, CustomerStatusService],
})
export class CommercialCustomersModule {}
