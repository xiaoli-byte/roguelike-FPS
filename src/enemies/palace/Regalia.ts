import { cast, halo, type Kiln, type Pt } from './Kiln';
import { joint } from '../Models';
import { type ClayKind, sculpt } from './ClayBody';
import { crest, rim } from './Ward';

const sides=[-1,1];

// 剑脊、护手和刃尖。只有持剑的手负责带动，不生成额外的碰撞体。
function sword(k:Kiln,heavy:boolean) {
  const metal=heavy?0x6b445b:0x629950;
  k.bar(heavy?0x513447:0x49735a,[0,-.096,0],[0,.139,0],.027,.032);
  k.turn(metal,[[.087,.161,.061],[.154,.121,.071]],4,.24);
  const section=(y:number,w:number,d:number):Pt[]=>[[0,y,d],[w,y,0],[0,y,-d],[-w,y,0]];
  k.loft(heavy?0x55344b:0x76b277,[section(.136,.081,.049),section(.663,.088,.036),section(.863,.006,.004)],true);
  k.paint(heavy?0xa67283:0xc2dc79,[[.066,.166,.012],[.083,.162,.004],[.088,.661,.003],[.006,.86,.003],[.064,.635,.016]]);
}

function crossbow(k:Kiln){
  const jade=0x8fc34e;
  const block=(z:number,y:number,w:number,h:number):Pt[]=>[[-w,y-h,z],[w,y-h,z],[w,y+h,z],[-w,y+h,z]];
  k.loft(jade,[block(-.239,.022,.071,.086),block(.182,.047,.099,.076),
    block(.547,.027,.123,.109),block(.676,.032,.081,.068)],true);
  k.bar(0x9c6931,[0,-.155,-.063],[0,.06,-.063],.057);
  k.bar(0xb47630,[0,.126,.05],[0,.134,.274],.044,.029);
  for(const s of sides){
    const limb=(x:number,y:number,z:number,w:number,h:number):Pt[]=>[
      [s*x,y-h,z+s*w],[s*x,y-h,z-s*w],[s*x,y+h,z-s*w],[s*x,y+h,z+s*w],
    ];
    k.loft(jade,[limb(.083,.018,.52,.084,.087),limb(.411,.047,.395,.045,.058),limb(.66,.12,.124,.009,.011)],true);
    k.bar(0xe2bc4f,[s*.65,.115,.132],[0,.115,.102],.011,.015,3);
    k.bar(0xb1842e,[s*.104,.046,.447],[s*.151,.047,.527],.061,.061);
  }
}

function shield(k:Kiln) {
  const stone=0x948388, bevel=0xcdb3a0;
  k.loft(0x9c5455,rim.map(([y,w])=>[[0,y,.144],[w,y,.051],[w,y,-.073],
    [0,y,-.033],[-w,y,-.073],[-w,y,.051]]),true);
  for(const s of sides){
    k.loft(stone,crest.map(([y,u,w])=>
      (s===1?[[u,y,.132],[w,y,.062],[w,y,-.082],[u,y,-.035]]:
        [[-w,y,.062],[-u,y,.132],[-u,y,-.035],[-w,y,-.082]]) as Pt[]),true);
    for(let i=1;i<rim.length;i++){
      const [a,w]=rim[i-1],[b,v]=rim[i];
      k.paint(stone,[[w,a,.059],[v,b,.059],[v-.087,b,.095],[w-.087,a,.095]],s);
      k.paint(bevel,[[w-.087,a,.095],[v-.087,b,.095],[v-.071,b,.102],[w-.071,a,.102]],s);
    }
    k.paint(stone,[[0,-.731,.155],[0,-.597,.16],[.336,-.551,.081],[.318,-.664,.078]],s);
    k.paint(bevel,[[0,.211,.165],[.238,.286,.122],[.31,.373,.128],[0,.352,.161]],s);
    k.paint(bevel,[[.208,.294,.133],[.341,.357,.139],[.41,.588,.114],[.31,.547,.139]],s);
    k.paint(0x725453,[[.277,.364,.142],[.385,.412,.148],[.368,.491,.151],[.291,.473,.148]],s);
    k.paint(0xffdaa0,[[.304,.39,.15],[.358,.407,.158],[.34,.45,.16],[.33,.419,.16]],s);
  }
}

function oilPack(k:Kiln) {
  const straw=0xcd9456, red=0xa43827;
  k.turn(red,[[.031,.248,.206,-.319],[.267,.412,.321,-.388],[.506,.424,.33,-.409],
    [.687,.299,.234,-.411],[.737,.32,.247,-.411]],7,.82,true);
  k.turn(straw,[[.318,.433,.34,-.399],[.405,.439,.352,-.406]],7,.84);
  for(const [x,z] of [[-.125,-.354],[.125,-.354],[0,-.54]]){
    k.turn(0xbc2b24,[[.689,.115,.12,z,x],[x===0?.963:.88,.126,.121,z,x*1.23]],6,.92);
  }
}

function straps(k:Kiln) {
  const straw=0xcd9456;
  for(const s of sides){
    k.bar(straw,[s*.209,.626,-.215],[s*.197,.65,.128],.059,.061);
    k.bar(straw,[s*.197,.65,.128],[s*.195,.289,.183],.061,.051);
    k.bar(straw,[s*.195,.289,.183],[s*.241,.247,-.25],.046,.042);
  }
}

function flame(k:Kiln,cold:boolean){
  k.turn(cold?0x488aff:0xff5e18,[[-.009,.054,.044],[.063,.083,.073],[.164,.035,.03,-.031,.014],
    [.237,.004,.004,-.045,-.034]],4,.83);
  k.turn(cold?0xb5fbff:0xffef73,[[.001,.035,.041,.024],[.063,.059,.054,.043],[.17,.004,.005,.03,.033]],4);
}

export function equip(kind:ClayKind) {
  const r=sculpt(kind), {prop,torso,ember}=r;
  switch(kind){
    case 'clay_guard':
      cast(prop,'clay-jade',k=>sword(k,false));
      cast(ember,'clay-jade-gleam',k=>k.bar(0xc4fac9,[0,.16,.051],[0,.79,.018],.014,.004,3),true);
      break;
    case 'clay_archer':
      cast(prop,'clay-crossbow',crossbow);
      cast(ember,'clay-arrow',k=>{
        k.bar(0x90fad6,[0,.144,.058],[0,.139,.755],.017,.021);
        k.bar(0xbaffee,[0,.139,.735],[0,.139,.834],.05,.003);
      },true);
      break;
    case 'clay_hurler':
      // Tripo 的肩带属于身体，陶瓮则要随挂件保留。
      cast(joint(torso),'clay-oil-pack',oilPack);
      cast(torso,'clay-straps',straps);
      cast(prop,'clay-oil-pot',k=>{
        k.turn(0xc22819,[[-.121,.088,.083],[0,.147,.135],[.117,.075,.067],[.142,.096,.088]],6,.9);
        k.turn(0xf0993a,[[-.031,.148,.14],[.039,.141,.132]],6,.88);
      });
      ember.position.y=.144;
      halo(ember,0xff7316,0,.092,.082,.446,.445);
      cast(ember,'clay-fire',k=>flame(k,false),true);
      break;
    case 'clay_bulwark':
      cast(prop,'clay-ward',shield);
      cast(r.blade,'clay-iron',k=>sword(k,true));
      cast(torso,'clay-heart',k=>k.turn(0x9deeff,[[.243,.088,.056,.245],[.367,.171,.112,.226],
        [.491,.093,.059,.249]],6),true);
      r.head.add(ember);
      ember.position.set(0,.601,-.037);
      halo(ember,0x397aff,0,.092,.089,.449,.479);
      halo(torso,0x63c4ff,0,.364,.353,.56,.566);
      cast(ember,'clay-wisp',k=>flame(k,true),true);
      break;
  }
  return r;
}
