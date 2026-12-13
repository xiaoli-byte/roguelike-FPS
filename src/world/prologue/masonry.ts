import { Stone, tau, type Point } from './stone';
import { mural } from './murals';
import { footprints, vaultWall } from './thresholds';
import { floorAt, type Palace, type Piece } from './palace';
import { arc, brass, cable, cedar, diamond, gild, iron, lantern, metal, patina, rod, sides, stud, wine } from './craft';

/** 屋檐下的两层承托。栌斗下窄上宽，两道拱臂交错，不悬在柱头外面。 */
function brackets(b:Stone,w:number,h:number) {
  const ledge=b.room.light==='camp'?cedar:b.edge;
  for (const s of sides) {
    b.block(s*w*.44,h-1.07,0,w*.38,.3,w*.62,ledge,.05);
    b.block(s*w*.58,h-.82,0,w*.38,.23,w*.75,b.wall,.04);
    b.block(s*w*.72,h-.59,0,w*.26,.37,w*.59,ledge,.05);
    b.block(s*w*.69,h-.64,0,w*.22,.06,w*.74,brass,0);
  }
}

export function dressColumn(b:Stone,x:number,y:number,z:number,w:number,h:number) {
  b.shade(x,z,w*1.3,w*1.29,.65);
  b.shade(x+.45*w,z-.82*w,w*.99,w*2.14,.46,-.37);
  b.at(x,y,z,0,()=>{
    brackets(b,w,h);
    const low=h>7.8?2.16:1.37;
    const top=h-1.7;
    for(const s of sides) {
      for (const side of [0,Math.PI*.5]) b.at(0,0,0,side,()=>{
        b.block(s*w*.31,1.34,w*.378,w*.067,top-1.34,.06,b.edge,.019);
        b.block(s*w*.269,1.48,w*.403,.03,Math.max(.4,low-1.13),.04,brass,0);
        b.block(s*w*.267,top-.6,w*.406,.04,.48,.04,brass,0);
      });
      b.block(0,.55,s*w*.468,w*.75,.27,.046,b.dark,.018);
      b.block(0,.58,s*w*.487,w*.68,.21,.026,b.wall,.01);
      b.block(0,1.218,s*w*.471,w*.82,.038,.057,brass,0);
      b.block(0,h-1.72,s*w*.415,w*.68,.23,.19,b.edge,.04);
    }
    for(const yaw of [0,Math.PI]) b.at(0,0,0,yaw,()=>{
      const z=w*.409;
      b.relief(0,1.55,z,[[0,0],[w*.206,.26],[w*.196,.59],[0,.98],[-w*.196,.59],[-w*.206,.26]],.07,b.dark);
      diamond(b,0,2.04,z+.081,.138*w,.387,brass);
      diamond(b,0,2.04,z+.091,.106*w,.305,b.wall);
      diamond(b,0,2.04,z+.101,.045*w,.14,b.edge);
      for(const s of sides) stud(b,s*w*.276,.66,w*.516,.048);
      if(w>2.1) {
        b.block(0,top-.65,z,.16,.81,.08,metal,.014);
        diamond(b,0,top-.64,z+.055,.22,.32,brass);
        diamond(b,0,top-.64,z+.063,.161,.236,b.dark);
      }
    });
  });
}

/** 掩体有石榫、铜箍、分层盖板。主体尺寸仍由碰撞体给出。 */
export function sarcophagus(b:Stone,c:Piece) {
  const x=c.x-b.room.x,z=c.z-b.room.z,{w,d,h,y}=c;
  b.shade(x,z,w*.92,d,.76);
  b.shade(x+.32*h,z-.53*h,w*.83,d+.34*h,.48,-.24);
  b.at(x,y,z,0,()=>{
    b.block(0,0,0,w,h*.15,d,b.dark,.086);
    b.block(0,h*.122,0,w*.963,h*.17,d*.93,b.edge,.084);
    b.block(0,h*.267,0,w*.916,h*.49,d*.868,b.wall,.092);
    b.block(0,h*.699,0,w*.964,h*.091,d*.94,b.dark,.054);
    b.block(0,h*.785,0,w,h*.154,d,b.edge,.066);
    b.block(0,h*.928,0,w*.86,h*.08,d*.81,b.wall,.044);
    for(const angle of [0,Math.PI]){
      b.at(0,0,0,angle,()=>{
        for(const s of sides) {
          b.block(s*w*.354,h*.25,d*.452,.137,.47*h,.097,metal,.028);
        }
      });
    }
    for (const s of sides) b.block(s*w*.33,h*1.003,0,.143,.014,d*.791,metal,0);
    // 盖石边缘缺掉的釉色，轮廓与铜箍错开。
    for(let i=0;i<8;i++) {
      const x=(b.random()-.5)*w*.73,z=(b.random()-.5)*d*.65;
      b.face(b.edge,[[x,h*1.011,z],[x+.15,h*1.011,z-.06],[x+.26,h*1.011,z+.08]],.76);
    }
  });
}

export function urn(b:Stone,x:number,y:number,z:number,s=1,body=0x347080) {
  b.at(x,y,z,0,()=>{
    b.shade(0,0,1.08,1.07,.82);
    b.shade(.23,-.49,1,1.63,.42,-.3);
    b.vessel(0,0,0,[[0,.35],[.077,.39],[.18,.364],[.81,.588],[1.1,.591],[1.24,.526],[1.36,.298],[1.51,.32]],body,12);
    for(const [y,r,h] of [[.09,.40,.066],[.75,.592,.051],[1.13,.594,.076],[1.32,.392,.055],[1.47,.373,.084]]) {
      b.vessel(0,y,0,[[0,r],[h,r]],brass,12);
    }
    b.vessel(0,1.54,0,[[0,.324],[.022,.31]],iron,12);
    for(const i of sides) {
      arc(b,i*.508,1.15,-.058,.184,.112,.116,metal,12);
      b.block(i*.505,1.13,0,.132,.17,.22,brass,.03);
      stud(b,i*.505,1.203,.116,.047);
    }
    for(let i=0;i<12;i++)b.at(0,0,0,tau*(i+.5)/12,()=>{
      diamond(b,0,.964,.581,.134,.127,0x81aaa2);
      diamond(b,0,.964,.591,.081,.086,body);
      b.face(0x78a496,[[-.086,.741,.561],[.086,.741,.561],[0,.37,.427]]);
    });
  },s);
}

/** 门槛两侧短距离的收边，战斗区不铺金线。 */
function border(b:Stone,z0:number,z1:number,y:number,radius:number) {
  const d=Math.min(5.2,z1-z0);
  for(const s of sides) {
    b.block(s*radius,y+.004,z0+d/2,.215,.009,d,b.dark,0);
    b.block(s*radius,y+.014,z0+d/2,.043,.007,d,metal,0);
  }
}

/** 石板断缝与掉落的细屑。主路没有妨碍移动的凸起。 */
export function crack(b:Stone,x:number,y:number,z:number,angle:number,length:number,color=b.dark) {
  const cs=Math.cos(angle),sn=Math.sin(angle);
  const n=Math.ceil(length/.45);
  let p:Point=[x,y+.014,z],u:Point=[x-.092*sn,y+.014,z+.092*cs];
  for(let i=1;i<=n;i++) {
    const d=length*i/n,off=b.random()*.32-.16,thick=.085*(1-i/n)+.004;
    const q:Point=[x+d*cs-off*sn,y+.014,z+d*sn+off*cs],v:Point=[q[0]-thick*sn,q[1],q[2]+thick*cs];
    b.face(color,[p,u,v,q],.84);
    if(i%3===1) b.face(color,[p,u,[p[0]-.43*sn+.11*cs,p[1],p[2]+.43*cs+.11*sn]],.87);
    p=q;u=v;
  }
}

export function pavements(b:Stone) {
  const r=b.room;
  if(r.light!=='moon') {
    const radius=r.light==='camp'?2.74:3.06;
    if(!r.raised)border(b,-r.d/2,r.d/2,0,radius);
    if(r.raised&&r.setting!=='bell')border(b,-r.d/2,r.tiers[0].z+r.tiers[0].d/2,2,radius);
  }
  // 地板不作均匀撒点。断缝、砖片、砂堆在局部成簇，留下没有干扰的战斗带。
  for(let i=0;i<4;i++) {
    const s=i%2?1:-1;
    const x=(r.w/2-1.7-b.random()*r.w*.22)*s;
    const z=(b.random()-.5)*(r.d-4);
    if(r.raised && z<2 && z>-7)continue;
    const y=floorAt(r,r.z+z,r.x+x);
    if(y>.15) continue;
    b.shade(x,z,1.7,1.33,.38);
    crack(b,x,y,z,(s===1?Math.PI:0)+b.random()-.5,1.1+b.random()*2.35);
    for(let j=0;j<4;j++) {
      const dx=x+(b.random()-.5)*2.3,dz=z+(b.random()-.5)*1.8,k=.07+b.random()**3*.38;
      if(j%4===1)b.block(dx,y,dz,k,.087,k*.64,b.edge,.025,b.random());
      else b.face(j%3?b.wall:b.edge,[[dx,y+.012,dz],[dx+k,y+.012,dz-.12],[dx+k*.86,y+.012,dz+.15]],.83);
    }
  }

}

/** 墙龛中的山水屏或格窗，面朝房间内。 */
function screen(b:Stone,x:number,y:number,z:number,side:number,w:number,h:number,window:boolean,index:number) {
  b.at(x,y,z,-side*Math.PI/2,()=>{
    const {light,setting}=b.room;
    const warm=setting==='inn'||setting==='workshop'||setting==='vigil';
    const cold=setting==='coffins'||setting==='moon';
    const accent=warm?0xffb863:cold?0x6395c3:light==='jade'?0x40cb95:light==='vault'?0xb366c0:0x6293bd;
    const paper=warm?0x663739:cold?0x203657:light==='jade'?0x244738:light==='vault'?0x4a3458:0x2c3557;
    b.block(0,0,0,w,h,.15,b.dark,.028);
    b.block(0,.14,.086,w-.31,h-.27,.092,paper,.017);
    for(const s of sides){
      b.block(s*(w/2-.166),.12,.149,.073,h-.24,.082,metal,0);
      b.block(0,s<0?.14:h-.219,.135,w-.23,.074,.093,metal,0);
      b.block(0,s<0?-.16:h-.03,.045,w+.41,.18,.52,b.edge,.028);
    }
    if(window){
      const d=(w-.78)/3;
      for(let i=-1;i<=1;i++){
        b.block(i*d,.44,.146,d-.124,h-.82,.062,b.dark,0);
        b.block(i*d,.53,.186,d-.265,h-1.02,.046,accent,0,0,light==='camp');
        for(let j=-1;j<=1;j++) b.block(i*d+j*d*.212,.49,.236,.083,h-.96,.06,b.dark,0);
        for(let j=1;j<=3;j++) b.block(i*d,.4+j*(h-.88)/4,.262,d-.17,.077,.057,b.dark,0);
      }
    } else if(!mural(b,side,index,w,h,accent,paper)) {
      const s=side;
      b.at(-s*w*.158,h*.68,.158,0,()=>{
        const radius=Math.min(w,h)*.168;
        arc(b,0,0,0,radius,radius*.91,.024,brass,25);
        diamond(b,0,0,.033,radius*.395,radius*.56,accent);
      });
      for(let j=0;j<2;j++) for(let i=0;i<6;i++){
        const l=-w*.45+i*w*.129,x=l+w*(.052+.125*b.random()),z=.191+j*.028;
        const peak=h*(.26+.32*b.random()-.11*j);
        b.face(j?b.dark:b.wall,[[l,.24,z],[x,peak,z],[l+w*.25,.24,z]]);
        b.face(j?paper:b.edge,[[l,.24,z+.005],[x,peak,z+.005],[x-.22,peak*.46,z+.005]],.82);
      }
      for(let i=0;i<3;i++)b.block(-side*w*.26,h*(.54+i*.052),.26,w*(.24-i*.04),.033,.014,brass,0);
    }
  });
}

export function wallBays(b:Stone) {
  const r=b.room,half=r.w/2,h=r.height;
  if(r.court)b.at(0,0,r.d/2,Math.PI,()=>lintel(b,-.46,0));
  if(r.setting==='wick'||r.setting==='sluice')vaultWall(b);
  for(const side of sides) for(let i=0;i<Math.floor(r.d/8);i++){
    const z=-r.d/2+8+i*8;
    // 入口留白，向内每跨只挂一幅，避免同一幅壁画左右镜像重复。
    if(z>r.d/2-7 || (i%2===0 ? side<0 : side>0))continue;
    const y=floorAt(r,r.z+z,r.x+side*(half-.3));
    const openForGate=side<0 && r.front && (r.setting==='wick'||r.setting==='sluice') && Math.abs(z)<2;
    if(openForGate)continue;
    if((side>0&&['wick','sluice','workshop','inn'].includes(r.setting)||side<0&&r.setting==='archive')&&Math.abs(z)<4)continue;
    const window=r.light==='camp'||r.setting==='wick'&&i%2===0||r.setting==='vigil'||
      r.setting==='moon'&&i%2===1||r.setting==='archive'&&i%2===1;
    screen(b,side*(half-.09),y+1.7,z,side,5.48,Math.min(4.35,h-y-2.5),window,i);
    if(r.light==='moon'||h>9){
      // 廊下细木与叠涩，横向打断过大的空墙。
      b.block(side*(half-.18),h-2.03,z,.72,.19,6.88,b.edge,.045);
      for(const s of sides)b.block(side*(half-.31),h-2.33,z+s*2.59,.86,.33,.56,b.wall,.046);
    }
  }
}

/** 兽殿的南北山墙。所有立柱与灯座都收在墙龛碰撞盒内，兽道只留下灯影。 */
export function courtAlcove(b:Stone,south:boolean) {
  const bells=b.room.setting==='bell';
  const light=bells?0xff9946:0x69e1c3;
  b.block(0,0,-.434,10.28,8.47,.42,b.dark,.08);
  b.block(0,1.23,-.203,9.14,5.81,.102,bells?0x462032:0x153b43,.046);
  for(const s of sides){
    const x=s*4.817;
    b.block(x,0,-.06,.59,8.038,.982,b.edge,.08);
    for(const y of [.26,1.287,6.53,7.65]) {
      b.block(x,y,.046,.756,.262,1.126,metal,.053);
      diamond(b,x,y+.13,.619,.117,.117,brass);
    }
    b.block(s*4.354,6.77,-.21,.743,1.26,.893,cedar,.057);
    b.block(s*3.94,7.032,-.091,.704,1.14,.763,metal,.074);
  }
  for(const y of [.06,1.092,7.14,8.046]){
    b.block(0,y,-.035,10.372,.394,1.337,b.edge,.097);
    b.block(0,y+.092,.632,10.206,.084,.039,brass,0);
  }
  b.block(0,.432,-.08,9.876,.68,.96,iron,.045);
  for(let k=-4;k<=4;k++)diamond(b,k*.941,.76,.415,.294,.204,metal);
  if(bells) {
    // 北排每架六口编钟。南排靠门的横梁被撞断，缺钟的位置只剩半截红绳。
    for(let j=0;j<6;j++){
      const x=(j-2.5)*1.378,size=1.12-j*.081,y=3.5+j*.373;
      const lost=south && (j===1||j===2);
      b.block(x,1.51,-.137,.045,5.524,.075,metal,0);
      rod(b,[x,7.218,.034],[x,y+.721*size,.037],.046,cedar);
      if(lost){
        cable(b,[x,y+.736*size,.036],[x-.24,y-.828,.246],.22,.042,wine);
        continue;
      }
      b.at(x,y,.047,0,()=>{
        b.vessel(0,-.956,0,[[0,.509],[.207,.51],[.359,.439],[1.441,.365],[1.579,.192]],patina,9);
        for(const h of [-.98,-.62,.323]){
          const r=h<-.7?.544:h<0?.474:.422;
          b.vessel(0,h,0,[[0,r],[.084,r]],brass,9);
        }
        b.vessel(0,-1.244,0,[[0,.115],[.097,.162],[.326,.08]],gild,8);
        diamond(b,0,-.198,.43,.219,.312,brass);
        b.kindle(()=>diamond(b,0,-.198,.443,.077,.167,light));
        arc(b,0,.721,0,.222,.119,.129,metal,12);
      },size);
    }
  } else {
    // 七年灯油账。每格一盏长明灯，守将退场后，残灯沿墙逐一复燃。
    for(let i=-3;i<=3;i++){
      const x=i*1.213,y=2.42+.36*(3-Math.abs(i));
      b.block(x,1.49,-.098,1.094,5.596,.115,b.dark,.034);
      rod(b,[x,7.174,.052],[x,y+1.276,.052],.045,brass);
      for(const h of [y,y+1.199])b.vessel(x,h,.053,[[0,.413],[.137,.491],[.228,.316]],brass,8);
      b.kindle(()=>b.vessel(x,y+.213,.053,[[0,.31],[.22,.414],[.783,.414],[1,.31]],light,8,true));
      for(const s of sides)b.block(x+s*.151,y+.178,.44,.047,1.046,.044,metal,0);
      b.block(x,y-.624,.047,.113,.694,.091,wine,0);
      diamond(b,x,y-.617,.134,.136,.201,gild);
      b.air('halo',x,y+.713,.565,2.96,2.96,light,.218);
    }
  }
  b.shade(0,1.22,5.32,2.64,.59);
  b.shade(0,1.86,5.42,3.46,.28,0,light);
}

export function lintel(b:Stone,z:number,y:number) {
  const jade=b.room.light==='jade', gate=jade?0x65f4c0:0xffc56a;
  for(const s of sides){
    b.block(s*3.64,y+5.23,z+1.01,1.78,.21,.64,metal,.035);
    b.block(s*3.65,y+5.44,z+1.18,2.26,.119,.43,brass,.025);
    for(let j=0;j<3;j++){
      const x=s*(3.12+j*.53);
      b.block(x,y+5.19,z+1.2,.23,.6,.31,b.edge,.022);
      stud(b,x,y+5.45,z+1.37,.067);
    }
    b.relief(0,y,z+1.015,[[s*4.55,6.54],[s*5.37,6.34],[s*6.02,6.91],[s*5.35,6.65],[s*4.51,6.78]],.19,brass);
    b.block(s*2.27,y+6.54,z+1.09,3.14,.053,.04,brass,0);
    for(let j=0;j<7;j++) b.block(s*(1.03+.41*j),y+6.62,z+.84,.27,.204,.58,b.wall,.03);
  }
  arc(b,0,y+6.17,z+1.18,.612,.49,.147,metal);
  arc(b,0,y+6.17,z+1.332,.476,.439,.021,gild);
  diamond(b,0,y+6.17,z+1.374,.245,.336,gate,true);
  b.shade(0,z+1,5,2.2,.55);
}

/** 过门的一小段也有独立层次。门闩与灯座不会进入净宽 5 米的通行带。 */
export function passage(b:Stone,p:Palace) {
  const z=-b.room.d/2-4;
  for(const s of sides){
    b.block(3.46*s,-.1,z,1,6,8,b.wall,.06);
    b.block(s*2.951,.12,z,.18,.74,8,b.edge,.024);
    b.block(s*2.879,.74,z,.061,.055,8,brass,0);
    for (let i=-1;i<=1;i++){
      b.block(s*2.84,.66,z+3*i,.29,4.7,.46,b.dark,.03);
      b.block(s*2.69,.71,z+3*i,.12,4.2,.32,b.edge,.013);
      b.block(s*2.54,4.88,z+3*i,.94,.61,.67,b.edge,.06);
      b.block(s*2.54,4.82,z+3*i,.72,.13,.53,metal,.024);
      if(i===0) lantern(b,s*2.39,4.69,z,.82,p.step===5?0xffc778:0xfc9540);
    }
  }
  b.block(0,-.26,z,6,.23,8,b.dark);
  for (let i=0;i<8;i++) b.block(0,-.154,z-3.5+i,6,.154,.994,b.floor,.018);
  for(let i=-1;i<=1;i++) b.block(0,5.19,z+i*3,6,.49,.51,b.wall,.037);
  b.block(0,5.63,z,6,1,8,b.wall);
  footprints(b,p.step,z);
  b.lamp(0,2,z,6,p.step===3?0x5bd5ae:0xf19d68,.31);
}
