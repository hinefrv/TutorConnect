import { IsOptional, IsString, MaxLength } from 'class-validator';
import { SanitizeText } from '../../common/sanitize';

export class SuspendUserDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @SanitizeText()
  reason?: string;
}
