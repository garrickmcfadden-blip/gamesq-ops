import type { Contact } from '@/lib/types';

export function ClientContactSummary({ contacts }: { contacts: readonly Contact[] }) {
  const clients = contacts.filter((contact) => contact.role === 'client');

  return (
    <section aria-labelledby="client-contact-title" className="mt-4 rounded-xl border border-gam-blue/15 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h4 id="client-contact-title" className="text-xs font-semibold uppercase tracking-[0.16em] text-gam-blue">Client contact</h4>
        <a href="#matter-add-contact" className="text-xs font-medium text-gam-blue underline underline-offset-4">Add contact</a>
      </div>
      {clients.length ? (
        <ul className="mt-2 space-y-2">
          {clients.map((client) => {
            const phone = client.phone?.trim();
            const email = client.email?.trim();
            const dialNumber = phone?.replace(/[\s().-]/g, '');
            const phoneHref = dialNumber && /^\+?\d{7,15}$/.test(dialNumber) ? `tel:${dialNumber}` : undefined;
            const emailHref = email && /^[^\s@]+@[^\s@]+$/.test(email) ? `mailto:${encodeURIComponent(email).replace('%40', '@')}` : undefined;

            return (
              <li key={client.id} className="min-w-0 rounded-lg bg-gam-sky/30 p-2.5 text-sm text-gam-blue">
                {clients.length > 1 && <p className="mb-1 font-semibold">{client.name}</p>}
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="mr-2 font-medium">Phone:</span>
                    {phoneHref ? <a href={phoneHref} className="underline underline-offset-2">{phone}</a> : phone || 'Not on file'}
                  </div>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="mr-2 font-medium">Email:</span>
                    {emailHref ? <a href={emailHref} className="underline underline-offset-2">{email}</a> : email || 'Not on file'}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-2 text-sm text-gam-blue/75">No client phone or email on file.</p>}
    </section>
  );
}
