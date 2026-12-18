import type { DemoDef } from './types';
import { fusionDemo } from './fusion';

export const DEMOS: DemoDef[] = [fusionDemo];
export const demoById = (id: string) => DEMOS.find((d) => d.id === id);
