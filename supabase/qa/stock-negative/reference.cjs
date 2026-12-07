'use strict';
// Isolated reference arithmetic for V441. Not wired into production.
// Quantity is signed; inventory value represents positive on-hand stock only.
// Shortage cost is an explicit separate output, never an automatic JC repricing.
function number(n,name){if(typeof n!=='number'||!Number.isFinite(n))throw Error('INVALID_'+name);return n;}
function positive(n,name){if(number(n,name)<=0)throw Error('INVALID_'+name);return n;}
function validate(s){number(s.physical,'PHYSICAL');number(s.reserved,'RESERVED');number(s.value,'VALUE');if(s.reserved<0||s.value<0||(s.physical<=0&&s.value!==0))throw Error('INVALID_BALANCE');}
function balance(s){validate(s);return {...s,available:s.physical-s.reserved,averageCost:s.physical>0?s.value/s.physical:null};}
function reserve(s,delta){validate(s);number(delta,'DELTA');return balance({...s,reserved:s.reserved+delta});}
function consume(s,quantity,released=0){validate(s);positive(quantity,'QUANTITY');number(released,'RELEASED');if(released<0||released>s.reserved)throw Error('INVALID_RELEASE');const covered=Math.min(quantity,Math.max(0,s.physical));const inventoryCost=s.physical>0?s.value*(covered/s.physical):0;return {balance:balance({...s,physical:s.physical-quantity,reserved:s.reserved-released,value:s.physical<=quantity?0:s.value-inventoryCost}),inventoryCost,unpricedQuantity:quantity-covered};}
function receive(s,quantity,totalCost){validate(s);positive(quantity,'QUANTITY');positive(totalCost,'COST');const settled=Math.min(quantity,Math.max(0,-s.physical));const shortageCost=totalCost*(settled/quantity);return {balance:balance({...s,physical:s.physical+quantity,value:s.value+(totalCost-shortageCost)}),settledQuantity:settled,shortageCost};}
module.exports={balance,reserve,consume,receive};
