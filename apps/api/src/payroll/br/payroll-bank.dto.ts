import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, ValidateNested } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const PAYEE_METHODS = ['ACCOUNT', 'PIX'] as const;
export const ACCOUNT_TYPES = ['CHECKING', 'SAVINGS', 'PAYMENT'] as const;
export const PIX_KEY_TYPES = ['PHONE', 'EMAIL', 'CPF_CNPJ', 'RANDOM'] as const;

/** Where the net pay goes: a bank account (bank, branch, account, check digit) or a PIX key. */
export class BankAccountInput {
  @IsIn(PAYEE_METHODS) method!: typeof PAYEE_METHODS[number];
  @IsOptional() @IsString() @Matches(/^\d{3}$/) bankCode?: string | null;
  @IsOptional() @IsString() @Matches(/^\d{8}$/) ispb?: string | null;
  @IsOptional() @IsString() @Matches(/^\d{1,5}$/) branch?: string | null;
  @IsOptional() @IsString() @Matches(/^\d{1,20}$/) account?: string | null;
  @IsOptional() @IsString() @Matches(/^[0-9A-Za-z]{1,2}$/) accountDigit?: string | null;
  @IsOptional() @IsIn(ACCOUNT_TYPES) accountType?: typeof ACCOUNT_TYPES[number] | null;
  @IsOptional() @IsIn(PIX_KEY_TYPES) pixKeyType?: typeof PIX_KEY_TYPES[number] | null;
  @IsOptional() @IsString() @MaxLength(77) pixKey?: string | null;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}

export class BankAccountImportRow extends BankAccountInput {
  @IsString() @Matches(/^\S{1,100}$/) employeeNo!: string;
}

export class BankAccountImportInput {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20000) @ValidateNested({ each: true }) @Type(() => BankAccountImportRow) rows!: BankAccountImportRow[];
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

/** The company's Itaú debit account and SISPAG options agreed with the bank. */
export class BankConfigInput {
  @IsString() @MaxLength(18) companyDocument!: string;
  @IsString() @MaxLength(100) companyName!: string;
  @IsString() @Matches(/^\d{4}$/) branch!: string;
  @IsString() @Matches(/^\d{1,5}$/) account!: string;
  @IsString() @Matches(/^\d$/) accountDigit!: string;
  @IsOptional() @IsString() @MaxLength(100) street?: string | null;
  @IsOptional() @IsString() @Matches(/^\d{0,5}$/) addressNumber?: string | null;
  @IsOptional() @IsString() @MaxLength(50) complement?: string | null;
  @IsOptional() @IsString() @MaxLength(50) city?: string | null;
  @IsOptional() @IsString() @Matches(/^(\d{8})?$/) zip?: string | null;
  @IsOptional() @IsString() @Matches(/^([A-Za-z]{2})?$/) state?: string | null;
  @IsIn(['20', '30', '98']) itauPaymentType!: string;
  @IsIn(['20', '30', '98']) tedPaymentType!: string;
  @IsIn(['20', '30', '98']) pixPaymentType!: string;
  @IsIn(['TED', 'PIX']) otherBanksVia!: 'TED' | 'PIX';
  @IsBoolean() statementHistory!: boolean;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}

export class BankFileInput {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID('4', { each: true }) batchIds!: string[];
  @IsString() @Matches(DAY) paymentDate!: string;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class BankReturnInput {
  @IsString() @MaxLength(4_500_000) content!: string;
}

export class BankFileVersionInput {
  @IsInt() @Min(1) expectedVersion!: number;
}

export class BankFileListQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
}

export class BankPaymentListQuery {
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
  @IsOptional() @IsIn(['GENERATED', 'SCHEDULED', 'PAID', 'REJECTED', 'RETURNED', 'CANCELLED']) status?: string;
}
