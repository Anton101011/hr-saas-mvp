import { IsIn } from 'class-validator';

export class UserPreferencesDto {
  @IsIn(['pt-BR', 'zh-CN'])
  uiLocale!: 'pt-BR' | 'zh-CN';
}
