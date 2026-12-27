const {test}=require('node:test');
const assert=require('node:assert/strict');
const {
  identityName, identityClaim, identityIndex, identityPeers, identityLabel, prettyCrash,
}=require('../lib/file-identity.ts');

const id=n=>'a74d2100-bbef-4567-a800-'+String(n).padStart(12,'0');
const file=(n,fields={})=>Object.freeze({
  id:id(n), client:'Morgan Smith', title:'Morning crash', claimNumber:'AA-01',
  incidentDate:'2027-02-03', status:'Active', archived:false, ...fields,
});

test('shared claim and repeated names count distinct files without inferring a duplicate',()=>{
  const rows=Object.freeze([
    file(1),
    file(2,{claimNumber:' aa 01 ',status:'Closed'}),
    file(3,{incidentDate:'2026-02-03',claimNumber:'AA-1'}),
    file(4,{client:'Jamie Smith'}),
    file(5,{claimNumber:'AA-02',incidentDate:'',archived:true}),
    file(6,{client:'Another Smith',claimNumber:'AA-001'}),
    file(7,{client:'Morgan Smith Jr.',claimNumber:'AA-010'}),
  ]);
  const before=structuredClone(rows);
  const index=identityIndex(rows);
  const a=index.get(id(1));
  assert.deepEqual([a.byName,a.byClaim,a.overlap,a.openOverlap],[3,2,4,2]);
  assert.deepEqual(identityPeers(index,id(1)).map(p=>[p.matter.id,p.byName,p.byClaim,p.crash,p.open]),[
    [id(2),true,true,'same',false],
    [id(4),false,true,'same',true],
    [id(3),true,false,'different',true],
    [id(5),true,false,'unknown',false],
  ]);
  assert.equal(index.get(id(2)).openOverlap,3);
  assert.equal(index.get(id(6)).overlap,0);
  assert.deepEqual(identityPeers(index,id(9)),[]);
  assert.deepEqual(rows,before);
});

test('Unicode intake rules preserve word boundaries, spelling and leading zeroes',()=>{
  const rows=[
    file(1,{client:'  ZOE\u0308   O’Neill  ',claimNumber:'Ｂ-２５'}),
    file(2,{client:"Zoë O'Neill",claimNumber:'b25'}),
    file(3,{client:"Zoe O'Neill",claimNumber:'B-025'}),
    file(4,{client:"ZoëO'Neill",claimNumber:'B-250'}),
  ];
  const index=identityIndex(rows);
  assert.deepEqual(identityPeers(index,id(1)).map(p=>[p.matter.id,p.byName,p.byClaim]),[[id(2),true,true]]);
  assert.equal(identityClaim(rows[0].claimNumber),'Ｂ-２５');
  assert.equal(identityName('Na'),'Na');
  assert.equal(identityName("  Zoë O'Neill  "),"Zoë O'Neill");
});

test('missing and placeholder fields cannot create false peer groups',()=>{
  const labels=[undefined,null,'','---',' N/A ','Unknown','T.B.D.','Pending','Not provided','Not Available','TBA'];
  const rows=labels.flatMap((label,i)=>[0,1].map(j=>file(i*2+j,{client:label,claimNumber:label,incidentDate:'2027-02-29'})));
  const index=identityIndex(rows);
  assert.equal(index.size,rows.length);
  for (const item of index.values()) {
    assert.deepEqual(item.missing,['client name','crash date','claim number']);
    assert.deepEqual([item.byName,item.byClaim,item.overlap,item.openOverlap],[0,0,0,0]);
    assert.deepEqual(identityPeers(index,item.matter.id),[]);
  }
  assert.equal(identityClaim('Pending-0953'),'Pending-0953');
});

test('comparison uses the day as recorded, validates real dates and handles absent evidence',()=>{
  const values=['2024-02-29','2024-02-29T23:30:00-07:00','2024-03-01T01:00:00+08:00','2023-02-29','2024-02-29junk','0000-00-00',''];
  const index=identityIndex(values.map((incidentDate,i)=>file(i+1,{incidentDate})));
  assert.equal(prettyCrash(values[1]),'Feb 29, 2024');
  assert.equal(prettyCrash(values[2]),'Mar 1, 2024');
  assert.equal(prettyCrash(values[3]),'Date unknown');
  assert.equal(prettyCrash(), 'Date unknown');
  assert.deepEqual(identityPeers(index,id(1)).map(p=>p.crash),['same','different','unknown','unknown','unknown','unknown']);
  assert(identityPeers(index,id(4)).every(p=>p.crash==='unknown'));
});

test('the local suffix guide extends only for collisions and uses neutral bounded labels on a twelve-digit tie',()=>{
  const rows=[file(1),file(1000001),file(2),file(3),
    file(3,{id:id(3).replace('a74d','ffff')}),
    file(1000003),file(1000003,{id:id(1000003).replace('a74d','ffff')})];
  const a=identityIndex(rows),b=identityIndex([...rows].reverse());
  const refs=rows.map(m=>a.get(m.id).fileRef);
  assert.equal(new Set(refs).size,rows.length);
  assert.deepEqual(refs.slice(0,3),['00000001','01000001','000002']);
  for(const row of rows){
    const check=a.get(row.id);
    assert.equal(check.fileRef,b.get(row.id).fileRef);
    assert(check.fileRef.length<=12);
    const label=identityLabel(row,check);
    assert(label.includes('Morgan Smith · Feb 3, 2027 · Claim AA-01 · File '+check.fileRef));
    assert(!label.includes(row.id));
    assert(label.endsWith('Morning crash'));
  }
  assert(!identityLabel(rows[0],a.get(rows[1].id)).includes('File '));
});

test('missing or repeated IDs never add peers and overlap counts equal the explicit comparisons',()=>{
  const rows=Array.from({length:80},(_,i)=>file(i,{client:i%7 ? 'Name '+i%6 : '', claimNumber:i%5 ? 'A-'+i%12 : '',
    archived:i%10===0, status:['Active','active','File Closed','declined','Archived'][i%5]}));
  const index=identityIndex([...rows,rows[2],file(87,{id:' '})]);
  assert.equal(index.size,rows.length);
  for (const [key,entry] of index){
    const peers=identityPeers(index,key);
    assert.equal(entry.overlap,peers.length);
    assert.equal(entry.openOverlap,peers.filter(p=>p.open).length);
    assert.equal(entry.byName,peers.filter(p=>p.byName).length);
    assert.equal(entry.byClaim,peers.filter(p=>p.byClaim).length);
    assert(!peers.some(p=>p.matter.id===key));
  }
});

test('a large same-name cohort needs only counts in the directory',()=>{
  const index=identityIndex(Array.from({length:3000},(_,i)=>file(i,{claimNumber:'Z-'+i})));
  assert.equal(index.size,3000);
  assert.equal(index.get(id(1)).overlap,2999);
  assert.equal(index.get(id(1)).byClaim,0);
});
