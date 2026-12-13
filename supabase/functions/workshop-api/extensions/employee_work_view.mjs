// Read-only projection. Never use this response as a workshop save baseline.
export function employeeWorkView(raw,user){
 if(user?.role!=='Employee'||!user.id)throw Error('employee_view_forbidden');
 if(!raw||!['assign','sessions','jobs'].every(k=>Array.isArray(raw[k])))throw Error('employee_view_invalid_state');
 const id=String(user.id);
 const pick=(row,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
 const own=rows=>rows.filter(x=>x&&String(x.emp)===id);
 const assignments=own(raw.assign),sessions=own(raw.sessions);
 const jobs=new Set([...assignments,...sessions].map(x=>String(x.job)));
 return {scope:'employee-work-view-v1',assignments:assignments.map(x=>pick(x,['id','emp','job','suggested','completed','cancelled','repeat','rework','createdAt','assignedAt','completedAt','idealRegistration','idealCard','status'])),sessions:sessions.map(x=>pick(x,['id','emp','job','assignmentId','start','end','cancelled','repeat','rework','finished','paused','status'])),jobs:raw.jobs.filter(x=>x&&jobs.has(String(x.no))).map(x=>pick(x,['no','vehicle','make','model','reg','status','delivered','cancelled','archived','deleted','workDescription']))};
}
