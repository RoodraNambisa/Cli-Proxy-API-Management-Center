import { expect, test } from 'vitest';
import defaults from '@/contracts/server-defaults.json';
import {
  defaultImageUsageProfile,
  IMAGE_USAGE_PROFILES,
} from '@/features/chatgptWeb/imageUsageProfiles';
import {
  effectiveImageAliases,
  IMAGE_OUTPUT_FORMATS,
} from '@/features/chatgptWeb/imageOutputFormats';
import {
  defaultStorage,
  legacyStorage,
  storageDefaultsFor,
} from '@/features/config/observabilityDefaults';
import { nativeImageSearchNames, imageSearchNames } from '@/components/config/catalog/providers';
import { captureLimits } from '@/features/config/document/requestCapture';
import { billingFields } from '@/utils/usage/billing';

test('server defaults round-trip through the live parser without overriding older servers', () => {
  expect(
    storageDefaultsFor({
      'observability-defaults': defaults.observability,
      'log-management-v2-supported': true,
    })
  ).toEqual(defaultStorage);
  expect(storageDefaultsFor({})).toEqual(legacyStorage);
  for (const { key, defaultValue } of captureLimits)
    expect(defaultValue).toBe(defaults.requestCapture[key]);
  expect(Object.keys(defaults.billing).sort()).toEqual([...billingFields].sort());
});

test('model search and offline defaults preserve native-only models and provider-specific profiles', () => {
  const { images } = defaults;
  const aliases = images.webModels.map(({ id }) => id);
  expect(effectiveImageAliases([], '')).toEqual(aliases);
  expect(imageSearchNames).toEqual(aliases);
  expect(nativeImageSearchNames).toEqual(images.nativeModels);
  expect(IMAGE_USAGE_PROFILES).toEqual(images.usageProfiles);
  expect(IMAGE_OUTPUT_FORMATS).toEqual(images.formats);
  for (const { id, profile, formats } of images.webModels) {
    expect(defaultImageUsageProfile(id.toUpperCase())).toEqual(profile);
    expect(IMAGE_OUTPUT_FORMATS).toEqual(expect.arrayContaining(formats));
  }
  expect(effectiveImageAliases(['custom'], images.defaultModel)).toEqual(['custom']);
});
