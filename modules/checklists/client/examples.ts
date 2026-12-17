import type { Translate } from '@dash/contract';

export interface ExampleTemplate {
  name: string;
  items: { label: string; section: boolean }[];
}

const sec = (label: string) => ({ label, section: true });
const row = (label: string) => ({ label, section: false });

/** Starter templates for the empty state; every string is translatable, keys are literal. */
export function exampleTemplates(t: Translate): ExampleTemplate[] {
  return [
    {
      name: t('m.checklists.ex.trip.name', 'Weekend trip packing'),
      items: [
        sec(t('m.checklists.ex.trip.s1', 'Clothes')),
        row(t('m.checklists.ex.trip.i1', 'Underwear and socks')),
        row(t('m.checklists.ex.trip.i2', 'Shirts and trousers')),
        row(t('m.checklists.ex.trip.i3', 'Jacket')),
        sec(t('m.checklists.ex.trip.s2', 'Essentials')),
        row(t('m.checklists.ex.trip.i4', 'Phone charger')),
        row(t('m.checklists.ex.trip.i5', 'Toothbrush and toiletries')),
        row(t('m.checklists.ex.trip.i6', 'Wallet and keys')),
      ],
    },
    {
      name: t('m.checklists.ex.leave.name', 'Leaving the house'),
      items: [
        row(t('m.checklists.ex.leave.i1', 'Windows closed')),
        row(t('m.checklists.ex.leave.i2', 'Stove and appliances off')),
        row(t('m.checklists.ex.leave.i3', 'Lights off')),
        row(t('m.checklists.ex.leave.i4', 'Keys, phone, wallet')),
        row(t('m.checklists.ex.leave.i5', 'Door locked')),
      ],
    },
    {
      name: t('m.checklists.ex.clean.name', 'Weekly cleaning'),
      items: [
        sec(t('m.checklists.ex.clean.s1', 'Kitchen')),
        row(t('m.checklists.ex.clean.i1', 'Wipe surfaces')),
        row(t('m.checklists.ex.clean.i2', 'Empty the bin')),
        sec(t('m.checklists.ex.clean.s2', 'Rest of the home')),
        row(t('m.checklists.ex.clean.i3', 'Vacuum floors')),
        row(t('m.checklists.ex.clean.i4', 'Clean the bathroom')),
        row(t('m.checklists.ex.clean.i5', 'Change bed linen')),
      ],
    },
  ];
}
