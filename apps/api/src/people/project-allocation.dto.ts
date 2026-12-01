import { IsDateString, IsInt, IsNumber, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export class ProjectAllocationDto {
  @IsInt() @Min(1)
  expectedVersion!: number;

  @ValidateIf((_, value) => value !== undefined) @IsDateString({ strict: true }) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  effectiveAt?: string;

  @ValidateIf((_, value) => value !== null)
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(1)
  plannedFte!: number | null;

  @IsString() @Matches(/\S/) @MinLength(3) @MaxLength(500)
  reason!: string;
}
