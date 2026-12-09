// Candidate change-set contract. No database authority is activated here.
const mutable=new Set(['assign','sessions']);
const appendOnly=new Set(['additionalActions','suggestedEdits','cancelledAssignments','corrections','reopenLogs']);
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
export function timeRecordChanges(previous,next){
  if(!previous||!next||typeof previous!=='object'||typeof next!=='object'||Array.isArray(previous)||Array.isArray(next))throw Error('time_records_invalid');
  const changes=[];
  for(const section of new Set([...Object.keys(previous),...Object.keys(next)])){
    if(equal(previous[section],next[section]))continue;
    if(!mutable.has(section)&&!appendOnly.has(section))throw Error('time_section_unsupported:'+section);
    const index=rows=>{
      if(!Array.isArray(rows))throw Error('time_records_invalid');
      const map=new Map();
      for(const row of rows){
        if(!row||typeof row.id!=='string'||!row.id||map.has(row.id))throw Error('time_record_identity_invalid');
        map.set(row.id,row);
      }
      return map;
    };
    const before=index(previous[section]??(appendOnly.has(section)?[]:null)),after=index(next[section]);
    for(const id of new Set([...before.keys(),...after.keys()])){
      const expected=before.get(id)??null,value=after.get(id)??null;
      if(equal(expected,value))continue;
      if(appendOnly.has(section)&&expected!==null)throw Error('time_audit_immutable');
      if(value===null)throw Error('time_record_deletion_unsupported');
      changes.push({section,id,expected,value});
    }
  }
  return changes;
}
