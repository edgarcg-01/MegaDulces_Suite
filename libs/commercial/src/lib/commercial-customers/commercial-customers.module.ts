import { Module } from '@nestjs/common';
import { CommercialCustomersService } from './commercial-customers.service';
import { CustomerStatusService } from './customer-status.service';
import { CustomerFieldService } from './customer-field.service';
import { CustomerMaestroService } from './customer-maestro.service';
import { CommercialCustomersController } from './commercial-customers.controller';

@Module({
  controllers: [CommercialCustomersController],
  providers: [CommercialCustomersService, CustomerStatusService, CustomerFieldService, CustomerMaestroService],
  exports: [CommercialCustomersService, CustomerStatusService, CustomerFieldService, CustomerMaestroService],
})
export class CommercialCustomersModule {}
