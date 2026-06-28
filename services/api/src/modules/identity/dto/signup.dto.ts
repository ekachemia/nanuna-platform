import { z } from 'zod';

/**
 * Typed contract for us_mother_signup (see stories/us_mother_signup/tech.md
 * §Typed Contract Slot). Email is normalized (trim + lowercase) so uniqueness
 * and verification matching treat `M@Example.com ` and `m@example.com` as one
 * (EDGE-5). Password min length 8 (AC-1 / D-4).
 */
export const SignupRequest = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email(),
  password: z.string().min(8),
});
export type SignupRequest = z.infer<typeof SignupRequest>;

/**
 * 202 Accepted. `already_registered` is returned for an existing email because
 * spec D-2 chose the explicit duplicate-email message (AC-4). The enumeration
 * tradeoff is logged as Q-1 for the Security stage.
 */
export interface SignupResponse {
  status: 'verification_sent' | 'already_registered';
}

export const ResendVerificationRequest = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email(),
});
export type ResendVerificationRequest = z.infer<typeof ResendVerificationRequest>;

export interface ResendVerificationResponse {
  status: 'verification_sent';
}
