export type CoPilotActionType =
  | 'AUTO_FILL'
  | 'ASK_USER'
  | 'SOLVE_CAPTCHA'
  | 'UPLOAD_FILE';

export interface FieldMapping {
  selector: string;
  value: string;
  confidence: number;
  is_ai_generated: boolean;
}

export interface CoPilotActionResponse {
  action: CoPilotActionType;
  target_field_id?: string;
  missing_field?: string;
  short_prompt: string;
  suggested_chips?: string[];
  field_mappings?: FieldMapping[];
}

export interface WordLimitHint {
  min?: number;
  max?: number;
}

export interface ScrapedField {
  selector: string;
  id: string;
  name: string;
  type: string; // text, email, select, textarea, radio_group, checkbox_group, file, contenteditable, aria_radio_group, aria_checkbox_group, aria_listbox, etc.
  tagName: 'input' | 'textarea' | 'select' | 'contenteditable' | 'aria';
  label: string;
  placeholder: string;
  helperText?: string;
  wordLimit?: WordLimitHint;
  autocomplete?: string;
  maxLength?: number;
  accept?: string;
  required: boolean;
  currentValue: string;
  options?: string[];
  selectOptions?: Array<{ value: string; label: string }>;
  groupName?: string;
  groupChoices?: Array<{ selector: string; value: string; label: string; checked: boolean }>;
  checked?: boolean;
  isFileUpload?: boolean;
}

export interface VaultEntry {
  key: string; // e.g., FIRST_NAME -> {{FIRST_NAME}}
  label: string;
  category: 'personal' | 'academic' | 'professional' | 'custom';
  value: string;
  updatedAt?: number;
}

export interface HydratedFieldMapping extends FieldMapping {
  tokenizedValue: string;
  hydratedValue: string;
  source: 'layer1_vault' | 'layer2_vault' | 'layer2_ai' | 'manual_file';
  label: string;
}

export interface AppSettings {
  apiKey: string;
  model: 'deepseek-chat' | 'deepseek-reasoner';
  zeroExposureMode: boolean;
}

export type PracticeFormId = 'scholarship' | 'internship';
