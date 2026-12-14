import { TeachingMode } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class OutlineItem {
  @IsString() @MaxLength(100) stage: string;
  @IsString() @MinLength(1) @MaxLength(200) title: string;
}

export class ProgramInput {
  @IsString() @MinLength(5) @MaxLength(150) title: string;
  @IsString() @MaxLength(4000) description: string;
  @IsString() @MaxLength(2000) objectives: string;
  @IsOptional() @IsUUID() subjectId?: string;
  @IsInt() @Min(1) @Max(100) sessionCount: number;
  @IsInt() @Min(30) @Max(240) sessionMinutes: number;
  @IsInt() @Min(1000) @Max(500_000_000) price: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  weekdays: number[];

  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) startTime: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate: string;
  @IsOptional() @IsEnum(TeachingMode) teachingMode?: TeachingMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OutlineItem)
  outline?: OutlineItem[];

  @IsOptional() @IsUUID() proposedLearnerId?: string;
}
