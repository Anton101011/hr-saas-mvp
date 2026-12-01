import { Module } from '@nestjs/common';
import { AccountsController, EligibleAccountsController, PasswordController } from './accounts.controller';
import { AccountsService } from './accounts.service';

@Module({ controllers: [AccountsController, EligibleAccountsController, PasswordController], providers: [AccountsService] })
export class AccountsModule {}
