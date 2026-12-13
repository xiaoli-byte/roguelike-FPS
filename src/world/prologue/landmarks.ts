import { Stone, type Point, tau } from './stone';
import { arc, banner, bark, beam, brass, cable, cedar, chain, cordPoint, diamond, disc, gild, iron, ivory, knot, lantern, metal, patina, rod, sides, silk, stud, timber, vermilion, wine } from './craft';
import { eaves } from './eaves';
import { PEN_RAIL, SHRINE } from './devices';
import { handbell } from './keepsakes';

const fire=0xff963d,lapis=0x264860,water=0x57ebdc,plum=0x572648;

// 莲台的外瓣卷到两侧石阶上方。低处能看见莲纹，登上铜阶能看见灯芯。
function lotusDais(b:Stone) {
  b.at(0,0,-2.47,0,()=>{
    b.shade(0,0,4.31,4.17,.79);
    b.part('莲灯',()=>{
      b.vessel(0,0,0,[[0,2.54],[.21,2.49],[.43,2.28],[.55,2.29],[.81,1.87],[1.22,1.7],[1.57,2.26]],b.wall,12);
      // 莲灯升起后才看得见的藻井。十二瓣围住渡灯，金线指向新开的中阶。
      b.at(0,-.006,0,0,()=>{
        disc(b,0,0,0,2.39,lapis,12);
        arc(b,0,0,.009,2.394,2.311,.043,brass,12);
        arc(b,0,0,.012,2.247,2.216,.026,gild,24,0,tau,true);
        for(let i=0;i<12;i++)b.at(0,0,0,0,()=>{
          diamond(b,0,1.352,.019,.305,.859,brass);
          diamond(b,0,1.352,.026,.259,.76,i%2?patina:plum);
          for(const s of sides){
            b.face(i%2?0x5bb6ad:0xb85638,[[0,.594,.032],[s*.257,1.352,.031],[0,1.896,.103]]);
          }
          diamond(b,0,1.49,.115,.108,.318,0xffc452,true);
          stud(b,0,2.115,.048,.061,gild);
        },1,i*tau/12);
        arc(b,0,0,.061,.754,.635,.044,brass,12);
        disc(b,0,0,.077,.625,wine,12);
        arc(b,0,0,.105,.492,.452,.019,fire,24,0,tau,true);
        disc(b,0,0,.138,.345,0xffdf8a,12,true);
      },1,0,tau/4);
      for(const y of [.23,.54,1.47]){
        b.vessel(0,y,0,[[0,y<.4?2.54:2.33],[.062,y<.4?2.54:2.33]],brass,12);
      }
      for(let i=0;i<12;i++) b.at(0,0,0,tau*(i+.5)/12,()=>{
        diamond(b,0,.977,1.82,.44,.41,brass);
        diamond(b,0,.984,1.843,.256,.24,metal);
      });
      for(let layer=0;layer<3;layer++) {
        const n=[12,10,7][layer];
        for(let i=0;i<n;i++) b.at(0,1.45+.27*layer,0,tau*(i+.64*layer)/n,()=>{
          const tip:Point=[0,.98+.7*layer,2.73-.59*layer];
          const root:Point=[0,.013,.48];
          const mid:Point=[0,.387+layer*.15,2.381-layer*.61];
          const line=layer?0xffbb54:brass;
          const body=[patina,0xa73332,0xf97938][layer];
          for(const s of sides){
            const heel:Point=[s*.57,.08,1.51-layer*.41];
            const shoulder:Point=[s*.695,.59+.41*layer,2.07-layer*.52];
            b.face(body,[root,heel,mid],.67);
            b.face(body,[heel,shoulder,mid],.92);
            b.face(body,[mid,shoulder,tip],s===1?1:.84);
            b.face(layer?0xffde8f:0x62a897,[root,shoulder,tip],.73);
            rod(b,heel,shoulder,.054,line,.037,5);
            rod(b,shoulder,tip,.039,line,.012,5,true);
          }
          b.kindle(()=>rod(b,mid,tip,.058,0xffefad,.014,5));
        });
      }
      b.vessel(0,2.19,0,[[0,.949],[.87,.61],[2.4,.04]],0xffb639,9,true);
      b.flame(3.02,()=>b.vessel(0,3.02,0,[[0,.586],[.55,.81,.11],[1.1,.41,-.04],[1.979,.012,.317]],0xffe3a6,9,true));
      b.air('halo',0,3.428,.11,8,8,fire,.586);
      b.air('spark',0,3.59,0,1.92,3.12,0xffb136,.69,12);
      b.air('ray',0,3.28,0,4.61,6.53,0xffac51,.15,1);
    });
    b.lamp(0,4.61,1,8.3,fire,.77);
    b.vessel(0,8.88,0,[[0,1.76],[.36,3],[.57,3.06],[.77,3.45],[1.23,3.45]],timber,12);
    for(let i=0;i<12;i++)b.at(0,0,0,tau*i/12,()=>{
      const y=i%2?6.82:7.796;
      rod(b,[0,9.64,3],[0,y,2.812],.041,brass);
      rod(b,[0,9.61,3],[1.5,9.61,2.592],.084,gild);
      b.vessel(0,y,2.812,[[0,.163],[.432,.196],[.557,.147]],metal,7);
    });
  });
}

// 兽栏在两条回路间错开。杆顶被咬断，锁链的下缘与掩体齐高。
function bars(b:Stone,x:number,z:number,w:number,yaw:number) {
  b.at(x,0,z,yaw,()=>{
    b.block(0,0,0,w,.63,.48,b.edge,.08);
    b.block(0,.58,0,w+.03,.13,.54,brass,.021);
    for(const s of sides) {
      const u=s*(w*.5-.16);
      b.block(u,.65,0,.347,3.04,.46,bark,.07);
      for(const y of [.82,2.94,3.41]){
        b.block(u,y,0,.421,.179,.516,metal,.03);
        stud(b,u,y+.083,.261,.071,gild);
      }
      b.vessel(u,3.671,0,[[0,.243],[.113,.273],[.42,.023]],brass,6);
    }
    for(let i=0;i<5;i++){
      const x=(w-.932)*(.19*i-.38);
      rod(b,[x,.688,0],[x+.07*Math.sin(3*i),3.084-.48*Math.sin(.57*i),0],.08,timber,.054);
    }
    chain(b,[-w*.46,3.18,.18],[w*.47,3.39,.21],.144,1.265);
    knot(b,w*.46,3.026,.308,1.49);
    b.shade(0,0,w*.763,1.017,.761);
  });
}

function arena(b:Stone) {
  const red=0xc65e36;
  // 两层同心兽印指向倒钟，给冲锋留下空地。
  b.at(0,.024,5.6,0,()=>{
    disc(b,0,0,0,5.82,0x623935,12);
    arc(b,0,0,.003,5.87,5.69,.005,brass,12);
    arc(b,0,0,.006,5.68,5.11,.005,b.dark,12);
    for(let i=0;i<12;i++){
      const a=tau*i/12;
      arc(b,0,0,.014,5.52,5.24,.012,red,1,a+.061,a+.465);
      b.at(4.84*Math.cos(a),4.84*Math.sin(a),.015,0,()=>{
        diamond(b,0,0,.013,.143,.544,brass);
        diamond(b,0,0,.016,.077,.226,gild);
      },1,a+tau*.25);
    }
    for(let j=0;j<3;j++) {
      const d=-1.014+.711*j;
      b.face(b.dark,[[d-1.802,-3.61,.019],[d-1.14,-1.06,.019],[d+2.11,3.334,.019],[d-.62,-1.63,.019]]);
    }
  },1.43,0,-Math.PI/2);
  // 祭鼓、传送门和链铃都挂在北看台上。
  const north=-b.room.d/2;
  b.at(0,0,north+2.52,0,()=>{
    b.block(0,8.22,0,16.51,.811,1.13,bark,.103);
    for(const s of sides){
      beam(b,[s*3.36,8.48,0],[s*5.41,6.052,0],.472,.522,cedar,.059);
      b.block(s*3.65,2,0,.641,6.41,.712,timber,.06);
      chain(b,[s*1.4,8.4,.11],[s*1.112,7.211,1.162],.161);
      banner(b,s*3.691,8.15,.411,1.21,4.731,wine,brass,true);
    }
    b.at(0,5.829,.391,0,()=>{
      rod(b,[0,0,-1.48],[0,0,1.029],2.409,vermilion,2.32,28);
      disc(b,0,0,1.051,2.27,silk,28);
      arc(b,0,0,1.06,2.438,2.134,.136,metal,28);
      arc(b,0,0,1.091,1.828,1.759,.022,red,28);
      for(let j=0;j<24;j++)stud(b,2.288*Math.cos(tau*j/24),2.288*Math.sin(tau*j/24),1.222,.093,gild);
      b.write('镇',0,0,1.15,2.68,0x912b26);
      b.lamp(0,0,2.424,6.42,fire,.84);
    });
    for(const s of sides){
      rod(b,[s*1.413,2.1,.266],[s*2.517,4.584,1.327],.132,timber);
      rod(b,[s*2.493,4.5,1.271],[s*2.849,5.26,1.612],.371,wine,.291);
    }
  });
  b.at(-7.5,2,north+5.572,0,()=>{
    for(const s of sides)arc(b,0,2.37,0,2.78,2.49,.151,brass,13,s>0?-.79:1.85,s>0?1.33:3.95);
    b.shade(0,.71,3.34,2.41,.74);
  });
  for(const s of sides){
    const a:Point=[s*17,14.61,-6.358],c:Point=[s*4.023,8.722,north+2.49];
    chain(b,a,c,.193,2.48,brass);
    rod(b,a,[a[0],b.room.height,a[2]],.221,metal);
    for(let k=0;k<4;k++) {
      const [x,y,z]=cordPoint(a,c,2.48,.151+.206*k);
      handbell(b,x,y-.18,z,1.716);
    }
  }
}

// 两列书柜围出可穿行的藏书夹道，柜背和柜面都能看到束好的誓简。
function bookcase(b:Stone,x:number,z:number,len:number){
  b.at(x,0,z,Math.PI/2,()=>{
    b.block(0,0,0,len,4.2,.38,bark,.09);
    for(let i=-2;i<=2;i++)b.block(i*(len/4-.042),0,0,.111,4.194,1.426,timber,.018);
    for(let j=0;j<6;j++){
      const h=j*.748+.2;
      b.block(0,h,0,len,.13,1.451,timber,.034);
      if(j===5)continue;
      for(let i=0;i<4;i++){
        const u=(i-1.5)*len*.244;
        const v=(j*7+i*3)%5;
        if(v===2) {
          for(let n=0;n<3;n++){
            const a=u+(n===0?-.25:n===1?.24:0);
            const y=h+(n===2?.61:.308);
            rod(b,[a,y,-.661],[a,y,.669],.199,silk,.204,7);
            for(const s of sides)disc(b,a,y,.675*s,.109,brass,8);
          }
        } else {
          for(let k=0;k<3;k++)b.block(u,h+.128+k*.16,(k-1)*.019,1.06,.131,1.185,k===1?brass:v?plum:lapis,.022);
          for(const s of sides)b.block(u+.18*s,h+.126,0,.061,.514,1.271,silk,0);
        }
      }
    }
    b.block(0,4.197,0,len+.39,.202,1.871,brass,.021);
    for(const s of sides){
      lantern(b,s*len*.45,4.907,.019,.76,0xceb1ff);
      b.lamp(s*len*.46,4.962,.17,4.1,0xbf93ff,.47);
    }
    b.shade(0,0,len,1.911,.812);
  });
}

function rostrum(b:Stone){
  // 幡只留在值夜台上方。两侧祭灯之间留出八米宽红毯。
  for(const s of sides) {
    b.air('ray',s*3.2,1.22,SHRINE.z,4.31,12.81,0xffd89a,.216,1,[s*4.62,0,4.13]);
  }
  b.block(0,1.229,SHRINE.z,3.765,.009,7.943,0x813144,0);
  for(const s of sides)b.block(s*1.736,1.235,SHRINE.z,.064,.008,7.927,brass,0);
  b.at(0,1.233,SHRINE.z,0,()=>{
    diamond(b,0,0,.013,1.722,2.25,wine);
    diamond(b,0,0,.02,.656,1.27,gild);
    diamond(b,0,0,.024,.44,.99,wine);
  },1,0,-tau/4);
  // 将军铠甲上的双角与背后的门印相合。清场后从两片甲裙中间穿门。
  b.at(0,2,-b.room.d/2+.159,0,()=>{
    b.block(0,0,0,10.8,6.994,.47,iron,.06);
    for(const s of sides){
      for(let i=0;i<5;i++){
        const w=3.6-i*.223,h=1.045+i*.13;
        b.at(s*(2.2+i*.085),.4+i*1.13,.337,0,()=>{
          b.block(0,0,0,w,h,.235,i%2?b.wall:lapis,.061);
          b.block(0,0,.13,w,.093,.114,brass,.017);
          for(let k=0;k<4;k++) stud(b,(k-1.5)*.21*w,.19,.156,.061,gild);
        },1,s*.31);
      }
      banner(b,s*4.543,6.814,.534,1.262,5.967,wine,gild,true);
      b.relief(0,4,.604,[[.88*s,.3],[2.2*s,1.35],[2.78*s,2.77],[2.64*s,.74],[1.1*s,-.67]],.193,brass);
      b.lamp(s*2.3,4.92,1.858,5.13,0xff994e,.8);
    }
    diamond(b,0,3.01,.861,2.282,2.992,gild);
    diamond(b,0,3.01,.874,2.151,2.78,wine);
    diamond(b,0,3.01,.893,1.924,2.564,b.dark);
    b.write('誓',0,3.016,.928,2.297,0xffbc6c);
  });
}

function lookout(b:Stone,desert:boolean){
  const x=desert?11:12,y=desert?2.4:1.6,z=desert?-10:0,span=desert?2.26:1.51;
  b.at(x,y,z,0,()=>{
    for(const s of sides)for(const d of sides) {
      b.block(s*span,0,d*2.77,.211,4.351,.21,timber,.014);
      b.block(s*span,.31,d*2.77,.258,.125,.259,brass,.028);
      beam(b,[s*span,3.58,d*2.77],[s*(span-.75),4.313,d*2.77],.147,.15,cedar);
    }
    b.at(0,4.294,0,Math.PI/2,()=>eaves(b,7.041,span*2+1.64,1.362,desert?wine:lapis,false));
    b.block(0,3.43,2.851,2.688,.879,.129,timber,.039);
    b.write(desert?'望乡':'观澜',0,3.86,2.92,.681,ivory,false);
    for(const s of sides){
      rod(b,[s*span,.561,-2.78],[s*span,.561,2.78],.082,timber);
      if(desert)banner(b,s*span,3.511,2.819,.43,1.54,wine,gild,true);
      else cable(b,[s*span,3.911,-2.787],[s*span,3.912,2.787],.544,.068,vermilion);
    }
    b.shade(0,0,span*2,4.713,.718);
    b.lamp(0,3.45,0,5.9,fire,.28);
  });
}

export function landmarks(b:Stone) {
  switch(b.room.setting){
    case 'ferry':lookout(b,false);break;
    case 'pass':lookout(b,true);break;
    case 'tree':lotusDais(b);break;
    case 'pen':
      bars(b,PEN_RAIL.x,PEN_RAIL.z,PEN_RAIL.length,Math.PI/2);
      bars(b,4.8,-1.78,4.12,0);
      break;
    case 'bell':arena(b);break;
    case 'archive':
      bookcase(b,-6.5,-.34,6.16);
      bookcase(b,6.45,-1.47,5.92);
      break;
    case 'vigil':rostrum(b);break;
  }
}

// 兽栏、截水闸与墓门各有自己的轮廓。门体和实心碰撞共用升降时序。
export function shutter(b:Stone,z:number,y:number) {
  const {setting}=b.room;
  b.at(0,y,z,0,()=>{
    const jade=setting==='sluice',pen=setting==='pen';
    const ink=jade?0x568679:pen?0xab724f:0x7885a3;
    b.block(0,0,0,5.98,5.8,.51,b.dark,.053);
    if(pen){
      for(let i=-5;i<=5;i++){
        const x=i*.536;
        b.block(x,.072,.39,.229,5.54,.235,timber,.053);
        for(const h of [1.18,3.997])stud(b,x,h,.53,.098,gild);
      }
      for(const s of sides)chain(b,[s*2.885,5.376,.611],[-s*2.88,1.052,.611],.17,.469,brass);
    } else {
      for(let i=0;i<6;i++){
        b.block(0,.119+.907*i,.28,5.83,.874,.259,jade?patina:b.wall,.04);
        for(const s of sides){
          b.block(2.257*s,.093+.907*i,.444,.738,.914,.267,metal,.026);
          stud(b,2.261*s,.529+.907*i,.611,.137,brass);
        }
      }
      if(jade){
        for(let i=0;i<4;i++) for(const d of sides){
          arc(b,d*1.497,1.1+i*.93,.425,.713,.594,.057,i===1?ink:metal,10,.12,2.947);
        }
      }else{
        for(const d of sides){
          beam(b,[d*2.63,5.23,.671],[-d*2.63,.336,.671],.462,.117,0xbda876);
          for(let j=-3;j<=3;j++)b.block(j*.731*d,2.73+.693*j,.789,.19,.153,.061,wine,0,.38);
        }
      }
    }
    const h=pen?2.71:2.93;
    diamond(b,0,h,.83,1.45,1.88,brass);
    diamond(b,0,h,.858,1.283,1.703,iron);
    diamond(b,0,h,.899,1.161,1.49,jade?patina:pen?wine:lapis);
    b.write(jade?'闸':pen?'禁':'封',0,h,.938,1.37,ink);
    for(const s of sides){
      b.block(2.839*s,0,.507,.206,5.746,.281,brass,.04);
      for(let i=0;i<3;i++)stud(b,s*2.819,.527+2.32*i,.648,.087,ink);
    }
  });
}
