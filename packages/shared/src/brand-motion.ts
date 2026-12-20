/** Decorative UI only. Select phases using the application's actual state. */
export type BrandMotionPhase = 'burning' | 'cooling' | 'frozen';

export const brandMotion = {
  burning: { loops: true, previewLabel: 'Ready · flames burning' },
  cooling: { loops: false, previewLabel: 'In progress · ice moving in' },
  frozen: { loops: false, previewLabel: 'Complete · frost and steam' },
} as const satisfies Record<BrandMotionPhase, { loops: boolean; previewLabel: string }>;
