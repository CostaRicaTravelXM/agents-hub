/**
 * SLOT: one sentence about commission on the Register page, under the intro.
 *
 * It renders nothing until a sentence is set here. The owner is choosing the
 * exact words (the "advisor selling" work has the proposal). Put the approved
 * sentence in REGISTER_COMMISSION_SENTENCE and it appears on /register.
 *
 * Why not the sentence Home and the offers show (lib/hub/commission-line.ts):
 * that one is read from the published commission FAQ and links to /faqs, and
 * both need a signed-in advisor. A visitor on Register is not signed in.
 */
export const REGISTER_COMMISSION_SENTENCE: string | null = null;

export function RegisterCommissionNote({ sentence = REGISTER_COMMISSION_SENTENCE }: { sentence?: string | null }) {
  const text = sentence?.trim();
  if (!text) return null;
  return (
    <p data-register-commission className="-mt-3 mb-7 text-[15px] leading-[1.5] text-body">
      {text}
    </p>
  );
}
