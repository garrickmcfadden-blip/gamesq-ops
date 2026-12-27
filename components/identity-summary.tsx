import { identityClaim, prettyCrash, type IdentityCheck } from '@/lib/file-identity';

// A shared claim can cover multiple clients, and a client can have multiple
// crashes. Show this row's own identifying fields without revealing peers.
export function IdentitySummary({identity,id}: {identity:IdentityCheck;id?:string}) {
  if(!identity.overlap) return null;
  const {matter,byName,byClaim,day,fileRef}=identity;
  const claim=identityClaim(matter.claimNumber);
  return <span className="identity-summary" id={id}>
    <span className="identity-repeats">
      {byName>0 && <span>Shared name</span>}
      {byClaim>0 && <span>Shared claim</span>}
    </span>
    <span className="identity-reference">File <bdi>{fileRef}</bdi></span>
    {day ? <span>Crash <time dateTime={day}>{prettyCrash(day)}</time></span>
      : <span className="identity-unknown">Crash date unknown</span>}
    {claim ? <span>Claim <bdi>{claim}</bdi></span> : <span className="identity-unknown">Claim number unknown</span>}
  </span>;
}
