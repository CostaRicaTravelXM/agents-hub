/** Shown in Admin → Reports while the Hub has no mailbox to send from. */
export function MailNotice() {
  return (
    <div role="status" className="mb-6 rounded-lg bg-toucan/30 px-5 py-4 text-[15px] text-ink">
      <p className="font-ui font-semibold">Email is not connected on this server yet</p>
      <p className="mt-1">
        You can make and preview reports, but none is sent yet. Ask the person who looks after the Hub’s server to connect the mailbox.
      </p>
    </div>
  );
}
