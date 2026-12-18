import type { DemoDef } from './types';
import { fusionDemo } from './fusion';
import { holidayDemo } from './holiday';

export const DEMOS: DemoDef[] = [fusionDemo, holidayDemo];
export const demoById = (id: string) => DEMOS.find((d) => d.id === id);
