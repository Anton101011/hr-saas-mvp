import {Transform} from 'class-transformer';
import {IsEmail,IsInt,IsOptional,IsString,Matches,MaxLength,Min,ValidateIf} from 'class-validator';
export class EmployeeProfileInput {
 @IsInt() @Min(1) expectedVersion!:number;
 @Transform(({value})=>typeof value==='string'?value.trim():value) @IsString() @Matches(/\S/) @MaxLength(500) reason!:string;
 @ValidateIf((_,value)=>value!==undefined) @IsString() @Matches(/\S/) @MaxLength(160) fullName?:string;
 @IsOptional() @IsEmail() @MaxLength(254) email?:string|null;
 @IsOptional() @IsString() @MaxLength(64) phone?:string|null;
}
