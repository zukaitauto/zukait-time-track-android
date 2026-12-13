// Each command reads its inputs and revision from the same MVCC snapshot.
export const materialWorkshopFields = {
  nil: ['jobs', 'consumables', 'paintPurchasing', 'pendingMaterialNil', 'pendingMaterialNilAudit'],
  actual: ['jobs', 'consumables'],
  paintOrder: ['jobs', 'paintPurchasing', 'pendingMaterialNil', 'assign', 'users'],
  priceReview: ['consumables'],
  priceCommit: ['consumables', 'users', 'sessions', 'assign', 'jobs']
};

export async function readMaterialWorkshop(admin, fields) {
  const columns = ['revision', ...fields.map(key => key+':data->'+key)].join(',');
  const {data, error} = await admin.from('workshop_state').select(columns).eq('id','main').single();
  if (error || !data || data.revision==null || !Number.isSafeInteger(Number(data.revision)) || Number(data.revision)<0) {
    return {data:null, error:error || new Error('workshop_state_unavailable')};
  }
  return {
    data:{revision:data.revision, data:Object.fromEntries(fields.map(key=>[key,data[key]]))},
    error:null
  };
}
