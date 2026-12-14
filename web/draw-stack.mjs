// Draw the three planes of the Hub illustration in a shared isometric projection.
// Run node web/draw-stack.mjs to regenerate the static, offline SVG.
import { writeFileSync } from 'node:fs';
let seed = 21963;
const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const times = (n,fn) => Array.from({length:n},(_,i)=>fn(i)).join('');
const box = (x,y,w,h,fill,r=0,edge='none',sw=.5) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${edge}" stroke-width="${sw}"/>`;
const sq = (r,fill,c=4,border='none',w=.6)=>box(-r,-r,r*2,r*2,fill,c,border,w);
const line = (d,color,w=.75,attr='') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" ${attr}/>`;
const four = fn=> times(4,i=>`<g transform="rotate(${i*90})">${fn(i)}</g>`);
const use = (id,x=0,y=0)=>`<use href="#${id}" x="${x}" y="${y}"/>`;
const iso = (y,content)=>`<g transform="matrix(1 .505 -1 .505 359 ${y})">${content}</g>`;
const grad = (name,colors,axis='x2="1" y2=".5"')=>`<linearGradient id="${name}" ${axis}>`+
  colors.map((color,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${color}"/>`).join('')+'</linearGradient>';
const metal = ['#8d9db6','#eaf1ff','#bbc8dc','#ffffff','#8d9db4','#e4eeff','#8193ad'];
const bevel=(y,r,t,left,right,top,border)=>{
  const d=r*1.01;
  return `<g transform="translate(359 ${y})">
    <path d="M-${2*r} 0 L0 ${d}v${t}L-${2*r} ${t}z" fill="${left}"/>
    <path d="M${2*r} 0 L0 ${d}v${t}L${2*r} ${t}z" fill="${right}"/>
    ${line('M-'+(r*2)+' '+t+'L0 '+(d+t)+' '+(r*2)+' '+t,border,.85)}
  </g>`+iso(y,sq(r,top,0,border,1));
};
const socket=(y,r,n,height,color)=>times(2,side=>`<g transform="translate(359 ${y}) scale(${side?-1:1} 1)">
<g transform="matrix(1 -.505 0 1 0 ${r*1.01})">`+times(n,i=>{
  const x=6+i*(2*r-10)/n;
  return box(x,1,Math.max(1,(2*r-10)/n*.55),height,color,.3);
})+'</g></g>');
function board(r,accent,ink,glass=false) {
  const trace= four(()=>times(23,i=>{
    const x=-73+i*6.4, len=8+Math.floor(rand()*17), y=r-7-Math.floor(rand()*7), bend=i<12?-5:5;
    return line(`M${x} ${y}v-${len}l${bend} -5v-18`,i%4?ink:accent,i%3?.63:1.1)+
    `<circle cx="${x}" cy="${y}" r="1.4" fill="${accent}"/>`;
  }));
  return sq(r-3,'none',2,ink)+trace+sq(r*.52,glass?'#a0c0ff':'#263a5c',3,ink)+
    four(()=>times(5,i=>{
      const x=-83+i*35,y=r-22-Math.floor(rand()*12);
      return `<g transform="translate(${x} ${y})">`+
        (i%2===0?times(5,j=>use('cap',j*4.2,0)):use('smd'))+'</g>';
    })+use('via',r-14,r-14)+times(16,i=>box(-82+i*10,r-5,5,1.7,ink)))+
    sq(49,'url(#lattice)',3,accent,1.25);
}
function tracks() {
  return four(()=>times(17,i=>{
    const x=(i-8)*11, s=i<8?-1:1, length=Math.floor(rand()*58),turn=16+Math.floor(rand()*45),trail=Math.floor(rand()*67)+18;
    const d=`M${x} 90 v${length+38} l${s*turn} ${turn} v${trail}`;
    return line(d,i%5?'#adc6fe':'#4276ff',i%4?.7:1.3)+
      `<circle cx="${x+s*turn}" cy="${128+length+turn+trail}" r="2.4" fill="#fafcff" stroke="#658cff" stroke-width="1"/>`;
  }));
}
function cap(y,r){
  return socket(y+5,r,47,10,'url(#pins)')+
    bevel(y,r,9,'url(#blueSide)','#082083','url(#blue)','#184bf4')+
    iso(y, sq(r-2,'none',1,'#b4d3ff',1)+four(()=>times(27,i=>box(i*5.25-69,r-9,2,6,'#a9d6ff',.35)))+
      sq(r-11,'none',4,'#9bbfff',.7)+sq(r-15,'#092ad0',4,'#052bbb',1))+
    bevel(y-7,r-16,6,'#0924a1','#061882','url(#face)','#619dff')+
    iso(y-8,sq(r-18,'none',1,'#abceff',.6)+sq(r-20,'url(#fine)',2)+
      `<circle cx="-54" cy="-54" r="2.4" fill="#c9dcff"/>
      <g transform="translate(0 -3)" fill="white">
      <text x="0" y="11" text-anchor="middle" font-family="Arial, sans-serif" font-size="45" letter-spacing="-2.6" font-weight="bold">QNX</text>
      </g>`+times(7,i=>box(30+i*4,51,2.2,5,'#95bfff')));
}
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="540" viewBox="0 0 720 540">
<defs>
${grad('blue',['#4f89ff','#2256f8','#0d33ea','#114ef6'])}
${grad('face',['#599cff','#316bff','#194ef7','#123bea','#0c2db6'],'x2=".8" y2="1"')}
${grad('blueSide',['#1422a4','#184dff','#081b99','#1237f2','#0f37f3'])}
${grad('pins',metal,'x2="1" y2="0"')}
${grad('silver',metal)}
${grad('plate',['#f5f9ff','#d9e5fc','#fbfcff','#c7daff'])}
${grad('ink',['#3b5078','#0b1c3a','#283d68','#13274a'])}
${grad('board',['#ffffff','#ebf2ff','#c4d8ff','#ebf6ff'])}
<radialGradient id="mist"><stop offset=".35" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>
<mask id="fade"><ellipse cx="367" cy="295" rx="375" ry="276" fill="url(#mist)"/></mask>
<pattern id="fine" width="3" height="3" patternUnits="userSpaceOnUse">${line('M0 0V3','#b8dfff',.17)}</pattern>
<pattern id="lattice" width="7" height="7" patternUnits="userSpaceOnUse">${box(0,0,4.7,4.7,'#8fbcff',.6)}</pattern>
<pattern id="grid" width="55" height="27.775" patternUnits="userSpaceOnUse">
${line('M0 0L55 27.775 M0 27.775L55 0','#98b4ef',.55)}<circle cx="27.5" cy="13.8875" r="1" fill="#88aaff"/></pattern>
<filter id="soft" x="-40%" y="-40%" width="180%" height="200%"><feGaussianBlur stdDeviation="12"/></filter>
<filter id="small" x="-40%" y="-40%" width="180%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
<g id="via"><circle r="6" fill="url(#pins)" stroke="#8294ae"/><circle r="3.3" fill="#243963"/><path d="M-1.9 0h3.8M0 -1.9v3.8" stroke="#d6e6ff" stroke-width=".75"/></g>
<g id="cap">${box(0,0,3,8,'#8895ab')}${box(0,-1,3,8,'url(#pins)')}${box(0,.4,3,5,'#253659')}</g>
<g id="smd">${times(7,i=>box(i*3-1,-3,1.65,17,'url(#silver)'))}${box(-2,-1,21,14,'#051a3c',1)}
${box(-2,-3,21,13,'url(#ink)',1,'#94b5ee')}${line('M1 1H10M1 3H7','#aabdea',.5)}</g>
<g id="plus">${line('M-5 0h10M0 -5v10','#7091c2',1)}</g>
</defs>
<g mask="url(#fade)"><rect width="720" height="540" fill="url(#grid)" opacity=".49"/>
${iso(365,tracks())}</g>
${[[79,176],[613,100],[642,364],[125,453],[497,480],[217,66]].map(([x,y])=>use('plus',x,y)).join('')}
<g filter="url(#soft)" opacity=".25">${iso(390,sq(115,'#173d94'))}</g>
${iso(387,sq(123,'none',0,'#4779f5',.65))}
${socket(368,113,52,11,'url(#pins)')}
${bevel(359,116,12,'url(#ink)','#0b1736','url(#ink)','#253b61')}
${iso(358,board(116,'#9cbaff','#6284bc'))}
<g filter="url(#small)" opacity=".64">${iso(349,sq(91,'#071636'))}</g>
${iso(342,sq(72,'url(#pins)',4)+sq(68,'#202e55')+sq(64,'url(#lattice)'))}
${times(2,i=>line(`M${i?561:157} 245v113M${i?530:188} 142v127`,'#377bff',1,'stroke-dasharray="3 4"'))}
${bevel(270,102,7,'url(#silver)','#8b9bbd','url(#plate)','#8ba3cf')}
${socket(269,101,53,5,'#6b8aca')}
${bevel(252,104,14,'url(#board)','#afc5f1','url(#board)','#477aff')}
${iso(251,board(104,'#3065f3','#89a1d7',true))}
${iso(242,sq(65,'#3a69e0',2)+sq(63,'url(#silver)',2)+sq(60,'#152555',1)+sq(59,'url(#lattice)',1))}
<g filter="url(#small)" opacity=".34">${iso(230,sq(73,'#122f90'))}</g>
${bevel(146,85,6,'#0e1c49','#314a80','#1c366e','#415da2')}
${socket(144,84,48,7,'url(#pins)')}
${cap(127,86)}
${line('M359 220V278M359 366V443','#376eed',1,'stroke-dasharray="3 4"')}
</svg>`;
writeFileSync(new URL('./chip.svg',import.meta.url),svg.replace(/(\d+\.\d{3})\d+/g,'$1')+'\n');
