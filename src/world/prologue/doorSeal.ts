import { Stone, tau } from './stone';
import { scrollPlace } from './palace';
import { arc, brass, cedar, diamond, disc, gild, iron, metal, patina, sides, wine } from './craft';

const seals={
  tree:[0x692c32,0xffad46],workshop:[0x6f3037,0xff816a],
  jade:[0x194046,0x79e2b9],archive:[0x472f5f,0xd5a0f6],
} as const;

/** 灯、绳、玉、简。十二瓣锁叶在门内收束，清场时沿各自铜槽退开。 */
export function doorSeal(b:Stone) {
  const k=b.room.setting;
  if(b.room.raised){
    const {x,z}=scrollPlace(b.room);
    b.at(x,2.031,z,0,()=>{
      disc(b,0,0,0,1.126,iron,8);
      arc(b,0,0,.006,1.137,1.062,.021,brass,8);
      for(let i=0;i<8;i++){
        const a=i*tau/8;
        b.kindle(()=>arc(b,0,0,.029,.988,.941,.009,0xcf95ff,4,a+.083,a+.701));
        b.at(0,0,.018,0,()=>diamond(b,.847,0,0,.128,.099,gild),1,a);
      }
      diamond(b,0,0,.01,.431,.594,metal);
      diamond(b,0,0,.021,.236,.352,brass);
    },1,0,-tau/4);
    b.shade(x,z,2.887,2.964,.53);
  }
  if(k!=='tree'&&k!=='workshop'&&k!=='jade'&&k!=='archive')return;
  const [shell,light]=seals[k],edge=k==='jade'?patina:brass;
  b.at(0,4.53,1.093-b.room.d/2,0,()=>{
    disc(b,0,0,-.043,2.476,iron,36);
    arc(b,0,0,-.041,2.453,2.376,.042,edge,36);
    if(k==='jade'){
      // 碧火台没有门楼。把小璧架在两根闸销上，外圈的铜槽遮住回收的锁叶。
      arc(b,0,0,-.97,2.87,2.415,1.01,iron,36);
      arc(b,0,0,.047,2.826,2.721,.058,patina,36);
      arc(b,0,0,.053,2.524,2.461,.062,gild,36);
      for(const s of sides){
        b.block(s*2.377,-2.526,-.456,1.125,.39,1.356,metal,.075);
        b.block(s*2.377,-2.172,-.43,.941,.114,1.269,gild,.018);
        b.block(s*2.377,-2.06,-.44,.684,1.371,1.03,patina,.08);
        b.block(s*2.377,-1.827,.077,.137,.72,.051,brass,.02);
        diamond(b,s*2.377,-1.611,.121,.187,.226,light);
      }
      for(let i=0;i<12;i++)b.at(0,0,.076,0,()=>{
        diamond(b,2.616,0,0,.089,.167,brass);
        diamond(b,2.616,0,.012,.046,.087,light);
      },1,i*tau/12);
    }
    for(let i=0;i<12;i++)b.at(0,0,0,0,()=>{
      // 最外圈的灯孔留在门框，盘上退去的锁叶才有编号。
      arc(b,0,0,.014,2.423,2.307,.021,metal,4,-.223,.223);
      b.kindle(()=>diamond(b,2.354,0,.052,.058,.097,0x7ad9ff));
      b.lockLeaf(i,()=>{
        arc(b,0,0,0,2.294,.44,.076,i%2?shell:iron,4,-.253,.253);
        arc(b,0,0,.079,2.214,2.177,.024,edge,4,-.238,.238);
        arc(b,0,0,.08,.879,.762,.044,edge,3,-.25,.25);
        const tip=i%2?1.968:2.107;
        if(k==='tree'){
          b.relief(0,0,.08,[[.543,0],[1.56,-.32],[tip,0],[1.56,.32]],.064,brass);
          b.relief(0,0,.146,[[.84,0],[1.52,-.237],[tip-.119,0],[1.52,.237]],.019,wine);
          for(const s of sides)b.face(s>0?light:gild,[[1.036,0,.171],[1.549,s*.163,.171],[1.804,0,.171]]);
        }else if(k==='jade'){
          arc(b,0,0,.08,1.942,1.098,.063,patina,4,-.229,.229);
          for(const r of [1.074,1.982])arc(b,0,0,.081,r+.035,r,.092,gild,4,-.202,.202);
          arc(b,1.516,0,.153,.257,.174,.074,brass,10);
          diamond(b,1.516,0,.166,.115,.114,light);
        }else if(k==='workshop'){
          for(const d of sides) {
            arc(b,1.59,d*.172,.089,.19,.104,.04,brass,10);
            b.face(light,[[.896,d*.041,.121],[1.02,d*.16,.121],[1.46,d*.023,.121]]);
          }
          diamond(b,1.5,0,.138,.157,.154,wine);
          diamond(b,1.518,0,.14,.082,.081,light);
        }else{
          b.block(1.513,-.187,.117,1.144,.374,.077,cedar,.02);
          b.block(1.517,-.157,.169,1.01,.314,.034,shell,.008);
          for(let j=0;j<4;j++)b.block(1.249+j*.177,-.075,.196,.055,.14+.052*((i+j)%3),.021,light,0);
          for(const d of sides)b.block(1.51+d*.45,-.154,.193,.059,.308,.026,gild,.01);
        }
      });
    },1,i*tau/12);
    b.lockLeaf(12,()=>{
      disc(b,0,0,.159,.613,edge,12);
      arc(b,0,0,.162,.564,.474,.089,gild,12);
      disc(b,0,0,.207,.472,iron,12);
      diamond(b,0,0,.235,.377,.417,light);
      diamond(b,0,0,.24,.213,.257,shell);
      disc(b,0,0,.247,.094,gild,8);
    });
  });
}
