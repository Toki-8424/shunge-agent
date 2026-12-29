'use strict';
const {THEMES}=require('./document');
const repeat=(count,fn)=>Array.from({length:count},(_,i)=>fn(i)).join('');
// Artwork is intrinsic SVG geometry only. Palette is validated by document.validate.
function artwork(theme,palette){
  const [paper,ink,hot,mid,sun]=[...palette,...THEMES[theme].slice(palette.length)];
  const star=(x,y,r,fill)=>`<path fill="${fill}" transform="translate(${x} ${y}) scale(${r/10})" d="M0 -10 Q1 -1 10 0 Q1 1 0 10 Q-1 1 -10 0 Q-1 -1 0 -10Z"/>`;
  const bird=(x,y,s)=>`<path transform="translate(${x} ${y}) scale(${s})" d="M-36 -10Q-12 -13 0 4 Q18 -17 38 -19 Q12 -7 0 15 Q-14 1 -36 -10Z" fill="${ink}"/>`;
  let body='';
  if(theme==='orbit'){
    const dots=repeat(115,i=>`<circle cx="${i*71.3%1080}" cy="${(i*i*89+150)%616}" r="${1+(i%4)/2}" opacity="${.15+i%5*.13}" fill="${sun}"/>`);
    body=`<defs>
      <linearGradient id="halo" x1="0" y1="0" x2=".6" y2="1"><stop stop-color="${sun}"/><stop offset=".42" stop-color="${mid}"/><stop offset="1" stop-color="${paper}"/></linearGradient>
      <linearGradient id="planet" x2="1" y2="0.6"><stop stop-color="${hot}"/><stop offset="1" stop-color="${mid}"/></linearGradient>
      <clipPath id="disc"><circle cx="613" cy="295" r="234"/></clipPath>
    </defs>${dots}
    <g fill="none" stroke="${mid}" stroke-width="1.5" opacity=".55">${repeat(7,i=>`<ellipse cx="616" cy="306" rx="${340+45*i}" ry="${250+22*i}" transform="rotate(-23 616 306)"/>`)}</g>
    <circle cx="613" cy="295" r="234" fill="url(#halo)"/>
    <g clip-path="url(#disc)" stroke="${paper}" stroke-width="2" opacity=".54" fill="none" transform="rotate(-24 613 295)">${repeat(25,i=>`<ellipse cx="613" cy="${-5+23*i}" rx="304" ry="80"/>`)}</g>
    <path d="M369 213C-204 598 287 646 871 282C1108 134 1101 -23 892 37" stroke="${hot}" fill="none" stroke-width="6"/>
    <circle cx="307" cy="476" r="55" fill="url(#planet)"/>
    <circle cx="893" cy="267" r="17" fill="${hot}"/>
    ${star(253,134,24,ink)}${star(81,263,15,hot)}${star(820,403,28,ink)}${star(892,466,13,hot)}
    <g transform="translate(146 378) rotate(-30)"><path d="M-108 -46L82 0L-108 43L-55 0Z" fill="${ink}"/><path d="M-55 0H82L-108 43Z" fill="${sun}"/><path d="M-55 0L-85 22L82 0Z" fill="${mid}"/></g>
    <path d="M0 587Q120 499 323 550T693 521T1080 510V620H0Z" fill="${paper}"/>
    <g fill="none" stroke="${mid}" opacity=".94" stroke-width="2">${repeat(13,i=>`<path transform="translate(0 ${i*9})" d="M-60 590 Q160 440 414 541 T770 525 T1160 534"/>`)}</g>`;
  } else if(theme==='garden'){
    const flower=(x,y,size,c)=>`<g transform="translate(${x} ${y}) scale(${size})">${repeat(8,i=>`<ellipse cy="-25" rx="14" ry="23" fill="${c}" transform="rotate(${45*i})"/>`)}<circle r="15" fill="${ink}"/></g>`;
    const sprig=(x,y,size,rot,c)=>`<g transform="translate(${x} ${y}) rotate(${rot}) scale(${size})"><path d="M0 0Q-30 -145 0 -287" stroke="${c}" stroke-width="7" fill="none"/>${repeat(5,i=>`<g transform="translate(${-i*2} ${-40-i*47}) scale(${1-.09*i})"><path d="M0 0Q-74 -2 -84 -74Q-19 -66 0 0M0 -16Q85 -31 83 -96Q16 -81 0 -16" fill="${c}"/></g>`)}</g>`;
    body=`<circle cx="542" cy="269" r="230" fill="${sun}"/>
      ${repeat(17,i=>`<path d="M538 6L545 6L542 -34Z" fill="${hot}" transform="rotate(${i*12-95} 542 269)"/>`)}
      ${bird(542,175,1.1)}${bird(674,132,.63)}${bird(418,144,.65)}
      <path d="M0 284Q245 171 415 323T703 285T1080 223V620H0Z" fill="${mid}"/>
      <path d="M0 232Q193 290 313 376T748 326T1080 279V620H0Z" fill="${ink}"/>
      ${sprig(89,559,1.8,13,sun)}${sprig(963,550,1.63,-18,mid)}${sprig(196,583,.91,10,hot)}
      ${flower(86,301,.71,hot)}${flower(1008,196,1.2,hot)}${flower(927,392,.86,sun)}
      <path d="M153 339L519 408L913 348L900 572Q735 530 541 607Q387 531 168 569Z" fill="${hot}"/>
      <path d="M178 311Q412 269 541 385Q662 276 892 309L871 539Q694 490 541 589Q380 487 197 540Z" fill="${paper}"/>
      <path d="M541 385Q662 276 892 309L871 539Q694 490 541 589Z" fill="${sun}" opacity=".6"/>
      <g stroke="${mid}" stroke-width="4" fill="none">${repeat(6,i=>`<path transform="translate(0 ${i*24})" d="M240 355Q387 327 499 409M588 409Q701 324 825 355"/>`)}</g>
      <path d="M536 579L541 380L546 579Z" fill="${hot}"/>${flower(295,255,.66,hot)}${flower(815,209,.55,paper)}`;
  } else {
    const windows=(count,x,y,delta,w,h,c)=>repeat(count,i=>`<path d="M${x+i*delta} ${y}v-${h}a${w/2} ${w/2} 0 0 1 ${w} 0v${h}Z" fill="${c}"/>`);
    const tree=(x,y,s,c)=>`<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 -270Q-112 -46 0 -45Q117 -45 0 -270" fill="${c}"/><path d="M0 0V-167M0 -80L-23 -119M0 -119L14 -143" stroke="${ink}" fill="none" stroke-width="5"/></g>`;
    body=`<circle cx="767" cy="245" r="209" fill="${hot}"/>
    <g stroke="${paper}" stroke-width="3" opacity=".66">${repeat(9,i=>`<path d="M570 ${285+i*12}H982"/>`)}</g>
    <path d="M0 259L265 121L485 285L660 212L1029 307L1080 246V620H0Z" fill="${mid}" opacity=".25"/>
    ${bird(225,96,.92)}${bird(155,151,.61)}${bird(304,134,.54)}
    <path d="M0 387L256 300L417 333V529H0ZM712 350L1080 292V540H712Z" fill="${mid}"/>
    <path d="M87 520V361H995V520Z" fill="${sun}"/>
    ${windows(14,111,511,63,32,94,ink)}
    <path d="M274 530V294L527 147L801 294V530" fill="${paper}"/>
    <path d="M527 147L801 294V530H527Z" fill="${sun}"/>
    <path d="M231 317L528 136L835 317H231Z" fill="${ink}"/>
    <path d="M308 294L528 168L756 294Z" fill="${hot}"/>
    <circle cx="528" cy="239" r="33" fill="${paper}"/><path d="M528 216V239L547 248" fill="none" stroke="${ink}" stroke-width="5"/>
    <path d="M284 350H780" stroke="${hot}" stroke-width="12"/>
    ${windows(5,303,523,94,66,111,ink)}
    <path d="M520 388H528V521H520Z" fill="${mid}"/>
    ${tree(154,548,1.41,mid)}${tree(228,532,.87,hot)}${tree(936,533,1.38,mid)}${tree(1003,536,.78,sun)}
    <path d="M0 499Q181 544 521 515Q777 539 1080 502V620H0Z" fill="${ink}"/>
    <path d="M479 517H583L732 620H294Z" fill="${paper}"/>
    ${repeat(6,i=>`<path d="M${466-i*23} ${526+i*14}H${600+i*23}" stroke="${hot}" stroke-width="${3+i}"/>`)}
    <path d="M0 564Q160 550 340 620H0ZM1080 552Q941 554 778 620H1080Z" fill="${mid}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 620" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
}
module.exports={artwork};
