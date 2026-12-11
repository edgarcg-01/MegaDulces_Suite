import { Module } from '@nestjs/common';
import { CommercialCustomersService } from './commercial-customers.service';
import { CustomerStatusService } from './customer-status.service';
import { CustomerMaestroService } from './customer-maestro.service';
import { CommercialCustomersController } from './commercial-customers.controller';

@Module({
  controllers: [CommercialCustomersController],
  providers: [CommercialCustomersService, CustomerStatusService, CustomerMaestroService],
  exports: [CommercialCustomersService, CustomerStatusService, CustomerMaestroService],
})
export class CommercialCustomersModule {}
