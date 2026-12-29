'use strict';
// A separate, durable, encrypted high-water mark. The independent mount must not be
// rolled back alongside PostgreSQL. PostgreSQL's tenant advisory lock serializes writes.
const fs=require('node:fs');
const path=require('node:path');
const { randomUUID }=require('node:crypto');
module.exports=function guards({root,keys,encode,error,digest}) {
  if(!root)return null;
  if(!path.isAbsolute(root))error('UNSAFE_GUARDS');
  fs.mkdirSync(root,{mode:0o700,recursive:true});
  const meta=fs.lstatSync(root);
  if(!meta.isDirectory()||meta.uid!==process.getuid()||(meta.mode&0o077))error('UNSAFE_GUARDS');
  const name=c=>path.join(root,digest(encode([c.tenant,c.space]))+'.guard');
  const aad=c=>['authority',c.tenant,c.space];
  const checkDir=()=>{const s=fs.lstatSync(root);if(!s.isDirectory()||s.dev!==meta.dev||s.ino!==meta.ino||(s.mode&0o077))error('UNSAFE_GUARDS');};
  const stamp=(dir,rows)=>digest(encode([dir,rows.map(r=>[r.kind,r.id]).sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:1)]));
  return {
    check(ctx,dir,rows){
      checkDir();const file=name(ctx);const stat=fs.lstatSync(file,{throwIfNoEntry:false});
      if(!stat){if(dir||rows.length)error('MISSING_GUARDS');return;}
      if(!stat.isFile()||stat.nlink!==1||(stat.mode&0o077))error('UNSAFE_GUARDS');
      const latest=JSON.parse(keys.open(aad(ctx),fs.readFileSync(file)));
      if(stamp(dir,rows)!==stamp(latest.dir,latest.tombstones))error('STALE_GUARDS');
    },
    write(ctx,dir,rows){
      checkDir();const file=name(ctx),temp=file+'.'+randomUUID();
      const bytes=keys.seal(aad(ctx),encode({dir,tombstones:rows}));
      const fd=fs.openSync(temp,'wx',0o600);
      try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
      fs.renameSync(temp,file);
      const rootFd=fs.openSync(root,'r');try{fs.fsyncSync(rootFd);}finally{fs.closeSync(rootFd);}
    }
  };
};
