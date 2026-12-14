import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination';

export class SystemEventQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['ERROR', 'LOGIN_FAILED'])
  kind?: 'ERROR' | 'LOGIN_FAILED';
}

export class AnnouncementDto {
  @IsIn(['ALL', 'STUDENT', 'TUTOR'])
  audience!: 'ALL' | 'STUDENT' | 'TUTOR';

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  body!: string;
}

export class PlatformFeeDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(50)
  percent!: number;
}
