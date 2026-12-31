'use strict';
const {create,validate,patch}=require('./document');
const {render}=require('./render');
const {review,diff}=require('./qa');
const {bundle,reopen,animate,editableSvg}=require('./export');
const {guidance}=require('./vector');
const {applyStyle,reviewStyle}=require('./style');
module.exports={create,validate,patch,render,review,diff,bundle,reopen,animate,editableSvg,guidance,applyStyle,reviewStyle};
