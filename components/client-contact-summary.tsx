import type { Contact } from '@/lib/types';

export function ClientContactSummary({ contacts, onAdd, reviewFirst, onHistory }: { reviewFirst?:boolean; onHistory?:()=>void; contacts: readonly Contact[]; onAdd: () => void }) {
  const clients = contacts.filter((contact) => contact.role === 'client');

  return (
    <section aria-labelledby="client-contact-title" className="workspace-contact">
      <div>
        <h4 id="client-contact-title" tabIndex={-1}>Client contact</h4>
        <a href="#matter-add-contact" onClick={e=>{e.preventDefault();onAdd();}}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M5 12h14M12 5v14" />
          </svg>
          Add contact
        </a>
      </div>
      {reviewFirst && <p className="mb-3 text-sm">Check contact instructions before reaching out. <button type="button" className="font-semibold underline" onClick={onHistory}>Check history</button></p>}
      {clients.length ? (
        <ul>
          {clients.map((client) => {
            const phone = client.phone?.trim();
            const email = client.email?.trim();
            const dialNumber = phone?.replace(/[\s().-]/g, '');
            const phoneHref = !reviewFirst && dialNumber && /^\+?\d{7,15}$/.test(dialNumber) ? `tel:${dialNumber}` : undefined;
            const emailHref = !reviewFirst && email && /^[^\s@]+@[^\s@]+$/.test(email) ? `mailto:${encodeURIComponent(email).replace('%40', '@')}` : undefined;

            return (
              <li key={client.id}>
                {clients.length > 1 && <p>{client.name}</p>}
                <dl>
                  <div>
                    <dt>
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                        <path d="M4.5 3H8l2 5-2.4 2.2a15 15 0 0 0 6.2 6.2L16 14l5 2v3.5A1.5 1.5 0 0 1 19.5 21 17.5 17.5 0 0 1 3 4.5 1.5 1.5 0 0 1 4.5 3Z" />
                      </svg>
                      Phone
                    </dt>
                    <dd>{phoneHref ? <a href={phoneHref}>{phone}</a> : phone || 'Not on file'}</dd>
                  </div>
                  <div>
                    <dt>
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                        <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" />
                        <path d="m3 6 9 7 9-7" />
                      </svg>
                      Email
                    </dt>
                    <dd>{emailHref ? <a href={emailHref}>{email}</a> : email || 'Not on file'}</dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-2 text-sm text-gam-blue/75">No client phone or email on file.</p>}
    </section>
  );
}
