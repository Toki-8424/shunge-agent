'use strict';
// Synthetic model response for offline tests only.
function review(messages,override={}){
 const {draftId}=JSON.parse(messages.findLast(m=>m.role==='tool').content);
 const args={draftId,scores:{idea:23,impact:19,composition:14,typography:14,detail:9,brand:9,reach:5},
  observation:'左上深蓝标题先于右下的日期进入视线',weakness:'底部日期旁边的留白略窄',fatal:false,decision:'select',...override};
 return {calls:[{id:'review'+draftId,function:{name:'review_draft',arguments:JSON.stringify(args)}}],text:'',actual:0};
}
module.exports={review};
