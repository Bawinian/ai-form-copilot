import type { FieldMapping, HydratedFieldMapping, ScrapedField, VaultEntry } from '../types/copilot';
import { formatValueForField } from './fieldHelpers';

const TOKEN_PATTERN = /\{\{([A-Z0-9_]+)\}\}/g;

/**
 * Returns only token names and human labels (NEVER raw PII values)
 * so cloud AI models can map form fields without seeing personal data.
 */
export function buildMaskedVaultSchema(vault: VaultEntry[]): Array<{ token: string; label: string; category: string }> {
  return vault.map((entry) => ({
    token: `{{${entry.key}}}`,
    label: entry.label,
    category: entry.category,
  }));
}

/**
 * Replaces {{TOKEN}} placeholders locally with decrypted vault values.
 */
export function hydrateTokenString(input: string, vault: VaultEntry[]): { value: string; usedVaultToken: boolean } {
  const vaultMap = new Map(vault.map((entry) => [entry.key, entry.value]));
  let usedVaultToken = false;

  const value = input.replace(TOKEN_PATTERN, (match, key: string) => {
    const resolved = vaultMap.get(key);
    if (resolved !== undefined) {
      usedVaultToken = true;
      return resolved;
    }
    return match;
  });

  return { value, usedVaultToken };
}

export function hydrateFieldMappings(
  mappings: FieldMapping[],
  vault: VaultEntry[],
  scrapedFields: ScrapedField[],
  sourceLayer: 'layer1' | 'layer2'
): HydratedFieldMapping[] {
  const fieldBySelector = new Map(scrapedFields.map((f) => [f.selector, f]));

  return mappings.map((mapping) => {
    const { value: rawHydrated, usedVaultToken } = hydrateTokenString(mapping.value, vault);
    const field = fieldBySelector.get(mapping.selector);
    const hydratedValue = formatValueForField(rawHydrated, field);

    const isExactVaultToken =
      usedVaultToken && !mapping.is_ai_generated && hydratedValue.trim().length > 0;

    return {
      ...mapping,
      tokenizedValue: mapping.value,
      hydratedValue,
      is_ai_generated: !isExactVaultToken,
      source:
        sourceLayer === 'layer1'
          ? 'layer1_vault'
          : isExactVaultToken
            ? 'layer2_vault'
            : 'layer2_ai',
      label: field?.label || field?.name || mapping.selector,
    };
  });
}
