// Build explicit compare-and-set changes; never infer deletions from missing sections.
export function timeRecordChanges(previous,next){
  const changes=[];
  for(const section of ['assign','sessions','additionalActions']){
    const index=rows=>{
      if(!Array.isArray(rows))throw Error('time_records_invalid');
      const map=new Map();
      for(const row of rows){
        if(!row||typeof row.id!=='string'||!row.id||map.has(row.id))throw Error('time_record_identity_invalid');
        map.set(row.id,row);
      }
      return map;
    };
    const before=index(previous?.[section]),after=index(next?.[section]);
    for(const id of new Set([...before.keys(),...after.keys()])){
      const expected=before.get(id)??null,value=after.get(id)??null;
      if(JSON.stringify(expected)===JSON.stringify(value))continue;
      if(section==='additionalActions'&&expected!==null)throw Error('time_audit_immutable');
      changes.push({section,id,expected,value});
    }
  }
  return changes;
}
