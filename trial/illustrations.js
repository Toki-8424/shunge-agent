'use strict';

// Each subject uses the same local 1080 × 740 artboard. Only trusted theme colours reach SVG markup.
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
function subjectOf(input) {
  const words=[input?.title,input?.topic,input?.subtitle].filter(s=>typeof s==='string').join(' ');
  if (/机器人|机械臂|编程|人工智能|创客|科技|实验室|科创|STEAM|STEM/i.test(words)) return 'robot';
  if (/亲子|开放日|游园|家校|家庭|校园参观|体验日/.test(words)) return 'family';
  if (/小升初|幼升小|升学|报名|招生|入学|择校|初升高|志愿填报/.test(words)) return 'admission';
  return 'general';
}

function admission({main,deep,pop,soft}) {
  return `<g stroke-linejoin="round">
    <path fill="${soft}" d="M-30 690V463H213V364H431V256H652V144H884V42H1120V740H-30Z"/>
    <path fill="${main}" opacity=".18" d="M0 531H234V426H454V321H674V212H894V103H1080V740H0Z"/>
    <path fill="none" stroke="${main}" stroke-width="5" stroke-dasharray="11 14" d="M-20 409C305 442 90 120 307 161S637 351 850 91"/>
    <g transform="translate(790 53) rotate(-9)"><path fill="${main}" d="M0 49L232 0L101 166L80 84Z"/><path fill="#fff" d="M232 0L80 84L61 72Z"/><path fill="${deep}" d="M80 84L52 142L101 166Z"/></g>
    <g transform="rotate(9 660 346)"><rect x="375" y="107" width="427" height="526" rx="43" fill="${deep}"/>
    <rect x="357" y="90" width="427" height="526" rx="43" fill="${main}"/><rect x="385" y="120" width="371" height="462" rx="21" fill="#fff"/>
    <rect x="470" y="68" width="193" height="84" rx="24" fill="${deep}"/><rect x="518" y="91" width="100" height="14" rx="7" fill="${soft}"/>
    ${repeat(3,i=>`<g transform="translate(429 ${211+i*111})"><rect width="62" height="62" rx="14" fill="${soft}"/><path d="M12 30L28 47L60 6" fill="none" stroke="${main}" stroke-width="12" stroke-linecap="round"/><rect x="94" y="7" width="175" height="15" rx="7" fill="${deep}"/><rect x="94" y="40" width="${145-i*26}" height="10" rx="5" fill="${main}" opacity=".5"/></g>`)}</g>
    <g transform="translate(90 386) rotate(-10)"><path fill="${deep}" d="M73 84V213Q207 309 351 213V84Z"/><path fill="${main}" d="M0 99L204 0L427 98L207 191Z" stroke="#fff" stroke-width="6"/>
    <path fill="none" stroke="${pop}" stroke-width="10" d="M207 96L37 126V242"/><circle cx="207" cy="96" r="14" fill="${pop}"/><path fill="${pop}" d="M37 219Q5 236 14 301H64Q69 240 37 219Z"/></g>
    <g transform="translate(960 279) rotate(34)"><rect x="-33" width="66" height="333" rx="16" fill="${pop}"/><path fill="#fff" opacity=".52" d="M-23 64H-9V333H-23Z"/><path fill="${deep}" d="M-33 40H33V63H-33ZM-33 331H33L0 421Z"/><path fill="#ffe8c5" d="M-33 331H33L12 389H-12Z"/></g>
    </g>`;
}

function family({main,deep,pop,soft}) {
  const trees=[[90,398,1.2],[222,418,.8],[945,349,1.4],[821,432,.72]];
  return `<circle cx="541" cy="377" r="365" fill="${pop}"/><circle cx="541" cy="377" r="336" fill="#fff" opacity=".22"/>
    <g fill="#fff" opacity=".92"><path d="M28 158Q38 111 95 112C126 5 262 27 260 114Q351 113 360 158Z"/><path d="M694 192Q698 152 771 144C796 60 917 71 922 147Q981 151 1005 192Z"/></g>
    <path fill="${soft}" d="M0 296Q199 198 402 355Q714 181 1080 305V712H0Z"/>
    <path fill="#fff9eb" d="M274 427V244H469V182H650V244H794V427Z"/>
    <path fill="${main}" d="M248 252L292 218H454L549 126L655 218H773L821 252ZM550 131V46L641 70L559 100V131Z"/>
    <circle fill="#fff9eb" cx="551" cy="215" r="31"/><path fill="none" stroke="${deep}" stroke-width="6" d="M551 192V215L567 220"/>
    <g fill="${deep}" opacity=".7">${repeat(10,i=>`<rect x="${298+102*(i%5)}" y="${274+Math.floor(i/5)*72}" width="60" height="47" rx="4"/>`)}</g>
    <path fill="#fff9eb" d="M472 427V322A76 76 0 0 1 624 322V427Z"/><path fill="${deep}" d="M491 426V327A57 57 0 0 1 605 327V426Z"/>
    <path fill="${pop}" d="M500 415V331A48 48 0 0 1 596 331V415Z"/><path stroke="${deep}" stroke-width="8" d="M548 283V410M499 330H600"/>
    <path fill="${main}" d="M0 378Q198 438 513 413Q933 379 1080 405V740H0Z"/>
    <path fill="#ffe6b0" d="M469 412H602Q523 491 908 741H156Q419 567 469 412Z"/>
    ${trees.map(([x,y,z])=>`<g transform="translate(${x} ${y}) scale(${z})"><ellipse cy="-37" rx="72" ry="129" fill="${deep}"/><ellipse cx="-17" cy="-76" rx="53" ry="87" fill="${main}"/><path d="M0 99V-83M0 6L-36-34M0-13L31-53" fill="none" stroke="#ffecbe" stroke-width="7" stroke-linecap="round"/></g>`).join('')}
    <g fill="#fff4c4">${repeat(30,i=>`<ellipse cx="${i%2?840+i*7:34+i*8}" cy="${490+(i*83)%226}" rx="7" ry="4"/>`)}</g>
    <ellipse cx="484" cy="686" rx="226" ry="21" fill="${deep}" opacity=".17"/>
    <g stroke-linecap="round" stroke-linejoin="round" fill="none">
      <path d="M390 490L366 652M452 490L462 652" stroke="${deep}" stroke-width="53"/><path d="M353 665H379M449 665H475" stroke="#fff" stroke-width="31"/>
      <path d="M342 349L269 471M484 350L548 454" stroke="#f6ab79" stroke-width="34"/>
      <path d="M320 429L276 409L318 318Q337 289 391 289H452Q499 289 534 384L489 409L493 521Q415 544 332 514L347 389Z" fill="#fff8df"/>
      <circle cx="413" cy="236" r="71" fill="#f5aa76"/><path fill="#382735" d="M332 300Q317 210 348 177C410 119 510 163 488 239Q442 232 418 193Q433 247 383 277L376 317Z"/>
      <path d="M618 542L610 664M665 542L677 662" stroke="${deep}" stroke-width="35"/><path d="M601 672H619M668 672H686" stroke="#fff" stroke-width="24"/>
      <path d="M589 489L548 454M699 479L748 400" stroke="#f7a575" stroke-width="28"/>
      <path fill="${pop}" stroke="${deep}" stroke-width="5" d="M562 469L589 440Q628 416 680 430L722 448L711 489L695 486L705 577H575L590 497Z"/>
      <circle cx="640" cy="378" r="60" fill="#f4a476"/><path fill="#382735" d="M584 395C531 294 723 289 699 377Q665 372 651 350Q611 403 584 395Z"/>
      <path fill="${main}" stroke="#fff" stroke-width="5" d="M570 365Q571 298 634 296Q687 293 704 346L755 369Z"/>
      <rect x="580" y="440" width="91" height="114" rx="30" fill="${main}" stroke="#fff" stroke-width="6"/><rect x="595" y="495" width="60" height="42" rx="10" fill="${deep}"/>
    </g>`;
}

function robot({main,deep,pop,soft}) {
  return `<g stroke="${main}" fill="none" opacity=".48">
    ${repeat(14,i=>`<path d="M${i*88-50} 0V740M0 ${i*57}H1080"/>`)}
    <circle cx="525" cy="354" r="327" stroke-width="3"/><circle cx="525" cy="354" r="300" stroke-width="16" stroke-dasharray="3 19"/>
    ${repeat(6,i=>`<path d="M0 ${116+i*17}H${139+i*10}l135 135H820l123 123H1080" stroke-width="3"/>`)}</g>
    <g fill="${pop}">${repeat(16,i=>`<circle cx="${51+(i*199)%997}" cy="${26+(i*87)%666}" r="${i%3+3}"/>`)}</g>
    <g transform="translate(540 641)"><ellipse rx="410" ry="75" fill="${deep}"/><ellipse rx="372" ry="57" fill="none" stroke="${main}" stroke-width="7"/><ellipse rx="284" ry="35" fill="${main}" opacity=".32"/></g>
    <g stroke-linecap="round" stroke-linejoin="round">
    <path d="M438 389L306 504L161 398M638 391L776 426L880 264" fill="none" stroke="${deep}" stroke-width="95"/>
    <path d="M438 389L306 504L161 398M638 391L776 426L880 264" fill="none" stroke="${soft}" stroke-width="61"/>
    <g fill="${main}" stroke="${deep}" stroke-width="14"><circle cx="306" cy="504" r="48"/><circle cx="776" cy="426" r="48"/></g>
    <path d="M99 323L96 384L158 414L216 382L207 322M824 151L805 222L878 269L948 205L919 151" fill="none" stroke="${main}" stroke-width="32"/>
    <path d="M421 462V592L654 602V456Z" fill="${main}"/>
    <rect x="374" y="340" width="322" height="254" rx="90" fill="#fff" stroke="${main}" stroke-width="10"/>
    <rect x="438" y="422" width="195" height="109" rx="29" fill="${deep}"/>
    <path d="M493 453L463 477L493 501M577 453L607 477L577 501M550 448L521 506" fill="none" stroke="${pop}" stroke-width="10"/>
    <path d="M519 131V56" stroke="${main}" stroke-width="13"/><circle cx="519" cy="46" r="23" fill="${pop}"/>
    <g transform="rotate(-6 529 241)"><rect x="266" y="177" width="511" height="135" rx="46" fill="${main}"/><rect x="302" y="99" width="440" height="284" rx="104" fill="${soft}" stroke="${main}" stroke-width="8"/>
    <rect x="309" y="103" width="417" height="249" rx="95" fill="#fff"/><rect x="339" y="132" width="364" height="203" rx="82" fill="${deep}"/>
    <g fill="${pop}"><rect x="410" y="190" width="44" height="76" rx="22"/><rect x="587" y="190" width="44" height="76" rx="22"/></g>
    <path d="M494 266Q520 291 548 266" stroke="#fff" stroke-width="10" fill="none"/></g>
    <g transform="translate(865 120) rotate(21)"><rect x="-52" y="-52" width="104" height="104" rx="10" fill="${deep}" stroke="${main}" stroke-width="7"/><rect x="-26" y="-26" width="52" height="52" rx="5" fill="${pop}"/>${repeat(4,i=>`<path transform="rotate(${90*i})" d="M-30-54V-70M-10-54V-70M10-54V-70M30-54V-70" stroke="${main}" stroke-width="7"/>`)}</g>
    <g transform="translate(151 266) rotate(-20)"><path d="M-22-62V-2L-63 60Q-64 76-49 76H49Q64 76 63 60L22-2V-62M-30-62H30" stroke="${main}" fill="none" stroke-width="10"/><path d="M-21 18H21L48 63H-48Z" fill="${pop}"/><circle cy="-18" r="9" fill="${pop}"/></g></g>`;
}

function illustration(subject,style,palette,placement) {
  const [main,deep,soft,pop]=palette||{
    A:['#007BFF','#073367','#cbe6ff','#ffbe46'],
    B:['#228470','#134f4b','#a5d9b4','#ffb640'],
    C:['#9180ff','#201548','#d1c8ff','#66f7df']
  }[style];
  const draw={admission,family,robot}[subject];
  const {scale,offset,rise}=placement;
  const inset=style==='B'?40:0;
  const radius={A:0,B:90,C:24}[style];
  return `<defs><clipPath id="scene-${style}"><rect x="${inset}" y="0" width="${1080-inset*2}" height="740" rx="${radius}"/></clipPath></defs>
    <g transform="translate(0 615)" clip-path="url(#scene-${style})" data-subject="${subject}">
    <rect width="1080" height="740" fill="${main}" opacity=".09"/>
    <g transform="translate(${540+offset} ${370+rise}) scale(${scale}) translate(-540 -370)">${draw({main,deep,soft,pop})}</g></g>`;
}
module.exports={subjectOf,illustration};
