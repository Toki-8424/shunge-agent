'use strict';
const dns = require('node:dns');
const https = require('node:https');
const {isIPv4, BlockList} = require('node:net');
const sites = [
  ['https://www.sucai999.com', 'https://globalimg.sucai999.com'],
];
const blocked = new BlockList();
for (const [subnet,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]]) blocked.addSubnet(subnet,bits);
const publicIP = ip => isIPv4(ip) && !blocked.check(ip);
function lookup(host, options, callback) {
  dns.lookup(host,{family:4,all:true},(err, rows)=>{
    const ip = rows?.find(row=>publicIP(row.address));
    if (err || !ip) return callback(Error('dns'));
    callback(null,ip.address,4);
  });
}
const paths = [
  /^\/(?:searchlist\/[a-z0-9]{2,120}|sucai\/\d{1,12})\.html$/,
  /^\/preimg\/[\da-f]{6}\/\d+\/[\da-f]{6}\/[\da-f]{1,4}\/[\da-f]+\.(?:jpe?g|png|webp)\?x-oss-process=image\/resize,w_\d{2,3}(?:\/(?:format,webp|crop,x_\d+,y_\d+,w_\d+,h_\d+))*$/i,
];
function valid(url, image) {
  if(typeof url!=='string' || url.length>512) return false;
  const i=sites.flat().findIndex(origin=>url.startsWith(origin+'/'));
  return i>=0 && i%2===Number(image) && paths[i].test(url.slice(sites.flat()[i].length));
}
function load(url,image,signal) {
  if (!valid(url,image)) throw Error('destination');
  const max=image?2*1024*1024:1024*1024;
  const type=image?/^image\/(?:jpe?g|png|webp)(?:;|$)/i:/^text\/html(?:;|$)/i;
  return new Promise((resolve,reject)=>{
    const req=https.get(url,{agent:false,family:4,lookup,signal:AbortSignal.any([signal,AbortSignal.timeout(5500)]),
      headers:{'User-Agent':'ShungeDesignPreview/1.0','Accept-Encoding':'identity'}},res=>{
      const chunks=[];
      let size=0;
      res.on('error',reject);
      res.on('aborted',()=>reject(Error('connection')));
      if(res.statusCode!==200 || !type.test(res.headers['content-type']) || Number(res.headers['content-length'])>max){
        res.destroy();reject(Error('response'));return;
      }
      res.on('data',chunk=>{
        size+=chunk.length;
        if(size>max) res.destroy(Error('size'));
        else chunks.push(chunk);
      });
      res.on('end',()=>res.complete && size<=max ? resolve(Buffer.concat(chunks)) : reject(Error('body')));
    });
    req.on('error',reject);
  });
}
module.exports={sites,publicIP,valid,load};
