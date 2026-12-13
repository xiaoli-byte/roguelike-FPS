import * as T from 'three';
import { HitZone, HitZoneSet, type ZoneShape } from '../../combat/HitZone';

const inv = new T.Matrix4(), from = new T.Vector3(), v = new T.Vector3();
const depth = .128;

// 盾正面中段的每一行对应一个高度和半宽。上方两翼之间的豁口露出胸甲和头部。
export const rim = [
  [-.723,.242],[-.62,.339],[-.298,.347],[-.215,.293],[.01,.318],[.171,.439],[.354,.488],
] as const;
export const crest = [[.354,.16,.488],[.572,.25,.518],[.769,.511,.54]] as const;

function inside(x:number,y:number) {
  const a=Math.abs(x);
  if(y<rim[0][0])return false;
  for(let i=1;i<rim.length;i++){
    const [h,w]=rim[i], [k,v]=rim[i-1];
    if(y<=h)return a<=v+(w-v)*(y-k)/(h-k);
  }
  for(let i=1;i<crest.length;i++){
    const [h,u,w]=crest[i], [k,t,v]=crest[i-1];
    if(y<=h){
      const f=(y-k)/(h-k);
      return a>=t+(u-t)*f&&a<=v+(w-v)*f;
    }
  }
  return false;
}

export class Ward implements ZoneShape {
  readonly zones:HitZoneSet;
  readonly face:HitZone;
  constructor(private prop:T.Group, readonly limit:number, ready:()=>boolean) {
    this.zones = new HitZoneSet(out=>out.set(0,0,1).transformDirection(prop.matrixWorld));
    this.face = this.zones.add(new HitZone('taotie',this,{
      multiplier:.31, facing:'front', facingCos:.54, breakAt:limit,
    }));
    this.ready=ready;
  }

  private readonly ready:()=>boolean;
  center(out:T.Vector3) {return this.prop.localToWorld(out.set(0,0,depth));}
  distance(point:T.Vector3) {
    if(!this.ready())return Infinity;
    this.prop.worldToLocal(from.copy(point));
    // 投射物的膨胀命中点可能先于盾面。别让分区的 0.5 米兜底吞掉越盾的爆头。
    return inside(from.x,from.y)&&from.z>=-.182&&from.z<=.46?0:Infinity;
  }
  raycast(o:T.Vector3,dir:T.Vector3,max:number) {
    if(!this.ready())return -1;
    this.prop.updateWorldMatrix(true,false);
    inv.copy(this.prop.matrixWorld).invert();
    from.copy(o).applyMatrix4(inv);
    v.copy(dir).add(o).applyMatrix4(inv).sub(from);
    if(v.z>=-1e-6||!this.face.facingPasses(dir))return -1;
    const t=(depth-from.z)/v.z;
    if(t<0||t>max)return -1;
    return inside(from.x+t*v.x,from.y+t*v.y)?t:-1;
  }
}
