/**
 * 过门画卷。用单张离屏画布逐层着色，过场里只做合成，不额外开 WebGL 上下文。
 * 左侧为题签留白，右侧主角面向来路尽头。同一组地形按月夜、赤沙重画。
 */
export function paintJourney(canvas:HTMLCanvasElement,hero:string,sand:boolean,step:number){
  const context=canvas.getContext('2d');
  if(!context)return;
  const c=context;
  const W=canvas.width=1920,H=canvas.height=1080;
  type Paint=string|CanvasGradient;
  const path=(d:string,fill:Paint,stroke='',width=1)=>{
    const p=new Path2D(d);
    c.fillStyle=fill;c.fill(p);
    if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke(p);}
  };
  const line=(d:string,col:string,w=1)=>{
    c.strokeStyle=col;c.lineWidth=w;c.stroke(new Path2D(d));
  };
  const oval=(x:number,y:number,r:number,h:number,col:Paint)=>{
    c.beginPath();c.ellipse(x,y,r,h,0,0,Math.PI*2);c.fillStyle=col;c.fill();
  };
  const group=(x:number,y:number,s:number,draw:()=>void,angle=0)=>{
    c.save();c.translate(x,y);c.rotate(angle);c.scale(s,s);draw();c.restore();
  };
  const gradient=(x:number,y:number,u:number,v:number,...stops:string[])=>{
    const g=c.createLinearGradient(x,y,u,v);
    stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color));
    return g;
  };
  const glow=(x:number,y:number,r:number,col:string)=>{
    const g=c.createRadialGradient(x,y,.1,x,y,r);
    g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');oval(x,y,r,r,g);
  };
  let seed=3943+step*71;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const ink='#101927',rim='#ffd889';
  const lamp=(x:number,y:number,scale:number)=>group(x,y,scale,()=>{
    line('M0 -23V-9','#dda568',1.4);
    glow(0,0,35,'#ff9322cc');glow(0,0,14,'#ffe454d1');
    path('M-6 -8H6L8 -4V5L5 9H-5L-8 5V-4Z','#ffae38');
    oval(-1,0,4,8,'#fff3b1');
    line('M-6 -9H6M-5 10H5M0 10v12','#dc8842',2);
  },0);
  const well=step===6;
  c.fillStyle=well?gradient(0,0,0,820,'#142f53','#6c5469','#f4af6b','#9d5c4a'):
    sand?gradient(0,0,0,820,'#7d4646','#e38954','#ffce79','#a94136'):
    gradient(0,0,0,820,'#071626','#124b5b','#95c7bd','#23616f');
  c.fillRect(0,0,W,H);
  const mx=well?1152:sand?1234:1102+step*17,my=well?287:sand?324:324-step*4;
  const rad=sand?151:187;
  glow(mx,my,630,well?'#ffb774b8':sand?'#ffdf78dc':'#85fae9a0');
  for(const r of [rad+17,rad+24,rad+99,rad+131]){
    c.beginPath();c.arc(mx,my,r,0,Math.PI*2);c.strokeStyle='#ffe1a447';c.lineWidth=1.3;c.stroke();
  }
  oval(mx,my,rad,rad,gradient(0,my-rad,0,my+rad,'#fff4cd',sand?'#ffd768':'#bbf2dc'));
  for(let i=0;i<51;i++){
    const x=random()*2010,y=92+random()*390,s=.12+random()*.79;
    group(x,y,s,()=>path('M-366 0L-140 -6L-88 -14L12 -12L59 -17L230 -22L181 -14L277 -13L165 -5L172 0L87 3L-10 9L-120 5Z',i%3?'#f5e0a924':'#fff1d445'),-.055);
  }
  if(!sand||well){
    for(let i=0;i<190;i++)oval(random()*1920,random()*370,.29+random()*1.32,1,'#ffedb9a1');
  }
  function hills(y:number,scale:number,col:string,lit:string){
    const n=Math.ceil(2030/(105*scale));
    let prev=0;
    for(let i=-1;i<n;i++){
      const x=i*105*scale;
      const top=y+(random()-.6)*182*scale+Math.sin(i*.73)*63*scale;
      const h=top+120*scale;
      group(x,top,scale,()=>{
        if(sand){
          path('M-132 489L-82 69L-74 56L-46 51L-37 5L-14 -4H39L43 14L55 21L67 66L93 71L130 323L161 540Z',col);
          path('M-74 56L-46 51L-37 5L-14 -4H39L-13 9L-26 29L-28 68L-54 76L-86 186Z',lit);
          path('M-54 103L67 87L57 94L-61 115Z',lit);
        }else{
          path('M-154 417L-119 214L-65 75L-47 70L-24 17L4 -9L30 23L48 93L63 106L96 183L145 409Z',col);
          path('M-80 127L-65 75L-47 70L-24 17L4 -9L-20 63L-19 90L-50 128L-60 177Z',lit);
        }
      });
      if(i>0){
        c.fillStyle=col;c.fillRect(x-105*scale,Math.max(h,prev),107*scale,H);
      }
      prev=h;
    }
  }
  hills(416,.81,sand?'#c5764a':'#4a8d94','#fbe3a949');
  c.fillStyle=gradient(0,402,0,620,'#ffd77e00',sand?'#ffd0709e':'#b4ffe6a3');
  c.fillRect(0,387,W,262);
  function pagoda(x:number,y:number,s:number,storeys:number,color:string){
    group(x,y,s,()=>{
      for(let j=0;j<storeys;j++){
        group(0,-j*59,1-j*.085,()=>{
          path('M-63 13V-53H63V13Z',color);
          for(let k=-3;k<=3;k++){
            const u=k*16;
            c.fillStyle=j%2?'#ffdd86':'#ffb23b';c.fillRect(u-3,-35,6,24);
            c.fillStyle='#ffd986a6';c.fillRect(u-3,-42,6,3);
          }
          path('M-124 -71Q-93 -37 -15 -87L0 -103L15 -87Q93 -37 124 -71L107 -48L75 -39H-75L-107 -48Z',color);
          line('M-124 -71Q-93 -37 -15 -87L0 -103L15 -87Q93 -37 124 -71','#ffe6a3',2.47);
          line('M-111 -53L-64 -42H64L111 -53','#bb723a',3);
          if(j%2===0)for(const a of [-89,89])lamp(a,-19,.7);
        });
      }
      const h=-(storeys-1)*59-(1-(storeys-1)*.085)*103;
      c.strokeStyle=color;c.lineWidth=4;c.beginPath();c.moveTo(0,h+3);c.lineTo(0,h-41);c.stroke();
      for(let k=0;k<3;k++)oval(0,h-5-k*9,7-k,4,color);
    });
  }
  if(well){
    // 井架和双灯在落日中成剪影。桥头的金门留到真正跨入第一章时再出现。
    pagoda(1364,513,.53,2,'#88484b');
    group(1102,544,1,()=>{
      const wood='#422736',sun='#f4b055';
      path('M-138 19L-83 2L66 -7L137 6L103 23L-89 26Z',wood);
      for(const s of [-1,1]){
        c.save();c.scale(s,1);
        path('M79 8L82 -197H98L104 12H79ZM64 -7H115V14H64Z',wood);
        line('M80 -2L84 -185M73 -10H115',sun,3);
        line('M91 -127L43 -191M92 -134L129 -187',wood,9);
        line('M79 -141H104M79 -135H104','#bf4c31',5);
        c.restore();
      }
      path('M-161 -216Q-133 -187 -34 -242L-7 -269L11 -264L35 -241Q114 -191 165 -221L146 -190L105 -171H-113L-150 -195Z',wood);
      path('M-161 -216Q-133 -187 -34 -242L-7 -269L11 -264L-4 -246Q-68 -203 -137 -201Z',sun);
      line('M-148 -194L-105 -178H105L146 -195M-96 -163H95','#d46b39',5);
      for(let i=-3;i<=3;i++)line('M'+i*14+' -222L'+i*31+' -187','#784142',3);
      line('M-101 -114H121V-78H130',wood,9);
      path('M-44 -128H45L46 -103H-41Z',wood);
      for(let j=0;j<10;j++)line('M'+(j*5-26)+' -128l-5 24','#bd7852',3);
      line('M0 -115L-4 -85L-21 -60H13L-4 -85',wood,3);
      path('M-23 -59H16L12 -32H-17Z',wood);
      line('M-23 -59H16M-19 -40H12',sun,3);
      path('M-75 -33L-31 -45H35L74 -33V1L34 13H-43L-75 1Z',wood);
      path('M-80 -33L-33 -46H32L80 -33L42 -23H-45Z','#d47540');
      oval(0,-34,60,7,'#75f8e3');
      glow(0,-38,93,'#3ae3dee0');
      line('M-71 -19L-41 -10H33L71 -18','#ac5839',3);
      lamp(-125,-147,1.73);lamp(130,-143,1.91);
      path('M102 -161Q154 -135 198 -156L174 -140L207 -141Q147 -119 102 -152Z','#b93825');
    });
  }else if(sand){
    // 倒塌半边的古关与两支迎风的幡。
    group(1088,550,1,()=>{
      for(const s of [-1,1]){
        c.save();c.scale(s,1);
        path('M54 67V-87L33 -108L39 -141H74L78 -192H102V-157L157 -154V-108L141 -91L179 73Z','#8c413a');
        path('M54 67V-87L33 -108L39 -141H74L78 -192H91L85 -119L75 -92L81 73Z','#d67844');
        line('M126 -146V-244','#572e2b',5);line('M43 -124H147','#f4aa53',5);
        c.restore();
      }
      path('M-79 -144L-15 -175L73 -157L105 -124L-92 -109Z','#823c35');
      for(const x of [-126,126])group(x,-240,1,()=>path('M0 0C50 10 45 -8 109 4L80 12L116 16Q52 31 0 20Z','#b62f20'));
      glow(0,-34,93,'#ffca4f');oval(0,-32,12,47,'#ffeca9');
      pagoda(298,-35,.62,2,'#9b563c');
    });
  }else{
    pagoda(928,498,.47,3,'#234459');
    pagoda(1157,517,1,4,'#163144');
    pagoda(1310,493,.52,3,'#214657');
    path('M800 557V501L914 488L1004 514H1231L1335 477L1501 529V651Z','#244556');
    pagoda(1105,579,.65,1,'#132b38');
    glow(1105,556,77,'#ff952999');
  }
  for(let i=0;i<2;i++)group(i?1260:990,i?182:284,i?.56:.93,()=>{
    for(let j=0;j<4;j++)group(j*46,j%2*18-j*7,1-j*.13,()=>{
      path('M-26 -19L-6 -7L3 -2L32 -25L18 -6L8 0L-5 5L-9 15L-9 4L-32 1L-13 -2Z',ink);
      path('M-10 -1L32 -25L3 -3Z',rim);
    },j*.21-.33);
  });
  c.fillStyle=gradient(0,490,0,735,'#e2cb9700',sand?'#f3ac54':'#5b9c9a');
  c.fillRect(0,488,W,H);
  path('M0 620L401 422L691 407L914 581L1124 606L1486 493L1595 512L1920 481V1080H0Z',sand?'#ac543a':'#173947');
  path('M0 578L429 388L655 459L830 614L1048 640L1128 621L1445 540L1679 534L1920 577V1080H0Z',sand?'#753736':'#102938');
  path('M1106 551Q968 592 1111 603C1388 615 1260 656 1006 686Q872 706 1153 806L929 812Q752 708 955 677C1220 646 1404 626 1088 608Q958 595 1106 551Z',gradient(0,550,0,796,'#fff2ad','#da974a','#ffc07133'));
  for(const [i,row] of [[1059,568,.31],[1042,585,.38],[1096,610,.5],[1184,620,.62],[1276,648,.81],[1178,679,.94],[1071,702,1.18],[949,746,1.49]].entries()){
    const [x,y,s]=row;
    group(x,y,s,()=>{
      line('M0 0V-69H24',ink,5);lamp(17,-43,1);
      if(i<=step)glow(17,-44,55,'#ff9a2866');
    });
  }
  path('M0 0H356L521 60L710 62L927 12L775 93L566 146L468 158L449 220L392 228L348 205L246 239L191 294L177 384L0 463Z',ink);
  path('M1920 0H1674L1579 85L1602 211L1658 162L1718 214L1724 354L1766 400L1791 544L1920 678Z',sand?'#482936':'#132336');
  for(let i=0;i<3;i++){
    const x=1770+i*52;
    c.fillStyle=ink;c.fillRect(x,0,14,734);
    group(x,i*39+109,1.6+i*.3,()=>lamp(0,0,1));
  }
  path('M0 804L511 588L643 672L737 684L1003 804L1214 766L1289 740L1642 643L1704 619L1920 602V1080H0Z','#0b1624');
  line('M1188 776L1289 740L1433 695L1642 643L1704 619','#ebad55',3);
  // 行旅者，衣领、系带、骨扣和灯匣分别分色。剪影随本局英雄切换。
  drawTraveler(c,hero,1510,727,path,line,oval,glow);
  c.fillStyle=gradient(0,0,990,0,'#08111ff7','#10192ce8','#0e1b30b3','#081a2d00');
  c.fillRect(0,0,990,H);
  c.fillStyle=gradient(0,648,0,960,'#0a142100','#080f1ef5','#060e1a');c.fillRect(0,645,W,452);
  for(let i=0;i<173;i++){
    const x=random()*1920,y=410+random()*460;
    const r=.44+random()*2.03;
    if(i%6===0)glow(x,y,r*5,'#ffa32994');
    oval(x,y,r,r*.81,'#ffd483b0');
  }
}

type Shade=string|CanvasGradient;
function drawTraveler(c:CanvasRenderingContext2D,hero:string,x:number,y:number,
  path:(d:string,col:Shade,stroke?:string,width?:number)=>void,line:(d:string,col:string,w?:number)=>void,
  oval:(x:number,y:number,r:number,h:number,col:Shade)=>void,glow:(x:number,y:number,r:number,col:string)=>void){
  c.save();c.translate(x,y);
  const bear=hero==='bear',glider=hero==='falcon',fur=bear?'#392937':glider?'#734339':'#c14b2c';
  const gold='#ffcd77',deep='#0c1628',cloth=glider?'#286479':bear?'#704137':'#125162';
  if(bear)c.scale(1.22,1.08);
  // 两侧折起的靴口、衣摆和尾影。
  path('M-63 -159L-90 -82L-83 -42L-142 -12L-149 1L-51 -10L-18 -106L49 -39L48 -9L61 -4L143 -32L139 -43L104 -57L50 -177Z',deep,gold,3);
  line('M-82 -66L-40 -56M-83 -56L-44 -46M65 -79L104 -99M68 -68L108 -87','#b7794d',5);
  if(!bear){
    path('M52 -142Q126 -113 202 -152Q280 -189 244 -296C335 -190 335 -82 215 -56Q104 -48 52 -142Z',fur,'#ffab55',3);
    path('M52 -142Q143 -83 226 -125L187 -99Q266 -103 286 -144L249 -78Q145 -26 52 -142Z','#63303a');
    path('M244 -296Q304 -229 305 -164L269 -181L246 -155L235 -188L207 -157Q271 -200 244 -296Z','#eeb570');
  }
  path('M-85 -309L-133 -279L-165 -199L-139 -159L-102 -174L-73 -212L-101 -125L-190 -60L-153 -58L-202 -27L-55 -65L-25 -104L-23 -63L52 -84L83 -60L143 -72L115 -152L97 -241L130 -175L172 -194L145 -279L84 -333L20 -348Z',cloth,'#edaa58',3);
  path('M-56 -273L-98 -156L-120 -127L-105 -99L-177 -55L-80 -89L-36 -149L-59 -88L-22 -120L-42 -64L136 -75L97 -173L49 -184L65 -276Z','#16273c');
  path('M-73 -260L67 -279L94 -146L-87 -128L-29 -188Z','#1f4251');
  line('M-92 -146L97 -162L114 -82L5 -76L-32 -133','#f5a450',5);
  line('M-22 -92L7 -119L33 -94L9 -89L2 -100L52 -128L87 -105L57 -99L47 -108','#b8653e',4);
  path('M-99 -188L88 -211L97 -164L-89 -148Z','#552132',gold,3);
  path('M-82 -179L87 -201L89 -187L-81 -165Z','#bb4330');
  // 腰后驿站带出的家书与对扣
  for(let i=0;i<3;i++){
    c.save();c.translate(52+i*22,-185-i*3);c.rotate(-.17);
    path('M-11 -49L11 -49V24L-11 24Z','#a74d2a',gold,2);
    oval(0,-49,11,5,'#ffdc9c');oval(1,-49,6,2,'#866041');
    line('M-13 -5H12M-13 2H12','#471e25',3);c.restore();
  }
  path('M-13 -149L-38 -173L-18 -202L13 -176Z',gold);
  path('M-15 -158L-29 -173L-17 -192L3 -177Z','#246875');
  line('M-14 -165L-17 -184L-6 -176L-22 -172','#9de4c6',3);
  // 左手提灯，铜环提梁，灯芯前有流苏。
  path('M-132 -207L-169 -193L-179 -153L-163 -140L-136 -175L-92 -185L-90 -216Z','#181826',gold,2);
  line('M-217 -106Q-223 -142 -179 -150Q-145 -145 -154 -111',gold,4);
  glow(-189,-112,128,'#ff7e2377');glow(-189,-99,66,'#ffbe29b2');
  path('M-231 -109L-218 -133L-163 -133L-149 -109L-163 -59L-214 -59Z','#ff9428',gold,3);
  path('M-215 -110L-204 -131L-177 -131L-165 -108L-179 -59L-204 -59Z','#ffd05a');
  oval(-190,-95,12,28,'#fff4a7');
  line('M-219 -136L-158 -136M-233 -111H-145M-218 -57H-161M-189 -55L-209 -18','#632832',6);
  line('M-232 -114H-143M-218 -60H-160M-191 -53L-210 -11',gold,2);
  // 明暗分开的侧脸、护肩和被风带起的披巾
  path('M-95 -316L-142 -363L-151 -389L-130 -390L-114 -450L-46 -484L22 -477L54 -455L73 -412L112 -374L88 -367L107 -335L67 -342L87 -315L13 -329Z',fur,'#ffc46b',4);
  if(bear){
    for(const xx of [-105,31]){
      oval(xx,-468,42,44,'#f0ad61');oval(xx+1,-465,39,43,fur);oval(xx-1,-466,25,26,'#171826');
    }
  }else if(glider){
    for(const xx of [-99,21]){
      oval(xx,-465,36,48,gold);oval(xx+2,-463,34,46,fur);oval(xx+1,-462,18,34,'#ba7353');
    }
    path('M-138 -456L26 -475L72 -436L-130 -412Z','#204055',gold,3);
    oval(-112,-430,29,29,gold);oval(-114,-431,22,22,'#37acbc');oval(-117,-438,9,7,'#f0ffff');
  }else{
    path('M-109 -423L-147 -550L-52 -467L-14 -456L77 -559L68 -497L31 -408Z',fur,'#ffbe6c',4);
    path('M-115 -450L-137 -524L-67 -466Z','#5f2a3a');
    path('M-18 -450L68 -537L45 -451L24 -427Z','#562735');
    path('M-104 -430L-134 -493L-88 -467L-81 -490L-43 -462L-29 -485L-11 -432Z','#e87635');
  }
  path('M-142 -386L-172 -386L-153 -367L-148 -341L-101 -318L-45 -341L-13 -374L-89 -382L-66 -398Z','#ffd393');
  path('M-169 -371L-148 -377L-154 -361Z',deep);
  path('M-124 -411L-78 -397L-123 -389Z','#372230');oval(-115,-400,5,7,'#ffea9e');
  path('M-66 -353L-22 -396L-11 -430L23 -418L51 -449L56 -399L95 -377L56 -371L89 -348L26 -353L45 -326L-39 -326Z',bear?'#1b1a2b':'#763032');
  path('M-126 -272L-104 -331L-51 -314L0 -320L49 -344L118 -304L156 -239L105 -241L73 -263L-23 -248Z','#182538','#ffa757',4);
  path('M-82 -329C-8 -312 10 -391 134 -346C229 -303 279 -432 400 -364Q344 -375 314 -341Q382 -364 432 -301Q355 -336 276 -287C189 -223 88 -309 74 -292L-32 -257L-110 -280L-120 -334Z','#b02e29',gold,2);
  path('M-115 -324Q-7 -338 48 -373L92 -335L168 -312L111 -311L61 -335L32 -324L-81 -279L-119 -302Z','#eb5829');
  path('M52 -313Q151 -229 258 -284Q204 -211 116 -236L151 -213L91 -216L33 -276Z','#842837');
  line('M-78 -308L-25 -316L38 -347M73 -333Q198 -244 296 -337','#ff9861',4);
  oval(-89,-309,19,19,gold);oval(-89,-309,12,12,'#1d8380');oval(-92,-313,5,5,'#d6ffdf');
  c.restore();
}
