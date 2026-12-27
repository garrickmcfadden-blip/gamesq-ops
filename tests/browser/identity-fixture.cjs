'use strict';
const {scenario}=require('./file-review.cjs');

// Deliberately identical titles. One crash shares a claim across two people.
// Closed and archived files are comparisons only, never active review targets.
function sharedFiles(){
  const seed=scenario();
  const {db,uid}=seed;
  const ids={first:uid(10),other:uid(4),family:uid(3),archive:uid(14),closed:uid(13)};
  const edit=(id,name,date,number)=>{
    const file=db.matters.find(row=>row.id===id);
    file.client_name=name;
    file.title='Rear-end collision';
    file.claim_number=number;
    file.incident_date=date;
    for(const contact of db.contacts.filter(c=>c.matter_id===id && c.role==='client')) {
      contact.name=name;
      contact.email='demo'+id.slice(-3)+'@example.invalid';
    }
  };
  edit(ids.first,'Jordan Ellis','2026-11-03','AZ-4410');
  edit(ids.other,'Jordan Ellis','2027-01-19','AZ-4404');
  edit(ids.family,'Morgan Ellis','2026-11-03','AZ 4410');
  edit(ids.archive,'Jordan Ellis','2024-06-16','AZ-0987');
  edit(ids.closed,'Casey Ellis','2026-11-03','AZ4410');
  return {...seed,ids};
}
module.exports={sharedFiles};
