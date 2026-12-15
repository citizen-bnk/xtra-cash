import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { LocationTargetDto } from '../marketing/marketing.dto';
import { DocumentType, EmploymentStatus, PROVINCES } from '@xtra/shared';

export class LenderOrgDto {
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(120) tradingName?: string;
  @IsOptional() @IsString() @MaxLength(40) registrationNumber?: string;
  @IsOptional() @IsString() @MaxLength(40) ncrNumber?: string;
  // Mirrored from the owner's canonical XTRA-CASH account for legacy columns.
  // Personal contact details are edited and verified in the account profile.
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsOptional() @IsString() @MaxLength(15) contactPhone?: string;
}

export class SubmitAccreditationDto {
  @IsBoolean() assisted: boolean;
}

export class DocumentDto {
  @IsEnum(DocumentType) type: DocumentType;
}

export class FundingDto {
  @IsIn(['LOAD', 'WITHDRAWAL']) type: 'LOAD' | 'WITHDRAWAL';
  @IsInt() @Min(10_000) @Max(1_000_000_000) amountCents: number;
}

export class CriteriaDto {
  @IsInt() @Min(0) minMonthlyIncomeCents: number;
  @IsInt() @Min(0) @Max(999) minCreditScore: number;
  @IsInt() @Min(18) @Max(100) minAge: number;
  @IsInt() @Min(18) @Max(100) maxAge: number;
  @IsArray() @ArrayUnique() @IsEnum(EmploymentStatus, { each: true }) employmentStatuses: EmploymentStatus[];
  @IsArray() @ArrayUnique() @IsIn(PROVINCES as unknown as string[], { each: true }) provinces: string[];
}

export class OfferDto extends CriteriaDto {
  @IsOptional() @IsBoolean() suspended?: boolean;
  @IsOptional() @IsBoolean() welcomeOnly?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(20) incomeMultiple?: number;
  @IsOptional() @ValidateNested() @Type(() => LocationTargetDto) locationTarget?: LocationTargetDto | null;
  @IsOptional() @IsIn(['BNPL', 'PERSONAL']) productType?: 'BNPL' | 'PERSONAL';
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsInt() @Min(0) @Max(2_000) monthlyInterestRateBps: number;
  @IsInt() @Min(1) @Max(24) termMonths: number;
  @IsOptional() @IsIn([1, 7, 30]) repaymentDays?: 1 | 7 | 30 | null;
  @IsInt() @Min(0) @Max(200_000) initiationFeeCents: number;
  @IsInt() @Min(0) @Max(100_000) monthlyServiceFeeCents: number;
  @IsInt() @Min(5_000) minAmountCents: number;
  @IsInt() @Min(5_000) @Max(10_000_000) maxAmountPerUserCents: number;
}

import { PartialType } from '@nestjs/swagger';
export class UpdateOfferDto extends PartialType(OfferDto) {}

export class FeeCommitmentDto {
  @IsInt() @Min(100) @Max(1_000_000_000) projectedFeesCents: number;
  @IsString() @MinLength(3) @MaxLength(120) agreementReference: string;
  @IsString() @MinLength(10) @MaxLength(1000) forecastBasis: string;
}

export class FeeCommitmentPaymentDto {
  @IsString() @MinLength(3) @MaxLength(120) paymentReference: string;
  @IsInt() @Min(1) @Max(30_000_000) amountCents: number;
}

/** A single three-month origination target replaces the old free-text forecast form. */
export class FeeCommitmentForecastDto {
  @IsInt() @Min(5_000) @Max(1_000_000_000) monthlyOriginationTargetCents: number;
}

export class LenderCapacityDto {
  @IsInt() @Min(0) @Max(1_000_000_000) bnplLimit: number;
  @IsInt() @Min(0) @Max(1_000_000_000) personalLimit: number;
  @IsInt() @Min(0) @Max(1_000_000_000) guaranteeLimit: number;
  @IsInt() @Min(0) @Max(10_000_000) bnplCustomerLimit: number;
}
