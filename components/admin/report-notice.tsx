/** Shown in Admin → Reports while the Hub has no mailbox to send from. */
export function MailNotice() {
  return (
    <div role="status" className="mb-6 rounded-lg bg-toucan/30 px-5 py-4 text-[15px] text-ink">
      <p className="font-ui font-semibold">Email is not connected on this server yet</p>
      <p className="mt-1">
        Reports can be set up and previewed, but nothing is sent until the Hub has the mailbox settings (SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_SENDER_EMAIL): the same Zoho mailbox that sends the sign-in emails.
      </p>
    </div>
  );
}
