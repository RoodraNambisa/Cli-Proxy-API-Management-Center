import type { ComponentProps } from 'react';
import { tierModelId } from '@/utils/serviceTierPolicy';
import { TierModelSelect } from './ServiceTierPolicy';

type TierOptions = Omit<ComponentProps<typeof TierModelSelect>, 'model' | 'index'>;

// Aliases of the same upstream model share the control on the first matching row.
export function modelTierSetting(props?: TierOptions) {
  if (!props?.rows) return undefined;
  return (model: string, index: number) => {
    const name = tierModelId(model);
    if (props.rows?.get(name)?.index !== index) return undefined;
    const tier = props.fields['service-tier-models']?.[name];
    return {
      control: <TierModelSelect {...props} model={model} index={index} />,
      configured: typeof tier === 'string' && tier !== 'inherit',
    };
  };
}
